'use strict';
// 3.0.10: the web app gone through once more as a whole: updating itself, what goes wrong between two changes, casting.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** An element that takes whatever is asked of it. */
function node(tag = 'div') {
  const L = {}, A = {};
  const n = { tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [], hidden: false, value: '', innerHTML: '', textContent: '', className: '', q: {}, isConnected: true,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute(k, v) { A[k] = v; }, getAttribute: (k) => (k in A ? A[k] : null), removeAttribute(k) { delete A[k]; }, append() {}, appendChild(c) { n.children.push(c); return c; }, remove() {}, focus() {}, contains: () => true, closest: () => null,
    querySelector: (q) => (q in n.q ? n.q[q] : (n.q[q] = node())), querySelectorAll: () => [], cloneNode: () => node(), addEventListener(t, f) { (L[t] = L[t] || []).push(f); }, removeEventListener() {}, fire(t, e) { (L[t] || []).forEach((f) => f(e || {})); } };
  return n;
}
/** The app's files with a server that answers what `serve(method, path, body)` returns: { status, body } or 'offline'. */
function page(files, serve, over = {}) {
  const calls = [], ls = over.ls || {};
  const doc = Object.assign(node(), { body: node('body'), documentElement: Object.assign(node('html'), over.doc || {}), createElement: node, cookie: '', readyState: 'loading', hidden: false, activeElement: null });
  const store = { getItem: (k) => (k in ls ? ls[k] : null), setItem(k, v) { ls[k] = String(v); }, removeItem(k) { delete ls[k]; } };
  const w = Object.assign({ console: { log() {}, warn() {}, error() {} }, document: doc, navigator: { userAgent: 'Test', onLine: true, maxTouchPoints: 0 }, location: { hash: '#/home', protocol: 'https:', host: 'x', origin: 'https://x', search: '', replace() {}, reload() { w.reloads = (w.reloads || 0) + 1; } }, history: {},
    setTimeout: (f, ms) => { const t = setTimeout(f, over.ms ? over.ms(ms) : ms); if (t.unref && ms > 1000) t.unref(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {}, addEventListener() {}, Blob, ArrayBuffer, URL, URLSearchParams, Map, Set, Promise, AbortController,
    matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: store, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, screen: {}, innerWidth: 390, innerHeight: 844,
    fetch: async (p, o = {}) => {
      const body = typeof o.body === 'string' ? JSON.parse(o.body) : o.body;
      calls.push([o.method || 'GET', p, body]);
      const a = await serve(o.method || 'GET', p, body);
      if (a === 'offline') throw new TypeError('Failed to fetch');
      if (a.raw) return a.raw;
      const text = JSON.stringify(a.body === undefined ? null : a.body);
      return { ok: !(a.status >= 400), status: a.status || 200, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
    } }, over.w || {});
  w.window = w; w.self = w;
  vm.createContext(w);
  for (const f of ['i18n.js', 'core.js', ...files]) { vm.runInContext(read('web/js/' + f), w, { filename: f }); w.V.route = w.V.route || (() => {}); }
  const V = w.V, S = V.S;
  V.toasts = []; V.toast = (m, o) => { V.toasts.push((o && o.error ? '!' : '') + m); }; V.reportError = null;
  V.router = { refresh() {}, go() {}, render() {} }; V.updateUnread = () => {};
  return { w, V, S, calls, ls };
}
const data = (over) => ({ prefs: {}, progress: {}, history: [], list: [], favs: [], hidden: [], ratings: {}, bookmarks: [], reminders: [], searches: [], ...over });

// ---------------------------------------------------------------- the installed app
/** The service worker, with its caches and the network it's given. */
function worker(net, had = {}, version = 'v2') {
  const on = {}, stores = new Map(Object.entries(had).map(([n, o]) => [n, new Map(Object.entries(o))]));
  const box = (n) => { const m = stores.get(n) || stores.set(n, new Map()).get(n); return { put: async (u, r) => { m.set(u, r); }, match: async (u) => m.get(u) }; };
  const w = { URL, Promise, Date, Response: { error: () => ({ err: true }) }, location: { origin: 'https://x' }, clearTimeout, setTimeout: (f, ms) => setTimeout(f, ms / 100),
    caches: { open: async (n) => box(n), match: async (u) => { for (const m of stores.values()) if (m.has(u)) return m.get(u); }, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) },
    fetch: (u) => net(typeof u === 'string' ? u : u.url.replace('https://x', '')) };
  w.self = { addEventListener: (n, f) => { on[n] = f; }, skipWaiting() {}, clients: { claim() {} } };
  vm.createContext(w); vm.runInContext(read('web/sw.js').replace('__VERSION__', version), w);
  const life = async (n) => { let p; on[n]({ waitUntil: (x) => { p = x; } }); await p; };
  const get = (p, mode = 'no-cors') => { let r; on.fetch({ request: { url: 'https://x' + p, method: 'GET', mode }, respondWith: (x) => { r = x; }, waitUntil() {} }); return r; };
  return { stores, life, get };
}
const reply = (from, url) => ({ ok: true, status: 200, redirected: false, from, url: url ? 'https://x' + url : '', headers: { get: () => 'app' }, text: async () => '', clone() { return this; } });
const within = (p) => Promise.race([p, tick(200).then(() => ({ from: 'waits' }))]);

test('just updated on a slow line: the new page never gets the old script, which took itself for the new app', async () => {
  // The page took more than 6 s once (its saved copy opened), then the server answers again: the new page, and its script on the way.
  let page; const net = async (u) => (u === '/' ? page : new Promise(() => {}));
  page = new Promise(() => {});
  const w = worker(net, { 'app-v2': { '/': reply('saved'), '/app.js': reply('old', '/app.js?v=v2'), '/early.js': reply('saved', '/early.js') } });
  assert.strictEqual((await within(w.get('/', 'navigate'))).from, 'saved');
  assert.strictEqual((await within(w.get('/app.js?v=v2'))).from, 'old', 'the saved page has its own script');
  page = reply('new');
  assert.strictEqual((await within(w.get('/', 'navigate'))).from, 'new');
  assert.strictEqual((await within(w.get('/app.js?v=v3'))).from, 'waits');
  assert.strictEqual((await within(w.get('/early.js?v=v3'))).from, 'saved', 'one saved without a version is any version’s');
  // The new service worker is just being installed: its cache has the new one.
  w.stores.set('app-v3', new Map([['/app.js', reply('new', '/app.js?v=v3')]]));
  assert.strictEqual((await within(w.get('/app.js?v=v3'))).from, 'new');
  // No connection at all: the right one if there is one, and any rather than none.
  const w2 = worker(async () => { throw new TypeError('x'); }, { 'app-v2': { '/app.js': reply('old', '/app.js?v=v2') }, 'app-v3': { '/app.js': reply('new', '/app.js?v=v3') } });
  assert.strictEqual((await within(w2.get('/app.js?v=v3'))).from, 'new');
  assert.strictEqual((await within(w2.get('/app.js?v=v4'))).from, 'old');
});

test('a page that came back as the old app is loaded again later, by itself, not only offered once; and not for ever', async () => {
  const waits = [], kept = { appFor: 'new' };
  const open = async (busy) => {
    const { V, w } = page(['realtime.js'], () => ({ body: {} }), { ms: (ms) => { if (ms >= 60000 && ms < 1e8) { waits.push(ms / 60000); return 2; } return ms === 2000 ? 5 : ms; } });
    w.document.querySelector = (q) => (/^script/.test(q) ? { getAttribute: () => '/app.js?v=old' } : null);
    V.$ = w.document.querySelector; V.$$ = () => []; V.watch = { it: busy ? {} : null };
    V.ls.session = (k, v) => (v === undefined ? kept[k] : (kept[k] = v));
    V.newAppThere = () => Promise.resolve(true);
    V.checkApp('new'); V.checkApp('new');
    if (busy) setTimeout(() => { V.watch.it = null; }, 15);
    await tick(60);
    return w.reloads || 0;
  };
  assert.strictEqual(await open(), 1);
  assert.deepStrictEqual(waits, [2], 'once for each page, however often the server says it');
  assert.strictEqual(await open(true), 1, 'after the film');
  assert.ok(waits.length > 2 && waits[1] === 5 && waits[2] === 1);
  for (let i = 0; i < 4; i++) assert.strictEqual(await open(), 1);
  assert.strictEqual(await open(), 0, 'given up on after six');
});

// ---------------------------------------------------------------- casting
/** A pretend Chromecast: what's asked of it, in order. */
function caster({ session = null, fail = false } = {}) {
  const log = [], evs = [];
  const rp = { isConnected: false, isMediaLoaded: false, currentTime: 0, volumeLevel: 1 };
  const sess = { loadMedia: async () => { log.push('load'); if (fail) throw { code: 'x' }; rp.isConnected = rp.isMediaLoaded = true; } };
  let cur = session && sess;
  const ctx = { getCurrentSession: () => cur, requestSession: async () => { log.push('ask'); cur = sess; }, endCurrentSession() { log.push('end'); cur = null; } };
  const cast = { framework: { CastContext: { getInstance: () => ctx }, RemotePlayer: function () { return rp; }, RemotePlayerEventType: { ANY_CHANGE: 'any' },
    RemotePlayerController: function () { return { addEventListener: (n, f) => evs.push(f), playOrPause: () => log.push('playpause'), seek: () => log.push('seek ' + rp.currentTime), setVolumeLevel: () => log.push('vol ' + rp.volumeLevel), muteOrUnmute() {} }; } } };
  const media = { MediaInfo: function () {}, GenericMediaMetadata: function () {}, StreamType: {}, LoadRequest: function () {}, DEFAULT_MEDIA_RECEIVER_APP_ID: '' };
  const { V, w } = page(['watch.js'], () => ({ body: { url: '/c/x', kind: 'hls' } }), { w: { cast, chrome: { cast: { media } } }, ms: (ms) => (ms === 500 || ms === 800 ? 5 : ms) });
  w.cast = cast;
  V.drawRemoteBar = () => {}; V.toast = () => {}; V.skipIcon = () => ''; V.skipLen = () => 10; V.device = {};
  const player = (it, o) => { V.watch.it = it; V.player = Object.assign({ it, vod: it.t !== 'live', token: 1, alt: 0, started: true, base: 0, position: 100, attempt: { via: 'relay' }, video: { pause() { log.push('pause'); } }, _teardownMedia() { log.push('letgo'); }, _msg(m) { this.said = m; }, load(i, x) { this.token++; log.push('again ' + x.alt); } }, o); return V.player; };
  return { V, w, log, rp, evs, player };
}

test('casting a channel lets the one here go first (an account of one connection), and brings it back when that fails', async () => {
  const c = caster(), p = c.player({ k: 'c', t: 'live', n: 'C' });
  c.V.chromecast(); await tick(40);
  assert.deepStrictEqual(c.log, ['ask', 'letgo', 'load']);
  assert.strictEqual(p.started, false);
  p.said.actions[0].fn(); await tick(30); // "Play here instead"
  assert.deepStrictEqual(c.log.slice(3), ['end', 'again 0']);
  const f = caster({ fail: true }); f.player({ k: 'c', t: 'live', n: 'C' });
  f.V.chromecast(); await tick(40);
  assert.deepStrictEqual(f.log, ['ask', 'letgo', 'load', 'again 0']);
  // Converted for this device in a way a Chromecast plays: the one stream for both, so it stays.
  const s = caster(); s.player({ k: 'c', t: 'live', n: 'C' }, { sessionId: 's', sessionInfo: { mode: 'transcode' } });
  s.V.chromecast(); await tick(40);
  assert.deepStrictEqual(s.log, ['ask', 'load', 'pause']);
});

test('a second film cast while one is casting goes to the same Chromecast, without Chrome’s own window', async () => {
  const c = caster({ session: true }); c.player({ k: 'f', t: 'movie', n: 'F' });
  c.V.chromecast(); await tick(40);
  assert.deepStrictEqual(c.log, ['load', 'pause']);
});

test('what a Chromecast plays is paused, moved, made louder and stopped from here; the bar isn’t drawn again every second', async () => {
  const c = caster(); c.player({ k: 'f', t: 'movie', n: 'F' });
  let draws = 0; c.V.drawRemoteBar = () => { draws++; };
  c.V.chromecast(); await tick(40);
  Object.assign(c.rp, { canSeek: true, canPause: true, canControlVolume: true, duration: 105, currentTime: 98 });
  c.evs[0](); const d = draws;
  c.rp.currentTime = 99; c.evs[0](); c.rp.currentTime = 100; c.evs[0]();
  assert.strictEqual(draws, d);
  const bar = node(), vol = bar.q['[data-cast=vol]'] = node(); c.V.$ = (q, el) => (el === bar ? bar.querySelector(q) : null);
  assert.ok(c.V.castBar(bar)); assert.match(bar.innerHTML, /data-cast="play"/);
  const press = (a) => bar.onclick({ target: { closest: () => ({ getAttribute: () => a }) } });
  c.log.length = 0; press('play'); press('fwd'); press('back'); vol.value = '40'; vol.oninput(); press('stop');
  assert.deepStrictEqual(c.log, ['playpause', 'seek 105', 'seek 95', 'vol 0.4', 'end']);
  c.rp.isConnected = false;
  assert.strictEqual(c.V.castBar(bar), '', 'over: no bar');
});

// ---------------------------------------------------------------- the rest
test('a line that brings next to nothing is measured once, not at every stop', async () => {
  const src = read('web/js/player.js'), i = src.indexOf('PP._lineSpeed = '), code = src.slice(i, src.indexOf('\n};', i) + 3);
  let asked = 0;
  const w = { PP: {}, Promise, Date: { now: () => Date.now() * 100 }, AbortController, setTimeout: (f, ms) => setTimeout(f, ms / 100), clearTimeout, V: { api: async () => { asked++; let n = 0; return { ok: true, body: { getReader: () => ({ read: () => (n++ < 2 ? Promise.resolve({ value: { length: 9000 } }) : new Promise(() => {})) }) } }; } } };
  w.window = w; w.fetch = () => {}; vm.runInNewContext(code, w);
  const p = Object.create(w.PP), v = await p._lineSpeed();
  assert.ok(v > 5000 && v < 60000, String(v)); // (9 KB in the two seconds: 36 kbit/s)
  await p._lineSpeed(); assert.strictEqual(asked, 1);
});

test('Continue watching looks past what’s been seen in order, without drawing the shuffle’s lots', () => {
  const { V, S } = page(['store.js'], () => ({ body: {} }));
  const eps = [1, 2, 3, 4].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's', s: 1, e }));
  S.data = data({ progress: { e1: { at: 9, w: true }, e2: { at: 2, w: true }, e3: { at: 1, w: true } } });
  S.epsByShow = new Map([['s', eps]]); V.entry = (k) => eps.filter((e) => e.k === k)[0] || null; V.showOf = () => null; V.inList = () => false;
  let lots = 0; V.nextEpisode = ((f) => (ep) => { lots++; return f(ep); })(V.nextEpisode); // (as playprefs.js does)
  assert.strictEqual(V.continueWatching().map((x) => x.it.k).join(), 'e4');
  assert.strictEqual(lots, 1);
});

