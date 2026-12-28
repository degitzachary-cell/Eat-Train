/* The food data, portions and search. The table is text inside the page, so the
   first thing worth knowing after any rebuild of it is that every line still
   parses into a whole food. */

import { app, assert } from './lib.mjs';

const search = (page, q, meal = 'snack') => page.evaluate(([q, meal]) => {
  openSearch(meal); document.getElementById('q').value = q; runSearch();
  return [...document.querySelectorAll('#results [data-food] .t')].map(x => x.textContent);
}, [q, meal]);

/* ------------------------------------------------------------------ the data */

app('the counts are the ones the README states', async ({ open }) => {
  const page = await open();
  const n = await page.evaluate(() => ({
    fsanz: BUILTIN.length, derived: DERIVED_FOODS.length, dishes: DISH_FOODS.length, all: allFoods().length,
    byVolume: BUILTIN.filter(f => f.liquid).length,
    measured: BUILTIN.filter(f => f.key && MEASURE_MAP[f.key]).length,
    cats: new Set(allFoods().map(f => f.cat)).size,
  }));
  assert.deepEqual(n, { fsanz: 4127, derived: 4, dishes: 22, all: 4153, byVolume: 348, measured: 2604, cats: 25 });
});

app('every food is whole: a name, a key, finite macros and all 27 micronutrients', async ({ open }) => {
  const page = await open();
  const bad = await page.evaluate(() => allFoods().filter(f =>
    !f.name || !f.key || !f.cat ||
    ['kj', 'p', 'f', 'sat', 'c', 'sug', 'fib', 'na', 'alc'].some(k => !Number.isFinite(f[k]) || f[k] < 0) ||
    MICRO_KEYS.some(k => !Number.isFinite(f.m[k]) || f.m[k] < 0)
  ).map(f => f.name).slice(0, 5));
  assert.deepEqual(bad, []);
  assert.equal(await page.evaluate(() => MICRO_KEYS.length), 27);
});

app('no two foods share a key or a name', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const all = allFoods();
    return [all.length, new Set(all.map(f => f.key)).size, new Set(all.map(f => f.name)).size];
  });
  assert.equal(r[1], r[0], 'keys are unique');
  assert.equal(r[2], r[0], 'names are unique');
});

app('energy roughly agrees with the macros it sits beside', async ({ open }) => {
  const page = await open();
  /* Atwater with fibre at 8 kJ/g. A whole-table check for a shifted column:
     one field out of place and thousands of rows stop adding up. */
  const share = await page.evaluate(() => {
    const big = BUILTIN.filter(f => f.kj > 300);
    const ok = big.filter(f => {
      const est = f.p * 17 + f.f * 37 + f.c * 16 + f.fib * 8 + f.alc * 29;
      return Math.abs(est - f.kj) / f.kj < 0.2;
    });
    return ok.length / big.length;
  });
  assert.ok(share > 0.97, 'only ' + (share * 100).toFixed(1) + '% of foods add up');
});

app('derived foods and dishes say what they are', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => DERIVED_FOODS.concat(DISH_FOODS).map(f =>
    [f.name, typeof f.derived === 'string' && f.derived.length > 20, serveOptions(f).length > 2]));
  for (const [name, noted, portioned] of r) {
    assert.ok(noted, name + ' carries a note saying how it was worked out');
    assert.ok(portioned, name + ' has a portion of its own');
  }
  assert.equal(await page.evaluate(() => DISH_FOODS.every(f => f.cat === 'Eating out')), true);
});

app('the derived foods are the four the README describes', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const cro = foodByKey('D000004'), kiwi = foodByKey('D000001');
    const t = nutritionOf([{ key: 'D000004', name: cro.name, grams: 165, liquid: false }]);
    return { names: DERIVED_FOODS.map(f => f.name),
             rye: MEASURE_MAP.D000003.map(x => x[1]), cro: MEASURE_MAP.D000004.map(x => x[1]),
             croKj: Math.round(t.kj), kiwiFibre: kiwi.fib };
  });
  assert.equal(r.names.length, 4);
  assert.deepEqual(r.rye, [45, 35, 60]);
  assert.deepEqual(r.cro, [165, 120, 200]);
  assert.ok(Math.abs(r.croKj - 2816) < 3);
  assert.equal(r.kiwiFibre, 4.5, 'green kiwifruit, unpeeled: flesh fibre × 1.5');
});

/* ------------------------------------------------------------------ portions */

