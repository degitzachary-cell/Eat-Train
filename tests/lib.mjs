/* The harness. Running Total has no build and no modules: every function and the
   whole state object S are globals on the page, so a test opens index.html in
   a real browser and calls the app's own code. Nothing here reimplements any
   of it.

   Each test gets its own browser context, so its own empty localStorage. The
   network is cut: nothing in the suite depends on Supabase, Open Food Facts
   or Google Fonts being up, and a test that reached for one would be testing
   them. Sync runs against FakeServer below, which lives in this process so
   two "devices" can share it. */

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export { assert };
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APP = 'file://' + path.join(ROOT, 'index.html');
export const KEY = 'eatandtrain.v1';

let browser;
before(async () => {
  /* CHROME points at a Chromium binary when Playwright's own is not installed. */
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
});
after(async () => { if (browser) await browser.close(); });

/* A body that is enough for every number the app computes. */
export const BODY = { sex: 'm', age: 37, ht: 181, wt: 76.4, goal: 'lean', ppk: 1.8, fpk: 0.9,
                      neat: 1.35, periodise: 'off', useMeasured: false, unit: 'kcal', onboarded: true };

/* Open the app. `state` is written to localStorage before the page's own script
   runs, once — a reload inside the test then sees whatever the app saved, the
   way a relaunch does. `setup: false` leaves a fresh install on its first
   screen; otherwise the body above is in place and setup is out of the way. */
export async function open({ state, setup = true, viewport, server } = {}) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 414, height: 896 } });
  await ctx.route(/^https?:/, r => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  if (state) {
    await page.addInitScript(([k, v]) => {
      if (localStorage.getItem('__seeded')) return;
      localStorage.setItem(k, v); localStorage.setItem('__seeded', '1');
    }, [KEY, JSON.stringify(state)]);
  }
  if (server) await server.attach(page);
  await boot(page, { setup: setup && !state, server });
  /* A seeded state is used as it is, but the sign-in gate is still lifted. */
  if (setup && state) await page.evaluate(() => closeOnboard());
  return page;
}

/* Load, or reload, and wait for the first draw. A start-up that throws never
   draws — the date bar keeps its placeholder — so that is what is waited on,
   and a timeout here is the blank-screen failure, not a slow machine. */
export async function boot(page, { setup = false, server, reload = false } = {}) {
  if (reload) await page.reload(); else await page.goto(APP);
  const drew = await page.waitForFunction(
    () => typeof S === 'object' && document.getElementById('d-sub') &&
          document.getElementById('d-sub').textContent.trim() !== '—',
    null, { timeout: 8000 }).then(() => true, () => false);
  assert.ok(drew, 'the app never drew its first screen. Page errors: ' + JSON.stringify(page.errors));
  if (server) await server.install(page);
  if (setup) {
    await page.evaluate(body => {
      Object.assign(S.profile, body);
      save(); closeOnboard(); setUnit(body.unit); renderAll();
    }, BODY);
  }
}

/* Register a test. Whatever pages it opens are closed afterwards, and any
   uncaught error on any of them fails it — a test that passes its assertions
   over a page that threw has not passed. `todo` marks a known fault: the test
   stays, runs, and is reported without failing the suite. */
export function app(name, opts, fn) {
  if (typeof opts === 'function') { fn = opts; opts = {}; }
  test(name, opts, async () => {
    const pages = [];
    const ctx = {
      open: async o => { const p = await open(o); pages.push(p); return p; },
      server: () => new FakeServer(),
    };
    try {
      await fn(ctx);
      for (const p of pages) assert.deepEqual(p.errors, [], 'uncaught errors on the page');
    } finally {
      for (const p of pages) await p.context().close().catch(() => {});
    }
  });
}

/* ISO dates relative to today, in the browser's own sense of today. */
export const iso = (page, offset = 0) => page.evaluate(n => shiftISO(todayISO(), n), offset);

/* A logged entry with real numbers, so a day counts as logged. */
export const entry = (kcal = 600, extra = {}) =>
  ({ name: 'Test food', key: '', grams: 300, liquid: false, kj: kcal * 4.184,
     p: 30, f: 20, sat: 6, c: 70, sug: 10, fib: 8, na: 400, alc: 0, m: {}, ...extra });

/* --------------------------------------------------------------- the server --
   Enough of PostgREST to run the app's sync for real: select everything,
   upsert on the primary key, delete by an equality filter. It keeps a log of
   what each call did, because most of what is worth asserting about a sync is
   what it sent. One instance can be attached to several pages; each page is
   then a device on the same account. */
export class FakeServer {
  constructor() {
    this.t = { et_days: new Map(), et_weights: new Map(), et_foods: new Map(),
               et_recipes: new Map(), et_profile: new Map() };
    this.log = [];
    this.rpc = {};          // database functions, by name: args => answer, or throw
  }
  static pk = { et_days: 'd', et_weights: 'd', et_foods: 'name', et_recipes: 'rid', et_profile: 'user_id' };

  handle(path, opt) {
    const [table, query = ''] = path.split('?');
    if (table.startsWith('rpc/')) {
      const fn = this.rpc[table.slice(4)];
      if (!fn) throw new Error('Could not find the function');
      return JSON.parse(JSON.stringify(fn((opt && opt.body) || {})));
    }
    const rows = this.t[table];
    if (!rows) return [];
    const method = (opt && opt.method) || 'GET';
    if (method === 'GET') { this.log.push({ method, table }); return [...rows.values()]; }
    if (method === 'POST') {
      const body = (opt && opt.body) || [];
      this.log.push({ method, table, keys: body.map(r => r[FakeServer.pk[table]]) });
      for (const r of body) rows.set(r[FakeServer.pk[table]], JSON.parse(JSON.stringify(r)));
      return [];
    }
    if (method === 'DELETE') {
      const col = FakeServer.pk[table];
      const m = new RegExp('(?:^|&)' + col + '=eq\\.([^&]+)').exec(query);
      const key = m ? decodeURIComponent(m[1]) : null;
      this.log.push({ method, table, keys: [key] });
      if (key !== null) rows.delete(key);
      return [];
    }
    return [];
  }
  /* What was written since the log was last cleared, as "table:key" strings. */
  pushed() {
    return this.log.filter(c => c.method === 'POST').flatMap(c => c.keys.map(k => c.table + ':' + k));
  }
  deleted() {
    return this.log.filter(c => c.method === 'DELETE').flatMap(c => c.keys.map(k => c.table + ':' + k));
  }
  reads() { return this.log.filter(c => c.method === 'GET' && c.table === 'et_days').length; }
  clear() { this.log = []; }
  keys(table) { return [...this.t[table].keys()].sort(); }
  row(table, key) { return this.t[table].get(key); }
  /* Put a row on the server as though another device had written it. */
  put(table, row) { this.t[table].set(row[FakeServer.pk[table]], row); }

  async attach(page) { await page.exposeFunction('__rest', (p, o) => this.handle(p, o)); }
  /* Sign the page in to nothing and point its REST calls here. The timer that
     save() books is replaced by a counter: a test calls syncNow() itself, and
     "did that book another sync" is then something it can ask. */
  async install(page) {
    await page.evaluate(() => {
      window.auth = { access_token: 'test', user_id: 'u1', email: 'tester@example.com' };
      window.sbWhoAmI = () => Promise.resolve();
      window.sbEnsureToken = () => Promise.resolve();
      window.sbRest = (path, opt) => window.__rest(path, opt || null);
      window.__booked = 0;
      window.scheduleSync = () => { window.__booked++; };
    });
  }
}

export const sync = page => page.evaluate(() => syncNow());
