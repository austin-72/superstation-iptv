'use strict';
// 3.4.0: the older part of the player: pauses, keys, the lock screen, the sleep timer, pictures on the seek bar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const was = process.env.NODE_TEST_CONTEXT; delete process.env.NODE_TEST_CONTEXT;
const { house, until } = require('./n310-connections.test.js'); // (its pretend provider and household, without its tests)
if (was) process.env.NODE_TEST_CONTEXT = was;

test('an account of one, a film the relay keeps: a picture over the seek bar, from the relay’s disk, without another connection', { timeout: 90000, skip: !hasFfmpeg && 'needs ffmpeg' }, async () => {
  const h = await house({ u1: 1 }, 'refuse', { relay: true });
  try {
    const u = h.prov.of('u1'), film = h.film('u1', 'A');
    const at = (t, x = '') => h.a.api('GET', `/api/frame/${film.k}?t=${t}&w=240&alt=-1${x}`);
    await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: { k: film.k, n: film.n, alt: -1 } });
    const { url } = (await h.a.api('POST', '/api/play/reach', { k: film.k, origin: h.base })).body;
    let got = 0, over = false;
    const s = http.get(url, (r) => { r.on('data', (d) => { got += d.length; }); r.on('close', () => { over = true; }); });
    assert.ok(await until(() => got > 200000));
    // (Most of it isn't here yet: none there for now, which the page takes as "ask again later", and nothing fetched for it.)
    assert.ok(await until(async () => (await at(50)).status === 200, 15000), 'refused');
    const none = await at(50);
    assert.strictEqual(none.headers.get('x-frame'), 'busy');
    assert.deepStrictEqual([u.peak, u.log], [1, []]);
    assert.strictEqual(over, false);
    h.prov.slow(400000);
    assert.ok(await until(async () => /^image\/jpeg/.test((await at(50)).headers.get('content-type')), 30000), 'a picture once it’s there');
    assert.strictEqual((await at(22)).status, 200);
    assert.deepStrictEqual([u.peak, u.log], [1, []], 'over the one connection');
    s.destroy();
  } finally { if (process.env.SAY) console.log(h.out(), h.relaySaid && h.relaySaid()); h.close(); }
});

// ---------------------------------------------------------------- the whole player, with its page, clock and network pretended
const src = read('web/js/player.js'), watch = read('web/js/watch.js');
const slice = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const turn = () => new Promise((r) => setImmediate(r));
const rig = new Function('vm', 'src', 'assert', 'turn', slice(read('test/n310-player.test.js'), 'function rig(', '\nconst plays') + '\nreturn rig;')(vm, src, assert, turn);
const plays = (p, v) => { v.paused = false; v.readyState = 4; v.fire('playing'); };
const answers = (u, b) => (/sources/.test(u) ? { sources: [{ alt: -1 }] } : /reach/.test(u) ? { kind: 'hls', relay: true, mse: true, url: 'https://relay/e/1', alt: b.alt } : /play.session/.test(u) ? { sessionId: 's', url: '/x' } : {});
const channel = { k: 'c1', t: 'live', n: 'News', u: 'http://p/1.ts' }, film = { k: 'f1', t: 'movie', n: 'Film', u: 'http://p/1.mkv', d: 6000 };
async function playing(it, o = {}) {
  const r = rig({ api: answers, play: plays, ...o }), v = r.video;
  r.loads = 0; const load = r.p.load; r.p.load = function (x, q) { r.loads++; r.last = q; return load.call(this, x, q); };
  Object.assign(v, { ended: false, error: null, pauses: 0, pause() { this.paused = true; this.pauses++; } });
  r.osds = []; r.p.osd = (x) => r.osds.push(x);
  r.p.load(it, {}); await r.run(5000);
  assert.ok(r.p.started); r.loads = 0;
  return r;
}
const buffered = (v, to) => { v.buffered = { length: 1, start: () => 0, end: () => to }; };

