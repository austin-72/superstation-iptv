'use strict';
// 3.0.10: the player starting, reconnecting and giving up, and what people read meanwhile.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../web/js/player.js'), 'utf8');
const slice = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const turn = () => new Promise((r) => setImmediate(r));

/** The whole player with its page, clock and network pretended. `net`: what each request gets. */
function rig(o = {}) {
  let now = 1e9; const timers = [], win = {}, evs = {}, asked = [], said = [], reports = [];
  const node = () => ({ hidden: false, innerHTML: '', textContent: '', style: {}, dataset: {}, className: '', classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, addEventListener() {}, removeEventListener() {}, appendChild() {}, querySelector: () => null });
  const net = { on: true, onLine: true };
  const navigator = { userAgent: 'x', get onLine() { return net.onLine; } };
  const setT = (f, ms, every) => { const t = { f, at: now + (ms || 0), every }; timers.push(t); return t; };
  const clr = (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  const say = (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] !== undefined ? v[k] : m));
  const L = {};
  const video = Object.assign(node(), { paused: false, readyState: 0, videoWidth: 640, buffered: { length: 0 }, seekable: { length: 0 }, currentTime: 0, play: () => Promise.resolve(), pause() {}, load() {}, addEventListener: (n, f) => { (L[n] = L[n] || []).push(f); }, removeEventListener: (n, f) => { L[n] = (L[n] || []).filter((x) => x !== f); }, fire: (n) => (L[n] || []).slice().forEach((f) => f()) });
  const V = {
    en: say, t: say, tm: (x) => x, tn: (n, a, b) => b, esc: (x) => x, icon: () => '', $: node, $$: () => [], art: () => '',
    ls: { get: (k, d) => d, set() {} }, pref: () => undefined, device: {}, crumb() {}, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), announce() {}, toast() {}, rt: { open: () => net.on, presence() {} }, _rtEver: true,
    on: (n, f) => { (evs[n] = evs[n] || []).push(f); }, off: (n, f) => { evs[n] = (evs[n] || []).filter((x) => x !== f); }, emit() {}, mbSupported: () => false, reportError: (k, e) => reports.push(k + ': ' + e.message),
    api: (u, q) => { asked.push([now, u, q && q.body && q.body.alt]); if (!net.on) { const e = new Error(net.onLine ? 'Can’t reach the server.' : 'You’re offline.'); e.offline = true; return Promise.reject(e); } return Promise.resolve(o.api(u, (q && q.body) || {})); },
  };
  const S = { settings: { ffmpeg: true, relayLists: ['r'] }, conn: 'c' };
  const ctx = vm.createContext({ V, S, navigator, location: { protocol: 'https:', origin: 'https://x', href: 'https://x/', host: 'x' }, window: { addEventListener: (n, f) => { (win[n] = win[n] || []).push(f); }, removeEventListener: (n, f) => { win[n] = (win[n] || []).filter((x) => x !== f); }, fetch: 1 },
    document: { hidden: false, createElement: () => Object.assign(node(), { canPlayType: () => '' }), addEventListener() {}, body: Object.assign(node(), { contains: () => false }), documentElement: { hasAttribute: () => false } }, console: { warn() {}, log() {}, error() {} }, Promise, URL, Error, JSON, Object, Math, Date: Object.assign(function () {}, { now: () => now }),
    setTimeout: (f, ms) => setT(f, ms), clearTimeout: clr, setInterval: (f, ms) => setT(f, ms, ms), clearInterval: clr,
    fetch: (u) => { asked.push([now, u.split('?')[0]]); return net.on ? Promise.resolve({ status: 200, headers: { get: () => 'application/json' } }) : Promise.reject(new TypeError('Failed to fetch')); } });
  vm.runInContext(src, ctx);
  const p = Object.create(V.Player.prototype);
  Object.assign(p, { host: node(), el: node(), video, token: 0, _wake() {}, _titles() {}, _menuRefresh() {}, _saveProgress() {}, _accountWatched() {}, _loadExtras() {}, _watchPicture() {}, _checkSound() {}, _pickLangs() {}, _mediaSession() {}, _wakeLock() {}, _closeMenu() {}, _routeReason: () => '', _lengthCheck() {}, _lengthReport() {}, _statStart() {}, _attachMedia(a) { if (o.play) setT(() => o.play(p, video, a), 200); } });
  p._msg = (m) => { said.push([now, m ? [m.title, m.sub].filter(Boolean).join(' | ') : '']); p.saying = m; };
  const run = async (ms) => { const to = now + ms; for (;;) { for (let i = 0; i < 12; i++) await turn(); timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0].at > to) break; const t = timers[0]; now = Math.max(now, t.at); if (t.every) t.at = now + t.every; else timers.shift(); t.f(); } now = to; };
  const fire = (n) => (win[n] || []).slice().forEach((f) => f());
  return { V, S, p, net, asked, said, reports, run, fire, video, evs, win, ctx, clock: () => now };
}
const plays = (p, v) => { v.readyState = 4; v.fire('playing'); };
const answers = (u, b) => (/sources/.test(u) ? { sources: [{ alt: 2 }, { alt: -1 }, { alt: 0 }, { alt: 1 }] } : /reach/.test(u) ? { kind: 'hls', relay: true, mse: true, url: 'https://relay/e/1', alt: b.alt } : /play.relay/.test(u) ? { url: '/api/proxy/x', kind: 'hls' } : /play.session/.test(u) ? { sessionId: 's', url: '/x' } : {});
const channel = { k: 'c1', t: 'live', n: 'News', u: 'http://p/1.ts', a: [{ u: 'http://p/2.ts' }, { u: 'http://p/3.ts' }, { u: 'http://p/4.ts' }] };

