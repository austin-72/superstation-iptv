'use strict';
// 3.0.8: old error reports gone through again — what had only been covered over is checked here.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { wireStatus } = require('../lib/util');
const { Tmdb } = require('../lib/tmdb');
const { Concurrency } = require('../lib/concurrency');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a failure the app reads isn’t sent as a 502 or 504 (a proxy puts its own page in place of those); video pieces are', () => {
  for (const p of ['/api/play/session', '/api/play/race', '/api/admin/lists', '/api/subtitles/search', '/api/party/x/stream', '/api/downloads/active']) {
    assert.strictEqual(wireStatus(p, 502), 424, p); assert.strictEqual(wireStatus(p, 504), 424, p);
  }
  for (const s of [400, 403, 404, 500, 501, 503]) assert.strictEqual(wireStatus('/api/play/session', s), s);
  for (const p of ['/api/session/abc/index.m3u8', '/api/proxy', '/api/proxy/stalker/l/live/1', '/api/local/a/b', '/api/file/x', '/api/download/x', '/api/img', '/p/abc']) assert.strictEqual(wireStatus(p, 502), 502, p);
});

test('a title whose provider’s number is wrong and whose name is only part of the one found: dropped once, not after every build', async () => {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (j) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (u.pathname === '/movie/603207') return send({ id: 603207, title: 'Music Awards', release_date: '2031-05-01' });
    if (u.pathname === '/movie/806696') return send({ id: 806696, title: 'Pnt Music Awards 2020', release_date: '2020-12-01' });
    if (u.pathname === '/search/movie') return send({ results: [{ id: 806696, title: 'Pnt Music Awards 2020', release_date: '2020-12-01' }] });
    res.writeHead(404); res.end('{}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const t = new Tmdb({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'a308-')), getKey: () => 'k', base: `http://127.0.0.1:${srv.address().port}` });
    const it = { k: 'M', t: 'movie', n: 'Music Awards', y: 2020, _ym: 1, ad: new Date(2020, 11, 5).getTime(), tmdb: '603207' };
    let dropped = 0;
    for (let i = 0; i < 6; i++) { // (each time as after a build of the catalogue: server.js startEnrich)
      if (t.doubtful(it)) { dropped++; t.map.data.m.M = t.again(t.map.data.m.M); delete t.meta.data.m.M; }
      await t.details(it);
    }
    assert.ok(dropped <= 1, `dropped ${dropped} times`);
    assert.strictEqual(t.map.data.m.M.id, 806696);
    assert.strictEqual(t.map.data.m.M.badList, 603207, 'the wrong number stays off');
    assert.deepStrictEqual(t.again({ id: 5, list: 1 }), { rc: 1, cd: 1, badList: 5 });
    assert.deepStrictEqual(t.again({ id: 5, badList: 9 }), { rc: 1, cd: 1, badList: 9 });
    // One the matches check settled isn't doubted by its name.
    t.map.data.m.V = { id: 7, type: 'movie', vf: 'length', rc: 1 }; t.meta.data.m.V = { tmdb: 7, title: 'Top Gun: Maverick', y: 2022 };
    assert.strictEqual(t.doubtful({ k: 'V', t: 'movie', n: 'Maverick' }), false);
  } finally { srv.close(); }
});

test('what the relay remembers is noted once, and said so', () => {
  const c = new Concurrency(fs.mkdtempSync(path.join(os.tmpdir(), 'a308-')));
  const e = { t: Date.now(), viewers: 3, runs: 1 };
  assert.strictEqual(c.relayStrain('L', e), true);
  assert.strictEqual(c.relayStrain('L', e), false, 'sent again after a restart');
});

