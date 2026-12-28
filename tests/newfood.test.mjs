/* Adding a food that is not in the database: the add button, the scan sheet
   that opens on the nutrition panel with the barcode second, and saving
   carrying on to the meal it was for. The camera is a canvas stream and the
   two services are stubs, so this checks the path between them and not either
   end of it. */

import { app, assert } from './lib.mjs';

/* A camera that shows a plain picture, and counts how often it is asked for. */
const camera = page => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480;
  const cx = cv.getContext('2d');
  window.__paint = setInterval(() => { cx.fillStyle = '#ddd'; cx.fillRect(0, 0, 640, 480);
    cx.fillStyle = '#222'; cx.fillRect(Math.random() * 600, 100, 20, 200); }, 40);
  window.__asked = 0; window.__streams = [];
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: () => { window.__asked++; const s = cv.captureStream(25); window.__streams.push(s); return Promise.resolve(s); } } });
});
const signIn = page => page.evaluate(() => {
  auth = { access_token: 't', user_id: 'u', expires_at: Date.now() + 3600e3 };
  window.scheduleSync = () => {};
});
/* The label reader's reply, in the wire format the proxy relays. */
const reader = (page, rows) => page.evaluate(rows => {
  window.__reads = 0;
  window.fetch = () => {
    window.__reads++;
    const text = rows.map(r => JSON.stringify(r)).join('\n');
    return Promise.resolve(new Response('data: ' + JSON.stringify({ type: 'content_block_delta', delta: { text } }) + '\n\n'));
  };
}, rows);
const live = page => page.waitForFunction(() => scan && document.getElementById('scan-video').readyState >= 2);
const sheetIs = (page, id) => page.waitForFunction(id => openSheet === id, id);
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id);
const mode = page => page.evaluate(() => document.querySelector('#scan-mode [aria-pressed="true"]').dataset.scanmode);
const PANEL = [{ f: 'name', v: 'Test yoghurt' }, { f: 'unit', v: 'g' }, { f: 'serve_g', v: 170 },
  { f: 'kj', p100: 400 }, { f: 'protein', p100: 9 }, { f: 'done' }];

app('the add button opens the search from every tab', async ({ open }) => {
  const page = await open();
  for (const v of ['today', 'train', 'recipes', 'trends', 'body']) {
    await page.click(`.tab[data-v="${v}"]`);
    await page.click('#tab-add');
    assert.equal(await page.evaluate(() => openSheet), 'sh-search', v);
    assert.equal(await page.evaluate(() => searchTarget === mealNow()), true);
    await page.click('#sh-search .sheet-close');
    assert.equal(await page.evaluate(() => VIEW), v, 'and it leaves you on the tab you were on');
  }
});

app('the add button picks the meal by the clock', async ({ open }) => {
  const page = await open();
  assert.deepEqual(await page.evaluate(() => [2, 4, 10, 11, 14, 15, 16, 17, 20, 21].map(mealNow)),
    ['snack', 'breakfast', 'breakfast', 'lunch', 'lunch', 'snack', 'snack', 'dinner', 'dinner', 'snack']);
});

app('adding to a day other than today says which day', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('lunch'));
  assert.equal(await text(page, 'sh-search-title'), 'Add to lunch');
  await page.evaluate(() => { closeSheet(); DAY = shiftISO(todayISO(), -3); openSearch('lunch'); });
  assert.match(await text(page, 'sh-search-title'), /^Add to lunch, \w{3}/);
});

app('panel first: scan, check, save, set the amount, logged', async ({ open }) => {
  const page = await open();
  await camera(page); await signIn(page); await reader(page, PANEL);
  await page.evaluate(() => openSearch('lunch'));
  await page.click('[data-newfood="panel"]');
  assert.equal(await mode(page), 'panel');
  await live(page);
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  await page.waitForFunction(() => /read off the panel/.test(document.getElementById('c-panel-note').textContent));
  assert.equal(await page.evaluate(() => __reads), 1);
  assert.equal(await text(page, 'c-save'), 'Save and set amount');
  await page.click('#c-save');
  assert.equal(await page.evaluate(() => openSheet), 'sh-qty');
  assert.equal(await page.evaluate(() => document.getElementById('qty-meal').value), 'lunch');
  await page.click('#qty-add');
  const [e] = await page.evaluate(() => day(DAY).meals.lunch);
  assert.equal(e.name, 'Test yoghurt');
  assert.equal(e.grams, 170);
  assert.ok(Math.abs(e.kj - 680) < 0.1);
});

app('from the food database a new food is saved and not logged', async ({ open }) => {
  const page = await open();
  await camera(page);
  await page.click('#btn-foods');
  await page.click('#btn-newfood');
  await page.click('#scan-type');
  assert.equal(await text(page, 'c-save'), 'Save food');
  await page.fill('#c-name', 'Shelf thing'); await page.fill('#c-kj', '100');
  await page.click('#c-save');
  assert.equal(await page.evaluate(() => openSheet), null);
  assert.equal(await page.evaluate(() => S.custom.at(-1).name), 'Shelf thing');
});

