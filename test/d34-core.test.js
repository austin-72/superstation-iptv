'use strict';
// 3.4.0: the server's oldest parts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const catsnap = require('../lib/catsnap');
const { Catalog } = require('../lib/catalog');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd34core-'));
const prof = { id: 'p', restrictions: {} };
/** A catalogue of one list whose entries can be changed (src.items). */
function world(items) {
  const src = { items }, ls = [{ id: 'A', name: 'A', enabled: true, type: 'url' }];
  const c = new Catalog({ lists: { all: () => ls, parsed: { get: () => ({ items: src.items, epgUrls: [] }) } }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  return { c, src };
}
const film = (i, more) => ({ name: `Harbour Story ${String.fromCharCode(65 + i % 26)}${i} (20${10 + i % 15})`, type: 'movie', url: `http://p/movie/u/p/${1000 + i}.mp4`, group: 'Movies ' + i % 4, ...more });
const chan = (i) => ({ name: `Pier Channel ${i}`, type: 'live', url: `http://p/live/u/p/${i}.ts`, group: 'News', chno: i + 1 });
/** What a device with `had` (key → title) has after an answer. */
const after = (had, d) => { const m = new Map(had); for (const k of d.del) m.delete(k); for (const it of d.set) m.set(it.k, it); return m; };
const all = (p) => new Map(p.pages.flatMap((_, i) => JSON.parse(p.raw(i)).items).map((it) => [it.k, it]));
const plain = (m) => Object.fromEntries([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)));

test('a device that was away for many versions is sent what has changed since, and no more', async () => {
  const { c, src } = world([...Array.from({ length: 200 }, (_, i) => film(i)), ...Array.from({ length: 40 }, (_, i) => chan(i))]);
  c.build();
  const first = await c.payloadAsync(prof), had = all(first);
  let made = 0;
  const pack = Catalog.packed;
  for (let v = 1; v <= 25; v++) {
    // (A new film each time, one gone, and one with other details.)
    src.items = src.items.filter((x) => x.url !== `http://p/movie/u/p/${1000 + v}.mp4`).concat(film(200 + v)).map((x) => (x.url === `http://p/movie/u/p/${1100 + v}.mp4` ? { ...x, rating: 7.5 } : x));
    c.build();
    // (Another device of the same profile, in use all the while: only its changes are made, not all of the catalogue.)
    Catalog.packed = (...a) => { made++; return pack(...a); };
    try { const d = await c.deltaAsync(prof, v === 1 ? first.etag : world.last); assert.strictEqual(d.count, 3, 'version ' + v); world.last = d.etag; } finally { Catalog.packed = pack; }
  }
  assert.strictEqual(made, 0);
  c.build();
  assert.ok(!Object.keys(c).some((k) => c[k] && typeof c[k] === 'object' && c[k].items && c[k].items !== c.items && k !== 'lists'), 'nothing holds on to the titles of the build before');
  const d = await c.deltaAsync(prof, first.etag);
  assert.ok(d, 'known after 25 versions');
  assert.strictEqual(d.count, 75);
  const now = await c.payloadAsync(prof);
  assert.strictEqual(now.etag, d.etag);
  assert.deepStrictEqual(plain(after(had, JSON.parse(d.raw))), plain(all(now)));
  // (A light one, as a TV has it: the same, in its own form.)
  assert.strictEqual(await c.deltaAsync(prof, '"0123456789abcdef"'), null, 'a version nobody knows');
});

test('a TV’s light catalogue: what has changed since, in the light form', async () => {
  const { c, src } = world([...Array.from({ length: 60 }, (_, i) => film(i)), chan(1)]);
  c.build();
  const light = await c.payloadAsync(prof, true);
  src.items = src.items.concat(film(70, { logo: 'http://pics.example/posters/a.jpg' }));
  c.build();
  const d = JSON.parse((await c.deltaAsync(prof, light.etag, true)).raw);
  assert.strictEqual(d.set.length, 1);
  assert.deepStrictEqual([d.delta, d.lite, d.base, d.set[0].lz, d.set[0].u], [true, 1, c.version, 1, undefined]);
  assert.strictEqual(d.P[0] + d.set[0].i.split('~')[2], 'http://pics.example/posters/a.jpg');
  assert.ok(c.etagFor(prof, true) !== c.etagFor(prof));
});

test('what devices were sent is kept over a restart, for devices away since before it too', async () => {
  const { c, src } = world([...Array.from({ length: 50 }, (_, i) => film(i)), chan(1)]);
  c.build();
  const first = await c.payloadAsync(prof), had = all(first);
  src.items = src.items.slice(2).concat(film(60)); c.build();
  const second = await c.payloadAsync(prof);
  src.items = src.items.concat(film(61)); c.build(); // (nobody asks for this one before the server stops)
  const file = path.join(tmp(), 's');
  await catsnap.save(file, { v: 1, ...c.snapshotHead() }, c.items, c.snapshotHistory());
  const snap = await catsnap.load(file), b = world([]).c;
  b.restore(snap.items, snap.head, snap.extras);
  const one = JSON.parse((await b.deltaAsync(prof, second.etag)).raw);
  assert.strictEqual(one.set.length + one.del.length, 1);
  const two = JSON.parse((await b.deltaAsync(prof, first.etag)).raw);
  assert.deepStrictEqual(plain(after(had, two)), plain(all(await b.payloadAsync(prof))));
  // (A snapshot saved by 3.3.0: what it knew of its one version is used.)
  const o = world([]).c, had2 = all(await c.payloadAsync(prof));
  const h = [...had2.values()].map((it) => require('crypto').createHash('md5').update(JSON.stringify(it)).digest().readInt32LE(0) >> 1);
  o.restore(JSON.parse(JSON.stringify(c.items)), c.snapshotHead(), [{ etag: c.etagFor(prof), sig: c.filterFor(prof).sig, k: [...had2.keys()], h }]);
  o.metaChanged(); o.items[0].r = 9.1;
  const d = JSON.parse((await o.deltaAsync(prof, c.etagFor(prof))).raw);
  assert.deepStrictEqual([d.set.map((x) => x.r), d.del], [[9.1], []]);
});

/** web/js/store.js by itself. */
function browser(more) {
  const S = { profile: { id: 'me' }, data: {}, extra: new Map() };
  const V = { ls: { get: (k, d) => d, set() {} }, on() {}, emit() {}, idle: (f) => setImmediate(() => f({ timeRemaining: () => 5 })), debounce: (f) => f, throttle: (f) => f, $: () => null, t: (s) => s, en: (s) => s, entry: (k) => S.byKey.get(k), ...more };
  const ctx = vm.createContext({ V, S, console, Map, Set, Date, Promise, setTimeout, clearTimeout, setInterval() {}, encodeURIComponent, decodeURIComponent, location: { protocol: 'http:', hash: '' }, navigator: {}, document: { hidden: false, addEventListener() {} }, window: { addEventListener() {} }, fetch: (...a) => V.fetch(...a) });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web/js/store.js'), 'utf8'), ctx);
  return { V, S };
}
const lists = (S) => {
  const of = (m) => Object.fromEntries([...m].map(([k, l]) => [k, l.map((x) => x.k).sort()]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const g = (o) => Object.fromEntries(Object.entries(o).map(([t, m]) => [t, of(m)]));
  const ks = (l) => l.map((x) => x.k);
  return { items: ks(S.items).sort(), live: ks(S.live), movies: ks(S.movies).sort(), shows: ks(S.shows).sort(), eps: of(S.epsByShow), groups: g(S.groups), sgroups: g(S.sgroups), genres: of(S.genres), byKey: [...S.byKey.keys()].sort() };
};

test('what changed is put into the catalogue on screen as if all of it had been read anew', async () => {
  const t = (i, o) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, g: 'G' + i % 3, gn: ['Drama', i % 2 ? 'Crime' : 'War'], sc: ['x' + i % 4], ...o });
  const old = [...Array.from({ length: 30 }, (_, i) => t(i)), { k: 's1', t: 'show', n: 'Serie', g: 'S' }, { k: 'e1', t: 'episode', n: 'E1', g: 'S', sk: 's1', s: 1, e: 1 }, { k: 'e3', t: 'episode', n: 'E3', g: 'S', sk: 's1', s: 1, e: 3 }, { k: 'c1', t: 'live', n: 'One', g: 'News', no: 1 }, { k: 'c2', t: 'live', n: 'Two', g: 'News', no: 2 }];
  const d = { del: ['m3', 'm4', 'nobody'], set: [t(5, { r: 8 }), t(6, { g: 'Elsewhere' }), t(7, { gn: ['Comedy'], sc: undefined }), t(40), { k: 'e2', t: 'episode', n: 'E2', g: 'S', sk: 's1', s: 1, e: 2 }, { k: 'c2', t: 'live', n: 'Two', g: 'News', no: 0.5 }] };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const a = browser(), b = browser();
  a.V.index(copy(old)); const kept = a.S.byKey.get('m5'); kept.u = 'http://old'; a.S.byKey.get('s1')._eps = [1];
  await a.V.changeCatalog(copy(d));
  b.V.index(b.V.applyCatalogDelta({ items: copy(old) }, copy(d)).items);
  const same = (x) => JSON.parse(JSON.stringify(x)); // (its lists are another world's: node:vm)
  assert.deepStrictEqual(same(lists(a.S)), same(lists(b.S)));
  assert.strictEqual(a.S.byKey.get('m5'), kept, 'the same title, with what’s new of it');
  assert.deepStrictEqual([kept.r, kept.u, a.S.byKey.get('s1')._eps], [8, undefined, undefined]);
  assert.strictEqual(a.S.indexedN, a.S.items.length);
});

test('a TV asks for what has changed since what’s on its screen, not for all of it', async () => {
  const asked = [];
  const ans = (status, etag, body) => ({ status, ok: status === 200, headers: { get: (h) => (h === 'ETag' ? etag : null) }, json: async () => JSON.parse(JSON.stringify(body)) });
  const answers = [ans(200, '"v1"', { lite: 1, version: '1', base: '1', pages: 1, P: ['http://p/'], SC: ['top'], items: [{ k: 'a', t: 'movie', n: 'A', g: 'G', sc: [0], i: '~0~a.jpg' }, { k: 'b', t: 'movie', n: 'B', g: 'G' }] }),
    ans(200, '"v2"', { delta: true, lite: 1, version: '2', base: '2', P: ['http://q/'], SC: ['new'], set: [{ k: 'c', t: 'movie', n: 'C', g: 'G', sc: [0], i: '~0~c.jpg' }], del: ['b'] }), ans(304, '"v2"')];
  const { V, S } = browser({ lite: () => true, fetch: async (u, o) => { asked.push(u); return answers[asked.length - 1]; }, search: { reset() {} } });
  V.liteCatalog = () => true;
  await V.loadCatalog();
  assert.strictEqual(S.catalogVersion, '1');
  const a = S.byKey.get('a');
  await V.loadCatalog();
  assert.deepStrictEqual(asked, ['/api/catalog?lite=1', '/api/catalog?lite=1&since=' + encodeURIComponent('"v1"')]);
  assert.strictEqual(JSON.stringify([S.catalogVersion, S.items.map((x) => x.k), S.movies.map((x) => x.k)]), '["2",["a","c"],["a","c"]]');
  assert.deepStrictEqual([S.byKey.get('a') === a, S.byKey.get('c').i, [...S.byKey.get('c').sc]], [true, 'http://q/c.jpg', ['new']]);
  await V.loadCatalog();
  assert.match(asked[2], /since=%22v2%22/);
  assert.strictEqual(S.catalogVersion, '2');
  // (Another profile: all of its own.)
  S.profile = { id: 'you' };
  answers.push(ans(200, '"w"', { lite: 1, version: '3', base: '3', pages: 1, items: [] }));
  await V.loadCatalog();
  assert.strictEqual(asked[3], '/api/catalog?lite=1');
});

// ---- a server of its own, with a pretend TMDB and provider
const net = require('net'), http = require('http');
const { spawn } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => require('./free-port')();
const serve = async (f) => { const s = http.createServer(f).listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); return { s, at: `http://127.0.0.1:${s.address().port}` }; };
async function start(dir, env = {}) {
  const port = await freePort(), P = { dir, port, out: '', cookie: '' };
  P.app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const o of [P.app.stdout, P.app.stderr]) o.on('data', (d) => { P.out += d; });
  P.says = async (re, ms = 60e3) => { for (const t = Date.now(); !re.test(P.out);) { if (Date.now() - t > ms || P.app.exitCode !== null) throw new Error(`no ${re} in:\n${P.out.slice(-2000)}`); await wait(50); } };
  P.api = async (method, p, body, headers) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: P.cookie, ...headers }, body: body && JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) P.cookie = c.split(';')[0];
    const t = await r.text(); let j = t; try { j = JSON.parse(t); } catch {}
    if (r.status >= 400) throw Object.assign(new Error(`${method} ${p}: ${r.status} ${t.slice(0, 200)}`), { status: r.status });
    return j;
  };
  P.stop = (sig) => new Promise((r) => { if (P.app.exitCode !== null) return r(); P.app.once('exit', r); P.app.kill(sig || 'SIGTERM'); });
  await P.says(/Ready /);
  await P.api('POST', '/api/login', { password: 'pw-test' });
  const boot = await P.api('GET', '/api/boot');
  if (!boot.profiles.length) await P.api('POST', '/api/profiles', { name: 'Ann', avatar: 1, pin: '1234' }); else await P.api('POST', `/api/profiles/${boot.profiles[0].id}/select`, { pin: '1234' });
  P.items = async (n = 1) => { for (let i = 0; i < 300; i++) { const c = await P.api('GET', '/api/catalog'); if (c.items.length >= n) return c.items; await wait(100); } throw new Error('no catalogue'); };
  return P;
}
const m3u = (films) => '#EXTM3U\n' + films.map((n, i) => `#EXTINF:-1 group-title="Films",${n}\nhttp://127.0.0.1:1/movie/u/p/${i}.mp4\n`).join('');

