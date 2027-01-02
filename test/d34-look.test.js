'use strict';
// 3.4.0: how the app looks and moves where nobody had looked for a while: the idle screen, trailers, the moving background,
// the guide and the player with larger text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const css = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'css', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };

/** A clock that's moved by hand, with the timers that hang on it. */
function clock() {
  const c = { now: 1.8e12, n: 0, due: [] };
  const add = (fn, ms, every) => { const id = ++c.n; c.due.push({ id, at: c.now + Math.max(1, ms || 0), fn, every }); return id; };
  c.setTimeout = (fn, ms) => add(fn, ms);
  c.setInterval = (fn, ms) => add(fn, ms, ms);
  c.clear = (id) => { c.due = c.due.filter((x) => x.id !== id); };
  c.run = async (ms) => {
    const end = c.now + ms;
    for (;;) {
      const x = c.due.slice().sort((a, b) => a.at - b.at)[0];
      if (!x || x.at > end) break;
      c.now = x.at;
      if (x.every) x.at += x.every; else c.clear(x.id);
      x.fn();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
    c.now = end;
  };
  c.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [c.now])); } static now() { return c.now; } };
  return c;
}
/** An element with as much of one as these files use; what's looked for in it is made when it's asked for. */
function element() {
  const cls = new Set(), parts = {}, heard = {};
  const e = {
    style: {}, attrs: {}, children: [], textContent: '', isConnected: true, contentWindow: { said: [], postMessage(m) { this.said.push(JSON.parse(m)); } },
    classList: { add: (...x) => x.forEach((y) => cls.add(y)), remove: (...x) => x.forEach((y) => cls.delete(y)), contains: (x) => cls.has(x), toggle: (x, on) => { if (on === undefined ? !cls.has(x) : on) cls.add(x); else cls.delete(x); } },
    setAttribute: (k, v) => { e.attrs[k] = v; }, getAttribute: (k) => (k in e.attrs ? e.attrs[k] : null), hasAttribute: (k) => k in e.attrs,
    appendChild: (x) => { e.children.push(x); x.parentNode = e; return x; }, removeChild: (x) => { e.children = e.children.filter((y) => y !== x); x.parentNode = null; }, insertBefore: (x) => e.appendChild(x), contains: () => false, focus() {},
    addEventListener: (t, fn) => { (heard[t] = heard[t] || []).push(fn); }, removeEventListener() {}, say: (t, ev) => (heard[t] || []).forEach((fn) => fn(ev)),
    part: (sel) => (parts[sel] = parts[sel] || element()), cls,
  };
  return e;
}

/** The idle screen of a TV: what's in the list, and what's on. */
function tv(movies) {
  const c = clock(), on = {}, body = element(), root = element(), heard = {};
  const shown = [], document = { hidden: false, body, documentElement: root, createElement: element, addEventListener() {} };
  body.dataset = { page: 'home' };
  const window = { addEventListener: (t, fn) => { (heard[t] = heard[t] || []).push(fn); }, matchMedia: () => ({ matches: false }) };
  const S = { profile: { id: 'p' }, data: { prefs: {}, hidden: [], progress: {} }, movies, shows: [] };
  const st = { dialog: null, page: '#/home' };
  const V = {
    tvMode: true, device: {}, watch: { it: null }, areaOff: () => false, lite: () => true, on: (t, fn) => { (on[t] = on[t] || []).push(fn); }, t: (x) => x, esc: String, fmtClock: () => '20:15', closeMenus() {}, hrefOf: (x) => '#/title/' + x.k, router: { go: (h) => { st.went = h; } },
    $: (sel, el) => (sel === 'dialog[open]' ? st.dialog : el ? el.part(sel) : null), $$: () => [], throttle: (f) => f,
  };
  const location = { get hash() { return st.page; } };
  class Image { set src(u) { shown.push(u); c.setTimeout(() => this.onload && this.onload(), 1); } }
  vm.runInNewContext(js('ambient.js'), { window, document, V, S, Date: c.Date, Math, setTimeout: c.setTimeout, clearTimeout: c.clear, setInterval: c.setInterval, clearInterval: c.clear, location, Image, Promise, console, encodeURIComponent, matchMedia: window.matchMedia });
  return { c, S, V, body, document, shown, st, up: () => body.children.find((x) => /idle-screen/.test(x.className || '')) || null, emit: (t, a) => (on[t] || []).forEach((fn) => fn(a)), key: (k) => heard.keydown.forEach((fn) => fn({ type: 'keydown', key: k, preventDefault() {}, stopPropagation() {} })) };
}
const films = (n, o) => Array.from({ length: n }, (x, i) => Object.assign({ k: 'm' + i, t: 'movie', n: 'Film ' + i, i: 'p', bd: 'b' + i, pp: 100 - i }, o));

