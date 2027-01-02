// 3.0.10: how the catalogue is built, matched and saved — titles looked up again and again, builds that weren't needed,
// titles that changed their key, year or name from one refresh to the next.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { Tmdb, yearConflict, ownYear } = require('../lib/tmdb');
const { Catalog } = require('../lib/catalog');
const Titles = require('../lib/titles');

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310c-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Top-level functions of server.js, on their own: with these beside them. */
function fromServer(names, deps) {
  const src = names.map((name) => { const m = new RegExp(`^(?:async )?function ${name}\\(.*?^}\\n`, 'ms').exec(SERVER); assert.ok(m, name); return m[0]; }).join('');
  return vm.runInNewContext(`${src};({ ${names.join(', ')} })`, Object.assign(deps, { setTimeout, clearTimeout, setImmediate, Date, console }));
}
/** A pretend TMDB: search(q, year, type) → results; pages: '/movie/5' → its page (none: 404). */
async function withTmdb(search, pages, fn) {
  const asked = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), q = u.searchParams;
    asked.push(u.pathname);
    const j = u.pathname.startsWith('/search/') ? { results: search(q.get('query'), Number(q.get('year') || q.get('first_air_date_year')) || 0) } : pages[u.pathname];
    res.writeHead(j ? 200 : 404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j || {}));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await fn(new Tmdb({ dataDir: tmp(), getKey: () => 'k', base: `http://127.0.0.1:${srv.address().port}` }), asked); } finally { srv.closeAllConnections(); srv.close(); }
}

const RING = { id: 120, title: 'The Lord of the Rings: The Fellowship of the Ring', release_date: '2001-12-18' };
test('a match the search settled for isn’t doubted, dropped and found again after the next build', () => withTmdb(
  (q, y) => (q === 'The Fellowship of the Ring' ? [RING] : q === 'Bright Day' && !y ? [{ id: 77, title: 'Bright Day', release_date: '2016-01-01' }] : []),
  { '/movie/120': RING, '/movie/77': { id: 77, title: 'Bright Day', release_date: '2016-01-01' }, '/movie/42': { id: 42, title: 'Old Film', release_date: '1990-01-01' } }, async (t) => {
    for (const it of [
      { k: 'R', t: 'movie', n: 'The Fellowship of the Ring' }, // (only a longer title has the name)
      { k: 'B', t: 'movie', n: 'Bright Day', y: 2019 }, // (the provider's year a few off)
      { k: 'C', t: 'movie', n: 'Bright Day', y: 2019, tmdb: '42' }, // (and its number another film's)
    ]) {
      assert.ok(await t.details(it), it.k);
      assert.strictEqual(t.doubtful(it), false, `${it.k}: the same search would find the same`);
    }
    // Something new to go by — the title has a year now: looked at again.
    assert.strictEqual(t.doubtful({ k: 'B', t: 'movie', n: 'Bright Day', y: 2020 }), true);
    // One found before 3.0.10 (nothing noted): once, as before.
    delete t.map.data.m.R.q;
    assert.strictEqual(t.doubtful({ k: 'R', t: 'movie', n: 'The Fellowship of the Ring' }), true);
  }));

test('a title TMDB’s search gives but has no page for isn’t looked up after every build; a week later it is', () => withTmdb(
  () => [{ id: 9, title: 'Gone Film', release_date: '2020-01-01' }], {}, async (t, asked) => {
    const it = { k: 'G', t: 'movie', n: 'Gone Film', y: 2020 };
    assert.strictEqual(await t.details(it), null);
    const m = t.map.data.m.G;
    assert.ok(m && m.none && m.gone, 'noted as not found');
    const n = asked.length;
    assert.strictEqual(await t.details(it), null);
    assert.strictEqual(asked.length, n);
    m.none = Date.now() - 8 * 86400e3;
    let looked = 0; const get = t.get; t.get = (...a) => { looked++; return get.apply(t, a); };
    await t.details(it);
    assert.ok(looked > 0);
  }));

test('a title whose match was dropped doesn’t get the details of a copy merged into it, without a match', () => {
  const t = new Tmdb({ dataDir: tmp(), getKey: () => 'k', base: 'http://127.0.0.1:1' });
  t.map.data.m.B = { id: 5, type: 'movie' }; t.meta.data.m.B = { tmdb: 5, title: 'B' };
  t.map.data.m.A = { rc: 1, cd: 1 }; // (dropped to be looked up again: tmdb.again)
  t.migrateKeys(new Map([['B', 'A']]), new Set(['B']));
  assert.ok(!t.meta.data.m.A, 'it would count as looked up, and never be');
  assert.ok(t.meta.data.m.B && t.map.data.m.B, 'the copy’s own stay');
  delete t.map.data.m.A;
  t.migrateKeys(new Map([['B', 'A']]), new Set(['B']));
  assert.deepStrictEqual([t.map.data.m.A.id, t.meta.data.m.A.tmdb], [5, 5], 'with none of its own: both of them');
});