test('a wrong match put right leaves nothing of the wrong one', { timeout: 120000 }, async () => {
  const wrong = { id: 11, title: 'Harbour', release_date: '2011-01-01', overview: 'The wrong story.', backdrop_path: '/wrong.jpg', poster_path: '/wrong-p.jpg', vote_average: 3, popularity: 80, belongs_to_collection: { id: 5, name: 'Wrong Collection' }, genres: [{ name: 'Horror' }], credits: { crew: [{ job: 'Director', name: 'Wrong Director' }], cast: [] }, release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }] }] } };
  const right = { id: 12, title: 'Harbour', release_date: '2012-01-01', overview: 'The right story.', poster_path: '/right.jpg', genres: [{ name: 'Family' }], credits: {} };
  const tm = await serve((q, r) => { const p = q.url.split('?')[0], j = p === '/movie/11' ? wrong : p === '/movie/12' ? right : /^\/search\/movie/.test(p) ? { results: [wrong] } : {}; r.end(JSON.stringify(j)); });
  const pl = await serve((q, r) => r.end(m3u(['Harbour'])));
  const P = await start(tmp(), { TMDB_BASE: tm.at });
  try {
    await P.api('PUT', '/api/admin/settings', { tmdbKey: 'k', tmdbAuto: false });
    await P.api('POST', '/api/admin/lists', { type: 'url', name: 'L', url: pl.at + '/l.m3u' });
    const k = (await P.items())[0].k;
    const a = await P.api('GET', '/api/item/' + k);
    assert.deepStrictEqual([a.plot, a.dir, a.c, a.col], ['The wrong story.', 'Wrong Director', 'R', 5]);
    await P.api('POST', `/api/item/${k}/match`, { id: 12, type: 'movie' });
    const b = await P.api('GET', '/api/item/' + k);
    assert.deepStrictEqual([b.plot, b.y, b.dir, b.c, b.col, b.bd, b.r, b.pp], ['The right story.', 2012, '', undefined, 0, undefined, undefined, undefined]);
    await P.api('POST', `/api/item/${k}/match`, { id: 11, type: 'movie' });
    await P.api('POST', `/api/item/${k}/match`, { none: true });
    const c = await P.api('GET', '/api/item/' + k);
    assert.deepStrictEqual([c.plot, c.y, c.dir, c.c, c.col, c.bd, c.r, c.pp, c.poster], ['', undefined, '', undefined, 0, undefined, undefined, undefined, '']);
  } finally { await P.stop(); tm.s.close(); pl.s.close(); }
});

