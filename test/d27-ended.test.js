'use strict';
// 3.1.1: when a video ends: the next one starts, a file cut short isn't a film watched, and a series goes on after a new
// catalogue has come.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const turn = () => new Promise((r) => setImmediate(r));
/** One `name = function …;` (or function name() {…}) out of a file, as it's written there. */
const fn = (src, head) => { const i = src.indexOf(head); assert.ok(i >= 0, head); const j = src.indexOf('\n}', i); return src.slice(i, j + 2) + (src[j + 2] === ';' ? ';' : '') + '\n'; };
const player = read('web/js/player.js'), watch = read('web/js/watch.js'), store = read('web/js/store.js');

// ---------------------------------------------------------------- a file cut short
/** A player on one video of `length` seconds; at(s): it has played on to there, in quarter seconds. */
function playing(o = {}) {
  let now = 1e6;
  const on = {}, did = [];
  const V = { en: (x) => x, crumb() {}, $: () => ({ setAttribute() {}, classList: { add() {}, remove() {}, contains: () => true }, hasAttribute: () => false }), icon: () => '', t: (x) => x };
  const ctx = vm.createContext({ PP: {}, V, S: { nowPlaying: null }, document: {}, clearTimeout() {}, setTimeout() {}, Math, isFinite, Error, Date: { now: () => now } });
  vm.runInContext(/Object\.defineProperty\(PP, 'position'[^\n]*\n/.exec(player)[0] + fn(player, 'PP._heard = ') + fn(player, 'PP._saveProgress = ') + fn(player, 'PP._over = ') + fn(player, 'PP._bindVideo = '), ctx);
  const v = { addEventListener: (n, f) => { (on[n] = on[n] || []).push(f); }, currentTime: 0, paused: false, ended: false, playbackRate: 1 };
  const fire = (n) => (on[n] || []).forEach((f) => f());
  const p = Object.assign(Object.create(ctx.PP), { host: {}, el: { classList: { add() {}, remove() {}, contains: () => true } }, video: v, vod: true, started: true, base: 0, duration: 150, alt: -1, it: { k: 'f', t: 'movie' }, _altsLeft: o.others || [],
    _tick() {}, _wake() {}, _wakeLock() {}, _keepPlace() {}, _idlePause() {}, _mediaPos() {}, _notWatching() {}, _menuRefresh() {}, _idleArm() {}, _msg() {},
    _fatal: (e) => did.push('again from ' + Math.round(p.position)), _failed: (e) => did.push('another copy from ' + Math.round(p.position)), _brokenOff: (a, b) => did.push('cut off at ' + Math.round(a) + ' of ' + b), onEnded: () => did.push('finished') });
  V.saveProgress = (it, pos, dur, final) => { p.saved = [Math.round(pos), !!final]; };
  p._bindVideo(v);
  p._playedTo = { v, p: 0, at: now };
  p.at = (s) => { while (v.currentTime < s) { now += 250; v.currentTime = Math.min(s, v.currentTime + 0.25); fire('timeupdate'); } };
  p.move = (s) => { v.seeking = true; v.currentTime = s; v.seeking = false; fire('seeking'); };
  /** What a browser does when there's no more to play: to the end of the length the file says it has. */
  p.over = () => { v.currentTime = p.duration; v.ended = v.paused = true; fire('timeupdate'); fire('pause'); fire('ended'); };
  /** Started once more, from `s`. */
  p.restart = (s) => { v.currentTime = s; v.ended = v.paused = false; p._stoppedAt = null; p._playedTo = { v, p: s, at: now }; };
  p.did = did; p.v = v;
  return p;
}

test('a file that breaks off at 1:00 of 2:30: from there once more, then its other copy — never "finished"', () => {
  const p = playing({ others: [0] });
  p.at(60); p.over();
  assert.deepStrictEqual(p.did, ['again from 60']);
  assert.deepStrictEqual(p.saved, [60, false], 'its place, not its end');
  p.restart(60); p.over();
  assert.deepStrictEqual(p.did.slice(1), ['another copy from 60']);
  // The other copy has all of it.
  p.alt = 0; p._altsLeft = []; p.restart(60); p.at(149.9); p.over();
  assert.deepStrictEqual(p.did.slice(2), ['finished']);
});

test('…and with no other copy that’s what is said, its place kept', () => {
  const p = playing();
  p.at(60); p.over(); p.restart(60); p.over();
  assert.deepStrictEqual(p.did, ['again from 60', 'cut off at 60 of 150']);
  assert.deepStrictEqual(p.saved, [60, false]);
});

test('a real end is one: played to it, gone to it by hand, faster, or begun again further on by a conversion', () => {
  let p = playing(); p.at(149.8); p.over(); assert.deepStrictEqual(p.did, ['finished']);
  p = playing(); p.at(20); p.move(145); p.at(149.8); p.over(); assert.deepStrictEqual(p.did, ['finished']);
  p = playing(); p.at(20); p.move(149.9); p.over(); assert.deepStrictEqual(p.did, ['finished']);
  p = playing(); p.v.playbackRate = 2; p.at(149); p.over(); assert.deepStrictEqual(p.did, ['finished']);
  // (Its video starts at 0 again, and its place moves on without a "seeking".)
  p = playing(); p.at(20); p.base = 100; p.v.currentTime = 0; p.at(49.8); p.v.currentTime = 50; p.over = null; assert.ok(!p._stoppedAt); assert.strictEqual(Math.round(p.position), 150);
});

// ---------------------------------------------------------------- the next episode
/** store.js' episodes and what's played after one, with a server that answers `eps` (or fails). */
function series(o = {}) {
  const S = { epsByShow: new Map(), byKey: new Map(), extra: new Map(), profile: { id: 'p' } };
  const net = { eps: [1, 2, 3, 4, 5].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's', s: 1, e })), asked: 0 };
  const V = { entry: (k) => S.byKey.get(k) || S.extra.get(k) || null, api: () => { net.asked++; return net.eps ? Promise.resolve(net.eps.slice()) : Promise.reject(new Error('no')); }, progressOf: () => null, on() {}, watch: {} };
  const ctx = vm.createContext({ V, S, viaServer: false, Promise, Map, encodeURIComponent, Math });
  vm.runInContext(store.slice(store.indexOf('var epsKept'), store.indexOf('/** The entry of something another screen')) + 'V.showOf = function (it) { return it && it.sk ? V.entry(it.sk) : null; };\n' + fn(store, 'V.nextEpisode = '), ctx);
  /** A new catalogue: every series a new entry. */
  const fresh = () => { S.byKey = new Map([['s', { k: 's', t: 'show', x: 1 }]]); S.epsByShow = new Map(); };
  fresh();
  return { V, S, net, fresh, ctx };
}

