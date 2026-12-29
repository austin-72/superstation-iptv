'use strict';
// 3.0.9: how the app feels with a very big catalogue — pages put back as they were left, and no work done over and over.
// (The scripts run against a stand-in for the browser: only what they touch.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');

/** An element that lets a page do anything to it, and remembers nothing it isn't asked to. */
function anyEl(over = {}) {
  const st = { dataset: {}, style: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, ...over };
  return new Proxy(st, { get: (t, k) => (k in t ? t[k] : typeof k === 'symbol' ? undefined : (t[k] = () => null)), set: (t, k, v) => { t[k] = v; return true; } });
}

// ---------------------------------------------------------------- the router
/** Pages made of one long list (60 rows of 100 px at first, more when asked) and one sideways row. */
function browser({ tv = false } = {}) {
  const on = { hashchange: [], click: [] };
  const world = { scroll: 0, focus: null, view: null, grown: 0 };
  const card = (k, view) => ({ tagName: 'A', getBoundingClientRect: () => ({ left: 100, top: 300, right: 300, bottom: 600, width: 200, height: 300 }), className: 'card', classList: { contains: (c) => c === 'card' }, getAttribute: (a) => (a === 'data-k' ? k : null), closest: (s) => (s === '[data-k]' ? view.cards.find((c) => c.k === k).el : null), focus() { world.focus = this; } });
  const makeView = () => {
    const v = { className: '', rows: 60, sc: { scrollLeft: 0 }, focus() { world.focus = v; }, cards: [] };
    v.parentNode = { replaceChild: (n) => { world.view = n; if (world.focus && world.focus !== n) world.focus = document.body; } };
    v.cloneNode = () => makeView();
    v.contains = (e) => e === v || v.cards.some((c) => c.el === e);
    v.grid = { get children() { return { length: v.rows }; }, get offsetHeight() { return v.rows * 100; }, _upTo(i) { world.grown++; while (v.rows <= i && v.rows < 5000) v.rows = Math.min(5000, v.rows + 60); } };
    v.sec = { dataset: { row: 'new' }, _fill() {} };
    v.cards = ['a', 'b'].map((k) => ({ k })); v.cards.forEach((c) => { c.el = card(c.k, v); });
    return v;
  };
  const height = () => 300 + world.view.rows * 100;
  const document = { body: { dataset: {} }, documentElement: { get scrollHeight() { return height(); } }, get activeElement() { return world.focus; }, addEventListener: (n, f) => { (on[n] = on[n] || []).push(f); }, querySelectorAll: () => [], title: '' };
  world.view = makeView(); world.focus = document.body;
  const location = { hash: '#/home', replace(h) { this.hash = h; } };
  const history = { scrollRestoration: 'auto', back() {} };
  const S = { profile: { id: 'me' }, settings: { brand: { name: 'x' } } };
  const V = { S, tvMode: tv, device: {}, watch: {}, t: (s) => s, esc: String, tm: String, emit() {}, announce() {}, closeMenus() {}, pageOff: () => false, throttle: (f) => f, on() {},
    $: (s, r) => (world.open && s === world.open ? {} : s === '#view' ? world.view : s === '.row-scroll' ? world.view.sc : s === '#shell' ? null : null),
    $$: (s, r) => (s === '[data-list]' ? [r.grid] : s === 'section.row' ? [r.sec] : s === '[data-k]' ? world.view.cards.map((c) => c.el) : /#view input/.test(s) ? world.inputs || [] : []) };
  const window = { innerHeight: 800, get scrollY() { return (world.scroll = Math.min(world.scroll, Math.max(0, height() - 800))); }, scrollTo(x, y) { world.scroll = y; world.scroll = window.scrollY; }, addEventListener: (n, f) => { (on[n] = on[n] || []).push(f); } };
  const timers = [];
  const ctx = vm.createContext({ V, S, window, document, location, history, console, URLSearchParams, setTimeout: (f) => timers.push(f), clearTimeout: (n) => { if (n) timers[n - 1] = () => {}; }, Date });
  vm.runInContext(src('ui.js'), ctx);
  const page = () => {};
  ['home', 'movies', 'title'].forEach((n) => V.route(n, page));
  const change = () => { on.hashchange.forEach((f) => f({})); timers.splice(0).forEach((f) => f()); };
  const tick = () => timers.splice(0).forEach((f) => f());
  return { V, world, window, history, tick,
    link: (h) => { on.click.forEach((f) => { try { f({ target: { closest: (s) => (/href/.test(s) ? {} : null) } }); } catch {} }); location.hash = h; change(); },
    back: (h) => { V.router.fwd = 0; location.hash = h; change(); } };
}

test('Back to a long list lands where it was left, not where its first few rows end', () => {
  const b = browser();
  b.link('#/movies');
  b.world.view.rows = 420; b.window.scrollTo(0, 30000); b.world.view.sc.scrollLeft = 900;
  b.link('#/title/x');
  assert.strictEqual(b.window.scrollY, 0);
  b.back('#/movies');
  assert.strictEqual(b.window.scrollY, 30000);
  assert.strictEqual(b.world.view.sc.scrollLeft, 900, 'and its rows as far along');
  assert.ok(b.world.view.rows < 500, 'drawn about as far as it takes');
  assert.ok(b.world.grown <= 3, 'in one go, not a few rows at a time');
  assert.strictEqual(b.history.scrollRestoration, 'manual');
});
test('the same page drawn again (a new catalogue came) stays where it is', () => {
  const b = browser();
  b.link('#/movies');
  b.world.view.rows = 420; b.window.scrollTo(0, 30000); b.world.view.sc.scrollLeft = 600;
  b.V.router.refresh();
  assert.strictEqual(b.window.scrollY, 30000);
  assert.strictEqual(b.world.view.sc.scrollLeft, 600);
});
test('a link to a page seen before doesn’t draw thousands of rows to get back down it', () => {
  const b = browser();
  b.link('#/movies'); b.world.view.rows = 420; b.window.scrollTo(0, 30000);
  b.link('#/title/x'); b.link('#/movies');
  assert.strictEqual(b.world.view.rows, 60);
});
test('on a TV, Back puts the remote on the card it left; a page drawn again keeps it, but not out of a box being typed in', () => {
  const b = browser({ tv: true });
  b.link('#/movies');
  b.world.view.cards[1].el.focus();
  b.link('#/title/x'); b.back('#/movies');
  assert.strictEqual(b.world.focus, b.world.view.cards[1].el);
  b.V.router.refresh();
  assert.strictEqual(b.world.focus, b.world.view.cards[1].el);
  const box = { tagName: 'INPUT' }; b.world.focus = box;
  b.world.view.parentNode.replaceChild = (n) => { b.world.view = n; };
  b.V.router.refresh();
  assert.strictEqual(b.world.focus, box);
});

test('what comes together draws the page once, and not over a filter being typed, a menu or a dialog', () => {
  const b = browser(); let drawn = 0;
  b.V.route('live', () => { drawn++; });
  b.link('#/live'); drawn = 0;
  b.V.redraw(); b.V.redraw(); b.V.redraw(); b.tick();
  assert.strictEqual(drawn, 1);
  // Typed in the channel filter, which isn't saved anywhere: drawn again, it was empty.
  b.world.inputs = [{ type: 'search', value: 'news', defaultValue: '' }];
  b.V.redraw(); b.tick(); b.tick();
  assert.strictEqual(drawn, 1);
  // Another season chosen than the one the page opened on; one that's as it was drawn is in nobody's way.
  const season = (at) => ({ tagName: 'SELECT', selectedIndex: at, options: [{ defaultSelected: false }, { defaultSelected: true }, { defaultSelected: false }] });
  b.world.inputs = [season(2)]; assert.strictEqual(b.V.pageBusy(), true);
  b.world.inputs = [season(0)]; assert.strictEqual(b.V.pageBusy(), true);
  b.world.inputs = [season(1), { tagName: 'SELECT', selectedIndex: 0, options: [{}, {}] }]; assert.strictEqual(b.V.pageBusy(), false);
  b.world.inputs = []; b.world.open = '.popmenu'; b.tick();
  assert.strictEqual(drawn, 1);
  b.world.open = ''; b.tick();
  assert.strictEqual(drawn, 2, 'once it’s out of the way');
  // Gone to another page meanwhile: that one has what came.
  b.V.redraw(); b.link('#/home'); drawn = 0; b.tick();
  assert.strictEqual(drawn, 0);
});

// ---------------------------------------------------------------- Live TV and Movies
function pages(over) {
  const routes = {}, found = {};
  const V = { farList: () => {}, t: (s) => s, esc: String, norm: String, icon: () => '', plural: (n, a) => n + a, pageHead: () => '', empty: () => '', ls: { get: (k, d) => d, set() {} }, epg: { nowNext: () => ({}) }, favChannels: () => [], recentChannels: () => [], startGroup: () => '', chanOrder: (l) => l, chanSort: () => '', CHAN_SORTS: [], areaOff: () => false, channelGroups: () => [], continueWatching: () => [], groupList: () => [], inList: () => false, topN: () => [], row: () => null, debounce: (f) => f, route: (n, f) => { routes[n] = f; }, entry: () => null, router: { go() {} },
    $: (s) => found[s] || (found[s] = anyEl({ appendChild() {} })), $$: () => [], ...over };
  const S = { movies: [], shows: [], live: [], radio: [], settings: {}, data: { hidden: [], list: [], progress: {}, history: [], favs: [], home: { pinned: [] } }, genres: new Map(), catalogStamp: 1 };
  const io = { watching: [] };
  const ctx = vm.createContext({ V, S, window: {}, document: { createElement: () => anyEl() }, console, Intl, URLSearchParams, location: { hash: '' }, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, IntersectionObserver: class { observe(e) { io.watching.push(e); } unobserve(e) { io.watching = io.watching.filter((x) => x !== e); } disconnect() { io.watching = []; } } });
  vm.runInContext(src('browse.js'), ctx);
  return { V, S, routes, found, io };
}
test('the channel list can be drawn down to a channel, and goes on from there', () => {
  const p = pages();
  for (let i = 0; i < 1000; i++) p.S.live.push({ k: 'c' + i, t: 'live', n: 'C' + i });
  p.V.channelRow = (c) => c.k + ';';
  const drawn = [];
  p.found['.ch-list'] = anyEl({ insertAdjacentHTML: (w, h) => { drawn.push(...h.split(';').filter(Boolean)); }, addEventListener() {} });
  const list = p.found['.ch-list']; p.found['.ch-list'] = new Proxy(list, { get: (t, k) => (k === 'lastElementChild' ? drawn[drawn.length - 1] : t[k]) });
  p.found['.ch-info'] = null; p.V.$ = ((f) => (s) => (s in p.found ? p.found[s] : f(s)))(p.V.$);
  p.routes.live(anyEl(), { name: 'live', q: new URLSearchParams('') });
  assert.strictEqual(drawn.length, 40);
  p.found['.ch-list']._upTo(300);
  assert.strictEqual(drawn.length, 360);
  assert.deepStrictEqual(p.io.watching, ['c359'], 'the last row is the one that brings more');
  p.found['.ch-list']._upTo(100);
  assert.strictEqual(drawn.length, 360);
});
test('Movies opens on its rows without sorting every film first', () => {
  const p = pages(); let sorts = 0;
  for (let i = 0; i < 100; i++) p.S.movies.push({ k: 'm' + i, t: 'movie', n: 'M' + i, ad: i * 86400 });
  const real = p.V.sortItems; p.V.sortItems = (...a) => { sorts++; return real(...a); };
  p.routes.movies(anyEl(), { name: 'movies', q: new URLSearchParams('') });
  assert.strictEqual(sorts, 0);
  let grid = null; p.V.grid = (h, items) => { grid = items; return null; };
  p.routes.movies(anyEl(), { name: 'movies', q: new URLSearchParams('all=1&sort=new') });
  assert.strictEqual(sorts, 1); assert.strictEqual(grid[0].k, 'm99'); assert.strictEqual(grid.length, 100);
  p.routes.movies(anyEl(), { name: 'movies', q: new URLSearchParams('all=1&sort=new&rmin=7') });
  assert.strictEqual(grid.length, 0, 'filters still count');
});

// ---------------------------------------------------------------- the guide's times, and typing with a typo
test('a time is written with one formatter kept, not a new look-up each', () => {
  let looked = 0;
  const RealDate = Date;
  class D extends RealDate { toLocaleTimeString(...a) { looked++; return super.toLocaleTimeString(...a); } }
  const V = {}, ctx = vm.createContext({ V, Date: D, Intl, isNaN });
  const s = src('core.js'), a = Math.max(s.indexOf('var clockF'), 0) || s.indexOf('V.fmtClock ='), b = s.indexOf('V.fmtDur =');
  vm.runInContext(s.slice(a, b), ctx);
  const opt = { hour: 'numeric', minute: '2-digit' };
  for (const loc of [undefined, 'fr', 'de', 'en-GB']) {
    V.locale = loc;
    for (let i = 0; i < 40; i++) { const t = 1.8e12 + i * 7.1e6; assert.strictEqual(V.fmtClock(t), new RealDate(t).toLocaleTimeString(loc || [], opt)); }
  }
  assert.strictEqual(looked, 0);
});
test('a typo is compared with each word once, not once for every channel that has it', () => {
  const V = { on() {}, emit() {}, idle() {}, now: () => 0, inList: () => false }, S = { items: [], data: { progress: {}, hidden: [] }, epsByShow: new Map() };
  const core = src('core.js'), at = core.indexOf('V.norm = '), ctx = vm.createContext({ V, S, Map, Set, Float64Array, Date });
  vm.runInContext(core.slice(at, core.indexOf('/** V.norm of each', at)), ctx);
  // (Counted: the rows of the comparison, by the calls of charCodeAt it makes.)
  vm.runInContext('var calls = 0, real = String.prototype.charCodeAt; String.prototype.charCodeAt = function (i) { calls++; return real.call(this, i); };', ctx);
  vm.runInContext(src('search.js'), ctx);
  for (let i = 0; i < 3000; i++) S.items.push({ k: 'c' + i, t: 'live', n: 'Sports Channel ' + i });
  S.items.push({ k: 'z', t: 'live', n: 'Weather' });
  V.search.buildNow();
  vm.runInContext('calls = 0', ctx);
  const got = V.search.find('sportd', { limit: 50 });
  assert.strictEqual(got.length, 50); assert.ok(got.every((x) => /Sports/.test(x.n)));
  assert.ok(vm.runInContext('calls', ctx) < 40000, String(vm.runInContext('calls', ctx)));
});

// ---------------------------------------------------------------- sending the app
test('the app is sent without its comment lines: every line of code where it was', () => {
  const { dropComments } = require('../lib/util');
  const t = ['/* a.js */', '// why', '  // more', 'var a = 1; // stays', "var u = '//x';", '/**', ' * // text', ' */', '/* b */ var c = 2;', '/* d', '   e */ var f = 3;', 'x = a', '  /* g */', '  / 2;', '/* never closed'].join('\r\n');
  assert.deepStrictEqual(dropComments(t).split('\n').map((l) => l.replace('\r', '')), ['', '', '', 'var a = 1; // stays', "var u = '//x';", '', '', '', '/* b */ var c = 2;', '/* d', '   e */ var f = 3;', 'x = a', '', '  / 2;', '/* never closed']);
  // The app itself: no line of code touched, and what's left is a script.
  const order = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'order.json'), 'utf8'));
  const js = order.js.map(src).join('\n;\n'), out = dropComments(js), a = js.split('\n'), b = out.split('\n');
  assert.strictEqual(a.length, b.length);
  assert.ok(a.every((l, i) => b[i] === l || b[i] === ''));
  assert.ok(out.length < js.length * 0.92);
  new vm.Script(out);
});
test('an update is downloaded once: the service worker keeps the copy the page has just loaded', async () => {
  const on = {}, asked = [], put = [];
  const cache = { put: async (u) => { put.push(u); } };
  const ctx = vm.createContext({ URL, Response, console, caches: { open: async () => cache, match: async () => null, keys: async () => [], delete: async () => {} }, clients: { claim() {} }, location: { origin: 'http://h' },
    fetch: async (u) => { asked.push(u); return { ok: true, redirected: false, headers: { get: () => 'app' } }; } });
  ctx.self = { addEventListener: (n, f) => { on[n] = f; }, skipWaiting() {}, clients: { claim() {} } };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'sw.js'), 'utf8').replace('__VERSION__', 'v1'), ctx);
  let done; on.install({ waitUntil: (p) => { done = p; } }); await done;
  assert.ok(asked.includes('/app.js?v=v1') && asked.includes('/app.css?v=v1') && asked.includes('/'), asked.join());
  assert.ok(put.includes('/app.js') && put.includes('/app.css'), 'kept under the name it’s looked up by');
});
test('the app’s files, asked for by version, are kept by the browser; without it, or by another, checked each time', { timeout: 240000 }, async () => {
  const net = require('net'), os = require('os'), { spawn } = require('child_process');
  const port = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'h5-')), NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 2400 && !/Ready/.test(out) && app.exitCode === null; i++) await new Promise((r) => setTimeout(r, 50));
    const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: '{"password":"pw-test"}' });
    const h = { Cookie: r.headers.get('set-cookie').split(';')[0] };
    const v = /app\.js\?v=([\w-]+)/.exec(await (await fetch(base + '/', { headers: h })).text())[1];
    for (const f of ['/app.js', '/app.css', '/lang/fr.js']) {
      const get = async (q) => (await fetch(base + f + q, { headers: h })).headers.get('cache-control');
      assert.match(await get('?v=' + v), /^private, .*immutable$/, f);
      assert.strictEqual(await get(''), 'no-cache');
      assert.strictEqual(await get('?v=other'), 'no-cache');
    }
    assert.match((await fetch(base + '/app.js', { redirect: 'manual' })).headers.get('cache-control'), /no-store/, 'not for a device that isn’t signed in');
  } finally { app.kill(); }
});

