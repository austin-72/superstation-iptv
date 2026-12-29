'use strict';
// Home (3.2.0): which rows there are and in what order, no title twice, Continue watching from the first moment, and taking
// something out of it without losing what was seen. (web/js/home.js, store.js, smartcats.js; lib/userdata.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const js = (f) => read('web/js/' + f);
const plain = (x) => JSON.parse(JSON.stringify(x));

function home(S, more = {}) {
  const V = { S, t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k]), on() {}, route() {}, areaOff: () => false, entry: () => null, ls: { get: (k, d) => d, set() {}, session() {} }, device: { tv: false }, browseMemo: (k, f) => f(), clamp: (x, a, b) => Math.min(b, Math.max(a, x)), hash: () => 'a1', ...more };
  const ctx = vm.createContext({ V, S, console, Date, Set, setInterval() {}, setTimeout() {}, window: {}, document: { addEventListener() {}, body: { dataset: {} } } });
  const core = js('core.js'), a = core.indexOf('V.topN = '), b = core.indexOf('V.epLabel = ');
  vm.runInContext(core.slice(a, core.indexOf('\n};', a) + 3) + '\n' + core.slice(b, core.indexOf('\n', b)) + '\n' + js('home.js'), ctx);
  return V;
}
const data = (o = {}) => ({ progress: {}, history: [], favs: [], list: [], hidden: [], ratings: {}, prefs: {}, home: { order: [], hidden: [], pinned: [] }, ...o });
const ids = (V) => V.HOME_ROWS.map((r) => r.id);

test('the rows’ order: something for tonight comes before the channels, and an order nobody chose isn’t kept', () => {
  const S = { data: data(), profile: { id: 'p', name: 'A' } }, V = home(S);
  const std = ids(V);
  assert.deepStrictEqual(plain(V.homeIds()), plain(std));
  for (const [a, b] of [['continue', 'top'], ['neweps', 'top'], ['top', 'live'], ['list', 'because'], ['because', 'household']]) assert.ok(std.indexOf(a) < std.indexOf(b), a + ' before ' + b);
  // Customise used to save the order as it stood when a row was only hidden: the old standard one, not an order of theirs.
  S.data.home.order = V.HOME_WAS.filter((id) => std.includes(id));
  assert.strictEqual(V.homeManual(), false);
  S.data.home.order = V.HOME_FIRST.concat(['neweps', 'mix', 'people', 'ontv', 'events', 'onlater']);
  assert.strictEqual(V.homeManual(), false, 'the first version’s order, with later rows put at its end');
  assert.deepStrictEqual(plain(V.homeIds()), plain(std));
  // One moved: theirs, and what's new since is at the end.
  S.data.home.order = ['live', 'continue', 'list'];
  assert.strictEqual(V.homeManual(), true);
  assert.deepStrictEqual(plain(V.homeIds()).slice(0, 4), ['live', 'continue', 'list', 'neweps']);
  assert.deepStrictEqual([...V.homeIds()].sort(), [...std].sort());
});

test('a row made from a list stays where it was put', () => {
  const S = { data: data(), profile: { id: 'p' } }, V = home(S), old = V.HOME_WAS;
  V.HOME_ROWS.push({ id: 'xl:1', name: 'x' }, { id: 'xl:2', name: 'y' }, { id: 'xl:3', name: 'z' });
  S.data.home.order = ['xl:2', 'continue', 'xl:1', ...old.slice(1)];
  assert.strictEqual(V.homeManual(), false);
  const got = plain(V.homeIds());
  assert.deepStrictEqual(got.slice(0, 3), ['xl:2', 'continue', 'xl:1'], 'on top, and after Continue watching');
  assert.strictEqual(got.at(-1), 'xl:3', 'one never placed: last');
  assert.strictEqual(new Set(got).size, got.length);
});