test('a build just after a start has the lists the saved catalogue doesn’t know of', async () => {
  const { Lists } = require('../lib/lists');
  const dir = tmp(), l = (id) => ({ id, type: 'url', name: id, enabled: true, refreshHours: 0, status: { at: 1, count: 1 } });
  fs.mkdirSync(path.join(dir, 'lists'));
  fs.writeFileSync(path.join(dir, 'lists/lists.json'), JSON.stringify({ lists: [l('old'), l('new'), { ...l('st'), type: 'stalker', portal: 'http://p/c/', mac: '00:1A:79:00:00:01' }], guides: [] }));
  fs.writeFileSync(path.join(dir, 'lists/old.raw'), m3u(['Old Film (2001)'])); fs.writeFileSync(path.join(dir, 'lists/new.raw'), m3u(['New Film (2002)']));
  const lists = new Lists({ dir: path.join(dir, 'lists'), media: {}, getSettings: () => ({}) });
  const c = new Catalog({ lists, epg: { has: () => false, resolve: () => null }, getSettings: () => ({}) });
  lists.itemOpts = () => c.itemOpts();
  lists.fromSnapshot({ old: {} });
  await c.buildAsync();
  assert.deepStrictEqual(c.items.map((x) => x.n).sort(), ['New Film', 'Old Film']);
  // (And read here, not beside the server: the same. What's asked about the list afterwards is there too.)
  const two = new Lists({ dir: path.join(dir, 'lists'), media: {}, getSettings: () => ({}) });
  two.fromSnapshot({ old: {} });
  const d = new Catalog({ lists: two, epg: { has: () => false, resolve: () => null }, getSettings: () => ({}) });
  d.build();
  assert.deepStrictEqual(d.items.map((x) => x.n).sort(), ['New Film', 'Old Film']);
  await two.loadSavedAsync({ missingOnly: true });
  assert.strictEqual(two.parsed.get('new').format, 'M3U');
});

