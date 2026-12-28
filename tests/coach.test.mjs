/* The coach, and the energy arithmetic under it.

   Once a week it compares the trend in your weight with the rate your goal
   implies and moves the target by the difference. What it stores is a
   rest-day base: the day's own training is added on top, once. Both faults
   this file guards against were that sentence being broken. */

import { app, assert, entry, iso } from './lib.mjs';

const KC = 4.184;

/* A week that was logged and a trend that is falling, so a check-in is allowed. */
const week = (page, { logged = 7, trainTodayKcal = 0 } = {}) => page.evaluate(([logged, train, e, KC]) => {
  const t = todayISO();
  for (let i = 1; i <= logged; i++) day(shiftISO(t, -i)).meals.dinner.push(e);
  S.weights = [];
  for (let i = 20; i >= 0; i -= 2) S.weights.push({ d: shiftISO(t, -i), kg: 77.2 - (20 - i) * 0.023 });
  if (train) day(t).workouts.push({ type: 'run', name: 'Run', mins: 60, kj: train * KC });
  S.coach = { on: true, target: null, last: null, history: [] };
  save(); renderAll();
}, [logged, trainTodayKcal, entry(2300), KC]);

app('the target is the base times the goal, plus the day\'s own training', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(KC => {
    const t = todayISO(), rest = dayEnergy(t);
    day(t).workouts.push({ type: 'run', name: 'Run', mins: 60, kj: 800 * KC }); save();
    const run = dayEnergy(t);
    return { base: rest.base, mult: rest.goal.mult, rest: rest.target, run: run.target, train: run.train };
  }, KC);
  assert.equal(r.mult, 0.9, 'lean is 10% below expenditure');
  assert.ok(Math.abs(r.rest - r.base * 0.9) < 1);
  assert.ok(Math.abs(r.train - 800 * KC) < 1);
  assert.ok(Math.abs(r.run - (r.rest + r.train)) < 1, 'training is added once, on top');
});

app('protein and fat are fixed per kilogram, so carbohydrate takes up the rest', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const kg = bodyKg(), m = macroTargets(10000);
    return { kg, m, back: m.p * 17 + m.f * 37 + m.c * 16 };
  });
  assert.ok(Math.abs(r.m.p - 1.8 * r.kg) < 0.01);
  assert.ok(Math.abs(r.m.f - 0.9 * r.kg) < 0.01);
  assert.ok(Math.abs(r.back - 10000) < 1, 'the three add back up to the target');
});

app('the first check-in on a training day does not put the training into the base', async ({ open }) => {
  const page = await open();
  await week(page, { trainTodayKcal: 1100 });
  const r = await page.evaluate(KC => {
    const t = todayISO(), rest = restBase(), prop = coachProposal();
    coachAccept();
    const e = dayEnergy(t);
    return { rest, seeded: prop.current, delta: prop.delta, base: S.coach.target, target: e.target, train: e.train,
             carbs: macroTargets(e.target).c };
  }, KC);
  assert.ok(Math.abs(r.seeded - r.rest) < 1, 'it starts from the resting base');
  assert.ok(Math.abs(r.target - (r.rest + r.delta + r.train)) < 1,
    'checking in on the day of an 1,100 Cal run used to leave the target 1,100 Cal high, all of it carbohydrate');
  assert.ok(r.carbs < 600, 'not 900 g of carbohydrate');
});

app('it will not adjust on a week that was not logged', async ({ open }) => {
  const page = await open();
  await week(page, { logged: 4 });
  const p = await page.evaluate(() => coachProposal());
  assert.equal(p.ok, false);
  assert.match(p.why, /4 of 7/);
  await week(page, { logged: 5 });
  assert.equal(await page.evaluate(() => coachProposal().ok), true, 'five of seven is enough');
});

