/* Adding a food that is not in the database: the scan sheet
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
  { f: 'kj', p100: 400 }, { f: 'protein', p100: 9 }, { f: 'fat', p100: 3.3 }, { f: 'sat', p100: 2 },
  { f: 'carbs', p100: 7 }, { f: 'sugars', p100: 7 }, { f: 'sodium', p100: 50 }, { f: 'ca', p100: 120 }, { f: 'done' }];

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
  assert.match(await text(page, 'c-panel-note'), /Not confirmed|Check them/);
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
  await page.click('[data-v="body"]'); await page.click('#btn-foods');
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

/* A reader whose answer changes from one photograph to the next. */
const sweeper = (page, reads) => page.evaluate(reads => {
  window.__reads = 0;
  SWEEP_GAP = 50;
  window.fetch = (u, init) => {
    const rows = reads[Math.min(window.__reads++, reads.length - 1)];
    return new Promise((ok, no) => {
      if (init.signal) init.signal.addEventListener('abort', () => { window.__aborted = (window.__aborted || 0) + 1; no(new Error('aborted')); });
      if (!rows) return;                                    // one that never comes back
      setTimeout(() => ok(new Response('data: ' + JSON.stringify({ type: 'content_block_delta', delta: { text: rows.map(r => JSON.stringify(r)).join('\n') } }) + '\n\n')), 30);
    });
  };
}, reads);
const begin = async page => {
  await camera(page); await signIn(page);
  await page.evaluate(() => openSearch('lunch'));
  await page.click('[data-newfood="panel"]');
  await live(page);
};

app('a sweep keeps looking until two reads agree, and picks up the vitamins on the way', async ({ open }) => {
  const page = await open();
  await begin(page);
  const top = PANEL.filter(r => r.f !== 'ca' && r.f !== 'done');
  await sweeper(page, [[...top, { f: 'missed', v: 'bottom' }], PANEL, [...PANEL, { f: 'fe', p100: 2 }], [...PANEL, { f: 'fe', p100: 2 }]]);
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  assert.deepEqual(await page.evaluate(() => customOwnMicro), { ca: 120, fe: 2 });
  const reads = await page.evaluate(() => __reads);
  assert.ok(reads >= 4 && reads <= 6, 'it went on past the read that was cut off, and stopped inside the cap: ' + reads);
  assert.doesNotMatch(await text(page, 'c-panel-note'), /Not confirmed/);
});

app('a sweep never sends more than the cap, and says what it saw only once', async ({ open }) => {
  const page = await open();
  await begin(page);
  await sweeper(page, [[...PANEL, { f: 'zn', p100: 3 }], PANEL.filter(r => r.f !== 'sodium'), PANEL.filter(r => r.f !== 'sodium')]);
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  assert.equal(await page.evaluate(() => __reads), 6);
  assert.match(await text(page, 'c-panel-note'), /Not confirmed by a second look: sodium, zinc/);
});

app('stopping early uses what it has and drops what is still in the air', async ({ open }) => {
  const page = await open();
  await begin(page);
  await sweeper(page, [PANEL, null]);
  await page.click('#scan-panel');
  await page.waitForFunction(() => /^Use these 8/.test(document.getElementById('scan-panel-lbl').textContent));
  assert.match(await text(page, 'scan-rows'), /Calcium 120/);
  await page.waitForFunction(() => __reads >= 2);
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  assert.ok(await page.evaluate(() => __aborted) >= 1);
  assert.equal(await page.evaluate(() => document.getElementById('c-p').value), '9');
});

app('closing the sheet part-way through a sweep stops it', async ({ open }) => {
  const page = await open();
  await begin(page);
  await sweeper(page, [PANEL, null]);
  await page.click('#scan-panel');
  await page.waitForFunction(() => __reads >= 2);
  await page.click('#sh-scan .sheet-close');
  const at = await page.evaluate(() => __reads);
  await page.waitForTimeout(900);
  assert.deepEqual(await page.evaluate(() => [sweep, scan, __reads, openSheet]), [null, null, at, null]);
});

app('no connection sends you to the form and not round in circles', async ({ open }) => {
  const page = await open();
  await begin(page);
  await page.evaluate(() => { SWEEP_GAP = 50; window.__reads = 0; window.fetch = () => { __reads++; return Promise.reject(new Error('offline')); }; });
  await page.click('#scan-panel');
  await sheetIs(page, 'sh-custom');
  assert.match(await text(page, 'c-panel-note'), /did not come back/);
  assert.ok(await page.evaluate(() => __reads) <= 3);
});

