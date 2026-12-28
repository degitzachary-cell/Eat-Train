/* Start-up. Everything in here exists because of one fault: a line that threw
   only once a certain key existed in the saved state, which was after the first
   sync on the build that introduced it. Every check at the time started from
   an empty state, so none could reach it, and the people who met it got a
   blank screen at launch. The rule it left behind is the first test below:
   boot from a state that has history. */

import { app, assert, boot, entry, iso, KEY } from './lib.mjs';

/* A state with every key the app has ever written, populated. */
async function lived(page) {
  const [t, y, old] = [await iso(page), await iso(page, -1), await iso(page, -20)];
  return page.evaluate(([t, y, old, e]) => {
    const s = JSON.parse(JSON.stringify(S));
    s.days[t] = { meals: { breakfast: [e], lunch: [], dinner: [e], snack: [] },
                  water: [{ ml: 250, at: '8:00 am' }], steps: 9000,
                  workouts: [{ type: 'run', name: 'Easy run', mins: 40, kj: 1800 }], u: 1 };
    s.days[y] = { meals: { breakfast: [e], lunch: [e], dinner: [], snack: [] }, workouts: [], steps: 0, u: 1 };
    s.weights = [{ d: old, kg: 77.2, bf: 14, u: 1 }, { d: y, kg: 76.4, bf: 13.5, smm: 39, smmUnit: 'pct', u: 1 }];
    s.custom = [{ name: 'My bar', cat: 'Your foods', kj: 1500, p: 20, f: 10, sat: 4, c: 40, sug: 20,
                  fib: 5, na: 100, alc: 0, liquid: false, serves: [{ label: 'bar', g: 60 }], u: 1 }];
    s.fav = ['My bar']; s.recent = ['My bar'];
    s.mealUse = { breakfast: { 'My bar': { n: 4, t: Date.now() } } };
    s.recipeGone = { 'r:gone': Date.now() };
    s.weightGone = { [old]: 1 };
    s.foodGone = { 'Old food': Date.now() };
    s.coach = { on: true, target: 9000, last: y, history: [{ d: y, from: 8800, to: 9000, rate: -0.3, want: -0.26, logged: 6 }] };
    s.imported = []; s.offRoute = 'v3 product'; s.lastSync = Date.now();
    s.profileU = 1;
    return s;
  }, [t, y, old, null]).then(s => s);
}

app('a fresh install draws, and stops at the sign-in gate', async ({ open }) => {
  const page = await open({ setup: false });
  assert.equal(await page.evaluate(() => S.profile.onboarded), false);
  assert.equal(await page.evaluate(() => !document.getElementById('onboard').hidden), true);
  assert.equal(await page.evaluate(() => S.recipes.length), 8, 'the shipped recipes are seeded on first load');
});

app('a state with every key populated boots and draws its meals', async ({ open }) => {
  const seedPage = await open();
  const state = await lived(seedPage);
  /* the entries have to be real ones */
  const e = entry();
  for (const d of Object.values(state.days))
    for (const m of Object.keys(d.meals)) d.meals[m] = d.meals[m].map(() => e);
  const page = await open({ state });
  assert.match(await page.evaluate(() => document.getElementById('d-sub').textContent), /\d/);
  assert.ok(await page.evaluate(() => document.getElementById('meals').innerHTML.length > 0), 'meals were rendered');
  assert.equal(await page.evaluate(() => Math.round(dayTotals(todayISO()).kj)), Math.round(e.kj * 2));
});

app('every tab and sub-tab renders from that state', async ({ open }) => {
  const seedPage = await open();
  const state = await lived(seedPage);
  const e = entry();
  for (const d of Object.values(state.days))
    for (const m of Object.keys(d.meals)) d.meals[m] = d.meals[m].map(() => e);
  const page = await open({ state });
  const visited = await page.evaluate(() => {
    const seen = [];
    ['today', 'train', 'recipes', 'trends', 'body'].forEach(v => {
      switchView(v);
      const bar = document.getElementById('sub-' + v);
      const subs = bar ? [...bar.querySelectorAll('[data-sub]')].map(b => b.dataset.sub) : [null];
      subs.forEach(sub => { if (sub) setSub(v, sub); renderAll(); seen.push(v + (sub ? '/' + sub : '')); });
    });
    return seen;
  });
  assert.equal(visited.length, 14, 'three under Today, three under Train, Recipes, three under Progress, four under Me');
});

app('a relaunch reads back what was saved', async ({ open }) => {
  const page = await open();
  const today = await iso(page);
  await page.evaluate(e => { day(todayISO()).meals.lunch.push(e); save(); }, entry(500));
  await boot(page, { reload: true });
  assert.equal(await page.evaluate(d => S.days[d].meals.lunch.length, today), 1);
  assert.equal(await page.evaluate(() => S.profile.wt), 76.4);
});

app('a state from before recipes had ids is migrated once, without duplicates', async ({ open }) => {
  const seedPage = await open();
  const state = await seedPage.evaluate(() => {
    const s = JSON.parse(JSON.stringify(S));
    s.recipes.forEach(r => { delete r.rid; delete r.u; });
    s.recipes.push({ name: 'Mine', servings: 1, items: [], method: [], mods: [], kj: 500, p: 10, f: 5,
                     c: 20, totalG: 200, serveG: 200, m: {} });
    return s;
  });
  const page = await open({ state });
  const r = await page.evaluate(() => S.recipes.map(x => [x.name, x.rid]));
  assert.equal(r.length, 9);
  assert.ok(r.every(([, rid]) => typeof rid === 'string' && rid.length > 2), 'every recipe has an id');
  assert.equal(new Set(r.map(([, rid]) => rid)).size, 9, 'and no two share one');
  assert.ok(r.filter(([n]) => n !== 'Mine').every(([, rid]) => rid.startsWith('b:')), 'shipped recipes are b:<name>');
  assert.ok(r.find(([n]) => n === 'Mine')[1].startsWith('r:'), 'your own are r:<random>');
});

app('a shipped recipe that has gone missing is put back', async ({ open }) => {
  const seedPage = await open();
  const state = await seedPage.evaluate(() => {
    const s = JSON.parse(JSON.stringify(S));
    s.recipes = s.recipes.filter(r => r.name !== 'Dan dan mian');
    return s;
  });
  const page = await open({ state });
  assert.equal(await page.evaluate(() => S.recipes.filter(r => r.name === 'Dan dan mian').length), 1);
  assert.equal(await page.evaluate(() => S.recipes.length), 8);
});

app('drawing the charts does not create empty days', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { switchView('trends'); renderAll(); switchView('today'); renderAll(); });
  assert.deepEqual(await page.evaluate(() => Object.keys(S.days)), [], 'reading a day is not writing one');
});

app('the storage keys are the ones existing installs use', async ({ open }) => {
  const page = await open();
  assert.equal(await page.evaluate(() => KEY), KEY);
  assert.equal(await page.evaluate(() => AUTH_KEY), 'eatandtrain.auth');
  assert.ok(await page.evaluate(k => localStorage.getItem(k) !== null, KEY));
});
