/* Reading a Nutrition Information Panel. The model's answer arrives as a
   stream of one-JSON-object-per-line, and panelLine() turns each line into a
   field. The stream is faked here; the wire format it is faked in is the one
   claude-proxy relays from the Messages API. */

import { app, assert } from './lib.mjs';

const KC = 4.184;

/* Open the New food sheet with a read under way, and feed it lines. */
const start = page => page.evaluate(() => {
  openCustom(); sheet('sh-custom');
  panelCtx = { got: 0, serveG: 0, micros: null, extra: null, liquid: false, form: '', done: false };
  customOwnMicro = null; customOwnExtra = null; customLiquid = false; customServeG = 0; customForm = '';
  panelUnitLabels();
});
const feed = (page, lines) => page.evaluate(ls => ls.forEach(l => panelLine(l)), lines);
const field = (page, id) => page.evaluate(id => document.getElementById(id).value, id);
const basis = page => page.evaluate(() => document.querySelector('#c-basis [aria-pressed="true"]').dataset.basis);
const saved = page => page.evaluate(() => S.custom.at(-1));

app('a food panel fills the form per 100 g and saves the serve as a portion', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, [
    { f: 'name', v: 'Muesli bar, oat & honey' }, { f: 'unit', v: 'g' }, { f: 'serve_g', v: 35 },
    { f: 'kj', p100: 1700, serve: 595 }, { f: 'protein', p100: 8, serve: 2.8 }, { f: 'fat', p100: 14 },
    { f: 'sat', p100: 3 }, { f: 'carbs', p100: 60 }, { f: 'sugars', p100: 22 }, { f: 'fibre', p100: 7 },
    { f: 'sodium', p100: 120 }, { f: 'ca', p100: 90 }, { f: 'done' },
  ]);
  assert.equal(await field(page, 'c-name'), 'Muesli bar, oat & honey');
  assert.equal(await basis(page), '100');
  assert.ok(Math.abs(+(await field(page, 'c-kj')) - 1700 / KC) < 0.01, 'energy shows in the unit the app is set to');
  assert.equal(+(await field(page, 'c-p')), 8);
  assert.equal(await page.evaluate(() => panelCtx.got), 11, 'ten nutrient rows and the name; the unit and the end mark are not fields');
  await page.click('#c-save');
  const f = await saved(page);
  assert.ok(Math.abs(f.kj - 1700) < 0.01, 'stored in kilojoules whatever was shown');
  assert.deepEqual([f.p, f.f, f.sat, f.c, f.sug, f.fib, f.na], [8, 14, 3, 60, 22, 7, 120]);
  assert.deepEqual(f.m, { ca: 90 }, 'only the rows the pack printed');
  assert.deepEqual(f.serves.map(s => [s.label, s.g]), [['serve (35 g)', 35], ['100 g', 100]]);
  assert.equal(f.liquid, false);
});

app('a panel with only a per-serve column is converted through its serve size', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, [{ f: 'name', v: 'Gel' }, { f: 'serve_g', v: 40 }, { f: 'kj', serve: 400 }, { f: 'carbs', serve: 22 },
                    { f: 'sodium', serve: 50 }]);
  assert.equal(+(await field(page, 'c-c')), 55);
  assert.equal(+(await field(page, 'c-na')), 125);
  await page.click('#c-save');
  assert.ok(Math.abs((await saved(page)).kj - 1000) < 0.1, 'the form holds two decimals of a Calorie, so the round trip is that close');
});

app('rows that cannot be used are dropped rather than guessed', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, [
    { f: 'protein', serve: 10 },                    // per serve, with no serve size yet
    { f: 'fat', p100: -4 }, { f: 'carbs', p100: 'lots' }, { f: 'nonsense', p100: 5 },
    null, {}, { f: 'serve_g', v: 0 }, { f: 'serves', v: 6 },
  ]);
  assert.deepEqual([await field(page, 'c-p'), await field(page, 'c-f'), await field(page, 'c-c')], ['', '', '']);
  assert.equal(await page.evaluate(() => panelCtx.got), 0);
});

