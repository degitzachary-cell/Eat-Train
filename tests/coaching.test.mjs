/* Coaching: choosing a coach, and what a coach sees. Who may read whom is
   decided in the database and tested there, by tools/db/coaches.test.sh. This
   is the app's half: that it asks before sharing, says what is shared, and
   that looking at somebody else's diary never touches your own. */

import { app, assert, entry, sync, boot, BODY } from './lib.mjs';

const KC = 4.184;
const ZOE = { id: 'c1', name: 'Zoe' }, MAX = { id: 'c2', name: 'Max' };

/* The functions in tools/db/coaches*.sql, as far as the app can tell. */
function coaching(server, { isCoach = false, coaches = [ZOE, MAX], mine = null, people = [], data = {} } = {}) {
  const s = { mine, calls: [] };
  const state = () => ({ is_coach: isCoach, coaches, mine: s.mine,
                         waiting: people.filter(p => p.accepted === false).length });
  server.rpc = {
    et_coach_state: state,
    et_choose_coach: a => {
      s.calls.push(a);
      const c = coaches.find(x => x.id === a.p_coach);
      s.mine = c ? { ...c, as: a.p_name, since: '2026-12-28T00:00:00Z', accepted: false } : null;
      return state();
    },
    et_coach_people: () => people,
    et_answer_person: a => {
      s.calls.push(a);
      const i = people.findIndex(p => p.id === a.p_user && p.accepted === false);
      if (i < 0) throw new Error('That request is no longer there');
      if (a.p_accept) people[i] = { ...people[i], ...s.after, accepted: true }; else people.splice(i, 1);
      return people;
    },
    et_set_person: a => {
      s.calls.push(a);
      return { goal: a.p_goal, ppk: a.p_ppk, fpk: a.p_fpk, periodise: a.p_periodise, weekly: a.p_weekly,
               formula: a.p_formula, measured: a.p_measured };
    },
    et_coach_person: a => { s.calls.push(a); if (!data[a.p_user]) throw new Error('not sharing'); return data[a.p_user]; },
  };
  return s;
}
const signedIn = async (open, server) => {
  const page = await open({ server });
  await sync(page);
  await page.waitForFunction(() => coState);
  return page;
};
/* A client: ten logged days, a falling weight, and a body unlike the coach's. */
const client = (page, food = 'Porridge') => page.evaluate(([e, body, KC, food]) => {
  const t = todayISO(), days = {}, weights = [];
  for (let i = 0; i < 10; i++) days[shiftISO(t, -i)] = {
    meals: { breakfast: [{ ...e, name: food, kj: 500 * KC, serve: { n: 1, label: 'bowl', g: 300 } }], lunch: [],
             dinner: [{ ...e, kj: 1500 * KC }], snack: [] },
    workouts: i === 2 ? [{ type: 'run', name: 'Long run', mins: 60, km: 12, kj: 800 * KC }] : [], steps: 0 };
  for (let i = 20; i >= 0; i -= 4) weights.push({ d: shiftISO(t, -i), kg: 60 + i * 0.05 });
  return { profile: { ...body, sex: 'f', wt: 60, unit: 'kj' }, coach: null, weights, days };
}, [entry(), BODY, KC, food]);
const person = (page, over = {}) => page.evaluate(o => ({ id: 'p1', name: 'Sam', email: 'sam@example.com',
  kg: 60, since: '2026-12-01T00:00:00Z', logged: lastDays(10, todayISO()), accepted: true, ...o }), over);
const text = (page, sel) => page.locator(sel).innerText();

app('without the functions on the server nothing about coaching shows, and sync still works', async ({ open, server }) => {
  const page = await open({ server: server() });
  await sync(page);
  assert.deepEqual(await page.evaluate(() => [document.getElementById('role-bar').hidden,
    document.getElementById('mycoach-card').hidden, S.lastSync > 0]), [true, true, true]);
});