test('a provider that gives its films and series other numbers: a series keeps its own episodes, a hidden copy stays hidden', { timeout: 120000 }, async () => {
  const words = ['Amber', 'Birch', 'Cedar', 'Dune', 'Elder', 'Fjord', 'Grove', 'Heath', 'Islet', 'Jetty', 'Knoll', 'Lagoon', 'Meadow', 'Nook', 'Orchard', 'Prairie', 'Quarry', 'Ridge', 'Summit', 'Tundra', 'Upland', 'Valley', 'Willow', 'Yonder'];
  let shift = 0; // (title i has number 101 + (i + shift) % 24)
  const no = (i) => 101 + (i + shift) % words.length, title = (n) => words[(n - 101 - shift + 2 * words.length) % words.length];
  const pv = await serve((q, r) => {
    const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action');
    const j = !a ? { user_info: { auth: 1, status: 'Active', max_connections: '2', allowed_output_formats: ['ts'] }, server_info: {} }
      : a === 'get_vod_streams' ? words.map((w, i) => ({ name: `EN - ${w} Road (2011) MULTI`, stream_id: no(i), category_id: '1', container_extension: 'mp4' }))
        : a === 'get_series' ? words.map((w, i) => ({ name: `EN - ${w} Street`, series_id: no(i), category_id: '1' }))
          : a === 'get_live_streams' ? [{ name: 'One', stream_id: 1, category_id: '1' }]
            : a === 'get_series_info' ? { info: {}, episodes: { 1: [{ id: '9' + u.searchParams.get('series_id'), episode_num: 1, season: 1, title: `About ${title(+u.searchParams.get('series_id'))}`, container_extension: 'mp4', info: {} }] } }
              : a === 'get_vod_info' ? { info: {}, movie_data: { stream_id: 1 } } : [{ category_id: '1', category_name: 'EN | Things' }];
    r.end(JSON.stringify(j));
  });
  const P = await start(tmp(), { TMDB_BASE: 'http://127.0.0.1:1' });
  try {
    const l = await P.api('POST', '/api/admin/lists', { type: 'xtream', name: 'X', server: pv.at, username: 'u', password: 'p', useGuide: false });
    let all = await P.items(49);
    const show = all.find((x) => x.n === 'Cedar Street'), film = all.find((x) => x.n === 'Dune Road');
    assert.strictEqual((await P.api('GET', '/api/item/' + show.k)).episodes[0].et, 'About Cedar');
    await P.api('GET', '/api/item/' + all.find((x) => x.n === 'Amber Street').k);
    await P.api('POST', '/api/admin/badcopies', { k: film.k, alt: -1, why: 'x' });
    for (let i = 0; i < 100 && all.some((x) => x.k === film.k); i++) { await wait(100); all = await P.items(); }
    assert.strictEqual(all.length, 48);
    shift = 2; // (Cedar has Elder's number now, and Amber has Cedar's)
    await P.api('POST', `/api/admin/lists/${l.id}/refresh`);
    await P.says(/have other numbers now/);
    for (let i = 0; i < 100; i++) { await wait(100); all = await P.items(); if (all.length === 48 && !all.some((x) => x.k === film.k) && /u\/p\/103\.mp4/.test((all.find((x) => x.n === 'Amber Road') || {}).u)) break; }
    assert.deepStrictEqual([all.length, all.some((x) => x.k === film.k)], [48, false], 'still hidden, and only that one');
    assert.strictEqual(P.out.match(/have other numbers now/g).length, 1);
    for (const w of ['Cedar', 'Amber']) assert.strictEqual((await P.api('GET', '/api/item/' + all.find((x) => x.n === w + ' Street').k)).episodes[0].et, 'About ' + w);
  } finally { await P.stop(); pv.s.close(); }
});