app('a name already typed is not overwritten by the read', async ({ open }) => {
  const page = await open();
  await start(page);
  await page.fill('#c-name', 'What I call it');
  await feed(page, [{ f: 'name', v: 'What the pack calls it' }]);
  assert.equal(await field(page, 'c-name'), 'What I call it');
});

app('a drink reads and saves in millilitres', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, [{ f: 'name', v: 'Iced coffee' }, { f: 'unit', v: 'mL' }, { f: 'serve_g', v: 500 },
                    { f: 'kj', p100: 250 }, { f: 'caf', p100: 30 }]);
  assert.equal(await page.evaluate(() => document.querySelector('#c-basis [data-basis="100"]').textContent), 'Per 100 mL');
  await page.click('#c-save');
  const f = await saved(page);
  assert.equal(f.liquid, true);
  assert.deepEqual(f.serves.map(s => s.label), ['serve (500 mL)', '100 mL']);
  assert.equal(f.m.caf, 30);
});

/* ---------------------------------------------------------------- supplements */

const CAPSULE = [
  { f: 'name', v: 'Niacinamide 500 mg' }, { f: 'form', v: 'Capsule' },
  { f: 'b3', serve: 500 }, { f: 'zn', serve: 15 },
  { f: 'other', label: 'Rosehip extract', serve: 25, u: 'mg' },
  { f: 'other', label: 'rosehip extract', serve: 25, u: 'mg' },
  { f: 'done' },
];

app('a supplement shows what the label prints: per capsule, not per 100 g', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, CAPSULE);
  assert.equal(await basis(page), 'serve');
  assert.equal(await field(page, 'c-serveg'), '1', 'one capsule stands for one gram, declared rather than guessed');
  assert.equal(await page.evaluate(() => document.querySelector('#c-basis [data-basis="serve"]').textContent), 'Per capsule');
  assert.equal(await page.evaluate(() => document.querySelector('#c-serve-wrap span').textContent), 'One capsule counts as (g)');
  const chips = await page.evaluate(() => document.getElementById('c-mic-row').textContent);
  assert.match(chips, /500 mg\s*niacin/i);
  assert.match(chips, /15 mg\s*zinc/i);
  assert.doesNotMatch(chips, /50,?000/, 'the per-100 g figure that read like a fault');
  assert.match(chips, /Shown per capsule/);
  assert.match(chips, /25 mg\s*rosehip extract/i, 'a row the app has no column for is still shown, per capsule');
  assert.equal(await page.evaluate(() => panelCtx.extra.length), 1, 'the same extra row twice is kept once');
});

app('a saved supplement logs by the capsule at exactly the label\'s dose', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, CAPSULE);
  await page.click('#c-save');
  const f = await saved(page);
  assert.equal(f.unitForm, 'capsule');
  assert.deepEqual(f.serves.map(s => [s.label, s.g]), [['capsule', 1], ['2 capsules', 2], ['3 capsules', 3]]);
  assert.equal(f.m.b3, 50000, 'stored per 100 g like every other food');
  assert.deepEqual(f.x, [{ label: 'Rosehip extract', v: 2500, u: 'mg' }]);

  const r = await page.evaluate(() => {
    const food = foodByName('Niacinamide 500 mg');
    const m = serveOptions(food);
    const two = nutritionOf([{ key: food.key, name: food.name, grams: m[1].g }]);
    return { first: m[0].label, firstG: m[0].g, b3: two.m.b3, zn: two.m.zn, kj: two.kj };
  });
  assert.equal(r.first, 'capsule', 'the capsule is the default portion');
  assert.equal(r.firstG, 1);
  assert.equal(r.b3, 1000, 'two capsules');
  assert.equal(r.zn, 30);
  assert.equal(r.kj, 0);
});

app('a liquid supplement is a drink, not a capsule', async ({ open }) => {
  const page = await open();
  await start(page);
  await feed(page, [{ f: 'name', v: 'Liquid iron' }, { f: 'form', v: 'ml' }, { f: 'serve_g', v: 10 }, { f: 'fe', serve: 20 }]);
  assert.equal(await basis(page), '100');
  assert.equal(await page.evaluate(() => [customLiquid, customForm]).then(String), 'true,');
  await page.click('#c-save');
  const f = await saved(page);
  assert.equal(f.liquid, true);
  assert.equal(f.unitForm, undefined);
  assert.equal(f.m.fe, 200);
});

