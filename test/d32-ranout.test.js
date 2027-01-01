'use strict';
// 3.3.0, from an evening's reports: a provider whose account had run out answered every film and episode with the same ten
// minutes of video asking to renew, and the app went on playing it, as the first copy of everything. And from the same
// evening: a console that never asked for the episode it was given, and a tab paused all day that kept an account "in use".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), vm = require('vm');
const { spawn } = require('child_process');
const { Lists } = require('../lib/lists'), { CopyLens } = require('../lib/copyfit'), { Formats } = require('../lib/formats'), { Dvr } = require('../lib/dvr'), { listUsage } = require('../lib/usage');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d32-${n}-`));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const until = async (fn, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(50); } return false; };
const DAY = 86400e3;

test('an account that has run out: by the provider’s word, or its day having passed without an "Active" since', () => {
  const now = Date.now(), over = (account) => Lists.prototype.over.call({ store: { data: { lists: [{ id: 'a', account }] } } }, 'a');
  for (const s of ['Expired', 'expired', 'Banned', 'Disabled']) assert.strictEqual(over({ status: s, expires: now + DAY, checkedAt: now }), true, s);
  assert.strictEqual(over({ status: 'Active', expires: now + DAY, checkedAt: now }), false);
  assert.strictEqual(over({ status: 'Active', expires: now - 60e3, checkedAt: now - DAY }), true, 'the day it gave has passed');
  assert.strictEqual(over({ status: 'Active', expires: now - DAY, checkedAt: now }), false, 'it says "Active" since: the day means nothing');
  assert.strictEqual(over({ status: 'Active', expires: null, checkedAt: now }), false);
  for (const a of [undefined, null, {}, { status: '' }, { status: 'ok' }]) assert.strictEqual(over(a), false);
  assert.strictEqual(Lists.prototype.over.call({ store: { data: { lists: [] } } }, 'gone'), false);
});

test('what was learned of its files since that day is forgotten; what was known before, and of other lists, stays', () => {
  const dir = tmp('learn'), c = new CopyLens(dir), at = Date.now() - DAY;
  c.set('L1:m:1', 6000); c.s.data.m['L1:m:1'].at = at - 5000; c.set('L1:m:2', 600); c.set('L2:m:3', 600);
  assert.strictEqual(c.forget('L1', at), 1);
  assert.deepStrictEqual([c.get('L1:m:1'), c.get('L1:m:2'), c.get('L2:m:3')], [6000, 0, 600]);
  const f = new Formats(dir), pr = { vcodec: 'h264', acodec: 'aac', width: 1920, height: 1080 };
  f.note('L1:e:1', pr, Formats.kin('L1', 'show', 'a.mkv')); f.note('L2:e:1', pr, Formats.kin('L2', 'show', 'a.mkv'));
  assert.strictEqual(f.forget('L1', at), 2);
  assert.ok(!f.get('L1:e:1') && !f.like('L1|show|mkv') && f.get('L2:e:1') && f.like('L2|show|mkv'));
});

/** A provider with these films; .user: what its account says. */
function panel(films) {
  const o = { user: {}, asked: 0 };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), a = u.searchParams.get('action') || '';
    if (u.pathname !== '/player_api.php') { res.writeHead(200, { 'Content-Type': 'video/mp4' }); return res.end('x'); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (!a) o.asked++;
    res.end(JSON.stringify(!a ? { user_info: { auth: 1, status: 'Active', exp_date: String(Math.round((Date.now() + 90 * DAY) / 1000)), max_connections: '1', active_cons: '0', ...o.user }, server_info: { timezone: 'UTC' } }
      : a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? films.map((n, i) => ({ stream_id: 70 + i, name: n, category_id: '1', container_extension: 'mp4' })) : []));
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(Object.assign(o, { url: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } }))));
}

test('its copies aren’t played while another list has the title; where none does, that’s said; renewed, they’re back', { timeout: 120000 }, async () => {
  const A = await panel(['Two Places (2011)', 'Only Here (2012)']), B = await panel(['Two Places (2011)']), port = await freePort();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('data'), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    assert.ok(await until(() => /Ready/.test(out), 40000), out);
    await api('POST', '/api/login', { password: 'pw-test' });
    await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
    for (const [name, p] of [['A', A], ['B', B]]) assert.strictEqual((await api('POST', '/api/admin/lists', { type: 'xtream', name, server: p.url, username: 'u', password: 'p' })).status, 200);
    let two, one;
    assert.ok(await until(async () => { const l = (await api('GET', '/api/catalog')).body.items || []; two = l.find((i) => /^Two Places/.test(i.n)); one = l.find((i) => /^Only Here/.test(i.n)); return two && (two.a || []).length === 1 && one; }), out);
    const play = async (it) => { const r = await api('POST', '/api/play/sources', { k: it.k, origin: 'http://x' }); return r.status === 200 ? r.body.sources.map((s) => s.name) : [r.status, r.body.error]; };
    const check = () => api('POST', '/api/admin/accounts/check', {});
    assert.deepStrictEqual((await play(two)).sort(), ['A', 'B']);
    // A runs out.
    A.user = { status: 'Expired', exp_date: String(Math.round(Date.now() / 1000) - 3600) };
    await check();
    assert.deepStrictEqual(await play(two), ['B']);
    const src = (await api('GET', `/api/title/${two.k}/sources?ask=0`)).body;
    assert.deepStrictEqual([src.sources.map((s) => s.name), src.off], [['B'], ['A']], 'the title’s page: left out, and named');
    const main = two.k, r = await api('POST', '/api/play/reach', { k: main, alt: src.sources[0].alt === -1 ? 0 : -1, origin: 'http://x' });
    assert.deepStrictEqual([r.status, r.body.error], [403, 'The account on “A” has run out.'], 'asked for by number: the player goes on to the next');
    assert.deepStrictEqual(await play(one), [410, 'The account on “A” has run out, and this isn’t on another list.']);
    assert.deepStrictEqual((await api('POST', '/api/play/length', { k: one.k, alt: -1, d: 600 })).body, { ok: false, over: true }, 'how long its notice is says nothing about the film');
    // Renewed: as soon as it's been asked again.
    A.user = {}; await check();
    assert.deepStrictEqual((await play(two)).sort(), ['A', 'B']); assert.deepStrictEqual(await play(one), ['A']);
  } finally { srv.kill('SIGKILL'); A.close(); B.close(); }
});

test('a recording on such a channel says why, and starts when the account is renewed', async () => {
  const dvr = new Dvr(tmp('dvr'), { ffmpeg: () => ({ available: true, bin: 'none', netArgs: () => [] }), source: () => ({ input: 'x', headers: {} }), programmes: () => [], allowed: () => true, connFree: () => true, over: () => why }, { tick: 1e9 });
  let now = 1.8e12, why = 'The account on “A” has run out, and this isn’t on another list.'; dvr.now = () => now; dvr.room = () => 500e9;
  const r = dvr.add('p1', { k: 'c1', s: now + 60e3, e: now + 3600e3, t: 'News' });
  now += 120e3; await dvr.tick();
  assert.deepStrictEqual([r.state, r.err], ['waiting', why]);
  now += 3600e3 + 3 * 3600e3; await dvr.tick();
  assert.deepStrictEqual([r.state, r.err], ['failed', why], 'not "no free connection"');
});

test('a screen paused for a good while doesn’t count as using the account', () => {
  const on = (o) => ({ id: 'c', pid: 'p', playing: { k: 'f', alt: -1, ...o } }), use = (c) => (listUsage([c], { listOf: () => 'L' }).get('L') || []).length;
  assert.strictEqual(use(on({})), 1); assert.strictEqual(use(on({ idle: true })), 0);
  // The page: after 15 minutes of pause, and again as it plays on.
  const src = read('web/js/player.js'), i = src.indexOf('PP._watching = function'), said = [], timers = [];
  let now = 1e9; const V = { rt: { presence: (x) => said.push(x) } };
  const ctx = vm.createContext({ PP: {}, V, Date: { now: () => now }, setInterval: (f) => { timers.push(f); return timers.length; }, clearInterval: (n) => { if (n) timers[n - 1] = null; } });
  vm.runInContext(src.slice(i, src.indexOf('PP._error = function', i)), ctx);
  const p = Object.assign(Object.create(ctx.PP), { it: { k: 'f', n: 'A film', t: 'movie' }, started: true, vod: true, position: 50, alt: 0, video: { paused: true } });
  const go = (min) => { for (let m = 0; m < min; m++) { now += 60e3; timers.forEach((f) => f && f()); } };
  p._idlePause(true); go(14); assert.strictEqual(said.length, 0); go(2);
  assert.strictEqual(said.length, 1); assert.strictEqual(said[0].idle, true); go(30); assert.strictEqual(said.length, 1);
  p.video.paused = false; p._idlePause(false); assert.strictEqual(said.length, 2); assert.ok(!said[1].idle);
  p.video.paused = true; p._idlePause(true); go(5); p.video.paused = false; p._idlePause(false); go(30); assert.strictEqual(said.length, 2, 'a short one says nothing');
});

test('a console that never asks for its conversion is given it once more, six seconds on; one that did isn’t disturbed', async () => {
  const src = read('web/js/player.js'), i = src.indexOf('    var nudgeT = 0, nudge = function'), j = src.indexOf('    self._onSession = a.via', i);
  const run = async (asked, over = {}) => {
    const did = [], v = { readyState: 0, removeAttribute: (n) => did.push('no ' + n), load: () => did.push('load'), ...over.v };
    const a = {}, h = { a, token: 5, url: '/s/index.m3u8', rel: 0 }, self = { token: 5, sessionId: 's1', _hlsAttach: h, _hlsWay: 'native', _attachHls: (x, t, u) => did.push('given ' + u), ...over.self };
    const ctx = vm.createContext({ self, v, a, token: 5, done: false, fail() {}, document: { hidden: false }, V: { crumb() {}, api: () => Promise.resolve({ alive: true, asked }) }, out: {} });
    vm.runInContext(src.slice(i, j) + '\nout.nudge = nudge;', ctx);
    ctx.out.nudge(); await wait(5);
    return did.join(', ');
  };
  assert.strictEqual(await run({ list: 0, pieces: 0, made: 150 }), 'no src, load, given /s/index.m3u8');
  assert.strictEqual(await run({ list: 1, pieces: 0, made: 3 }), '', 'it has asked: it’s loading');
  assert.strictEqual(await run({ list: 0 }, { v: { readyState: 1 } }), '');
  assert.strictEqual(await run({ list: 0 }, { self: { _hlsWay: 'hlsjs' } }), '');
  assert.strictEqual(await run({ list: 0 }, { self: { token: 6 } }), '', 'another title since');
});