test('a new catalogue in the middle of an episode: there is still a next one', async () => {
  const x = series();
  await x.V.loadEpisodes(x.V.entry('s'));
  const ep = x.V.entry('e2');
  assert.strictEqual(x.V.nextEpisode(ep).k, 'e3');
  x.fresh();
  assert.strictEqual(x.V.nextEpisode(ep).k, 'e3');
  x.S.byKey.clear(); // (the series has another key now)
  assert.strictEqual(x.V.nextEpisode(ep).k, 'e3');
  x.S.profile = { id: 'q' }; // (somebody else's: what they may see is asked for)
  assert.strictEqual(x.V.nextEpisode(ep), null);
});

test('shuffle: none known for a moment isn’t the answer from then on', () => {
  const x = series(), src = read('web/js/playprefs.js');
  const i = src.indexOf('  var pick = function (cur, list)'), j = src.indexOf("  V.on('playing'", i);
  vm.runInContext('(function () { var listOf = function (show) { return V.episodesOf(show.k); };\n' + src.slice(i, j) + '})();', x.ctx);
  x.V.watch.shuffle = { sk: 's', played: {}, next: {} };
  const ep = { k: 'e1', sk: 's', t: 'episode', s: 1, e: 1 };
  assert.strictEqual(x.V.nextEpisode(ep), null);
  x.V.entry('s')._eps = x.net.eps;
  const n = x.V.nextEpisode(ep);
  assert.ok(n && n.k !== 'e1');
  assert.strictEqual(x.V.nextEpisode(ep), n, 'and then it stays');
});

/** watch.js' end of an episode, on top of that. */
function ending(x) {
  const said = [], p = { host: {}, el: { contains: () => false }, token: 1, video: { paused: true, ended: true, pause() {} }, _msg: (m) => said.push(m ? m.title : ''), };
  Object.assign(x.V, { player: p, $: () => null, t: (s) => s, pref: () => undefined, epLabel: (e) => e.k, upNext: (it) => x.V.nextEpisode(it), showEpisodeEnd: (it, nx, o) => said.push(nx ? 'next ' + nx.k : o.unsure ? 'could not be read' : 'the last one') });
  const timers = [];
  Object.assign(x.ctx, { setTimeout: (f, ms) => timers.push(f), document: { hidden: false, activeElement: null }, Date });
  vm.runInContext(fn(watch, 'V.onEnded = ') + fn(watch, 'V.lastOne = ') + fn(watch, 'V.stillHere = ').split('\n')[0] + '\n' + fn(watch, 'V.asksNext = ').split('\n')[0] + '\n' + fn(watch, 'V.autoNext = ') + fn(watch, 'V.askStillWatching = '), x.ctx);
  return { said, p, timers };
}

