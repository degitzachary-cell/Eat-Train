/* Reminders: turning them on, what is sent to the server, and what a push and
   a tap on one do.

   Served over http, because a page opened from disk has no service worker.
   Chromium here cannot reach a real push service, so subscribing is stood in
   for; the worker's own handling of a push is the real thing, delivered
   through the browser's debugging protocol. What is due and when is decided in
   the database, by et_push_due() in tools/sql/et_push.sql, and is not covered
   here. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT, BODY, KEY } from './lib.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png',
                '.webmanifest': 'application/manifest+json' };
let browser, srv, url;
before(async () => {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  srv = http.createServer((q, r) => {
    const f = path.join(ROOT, path.basename(new URL(q.url, 'http://x').pathname) || 'index.html');
    if (!fs.existsSync(f) || !TYPES[path.extname(f)]) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] }); r.end(fs.readFileSync(f));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${srv.address().port}/`;
});
after(async () => { await browser?.close(); srv?.closeAllConnections(); srv?.close(); });

/* A phone, signed in and set up, with a stand-in push service. `calls` is
   everything the page sent to et_push and et-push. */
function phone(name, fn, { signedIn = true, answer = 'granted', ua } = {}) {
  test(name, async () => {
    const ctx = await browser.newContext({ viewport: { width: 414, height: 896 }, ...(ua ? { userAgent: ua } : {}),
                                           timezoneId: 'Australia/Melbourne' });
    const calls = [], errors = [], net = { down: false };
    await ctx.route(u => u.hostname !== '127.0.0.1', r => {
      const q = r.request(), u = new URL(q.url());
      if (net.down || !u.hostname.endsWith('supabase.co')) return r.abort();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
                     'access-control-allow-methods': '*' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
      if (/et[_-]push/.test(u.pathname)) {
        calls.push({ method: q.method(), path: u.pathname + decodeURIComponent(u.search), body: q.postDataJSON(),
                     bearer: q.headers().authorization });
        if (q.method() === 'GET') return r.fulfill({ json: { key: 'BAEC' }, headers: cors });
      }
      return r.fulfill({ json: [], headers: cors });
    });
    await ctx.addInitScript(([key, body, signedIn, answer, ua]) => {
      if (location.protocol === 'about:') return;                  // the blank page before the app
      if (!localStorage.getItem('__seeded')) {
        localStorage.setItem('__seeded', '1');
        localStorage.setItem(key, JSON.stringify({ profile: body }));
        if (signedIn) localStorage.setItem('eatandtrain.auth', JSON.stringify(
          { access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 36e5, user_id: 'u1', email: 'a@example.com' }));
      }
      if (ua) { delete window.PushManager; return; }
      window.__perm = localStorage.getItem('__perm') || 'default';
      Object.defineProperty(Notification, 'permission', { get: () => window.__perm });
      Notification.requestPermission = async () => {
        localStorage.setItem('__perm', answer); return (window.__perm = answer);
      };
      const sub = n => ({ endpoint: 'https://web.push.apple.com/' + n,
        toJSON: () => ({ keys: { p256dh: 'P' + n, auth: 'A' + n } }),
        unsubscribe: async () => { localStorage.removeItem('__sub'); return true; } });
      PushManager.prototype.getSubscription = async () => {
        const n = localStorage.getItem('__sub'); return n ? sub(n) : null; };
      PushManager.prototype.subscribe = async () => {
        const n = 1 + (+localStorage.getItem('__n') || 0);
        localStorage.setItem('__n', n); localStorage.setItem('__sub', n); return sub(n); };
    }, [KEY, BODY, signedIn, answer, ua || null]);
    ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
    const launch = async (hash = '') => {
      const p = await ctx.newPage(); await p.goto(url + hash);
      await p.waitForFunction(() => document.getElementById('d-sub').textContent.trim() !== '—');
      return p;
    };
    try { await fn({ ctx, launch, calls, net }); assert.deepEqual(errors, []); }
    finally { await ctx.close(); }
  });
}
const card = p => p.evaluate(() => document.getElementById('push-body').textContent);
const me = p => p.evaluate(() => { switchView('body'); setSub('body', 'remind'); });
const until = async (f, why) => {
  for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 30)); }
  assert.fail(why);
};
const rows = calls => calls.filter(c => c.method === 'POST' && c.path.includes('/rest/')).map(c => c.body[0]);
async function turnOn(p, calls) {
  await me(p); await p.click('#push-on');
  await p.waitForSelector('#push-off');
  await until(() => rows(calls).length === 1, 'nothing reached the server');
}

