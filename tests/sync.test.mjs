/* Sync. The app's own syncNow() runs against a server in this process, and two
   pages on that server are two devices on one account.

   The merge is two-way, per row, newest wins. Nearly everything that has gone
   wrong with it has been a row being called newer than it was, or a deletion
   that the other side never heard about — so most of what is asserted here is
   what a sync *sent*, not what it left behind. */

import { app, assert, boot, entry, iso, sync, FakeServer } from './lib.mjs';

const addDay = (page, offset, kcal = 600) => page.evaluate(([n, e]) => {
  day(shiftISO(todayISO(), n)).meals.lunch.push(e); save();
}, [offset, entry(kcal)]);
const addWeight = (page, offset, kg) => page.evaluate(([n, kg]) => {
  const d = shiftISO(todayISO(), n);
  S.weights = S.weights.filter(w => w.d !== d); S.weights.push({ d, kg }); save();
}, [offset, kg]);
const addFood = (page, name) => page.evaluate(n => {
  S.custom.push({ name: n, cat: 'Your foods', kj: 900, p: 10, f: 5, sat: 2, c: 30, sug: 5, fib: 3, na: 50, alc: 0, liquid: false });
  invalidateFoods(); save();
}, name);
const dayKeys = page => page.evaluate(() => Object.keys(S.days).sort());

/* ------------------------------------------------------------ first contact */

app('a first sync uploads everything, and recipes go up as rows', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0); await addDay(a, -1); await addWeight(a, 0, 76.4); await addFood(a, 'My bar');
  const r = await sync(a);
  assert.equal(r.pulled, 0);
  assert.equal(srv.keys('et_days').length, 2);
  assert.equal(srv.keys('et_weights').length, 1);
  assert.deepEqual(srv.keys('et_foods'), ['My bar']);
  assert.equal(srv.keys('et_recipes').length, 8, 'one row per recipe');
  const prof = srv.row('et_profile', 'u1');
  assert.ok(prof && prof.data.p.wt === 76.4);
  assert.ok(!('recipes' in prof.data), 'the profile no longer carries the recipe list');
});

app('an empty device pulls everything and pushes nothing over it', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0); await addDay(a, -1); await addWeight(a, -1, 77); await addFood(a, 'My bar');
  await sync(a);
  const before = JSON.stringify([...srv.t.et_days], null, 0);

  const b = await open({ server: srv, setup: false });
  srv.clear();
  await sync(b);
  assert.equal((await dayKeys(b)).length, 2);
  assert.equal(await b.evaluate(() => S.weights.length), 1);
  assert.equal(await b.evaluate(() => S.custom.length), 1);
  assert.equal(await b.evaluate(() => S.profile.wt), 76.4, 'the body comes back with the profile');
  assert.deepEqual(srv.deleted(), [], 'an empty device deletes nothing');
  assert.equal(JSON.stringify([...srv.t.et_days], null, 0), before, 'and leaves the rows as they were');
});

app('signing in on a new device brings back the body, the goal and the coach', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await a.evaluate(() => {
    S.profile.goal = 'gain';
    S.fav = ['Oats, rolled, uncooked'];
    S.coach = { on: true, target: 9000, last: todayISO(), seedFixed: 1,
                history: [{ d: todayISO(), from: 8800, to: 9000, rate: 0.1, want: 0.19, logged: 7 }] };
    save();
  });
  await sync(a);
  const before = JSON.stringify(srv.row('et_profile', 'u1'));

  /* A phone that has never run the app: it seeds its recipes, saves, and signs in. */
  const b = await open({ server: srv, setup: false });
  srv.clear();
  await sync(b);
  assert.equal(await b.evaluate(() => S.profile.wt), 76.4);
  assert.equal(await b.evaluate(() => S.profile.goal), 'gain');
  assert.deepEqual(await b.evaluate(() => S.fav), ['Oats, rolled, uncooked']);
  assert.equal(await b.evaluate(() => S.coach.on && S.coach.target), 9000, 'the coach and its base');
  assert.equal(await b.evaluate(() => S.coach.history.length), 1, 'and its history');
  assert.equal(JSON.stringify(srv.row('et_profile', 'u1')), before,
    'an untouched blank profile is not newer than the real one, and does not replace it');
  assert.ok(!srv.pushed().includes('et_profile:u1'));
});

