/* Service worker: keeps the app itself available offline (so downloads can be watched without a connection).
   API calls always go to the network. */
const VERSION = '__VERSION__', CACHE = 'app-' + VERSION;
const SHELL = ['/', '/app.js', '/app.css', '/early.js', '/vendor/hls.min.js', '/vendor/mpegts.js', '/brand-icon.svg', '/manifest.webmanifest'];
// (The app's script and styles by the address the page has just loaded them from: the browser has those. Without the
// version they were another address, and every update was downloaded twice — 640 KB more, just as the catalogue comes.)
const from = (u) => (u === '/app.js' || u === '/app.css' ? u + '?v=' + VERSION : u);
// (3.0.10: and the app's texts in the language its page was just saved in. They were only kept once the page asked for them
// through here: not on the first visit, and the copy from before an update went with the old cache — opened offline after
// that, an app in French was in English.)
const texts = (c) => c.match('/').then((r) => (r ? r.text() : '')).then((t) => {
  const f = (/["'](\/lang\/[\w-]+\.js)/.exec(t) || [])[1];
  return f && fetch(f + '?v=' + VERSION, { credentials: 'same-origin' }).then((r) => (r.ok && !r.redirected ? r : null)).catch(() => null)
    .then((r) => r || caches.match(f)).then((r) => (r ? c.put(f, r) : null));
});
// The saved copy of a file, for the address it's asked for by: of that version when it's there. (Just updated, the page is
// the new one while the script saved here, or in the cache of the version before, may still be the old one.)
const ver = (s) => (/[?&]v=([^&]+)/.exec(s || '') || [])[1] || '';
const fits = (r, url) => !ver(r.url) || !ver(url) || ver(r.url) === ver(url);
const saved = (key, url) => caches.match(key).then((r) => (!r || fits(r, url) ? r : caches.keys()
  .then((ks) => Promise.all(ks.map((k) => caches.open(k).then((c) => c.match(key))))).then((l) => l.filter((x) => x && fits(x, url))[0] || r)));
let slowTill = 0; // (see fetch, below)
self.addEventListener('install', (e) => {
  // (Only the app's own page as '/' — signed out, '/' is the sign-in page — and, for a file that can't be had now, the copy
  // the previous version kept: activate deletes that cache, and the app would no longer open offline.)
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => fetch(from(u), { credentials: 'same-origin' })
    .then((r) => (r.ok && !r.redirected && (u !== '/' || r.headers.get('X-Page') === 'app') ? r : null)).catch(() => null)
    .then((r) => r || caches.match(u).then((m) => (m && (u !== '/' || m.headers.get('X-Page') === 'app') ? m : null))).then((r) => (r ? c.put(u, r) : null)).catch(() => null))).then(() => texts(c)).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET' || u.pathname.startsWith('/api/') || u.pathname.startsWith('/c/') || u.pathname.startsWith('/k/')) return;
  const key = e.request.mode === 'navigate' ? '/' : u.pathname;
  if (!SHELL.includes(key) && !u.pathname.startsWith('/vendor/') && !u.pathname.startsWith('/lang/')) return; // (/lang/: the app's texts in another language)
  // Network first (so updates arrive), the saved copy when offline.
  const net = fetch(e.request).then((r) => {
    // (The server restarting behind a proxy: the proxy's error page, for the app's page — nothing to do but reload — or
    // for its script, which left an endless spinner. The saved copy opens, waits for the server and goes on.
    // A page with 503 is our own "back in a moment" — lib/front.js — which loads the new version by itself: left alone.)
    if (r.status >= 500 && (r.status !== 503 || key !== '/')) return saved(key, u.href).then((c) => c || r, () => r);
    if (r.ok && !r.redirected && (key !== '/' || r.headers.get('X-Page') === 'app')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  // (The app's page stands in only for a page: a script or language file not saved here isn't answered with HTML.)
  }).catch(() => saved(key, u.href).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())));
  // (3.0.10: a line that's there but brings nothing — a phone at the edge of its signal, a server held up — doesn't fail
  // either: the installed app stayed a blank screen for a minute or more. After 6 seconds without an answer the saved copy
  // opens, and says itself that it can't reach the server; its script and styles don't each wait as long again. What the
  // server does answer in the end is still kept for next time.)
  // (Not a script or style of another version than the page asks for: right after an update, on a line that takes more
  // than 300 ms to answer, the new page got the old script, took itself for the new app — V.checkApp goes by the page —
  // and stayed the old one for as long as it was open. That one is waited for.)
  let t = 0;
  const late = new Promise((ok) => {
    t = setTimeout(() => saved(key, u.href).then((r) => { if (r && (key === '/' || fits(r, u.href))) { slowTill = Date.now() + 60000; ok(r); } }, () => {}), key !== '/' && Date.now() < slowTill ? 300 : 6000);
  });
  net.then(() => clearTimeout(t), () => clearTimeout(t));
  e.respondWith(Promise.race([net, late]));
  if (e.waitUntil) e.waitUntil(net.catch(() => {}));
});

// Tapping a notification (e.g. a new episode) opens the app there.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