test('a channel or a film that breaks off while it’s paused is left alone, and picked up when it’s played again', async () => {
  for (const it of [channel, film]) {
    const r = await playing(it), v = r.video;
    v.pause(); v.currentTime = 40; buffered(v, 41);
    r.p._fatal(new Error('The stream ended.')); r.p._fatal(new Error('again'));
    await r.run(8 * 3600e3);
    assert.strictEqual(r.loads, 0, it.t + ': it played by itself, hours later');
    assert.ok(r.p.started && !r.reports.length);
    v.paused = false; r.p._goOn();
    await r.run(5000);
    assert.strictEqual(r.loads, 1); assert.ok(r.p.started && !v.paused);
    if (it === film) assert.strictEqual(r.last.startAt, 40, 'from where it was');
  }
});
test('a film paused one evening and gone on with the next: a new address for it, not the old one that isn’t good any more', async () => {
  const r = await playing(film), v = r.video, via = r.p.attempt.via;
  const asks = () => r.asked.filter((x) => /reach/.test(x[1])).length, n = asks();
  v.pause(); v.currentTime = 40;
  await r.run(20 * 3600e3);
  r.p._fatal(new Error('A network error stopped playback.'));
  v.paused = false; r.p._goOn(); await r.run(1000);
  assert.strictEqual(asks(), n + 1); assert.ok(r.p.started && !r.last.only); assert.strictEqual(r.p.attempt.via, via); assert.strictEqual(r.last.startAt, 40);
  r.p._fatal(new Error('A network error stopped playback.')); await r.run(4000);
  assert.ok(r.last.only, 'a moment later: the same one again, as before');
});
test('what’s still here of it plays first, and the rest is asked for as that runs out', async () => {
  const r = await playing(channel), v = r.video;
  v.pause(); v.currentTime = 40; buffered(v, 70);
  r.p._fatal(new Error('The stream ended.'));
  v.paused = false; r.p._goOn();
  await r.run(10000);
  assert.strictEqual(r.loads, 0); assert.ok(r.p._brokeOff.go);
  const b = slice(src, "v.addEventListener('waiting'", '\n'); // (as its end comes)
  assert.match(b, /b && b\.go && v === self\.video && !v\.seeking\) \{ self\._brokeOff = null; return self\._fatal\(b\.err, self\.vod \? self\.position : 0\); \}/);
});
test('paused, and started again where it is (a jump in a conversion, another size): paused still once it’s there', async () => {
  const r = await playing(film), v = r.video;
  v.pause();
  r.p.load(film, { quiet: true, alt: -1, startAt: 900 });
  await r.run(5000);
  assert.ok(r.p.started && v.paused);
  v.paused = false;
  r.p.load(film, { quiet: true, alt: -1, startAt: 1200 });
  await r.run(5000);
  assert.ok(r.p.started && !v.paused, 'playing: it goes on');
  v.pause();
  r.p.load({ ...film, k: 'f2' }, {});
  await r.run(5000);
  assert.ok(r.p.started && !v.paused, 'another film plays');
});
test('a programme from the archive moved along while it’s paused stays paused', async () => {
  const r = await playing(film), v = r.video;
  v.pause(); r.p.load({ ...film, k: 'f3' }, { hold: true, startAt: 60 }); await r.run(5000);
  assert.ok(r.p.started && v.paused);
  const got = [], V = { catchup: { entryFor: (it, prog, o) => ({ from: o }) }, play: (x, o) => got.push(o.startAt + ' ' + !!o.hold), entry: (k) => k };
  const p = { started: true, position: 0, video: { paused: true } };
  vm.runInNewContext(slice(watch, '  p.onCatchupSeek = function', '  p.onBackToLive') + slice(watch, 'V.playCatchup = function', '\n};\n') + '\n};', { V, p, Math });
  p.onCatchupSeek({ catchupOf: 'c', prog: { s: 0 } }, 90); p.video.paused = false; p.onCatchupSeek({ catchupOf: 'c', prog: { s: 0 } }, 120);
  assert.deepStrictEqual(got, ['90 true', '120 false']);
});
test('an archive that goes by the minute: on to the place asked for as soon as it’s here, unless it was moved meanwhile', () => {
  const run = (o = {}) => {
    let now = 1e6, T = null, here = 5; const ctx = { PP: {}, Date: { now: () => now }, setInterval: (f) => { T = f; return 1; }, clearInterval: () => { T = null; } };
    vm.runInNewContext(slice(src, 'PP._moveUp = function', '\n};\n') + '\n};', ctx);
    const v = { currentTime: 0 }, p = { ...ctx.PP, token: 1, started: true, video: v, _seekAt: 7, _has: (t) => t < here };
    p._moveUp(40);
    for (let i = 0; i < (o.for || 40) && T; i++) { now += 250; v.currentTime += 0.25; here += 2; if (o.at === i) p._seekAt = 9; T(); }
    return [Math.round(v.currentTime), !!T];
  };
  assert.deepStrictEqual(run(), [40, false]);
  assert.ok(run({ at: 3 })[0] < 3, 'left where the viewer put it');
  assert.ok(src.includes('if (rel > 0 && self.vod) { self._seekOnMeta(rel); self._moveUp(rel); }'));
});
test('Pause pressed while it’s still on its way counts, and pressed again doesn’t', async () => {
  const r = await playing(film), v = r.video;
  r.p.load(film, { quiet: true, alt: -1, startAt: 900 });
  r.p.togglePlay();
  await r.run(5000);
  assert.ok(r.p.started && v.paused); assert.ok(r.osds.includes('Paused'));
  v.paused = false;
  r.p.load(film, { quiet: true, alt: -1, startAt: 1200 });
  r.p.hold(true); r.p.hold(true); r.p.hold(false); // (a remote's own two keys)
  await r.run(5000);
  assert.ok(r.p.started && !v.paused);
});
test('the screen is let go of when it was given too late: paused by then', async () => {
  let give; const gone = [];
  const ctx = { PP: {}, navigator: { wakeLock: { request: () => new Promise((ok) => { give = ok; }) } } };
  vm.runInNewContext(slice(src, 'PP._wakeLock = function', '\n};\n') + '\n};', ctx);
  const p = { ...ctx.PP };
  p._wakeLock(true); p._wakeLock(false);
  give({ addEventListener() {}, release() { gone.push(1); } }); await turn();
  assert.strictEqual(gone.length, 1); assert.ok(!p._lock);
});
test('a file without sound the browser can decode is found out after the sound is put on, too', () => {
  const run = (v, steps) => {
    const PP = {}, later = []; let got;
    new Function('PP', 'S', 'V', 'setTimeout', slice(src, 'PP._checkSound = function', '\n};\n') + '\n};')(PP, { settings: { ffmpeg: true } }, { mbSupported: () => false, t: (s) => s, ls: { get: () => 0, set() {} } }, (f) => later.push(f));
    PP._checkSound.call({ attempt: { via: 'direct', kind: 'native' }, video: v, token: 1, vod: true, it: {}, position: 1, osd() {}, load: (it, o) => { got = o.force; } });
    steps.forEach((s) => { Object.assign(v, s); v.currentTime += 4; const f = later.shift(); if (f) f(); });
    return got;
  };
  assert.strictEqual(run({ currentTime: 0, muted: true, webkitAudioDecodedByteCount: 0 }, [{}, { muted: false }, {}]), 'remux');
  assert.strictEqual(run({ currentTime: 0, muted: true, webkitAudioDecodedByteCount: 0 }, [{}, { muted: false }]), undefined, 'put on a moment ago: nothing decoded yet');
  assert.strictEqual(run({ currentTime: 0, paused: true, webkitAudioDecodedByteCount: 0 }, [{}, { paused: false }, {}]), 'remux');
  assert.strictEqual(run({ currentTime: 0, webkitAudioDecodedByteCount: 9 }, [{}, {}]), undefined);
});
test('mpegts.js’s worker address is let go of with the channel', () => {
  const gone = [], ctx = { PP: {}, V: { emit() {}, $$: () => [], api: () => Promise.resolve() }, URL: { revokeObjectURL: (u) => gone.push(u) }, clearInterval() {} };
  vm.runInNewContext(slice(src, 'V.freeTs = function', '\n};\n') + '\n};', ctx);
  const m = { _player_engine: { _transmuxer: { _worker: { objectURL: 'blob:1' } } }, pause() {}, unload() {}, detachMediaElement() {}, destroy() { this._player_engine = null; } };
  ctx.PP._teardownMedia.call({ mts: m, video: { pause() {}, removeAttribute() {}, load() {} }, _dropSeekOnMeta() {} });
  assert.deepStrictEqual(gone, ['blob:1']);
  const lib = read('public/vendor/mpegts.js');
  for (const x of ['.objectURL=', 'this._player_engine=', 'this._transmuxer=', 'this._worker=']) assert.ok(lib.includes(x), 'the library still keeps it there: ' + x);
});
test('sound left off, and a speed kept, are said as the first title starts', async () => {
  const r = rig({ api: answers, play: plays }), notes = [], osds = [];
  r.V.toast = (m, o) => notes.push([m, o && o.action && o.action.label]); r.p.osd = (x) => osds.push(x);
  r.V.pref = (k) => (k === 'speed' ? 1.5 : undefined);
  r.video.muted = true;
  r.p.load(film, {}); await r.run(4000);
  r.p.load({ ...film, k: 'f2' }, {}); await r.run(4000);
  assert.deepStrictEqual(notes, [['The sound is off on this device.', 'Unmute']], 'once a visit');
  assert.deepStrictEqual(osds, ['Speed 1.5×', 'Speed 1.5×']);
});

