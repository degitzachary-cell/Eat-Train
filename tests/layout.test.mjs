/* Sheets and the on-screen keyboard. iOS does not shrink the page when the
   keyboard comes up: anything fixed to the bottom stays behind the keys. The
   app reads the visual viewport and lifts its sheets to the keyboard's top
   edge. A desktop browser has no keyboard, so the viewport is faked here —
   which tests the arithmetic and the CSS, not Safari. The status-bar inset
   (env(safe-area-inset-top)) is zero in Chromium and is not covered. */

import { app, assert } from './lib.mjs';

/* Pretend the keyboard is covering `kb` pixels at the bottom of the window. */
const keyboard = (page, kb) => page.evaluate(kb => {
  Object.defineProperty(window, 'visualViewport', { configurable: true,
    value: { height: window.innerHeight - kb, offsetTop: 0, addEventListener() {} } });
  fitKeyboard();
}, kb);
const root = page => page.evaluate(() => ({
  kb: document.documentElement.style.getPropertyValue('--kb'),
  vvh: document.documentElement.style.getPropertyValue('--vvh'),
  up: document.documentElement.classList.contains('kb-up'),
}));
const box = (page, sel) => page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, h: r.height }; }, sel);
const settle = page => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));

app('the keyboard\'s height is measured and published to the stylesheet', async ({ open }) => {
  const page = await open();
  await keyboard(page, 336);
  assert.deepEqual(await root(page), { kb: '336px', vvh: '560px', up: true });
  await keyboard(page, 0);
  assert.deepEqual(await root(page), { kb: '0px', vvh: '896px', up: false });
});

app('a browser toolbar sliding away is not mistaken for a keyboard', async ({ open }) => {
  const page = await open();
  await keyboard(page, 40);
  assert.equal((await root(page)).up, false);
  await keyboard(page, 41);
  assert.equal((await root(page)).up, true);
});

app('with the keyboard up the search sheet sits on top of it, close button in view', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('breakfast'));
  await settle(page);
  assert.equal((await box(page, '#sh-search')).bottom, 896, 'flush with the bottom until there is a keyboard');

  await keyboard(page, 336);
  const sheet = await box(page, '#sh-search');
  assert.equal(sheet.bottom, 560, 'its bottom edge is the keyboard\'s top edge');
  assert.ok(sheet.top >= 12, 'and it stops short of the top of what is visible');
  const close = await box(page, '#sh-search .sheet-close');
  assert.ok(close.top >= 12 && close.bottom <= 560, 'the close button is on screen');
  const field = await box(page, '#q');
  assert.ok(field.top >= 0 && field.bottom <= 560, 'so is the field being typed in');
});

app('a search that narrows to a couple of rows shows them above the keyboard', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('snack'));
  await keyboard(page, 336);
  await page.fill('#q', 'almond croissant');
  await page.waitForSelector('#results [data-food]');
  await settle(page);
  const n = await page.evaluate(() => document.querySelectorAll('#results [data-food]').length);
  assert.equal(n, 2);
  for (const sel of ['#results [data-food]', '#results [data-food]:last-of-type']) {
    const row = await box(page, sel);
    assert.ok(row.top >= 0 && row.bottom <= 560, 'each result is between the top of the screen and the keys: ' + JSON.stringify(row));
  }
  assert.ok((await box(page, '#sh-search')).bottom <= 560);
});

app('the category chips give up their row while a search is being typed', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('lunch'));
  const shown = () => page.evaluate(() => getComputedStyle(document.querySelector('#sh-search .catrow')).display !== 'none');
  assert.equal(await shown(), true);
  await keyboard(page, 336);
  assert.equal(await shown(), true, 'still there with the keyboard up and nothing typed');
  await page.fill('#q', 'rice');
  assert.equal(await page.evaluate(() => document.getElementById('sh-search').classList.contains('typing')), true);
  assert.equal(await shown(), false);
  await keyboard(page, 0);
  assert.equal(await shown(), true, 'and back as soon as the keyboard goes');
  await keyboard(page, 336);
  await page.fill('#q', '');
  assert.equal(await shown(), true, 'or the field is emptied');
});

app('every sheet in the app fits above the keyboard with its close button showing', async ({ open }) => {
  const page = await open();
  await keyboard(page, 336);
  const bad = await page.evaluate(() => [...document.querySelectorAll('.sheet')].map(s => {
    s.classList.add('on'); s.style.animation = 'none';
    const r = s.getBoundingClientRect(), c = s.querySelector('.sheet-close'), cr = c && c.getBoundingClientRect();
    s.classList.remove('on'); s.style.animation = '';
    const ok = r.bottom <= 560 && r.top >= 12 && (!cr || (cr.top >= 12 && cr.bottom <= 560));
    return ok ? null : s.id + ' ' + JSON.stringify([r.top, r.bottom, cr && cr.top]);
  }).filter(Boolean));
  assert.deepEqual(bad, []);
  assert.ok(await page.evaluate(() => document.querySelectorAll('.sheet').length) >= 10);
});

app('on a wide screen the sheet floats, and still clears the keyboard', async ({ open }) => {
  const page = await open({ viewport: { width: 900, height: 800 } });
  await page.evaluate(() => openSearch('dinner'));
  await settle(page);
  assert.equal((await box(page, '#sh-search')).bottom, 800 - 24);
  await keyboard(page, 300);
  const s = await box(page, '#sh-search');
  assert.equal(s.bottom, 800 - 300 - 24);
  assert.ok(s.top >= 36 - 24, JSON.stringify(s));
});

app('closing the search clears what was typed and its typing state', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => openSearch('lunch'));
  await page.fill('#q', 'rice');
  await page.click('#sh-search .sheet-close');
  assert.equal(await page.evaluate(() => openSheet), null);
  await page.evaluate(() => openSearch('lunch'));
  assert.equal(await page.evaluate(() => document.getElementById('q').value), '');
  assert.equal(await page.evaluate(() => document.getElementById('sh-search').classList.contains('typing')), false);
});
