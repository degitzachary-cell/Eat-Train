/* Entering a session: what the recorded distance and time do to its cost, and
   which steps come back out of the day. */
import { app, assert } from './lib.mjs';

/* Fill the run form the way a person does and read what it would log. */
const fill = (page, fields, mode = 'easy') => page.evaluate(([f, mode]) => {
  S.runLast = { 'mode.run': mode };
  renderModes(); showPane(); renderRunFields();
  for (const k in f) el('rf-' + k).value = f[k];
  const r = updateRun();
  return { kcal: r.kj / 4.184, km: r.km, mins: r.mins, steps: workoutSteps(r),
           parts: r.blocks.reduce((a, b) => a + b.kj, 0) / 4.184,
           note: el('run-note').textContent };
}, [fields, mode]);
const near = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why}: ${a} against ${b}`);

app('recorded times are read as h:mm:ss, mm:ss or minutes', async ({ open }) => {
  const page = await open();
  assert.deepEqual(await page.evaluate(() =>
    ['1:02:00', '0:55:00', '62:00', '62', '4:55', '', 'x'].map(parsePace)),
    [3720, 3300, 3720, 3720, 295, null, null]);
});

app('a run over an hour is saved at the time recorded', async ({ open }) => {
  const page = await open();
  await fill(page, { dur: 60, pace: '5:00', actual: 14, actualt: '1:10:00' });
  const w = await page.evaluate(() => { el('run-save').click(); return dayRO(DAY).workouts[0]; });
  assert.equal(w.mins, 70);
  assert.equal(w.km, 14);
});

app('a shorter recorded run costs what the recorded distance costs', async ({ open }) => {
  const page = await open();
  const short = await fill(page, { dur: 50, pace: '5:00', actual: 8, actualt: '40:00' });
  const plain = await fill(page, { dur: 40, pace: '5:00' });
  near(short.kcal, plain.kcal, 0.5, '8 km of a planned 10 is priced as 8');
  assert.equal(short.steps, plain.steps, 'and takes out the steps of 8');
  near(short.parts, short.kcal, 0.01, 'the parts still add up to the total');
  assert.match(short.note, /came off/);
  assert.doesNotMatch(short.note, /quicker than planned/);

  const noTime = await fill(page, { dur: 50, pace: '5:00', actual: 8 });
  near(noTime.kcal, plain.kcal, 0.5, 'without a time as well');
  near(noTime.mins, 40, 0.01, 'the time follows the distance');
});

app('a shorter recorded run keeps the whole climb', async ({ open }) => {
  const page = await open();
  const short = await fill(page, { dur: 50, pace: '5:00', gain: 200, actual: 8 });
  const plain = await fill(page, { dur: 40, pace: '5:00', gain: 200 });
  near(short.kcal, plain.kcal, 0.5, '200 m climbed is 200 m climbed');
});

app('a longer or matching recorded run is priced as before', async ({ open }) => {
  const page = await open();
  const plan = await fill(page, { dur: 50, pace: '5:00' });
  const same = await fill(page, { dur: 50, pace: '5:00', actual: 10, actualt: '50:00' });
  const long = await fill(page, { dur: 50, pace: '5:00', actual: 12, actualt: '1:00:00' });
  near(same.kcal, plan.kcal, 0.01, 'nothing to reconcile');
  near(long.kcal, plan.kcal * 1.2, 0.5, 'two extra kilometres are charged');
});

app('an interval session cut short is scaled, and its rest is not', async ({ open }) => {
  const page = await open();
  const plan = await fill(page, {}, 'workout');
  const cut = await fill(page, { actual: plan.km / 2 }, 'workout');
  near(cut.kcal, plan.kcal / 2, 0.5, 'half the ground is half the cost');
  near(cut.mins, (plan.mins - 5) / 2 + 5, 0.01, 'the five minutes of rest still happened');
});

app('hikes and field sports take their steps out of the day; the bike does not', async ({ open }) => {
  const page = await open();
  const log = (name, mins) => page.evaluate(([name, mins]) => {
    day(DAY).workouts = []; day(DAY).steps = 15000;
    el('w-act').value = ACTIVITIES.findIndex(a => a[0] === name);
    el('w-min').value = mins; el('w-save').click();
    return { stored: day(DAY).workouts[0].steps, net: dayNetSteps(DAY) };
  }, [name, mins]);
  assert.deepEqual(await log('Hiking, hills', 120), { stored: 13800, net: 1200 });
  assert.deepEqual(await log('Netball', 60), { stored: 4800, net: 10200 });
  assert.deepEqual(await log('Walking, brisk (6 km/h)', 60), { stored: 6900, net: 8100 });
  assert.deepEqual(await log('Spin class', 60), { stored: 0, net: 15000 });
  assert.deepEqual(await page.evaluate(() =>
    SPORTS_ON_FOOT.filter(n => !ACTIVITIES.some(a => a[0] === n))), [], 'every sport named is on the list');
});

app('an activity already in the diary keeps its numbers', async ({ open }) => {
  const page = await open();
  assert.equal(await page.evaluate(() => {
    day(DAY).steps = 15000;
    day(DAY).workouts.push({ name: 'Hiking, hills', type: 'cardio', mins: 120, met: 6.5, kj: 3600 });
    return dayNetSteps(DAY);
  }), 15000);
});

app('lifting opens on the general-session price, and hard work still costs more', async ({ open }) => {
  const page = await open();
  const lift = effort => page.evaluate(effort => {
    document.querySelectorAll('#run-type button').forEach(b => b.setAttribute('aria-pressed', b.dataset.rt === 'lift'));
    S.runLast = effort ? { 'lift.effort': effort } : {};
    renderModes(); showPane(); renderRunFields();
    el('rf-lmin').value = 60;
    const r = buildRun();
    return { net: r.kj / 4.184 / (3.5 * bodyKg() / 200 * 60), summary: r.summary };
  }, effort);
  const fresh = await lift();
  near(fresh.net, 2.5, 0.001, '3.5 METs, less the one resting');
  assert.equal(fresh.summary, '60 min, normal effort');
  near((await lift('hard')).net, 4, 0.001, 'hard is 5');
  near((await lift('heavy')).net, 5, 0.001, 'very hard is 6');
  near((await lift('moderate')).net, 2.5, 0.001, 'a remembered moderate opens on the new default');
});

app('only steps past what the activity setting covers are added', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const at = (neat, steps) => {
      S.profile.neat = neat; day(DAY).steps = steps;
      return dayTraining(DAY) / stepsKj(1000) * 1000;
    };
    return { desk: at(1.2, 12000), seated: at(1.35, 12000), feet: at(1.5, 12000), manual: at(1.7, 12000),
             under: at(1.35, 4000) };
  });
  for (const [k, want] of [['desk', 9500], ['seated', 7000], ['feet', 4500], ['manual', 2000], ['under', 0]])
    near(r[k], want, 0.01, k);
});

app('steps in a session come out before the setting is allowed for', async ({ open }) => {
  const page = await open();
  const extra = await page.evaluate(() => {
    S.profile.neat = 1.35;
    day(DAY).steps = 15000;
    day(DAY).workouts.push({ name: 'Easy run', type: 'run', mins: 50, steps: 8000, kj: 2500 });
    return dayExtraSteps(DAY);
  });
  assert.equal(extra, 2000);
});

app('a coached target takes in the steps it was measured on top of, once', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    S.profile.neat = 1.35;
    const now = todayISO();
    for (let i = 1; i <= 21; i++){
      const d = day(shiftISO(now, -i));
      d.steps = 8000;
      d.meals.lunch.push({ name: 'x', grams: 1, kj: 9000, p: 0, c: 0, f: 0 });
    }
    S.coach = { on: true, target: 9000, last: now, seedFixed: 1, history: [{ d: now, from: 8800, to: 9000 }] };
    const old = 9000 + stepsKj(8000);
    carryStepsIntoCoach();
    const once = S.coach.target;
    carryStepsIntoCoach();
    return { old, now: once + dayTraining(shiftISO(now, -1)), once, twice: S.coach.target };
  });
  near(r.now, r.old, 0.01, 'an ordinary day asks for what it did before');
  assert.equal(r.once, r.twice);
});

const finish = (page, how) => page.evaluate(how => {
  document.querySelector('#rf-fin [data-fin="' + how + '"]').click();
  const r = buildRun();
  return { kcal: r.kj / 4.184, climb: r.climb / 4.184, note: el('run-note').textContent,
           asked: !el('rf-fin-row').hidden, kg: bodyKg() };
}, how);

app('a climb costs what ACSM says, and coming back down returns part of it', async ({ open }) => {
  const page = await open();
  const flat = await fill(page, { dur: 50, pace: '5:00' });
  await fill(page, { dur: 50, pace: '5:00', gain: 250 });
  const up = await finish(page, 'up');
  near(up.kcal - flat.kcal, 0.0045 * 250 * up.kg, 0.1, 'uphill only pays for the whole climb');
  const back = await finish(page, 'back');
  near(back.climb / up.climb, 0.3, 0.03, 'a rolling 10 km gets about 70% of it back');
  near(back.kcal - flat.kcal, back.climb, 0.01, 'the note names what was added');
  assert.match(back.note, /way down/);
  assert.doesNotMatch(up.note, /way down/);
});

app('less comes back the steeper it gets, and never more than went in', async ({ open }) => {
  const page = await open();
  const s = await page.evaluate(() => [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.45, 2].map(descentShare));
  for (let i = 1; i < s.length; i++) assert.ok(s[i] <= s[i - 1] && s[i] >= 0 && s[i] <= 1, s.join(' '));
  near(s[3], 0.61, 0.02, '10%');
  near(s[4], 0.33, 0.02, '20%');
});

app('an interval session charges for the climb typed', async ({ open }) => {
  const page = await open();
  const flat = await fill(page, {}, 'workout');
  await fill(page, { gain: 200 }, 'workout');
  const up = await finish(page, 'up');
  near(up.kcal - flat.kcal, 0.0045 * 200 * up.kg, 0.1, 'all 200 m of it');
  await fill(page, { gain: 200, actual: flat.km / 2 }, 'workout');
  const cut = await finish(page, 'up');
  near(cut.kcal - flat.kcal / 2, 0.0045 * 200 * up.kg, 0.5, 'and still all of it when cut short');
});

app('the climb question appears with a climb, and starts over after saving', async ({ open }) => {
  const page = await open();
  await fill(page, {});
  assert.equal(await page.evaluate(() => el('rf-fin-row').hidden), true);
  await fill(page, { gain: 100 });
  assert.equal((await finish(page, 'up')).asked, true);
  assert.deepEqual(await page.evaluate(() => {
    el('run-save').click();
    const on = document.querySelector('#rf-fin [aria-pressed="true"]').dataset.fin;
    return [on, el('rf-fin-row').hidden, JSON.stringify(S.runLast).includes('.fin')];
  }), ['back', true, false]);
});