/** server.js startEnrich, with a title in the catalogue whose match is doubtful: find(it) → what's found this time. */
function lookUp(find, over = {}) {
  const calls = { builds: 0, versions: 0 }, waits = [], pending = over._pending || 0; delete over._pending;
  const it = { k: 'M', t: 'movie', n: 'Men', lg: ['en'], plot: 'Twelve jurors.', y: 1957, _ym: 1, poster: 'P1', logo: 'P1', cast: 'Provider Cast', tmdb: 389, ...over };
  const tmdb = Object.create(Tmdb.prototype);
  Object.assign(tmdb, { getKey: () => 'k', wantExtras: () => false, map: { data: { m: { M: { id: 389, type: 'movie' } } }, save() {} }, meta: { data: { m: { M: { tmdb: 389, y: 1957, title: '12 Angry Men', plot: 'Twelve jurors.', poster: 'P1' } } }, save() {} } });
  tmdb.details = async (x) => find(x, tmdb);
  const deps = {
    enrichJob: null, enrichCounts: null, lastEnrich: null, Titles, tmdb, log() {}, userdata: { of: () => ({ data: { history: [], list: [] } }) }, tmdbOwnYear: ownYear, genresOf: (x) => x, applyLang() {},
    settings: () => ({}), accounts: { profiles: [{ id: 'p' }] }, hub: { toAll() {} }, fixSoon: new Set(), scheduleTmdbFix() {}, sameTmdbPending: async () => pending, mdblist: { compactOf: () => null }, known: { votes: () => 0 },
    tmdbRebuild: (ms) => { calls.builds++; waits.push(ms); return true; }, catalog: { items: [it], get: () => it, version: '1', tmdbOf: () => null, filterFor: () => ({ test: () => true }), metaChanged() { calls.versions++; } },
  };
  const S = fromServer(['applyMeta', 'unMeta', 'startEnrich'], deps);
  return { it, tmdb, calls, waits, start: async (auto = true) => { S.startEnrich(auto); await wait(10); } };
}
const MEN = { tmdb: 780609, y: 2022, title: 'Men', plot: 'A widow.', poster: 'P2' };
test('a doubtful match is looked up there and then: no build of the whole catalogue for it, and no new one when it’s the same', async () => {
  const other = lookUp((x, t) => { t.map.data.m.M = { id: 780609, type: 'movie', rc: 1, cd: 1 }; return (t.meta.data.m.M = MEN); });
  await other.start();
  assert.strictEqual(other.calls.builds, 0);
  assert.strictEqual(other.calls.versions, 1, 'devices get it');
  assert.deepStrictEqual([other.it.plot, other.it.y, other.it.poster, other.it.logo, other.it.cast, other.it.tmdb], ['A widow.', 2022, 'P2', 'P2', 'Provider Cast', 780609], 'the wrong film’s details are off, the provider’s own stay');
  // The same found again: as it was, and nobody loads anything.
  const D = { tmdb: 389, y: 1957, title: '12 Angry Men', plot: 'Twelve jurors.', poster: 'P1' };
  let asked;
  const same = lookUp((x, t) => { asked = { ...x }; t.map.data.m.M = { id: 389, type: 'movie', rc: 1, cd: 1 }; return (t.meta.data.m.M = D); });
  const before = JSON.stringify(Catalog.compact(same.it));
  await same.start();
  assert.ok(!asked.y && !asked.plot && !asked.tmdb, 'looked for without the wrong film’s year and number');
  assert.deepStrictEqual(same.calls, { builds: 0, versions: 0 });
  assert.strictEqual(JSON.stringify(Catalog.compact(same.it)), before);
  // TMDB away: as it was too, and another time.
  const away = lookUp(async () => { throw new Error('timeout'); });
  await away.start();
  assert.strictEqual(JSON.stringify(Catalog.compact(away.it)), before);
  assert.deepStrictEqual([away.tmdb.map.data.m.M, away.calls.versions], [{ id: 389, type: 'movie' }, 0]);
});

