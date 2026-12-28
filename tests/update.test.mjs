/* Opening with no signal, and a new build reaching a phone.

   These need a real address: a service worker does not exist on file://. So
   this file serves the repository itself, and "deploying" is changing what
   that server hands out for index.html. Signal is lost by closing the server,
   which cuts off the worker as well as the page. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib.mjs';

const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const BUILD = /var APP_VERSION = '([^']+)'/.exec(HTML)[1];
const build = v => HTML.replace(`var APP_VERSION = '${BUILD}'`, `var APP_VERSION = '${v}'`);
const TYPES = { '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let browser;
before(async () => {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
});
after(async () => { if (browser) await browser.close(); });

/* The site under /Eat-Train/, as on Pages: an ETag, and ten minutes of cache. */
class Site {
  html = HTML; status = 200; port = 0;
  async up() {
    this.srv = http.createServer((q, r) => {
      const name = new URL(q.url, 'http://x').pathname.replace('/Eat-Train/', '');
      if (name === '' || name === 'index.html') {
        const etag = '"' + crypto.createHash('sha1').update(this.html).digest('hex') + '"';
        const head = { 'content-type': 'text/html; charset=utf-8', etag, 'cache-control': 'max-age=600' };
        if (q.headers['if-none-match'] === etag) { r.writeHead(304, head); return r.end(); }
        r.writeHead(this.status, head); return r.end(this.html);
      }
      const file = path.join(ROOT, path.basename(name));
      if (!fs.existsSync(file)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain', 'cache-control': 'max-age=600' });
      r.end(fs.readFileSync(file));
    });
    await new Promise(ok => this.srv.listen(this.port, '127.0.0.1', ok));
    this.port = this.srv.address().port;
    this.url = `http://127.0.0.1:${this.port}/Eat-Train/`;
  }
  async down() {
    if (!this.srv) return;
    const s = this.srv; this.srv = null;
    s.closeAllConnections(); await new Promise(ok => s.close(ok));
  }
}

function online(name, fn) {
  test(name, async () => {
    const site = new Site(); await site.up();
    const ctx = await browser.newContext({ viewport: { width: 414, height: 896 } });
    await ctx.route(u => u.hostname !== '127.0.0.1', r => r.abort());
    const errors = [];
    ctx.on('page', p => p.on('pageerror', e => errors.push(e.message)));
    const launch = async (suffix = '') => {
      const page = await ctx.newPage();
      await page.goto(site.url + suffix);
      return page;
    };
    try {
      await fn({ site, ctx, launch, errors });
    } finally { await ctx.close(); await site.down(); }
  });
}
const running = page => page.evaluate(() => APP_VERSION);
const drew = page => page.waitForFunction(() => document.getElementById('d-sub').textContent.trim() !== '—');
/* The first visit: wait until the worker holds a copy. */
async function install(launch) {
  const page = await launch();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.close();
}
const held = page => page.evaluate(async () => {
  const r = await (await caches.open('truecount-shell')).match(new URL('./', location).href);
  return (/var APP_VERSION = '([^']+)'/.exec(await r.text()) || [])[1];
});
async function holds(page, v) {
  for (let i = 0; i < 100; i++) { if (await held(page) === v) return; await page.waitForTimeout(50); }
  assert.fail('the worker never took ' + v + '; it holds ' + await held(page));
}

online('after one visit the app opens with the site unreachable', async ({ site, launch, errors }) => {
  await install(launch);
  await site.down();
  for (const suffix of ['', 'index.html', '?from=home']) {
    const page = await launch(suffix);
    await drew(page);
    assert.equal(await running(page), BUILD);
    assert.equal(await page.evaluate(() => fetch('icon-192.png').then(r => r.ok)), true, 'icons are held too');
    await page.close();
  }
  assert.deepEqual(errors, []);
});

online('what was logged is still there on an offline open', async ({ site, launch }) => {
  const first = await launch();
  await first.evaluate(() => navigator.serviceWorker.ready);
  await first.evaluate(() => { day(todayISO()).steps = 4321; save(); });
  await first.close(); await site.down();
  const page = await launch();
  assert.equal(await page.evaluate(() => day(todayISO()).steps), 4321);
});

online('a new build is offered, and Reload runs it', async ({ site, launch, errors }) => {
  await install(launch);
  site.html = build('9999.01.01-1');
  const page = await launch();
  assert.equal(await running(page), BUILD, 'the held copy opens first');
  await page.waitForSelector('#upd:not([hidden])', { state: 'attached' });
  await page.evaluate(() => closeOnboard());
  await Promise.all([page.waitForNavigation(), page.click('#upd-go')]);
  assert.equal(await running(page), '9999.01.01-1');
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => el('upd').hidden), true, 'and does not offer itself again');
  assert.deepEqual(errors, []);
});

online('nothing is offered when nothing changed, or on a first visit', async ({ launch }) => {
  for (let i = 0; i < 2; i++) {
    const page = await launch();
    const v = await page.evaluate(() => new Promise(ok => {
      navigator.serviceWorker.addEventListener('message', e => ok(e.data.version));
      navigator.serviceWorker.ready.then(r => r.active.postMessage({ type: 'check' }));
    }));
    assert.equal(v, BUILD);
    assert.equal(await page.evaluate(() => el('upd').hidden), true);
    await page.close();
  }
});

online('Later hides that build, not the one after it, and the next open has it', async ({ site, launch }) => {
  await install(launch);
  site.html = build('9999.01.01-1');
  const page = await launch();
  await page.waitForSelector('#upd:not([hidden])', { state: 'attached' });
  await page.evaluate(() => closeOnboard());
  await page.click('#upd-later');
  assert.deepEqual(await page.evaluate(() => {
    heardBuild('9999.01.01-1'); const same = el('upd').hidden;
    heardBuild('9999.01.01-2'); return [same, el('upd').hidden];
  }), [true, false]);
  await page.close();
  assert.equal(await running(await launch()), '9999.01.01-1');
});

online('an app left open asks again when it comes back to the front', async ({ site, launch }) => {
  await install(launch);
  const page = await launch();
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
  site.html = build('9999.01.01-1');
  const back = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await back(); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => el('upd').hidden), true, 'not twice in ten minutes');
  await page.evaluate(() => { updAsked -= UPD_GAP; });
  await back();
  await page.waitForSelector('#upd:not([hidden])', { state: 'attached' });
});

online('a build that breaks at start-up is still replaced by the next', async ({ site, launch }) => {
  await install(launch);
  site.html = build('9999.01.01-1').replace('\nwatchForUpdates();\n', '\nthrow new Error("broken build");\n');
  const p1 = await launch(); await holds(p1, '9999.01.01-1'); await p1.close();
  const p2 = await launch();
  assert.equal(await p2.evaluate(() => typeof S), 'undefined', 'the broken build is what opened');
  site.html = build('9999.01.01-2');
  const p3 = await launch(); await holds(p3, '9999.01.01-2');
  const p4 = await launch(); await drew(p4);
  assert.equal(await running(p4), '9999.01.01-2');
});

online('a page that is not the app never replaces the held copy', async ({ site, launch }) => {
  await install(launch);
  for (const [status, html] of [[200, '<html>Sign in to Wi-Fi</html>'], [500, build('9999.01.01-1')],
                                [200, build('9999.01.01-1').slice(0, -5000)]]) {
    site.status = status; site.html = html;
    const page = await launch();
    await page.waitForTimeout(500);
    assert.equal(await running(page), BUILD);
    assert.equal(await held(page), BUILD);
    await page.close();
  }
});
