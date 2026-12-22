'use strict';
// 3.0.10: what a second look at the second half of that version's server changes found.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'); // (another copy of the app, to see the old one fail)
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'n310s-')); process.once('exit', () => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }); return d; };
process.setMaxListeners(50);

test('subtitles with a mark that never closes, over and over: read at once, not with everyone waiting for minutes', () => {
  const { assToSrt } = require(path.join(ROOT, 'lib/subsources')), { srtToVtt } = require(path.join(ROOT, 'lib/subtitles'));
  const D = 'Dialogue: 0,0:00:01.00,0:00:02.00,x,,0,0,0,,', C = '1\n00:00:01,000 --> 00:00:02,000\n';
  const t = Date.now();
  assToSrt(D + '{' + '\\p1'.repeat(20000));
  srtToVtt(C + '{' + '\\an8'.repeat(20000));
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
  // (And as before: a drawing goes, up to its end; a line for the top stays there.)
  assert.match(assToSrt(D + '{\\p1}m 0 0 l 100 0{\\i1} 100 100{\\p0}Shop'), /\nShop\n/);
  assert.match(assToSrt(D + '{\\an8\\p1}m 0 0{\\p0}Shop{\\i1}!'), /\n\{\\an8\}Shop!\n/);
  assert.match(srtToVtt(C + '{\\i1\\an8}Up'), /line:0\nUp/);
  assert.match(srtToVtt(C + '{an8}Up'), /line:0\nUp/);
  assert.doesNotMatch(srtToVtt(C + '{\\an2}Down'), /line:0/);
});

test('a page that begins with many comments, or a broken file full of ones that never end: read at once', async () => {
  const { parse } = require(path.join(ROOT, 'lib/parse')), { probe } = require(path.join(ROOT, 'lib/health'));
  const many = '<!-- a -->'.repeat(21), t = Date.now(); // (21: each one more took twice as long, and 40 never ended)
  assert.throws(() => parse(many + '<table>x', ''));
  assert.throws(() => parse(many + '\n<html><body>Hello</body></html>', ''), /a web page, not a playlist/);
  assert.throws(() => parse('<?xml version="1.0"?>' + '<!-- '.repeat(4000) + 'x', ''));
  const page = (b) => probe('http://p/1.ts', {}, { fetch: async () => new Response(b.padEnd(6000, ' '), { headers: { 'content-type': 'text/html' } }) });
  assert.strictEqual((await page(many + '<table>x')).ok, true);
  assert.match((await page(many + '<html><body>Not from your country</body>')).err, /Not from your country/);
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
  const x = parse('<?xml version="1.0"?><!-- one --><playlist><!-- two --><trackList><track><location>http://a/b.mp4</location><title><![CDATA[A & B]]></title></track></trackList></playlist><!-- open', '');
  assert.strictEqual(x.items.map((i) => i.name + ' ' + i.url).join('|'), 'A & B http://a/b.mp4');
});

