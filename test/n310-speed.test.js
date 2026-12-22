// How quickly the app starts and answers with a big catalogue (3.0.10).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');
const js = (f) => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

// ---------------------------------------------------------------- what comes first
function withPages(env, fn) {
  const had = {};
  for (const k of Object.keys(env)) { had[k] = process.env[k]; process.env[k] = env[k]; }
  const f = require.resolve('../lib/catalog'), was = require.cache[f];
  delete require.cache[f];
  try { return fn(require('../lib/catalog').Catalog); } finally {
    for (const k of Object.keys(env)) if (had[k] === undefined) delete process.env[k]; else process.env[k] = had[k];
    if (was) require.cache[f] = was; else delete require.cache[f];
  }
}
function build(C, nLive, nFilm) {
  const items = [];
  for (let i = 0; i < nFilm; i++) items.push({ name: `Film n${i}`, type: 'movie', url: `http://p/movie/${i}.mp4`, group: 'Movies' });
  for (let i = 0; i < nLive; i++) items.push({ name: `Channel ${i}`, type: 'live', url: `http://p/live/${i}.ts`, group: 'TV' });
  const parsed = new Map([['A', { items, epgUrls: [] }]]);
  const c = new C({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ hiddenGroups: [], hiddenKeys: [], groupRules: [] }) });
  c.build();
  return c;
}
const read = (out) => out.pages.map((g) => JSON.parse(zlib.gunzipSync(g)));

test('a TV’s first page has channels and films, however many channels there are; all of it, once, each kind in its order', async () => {
  const p = { id: 'p', restrictions: {} };
  const [pages, whole] = await withPages({ CATALOG_LITE_PAGE: '20' }, async (C) => { const c = build(C, 90, 40); return [read(await c.payloadAsync(p, true)), read(await c.payloadAsync(p))]; });
  assert.deepStrictEqual(pages.map((x) => x.items.length), [20, 20, 20, 20, 20, 20, 10]);
  const kinds = (l) => l.reduce((o, x) => { o[x.t] = (o[x.t] || 0) + 1; return o; }, {});
  assert.deepStrictEqual(kinds(pages[0].items), { live: 12, movie: 8 }, 'the first page: some of each (no series, so more channels)');
  const all = pages.flatMap((x) => x.items), full = whole[0].items;
  assert.strictEqual(new Set(all.map((x) => x.k)).size, 130);
  for (const t of ['live', 'movie']) assert.deepStrictEqual(all.filter((x) => x.t === t).map((x) => x.k), full.filter((x) => x.t === t).map((x) => x.k));
});

test('a big catalogue begins with a small page; one that isn’t big is sent whole', async () => {
  const p = { id: 'p', restrictions: {} };
  const [big, small] = await withPages({ CATALOG_PAGE: '30000' }, async (C) => [read(await build(C, 9000, 17000).payloadAsync(p)), read(await build(C, 9000, 14000).payloadAsync(p))]);
  assert.deepStrictEqual(big.map((x) => x.items.length), [12000, 14000]);
  assert.ok(big.every((x, i) => x.page === i && x.pages === 2 && x.total === 26000));
  assert.ok(big[0].items.some((x) => x.t === 'movie') && big[0].items.some((x) => x.t === 'live'));
  assert.strictEqual(new Set(big.flatMap((x) => x.items).map((x) => x.k)).size, 26000);
  assert.deepStrictEqual(small.map((x) => x.items.length), [23000]);
});

// ---------------------------------------------------------------- what Home needs, asked for by name
function store(answer, over = {}) {
  const asked = [];
  const V = { t: (x) => x, en: (x) => x, emit() {}, renderShell() {}, redraw() {}, idle: (f) => setImmediate(() => f({ timeRemaining: () => 5 })), debounce: (f) => f, ls: { get: () => null, set() {} }, inList: () => false,
    api: async (u) => { asked.push(u); return answer(u); } };
  const S = { profile: { id: 'me' }, data: { progress: {}, history: [], favs: [], list: [] }, ...over };
  const ctx = vm.createContext({ V, S, console, Map, Set, Promise, setTimeout, setInterval() {}, encodeURIComponent, decodeURIComponent, location: { protocol: 'http:', hash: over.hash || '#/home' }, navigator: {}, window: { addEventListener() {} }, document: { addEventListener() {}, body: { dataset: {} } } });
  vm.runInContext(js('store.js'), ctx);
  return { V, S, asked, ctx };
}
const film = (k) => ({ k, t: 'movie', n: k }), show = (k) => ({ k, t: 'show', n: k, x: 1 });