/* ------------------------------------------------------------------ the wire */

/* The answer as claude-proxy relays it: server-sent events, cut here at
   arbitrary bytes so frames and lines both straddle chunks, and with no
   newline after the last row. */
const stubStream = (page, text, { stop = 'end_turn', status = 200 } = {}) => page.evaluate(([text, stop, status]) => {
  sbEnsureToken = () => Promise.resolve();
  sbHeaders = () => ({ 'Content-Type': 'application/json' });
  window.fetch = (url, init) => {
    window.__req = { url: String(url), body: JSON.parse(init.body) };
    if (status !== 200) return Promise.resolve(new Response('nope', { status }));
    const frames = [];
    for (let i = 0; i < text.length; i += 7)
      frames.push('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: text.slice(i, i + 7) } }) + '\n\n');
    frames.push('data: ' + JSON.stringify({ type: 'message_delta', delta: { stop_reason: stop } }) + '\n\n');
    const bytes = new TextEncoder().encode(frames.join(''));
    let at = 0;
    return Promise.resolve(new Response(new ReadableStream({
      pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.slice(at, at + 23)); at += 23; },
    }), { status: 200 }));
  };
}, [text, stop, status]);

/* One read of one photograph, through the sweep and into the form. */
const readOnce = page => page.evaluate(async () => {
  startScan = () => {};                       // no camera: the photograph is handed over below
  openScan('panel');
  sweep = newSweep();
  await sweepRead(sweep, { data: 'data:image/jpeg;base64,AAAA', score: 1 });
  if (sweep) finishSweep(sweep);
});

const ANSWER = ['{"f":"name","v":"Protein yoghurt"}', '{"f":"unit","v":"g"}', '{"f":"serve_g","v":160}',
  'not json at all', '{"f":"kj","p100":300}', '{"f":"protein","p100":10.5}', '{"f":"sodium","p100":45}'].join('\n');

app('a streamed read fills the form, the last unterminated row included', async ({ open }) => {
  const page = await open();
  await stubStream(page, ANSWER);
  await readOnce(page);
  assert.equal(await field(page, 'c-name'), 'Protein yoghurt');
  assert.equal(+(await field(page, 'c-p')), 10.5);
  assert.equal(+(await field(page, 'c-na')), 45, 'the row the answer ended on, which has no newline after it');
  assert.match(await page.evaluate(() => document.getElementById('c-panel-note').textContent), /^5 fields read off the panel in 1 look\. Check them/);

  const req = await page.evaluate(() => window.__req);
  assert.match(req.url, /\/functions\/v1\/claude-proxy$/);
  assert.equal(req.body.model, 'claude-opus-5');
  assert.equal(req.body.max_tokens, 8000);
  assert.equal(req.body.stream, true);
  assert.deepEqual(req.body.output_config, { effort: 'low' });
  assert.equal(req.body.userMsg[0].source.data, 'AAAA');
  assert.match(req.body.systemPrompt, /capsule/i, 'the instructions cover supplements');
});

app('an answer cut off for length says so', async ({ open }) => {
  const page = await open();
  await stubStream(page, ANSWER, { stop: 'max_tokens' });
  await readOnce(page);
  assert.match(await page.evaluate(() => document.getElementById('c-panel-note').textContent), /ran out of room/);
});

app('a failed read leaves the form usable and says to type it', async ({ open }) => {
  const page = await open();
  await stubStream(page, ANSWER, { status: 500 });
  await readOnce(page);
  assert.equal(await page.evaluate(() => document.getElementById('c-panel-note').textContent.trim()), 'That did not come back. Type the panel instead.');
  assert.equal(await field(page, 'c-name'), '');
});

app('a photograph with nothing on it says so', async ({ open }) => {
  const page = await open();
  await stubStream(page, '{"f":"done"}');
  await readOnce(page);
  assert.match(await page.evaluate(() => document.getElementById('scan-note').textContent), /Nothing readable/);
  assert.equal(await page.evaluate(() => openSheet), 'sh-scan', 'the camera stays open for another go');
});

