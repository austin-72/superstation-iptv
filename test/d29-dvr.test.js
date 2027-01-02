'use strict';
// 3.2.0: things kept for later: recordings (taken away and put back, two at once on an account that allows one, watched
// while they're still being recorded), downloads, the queue. (Pieces of the scripts, run against small stand-ins.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { Dvr } = require('../lib/dvr');
const queue = require('../lib/playqueue');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const H = 3600e3, MIN = 60e3;

function dvrOf(deps = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29-dvr-'));
  const dvr = new Dvr(dir, { ffmpeg: () => ({ available: false }), source: () => null, programmes: () => [], allowed: () => true, connFree: () => true, ...deps }, { tick: 1e9 });
  let now = 1.8e12;
  dvr.now = () => now;
  dvr.room = () => 500e9;
  const at = (h) => 1.8e12 + h * H;
  /** One that's been made, with its file. */
  const made = (t, over = {}) => {
    const r = dvr.add('p1', { k: 'c1', s: at(1), e: at(2), t });
    fs.mkdirSync(dvr.dir, { recursive: true });
    r.file = path.join(dvr.dir, r.id + '.mp4'); fs.writeFileSync(r.file, 'x'.repeat(2000));
    return Object.assign(r, { state: 'done', started: at(-3), ended: at(-2), s: at(-3), e: at(-2), size: 2e9, parts: 1 }, over);
  };
  return { dvr, at, made, go: (ms) => { now += ms; } };
}

test('a recording taken away can be put back for a minute and a half; then its file goes', async () => {
  const { dvr, made, go } = dvrOf();
  const a = made('Harbour Lights'), b = made('Snow Day');
  assert.strictEqual(dvr.trash('p1', a.id), true);
  assert.strictEqual(dvr.usage().count, 1, 'out of the lists at once');
  assert.strictEqual(dvr.fileOf(a.id), null, 'and not played any more');
  assert.throws(() => dvr.trash('p2', b.id), /Not found/, 'only by its own profile');
  await dvr.tick();
  assert.ok(fs.existsSync(a.file), 'its file is still there');
  dvr.restore('p1', a.id);
  assert.deepStrictEqual([a.state, dvr.usage().count], ['done', 2]);
  dvr.trash('p1', a.id); go(95e3); await dvr.tick();
  assert.ok(!fs.existsSync(a.file) && !dvr.find(a.id), 'gone for good');
  assert.throws(() => dvr.restore('p1', a.id), /isn’t here any more/);
  // A full disk doesn't wait.
  dvr.room = () => 5e8;
  assert.strictEqual(dvr.trash('p1', b.id), false);
  assert.ok(!fs.existsSync(b.file));
  dvr.stop();
});

test('“every episode” taken away and put back: what it had recorded isn’t recorded again', () => {
  const progs = [];
  const { dvr, at } = dvrOf({ programmes: () => progs });
  progs.push({ s: at(1), e: at(2), t: 'Cold Case Files', st: 'The Boat', ep: 'S1:E1' }, { s: at(5), e: at(6), t: 'Cold Case Files', st: 'The Lamp', ep: 'S1:E2' });
  const rule = dvr.addRule('p1', { k: 'c1', ch: 'One', t: 'Cold Case Files' });
  dvr.setRule('p1', rule.id, { keepN: 3 }); rule.had = ['the boat|s1:e1'];
  assert.strictEqual(dvr.of('p1').filter((r) => r.state === 'scheduled').length, 2);
  dvr.removeRule('p1', rule.id);
  assert.strictEqual(dvr.of('p1').length, 0);
  assert.throws(() => dvr.restoreRule('p2', rule.id), /Not found/);
  const back = dvr.restoreRule('p1', rule.id);
  assert.deepStrictEqual([back.id, back.keepN, dvr.rulesOf('p1').length], [rule.id, 3, 1]);
  assert.deepStrictEqual(dvr.of('p1').map((r) => r.st), ['The Lamp']);
  dvr.stop();
});

