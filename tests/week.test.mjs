/* The week as one budget. What matters is that moving energy between days never
   changes the total, that a plan cannot starve a day, and that days already
   eaten are left alone.

   Every test stands on a Wednesday, so there are always days behind and days
   ahead whatever day the suite is run on. */

import { app, assert, entry } from './lib.mjs';

const KC = 4.184;
const WED = '2026-07-15', MON = '2026-07-13';
const midweek = (page, ate = {}) => page.evaluate(([wed, ate, e, KC]) => {
  todayISO = () => wed; DAY = wed;
  S.days = {}; S.profile.week = null;
  for (const [d, kcal] of Object.entries(ate)) day(d).meals.dinner.push({ ...e, kj: kcal * KC });
  save(); renderAll(); setSub('today', 'week');
}, [WED, ate, entry(), KC]);
const week = page => page.evaluate(KC => {
  const w = weekOf(todayISO());
  return { budget: w.budget / KC, left: w.left / KC, owed: weekOwed(w) / KC, target: w.days.map(d => d.target / KC), plain: w.days[0].plain / KC };
}, KC);
const sum = a => a.reduce((x, y) => x + y, 0);
const near = (a, b, tol = 2) => assert.ok(Math.abs(a - b) <= tol, a + ' is not ' + b);
const move = (page, i, dir) => page.click(`[data-week-move="${i}:${dir}"]`);

app('energy moved to one day comes off the others still to come', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const a = await week(page);
  for (let i = 0; i < 4; i++) await move(page, 5, 1);         // Saturday, +400
  const b = await week(page);
  near(b.target[5], a.plain + 400); near(b.target[4], a.plain - 100);
  near(b.target[0], a.plain); near(b.target[1], a.plain);
  near(sum(b.target), a.budget, 3);
  assert.equal(await page.evaluate(() => document.querySelectorAll('[data-week-move]').length), 10, 'Monday and Tuesday are gone');
});

app('the day and its macros follow the plan, and protein does not move', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const at = () => page.evaluate(KC => { const e = dayEnergy(todayISO()), m = macroTargets(e.target); return { t: e.target / KC, p: m.p, c: m.c }; }, KC);
  const a = await at();
  await move(page, 2, 1);
  const b = await at();
  near(b.t, a.t + 100); assert.equal(b.p, a.p);
  near(b.c, a.c + 100 * KC / 17, 0.2);
  assert.match(await page.evaluate(() => document.getElementById('macro-note').textContent), /\+100 planned/);
});

app('no day is planned below a fifth off, or below resting rate', async ({ open }) => {
  const page = await open();
  await midweek(page);
  for (let i = 0; i < 40; i++) await move(page, 5, 1);
  const w = await week(page);
  const floor = await page.evaluate(KC => dayFloor(weekOf(todayISO()).days[0].plain) / KC, KC);
  for (const i of [2, 3, 4, 6]) assert.ok(w.target[i] >= floor - 1);
  near(sum(w.target), w.budget, 4);
  assert.ok(await page.evaluate(() => dayFloor(weekOf(todayISO()).days[0].plain) >= rmr()));
});

app('a big Tuesday is spread over the rest of the week', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const { plain } = await week(page);
  await midweek(page, { [MON]: plain, '2026-07-14': plain + 500 });
  near((await week(page)).owed, -500);
  await page.click('#week-spread');
  const w = await week(page);
  for (const i of [2, 3, 4, 5, 6]) near(w.target[i], plain - 100);
  near(w.target[1], plain, 1);
  near(w.owed, 0, 3);
});

app('more than the week can safely take back stays over', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const { plain } = await week(page);
  await midweek(page, { [MON]: plain, '2026-07-14': plain + 6000 });
  await page.click('#week-spread');
  const w = await week(page);
  const floor = await page.evaluate(KC => dayFloor(weekOf(todayISO()).days[0].plain) / KC, KC);
  for (const i of [2, 3, 4, 5, 6]) near(w.target[i], floor);
  assert.ok(w.owed < -1000);
});

app('a day nobody logged is a gap, not a day of fasting', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const w = await week(page);
  near(w.owed, 0); near(w.left, w.plain * 5);
});

app('training adds to the week as it is logged', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const a = await week(page);
  await page.evaluate(KC => { day(todayISO()).workouts.push({ type: 'run', name: 'Run', mins: 60, kj: 700 * KC }); save(); renderAll(); }, KC);
  near((await week(page)).budget, a.budget + 700);
});

app('a repeating week carries on, and changing it leaves the weeks behind alone', async ({ open }) => {
  const page = await open();
  await midweek(page);
  for (let i = 0; i < 4; i++) await move(page, 5, 1);
  await page.click('#week-repeat');
  const at = d => page.evaluate(([d, KC]) => weekShift(d) / KC, [d, KC]);
  near(await at('2026-07-18'), 400); near(await at('2026-07-25'), 400); near(await at('2026-07-11'), 0);
  await page.evaluate(() => { todayISO = () => '2026-07-29'; DAY = todayISO(); renderAll(); });
  await page.click('#week-even');
  near(await at('2026-08-01'), 0); near(await at('2026-08-08'), 0);
  near(await at('2026-07-25'), 400);
  near(await at('2026-07-18'), 400);
});

app('paying back one week is not repeated as a diet', async ({ open }) => {
  const page = await open();
  await midweek(page);
  const { plain } = await week(page);
  await midweek(page, { [MON]: plain, '2026-07-14': plain + 500 });
  await page.click('#week-spread');
  await page.click('#week-repeat');
  const next = await page.evaluate(() => [0, 1, 2, 3, 4, 5, 6].map(i => weekShift(shiftISO('2026-07-20', i))));
  near(sum(next), 0, 7);
  near((await week(page)).owed, 0, 3);
});

app('the overview says where the week is, and opens it', async ({ open }) => {
  const page = await open();
  await midweek(page);
  await page.evaluate(() => setSub('today', 'overview'));
  assert.match(await page.evaluate(() => document.getElementById('ov-week').textContent), /This week.*Cal left · [\d,]+ a day/);
  await page.click('#ov-week');
  assert.equal(await page.evaluate(() => document.querySelector('#v-today .subpane.on').dataset.pane), 'week');
});