app('a new device does not revert a shipped recipe that was edited on another', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await a.evaluate(() => {
    const r = S.recipes.find(x => x.name === 'Pad grapao');
    r.name = 'Pad grapao, hotter'; r.items[0].grams = 999; save();
  });
  await sync(a);

  const b = await open({ server: srv, setup: false });   // seeds its own pristine copy
  srv.clear();
  await sync(b);
  const got = await b.evaluate(() => S.recipes.filter(r => r.rid === 'b:Pad grapao').map(r => [r.name, r.items[0].grams]));
  assert.deepEqual(got, [['Pad grapao, hotter', 999]], "the edit wins over the seed");
  assert.deepEqual(srv.pushed().filter(k => k.startsWith('et_recipes')), [], 'and nothing seeded is uploaded over it');
  assert.equal(await b.evaluate(() => S.recipes.length), 8);
});

/* -------------------------------------------- what counts as a change, and when */

app('a relaunch followed by one edit uploads that one row', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  for (const n of [0, -1, -2, -3]) await addDay(a, n);
  await addWeight(a, 0, 76.4); await addFood(a, 'My bar');
  await sync(a);

  await boot(a, { reload: true, server: srv });
  srv.clear();
  await addDay(a, -1, 300);
  await sync(a);
  const yesterday = await iso(a, -1);
  assert.deepEqual(srv.pushed(), ['et_days:' + yesterday],
    'the snapshot is primed from what was loaded, so only the edited day counts as changed');
});

app('a relaunch with no edit uploads nothing', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0); await addWeight(a, 0, 76.4);
  await sync(a);
  await boot(a, { reload: true, server: srv });
  srv.clear();
  await a.evaluate(() => save());          // a save with nothing behind it
  await sync(a);
  assert.deepEqual(srv.pushed(), []);
});

app('rows that were pulled are not sent straight back', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0); await addDay(a, -1); await addWeight(a, 0, 76.4); await addFood(a, 'My bar');
  await sync(a);
  const stamp = srv.row('et_days', await iso(a)).updated_at;

  const b = await open({ server: srv, setup: false });
  await sync(b);
  srv.clear();
  await sync(b);
  assert.deepEqual(srv.pushed(), [], 'a pulled row is not an edited one');
  assert.equal(srv.row('et_days', await iso(b)).updated_at, stamp, 'and its timestamp is still the one its author gave it');
  assert.equal(await b.evaluate(d => new Date(S.days[d].u).toISOString(), await iso(b)), stamp);
});

app('finishing a sync does not book another one', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0);
  await a.evaluate(() => { window.__booked = 0; });
  await sync(a);
  assert.equal(await a.evaluate(() => window.__booked), 0,
    'the end of a sync writes the state down without calling it an edit');
});

app('left alone after one edit, the app syncs once and then stops', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  /* the real timer back, shortened, so the loop would show itself */
  await a.evaluate(() => {
    window.scheduleSync = () => { clearTimeout(window.__t); window.__t = setTimeout(() => syncNow(), 60); };
  });
  await addDay(a, 0);
  await a.waitForTimeout(1200);
  assert.equal(srv.reads(), 1, 'one edit used to set it syncing every four seconds for as long as it stayed open');
});

/* --------------------------------------------------------------- newest wins */

app('different rows edited on two devices both survive', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, -2); await sync(a);
  const b = await open({ server: srv, setup: false }); await sync(b);

  await addDay(a, 0, 400); await addDay(b, -1, 500);
  await sync(a); await sync(b); await sync(a);
  assert.equal((await dayKeys(a)).length, 3);
  assert.deepEqual(await dayKeys(a), await dayKeys(b));
});

app('the same row edited on both keeps the later edit', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0, 400); await sync(a);
  const b = await open({ server: srv, setup: false }); await sync(b);

  await addDay(a, 0, 111);
  await b.waitForTimeout(15);
  await addDay(b, 0, 222);                 // later
  await sync(a); await sync(b); await sync(a);
  const kj = p => p.evaluate(() => S.days[todayISO()].meals.lunch.map(e => Math.round(e.kj / 4.184)));
  assert.deepEqual(await kj(a), [400, 222]);
  assert.deepEqual(await kj(b), [400, 222]);
});