test('two at once on a provider that allows one: known beforehand, with who has the connection and until when', () => {
  const { dvr, at } = dvrOf({ limitOf: (k) => (k === 'free' ? { list: 'L2', limit: 0 } : /^two/.test(k) ? { list: 'L3', limit: 2 } : { list: 'L1', limit: 1 }) });
  const add = (k, t, s, e) => dvr.add('p1', { k, t, s: at(s), e: at(e) });
  const film = add('a', 'Old Friends', 20, 22), late = add('b', 'The Big Game', 21, 24), same = add('b', 'Second Chances', 20.5, 21.5), after = add('a', 'Night News', 24, 25);
  add('free', 'Anything', 20, 24);
  let c = dvr.clashes();
  assert.ok(!c.has(film.id), 'the one that begins first has it');
  assert.deepStrictEqual(c.get(same.id), { with: 'Old Friends', from: 0, limit: 1 }, 'over before there’s one: nothing of it');
  assert.deepStrictEqual(c.get(late.id), { with: 'Old Friends', from: at(22), limit: 1 }, 'the rest of it, from when the film is over');
  assert.ok(!c.has(after.id), 'one straight after another is no clash (its padding gives way)');
  assert.strictEqual(c.size, 2, 'and none where there’s no limit');
  add('two1', 'X', 30, 32); add('two2', 'Y', 30, 31); const z = add('two3', 'Z', 30.5, 33);
  c = dvr.clashes();
  assert.deepStrictEqual(c.get(z.id), { with: 'Y', from: at(31), limit: 2 }, 'two at a time: from when the first of them is over');
  dvr.stop();
});

test('room: in hours of what an hour has taken here, and whether what’s coming up fits', () => {
  const { dvr, made, at } = dvrOf();
  assert.strictEqual(Math.round(dvr.space().hours), Math.round(499 / 2.5), 'none yet: 2.5 GB an hour');
  made('Snow Day'); // 2 GB in an hour
  dvr.room = () => 21e9;
  assert.deepStrictEqual([Math.round(dvr.space().hours), dvr.space().short, dvr.space().limited], [10, 0, false]);
  for (let i = 0; i < 4; i++) dvr.add('p1', { k: 'c' + i, t: 'Marathon ' + i, s: at(1), e: at(4) });
  assert.ok(dvr.space().short >= 2, 'twelve hours don’t fit in ten');
  dvr.cfg.maxGB = 6;
  assert.deepStrictEqual([Math.round(dvr.space().hours), dvr.space().limited], [2, true], 'the admin’s own limit first');
  dvr.stop();
});

test('one that’s being recorded can be watched: its pieces so far, read on as they grow', () => {
  const { dvr, at } = dvrOf();
  const r = dvr.add('p1', { k: 'c1', s: at(-0.5), e: at(1), t: 'The Big Game' });
  fs.mkdirSync(dvr.dir, { recursive: true });
  Object.assign(r, { state: 'recording', started: at(-0.5), parts: 1 });
  assert.strictEqual(dvr.growing(r), null, 'nothing there yet');
  fs.writeFileSync(dvr._part(r, 0), Buffer.alloc(300000));
  assert.deepStrictEqual(dvr.fileOf(r.id), { path: dvr._part(r, 0), follow: true, secs: 1800 });
  assert.strictEqual(dvr.view(r).grow, 1800);
  // The stream dropped: both pieces, one behind the other.
  r.parts = 2; fs.writeFileSync(dvr._part(r, 1), Buffer.alloc(300000));
  assert.strictEqual(dvr.fileOf(r.id).path, 'concat:' + dvr._part(r, 0) + '|' + dvr._part(r, 1));
  assert.strictEqual(dvr.fileOf(r.id).follow, false);
  r.state = 'scheduled'; r.parts = 0;
  assert.strictEqual(dvr.growing(r), null);
  dvr.stop();
});

