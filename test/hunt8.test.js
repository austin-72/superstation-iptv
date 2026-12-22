'use strict';
// 3.0.9: found by using the whole app in a browser while the server restarted, the connection dropped or a proxy answered
// in its place. The page's own files run here in a small stand-in for a browser.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** An element that takes whatever is asked of it. */
function node(tag = 'div') {
  const L = {};
  const n = {
    tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [], hidden: false, value: '', innerHTML: '', textContent: '', className: '', scrollHeight: 0, isConnected: true,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, append() {}, appendChild(c) { n.children.push(c); return c; }, remove() {}, focus() {}, contains: () => true, closest: () => null, insertBefore() {},
    querySelector: (q) => (n.q[q] = n.q[q] || node()), querySelectorAll: () => [], q: {}, cloneNode: () => node(), play: async () => {}, load() {}, paused: false, currentTime: 0, muted: true,
    addEventListener(t, f) { (L[t] = L[t] || []).push(f); }, removeEventListener() {}, fire(t, e) { (L[t] || []).forEach((f) => f(e || {})); },
  };
  return n;
}
/** The app's files with a server that answers what `serve(method, path, body)` returns: { status, body } or 'offline'. */
function page(files, serve) {
  const calls = [], es = [];
  const doc = Object.assign(node(), { body: node('body'), documentElement: node('html'), createElement: node, cookie: '', readyState: 'complete', hidden: false, activeElement: null });
  const w = { console: { log() {}, warn() {}, error() {} }, document: doc, navigator: { userAgent: 'Test', onLine: true, maxTouchPoints: 0 }, location: { hash: '#/home', protocol: 'http:', host: 'x', origin: 'http://x', replace() {}, reload() {} }, history: { replaceState() {} },
    setTimeout: (f, ms) => { const t = setTimeout(f, ms === 1500 ? 10 : ms); if (t.unref && ms > 1500) t.unref(); return t; }, clearTimeout, setInterval: () => 0, clearInterval() {}, addEventListener() {}, Blob, ArrayBuffer, URL, URLSearchParams, Map, Set, Promise, JSON, Math, Date, Intl, innerWidth: 1280, innerHeight: 800, scrollY: 0,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (p, o = {}) => {
      const body = typeof o.body === 'string' ? JSON.parse(o.body) : o.body;
      calls.push([o.method || 'GET', p, body]);
      const a = await serve(o.method || 'GET', p, body);
      if (a === 'offline') throw new TypeError('Failed to fetch');
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body === undefined ? null : a.body);
      return { ok: !(a.status >= 400), status: a.status || 200, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
    },
    EventSource: function () { this.readyState = 1; this.h = {}; this.addEventListener = (n, f) => { this.h[n] = f; }; this.close = () => {}; es.push(this); } };
  w.window = w; w.self = w;
  vm.createContext(w);
  for (const f of ['i18n.js', 'core.js', ...files]) vm.runInContext(read('web/js/' + f), w, { filename: f });
  const V = w.V, S = V.S;
  V.toasts = []; V.toast = (m, o) => { V.toasts.push((o && o.error ? '!' : '') + m); }; V.reportError = null;
  V.updateUnread = () => {}; V.router = { refresh() {}, go() {}, render() {} }; V.routes = {}; V.epg = { clear() {}, nowNext: () => ({}) };
  return { w, V, S, calls, es, hello: () => es[es.length - 1].h.hello({ data: '{"conn":"c' + es.length + Math.random() + '"}' }) };
}
const data = (over) => ({ prefs: {}, progress: {}, history: [], list: [], favs: [], hidden: [], ratings: {}, bookmarks: [], reminders: [], searches: [], ...over });
const PAGE = '<!DOCTYPE html><title>Bad gateway</title>';

test('after a break in the live connection, what was missed is asked for — and nothing extra on the first one', async () => {
  let me = { profile: { id: 'p1' }, data: data(), settings: { a: 1 }, unread: 0, catalogVersion: 'v1' };
  const { V, S, calls, es, hello } = page(['store.js', 'realtime.js'], (m, p) => (p === '/api/me' ? { body: me } : { body: {} }));
  S.profile = { id: 'p1' }; S.data = data({ progress: { film: { p: 900, at: 2000 } } }); S.settings = { a: 1 }; S.catalogVersion = 'v1';
  S.heardCatalog = 'v1';
  const again = async () => { es[es.length - 1].onerror(); hello(); await tick(360); };
  const got = []; for (const n of ['settings', 'catalog-stale', 'caught-up']) V.on(n, () => got.push(n));
  V.unsentProgress = () => ({ film: { p: 900, at: 2000 } });
  V.rt.connect(); hello(); await tick(20);
  assert.strictEqual(calls.filter((c) => c[1] === '/api/me').length, 0, 'the first connection: all of that has just been fetched');
  await again();
  assert.deepStrictEqual(got, ['caught-up'], 'nothing changed: only the pages open look again');
  me = { profile: { id: 'p1' }, data: data({ list: ['x'], progress: { film: { p: 100, at: 1000 } } }), settings: { a: 2 }, unread: 3, catalogVersion: 'v2' };
  got.length = 0; await again();
  assert.deepStrictEqual([S.data.list, S.unread, got], [['x'], 3, ['settings', 'caught-up', 'catalog-stale']]);
  assert.strictEqual(S.data.progress.film.p, 900, 'a position the server doesn’t have yet stays');
});