app('a drink is portioned in millilitres and a solid in grams', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const beer = allFoods().find(f => /^Beer, /.test(f.name) && f.liquid);
    const bread = foodByName('Bread, from white flour, commercial') || allFoods().find(f => /^Bread, /.test(f.name));
    return { beer: serveOptions(beer).map(s => s.label), bread: serveOptions(bread).map(s => s.label) };
  });
  assert.ok(r.beer.every(l => !/\d g\)/.test(l)), 'no gram portions on a beer: ' + r.beer.join(' | '));
  assert.ok(r.beer.some(l => /schooner/i.test(l)), 'the local sizes FSANZ never recorded');
  assert.ok(r.beer.at(-2) === '100 mL' && /^mL/.test(r.beer.at(-1)));
  assert.ok(r.bread.at(-2) === '100 g' && /^g/.test(r.bread.at(-1)));
});

app('a hand-written portion is dropped when FSANZ already gives that weight', async ({ open }) => {
  const page = await open();
  /* Among the portions that are not FSANZ's own and not the standing 100, none
     may sit within 8% of one that is. Two names for one vessel inside the
     hand-written list — a 375 mL can and a stubby — are left alone on purpose. */
  const clashes = await page.evaluate(() => allFoods().filter(f => {
    const official = (f.key && MEASURE_MAP[f.key]) || [];
    if (!official.length) return false;
    const mine = serveOptions(f).filter(s => !s.raw).slice(official.length, -1);
    return mine.some(s => official.some(o => Math.abs(o[1] - s.g) < s.g * 0.08));
  }).map(f => f.name).slice(0, 5));
  assert.deepEqual(clashes, []);
});

app('every food can always be logged by 100 and by a typed amount', async ({ open }) => {
  const page = await open();
  const missing = await page.evaluate(() => allFoods().filter(f => {
    const o = serveOptions(f);
    return !o.some(s => s.g === 100) || !o.at(-1).raw;
  }).length);
  assert.equal(missing, 0);
});

/* -------------------------------------------------------------------- search */

app('search bridges how FSANZ writes a name and how people type it', async ({ open }) => {
  const page = await open();
  assert.ok((await search(page, 'almonds')).some(n => /^Nut, almond/.test(n)), 'a plural finds the singular');
  assert.ok((await search(page, 'sourdough')).some(n => /sour dough/i.test(n)), 'spacing is ignored');
  assert.ok((await search(page, 'avo')).some(n => /^Avocado/.test(n)), 'a synonym');
  assert.ok((await search(page, 'flat white')).some(n => /flat white/i.test(n)), 'a phrase');
  assert.deepEqual(await search(page, 'zzzqqq'), []);
});

app('the food itself outranks a product made from it', async ({ open }) => {
  const page = await open();
  const r = await search(page, 'banana');
  const fruit = r.findIndex(n => /^Banana, /.test(n)), chip = r.findIndex(n => /chip/i.test(n));
  assert.ok(fruit >= 0 && (chip < 0 || fruit < chip), r.slice(0, 4).join(' | '));
});

app('the dishes are found in English and in Chinese', async ({ open }) => {
  const page = await open();
  assert.ok((await search(page, 'yum cha')).some(n => /dim sum/.test(n)));
  assert.ok((await search(page, '点心')).length >= 15, 'dim sum, in Chinese, finds the trolley');
  assert.match((await search(page, '小笼包'))[0], /Xiao long bao/);
  assert.match((await search(page, '蛋挞'))[0], /Egg tart/);
  assert.match((await search(page, 'praline'))[0], /caramel praline/);
});

app('the Chinese terms are escapes in the source, not literal characters', async ({ open }) => {
  const page = await open();
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const src = await readFile(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
  const a = src.indexOf('var PHRASES'), block = src.slice(a, src.indexOf('];', a));
  assert.ok(!/[\u4e00-\u9fff]/.test(block), 'a literal CJK character in the PHRASES block');
  assert.ok((block.match(/\\u[0-9a-f]{4}/gi) || []).length > 40);
  assert.equal(await page.evaluate(() => PHRASES.length), 61);
});

app('a list opens on what you eat at that meal, most-eaten first', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    const put = (n, meal, times) => { for (let i = 0; i < times; i++) pushRecent(n, meal); };
    put('Oats, rolled, uncooked', 'breakfast', 20);
    put('Egg, chicken, whole, raw', 'breakfast', 9);
    put('Lamb, roast, leg, lean, raw', 'dinner', 12);
    put('Nut, almond, raw/natural, unsalted', 'snack', 15);
    save();
  });
  assert.deepEqual((await search(page, '', 'breakfast')).slice(0, 2), ['Oats, rolled, uncooked', 'Egg, chicken, whole, raw']);
  assert.equal((await search(page, '', 'dinner'))[0], 'Lamb, roast, leg, lean, raw');
  assert.equal((await search(page, '', 'snack'))[0], 'Nut, almond, raw/natural, unsalted');
  assert.ok((await search(page, '', 'dinner')).includes('Oats, rolled, uncooked'),
    'what you ate at another meal is still in the list, behind this meal\'s own');
});