// ---------------------------------------------------------------- what ends, and the keys
test('the sleep timer’s “End of this video”: credits aren’t skipped to the next one, and nothing is said to be next', () => {
  const skip = { hidden: true, dataset: {}, focus() {} }, up = { hidden: true }, went = [];
  const V = { t: (x) => x, icon: () => '', device: {}, _sleepAt: -1, watch: { it: { t: 'episode' }, skipped: {} }, player: { vod: true, host: {}, video: { playbackRate: 1 }, el: { focus() {} }, markers: { credits: { start: 1100, end: 1200 } }, seek() {} },
    $: (s) => (s === '.vp-skip' ? skip : up), pref: (k) => k === 'autoSkipCredits', upNext: () => ({ k: 'b' }), stillHere() {}, seenToEnd() {}, autoNext: (x) => went.push(x.k), playUpNext: (x) => went.push(x.k), showUpNext: () => went.push('card') };
  vm.runInNewContext(slice(watch, 'V.watchTick = function', '/** What plays after this'), { V, document: {}, Math });
  V.watchTick(1110, 1200); V.watchTick(1190, 1200);
  assert.deepStrictEqual(went, []);
  V._sleepAt = 0; skip.hidden = true; V.watchTick(1110, 1200);
  assert.deepStrictEqual(went, ['b'], 'without the timer, as before');
});
test('“Skip intro” is there again after going back into it; skipped by itself, it isn’t skipped twice', () => {
  for (const auto of [false, true]) {
    const skip = { hidden: true, dataset: {}, focus() {} }, went = [];
    const V = { t: (x) => x, icon: () => '', device: {}, watch: { it: { t: 'episode' }, skipped: {}, upnextDismissed: true }, player: { vod: true, host: {}, video: {}, el: { focus() {} }, markers: { intro: { start: 10, end: 60 } }, seek: (t) => went.push(t) }, $: (s) => (s === '.vp-skip' ? skip : { hidden: true }), pref: (k) => auto && k === 'autoSkipIntro', upNext: () => null, stillHere() {} };
    vm.runInNewContext(slice(watch, 'V.watchTick = function', '/** What plays after this'), { V, document: {}, Math });
    V.watchTick(12, 1200); if (!auto) skip.onclick({ stopPropagation() {} });
    assert.deepStrictEqual(went, [60]);
    V.watchTick(60, 1200); V.watchTick(70, 1200); V.watchTick(20, 1200);
    assert.deepStrictEqual([skip.hidden, went.length], [auto, 1]);
  }
});
function media(it, o = {}) {
  const did = [], p = { vod: !/live|radio/.test(it.t), started: true, position: o.at || 0, osd: (x) => did.push(x), seek: (t) => did.push('to ' + t), chapterBy: (d) => (o.chapters ? (did.push('chapter ' + d), {}) : null) };
  const V = { t: (x) => x, watch: { it }, upNext: () => o.next || null, showOf: () => ({ _eps: [1] }), playUpNext: (x) => did.push('play ' + x.k), zap: (d) => did.push('zap ' + d), prevEpisode: () => o.prev || null,  playPrevEpisode: () => did.push('before') };
  vm.runInNewContext(slice(watch, '  p.onNext = function', '  p.onTap = function'), { V, p });
  return { p, did };
}
test('Next and Previous, on a remote, a keyboard or the lock screen: channels on a channel, episodes in a series', () => {
  let m = media({ t: 'live' }); m.p.onNext(); m.p.onPrev(); assert.deepStrictEqual(m.did, ['zap 1', 'zap -1']); assert.ok(m.p.hasNext());
  m = media({ t: 'episode' }, { next: { k: 'e3' }, prev: { k: 'e1' }, at: 300 }); m.p.onNext(); m.p.onPrev(); assert.deepStrictEqual(m.did, ['play e3', 'to 0', 'From the start']);
  m = media({ t: 'episode' }, { prev: { k: 'e1' }, at: 4 }); m.p.onPrev(); assert.deepStrictEqual(m.did, ['before']);
  m = media({ t: 'movie' }); assert.ok(!m.p.hasNext(), 'a film alone: no such button on the lock screen');
  m.p.onNext(); assert.deepStrictEqual(m.did, ['Nothing comes after this'], 'not “the last episode”');
  m = media({ t: 'movie' }, { chapters: 1, at: 900 }); m.p.onNext(); m.p.onPrev(); assert.deepStrictEqual(m.did, ['chapter 1', 'chapter -1']);
  const PC = {}; vm.runInNewContext(slice(src, '/** The chapter playing now', '// (Called on every "timeupdate"'), { PP: PC });
  const film = (position) => { const to = []; return { ...PC, started: true, it: { k: 'f' }, _chapters: { k: 'f', list: [{ start: 0, title: 'One' }, { start: 600, title: 'Two' }, { start: 1200, title: 'Three' }] }, position, to, seek: (t) => to.push(t), osd() {} }; };
  const go = (pos, d) => { const p = film(pos); p.chapterBy(d); return p.to[0]; };
  assert.deepStrictEqual([go(30, 1), go(700, 1), go(1300, 1), go(700, -1), go(602, -1), go(2, -1)], [600, 1200, undefined, 600, 0, 0]);
  for (const k of ['MediaStop', 'MediaTrackNext', 'MediaTrackPrevious']) assert.match(watch, new RegExp(`k === '${k}'\\) (V\\.closePlayer|p\\.on(Next|Prev))\\(\\)`));
  const set = {}, ms = { setActionHandler: (a, f) => { set[a] = !!f; }, setPositionState() {} };
  const PP = {}; vm.runInNewContext(slice(src, 'PP._mediaSession = function', '/** Where it is, for the lock screen'), { PP, V: { skipLen: () => 10 }, S: { settings: {} }, navigator: { mediaSession: ms }, MediaMetadata: function () {} });
  const at = (has) => { PP._mediaSession.call({ it: { t: 'movie', n: 'F' }, vod: true, onNext() {}, onPrev() {}, hasNext: () => has, _mediaPos() {}, _mediaMeta() {} }); return [set.nexttrack, set.previoustrack]; };
  assert.deepStrictEqual([at(false), at(true)], [[false, false], [true, true]]);
});