// The player's reconnects, on their own: each load is noted, and fails or not as told.
function player(over) {
  const src = /PP\._fatal = function[\s\S]*?\n\};/.exec(read('web/js/player.js'))[0];
  const ctx = vm.createContext({ PP: {}, S: { settings: {} }, V: { t: (x) => x, rt: { open: () => true } }, Date, setTimeout: (f) => { ctx.q.push(f); }, q: [] });
  vm.runInContext(src, ctx);
  const p = Object.assign({ it: { k: 'x' }, token: 1, reconnects: 0, alt: -1, _altsLeft: [], vod: false, started: true, position: 0, attempt: { via: 'direct' }, loads: [], failed: 0,
    _msg() {}, _failed() { this.failed++; },
    load(it, o) { this.token++; this.started = false; this._loadAt = o.startAt || 0; this.attempt = null; this.loads.push(o); if (o.onFail) o.onFail(new Error('no')); else this._failed(new Error('no')); } }, ctx.PP, over);
  p.run = () => { let n = 0; while (ctx.q.length && n++ < 50) ctx.q.shift()(); };
  return p;
}
test('a live channel that drops gets all its reconnects, then every other way of playing it, before an error', () => {
  const p = player();
  p._fatal(new Error('ended')); p.run();
  assert.strictEqual(p.loads.filter((o) => o.only).length, 4);
  assert.strictEqual(p.loads.filter((o) => !o.only).length, 1, 'then the whole plan, once');
  assert.strictEqual(p.loads.length, 5);
  assert.strictEqual(p.failed, 1);
});
test('…with other copies: one quick reconnect, then on to those', () => {
  const p = player({ _altsLeft: [0, 1] });
  p._fatal(new Error('ended')); p.run();
  assert.strictEqual(p.loads.length, 1); assert.strictEqual(p.failed, 1);
});
test('a film’s reconnects each start where it was', () => {
  const p = player({ vod: true, position: 1234 });
  p._fatal(new Error('ended')); p.run();
  assert.deepStrictEqual(p.loads.map((o) => o.startAt), [1234, 1234, 1234, 1234]);
  assert.strictEqual(p.failed, 1);
  assert.strictEqual(p._loadAt, 1234);
});
test('taken off the lists meanwhile: no reconnects', () => {
  const p = player();
  p._fatal(Object.assign(new Error('That isn’t available'), { status: 404 })); p.run();
  assert.strictEqual(p.loads.length, 0); assert.strictEqual(p.failed, 1);
});

// The catalogue's load, with nothing kept on the device.
function catalogue(answers, nav = {}) {
  const s = read('web/js/store.js');
  const src = s.slice(s.indexOf('function whenShown()'), s.indexOf('function indexInParts('));
  const err = /V\.catalogError = function[\s\S]*?\n\};/.exec(s)[0];
  const ctx = vm.createContext({ asked: 0, console, encodeURIComponent, navigator: { onLine: true, ...nav }, document: { hidden: false }, loadStarted() {}, loadFinished() {}, setTimeout: (f) => setImmediate(f),
    S: { profile: { id: 'p' } }, V: { en: (x) => x, t: (x) => x, liteCatalog: () => true, unpackCatalog() {}, index(x) { ctx.S.items = x; }, emit() {}, saveCatalogCache() {} },
    fetch: () => { const a = answers[Math.min(ctx.asked++, answers.length - 1)]; return a instanceof Error ? Promise.reject(a) : Promise.resolve(a); } });
  vm.runInContext(src + '\n' + err, ctx);
  return ctx;
}
const res = (status, body, h = {}) => ({ status, ok: status < 400, headers: { get: (k) => h[k] || null }, text: async () => body, json: async () => JSON.parse(body) });
const good = () => res(200, '{"items":[{"k":"a"}],"version":1}');
test('the catalogue cut off on the way, or a proxy’s error page: asked again, not back to "Who’s watching?"', async () => {
  const c = catalogue([new TypeError('Failed to fetch'), res(524, '<!DOCTYPE html>'), res(200, '{"items":['), good()]);
  const d = await c.V.loadCatalog();
  assert.strictEqual(d.items.length, 1); assert.strictEqual(c.asked, 4);
});
test('…and if it never gets through: plain words, and not taken for a bug', async () => {
  const c = catalogue([new TypeError('Failed to fetch')]);
  await assert.rejects(c.V.loadCatalog(), (e) => e.offline === true && /reach the server/.test(e.message));
  const o = catalogue([new TypeError('Failed to fetch')], { onLine: false });
  await assert.rejects(o.V.loadCatalog(), (e) => e.offline === true && /offline/.test(e.message));
  assert.strictEqual(o.asked, 1, 'offline: not asked again and again');
  const r = catalogue([res(403, '{"error":"Choose a profile first"}')]);
  await assert.rejects(r.V.loadCatalog(), (e) => e.status === 403);
});
