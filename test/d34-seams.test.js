'use strict';
// 3.4.0: where twelve pieces of work met. What each does alone is in its own file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { Catalog } = require('../lib/catalog');
const EV = require('../lib/events');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const slice = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); };

test('the player: what it remembers never has the name of something it does', () => {
  const files = fs.readdirSync(path.join(__dirname, '..', 'web', 'js')).filter((f) => f.endsWith('.js')), src = files.map((f) => [f, read('web/js/' + f)]), does = new Set(), bad = [];
  for (const [, s] of src) for (const m of s.matchAll(/^\s*PP\.(\w+) = function/gm)) does.add(m[1]);
  assert.ok(does.has('_held') && does.size > 150);
  // (In player.js "this" and "self" are the player; elsewhere it's "p" or V.player.)
  for (const [f, s] of src) for (const m of s.matchAll(f === 'player.js' ? /\b(?:this|self|me0?|p|V\.player)\.(\w+)\s*=(?!=)/g : /\bV\.player\.(\w+)\s*=(?!=)/g)) if (does.has(m[1])) bad.push(f + ': ' + m[0]);
  for (const m of read('web/js/watch.js').matchAll(/\bp\.(_\w+)\s*=(?!=)/g)) if (does.has(m[1])) bad.push('watch.js: ' + m[0]);
  assert.deepStrictEqual(bad, []);
});

test('a skip with the arrow keys, and then the stream breaks off: it’s still known whether somebody had paused it', () => {
  const player = read('web/js/player.js'), fn = (name) => { const a = player.indexOf(name + ' = function'); assert.ok(a >= 0, name); return player.slice(a, player.indexOf('\n};\n', a) + 4); };
  const ctx = vm.createContext({ PP: {}, Math, Date, V: { skipLen: () => 10 } });
  vm.runInContext(['PP.arrow', 'PP._arrowStep', 'PP._held'].map(fn).join('\n'), ctx);
  const p = Object.assign({ vod: true, duration: 7200, skip() {}, _along: () => true, video: { paused: false, ended: false } }, ctx.PP);
  for (const e of [{}, { repeat: true }]) { p.arrow(1, e); assert.strictEqual(p._held(), false); p.video.paused = true; assert.strictEqual(p._held(), true); p.video.paused = false; }
});

// ---------------------------------------------------------------- names
let id = 0;
const entry = (type, name, group = 'X') => { id++; return { type, name, group, url: `http://p/${type}/u/p/${id}.${type === 'live' ? 'ts' : 'mp4'}`, xt: { kind: 'vod', id } }; };
function build(items) {
  const c = new Catalog({ lists: { all: () => [{ id: 'L', type: 'xtream', enabled: true }], parsed: new Map([['L', { items }]]), extras: [] }, epg: null, getSettings: () => ({}) });
  c.build();
  return c.items;
}
test('a league’s numbered channels: a team’s number isn’t the channel’s, "at" in front of the hour, and nothing on', () => {
  const ev = (n) => { const e = EV.parseEventName(n, { tz: 'UTC' }); return e && [e.chan, e.title]; };
  assert.notDeepStrictEqual(ev('NBA - 76ers vs Harbor 7:30 PM'), ['NBA 76', 'ers vs Harbor']);
  assert.deepStrictEqual(ev('NBA | 76ers vs Harbor 7:30 PM'), ['NBA', '76ers vs Harbor']);
  assert.deepStrictEqual(ev('NBA | 12 - Harbor at Ridge 7:30pm'), ['NBA 12', 'Harbor at Ridge']);
  assert.deepStrictEqual(ev('NHL | 01 - Harbor @ Ridge 2pm'), ['NHL 01', 'Harbor @ Ridge']);
  assert.strictEqual(ev('FOX | 11 News at 10pm'), null);
  for (const n of ['NBA | 05 NO EVENT', 'NBA | 05 - NO EVENT', 'NBA | 05 [EVENT ONLY]']) assert.deepStrictEqual(ev(n), ['NBA 05', '']);
  assert.deepStrictEqual(ev('PPV| BOXING 3 [EVENT ONLY]'), ['BOXING 3', '']);
});
test('numbered event channels behind a country and a service are one each', () => {
  assert.deepStrictEqual(build([entry('live', 'US | ESPN | Event 5'), entry('live', 'US | Peacock | Event 5'), entry('live', 'UK | TNT Sports | Event 5')]).map((i) => i.n).sort(), ['ESPN Event 5', 'Peacock Event 5', 'TNT Sports Event 5']);
});
test('a service’s tag behind a language’s isn’t part of a film’s name', () => {
  for (const t of ['AMZN', 'DSNY', 'ATVP', 'PMTP', 'STARZ', 'SHO', 'NF', 'D+']) assert.deepStrictEqual(build([entry('movie', `EN - ${t} - Quiet Harbor - 2019`)]).map((i) => [i.n, i.y]), [['Quiet Harbor', 2019]], t);
  assert.strictEqual(build([entry('movie', 'EN - SAS - Quiet Harbor - 2021')])[0].n, 'SAS - Quiet Harbor');
});