test('a film that stands still though it should be playing is picked up; in its last seconds it’s over', () => {
  const body = slice(src, "  setInterval(function () {\n    if (!self.started) return;", '  }, 1000);').replace('  setInterval(function () {', '');
  const run = (pos, o = {}) => {
    let now = 1e6; const did = [], v = { paused: false, currentTime: pos, buffered: { length: 0 }, pause() { this.paused = true; }, ...o.v };
    const self = { started: true, vod: true, it: { k: 'f' }, token: 1, video: v, duration: 6000, get position() { return v.currentTime; }, _tick() {}, _decTick() {}, _statTick() {}, _saveProgress() {}, _accountWatched() {}, _fatal: (e) => did.push(e.message), _over: () => did.push('over') };
    const f = new Function('self', 'V', 'Date', 'document', body).bind(null, self, { en: (x) => x }, { now: () => now }, { hidden: !!o.hidden });
    for (let i = 0; i < (o.secs || 30); i++) { now += 1000; if (o.moves) v.currentTime += 1; f(); }
    return did;
  };
  assert.deepStrictEqual(run(1000), ['The stream stopped.']);
  assert.deepStrictEqual(run(5998.6), ['over']);
  assert.deepStrictEqual(run(1000, { secs: 20 }), [], 'a TV that catches its breath for some seconds');
  assert.deepStrictEqual([run(1000, { moves: 1 }), run(1000, { hidden: 1 }), run(1000, { v: { paused: true } }), run(1000, { v: { seeking: true } }), run(1000, { v: { remote: { state: 'connected' } } })], [[], [], [], [], []]);
});
test('the lock screen says the programme that’s on, and has the series’ picture for an episode without one', () => {
  const PP = {}, ms = {}, V = { on: { t: 'The News' }, epg: { nowNext: () => ({ now: V.on }) }, showOf: () => ({ n: 'A Series', i: 'show.jpg' }), epLabel: () => 'S1:E2' };
  const MediaMetadata = function (x) { Object.assign(this, x); };
  vm.runInNewContext(slice(src, 'PP._mediaMeta = function', 'PP._mediaSession = function'), { PP, V, S: { settings: { brand: { name: 'Home' } } }, navigator: { mediaSession: ms }, window: { MediaMetadata }, MediaMetadata });
  const p = { ...PP, it: { t: 'live', n: 'Channel One' } }, said = () => [ms.metadata.title, ms.metadata.artist];
  p._mediaMeta(); assert.deepStrictEqual(said(), ['The News', 'Channel One']);
  const was = ms.metadata; p._mediaMeta(); assert.strictEqual(ms.metadata, was, 'only when it changes');
  V.on = { t: 'The Weather' }; p._mediaMeta(); assert.deepStrictEqual(said(), ['The Weather', 'Channel One']);
  V.on = null; p._mediaMeta(); assert.deepStrictEqual(said(), ['Channel One', 'Home']);
  p.it = { t: 'episode', n: 'x', et: 'Snow Day' }; p._mediaMeta(); assert.deepStrictEqual(said(), ['Snow Day', 'A Series S1:E2']); assert.strictEqual(ms.metadata.artwork[0].src, 'show.jpg');
});