test('other apps’ sign-in: ten tries for each login, but not ten times as many for an address that tries them all; a house with a few old boxes goes on', async () => {
  const { Outputs } = require(path.join(ROOT, 'lib/outputs'));
  const names = Array.from({ length: 9 }, (_, i) => 'kid' + i);
  let ip = '9.9.9.9';
  const out = new Outputs({ dir: tmp(), accounts: { profile: (id) => (names.includes(id) ? { id, name: id } : null) }, clientIp: () => ip });
  for (const n of names) out.setLogin(n, 'right-' + n);
  const tries = async (n, pw) => { try { return (await out._auth({}, n, pw)) ? 'in' : 'wrong'; } catch (e) { return e.status; } };
  // A house: three boxes with old passwords, each asking for as long as it's let; everyone else is let in all along.
  ip = '7.7.7.7';
  for (let i = 0; i < 30; i++) for (const n of names.slice(0, 3)) await tries(n, 'old' + (i % 2));
  assert.strictEqual(await tries('kid8', 'right-kid8'), 'in');
  assert.strictEqual(await tries('kid0', 'right-kid0'), 429);
  // Somebody who knows all nine names, all at once.
  ip = '9.9.9.9';
  const got = await Promise.all(names.flatMap((n) => Array.from({ length: 12 }, (_, i) => tries(n, 'guess' + i))));
  const n = got.filter((x) => x === 'wrong').length;
  assert.ok(n > 40 && n <= 60, `${n} passwords tried`);
  assert.strictEqual(await tries('kid7', 'right-kid7'), 429);
  // (Right ones aren't counted, however many; and it's over after a quarter of an hour.)
  ip = '5.5.5.5';
  for (let i = 0; i < 70; i++) { out.authCache.clear(); assert.strictEqual(await tries(names[i % 9], 'right-' + names[i % 9]), 'in'); }
  ip = '9.9.9.9';
  for (const x of out.fails.values()) { x.since -= 16 * 60e3; if (x.blockedUntil) x.blockedUntil -= 16 * 60e3; }
  assert.strictEqual(await tries('kid7', 'right-kid7'), 'in');
});

test('a connection several share (a channel converted once for them, a watch party) counts for as long as one of them is on it, and is taken from all of them', () => {
  const { listUsage, mineOnly } = require(path.join(ROOT, 'lib/usage'));
  const c = (id, k) => ({ id, pid: 'p-' + id, deviceName: 'TV ' + id, playing: { k, n: k } });
  const of = (conns, how) => listUsage(conns, { listOf: () => 'L', sharedPartyOf: (x) => (x.playing.k === 'news' ? how : '') }).get('L');
  let u = of([c('a', 'news'), c('b', 'news'), c('d', 'sport')], 'conv:x');
  assert.strictEqual(u.length, 2);
  // (The first of them going to another channel: the other is still on this one. It counted as free, and the next stream was refused.)
  assert.deepStrictEqual(['a', 'b', 'd', ''].map((me) => u.filter((x) => !mineOnly(x, me)).length), [2, 2, 1, 2]);
  assert.deepStrictEqual(u[0].viewers.map((v) => [v.id, v.pid, v.deviceName]), [['a', 'p-a', 'TV a'], ['b', 'p-b', 'TV b']]);
  // A watch party changes channel together: its connection is its own to give up.
  u = of([c('a', 'news'), c('b', 'news'), c('d', 'sport')], 'party1');
  assert.deepStrictEqual(['a', 'b', 'd'].map((me) => u.filter((x) => !mineOnly(x, me)).length), [1, 1, 1]);
});

const net = require('net'), { spawn } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await fn(); if (v) return v; await wait(20); } return null; };
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
/** The real server on its own data folder. */
async function server(data, { env = {}, args = [] } = {}) {
  const port = await freePort(), s = { out: '', cookie: '', base: `http://127.0.0.1:${port}` };
  s.app = spawn(process.execPath, [...args, path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const o of [s.app.stdout, s.app.stderr]) o.on('data', (d) => { s.out += d; });
  s.gone = () => s.app.exitCode !== null || s.app.signalCode !== null;
  s.api = async (method, p, body, headers) => {
    const r = await fetch(s.base + p, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: s.cookie, ...headers }, body: body && JSON.stringify(body) });
    const c = r.headers.getSetCookie(); if (c.length) s.cookie = c[0].split(';')[0];
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, body: j, text: t };
  };
  s.admin = async () => {
    await s.api('POST', '/api/login', { password: 'pw-test' });
    const p = (await s.api('POST', '/api/profiles', { name: 'Ada', avatar: 1, pin: '1234' })).body;
    await s.api('POST', `/api/profiles/${p.id}/select`, { pin: '1234' });
    return p.id;
  };
  await until(() => /\] Ready /.test(s.out) || s.gone());
  assert.match(s.out, /\] Ready /, s.out.slice(-800));
  return s;
}