test('a suggestion already on the screen in a row above isn’t in the next one', () => {
  const V = home({ data: data(), profile: { id: 'p' } }), it = (n) => ({ k: 'm' + n, t: 'movie' }), list = (a, b) => Array.from({ length: b - a }, (_, i) => it(a + i));
  const seen = {}, keys = (l) => plain(l.map((x) => (x.it || x).k));
  V.homeFresh({ id: 'continue', o: { items: [{ it: { k: 'e1', sk: 'm3', t: 'episode' } }] } }, seen);
  assert.deepStrictEqual(keys(V.homeFresh({ id: 'foryou', o: { items: list(0, 20) } }, seen)).slice(0, 4), ['m0', 'm1', 'm2', 'm4'], 'the series being watched isn’t suggested');
  // (My List is a list, whatever is above it.)
  assert.strictEqual(V.homeFresh({ id: 'list', o: { items: list(0, 5) } }, seen).length, 5);
  const next = keys(V.homeFresh({ id: 'new', o: { items: list(5, 30) } }, seen));
  assert.ok(!next.includes('m5') && !next.includes('m8') && next.includes('m9'), 'what’s further along the row above may come again');
  // A small library: the same ones again rather than no row.
  assert.strictEqual(V.homeFresh({ id: 'random', o: { items: list(0, 9) } }, seen).length, 9);
});

test('new additions: this year’s, then the well known, a cinema recording last; only the last weeks’', () => {
  const y = new Date().getFullYear(), now = 1.8e9, m = (k, o) => ({ k, t: 'movie', n: k, i: 'x', ad: now, ...o });
  const S = { data: data(), profile: { id: 'p' }, shows: [], movies: [m('known', { y: 1994, fm: 45 }), m('fresh', { y, fm: 30 }), m('nobody', { y: 1980 }), m('cam', { y, fm: 45, cam: 1 }), m('old', { y, fm: 50, ad: now - 90 * 86400 })].concat(Array.from({ length: 12 }, (_, i) => m('f' + i, { y: 2001, fm: 5, ad: now - i }))) };
  const got = home(S).homeNew().map((x) => x.k);
  assert.deepStrictEqual(plain(got).slice(0, 2), ['fresh', 'known']);
  assert.ok(got.indexOf('cam') > 1 && !got.includes('old'));
  // Too few new ones to choose from: the last ones there are, by date.
  S.movies = [m('a', { ad: now - 90 * 86400, fm: 50 }), m('b', {})];
  assert.deepStrictEqual(plain(home(S).homeNew().map((x) => x.k)), ['b', 'a']);
});

test('one holiday, the next one to come', () => {
  const src = js('smartcats.js'), a = src.indexOf('  var DAYS = {'), V = {};
  vm.runInNewContext(src.slice(a, src.indexOf('\n  };', a) + 5), { V });
  const at = (m, d, ...l) => plain(V.holidaysNext(l.map((x) => 'h:' + x), new Date(2026, m - 1, d))).map((x) => x.slice(2));
  assert.deepStrictEqual(at(12, 29, 'christmas', 'hanukkah', 'newyear'), ['newyear', 'hanukkah', 'christmas']);
  assert.deepStrictEqual(at(12, 25, 'christmas', 'newyear')[0], 'christmas');
  assert.deepStrictEqual(at(12, 20, 'newyear', 'christmas')[0], 'christmas');
  assert.deepStrictEqual(at(11, 10, 'christmas', 'thanksgiving')[0], 'thanksgiving');
  assert.deepStrictEqual(at(1, 2, 'newyear'), ['newyear']);
});

test('how much of what’s played on a device is channels, once there are ten to go by', () => {
  const V = home({ data: data(), profile: { id: 'p' } });
  assert.strictEqual(V.homeLiveShare({ h: { e: [0, 6] } }), null, 'too early to say');
  assert.strictEqual(V.homeLiveShare({ h: { e: [0, 6], a: [0, 5] } }), 0);
  assert.strictEqual(V.homeLiveShare({ h: { e: [6, 2], m: [2, 0] } }), 0.8);
});

