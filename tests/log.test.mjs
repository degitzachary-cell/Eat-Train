/* Logging a day: food in, numbers out, water, vitamins and minerals, the unit
   switch, moving and deleting, backup and restore. */

import { app, assert, boot, entry, iso } from './lib.mjs';

const KC = 4.184;

/* Log a food the way a person does: search sheet → quantity sheet → Add. */
const logFood = (page, name, meal, portion, amount) => page.evaluate(([name, meal, portion, amount]) => {
  openSearch(meal);
  const f = foodByName(name);
  openQty(f);
  const sel = document.getElementById('qty-serve');
  const i = [...sel.options].findIndex(o => o.text === portion);
  if (i < 0) throw new Error('no portion "' + portion + '" among: ' + [...sel.options].map(o => o.text).join(' | '));
  sel.value = String(i); syncServeInput(true);
  document.getElementById('qty-amt').value = String(amount); updateQty();
  document.getElementById('qty-add').click();
  const list = S.days[DAY].meals[meal];
  return list[list.length - 1];
}, [name, meal, portion, amount]);

app('a logged food carries its own numbers, scaled from the table', async ({ open }) => {
  const page = await open();
  const f = await page.evaluate(() => { const f = foodByName('Oats, rolled, uncooked'); return { kj: f.kj, p: f.p, fe: f.m.fe, key: f.key }; });
  const e = await logFood(page, 'Oats, rolled, uncooked', 'breakfast', '100 g', 0.6);
  assert.equal(e.grams, 60);
  assert.ok(Math.abs(e.kj - f.kj * 0.6) < 0.01);
  assert.ok(Math.abs(e.p - f.p * 0.6) < 0.01);
  assert.ok(Math.abs(e.m.fe - f.fe * 0.6) < 0.001, 'micronutrients are carried, not looked up later');
  assert.equal(e.key, f.key, 'and it remembers the food it came from');
  assert.equal(Object.keys(e.m).length, 27);
});

app('a typed amount is taken as grams', async ({ open }) => {
  const page = await open();
  const e = await logFood(page, 'Honey', 'snack', 'g — type the amount', 21);
  assert.equal(e.grams, 21);
});

app('the day is the sum of its entries, and the budget is what is left', async ({ open }) => {
  const page = await open();
  await logFood(page, 'Oats, rolled, uncooked', 'breakfast', '100 g', 1);
  await logFood(page, 'Honey', 'breakfast', '100 g', 0.2);
  const r = await page.evaluate(() => {
    const t = dayTotals(todayISO()), e = dayEnergy(todayISO());
    const sum = S.days[todayISO()].meals.breakfast.reduce((a, x) => a + x.kj, 0);
    return { total: t.kj, sum, eaten: e.eaten, remaining: e.remaining, target: e.target };
  });
  assert.ok(Math.abs(r.total - r.sum) < 0.01);
  assert.ok(Math.abs(r.eaten - r.sum) < 0.01);
  assert.ok(Math.abs(r.remaining - (r.target - r.sum)) < 0.01);
});

app('editing or deleting a food never rewrites a day already logged', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    S.custom.push({ name: 'My bar', cat: 'Your foods', kj: 1500, p: 20, f: 10, sat: 4, c: 40, sug: 20, fib: 5, na: 100, alc: 0, liquid: false });
    invalidateFoods(); save();
  });
  const before = await logFood(page, 'My bar', 'snack', '100 g', 1);
  await page.evaluate(() => { S.custom[0].kj = 9999; invalidateFoods(); save(); });
  assert.equal(await page.evaluate(() => S.days[todayISO()].meals.snack[0].kj), before.kj);
  await page.evaluate(() => { S.custom = []; invalidateFoods(); save(); renderAll(); });
  assert.equal(await page.evaluate(() => S.days[todayISO()].meals.snack[0].kj), before.kj);
});

app('an entry moves between meals and can be removed', async ({ open }) => {
  const page = await open();
  await logFood(page, 'Honey', 'breakfast', '100 g', 0.1);
  await logFood(page, 'Oats, rolled, uncooked', 'breakfast', '100 g', 0.5);
  await page.evaluate(() => { moveEntry('breakfast', 0, 'dinner', 0); renderToday(); });
  const r = await page.evaluate(() => { const m = S.days[todayISO()].meals; return [m.breakfast.map(e => e.name), m.dinner.map(e => e.name)]; });
  assert.deepEqual(r, [['Oats, rolled, uncooked'], ['Honey']]);
  await page.evaluate(() => { setSub('today', 'log'); renderAll(); });
  await page.click('[data-del-food="dinner:0"]');
  assert.equal(await page.evaluate(() => S.days[todayISO()].meals.dinner.length), 0);
});

