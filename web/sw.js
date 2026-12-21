/* Service worker: keeps the app itself available offline (so downloads can be watched without a connection).
   API calls always go to the network. */
const VERSION = '__VERSION__', CACHE = 'app-' + VERSION;
const SHELL = ['/', '/app.js', '/app.css', '/early.js', '/vendor/hls.min.js', '/vendor/mpegts.js', '/brand-icon.svg', '/manifest.webmanifest'];
// (The app's script and styles by the address the page has just loaded them from: the browser has those. Without the
// version they were another address, and every update was downloaded twice — 640 KB more, just as the catalogue comes.)
const from = (u) => (u === '/app.js' || u === '/app.css' ? u + '?v=' + VERSION : u);
self.addEventListener('install', (e) => {
  // (Only the app's own page as '/' — signed out, '/' is the sign-in page — and, for a file that can't be had now, the copy
  // the previous version kept: activate deletes that cache, and the app would no longer open offline.)
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => fetch(from(u), { credentials: 'same-origin' })
    .then((r) => (r.ok && !r.redirected && (u !== '/' || r.headers.get('X-Page') === 'app') ? r : null)).catch(() => null)
    .then((r) => r || caches.match(u).then((m) => (m && (u !== '/' || m.headers.get('X-Page') === 'app') ? m : null))).then((r) => (r ? c.put(u, r) : null)).catch(() => null)))).then(() => self.skipWaiting()));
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
  e.respondWith(fetch(e.request).then((r) => {
    // (The server restarting behind a proxy: the proxy's error page, for the app's page — nothing to do but reload — or
    // for its script, which left an endless spinner. The saved copy opens, waits for the server and goes on.
    // A page with 503 is our own "back in a moment" — lib/front.js — which loads the new version by itself: left alone.)
    if (r.status >= 500 && (r.status !== 503 || key !== '/')) return caches.match(key).then((c) => c || r, () => r);
    if (r.ok && !r.redirected && (key !== '/' || r.headers.get('X-Page') === 'app')) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  // (The app's page stands in only for a page: a script or language file not saved here isn't answered with HTML.)
  }).catch(() => caches.match(key).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error()))));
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