test('a series with a new episode in is as recent as that, and says so', () => {
  const S = { data: data({ newEps: { s2: { n: 1, at: 95, eps: ['b5'] }, s3: { n: 1, at: 99, eps: ['c9'] }, s4: { n: 1, at: 98, eps: ['d9'] } } }), profile: { id: 'p' } }, V = home(S);
  const cw = [{ it: { k: 'a1', sk: 's1' }, at: 90 }, { it: { k: 'f' }, at: 80 }, { it: { k: 'b5', sk: 's2' }, next: true, at: 10 }, { it: { k: 'c2', sk: 's3' }, at: 5 }, { it: { k: 'd2', sk: 's4' }, next: true, at: 4 }];
  assert.deepStrictEqual(V.cwFresh(cw).map((c) => c.it.k + (c.fresh ? '!' : '')), ['b5!', 'a1', 'f', 'c2', 'd2'], 'one in the middle of it stays where it was');
});

// ---------------------------------------------------------------- Continue watching
function store(progress, eps) {
  const sent = [], V = { t: (x) => x, en: (x) => x, emit() {}, debounce: (f) => f, throttle: (f) => f, ls: { get: () => null, set() {}, session() {} }, on() {}, liveCatalog: () => false, api: async (u, o) => { sent.push([u, o && o.body]); return {}; } };
  const S = { profile: { id: 'me' }, data: data({ progress }), extra: new Map() };
  vm.runInContext(js('store.js'), vm.createContext({ V, S, console, Map, Set, Promise, setTimeout: () => 0, clearTimeout() {}, setInterval() {}, encodeURIComponent, decodeURIComponent, location: { protocol: 'http:', hash: '' }, navigator: {}, window: { addEventListener() {} }, document: { addEventListener() {}, body: { dataset: {} } } }));
  const shows = { s1: { k: 's1', t: 'show', n: 'One' }, s2: { k: 's2', t: 'show', n: 'Two' }, f: { k: 'f', t: 'movie', n: 'Film' } };
  const known = Object.fromEntries((eps || []).map((e) => [e.k, e]));
  V.entry = (k) => known[k] || shows[k] || null;
  V.episodesOf = (sk) => (eps || []).filter((e) => e.sk === sk);
  return { V, S, shows, sent };
}
const P = () => ({ e1: { p: 0, d: 1000, w: true, at: 90, sk: 's1', n: 'One S01E01' }, e9: { p: 300, d: 1000, at: 80, sk: 's2', n: 'Two S02E03 Name' }, f: { p: 200, d: 5000, at: 70 }, e0: { p: 0, d: 1000, w: true, at: 60, sk: 's1' } });

test('before their episodes are read, the series are in Continue watching at their place — for Home only', () => {
  const { V, S, shows } = store(P());
  assert.deepStrictEqual(Array.from(V.continueWatching(), (c) => c.it.k), ['f']);
  const cw = V.continueWatching(true);
  assert.deepStrictEqual(Array.from(cw, (c) => [c.it.k, !!c.next, !!c.wait]), [['s1', true, true], ['s2', false, true], ['f', false, false]]);
  // (Read, and the episode isn't in the series any more: not in it, as before.)
  S.warmTried = { of: 'me', k: { s2: 1 } };
  assert.deepStrictEqual(Array.from(V.continueWatching(true), (c) => c.it.k), ['s2', 'f'], 'one that isn’t being read may be over');
  S.warmTried = null; shows.s2._eps = [];
  assert.deepStrictEqual(Array.from(V.continueWatching(true), (c) => c.it.k), ['s1', 'f']);
});

