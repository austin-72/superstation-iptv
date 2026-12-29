'use strict';
// 3.1.2, from a viewer's report and the "Slow to start" ones: what's said when a provider refuses one file, and a picture
// a device says it can show and then can't.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), vm = require('vm');
const { spawn, spawnSync } = require('child_process');
const cfg = require('../lib/config');
const skip = spawnSync(cfg.ffmpeg, ['-version']).status !== 0 && 'no ffmpeg';
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d28-${n}-`));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const until = async (fn, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const plain = (x) => JSON.parse(JSON.stringify(x));

test('a provider refusing one film: what its account says, not a guess', { skip, timeout: 120000 }, async () => {
  let user = {}, silent = false;
  const base = { auth: 1, status: 'Active', exp_date: String(Math.round(Date.now() / 1000) + 9e6), max_connections: '1', active_cons: '0' };
  const p = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), a = u.searchParams.get('action') || '';
    if (u.pathname !== '/player_api.php') { res.writeHead(403); return res.end(); }
    if (!a && silent) { res.writeHead(500); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(!a ? { user_info: { ...base, ...user }, server_info: { timezone: 'UTC' } } : a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? [{ stream_id: 7, name: 'Refused One (2011)', category_id: '1', container_extension: 'mkv' }] : []));
  });
  await new Promise((ok) => p.listen(0, '127.0.0.1', ok));
  const port = await freePort();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('data'), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    assert.ok(await until(() => /Ready/.test(out), 20000), out);
    await api('POST', '/api/login', { password: 'pw-test' });
    await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
    await api('POST', '/api/admin/lists', { type: 'xtream', name: 'Best TV', server: `http://127.0.0.1:${p.address().port}`, username: 'u', password: 'p' });
    let it = null;
    assert.ok(await until(async () => { it = ((await api('GET', '/api/catalog')).body.items || []).find((i) => i.n.startsWith('Refused One')); return it; }), out);
    const lid = (await api('GET', '/api/admin/lists')).body; assert.ok(lid);
    const said = async (o, off = false) => {
      user = o; silent = off;
      await wait(5100 - Math.min(5100, Date.now() - asked)); // (the account was asked a moment ago: not again within 5 seconds)
      const r = await api('POST', '/api/play/session', { k: it.k, mode: 'remux', codecs: ['h264'] });
      asked = Date.now();
      assert.strictEqual(r.status, 403, JSON.stringify(r.body));
      return r.body.error;
    };
    let asked = Date.now();
    assert.strictEqual(await said({}), 'The provider refused this stream (403), but the account on “Best TV” works. This one is probably missing or broken there.');
    assert.strictEqual(await said({ active_cons: '1' }), 'The provider refused this stream (403): the account on “Best TV” is in use on another device.');
    assert.strictEqual(await said({ exp_date: '1600000000' }), 'The provider refused this stream (403): the account on “Best TV” has run out.');
    assert.strictEqual(await said({ status: 'Banned' }), 'The provider refused this stream (403): the account on “Best TV” isn’t active.');
    assert.strictEqual(await said({}, true), 'The provider refused this stream (403). The account may be in use on another device, or expired.', 'the account couldn’t be asked: as before');
    assert.strictEqual(await said({ auth: 0 }), 'The provider refused this stream (403): the account on “Best TV” isn’t accepted any more. It may have run out.');
  } finally { srv.kill('SIGKILL'); p.closeAllConnections(); p.close(); }
});

test('each of those is known for what it is: Channel health, the error reports, French', () => {
  const src = read('server.js'), { classify } = require('../lib/health');
  const of = (tail) => `The provider refused this stream (403)${tail}`;
  const acct = [': the account on “X” isn’t accepted any more. It may have run out.', ': the account on “X” has run out.', ': the account on “X” isn’t active.', ': the account on “X” is in use on another device.'];
  for (const t of acct) assert.strictEqual(classify(of(t), 403), 'busy', 'the account’s doing, not the channel’s: ' + t);
  const gone = ', but the account on “X” works. This one is probably missing or broken there.';
  assert.strictEqual(classify(of(gone), 403), 'dead');
  const T = JSON.parse(read('web/lang/fr.json')), all = T.texts || T.t || T;
  for (const t of [...acct, gone]) {
    const key = of(t).replace('403', '{a}').replace('“X”', '“{b}”');
    assert.ok(JSON.stringify(all).includes(JSON.stringify(key)), key);
    assert.ok(src.includes(t.replace(/^: the account on “X” /, ' ').replace('X', '${l.name}').trim()), t);
  }
});