app('logged days are a gate and not an input', async ({ open }) => {
  const page = await open();
  await week(page, { logged: 5 });
  const five = await page.evaluate(() => coachProposal().delta);
  await week(page, { logged: 7 });
  const seven = await page.evaluate(() => coachProposal().delta);
  assert.ok(Math.abs(five - seven) < 1, 'the adjustment comes from weigh-ins alone');
});

app('it needs a trend to read', async ({ open }) => {
  const page = await open();
  await week(page);
  await page.evaluate(() => { S.weights = [{ d: todayISO(), kg: 76 }]; save(); });
  const p = await page.evaluate(() => coachProposal());
  assert.equal(p.ok, false);
  assert.match(p.why, /weigh-ins/i);
});

app('one adjustment is never more than 8% of the target', async ({ open }) => {
  const page = await open();
  await week(page);
  const r = await page.evaluate(() => {
    const t = todayISO();
    S.weights = [];
    for (let i = 20; i >= 0; i -= 2) S.weights.push({ d: shiftISO(t, -i), kg: 90 - (20 - i) * 0.4 });   // plummeting
    save();
    const p = coachProposal();
    return { cur: p.current, delta: p.delta, why: p.why };
  });
  assert.ok(Math.abs(r.delta) <= r.cur * 0.08 + 1);
  assert.match(r.why, /Capped at 8%/);
});

app('skipping a check-in moves nothing', async ({ open }) => {
  const page = await open();
  await week(page);
  await page.evaluate(() => { coachAccept(); });
  const before = await page.evaluate(() => S.coach.target);
  await page.evaluate(() => { S.coach.last = shiftISO(todayISO(), -8); coachSkip(); });
  assert.equal(await page.evaluate(() => S.coach.target), before);
  assert.equal(await page.evaluate(() => S.coach.last), await iso(page));
});

app('a base seeded by the old fault is repaired, once', async ({ open }) => {
  const page = await open();
  await week(page, { trainTodayKcal: 1100 });
  const r = await page.evaluate(KC => {
    const t = todayISO(), rest = restBase();
    /* what the old code stored: rest + that day's training, then one adjustment */
    S.coach = { on: true, last: t, target: rest + 1100 * KC - 800,
                history: [{ d: t, from: rest + 1100 * KC, to: rest + 1100 * KC - 800, rate: -0.4, want: -0.26, logged: 7 }] };
    repairCoachSeed();
    const once = S.coach.target;
    repairCoachSeed();
    return { rest, once, twice: S.coach.target, from: S.coach.history[0].from, flag: S.coach.seedFixed };
  }, KC);
  assert.ok(Math.abs(r.from - r.rest) < 1, 'the first step now starts from the resting base');
  assert.ok(Math.abs(r.once - (r.rest - 800)) < 1, 'and the adjustment made since is kept');
  assert.equal(r.twice, r.once, 'running it again changes nothing');
  assert.equal(r.flag, 1);
});

app('a coach that checked in on the fixed code is never "repaired"', async ({ open }) => {
  const page = await open();
  /* A light session on the day of the first check-in — under 15% of the base,
     which is the case the repair cannot tell from the old fault by looking. */
  await week(page, { trainTodayKcal: 250 });
  const r = await page.evaluate(() => {
    coachAccept();
    const good = S.coach.target;
    repairCoachSeed();                      // what the next launch does
    return { good, after: S.coach.target, flag: S.coach.seedFixed };
  });
  assert.equal(r.after, r.good, 'a correct base must not have that day\'s training taken out of it');
  assert.equal(r.flag, 1);
});

app('the rates each goal implies', async ({ open }) => {
  const page = await open();
  assert.deepEqual(await page.evaluate(() => [GOALS.cut.mult, GOALS.lean.mult, GOALS.maintain.mult, GOALS.gain.mult]),
    [0.8, 0.9, 1, 1.1]);
  assert.deepEqual(await page.evaluate(() => [GOAL_RATE.cut, GOAL_RATE.lean, GOAL_RATE.maintain, GOAL_RATE.gain]),
    [-0.0075, -0.0035, 0, 0.0025]);
});