test('a rating or a My List change that couldn’t be saved is put back, and nothing says it was done', async () => {
  let up = false;
  const { V, S } = page(['store.js'], () => (up ? { body: {} } : { status: 502, body: PAGE }));
  S.data = data({ ratings: { b: -1 } });
  await V.rate('a', 1); await V.rate('b', 1);
  assert.deepStrictEqual({ ...S.data.ratings }, { b: -1 });
  up = true; await V.rate('a', 1);
  assert.strictEqual(S.data.ratings.a, 1);
  // (Every place that says "Removed from My List" after V.toggle looks whether anything changed.)
  for (const f of ['title.js', 'home.js', 'ui.js']) for (const m of read('web/js/' + f).matchAll(/V\.toggle\('list'[^\n]*?V\.toast\(/g)) assert.match(m[0], /if \(on (!==|===) \w+\)/, f);
});

test('leaving a profile while the server can’t be reached still shows “Who’s watching?”', async () => {
  const { V, S } = page(['store.js', 'realtime.js', 'profiles.js'], () => 'offline');
  S.profile = { id: 'p1' }; S.data = data(); S.boot = { profiles: [{ id: 'p1' }] }; V.applyTheme = () => {}; V.epg = { clear() {} };
  let shown = 0; V.showProfiles = () => { shown++; };
  V.leaveProfile(); await tick(60);
  assert.strictEqual(shown, 1); assert.strictEqual(S.boot.profiles.length, 1);
});

test('a new profile isn’t asked for twice when only the list of profiles couldn’t be read (its name was then “taken”)', async () => {
  let boot = false;
  const { V, S, calls, w } = page(['profiles.js'], (m, p) => (m === 'POST' ? { body: { id: 'new' } } : boot ? { body: { profiles: [] } } : 'offline'));
  S.boot = { profiles: [] }; w.AVATARS = { count: 5 }; V.avatar = () => ''; V.showProfiles = () => {};
  const host = node(); V.profileForm(host, {});
  const f = host.q.form;
  f.onsubmit({ preventDefault() {} }); await tick(30);
  assert.match(f.q['.err'].textContent, /reach/);
  boot = true; f.onsubmit({ preventDefault() {} }); await tick(30);
  assert.strictEqual(calls.filter((c) => c[0] === 'POST').length, 1);
});

test('uploads: a proxy’s error page isn’t read as the app’s answer', () => {
  const s = read('web/js/admin.js');
  assert.ok(!/[^.\w]fetch\('\/api\/admin\//.test(s), 'uploads go through V.api, which knows what 413, 502 and 524 pages mean');
});

/** social.js with its messages page's route taken out, and the player it talks to. */
function social(serve) {
  const x = page([], serve);
  let r; x.V.route = (n, f) => { if (n === 'messages') r = f; };
  x.V.areaOff = () => false;
  const src = read('web/js/social.js');
  const { V, S, w } = x;
  Object.assign(V, { loadSharedLists: async () => ({ conversations: [], profiles: [], presence: [] }), avatar: () => '', fmtClock: () => '', updateUnread() {}, closeSide() { V.watch.side = ''; }, openSide() {}, entry: (k) => ({ k, t: 'movie', n: k }), entryOf: async (k) => V.entry(k) });
  V.watch = { it: { k: 'film', n: 'Film', t: 'movie' }, side: 'party' };
  V.player = { started: true, vod: true, position: 50, host: node(), seek(t) { this.position = t; }, _seekFrom() { return this.position; }, osd() {}, video: { paused: false, playbackRate: 1, play: async () => {}, pause() { this.paused = true; } } };
  V.play = () => {};
  S.profile = { id: 'me' }; S.settings = {};
  vm.runInContext(src, w, { filename: 'social.js' });
  return { ...x, r };
}

test('a message that couldn’t be sent goes back in the box; one missed during a break appears', async () => {
  let list = [{ id: 'a', from: 'you', to: 'all', text: 'one', at: 1, reacts: {} }], down = true;
  const { V, r } = social((m, p) => (m === 'POST' && p === '/api/messages' && down ? { status: 502, body: PAGE } : p === '/api/messages/all' ? { body: list } : { body: {} }));
  const view = node();
  r(view, { args: ['all'] }); await tick(30);
  const thread = view.q['.thread'], ta = thread.q.textarea, box = thread.q['.msgs'];
  assert.match(box.innerHTML, /one/);
  ta.value = 'a long message'; thread.q.form.onsubmit({ preventDefault() {} });
  assert.strictEqual(ta.value, ''); await tick(30);
  assert.strictEqual(ta.value, 'a long message');
  list = [...list, { id: 'b', from: 'you', to: 'all', text: 'two', at: 2, reacts: {} }];
  V.emit('caught-up'); await tick(30);
  assert.match(box.innerHTML, /two/);
});

test('a watch party: missed while away, it’s caught up with; gone with a restart, it ends — once', async () => {
  let party = { id: 'P', host: 'you', k: 'film', n: 'Film', t: 'movie', members: ['me', 'you'], state: { playing: true, pos: 50, rate: 1, at: Date.now(), by: 'you' }, chat: [], share: false, now: Date.now() };
  const { V, calls } = social((m, p) => (party ? { body: party } : { status: 404, body: { error: 'That watch party has ended.' } }));
  V.party.join('P'); await tick(20);
  party = { ...party, state: { playing: false, pos: 80, rate: 1, at: Date.now(), by: 'you' } };
  V.emit('caught-up'); await tick(20);
  assert.deepStrictEqual([V.player.video.paused, V.player.position], [true, 80]);
  await tick(350); party = null; V.toasts.length = 0;
  V.party.onUserAction(); await tick(20); V.party.onUserAction(); await tick(20);
  assert.strictEqual(V.party.current, null);
  assert.deepStrictEqual(V.toasts, ['That watch party has ended.']);
  assert.ok(!calls.some((c) => /leave/.test(c[1])));
});

test('a reminder that couldn’t be saved isn’t left standing', async () => {
  const { V, S, w } = page(['store.js'], () => ({ status: 502, body: PAGE }));
  V.route = () => {}; vm.runInContext(read('web/js/browse.js'), w, { filename: 'browse.js' });
  S.data = data(); const c = { k: 'c1', t: 'live' }, p = { s: Date.now() + 3600e3, e: Date.now() + 7200e3, t: 'Show' };
  V.toggleReminder(c, p); assert.strictEqual(S.data.reminders.length, 1);
  await tick(30); assert.strictEqual(S.data.reminders.length, 0);
  S.data.reminders = [{ k: 'c1', s: p.s, e: p.e, t: 'Show' }];
  V.toggleReminder(c, p); await tick(30); assert.strictEqual(S.data.reminders.length, 1);
});

test('“For you” opened straight (a reload, a link) has its rows', () => {
  const { V, S, w } = page(['store.js'], () => ({ body: {} }));
  const R = {}; V.route = (n, f) => { R[n] = f; }; V.pageHead = () => ''; V.empty = (t) => t; V.row = (o) => node(o.id);
  vm.runInContext(read('web/js/home.js'), w, { filename: 'home.js' });
  S.profile = { id: 'p', name: 'A' }; S.data = data({ hidden: ['f2'] }); S.byKey = new Map(['f1', 'f2', 'f3'].map((k) => [k, { k, t: 'movie' }]));
  S.recs = { top: ['f1', 'gone'], rows: [{ id: 'because:f1', title: 'Because you watched One', keys: ['f3'] }, { id: 'genre:drama', title: 'x', keys: ['f2'] }] };
  const view = node(); R.foryou(view, {});
  assert.deepStrictEqual(view.q['.rows'].children.map((x) => x.tagName), ['TOP', 'BECAUSE:F1']);
});

test('multiview: a tile whose provider ends the stream, or goes quiet, starts again', async () => {
  const timers = [], made = [];
  const { V, S, w } = page(['store.js'], (m, p) => ({ body: p === '/api/play/reach' ? { kind: 'ts' } : { sources: [] } }));
  let r; V.route = (n, f) => { r = f; }; V.areaOff = () => false; V.signMedia = () => false; V.Player = function () {}; V.Player.prototype._directRoutes = () => [{ kind: 'ts', url: 'http://p/1.ts' }];
  w.setInterval = (f, ms) => { timers.push([ms, f]); return timers.length; };
  const waits = []; const st = w.setTimeout; w.setTimeout = (f, ms) => (ms === 2500 || ms === 5000 ? (waits.push(f), 0) : st(f, ms));
  w.mpegts = { getFeatureList: () => ({ mseLivePlayback: true }), Events: { ERROR: 'error', LOADING_COMPLETE: 'end' }, createPlayer: () => { const p = { h: {}, on(n, f) { p.h[n] = f; }, attachMediaElement(v) { p.v = v; }, load() {}, destroy() {} }; made.push(p); return p; } };
  S.conn = 'c'; S.settings = {}; S.byKey = new Map([['a', { k: 'a', t: 'live', n: 'A', u: 'http://p/1.ts' }], ['b', { k: 'b', t: 'live', n: 'B', u: 'http://p/2.ts' }]]); S.live = []; S.data = data();
  V.signMedia = () => false; V.ls.get = () => ({ keys: ['a', 'b'], focus: 0 });
  vm.runInContext(read('web/js/multiview.js'), w, { filename: 'multiview.js' });
  r(node(), { q: { get: () => null } }); await tick(60);
  assert.strictEqual(made.length, 2);
  made.forEach((p) => p.v.fire('playing')); await tick(10);
  made[0].h.end && made[0].h.end();
  waits.splice(0).forEach((f) => f()); await tick(40);
  assert.strictEqual(made.length, 3, 'the one that ended is started again');
  made[2].v.fire('playing'); await tick(10);
  const look = (timers.find((t) => t[0] === 2000) || [0, () => {}])[1], now = Date.now;
  try {
    look(); w.Date = class extends Date { static now() { return now() + 25000; } };
    made[2].v.currentTime = 9; look();
  } finally { w.Date = Date; }
  waits.splice(0).forEach((f) => f()); await tick(40);
  assert.strictEqual(made.length, 4, 'the one standing still is started again, the one moving isn’t');
  V.pageCleanup(); // (its 12 seconds to start would run out after the test, and go on to the relay)
});

test('listings that couldn’t be had just now are marked so, not taken for "no listings"', async () => {
  let up = false;
  const { V, S, w } = page(['store.js'], () => (up ? { body: { c1: [{ s: 1000, e: 2000, t: 'Show' }] } } : { status: 502, body: PAGE }));
  vm.runInContext(read('web/js/epg.js'), w, { filename: 'epg.js' });
  S.byKey = new Map([['c1', { k: 'c1', t: 'live', E: 1 }]]); S.settings = {};
  const a = await V.epg.range(['c1'], 0, 5000);
  assert.strictEqual(a.failed, true); assert.deepStrictEqual(Object.keys(a), ['c1']);
  up = true; const b = await V.epg.range(['c1'], 0, 5000);
  assert.strictEqual(b.failed, undefined); assert.strictEqual(b.c1.length, 1);
  // (The guide and a channel's page both look at it.)
  for (const f of ['guide.js', 'browse.js']) assert.match(read('web/js/' + f), /res\.failed/);
});

test('the saved copy of the app stands in for a proxy’s error page, not for our own "back in a moment"', async () => {
  const on = {}; let status = 200;
  const R = (s, from) => ({ status: s, ok: s < 400, redirected: false, from, clone() { return this; }, headers: { get: () => 'app' } });
  const saved = { '/': R(200, 'saved'), '/app.js': R(200, 'saved') };
  const w = { URL, Promise, Response: { error: () => null }, location: { origin: 'http://x' }, self: { addEventListener: (n, f) => { on[n] = f; } }, caches: { open: async () => ({ put() {} }), match: async (k) => saved[k] }, fetch: async () => R(status, 'net'), setTimeout, clearTimeout };
  vm.createContext(w); vm.runInContext(read('web/sw.js'), w);
  const get = async (p, mode, s) => { status = s; let r; on.fetch({ request: { url: 'http://x' + p, method: 'GET', mode }, respondWith: (x) => { r = x; } }); return (await r).from; };
  assert.deepStrictEqual([await get('/', 'navigate', 200), await get('/', 'navigate', 502), await get('/', 'navigate', 503), await get('/', 'navigate', 403), await get('/app.js?v=1', 'cors', 502), await get('/app.js?v=1', 'cors', 503), await get('/app.js?v=1', 'cors', 404)],
    ['net', 'saved', 'net', 'net', 'saved', 'saved', 'net']);
});

test('a setting changed while the server was away is kept and sent once it’s back; one it refuses isn’t', async () => {
  let a = 'offline';
  const { V, S, w, calls } = page(['store.js'], () => (a));
  const st = w.setTimeout; w.setTimeout = (f, ms) => st(f, ms === 600 ? 5 : ms === 30000 ? 700 : ms);
  S.data = data(); S.profile = { id: 'p' };
  V.setPref('theme', 'x'); await tick(650);
  assert.deepStrictEqual({ ...V.unsentPrefs() }, { theme: 'x' });
  a = { body: {} }; await tick(400);
  assert.deepStrictEqual(calls.map((c) => c[2]), [{ theme: 'x' }, { theme: 'x' }]);
  assert.deepStrictEqual({ ...V.unsentPrefs() }, {});
  a = { status: 400, body: { error: 'No.' } }; V.setPref('theme', 'y'); await V.flushPrefs();
  assert.deepStrictEqual([{ ...V.unsentPrefs() }, V.toasts.length], [{}, 2]);
  a = 'offline'; V.setPref('theme', 'z'); await V.flushPrefs();
  assert.deepStrictEqual({ ...V.unsentPrefs() }, {}, 'left for the next profile: no');
});

test('a phone’s own notifications go through the service worker (a page can’t make them on Android)', async () => {
  const { V, w } = page(['store.js', 'realtime.js'], () => ({ body: {} }));
  const got = [];
  w.document.hidden = true; w.Notification = function () { throw new TypeError('Illegal constructor'); }; w.Notification.permission = 'granted';
  w.navigator.serviceWorker = { controller: {}, ready: Promise.resolve({ showNotification: async (t, o) => got.push([t, o.data.url]) }) };
  V.systemNote('Match is starting', {}, '#/channel/c1'); await tick(5);
  assert.deepStrictEqual(got, [['Match is starting', 'http://x/#/channel/c1']]);
  for (const f of ['browse.js', 'social.js']) assert.ok(!/new Notification\(/.test(read('web/js/' + f)), f);
});

test('an account whose films come back as an empty list for once keeps them; still empty hours later, it’s believed', async () => {
  const http = require('http'), os = require('os'), { Lists } = require('../lib/lists');
  let films = 30, series = 3;
  const srv = http.createServer((q, r) => {
    const a = new URL(q.url, 'http://x').searchParams.get('action');
    r.end(JSON.stringify(!a ? { user_info: { auth: 1, status: 'Active' }, server_info: {} } : a === 'get_live_streams' ? [{ stream_id: 1, name: 'News' }] : a === 'get_vod_streams' ? Array.from({ length: films }, (_, i) => ({ stream_id: i + 1, name: 'Film ' + i, container_extension: 'mp4' })) : a === 'get_series' ? Array.from({ length: series }, (_, i) => ({ series_id: i + 1, name: 'Show ' + i })) : []));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const L = new Lists({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'h8-')), media: {}, getSettings: () => ({}), onChange() {}, onGuides() {} });
  try {
    const { id } = await L.add({ type: 'xtream', name: 'A', server: `http://127.0.0.1:${srv.address().port}`, username: 'u', password: 'p', useGuide: false });
    const count = () => { const n = { live: 0, movie: 0, show: 0 }; for (const i of L.parsed.get(id).items) n[i.type]++; return n; };
    assert.deepStrictEqual(count(), { live: 1, movie: 30, show: 3 });
    films = 0; series = 0; await L.refresh(id);
    assert.deepStrictEqual(count(), { live: 1, movie: 30, show: 0 }, 'a handful can go at once');
    assert.match(L.get(id).status.error, /^The films came back empty/); assert.strictEqual(L.get(id).status.ok, false);
    const since = L.get(id).status.emptySince[3];
    await L.refresh(id); assert.strictEqual(count().movie, 30); assert.strictEqual(L.get(id).status.emptySince[3], since);
    L.get(id).status.emptySince[3] -= 7 * 3600e3; await L.refresh(id);
    assert.deepStrictEqual([count(), L.get(id).status.ok, L.get(id).status.emptySince], [{ live: 1, movie: 0, show: 0 }, true, undefined]);
    films = 25; await L.refresh(id); assert.strictEqual(count().movie, 25);
  } finally { srv.close(); srv.closeAllConnections && srv.closeAllConnections(); if (L.stop) L.stop(); if (L.close) L.close(); }
});

test('a new catalogue doesn’t draw a page again when that takes something away: messages, an admin page, multiview', async () => {
  const { V, S, w } = page(['store.js'], () => ({ body: {} }));
  w.document.readyState = 'loading'; w.document.addEventListener = () => {}; w.document.querySelector = () => null; w.document.querySelectorAll = () => [];
  vm.runInContext(/V\.pageBusy = function[\s\S]*?\n\};/.exec(read('web/js/ui.js'))[0], w);
  const el = node(); V.$ = (q) => (/dialog|popmenu/.test(q) ? null : el); V.$$ = () => [];
  let drawn = 0;
  Object.assign(V, { applyTheme() {}, applyLook() {}, initWatch() {}, renderShell() {}, party: { onUserAction() {} }, player: {}, watch: { it: null }, loadCatalog: async () => ({}), pageOff: () => false, checkReminders() {}, redraw() { if (!V.pageBusy()) drawn++; } });
  V.router.refresh = () => { drawn++; };
  const st = w.setTimeout; w.setTimeout = (f, ms) => st(f, ms === 4000 ? 1 : ms);
  vm.runInContext(read('web/js/main.js'), w, { filename: 'main.js' });
  V.api = () => new Promise(() => {}); V.boot();
  const after = async (pg, d) => { drawn = 0; w.document.body.dataset.page = pg; V.emit('catalog-stale', d || {}); await tick(20); return drawn; };
  assert.deepStrictEqual([await after('home'), await after('movies'), await after('messages'), await after('admin'), await after('multiview')], [1, 1, 0, 0, 0]);
  assert.strictEqual(await after('messages', { now: true }), 1, 'taken out for everyone: drawn again all the same');
});

test('“play on the TV” finds the TV again after the server restarted, instead of playing on the phone', async () => {
  let devs = [{ conn: 'new', deviceId: 'tv1', name: 'TV' }]; const sent = [];
  const { V, S, w } = page(['store.js'], (m, p) => { if (p === '/api/devices') return { body: devs }; sent.push(p.split('/')[3]); return /\/new\//.test(p) ? { body: {} } : { status: 404, body: { error: 'That screen isn’t open.' } }; });
  V.route = () => {}; vm.runInContext(read('web/js/remote.js'), w, { filename: 'remote.js' });
  V.drawRemoteBar = () => {}; let here = 0; V.play = () => { here++; }; S.conn = 'me';
  V.setRemoteTarget({ conn: 'old', name: 'TV', dev: 'tv1' });
  assert.strictEqual(V.playOnTarget({ k: 'f', n: 'Film', t: 'movie' }), true); await tick(30);
  assert.deepStrictEqual([sent, here, V.remote.target.conn], [['old', 'new'], 0, 'new']);
  devs = []; V.setRemoteTarget({ conn: 'old', name: 'TV', dev: 'tv1' });
  V.playOnTarget({ k: 'f', n: 'Film', t: 'movie' }); await tick(30);
  assert.deepStrictEqual([here, V.remote.target], [1, null]);
});

test('the rest of a big catalogue: a server away for longer than half a minute doesn’t leave half of it missing', async () => {
  const { V, S, w } = page(['store.js'], () => ({ body: {} }));
  const st = w.setTimeout; w.setTimeout = (f, ms) => st(f, ms >= 3000 ? 1 : ms);
  let asked = 0; V.fetchCatalogPage = async () => { if (++asked <= 8) throw new Error('HTTP 502'); return { status: 200, items: [{ k: 'b', t: 'movie', n: 'B' }] }; }; V.fetchCatalogPage.done = () => {};
  V.saveCatalogCache = () => {}; V.idle = (f) => { f({ timeRemaining: () => 5 }); }; V.renderShell = () => {}; V.redraw = () => {}; V.$ = () => null;
  S.profile = { id: 'p' }; S.catalogLoad = 1; const first = { items: [{ k: 'a', t: 'movie', n: 'A' }], pages: 2, total: 2, version: 'v' };
  V.index(first.items); V.catalogRest(1, 'p', 'key', 'e', first); await tick(80);
  assert.deepStrictEqual([asked, S.movies.length, S.catalogLoading, V.toasts.length], [9, 2, null, 1]);
  asked = -99; V.fetchCatalogPage = async () => { asked++; return { status: 403, items: [] }; }; V.fetchCatalogPage.done = () => {};
  V.catalogRest(1, 'p', 'key', 'e', { ...first, items: [first.items[0]] }); await tick(60);
  assert.strictEqual(asked, -98, 'the server’s own no: once');
});

test('counts and headings on Movies, Series and On later are in the app’s language', () => {
  const T = fs.readFileSync(path.join(__dirname, '..', 'web/lang/fr.json'), 'utf8');
  for (const k of ['{n} movie', '{n} series', '{category} films', '{category} channels', '{n} film', 'Movies', 'Series', 'or']) assert.ok(T.includes(`"${k}":`), k);
  assert.ok(!/join\(' or '\)/.test(read('web/js/onlater.js')));
  assert.match(read('web/js/browse.js'), /noun = \(type === 'movie' \? V\.t\('Movies'\)/);
});

test('the same through the server itself, where a list is read beside it and comes packed: a refresh works, and keeps the films', { timeout: 240000 }, async () => {
  const net = require('net'), os = require('os'), http = require('http'), { spawn } = require('child_process');
  let films = 30;
  const prov = http.createServer((q, r) => {
    const a = new URL(q.url, 'http://x').searchParams.get('action');
    r.end(JSON.stringify(!a ? { user_info: { auth: 1, status: 'Active' }, server_info: {} } : a === 'get_live_streams' ? [{ stream_id: 1, name: 'News' }] : a === 'get_vod_streams' ? Array.from({ length: films }, (_, i) => ({ stream_id: i + 1, name: 'Film ' + i, container_extension: 'mp4' })) : []));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => prov.once('listening', r));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'h8p-')), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: 'ignore' });
  let cookie = '';
  const req = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    for (let i = 0; i < 200; i++) { try { if ((await req('POST', '/api/login', { password: 'pw-test' })).status === 200) break; } catch {} await tick(100); }
    await req('POST', '/api/profiles', { name: 'Alex', pin: '4821' });
    const l = (await req('POST', '/api/admin/lists', { type: 'xtream', name: 'A', server: `http://127.0.0.1:${prov.address().port}`, username: 'u', password: 'p', useGuide: false })).body;
    assert.deepStrictEqual([l.status.ok, l.status.error, l.status.count], [true, null, 31]);
    const again = async () => (await req('POST', `/api/admin/lists/${l.id}/refresh`, {})).body.status;
    films = 31; const a = await again(); assert.deepStrictEqual([a.ok, a.error, a.count], [true, null, 32]);
    films = 0; const b = await again(); assert.match(b.error, /^The films came back empty/); assert.strictEqual(b.count, 32);
  } finally { app.kill(); prov.close(); prov.closeAllConnections && prov.closeAllConnections(); }
});

test('two tabs, one browser: a tab still showing Alex doesn’t write into Bea’s things after the other switched to her', { timeout: 240000 }, async () => {
  const net = require('net'), os = require('os'), { spawn } = require('child_process');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'h8s-')), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: 'ignore' });
  let cookie = '';
  const req = async (method, p, body, pid) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie, ...(pid ? { 'X-Pid': pid } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    for (let i = 0; i < 200; i++) { try { if ((await req('POST', '/api/login', { password: 'pw-test' })).status === 200) break; } catch {} await tick(100); }
    const alex = (await req('POST', '/api/profiles', { name: 'Alex', pin: '4821' })).body.id, bea = (await req('POST', '/api/profiles', { name: 'Bea' })).body.id;
    assert.strictEqual((await req('GET', '/api/me', undefined, alex)).status, 200);
    assert.strictEqual((await req('POST', `/api/profiles/${bea}/select`, {})).status, 200);
    const t = await req('POST', '/api/toggle', { field: 'list', k: 'x', on: true }, alex);
    assert.deepStrictEqual([t.status, t.body.error], [403, 'Choose a profile first.']);
    await req('POST', '/api/profiles/leave', {}, alex); // (what that tab does then: Bea's stays open)
    const me = await req('GET', '/api/me', undefined, bea);
    assert.deepStrictEqual([me.status, me.body.data.list], [200, []]);
    assert.strictEqual((await req('GET', '/api/me')).status, 200, 'an app from before this says nothing: as it was');
  } finally { app.kill(); }
});