/* ----------------------------------------------------------------- the sweep */

const merge = (page, ...reads) => page.evaluate(reads => {
  const m = sweepMerge(reads.map((rows, i) => ({ rows, score: i + 1 })));
  return Object.fromEntries(Object.entries(m).map(([k, x]) => [k, { v: x.v, votes: x.votes, split: x.split }]));
}, reads);
const n = (f, p100, more) => ({ f, p100, ...more });
const FULL = [n('kj', 1700), n('protein', 8), n('fat', 14), n('sat', 3), n('carbs', 60), n('sugars', 22), n('fibre', 7), n('sodium', 120)];

app('a row one photograph missed is filled by another', async ({ open }) => {
  const page = await open();
  const m = await merge(page, FULL, [n('sodium', 120), n('ca', 90), { f: 'other', label: 'Vitamin K', u: 'ug', p100: 12 }],
    [n('fe', 4), { f: 'other', label: 'VITAMIN K ', u: 'ug', p100: 12 }]);
  assert.equal(m.ca.v, 90);
  assert.equal(m.fe.v, 4);
  assert.equal(m['other:vitamin k'].votes, 2, 'one row, however its label was capitalised');
});

app('a digit misread once is outvoted, whichever read it was in', async ({ open }) => {
  const page = await open();
  for (const order of [[80, 8, 8], [8, 80, 8], [8, 8, 80]])
    assert.equal((await merge(page, ...order.map(p => [n('protein', p)]))).protein.v, 8);
});

app('one read each way is settled by which adds up', async ({ open }) => {
  const page = await open();
  const wrong = FULL.map(o => o.f === 'fat' ? n('fat', 44) : o);
  for (const reads of [[FULL, wrong], [wrong, FULL]]) {
    const m = await merge(page, ...reads);
    assert.equal(m.fat.v, 14);
    assert.equal(m.fat.split, true, 'and it is still reported as unsettled');
  }
});

app('a serve size found late converts the rows that were waiting on it', async ({ open }) => {
  const page = await open();
  const m = await merge(page, [n('carbs', undefined, { serve: 22 })], [{ f: 'serve_g', v: 40 }], [n('carbs', 55.2)]);
  assert.equal(m.carbs.v, 55.2, 'the printed per-100 figure is preferred to one worked up from the serve');
  assert.equal(m.carbs.votes, 2, 'and the two are the same row, rounding aside');
});

app('capsules are compared per capsule', async ({ open }) => {
  const page = await open();
  const cap = [{ f: 'form', v: 'capsule' }, { f: 'b3', serve: 500 }];
  const m = await merge(page, cap, cap);
  assert.deepEqual(m.b3, { v: 500, votes: 2, split: false });
});

app('it is finished only when everything is there twice and nothing is cut off', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(([full, ca]) => {
    const settled = (reads, more) => { const sw = { ...newSweep(), done: reads.length, still: 1, reads: reads.map(rows => ({ rows, score: 1 })), ...more };
      return sweepSettled(sw, sweepMerge(sw.reads)); };
    return { good: settled([full, full]), once: settled([full]), lone: settled([full, [...full, ca]]),
             edge: settled([full, full], { edge: 'bottom' }), moving: settled([full, full], { still: 0 }),
             noSodium: settled([full.slice(0, -1), full.slice(0, -1)]),
             sum: settled([full, full].map(f => f.map(o => o.f === 'kj' ? { f: 'kj', p100: 1100 } : o))) };
  }, [FULL, n('ca', 90)]);
  assert.deepEqual(r, { good: true, once: false, lone: false, edge: false, moving: false, noSodium: false, sum: false });
});

app('figures over a thousand reach the form', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => setUnit('kj'));
  await start(page);
  await feed(page, [{ f: 'name', v: 'Soy sauce' }, n('kj', 1250), n('sodium', 5600)]);
  assert.equal(await field(page, 'c-kj'), '1250');
  assert.equal(await field(page, 'c-na'), '5600', 'a number box silently refuses "5,600"');
});