app('a device that was closed for a week does not overwrite what changed meanwhile', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, -3, 400); await sync(a);
  const b = await open({ server: srv, setup: false }); await sync(b);

  /* A carries on; B is shut. */
  await a.waitForTimeout(15);
  await addDay(a, -3, 999); await sync(a);

  /* B is opened offline, edits something unrelated, and only then syncs. */
  await boot(b, { reload: true, server: srv });
  await addDay(b, 0, 250);
  srv.clear();
  await sync(b);
  const old = await iso(b, -3);
  assert.deepEqual(srv.pushed(), ['et_days:' + (await iso(b))], 'B sends the day it edited and nothing else');
  assert.equal(await b.evaluate(d => S.days[d].meals.lunch.length, old), 2, "and takes A's newer copy of the other");
  assert.equal(srv.row('et_days', old).data.meals.lunch.length, 2, 'which is still what the server holds');
});

/* ------------------------------------------------------------------ deleting */

app('a deleted weigh-in is removed from the server and stays gone', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addWeight(a, -9, 85); await addWeight(a, 0, 76.4); await sync(a);
  const bad = await iso(a, -9);

  await a.evaluate(d => { markGone('weight', d); S.weights = S.weights.filter(w => w.d !== d); save(); }, bad);
  srv.clear();
  await sync(a);
  assert.deepEqual(srv.deleted(), ['et_weights:' + bad]);
  assert.deepEqual(srv.keys('et_weights'), [await iso(a)]);
  await sync(a); await sync(a);
  assert.deepEqual(await a.evaluate(() => S.weights.map(w => w.kg)), [76.4], 'it used to come back ten seconds later');
});

app('a deleted food is removed from the server and stays gone', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addFood(a, 'Keep'); await addFood(a, 'Junk'); await sync(a);
  await a.evaluate(() => {
    const i = S.custom.findIndex(f => f.name === 'Junk');
    markGone('food', 'Junk'); S.custom.splice(i, 1); invalidateFoods(); save();
  });
  await sync(a); await sync(a);
  assert.deepEqual(srv.keys('et_foods'), ['Keep']);
  assert.deepEqual(await a.evaluate(() => S.custom.map(f => f.name)), ['Keep']);
});

app('a second device that still holds a deleted row drops it instead of pushing it back', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addWeight(a, -9, 85); await addWeight(a, 0, 76.4); await addFood(a, 'Junk'); await sync(a);
  const b = await open({ server: srv, setup: false }); await sync(b);
  const bad = await iso(a, -9);

  await a.evaluate(d => {
    markGone('weight', d); S.weights = S.weights.filter(w => w.d !== d);
    markGone('food', 'Junk'); S.custom = S.custom.filter(f => f.name !== 'Junk'); invalidateFoods(); save();
  }, bad);
  await sync(a);

  srv.clear();
  await sync(b);
  assert.deepEqual(await b.evaluate(() => S.weights.map(w => w.kg)), [76.4]);
  assert.deepEqual(await b.evaluate(() => S.custom.map(f => f.name)), []);
  assert.deepEqual(srv.pushed().filter(k => /weights|foods/.test(k)), [], 'the note travelled in the profile, and B honoured it');
  assert.deepEqual(srv.keys('et_weights'), [await iso(a)]);
});

app('entering something again after deleting it is a new entry, not a ghost', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addWeight(a, -2, 85); await sync(a);
  const d = await iso(a, -2);
  await a.evaluate(d => { markGone('weight', d); S.weights = S.weights.filter(w => w.d !== d); save(); }, d);
  await sync(a);
  await a.waitForTimeout(15);
  await addWeight(a, -2, 76.9);
  await sync(a); await sync(a);
  assert.deepEqual(await a.evaluate(() => S.weights.map(w => w.kg)), [76.9]);
  assert.equal(srv.row('et_weights', d).kg, 76.9);
});

app('a deleted recipe is flagged on the server and not pulled back', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await a.evaluate(() => {
    S.recipes.push({ name: 'Mine', servings: 1, items: [], method: [], mods: [], kj: 500, p: 10, f: 5, c: 20,
                     totalG: 200, serveG: 200, m: {} });
    save();
  });
  await sync(a);
  const rid = await a.evaluate(() => S.recipes.find(r => r.name === 'Mine').rid);
  assert.ok(srv.row('et_recipes', rid));

  await a.evaluate(rid => {
    markGone('recipe', rid); S.recipes = S.recipes.filter(r => r.rid !== rid); save();
  }, rid);
  await sync(a); await sync(a);
  assert.equal(srv.row('et_recipes', rid).deleted, true, 'kept as a row, flagged');
  assert.equal(await a.evaluate(() => S.recipes.some(r => r.name === 'Mine')), false);

  const b = await open({ server: srv, setup: false }); await sync(b);
  assert.equal(await b.evaluate(() => S.recipes.some(r => r.name === 'Mine')), false, 'a new device never sees it');
  assert.equal(await b.evaluate(() => S.recipes.length), 8);
});