phone('turning reminders on sends this phone, its zone and the times', async ({ launch, calls }) => {
  const p = await launch(); await turnOn(p, calls);
  const { updated_at, ...row } = rows(calls)[0];
  assert.deepEqual(row, { endpoint: 'https://web.push.apple.com/1', p256dh: 'P1', auth: 'A1', tz: 'Australia/Melbourne',
    breakfast: '09:00', lunch: '13:30', dinner: '20:00', weigh: '07:00', weigh_dow: null });
});

phone('a changed time goes up, and Off is sent as nothing', async ({ launch, calls }) => {
  const p = await launch(); await turnOn(p, calls);
  await p.selectOption('[data-push=breakfast]', '07:30');
  await until(() => rows(calls).length === 2, 'the change was not sent');
  await p.selectOption('[data-push=weigh_dow]', '0');
  await until(() => rows(calls).length === 3, 'the day was not sent');
  await p.selectOption('[data-push=weigh]', '');
  await until(() => rows(calls).length === 4, 'the change was not sent');
  const r = rows(calls);
  assert.equal(r[1].breakfast, '07:30'); assert.equal(r[2].weigh_dow, 0); assert.equal(r[3].weigh, null);
  assert.equal(await p.locator('[data-push=weigh_dow]').isVisible(), false);
});

phone('a time set with no signal goes up on the next launch', async ({ launch, calls, net }) => {
  let p = await launch(); await turnOn(p, calls);
  net.down = true;
  await p.selectOption('[data-push=lunch]', '12:00');
  await p.waitForFunction(() => /Saved here/.test((document.getElementById('toast') || {}).textContent));
  await p.close(); net.down = false;
  p = await launch();
  await until(() => rows(calls).length === 2, 'the launch sent nothing');
  assert.equal(rows(calls)[1].lunch, '12:00');
});

phone('an address the phone replaced is swapped on the server at launch', async ({ launch, calls }) => {
  let p = await launch(); await turnOn(p, calls);
  await p.evaluate(() => localStorage.setItem('__sub', '7')); await p.close();
  p = await launch();
  await until(() => calls.some(c => c.method === 'DELETE'), 'the old address was left behind');
  assert.equal(rows(calls)[1].endpoint, 'https://web.push.apple.com/7');
  assert.match(calls.find(c => c.method === 'DELETE').path, /endpoint=eq\.https:\/\/web\.push\.apple\.com\/1$/);
});

phone('signing out takes the phone off the list, with the session it still had', async ({ launch, calls }) => {
  const p = await launch(); await turnOn(p, calls);
  await p.click('[data-v="body"]'); await p.click('#acct-card'); await p.click('#sync-out');
  await until(() => calls.some(c => c.method === 'DELETE'), 'the row was left on the server');
  assert.equal(calls.find(c => c.method === 'DELETE').bearer, 'Bearer tok');
  await until(() => p.evaluate(() => !localStorage.getItem('__sub')), 'still subscribed');
  assert.equal(await p.evaluate(() => localStorage.getItem('eatandtrain.push')), null);
});

phone('refusing permission leaves reminders off and says where to change it', async ({ launch, calls }) => {
  const p = await launch(); await me(p); await p.click('#push-on');
  await p.waitForFunction(() => /blocked/.test(document.getElementById('push-body').textContent));
  assert.equal(calls.length, 0);
}, { answer: 'denied' });

phone('a failure while turning on ends up off, not half on', async ({ launch, net }) => {
  const p = await launch(); await me(p); net.down = true; await p.click('#push-on');
  await p.waitForFunction(() => /Could not turn/.test((document.getElementById('toast') || {}).textContent));
  assert.ok(await p.locator('#push-on').isEnabled());
  assert.equal(await p.evaluate(() => localStorage.getItem('eatandtrain.push')), null);
});