test('a provider that only writes its names another way, or adds and removes some, hasn’t given them other numbers', () => {
  const { numberSample } = require('../lib/lists');
  const W = 'amber birch cedar dune elder fjord grove heath islet jetty knoll lagoon meadow nook orchard prairie quarry ridge summit tundra'.split(' ');
  const mk = (n, name, from = 0) => Array.from({ length: n }, (_, i) => ({ type: 'movie', name: name(i + from), url: `http://p/movie/u/p/${i + from}.mp4` }));
  const nm = (i) => `${W[i % 20]} ${W[(i * 7 + 3) % 20]}${i}`, a = mk(3000, (i) => `EN - ${nm(i)} (2011) MULTI`), one = numberSample(a);
  assert.ok(Object.keys(one.nums).length > 250 && Object.keys(one.nums).length < 600, String(Object.keys(one.nums).length));
  const two = numberSample(mk(3100, (i) => `${nm(i)} [2011] english multi`, 200), one.nums);
  assert.strictEqual(two.moved, 0);
  assert.ok(two.same > 200);
  const three = numberSample(mk(3000, (i) => `EN - ${nm(i + 31)} (2011) MULTI`), one.nums);
  assert.ok(three.moved > 10 * three.same, JSON.stringify([three.moved, three.same]));
});