test('a watch party: joining catches up once the film has started; the host’s place every 12 seconds isn’t "pressed play"', async () => {
  const st = { playing: false, pos: 0, rate: 1, at: Date.now(), by: 'you' };
  const party = { id: 'P', host: 'you', k: 'film', n: 'Film', t: 'movie', members: ['me', 'you'], state: st, chat: [], share: false, now: Date.now() };
  const { V, w } = social(() => ({ body: party })), said = [];
  w.setInterval = setInterval; w.clearInterval = clearInterval; V.profileById = () => ({ name: 'Alex' }); V.player.osd = (t) => said.push(t);
  V.player.started = false; V.player.position = 0;
  V.party.join('P'); await tick(20);
  const seek = V.player.seek; V.player.seek = () => {}; // (not started: nothing to move)
  V.emit('party', { party: 'P', kind: 'state', state: { playing: true, pos: 30, rate: 1, at: Date.now(), by: 'you' }, k: 'film' });
  V.player.seek = seek; await tick(320); V.player.started = true; V.emit('player-started', V.player); await tick(30);
  assert.ok(V.player.position >= 30, 'at the host’s place'); assert.deepStrictEqual(said, []);
  await tick(310);
  V.emit('party', { party: 'P', kind: 'state', state: { playing: false, pos: 31, rate: 1, at: Date.now(), by: 'you' }, k: 'film' });
  assert.deepStrictEqual(said, ['Alex paused']);
  V.party.leave();
});

