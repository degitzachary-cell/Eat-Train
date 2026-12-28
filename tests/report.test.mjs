/* The coach report: what it covers, what it prints, and the file it becomes.
   The file is a PDF written by hand, because WebKit ignores @page size and an
   iPhone would otherwise paginate a one-page report onto default paper. */

import { app, assert, entry, iso } from './lib.mjs';

const KC = 4.184;

/* Ten days of food ending today, weigh-ins, and a run. */
const fill = page => page.evaluate(([e, KC]) => {
  const t = todayISO();
  for (let i = 0; i < 10; i++) {
    const d = day(shiftISO(t, -i));
    d.meals.breakfast.push({ ...e, kj: 500 * KC }); d.meals.lunch.push({ ...e, kj: 700 * KC });
    d.meals.dinner.push({ ...e, kj: (800 + i) * KC });
    if (i % 2) d.meals.snack.push({ ...e, kj: 200 * KC });
  }
  day(shiftISO(t, -2)).workouts.push({ type: 'run', name: 'Run', mins: 45, kj: 600 * KC });
  S.weights = [];
  for (let i = 16; i >= 0; i -= 2) S.weights.push({ d: shiftISO(t, -i), kg: 77 - (16 - i) * 0.03 });
  S.profile.name = 'Sam Example';
  save(); renderAll();
}, [entry(600), KC]);

app('the window is the days asked for, ending on the day asked for', async ({ open }) => {
  const page = await open();
  await fill(page);
  const [t, y, y6, y2] = [await iso(page), await iso(page, -1), await iso(page, -7), await iso(page, -3)];
  const seven = await page.evaluate(([n, end]) => { const r = reportData(n, end); return { win: r.win, nLog: r.nLog, days: r.days, range: r.range, prev: r.prevRange }; }, [7, y]);
  assert.equal(seven.win.length, 7);
  assert.equal(seven.win[0], y6);
  assert.equal(seven.win.at(-1), y, 'today is not in a report that ends yesterday');
  assert.equal(seven.nLog, 7);
  assert.match(seven.range, /\(last 7 days\)$/);
  assert.match(seven.prev, /^the preceding 7 days/);
  const three = await page.evaluate(([n, end]) => reportData(n, end).win, [3, y]);
  assert.deepEqual(three, [y2, await iso(page, -2), y]);
  assert.equal(await page.evaluate(() => reportData(3).win.at(-1)), t, 'with no end given it ends today');
});

app('the picker defaults to yesterday, the last full day, and never runs past today', async ({ open }) => {
  const page = await open();
  const [t, y] = [await iso(page), await iso(page, -1)];
  const r = await page.evaluate(() => {
    const e = document.getElementById('rep-end');
    e.value = ''; const blank = repEndISO();
    e.value = shiftISO(todayISO(), 5); const future = repEndISO();
    e.value = shiftISO(todayISO(), -4); const past = repEndISO();
    return { blank, future, past };
  });
  assert.equal(r.blank, y);
  assert.equal(r.future, t);
  assert.equal(r.past, await iso(page, -4));
});

app('a day with nothing logged is counted as not logged, not as zero', async ({ open }) => {
  const page = await open();
  await fill(page);
  const y = await iso(page, -1);
  const r = await page.evaluate(end => {
    delete S.days[shiftISO(end, -1)]; delete S.days[shiftISO(end, -3)]; save();
    const r = reportData(7, end);
    return { nLog: r.nLog, dq: r.dq[0], days: Object.keys(S.days).length };
  }, y);
  assert.equal(r.nLog, 5);
  assert.deepEqual(r.dq, ['Days logged', '5 of 7']);
  assert.equal(r.days, 8, 'reading the report created no days');
});

app('the sheet has seven numbered sections, in order, and is always in Calories', async ({ open }) => {
  const page = await open();
  await fill(page);
  await page.evaluate(() => { document.getElementById('rep-end').value = shiftISO(todayISO(), -1); openReport(7); });
  const heads = () => page.evaluate(() => [...document.querySelectorAll('#rep-sheet .rp-h span')].map(s => s.textContent));
  assert.deepEqual(await heads(), ['1 · Data quality', '2 · Body markers', '3 · Energy', '4 · The meal grid',
    '5 · Macros', '6 · Micronutrients', '7 · Training & hydration']);
  assert.equal(await page.evaluate(() => document.getElementById('rep-title').textContent), '7-day report');
  const text = () => page.evaluate(() => document.getElementById('rep-sheet').textContent);
  assert.match(await text(), /All energy in Calories/);
  assert.doesNotMatch(await text(), /kilojoules/);
  assert.match(await text(), /Sam Example/);
  assert.match(await text(), /under-reported by 20–30%/);

  const inCal = await text();
  await page.evaluate(() => { setUnit('kj'); openReport(7); });
  const inKj = await text();
  assert.match(inKj, /All energy in Calories — the athlete’s own app shows kilojoules/);
  assert.equal(inKj.replace(' — the athlete’s own app shows kilojoules', ''), inCal,
    'apart from that one line, not a figure on the sheet changes with the app\'s unit');
});

app('with no weigh-ins the body section is left out rather than printed empty', async ({ open }) => {
  const page = await open();
  await fill(page);
  await page.evaluate(() => { S.weights = []; S.profile.name = ''; save(); openReport(3); });
  const heads = await page.evaluate(() => [...document.querySelectorAll('#rep-sheet .rp-h span')].map(s => s.textContent));
  assert.equal(heads.length, 6);
  assert.ok(!heads.includes('2 · Body markers'));
  assert.match(await page.evaluate(() => document.getElementById('rep-sheet').textContent), /Athlete/, 'no name on file reads as Athlete');
});

