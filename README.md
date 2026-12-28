# Running Total

Food in, training out, and what's left to eat. A calorie and training tracker in a single HTML file,
built on **AUSNUT 2023** and the **Australian Food Composition Database, Release 3**
(FSANZ).

The app itself needs nothing: open `index.html` and it works, with no account and no
signal, and keeps working that way indefinitely. It was called TrueCount until build 101,
and a few deployed names still say so: the cache names in `sw.js` and the edge functions. Three things are layered on top for
anyone who wants them, and each degrades to nothing when it is absent — **sync** to a
Supabase project when you sign in, a **label reader** that sends up to six photographs to a
model on an explicit tap, and a **branded-product lookup** against Open Food Facts.

| | |
|---|---|
| Live site | <https://degitzachary-cell.github.io/Eat-Train/> |
| Repository | `degitzachary-cell/Eat-Train`, branch `main` |
| Hosting | GitHub Pages. No build. |
| The app | `index.html` — one file, about 1.5 MB and 18,200 lines, no dependencies |
| Backend | Supabase project `lsrxqviwgqjpuzzcqcpu` — optional, and **shared with another app** |
| Build shown in the app | **Me → Account and data**, at the foot: *Build* and *Served from*. `2026.12.28-101` as this was written. |
| This document | describes the app at commit `6324f4d` (9 September 2026) |