test('"the last episode" is only said once the server has been asked', async () => {
  const x = series(), e = ending(x);
  const end = async (k) => { e.said.length = 0; x.V.watch.it = { k, sk: 's', t: 'episode', s: 1, e: +k[1] }; x.V.onEnded(e.p); for (let i = 0; i < 6; i++) await turn(); return e.said.slice(-1)[0]; };
  assert.strictEqual(await end('e2'), 'next e3', 'not read yet: read then');
  assert.strictEqual(x.net.asked, 1);
  assert.strictEqual(await end('e5'), 'the last one');
  assert.strictEqual(x.net.asked, 2, 'asked again: there may be a new one');
  x.net.eps.push({ k: 'e6', t: 'episode', sk: 's', s: 1, e: 6 });
  assert.strictEqual(await end('e5'), 'next e6');
  x.net.eps = null;
  assert.strictEqual(await end('e6'), 'the last one', 'can’t be asked, and it was the last');
  const y = series(), f = ending(y);
  y.net.eps = null; y.V.watch.it = { k: 'e2', sk: 's', t: 'episode', s: 1, e: 2 };
  y.V.onEnded(f.p); for (let i = 0; i < 6; i++) await turn();
  assert.strictEqual(f.said.pop(), 'could not be read', 'nothing known: nothing claimed');
  // Something else plays by the time it answers.
  const z = series(), g = ending(z);
  z.V.watch.it = { k: 'e2', sk: 's', t: 'episode', s: 1, e: 2 }; z.V.onEnded(g.p); g.p.token++;
  for (let i = 0; i < 6; i++) await turn();
  assert.deepStrictEqual(g.said, ['Finding the next episode…']);
});

test('"Are you still watching?": after an hour and a half of episodes, not after three of seven minutes; and in front', () => {
  const x = series(), e = ending(x), did = [];
  Object.assign(x.V, { playUpNext: (n) => did.push(n), ls: { session: () => null }, remotePush() {}, hideEndCard: () => did.push('card gone') });
  x.V.watch.auto = 0; x.V.watch.lastTouch = Date.now();
  for (let i = 0; i < 9; i++) x.V.autoNext('n');
  assert.deepStrictEqual(did, Array(9).fill('n'));
  x.V.watch.lastTouch = Date.now() - 91 * 60e3; did.length = 0;
  x.V.autoNext('n');
  assert.deepStrictEqual(did, ['card gone']);
  assert.match(e.said.pop(), /^Are you still watching/);
  // Nobody can see the page: three, as before.
  x.V.watch.lastTouch = Date.now(); x.V.watch.auto = 1; x.ctx.document.hidden = true; did.length = 0;
  x.V.autoNext('n'); x.V.autoNext('n');
  assert.deepStrictEqual(did, ['n', 'card gone']);
});

test('the countdown goes by the clock, also behind another window, and takes the card away', () => {
  let now = 5e6; const ticks = [], did = [];
  const label = { textContent: '' }, card = { hidden: true, innerHTML: '', className: 'vp-end', contains: () => false };
  const V = { t: (s, v) => s.replace('{left}', v && v.left), esc: (s) => s, on() {}, pref: () => undefined, epLabel: () => '', art: () => '', icon: () => '', fmtLen: () => '', device: {}, showOf: () => null, episodesOf: () => [], entry: () => null, watch: {}, player: { host: {}, el: { contains: () => false }, video: { addEventListener() {} } },
    $: (s) => (s === '.vp-end' ? card : s === '.ve-c' ? label : null), autoNext: () => did.push(card.hidden ? 'next, card gone' : 'next, card there') };
  const ctx = vm.createContext({ V, S: { epsByShow: new Map() }, document: { hidden: true, activeElement: null }, setInterval: (f) => ticks.push(f), clearInterval() {}, Math, Date: { now: () => now }, encodeURIComponent });
  vm.runInContext(read('web/js/endcard.js'), ctx);
  const it = V.watch.it = { k: 'e1', t: 'episode', sk: 's' };
  V.showEpisodeEnd(it, { k: 'e2', t: 'episode', n: 'Two' }, { count: 5 });
  assert.match(label.textContent, /in 5 s/);
  now += 2000; ticks[0](); assert.match(label.textContent, /in 5 s|in 3 s/);
  V.watch.side = 'episodes'; now += 60000; ticks[0](); assert.deepStrictEqual(did, [], 'choosing an episode: it waits');
  V.watch.side = null; now += 1000; ticks[0](); assert.deepStrictEqual(did, []);
  now += 60000; ticks[0](); // (the next word from the timer is a minute late)
  assert.deepStrictEqual(did, ['next, card gone']);
});

test('the end-of-film cards: a size of their own, no title written in the picture, and a tall card can be scrolled', () => {
  const css = read('web/css/p15.css');
  const rule = (s) => css.slice(css.indexOf('\n' + s + ' {') + 1).split('}')[0];
  assert.doesNotMatch(rule('.ve-card .ve-p'), /aspect-ratio/);
  assert.match(rule('.ve-card .ve-p'), /height: 12\.75rem/);
  assert.doesNotMatch(rule('.vp-end'), /align-items: center/);
  assert.match(rule('.ve-box'), /margin: auto 0/);
  assert.doesNotMatch(read('web/js/endcard.js'), /card-tt|data-title/);
});

test('no part of the player is written twice: the second would take the first one’s place without a word', () => {
  const all = fs.readdirSync(path.join(__dirname, '../web/js')).map((f) => read('web/js/' + f)).join('\n').match(/^PP\.\w+ = function/gm);
  assert.deepStrictEqual(all.filter((x, i) => all.indexOf(x) !== i), []);
});