app('someone with an account chooses a coach by name, is told what is shared, and can stop', async ({ open, server }) => {
  const srv = server(), s = coaching(srv);
  const page = await signedIn(open, srv);
  await page.evaluate(() => { switchView('body'); });
  await page.click('#me-coach');
  assert.equal(await page.locator('#role-bar').isVisible(), false, 'not a coach, so no switch');
  const card = page.locator('#mycoach-card');
  assert.deepEqual(await card.locator('option').allInnerTexts(), ['No coach', 'Zoe', 'Max']);
  assert.equal(await card.locator('[data-co-share]').count(), 0, 'nothing to agree to until one is picked');
  await card.locator('select').selectOption('c1');
  assert.match(await card.innerText(), /Zoe gets your name and email, and has to accept.*weigh-ins.*90 days/s);
  assert.equal(await card.locator('[data-co-share]').isDisabled(), true, 'a name first');
  assert.equal(s.calls.length, 0, 'picking from the list shares nothing by itself');
  await card.locator('input').fill('Sam');
  await card.locator('[data-co-share]').click();
  await page.waitForFunction(() => coState.mine);
  assert.deepEqual(s.calls, [{ p_coach: 'c1', p_name: 'Sam' }]);
  assert.match(await card.innerText(), /Waiting for Zoe to accept.*nothing else yet.*Cancel the request/s);
  s.mine.accepted = true;                                    // Zoe accepts, and the app is looked at again
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => coState.mine.accepted);
  assert.match(await card.innerText(), /Zoe can see your name and email.*Stop sharing with Zoe/s);
  await card.locator('[data-co-stop]').click();
  await page.waitForFunction(() => !coState.mine);
  assert.equal(s.calls.at(-1).p_coach, null);
});

app('setup asks a signed-in person, and carrying on without one shares nothing', async ({ open, server }) => {
  const srv = server(), s = coaching(srv);
  const page = await signedIn(open, srv);
  await page.evaluate(() => { openOnboard('rerun'); obGo('day'); });
  await page.click('#ob-finish');
  await page.locator('#ob-foot >> text=Continue without a coach').click();
  assert.equal(await page.evaluate(() => obStep), 'done');
  assert.equal(s.calls.length, 0);
  await page.evaluate(() => obGo('day'));
  await page.click('#ob-finish');
  await page.selectOption('#ob-body select', 'c2');
  await page.fill('#ob-body input', 'Sam');
  await page.click('#ob-foot [data-co-share]');
  await page.waitForFunction(() => obStep === 'done');
  assert.deepEqual(s.calls, [{ p_coach: 'c2', p_name: 'Sam' }]);
});

app('setup without an account offers sign-in, and comes back to the question afterwards', async ({ open, server }) => {
  const page = await open();
  await page.evaluate(() => { openOnboard('rerun'); obGo('day'); });
  await page.click('#ob-finish');
  await page.click('#ob-body [data-ob-go="signin"]');
  await boot(page, { reload: true });                       // Google leaves the page and returns
  const srv = server(); coaching(srv);
  await srv.attach(page); await srv.install(page);
  await page.evaluate(() => closeOnboard());
  await sync(page);
  await page.waitForFunction(() => obStep === 'coach' && !document.getElementById('onboard').hidden);
  assert.equal(await page.locator('#ob-body select').count(), 1);
  assert.equal(await page.evaluate(() => !!S.ui.wantCoach), false, 'asked once');
});

app('a coach switches to their people and back, and reads a diary', async ({ open, server }) => {
  const srv = server(), data = {}, people = [];
  coaching(srv, { isCoach: true, people, data });
  const page = await signedIn(open, srv);
  data.p1 = await client(page); people.push(await person(page));
  await page.click('#role-bar [data-role="coach"]');
  await page.click('[data-co-person="p1"]');
  await page.waitForSelector('#co-energy');
  assert.equal(await page.locator('nav.tabs').isVisible(), false);
  assert.match(await text(page, '#v-coach'), /Days logged\s*7 of 7/);
  assert.match(await text(page, '#v-coach'), /2,000\s+Cal eaten a day/, 'in the coach\'s unit, not the client\'s');
  await page.click('[data-co-pane="diary"]');
  assert.match(await text(page, '#v-coach'), /Porridge/);
  await page.click('[data-co-step="-1"]'); await page.click('[data-co-step="-1"]');
  assert.match(await text(page, '#v-coach'), /Long run/);
  await page.click('[data-co-pane="report"]');
  await page.click('[data-co-report="7"]');
  assert.match(await text(page, '#rep-sheet'), /Sam female/);
  assert.match(await text(page, '#rep-title'), /Sam, 7-day report/);
  await page.click('#rep-close');
  await page.click('#role-bar [data-role="me"]');
  assert.equal(await page.locator('#v-today').isVisible(), true);
  assert.equal(await page.locator('nav.tabs').isVisible(), true);
});

