/* The session form: what it offers again next time, and what it must not. */

import { app, assert, boot } from './lib.mjs';

const values = page => page.evaluate(() => Object.fromEntries(
  ['dur', 'pace', 'gain', 'actual', 'actualt'].map(k => [k, document.getElementById('rf-' + k).value])));
const fill = async (page, o) => { for (const k in o) await page.fill('#rf-' + k, o[k]); };
const last = page => page.evaluate(() => { const w = day(DAY).workouts.at(-1); return { mins: w.mins, km: w.km }; });

app('a run offers the last pace again, and not the last distance, time or hill', async ({ open }) => {
  const page = await open();
  await page.click('[data-v="train"]');
  await fill(page, { dur: '50', pace: '5:00', gain: '300', actual: '10.4', actualt: '52:00' });
  await page.click('#run-save');
  assert.deepEqual(await last(page), { mins: 52, km: 10.4 });
  const cleared = { dur: '50', pace: '5:00', gain: '', actual: '', actualt: '' };
  assert.deepEqual(await values(page), cleared);
  await boot(page, { reload: true });
  await page.evaluate(() => { closeOnboard(); switchView('train'); });
  assert.deepEqual(await values(page), cleared, 'nor after a relaunch');
  await fill(page, { dur: '30', pace: '6:00' });
  await page.click('#run-save');
  assert.deepEqual(await last(page), { mins: 30, km: 5 });
});

app('a recorded distance an older build saved is ignored', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    S.runLast = { 'run.dur': '40', 'run.actual': '10.4', 'run.actualt': '52:00', 'run.gain': '300' }; save();
  });
  await boot(page, { reload: true });
  await page.evaluate(() => { closeOnboard(); switchView('train'); });
  assert.deepEqual(await values(page), { dur: '40', pace: '5:30', gain: '', actual: '', actualt: '' });
});

app('a recorded distance survives changing the form around it', async ({ open }) => {
  const page = await open();
  await page.click('[data-v="train"]');
  await fill(page, { actual: '8.2' });
  await page.click('[data-rt="lift"]');
  await page.click('[data-rt="run"]');
  assert.equal((await values(page)).actual, '8.2');
  await page.click('[data-rm="workout"]');
  await fill(page, { actual: '12' });
  await page.click('[data-btw="jog"]');
  assert.equal(await page.inputValue('#rf-actual'), '12');
});