test('another device of the same profile playing something: what’s new in the history comes with the word of it', { timeout: 120000 }, async () => {
  const P = await start(tmp());
  let es;
  try {
    const got = [], ac = new AbortController();
    es = await fetch(`http://127.0.0.1:${P.port}/api/events?device=tv`, { headers: { Cookie: P.cookie }, signal: ac.signal });
    (async () => { const d = new TextDecoder(); let t = ''; try { for await (const c of es.body) { t += d.decode(c, { stream: true }); for (let i; (i = t.indexOf('\n\n')) >= 0; t = t.slice(i + 2)) { const m = /^event: (\w+)\ndata: (.*)/m.exec(t.slice(0, i)); if (m) got.push([m[1], JSON.parse(m[2])]); } } } catch {} })();
    for (let i = 0; i < 100 && !got.length; i++) await wait(20);
    await P.api('POST', '/api/played', { k: 'film-1', s: 60, t: 'movie', n: 'Harbour' });
    for (let i = 0; i < 100 && !got.some((x) => x[0] === 'data'); i++) await wait(20);
    const d = got.find((x) => x[0] === 'data')[1];
    assert.deepStrictEqual([d.field, d.h.k, d.h.s, d.h.n], ['history', 'film-1', 60, 'Harbour']);
    // (History paused: nothing was added, so nobody's told.)
    await P.api('PUT', '/api/me/prefs', { historyPaused: true });
    for (let i = 0; i < 100 && got.filter((x) => x[0] === 'data').length < 2; i++) await wait(20);
    await P.api('POST', '/api/played', { k: 'film-2', s: 60, t: 'movie' }); await wait(200);
    assert.strictEqual(got.filter((x) => x[0] === 'data').length, 2);
    ac.abort();
  } finally { await P.stop(); }
  // The device: put in, without asking for everything the profile has. Any other change: asked for, as ever.
  const on = {}, asked = [], said = [];
  const S = { profile: { id: 'me' }, data: { history: [{ k: 'a', at: 1e6, s: 60 }], prefs: {} } };
  const base = { device: { id: 'd', name: 'x' }, on() {}, emit: (...a) => said.push(a.join(':')), debounce: (f) => f, throttle: (f) => f, api: async (u) => { asked.push(u); return { data: { prefs: {}, progress: {} } }; }, net: { up() {}, down() {} }, ls: { get: (k, d) => d, set() {} }, t: (s) => s, $: () => null };
  const V = new Proxy(base, { get: (t, k) => (k in t ? t[k] : undefined), set: (t, k, v) => { t[k] = v; return true; } });
  const ctx = vm.createContext({ V, S, console, Map, Set, Date, Promise, JSON, Math, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, encodeURIComponent, navigator: { userAgent: 'x', onLine: true }, location: { hash: '' }, document: { hidden: false, addEventListener() {}, visibilityState: 'visible' }, window: { addEventListener() {} }, EventSource: function () { this.addEventListener = (n, f) => { on[n] = f; }; this.close = () => {}; } });
  ctx.window.EventSource = ctx.EventSource;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web/js/realtime.js'), 'utf8'), ctx);
  V.rt.connect();
  const send = (d) => on.data({ data: JSON.stringify(d) });
  send({ field: 'history', h: { k: 'a', at: 1.06e6, s: 120 } }); send({ field: 'history', h: { k: 'b', at: 1.2e6, s: 60 } });
  assert.strictEqual(JSON.stringify(S.data.history.map((h) => [h.k, h.s])), '[["b",60],["a",120]]');
  assert.deepStrictEqual([asked, said.filter((x) => /^data/.test(x))], [[], ['data:history']]);
  send({ field: 'list' });
  assert.deepStrictEqual(asked, ['/api/me']);
});

test('search after a change of the catalogue on screen finds what a new index would, without reading all names again', async () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'web/js', f), 'utf8');
  const core = read('core.js'), cut = (a, b) => core.slice(core.indexOf(a), core.indexOf(b, core.indexOf(a)) + b.length);
  const mk = () => {
    let names = 0;
    const b = browser();
    const ctx = vm.createContext({ V: b.V, S: b.S, Map, Set, Float64Array, Date, Math, String, Array, setTimeout, clearTimeout });
    b.V.now = Date.now; b.V.inList = () => false;
    vm.runInContext(cut('V.norm = ', '\n};'), ctx);
    const norm = b.V.norm; b.V.norm = (s) => { names++; return norm(s); };
    vm.runInContext(read('search.js'), ctx);
    b.names = () => names;
    return b;
  };
  const w = ['amber', 'birch', 'cedar', 'dune', 'elder', 'fjord', 'grove', 'heath', 'islet', 'jetty'];
  const t = (i, o) => ({ k: 'm' + i, t: i % 3 ? 'movie' : 'show', n: `The ${w[i % 10]} ${w[(i * 3) % 10]} story ${i}`, g: 'G' + i % 7, gn: [], fm: i % 40, ...o });
  const old = [...Array.from({ length: 2000 }, (_, i) => t(i)), { k: 'c1', t: 'live', n: 'Pier One', g: 'News', no: 7 }];
  const d = { del: ['m5', 'm15', 'm25'], set: [t(7, { r: 8 }), t(8, { n: 'Lantern Bay' }), t(3000, { n: 'Saltwater Lane' }), { k: 'c1', t: 'live', n: 'Pier One', g: 'News', no: 9 }] };
  const copy = (x) => JSON.parse(JSON.stringify(x)), a = mk(), b = mk();
  a.V.index(copy(old)); a.V.search.buildNow();
  const before = a.names();
  await a.V.changeCatalog(copy(d)); a.V.search.buildNow();
  assert.ok(a.names() - before < 30, `${a.names() - before} names read again`);
  b.V.index(b.V.applyCatalogDelta({ items: copy(old) }, copy(d)).items); b.V.search.buildNow();
  for (const q of ['lantern', 'saltwater lane', 'fjord fjord 5', 'heath', 'story 15', 'pier', '9', '7', 'dune jetty', 'the', 'lantrn', 'g3', 'story 8']) {
    const r = (x) => JSON.stringify(x.V.search.find(q, { limit: 400 }).map((i) => i.k).sort());
    assert.strictEqual(r(a), r(b), q);
    const near = (x) => JSON.stringify((x.V.search.near(q, 8) || []).map((i) => i.k).sort());
    assert.strictEqual(near(a), near(b), 'near ' + q);
  }
  assert.ok(a.V.search.find('story 15', { limit: 50 }).every((x) => x.k !== 'm15'));
});