test('Continue watching has its films and series while most of the catalogue is still coming', async () => {
  const eps = [1, 2].map((e) => ({ k: 'e' + e, t: 'episode', sk: 's9', s: 1, e, n: 'E' + e }));
  const x = store((u) => (/\/episodes$/.test(u) ? eps : { items: /whole=1/.test(u) ? [film('m9'), show('s9'), film('gone')] : [] }));
  const { V, S, asked } = x;
  S.data.progress = { m9: { p: 100, d: 1000, at: 5 }, e1: { p: 990, d: 1000, w: true, at: 9, sk: 's9' } };
  S.data.list = ['m1', 'm9']; V.liteCatalog = () => true;
  V.index([film('m1'), { k: 'c1', t: 'live', n: 'c1' }]);
  S.catalogLoad = 1; S.catalogLoading = { got: 2, total: 5 };
  assert.deepStrictEqual(Array.from(V.continueWatching()), [], 'neither is here yet');
  assert.strictEqual(await V.wantItems(V.homeKeys()), 3);
  assert.strictEqual(asked[0], '/api/addresses?whole=1&lite=1&keys=s9,m9', 'only what isn’t here, the last watched first');
  assert.strictEqual(await V.warmEpisodes(), true, 'the series’ episodes are read');
  const cw = () => Array.from(V.continueWatching(), (c) => c.it.k);
  assert.deepStrictEqual(cw(), ['e2', 'm9']);
  // The rest comes: the catalogue's own take their places, and what was read for them stays.
  const all = S.items.concat([film('m9'), show('s9')]);
  await V.indexMore(all);
  assert.strictEqual(V.entry('s9'), all[3]);
  assert.deepStrictEqual(cw(), ['e2', 'm9'], 'the next episode is still known');
  assert.ok(V.entry('gone'));
  S.catalogLoading = null; V.catalogComplete();
  assert.strictEqual(V.entry('gone'), null, 'not in the catalogue: not kept');
  assert.strictEqual(S.extra.has('m9'), false);
});

test('an address opened on a title that hasn’t come yet, and nothing asked for once it’s all here', async () => {
  const { V, S, asked } = store(() => ({ items: [film('m 7')] }), { hash: '#/title/m%207?x=1' });
  V.index([film('m1')]); S.catalogLoad = 1; S.catalogLoading = { got: 1, total: 2 };
  await V.wantItems(V.homeKeys());
  assert.strictEqual(V.entry('m 7').n, 'm 7');
  assert.strictEqual(asked[0], '/api/addresses?whole=1&keys=m%207');
  // Another profile's page: what was asked for by the one before isn't its to see.
  S.profile = { id: 'kid' }; V.index([film('m1')]);
  assert.strictEqual(V.entry('m 7'), null);
  S.catalogLoading = null;
  assert.strictEqual(await V.wantItems(['zz']), 0);
  assert.strictEqual(asked.length, 1);
});