// ---------------------------------------------------------------- a picture the device can't show after all
const player = read('web/js/player.js');
const cut = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); return src.slice(i, src.indexOf(b, i) + b.length); };
function device() {
  const kept = {}, store = {};
  let now = 1.8e12;
  const V = { ls: { get: (k, d) => (k in kept ? JSON.parse(kept[k]) : d), set: (k, v) => { kept[k] = JSON.stringify(v); } }, crumb() {} };
  const ctx = vm.createContext({ V, window: { localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } } }, Date: { now: () => now }, Math, JSON, Object, Array });
  vm.runInContext(cut(player, 'V.cantShow = (function', '\n})();') + cut(player, 'var turnedDown = ', '};\n') + cut(player, 'var noDirectKey = ', '\nV.noShow = perCopy(\'vp.noShow\');\n') + cut(player, 'var reencoded = ', '};\n') + cut(player, 'var noDirectPlan = ', '\n};\n') + '\nthis.turnedDown = turnedDown; this.reencoded = reencoded; this.planFor = noDirectPlan;', ctx);
  return { V, ctx, later: (ms) => { now += ms; } };
}
test('a kind of picture that failed with two titles is known; one title alone says nothing about others', () => {
  const { V, later } = device();
  V._caps = {};
  V.cantShow.note('hevc', 3840, 1600, 'yuv420p10le', 'film1');
  assert.strictEqual(V._caps, null, 'what the server is told is made again');
  V.cantShow.note('hevc', 3840, 1600, 'yuv420p10le', 'film1');
  assert.deepStrictEqual(plain(V.cantShow.rules()), []);
  V.cantShow.note('h265', 3840, 2160, 'yuv420p10le', 'film2');
  assert.deepStrictEqual(plain(V.cantShow.rules()), [{ c: 'hevc', s: 2160, ten: true }], 'a wide film counts by its width');
  V.cantShow.note('mpeg4', 640, 480, '', 'film3'); V.cantShow.note('hevc', 0, 0, '', 'film3');
  assert.strictEqual(plain(V.cantShow.rules()).length, 1);
  later(15 * 86400e3);
  assert.deepStrictEqual(plain(V.cantShow.rules()), [], 'asked again after two weeks');
});
test('the server has such pictures converted, puts other copies first, and leaves the rest as they are', () => {
  const { Media } = require('../lib/media');
  const need = (p, no) => Media.prototype.needsVideoTranscode.call({}, { vcodec: 'hevc', pixfmt: 'yuv420p10le', width: 3840, height: 1600, ...p }, ['h264', 'hevc'], no && { no });
  const no = [{ c: 'hevc', s: 2160, ten: true }];
  assert.strictEqual(need({}, null), false);
  assert.strictEqual(need({}, no), true);
  assert.strictEqual(need({ pixfmt: 'yuv420p' }, no), false, '8-bit wasn’t what failed');
  assert.strictEqual(need({ width: 1920, height: 1080 }, no), false, 'nor 1080p: played as it is, as before');
  assert.strictEqual(need({ vcodec: 'h264', pixfmt: 'yuv420p' }, no), false);
  const src = read('server.js'), c = vm.createContext({});
  vm.runInContext(cut(src, 'function playScore(', '\n}\n') + cut(src, 'function notShown(', '\n}\n') + cut(src, 'function playScore1(', '\n}\n') + cut(src, 'function cantShow(', '\n}\n') + 'this.f = playScore; this.t = cantShow;', c);
  const caps = { mkv: true, hevc: true, mb: true }, ten = { v: 'hevc', a: 'aac', pix: 'yuv420p10le' };
  assert.strictEqual(c.f('http://p/1.mkv', ten, caps, '4K'), 1);
  assert.strictEqual(c.f('http://p/1.mkv', ten, { ...caps, no }, '4K'), 4);
  assert.strictEqual(c.f('http://p/1.mkv', null, { ...caps, no }, '4K'), 4, 'a 4K copy nobody says more about counts as HEVC');
  assert.strictEqual(c.f('http://p/1.mkv', ten, { ...caps, no }, '1080p'), 1);
  assert.strictEqual(c.f('http://p/1.mkv', null, { ...caps, no }, ''), 1);
  assert.deepStrictEqual(plain(c.t([{ c: 'hevc', s: 2160.4, ten: true, x: 1 }, { c: 'rm', s: 100 }, null, { c: 'av1', s: 'x' }])), [{ c: 'hevc', s: 2160, ten: true }]);
  assert.deepStrictEqual(plain(c.t('no')), []);
});
test('only the decoder’s own words count, and the copy it was about is converted right away from then on', () => {
  const { V, ctx } = device();
  const e = (msg) => ({ message: 'This browser can’t play this format.', detail: { mediaError: 4, msg } });
  assert.ok(ctx.turnedDown(e('PipelineStatus::DECODER_ERROR_NOT_SUPPORTED: video decoder initialization failed with DecoderStatus::Codes::kUnsupportedConfig')));
  for (const m of ['PipelineStatus::DECODER_ERROR_NOT_SUPPORTED: audio decoder initialization failed', 'MEDIA_ELEMENT_ERROR: Format error', '']) assert.ok(!ctx.turnedDown(e(m)), m);
  assert.ok(!ctx.turnedDown(new Error('It didn’t start in time.')));
  const plan = [{ via: 'party' }, { via: 'direct', kind: 'native' }, { via: 'browser', kind: 'mb' }, { via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }], it = { k: 'f', t: 'movie' };
  const ways = (p) => plain(p).map((x) => x.mode || x.via);
  assert.strictEqual(ctx.planFor(plan, it, 2).length, 5);
  V.noShow(it, 2, true);
  assert.deepStrictEqual(ways(ctx.planFor(plan, it, 2)), ['party', 'transcode']);
  assert.strictEqual(ctx.planFor(plan, it, 3).length, 5, 'its other copies as before');
  assert.strictEqual(ctx.planFor(plan.slice(0, 3), it, 2).length, 3, 'nothing converts here: tried all the same');
  // (In the player: the ways left after such a failure.)
  assert.match(player, /if \(turnedDown\(e\)\) \{[\s\S]{0,200}var conv = reencoded\(plan\.slice\(i \+ 1\)\);\s*if \(conv\) plan = plan\.slice\(0, i \+ 1\)\.concat\(conv\);/);
});

// ---------------------------------------------------------------- too slow to begin; and on to the next one
test('a film that only trickles in: the next copy that answered', () => {
  const ctx = vm.createContext({ PP: {} });
  vm.runInContext(cut(player, 'PP._trickles = ', '\n};\n') + cut(player, 'PP._nextGood = ', '\n};\n'), ctx);
  const p = (o) => Object.assign(Object.create(ctx.PP), { attemptVia: 'direct', alt: -1, _altsLeft: [3, 0, 1], video: { readyState: 1, networkState: 2, buffered: { length: 1, start: () => 0, end: () => 0.3 } } }, o);
  assert.strictEqual(p()._trickles(), true);
  assert.strictEqual(p({ attemptVia: 'session' })._trickles(), false, 'the server is converting it');
  assert.strictEqual(p({ video: { readyState: 3, networkState: 2, buffered: { length: 0 } } })._trickles(), false);
  assert.strictEqual(p({ video: { readyState: 1, networkState: 2, buffered: { length: 1, start: () => 0, end: () => 6 } } })._trickles(), false, 'there’s enough here: it isn’t the provider');
  const r = { cur: -1, order: [{ alt: 1, ok: true, ms: 300 }, { alt: -1, ok: true, ms: 500 }, { alt: 0, ok: true, ms: 800 }, { alt: 3, ok: false }] };
  assert.strictEqual(p()._nextGood(r).alt, 0, 'in the order they’re tried');
  assert.strictEqual(p({ alt: 2 })._nextGood(r), null); assert.strictEqual(p({ _altsLeft: [3] })._nextGood(r), null); assert.strictEqual(p()._nextGood(null), null);
});
test('an episode that can’t be had: on with the next one, first when it’s this one file that’s missing', () => {
  const run = (msg, o = {}) => {
    let shown = null; const played = [];
    const V = { t: (x) => x, tm: (x) => x, $: () => null, icon: () => '', announce() {}, play: (n, x) => played.push(n.k, x.startAt), nextInOrder: () => (o.last ? null : { k: 'e2' }) };
    const ctx = vm.createContext({ PP: {}, V, S: { settings: { ffmpeg: true } } });
    vm.runInContext(cut(player, 'PP._error = ', '\n};\n'), ctx);
    const p = Object.assign(Object.create(ctx.PP), { it: { k: 'e1', t: o.t || 'episode' }, el: { classList: { add() {} } }, attempt: { via: 'session' }, _notWatching() {}, _teardownMedia() {}, _healthFail() {}, _msg: (m) => { shown = m; }, load: () => played.push('again') });
    p._error(new Error(msg), o.cut);
    return { b: shown.actions.map((a) => a.label + (a.primary ? '*' : '')), press: (i) => { shown.actions[i].fn(); return played; } };
  };
  const gone = 'The provider refused this stream (403), but the account on “X” works. This one is probably missing or broken there.';
  const a = run(gone);
  assert.deepStrictEqual(plain(a.b), ['Next episode*', 'Try again']); assert.deepStrictEqual(plain(a.press(0)), ['e2', 0]);
  assert.deepStrictEqual(plain(run('The provider’s server had a problem (500). Try again in a moment.').b), ['Try again*', 'Next episode']);
  assert.deepStrictEqual(plain(run(gone, { last: true }).b), ['Try again*']);
  assert.deepStrictEqual(plain(run(gone, { t: 'movie' }).b), ['Try again*']);
});