test('what changed, added to what each kind of profile had, is what it would be sent whole', async () => {
  const { Overrides } = require('../lib/overrides');
  const items = [...Array.from({ length: 120 }, (_, i) => film(i, i % 9 ? {} : { name: `FR - Harbour Story ${String.fromCharCode(65 + (i + 1) % 26)}${i + 1} (20${10 + (i + 1) % 15})` })), ...Array.from({ length: 30 }, (_, i) => chan(i)),
    ...Array.from({ length: 20 }, (_, i) => film(300 + i, { name: `Night Story ${i} (2015)`, group: 'XXX Adult', adult: true })), ...Array.from({ length: 20 }, (_, i) => film(400 + i, { name: `Bunny Story ${i} (2016)`, group: 'Kids', cert: 'G' }))];
  const { c, src } = world(items);
  c.overrides = new Overrides(tmp());
  c.build();
  const people = [{ id: 'a', restrictions: {}, langs: ['en'] }, { id: 'b', restrictions: { adult: true } }, { id: 'c', kids: true, restrictions: {} }, { id: 'd', restrictions: { maxCert: 2 }, langs: ['fr', 'en'] }];
  const had = new Map();
  for (const p of people) for (const light of [false, true]) { const x = await c.payloadAsync(p, light); had.set(p.id + light, { etag: x.etag, m: light ? null : all(x) }); }
  let seed = 11; const any = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for (let v = 0; v < 8; v++) {
    if (v % 2) { const it = c.items[any(c.items.length)]; it.r = v + 0.5; it.gn = ['Drama']; c.metaChanged(); } // (details that came in: no new build)
    else { const i = any(src.items.length); src.items = src.items.filter((_, j) => j !== i).concat(film(500 + v)); if (v === 4) c.overrides.lock('key', c.items.find((x) => x.t === 'live').k, true); c.build(); }
    for (const p of people) {
      const h = had.get(p.id + false), d = await c.deltaAsync(p, h.etag), whole = await c.payloadAsync(p);
      assert.ok(d && !d.same && d.etag === whole.etag, `${p.id} ${v}`);
      h.m = after(h.m, JSON.parse(d.raw)); h.etag = d.etag;
      assert.deepStrictEqual(plain(h.m), plain(all(whole)), `${p.id} ${v}`);
      const l = had.get(p.id + true), e = JSON.parse((await c.deltaAsync(p, l.etag, true)).raw); l.etag = c.etagFor(p, true);
      assert.deepStrictEqual(e.set.map((x) => x.k).sort(), JSON.parse(d.raw).set.map((x) => x.k).sort());
    }
  }
});

test('who’s in what is read again only when names or people changed, not for every new version', async () => {
  const { c, src } = world([film(1), film(2), chan(1)]);
  c.build();
  const code = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), from = code.indexOf('let peopleIdx = null'), to = code.indexOf('/** Every word typed starts a word');
  const index = new Function('Catalog', 'catalog', 'tmdb', 'detailsIn', code.slice(from, to) + '\nreturn peopleIndex;')(Catalog, c, { meta: { data: { m: {} } } }, Promise.resolve());
  const a = await index();
  c.metaChanged(true); // (another category, a channel's number)
  await index(); await wait(50);
  assert.strictEqual(await index(), a);
  c.build(); // (the very same lists)
  await index(); await wait(50);
  assert.strictEqual(await index(), a);
  c.items[0].cast = 'Ann Lee'; c.metaChanged();
  await index(); await wait(50);
  const b = await index();
  assert.ok(b !== a && b.people.has('ann lee'));
  src.items = src.items.concat(film(3)); c.build(); await index(); await wait(50);
  assert.notStrictEqual(await index(), b);
});

