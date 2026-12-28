/* Running Total's service worker. Three jobs: open the app with no signal, get a
   new build onto a phone, and show reminders.

   The copy of the app held here is served first, at once, on every open. The
   site is then asked, behind it, whether it has a different one. If it has,
   that copy replaces the held one and is what the next open gets. The page
   offers a reload for anyone who would rather not wait.

   There is no version number in this file and nothing here to bump on a
   deploy: index.html is compared whole. The check runs here as well as when
   the page asks for it, so a build that breaks at start-up, and so cannot
   ask for anything, is still replaced by the one that fixes it. */

/* Named before the app was. A new name would only strand what is already held. */
const SHELL = 'truecount-shell';
const FONTS = 'truecount-fonts';
/* Caches are shared by every site on this origin, and github.io gives one
   origin to all of an account's projects. Always name the cache; never clear
   ones this file did not make. */
const HOME = new URL('./', self.location).href;
const EXTRAS = ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']
  .map(f => new URL(f, HOME).href);
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/* Only a whole copy of the app is worth keeping. A Wi-Fi sign-in page also
   answers 200, and would otherwise become the app until the next good check. */
const versionOf = html => (/var APP_VERSION = '([^']+)'/.exec(html) || [])[1] || '';
const isApp = html => !!versionOf(html) && /<\/html>\s*$/.test(html);

async function fetchApp() {
  /* no-cache asks the server whether the copy is current instead of trusting
     the browser's own ten minutes. Unchanged is a 304 and costs nothing. */
  const res = await fetch(HOME, { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = await res.text();
  if (!isApp(html)) throw new Error('not the app');
  return html;
}
const asPage = html => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

/* Bring the held copy up to date and say which build it is. Opening the app
   asks twice, once here and once from the page, so calls in flight share. */
let checking = null;
function check() {
  if (!checking) checking = (async () => {
    const cache = await caches.open(SHELL);
    const html = await fetchApp();
    const held = await cache.match(HOME);
    if (!held || await held.text() !== html) {
      await cache.put(HOME, asPage(html));
      /* The icons and manifest change rarely, and only ever with a build. */
      await Promise.allSettled(EXTRAS.map(u => cache.add(new Request(u, { cache: 'no-cache' }))));
    }
    return versionOf(html);
  })().finally(() => { checking = null; });
  return checking;
}

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(check());
});

self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'check' || !e.source) return;
  e.waitUntil(check().then(
    version => e.source.postMessage({ type: 'build', version }),
    () => {}));                                  // offline: nothing to report
});

async function openApp(request) {
  const held = await (await caches.open(SHELL)).match(HOME);
  return held || fetch(request);
}
async function heldOr(cacheName, request) {
  const cache = await caches.open(cacheName);
  const held = await cache.match(request);
  if (held) return held;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const bare = url.origin + url.pathname;
  /* A sign-in comes back to this address with a query on it. It is the same
     page, and the page reads the query for itself. */
  if (e.request.mode === 'navigate' && (bare === HOME || bare === HOME + 'index.html')) {
    e.respondWith(openApp(e.request));
    e.waitUntil(check().catch(() => {}));
  } else if (EXTRAS.includes(bare)) {
    e.respondWith(heldOr(SHELL, e.request));
  } else if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(heldOr(FONTS, e.request));
  }
  /* Everything else, sync and lookups included, goes straight to the network. */
});

/* A reminder from the et-push function. Something must always be shown: iOS
   takes the permission away from an app that is woken and stays quiet. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (err) { /* shown with the plain title */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Running Total', {
    body: d.body || '', icon: 'icon-192.png', data: { kind: d.kind || '' },
    /* A second lunch reminder replaces the first. Two people joining are two. */
    ...(d.kind && d.kind !== 'joined' ? { tag: d.kind } : {})
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const kind = (e.notification.data || {}).kind || '';
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .find(c => c.url.startsWith(HOME));
    if (!open) return self.clients.openWindow(HOME + '#open-' + kind);
    await open.focus();
    open.postMessage({ type: 'open', kind });
  })());
});