// ---------------------------------------------------------------- the Recordings page
function client(over = {}) {
  const progress = over.progress || {};
  const V = {
    t: (s, o) => String(s).replace(/\{(\w+)\}/g, (m, k) => (o && o[k] !== undefined ? o[k] : m)), tn: (n, a, b, o) => String(n === 1 ? a : b).replace(/\{(\w+)\}/g, (m, k) => (k === 'n' ? n : o && o[k])), tm: (x) => x, en: (x) => x,
    norm: (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), on: () => () => {}, emit() {}, route() {}, adminExtraTabs: [], adminTabs: {}, esc: (s) => String(s), icon: (n) => `<i-${n}>`,
    progressOf: (k) => progress[k] || null, midway: (p) => !!p && p.p > 20 && !p.w, clamp: (v, a, b) => Math.max(a, Math.min(b, v)), fmtClock: (ms) => new Date(ms).toISOString().slice(11, 16), fmtDay: () => 'Today', entry: () => null, plural: (n, one) => `${n} ${one}`, ...over.V,
  };
  const w = vm.createContext({ V, S: { profile: { id: 'p1' }, items: [] }, document: { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null }, window: {}, console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, Promise, encodeURIComponent });
  vm.runInContext(read('web/js/dvr.js'), w);
  return { V, D: V.dvr, w };
}
test('recordings: a programme’s together, the last recorded first, and the one to watch next', () => {
  const { D } = client({ progress: { 'rec:2': { w: true, p: 0, d: 100 }, 'rec:3': { p: 40, d: 100 } } });
  const rec = (id, t, s, o) => ({ id: String(id), k: 'c1', t, s: s * H, e: (s + 1) * H, state: 'done', ...o });
  const g = D.groups([rec(1, 'Night Shift', 1), rec(2, 'Night Shift', 2), rec(3, 'New: Night Shift', 3), rec(4, 'Old Friends', 4), rec(5, 'Later', 9, { state: 'scheduled' }), rec(6, 'Night Shift', 5, { who: 'Dana' })]);
  assert.deepStrictEqual(Array.from(g, (x) => [x.t, x.items.length, x.who || '']), [['Night Shift', 1, 'Dana'], ['Old Friends', 1, ''], ['Night Shift', 3, '']], 'somebody else’s apart');
  assert.strictEqual(D.nextOf(g[2]).id, '3', 'the one that’s half watched');
  const seen = client({ progress: { 'rec:1': { w: true, p: 0, d: 9 } } }).D;
  assert.strictEqual(seen.nextOf(seen.groups([rec(1, 'A', 1), rec(2, 'A', 2), rec(3, 'A', 3)])[0]).id, '2', 'else the oldest that hasn’t been seen');
});
test('a recording’s picture: the series or film of that name, looked for once', () => {
  let looks = 0;
  const { D, w } = client();
  const list = [{ t: 'show', n: 'The Night Shift', i: 'a', fm: 1 }, { t: 'show', n: 'The Night Shift', i: 'b', fm: 9 }, { t: 'movie', n: 'Old Friends', i: 'c' }, { t: 'live', n: 'Harbour', i: 'x' }].map((x) => ({ ...x, get t() { looks++; return x.t; } }));
  w.S.items = list;
  D.state = { recs: [{ t: 'New: the night shift' }, { t: 'Old Friends' }, { t: 'Harbour' }] };
  const of = (t, h, o) => D.artwork({ t, s: 0, e: h * H, ...o });
  assert.deepStrictEqual([of('the night shift', 1), of('Old Friends', 2), of('Old Friends', 1), of('Harbour', 2)], ['b', 'c', '', ''], 'a short programme isn’t the film of that name, nor is a channel');
  const n = looks; of('Live: The Night Shift', 1); of('Harbour', 1);
  assert.strictEqual(looks, n, 'one look through the catalogue for all of them');
});
test('what won’t be recorded whole is said in words', () => {
  const { D } = client();
  assert.strictEqual(D.clashText({}), '');
  assert.strictEqual(D.clashText({ clash: { from: 21 * H, limit: 1, with: 'Old Friends' } }), 'Only from 21:00, after “Old Friends” (one connection at a time)');
  assert.strictEqual(D.clashText({ clash: { from: 0, limit: 2, with: '' } }), 'Can’t be recorded: another programme is recorded then (2 connections at a time)');
});
test('Record is the first button for what’s coming; for what’s on, watching it is', async () => {
  const { V, D } = client({ V: { api: () => Promise.resolve({ can: true, ffmpeg: true, recs: [{ id: 'r', k: 'c1', s: 5 * MIN + 10, e: 1e13, state: 'scheduled', t: 'Set' }], rules: [] }) } });
  await V.dvr.load();
  const acts = (s, k) => { const a = [{ label: 'First', primary: true }, { label: 'Channel page' }]; D.progActions({ k: k || 'c2', t: 'live' }, { s, e: 1e13, t: 'Quiz' }, a); return a.map((x) => x.label + (x.primary ? '*' : '')); };
  assert.deepStrictEqual(acts(Date.now() + H), ['Record*', 'First', 'Record every episode', 'Channel page']);
  assert.deepStrictEqual(acts(Date.now() - H), ['First*', 'Record the rest', 'Record every episode', 'Channel page']);
  assert.ok(D.find({ k: 'c1' }, { s: 5 * MIN }), 'found though the guide’s time is a few seconds off');
  assert.strictEqual(D.find({ k: 'c1' }, { s: 8 * MIN }), null);
});