test('after a start, lists that bring nothing new don’t have the catalogue built again', { timeout: 120000 }, async () => {
  let films = ['Harbour Lights (2011)', 'Saltwater (2014)'];
  const pl = await serve((q, r) => r.end(m3u(films))), dir = tmp();
  let P = await start(dir, { SNAPSHOT_QUIET_MS: '400' });
  try {
    const l = await P.api('POST', '/api/admin/lists', { type: 'url', name: 'L', url: pl.at + '/l.m3u' });
    await P.items(2);
    await P.says(/Catalogue saved for a quick start/);
    await P.stop();
    P = await start(dir, { SNAPSHOT_QUIET_MS: '400' });
    await P.items(2);
    await P.api('POST', `/api/admin/lists/${l.id}/refresh`);
    await P.says(/nothing changed that anyone here can see/);
    await wait(2500);
    assert.doesNotMatch(P.out, /\] Catalogue: /, 'not built');
    films = films.concat('Third Pier (2020)');
    await P.api('POST', `/api/admin/lists/${l.id}/refresh`);
    assert.strictEqual((await P.items(3)).length, 3);
  } finally { await P.stop(); pl.s.close(); }
});

test('a device keeps what changed beside its copy, and reads both the next time', async () => {
  const db = new Map(), writes = [];
  const clone = (x) => (x === undefined ? x : structuredClone(JSON.parse(JSON.stringify(x))));
  const idb = { get: async (k) => clone(db.get(k)), set: async (k, v) => { writes.push(k); db.set(k, clone(v)); return true; }, del: async (k) => { db.delete(k); }, keys: async () => [...db.keys()] };
  const old = Array.from({ length: 5000 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, g: 'G' }));
  const ans = (status, etag, body) => ({ status, ok: status === 200, headers: { get: (h) => (h === 'ETag' ? etag : null) }, json: async () => clone(body) });
  const asked = [], answers = {
    '/api/catalog': ans(200, '"1"', { version: '1', base: '1', pages: 1, items: old }),
    '/api/catalog?since=%221%22': ans(200, '"2"', { delta: true, version: '2', base: '2', set: [{ k: 'm7', t: 'movie', n: 'Film seven', g: 'G' }, { k: 'x', t: 'movie', n: 'New', g: 'G' }], del: ['m1', 'm2'] }),
    '/api/catalog?since=%222%22': ans(200, '"3"', { delta: true, version: '3', base: '3', set: [{ k: 'm2', t: 'movie', n: 'Back', g: 'G' }], del: ['x'] }),
    '/api/catalog?since=%223%22': ans(304, '"3"') };
  const open = () => { const b = browser({ idb, fetch: async (u) => { asked.push(u); return answers[u]; }, liteCatalog: () => false }); b.V.liteCatalog = () => false; return b; };
  const settled = async () => { for (let n = -1; n !== writes.length;) { n = writes.length; await wait(40); } };
  const a = open();
  await a.V.loadCatalog(); await settled();
  assert.strictEqual(writes.length, 4, 'all of it, in three parts and what says so');
  // While it's open: the two that changed, and the word of it.
  await a.V.loadCatalog(); await settled();
  assert.strictEqual(writes.length, 6);
  // Started again: read, with what changed; and what's new since is put beside it as well.
  const b = open();
  await b.V.loadCatalog(); await settled();
  assert.strictEqual(writes.length, 8);
  const want = (S) => JSON.stringify([S.items.length, ['m1', 'm2', 'm7', 'x'].map((k) => (S.byKey.get(k) || {}).n || '')]);
  assert.strictEqual(want(b.S), '[4999,["","Back","Film seven",""]]');
  const c = open();
  await c.V.loadCatalog();
  assert.deepStrictEqual(asked, ['/api/catalog', '/api/catalog?since=%221%22', '/api/catalog?since=%222%22', '/api/catalog?since=%223%22']);
  assert.strictEqual(want(c.S), '[4999,["","Back","Film seven",""]]');
  // (An app from before reads the copy by itself, under its own version. One of the changes lost: up to there.)
  const head = db.get('catalog:me');
  assert.deepStrictEqual([head.etag, head.data.total, head.more.length], ['"1"', 5000, 2]);
  db.delete(head.more[1].k);
  const d = await c.V.readCatalogCache('catalog:me');
  assert.deepStrictEqual([d.etag, d.data.items.length, d.data.base], ['"2"', 4999, '2']);
  // (Not the version the copy is of; too many changes by now: all of it is written again.)
  const few = { set: [], del: ['m9'], version: '9', base: '9' };
  assert.strictEqual(await c.V.saveCatalogChange('catalog:me', '"77"', '"9"', few), false);
  assert.strictEqual(await c.V.saveCatalogChange('catalog:me', '"3"', '"9"', { ...few, del: old.map((x) => x.k).concat('y') }), false);
  assert.strictEqual(await c.V.saveCatalogChange('catalog:me', '"3"', '"9"', few), true);
  assert.strictEqual(await c.V.saveCatalogChange('catalog:me', '"3"', '"9"', few), true, 'another tab had kept it already');
  assert.strictEqual(db.get('catalog:me').more.length, 3);
});
