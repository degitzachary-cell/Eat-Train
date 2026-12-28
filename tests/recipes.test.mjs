/* Recipes: the eight that ship, portions and variations, logging a serve, and
   the ingredient editor. */

import { app, assert } from './lib.mjs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const KC = 4.184;
const built = JSON.parse(await readFile(fileURLToPath(new URL('../tools/recipes.built.json', import.meta.url)), 'utf8'));
const idx = (page, name) => page.evaluate(n => S.recipes.findIndex(r => r.name === n), name);
const openRecipe = async (page, name) => { const i = await idx(page, name); await page.evaluate(i => openCook(i), i); return i; };

app('eight recipes ship, each for two, each with its method and variations', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => SEED_RECIPES.map(x => [x.name, x.servings, x.items.length > 3, x.method.length > 3, x.mods.length]));
  assert.equal(r.length, 8);
  for (const [name, serves, items, method, mods] of r) {
    assert.equal(serves, 2, name);
    assert.ok(items && method, name + ' has ingredients and a method');
    assert.ok(mods >= 3 && mods <= 5, name + ' has ' + mods + ' variations');
  }
});

app('every ingredient of every shipped recipe is a food in the table', async ({ open }) => {
  const page = await open();
  const missing = await page.evaluate(() => SEED_RECIPES.flatMap(r =>
    r.items.concat(r.mods.flatMap(m => m.add || []))
     .filter(i => !foodByKey(i.key)).map(i => r.name + ': ' + i.key)));
  assert.deepEqual(missing, []);
});

app('each recipe computes to within 15% of the energy its author claimed', async ({ open }) => {
  const page = await open();
  const got = await page.evaluate(KC => Object.fromEntries(S.recipes.map(r => {
    const t = nutritionOf(r.items);
    return [r.name, t.kj / KC / r.servings];
  })), KC);
  let close = 0;
  for (const r of built) {
    const off = Math.abs(got[r.name] - r.check.kcal) / r.check.kcal;
    assert.ok(off < 0.15, `${r.name}: ${Math.round(got[r.name])} kcal against a claimed ${r.check.kcal}`);
    if (off < 0.08) close++;
  }
  assert.equal(built.length, 8);
  assert.equal(close, 6, 'six of the eight are within 8%');
});

app('a recipe\'s numbers come from its ingredients, not from what was saved with it', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const rec = S.recipes.find(x => x.name === 'Pad grapao');
    const a = nutritionOf(rec.items).kj;
    rec.kj = 1; rec.p = 1;                       // vandalise the stored totals
    invalidateFoods();
    return { a, b: nutritionOf(rec.items).kj };
  });
  assert.equal(r.a, r.b);
});

/* --------------------------------------------------- portions and variations */

app('opposite variations take turns and different ones stack', async ({ open }) => {
  const page = await open();
  const i = await openRecipe(page, 'Pad grapao');
  const r = await page.evaluate(i => {
    const rec = S.recipes[i], at = n => rec.mods.findIndex(m => m.name === n);
    const names = () => cookCtx.mods.map(k => rec.mods[k].name);
    toggleMod(rec, at('Less carbs'));  const a = names();
    toggleMod(rec, at('More carbs'));  const b = names();
    toggleMod(rec, at('More protein')); const c = names();
    toggleMod(rec, at('More protein')); const d = names();
    return { a, b, c, d };
  }, i);
  assert.deepEqual(r.a, ['Less carbs']);
  assert.deepEqual(r.b, ['More carbs'], 'the same argument with two answers');
  assert.deepEqual(r.c, ['More carbs', 'More protein'], 'a different one stacks');
  assert.deepEqual(r.d, ['More carbs'], 'and switches off again');
});