// ---------------------------------------------------------------- seen before, and left part-way again
test('a film or episode seen before and left part-way again goes on from there; a look at its beginning doesn’t count', () => {
  const store = read('web/js/store.js'), cut = (n) => slice(store, `V.${n} = function`, '\n};') + '\n};';
  const all = new Map([['f', { k: 'f', t: 'movie' }], ...[1, 2, 3].map((e) => ['e' + e, { k: 'e' + e, t: 'episode', sk: 's', s: 1, e }])]), eps = ['e1', 'e2', 'e3'].map((k) => all.get(k));
  const S = { data: { progress: {} } }, now = Date.now();
  const V = { t: (x, v) => x + (v ? ' ' + Object.values(v).join() : ''), entry: (k) => all.get(k), inList: () => false, showOf: () => null, episodesOf: () => eps, epLabel: (e) => e.k, clamp: (x, a, b) => Math.max(a, Math.min(b, x)) };
  vm.runInContext([slice(store, 'V.progressOf = ', 'var pendingProgress'), cut('continueWatching'), cut('nextEpisode'), cut('resumePoint')].join('\n'), vm.createContext({ V, S, Set, Object, Math, Date }));
  const P = S.data.progress, cw = () => Array.from(V.continueWatching(), (x) => x.it.k).join(), at = (k) => V.midway(P[k]);
  P.f = { p: 0, d: 6000, w: true, at: now }; assert.deepStrictEqual([at('f'), V.pctOf('f'), cw()], [false, 1, ''], 'seen');
  P.f = { p: 3000, d: 6000, w: true, at: now }; assert.deepStrictEqual([at('f'), V.pctOf('f'), cw()], [true, 0.5, 'f'], 'half-way through it again');
  P.f = { p: 200, d: 6000, w: true, at: now }; assert.deepStrictEqual([at('f'), cw()], [false, '']);
  P.f = { p: 3000, d: 6000, w: true, at: now - 40 * 86400e3 }; assert.strictEqual(cw(), '', 'not for ever in Continue watching');
  P.f = { p: 200, d: 6000, at: now }; assert.deepStrictEqual([at('f'), cw()], [true, 'f'], 'the first time: as before');
  delete P.f;
  P.e1 = { p: 0, d: 1500, w: true, at: now - 9, sk: 's' }; P.e2 = { p: 0, d: 1500, w: true, at: now - 5, sk: 's' };
  assert.strictEqual(V.resumePoint({}, eps).ep.k, 'e3');
  P.e1 = { p: 800, d: 1500, w: true, at: now, sk: 's' };
  assert.deepStrictEqual([V.resumePoint({}, eps).ep.k, V.resumePoint({}, eps).pos, cw()], ['e1', 800, 'e1']);
  P.e1.p = 60; assert.deepStrictEqual([V.resumePoint({}, eps).ep.k, cw()], ['e2', 'e3'], 'a minute of one seen: on with the next');
  assert.match(watch, /startAt = V\.midway\(p\) &&/);
});