app('a coach accepts or declines a request, and cannot open one before that', async ({ open, server }) => {
  const srv = server(), people = [];
  const s = coaching(srv, { isCoach: true, people });
  const page = await open({ server: srv });
  const ask = { accepted: false, kg: null, logged: [] };
  people.push(await person(page, ask), await person(page, { ...ask, id: 'p2', name: 'Kim', email: 'kim@example.com' }));
  await sync(page);
  await page.waitForFunction(() => coState);
  const tab = page.locator('#role-bar [data-role="coach"]');
  assert.equal(await tab.innerText(), 'Coaching (2)', 'seen without a notification');
  await tab.click();
  await page.click('[data-co-yes="p1"]:enabled');
  await page.waitForSelector('[data-co-person="p1"]');
  assert.deepEqual(s.calls, [{ p_user: 'p1', p_accept: true }]);
  assert.equal(await page.locator('[data-co-person="p2"]').count(), 0);
  assert.equal(await tab.innerText(), 'Coaching (1)');
  await page.click('[data-co-no="p2"]');
  await page.waitForFunction(() => coList.length === 1);
  assert.deepEqual(s.calls.at(-1), { p_user: 'p2', p_accept: false });
  assert.equal(await tab.innerText(), 'Coaching');
});

app('a request taken back before the answer leaves the list', async ({ open, server }) => {
  const srv = server(), people = [];
  coaching(srv, { isCoach: true, people });
  const page = await signedIn(open, srv);
  people.push(await person(page, { accepted: false, logged: [] }));
  await page.click('#role-bar [data-role="coach"]');
  await page.waitForSelector('[data-co-yes="p1"]');
  people.length = 0;
  await page.click('[data-co-yes="p1"]');
  await page.waitForSelector('#v-coach >> text=Nobody has chosen you yet');
});

const SET = { goal: 'gain', ppk: 2.2, fpk: 1, periodise: 'mod', weekly: true, formula: 'mifflin', measured: false };

app('what a coach sets reaches the person, is locked there, and stays when they stop', async ({ open, server }) => {
  const srv = server(), s = coaching(srv, { mine: { ...ZOE, as: 'Sam', accepted: true, set: null } });
  const page = await signedIn(open, srv);
  const now = () => page.evaluate(() => [S.profile.goal, S.profile.ppk, S.profile.fpk, S.profile.periodise, S.coach.on,
    S.profile.formula, S.profile.useMeasured]);
  const locked = () => page.evaluate(() => [...document.querySelectorAll('#p-goal button,#p-ppk,#p-fpk,#p-periodise button,' +
    '#coach-tog button,#p-formula button')].map(c => c.disabled).filter((v, i, a) => a.indexOf(v) === i));
  assert.deepEqual(await locked(), [false], 'nothing is locked until the coach sets something');
  s.mine = { ...s.mine, set: SET };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => S.profile.ppk === 2.2);
  assert.deepEqual(await now(), ['gain', 2.2, 1, 'mod', true, 'mifflin', false]);
  assert.deepEqual(await locked(), [true]);
  assert.equal(await page.locator('#p-neat:disabled').count(), 0, 'theirs still');
  await page.evaluate(() => { openOnboard('rerun'); obGo('day'); });
  assert.match(await page.locator('#ob-body').innerText(), /goal is set by Zoe/, 'and setup is no way round it');
  await page.click('#ob-finish');
  await page.evaluate(() => closeOnboard());
  assert.match(await page.evaluate(() => document.querySelector('[data-setby]').textContent), /Set by Zoe/);
  /* Another device brings back an older profile: the coach's values hold. */
  await page.evaluate(() => { S.profile.ppk = 1.5; save(); });
  await sync(page);
  assert.equal((await now())[1], 2.2);
  await sync(page);
  srv.clear(); await sync(page);
  assert.deepEqual(srv.pushed(), [], 'and it settles');
  await page.evaluate(() => coChoose(null));
  assert.deepEqual(await locked(), [false]);
  assert.deepEqual(await now(), ['gain', 2.2, 1, 'mod', true, 'mifflin', false]);
});