/* --------------------------------------------------------- checking the panel */

const type = async (page, vals) => { for (const [k, v] of Object.entries(vals)) await page.fill('#c-' + k, String(v)); };
const last = page => page.evaluate(() => S.custom.at(-1));

app('a panel that does not add up is held once, then saved if you insist', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { setUnit('kj'); openCustom(); });
  await type(page, { name: 'Bar', kj: 1100, p: 8, f: 14, sat: 3, c: 60, sug: 22, na: 120 });
  assert.match(await text(page, 'c-check'), /do not add up/);
  await page.click('#c-save');
  assert.equal(await page.evaluate(() => S.custom.length), 0);
  assert.equal(await text(page, 'c-save'), 'Save it anyway');
  await page.fill('#c-kj', '1674');                          // 8*17 + 14*37 + 60*17
  assert.equal(await text(page, 'c-save'), 'Save food', 'a changed figure is looked at afresh');
  await page.fill('#c-kj', '1100');
  await page.click('#c-save'); await page.click('#c-save');
  assert.equal((await last(page)).kj, 1100);
});

app('no energy on the label can be worked out from the macros', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openCustom());
  await type(page, { name: 'Powder', p: 50, f: 2, c: 10, sug: 1, sat: 1, na: 100 });
  await page.click('#c-save');
  assert.equal(await page.evaluate(() => S.custom.length), 0, 'it used to save as nought');
  await page.click('#c-use-macros');
  await page.click('#c-save');
  assert.ok(Math.abs((await last(page)).kj - (50 * 17 + 2 * 37 + 10 * 17)) < 0.1);
});

app('polyols and next-to-nothing foods are not false alarms', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => [
    energyCheck({ kj: 900, p: 5, f: 5, c: 60 }, [{ label: 'Erythritol', v: 38 }]).bad,
    energyCheck({ kj: 900, p: 5, f: 5, c: 60 }, []).bad,
    energyCheck({ kj: 60, p: 0, f: 0, c: 1 }, []).bad,
    energyCheck({ kj: 150, p: 0.4, f: 0, c: 2.5, alc: 3.9 }, []).bad]);
  assert.deepEqual(r, [false, true, false, false]);
});

app('a row the pack does not print is kept as missing, not as nought', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openCustom());
  await type(page, { name: 'Jam', kj: 250, p: 0, f: 0, sat: 0, c: 61, sug: 60 });
  await page.click('#c-save');
  assert.deepEqual((await last(page)).nil, ['fib', 'na']);
  await page.evaluate(() => { openCustom(0); });
  assert.deepEqual(await page.evaluate(() => [document.getElementById('c-na').value, document.getElementById('c-p').value]), ['', '0']);
  await page.evaluate(() => { closeSheet(); openQty(S.custom[0]); });
  assert.match(await text(page, 'qty-macros'), /Not listed Sodium/);
  assert.match(await text(page, 'qty-note'), /Not listed for this food: fibre, sodium/);
});

app('a crowd-sourced entry with gaps says where they are, and keeps its alcohol', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const soy = offToFood({ product_name: 'Soy sauce', nutriments: { 'energy-kj_100g': 250, proteins_100g: 8, fat_100g: 0, carbohydrates_100g: 6 } }, 0);
    const ale = offToFood({ product_name: 'Ale', nutriments: { proteins_100g: 0.4, fat_100g: 0, carbohydrates_100g: 3, alcohol_100g: 3.9 } }, 1);
    fillNewFood(soy, '93000000');
    const na = document.getElementById('c-na').value;
    fillNewFood(ale, '93000001');
    return { nil: soy.nil, ale: ale.nil, na, f: document.getElementById('c-f').value, alc: document.getElementById('c-alc').value,
             check: document.getElementById('c-check').textContent };
  });
  assert.deepEqual(r.nil, ['sat', 'sug', 'fib', 'na']);
  assert.ok(r.ale.includes('kj'));
  assert.deepEqual([r.na, r.f, r.alc], ['', '0', '3.9']);
  assert.match(r.check, /No energy entered/);
});

app('alcohol survives being edited', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { setUnit('kj'); openCustom(); });
  await type(page, { name: 'Pale ale', kj: 175, p: 0.4, f: 0, sat: 0, c: 3, sug: 0, na: 5, alc: 3.9 });
  await page.click('#c-save');
  assert.equal((await last(page)).alc, 3.9);
  await page.evaluate(() => openCustom(0));
  await page.click('#c-save');
  assert.equal((await last(page)).alc, 3.9);
});