app('a saved food stays pinned above the meal\'s history', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) pushRecent('Oats, rolled, uncooked', 'breakfast');
    S.fav = ['Honey']; save();
  });
  assert.deepEqual((await search(page, '', 'breakfast')).slice(0, 2), ['Honey', 'Oats, rolled, uncooked']);
});

app('while typing, habit settles ties and a better name still wins', async ({ open }) => {
  const page = await open();
  await page.evaluate(() => { for (let i = 0; i < 30; i++) pushRecent('Oats, rolled, gluten free, uncooked', 'breakfast'); save(); });
  assert.equal((await search(page, 'oats', 'breakfast'))[0], 'Oats, rolled, gluten free, uncooked', 'your oats lead the other oats');
  assert.notEqual((await search(page, 'oats', 'dinner'))[0], 'Oats, rolled, gluten free, uncooked', 'only at the meal you eat them');
  assert.match((await search(page, 'cumin lamb', 'breakfast'))[0], /^Cumin lamb/, 'an exact name is not outranked by a habit');
  assert.equal(await page.evaluate(() => Math.min(useScore({ n: 999, t: Date.now() }) / 12, 3) * 9), 27, 'the lift is bounded');
});

app('a meal remembers at most sixty foods', async ({ open }) => {
  const page = await open();
  const n = await page.evaluate(() => {
    allFoods().slice(0, 90).forEach(f => pushRecent(f.name, 'lunch'));
    return Object.keys(S.mealUse.lunch).length;
  });
  assert.equal(n, 60);
});

app('the two ways out of a list are always on screen', async ({ open }) => {
  const page = await open();
  await search(page, 'ab');
  const short = await page.evaluate(() => document.getElementById('search-foot').textContent);
  assert.match(short, /Add new items by scanning the nutrition panel.*scan the barcode/);
  assert.doesNotMatch(short, /Open Food Facts/, 'the lookup waits for three characters');
  await search(page, 'abc');
  assert.match(await page.evaluate(() => document.getElementById('search-foot').textContent), /Search Open Food Facts for .abc/);
  assert.equal(await page.evaluate(() =>
    document.getElementById('search-foot').closest('#search-scroll')), null, 'and they sit outside the scroller');
});

app('a cooked weight is never offered on the dry food', async ({ open }) => {
  const page = await open();
  const r = await page.evaluate(() => {
    const labels = n => serveOptions(foodByName(n)).map(s => s.label);
    return {
      wrong: allFoods().filter(f => /\buncooked|\bdry\b|\braw\b|dried$/i.test(f.name) && !/\b(cooked|boiled|made from)\b/i.test(f.name))
        .filter(f => serveOptions(f).some(s => /\bcooked/.test(s.label))).map(f => f.name),
      rice: labels('Rice, white, uncooked'), lentil: labels('Lentil, dried'),
      cooked: labels('Lentil, dried, cooked'), pasta: labels('Pasta, white, plain, boiled, no added salt'),
    };
  });
  assert.deepEqual(r.wrong, []);
  assert.equal(r.rice[0], 'standard serve (40 g)');
  assert.equal(r.lentil[0], '100 g');
  assert.equal(r.cooked[0], 'cup cooked (180 g)', 'the cooked food keeps it');
  assert.equal(r.pasta[0], 'cup cooked (145 g)');
});

app('the words people use for soy, a stir fry, maccas and Weet-Bix find the food', async ({ open }) => {
  const page = await open();
  const first = async q => (await search(page, q))[0] || 'nothing';
  assert.equal(await first('soy sauce'), 'Sauce, soy, commercial');
  assert.match(await first('soy milk'), /^Soy beverage/);
  assert.match(await first('soya milk'), /^Soy beverage/);
  assert.match(await first('almond milk'), /^Almond beverage/);
  assert.match(await first('oat milk'), /^Oat beverage/);
  assert.match(await first('chicken stir fry'), /^Stir-fry.*chicken/);
  assert.match(await first('weet-bix'), /^Breakfast cereal, whole wheat, biscuit/);
  assert.match(await first('maccas'), /fast food chain/);
  assert.equal(await first('big mac'), 'Hamburger, beef patty, with cheese & lettuce, fast food chain');
});