test('no connection: the player says so and waits, then plays the copy that goes first, and reports nothing', async () => {
  for (const onLine of [false, true]) { // (true: an Android tablet's word for it, with every request failing at once)
    const r = rig({ api: answers, play: plays });
    r.net.on = false; r.net.onLine = onLine;
    r.p.load(channel, {});
    await r.run(8 * 60e3);
    assert.deepStrictEqual(r.reports, []);
    assert.strictEqual(r.p._failedWith, null);
    assert.ok((r.p._attemptLog || []).length === 0 && !(r.p._triedAlts || []).length, 'no copy is used up');
    assert.match(r.said[r.said.length - 1][1], onLine ? /Can’t reach the server \| Either this device’s connection/ : /You’re offline \| This device is offline/);
    assert.ok(r.p.saying.actions.length === 1, 'something to press');
    assert.ok(r.asked.length < 70, r.asked.length + ' requests in 8 minutes');
    r.net.on = r.net.onLine = true; r.fire('online');
    await r.run(1500);
    assert.ok(r.p.started, 'plays within a second and a half');
    assert.strictEqual(r.p.alt, 2, 'the copy the server puts first');
    assert.ok(r.clock() - r.p._clickAt < 5000, 'the wait isn’t counted as a slow start');
    assert.strictEqual((r.win.online || []).length, 0, 'nothing left listening');
    assert.strictEqual((r.evs['rt:connected'] || []).length, 0);
  }
});
test('no connection for a quarter of an hour: it stops waiting, with a button, and still no report', async () => {
  const r = rig({ api: answers, play: plays });
  r.net.on = r.net.onLine = false;
  r.p.load(channel, {});
  await r.run(20 * 60e3);
  assert.deepStrictEqual(r.reports, []);
  assert.strictEqual(r.p.saying.actions.map((a) => a.label).join(), 'Try again');
  assert.ok(r.p._failedWith);
  const n = r.asked.length; r.net.on = r.net.onLine = true; r.fire('online');
  await r.run(60e3);
  assert.strictEqual(r.asked.length, n, 'and it doesn’t start by itself any more');
});
test('something else started, or the player closed, while it waits: the wait is over', async () => {
  const r = rig({ api: answers, play: plays });
  r.net.on = false;
  r.p.load(channel, {}); await r.run(20e3);
  r.p.token++; r.p.it = null; r.p._msg(null);
  r.net.on = true; await r.run(30e3);
  assert.ok(!r.p.started); assert.strictEqual(r.said[r.said.length - 1][1], '');
  assert.strictEqual((r.win.online || []).length, 0);
});
test('the connection lost while a channel plays: no reconnects or copies used up, and it goes on when it’s back', async () => {
  const r = rig({ api: answers, play: plays });
  r.p.load(channel, {}); await r.run(1000);
  assert.ok(r.p.started);
  r.p.reconnects = 0; r.p._off = true; r.net.on = r.net.onLine = false;
  r.p._fatal(new Error('The stream stopped.')); r.p._fatal(new Error('The stream stopped.'));
  await r.run(3000);
  assert.strictEqual(r.said[r.said.length - 1][1], '', 'nothing over the picture while it still plays what it had');
  r.p._stallAt = 1; r.p._sayWait();
  await r.run(3 * 60e3);
  assert.strictEqual(r.p.reconnects, 0); assert.strictEqual(r.p._altsLeft.length, 3);
  assert.match(r.said[r.said.length - 1][1], /You’re offline/);
  r.p._off = false; r.net.on = r.net.onLine = true; r.video.readyState = 1; r.fire('online');
  await r.run(4000);
  assert.ok(r.p.started && r.p.alt === 2); assert.deepStrictEqual(r.reports, []);
  // (And the next drop is heard: the wait doesn't leave the player deaf.)
  const n = r.said.length; r.p._fatal(new Error('The stream ended.')); await r.run(100);
  assert.ok(r.said.length > n);
});
test('the server answers, only this request doesn’t get through: twice more, then the next way — not half an hour of waiting', async () => {
  const r = rig({ api: (u, b) => { if (/play.(relay|session)/.test(u)) { const e = new Error('x'); e.offline = true; throw e; } return /sources/.test(u) ? {} : answers(u, b); } });
  r.V.api = ((f) => (u, q) => { try { return f(u, q); } catch (e) { return Promise.reject(e); } })(r.V.api);
  r.S.settings.routing = 'server'; r.S.settings.smartFailover = false;
  r.p.load({ k: 'f', t: 'movie', n: 'Film', u: 'http://p/1.mkv' }, {});
  await r.run(60e3);
  assert.ok(r.p._failedWith, 'an error, in the end');
  assert.strictEqual(r.asked.filter((x) => /play.relay/.test(x[1])).length, 3);
});