app('a variation changes a copy; where two touch one ingredient the larger wins, once', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const rec = S.recipes.find(x => x.name === 'Caramelised onion pasta with paprika chicken');
    const before = JSON.stringify(rec.items);
    const at = n => rec.mods.findIndex(m => m.name === n);
    const both = applyMods(rec, [at('More protein'), at('More calcium')]);
    const ricotta = both.filter(i => /ricotta/i.test(i.name));
    const pp = applyMods(rec, [at('More protein')]);
    return { untouched: JSON.stringify(rec.items) === before, ricotta: ricotta.map(i => i.grams),
             cream: pp.filter(i => /Cream/.test(i.name)).length,
             chicken: [rec.items.find(i => /Chicken/.test(i.name)).grams, pp.find(i => /Chicken/.test(i.name)).grams] };
  });
  assert.ok(r.untouched, 'the recipe itself is never edited by a variation');
  assert.deepEqual(r.ricotta, [100], 'one lot of ricotta, at the larger of the two amounts');
  assert.equal(r.cream, 0, 'an ingredient set to zero is dropped');
  assert.ok(r.chicken[1] > r.chicken[0]);
});

app('portions scale the weights and leave a serve the same size', async ({ open }) => {
  const page = await open();
  const i = await openRecipe(page, 'Pad grapao');
  const read = () => page.evaluate(() => ({
    people: cookCtx.people,
    chicken: document.querySelector('#cook-body .pane .row .row-kj').textContent.trim(),
    serve: document.querySelector('#cook-body .readout .v').textContent.trim(),
  }));
  const two = await read();
  assert.equal(two.people, 2, 'it opens on the number it was written for');
  assert.equal(two.chicken, '300 g');
  await page.evaluate(() => { cookCtx.people = 6; renderCook(); });
  const six = await read();
  assert.equal(six.chicken, '900 g');
  assert.equal(six.serve, two.serve, 'energy per serve does not move');
  assert.match(await page.evaluate(() => document.getElementById('cook-body').textContent), /Scaled from 2/);
  assert.deepEqual(await page.evaluate(() => PORTIONS), [1, 2, 3, 4, 5, 6, 8, 10, 12]);
  assert.ok(i >= 0);
});

app('logging a serve records what was cooked, at one serve of it', async ({ open }) => {
  const page = await open();
  const i = await openRecipe(page, 'Pad grapao');
  const r = await page.evaluate(i => {
    const rec = S.recipes[i];
    toggleMod(rec, rec.mods.findIndex(m => m.name === 'More protein'));
    const whole = nutritionOf(applyMods(rec, cookCtx.mods));
    logCooked('dinner');
    const e = S.days[todayISO()].meals.dinner[0];
    return { name: e.name, kj: e.kj, half: whole.kj / 2, items: e.items.length, base: rec.items.length,
             used: S.mealUse.dinner['Pad grapao'].n };
  }, i);
  assert.equal(r.name, 'Pad grapao · more protein');
  assert.ok(Math.abs(r.kj - r.half) < 0.01, 'one serve of a two-serve batch');
  assert.equal(r.items, r.base + 1, 'the variation\'s ingredients, the fried egg included');
  assert.equal(r.used, 1, 'and it counts toward that meal\'s search history');
});

app('a recipe that ships can be edited and cannot be deleted', async ({ open }) => {
  const page = await open();
  await openRecipe(page, 'Pad grapao');
  assert.equal(await page.evaluate(() => !!document.querySelector('#cook-body [data-del-rec]')), false);
  assert.match(await page.evaluate(() => document.getElementById('cook-body').textContent), /ships with the app/);
  await page.evaluate(() => {
    S.recipes.push({ name: 'Mine', servings: 1, items: [], method: [], mods: [], kj: 500, p: 10, f: 5, c: 20, totalG: 200, serveG: 200, m: {} });
    save();
  });
  await openRecipe(page, 'Mine');
  assert.equal(await page.evaluate(() => !!document.querySelector('#cook-body [data-del-rec]')), true);
});

/* ----------------------------------------------------------------- the editor */

const edit = async (page, name) => { await openRecipe(page, name); await page.click('[data-edit-rec]'); };