test('what its cards say: how much is left, or which episode is next', () => {
  const S = { data: data({ progress: P() }), profile: { id: 'p' } };
  const ep = { k: 'e9', t: 'episode', sk: 's2', s: 2, e: 3, et: 'Name' }, show = { k: 's2', t: 'show', n: 'Two', bd: 'https://x/t/p/w1280/b.jpg' };
  const V = home(S, { showOf: () => show, progressOf: (k) => S.data.progress[k] || null, fmtLeft: (s) => Math.round(s / 60) + ' min left' });
  assert.deepStrictEqual(plain(V.cwOpts({ it: ep })), { sub: 'S2:E3 · 12 min left', img: 'https://x/t/p/w780/b.jpg' });
  assert.strictEqual(V.cwOpts({ it: ep, next: true }).sub, 'S2:E3 · Name');
  assert.strictEqual(V.cwOpts({ it: { ...ep, i: 'still.jpg' } }).img, 'still.jpg', 'the episode’s own picture');
  assert.deepStrictEqual(plain(V.cwOpts({ it: show, wait: S.data.progress.e9 })), { progress: 0.3, sub: 'S2:E3 · 12 min left', img: 'https://x/t/p/w780/b.jpg' });
  assert.strictEqual(V.cwOpts({ it: show, wait: S.data.progress.e1, next: true }).sub, 'Next episode');
  assert.strictEqual(V.epFrom('Show 12'), '');
  assert.strictEqual(V.epFrom('Show S01 E12'), 'S1:E12');
});

test('taken out of Continue watching: what was seen stays, undone or watched again it’s back', () => {
  const eps = [1, 2, 3].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's1', s: 1, e }));
  const { V, S } = store({ e1: { p: 0, d: 1000, w: true, at: 90, sk: 's1' }, f: { p: 200, d: 5000, at: 70 } }, eps);
  const ks = () => Array.from(V.continueWatching(), (c) => c.it.k).join();
  assert.strictEqual(ks(), 'e2,f');
  assert.ok(V.inContinue(V.entry('s1')), 'the series itself, on its page');
  V.leaveContinue(eps[1]);
  assert.strictEqual(ks(), 'f'); assert.ok(!V.inContinue(eps[2]));
  assert.ok(S.data.progress.e1.w, 'still seen');
  V.leaveContinue(eps[1], true); assert.strictEqual(ks(), 'e2,f');
  V.leaveContinue(eps[0]); V.leaveContinue(V.entry('f')); assert.strictEqual(ks(), '');
  V.saveProgress(eps[1], 100, 1000);
  assert.strictEqual(ks(), 'e2');
});

test('the server keeps it, and lets it back when it’s watched on any device', () => {
  const mod = require('../lib/userdata'), UserData = mod.UserData || mod;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29h'));
  try {
    const u = new UserData(dir), off = () => u.prefs('p1').cwOff;
    u.progress('p1', { k: 'e1', p: 990, d: 1000, sk: 's1' });
    u.setPrefs('p1', { cwOff: { s1: 1, f: 2 } });
    assert.deepStrictEqual(off(), { s1: 1, f: 2 });
    u.progress('p1', { k: 'e2', p: 50, d: 1000, sk: 's1' });
    assert.deepStrictEqual(off(), { f: 2 });
    u.migrateKeys('p1', new Map([['f', 'g']]));
    assert.deepStrictEqual(off(), { g: 2 });
    u.progress('p1', { k: 'g', p: 50, d: 1000 });
    assert.deepStrictEqual(off(), {});
    assert.deepStrictEqual(u.prefs('p2').cwOff, {}, 'nobody else’s');
  } finally { setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 400).unref(); }
});

test('a remote: into the banner is onto Play, and a row’s name is no stop of its own', () => {
  assert.match(js('tv.js'), /if \(acts && !acts\.contains\(from\)\) cands = cands\.filter\([^\n]*'primary'/);
  const h = js('home.js');
  assert.match(h, /if \(V\.tvMode && o\.more\) \{ o\.tail = tail\(/);
  assert.match(h, /wrap: V\.tvMode \? null : V\.cwWrap/, 'nor are the buttons on the cards');
});