/* -------------------------------------------------------- recipes and profile */

app('an account from before recipes were rows is migrated on its first sync', async ({ open, server }) => {
  const srv = server();
  srv.put('et_profile', { user_id: 'u1', updated_at: new Date(Date.now() - 864e5).toISOString(), data: {
    p: { sex: 'm', age: 37, ht: 192, wt: 73.9, onboarded: true }, fav: [], recent: [],
    coach: { on: false, target: null, last: null, history: [] },
    recipes: [
      { name: 'Zac Protein Yoghurt', servings: 1, items: [], method: [], mods: [], kj: 800, p: 20, f: 2, c: 10, totalG: 250, serveG: 250, m: {} },
      { name: 'Pad grapao', bi: 'Pad grapao', servings: 2, items: [], method: [], mods: [], kj: 900, p: 30, f: 10, c: 40, totalG: 456, serveG: 228, m: {} },
    ] } });
  const a = await open({ server: srv, setup: false });
  await sync(a);
  const names = await a.evaluate(() => S.recipes.map(r => r.name).sort());
  assert.ok(names.includes('Zac Protein Yoghurt'), 'the recipe that existed only in the profile is adopted');
  assert.equal(names.length, 9);
  assert.equal(new Set(names).size, 9, 'and the shipped one is not doubled');
  assert.equal(srv.keys('et_recipes').length, 9, 'all of them written as rows');
  await sync(a);
  assert.equal(await a.evaluate(() => S.recipes.length), 9, 'a second sync adds nothing');
});

app('setting up before signing in on a reinstall does not lose recipes, days or weigh-ins', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addDay(a, 0); await addWeight(a, 0, 76.4);
  await a.evaluate(() => {
    S.recipes.push({ name: 'Mine', servings: 1, items: [], method: [], mods: [], kj: 500, p: 10, f: 5, c: 20, totalG: 200, serveG: 200, m: {} });
    save();
  });
  await sync(a);

  /* The reinstall: an empty device goes through setup first, then signs in. */
  const b = await open({ server: srv });           // setup applies a body, stamped now
  await sync(b);
  assert.ok(await b.evaluate(() => S.recipes.some(r => r.name === 'Mine')), 'recipes are rows, so they come back');
  assert.equal((await dayKeys(b)).length, 1);
  assert.equal(await b.evaluate(() => S.weights.length), 1);
  assert.equal(srv.keys('et_recipes').length, 9);
});

app('setting up before signing in on a reinstall keeps the settings already on the server', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await a.evaluate(() => {
    S.profile.goal = 'gain';
    S.coach = { on: true, seedFixed: 1, target: 9000, last: todayISO(), history: [{ d: todayISO(), from: 8800, to: 9000, rate: 0, want: 0, logged: 7 }] };
    save();
  });
  await sync(a);
  const b = await open({ server: srv });         // goes through setup first: a newer profile, goal 'lean'
  await b.evaluate(() => { day(todayISO()).meals.lunch.push({ name: 'Eaten before signing in', kj: 2000, p: 20, f: 10, c: 60, grams: 300, m: {} }); save(); });
  await sync(b);
  assert.equal(srv.row('et_profile', 'u1').data.p.goal, 'gain');
  assert.equal(srv.row('et_profile', 'u1').data.coach.on, true);
  assert.equal(srv.row('et_profile', 'u1').data.coach.history.length, 1);
  assert.equal(await b.evaluate(() => S.profile.goal), 'gain', 'the account\'s settings arrive on the new device');
  assert.equal(await b.evaluate(() => S.coach.target), 9000);
  assert.equal(await b.evaluate(() => S.days[todayISO()].meals.lunch.length), 1, 'what was logged before signing in is kept');
  assert.ok(srv.keys('et_days').includes(await iso(b)), 'and uploaded');
});

