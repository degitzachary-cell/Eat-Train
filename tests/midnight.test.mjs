/* The app left open past midnight. A home-screen app is resumed far more often
   than it is opened, so the day it started on cannot be trusted. */

import { app, assert } from './lib.mjs';

/* The phone is put down in the evening and picked up `days` later. */
const pickUp = (page, days = 1) => page.evaluate(n => {
  const real = window.__today || (window.__today = todayISO);
  window.todayISO = () => shiftISO(real(), n);
  document.dispatchEvent(new Event('visibilitychange'));
}, days);
const offset = page => page.evaluate(() => daysBetween(todayISO(), DAY));

app('picked up the next morning, the diary is on the new day', async ({ open }) => {
  const page = await open();
  await pickUp(page);
  assert.equal(await offset(page), 0);
  assert.match(await page.textContent('#d-label'), /Today/);
  await page.evaluate(() => addWater(250));
  assert.equal(await page.evaluate(() => S.days[todayISO()].water.length), 1);
  assert.equal(await page.evaluate(() => ((S.days[shiftISO(todayISO(), -1)] || {}).water || []).length), 0);
});

app('a past day somebody went back to stays on screen, with its label right', async ({ open }) => {
  const page = await open();
  await page.click('#d-prev');
  await pickUp(page);
  assert.equal(await offset(page), -2);
  assert.doesNotMatch(await page.textContent('#d-label'), /Yesterday|Today/);
  await page.click('#d-next'); await page.click('#d-next');
  assert.equal(await offset(page), 0);
  await pickUp(page, 2);
  assert.equal(await offset(page), 0, 'back on today, it follows the next midnight');
});

app('a sheet that points at an entry holds the day until it is closed', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    searchTarget = 'dinner'; openQty(foodByName('Honey')); document.getElementById('qty-add').click();
    openMove('dinner', 0);
  });
  await pickUp(page);
  assert.equal(await offset(page), -1);
  await page.click('[data-moveto="lunch"]');
  assert.equal(await page.evaluate(() => S.days[DAY].meals.lunch[0].name), 'Honey');
  await pickUp(page);
  assert.equal(await offset(page), 0);
});