app('kJ and Cal are a display choice: nothing stored changes', async ({ open }) => {
  const page = await open();
  await logFood(page, 'Honey', 'snack', '100 g', 1);
  const stored = await page.evaluate(() => S.days[todayISO()].meals.snack[0].kj);
  const cal = await page.evaluate(() => { setUnit('kcal'); return fmtE(4184, true); });
  const kj = await page.evaluate(() => { setUnit('kj'); return fmtE(4184, true); });
  assert.match(cal, /1,000 Cal/);
  assert.match(kj, /4,184 kJ/);
  assert.equal(await page.evaluate(() => S.days[todayISO()].meals.snack[0].kj), stored);
});

/* --------------------------------------------------------------------- water */

app('the water target is the NHMRC fluid intake for your sex and age', async ({ open }) => {
  const page = await open();
  const ai = (sex, age) => page.evaluate(([sex, age]) => { S.profile.sex = sex; S.profile.age = age; return fluidAI(); }, [sex, age]);
  assert.equal(await ai('m', 37), 2600);
  assert.equal(await ai('f', 37), 2100);
  assert.equal(await ai('m', 15), 1900);
  assert.equal(await ai('f', 10), 1400);
});

app('training adds a litre per 3,000 kJ, rounded to 50 mL, and weight adds nothing', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const t = todayISO();
    const rest = waterTarget(t).total;
    day(t).workouts.push({ type: 'run', name: 'Run', mins: 60, kj: 3100 }); save();
    const run = waterTarget(t);
    S.profile.wt = 120;
    return { rest, sweat: run.sweat, total: run.total, heavy: waterTarget(t).total };
  });
  assert.equal(r.rest, 2600);
  assert.equal(r.sweat, 1050, '3,100 kJ is 1,033 mL, to the nearest 50');
  assert.equal(r.total, 3650);
  assert.equal(r.heavy, 3650, 'it is not 35 mL per kilogram');
});

app('a drink logged as food counts as water; alcohol and solids do not', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const milk = { liquid: true, grams: 250, p: 8.5, f: 8.75, c: 14, fib: 0, alc: 0 };
    return { milk: entryWater(milk),
             beer: entryWater({ liquid: true, grams: 375, p: 1, f: 0, c: 8, fib: 0, alc: 14 }),
             soup: entryWater({ liquid: false, grams: 333, p: 8, f: 12, c: 43, fib: 0, alc: 0 }),
             oil:  entryWater({ liquid: true, grams: 100, p: 0, f: 91.9, c: 0, fib: 0, alc: 0 }) };
  });
  assert.ok(Math.abs(r.milk / 250 - 0.875) < 0.01, 'milk is about 88% water');
  assert.equal(r.beer, 0, 'alcohol is a net loss');
  assert.equal(r.soup, 0, 'only foods held by volume count');
  assert.ok(r.oil < 10, 'olive oil is a liquid and not a drink');
});

app('water logs, totals with the drinks, and can be taken back', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { addWater(250); addWater(600); });
  await logFood(page, 'Milk, cow, fluid, regular fat (~3.5%)', 'breakfast', '100 mL', 2);
  const r = await page.evaluate(() => dayWater(todayISO()));
  assert.equal(r.logged, 850);
  assert.ok(r.drinks > 170 && r.drinks < 180);
  assert.equal(r.total, r.logged + r.drinks);
  assert.ok(await page.evaluate(() => S.days[todayISO()].water.every(w => w.ml > 0 && typeof w.at === 'string')), 'each entry keeps its time');
  await page.evaluate(() => addWater(5000));
  assert.equal(await page.evaluate(() => S.days[todayISO()].water.length), 2, 'more than three litres in one go is refused');
  await page.evaluate(() => { setSub('today', 'log'); renderAll(); });
  await page.click('[data-del-water="0"]');
  assert.equal(await page.evaluate(() => dayWater(todayISO()).logged), 600);
});

