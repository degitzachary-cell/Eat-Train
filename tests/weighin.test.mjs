/* The weigh-in form questioning a reading that looks like a slipped digit. */
import { app, assert } from './lib.mjs';

const seed = (page, list) => page.evaluate(list => {
  S.weights = list.map(([ago, kg]) => ({ d: shiftISO(todayISO(), -ago), kg })); save(); renderAll();
}, list);
const record = (page, kg) => page.evaluate(kg => {
  if (kg !== undefined) { el('wl-kg').value = kg; el('wl-kg').dispatchEvent(new Event('input', { bubbles: true })); }
  el('wl-save').click();
  const w = S.weights.find(w => w.d === DAY);
  return { saved: w ? w.kg : null, asked: !el('wl-odd').hidden, text: el('wl-odd').textContent,
           button: el('wl-save').textContent };
}, kg);

app('85 typed for 75 is questioned, and kept only if pressed again', async ({ open }) => {
  const page = await open();
  await seed(page, [[8, 74.2], [9, 75]]);
  const first = await record(page, 85);
  assert.equal(first.saved, null);
  assert.ok(first.asked);
  assert.match(first.text, /around 74\.2 kg.*85/);
  const again = await record(page);
  assert.equal(again.saved, 85);
  assert.equal(again.asked, false);
  assert.equal(again.button, 'Record for today', 'the button keeps its date');
});

app('correcting the figure saves at once, and a second slip is asked about again', async ({ open }) => {
  const page = await open();
  await seed(page, [[1, 74.2], [2, 75]]);
  await record(page, 85);
  assert.ok((await record(page, 57)).asked, 'a different odd figure is a new question');
  const right = await record(page, 74.5);
  assert.equal(right.saved, 74.5);
  assert.equal(right.asked, false);
});

app('ordinary readings, a first weigh-in and a long gap are not questioned', async ({ open }) => {
  const page = await open();
  await seed(page, []);
  assert.equal((await record(page, 85)).saved, 85, 'nothing to compare the first one with');
  await seed(page, [[1, 75], [2, 74.2], [3, 74.8]]);
  assert.equal((await record(page, 72.5)).saved, 72.5, 'a dry morning');
  await seed(page, [[84, 90]]);
  assert.equal((await record(page, 79)).saved, 79, 'eleven kilos over twelve weeks');
});

app('a bad reading already saved does not make good ones look wrong', async ({ open }) => {
  const page = await open();
  await seed(page, [[1, 85], [8, 74.2], [9, 75]]);
  assert.equal((await record(page, 74)).saved, 74);
});

app('an odd reading kept on purpose is saved but left out of the trend for now', async ({ open }) => {
  const page = await open();
  await seed(page, [[1, 74.4], [4, 74.2], [8, 75]]);
  const before = await page.evaluate(() => bodyKg());
  await record(page, 85);
  assert.equal((await record(page)).saved, 85);
  assert.equal(await page.evaluate(() => bodyKg()), before);
  assert.match(await page.evaluate(() => el('toast').textContent), /once later weigh-ins agree/);
});