test('what’s changed in the server’s last moment is saved too; in a small container it keeps to its share of the memory', { timeout: 60000 }, async () => {
  const dir = tmp(), small = path.join(dir, 'small.js'), data = path.join(dir, 'data');
  fs.writeFileSync(small, 'process.constrainedMemory = () => 4 * 2 ** 30; require("os").totalmem = () => 64 * 2 ** 30;');
  const s = await server(data, { env: { NO_RESPAWN: '', NODE_OPTIONS: '' }, args: ['-r', small] });
  try {
    const gb = +/memory limit ([\d.]+) GB/.exec(s.out)[1];
    assert.ok(gb > 2 && gb < 3, `${gb} GB of 4`); // (all 4 before: killed there without ever having tidied up)
    const id = await s.admin();
    assert.ok(id);
    await wait(400);
    s.app.kill('SIGTERM');
    let last = 0;
    for (let i = 1; i < 500 && !s.gone(); i++) { const r = await s.api('PUT', '/api/admin/settings', { epgDays: 1 + (i % 20), transcodeCrf: 16 + (i % 19) }).catch(() => null); if (!r || r.status !== 200) break; last = i; await wait(5); }
    await until(() => s.gone(), 8000);
    const kept = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
    if (last) assert.deepStrictEqual([kept.epgDays, kept.transcodeCrf], [1 + (last % 20), 16 + (last % 19)], `the last of ${last} changes`);
  } finally { s.app.kill('SIGKILL'); }
});

test('another app tunes in and something read beside it has to stop: the provider is given a moment before the app goes there', async () => {
  const { Outputs } = require(path.join(ROOT, 'lib/outputs'));
  const it = { k: 'c1', n: 'News', t: 'live', u: 'http://p/live/u/p/1.ts', src: 'l1', g: 'G' };
  let gave = 1, stopped = 0;
  const out = new Outputs({ dir: tmp(), accounts: { profile: () => ({ id: 'p', name: 'Ann' }) }, clientIp: () => '10.0.0.2', settings: () => ({}), lists: { all: () => [] }, connLimit: () => 2, usage: () => 1, held: { giveWay: () => { if (gave) stopped = Date.now(); return gave; } } });
  out.setLogin('p', 'right-one');
  out.keyOf = () => 'c1'; out._item = () => it; out._target = async () => ({ redirect: it.u });
  const ask = async () => { const r = { writeHead: (n, h) => { r.sent = Date.now(); r.to = h.Location; }, end() {} }; await out.xtStream({ headers: {} }, r, 'live', 'ann', 'right-one', '1.ts'); return r; };
  let r = await ask();
  assert.strictEqual(r.to, it.u);
  assert.ok(r.sent - stopped > 900, `${r.sent - stopped} ms after`);
  gave = 0;
  const t = Date.now();
  r = await ask();
  assert.ok(r.sent - t < 500, 'at once when nothing had to');
});

test('a live connection that drops and comes back doesn’t end the reading of the film’s subtitles; one that stays away does', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), from = src.indexOf('hub.onClose = (c) => {'), to = src.indexOf('/**', src.indexOf('const leftTitle', from));
  const hub = { conns: new Set() }, left = [], timers = [];
  new Function('hub', 'p5', 'relayFinished', 'held', 'log', 'setTimeout', src.slice(from, to))(hub, { onClose() {} }, { poke() {} }, { left: (k) => left.push(k) }, () => {}, (fn, ms, ...a) => { timers.push(() => fn(...a)); return { unref() {} }; });
  hub.onClose({ id: 'a', playing: { k: 'film' } });
  assert.deepStrictEqual(left, []);
  hub.conns.add({ id: 'b', playing: { k: 'film' } }); // (back)
  timers.forEach((f) => f());
  assert.deepStrictEqual(left, []);
  hub.conns.clear();
  timers.forEach((f) => f());
  assert.deepStrictEqual(left, ['film']);
});