test('buffering: the line is only called fast enough when it was measured to be', async () => {
  const say = async (mbit, o = {}) => {
    const r = rig({ api: answers });
    r.ctx.window.AbortController = r.ctx.AbortController = AbortController;
    const api = r.V.api;
    r.V.api = (u, q) => {
      if (!/speedtest/.test(u)) return api(u, q);
      r.tests = (r.tests || 0) + 1;
      if (!mbit) return Promise.resolve({ ok: false });
      let n = 0; // (a tenth of a second of it at a time)
      return Promise.resolve({ ok: true, body: { getReader: () => ({ read: () => new Promise((ok) => r.ctx.setTimeout(() => ok(n >= 1048576 ? { done: true } : { value: { length: mbit * 12500 } }), 100, n += mbit * 12500)) }) } });
    };
    Object.assign(r.p, { it: { k: 'c', t: 'live', a: [{}] }, attempt: { via: o.via || 'direct' }, started: true, _altsLeft: [0], alt: -1, token: 1, _stallAt: 1, hls: null, _whyAt: 0 });
    r.video.videoHeight = 1080;
    r.p._stalled();
    await r.run(12000);
    return { text: r.p.saying.sub, acts: r.p.saying.actions.map((a) => a.label).join(), tests: r.tests, r };
  };
  const slow = await say(1.5);
  assert.match(slow.text, /^The connection here is too slow for this picture: 1\.[45] Mbit\/s .* needs about 5\./);
  assert.strictEqual(slow.acts, '480p (converted)', 'what helps is offered; another copy as big doesn’t');
  const fast = await say(40);
  assert.match(fast.text, /^The connection here is fast enough \(\d+ Mbit/);
  assert.strictEqual(fast.acts, 'Try another copy');
  for (const x of [await say(4.5), await say(0)]) { assert.doesNotMatch(x.text, /fast enough|too slow for/); assert.strictEqual(x.acts, 'Try another copy'); }
  slow.r.p._stalled(); await slow.r.run(9000);
  assert.strictEqual(slow.tests, slow.r.tests, 'not measured again each time it stops');
});

test('the first list of a conversion: a console waits for its three pieces, an iPhone at most a few seconds', async () => {
  const srv = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const code = slice(srv, '    if (text !== null && s.own && got.list === 1) {', '    if (text === null) { res.writeHead(503');
  const after = async (s, every) => { // (a provider sending a piece every so many seconds)
    let now = 0;
    const list = () => '#EXTINF:4\n'.repeat(1 + Math.floor(now / 1000 / every));
    const text = await vm.runInNewContext('(async () => { let text = list();' + code + ' return text; })()', { s: Object.assign({ own: true }, s), got: { list: 1 }, res: {}, file: 'x', list, media: { readList: async () => list() }, Date: { now: () => now }, setTimeout: (f, ms) => { now += ms; f(); }, Promise });
    return [Math.round(now / 1000), text.split('\n').length - 1];
  };
  const eq = (a, b, m) => assert.strictEqual(a.join(), b.join(), m);
  eq(await after({}, 4), [8, 3], 'a console: three, as before');
  eq(await after({}, 9), [12, 2]);
  eq(await after({ apple: true }, 4), [4, 2], 'an iPhone, a film as fast as it plays: 8 s before');
  eq(await after({ apple: true }, 9), [4, 1], '…slower: 12 s before');
  eq(await after({ apple: true }, 0.5), [1, 3], '…quick: all three');
  eq(await after({ apple: true, live: true }, 2), [4, 3], 'a channel');
  assert.match(srv, /s\.apple = own && !!\(caps && caps\.keyed\);/);
});

test('a copy the provider refuses to the server or the relay isn’t asked for again by converting it, when there’s another', async () => {
  const run = async (it, http) => {
    const r = rig({ api: (u, b) => (/sources/.test(u) ? { sources: [{ alt: -1, name: 'A' }].concat((it.a || []).map((x, i) => ({ alt: i, name: 'B' }))) } : answers(u, b)) });
    r.S.settings.smartFailover = false;
    r.p._attachMedia = (a) => { if (r.p.alt >= 0) r.ctx.setTimeout(() => plays(r.p, r.video), 100); else throw r.V.techErr(r.V.httpStreamMsg(http), { http }); };
    const t0 = r.clock(); r.p.load(it, {}); await r.run(300);
    const early = r.p.started;
    await r.run(5000);
    return { early, ways: r.p._attemptLog.map((x) => x.via).join(), started: r.p.started, sessions: r.asked.filter((x) => /play.session$/.test(x[1])).length, r, t0 };
  };
  const two = { k: 'c', t: 'live', n: 'N', u: 'http://p/1.m3u8', a: [{ u: 'http://q/1.m3u8' }] };
  const x = await run(two, 403);
  assert.strictEqual(x.ways, 'direct'); assert.strictEqual(x.sessions, 0);
  assert.ok(x.early, 'the other provider’s copy plays without the pause for the first one to let go');
  assert.ok(x.r.said.some((m) => /Copy 1: the provider refused it/.test(m[1])));
  assert.ok((await run(two, 429)).sessions > 0, 'too many streams: may be over in a moment');
  assert.ok((await run({ ...two, a: undefined }, 403)).sessions > 0, 'the only copy: every way of it');
});

test('a Dolby channel is remembered as one to convert, also when the browser says so as the sound is handed over', () => {
  const r = rig({ api: answers }), e = (msg) => r.p._mtsErr('MediaError', 'MediaMSEError', { code: 9, msg });
  const A = 'Failed to execute \'addSourceBuffer\' on \'MediaSource\': The type provided (\'audio/mp4;codecs=ac-3\') is unsupported.';
  assert.match(e(A), /can’t decode this stream’s audio/); // (what V.noDirect goes by: load, bad)
  assert.match(e(A.replace('audio/mp4;codecs=ac-3', 'video/mp4;codecs=hvc1')), /can’t decode this stream’s video/);
  assert.match(e('The SourceBuffer is full'), /this stream’s format\.$/);
});

test('this browser’s conversion has nothing to show when the server’s is ready: the server’s, at once', async () => {
  const run = async (after) => {
    const r = rig({ api: (u, b) => (/play.session/.test(u) ? new Promise((ok) => r.ctx.setTimeout(() => ok({ sessionId: 's', url: '/x' }), 1500)) : /sources/.test(u) ? {} : answers(u, b)) });
    r.p._attachMedia = (a) => { if (a.via === 'session') r.ctx.setTimeout(() => plays(r.p, r.video), 300); else if (after) r.ctx.setTimeout(() => { r.video.readyState = 2; }, after); };
    let at = 0; const t0 = r.clock(); r.p._afterStart = function () { at = r.clock() - t0; this.started = true; };
    r.p.load({ k: 'f', t: 'movie', n: 'F', u: 'http://p/1.mkv' }, { plan: [{ via: 'browser', kind: 'mb' }, { via: 'session', mode: 'remux' }] });
    await r.run(20e3);
    return [at, r.asked.filter((x) => /play.session$/.test(x[1])).length];
  };
  assert.strictEqual((await run(0)).join(), '5800,1', 'started 2 s sooner, and converted once');
  assert.strictEqual((await run(3000)).join(), '8300,1', 'the first of it had arrived: its full time');
});

test('keys after a click: back to the player, not left on the button; media keys work as the play button does', () => {
  const r = rig({ api: answers }), f = { focused: '' };
  const btn = { closest: (x) => (x === '.vz' ? {} : null) };
  r.p.el.contains = () => true; r.p.el.focus = () => { f.focused = 'player'; };
  r.ctx.document.activeElement = btn;
  r.V.tvMode = true; r.p._keysBack(); assert.strictEqual(f.focused, '', 'a TV’s remote stays where it is');
  r.V.tvMode = false; r.p._keysBack(); assert.strictEqual(f.focused, 'player');
  f.focused = ''; r.ctx.document.activeElement = { closest: () => null }; r.p._keysBack(); assert.strictEqual(f.focused, '', 'a menu or a list that has them keeps them');
  assert.match(src, /if \(e\.detail\) self\._keysBack\(\);/);
});
test('up next: the countdown is to when the next one really starts; Caps Lock doesn’t switch the letters off', () => {
  const w = fs.readFileSync(path.join(__dirname, '../web/js/watch.js'), 'utf8'), said = [];
  const node = () => ({ hidden: true, dataset: {} });
  const V = { player: { host: {}, vod: true, video: { playbackRate: 1 }, markers: { credits: { start: 900, end: 1000 } } }, watch: { it: { k: 'e', t: 'episode' }, skipped: { credits: 1 } }, $: node, upNext: () => ({ k: 'n' }), pref: () => undefined, device: {}, t: (x) => x, showUpNext: (n) => said.push(n) };
  vm.runInNewContext(slice(w, 'V.watchTick = function', '/** What plays after this'), { V });
  V.watchTick(940, 1000); V.watchTick(990, 1000); V.player.video.playbackRate = 2; V.watchTick(980, 1000);
  assert.strictEqual(said.join(), '60,10,10', 'credits a minute and a half long: not 15 s, standing still');
  const line = slice(w, "    if (/^[A-Z]$/.test(k)", '    // On a TV, Up/Down on the seek bar');
  const key = (k, shiftKey) => vm.runInNewContext(line + ';k', { k, e: { shiftKey } });
  assert.strictEqual(key('F', false) + key('G', true) + key('ArrowUp', false), 'fGArrowUp');
});
test('an error on the screen never has the stream’s address in it, and offers converting only when that wasn’t just tried', async () => {
  const run = async (plan, how) => {
    const r = rig({ api: (u, b) => (/sources/.test(u) ? {} : answers(u, b)) });
    r.p._attachMedia = (a) => { throw new Error(how(a)); };
    r.p.load({ k: 'f', t: 'movie', n: 'F', u: 'http://p/movie/joe/secret/1.mkv' }, { plan });
    await r.run(20e3);
    return { sub: r.p.saying.sub, acts: r.p.saying.actions.map((a) => a.label), log: JSON.stringify([r.p._attemptLog, r.reports]) };
  };
  const mb = [{ via: 'direct', kind: 'native' }, { via: 'browser', kind: 'mb' }];
  const x = await run(mb, (a) => (a.via === 'direct' ? 'This browser can’t play this format.' : 'Error fetching http://p/movie/joe/secret/1.mkv: 403 Forbidden'));
  assert.match(x.sub, /^The provider refused this stream \(403\)/); assert.doesNotMatch(x.log, /secret/);
  assert.strictEqual((await run(mb, (a) => (a.via === 'direct' ? 'This browser can’t play this format.' : 'Failed to fetch'))).sub, 'Couldn’t load the stream.');
  const late = () => 'It didn’t start in time.';
  assert.ok((await run([{ via: 'direct', kind: 'native' }], late)).acts.includes('Try another way'));
  assert.ok(!(await run([{ via: 'direct', kind: 'native' }, { via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }], late)).acts.includes('Try another way'));
});
test('a browser that wrongly says it’s offline plays, and reconnects, all the same', async () => {
  const r = rig({ api: answers, play: plays });
  r.net.onLine = false; r.p._off = true;
  r.p.load(channel, {}); await r.run(1000);
  assert.ok(r.p.started);
  r.video.readyState = 1; r.p._fatal(new Error('The stream ended.')); await r.run(8000);
  assert.ok(r.p.started && r.p.token > 1); assert.strictEqual(r.reports.length, 0);
});
test('C turns the subtitles on in the viewer’s language, or the ones that were on, not the first in the file', () => {
  const r = rig({ api: answers }), p = r.p, on = [];
  r.V.langName = (x) => x; r.V.pref = (k) => (k === 'subLang' ? 'en' : undefined);
  p.it = { k: 'f' }; p.osd = () => {}; let cur = 0;
  const L = [['Off'], ['Arabic', 'ar'], ['English (forced)', 'eng', true], ['English', 'eng'], ['French', 'fre']];
  p._tracks = () => ({ subs: { items: L.map((x, i) => ({ label: x[0], lang: x[1], forced: x[2], on: cur === i, fn: () => { cur = i; on.push(x[0]); } })) } });
  p.toggleSubs(); p.toggleSubs(); cur = 4; p.toggleSubs(); p.toggleSubs();
  assert.strictEqual(on.join(), 'English,Off,Off,French');
  p.it = { k: 'g' }; cur = 0; p.toggleSubs(); assert.strictEqual(on.pop(), 'English', 'another title: from scratch');
  r.V.pref = (k) => (k === 'subLang' ? 'de' : undefined); p.it = { k: 'h' }; cur = 0; p.toggleSubs(); assert.strictEqual(on.pop(), 'Arabic', 'none in it: the first');
});
test('the side panels: episodes that couldn’t be loaded, and a search that finds nothing, say so', async () => {
  const w = fs.readFileSync(path.join(__dirname, '../web/js/watch.js'), 'utf8');
  const list = { innerHTML: '<div class="spinner"></div>' }, btn = {}, filter = { value: '', addEventListener: (n, f) => { filter.f = f; } };
  const side = { innerHTML: '', contains: () => false };
  let fails = 1; const shown = [];
  const V = { overBack: () => () => {}, player: { host: {} }, watch: { side: null, it: { k: 'e', t: 'episode' }, list: null }, zapList: () => [{ k: 'a', n: 'News', g: '' }], zapAll: () => true, t: (x) => x, tm: (x) => x, esc: (x) => x, icon: () => '', norm: (x) => x, normNames: (l) => l.map((c) => c.n), epg: { nowNext: () => ({}) }, art: () => '', epLabel: () => '', pctOf: () => 0, showOf: () => ({ n: 'S' }), fail: (e) => shown.push(e.message),
    $: (s) => (s === '.vp-side' ? side : s === '.side-list' ? list : s === 'button' ? btn : s === '.side-filter' ? filter : null), loadEpisodes: async () => { if (fails-- > 0) throw new Error('Can’t reach the server.'); return [{ k: 'e', n: 'One' }]; } };
  vm.runInNewContext(slice(w, 'V.openSide = function', '// ---------------------------------------------------------------- buttons, keys'), { V, S: { live: [{ k: 'a', n: 'News', g: '' }] } });
  V.openSide('episodes'); await turn();
  assert.match(list.innerHTML, /Can’t reach the server\.[\s\S]*Try again/); assert.strictEqual(shown.length, 1);
  btn.focus = () => {}; btn.onclick({ stopPropagation() {} }); await turn();
  assert.match(list.innerHTML, /One/);
  V.openSide('channels'); assert.match(list.innerHTML, /News/);
  filter.f({ target: { value: 'zzz' } }); assert.match(list.innerHTML, /No channels match\./);
});
test('“doesn’t allow direct playback in a browser” isn’t said of a provider that was just seen to', () => {
  const p = rig({ api: answers }).p; p.attemptVia = 'direct';
  p.reachInfo = { mse: true }; assert.strictEqual(p._netMsg(), 'Couldn’t load the stream.');
  p.reachInfo = {}; assert.match(p._netMsg(), /doesn’t allow direct playback/);
});