// ---------------------------------------------------------------- a TV's arrow keys, and the app's start
test('an arrow key on a TV asks only about what’s nearby, not every card drawn so far — and goes to the same one', () => {
  let asked = 0, focused = null;
  const cards = [];
  const mk = (i) => {
    const el = { i, tagName: 'A', parentNode: null, classList: { contains: () => false }, get offsetParent() { asked++; return {}; }, closest: () => null, focus() { focused = el; },
      getBoundingClientRect: () => { const x = (i % 6) * 200, y = Math.floor(i / 6) * 300 - 9000; return { left: x, right: x + 180, top: y, bottom: y + 280, width: 180, height: 280 }; }, scrollIntoView() {} };
    return el;
  };
  for (let i = 0; i < 1200; i++) cards.push(mk(i));
  const body = {}, doc = { body, documentElement: { classList: { contains: () => true } }, addEventListener() {}, get activeElement() { return focused; } };
  const V = { S: {}, $: () => null, $$: (s) => (/a\[href\]/.test(s) ? cards : []), device: {}, watch: {}, ls: { get: (k, d) => d, set() {} } };
  const ctx = vm.createContext({ V, S: {}, document: doc, window: { innerHeight: 1080, pageYOffset: 9000, scrollBy() {}, scrollTo() {} }, getComputedStyle: () => ({ position: 'static' }), location: { hash: '' }, matchMedia: () => ({ matches: false }), setTimeout, console });
  vm.runInContext(src('tv.js'), ctx);
  const from = 6 * 31 + 2; // (31 rows down: the second row in view)
  for (const [dir, to] of [['down', from + 6], ['up', from - 6], ['right', from + 1], ['left', from - 1]]) {
    asked = 0; focused = null;
    assert.strictEqual(V.tvMove(dir, cards[from]), true, dir);
    assert.strictEqual(focused.i, to, dir);
    assert.ok(asked < 80, `${dir}: ${asked} asked about`);
  }
});
test('Home is drawn once when the app starts, not again for the address it was given', async () => {
  const drawn = [], hashes = [];
  const loc = { get hash() { return hashes[hashes.length - 1] || ''; }, replace(h) { hashes.push(h); this.changes++; }, changes: 0 };
  const el = anyEl();
  const later = () => new Promise(() => {});
  const base = { $: () => el, $$: () => [], t: (s) => s, on() {}, emit() {}, ls: { get: (k, d) => d, set() {}, session: () => null }, refreshMe: async () => {}, loadCatalog: async () => {}, router: { render: () => drawn.push(loc.hash), stack: [] }, rt: { connect() {} }, epg: { load: later }, downloads: { load() {} }, loadSharedLists: later, warmEpisodes: later, player: {}, device: {}, party: {}, fail: (e) => { throw e; } };
  const V = new Proxy(base, { get: (t, k) => (k in t ? t[k] : /^_|startupPlay|focusHomeTab|smart/.test(String(k)) ? undefined : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const S = { profile: { id: 'me' }, data: { prefs: { onboarded: true }, history: [], ratings: {} }, settings: {} };
  const ctx = vm.createContext({ V, S, console, location: loc, history: { replaceState: (a, b, h) => { hashes.push(h); } }, document: { body: { dataset: {} }, readyState: 'loading', addEventListener() {} }, window: {}, navigator: {}, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0 });
  vm.runInContext(src('main.js'), ctx);
  await V.enterApp();
  assert.deepStrictEqual(drawn, ['#/home']);
  assert.strictEqual(loc.changes, 0, 'no change of address that draws it again');
});
test('the guide asked for by one profile isn’t taken for the next one’s', async () => {
  const waiting = [];
  const V = { api: () => new Promise((ok) => waiting.push(ok)), entry: (k) => ({ k, t: 'live', E: 1 }), emit() {} }, S = { profile: { id: 'kid' }, settings: {} };
  vm.runInContext(src('epg.js'), vm.createContext({ V, S, Map, Object, Promise, Date, Math, setInterval() {}, document: { addEventListener() {} } }));
  const p = [{ s: Date.now() - 1e6, e: Date.now() + 1e6, t: 'x' }];
  V.epg.load();
  V.epg.clear(); S.profile = { id: 'me' };
  const mine = V.epg.load();
  assert.strictEqual(waiting.length, 2, 'asked again for this profile');
  waiting[1]({ p: { a: p, b: p } }); await mine;
  waiting[0]({ p: { a: p } }); await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(V.epg.has({ k: 'b' }), true);
  assert.ok(V.epg.nowNext({ k: 'b', t: 'live', E: 1 }).now);
  // (And the one after that is asked for as ever.)
  V.epg.load(); assert.strictEqual(waiting.length, 3);
});
test('Home drawn again while its rows are being fetched doesn’t ask for them again', async () => {
  const asked = [];
  const base = { t: (s) => s, debounce: (f) => f, api: (u) => { asked.push(u); return new Promise((ok) => { base.answer = ok; }); }, route() {}, on() {}, areaOff: () => false, entry: () => null };
  const V = new Proxy(base, { get: (t, k) => (k in t ? t[k] : undefined), set: (t, k, v) => { t[k] = v; return true; } });
  const S = { live: [{}], profile: { id: 'me' }, data: { favs: [], reminders: [], prefs: {} } };
  const ctx = vm.createContext({ V, S, console, Date, Promise, setTimeout: () => 0, clearTimeout() {}, setInterval() {}, window: { addEventListener() {} }, location: { hash: '' }, document: { createElement: () => anyEl(), addEventListener() {}, body: { dataset: {} } } });
  vm.runInContext(src('onlater.js'), ctx);
  V.onLaterRow(); V.onLaterRow();
  assert.strictEqual(asked.length, 1);
  base.answer({ items: [] }); await new Promise((r) => setTimeout(r, 5));
  V.onLaterRow(); assert.strictEqual(asked.length, 1, 'kept five minutes');
  S.profile = { id: 'you' }; V.onLaterRow(); assert.strictEqual(asked.length, 2, 'another profile has its own');
  vm.runInContext(src('follow.js'), ctx);
  asked.length = 0; const a = V.follow.events(); V.follow.events();
  assert.strictEqual(asked.filter((u) => /events/.test(u)).length, 1);
  V.follow.events(true); assert.strictEqual(asked.filter((u) => /events/.test(u)).length, 2, 'after a change it’s asked again');
  base.answer({ items: [] }); await Promise.race([a, 0]);
});
test('the guide keeps each row’s programmes at hand: scrolling doesn’t search everything drawn, and titles still move along', async () => {
  const found = {}, looked = [], frames = [], T0 = new Date(); T0.setHours(0, 0, 0, 0);
  let kids = [];
  // The grid: what's added to it, as elements with what the page reads of them.
  const add = (html) => {
    for (const m of html.matchAll(/<(?:button|div) class="(gp[^"]*)"[^>]*>/g)) {
      const at = (n) => (new RegExp(` ${n}="([^"]*)"`).exec(m[0]) || [])[1];
      const st = Object.fromEntries((at('style') || '').split(';').map((x) => x.split(':')));
      const el = { cls: m[1], style: { left: st.left, width: st.width, top: st.top, paddingLeft: '' }, classList: { add() {}, remove() {} }, hasAttribute: (n) => at(n) !== undefined, getAttribute: (n) => (at(n) === undefined ? null : at(n)), nextElementSibling: null };
      if (kids.length) kids[kids.length - 1].nextElementSibling = el;
      kids.push(el);
    }
  };
  const body = anyEl({ scrollTop: 0, scrollLeft: 0, clientHeight: 640, addEventListener: (n, f) => { if (n === 'scroll') body.onScroll = f; } });
  const plain = anyEl({ insertAdjacentHTML: (w, h) => add(h), addEventListener() {} });
  found['.g-canvas'] = new Proxy(plain, { get: (t, k) => (k === 'lastElementChild' ? kids[kids.length - 1] || null : k === 'firstElementChild' ? kids[0] || null : t[k]) });
  found['.g-body'] = body;
  const S = { live: [], settings: {}, profile: {}, data: { favs: [] } };
  for (let i = 0; i < 300; i++) S.live.push({ k: 'c' + i, t: 'live', n: 'C' + i, E: 1 });
  const progs = Array.from({ length: 12 }, (_, i) => ({ s: T0.getTime() + i * 7200e3, e: T0.getTime() + (i + 1) * 7200e3, t: 'P' + i }));
  let page = null;
  const V = { S, t: (s) => s, esc: String, icon: () => '', art: () => '', pageHead: () => '', groupOptions: () => '', channelGroups: () => [], startGroup: () => '', guideLegend: () => '', fmtDay: String, fmtClock: String, hasReminder: () => false, progKind: () => '', pref: () => false, inList: () => false, catchup: { canPlay: () => false }, device: {}, tvMode: false, entry: () => null,
    ls: { get: (k, d) => d, set() {} }, throttle: (f) => f, route: (n, f) => { page = f; }, epg: { range: async (ks) => Object.fromEntries(ks.map((k) => [k, progs])) },
    $: (s) => found[s] || (found[s] = anyEl({ addEventListener() {} })), $$: (s) => { looked.push(s); return []; } };
  vm.runInContext(src('guide.js'), vm.createContext({ V, S, console, Date, Map, URLSearchParams, parseFloat, getComputedStyle: () => ({ paddingLeft: '8px' }), window: { innerWidth: 1280, requestAnimationFrame: (f) => frames.push(f) }, document: { activeElement: null }, setTimeout: () => 0, setInterval: () => 0, clearInterval() {} }));
  page(anyEl(), { name: 'guide', q: new URLSearchParams('') });
  await new Promise((r) => setTimeout(r, 5));
  body.scrollLeft = 6 * 60 * 5; frames.splice(0).forEach((f) => f()); looked.length = 0; // (five in the morning: a programme from 4 to 6 is cut)
  body.onScroll(); await new Promise((r) => setTimeout(r, 5));
  frames.splice(0).forEach((f) => f());
  assert.deepStrictEqual(looked.filter((s) => /data-r="/.test(s)), []);
  const moved = kids.filter((k) => k.style.paddingLeft);
  assert.strictEqual(moved.length, 10, 'one on each row in view');
  assert.ok(moved.every((k) => k.style.paddingLeft === '368px'), moved[0] && moved[0].style.paddingLeft);
});
test('newest and by year: the best known first among a day’s (3.2.0) and a year’s, each title read once', () => {
  const p = pages(); let reads = 0;
  const mk = (i, ad, y) => ({ i, y, get ad() { reads++; return ad; } });
  const list = Array.from({ length: 3000 }, (_, i) => mk(i, i % 7 ? 1.7e9 + ((i * 7919) % 900) : undefined, i % 5 ? 1950 + ((i * 31) % 70) : undefined));
  const known = (x) => Math.floor(p.V.suggestScore(x) * 100), day = (x) => Math.floor((+x.ad || 0) / 86400);
  const order = (l, f) => l.slice().sort((a, b) => f(b) - f(a) || known(b) - known(a)).map((x) => x.i);
  const want = order(list, day); reads = 0;
  assert.deepStrictEqual(Array.from(p.V.sortItems(list, 'new'), (x) => x.i), want);
  assert.ok(reads <= 6000, String(reads));
  assert.deepStrictEqual(Array.from(p.V.sortItems(list, 'year'), (x) => x.i), order(list, (x) => x.y || 0));
  // A value that doesn't fit is sorted the usual way.
  for (const odd of [1.5, -3, 5e12, '12']) { const l = list.concat(mk(9999, odd, 1)); assert.deepStrictEqual(Array.from(p.V.sortItems(l, 'new'), (x) => x.i), order(l, day)); }
});
test('until the guide is here, Home doesn’t ask every channel what’s on; with it, the same ones as before', () => {
  let asked = 0, guide = {};
  const now = Date.now(), epg = { any: () => Object.keys(guide).length > 0, has: () => true, nowNext: (c) => { asked++; return { now: guide[c.k] || null, next: null }; } };
  const S = { live: Array.from({ length: 5000 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'C' + i, g: i % 2 ? 'Sports' : 'News', E: 1 })), movies: [{ k: 'm1', ad: 5 }, { k: 'm2', ad: 9 }], shows: [], data: { favs: [], hidden: [], history: [], home: { hidden: [] } }, profile: { id: 'me' }, catalogStamp: 1 };
  S.live[7].es = 'live'; S.live[7].E = 0; // (an event channel that says it's live, without the guide)
  const base = { S, epg, t: (s) => s, on() {}, route() {}, areaOff: () => false, entry: () => null, recentChannels: () => [], ls: { get: (k, d) => d }, debounce: (f) => f };
  const V = new Proxy(base, { get: (t, k) => t[k], set: (t, k, v) => { t[k] = v; return true; } });
  const ctx = vm.createContext({ V, S, console, Date, Set, setInterval() {}, setTimeout() {}, window: {}, document: { addEventListener() {} } });
  vm.runInContext(src('rightnow.js'), ctx); vm.runInContext(src('home.js'), ctx);
  const ks = (l) => Array.from(l, (c) => c.k);
  assert.deepStrictEqual(ks(V.rightNow.stripChannels()), ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
  assert.deepStrictEqual(ks(V.onTvNow('sports')), ['c7']);
  assert.strictEqual(asked, 0);
  guide = { c4000: { s: now - 1e6, e: now + 1e6, t: 'Match', c: ['Sports'] } }; S.catalogStamp++;
  assert.strictEqual(V.rightNow.stripChannels()[0].k, 'c4000');
  assert.deepStrictEqual(ks(V.onTvNow('sports')).sort(), ['c4000', 'c7']);
});

// ---------------------------------------------------------------- the copy of the catalogue kept on the device
function kept() {
  const db = new Map(); let room = Infinity;
  const idb = { get: async (k) => db.get(k), set: async (k, v) => { if (db.size >= room && !db.has(k)) return undefined; db.set(k, v); return k; }, del: async (k) => { db.delete(k); }, keys: async () => [...db.keys()] };
  // (A tab of its own: the scripts loaded again, over the same storage.)
  const tab = (hold) => {
    const base = { idb, t: (s) => s, idle: (f) => { hold ? hold.push(f) : setTimeout(f, 0); }, debounce: (f) => f, throttle: (f) => f, on() {}, emit() {}, ls: { get: () => null, set() {} } };
    const V = new Proxy(base, { get: (t, k) => t[k], set: (t, k, v) => { t[k] = v; return true; } });
    vm.runInContext(src('store.js'), vm.createContext({ V, S: {}, console, Map, Set, Date, Promise, setTimeout, clearTimeout, location: { protocol: 'http:', hash: '' }, navigator: {}, window: { addEventListener() {} }, document: { hidden: false, addEventListener() {} } }));
    return V;
  };
  const cat = (v, n = 12000) => ({ version: v, base: v, items: Array.from({ length: n }, (_, i) => ({ k: 'k' + i, v })) });
  return { db, tab, cat, room: (n) => { room = n; } };
}
test('two tabs keeping a new catalogue at the same moment don’t leave a copy with holes in it', async () => {
  const d = kept(), A = d.tab(), B = d.tab();
  await A.saveCatalogCache('catalog:me', '"1"', d.cat('1')); await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(d.db.size, 7);
  const h = []; const slow = d.tab(h); // (this one gets its first part in, then waits)
  const w = slow.saveCatalogCache('catalog:me', '"2"', d.cat('2')); h.shift()(); await new Promise((r) => setTimeout(r, 5));
  await B.saveCatalogCache('catalog:me', '"2"', d.cat('2')); await new Promise((r) => setTimeout(r, 5));
  let done = false; w.then(() => { done = true; });
  while (!done) { if (h.length) h.shift()(); await new Promise((r) => setTimeout(r, 1)); }
  await new Promise((r) => setTimeout(r, 5));
  const c = await A.readCatalogCache('catalog:me');
  assert.ok(c, 'a whole copy'); assert.strictEqual(c.data.items.length, 12000); assert.strictEqual(c.etag, '"2"');
  assert.strictEqual(d.db.size, 7, 'and nothing else left behind');
});
test('no room for the new copy: the one there stays whole', async () => {
  const d = kept(), A = d.tab();
  await A.saveCatalogCache('catalog:me', '"1"', d.cat('1')); await new Promise((r) => setTimeout(r, 5));
  d.room(9);
  await A.saveCatalogCache('catalog:me', '"2"', d.cat('2')); await new Promise((r) => setTimeout(r, 5));
  const c = await A.readCatalogCache('catalog:me');
  assert.ok(c); assert.strictEqual(c.etag, '"1"'); assert.strictEqual(c.data.items.length, 12000);
  assert.strictEqual(d.db.size, 7);
});
test('a damaged copy of the catalogue counts as none', async () => {
  const d = kept(), A = d.tab(), key = 'catalog:me', part = () => [...d.db.keys()].find((k) => /:1$/.test(k));
  const fresh = async () => { d.db.clear(); await A.saveCatalogCache(key, '"1"', d.cat('1')); await new Promise((r) => setTimeout(r, 3)); assert.ok(await A.readCatalogCache(key)); };
  await fresh(); d.db.get(part())[7] = null; assert.strictEqual(await A.readCatalogCache(key), null);
  await fresh(); d.db.get(part())[7] = {}; assert.strictEqual(await A.readCatalogCache(key), null);
  await fresh(); d.db.delete(part()); assert.strictEqual(await A.readCatalogCache(key), null);
  for (const head of [{ etag: '"x"', data: { version: 1 } }, { etag: '"x"' }]) { d.db.set(key, head); assert.strictEqual(await A.readCatalogCache(key), null); }
  await A.saveCatalogCache(key, '"1"', d.cat('1', 10)); assert.strictEqual((await A.readCatalogCache(key)).data.items.length, 10, 'a small one, in one piece');
});
// (Rows of 100 px, in a window 800 px high; what the page is asked is where things are.)
test('a long list is drawn around a place far down it, and filled in going back up, in order', () => {
  const w = { y: 0 }, ios = [];
  const ctx = vm.createContext({ V: null, S: {}, console, location: { hash: '' }, history: {}, URLSearchParams, setTimeout, clearTimeout, Date, document: { addEventListener() {}, createElement: () => mk('gap'), documentElement: { style: {} } },
    window: { innerHeight: 800, addEventListener() {}, scrollBy: (x, d) => { w.y += d; } }, IntersectionObserver: class { constructor(f) { this.f = f; ios.push(this); } observe() { this.on = true; } unobserve() {} disconnect() { this.on = false; } } });
  const V = ctx.V = { S: ctx.S, throttle: (f) => f, on() {} }; vm.runInContext(src('ui.js'), ctx);
  const box = { children: [], style: {} }, tall = (e) => (e.k === 'gap' ? parseFloat(e.style.height) : 100);
  function mk(k) { return { k, style: {}, setAttribute() {}, get offsetHeight() { return tall(this); }, get offsetTop() { let t = 0; for (const c of box.children) { if (c === this) return t; t += tall(c); } return -1; }, getBoundingClientRect() { const top = this.offsetTop - w.y; return { top, bottom: top + tall(this) }; }, insertAdjacentHTML(at, h) { box.children.splice(box.children.indexOf(this) + 1, 0, ...h); } }; }
  Object.defineProperty(box, 'innerHTML', { set() { box.children = []; } });
  box.appendChild = (e) => box.children.push(e); box.removeChild = (e) => { box.children = box.children.filter((x) => x !== e); };
  const st = { from: 0, n: 0 }, html = (a, b) => { const r = []; for (; a < b; a++) r.push(mk(a)); return r; }, more = () => { const e = Math.min(5000, st.n + 60); box.children.push(...html(st.n, e)); st.n = e; };
  box._upTo = (i) => { while (st.n <= i && st.n < 5000) more(); };
  V.farList(box, st, { len: 5000, html, more }); more();
  box._around(4000);
  const ks = () => box.children.map((c) => c.k).filter((k) => k !== 'gap'), ordered = () => ks().every((k, i) => k === st.from + i);
  assert.ok(ks().length <= 120, String(ks().length)); assert.ok(ordered());
  assert.strictEqual(box._at(4000).offsetTop, 400000, 'just where it would be with all of it drawn');
  w.y = 400030; assert.deepStrictEqual({ ...box._first() }, { i: 4000, y: -30 });
  const io = ios[ios.length - 1], from = st.from;
  w.y = from * 100 + 200; io.f([{ isIntersecting: true }]);
  assert.strictEqual(st.from, from - 60); assert.ok(ordered()); assert.strictEqual(box._at(from).offsetTop, from * 100, 'nothing moved');
  // Straight to the top (the Home key): drawn there, not everything on the way.
  w.y = 0; io.f([{ isIntersecting: true }]);
  assert.strictEqual(st.from, 0); assert.ok(ordered()); assert.strictEqual(box.children[0].k, 0); assert.ok(ks().length <= 120);
  // Near what's drawn already, it's only drawn on.
  box._around(60); assert.strictEqual(st.from, 0); assert.ok(ordered());
  // Down a long way with the remote: what's far above is let go, and nothing moves.
  box.insertBefore = (e, ref) => box.children.splice(box.children.indexOf(ref), 0, e);
  box._upTo(900); w.y = 80000; const eight = box._at(820);
  box._trim();
  assert.ok(st.from > 700 && st.from <= 776, String(st.from)); assert.ok(ordered() && ks().length < 260);
  assert.strictEqual(eight.offsetTop, 82000); assert.strictEqual(w.y, 80000);
  const n0 = st.from; box._trim(); assert.strictEqual(st.from, n0, 'only when it is worth it');
  w.y = n0 * 100 + 100; ios[ios.length - 1].f([{ isIntersecting: true }]);
  assert.strictEqual(st.from, n0 - 60); assert.ok(ordered()); assert.strictEqual(eight.offsetTop, 82000, 'and back again on the way up');
});
test('the copy is kept in small parts, and one kept in bigger parts before is still read', async () => {
  const d = kept(), A = d.tab();
  await A.saveCatalogCache('catalog:me', '"1"', d.cat('1')); await new Promise((r) => setTimeout(r, 3));
  assert.ok([...d.db.values()].every((v) => !Array.isArray(v) || v.length <= 2000));
  d.db.clear(); const c = d.cat('1');
  d.db.set('catalog:me', { etag: '"1"', data: { version: '1', base: '1', items: null, parts: 3, total: 12000, gen: 'abcdefgh123' } });
  for (let p = 0; p < 3; p++) d.db.set(`catalog:me#abcdefgh123:${p}`, c.items.slice(p * 5000, (p + 1) * 5000));
  assert.strictEqual((await A.readCatalogCache('catalog:me')).data.items.map((x) => x.k).join(), c.items.map((x) => x.k).join());
});