// ---------------------------------------------------------------- the sleep timer, and "Are you still watching?"
/** setSleep of player.js with a player that does what o says, and a clock of its own. */
function sleeper(o) {
  const src = slice(read('web/js/player.js'), 'V.goesOn = function', '\n/** Can the browser'), did = [], q = [];
  let now = 1e6;
  const p = { el: { classList: { contains: () => !!o.asks } }, started: true, video: { paused: false, ended: false, volume: 0.8, pause() { did.push('pause'); this.paused = true; } }, ...o.p };
  const V = { _sleepAt: 0, player: p, watch: { it: { k: 'e1' } }, toast: (t) => { did.push(t); }, t: (s) => s, fmtClock: () => '', restAt: () => did.push('rest'), closePlayer: () => { did.push('close'); V.watch.it = null; } };
  const at = (f, ms, every) => { const t = { f, at: now + ms, every }; q.push(t); return t; }, off = (t) => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); };
  new Function('V', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'document', src)(V, at, off, (f, ms) => at(f, ms, ms), off, { now: () => now }, { addEventListener() {}, removeEventListener() {} });
  const run = (ms) => { const end = now + ms; for (;;) { const t = q.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; now = t.at; if (t.every) t.at += t.every; else off(t); t.f(); } now = end; };
  return { V, p, did, run };
}
test('the sleep timer runs out between two episodes, or while a stream is picked up again: that isn’t paused, and it stops all the same', () => {
  for (const between of [{ ended: true }, { started: false }]) {
    const s = sleeper({}), v = s.p.video;
    s.V.setSleep(15); s.run(14 * 60e3);
    Object.assign(v, { paused: true, ended: !!between.ended }); if (between.started === false) s.p.started = false;
    s.run(45e3); assert.ok(!s.did.includes('rest'), 'not taken for paused');
    Object.assign(v, { paused: false, ended: false }); s.p.started = true;
    s.run(60e3); assert.deepStrictEqual([v.paused, s.did.at(-1), v.volume, s.V._sleepAt], [true, 'rest', 0.8, 0]);
  }
  // It ends as the sound fades: what counts down to the next one goes with it. On its way again: it comes paused.
  const a = sleeper({}); a.V.setSleep(1); a.run(50e3); Object.assign(a.p.video, { paused: true, ended: true }); a.run(20e3); assert.ok(a.did.includes('close') && a.p.video.volume === 0.8);
  const b = sleeper({}); b.V.setSleep(1); b.run(50e3); b.p.video.paused = true; b.p.started = false; b.run(20e3); assert.deepStrictEqual([b.p._holdPause, b.did.at(-1)], [true, 'rest']);
  // Paused by somebody, or asked whether anybody's there: as it was.
  for (const c of [sleeper({ p: { video: { paused: true, volume: 1, pause() {} } } }), sleeper({ asks: true, p: { video: { paused: true, ended: true, volume: 1, pause() {} } } })]) { c.V.setSleep(1); c.run(31e3); assert.deepStrictEqual(c.did.slice(1), ['rest']); }
});
test('"Are you still watching?" stays when the channel it paused breaks off; and nothing is got ready behind it', () => {
  const src = read('web/js/player.js'), f = new Function('V', 'return ' + slice(src, 'function (err, at, was) {\n  if (this._failNow)', '\n};') + '\n}')({});
  for (const asks of [true, false]) {
    const msgs = [], p = { it: { k: 'c' }, token: 1, started: true, video: {}, _held: () => true, el: { classList: { contains: (c) => c === 'asks' && asks } }, _msg: (m) => msgs.push(m) };
    f.call(p, new Error('gone')); f.call(p, new Error('gone'));
    assert.ok(p._brokeOff && !p._brokeOff.go); assert.deepStrictEqual(msgs, asks ? [] : [null, null]);
  }
  const V = { watch: { auto: 2, lastTouch: Date.now() - 91 * 60e3 }, pref: () => true, ls: { session: () => null } };
  new Function('V', 'document', slice(read('web/js/watch.js'), 'V.asksNext = function', '\nV.autoNext'))(V, { hidden: false });
  assert.ok(V.asksNext(1) && !V.asksNext(0)); assert.match(read('web/js/ahead.js'), /if \(V\.asksNext && V\.asksNext\(1\)\) return;/);
});