test('a new video element for each channel (the volume boosted) doesn’t leave the last ones’ listeners behind', () => {
  const src = read('web/js/player.js'), i = src.indexOf('PP._watchCueSize = '), code = src.slice(i, src.indexOf('\n};', i) + 3);
  let onWindow = 0, onClass = 0, sizes = 0, placed = 0;
  const w = { PP: {}, V: { pref: () => null }, addEventListener: () => { onWindow++; }, MutationObserver: function () { return { observe() { onClass++; } }; }, ResizeObserver: function () { return { observe() { sizes++; }, disconnect() { sizes--; } }; } };
  w.window = w; vm.runInNewContext(code, w);
  const p = Object.assign(Object.create(w.PP), { el: node(), _cuePx: () => 20, _cueAt: 20, _placeCues() { placed++; } });
  let v; for (let n = 0; n < 5; n++) { v = p.video = Object.assign(node('video'), { textTracks: [] }); p._watchCueSize(); p._watchCueSize(); }
  assert.deepStrictEqual([onWindow, onClass, sizes], [1, 1, 1]);
  v.fire('loadedmetadata'); assert.strictEqual(placed, 1);
});

test('waiting for the server on a line that swallows everything: a question without an answer is taken back (six of them, and nothing more got out)', async () => {
  const src = read('web/js/player.js'), i = src.indexOf('PP._there = '), code = src.slice(i, src.indexOf('\n};', i) + 3);
  let open = 0;
  const w = { PP: {}, Promise, Date, AbortController, setTimeout: (f, ms) => setTimeout(f, ms / 1000), clearTimeout, fetch: (u, o) => new Promise((ok, no) => { open++; if (o.signal) o.signal.addEventListener('abort', () => { open--; no(new Error('aborted')); }); }) };
  w.window = w; vm.runInNewContext(code, w);
  for (let n = 0; n < 8; n++) assert.strictEqual(await w.PP._there(), false);
  await tick(5); assert.strictEqual(open, 0);
  const m = read('web/js/main.js'), j = m.indexOf('V.offlineMode = '), asks = [], doc = { body: node(), querySelector: () => node() }, idle = [];
  const w2 = { Promise, Date, Math, AbortController, document: doc, location: { reload() { asks.push('back'); } }, navigator: { onLine: true }, addEventListener() {}, clearTimeout, setTimeout: (f, ms) => setTimeout(f, ms / 1000), S: {},
    fetch: (u, o) => { asks.push(u); return asks.length > 1 ? Promise.resolve({ ok: true }) : new Promise((ok, no) => o.signal.addEventListener('abort', () => no(new Error('aborted')))); } };
  w2.window = w2; w2.V = { ls: { get: (k, d) => d }, t: (x) => x, $: () => node(), index() {}, toast() {}, router: { render() {} }, downloads: { load: () => Promise.resolve() } };
  vm.runInNewContext(m.slice(j, m.indexOf('\n};', j) + 3), w2); w2.V.offlineMode();
  await tick(80); assert.deepStrictEqual(asks, ['/api/boot', '/api/boot', 'back']);
});