// ---------------------------------------------------------------- the queue
test('the queue: Undo puts back what was taken out, where it was, and nothing twice', () => {
  const x = (k) => ({ k, t: 'movie', n: k }), names = (l) => l.map((y) => y.k).join('');
  let q = ['a', 'b', 'c', 'd'].map(x);
  q = queue.apply(q, { op: 'remove', k: 'b' });
  q = queue.apply(q, { op: 'back', items: [{ ...x('b'), at: 1 }] });
  assert.strictEqual(names(q), 'abcd');
  assert.strictEqual(names(queue.apply(q, { op: 'back', items: [{ ...x('b'), at: 0 }] })), 'abcd', 'there already');
  const was = q.map((y, i) => ({ ...y, at: i }));
  assert.strictEqual(names(queue.apply(queue.apply(q, { op: 'clear' }), { op: 'back', items: was })), 'abcd');
  assert.strictEqual(names(queue.apply([x('z')], { op: 'back', items: was })), 'abcdz', 'added to meanwhile by another device');
  assert.strictEqual(names(queue.apply(q, { op: 'back', items: 'x' })), 'abcd');
});

// ---------------------------------------------------------------- downloads
test('an episode played from this device: the next one that’s on it too, not one after a gap', () => {
  const src = read('web/js/downloads.js'), a = src.indexOf('  function after(it) {'), code = src.slice(a, src.indexOf('  function save(r)', a));
  const it = (e, st) => ({ k: 'e' + e, sk: 's', s: 1, e, t: 'episode', n: 'E' + e, status: st || 'done' });
  const run = (list, next) => { const w = vm.createContext({ items: new Map(list.map((x) => [x.k, x])), V: { entry: () => null, nextInOrder: () => next || null }, pic: () => '' }); vm.runInContext(code, w); return (x) => (w.after(x) || {}).k; };
  const l = [it(1), it(2), it(4), it(5, 'queued')];
  assert.strictEqual(run(l)({ ...it(1), offlineUrl: 'blob:1' }), 'e2');
  assert.strictEqual(run(l)({ ...it(4), offlineUrl: 'blob:4' }), undefined, 'the fifth isn’t here yet');
  assert.strictEqual(run(l)(it(1)), undefined, 'a stream goes on as it did');
  assert.strictEqual(run(l, { k: 'e3' })({ ...it(2), offlineUrl: 'blob:2' }), undefined, 'the third isn’t here: the usual way, with a connection');
  assert.strictEqual(run(l)({ ...it(2), offlineUrl: 'blob:2' }), 'e4', 'without one: the next there is');
});

test('on a phone, a recording — and a download without a connection — has the page it was chosen on under it', () => {
  const src = read('web/js/watch.js'), a = src.indexOf('var dockOwn = '), b = src.indexOf('\n};\n', src.indexOf('V.onDockPage = ')) + 4;
  const run = (known) => { const V = { watch: {}, entry: (k) => (known.includes(k) ? { k, t: k[0] === 's' ? 'show' : 'movie' } : null), showOf: () => (known.includes('s1') ? { k: 's1' } : null) }; vm.runInContext(src.slice(a, b), vm.createContext({ V, encodeURIComponent })); return V; };
  let V = run(['m1', 's1']);
  assert.strictEqual(V.dockPageOf({ k: 'rec:x', t: 'movie' }), '#/recordings');
  assert.strictEqual(V.dockPageOf({ k: 'm1', t: 'movie', offlineUrl: 'blob:1' }), '#/title/m1', 'with a connection, the film’s own');
  V.watch.it = { k: 'rec:x', t: 'movie' };
  assert.strictEqual(V.onDockPage({ name: 'recordings', args: [] }), true);
  assert.strictEqual(V.onDockPage({ name: 'title', args: ['rec:x'] }), false);
  V = run([]);
  const ep = { k: 'e1', sk: 's1', t: 'episode', offlineUrl: 'blob:1' };
  assert.strictEqual(V.dockPageOf(ep), '#/downloads?of=s1');
  V.watch.it = ep;
  assert.strictEqual(V.onDockPage({ name: 'downloads', args: [] }), true);
});