app('a coach sets a person\'s targets, and none of their own move', async ({ open, server }) => {
  const srv = server(), data = {}, people = [];
  const s = coaching(srv, { isCoach: true, people, data });
  const page = await signedIn(open, srv);
  data.p1 = await client(page); people.push(await person(page));
  const mine = await page.evaluate(() => JSON.stringify([S.profile, S.coach]));
  await page.click('#role-bar [data-role="coach"]');
  await page.click('[data-co-person="p1"]');
  await page.click('[data-co-pane="set"]');
  await page.fill('[data-co-n="ppk"]', '9');
  await page.click('[data-co-save]');
  assert.equal(s.calls.filter(c => c.p_ppk).length, 0, 'out of range is not sent');
  await page.fill('[data-co-n="ppk"]', '2.2');
  await page.click('[data-co-k="weekly"][data-co-v="true"]');
  await page.click('[data-co-k="formula"][data-co-v="mifflin"]');
  await page.click('[data-co-save]');
  await page.waitForFunction(() => !coBusy && coData.profile.ppk === 2.2);
  assert.deepEqual(s.calls.at(-1), { p_user: 'p1', p_goal: 'lean', p_ppk: 2.2, p_fpk: 0.9, p_periodise: 'off', p_weekly: true,
    p_formula: 'mifflin', p_measured: false });
  assert.equal(await page.evaluate(() => JSON.stringify([S.profile, S.coach])), mine);
});

app('reading a client changes nothing of the coach\'s, on the phone or the server', async ({ open, server }) => {
  const srv = server(), data = {}, people = [];
  coaching(srv, { isCoach: true, people, data });
  const page = await signedIn(open, srv);
  data.p1 = await client(page); people.push(await person(page));
  await page.evaluate(() => save()); await sync(page);
  const before = await page.evaluate(() => { const o = JSON.parse(JSON.stringify(S)); delete o.lastSync; return JSON.stringify(o); });
  srv.clear();
  await page.evaluate(async () => {
    coRole('coach'); await coPeople(); await coOpen('p1');
    for (const p of ['diary', 'report', 'set', 'overview']) { coPane = p; coRender(); }
    coRead(() => { S.days = {}; save(); persist(); openReport(7, coEnd, 'Sam'); });
    save();
  });
  await sync(page);
  const after = await page.evaluate(k => {
    const o = JSON.parse(JSON.stringify(S)), disk = JSON.parse(localStorage.getItem(k));
    delete o.lastSync; delete disk.lastSync;
    return [JSON.stringify(o), JSON.stringify(disk), localStorage.getItem(k).includes('Porridge')];
  }, 'eatandtrain.v1');
  assert.equal(after[0], before);
  assert.equal(after[1], before);
  assert.equal(after[2], false, 'nothing of theirs is written to this device');
  assert.deepEqual(srv.pushed(), []);
});

app('markup in a client\'s data does not run on the coach\'s page', async ({ open, server }) => {
  const srv = server(), data = {}, people = [];
  coaching(srv, { isCoach: true, people, data });
  const page = await signedIn(open, srv);
  const bad = '<img src=x onerror="window.__owned=1">';
  const d = await client(page, bad);
  for (const day of Object.values(d.days)) {
    day.meals.breakfast[0].serve.label = bad;
    day.workouts = [{ type: 'strength', name: bad, sets: bad, reps: bad, load: 1, mins: bad, summary: bad, kj: 1 }];
  }
  d.profile.goal = bad; d.weights[0].smmUnit = bad;
  data.p1 = d; people.push(await person(page, { name: bad, email: bad }), await person(page, { id: bad, name: bad, email: bad, accepted: false }));
  await page.evaluate(async () => {
    coRole('coach'); await coPeople(); await coOpen('p1');
    for (const p of ['overview', 'diary', 'report', 'set']) { coPane = p; coRender(); }
    coRead(() => openReport(7, coEnd, coWho.name));
  });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__owned), undefined);
  assert.equal(await page.locator('#v-coach img, #rep-sheet img').count(), 0);
});

app('a person who has stopped sharing gives a message, and signing out clears everything', async ({ open, server }) => {
  const srv = server(), people = [];
  coaching(srv, { isCoach: true, people });
  const page = await signedIn(open, srv);
  people.push(await person(page));
  await page.click('#role-bar [data-role="coach"]');
  await page.click('[data-co-person="p1"]');
  await page.waitForSelector('#v-coach >> text=Try again');
  await page.evaluate(() => { saveAuth(null); coReset(); });
  assert.deepEqual(await page.evaluate(() => [document.getElementById('role-bar').hidden, coList, coData,
    document.body.classList.contains('coaching')]), [true, null, null, false]);
});