test('the server hands over whole titles by name: light ones to a TV, only what the profile may see', { timeout: 90000 }, async () => {
  let m3u = '#EXTM3U x-tvg-url="GUIDE"\n';
  for (let i = 0; i < 5; i++) m3u += `#EXTINF:-1 tvg-id="g${i === 4 ? 2 : 1}"${i === 3 ? ' tvg-shift="2"' : ''} group-title="TV",Station ${'ABCDE'[i]}\nhttp://127.0.0.1:1/live/${i}.ts\n`;
  for (let i = 0; i < 12; i++) m3u += `#EXTINF:-1 tvg-logo="http://127.0.0.1:1/logos/${i}.png" group-title="Movies",Film Number ${i} (20${10 + i})\nhttp://127.0.0.1:1/movie/u/p/${i}.mp4\n`;
  const at = (h) => new Date(Date.now() + h * 36e5).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  const guide = '<?xml version="1.0"?><tv>' + [1, 2].map((g) => `<channel id="g${g}"><display-name>g${g}</display-name></channel>` + [-6, -3, 0, 3, 6].map((h) => `<programme start="${at(h - 1)}" stop="${at(h + 2)}" channel="g${g}"><title>P${g} ${h}</title></programme>`).join('')).join('') + '</tv>';
  const pl = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/plain' }); r.end(/guide/.test(q.url) ? guide : m3u.replace('GUIDE', `http://127.0.0.1:${pl.address().port}/guide.xml`)); }).listen(0, '127.0.0.1');
  await new Promise((r) => pl.once('listening', r));
  const port = await freePort(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-'));
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (p, b) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: b ? 'POST' : 'GET', headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: b && JSON.stringify(b) });
    const sc = r.headers.getSetCookie(); if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
    return r.json();
  };
  try {
    for (let i = 0; i < 300 && !/Ready/.test(out); i++) await wait(100);
    await api('/api/login', { password: 'pw-test' });
    await api('/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
    await api('/api/admin/lists', { type: 'url', name: 'L', url: `http://127.0.0.1:${pl.address().port}/list.m3u` });
    let full = {};
    for (let i = 0; i < 100 && !(full.items && full.items.length >= 17); i++) { full = await api('/api/catalog'); await wait(50); }
    const f = full.items.filter((x) => x.t === 'movie')[3], lite = await api('/api/catalog?lite=1');
    assert.deepStrictEqual((await api(`/api/addresses?whole=1&keys=${f.k},nope`)).items, [f], 'as in the catalogue');
    const a = await api(`/api/addresses?whole=1&lite=1&keys=${f.k}`), l = lite.items.find((x) => x.k === f.k);
    const open = (x, P) => ({ ...x, i: P[parseInt(x.i.split('~')[1], 36)] + x.i.split('~')[2] });
    assert.deepStrictEqual(open(a.items[0], a.P), open(l, lite.P));
    assert.strictEqual(a.items[0].u, undefined);
    // The guide: each channel's listings, whichever way they're sent; those that share one, once.
    let now = {};
    for (const till = Date.now() + 45000; Object.keys(now.p || {}).length < 5 && Date.now() < till;) { now = await api('/api/epg/now'); if (Object.keys(now.p || {}).length < 5) await wait(250); }
    const once = await api('/api/epg/now?once=1');
    assert.strictEqual(Object.keys(now.p).length, 5); assert.strictEqual(now.same, undefined, 'an app from before is sent all of it');
    assert.strictEqual(Object.keys(once.p).length, 3, 'one guide, the same shifted by two hours, another'); assert.strictEqual(Object.keys(once.same).length, 2);
    const V = { api: async (u) => (/once=1/.test(u) ? JSON.parse(JSON.stringify(once)) : null), emit() {}, on() {}, entry: () => null }, S = {};
    vm.runInContext(js('epg.js'), vm.createContext({ V, S, console, Map, Date, setInterval() {}, document: { addEventListener() {} }, window: {} }));
    await V.epg.load();
    for (const k of Object.keys(now.p)) assert.deepStrictEqual(JSON.parse(JSON.stringify(V.epg.listed({ k }))), now.p[k]);
    const [k2, k1] = Object.entries(once.same)[0]; assert.strictEqual(V.epg.listed({ k: k2 }), V.epg.listed({ k: k1 }), 'one list, not two');
  } finally { app.kill(); pl.close(); }
});

// The load itself, with a copy kept on the device; time goes a hundred times faster.
function load(copy, answers) {
  const x = store(() => null, { catalogVersion: 'v1' }), { V, S } = x;
  const db = new Map([['catalog:me', copy && { etag: 'e1', data: { version: 'v1', items: copy } }]]), asked = [];
  V.idb = { get: async (k) => db.get(k), set: async (k, v) => { db.set(k, v); return k; }, del: async (k) => { db.delete(k); }, keys: async () => [...db.keys()] };
  V.drawn = []; V.renderShell = () => V.drawn.push(S.items.length); V.$ = () => null; V.toast = () => {}; V.liteCatalog = () => false;
  Object.assign(x.ctx, { setTimeout: (f, ms) => setTimeout(f, (ms || 0) / 100), fetch: (u) => { asked.push(u); return answers(u); }, document: { addEventListener() {}, createElement: () => ({ setAttribute() {}, remove() {} }), body: { dataset: {}, appendChild() {} } }, console });
  return Object.assign(x, { asked });
}
const answer = (body, after, h = {}) => new Promise((ok) => setTimeout(() => ok({ status: 200, ok: true, headers: { get: (k) => h[k] || 'e2' }, json: async () => JSON.parse(JSON.stringify(body)) }), after));
const n = (from, to) => Array.from({ length: to - from }, (_, i) => film('m' + (from + i)));