// ---------------------------------------------------------------- recordings that share a stream
const os = require('os'), { Dvr } = require('../lib/dvr');
const shut = (x) => { clearTimeout(x.store._timer); x.store.save = x.store.flush = () => {}; };
const MIN = 60e3, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(20)) if (f()) return true; return !!f(); };
/** An account of one connection, whose stream needs a moment to be let go of; x.most(): how many there were at once. x.quiet(true): nothing comes any more. */
function recorder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seams-')), bin = path.join(dir, 'ff'), runs = path.join(dir, 'runs'), quiet = path.join(dir, 'quiet'), c = { t: Date.now() };
  fs.writeFileSync(runs, '');
  fs.writeFileSync(bin, `#!${process.execPath}\nconst fs=require('fs'),a=process.argv,to=a[a.length-1];if(a.includes('mp4'))process.exit(1);const say=(x)=>fs.appendFileSync(${JSON.stringify(runs)},x);say('+');const out=to==='pipe:1'?process.stdout:fs.createWriteStream(to),b=Buffer.alloc(1880,71);setInterval(()=>{if(!fs.existsSync(${JSON.stringify(quiet)}))out.write(b)},15);process.on('SIGINT',()=>setTimeout(()=>{say('-');process.exit(0)},250));`, { mode: 0o755 });
  const d = new Dvr(dir, { ffmpeg: () => ({ bin, available: true, netArgs: () => [] }), source: (k) => ({ input: 'http://x/' + k, headers: {}, list: 'L', name: k }), programmes: () => [], allowed: () => true,
    connFree: (k, id, without) => d.running().filter((r) => r.id !== id && r.id !== without && !d.rides(r)).length < 1, limitOf: () => ({ list: 'L', limit: 1 }), notify() {} }, { tick: 1e9 });
  d.now = () => c.t;
  return { d, c, runs: () => fs.readFileSync(runs, 'utf8'), most() { let n = 0, m = 0; for (const x of this.runs()) { n += x === '+' ? 1 : -1; m = Math.max(m, n); } return m; }, quiet: (on) => (on ? fs.writeFileSync(quiet, '') : fs.rmSync(quiet, { force: true })),
    at: async (t) => { c.t = t; await d.tick(); await wait(120); }, over: async () => { d.stop(); shut(d); await wait(50); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}
test('an account of one connection: what begins as another ends waits until that one has let go of it', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t + 10 * MIN;
  const a = d.add('p', { k: 'a', s, e: s + 30 * MIN, t: 'First' }), end = d.endAt(a), b = d.add('p', { k: 'b', s: end + d.cfg.pre * MIN, e: end + 30 * MIN, t: 'Second' });
  await x.at(s); assert.strictEqual(a.state, 'recording');
  await x.at(end); assert.ok(await until(() => a.state === 'done'), a.state);
  await x.at(end + 5000); assert.ok(await until(() => b.state === 'recording'), b.state);
  assert.strictEqual(x.most(), 1, x.runs());
  await x.over();
});
test('the late minutes of a programme aren’t cut for another channel when its stream goes into one that’s on', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t + 10 * MIN, e = s + 30 * MIN;
  const a = d.add('p', { k: 'a', s, e, t: 'First' }), b = d.add('p', { k: 'a', s: e, e: e + 30 * MIN, t: 'Second' }), o = d.add('q', { k: 'b', s: e, e: e + 30 * MIN, t: 'Other' });
  await x.at(s); await x.at(e - 0.5 * MIN); assert.strictEqual(b.state, 'recording');
  await x.at(e + 0.5 * MIN); assert.deepStrictEqual([a.state, o.state, a.post > 0], ['recording', 'waiting', true]);
  await x.over();
});
test('a stream that nothing comes from any more is asked for again, for everything that’s recorded from it', { skip: process.platform === 'win32' }, async () => {
  const x = recorder(), { d, c } = x, s = c.t;
  const a = d.add('p', { k: 'a', s, e: s + 60 * MIN, t: 'It' }); await until(() => a.state === 'recording'); await wait(100);
  x.quiet(true); await wait(60); await x.at(s + 1000);
  const b = d.add('q', { k: 'a', s, e: s + 60 * MIN, t: 'It' }); c.t = s + 40e3; await d.tick(); assert.ok(await until(() => b.state === 'recording'));
  await x.at(s + 62e3); assert.ok(await until(() => a.state === 'waiting' && b.state === 'waiting'), a.state + b.state); x.quiet(false);
  await x.at(s + 70e3); await wait(300); await x.at(s + 75e3);
  assert.deepStrictEqual([a.state, b.state, x.runs(), x.most()], ['recording', 'recording', '+-+', 1]);
  await x.over();
});

test('a conversion that’s only got ready makes way for one somebody waits for, and never the other way round', async () => {
  const { Media } = require('../lib/media');
  const run = async (early) => {
    const gone = [], s = (id, x) => [id, { id, dir: id, transcode: true, lastAccess: 1, startedAt: 1, owner: 'o', ...x }];
    const m = Object.create(Media.prototype, { hw: { value: '' } });
    Object.assign(m, { sessions: new Map([s('film', {}), s('next', { early: true, lastAccess: 9 })]), getSettings: () => ({ maxTranscodes: 2 }), requireFfmpeg() {}, room: async () => Infinity, stopSession(id) { gone.push(id); this.sessions.delete(id); }, _start: async () => 'on' });
    return [await m.startSession({ input: 'x', video: 'h264', early }).catch((e) => e.status), gone];
  };
  assert.deepStrictEqual(await run(false), ['on', ['next']]);
  assert.deepStrictEqual(await run(true), [503, []]);
});