/* ------------------------------------------------------------------ the file */

/* Read a PDF the way a reader does: from the trailer, through the
   cross-reference table, to each object. */
const inspect = bytes => {
  const s = Buffer.from(bytes).toString('latin1');
  const xref = +s.match(/startxref\n(\d+)\n%%EOF$/)[1];
  const head = s.slice(xref).match(/^xref\n0 (\d+)\n/);
  const n = +head[1];
  const rows = s.slice(xref + head[0].length).split('\n').slice(0, n);
  const offsets = rows.slice(1).map(r => +r.slice(0, 10));
  return {
    header: s.slice(0, 8), n,
    objectsFound: offsets.every((o, i) => s.startsWith((i + 1) + ' 0 obj\n', o)),
    pages: (s.match(/\/Type\/Page\//g) || []).length,
    count: +s.match(/\/Count (\d+)/)[1],
    boxes: [...s.matchAll(/\/MediaBox\[0 0 ([\d.]+) ([\d.]+)\]/g)].map(m => [+m[1], +m[2]]),
    images: [...s.matchAll(/\/Width (\d+)\/Height (\d+)\/ColorSpace\/DeviceRGB\/BitsPerComponent 8\/Filter\/DCTDecode\/Length (\d+)/g)].map(m => m.slice(1).map(Number)),
    size: +s.match(/\/Size (\d+)/)[1],
  };
};

app('the PDF writer produces a file whose cross-reference table is right', async ({ open }) => {
  const page = await open();
  const bytes = await page.evaluate(() => {
    const jpeg = new Uint8Array(300).map((_, i) => i % 251);
    const pg = { jpeg, pxW: 20, pxH: 10, ptW: 200, ptH: 100, drawW: 200, drawH: 100, x: 0, y: 0 };
    return [...repPdf([pg, { ...pg, ptW: 595.28, ptH: 841.89 }])];
  });
  const p = inspect(bytes);
  assert.equal(p.header, '%PDF-1.4');
  assert.equal(p.n, 9, 'catalog, page tree, and three objects per page');
  assert.equal(p.size, p.n);
  assert.ok(p.objectsFound, 'every offset in the table lands on the object it names');
  assert.equal(p.pages, 2);
  assert.equal(p.count, 2);
  assert.deepEqual(p.boxes, [[200, 100], [595.28, 841.89]]);
  assert.deepEqual(p.images, [[20, 10, 300], [20, 10, 300]]);
});

/* Catch the file on its way to the share sheet. */
const capture = page => page.evaluate(() => {
  window.__files = [];
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async d => {
    for (const f of d.files) window.__files.push({ name: f.name, type: f.type, bytes: [...new Uint8Array(await f.arrayBuffer())] });
  } });
  window.print = () => { window.__printed = true; };
});
const shared = async page => { await page.waitForFunction(() => window.__files.length > 0); return page.evaluate(() => window.__files[0]); };

app('"Share file" hands over one page, 186 mm wide and as tall as the report', async ({ open }) => {
  const page = await open();
  await fill(page);
  await capture(page);
  const y = await iso(page, -1);
  await page.evaluate(() => { document.getElementById('rep-end').value = shiftISO(todayISO(), -1); openReport(7); });
  await page.click('#rep-long');
  const f = await shared(page);
  assert.equal(f.name, 'running-total-7day-' + y + '.pdf', 'named for the window and the day it ends');
  assert.equal(f.type, 'application/pdf');
  const p = inspect(f.bytes);
  assert.equal(p.pages, 1);
  assert.ok(p.objectsFound);
  assert.ok(Math.abs(p.boxes[0][0] - 186 * 72 / 25.4) < 0.01, 'width ' + p.boxes[0][0]);
  assert.ok(p.boxes[0][1] > p.boxes[0][0], 'taller than it is wide');
  const [w, h] = p.images[0];
  assert.ok(Math.abs(p.boxes[0][1] / p.boxes[0][0] - h / w) < 0.002, 'the page is the shape of the picture on it');
  assert.equal(await page.evaluate(() => !!window.__printed), false, 'no print dialog');
});

app('"Print A4" hands over A4 pages, each no taller than the paper', async ({ open }) => {
  const page = await open();
  await fill(page);
  await capture(page);
  await page.evaluate(() => { document.getElementById('rep-end').value = shiftISO(todayISO(), -1); openReport(7); });
  await page.click('#rep-a4');
  const p = inspect((await shared(page)).bytes);
  assert.ok(p.pages >= 1 && p.pages === p.count && p.pages === p.boxes.length);
  assert.ok(p.objectsFound);
  for (const [w, h] of p.boxes) { assert.ok(Math.abs(w - 595.28) < 0.01); assert.ok(Math.abs(h - 841.89) < 0.01); }
  for (const [w, h] of p.images) assert.ok(h / w <= 271 / 184 + 0.001, 'a slice fits the 184 × 271 mm box inside the margins');
  assert.equal(await page.evaluate(() => !!window.__printed), false, 'no print dialog here either');
});

app('closing the report gives the page back', async ({ open }) => {
  const page = await open();
  await fill(page);
  await page.evaluate(() => openReport(3));
  assert.equal(await page.evaluate(() => document.getElementById('rep').classList.contains('on')), true);
  await page.click('#rep-close');
  assert.equal(await page.evaluate(() => document.getElementById('rep').classList.contains('on')), false);
  assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
});