app('editing a recipe keeps the label on every ingredient', async ({ open }) => {
  const page = await open();
  await edit(page, 'Slow-cooked lamb leg ragu');
  assert.equal(await page.evaluate(() => document.querySelector('#items-body .row .t').textContent), 'Diced lamb leg');
  await page.fill('[data-item="0"]', '500');
  await page.click('#items-save');
  const r = await page.evaluate(() => { const rec = S.recipes.find(x => x.name === 'Slow-cooked lamb leg ragu');
    return [rec.items[0].grams, rec.items[0].label, rec.items.filter(i => i.label).length, rec.items.length]; });
  assert.deepEqual(r, [500, 'Diced lamb leg', 16, 16], 'saving used to rewrite every ingredient to its database name');
});

app('a weight over 999 g shows in its field', async ({ open }) => {
  const page = await open();
  await edit(page, 'Slow-cooked lamb leg ragu');
  const blank = await page.evaluate(() => [...document.querySelectorAll('#items-body [data-item]')]
    .map((x, i) => [x.value, itemsCtx.draft[i].grams]).filter(([v, g]) => v === '' || Math.abs(+v - g) > 0.05));
  assert.deepEqual(blank, [], '"1,000" is not a valid value for a number input');
  assert.ok(await page.evaluate(() => itemsCtx.draft.some(i => i.grams >= 1000)), 'the litre of stock is there to test it');
});

app('an ingredient can be added, and backing out of the picker keeps the edit', async ({ open }) => {
  const page = await open();
  await edit(page, 'Slow-cooked lamb leg ragu');
  await page.fill('#items-name', 'Ragu, my way');
  await page.fill('[data-item="0"]', '500');

  await page.click('#items-add');
  assert.equal(await page.evaluate(() => document.getElementById('sh-search-title').textContent), 'Add an ingredient');
  await page.click('#sh-search .sheet-close');
  assert.equal(await page.evaluate(() => openSheet), 'sh-items', 'closing the picker goes back, not out');
  assert.equal(await page.evaluate(() => document.getElementById('items-name').value), 'Ragu, my way');
  assert.equal(await page.evaluate(() => itemsCtx.draft[0].grams), 500);

  await page.click('#items-add');
  await page.fill('#q', 'mushroom');
  await page.waitForSelector('#results [data-food]');
  await page.click('#results [data-food]');
  assert.equal(await page.evaluate(() => openSheet), 'sh-items');
  assert.equal(await page.evaluate(() => itemsCtx.draft.length), 17);
  const added = await page.evaluate(() => itemsCtx.draft.at(-1));
  assert.ok(added.grams > 0 && added.key && added.label === '', 'at a household measure, with no label of its own');

  await page.click('#items-save');
  const r = await page.evaluate(() => { const rec = S.recipes.find(x => x.name === 'Ragu, my way');
    return rec && [rec.items.length, rec.items[0].grams, rec.bi]; });
  assert.deepEqual(r, [17, 500, 'Slow-cooked lamb leg ragu'], 'renamed, and still the recipe that ships');
});

app('editing one logged serve changes that day and not the recipe', async ({ open }) => {
  const page = await open();
  const i = await openRecipe(page, 'Pad grapao');
  await page.evaluate(() => logCooked('dinner'));
  const before = await page.evaluate(i => JSON.stringify(S.recipes[i].items), i);
  const kj0 = await page.evaluate(() => S.days[todayISO()].meals.dinner[0].kj);
  await page.evaluate(() => {
    const e = S.days[todayISO()].meals.dinner[0];
    openItems({ mode: 'entry', meal: 'dinner', idx: 0, items: e.items, title: 'x', cta: 'Save', note: '' });
    itemsCtx.draft[0].grams = 10; saveItems();
  });
  assert.ok(await page.evaluate(() => S.days[todayISO()].meals.dinner[0].kj) < kj0);
  assert.equal(await page.evaluate(i => JSON.stringify(S.recipes[i].items), i), before);
});