test('a copy kept on the device shows after two seconds when what’s new is slow to come; then what’s new is put in', async () => {
  let come; const slow = new Promise((ok) => { come = ok; }); // (the answer comes when the test says so)
  const x = load(n(0, 5), () => slow.then(() => answer({ delta: true, version: 'v2', base: 'v2', set: [film('new')], del: ['m0'] }, 0))), { V, S } = x;
  const d = await Promise.race([V.loadCatalog(), wait(5000)]);
  assert.ok(d, 'not when the answer came');
  assert.strictEqual(d.items.length, 5); assert.strictEqual(S.items.length, 5); assert.strictEqual(S.catalogVersion, 'v1');
  come();
  for (let i = 0; i < 500 && !V.drawn.length; i++) await wait(10);
  assert.deepStrictEqual(Array.from(S.items, (i) => i.k), ['m1', 'm2', 'm3', 'm4', 'new']);
  assert.strictEqual(S.catalogVersion, 'v2'); assert.deepStrictEqual(V.drawn, [5], 'and the page drawn again');
  // Quick enough: only what's new, once.
  const y = load(n(0, 5), () => answer({ delta: true, version: 'v2', set: [], del: ['m0'] }, 1));
  y.ctx.setTimeout = (f, ms) => (ms >= 2000 ? 0 : setTimeout(f, 0)); // (the two seconds aren't up)
  await y.V.loadCatalog(); assert.strictEqual(y.S.items.length, 4); await wait(40); assert.strictEqual(y.S.items.length, 4); assert.deepStrictEqual(y.V.drawn, []);
});

test('too old a copy to be brought up to date: it stays until all of the new catalogue is here', async () => {
  const sizes = [];
  const x = load(n(0, 50), (u) => answer({ version: 'v2', base: 'v2', page: /page=1/.test(u) ? 1 : 0, pages: 2, total: 60, items: /page=1/.test(u) ? n(20, 60) : n(0, 20) }, 1)), { V, S } = x;
  await V.loadCatalog();
  for (let i = 0; i < 20; i++) { sizes.push(S.items.length); await wait(3); }
  assert.ok(sizes.every((l) => l >= 50), sizes.join(' '));
  assert.strictEqual(S.items.length, 60); assert.strictEqual(S.catalogVersion, 'v2'); assert.strictEqual(S.catalogLoading, null);
  // Nothing here yet: the first page is shown.
  const y = load(null, (u) => answer({ version: 'v2', page: /page=1/.test(u) ? 1 : 0, pages: 2, total: 60, items: /page=1/.test(u) ? n(20, 60) : n(0, 20) }, 20));
  await y.V.loadCatalog(); assert.strictEqual(y.S.items.length, 20); await wait(80); assert.strictEqual(y.S.items.length, 60);
});

test('the copy kept on the device is of what was sent, not of what the page put on it since', async () => {
  const x = load(null, () => null), { V } = x, db = new Map();
  const clone = (v) => structuredClone(v); // (as IndexedDB does: a promise can't be)
  V.idb = { get: async (k) => db.get(k), set: async (k, v) => { try { db.set(k, clone(v)); return k; } catch { return undefined; } }, del: async (k) => { db.delete(k); }, keys: async () => [...db.keys()] };
  for (const size of [3, 4500]) {
    db.clear();
    const items = n(0, size); items[1] = { ...show('s1'), _eps: [{ k: 'e1' }] }; items[2] = { ...show('s2'), _epsP: Promise.resolve() };
    await V.saveCatalogCache('catalog:me', 'e', { version: 'v', items });
    const c = await V.readCatalogCache('catalog:me');
    assert.ok(c, size + ': kept'); assert.strictEqual(c.data.items.length, size);
    assert.deepStrictEqual([1, 2].map((i) => Object.keys(c.data.items[i]).filter((k) => k[0] === '_')), [[], []]);
    assert.ok(items[1]._eps, 'the page keeps its own');
  }
});