app('once a device has synced, its later changes to the settings win as before', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv }); await sync(a);
  const b = await open({ server: srv }); await sync(b);
  await b.waitForTimeout(15);
  await b.evaluate(() => { S.profile.goal = 'cut'; save(); });
  await sync(b);
  assert.equal(srv.row('et_profile', 'u1').data.p.goal, 'cut');
  await sync(a);
  assert.equal(await a.evaluate(() => S.profile.goal), 'cut');
});

app('an account with no body on it yet is filled from the device that signs in', async ({ open, server }) => {
  const srv = server();
  srv.put('et_profile', { user_id: 'u1', data: { p: { unit: 'kcal' }, coach: { on: false, target: null, history: [] } },
                          updated_at: new Date(Date.now() - 86400000).toISOString() });
  const a = await open({ server: srv });
  await sync(a);
  assert.ok(+srv.row('et_profile', 'u1').data.p.wt > 0, 'a blank profile on the server does not wipe a real setup');
  assert.ok(+(await a.evaluate(() => S.profile.wt)) > 0);
});

app('a deletion made offline still reaches other devices when the server profile is newer', async ({ open, server }) => {
  const srv = server(), a = await open({ server: srv });
  await addWeight(a, -9, 85); await addWeight(a, 0, 76.4); await sync(a);
  const b = await open({ server: srv, setup: false }); await sync(b);
  const c = await open({ server: srv, setup: false }); await sync(c);   // a third device, holding the row
  const bad = await iso(a, -9);

  await a.evaluate(d => { markGone('weight', d); S.weights = S.weights.filter(w => w.d !== d); save(); }, bad);
  await b.waitForTimeout(15);
  await b.evaluate(() => { S.profile.goal = 'gain'; save(); });   // B changes the profile later
  await sync(b);                                                   // …and uploads it first
  await sync(a);                                                   // A takes B's profile, and owes its note
  const prof = srv.row('et_profile', 'u1').data;
  assert.ok(prof.weightGone && prof.weightGone[bad], 'the note is on the server for other devices to read');
  assert.equal(prof.p.goal, 'gain', 'and B\'s change went up with it, not A\'s older settings');
  assert.equal(await a.evaluate(() => S.profile.goal), 'gain');
  assert.ok(!srv.keys('et_weights').includes(bad));

  await sync(c);
  assert.ok(!(await c.evaluate(() => S.weights.map(w => w.d))).includes(bad), 'the third device drops its copy');
  assert.ok(!srv.keys('et_weights').includes(bad), 'rather than pushing it back');

  srv.clear(); await sync(a); await sync(b); await sync(c);
  assert.deepEqual(srv.pushed(), [], 'and with the note delivered, nobody has anything left to send');
});

/* ---------------------------------------------------------------- the server */

app('the fake server behaves like the one it stands in for', async () => {
  const s = new FakeServer();
  s.handle('et_weights', { method: 'POST', body: [{ user_id: 'u1', d: '2026-01-01', kg: 80 }] });
  s.handle('et_weights', { method: 'POST', body: [{ user_id: 'u1', d: '2026-01-01', kg: 81 }] });
  assert.equal(s.handle('et_weights?select=*').length, 1, 'an upsert on the primary key');
  assert.equal(s.row('et_weights', '2026-01-01').kg, 81);
  s.handle('et_weights?user_id=eq.u1&d=eq.2026-01-01', { method: 'DELETE' });
  assert.equal(s.keys('et_weights').length, 0, 'user_id=eq. is not mistaken for d=eq.');
});

app('a renamed food does not come back under its old name', async ({ open, server }) => {
  const srv = server();
  const a = await open({ server: srv });
  await a.evaluate(async () => {
    S.custom.push({ id: 'c0', name: 'Cream cheese', cat: 'Your foods', kj: 403, p: 10, f: 4, sat: 2, c: 5, sug: 4, fib: 0, na: 300, alc: 0 });
    S.fav = ['Cream cheese'];
    invalidateFoods(); save(); await syncNow();
    openCustom(0);
  });
  await a.fill('#c-name', 'Bulls cottage');
  await a.click('#c-save');
  await a.evaluate(() => syncNow());
  const b = await open({ server: srv });
  await b.evaluate(() => syncNow());
  for (const p of [a, b]) assert.deepEqual(await p.evaluate(() => S.custom.map(f => f.name)), ['Bulls cottage']);
  assert.deepEqual(await a.evaluate(() => S.fav), ['Bulls cottage']);
  assert.deepEqual([...srv.t.et_foods.keys()], ['Bulls cottage']);
});