test('the sleep timer: any key in its last half minute goes on for half an hour, and the sound is back', async () => {
  const src = read('web/js/player.js'), a = src.indexOf('V._sleepAt = 0;'), code = src.slice(a, src.indexOf('/** Can the browser’s', a) > 0 ? src.indexOf('/** Can the browser’s', a) : src.indexOf('/** Can the browser\'s', a));
  const timers = [], on = {}, said = [];
  let every = null, now = 0;
  const w = { V: { t: (s, o) => String(s).replace(/\{(\w+)\}/g, (m, k) => o[k]), toast: (m) => { said.push(m); return () => said.push('gone'); }, fmtClock: (t) => 'T' + t / 60000, player: { video: { volume: 0.8, paused: false, pause() { this.paused = true; } } }, watch: { it: {} } },
    Date: { now: () => now }, Math, setTimeout: (f, ms) => { timers.push([f, ms]); return timers.length; }, clearTimeout() {}, setInterval: (f) => { every = f; return 1; }, clearInterval() { every = null; }, document: { addEventListener: (n, f) => { on[n] = f; }, removeEventListener: (n) => { delete on[n]; } } };
  vm.runInContext(code, vm.createContext(w));
  w.V.setSleep(15);
  assert.deepStrictEqual([said.pop(), timers[0][1]], ['Sleep timer: it stops at T15', 14.5 * 60000]);
  now = 14.5 * 60000; timers[0][0]();
  assert.match(said.pop(), /^Stopping in 30 seconds/);
  for (let i = 0; i < 10; i++) every();
  assert.ok(w.V.player.video.volume < 0.6);
  let stopped = 0; on.keydown({ type: 'keydown', preventDefault() {}, stopPropagation() { stopped++; } });
  assert.deepStrictEqual([w.V.player.video.volume, w.V.player.video.paused, stopped, Object.keys(on)], [0.8, false, 1, []]);
  assert.strictEqual(w.V.sleepLeft(), 30 * 60000);
  // Nobody there: it pauses, and leaves the keys alone.
  timers[timers.length - 1][0](); for (let i = 0; i < 30 && every; i++) every();
  assert.deepStrictEqual([w.V.player.video.paused, w.V.player.video.volume, Object.keys(on), w.V.sleepLeft()], [true, 0.8, [], 0]);
});

const cfg = require('../lib/config'), { spawn, spawnSync } = require('child_process');
test('played from the server while its file still grows: it starts at once and goes on as more is recorded', { skip: spawnSync(cfg.ffmpeg, ['-version']).status !== 0 && 'no ffmpeg', timeout: 90000 }, async () => {
  const { Media } = require('../lib/media');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29-grow-')), f = path.join(dir, 'x.0.ts'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const src = path.join(dir, 'src.ts');
  spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '30', '-g', '25', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-f', 'mpegts', src]);
  const all = fs.readFileSync(src), at = (secs) => Math.floor(all.length * secs / 30 / 188) * 188;
  fs.writeFileSync(f, all.subarray(0, at(12)));
  const m = new Media({ ffmpeg: cfg.ffmpeg, ffprobe: cfg.ffprobe }, dir, () => ({ userAgent: 'x' }));
  await m.detect();
  let s;
  try {
    const t0 = Date.now();
    s = await m.startSession({ input: f, headers: {}, live: false, video: 'copy', label: 'x', owner: 'p1', follow: true });
    assert.ok(Date.now() - t0 < 15000, 'not kept waiting for the end of the file: ' + (Date.now() - t0));
    const list = () => fs.readFileSync(path.join(s.dir, 'index.m3u8'), 'utf8'), secs = () => (list().match(/#EXTINF:([\d.]+)/g) || []).reduce((a, x) => a + Number(x.slice(8)), 0);
    await wait(1500);
    const first = secs();
    assert.ok(first >= 4 && first <= 12.5, 'what there is so far: ' + first);
    assert.doesNotMatch(list(), /ENDLIST/, 'and not over');
    fs.appendFileSync(f, all.subarray(at(12), at(26)));
    for (let i = 0; i < 160 && secs() < 16; i++) await wait(250); // (a busy machine takes its time)
    assert.ok(secs() >= 16, 'what came after: ' + secs());
  } finally { if (s) m.stopSession(s.id); clearInterval(m._thumbPrunerEvery); }
});