test('what was asked ahead of the app is used once, and only if it’s a plain answer', async () => {
  const src = js('core.js');
  const a = /V\.askedAhead = function[\s\S]*?\n\};/.exec(src)[0];
  const win = {}, V = {}; vm.runInContext(a, vm.createContext({ V, window: win, Date }));
  assert.strictEqual(V.askedAhead('/api/me'), null);
  const p = Promise.resolve(1); win._ahead = { at: Date.now(), '/api/me': p };
  assert.strictEqual(V.askedAhead('/api/me'), p); assert.strictEqual(V.askedAhead('/api/me'), null, 'once');
  win._ahead = { at: Date.now() - 31000, '/api/me': p }; assert.strictEqual(V.askedAhead('/api/me'), null, 'too long ago');
  // early.js: only a device that goes straight in, and a TV's catalogue too.
  const early = fs.readFileSync(path.join(__dirname, '..', 'web', 'early.js'), 'utf8');
  const run = (again, search) => { const urls = [], w = { location: { search: search || '', hash: '' }, fetch: (u, o) => { urls.push(u + ' ' + o.headers['X-Pid']); return Promise.resolve({}); }, Promise }; w.window = w;
    vm.runInContext(early, vm.createContext(Object.assign(w, { localStorage: { getItem: (k) => (k === 'ip.again' ? again : null) }, document: { getElementsByTagName: () => [] }, addEventListener() {}, setTimeout() {}, navigator: {}, screen: {} }))); return urls; };
  assert.deepStrictEqual(run('{"p":"me","lite":1}'), ['/api/boot me', '/api/me me', '/api/catalog?lite=1 me']);
  assert.deepStrictEqual(run('{"p":"me","lite":0}'), ['/api/boot me', '/api/me me']);
  assert.deepStrictEqual(run(null), []); assert.deepStrictEqual(run('{"p":"me"}', '?stay'), []); assert.deepStrictEqual(run('not json'), []);
});

test('languages, genres and category names that titles have in common are kept once', () => {
  const { V, S } = store(() => ({}));
  const raw = JSON.parse(JSON.stringify([{ k: 'a', t: 'movie', n: 'A', g: 'Long Category Name', lg: ['en'], gn: ['Drama', 'Crime'] }, { k: 'b', t: 'show', n: 'B', g: 'Other', lg: ['en'], gn: ['Drama', 'Crime'], sc: ['x'] }, { k: 'c', t: 'movie', n: 'C', g: 'Long Category Name', lg: ['fr'], gn: ['Drama'] }]));
  const want = JSON.stringify(raw);
  V.index(raw);
  assert.strictEqual(JSON.stringify(S.items), want, 'the same titles');
  assert.strictEqual(S.items[0].lg, S.items[1].lg);
  assert.strictEqual(S.items[0].gn, S.items[1].gn);
  assert.notStrictEqual(S.items[0].gn, S.items[2].gn);
  assert.deepStrictEqual(Array.from(S.genres.keys()), ['Drama', 'Crime']);
});

// ---------------------------------------------------------------- Home
test('Home’s "on now" rows: the same thirty, without going through every programme on', () => {
  const now = Date.now(), guide = {}, s = now - 1e6, e = now + 1e6;
  const live = Array.from({ length: 3000 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'Station ' + i, g: 'Local', E: 1 }));
  live.forEach((c, i) => { guide[c.k] = { s, e, t: 'Game ' + (i >> 1), c: [i % 3 ? 'Sports' : 'News'] }; });
  let named = 0;
  const V = { S: null, epg: { any: () => true, has: () => true, nowNext: (c) => ({ now: guide[c.k], next: null }) }, norm: (x) => { named++; return String(x || '').toLowerCase(); }, t: (x) => x, on() {}, route() {}, areaOff: () => false, entry: () => null, recentChannels: () => [], ls: { get: (k, d) => d }, debounce: (f) => f };
  const S = { live, movies: [], shows: [], data: { favs: ['c100'], hidden: [], history: [] }, profile: { id: 'me' }, catalogStamp: 1 };
  vm.runInContext(js('home.js'), vm.createContext({ V, S, console, Date, Set, setInterval() {}, setTimeout() {}, window: {}, document: { addEventListener() {} } }));
  const all = Array.from(V.onTvOnce('sports'), (c) => c.k); named = 0;
  assert.deepStrictEqual(Array.from(V.onTvOnce('sports', 30), (c) => c.k), all.slice(0, 30));
  assert.ok(named < 200, 'names looked at: ' + named);
  assert.deepStrictEqual(Array.from(V.onTvNow('news'), (c) => c.k).slice(0, 3), ['c0', 'c3', 'c6']);
});