let n = 0;
const film = (name, x = {}) => ({ name, type: 'movie', url: `http://p/movie/u/p/${++n}.mp4`, group: '|EN| MOVIES', ...x });
const show = (name, x = {}) => ({ name, type: 'show', url: '', group: '|EN| SERIES', xt: { kind: 'series', id: String(++n) }, ...x });
/** A catalogue of these lists' items; c.again(lists): refreshed, built once more. */
function catalogOf(lists, hooks = {}) {
  const parsed = new Map(); let ids = [];
  const put = (ls) => { ids = ls.map((l, i) => l.id || 'L' + i); parsed.clear(); ls.forEach((l, i) => parsed.set(ids[i], { items: l.items || l, epgUrls: [] })); };
  put(lists);
  const c = new Catalog({ lists: { all: () => ids.map((id) => ({ id, name: id, enabled: true, type: 'xtream' })), parsed }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
  Object.assign(c, hooks);
  c.build();
  c.again = (ls) => { if (ls) put(ls); c.build(); return c; };
  return c;
}
const seen = (c) => c.items.map((it) => `${it.k} ${it.t} ${it.n} ${it.y || ''} ${1 + (it.alts || []).length}`).sort();

test('a title keeps its key and year whichever of its copies comes first after a refresh', () => {
  const a = [film('EN - Key & Peele: The Movie (2015)'), film('EN - Carry On Jack (1963)', { tmdb: 7 }), film('EN - Other (2001)')];
  const b = [film('EN - Key and Peele - The Movie (2015)'), film('EN - Carry on Jack (1964)', { tmdb: 7 })];
  const c = catalogOf([a.concat(b)]);
  const first = seen(c), ks = new Map(c.items.map((it) => [it.n, it]));
  assert.strictEqual(c.items.length, 3);
  c.again([b.concat(a)]); // (the provider sorts them another way)
  assert.deepStrictEqual(seen(c).map((x) => x.split(' ')[0]), first.map((x) => x.split(' ')[0]), 'the same keys');
  assert.deepStrictEqual(c.items.map((it) => it.y).sort(), [1963, 2001, 2015], 'and years');
  for (const it of ks.values()) assert.ok(!c.renamed.has(it.k), 'nothing saved has to be moved');
  // (The first copy still plays first.)
  assert.strictEqual(c.items.find((it) => /Carry/i.test(it.n)).u, b[1].url);
  // A channel the same.
  const l1 = { name: 'FOX NEWS', type: 'live', url: 'http://p/1', group: 'News' }, l2 = { name: 'US| FOX NEWS', type: 'live', url: 'http://p/2', group: 'News' };
  const d = catalogOf([[l1, l2]]), k = d.items[0].k;
  assert.strictEqual(d.items.length, 1);
  assert.strictEqual(d.again([[l2, l1]]).items[0].k, k);
});

test('a title keeps its key when the copy it had it from is gone, also over a restart', async () => {
  const a = film('EN - Key & Peele (2015)'), b = film('EN - Key and Peele (2015)');
  const c = catalogOf([{ id: 'A', items: [a] }, { id: 'B', items: [b] }]), k = c.items[0].k;
  const snap = { head: c.snapshotHead(), items: JSON.parse(JSON.stringify(c.items)) };
  c.again([{ id: 'B', items: [b] }]); // (the first list removed)
  assert.deepStrictEqual(c.items.map((it) => [it.k, it.u, (it.alts || []).length]), [[k, b.url, 0]]);
  c.again();
  assert.strictEqual(c.items[0].k, k, 'and stays');
  // Restarted meanwhile: from the saved catalogue.
  const d = catalogOf([{ id: 'B', items: [b] }]);
  assert.notStrictEqual(d.items[0].k, k);
  d.restore(snap.items, snap.head);
  assert.strictEqual(d.again().items[0].k, k);
  // Two titles after all: each has its own.
  const e = c.again([[a, film('EN - Key and Peele (2019)'), b]]);
  assert.strictEqual(new Set(e.items.map((it) => it.k)).size, e.items.length);
});

test('a title found by TMDB’s entry under its old key still is when another copy comes first', () => {
  // (Matches are kept by key: the one that led has it, the one that leads now has none yet.)
  const x = film('EN - Lost & Found City (2015)'), y = film('EN - Lost and Found City (2015)'), z = film('EN - Ciudad Perdida (2015)');
  const m = {};
  const c = catalogOf([[y, x, z]], { tmdbOf: (k) => m[k] || null });
  const lead = c.items.find((it) => /Lost/.test(it.n)), other = c.items.find((it) => /Ciudad/.test(it.n));
  m[lead.k] = m[other.k] = { id: 5, type: 'movie' };
  assert.strictEqual(c.again().items.length, 1);
  assert.strictEqual(c.again([[x, y, z]]).items.length, 1, 'not apart till the next look-up and build');
  assert.strictEqual(c.items[0].k, lead.k);
});

test('a remake and the first series don’t swap keys when the lists change places', () => {
  const old = [show('EN - One Piece', { year: 1999, tmdb: 37854 })], now = [show('EN - One Piece', { year: 2023, tmdb: 111110 })];
  const c = catalogOf([{ id: 'A', items: old }, { id: 'B', items: now }]);
  const of = (y) => c.items.find((it) => it.y === y);
  const was = [of(1999).k, of(2023).k];
  assert.notStrictEqual(was[0], was[1]);
  c.again([{ id: 'B', items: now }, { id: 'A', items: old }]);
  assert.deepStrictEqual([of(1999).k, of(2023).k], was);
  assert.ok(of(2023)._yk === 2023 && !of(1999)._yk, 'their episodes’ keys go with them');
  assert.ok(![...c.renamed.keys()].some((k) => was.includes(k)));
});

test('which copies are one title doesn’t hang on their order', () => {
  const copies = [film('EN - Winter Light (2012)', { tmdb: 31 }), film('EN - Winter Light (2013)'), film('EN - Winter Light (2014)'), film('EN - Winter Light (2013)', { tmdb: 31 }),
    film('EN - Stone Road (2010)', { tmdb: 41 }), film('EN - Stone Road (2011)', { tmdb: 42 }), film('EN - Stone Road (2011)'),
    film('EN - Night & Day', { tmdb: 51 }), film('EN - Night and Day', { tmdb: 52 }), film('MULTI - Night & Day', { group: '|MULTI| MOVIES' })];
  const groups = (c) => c.items.map((it) => [it.u, ...(it.alts || []).map((a) => a.u)].sort().join()).sort();
  const want = groups(catalogOf([copies]));
  assert.strictEqual(want.length, 5, 'one "Winter Light"; two films called "Stone Road", two called "Night and Day"');
  assert.ok(want.some((g) => g === [copies[5].url, copies[6].url].sort().join()), 'the copy from 2011 goes with the film from 2011');
  for (let i = 1; i < 60; i++) {
    const p = copies.slice(); let r = i * 2654435761 >>> 0;
    for (let j = p.length - 1; j > 0; j--) { r = (Math.imul(r, 1103515245) + 12345) >>> 0; const q = r % (j + 1); [p[j], p[q]] = [p[q], p[j]]; }
    assert.deepStrictEqual(groups(catalogOf([p])), want, p.map((x) => x.name).join(', '));
  }
});

/** server.js's part that decides whether to build: lists (Lists' shape), and builds that take until told. */
function builder() {
  const lists = [{ id: 'A', type: 'xtream', name: 'A', status: { sum: 'a1', sumOf: '1' } }, { id: 'B', type: 'xtream', name: 'B', status: { sum: 'b1', sumOf: '1' } }];
  const L = { all: () => lists, extras: [], parsed: new Map(), taken: new Map(), _stat: () => '1' };
  const S = { hiddenGroups: [] };
  let finish = null;
  const calls = { builds: 0, jobs: 0, errors: [] };
  const deps = {
    rebuilding: null, rebuildAgain: false, catalogReady: null, builtSig: '', detailsIn: Promise.resolve(), log: (...a) => calls.errors.push(a.join(' ')), crypto: require('crypto'), CODE_SIG: 'x', lists: L, settings: () => S,
    keepSig: () => 'all', overrides: { d: {} }, badCopies: { sig: () => '' }, copySplits: { sig: () => '' }, afterRebuild() {}, jobsAfterCatalog: () => { calls.jobs++; },
    catalog: { buildAsync: () => { calls.builds++; return new Promise((r) => { finish = async () => { r(); await wait(5); }; }); } },
  };
  deps.sigOf = vm.runInNewContext(/^const sigOf = (.*);$/m.exec(SERVER)[1], deps); deps.catalogInputs = () => F.sigOf(F.inputParts());
  const F = fromServer(['rebuildCatalog', 'tookLists', 'inputParts'], deps); F.sigOf = deps.sigOf;
  return { S, L, lists, calls, deps, build: (only) => F.rebuildCatalog(false, only), finish: () => finish() };
}
test('a list that came in while the catalogue was being built, and is in it, doesn’t have it all built again', async () => {
  const b = builder();
  b.build(); await wait(1);
  b.lists[1].status.sum = 'b2'; b.build(true); // (B refreshed before its turn in the build)
  b.L.taken = new Map([['A', 'a1'], ['B', 'b2']]);
  await b.finish();
  assert.strictEqual(b.calls.builds, 1);
  assert.strictEqual(b.deps.builtSig, b.deps.catalogInputs(), 'and the next start needn’t either');
  // After its turn: again.
  b.lists[0].status.sum = 'a2'; b.build(true); await wait(1);
  b.lists[0].status.sum = 'a3'; b.build(true);
  b.L.taken = new Map([['A', 'a2'], ['B', 'b2']]);
  await b.finish();
  assert.strictEqual(b.calls.builds, 3);
  b.L.taken.set('A', 'a3'); await b.finish();
  // Asked for something else besides — a setting, TMDB: always.
  b.build(); await wait(1); b.build(true); b.build(); b.build(true); await b.finish();
  assert.strictEqual(b.calls.builds, 5);
  await b.finish();
  // Nothing new in the lists, asked for only them: the jobs that follow a refresh.
  const j = b.calls.jobs;
  await b.build(true);
  assert.deepStrictEqual([b.calls.builds, b.calls.jobs], [5, j + 1]);
  b.S.hiddenGroups = ['x']; b.build(true); await wait(1);
  assert.strictEqual(b.calls.builds, 6, 'a setting changed: built');
  await b.finish();
  // "My channels" and folders: anything about their entries counts, a logo too.
  const own = { id: 'M', type: 'custom', name: 'M' }, mine = { url: 'u', name: 'Mine', group: 'G', logo: 'a.png' };
  b.L.extras.push(own); b.L.parsed.set('M', { items: [mine] });
  b.build(true); await wait(1); await b.finish(); b.build(true); await wait(1);
  assert.strictEqual(b.calls.builds, 7);
  mine.logo = 'b.png'; b.build(true); await wait(1);
  assert.strictEqual(b.calls.builds, 8);
  b.finish();
  assert.deepStrictEqual(b.calls.errors, []);
});

test('the saved catalogue is written in a few big pieces, and read back the same', async () => {
  const snap = require('../lib/catsnap');
  const file = path.join(tmp(), 's'), items = Array.from({ length: 60001 }, (_, i) => ({ k: 'k' + i, n: 'Title ' + i, u: 'http://p/' + (i * 7919) }));
  let writes = 0;
  const open = fs.promises.open;
  fs.promises.open = async (...a) => { const fh = await open(...a), w = fh.write.bind(fh); fh.write = (...x) => { writes++; return w(...x); }; return fh; };
  let bytes;
  try { bytes = await snap.save(file, { v: 1 }, items, [{ etag: 'e' }]); } finally { fs.promises.open = open; }
  assert.ok(writes <= 2, `${writes} writes for ${bytes} bytes`);
  assert.strictEqual(fs.statSync(file).size, bytes);
  const r = await snap.load(file);
  assert.deepStrictEqual([r.items, r.extras, r.head.count], [items, [{ etag: 'e' }], 60001]);
});

test('names: how a copy was made, a file’s ending, seasons and frame rates come off; a year that is the name’s own stays', () => {
  const T = Titles;
  const is = (raw, n, y = 0, hint = 0) => { const r = T.tidyVod(raw, hint); assert.deepStrictEqual([r.n, r.y], [n, y], raw); };
  is('Se7en 1995 REMUX', 'Se7en', 1995); is('Heat 1995 BDRip AAC', 'Heat', 1995); is('Heat 1995 HDR10+', 'Heat', 1995); is('Heat 1995.mp4', 'Heat', 1995); is('Heat (1995', 'Heat', 1995);
  is('The Bear S01-S03', 'The Bear'); is('The Bear (Seasons 1-3)', 'The Bear'); is('The Bear - Complete Series', 'The Bear');
  is('Class of 1999', 'Class of 1999'); is('Summer of 1984 (2024)', 'Summer of 1984', 2024); is('Leap Year 2010', 'Leap Year', 2010); is('Let Me In 2010', 'Let Me In', 2010);
  is('The Bear Season 3', 'The Bear Season 3'); is('Mr. Robot', 'Mr. Robot'); is('Extended Family', 'Extended Family'); is('Blade Runner 2049', 'Blade Runner 2049');
  // What was saved by the name as it was read before goes along.
  const old = [film('EN - Class of 1999'), film('EN - Heat 1995 REMUX'), { name: 'US| ESPN 60FPS', type: 'live', url: 'http://p/9', group: 'US| SPORTS' }];
  const L = require('../lib/langs');
  T.asBefore.on = L.asBefore.on = true; let was; try { was = catalogOf([old]); } finally { T.asBefore.on = L.asBefore.on = false; }
  const now = catalogOf([old]);
  assert.deepStrictEqual(was.items.map((it) => `${it.n} ${it.y || ''}`), ['Class of 1999', 'Heat 1995 REMUX ', 'ESPN 60FPS ']);
  assert.deepStrictEqual(now.items.map((it) => `${it.n} ${it.y || ''}`), ['Class of 1999 ', 'Heat 1995', 'ESPN ']);
  assert.deepStrictEqual(was.items.map((it) => now.renamed.get(it.k)), now.items.map((it) => it.k));
  assert.strictEqual(catalogOf([[{ name: 'US| ESPN HD 60FPS', type: 'live', url: 'http://p/9', group: 'US| SPORTS' }, { name: 'US| ESPN HD', type: 'live', url: 'http://p/8', group: 'US| SPORTS' }]]).items.length, 1);
});

test('a title whose copies give several years is the TMDB entry of any of them; a year before and a year after it are one', () => {
  const F = {};
  Object.assign(F, fromServer(['applyMeta'], { applyLang() {}, tmdbOwnYear: ownYear, genresOf: (x) => x, settings: () => ({}), Titles, mdblist: { compactOf: () => null }, known: { votes: () => 0 } }));
  const it = { k: 'a', t: 'movie', n: 'Winter Light', y: 2015, _ys: [2015, 2012] };
  F.applyMeta(it, { tmdb: 1, y: 2012, title: 'Winter Light' });
  assert.strictEqual(it.y, 2012, 'TMDB’s, as one of its copies says so');
  assert.strictEqual(yearConflict({ t: 'movie', y: 2015, _ys: [2015, 2012] }, 2012), false);
  assert.strictEqual(yearConflict({ t: 'movie', y: 2015 }, 2012), true);
  // server.js tmdbOf: sure of a title by any of its years.
  const src = /catalog\.tmdbOf = (\(k, it\) => \{[\s\S]*?\n\});/.exec(SERVER)[1];
  const tmdb = { map: { data: { m: { a: { id: 1, type: 'movie' } } } }, meta: { data: { m: { a: { tmdb: 1, y: 2012, title: 'Winter Light' } } } } };
  const of = new Function('tmdb', 'tmdbOwnYear', 'Titles', 'return ' + src)(tmdb, ownYear, Titles);
  assert.ok(of('a', { ...it, y: 2015 }) && !of('a', { ...it, y: 2015, _ys: undefined }));
  // "River Dragon" (1964 on TMDB) dated 1963 by one provider and 1965 by another.
  const c = catalogOf([[film('EN - River Dragon (1963)', { tmdb: 9 }), film('EN - River Dragon (1965)')]], { tmdbOf: () => ({ id: 5, type: 'movie' }) });
  assert.strictEqual(c.items.length, 1);
  assert.deepStrictEqual(c.pendingSameTmdb(), []);
  assert.strictEqual(catalogOf([[film('EN - River Dragon (1963)'), film('EN - River Dragon (1966)')]], { tmdbOf: () => ({ id: 5, type: 'movie' }) }).items.length, 2);
});

test('a series and its remake with the years only in their names are two; a year in the list’s own fields alone isn’t enough', () => {
  const of = (ls) => catalogOf(ls).items.map((it) => `${it.n} ${it.y || ''} ${(it.xts || [it.xt]).length}`).sort();
  assert.deepStrictEqual(of([[show('EN - Charmed (1998)'), show('EN - Charmed (2018)')], [show('EN - Charmed (2018)'), show('EN - Charmed (1998)')]]), ['Charmed 1998 2', 'Charmed 2018 2']);
  assert.deepStrictEqual(of([[show('EN - Charmed (1998)', { tmdb: 1 })], [show('EN - Charmed (2018)')], [show('EN - Charmed')]]), ['Charmed 1998 2', 'Charmed 2018 1']);
  assert.deepStrictEqual(of([[show('EN - Long Show', { year: 2005 })], [show('EN - Long Show', { year: 2023 })]]), ['Long Show 2005 2']);
  assert.deepStrictEqual(of([[show('EN - Long Show (2020)')], [show('EN - Long Show (2023)')]]), ['Long Show 2020 2'], 'the year of a season');
  assert.deepStrictEqual(of([[show('EN - Same (2005)', { tmdb: 7 })], [show('EN - Same (2020)', { tmdb: 7 })]]), ['Same 2005 2'], 'one TMDB number');
});

test('a title whose language is only known from its category keeps its key when that can’t be told any more, or can again', () => {
  const named = [film('EN - One (2001)', { group: 'NEW' }), film('EN - Two (2002)', { group: 'NEW' })], bare = film('Three (2003)', { group: 'NEW' });
  const more = [film('FR - Quatre (2004)', { group: 'NEW' }), film('FR - Cinq (2005)', { group: 'NEW' }), film('DE - Sechs (2006)', { group: 'NEW' })];
  const three = (c) => { const it = c.items.find((x) => x.n === 'Three'); return [it.k, it.lg.join()]; };
  const c = catalogOf([named.concat(bare)], { keepLangs: () => ({ langs: new Set(['en', 'fr', 'de']), unknown: true }) });
  const [k, lg] = three(c);
  assert.strictEqual(lg, 'en');
  assert.deepStrictEqual(three(c.again([named.concat(bare, more)])), [k, ''], 'as many in other languages: not known');
  assert.deepStrictEqual(three(c.again()), [k, '']);
  assert.deepStrictEqual(three(c.again([named.concat(bare)])), [k, 'en']);
});

test('a provider writes a name another way: what was saved by the old one goes along, not to another film given its number', () => {
  const same = (x, name, more = {}) => ({ ...x, name, ...more });
  const men = film('EN - Men'), espn = { name: 'ESPN', type: 'live', url: 'http://p/live/u/p/7.ts', group: 'SPORTS' }, sh = show('EN - Shogun'), old = film('EN - Old Film (1990)'), kept = film('EN - Kept (2001)');
  const c = catalogOf([[men, espn, sh, old, kept]]);
  const k = Object.fromEntries(c.items.map((it) => [it.n, it.k]));
  c.again([[same(men, 'EN - Men (2022)'), same(espn, 'US| ESPN HD'), same(sh, 'EN - Shōgun (2024)'), same(old, 'EN - Brand New (2026)'), kept]]);
  const now = Object.fromEntries(c.items.map((it) => [it.n, it.k]));
  assert.notStrictEqual(now.Men, k.Men);
  assert.strictEqual(c.renamed.get(k.Men), now.Men);
  assert.strictEqual(c.renamed.get(k.ESPN) || k.ESPN, now.ESPN);
  assert.strictEqual(c.renamed.get(k['Old Film']), undefined);
  assert.strictEqual(c.renamed.get(k.Kept), undefined);
  // Dated now, and so one with a title that was there already.
  const a = film('EN - Dune');
  const e = catalogOf([[film('EN - Dune (2021)'), film('EN - Dune (1984)'), a]]), u = e.items.find((it) => it.u === a.url).k;
  e.again([[film('EN - Dune (2021)'), film('EN - Dune (1984)'), same(a, 'EN - Dune (2021)')]]);
  assert.strictEqual(e.renamed.get(u), e.items.find((it) => it.y === 2021).k);
});

test('one or two titles found to be one film wait for the next build, a quarter of an hour at most; many, or when the admin asked, half a minute', async () => {
  const found = (x, t) => { t.map.data.m.M = { id: 780609, type: 'movie', rc: 1, cd: 1 }; return (t.meta.data.m.M = MEN); };
  for (const [n, auto, ms] of [[1, true, 15 * 60e3], [4, true, 30e3], [1, false, 30e3]]) {
    const r = lookUp(found, { _pending: n });
    await r.start(auto);
    assert.deepStrictEqual(r.waits, [ms], `${n}, ${auto}`);
  }
  // A build planned sooner stays; one asked for by the lists alone doesn't make light of another reason.
  const src = /^let rebuildLists[\s\S]*?^};$/m.exec(SERVER)[0], ran = [];
  const ctx = vm.createContext({ rebuildTimer: null, rebuildAt: 0, Date, clearTimeout, setTimeout: (f, ms) => { ctx.go = f; ctx.ms = ms; return 1; }, rebuildCatalog: (a, only) => ran.push(only), Tmdb: { job: (f) => f() } });
  vm.runInContext(src + ';this.plan = scheduleRebuild; this.f = () => rebuildAt', ctx);
  ctx.plan(900, true); ctx.go(); ctx.plan(900); ctx.plan(1500, true); ctx.go(); ctx.plan(900, true); ctx.plan(1500, true); ctx.go();
  assert.deepStrictEqual(ran, [true, false, true]);
});

test('episodes written out — "Season 1 Episode 2", "Saison 1 - Épisode 2", "S01 Ep02", "T01E02", "[S01E02]" — are episodes of their series, not films', () => {
  const N = ['EN - The Bear Season 1 Episode 1', 'EN - The Bear - Saison 1 - Épisode 2', 'EN - The Bear S01 Ep03', 'EN - The Bear T01E04', 'EN - The Bear [S01E05]', 'EN - The Bear S01E06 - Napkins'];
  const c = catalogOf([N.map((name, i) => ({ name, type: 'series', url: `http://p/series/u/p/${i}.mkv`, group: '|EN| SERIES' }))]);
  const s = c.items.filter((x) => x.t === 'show');
  assert.deepStrictEqual(s.map((x) => [x.n, x.eps.length]), [['The Bear', 6]]);
  assert.deepStrictEqual(c.items.filter((x) => x.t === 'episode').map((x) => `${x.s}.${x.e} ${x.et}`), ['1.1 ', '1.2 ', '1.3 ', '1.4 ', '1.5 ', '1.6 Napkins']);
  const P = require('../lib/parse');
  for (const f of ['The Four Seasons (1981)', 'Season of the Witch (2011)', 'Open Season 3 (2010)', 'Star Wars: Episode 4', 'T2 Trainspotting (2017)', 'Terminator 2', 'S1m0ne (2002)', 'Season 2', 'EN - Season 1 Episode 2']) assert.strictEqual(P.episode(f), null, f);
});

test('TMDB’s matches move to the new keys a few at a time, requests answered in between; not those of names read wrongly before', async () => {
  const map = new Map(Array.from({ length: 30000 }, (_, i) => ['o' + i, 'n' + i])), moved = new Map();
  let turns = 0, most = 0, on = true;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  const S = fromServer(['moveMatches'], { reMatched: (k) => k === 'o7', tmdb: { migrateKeys: (m) => { most = Math.max(most, m.size); const e = Date.now() + 4; while (Date.now() < e); for (const [a, b] of m) moved.set(a, b); } } });
  setImmediate(tick);
  try { await S.moveMatches(map, new Set()); } finally { on = false; }
  assert.ok(most <= 2000 && turns >= 2, `${most} at once, ${turns} turns`);
  map.delete('o7');
  assert.deepStrictEqual([...moved], [...map]);
});

test('two series of one name: a copy without a number goes by its year, and doesn’t take the other’s copies along (3.4.0)', () => {
  const of = (ls) => catalogOf(ls).items.map((it) => `${it.n} ${it.y || ''} ${it.tmdb || '-'} ${(it.xts || [it.xt]).length}`).sort();
  const a = show('EN - Silver Coast', { year: 2023, tmdb: 900 }), b = show('EN - Silver Coast', { year: 1999 }), b1 = show('EN - Silver Coast', { year: 1999, tmdb: 300 }), b2 = show('EN - Silver Coast', { year: 1999, tmdb: 300 });
  for (const ls of [[[a], [b], [b1], [b2]], [[b], [a], [b1], [b2]], [[b1], [b], [a], [b2]], [[a], [b1], [b2], [b]]]) assert.deepStrictEqual(of(ls), ['Silver Coast 1999 300 3', 'Silver Coast 2023 900 1']);
  assert.deepStrictEqual(of([[a], [b]]).length, 1, 'nobody says that there are two: one, as ever');
  // A number of 0 is none: the next list's is taken.
  assert.deepStrictEqual(of([[show('EN - Harbor', { year: 2019, tmdb: '0' })], [show('EN - Harbor', { year: 2019, tmdb: 55 })]]), ['Harbor 2019 55 2']);
});

test('“Beast” and “The Beast” of one year, with numbers of their own, are two films; the same name with another number isn’t (3.4.0)', () => {
  const of = (c) => c.items.map((it) => `${it.n} ${it.y} ${it.tmdb || '-'} ${1 + (it.alts || []).length}`).sort();
  const a = () => film('EN - Beast (2026)', { tmdb: 11 }), b = () => film('EN - The Beast (2026)', { tmdb: 22 });
  const c = catalogOf([[a()], [b()], [a(), b()], [film('EN - Beast (2026)')]]);
  assert.deepStrictEqual(of(c), ['Beast 2026 11 3', 'The Beast 2026 22 2']);
  const key = Object.fromEntries(c.items.map((x) => [x.n, x.k]));
  c.again([[b()], [a()], [a(), b()]]); // (the lists the other way round: each keeps its key, and what was watched of it)
  assert.deepStrictEqual(Object.fromEntries(c.items.map((x) => [x.n, x.k])), key);
  assert.deepStrictEqual(of(catalogOf([[a()], [film('EN - Beast (2026)', { tmdb: 33 })]])), ['Beast 2026 11 2'], 'some numbers are wrong');
  assert.deepStrictEqual(of(catalogOf([[a()], [film('EN - The Beast (2026)')]])), ['Beast 2026 11 2']);
  // (A copy without a year: with the one that's called the same.)
  assert.deepStrictEqual(of(catalogOf([[a()], [b()], [film('EN - The Beast')]])), ['Beast 2026 11 1', 'The Beast 2026 22 2']);
  assert.deepStrictEqual(of(catalogOf([[b()], [a()], [film('EN - Beast')]])), ['Beast 2026 11 2', 'The Beast 2026 22 1']);
});