test('a TV (the light catalogue) that opened on an empty one gets the first list as soon as it’s there; a big one still waits', async () => {
  const { V, S, w } = page(['store.js'], () => ({ body: {} }));
  w.document.readyState = 'loading'; w.document.addEventListener = () => {}; const el = node(); V.$ = (q) => (/dialog/.test(q) ? null : el); V.$$ = () => [];
  let loads = 0;
  Object.assign(V, { applyTheme() {}, applyLook() {}, initWatch() {}, renderShell() {}, party: {}, player: {}, watch: { it: null }, loadCatalog: async () => { loads++; }, pageOff: () => false });
  const st = w.setTimeout; w.setTimeout = (f, ms) => st(f, ms === 4000 ? 1 : ms);
  vm.runInContext(read('web/js/main.js'), w, { filename: 'main.js' });
  V.api = () => new Promise(() => {}); V.boot();
  S.catLite = true; S.catLoadedAt = Date.now(); S.items = [];
  V.emit('catalog-stale', {}); await tick(20); assert.strictEqual(loads, 1);
  S.catLoadedAt = Date.now(); S.items = new Array(60000);
  V.emit('catalog-stale', {}); await tick(20); assert.deepStrictEqual([loads, S.catStale], [1, true]);
});

test('a TV: a page drawn again keeps the focus on the same title, in the same row', () => {
  const { V, w } = page([], () => ({ body: {} }));
  w.EventSource = null; const src = read('web/js/ui.js');
  for (const n of ['focusMark', 'focusSig', 'focusBack']) { const m = new RegExp(`V\\.${n} = function[\\s\\S]*?\\n(\\};)|V\\.${n} = function.*?\\n`).exec(src); assert.ok(m, n); vm.runInContext(m[0], w); }
  const card = (k, row) => ({ tagName: 'A', textContent: k, getAttribute: (a) => (a === 'data-k' ? k : null), closest: () => ({ getAttribute: () => row }), focus() { w.document.activeElement = this; } });
  const old = card('f1', 'list'), view = { contains: (x) => x === old };
  w.document.activeElement = old; const mark = V.focusMark(view);
  w.document.activeElement = w.document.body;
  const now = [card('f1', 'top'), card('f2', 'list'), card('f1', 'list')]; V.$$ = () => now;
  V.focusBack(view, mark); assert.strictEqual(w.document.activeElement, now[2]);
  assert.match(read('web/js/tv.js'), /_homeTabAt/);
});