test('what’s on now, by kind: the same channels in the same order as looking every one of them up, minute after minute', () => {
  let t = 1.8e12, seed = 5; const R = (m) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % m; };
  const lists = {}, live = Array.from({ length: 1500 }, (_, i) => ({ k: 'c' + i, t: 'live', n: ['Station ', 'ESPN ', 'News ', 'Kids '][R(4)] + i, g: ['Local', 'Sports', 'Movies'][R(3)], E: R(4) ? 1 : 0, es: R(9) ? undefined : 'live' }));
  live.forEach((c) => { if (!R(3)) return; let s = t - 36e5 - R(36e5); const l = lists[c.k] = []; for (let j = 0; j < 9; j++) { const e = s + (1 + R(90)) * 6e4; l.push({ s, e, t: R(12) ? 'Show ' + R(50) : 'SIGN OFF', c: [undefined, ['Sports'], ['Movie'], ['News', 'Kids'], 'Drama'][R(5)] }); s = e + (R(5) ? 0 : 6e5); } });
  let ver = 0, looked = 0;
  const nowNext = (c) => { looked++; const l = lists[c.k] || (c.E ? null : [{ s: t - 1, e: t + 1, ph: 1, t: c.n }]); for (let i = 0; l && i < l.length; i++) { if (l[i].e <= t) continue; return l[i].s <= t ? { now: l[i] } : { now: null }; } return { now: null }; };
  const epg = { any: () => true, has: (c) => !!(c.E || lists[c.k]), nowNext, listed: (c) => lists[c.k] || null, version: () => ver };
  const V = { epg, norm: (x) => String(x || '').toLowerCase(), t: (x) => x, on() {}, route() {}, areaOff: () => false, entry: () => null, recentChannels: () => [], ls: { get: (k, d) => d }, debounce: (f) => f };
  const S = { live, movies: [], shows: [], data: { favs: ['c10', 'c900', 'c33'], hidden: ['c5'], history: [] }, profile: { id: 'me' }, catalogStamp: 1 };
  class D extends Date { static now() { return t; } }
  vm.runInContext(js('home.js'), vm.createContext({ V, S, console, Date: D, Set, setInterval() {}, setTimeout() {}, window: {}, document: { addEventListener() {} } }));
  const off = /^\s*sign[\s-]*off/i;
  const plain = (id) => { const K = V.ON_TV.find((x) => x.id === id), out = []; for (const c of live) { // (as it was)
    if (S.data.hidden.includes(c.k)) continue;
    let now = epg.has(c) ? nowNext(c).now : null; if (now && now.ph) now = null;
    if (now && off.test(now.t)) continue; if (!now && !V.liveEvent(c)) continue;
    const cats = now && now.c ? [].concat(now.c).join(' ') : '', gn = c.g + ' ' + c.n;
    if (cats ? K.cat.test(cats) : !K.needCat && K.grp.test(gn) && (id !== 'kids' || /kids|cartoon|junior|nick/i.test(gn))) out.push([c, (S.data.favs.includes(c.k) ? 2 : 0) + (now ? 1 : 0)]); }
    return out.sort((a, b) => b[1] - a[1]).map((x) => x[0].k); };
  let some = 0;
  const same = (what) => V.ON_TV.forEach((k) => { const w = plain(k.id); some += w.length; assert.deepStrictEqual(Array.from(V.onTvNow(k.id), (c) => c.k), w, what + ' ' + k.id); });
  for (let i = 0; i < 25; i++) { same('minute ' + i); t += R(12) * 6e4 + 6e4; }
  t -= 3 * 36e5; same('the clock put back');
  S.data.favs = ['c7']; S.data.hidden = ['c8', 'c5']; same('favourites and hidden ones changed');
  lists.c1 = [{ s: t - 5, e: t + 6e6, t: 'Final', c: ['Sports'] }]; ver++; t += 6e4; same('a new guide');
  assert.ok(some > 5000);
  looked = 0; t += 6e4; V.onTvNow('sports');
  assert.ok(looked < 200, 'a minute on, the guide isn’t gone through again: ' + looked);
});

// ---------------------------------------------------------------- an arrow on a TV
test('a slow device: nothing about what the remote is on is drawn step by step', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'css', 'p29.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const off = [...css.matchAll(/([^{}]+)\{\s*transition:\s*none;\s*\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()));
  for (const s of ['.card .card-art', '.card .card-meta', '.btn', '.chip', '.mainnav a']) assert.ok(off.includes('html.lite ' + s), s);
  assert.doesNotMatch(css, /html\.lite \.card \.card-art \{ transition: transform/);
});