app('a barcode in view is ignored until the barcode side is chosen', async ({ open }) => {
  const page = await open();
  await camera(page);
  await page.evaluate(() => { window.BarcodeDetector = undefined; window.decodeFrame = () => { window.__looked = (window.__looked || 0) + 1; return null; };
    openSearch('snack'); });
  await page.click('[data-newfood="panel"]');
  await live(page);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__looked || 0), 0);
  await page.click('[data-scanmode="code"]');
  await page.waitForFunction(() => window.__looked > 0);
});

app('a barcode nobody has listed goes on to the panel, and is kept', async ({ open }) => {
  const page = await open();
  await camera(page); await signIn(page);
  await page.evaluate(() => { window.offFetch = () => Promise.reject(new Error('404')); openSearch('dinner'); });
  await page.click('[data-newfood="code"]');
  assert.equal(await mode(page), 'code');
  await live(page);
  await page.fill('#scan-manual', '9300601000012');
  await page.click('#scan-go');
  await page.waitForFunction(() => scanMode === 'panel');
  assert.match(await text(page, 'scan-note'), /Barcode not found/);
  assert.equal(await page.evaluate(() => __asked), 1, 'the camera is not asked for twice');
  await reader(page, PANEL);
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  await page.waitForFunction(() => /read off the panel/.test(document.getElementById('c-panel-note').textContent));
  await page.click('#c-save');
  assert.equal(await page.evaluate(() => S.custom.at(-1).code), '9300601000012');
});

app('scanning the barcode of a food you already added goes straight to the amount', async ({ open }) => {
  const page = await open();
  await camera(page);
  await page.evaluate(() => {
    window.offFetch = () => { throw new Error('should not be looked up'); };
    S.custom.push({ id: 'c0', name: 'Mine', cat: 'Your foods', code: '9300601000012', kj: 500, p: 1, f: 1, sat: 0, c: 1, sug: 0, fib: 0, na: 0, alc: 0 });
    invalidateFoods(); openSearch('breakfast');
  });
  await page.click('[data-newfood="code"]');
  await page.fill('#scan-manual', '9300601000012');
  await page.click('#scan-go');
  assert.equal(await page.evaluate(() => openSheet), 'sh-qty');
  assert.equal(await page.evaluate(() => document.getElementById('qty-meal').value), 'breakfast');
});

app('signed out, the sheet says so before a photo is taken and offers the other ways', async ({ open }) => {
  const page = await open();
  await camera(page);
  await page.evaluate(() => openSearch('lunch'));
  await page.click('[data-newfood="panel"]');
  assert.equal(await text(page, 'scan-panel-lbl'), 'Sign in to read panels');
  await page.click('#scan-panel');
  assert.equal(await page.evaluate(() => openSheet), 'sh-data');
  await page.evaluate(() => openSearch('lunch'));
  await page.click('[data-newfood="panel"]');
  await page.click('#scan-type');
  assert.equal(await page.evaluate(() => openSheet), 'sh-custom');
});

app('closing the sheet drops a late lookup and leaves no camera on', async ({ open }) => {
  const page = await open();
  await camera(page);
  await page.evaluate(() => { window.offFetch = () => new Promise((_, no) => { window.__fail = no; });
    openSearch('lunch'); });
  await page.click('[data-newfood="code"]');
  await live(page);
  await page.fill('#scan-manual', '9300601000012');
  await page.click('#scan-go');
  await page.click('#sh-scan .sheet-close');
  await page.evaluate(async () => { window.offFetch = () => Promise.reject(new Error('x')); __fail(new Error('x')); await new Promise(r => setTimeout(r, 50)); });
  assert.equal(await page.evaluate(() => openSheet), null);
  await page.evaluate(async () => { openScan('panel'); closeSheet(); await new Promise(r => setTimeout(r, 100)); });
  assert.deepEqual(await page.evaluate(() => __streams.flatMap(s => s.getTracks().map(t => t.readyState))), ['ended', 'ended']);
  assert.equal(await page.evaluate(() => scan), null);
});

app('a barcode result does not inherit what an edited food left in the form', async ({ open }) => {
  const page = await open();
  const own = await page.evaluate(() => {
    S.custom.push({ id: 'c0', name: 'Gel', cat: 'Your foods', liquid: true, kj: 1, p: 0, f: 0, sat: 0, c: 0, sug: 0, fib: 0, na: 0, alc: 0, m: { ca: 90 }, serves: [{ label: 'serve', g: 60 }] });
    openCustom(0); closeSheet();
    fillNewFood({ name: 'Bread', kj: 1000, p: 9 }, '93000000');
    return [customOwnMicro, customLiquid, customServeG, customIdx];
  });
  assert.deepEqual(own, [null, false, 0, null]);
});

app('picking an ingredient does not offer to make a new food', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('snack', () => {}, 'Add an ingredient', () => {}));
  assert.equal(await page.evaluate(() => document.querySelector('[data-newfood]')), null);
});