test('the idle screen doesn’t come over multiview, nor over a phone that’s the remote', async () => {
  for (const page of ['multiview', 'remote']) {
    const t = tv(films(5));
    t.body.dataset.page = page;
    t.V.multiview = { playing: () => t.body.dataset.page === 'multiview' };
    await t.c.run(40 * 60e3);
    assert.strictEqual(t.up(), null, page);
    t.body.dataset.page = 'home';
    await t.c.run(12 * 60e3);
    assert.ok(t.up(), 'and it comes once that page is left');
  }
});
test('it comes ten minutes after a film’s end, not whenever its minutes are up', async () => {
  for (const mins of [91, 95, 99]) {
    const t = tv(films(5));
    await t.c.run(5000);
    t.V.watch.it = { k: 'm1' };
    await t.c.run(mins * 60e3);
    t.V.watch.it = null;
    await t.c.run(8.5 * 60e3);
    assert.strictEqual(t.up(), null, mins + ' min');
    await t.c.run(3 * 60e3);
    assert.ok(t.up());
  }
});
test('what stands there once a film is over gives way to it, and a film that plays or waits doesn’t', async () => {
  const t = tv(films(5)), end = { hidden: false };
  t.V.watch.it = { k: 'm1' };
  t.V.player = { host: { part: () => end }, video: { ended: false, paused: false } };
  end.hidden = true;
  await t.c.run(30 * 60e3);
  assert.strictEqual(t.up(), null);
  t.V.player.video.paused = true;
  await t.c.run(30 * 60e3);
  assert.strictEqual(t.up(), null, 'paused');
  end.hidden = false; t.V.player.video.ended = true;
  await t.c.run(12 * 60e3);
  assert.ok(t.up());
  let closed = 0;
  t.V.closePlayer = () => { closed++; t.V.watch.it = null; };
  t.key('Enter');
  assert.strictEqual(closed, 1, 'the film that’s over is closed');
  assert.match(t.st.went, /^#\/title\/m\d$/, 'and the title shown is opened, as it says there');
});
test('nothing behind the parental lock or for adults is shown to the whole room', async () => {
  const t = tv([...films(3, { lk: 1 }), ...films(3, { g: 'XXX | VOD' }).map((x) => ({ ...x, k: 'x' + x.k, bd: 'x' + x.bd })), ...films(3, { sc: ['g:adult'] }).map((x) => ({ ...x, k: 'y' + x.k, bd: 'y' + x.bd })), { k: 'ok', t: 'movie', n: 'Quiet Harbour', i: 'p', bd: 'fine', g: 'Drama' }]);
  await t.c.run(14 * 60e3);
  assert.ok(t.shown.length > 3);
  assert.deepStrictEqual([...new Set(t.shown)], ['fine']);
});
test('the clock doesn’t stand in one place all night', async () => {
  const t = tv(films(9)), at = new Set();
  await t.c.run(10 * 60e3 + 5000);
  for (let i = 0; i < 12; i++) { await t.c.run(30e3); at.add([...t.up().cls].filter((x) => x !== 'on').sort().join(' ')); }
  assert.strictEqual(at.size, 4, [...at].join('|'));
  for (const c of ['.idle-clock', '.idle-cap', '.idle-hint']) assert.ok(new RegExp('\\.idle-screen\\.alt \\' + c + ' \\{').test(css('p29.css')) && new RegExp('\\.idle-screen\\.in \\' + c + ' \\{').test(css('p29.css')), c);
});
test('it goes when something is asked, when another page is opened, and fetches nothing with the screen off', async () => {
  const t = tv(films(9));
  await t.c.run(11 * 60e3);
  assert.ok(t.up());
  t.emit('route', { name: 'home' });
  await t.c.run(1000);
  assert.ok(t.up(), 'the page under it drawn again isn’t a reason');
  t.document.hidden = true;
  const n = t.shown.length;
  await t.c.run(10 * 60e3);
  assert.ok(t.shown.length <= n + 1, 'nothing fetched meanwhile');
  t.document.hidden = false;
  t.st.page = '#/live';
  t.emit('route', { name: 'live' });
  await t.c.run(1000);
  assert.strictEqual(t.up(), null);
  await t.c.run(11 * 60e3);
  assert.ok(t.up());
  t.st.dialog = {};
  await t.c.run(15e3);
  assert.strictEqual(t.up(), null);
});
test('messages and what’s being asked lie over the idle screen', () => {
  const z = (file, sel) => +new RegExp('(?:^|\\n)' + sel.replace(/[.#]/g, '\\$&') + ' \\{[^}]*z-index: (\\d+)').exec(css(file))[1];
  const idle = z('p29.css', '.idle-screen');
  assert.ok(idle < z('base.css', '#toasts'));
  assert.ok(idle < z('social.css', '.ask'));
  assert.ok(idle > z('player.css', '#player-layer') && idle > z('base.css', '.popmenu'));
});

/** trailers.js, with a player that answers as YouTube's does. */
function trailers(o = {}) {
  const c = clock(), heard = [], dialogs = [], V = {
    routes: {}, route: (n, fn) => { V.routes[n] = fn; }, t: (x) => x, esc: String, toast() {}, icon: (x) => x, empty: (a) => '<h2>' + a + '</h2>', failed: () => 'again', inList: () => false, tm: String, ls: { get: () => null, set() {} }, keptBack: (x) => (o.kept || []).includes(x.k),
    entry: (k) => films(40).find((x) => x.k === k), tvMode: false, watch: o.watch || { it: null }, player: o.player,
    $: (sel, el) => (sel === 'dialog[open]' ? null : el ? el.part(sel) : null), $$: () => [],
    dialog: (d) => new Promise((done) => { const el = element(); dialogs.push({ ...d, el, open: true }); const me = dialogs[dialogs.length - 1]; if (d.onOpen) d.onOpen(el, (v) => { me.open = false; done(v); }); }),
    api: (u) => { const r = {}; decodeURIComponent(u.split('k=')[1]).split(',').forEach((k) => { r[k] = { v: ('vid' + k + 'xxxxxxxxxxx').slice(0, 11) }; }); return Promise.resolve(r); },
  };
  const window = { addEventListener: (t, fn) => { if (t === 'message') heard.push(fn); }, removeEventListener: (t, fn) => { const i = heard.indexOf(fn); if (i >= 0) heard.splice(i, 1); }, pageYOffset: 0 };
  const document = { hidden: false, body: element(), documentElement: element(), addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(js('trailers.js'), { window, document, V, S: { data: { hidden: [], progress: {} }, movies: films(40), shows: [], profile: { kids: !!o.kids }, settings: {} }, location: { origin: 'http://tv.test' }, setTimeout: c.setTimeout, clearTimeout: c.clear, Date: c.Date, Math, console, encodeURIComponent, decodeURIComponent, Promise });
  const say = (fr, d, origin) => heard.slice().forEach((fn) => fn({ origin: origin || 'https://www.youtube-nocookie.com', source: fr.contentWindow, data: JSON.stringify(d) }));
  return { V, c, dialogs, say, window, heard, document };
}
const PLAYS = { event: 'onStateChange', info: 1 }, ENDS = { event: 'onStateChange', info: 0 }, CANT = { event: 'onError', info: 150 };
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('a title’s trailer closes at its end, and what played small in the corner goes on', async () => {
  const v = { paused: false, ended: false, pause() { this.paused = true; }, play() { this.paused = false; } }, it = { k: 'a' };
  const t = trailers({ watch: { it }, player: { video: v } });
  t.V.playTrailer('abcdefghijk', 'Quiet Harbour');
  assert.strictEqual(v.paused, true, 'not two sounds at once');
  const d = t.dialogs[0], fr = d.el.part('.trl-frame');
  t.say(fr, ENDS, 'https://evil.test');
  t.say(fr, ENDS);
  assert.strictEqual(d.open, true, 'over before it began is YouTube getting ready');
  t.say(fr, PLAYS); t.say(fr, ENDS);
  await settle();
  assert.strictEqual(d.open, false);
  assert.strictEqual(v.paused, false);
  assert.strictEqual(t.heard.length, 0);
});
test('a child’s trailer has no way out to YouTube', () => {
  const kid = trailers({ kids: true }), big = trailers();
  kid.V.playTrailer('abcdefghijk', 'A'); big.V.playTrailer('abcdefghijk', 'A');
  const box = /sandbox="([^"]*)"/.exec(kid.dialogs[0].body);
  assert.ok(box && /allow-scripts/.test(box[1]) && !/popups|top-navigation/.test(box[1]));
  assert.ok(!/sandbox/.test(big.dialogs[0].body));
});
test('the Trailers page goes on by itself, passes over one that can’t be shown, and turns the sound on without starting again', async () => {
  const t = trailers(), view = element();
  t.V.routes.trailers(view, { q: { get: () => null } });
  await settle();
  const vid = view.part('.trl-vid'), fr = vid.part('.trl-frame'), now = () => /embed\/vid(m\d+)x/.exec(vid.innerHTML)[1];
  assert.strictEqual(now(), 'm0');
  t.say(fr, PLAYS); t.say(fr, ENDS);
  assert.strictEqual(now(), 'm1');
  t.say(fr, CANT);
  assert.strictEqual(now(), 'm2');
  t.say(fr, PLAYS);
  const was = vid.innerHTML, b = element();
  vid.innerHTML = was + ' ';
  b.dataset = { a: 'sound' };
  view.say('click', { target: { closest: () => b } });
  assert.strictEqual(vid.innerHTML, was + ' ', 'not drawn again');
  assert.deepStrictEqual(fr.contentWindow.said.filter((x) => x.func).map((x) => x.func), ['unMute', 'setVolume']);
  // (Nobody there: a dozen more, and that's it.)
  for (let i = 0; i < 20; i++) { t.say(fr, PLAYS); t.say(fr, ENDS); await settle(); }
  assert.strictEqual(now(), 'm14');
});
test('the Trailers page doesn’t begin with what’s behind the parental lock', async () => {
  const t = trailers({ kept: ['m0', 'm1'] }), view = element();
  t.V.routes.trailers(view, { q: { get: () => null } });
  await settle();
  assert.match(view.part('.trl-vid').innerHTML, /embed\/vidm2x/);
});
test('the Trailers page pauses what plays small in the corner only while its own sound is on', async () => {
  const v = { paused: false, ended: false, pause() { this.paused = true; }, play() { this.paused = false; } };
  const t = trailers({ watch: { it: { k: 'a' } }, player: { video: v } }), view = element(), b = element();
  t.V.routes.trailers(view, { q: { get: () => null } });
  await settle();
  assert.strictEqual(v.paused, false, 'without sound: no reason to');
  b.dataset = { a: 'sound' };
  const press = () => view.say('click', { target: { closest: () => b } });
  press();
  assert.strictEqual(v.paused, true);
  press();
  assert.strictEqual(v.paused, false);
  press();
  t.V.pageCleanup();
  assert.strictEqual(v.paused, false, 'and it goes on when the page is left');
});
test('on the Trailers page a swipe that moved the page isn’t one for the next trailer', async () => {
  const t = trailers(), view = element();
  t.V.routes.trailers(view, { q: { get: () => null } });
  await settle();
  const stage = view.part('.trl-stage'), vid = view.part('.trl-vid'), now = () => /embed\/vid(m\d+)x/.exec(vid.innerHTML)[1];
  const swipe = (moved) => { stage.say('touchstart', { touches: [{ clientY: 500 }] }); t.window.pageYOffset += moved; stage.say('touchend', { changedTouches: [{ clientY: 300 }] }); };
  swipe(190);
  assert.strictEqual(now(), 'm0');
  swipe(0);
  assert.strictEqual(now(), 'm1');
});

test('the moving background isn’t drawn behind a film, and rests when nothing is touched', async () => {
  const s = css('p27.css');
  assert.match(s, /body\.watching #ambient \{ display: none; \}/);
  assert.match(s, /\.at-rest #ambient \.amb \{ animation-play-state: paused; \}/);
  const c = clock(), heard = {}, root = element(), document = { documentElement: root, body: element(), getElementById: () => null, createElement: element, addEventListener() {} };
  vm.runInNewContext(slice(js('motion.js'), '// ---------------------------------------------------------------- the background', '\n})();') + '\n})();', { window: { addEventListener: (t, fn) => { heard[t] = fn; } }, document, setInterval: c.setInterval, setTimeout: c.setTimeout, Date: c.Date });
  await c.run(30e3);
  assert.ok(!root.cls.has('at-rest'));
  heard.scroll();
  await c.run(40e3);
  assert.ok(!root.cls.has('at-rest'));
  await c.run(30e3);
  assert.ok(root.cls.has('at-rest'));
  heard.touchstart();
  assert.ok(!root.cls.has('at-rest'));
});

test('the guide’s rows are as high as its letters need', () => {
  const of = (px, w) => { const o = vm.runInNewContext('(function () {' + slice(js('guide.js'), 'var phone = ', 'var dayOff') + 'return [ROW, PX]; })()', { window: { innerWidth: w || 1920 }, document: { documentElement: {} }, getComputedStyle: () => ({ fontSize: px + 'px' }), Math, parseFloat }); return [o[0], o[1]]; };
  assert.deepStrictEqual([of(16), of(24), of(16, 390), of(24, 390)], [[64, 6], [64, 6], [64, 3.5], [64, 3.5]]);
  assert.deepStrictEqual([of(36), of(32), of(27.6)], [[96, 9], [85, 8], [74, 6.9]]);
  const s = css('pages.css');
  assert.match(s, /\.g-ch \{[^}]*height: var\(--gr, 64px\)/);
  assert.match(s, /\.gp \{[^}]*height: calc\(var\(--gr, 64px\) - 4px\)/);
  // (A TV without variables has the height it had.)
  const old = require('../lib/cssfallbacks').cssFallbacks(fs.readFileSync(path.join(__dirname, '..', 'web', 'css', 'pages.css'), 'utf8'));
  assert.match(old, /\.g-ch \{[^}]*height: 64px; height: var\(--gr, 64px\)/);
});
test('with larger text the guide’s buttons stay on a TV’s screen, and the player’s don’t lie on each other', () => {
  assert.match(css('p29.css'), /html\.tv \.view-guide \.page-tools \{ min-width: 0; max-width: 100%; \}/);
  const s = css('playerui.css');
  assert.match(s, /html\.tv \.vp-row \.vz\[data-z=row-left\] \{ flex: 0 1 auto; min-width: 0; \}/);
  assert.match(s, /\[data-a=gear\] \{ flex: 0 1 auto; min-width: 3\.1rem; \}/);
});
test('a window that’s wide and low has more in it than a title’s picture', () => {
  assert.match(css('p29.css'), /@media \(max-width: 760px\) and \(max-height: 520px\) \{[^@]*\.tp-bg \{ aspect-ratio: auto; height: 42vh; \}/);
});

test('channels whose language nobody knows are in the guide when there are no others', () => {
  const src = slice(js('guide.js'), '  var chans = pool.filter(', '  // ?kind=sport');
  const run = (pool, mine) => Array.from(vm.runInNewContext('(function () {' + src + 'return chans.map(function (c) { return c.k; }); })()', { pool, mine, onlyEpg: true, langOk: (c) => (c.lg || []).includes('sq') }));
  assert.deepStrictEqual(run([{ k: 'a', E: 1 }, { k: 'b', E: 1, lg: ['sq'] }, { k: 'c', lg: ['sq'] }]), ['b']);
  assert.deepStrictEqual(run([{ k: 'a', E: 1 }, { k: 'c' }]), ['a']);
});

test('a small phone: the video’s buttons shrink rather than leave the screen', () => {
  const s = css('p29.css');
  assert.match(s, /#player-layer\.dock \.vp-row \.vz\[data-z=row-left\] \{ flex: none; \}/);
  assert.match(s, /#player-layer\.dock \.vp-row \.vz > \.pbtn \{ flex: 0 1 auto; min-width: 31px; \}/);
});
test('signing in on a phone on its side: the page begins at its top, not above the screen', () => {
  for (const f of ['login.html', 'setup.html']) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'web', f), 'utf8');
    assert.match(s, /body \{ height: auto; min-height: 100%; \}\n  main, form, #pair \{ margin: auto; \}/, f);
  }
});