test('a page left open over an update of the server gets the new app: at once when idle, after the film when not, and never over and over', async () => {
  const run = async ({ watching, typed, again, loading } = {}) => {
    const { V, w } = page(['store.js', 'realtime.js'], () => ({ body: {} }));
    let reloads = 0; w.location.reload = () => { reloads++; }; const st = w.setTimeout; w.setTimeout = (f, ms) => st(f, ms === 1500 ? 1 : ms);
    w.document.querySelector = (q) => (/script/.test(q) ? { getAttribute: () => '/app.js?v=old' } : null); V.$ = w.document.querySelector;
    V.$$ = () => (typed ? [{ type: 'text', value: 'half', defaultValue: '' }] : []); V.watch = { it: watching ? {} : null }; V.downloads = { busy: () => !!loading };
    const kept = again ? { appFor: 'new' } : {}; V.ls.session = (k, v) => (v === undefined ? kept[k] : (kept[k] = v));
    V.newAppThere = () => Promise.resolve(true); // (3.0.10: asked first whether it can be had — n310-update)
    V.checkApp('old'); V.checkApp(''); assert.strictEqual(reloads, 0);
    V.checkApp('new'); await tick(15);
    const first = reloads; V.watch.it = null; typed = false; /* (another page: none of the old one's boxes) */ V.emit('route', {}); await tick(5);
    return [first, V.toasts.length, reloads];
  };
  assert.deepStrictEqual(await run(), [1, 0, 1]);
  assert.deepStrictEqual(await run({ watching: true }), [0, 1, 1]);
  assert.deepStrictEqual(await run({ typed: true }), [0, 1, 1]);
  assert.deepStrictEqual(await run({ loading: true }), [0, 1, 0], 'not under a download into the app');
  assert.deepStrictEqual(await run({ again: true }), [0, 1, 0]);
  const { Hub } = require('../lib/social'); let out = '';
  let gone; new Hub().open({ on(n, f) { gone = f; } }, { writeHead() {}, write(x) { out += x; }, on() {} }, { sess: 's', deviceId: 'd', app: 'v9' });
  gone();
  assert.match(out, /"app":"v9"/);
});

test('a download cut half-way says so in the app’s language', () => {
  assert.match(read('web/js/downloads.js'), /e\.name === 'TypeError' \? V\.en\('Can’t reach the server\.'\)/);
  assert.ok(read('web/lang/fr.json').includes('"Can’t reach the server.":'));
});

test('what failed to load while offline is asked for again when the network is back, also when the live connection held', async () => {
  const { V, S, w } = page(['store.js', 'realtime.js'], () => ({ body: {} }));
  const on = {}; const got = []; V.on('net-back', () => got.push(1));
  w.addEventListener = (n, f) => { (on[n] = on[n] || []).push(f); };
  vm.runInContext(read('web/js/realtime.js'), w, { filename: 'realtime.js' });
  S.profile = { id: 'p' }; S.data = data(); V.refreshMe = async () => ({}); w.navigator.onLine = false;
  V.rt.open = () => true; on.offline.forEach((f) => f()); w.navigator.onLine = true; on.online.forEach((f) => f());
  assert.deepStrictEqual(got, [1]);
  assert.match(read('web/js/main.js'), /V\.on\('net-back', loadFailed\)/);
});