test('a double click on the picture is full screen; not two taps, nor on a button, nor in the small player', () => {
  const f = slice(src, "  this.el.addEventListener('dblclick', ", "  this.el.addEventListener('pointerdown', function () { self._ptr = true; }");
  const run = (target, o = {}) => {
    let n = 0, h; const video = { closest: () => null }, el = { addEventListener: (t, g) => { h = g; }, closest: () => null }, self = { it: {}, video, el, _touchAt: o.touch ? Date.now() : 0, toggleFullscreen: () => n++ };
    new Function('self', 'V', 'Date', f).call({ el }, self, { tvMode: !!o.tv, watch: { mini: !!o.mini } }, Date);
    h({ target: target === 'video' ? video : { closest: () => null }, preventDefault() {} }); return n;
  };
  assert.deepStrictEqual([run('video'), run('video', { touch: 1 }), run('button'), run('video', { mini: 1 }), run('video', { tv: 1 })], [1, 0, 0, 0, 0]);
});

// ---------------------------------------------------------------- a finger on the bar
test('dragged along the bar: what lies over its picture goes, and comes back; the window’s focus alone doesn’t bring the controls up', () => {
  const css = read('web/css/playerui.css');
  assert.match(css, /\.vp\.scrub \.vp-center, #player-layer\.dock \.vp\.scrub \.vp-top[^{]*\{ opacity: 0; \}/);
  assert.match(slice(src, "seek.addEventListener('pointerdown'", "seek.addEventListener('pointerup'"), /self\.el\.classList\.add\('scrub'\)/);
  assert.match(slice(src, 'var endDrag = function', '\n'), /self\.el\.classList\.remove\('scrub'\)/);
  const f = new Function('self', 'return ' + slice(src, "function (e) { if (e.target !== self.el) self._wake(); }", ');\n'));
  let n = 0; const el = {}, go = f({ el, _wake() { n++; } });
  go({ target: el }); assert.strictEqual(n, 0); go({ target: {} }); assert.strictEqual(n, 1);
});
test('a channel paused for a quarter of an hour isn’t fetched any more, and plays on from what’s here; a film is left as it is', () => {
  const rig2 = (o) => {
    let now = 1e6; const timers = [], did = [], ctx = { PP: {}, V: { en: (x) => x, rt: { presence: (x) => did.push(x && x.idle ? 'idle' : 'watching') }, tune: { rewindSecs: () => (o.rewind || 0) * 60 }, api: (u, q) => { did.push((q || {}).method + ' ' + u); return Promise.resolve(); } },
      Date: { now: () => now }, Error, Math, setInterval: (f) => { const t = { f }; timers.push(t); return t; }, clearInterval: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); } };
    vm.runInNewContext(slice(src, 'PP._idlePause = function', '\n};\n') + '\n};\n' + slice(src, 'PP._letGo = function', '\n};\n') + '\n};\n' + slice(src, 'PP._goOn = function', '\n};\n') + '\n};', ctx);
    const p = { ...ctx.PP, started: true, it: { k: 'c', n: 'C', t: 'live' }, video: { paused: true, currentTime: 10 }, token: 1, _has: (t) => t < 60, _fatal: (e) => did.push('again'), ...o.p };
    return { p, did, go: (min) => { for (let i = 0; i < min; i++) { now += 60e3; timers.slice().forEach((t) => t.f()); } } };
  };
  const mts = (did) => ({ _player_engine: { _transmuxer: { pause: () => did.push('stopped') } } });
  let r = rig2({}); r.p.mts = mts(r.did); r.p._idlePause(true);
  r.go(14); assert.deepStrictEqual(r.did, []); r.go(2); assert.deepStrictEqual(r.did, ['stopped', 'idle']);
  r.p.video.paused = false; r.p._goOn(); assert.ok(!r.did.includes('again') && r.p._brokeOff.go, 'what’s here first');
  r = rig2({ rewind: 30 }); r.p.mts = mts(r.did); r.p._idlePause(true);
  r.go(29); assert.deepStrictEqual(r.did, [], 'half an hour to go back in: kept as long'); r.go(2); assert.deepStrictEqual(r.did, ['stopped', 'idle']);
  r = rig2({ p: { sessionId: 's1' } }); let loads = 0; r.p.hls = { stopLoad: () => r.did.push('stopped'), startLoad: () => { loads++; } }; r.p._idlePause(true); r.go(16);
  assert.deepStrictEqual(r.did, ['stopped', 'DELETE /api/session/s1', 'idle'], 'nor converted');
  r.p.video.paused = false; r.p._goOn(); assert.ok(r.p._brokeOff.go && !loads);
  r = rig2({ p: { vod: true, sessionId: 's1', position: 10 } }); r.p._idlePause(true); r.go(16); assert.deepStrictEqual(r.did, ['idle']);
});
test('the end of an episode in the small player: what’s next and what to press, not the whole card cut off', () => {
  const css = read('web/css/playerui.css'), hidden = css.split('\n').filter((l) => /#player-layer\.mini/.test(l)).join('\n');
  for (const x of ['.ve-art', '.ve-plot', '.ve-row', '[data-ve=random]', '[data-ve=episodes]']) assert.ok(hidden.includes('#player-layer.mini ' + x), x);
  assert.match(css, /max-width: 600px\) \{ #player-layer\.mini \.ve-next ~ \.ve-acts \[data-ve=again\]/);
});