**Contents.** The first half explains what the app does and why each part is built the
way it is. The second half — [Operating it](#operating-it) onward — is for whoever runs
it: the architecture, the database, the keys, how to deploy, how to change the food data,
what is not tested, and what is unfinished.

1. [On a phone](#on-a-phone) · [Look](#look) · [What it does](#what-it-does) ·
   [First run](#first-run)
2. [The food data](#the-food-data) · [Portions](#portions) · [Search](#search) ·
   [Derived foods](#derived-foods) · [Eating out](#eating-out) ·
   [Supermarket products](#supermarket-products)
3. [Barcode scanning](#barcode-scanning) · [The search sheet](#the-search-sheet) ·
   [Reading the panel](#reading-the-panel) · [Supplements](#supplements) ·
   [Live lookup](#live-lookup) · [Bulk import](#bulk-import)
4. [Water](#water) · [Running](#running) · [Moving food between meals](#moving-food-between-meals) ·
   [Vitamins and minerals](#vitamins-and-minerals) · The ⓘ
5. [Coach](#coach) · [The coach report](#the-coach-report) · [Coaching](#coaching) · [Reminders](#reminders) · [Recipes](#recipes) ·
   [How the energy maths works](#how-the-energy-maths-works)
6. [Sync](#sync) · [Your data](#your-data)
7. [Operating it](#operating-it) · [Architecture](#architecture) ·
   [Repository layout](#repository-layout) · [Deploying](#deploying) ·
   [Supabase](#supabase) · [Keys and secrets](#keys-and-secrets) ·
   [State on the device](#state-on-the-device) · [Changing the food data](#changing-the-food-data) ·
   [Testing](#testing) · [Traps](#traps) · [Unfinished](#unfinished) ·
   [How this document was checked](#how-this-document-was-checked)
8. [Sources](#sources)

## On a phone

Open it in Safari or Chrome and use **Add to Home Screen**. It installs as a standalone
app — its own icon, no browser chrome, sky behind the status bar — because `manifest.webmanifest`
and the PNG icons sit next to `index.html`.

Those icons have to be real files. iOS ignores an SVG `apple-touch-icon`, and ignores a
`data:` URI in one too, and quietly falls back to a screenshot of the page instead. The
SVG favicon in the head still does the browser tab, where it stays sharp at any size.

The icon is the end of a running track: ink for what's eaten, white for what's left. It
runs to the edges, so iOS's corner rounding and Android's maskable crop both have
something to cut into. A phone keeps the icon and name it was installed with. To pick up
new ones, remove the app from the home screen and add it again.

**Sheets sit above the keyboard.** iOS does not shrink the page when the keyboard opens;
it scrolls the focused field into view and leaves anything fixed to the bottom of the
window behind the keys — which is where a two-row result list under a search field used
to go. Sheets are pinned to the bottom of the *visual* viewport instead and capped at its
height, less the status-bar inset so the close button never ends up behind the clock. Two
custom properties, `--kb` and `--vvh`, are kept current from `visualViewport` resize and
scroll. While a search is being typed above a keyboard the category chips collapse to
give the results the room, unless one of them is doing the filtering.

**It opens with no signal**, after one visit online. A service worker, `sw.js`, holds a
copy of the app and opens that first. See [Updates and offline](#updates-and-offline).

**The day moves on without a relaunch.** Left open past midnight, or picked up the next
morning, a diary that was on today moves to the new today and says so. A past day you
went back to stays where it is. An open Move or Ingredients sheet holds the change until
it is closed.

## Look

Sky, ink and white, set in Barlow. One palette, light only: there is no dark mode and no
`prefers-color-scheme` block.

**The track is the day.** Each main screen opens on one big number inside the end of a
running track. The lane is the day's budget. Ink fills it as you eat, and white is what's
left. Training runs along the inside lane in red, because it adds to the budget. Red means
training and, on a button, erasing something. The same track shows the week in seven
parts, a recipe or a portion before you add it, and the goal against what you burn.

The number counts and the lane draws when a value changes, and neither moves when
`prefers-reduced-motion` is set.

Colours resolve through the custom properties in `:root`. The lane is drawn by `lapAt`,
`lapSeg` and `lapTo`, all in one place. Rows are separated by hairlines, a section starts
with a 2px rule, and a choice is a row of words with the chosen one underlined.

## What it does

Five tabs, ordered by how often you actually use them. Where a tab runs long it splits
into sub-sections rather than a three-storey scroll — and where it does not, it is left
alone, because a diary is meant to scroll.

- **Today** — what's left to eat, then the day so far in the order it happened, with what
  was left after each meal and session. Macros, vitamins, water, the week and the weigh-in
  follow. *See each food* opens the entries, *Vitamins and minerals* opens nutrition in
  full, and **Week**, at the top, is the [week planner](#the-week-planner). **Add food**
  and **Add training** stay at the foot of the screen.
- **Train** — one session: Run, Lift or Other, with what it will add to today at the top.
  *Session*, *Steps*, and the day's *Log*.
- **Recipes** — what to cook, opening on what fits what is left of today.
- **Progress** — *Trend* (weight and composition), *Weigh in* (the form) and *Energy*
  (what you burn, the 14-day chart, weekly averages). The **coach report** opens from the
  foot of *Trend*.
- **Me** — a list, each row showing its current setting: *Your body*, *Goal*, *Energy*
  (the resting-rate equation, daily activity and the resulting numbers, always for today),
  *Reminders*, *Food database*, and *Account and data* (sign-in, sync, backup, the build
  number and the address the page was served from). *Your coach* joins them when there is
  one to choose.

**kJ or Cal** is a switch under Me, and a tap on the unit under the big number on Today
does the same. Nothing is stored in Calories, so it is a display choice.

**The food database** is not a tab. You hit it mid-flow when something is missing, so
the search sheet ends with *Scan a nutrition panel* and a quieter line under it for the
barcode. To browse or import, it is under Me.

## First run

The app cannot say anything useful without a body, and until now its defaults were
mine — anyone else opening it got a 32-year-old, 178 cm, 82 kg male and a set of
numbers that looked authoritative and belonged to someone else. Setup asks instead,
and will not hand over a number until it has enough to compute one honestly.

Five screens. **You** takes sex, age, height and weight, and nothing continues until
all four are in — sex and age also pick the Australian NRV band for the vitamin and
mineral targets, which differ by both. **Scale numbers** takes body fat, muscle mass
and bone mass off a Garmin Index S2 or similar, all optional and openly skippable,
because an invented body-fat number is worse than none. **Your day** takes the
non-exercise activity level and the goal. **Your coach** is for anyone working with one,
and is skipped in a tap by everyone else — see [Coaching](#coaching). Then it shows you the answer: resting rate,
baseline expenditure, today's target, and which of the three models produced it —
tissue-level if you gave it the scale numbers, Katch-McArdle on body fat alone,
Mifflin-St Jeor otherwise.

The weight typed during setup is also recorded as the first weigh-in, so the trend
line and the charts have something to start from rather than opening empty.

**An account stays optional.** Everything works from this browser alone, offline,
indefinitely. Signing in is offered first only so that someone arriving on a second
phone is not made to re-enter a body the server is already holding — and if they pick
it, setup closes as soon as the sync brings that body back. Every screen that offers
sign-in also offers a way past it.

Two ways in: **Continue with Google**, or a **six-digit code** emailed to you. Neither
involves a password. Google needs the app on the web, because OAuth has to redirect back
to an address — a copy of the file opened from disk has none, and says so.

**On a reinstalled phone, the account's settings win.** Sign in first and everything
comes back. Go through setup first and sign in afterwards, and the same thing happens:
a device that has never synced takes the body, goal, saved foods and coach already on
the account, and what was typed into setup is dropped. Anything *logged* before signing
in is kept and uploaded. See [Sync](#sync).

Nothing is written to the profile until every required answer is in, so abandoning
setup halfway leaves no half-built body behind. Anyone with a diary saved before this
existed is not sent through it.

## The food data

**4,153 foods.** 4,127 of them are straight from the official FSANZ workbooks, value for
value. The other 26 are kept in two small blocks of their own and say what they are
wherever they appear: four [derived foods](#derived-foods) and twenty-two restaurant
dishes under [Eating out](#eating-out).

The base is **AUSNUT 2023**, the survey database: 3,741 foods, and unlike AFCD it does
not stop at raw commodities. Lasagne, pad thai, a Big Mac, a flat white with reduced-fat
milk, sushi, a fun-size packet of Maltesers — the things people actually eat and
therefore actually log. The **386 AFCD Release 3 foods AUSNUT has no entry for** are
carried over unchanged, so nothing the app already knew about was lost. The two are
matched on the public food key they share, not on the name, because AUSNUT renames a
good deal of what it inherits.

- Solids are per 100 g.
- The **348 foods FSANZ measures by volume** — drinks, milks, oils, stock — are held
  **per 100 mL**, which is the right basis for a drink: a schooner is 425 mL, not 425 g.
  The conversion uses each food's own specific gravity, which is how FSANZ derives its
  own per-100-mL tables.
- Sour cream, yoghurt, custard and mayonnaise stay per 100 g even though FSANZ gives
  them a density. They are eaten by the spoon, and putting them on a volume basis would
  silently fold their density into every entry as a few percent of error. The test is
  whether FSANZ records a specific gravity *and* the food is something you pour.
- Energy is the label figure, *energy with dietary fibre*.
- Foods keep their AUSNUT major group, which drives the category filters. Group 13 is
  *cereal based products and dishes* — bread, pasta dishes, pizza, sushi, sandwiches —
  so it is filed as **Grain dishes**, not Baked goods.

AUSNUT also carries three fats AFCD did not: long-chain omega-3 (EPA + DPA + DHA),
linoleic acid and alpha-linolenic acid. All three are tracked alongside the other
micronutrients, against the NHMRC Adequate Intakes. The 386 carried-over AFCD foods sit
at zero for those three, which is the only honest value available for them.

Each food carries **27 values beyond the macros**, in a fixed order that is also the
column order of the data: calcium, iron, magnesium, phosphorus, potassium, zinc,
selenium, iodine, vitamins A, C, D and E, thiamin, riboflavin, niacin, folate, B6, B12,
cholesterol, caffeine, long-chain omega-3, linoleic acid, alpha-linolenic acid, free
sugars, trans fat, preformed retinol and folic acid. The last two exist so an upper limit
can be checked against the form it was written for — see
[Vitamins and minerals](#vitamins-and-minerals).

The 25 categories, by count: Meat & dishes 708, Grain dishes 542, Vegetables 485, Grains
362, Seafood 253, Dairy 237, Drinks 228, Fruit 225, Sports & diet 140, Confectionery 124,
Sauces 112, Plant-based 90, Nuts & seeds 84, Sweets 77, Herbs & spices 72, Legumes 67,
Fats & oils 66, Alcohol 65, Soup 65, Eggs 43, Snacks 42, Infant foods 31, Eating out 22,
Game meat 11, Supplements 2. Your own foods add **Your foods**, and a bulk import adds
**Packaged**.

## Portions

Portions come from **AUSNUT 2023 Food measures** — the household measures the national
survey actually used, and their weights. **2,604 of the 4,127 foods** have them: a
regular slice of white bread at 33 g, a thick Abbott's Village slice at 45 g, a small
wrap at 36 g, a McDonald's Big Mac at 214 g, one Malteser at 2.5 g. Two vessels of the
same size collapse to one entry, since a 330 mL can and a 330 mL bottle are the same
portion. Liquids are offered in millilitres to match their basis, so a beer reads as a
330 mL can rather than the 333 g it weighs.

Behind those sits the original rule table — 104 patterns matched against the food name —
for the 1,523 foods FSANZ has no measures for and for the local sizes it never recorded:
AUSNUT has no schooner, middy or pint. Where both apply the FSANZ weight comes first and the rule
is dropped if it lands within 8% of it, so beer offers can, bottle, schooner, middy and
pint without offering the same volume twice.

Anything neither covers falls back to the **Australian Dietary Guidelines** standard
serve for its category: 75 g of vegetables, 150 g of fruit, 65 g of cooked meat. A
*cup cooked* is only offered on a food whose name says it is cooked. On dry rice the same
weight is more than twice the energy.

Every food also keeps a plain 100 g option and free gram entry, so nothing is ever
un-loggable.

A food you made yourself is portioned the way you entered it: one **serve** at the size
its panel printed, in grams or millilitres, then 100 of the same unit, then a free
amount. A supplement is portioned in **capsules or tablets** — see
[Supplements](#supplements).

## Search

Search is built for the gap between how FSANZ writes names and how people type them.
It says "Nut, almond" and "Bread, from white flour, sour dough"; you can type
"almonds" and "sourdough". Each term is tried verbatim, then singularised, then with
spacing and punctuation stripped, each fallback ranked below the last. A term at the
start of the name outranks one at the start of a later word, which outranks one buried
mid-word; a term that lands right before a comma is treated as naming the food itself,
which is what keeps "Banana, cavendish, peeled" above "Banana chip".

Two tables cover the rest. **Thirty-three synonyms** map single words — yogurt, snags, roo,
avo, chook, spuds, fries, cookie. **Sixty-one phrases** map names of more than one word,
and names in another script, onto the words the data uses. Thirty-three are everyday
English, most of it Australian — *flat white*, *long black*, *weet bix*, *meat pie*, *hot chips*, *protein
shake*, *big mac*, *stir fry*, *oat milk*, *parma*, *sanga*, *cuppa*, *stubby*, *tinnie*, and *yum cha* for dim
sum. Twenty-eight are Chinese, so 点心, 小笼包, 虾饺, 烧卖, 叉烧包, 蛋挞, 凤爪, 萝卜糕,
生煎 and 凉面 each find the dish. The Chinese is held in the source as `\uXXXX` escapes
and not as literal characters, so an edit made in an editor that mangles encodings
cannot quietly break it.

**Search knows which meal you are adding to.** One flat recent list cannot say that
porridge is a breakfast food and last night's cumin lamb is not. Each meal keeps its own
tally of what goes there — how often, and when it last did — and the list you open on the
way to breakfast is your breakfasts, most-eaten first. The score is frequency first with
a nudge for recency (`min(count, 30) × 12 + max(0, 24 − days since)`), so something eaten
twenty times does not fall behind a one-off just because the one-off was yesterday.

Saved foods stay pinned above that list, because starring something is a deliberate act.
The flat recent list fills in behind it, so nothing you have used lately disappears from
a meal you are new to. While you are typing, meal history is a **bounded lift and not an
override** — at most 27 points against the 100 a leading-word match earns — which puts
your oats above the other nine oats and still lets a better name match win. Each meal
remembers at most 60 foods; the least used and least recent go first.

## Derived foods

A composition table reports the **edible portion** — the part conventionally eaten — and
publishes the refuse separately. That is why there is no banana with skin, no orange with
peel and no kiwifruit that has not been peeled first. AUSNUT then only codes what the
national survey heard reported, and nobody reported an unpeeled one. Between them those
two rules leave real gaps, and a fresh loaf from a bakery or a pastry from a café leaves
another: neither is required to publish a panel.

So there are **four derived foods**, kept in their own block (`DERIVED`, keys `D000001`
onward) that the AUSNUT rebuild does not touch.

**Two kiwifruit, unpeeled.** FSANZ has exactly two kiwifruit rows, both peeled, both
lab-analysed, and the skin is where a good share of the fibre is.

| | fibre | vitamin E | folate |
|---|---|---|---|
| Kiwifruit, green (hayward), peeled *(FSANZ)* | 3.0 g | 1.08 mg | 32 µg |
| Kiwifruit, green (hayward), **unpeeled** *(derived)* | 4.5 g | 1.43 mg | 43 µg |
| Kiwifruit, gold, peeled *(FSANZ)* | 1.8 g | 0.98 mg | 39 µg |
| Kiwifruit, gold, **unpeeled** *(derived)* | 2.7 g | 1.29 mg | 52 µg |

Built from the FSANZ analysed flesh with the published whole-versus-peeled uplift applied
to the three nutrients the skin actually moves — fibre ×1.50, vitamin E ×1.32, folate
×1.34. Everything else is left at the flesh value, because the skin is mostly water and
fibre and the per-100 g difference sits inside the noise. Doing better would need the skin
fraction by weight, for which there is no Australian figure either, and stacking a second
guess to correct the first is worse than one stated plainly. The portion is one whole
fruit at 90 g against FSANZ's 78 g of peeled flesh.

**Bread, light rye sourdough, bakery.** A bakery publishes no panel for fresh unpackaged
bread, so these are the FSANZ figures for analysed light rye. A light rye sourdough is
the same flour, water and salt, and long fermentation changes how the starch is digested,
not the kilojoules, protein or carbohydrate on the plate. Portioned by the slice — 45 g,
with thin at 35 g and thick at 60 g.

**Croissant, almond, with caramel praline, bakery.** The analysed FSANZ almond croissant
at 140 g plus 25 g of praline, taken as the standard half toasted almond, half
caramelised sugar: 2,816 kJ for the 165 g it comes to, 17.7 g protein, 38.8 g fat,
61.7 g carbohydrate. Small and large portions at 120 g and 200 g. The pastry is the
uncertainty and not the praline — bakery croissants run 100 to 170 g — and the note on
the food says so, and says to weigh yours if you want it exact.

They say **derived** in the search results and again on the screen where you set the
quantity, each with its own sentence saying what it was built from, because a number that
was worked out rather than measured should say so at the moment it is logged, not only in
the list it was picked from. The build script checks their column count against the
regenerated data and complains if a new nutrient has left them stale.

## Eating out

FSANZ's mixed dishes are survey averages. They are the right number for "a lasagne" and
no use for a plate of har gow, which the survey never met. So twenty-two restaurant
dishes ship as ordinary foods, in their own category, each **composed from AUSNUT
ingredients** by `tools/build_dishes.py`.

The method is one sentence: *nutrients do not evaporate; water does.* A dish is the sum
of what went into the pan divided by what came out of it, so every dish in that script
carries a raw ingredient list and one served weight, and nothing else is guessed. The
output is the same pipe-delimited line the main table uses, micronutrients included.

The yum cha trolley — har gow, siu mai, gow gee (potsticker, gyoza), deep-fried wonton,
steamed vegetable dumpling, char siu bao, xiao long bao, cheung fun, lo mai gai, lo bak
go, wu gok, egg tart, custard bun, sesame ball, spare ribs in black bean, beef ball,
mango pancake, braised chicken feet, salt and pepper squid — and three restaurant plates:
shengjian bao, liangmian, and sliced cumin lamb with bean sprouts.

Each is portioned by the piece or the plate, carries a note saying how it was composed,
and is marked the same way a derived food is. They are foods, not recipes: they come up
in search when you are logging, and they do not appear in the Recipes tab.

## Supermarket products

AUSNUT covers named products where the survey met them, but not the whole branded
shelf at Coles or Woolworths. Two ways to add the rest:

- **One item** — scan its Nutrition Information Panel. Failing that, scan its barcode or
  type the panel into **New food**. The panel on the box is more authoritative than any
  database.
- **A whole list** — [Open Food Facts](https://au.openfoodfacts.org/) is the open,
  barcode-level product database, ODbL licensed. Filter its advanced search by brand
  or country, download the result as CSV, and load it under **Supermarket products**.

## Barcode scanning

The scan sheet opens on the nutrition panel, with **Barcode** as the second choice at the
top. A barcode only helps if somebody has already listed the product, and what they typed
is often wrong. The panel is on every pack.

A barcode already on one of your own foods opens that food without a lookup. One that is
not found moves the sheet on to the panel, camera still running, and is saved with
whatever the panel gives. Signed out or with no signal, it goes to the form instead,
because the panel reader needs both.

Scan a barcode with the camera and the panel is pulled from Open
Food Facts and dropped into the form to check against the pack before saving; type it
instead if you prefer, and an unknown barcode is kept with whatever you type so the
product is there next time.

`BarcodeDetector` is native in Chrome and Edge and used where it exists. It is absent
from every browser on iOS — they are all WebKit underneath — so relying on it would mean
a scanner that silently does nothing on an iPhone. Everything below is the fallback that
runs there, and it keeps the app free of a WebAssembly dependency it could not load
offline anyway.

**It reads run lengths, not a fixed grid.** The first version took the leftmost and
rightmost dark pixel in a row, assumed everything between them was ninety-five modules of
barcode and sampled the middle of each one. That is only true of a photograph of nothing
but a barcode. A printed word, the edge of the pack, a shadow, the human-readable digits
under the bars or the next product on the shelf moved one of those two endpoints, and
every module after it was read off the wrong place. It also had to be told the scale, so
a barcode that did not fill the box failed.

Each digit is four alternating runs totalling seven modules, so a digit can be recognised
by the *ratios* between its four widths. Those are the same whether the barcode fills the
box or a third of it, and they survive the blur that turns a crisp edge into a ramp.
Nothing outside the guard patterns has to be barcode at all: the decoder looks for a
start guard anywhere in the row and walks on from there.

Three readings are tried, in order of how much they assume:

1. **Run widths from a found guard** — the main path, and the one that copes with
   clutter in the box.
2. **A grid laid from that same guard**, at a spread of scales and a pixel either side.
   On a soft picture a one-module bar blurred over four pixels has no edges left to
   measure: its width is gone, but its position is not.
3. **A grid laid between the row's dark extremes** — the old method, kept as a last
   resort. Every row gets both better readings before any row gets this one, so a guessed
   span cannot beat a properly located barcode further down the frame.

**Thresholding is Otsu's, per row.** A row crossing a barcode has two clear peaks, ink
and paper, and Otsu finds the split between them — which copes with a torch on one side
of the pack where a fixed threshold, or the midpoint between the darkest and lightest
pixel, does not. The threshold taken is the midpoint between the two class means rather
than the bin Otsu stopped at, because on a clean black-on-white row that bin is zero and
a threshold of zero puts every pixel on the same side of it.

Rows are read middle-out, thirty-three of them, forwards and reversed so the pack can be
upside down. **There is no guide box.** The whole frame is read, downscaled to 1024 across
and shaped like the camera's own picture — squashing it into a shorter canvas would
average across the tilt of a tilted barcode and smear it.

The box is gone because it was a promise the app did not need to make. A barcode you can
see is now a barcode this reads, wherever it sits in the view, and the panel reader was
already using the whole frame — so one camera, one picture, both jobs. Tested through the
real downscale: a code filling 90%, half, a third and a fifth of the frame width, level
and tilted, high in the frame and low, with print in shot. All read, in three to eight
milliseconds.

Looks are throttled to sixteen a second, and to fewer when a look is slow. A real barcode
is found on an early row and costs a millisecond or two. A field of stripes that is *not*
a barcode costs thirty: a plausible guard turns up on nearly every row, each is followed
to a dead end, and there is no answer to stop early on — the slowest input is the one with
nothing in it.

Waiting five times the last look before taking another caps the share of the processor
this can occupy at a fifth, whatever a look happens to cost: **the multiplier is the duty
cycle.** It costs no detection, because the case it slows down is the case with no barcode
in it; swing onto a real one and the next look is quick and the gap is back at its 60 ms
floor. Decoding runs on the main thread, so thirty milliseconds a look is also two dropped
preview frames a look — moving it to a worker is the real fix if it ever matters.

**What it will and will not believe.** A located EAN-13 is accepted on one row: twelve
digits each had to match their pattern and then agree with a check digit. Two things are
not accepted that easily and must turn up on a second row first — a guessed span, because
the span was a guess, and any EAN-8, because seven digits and a one-in-ten check is thin
evidence. EAN-8 additionally has to show both quiet zones, which a field of evenly spaced
stripes does not have. On top of all that the live scanner requires two consecutive frames
to agree before it acts.

It is tested against generated codes at several scales, upside down, tilted, out of focus,
under glare, on a grey pack, with sensor noise, with the printed digits and the pack edge
and a neighbouring barcode in the box, with the quiet zone clipped, and as EAN-8 — 22 of
23 cases, against 16 for the version it replaces. The one it still fails is a four-pixel
blur on a six-pixel module, which is a picture with no barcode left in it; the same blur
on a barcode held closer reads fine.

Against 500 frames of deliberately barcode-like random stripes it returns a code about
once. That floor is not removable: a random pattern that satisfies every digit table and
the check digit *is* a valid barcode as far as any decoder can tell. Real scenes do not
look like that, and the two-frame rule covers the rest.

**Camera.** It asks for 1920 × 1080 and continuous focus, because more pixels across the
barcode is the single biggest thing that makes a scan work and phones default to a focus
that never settles on something this close. A code filling a fifth of the frame still
lands on about two pixels a module after the downscale, which is where the decoder's
floor is. Where the camera reports a torch, a button
appears over the preview — a dim pantry is the other half of why scanning fails. Frames
are read fifteen times a second; a frame takes longer than that to change meaningfully,
and the spare time keeps the preview smooth.

Scanning needs camera permission and a secure origin, so it works from GitHub Pages and
not from a local file opened with `file://`.

## The search sheet

Eight results, then it scrolls. A list that runs off the bottom of the screen reads as
endless and buries whatever sits under it; eight is enough to choose between and short
enough to see the end of.

A custom food can **borrow its micronutrients from a FSANZ food**. The label gives you
the macros — that is what a label is for — and FSANZ analysed the generic version of
almost anything branded. What is stored is the reference, not the numbers, so the next
data release improves it without anyone re-entering anything, and it is labelled
*borrowed* wherever it appears. A panel read beats a borrowed profile; a borrowed profile
beats nothing.

**Your foods** is editable: tap a row and it opens the same form you added it with,
filled in, and saving changes that food in place rather than leaving a second copy behind.
Days you have already logged keep the numbers they were logged with. It gets the same
treatment as the search list: eight rows visible, the rest a scroll away, and
the rows themselves compact — the unit is printed once in the heading rather than
twenty-one times down the list, which is the difference between *117 Cal/100 g · P 6.8 ·
C 4.5 · F 8* and *117 · P 6.8 · C 4.5 · F 8*. It is not collapsed behind anything: the
list is a list, it is just not an endless one.

**The way out is pinned below it and never scrolls away**: *Search Open Food Facts for
"…"* once three characters are typed, and the *Scan a nutrition
panel* with the barcode under it. They
sit outside the scroller and are on screen whatever the search did. The scan buttons are
left out when the sheet is picking an ingredient or a food to borrow from.

**A new food carries on to the meal it was for.** Started from a meal, saving it opens the
quantity sheet on that meal. Started from the food database, it is only saved.

**Deleting one of your foods is permanent, on every device.** It used to come back ten
seconds later, because the row was still on the server and the next sync read it as
something this phone was missing. See [Sync](#sync).

## Reading the panel

A barcode is decoded on the device, fifteen times a second. Words are not: no browser
exposes text recognition, and the WASM engines that do are megabytes and poor on a curved
glossy pack in a kitchen. So the panel goes to a model — through the same Supabase
function this account already uses, on an explicit tap, with the photo never leaving on
its own.

**The barcode decoder is off while you line it up.** Both used to run at once and a barcode
crossing the frame won. The barcode is usually printed beside the panel, so that
interrupted the read with a lookup nobody asked for. Now the camera does one job at a
time and you choose which.

**It reads as you sweep, and corrects itself.** One photograph used to be the whole read,
and the rows it missed were the small ones under sodium. Now you move the phone over the
panel and it takes up to six photographs (`SWEEP_MAX`), two in flight at once. Each is read
on its own, with no sight of what the others found, so two reads that agree are evidence.
`sweepMerge()` takes a vote per row; a tie goes to the sharper frame. Rows show under the
camera as they arrive, dashed until a second look agrees. If the energy does not match the
macros, the reads that make it match are preferred.

It stops by itself when a look adds nothing new and every row has been seen twice, or
after six. **Use these rows** stops it sooner. A look can report that the
panel runs out of frame, and the sheet then says which way to move. Rows only one look saw
are still kept, and named under the form as not confirmed.

Each photograph is the sharpest of a few frames, up to 1920 pixels wide. Sharpness is the
mean absolute difference between neighbouring pixels on a 160×120 copy: a blurred edge is a
ramp, and a ramp has small differences. More photographs cost more: up to six times a
single read, on the account's own key.

**The answer arrives a field at a time.** The model replies in JSON Lines — one complete
object per line, one line per row of the panel — and the response is streamed, so each
line shows under the camera as it completes. Partial numbers
cannot be written, because a line is only acted on once it is terminated. It also shows
you which rows it never managed, which a single blob arriving at the end does not.

The end of the stream is flushed rather than dropped. A model's last line carries no
newline, so leaving it in the buffer silently lost whichever row the panel happened to
end on — which on an Australian panel is sodium. And if the answer is cut off by the
token allowance the status line says so, instead of a truncated read looking like a panel
with fewer rows printed on it. Effort is set low and the allowance is generous, because
thinking tokens come out of the same budget as the answer and reading a table is not a
problem that wants thinking.

Energy is normalised to kJ, sodium to mg, *Less than 1g* to 0. Per 100 g is preferred and
a panel with only a per-serve column is converted using the serve size it printed. And
critically: **whatever the pack declares beyond the eight mandatory rows is kept as the
product's own** — a dairy product claiming calcium gives a real calcium figure, which is
the number neither Open Food Facts nor the form could get before.

**It reads every row the panel prints, not only the ones the app has a column for.**
Copper, manganese, vitamin K, pantothenic acid, biotin, mono- and polyunsaturated fat,
starch, polyols, lactose — anything a pack chose to declare comes back as a labelled row
with its unit, is shown, and is saved with the food. It is not counted against a daily
target, because there is no reference figure in the data to count it against, and it
says so. Dropping it would make the app quietly less honest than the pack in your hand.

**Percentages are never values.** A vitamin row often carries a *% RDI* beside the
amount; the amount is read and the percentage ignored. *Calcium 300 mg (38% RDI)* is 300.

**It reads the serve as well as the per-100 column, and tells mL from g.** A gel or a
drink is written per 100 mL with its serve in millilitres, and the food is stored that
way. The printed serve becomes the food's first portion, so a 60 mL gel logs as one tap
of *serve (60 mL)* instead of 0.6 of a hundred.

**What the panel declares is merged with what a match can supply, per nutrient.** A pack
that declares calcium and nothing else has told the truth about calcium and said nothing
about the other twenty-six. The panel keeps calcium; an analysed FSANZ food you point it
at fills the rest; and the two are labelled differently wherever they show.

### Checking a food before it is saved

Scanned, typed or looked up by barcode, a new food is checked against its own macros at the
Food Standards Code factors. If the stated energy is out by more than a tenth and 80 kJ, the
form says so and Save is held once; the second press saves it anyway. **Use … from the macros**
replaces the energy with the worked-out figure. Polyols are allowed for, and alcohol has its
own field at 29 kJ/g.

A row nobody listed is left blank and saved as not listed (`nil` on the food). It counts as
zero in totals, and the food says *not listed*. It used to be saved as a real 0.

Number fields hold plain digits. `1,700` with a comma is refused by a number input, which
silently emptied it, so every scanned figure of 1,000 or more was lost. That was mostly
sodium and energy.

The model is `claude-opus-5`, named in the page as `PANEL_MODEL` and sent with every
request, so it does not depend on the function's own default. Each reply is capped at
8,000 tokens with effort set low.

The function is JWT-gated, so this needs you signed in. Signed out, the button reads
*Sign in to read panels* before any photo is taken, with the barcode and typing beside it. The Anthropic key lives on the
server and never reaches the phone — see [Keys and secrets](#keys-and-secrets).

## Supplements

A vitamin bottle does not carry a Nutrition Information Panel. It carries a list of
actives — *Active ingredients*, *Supplement Facts*, *Each capsule contains* — and it is
normal for one to print no energy, protein, fat or sodium at all. A reader whose whole
contract is the eight rows a food panel must have comes back with the name and nothing
else, which is what this one used to do.

It now knows the second kind of label:

- **Where the actives are**, and that the eight food rows will simply be missing. It is
  told not to refuse, not to invent them, and not to report zeroes for rows that are not
  printed.
- **A compound is not the nutrient.** Niacinamide, nicotinamide and nicotinic acid are
  B3; ascorbic acid is vitamin C; cholecalciferol is vitamin D; pyridoxine is B6;
  cyano- and methylcobalamin are B12; folic acid and levomefolate are folate.
- **A mineral is printed as its salt with the elemental amount beside it** — *Magnesium
  oxide 400 mg (equiv. magnesium 241 mg)* — and 241 is the figure that counts.
- **Units.** Vitamin D and B12 are micrograms; an IU figure for vitamin D is divided
  by 40.
- **Anything with no nutrient column** — CoQ10, herbs, probiotics, amino acids — still
  comes back as its own labelled row.

**Counted, not weighed.** Nobody measures out 4.2 g of capsules. The label reports its
form — capsule, tablet, softgel, gummy, sachet, scoop — and the food is portioned as one,
two or three of them. The app stores per 100 g and a capsule's mass is almost never
printed, so one unit stands at a **nominal gram** (`NOMINAL_UNIT_G`), declared rather
than guessed at. It is not the real mass; it is the mass at which the per-unit figures
come back out exactly as they went in.

**And the form shows it per capsule.** A 500 mg capsule at a nominal gram is 50,000 mg
per 100 g — arithmetically right, and exactly what a fault looks like. So a supplement
opens the New food sheet on its per-serve basis with the serve being one capsule: the
basis button reads *Per capsule*, the fields and chips show the numbers printed on the
label, and the serve-size field reads *One capsule counts as (g)* so the stand-in mass
is stated and not hidden.

Once logged, a supplement counts toward the day like anything else — which means a
500 mg niacinamide capsule is flagged against niacin's 35 mg upper level. That is the
app working. The limit was written for nicotinic acid, and the nutrient pane says so.

## Live lookup

The app can also query Open Food Facts directly, and does so on your tap. **There is no
switch.** A database of four thousand analysed foods with no branded shelf is not a
feature — the point of typing a brand name is to find the brand — so the button is always
offered under the results once you have typed three characters. A request still needs the
tap, and still carries the search text and nothing else: no account, no identifier, no
history. A query of 8–14 digits is treated as a barcode and goes straight to the product
endpoint. Anything you pick is saved to your foods, so the same product never needs a
second request.

Built to their published API rules:

- **Product reads use v3**, the current version; v2 is deprecated and kept only as a
  fallback. Barcodes go straight to the product endpoint.
- **Full-text search does not exist in v2 or v3.** Only Search-a-licious and the legacy
  CGI path offer it. Search-a-licious defines both `POST /search` and `GET /search`,
  allows any origin with `OPTIONS`, and takes `q`, `page_size`, `page`, `fields`,
  `sort_by`. Its parameter model sets `extra="forbid"`, so an invented parameter name
  is a hard 422 rather than something quietly ignored. Responses carry `hits`, and its
  Open Food Facts index holds exactly the nutriments this app reads.
- Whichever route answers is remembered and tried first next time, so falling through
  several shapes costs extra requests once rather than on every search.
- **Rate limits are 10 searches and 15 product reads per minute per IP**, enforced with
  IP bans. Lookups are one deliberate tap — never as you type, which their docs single
  out as the fastest way to get blocked — and a client-side cap of 8 searches and 12
  product reads a minute sits under their limit. HTTP 429 and 503 get their own messages
  rather than a generic failure.
- Product data is used under the **Open Database License**, credited in the app.

### The proxy

Three things a browser cannot do, and all three are why a direct request can come back
as *Load failed* instead of as an HTTP status:

1. Open Food Facts asks every caller to identify itself with a `User-Agent`. That is a
   forbidden header in `fetch` — the browser drops it — so a page can only ever knock
   anonymously, and their edge is entitled to turn that away.
2. A block or a rate-limit served without an `Access-Control-Allow-Origin` header is
   invisible to the page: the browser refuses to hand over the response, and `fetch`
   rejects with a network error carrying no status. From the inside, being banned and
   being offline look identical.
3. `POST /search` with a JSON body needs a CORS preflight, which is a second request
   that can be refused on its own.

So the last route on each list is a small server-side function, `off-lookup`. It has no
origin, no preflight, and a name on the request: `TrueCount/1.0` with the site's
address. It tries Search-a-licious then the legacy CGI for a search, v2 then v3 for a
barcode, and returns their own shapes untouched. A network-level failure on a direct
route skips straight to it instead of trying two more routes that will fail the same
way. Nothing about the caller is forwarded: one search term goes out, product data comes
back. It runs without a sign-in, because food lookup has to work before you have an
account.

The order is **direct first, proxy last** on purpose. Their rate limit is per IP, and
every user going through one function would share one address.

When every route fails, the message says which were tried and which build is running,
and offers **Test the connection**: it tries each route in turn and reports which
answered, which is the fastest way to tell a ban from an outage from a broken build.

The lookup needs the page to reach another origin. The live site can; the claude.ai
artifact preview cannot, because artifacts run under a CSP permitting no external hosts.
There the lookup fails with a message saying so, and everything else works unchanged.

## Bulk import

The importer is built for that export specifically. It sniffs tab vs comma separators,
prefers `_100g` columns over `_serving` decoys, converts sodium from grams to
milligrams, derives sodium from `salt_100g` when a row has no sodium of its own
(1 g salt = 400 mg sodium), prefixes the brand onto the product name, and drops blank
and duplicate rows. Imports land in their own **Packaged** category so FSANZ-sourced
numbers stay visually distinct from crowd-sourced ones.

Open Food Facts is crowd-sourced: coverage is patchy and entries are occasionally
wrong. Treat it as a convenience layer over the FSANZ data, not a replacement.

The [FoodSwitch database](https://www.georgeinstitute.org/our-research/areas/food-policy/foodswitch-data-on-the-worlds-packaged-foods)
from The George Institute is the better Australian packaged-food source — built from
in-store audits at Coles, Woolworths, ALDI and IGA — but it is available by research
request rather than open download.

## Water

The target is the **NHMRC Adequate Intake for fluids** — 2.6 L a day for men and 2.1 L
for women from nineteen, with the lower figures for younger ages — which is the same
authority every vitamin and mineral bar in the app reads against. Two numbers get quoted
for water and they are not interchangeable: *total water*, 3.4 L and 2.8 L, includes what
arrives inside food, and the fluid figure is the drinking half of it.

**Not 35 mL per kilogram.** That is a clinical rule of thumb and not a reference value.
It happens to agree at average size — 35 × 76 kg is 2.7 L — while wandering off at both
ends: 120 kg asks for 4.2 L, which nobody has shown a body needs, and 50 kg asks for
1.75 L, which is under the AI. Weight is in the app and deliberately not used here.

**Training is added on top, from the session you actually logged.** About four fifths of
what a session costs leaves the body as heat, and evaporating a litre of sweat carries
roughly 2,400 kJ of it away, so the loss lands near **a litre per 3,000 kJ of work**.
That sits inside the 0.5–2.0 L an hour measured in athletes (ACSM), and it moves with the
session instead of adding a flat half-litre for having trained at all. It is rounded to
50 mL. Ordinary walking is not in it: the AI already assumes you live a life.

**Drinks you logged as food count.** A drink is mostly water and its panel says how much:
whatever is not protein, fat, carbohydrate or fibre in it, is. Milk comes out at 88%,
juice at 89%, coffee at 99% — all within a point of the analysed figures. Olive oil is
flagged a liquid in the database and is not a drink; it comes out at 8% and stops being a
problem without needing a rule about oils. **Alcohol is left out entirely** — it is a net
loss and not a gain. Only foods held by volume count, so a bowl of soup noodles logged in
grams credits nothing.

Logging is two buttons — a 250 mL glass and a 600 mL bottle — or any amount typed. Each
entry keeps its time, and can be removed.

## Running

Three things you do, then which kind of it — because four flat buttons put *Workout*
beside *Run* as though they were different sports, and left *Lift* looking like an
afterthought at the end.

**Run · Lift · Other.** Run splits into **Easy** and **Workout**; Lift into **Strength**
and **Hybrid**.

**Easy** is a duration and a pace you type, with optional elevation gain and strides.
**Workout** opens the structured plan, laid out the way a session is written:

    Warm up      minutes @ pace
    Interval     distance or time × reps @ pace
    Between      rest · jog · float · compromised
    Cool down    minutes @ pace

Distance-or-time is a toggle, so `6 × 1 km @ 3:30` and `6 × 5 min @ 4:05` are the same
form. Compromised sessions put a strength or plyometric effort between reps instead of
a recovery, priced by MET for its duration. Every field is remembered per mode,
except the recorded distance, recorded time and elevation. Those belong to one session,
and a leftover distance would override the next one.

### Lifting

**Strength** is minutes and an effort — normal, hard, very hard — priced at 3.5, 5.0 and
6.0 METs from the Compendium of Physical Activities. Its 3.5 is a general session with
rests, which is why that is the default; its 5.0 is for squats and deadlifts. Underneath it, the sets: exercise,
sets, reps, kilograms. Those are kept so you can watch the numbers move and do not touch
your budget, because the time under the bar has already been paid for above them.

**Hybrid** is the Hyrox-shaped session: running and stations in one workout, which a
watch records as general cardio with no idea which was which. Give it the total time, the
running distance and the pace you ran it at, and the running is priced by the same ACSM
equations a run gets while whatever minutes are left over become the stations, priced at
7.2, 8.5 or 10 METs. Leave the kilometres blank and it is all stations. The running can
never be given more minutes than the session lasted, whatever pace is typed, so a slip in
one field cannot price time that did not happen.

Steps are read off the blocks rather than off the session, so the running inside a hybrid
takes steps out of your daily count and the stations do not — which no single figure for
the session could say. And a hybrid reports its time and its distance without an average
pace, because an average over a session that was only partly running is a division, not a
pace.

### Energy

Running uses the **ACSM metabolic equations** rather than a MET value, because a MET
bin cannot tell a 3:30 kilometre from a 5:30 one and cannot price a hill at all:

    running  net VO₂ = 0.2·v + 0.9·v·grade     (mL/kg/min, v in m/min)
    walking  net VO₂ = 0.1·v + 1.8·v·grade
    5 kcal per litre of O₂

Applied per block, so a warm up, a rep and a float are each costed at their own pace.
Everything is net of resting metabolism, which your baseline already covers.

This falls out at roughly **1 kcal per kg per km, near enough regardless of pace** —
the long-standing finding that the energy cost of running a kilometre is close to
speed-independent on the flat. Pace changes how long you are out there far more than
it changes what a kilometre costs. Elevation is where a session really departs from
that, which is why gain is an input.

The ACSM equation prices the climb and says nothing about the way down, so a climb comes
with a question: **Came back down** (the default) or **Uphill only**, for a treadmill or a
run that finished at the top. Coming back down returns part of the climb's cost, by
gradient, off Minetti's 2002 curve: nearly all of it on gentle ground, about 60% at 10%, a
third at 20%. Only the total climb is known, so `climbShare()` takes a third of the distance
as up, a third as down and the rest flat, which is a judgement. The climb is spread over the
running in the session, interval reps and jogs included. Walks between sets count as flat.

A compromised block takes the shape you actually use: seconds per set, **sets per gap**,
and an optional **walk after each set**. Two 40-second carries with a 20-second walk
after each is `40` sec × `2` sets, walk `20`. The sets are paused-belt time and earn no
distance; the walks run on the belt and do.

Both modes take an optional **recorded distance and time**. A plan only accounts
for the running it describes — jogging between rep starts, drills, and ground covered
during a loaded carry are all real distance it cannot see. Whatever the device recorded beyond
what the plan describes becomes its own block, priced at the pace those leftover
minutes and kilometres imply — walking if that is what it works out to, standing if no
ground was covered. When the plan covers *more* ground than was recorded, the running
is scaled down to the recorded distance, and the note under the total says how much came
off. Any climb is kept in full. Recorded time is read as `h:mm:ss`, `mm:ss` or plain minutes.

Afterburn (EPOC) is an optional flat 6%, off by default. It is real after hard
sessions but too variable to state precisely, so it is a labelled choice rather than
something folded silently into the number.

### Steps

A watch counts every step, training included, and the session is already priced in
full — so counting both pays for the run twice. Steps taken during logged sessions are
estimated from cadence and taken back out of the daily total. On an hour-long run that
correction is worth over a thousand kilojoules.

The activity setting has walking in it as well, so the first few thousand of what is left
are not added either: 2,500 steps on *Desk job*, 5,000 on *Mostly seated*, 7,500 on *On your
feet* and 10,000 on *Manual labour*. Only steps past that count, and a day under it takes
nothing away. The figures are the lower edges of the Tudor-Locke steps-a-day bands; matching
them to the settings is a judgement, not a measurement. A coached target measured before this
had every step added on top, so `carryStepsIntoCoach()` moves the difference into it, once.

Under **Other**, walks, hikes and runs take their steps out, and so do football, AFL, rugby,
touch, netball, basketball and tennis. The sports use 80 steps a minute, which is an
assumption set low on purpose, not a measurement. Dancing, skipping, the cross trainer and
housework are not corrected.

Cadence sets the estimate and is adjustable. The figure is stored with the session when
you log it, so changing cadence later does not rewrite your history.

## Moving food between meals

Press and hold a logged item to lift it, then drag it to another meal — the target
highlights and a line shows where it will land, including the position within that
meal. A short swipe still scrolls the list, so the gesture only takes over once the
long press completes.

This is built on pointer events rather than HTML5 drag-and-drop, which never fires on
touch devices. Every row also carries a move button that opens a meal picker, so
dragging is never the only way to do it.

## Vitamins and minerals

Twenty-two nutrients tracked against the **Nutrient Reference Values for Australia and
New Zealand** (NHMRC), read from your sex and age — which is why setup will not continue
without both: calcium, iron, magnesium, phosphorus,
potassium, zinc, selenium, iodine, sodium, vitamins A, C, D, E, thiamin, riboflavin,
niacin, folate, B6 and B12, plus long-chain omega-3, linoleic and alpha-linolenic acid.
Cholesterol and caffeine are tracked without targets, since Australia sets none.

**Free sugars** and **trans fat** sit with the macros rather than in this list, because
the guidelines write them as a share of energy the way saturated fat is written: under
10% for free sugars (Australian Dietary Guidelines, and the WHO's figure), under 1% for
trans fat (NHMRC). Both move with the day's target. Free sugars rather than total sugars,
because the sugar in an apple and the sugar in a soft drink are the same molecule and a
different problem, and the guideline is written about one of them.

### Why not more of them

Because AUSNUT does not have more. It carries **exactly nine minerals**, all nine of
which are here. There is no copper, manganese, chromium, molybdenum or fluoride in it,
and no vitamin K, biotin, pantothenic acid or choline either — nutrients that have
Australian reference values but no Australian food data behind them. Adding them would
mean importing USDA FoodData Central and matching American foods to Australian ones,
which trades the thing this app is built on for a longer list. Its "other components"
section is three items — caffeine, cholesterol and tryptophan — and the only one not
tracked is tryptophan, which is useful as a niacin precursor that FSANZ has already
folded into the niacin equivalents figure used here.

Each nutrient is read against two numbers at once. The bar runs from zero to the
**Upper Level**, with a tick marking the **RDI**, so short of target, in range, and
over the limit are one glance apart. Tap through for amounts, both reference figures,
and which foods actually delivered each nutrient that day — the useful half of a
shortfall is knowing what to eat more of.

Two honesty notes:

- FSANZ populates every nutrient for every food, so a low total is a real shortfall
  rather than a gap in the data. It still only counts what you logged — a supplement
  you take and never enter is invisible to it. One you scan and log is counted like any
  food; see [Supplements](#supplements).
- **A food with no micronutrient profile is recorded as unknown, not as zero.** That
  distinction was missing and it mattered: a food typed off a pack has no vitamins or
  minerals attached, and the entry it produced carried an empty object rather than none —
  which sailed past the check that counts items with no data, so the day reported no
  calcium instead of saying it did not know. Now the pane says *"1 item carries no
  micronutrient data"* and means it. There are three ways to give a food one: the panel
  reader picks up whatever the pack declares, an Open Food Facts lookup keeps whatever a
  contributor entered, and anything else can **borrow** from an analysed food.
- Several Upper Levels were written for a supplement form, not for food: magnesium's
  applies to supplements, niacin's to nicotinic acid, B6's to supplemental pyridoxine,
  vitamin E's to alpha-tocopherol. Those are shown for reference but never flagged as
  exceeded, because passing them on diet alone does not mean what the number suggests.
- **Vitamin A and folate used to be in that list and no longer are.** Their limits are
  written against preformed retinol and folic acid, and AUSNUT reports both of those on
  their own — 1,779 foods carry retinol, 470 carry folic acid. So the RDI is still read
  against retinol equivalents and dietary folate equivalents, which is what the RDI is
  for, while the limit is checked against the form the limit was actually set for. Eat
  250 g of lamb's liver and the app now says so: 78,500 µg of preformed retinol against
  a 3,000 µg ceiling. It also says how much of the day's total is that form, so the flag
  is never arbitrary.

## The ⓘ

There is a lot to explain in here and it was all explained on the screen, which is how a
tracker ends up mostly prose. The explanations are moving behind a small ⓘ in the card
head, opening into a box under it rather than into a sheet — the point is to read about
the thing while still looking at it.

**One per card, never per control.** A card is one idea. The resting rate is three
equations, but it is not three ideas: split it across the three buttons and the shared
half of the explanation — *nothing measures this directly, and the estimate improves as
you tell it more about your body* — has to be written three times. Where a card looks
like it wants two of these, the card is doing two things and should be two cards, which
makes the count of them a check on the layout rather than a decoration.

What stays out in the open is what is only true today. On the resting-rate card that is
one line — *Auto picked Katch-McArdle* — where it used to be that line plus a paragraph
about the equation. Twenty-six words down to four; on the tissue model, fifty-nine down
to twenty-six, because one caveat earned its place outside. A limitation that qualifies
the number belongs beside the number: a figure leaning on a bioimpedance reading has to
say so, or it over-claims.

**The box can be alive**, which a paragraph cannot. Under the three equations it says
which one is running and what the others are still waiting for — *Katch-McArdle is
running, because you have entered body fat. Tissue-level needs body fat % and muscle
mass.* It is rebuilt whenever the screen is, so entering a body fat with the box open
updates it rather than leaving it describing a body you no longer have.

Explanations live in one place in the source rather than as another paragraph in the
markup, so the same one can be shown in more than one card, and so the total of them can
be read — and cut — in one sitting. The button is a real `<button>` with `aria-expanded`
and `aria-controls`: drawn at 17px, tapped at 35.

**Thirteen of them, one per card:** how a session is priced, why training steps come
back out, the three resting-rate equations, why daily activity excludes training, how
the day is split into protein, fat and carbohydrate, what the coach does, measured versus
estimated expenditure, why everything runs on the trend and not the scale, how the
vitamin targets are read, where the water target comes from, where the food data comes
from, what Open Food Facts is, and where your data lives.

Measured across the screens they cover, words on screen went from **992 to 363** — the
food sheet alone from 293 to 59, and the vitamin sheet's two closing paragraphs to none.
Roughly a third of what came out was deleted rather than moved: it was the app arguing
with itself, and a button that makes prose cheap to keep is exactly the thing that lets
that survive.

What stayed out in the open is the instructions and the results. *Two 40-second sets with
a 20-second walk after each is `40` sec × `2` sets, walk `20`* is how you fill the fields,
not why they exist, so it belongs on the screen. So does every sentence that reports what
your own numbers did.

## Coach

A tracker that measures your expenditure but never acts on it leaves the useful half
undone. Switched on under **Me**, once a week the app compares your trend rate against
the rate your goal implies and moves the target by the difference, priced at 32,200 kJ
per kilogram of body mass. Changes are capped at 8%, floored at resting rate, and each
one is kept with the rate and coverage that produced it.

It refuses to adjust on a week you did not log. Below 70% coverage, five of the last seven
full days, it says so and changes nothing. Today is never counted, because it is not over,
and a day with less than half your resting rate logged is treated as not logged.

**What you ate is allowed for.** The check-in works out the rest-day burn from the last
three weeks: intake, less training, less what the weight trend accounts for. The new target
is that burn plus the rate your goal asks for. It used to look at weigh-ins alone, so
someone eating 600 Cal over target and not losing had their target cut, when the target was
never the problem. In simulation (200 runs of 26 weeks) the typical error in the rest-day
burn fell from 228 to 71 Cal.

It also needs a trend to read, which is two or more weigh-ins spread over at least five
days. *Not this week* skips a check-in without moving anything.

The coached number is a **rest-day base**; the day's own training is still added on top.
That distinction once went wrong in a way worth recording. The first check-in has no
previous target to start from, and it used to take the whole of that day's target —
training included — and store it as the resting base. Every day after, the day's training
was added to a base that already contained a session. Check in on the day of a 1,100 Cal
run and the target came out 1,100 Cal high; protein and fat are fixed per kilogram, so
all of it landed in carbohydrate and the day asked for 900 g. The first check-in now
seeds from `restBase()` — expenditure times the goal multiplier, with no session and no
periodisation in it — and `repairCoachSeed()` runs once per stored coach to recover the
base an affected account should have had, moving every later step with it. A first
check-in made on the fixed code marks its coach as already right; without that mark the
repair ran at the next launch against a correct base and cut it — from 8,049 kJ to 7,201
in the test that found it — whenever the first check-in fell on a light training day.

Goals, and the rate each implies: **cut** is 20% below expenditure and −0.75% of body
weight a week; **lean** is 10% below and −0.35%; **maintain** matches; **gain** is 10%
above and +0.25%. The coach keeps its last 26 adjustments.

### Trend weight

A scale reading is body mass plus water, gut contents and yesterday. Every calculation
— resting rate, macro targets, run and step energy — runs on an exponentially weighted
average with a ten-day half-life rather than the last reading, so a dehydrated
post-run weigh-in does not rewrite the day. A reading more than 4% from the median of its
neighbours is left out as a typo or someone else's feet, and the history says so. The half-life is expressed in days, so a
gap between weigh-ins is weighted correctly instead of counting as a single step.

**A reading far from the last few is questioned as you save it.** 85 typed for 75 would
move every target. The form compares it with the middle of the three closest weigh-ins and
allows 4%, plus 1% for each week since the closest. Pressing Record again keeps it, and it
joins the trend once later weigh-ins agree with it.

### Fuel around training

Training energy already lifts a session day, and carbs absorb all of it because protein
and fat are fixed per kilogram. **Even** leaves it there. **Moderate** and **Strong**
add the other half: rest days give some back so session days get more, with the factors
normalised to a mean of one so the week lands where it started. On a runner's week,
Moderate moves a rest day from 304 to 181 g of carbs and a long-run day from 679 to
887 g.

### The week planner

**Today → Week** shows the week, Monday to Sunday, as one budget: what is left, and what
that comes to a day. Plus and minus move a day by 100 Cal and take the difference from the
other days still to come, so the week's total holds. No day goes more than a fifth below its
plain target, or below resting rate. Past days are fixed.

Go over early in the week and it offers to spread the difference across what is left. It
only does that when asked. **Repeat every week** uses the same shape every week. Training is still added
to the day you do it. The plan is in `profile.week`, so it syncs with the rest of the
profile, and past weeks keep the plan they had.

## The coach report

One window of the diary, laid out for someone reading it away from the app: three days or
seven. The button is on **Progress**, and anyone can generate their own.

Seven numbered sections, in the order a coach reads them:

1. **Data quality** — first, because every figure after it depends on how much of the
   window was actually logged.
2. **Body markers** — each marker's current value, the change against the previous
   reading with its date, and the change across the window. Measured maintenance when
   there is enough data for it, and the rate of change twice over: what the weigh-ins
   show, beside what the logged intake predicts. The gap between those two is the most
   useful number on the page.
3. **Energy** — by day.
4. **The meal grid** — breakfast, lunch, dinner and snacks for each day with a day
   total. An empty meal prints a dash: a skipped meal is not a zero-calorie meal.
5. **Macros.**
6. **Micronutrients** — against the NRVs for the athlete's sex and age, in four
   buckets: *short* (under 70%, worst first, each with the food that contributed most),
   *borderline* (70–99%), *hit*, and *over the upper limit*. Caffeine is listed with no
   target and a 400 mg caution line.
7. **Training and hydration.**

Meal *timing* is not in it and cannot be: entries carry a meal, not a clock time. The
full content specification, written ahead of the design, is `docs/COACH_REPORT_SPEC.md`.

**It is always in Calories**, whichever unit the athlete uses in the app. A report is
read by someone else, and two athletes on different units should not hand a coach two
different-looking documents.

**You pick the last day, and it defaults to yesterday.** Generate a three-day report at
half past midnight and "the last three days" would be two full days and thirty minutes of
a third. The window ends on a day you choose, the line under the picker spells out
exactly which dates each length covers, and it cannot end in the future.

**Two outputs, and they are different objects.** *Share file* is one continuous page,
186 mm wide and as tall as the content, for sending over WhatsApp or email and reading on
a screen. *Print A4* is the same document cut into true A4 pages, sliced at blank bands
so a row is never split across a page. Both are PDFs.

**Neither goes anywhere near the print dialog**, and the reason is a WebKit limitation
that cost a morning to find: the only way CSS can make a page as tall as its content is
the `@page { size }` descriptor, and **WebKit has never implemented it**. It works in
Chrome and it passes any test run in Chrome. On an iPhone the single long page is cut
into A4 sheets anyway. So the PDF is built in the browser, by hand:

1. The report is rendered into an SVG `foreignObject` with its fonts inlined as data
   URIs, drawn to a canvas, and encoded as JPEG.
2. `repPdf()` writes the PDF itself — objects, cross-reference table, trailer — with
   each page a JPEG image XObject under `DCTDecode`. No library.
3. It is handed to the share sheet through `navigator.share`, and downloaded where that
   is not available.

Two bugs from building it are the kind that come back. The snapshot once rendered as a
heap of unstyled text, because the stylesheet reader looked only at the first sheet on
the page — which is Google Fonts, cross-origin, and throws when its rules are read. It
now walks every sheet with a `try` around each. And the shared file once ran off its
right edge, because the app's `box-sizing: border-box` reset does not follow content
into a `foreignObject`; it is re-asserted on the report's own subtree.

The control bar is a flex row beneath the scroller and not a fixed child of it:
`position: fixed` inside an element with momentum scrolling is unreliable on iOS, and
the buttons were unreachable.

A coach makes the same report for someone who shares with them; see
[Coaching](#coaching).

## Coaching

A person, as opposed to the weekly adjustment above, which is also called the coach.

**Choosing one.** Setup ends with a list of coaches by name, and the same list is on
**Me → Your coach** for anyone already set up. Picking a name shares nothing. The app then asks
for your name, says what that coach will see, and sends them a request when you press
**Ask**. One coach each. You can cancel the request, or stop sharing later, in the same
place. Either takes effect at once, because the server checks on every read. It needs an account: someone setting up without
one is offered sign-in, and is brought back to the question afterwards.

**The coach accepts.** Until they do, they see your name and email and nothing else: the
server refuses the rest. The request is a card at the top of their list with **Accept** and
**Decline**, a count on their Coaching switch, and a notification if one of their devices
has them on. Declining removes the request, and you can ask again or pick someone else.
Changing coach needs the new one to accept.

**What a coach sees after accepting.** Name, email, body details, all weigh-ins, and the last 90 days of
diary. Not saved foods, recipes or searches. They cannot change any of it.

**What a coach decides.** Seven settings, under *Settings* on the person's page: the goal,
protein, fat, fuel around training, fixed or weekly targets, the resting rate model, and
measured expenditure. Nothing is locked until the coach saves. After that the person sees
"Set by" and the coach's name, and cannot change them. The weekly check-in, the week plan
and daily activity stay with the person. When sharing stops the values stay and the
controls unlock.

The server keeps them on the link, and never writes to the person's profile, which is one
row where the last write wins. Their app copies them in when it opens, comes to the front or
syncs. So a change arrives when they next open the app, and the coach's page shows it at once.

**The coach's side.** An account the server knows as a coach gets a **My diary /
Coaching** switch in the header, and nobody else does. Coaching lists their people, with
how many of the last seven days each logged and when they last did. Opening one gives an
*Overview* of the last seven full days, the *Diary* a day at a time, the *Report*, and *Settings*.
Energy is in the coach's own unit, except in the report, which is always in Calories.

**Two safeguards in the page.** The energy model and the report read the global `S`, so
`coRead()` lends them the client's data for one synchronous call and puts the coach's
back; `save()` and `persist()` do nothing while it is out. And a client's data is written
by someone else and shown on a page that holds the coach's session, so `coClean()` takes
the markup out of it on the way in, as well as each screen escaping what it prints.

**Adding a coach** is one row, typed into the Supabase SQL editor and kept out of this
public repository:

    insert into public.et_coaches (email, name) values ('<address>', '<name>');

The address must be the one they sign in with, in lower case. Deleting the row ends every
share with them.

## Reminders

**Me → Reminders** turns on notifications for breakfast, lunch, dinner and a
weigh-in, each with its own time or off. The weigh-in can be daily or one day a week.
**If the thing is already logged, nothing is sent.** A tap opens the search for that meal,
or the weigh-in form.

- **They need an account.** The server sends them, and the server is what knows whether
  lunch is in. A meal logged with no signal has not reached it, so its reminder still comes.
- **On an iPhone they need the app on the home screen**, iOS 16.4 or later. In Safari the card
  says so instead of offering a button that cannot work.
- **They belong to the device.** Turning them on on a phone does not make a laptop ring.
  Signing out turns them off.
- **No weights or food on the lock screen.** The only personal thing shown is a name, to a coach.
- **A coach hears when someone asks for them**, on any device signed in to their coach account
  with reminders on. A tap opens their list, with the request at the top. A coach can turn
  notifications on from that list, which sets no meal times.

## Recipes

The easiest recipe builder is a meal you already logged — the ingredients and amounts
are sitting there. Tap the save icon on any meal, name it, say how many servings it
makes, and it becomes a single food whose portion is one serving. Everything downstream
works unchanged, micronutrients included: log one serving of a two-serve batch and you
get exactly half of what went in.

### The tab

Recipes get their own tab, and it is a section you browse rather than a library you
search. You come here to be shown something worth cooking, look at it, and decide — the
deciding is the whole point, so the tab is pictures and headlines rather than rows and
numbers. Open one to read the method, log a serve to a meal, and you land in your log
with it sitting there.

**For today** is the top of the tab, and it answers the day you are actually having: one
hero card and two beside it, ranked on how much of the remaining energy a serve fills,
how much of the outstanding protein and fibre it brings, and which of the micronutrients
you have been short on all week it happens to deliver. Each card says why it is there —
*31% of what is left · +56 g protein · +9.2 g fibre*. Overshooting is priced rather than
disqualifying, because a 3,000 kJ dinner with 400 kJ left is wrong and a 2,000 kJ one is
merely a big night. The micronutrient half reads the **last seven logged days**, not
today: a shortfall you have been carrying all week is worth more than one you have had
since breakfast.

Recipes are still ordinary foods underneath, so they also come up in the normal food
search when you are logging, filed under a **Recipes** category. That path logs a serve
as written; the tab is where the variations and the method live.

**Browse** is everything else, under meal chips — breakfast, lunch, dinner, snacks.
Reach for a chip and the suggestions get out of the way, because you have just said what
you are after. Whatever is suggested is not repeated below it either; printing the same
card twice costs half the screen and says nothing the first one did not. A recipe you
save yourself is filed under the meal you saved it from, and one with no meal recorded
at all shows under every chip rather than under none.

### Pictures

Every recipe has a picture slot, and a recipe carries its own image as a field. Until
there is a photograph in it, the slot draws the dish's **base** — a bowl of rice, a plate
of pasta, a fried egg — as line art on a wash tilted by the recipe's own name, so a grid
of them does not tile. That is a picture the file can carry offline, which a URL to
somebody's CDN is not, and it is a great deal better than a grey rectangle apologising
for the photograph that is not there.

An image is held the way everything else here is: in the file, as a data URI. It costs
what it costs — budget for it, because the app is one download and there is nowhere for
a lazy second request to come from when you are cooking with no signal.

### What ships is not yours to lose

The eight recipes are part of the app. They are checked on every load and on every sync
pull, and anything missing goes back — matched on a key each carries rather than on its
name, so renaming one or rewriting its ingredients keeps your version. There is no delete
on them, because one stray tap should not take something out of the app. Edit them all
you like; your changes are kept and synced.

An install that predates the key adopts it rather than gaining a second copy of a recipe
already in the list.

### A partner's shelf

A recipe can carry a **source**. When it does, it wears that name as a badge on its card
and its dishes group into their own section under Browse rather than being shuffled in
among your own — a meal prep company's range is a shelf, not a dozen strangers in your
recipe box. Suggestions ignore the distinction: if a partner's dish is the thing that
fits tonight, it is the thing that fits tonight.

Nothing ships with a source set. The field, the badge, the grouping and the pipeline that
carries them are all in place, so a range drops in as data.

### The starter set

Eight recipes ship with the app, written rather than scraped — the FSANZ mixed dishes
are survey averages, not something anyone cooks. Pad grapao, caramelised onion pasta
with paprika chicken, dan dan mian, a protein yoghurt bowl, a chicken breast wrap, a
chicken garden salad, eggs and salmon on rye, and a slow-cooked lamb leg ragu. Each
carries a cuisine, a base, a time, the meals it suits, its ingredients, and its method.

**Every one is written for two.** Cooking for one means weighing out half of everything
and the second serve is where lunch tomorrow comes from; the app already halves the
nutrition per serving either way.

Their nutrition is not taken on trust from whoever wrote them. Every ingredient is
resolved to an AUSNUT food key and the totals are computed from the database, then
checked against the per-serve figures the recipe claims. All eight land within 15% on
energy and six within 8%, which is about as close as a hand-written recipe and a
national food composition table ever agree. As built: pad grapao 578 kcal against a
claimed 565, the onion pasta 844 against 930, dan dan mian 845 against 800, the yoghurt
bowl 379 against 380, the wrap 463 against 520, the salad 477 against 500, eggs and
salmon 483 against 460, the ragu 1,221 against 1,210.

Two things about the ragu, because they are true of any long-cooked dish. A serve weighs
1,450 g on paper, because the app sums raw ingredient weights and has no idea a litre of
stock reduces; nutrition per serve is unaffected. And it carries 3,941 mg of sodium a
serve, which is not a data error — the stock is 1,845 mg of that and the teaspoon of salt
1,145 mg.

### Portions and variations

Open a recipe and two dropdowns sit above the numbers. Each expands to its options and
collapses on choosing one, so the view reads as a recipe and not as a control panel.
It was a single row of pills before.

**Portions** scales the whole recipe to 1, 2, 3, 4, 5, 6, 8, 10 or 12 people. It opens on
the number the recipe was written for, because that is the only count at which *"2 large
eggs"* in the ingredient list matches the grams beside it and the method's *"80 mL of
pasta water"* is true. Scale away from it and a line says so: the weights are right for
the new number, the descriptions and the method are still written for the old one.

**Macro adjustments** are the variations. Each recipe carries up to five: **less carbs**,
**more carbs**, **more protein**, **more fibre**, and one micronutrient the dish is well
placed to deliver — iron, calcium or omega-3. A variation is a set of amount changes and
additions, not a second recipe: more protein on the pad grapao takes the chicken from
300 g to 440 g, lifts the sauce by half so it does not taste thin, and adds a fried egg.

**They stack**, because more carbs *and* more protein is a normal thing to want on the
same plate. Two rules make that safe. *Less carbs* and *more carbs* are the same argument
with two answers, so they take turns — the noun is the group — while *more carbs* and
*more protein* are not, so both can be on. And where two of them touch the same
ingredient the larger amount wins and it is added once, which is what stops more protein
and more calcium from putting two lots of ricotta through the same pasta.

Under them: per-serve energy and macros that move as you choose, the micronutrients the
dish is strong in, the ingredient list at the amounts that combination implies, and the
method. Log a serve from there and the entry records what you cooked — `Pad grapao ·
more protein` — carrying that combination's ingredients, while the recipe itself keeps
its own untouched. A recipe logged to a meal also counts toward that meal's
[search history](#search).

### Editing a recipe

**Edit recipe** at the bottom of that view opens the whole thing on one screen: its name,
how many it makes, and every ingredient with its weight. Those are the same act —
rewriting what you cook next time — so they are not spread across three places. Deleting
lives there too, with the recipe, and is absent on the eight that ship.

**Add ingredient** opens the food search in pick mode and appends what you choose at its
first household measure, so you only adjust the number. The editor was subtractive
before — a weight field and a remove button — so a recipe could lose an ingredient and
never gain one.

Three things had to hold for adding to be usable, and each was broken:

- **An ingredient keeps its label.** The cook view puts *"Diced lamb leg"* in bold over
  the database name. The editor used to build its working copy without it, so saving any
  edit rewrote every ingredient in the recipe to *"Lamb, roast, leg, lean, raw"*.
- **Backing out of the picker returns you to the recipe**, with the weights you had
  changed intact. The search replaces the editor and does not stack on it, so closing it
  used to discard the edit behind it. The micronutrient picker on the New food sheet had
  the same fault and takes the same fix.
- **A weight over 999 g shows.** The fields were formatted with a thousands separator,
  and `1,000` is not a valid value for a number input, so the browser rendered a litre of
  stock as an empty box.

## How the energy maths works

**Resting metabolic rate.** Three models, and the app uses the best one your inputs
support. You can also force one.

| Model | Needs | What it does |
|---|---|---|
| Mifflin-St Jeor | height, weight, age, sex | The best-validated equation with no body composition. Within roughly 10% for most people. |
| Katch-McArdle | + body fat % | `370 + 21.6 × lean mass`. Better when you are lean or muscular, because it stops guessing your composition. |
| Tissue-level | + skeletal muscle mass | Burns each tissue at its own rate: muscle 13, fat 4.5, liver 200, brain 240, heart and kidneys 440 kcal/kg/day (Elia 1992; Wang 2010). Organ mass scales with body surface area; brain does not, being near-constant in adults. |

**Daily expenditure.** `RMR × your non-exercise activity multiplier`, then logged
sessions are added on top. The multiplier deliberately describes your day *excluding*
training, which is what stops workouts being counted twice.

**Training.** `(MET − 1) × 3.5 × kg / 200 × minutes`, in kcal, converted to kJ. The
`− 1` removes the resting cost of that hour, which your baseline already covers.

**Food energy.** Macro targets use the Food Standards Code factors that Australian panels
are worked out with: protein and carbohydrate 17 kJ/g, fat 37, fibre 8, alcohol 29. The
carbohydrate target leaves room for your fibre target, so hitting your macros hits your
energy.

**Measured expenditure.** Once you have about ten logged days and three weigh-ins
spread over ten days, the app stops predicting and starts measuring: average intake,
adjusted by the least-squares trend in your weight at 32,200 kJ per kg of body mass. Today
and half-logged days are left out. The training taken off it to give a rest-day figure is
the average over the same days.
This beats every equation, and you can switch your targets over to it.

**Bone density and body water** are tracked and charted, never computed with. Bone
tissue burns about 2.3 kcal/kg/day — a whole skeleton is under 30 kJ a day, which is
far inside the noise of any of the models above.

A note on inputs: bioimpedance scales like the Garmin Index S2 carry real error on
body fat (several percentage points against DEXA) and drift with hydration. Read them
as trends over weeks, not as measurements. That is also why measured expenditure is
worth switching to as soon as it is available.



### Where a recipe's numbers come from

A recipe's nutrition is **derived from its ingredients, never stored**. The totals
recorded at save time survive only as a fallback for an ingredient that can no longer be
found. That is what lets an edit take effect everywhere at once, and it is why a recipe
written before the AUSNUT rebuild does not quietly keep reporting the old database's
numbers — or carry hard zeros for omega-3, linoleic and alpha-linolenic acid, which had
no keys when it was saved.

Ingredients are held by **public food key** first and by name only as a fallback, since
names move between releases. Recipes saved before keys existed get them backfilled once,
on load.

A logged recipe is one row in the diary, and that row **remembers what went into it**.
Tap the list icon on it to open the ingredients: change a weight, drop something, add
something, and the entry recomputes — for that day only. The recipe keeps its own
amounts. Editing the recipe itself does the opposite: it changes what you cook next time
and leaves every day you have already logged exactly as you ate it.

Ingredients resolve against foods only, never against recipes. A recipe built from a meal
that already contained a recipe is flattened into its parts.

## Sync

Data lives on this device first and always. Sign in — from the first screen, from **Me**,
or from **Me → Account and data** — and it is also kept on Supabase, so a new phone or
a laptop picks up where you left off.

**What is synced.** Five kinds of row, each merged on its own timestamp:

| | one row is | keyed by |
|---|---|---|
| Days | a day's meals, water, training and steps | the date |
| Weigh-ins | one reading | the date |
| Your foods | one food you added, scanned or kept from a lookup | its name |
| Recipes | one recipe | an id it carries |
| Profile | your body, settings, saved and recent foods, the coach, and the record of what you have deleted | one per account |

**What is not.** Bulk CSV imports stay on the device — they are a convenience cache and
thousands of rows do not belong on a server. So do interface choices (which sub-tab you
left open) and the per-meal search history, which rebuilds itself from use.

**The merge is two-way, per row, newest wins.** A day edited on the phone and a
different day edited on the laptop both survive; the same day edited on both keeps the
later one. A conflict is scoped to the thing that actually conflicts and not to the whole
history. Every save schedules a sync four seconds later, and one runs at launch.

**How a change is noticed.** Each row carries the time it last changed, and a save
works out which rows changed by comparing every row with a snapshot of how it stood at
the previous save. Four things about that snapshot matter, and each was a fault until
build 85:

- **It is taken when the app loads**, from what was loaded. Started empty, the first
  save after every launch read every row as new, stamped all of them *now*, and
  uploaded the lot — over another device's newer edits if it had any.
- **It is taken again when a sync has finished pulling.** What came down from the
  server is not a change made here, and must not be stamped and sent straight back.
- **A sync finishes by writing to the device without scheduling another sync.** It used
  to finish with an ordinary save, which booked a sync, which finished with a save: one
  edit, then a full download every four seconds for as long as the app stayed open.
- **The profile is stamped only when it actually differs.** A new device used to stamp
  its untouched, blank profile on its first save, making it newer than the real one on
  the server — which it then replaced, coach and all.

The recipes that ship are written into a new device dated 1 January 1970, so a copy that
was edited on another device always outranks the stock one.

**A device joining an account takes the account's profile.** Newest-wins has one
exception. A device that has never completed a sync, signing in to an account whose
profile already describes a body, takes that profile whatever the timestamps say. Without
it, a setup screen filled in a minute ago on a reinstalled phone was newer than a year
of settings and coach history, and replaced them. The exception covers the profile only
— days, weigh-ins, foods and recipes logged before signing in still merge row by row —
and it does not apply when the account's profile has no weight in it, so a new account,
or one emptied by the old fault, is still filled from the device. After its first sync a
device is an ordinary one and its later changes win on their timestamps as before.

**One device, two accounts.** Signing out leaves the diary on the device. `S.owner`
records which account it was last synced with, and when a different one signs in the whole
diary is set aside under `eatandtrain.v1.<account id>` and comes back, unsynced changes
included, when its own account does. Until build 92 the second account took the first
one's diary as its own and uploaded it. A diary no account has claimed is uploaded by the
first sign-in, as before. One synced before `owner` existed is identified by its rows: if
the account has none of them under the same timestamps, the diary is someone else's.

**It never deletes by omission.** A device with nothing on it has nothing to push, so an
empty phone cannot wipe a full server. That property is what makes a reinstall
recoverable.

### Recipes are rows, and why

They used to ride inside the profile as one blob, which made the whole list one row with
one timestamp. A device whose profile was stamped newer pushed its entire recipe list
over the server's — and a reinstall that went through setup before signing in did exactly
that, taking every recipe with it.

Each recipe is now its own row, keyed by a stable id (`rid`) it carries so that renaming
one moves the row instead of orphaning it and writing a second. Recipes that ship with
the app are `b:<name>`; your own are `r:<random>`. An account written before the table
existed is migrated on its first sync: the recipes still in its profile are adopted,
given ids, and written as rows, and from then on the rows own them.

### Deleting

A row on a server cannot be un-sent by removing it locally. Without a note that it went,
the next pull reads it as something this device is missing and puts it back — which is a
delete button that undoes itself ten seconds later, and is exactly how weigh-ins, your
foods and recipes all used to behave.

So every deletion leaves a **dated note** (`recipeGone`, `weightGone`, `foodGone`). The
notes travel in the profile, so a second device honours them instead of pushing its copy
back. Five rules:

- **Notes merge first and unconditionally**, before any row is judged. They are additive
  facts and not a rival version of the profile, so they do not wait on the profile's own
  timestamp. Left behind that gate, a device with any local edit never heard about a
  deletion.
- **A row is never pulled, and never pushed, if a note outranks it.**
- **A row stamped later than its own note is a deliberate re-entry**, not a ghost, so
  re-adding something you deleted works.
- Weigh-ins and foods are removed from the server outright. Recipes are kept as a row
  flagged `deleted`, because a recipe that ships with the app has to be distinguishable
  from one that was never there.
- **A note the server has not got is owed to it.** The profile normally goes up only
  when this device's copy is the newer one. If another device changed the profile after
  a deletion was made here, this device takes theirs — and then sends it back with its
  own notes added, so the note is not stranded on the device that made it.

Each list of notes is capped at 200, oldest first out.

### Security

Every diary table is protected by row-level security keyed to the signed-in user, and a
coach reads one only through a function that checks the person is sharing with them. The
publishable key in the source is meant to be public; RLS is what makes that safe. A
caller who is not signed in can neither read nor write any of it.

Sync needs the page to reach Supabase, so it works from the live site and not in the
claude.ai artifact preview.

## Your data

**Where it is.** In this browser's local storage on this device — and, only if you signed
in, also in your rows on the Supabase project. Without an account nothing leaves the
device except what you send deliberately: a product search, on a tap.

**What leaves, and when:**

| | sent | to | when |
|---|---|---|---|
| Sync | your diary, weigh-ins, foods, recipes and profile | Supabase | signed in — four seconds after any change, and at launch |
| Label reader | up to six photographs | Supabase, then Anthropic | each time you tap to read a panel; needs a sign-in |
| Product lookup | the search text or barcode, nothing else | Open Food Facts, or the proxy | each time you tap the lookup |
| Reminders | this device's push address, time zone and reminder times | Supabase, which sends through Apple, Google, Mozilla or Microsoft | when you turn them on or change them, and at launch while they are on |
| Fonts | an ordinary font request | Google Fonts | at load, until the device holds a copy |

Nothing else. No analytics, no telemetry, no identifiers on a lookup.

**Local storage can be wiped by things that are not you.** Clearing site data erases it.
So does **removing the app from the home screen on iOS**, which is how a reinstall to
pick up a new version once emptied a phone. If you are signed in, signing back in brings
everything back. If you are not, nothing does.

**Backup.** **Me → Account and data → Copy backup** puts the whole state on the
clipboard as JSON; **Restore from text** or a file takes it back. Keep one somewhere if
you use the app without an account. **Erase everything** is there too, behind a
confirmation, and clears this device only.

---

# Operating it

Everything above describes the app. Everything below is for whoever is responsible for
it.

## Architecture

```
  the phone                                   Supabase  lsrxqviwgqjpuzzcqcpu
 ┌───────────────────────────┐               ┌───────────────────────────────────┐
 │ index.html                │  REST + RLS   │ Postgres                          │
 │  all code, all food data  │◄─────────────►│   et_profile  et_days  et_weights │
 │                           │               │   et_foods    et_recipes  et_push │
 │ localStorage              │   auth/v1     │ Auth   Google OAuth · email code  │
 │  eatandtrain.v1   state   │──────────────►│                                   │
 │  eatandtrain.auth session │               │ Edge functions                    │
 │                           │  functions/v1 │   claude-proxy ──► Anthropic API  │
 │                           │──────────────►│   off-lookup   ──► Open Food Facts│
 │                           │               │   et-push      ──► phones         │
 └───────────────────────────┘               └───────────────────────────────────┘
        │ tried first, straight from the browser
        └──────────────────────────────────────────►  Open Food Facts
```

There is no application server and no build. The page is the app; Supabase is a database
with policies on it, an identity provider, and two small functions that exist only to do
what a browser is not allowed to.

**Nothing requires the right-hand side.** With it unreachable the app is a complete
offline tracker; sync reports *Offline* and waits, the label reader says it needs a
sign-in, and the product lookup fails with a message.

## Repository layout

| | |
|---|---|
| `index.html` | The whole app: markup, styles, script, and the food tables as text blocks inside the script. |
| `sw.js` | The service worker: opening with no signal, and fetching new builds. Must sit beside `index.html`. |
| `manifest.webmanifest`, `icon-180.png`, `icon-192.png`, `icon-512.png` | What makes it installable. The PNGs must be real files — see [On a phone](#on-a-phone). |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are. |
| `docs/COACH_REPORT_SPEC.md` | The content specification the coach report was built from. |
| `tools/build_ausnut.py` | Regenerates the main food table and portions from the FSANZ workbooks. |
| `tools/build_dishes.py` | Composes the Eating out dishes from AUSNUT ingredients. |
| `tools/recipes.json` | Source of the recipes that ship. Hand-edited. |
| `tools/foodmap.json` | Pins each ingredient phrase in `recipes.json` to a public food key. |
| `tools/build_recipes.mjs` → `tools/recipes.built.json` | Resolves keys and checks each recipe against the macros it claims. |
| `tools/seed_recipes.mjs` → `tools/seed-recipes.json` | Computes full nutrition; its output is pasted into `index.html`. |
| `tools/db/coaches.sql`, `coaches_accept.sql`, `coaches_settings.sql` | The coach tables and functions, the step where a coach accepts, and what a coach sets, as applied to Supabase, in that order. `coaches.test.sh` beside them runs all three on a throwaway Postgres and tries to get past them. |
| `tools/edge/claude-proxy.ts`, `tools/edge/off-lookup.ts` | Source of the two edge functions, kept here for the record. **Deployed copies live in Supabase**, not here. |
| `tools/edge/et-push.ts`, `tools/sql/et_push.sql`, `tools/sql/et_push_coach.sql` | Reminders: the function that sends them, and its tables, schedule and coach trigger. Same rule: the live copies are in Supabase. |
| `tests/*.test.mjs` | The test suite, one file per area. See [Testing](#testing). |
| `tests/lib.mjs` | What the tests share: opening the app, and the stand-in server that sync runs against. |
| `package.json`, `package-lock.json` | Exist only so `npm install` fetches Playwright and `npm test` runs the suite. The app itself has no dependencies and no build. |

`*.png` is git-ignored apart from `icon-*.png`, so test screenshots never get committed.
`node_modules/` is ignored too; the tests and the recipe tools expect Playwright to be
installed there, which `npm install` does.

## Deploying

Push to `main`. GitHub Pages publishes it and the new file is live a minute or two
later. That is the whole process.

The repository is public, `main` is its default branch and Pages is enabled on it —
those three are confirmed. *Which* branch and folder Pages builds from is a repository
setting that could not be read while writing this; that it is the root of `main` is
inferred from `index.html` and `.nojekyll` sitting there and from pushes to `main` going
live. Confirm it under **Settings → Pages** before relying on it.

Before pushing, **run `npm test`** (see [Testing](#testing)) and **bump `APP_VERSION`**
near the bottom of `index.html`. The format is
`YYYY.MM.DD-N` with `N` counting up across the life of the project. It is shown at the
foot of the **Account & data** sheet, beside the address the page was served from, and
again in lookup error messages. It is the only way anyone — including you — can tell
which build a phone is actually running.

### Updates and offline

`sw.js` holds one copy of `index.html`, with the icons and manifest. Every open is served
from that copy at once. Behind it, the worker asks the site whether it has a different
file. If it has, the new file replaces the held one and is what the next open gets.

The page asks too, at launch and when the app comes back to the front, at most every ten
minutes. If the worker holds a different build, the header shows *A new version is ready*
with **Later** and **Reload**. Later hides it for that build; the next open gets it anyway.

- **There is nothing to bump in `sw.js`.** It compares the whole file. `APP_VERSION` only
  decides whether the prompt shows: forget to bump it and the build still arrives, one
  open later, unannounced.
- **A broken build can be replaced.** The worker checks on every open without the page's
  help, so a build that throws at start-up still picks up the fix. It takes two opens.
- **Only a whole copy of the app is kept.** An error, a Wi-Fi sign-in page or a file cut
  short is ignored, and the held copy stays.
- **Sync and lookups never go through the cache.** Google Fonts files are held from the
  second open. Before that, an offline open uses the system fonts.
- **To remove the worker, ship a `sw.js` that unregisters itself.** Deleting the file
  leaves the old one running on every phone that has it.

To run it locally, open `index.html`. Everything works from `file://` except four
things that need a real origin: the camera, Google sign-in, email sign-in links, and the
service worker, which a file on disk does not need.

## Supabase

Project `lsrxqviwgqjpuzzcqcpu`, at `https://lsrxqviwgqjpuzzcqcpu.supabase.co`.

> **This project is shared with a second, unrelated app** — a coaching and Strava
> product. Running Total owns the `et_` tables and functions, and the `off-lookup` and `et-push` functions, and
> shares `claude-proxy`. It has nothing to do with `activities`, `calendar_markers`,
> `coach_athletes`, `coach_plans`, `monthly_summaries`, `profiles`, `push_subscriptions`,
> `session_logs`, `strava_tokens` or `workout_templates`, nor with the functions
> `strava-auth`, `strava-activities`, `strava-sync-athlete`, `strava-cron-sync` and
> `push-send`. **Do not alter or drop any of those on Running Total's account**, and do not
> assume a table without the `et_` prefix is safe to touch.

### Tables

| | columns | primary key |
|---|---|---|
| `et_profile` | `user_id uuid`, `data jsonb`, `updated_at timestamptz` | `user_id` |
| `et_days` | `user_id`, `d date`, `data jsonb`, `updated_at` | `user_id, d` |
| `et_weights` | `user_id`, `d date`, `kg`, `bf`, `smm`, `smm_unit text`, `bone`, `water` (all `numeric`), `updated_at`, `src text` | `user_id, d` |
| `et_foods` | `user_id`, `name text`, `data jsonb`, `updated_at` | `user_id, name` |
| `et_recipes` | `user_id`, `rid text`, `data jsonb`, `deleted boolean`, `updated_at` | `user_id, rid` |

`updated_at` is written by the client from the row's own change stamp, and is what the
merge compares. `et_profile.data` holds `p` (the profile), `fav`, `recent`, `runLast`,
`coach`, and the three deletion maps. `et_weights.src` is unused — see
[Unfinished](#unfinished).

All five have row-level security on. `et_profile`, `et_days`, `et_weights` and
`et_foods` each carry one policy for the `authenticated` role, `user_id = (select
auth.uid())` for both reading and writing. `et_recipes` carries four — select, insert,
update, delete — each on `user_id = auth.uid()`. The effect is the same; the form
differs because it was written later.

`et_coaches` (`id`, `email`, `name`) and `et_coach_links` (`user_id`, `coach_id`, `name`,
`since`, `accepted_at`, `settings`) have no policies and no grants. A link with no `accepted_at` is a
request. They are reached only through six functions: `et_coach_state`, `et_choose_coach`,
`et_coach_people`, `et_answer_person`, `et_coach_person` and `et_set_person`.

Migrations that belong to Running Total: `eat_train_initial` (18 August 2026),
`et_weights_add_src` (23 August), `et_recipes` (7 September), `et_coaches` (`tools/db/coaches.sql`), `et_coach_accept`
(`tools/db/coaches_accept.sql`), `et_coach_settings` (`tools/db/coaches_settings.sql`). Every other migration in
the project belongs to the other app.

As this was written there were two accounts, one of them in use: 13 days, 6 weigh-ins,
58 foods and 10 recipes.

### Reminders on the server

Setting it up, in order: run `tools/sql/et_push.sql`, deploy `tools/edge/et-push.ts` as
`et-push` with JWT verification **off**, then run `tools/sql/et_push_coach.sql` once
`et_coaches` and `et_coach_links` exist.

| | |
|---|---|
| `et_push` | One row per device with reminders on: push address, time zone, times, and when each was last sent. Row-level security keyed to the owner. |
| `et_push_config` | One row, server only: the signing keys and the schedule's password. The function makes the keys on its first run. **Do not empty it**: every phone would have to turn reminders on again. |
| `et_push_due()` | What to send now. Due for thirty minutes from its time, once a day, and not if already logged. It marks a reminder sent as it picks it, so one that fails is missed and never doubled. |
| cron job `et-push` | Calls the function every five minutes while anybody has reminders on. |

This is separate from the other app's `push_subscriptions`, `push-send` and push keys, and
uses none of them. To see why reminders are not arriving, look at the `et-push` logs in
Supabase. To stop them all, run `select cron.unschedule('et-push')`.

### Edge functions

| | sign-in required | what it does | used by |
|---|---|---|---|
| `claude-proxy` | **yes** | Forwards a prompt and a message to the Anthropic Messages API with the server's key, and streams the answer back. | Running Total's label reader, **and the other app** |
| `off-lookup` | no | Asks Open Food Facts from a server, with a `User-Agent`. | Running Total only |
| `et-push` | no, it checks callers itself | Sends reminders. | Running Total only |

`claude-proxy` takes `systemPrompt`, `userMsg`, and optionally `model`, `max_tokens`,
`stream` and `output_config`. Its default model is `claude-3-5-haiku-20241022`, **left
where it was on purpose**: the other app calls the same function without naming a model,
and changing the default underneath it would change its answers and its bill without
anybody asking for that. Running Total always names its own, so the default does not govern
it. If you change one caller's model, change it in the caller.

To redeploy either, use the Supabase dashboard or CLI with the source in `tools/edge/`.
`off-lookup` and `et-push` must keep JWT verification **off**; `claude-proxy` must keep it **on** — it
is the only thing standing between the internet and a paid API key.

### Auth

Two providers are in use: **Google** OAuth and **email one-time code**. New accounts are
created on first sign-in. The session is kept in local storage under `eatandtrain.auth`
and refreshed with its refresh token.

Both flows redirect back to the page's own address, and Supabase honours that only if
the address is on the project's **Redirect URLs** allow-list; otherwise it falls back to
the project's Site URL — which, going by a comment in the sign-in code recording a link
that once opened the wrong app, is the *other* app's. If sign-in ever lands someone on
the wrong site, that list is where to look. Moving Running Total to a new domain means adding
the new address there first.

## Keys and secrets

| | where it lives | secret? |
|---|---|---|
| Supabase publishable key, `sb_publishable_…` | In `index.html` as `SB_KEY`, shipped to every browser | **No.** It identifies the project. Row-level security is what protects the data. |
| Supabase legacy `anon` key | Exists on the project; the app does not use it | No |
| `ANTHROPIC_API_KEY` | Supabase edge-function secret, read by `claude-proxy` | **Yes.** Never in the repository, never in the page. |
| Strava and push credentials | Supabase secrets | Yes — and they belong to the other app |
| Reminder signing keys and schedule password | The `et_push_config` table, made there and never copied out | **Yes.** |

There is nothing secret in this repository and there must never be: it is a public site
and the whole app is one readable file.

Rotating the publishable key means editing `SB_KEY` and deploying, after which every
installed copy keeps failing to sync until it picks up the new file. Rotating the
Anthropic key is a change to one secret in Supabase and needs no deploy.

## State on the device

Three local-storage keys, plus `eatandtrain.v1.<account id>` for any diary set aside when another account signed in. **They are still called `eatandtrain.*`**, from before the app
was renamed, and that is deliberate: renaming them would orphan every existing install's
data. Do not tidy them up.

`eatandtrain.auth` is the Supabase session. `eatandtrain.push` is this device's reminder times
and push address, there only while reminders are on and left out of backups because it is no
use on another device. `eatandtrain.v1` is everything else, one
JSON object:

| | |
|---|---|
| `profile` | `sex`, `age`, `ht`, `wt`, `bf`, `smm`, `smmUnit`, `bone`, `water`, `cadence`, `neat`, `goal`, `formula`, `periodise`, `useMeasured`, `ppk` and `fpk` (protein and fat per kg), `unit`, `onboarded`, `week` (`{plans: {monday: seven shifts in kJ}, every}`) |
| `days` | keyed by ISO date → `meals` (`breakfast`, `lunch`, `dinner`, `snack`, each a list of entries), `water`, `workouts`, `steps` |
| `weights` | list of `{d, kg, bf, smm, smmUnit, bone, water}` |
| `custom` | your foods |
| `recipes` | your recipes and the eight that ship |
| `coach` | `{on, target, last, history}` |
| `fav`, `recent`, `mealUse` | saved foods, the flat recent list, and per-meal use counts |
| `recipeGone`, `weightGone`, `foodGone` | deletion notes: id → time |
| `imported` | bulk-imported products, as raw table lines |
| `ui` | interface choices and one-off migration flags |
| `owner` | the account this diary was last synced with |
| `profileU`, `lastSync`, `offRoute` | bookkeeping |

A logged entry carries its own numbers — energy, macros and all 27 micronutrients — plus
the food key it came from, and for a recipe the ingredients. That is why editing or
deleting a food never rewrites history, and why a nutrient added to the database later
can be backfilled into old entries from the key.

Rows that sync carry a `u` field: the time they last changed, set by comparing each save
against a snapshot of the previous one.

**Migrations run at every load**, in a fixed order, each guarded so it does its work
once: recipe keys are backfilled, shipped recipes are re-seeded if missing, recipes are
given ids, missing micronutrients are filled in, and the coach's base is repaired. A
throw in any of them stops the page before it draws — see [Traps](#traps).

## Changing the food data

One file, no dependencies. The food table is a pipe-delimited block inside the
`<script>`, forty fields a line:

```
name | food group | kJ | protein | fat | saturated | carbs | sugars | fibre |
sodium mg | alcohol g | liquid | 27 micronutrients | public food key
```

New nutrients are appended to that list rather than inserted, so the columns already
there stay lined up and the AFCD-only rows can be padded with zeros — the only honest
value, since AFCD Release 3 does not report them.

An entry logged before a nutrient existed carries no value for it, and a missing key
reads as a zero rather than as a gap. It does not have to: every entry keeps the food key
it was logged from, and an entry logged from a recipe keeps its ingredients, so the
missing keys are filled from the rebuilt database on the next load. Only absent keys are
written — amounts, portions and every nutrient already recorded are left alone. A food
typed in by hand, with no key and no ingredients, is left as it is, because there is
nothing honest to fill it from.

The public food key on the end joins each food to `MEASURES`, the portions block that
follows it. Activities and their MET values — fifty-two of them — sit below both in
`ACTIVITIES`.

**The main table.** Both blocks are generated, not hand-edited. `tools/build_ausnut.py`
reads the three FSANZ workbooks and writes them; it takes the AFCD-only rows from the
commit that introduced them rather than from the working copy, so re-running it
reproduces its own output instead of folding it back in. Point the paths at your copies
of the workbooks and run it.

**There are four ways to add a food, and which one is right depends on what it is:**

| it is | add it as | how |
|---|---|---|
| A generic thing with no panel, worked out from analysed foods | a **derived** food | One line in `DERIVED` with the next `D0000NN` key, its portions in `DERIVED_MEASURES`, and a sentence in `DERIVED_NOTES` saying what it was built from. The note is not optional. |
| A restaurant dish | an **Eating out** dish | An ingredient list and a served weight in `tools/build_dishes.py`; paste the three blocks it prints. |
| Something to cook | a **recipe** | Below. |
| A branded product with a real panel | one of the user's **own foods** | Scan it in the app. It is theirs, not the app's, and does not belong in the shipped file. |

For the last of those there is also a back door: a row inserted into `et_foods` for an
account appears on that account's devices at the next sync. The `data` object is the
food as the app stores it — `name`, `cat: "Your foods"`, `liquid`, the macros per 100,
optional `serves` as `[{label, g}]`, and optional `microFrom: {key, name}` to borrow
micronutrients from an analysed food. Three airline meals were added to one account this
way.

**Recipes** are generated from `tools/recipes.json` — one entry per recipe, ingredients
as `[search phrase, grams, label]`, plus its variations and the per-serve macros it
claims. `tools/foodmap.json` pins each phrase to a public food key, because a name lookup
is the wrong thing to depend on for data that ships. Optional `image` and `source` fields
ride through both scripts untouched, so a photograph or a partner's range needs data
rather than code.

A recipe with no `servings` field is taken as written for one and doubled, so a batch
feeds two. A recipe that states `servings` is used at the weights given.

    node tools/build_recipes.mjs   # resolve keys, check against the claimed macros
                                   # → tools/recipes.built.json
    node tools/seed_recipes.mjs    # compute per-100 g nutrition incl. micros
                                   # → tools/seed-recipes.json

The second file's contents are the `SEED_RECIPES` block in `index.html`, verbatim — one
very long line, replaced whole. Both scripts drive the page itself through Playwright
rather than reimplementing the nutrition maths, so the seeded numbers cannot drift from
what the app would compute. Each has the path to a Chromium binary near the top, taken
from the `CHROME` environment variable when set; that default will need changing on
another machine.

A new shipped recipe reaches existing users on their next load, through the same seeding
that restores one that went missing.

## Testing

    npm install        # once: fetches Playwright
    npx playwright install chromium    # once, unless a Chromium is already to hand
    npm test

Two hundred and thirty-five tests in nineteen files, about half a minute. On a machine that
already has a Chromium, skip the second line and point at it: `CHROME=/path/to/chrome
npm test`. Node 20 or later.

The app has no build and its functions are globals, so a test opens `index.html` in a
real browser and calls the app's own code — nothing is reimplemented on the test side.
Each test gets a fresh browser context, which is a fresh, empty device. The network is
cut for all of them: nothing depends on Supabase, Open Food Facts or Google Fonts being
up. **A test fails if the page throws anything at all**, whether or not its assertions
passed.

| File | Tests | Covers |
|---|---|---|
| `startup.test.mjs` | 8 | First launch; launching over a state with history; every tab and sub-tab drawing; a relaunch; the recipe-id migration; a missing shipped recipe being put back; charts not creating days; the storage keys. |
| `sync.test.mjs` | 25 | Two and three devices on one account: first upload, a new device pulling everything, edits on both sides, same-row conflicts, what a relaunch uploads, the sync loop, pulled rows not being sent back, the profile and coach surviving sign-in on a new device — whether setup came before or after — recipes as rows and their migration, and deletion of weigh-ins, foods and recipes across devices. |
| `coach.test.mjs` | 17 | The target arithmetic, macros, what you ate being allowed for, half-logged days, odd weigh-ins, the check-in's gates and its cap, the rest-day base, and the one-off repair of the bad seed. |
| `foods.test.mjs` | 20 | That the food table parses to the counts this file quotes, portions, liquids, the derived and Eating out foods, and search ranking including the per-meal history. |
| `log.test.mjs` | 17 | Logging by portion, logged days keeping their numbers when a food changes, moving and deleting, the unit switch, water, vitamins and minerals including borrowed ones, and backup and restore. |
| `sessions.test.mjs` | 16 | Entering a session: the lifting prices, recorded time and distance against the plan, in both directions, and which activities take their steps out of the day. |
| `training.test.mjs` | 3 | The session form: the last pace offered again, and the last recorded distance, time and elevation not. |
| `midnight.test.mjs` | 3 | The app left open past midnight: today moving on, a past day staying put, and a sheet that points at an entry holding the day. |
| `recipes.test.mjs` | 13 | The eight shipped recipes against the macros they claim, variations, portions, logging a serve, and the ingredient editor. |
| `week.test.mjs` | 10 | The week planner: moving a day, the floors, spreading an overshoot, repeating, and past weeks keeping their plan. |
| `label.test.mjs` | 19 | The label reader: per-100 and per-serve panels, drinks, supplements by the capsule, rows the app has no column for, and the streamed answer including a truncated or failed one, and several looks being merged. |
| `accounts.test.mjs` | 7 | Two accounts on one device: nothing crossing over, unsynced changes surviving, first sign-in still uploading, devices last synced before the owner was recorded, a full device, and a sign-out mid-sync. |
| `coaching.test.mjs` | 12 | Asking for a coach in setup and under Me, the coach accepting and declining, the settings a coach decides, signing in part-way, the coach's screens, a client's data never reaching the coach's own diary or device, and markup in it not running. |
| `newfood.test.mjs` | 21 | Adding a food that is not in the database: panel first and barcode second, a missed barcode going on to the panel, saving through to the meal, signed out, late answers after closing, the sweep, and the check against the macros. |
| `report.test.mjs` | 9 | The report's window and end date, its seven sections, Calories regardless of the app's unit, and both PDFs read back through their cross-reference tables. |
| `layout.test.mjs` | 8 | Sheets lifting above the keyboard, the close button staying in view, the search list above the keys. |
| `update.test.mjs` | 8 | Opening with the site unreachable, a new build being offered and taken, a broken build being replaced, and bad responses never replacing the held copy. Runs against a small local web server, because a service worker needs a real address. |
| `weighin.test.mjs` | 5 | The weigh-in form questioning a figure that looks like a slipped digit, once, and leaving ordinary ones alone. |
| `push.test.mjs` | 14 | Reminders: what turning them on, changing them and signing out send; a refused permission; a phone that changed its address; and what a push and a tap do. The push service is a stand-in. |

**Sync is tested against a stand-in server**, `FakeServer` in `tests/lib.mjs`. It is
enough of PostgREST to run the app's own `syncNow()` unmodified — select, upsert on the
primary key, delete by filter — and it lives in the test process, so several pages can
attach to it and each is a device on the same account. It keeps a log of every call,
because most of what is worth asserting about a sync is what it sent.

**A known fault that is not being fixed yet belongs in the suite as a `todo` test**:
node's runner runs it and reports it without failing the suite, and when the fix lands
the `todo` comes off and the test is the proof. There are none at present.

**Each fix has been checked to be guarded.** For twelve of the faults the suite exists
to prevent, the fix was taken back out of `index.html` and the suite run: every one
turned at least one test red.

Practices worth keeping, each learned from a bug that got through:

- **Test from a state that has history, not only from a fresh one.** A leftover line
  called `.forEach` on an object. It threw only once that object existed, which was
  after the first sync on the build that introduced it; every test started from an empty
  state and none could reach it. Users got a blank screen at launch.
- **Test what a sync sends, not only what ends up where.** For months every test of the
  merge checked the final state on both devices, which was right, while each launch was
  uploading every row and each sync was booking the next.
- **A first run that passes proves little.** Break the code the test is about and see
  it fail.
- **Chromium is not Safari.** The one-page report passed every check and failed on
  every iPhone. Anything involving printing, the keyboard, fixed positioning or the
  camera needs a real device before it is believed.

**What the suite does not cover**, and nothing short of a phone does: the camera, the
barcode decoder against real packaging, the real keyboard (the tests fake the viewport
it shrinks, which checks the arithmetic and the CSS and not iOS), the status-bar inset,
the share sheet, the service worker in a real home-screen app, a reminder arriving through a
real push service, `et_push_due()`, and the label reader against a real photograph — the tests replay what
the model returns, in the wire format the proxy relays, and do not call it. Nor does it
touch the live Supabase project: the row-level security policies are checked by reading
them, not by trying to break them.

## Traps

Things that have gone wrong, and will again if forgotten.

**A phone on build 86 or earlier has no service worker yet.** It gets one the first time it
loads a later build, and that first load still waits on the browser: promptly in a tab,
sometimes not for a long while in a home-screen app. Check the build at the foot of
**Account & data**. To force it, open the site in Safari and pull down to reload. **Do not
tell anyone to delete the app from the home screen**: on iOS that erases its local
storage, and for anyone not signed in that is everything.

**The profile is one row, and whichever copy is stamped newer replaces the other
whole.** Twice that lost an account's settings and coach history to a blank or
freshly set-up profile on a reinstalled phone. Both routes are closed and tested — see
*How a change is noticed* under [Sync](#sync) — but anything new that writes to the
profile at launch, before a sync has run, can reopen it.

**Ending a sync with `save()` is an endless loop.** `save()` schedules a sync. Anything
that runs as part of a sync must use `persist()`, which writes to the device and stops.

**A throw during start-up is a blank app.** Migrations run before the first draw. If one
throws, the page keeps every placeholder and shows no meals, and looks like data loss.
It is not — the state is untouched — but it is total. Navigating to another day redraws
and appears to fix it, which is the tell.

**`@page { size }` does nothing in Safari.** See [The coach report](#the-coach-report).

**`position: fixed` inside a momentum scroller is unreliable on iOS.** Lay it out as a
flex column with the bar outside the scroller.

**A number input cannot show `1,000`.** Anything formatted for display with a thousands
separator must not be reused as an input's value.

**Reading `styleSheets[0]` reads Google Fonts**, which is cross-origin and throws.

**Two things both named `wt-`** — the water list and the weigh-ins — once collided on
element ids. Prefixes here are short; check before adding one.

**The Chinese search terms are `\uXXXX` escapes** in the source. Keep them that way.

**Never give a coach a policy on the diary tables.** Sync asks for `et_days` and the rest
with no user filter and trusts row-level security to return one person's rows. With a
policy that let a coach select a client's, the coach's phone would take the client's
diary in as its own and upload it again. Coaches read through functions for this reason.

**The Supabase project is not only this app's.**

## Unfinished

Known and unresolved, roughly in order of how much they matter.

**The coach on the one active account reads off, with no target and no history.** It was
on, with a base and one adjustment, until the day a start-up crash was fixed. Nobody
confirmed switching it off. The blank-profile fault described under [Sync](#sync)
produces exactly this — an untouched new profile, coach off and empty, pushed over the
real one the first time a freshly installed copy saved anything — and the app had been
removed from the home screen and re-added not long before. That is the likely cause; it
cannot be proven after the fact, and the history is not recoverable. Turning the coach
back on starts it again.

**`et_weights.src` is unused.** The column was added for a feature — tagging which scale
a reading came from, after a comparison of an Evolt 360 scan against a Garmin scale —
that was never built. No row has a value in it. It can be dropped.

**Per-meal search history does not sync.** It lives in `mealUse`, which is not in the
profile that is uploaded, so a new device starts with the flat recent list and relearns.

**A label on an added ingredient cannot be edited.** Ingredients that ship with a recipe
have one; one you add shows its database name.

**Generic portion rules can duplicate a specific one.** Any food whose name starts with
*Croissant* is offered a 60 g croissant by rule, beside whatever its own measures say.
Suppressing a rule portion when an official one has the same label would change the
portion lists of 232 foods, mostly breads and cereals where the second choice is
legitimate, so it was left.

**`et_recipes` policies are written differently** from the other four tables'. Same
effect; worth making uniform the next time the schema is touched.

**Borrowed micronutrients are not scaled.** A food borrows another's per-100 figures as
they are. Where the two differ in water content — a cup noodle against drained noodles —
the borrowed values are off by that ratio.

**`claude-proxy`'s default model is old.** Deliberately; see above. It wants a decision
from whoever owns the other app.

## How this document was checked

This file was rewritten on 28 December 2026 against commit `6324f4d`, for a handover,
and written to be audited. It was revised the same day for builds 85 and 86, which
added the test suite and the sync fixes; [Testing](#testing), [Sync](#sync),
[Unfinished](#unfinished) and this section describe build 86. Build 88 added the service
worker, and the sections on updates and offline were rewritten with it. Build 89 changed how
a new food is added, and the sections on that were updated too. What stands behind each
kind of claim:

**Checked mechanically against the code** — sixty assertions, all passing, run with the
page loaded in a browser so the figures are the app's own and not a reading of the
source: every food count (4,127 · 4 · 22 · 4,153 · 348 by volume · 2,604 with measures
· 25 categories), the rule, synonym, phrase and activity counts, the eight recipes and
the portion steps, every constant quoted (the 8% cap, the seven-day check-in, the
ten-day half-life, 32,200 kJ/kg, the sweat rate, the fluid targets, the nominal capsule,
the search weights and caps, the sync delay, the deletion and history caps, the coverage
and span gates), the model name and request limits, the storage keys, every button label
quoted in the text, the absence of any print-dialog call, and that
every internal link in this file resolves.

**Checked against the live database** on the same day: the five tables with their
columns and primary keys, the policies on each, the migration list, the function list
with each function's sign-in setting, the deployed source of `claude-proxy`, and the row
counts quoted.

**Exercised by the test suite**, which is in the repository and can be re-run: the
merge and deletion rules in `syncNow()` across two and three devices, the coach's
arithmetic, the water model, the report pipeline and both PDFs, the label reader, the
recipes and their editor, the food counts, and the start-up order.

**Read in the source, not executed**: the Open Food Facts routing order, and the
barcode decoder.

**Carried over from the previous version of this file and spot-checked only.** The long
technical sections — barcode decoding, the running and lifting energy model, the
vitamin and mineral reasoning, the ⓘ, the resting-rate models — describe code that has
not changed since they were written, and the constants in them that could be checked
were (camera resolution, the four frames, the 160×120 sharpness copy, the 1024-pixel
downscale, the MET values, the 6% afterburn). **Their measurements were not re-run**:
the decoder's 22-of-23 test result and its false-positive rate, the three-to-eight
millisecond timings, the word counts before and after the ⓘ, and the worked carbohydrate
figures under *Fuel around training* are as originally reported.

**Could not be verified from where this was written**, and are stated as inference
wherever they appear:

- Which branch and folder GitHub Pages builds from.
- The Supabase Auth settings: which providers are enabled, the Redirect URLs allow-list
  and the Site URL. What is written about them comes from the sign-in code and a comment
  in it describing a past misdirected link.
- That `ANTHROPIC_API_KEY` is currently set. The function reads it; the label reader
  worked in September.
- Anything that needs a phone: the camera, the keyboard, the share sheet, and the two
  PDFs on iOS. Each was confirmed on a real device during development, by its owner, and
  not since.

**Two faults the first pass of this audit found**, and reported without fixing because
the brief was the document: that no tests were in the repository, and that change
tracking was not primed at launch. Both are now fixed. Writing the tests for the second
turned up six more, five in the same code and one in the coach, all fixed in build 85 and all described under
[Sync](#sync) or [Coach](#coach): the sync that booked itself forever, pulled rows being
sent straight back, a blank profile overwriting the real one, the stock copy of a
shipped recipe overwriting an edited one, a deletion note stranded on the device that
made it, and the coach's one-off repair re-running against a base that was already
right. One more — setup before sign-in on a reinstall replacing the account's settings
— was a question of which copy should win, was put to the owner, and was fixed in build
86 on the answer that the account's does.

## Sources

Food Standards Australia New Zealand, *AUSNUT 2023* — food nutrient profiles, food
details and food measures.
<https://www.foodstandards.gov.au/science-data/food-nutrient-databases/ausnut>

Food Standards Australia New Zealand, *Australian Food Composition Database — Release 3*.
<https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/data-files>

National Health and Medical Research Council, *Nutrient Reference Values for Australia
and New Zealand* — the vitamin and mineral targets, the upper levels, and the Adequate
Intake for fluids. <https://www.nrv.gov.au>

National Health and Medical Research Council, *Australian Dietary Guidelines* — standard
serves, and the free-sugars limit.

American College of Sports Medicine, *Guidelines for Exercise Testing and Prescription*
— the metabolic equations for running and walking, and measured sweat rates.

Ainsworth et al., *Compendium of Physical Activities* — MET values.

Elia (1992) and Wang et al. (2010) — organ and tissue metabolic rates, for the
tissue-level resting model.

Open Food Facts — branded product data, under the Open Database License.
<https://au.openfoodfacts.org/>