/* ------------------------------------------------------ vitamins and minerals */

app('twenty-two nutrients are read against the NRVs, by sex', async ({ open }) => {
  const page = await open();
  assert.equal(await page.evaluate(() => Object.keys(NRV).length), 22);
  const iron = sex => page.evaluate(sex => { S.profile.sex = sex; S.profile.age = 37; return nrvTarget('fe'); }, sex);
  assert.equal(await iron('m'), 8);
  assert.equal(await iron('f'), 18);
});

app('an upper limit written for a supplement form is not flagged from food', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => ({
    niacin: microState('b3', 60).cls,                 // over 35 mg, from food
    retinolOk: microState('va', 2000, 500).cls,       // plenty of vitamin A, little of it preformed
    retinolOver: microState('va', 4000, 3500).cls,    // preformed retinol past 3,000 µg
    short: microState('fe', 2).cls,
  }));
  assert.equal(r.niacin, 'ok', "niacin's limit is for nicotinic acid");
  assert.equal(r.retinolOk, 'ok');
  assert.equal(r.retinolOver, 'over', 'the limit is checked against the form it was written for');
  assert.equal(r.short, 'warn');
});

app('sodium is the one where the target is a ceiling', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => [microState('na', 100).cls, microState('na', 99999).cls]);
  assert.deepEqual(r, ['ok', 'over']);
});

app('a food with no micronutrient profile is unknown, not zero', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    S.custom.push({ name: 'Typed off a pack', cat: 'Your foods', kj: 1000, p: 5, f: 5, sat: 1, c: 40, sug: 5, fib: 2, na: 10, alc: 0, liquid: false });
    invalidateFoods(); save();
  });
  const e = await logFood(page, 'Typed off a pack', 'snack', '100 g', 1);
  assert.ok(!e.m || Object.keys(e.m).length === 0, 'the entry carries no micronutrients at all');
  await page.evaluate(() => { setSub('today', 'nutrition'); renderAll(); });
  assert.match(await page.evaluate(() => document.getElementById('v-today').textContent), /1 item carries no micronutrient data/);
});

app('a custom food can borrow micronutrients from an analysed one, per nutrient', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const donor = foodByName('Oats, rolled, uncooked');
    S.custom.push({ name: 'Brand oats', cat: 'Your foods', kj: 1600, p: 13, f: 9, sat: 1.5, c: 56, sug: 1, fib: 10, na: 5, alc: 0,
                    liquid: false, m: { ca: 999 }, microFrom: { key: donor.key, name: donor.name } });
    invalidateFoods();
    const f = foodByName('Brand oats');
    return { ca: f.m.ca, fe: f.m.fe, donorFe: donor.m.fe, borrowed: f.borrowed, stored: S.custom[0].m };
  });
  assert.equal(r.ca, 999, 'what the pack declared is kept');
  assert.equal(r.fe, r.donorFe, 'what it did not is borrowed');
  assert.equal(r.borrowed, 'Oats, rolled, uncooked');
  assert.deepEqual(r.stored, { ca: 999 }, 'the reference is stored, not the borrowed numbers');
});

/* ------------------------------------------------------------- backup, erase */

app('a backup restores to the same state', async ({ open }) => {
  const page = await open();
  await logFood(page, 'Honey', 'snack', '100 g', 1);
  await page.evaluate(() => { S.weights.push({ d: todayISO(), kg: 76.4 }); addWater(250); save(); });
  const backup = await page.evaluate(() => backupText());
  await page.evaluate(() => { S.days = {}; S.weights = []; S.profile.wt = 1; save(); });
  await page.evaluate(b => restore(b), backup);
  const t = await iso(page);
  assert.equal(await page.evaluate(d => S.days[d].meals.snack.length, t), 1);
  assert.equal(await page.evaluate(() => S.weights.length), 1);
  assert.equal(await page.evaluate(() => S.profile.wt), 76.4);
  await boot(page, { reload: true });
  assert.equal(await page.evaluate(d => S.days[d].water.length, t), 1, 'and it was written down');
});

app('text that is not a backup is refused and changes nothing', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { restore('not json'); restore('{"hello":1}'); });
  assert.equal(await page.evaluate(() => S.profile.wt), 76.4);
});
