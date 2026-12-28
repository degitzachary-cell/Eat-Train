/* Two accounts on one device. Signing out leaves the diary where it is, so
   everything here is about the next account not taking it for its own. */

import { app, assert, entry, sync, boot, FakeServer } from './lib.mjs';

/* One page, an account each for Ann and Bob, and a way to change which. */
async function shared(open, opts = {}) {
  const acct = { ann: new FakeServer(), bob: new FakeServer() };
  const at = { who: 'ann' };
  const both = new FakeServer();
  both.handle = (p, o) => (at.gate ? at.gate.then(() => acct[at.who].handle(p, o)) : acct[at.who].handle(p, o));
  const page = await open({ server: both, ...opts });
  const as = who => { at.who = who; return page.evaluate(w => { auth = { access_token: 't', user_id: w, email: w + '@example.com' }; }, who); };
  await as('ann');
  return { page, acct, as, at, both };
}
const eat = (page, name) => page.evaluate(([e, n]) => { day(todayISO()).meals.lunch.push({ ...e, name: n }); save(); }, [entry(), name]);
const lunch = page => page.evaluate(() => dayRO(todayISO()).meals.lunch.map(x => x.name));
const body = page => page.evaluate(() => { Object.assign(S.profile, { sex: 'f', age: 30, ht: 165, wt: 60, onboarded: true }); save(); closeOnboard(); });

app('a second account gets none of the first one\'s diary, and the first gets it all back', async ({ open }) => {
  const { page, acct, as } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  await eat(page, 'Ann unsynced');
  await as('bob'); acct.ann.clear(); await sync(page);
  assert.deepEqual(await lunch(page), []);
  assert.deepEqual(acct.bob.keys('et_days'), []);
  assert.equal(await page.evaluate(() => S.profile.wt), null, 'nor their body');
  assert.equal(await page.evaluate(() => obStep + document.getElementById('onboard').hidden), 'youfalse', 'so it is asked for');
  await body(page); await eat(page, 'Bob soup'); await sync(page);
  assert.equal(acct.bob.keys('et_days').length, 1);
  assert.deepEqual(acct.ann.pushed(), []);
  await as('ann'); await sync(page);
  assert.deepEqual(await lunch(page), ['Ann toast', 'Ann unsynced']);
  assert.equal(acct.ann.row('et_days', acct.ann.keys('et_days')[0]).data.meals.lunch.length, 2, 'and it has gone up');
  await as('bob'); await sync(page);
  assert.deepEqual(await lunch(page), ['Bob soup']);
});

app('what was logged before a first sign-in is still kept and uploaded', async ({ open }) => {
  const { page, acct } = await shared(open);
  await eat(page, 'Guest toast'); await sync(page);
  assert.deepEqual(await lunch(page), ['Guest toast']);
  assert.equal(acct.ann.keys('et_days').length, 1);
});

app('a device last synced before the owner was recorded is told apart by its rows', async ({ open }) => {
  const { page, acct, as } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  const forget = () => page.evaluate(() => { delete S.owner; persist(); });
  await forget(); await sync(page);
  assert.deepEqual(await lunch(page), ['Ann toast'], 'the same account carries on');
  await forget(); await as('bob'); await sync(page);
  assert.deepEqual(await lunch(page), []);
  assert.deepEqual(acct.bob.keys('et_days'), []);
  assert.ok(await page.evaluate(() => localStorage.getItem(shelf('unknown')).includes('Ann toast')), 'set aside, not lost');
});

app('the switch survives a relaunch', async ({ open }) => {
  const { page, as, both } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  await as('bob'); await sync(page); await body(page); await eat(page, 'Bob soup'); await sync(page);
  await boot(page, { reload: true, server: both });
  assert.deepEqual(await lunch(page), ['Bob soup']);
  await as('ann'); await sync(page);
  assert.deepEqual(await lunch(page), ['Ann toast']);
});

app('with no room to set a diary aside, nothing is lost and nothing is uploaded', async ({ open }) => {
  const { page, acct, as } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  await as('bob');
  const msg = await page.evaluate(async () => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k.startsWith(KEY + '.')) throw new Error('quota'); return real.call(this, k, v); };
    try { await syncNow(); return ''; } catch (e) { return e.message; } finally { Storage.prototype.setItem = real; }
  });
  assert.match(msg, /another account/);
  assert.deepEqual(await lunch(page), ['Ann toast']);
  assert.ok(await page.evaluate(() => localStorage.getItem(KEY).includes('Ann toast')));
  assert.deepEqual(acct.bob.pushed(), []);
});

app('an answer that arrives after someone else has signed in is dropped', async ({ open }) => {
  const { page, acct, as, at } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  let release; at.gate = new Promise(r => { release = r; });
  const late = page.evaluate(() => syncNow().then(() => 'done', e => e.message));
  await as('bob');
  at.gate = null; release();
  assert.equal(await late, 'Not signed in');
  assert.deepEqual(acct.bob.pushed(), []);
  await sync(page);
  assert.deepEqual(await lunch(page), []);
});

app('a backup restored while signed in belongs to that account', async ({ open }) => {
  const { page, acct, as } = await shared(open);
  await eat(page, 'Ann toast'); await sync(page);
  const backup = await page.evaluate(() => backupText());
  await as('bob'); await sync(page); await body(page);
  await page.evaluate(b => restore(b), backup); await sync(page);
  assert.deepEqual(await lunch(page), ['Ann toast']);
  assert.equal(acct.bob.keys('et_days').length, 1);
});