phone('signed out, the card asks for a sign-in', async ({ launch }) => {
  assert.match(await card(await launch()), /need an account/);
}, { signedIn: false });

phone('in Safari on an iPhone the card says to add it to the home screen', async ({ launch }) => {
  assert.match(await card(await launch()), /Add to Home Screen/);
}, { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1' });

phone('a tapped reminder opens on the thing it was about', async ({ launch }) => {
  let p = await launch('#open-lunch');
  assert.ok(await p.locator('#sh-search').evaluate(e => e.classList.contains('on')), 'the food search is not open');
  assert.equal(await p.evaluate(() => location.hash), '');
  await p.close();
  p = await launch('#open-weigh');
  assert.ok(await p.locator('#wl-kg').isVisible(), 'the weigh-in form is not showing');
});

phone('a tap while the app is open on an old day moves it to today', async ({ launch }) => {
  const p = await launch();
  await p.evaluate(() => { DAY = shiftISO(todayISO(), -3); renderAll(); });
  await p.evaluate(() => navigator.serviceWorker.dispatchEvent(
    new MessageEvent('message', { data: { type: 'open', kind: 'dinner' } })));
  assert.ok(await p.evaluate(() => DAY === todayISO()));
  assert.ok(await p.locator('#sh-search').evaluate(e => e.classList.contains('on')));
});

phone('a coach is taken to their people by a nudge, and back to their own diary by a reminder', async ({ launch }) => {
  const p = await launch('#open-joined');
  const on = () => p.evaluate(() => document.body.classList.contains('coaching'));
  assert.equal(await on(), false, 'not before the server says this is a coach');
  await p.evaluate(() => coTake({ is_coach: true, coaches: [], mine: null }));
  assert.equal(await on(), true);
  await p.evaluate(() => openReminder('lunch'));
  assert.equal(await on(), false);
  assert.ok(await p.locator('#sh-search').evaluate(e => e.classList.contains('on')));
  await p.evaluate(() => { closeSheet(); openReminder('joined'); });
  assert.equal(await on(), true);
});

phone('a coach can turn on notifications from their list without setting any meal times', async ({ launch, calls }) => {
  const p = await launch();
  await p.evaluate(() => { coTake({ is_coach: true, coaches: [], mine: null }); coRole('coach'); });
  await p.click('[data-co-ring]');
  await until(() => rows(calls).length === 1, 'nothing reached the server');
  const [row] = rows(calls);
  assert.deepEqual([row.breakfast, row.lunch, row.dinner, row.weigh], [null, null, null, null]);
  await until(async () => !await p.locator('[data-co-ring]').count(), 'still offered');
});

phone('the worker shows what it is sent, and something even when that is nothing', async ({ ctx, launch }) => {
  await ctx.grantPermissions(['notifications'], { origin: new URL(url).origin });
  const p = await launch();
  await p.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await ctx.newCDPSession(p);
  let id; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { id = e.registrations[0]?.registrationId ?? id; });
  await cdp.send('ServiceWorker.enable');
  await until(() => id, 'no registration');
  const shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications())
    .map(n => [n.title, n.body, n.tag, n.data.kind]).sort());
  const push = data => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(url).origin, registrationId: id, data });
  const lunch = JSON.stringify({ kind: 'lunch', title: 'Lunch', body: 'Not logged yet.' });
  /* Counted in the worker, and listed once at the end. Chromium's
     getNotifications() forgets any notification still on its way to the
     screen, so asking for the list until it fills up loses about one in ten. */
  const [worker] = ctx.serviceWorkers();
  await worker.evaluate(() => {
    const show = self.registration.showNotification.bind(self.registration);
    self.done = 0;
    self.registration.showNotification = (...a) => show(...a).then(() => { self.done++; });
  });
  await push(lunch); await push(lunch);
  await push('');
  await until(() => worker.evaluate(() => self.done === 3), 'not shown');
  assert.deepEqual(await shown(), [['Lunch', 'Not logged yet.', 'lunch', 'lunch'], ['Running Total', '', '', '']]);
});
