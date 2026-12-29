// The merged server at the household's size: what was found measuring it (3.0.10).
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const { Catalog } = require('../lib/catalog');

const epg0 = { has: () => false, resolve: () => null };
function catalogue(n) {
  const items = Array.from({ length: n }, (_, i) => ({ name: `Film n${i} (2001)`, type: 'movie', url: `http://p/movie/u/p/${i}.mp4`, group: 'Movies' }));
  const parsed = new Map([['A', { items, epgUrls: [] }]]);
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed }, epg: epg0, getSettings: () => ({ hiddenGroups: [], hiddenKeys: [], groupRules: [] }) });
  c.build();
  return { c, add: (x) => { items.push({ name: `Film n${x} (2001)`, type: 'movie', url: `http://p/movie/u/p/${x}.mp4`, group: 'Movies' }); } };
}
const prof = { id: 'p', restrictions: {} };
const read = (g) => JSON.parse(zlib.gunzipSync(g));

test('a device waiting for the catalogue while the next one is built gets the one there is, not made again from the start', async () => {
  const { c, add } = catalogue(3000);
  const v = c.version, etag = c.etagFor(prof);
  add(9001);
  // (The new one is in place while the old one's page is being compressed.)
  const gzip = zlib.gzip;
  let made = 0;
  zlib.gzip = (b, o, cb) => { if (!made++) c.build(); return gzip(b, o, cb); };
  let out;
  try { out = await c.payloadAsync(prof); } finally { zlib.gzip = gzip; }
  assert.notStrictEqual(c.version, v);
  assert.strictEqual(made, 1, 'made once');
  assert.deepStrictEqual([out.etag, read(out.pages[0]).base, read(out.pages[0]).items.length], [etag, v, 3000]);
  // It isn't taken for the new one, and what has changed since is all the device is sent next.
  const now = await c.payloadAsync(prof);
  assert.strictEqual(read(now.pages[0]).items.length, 3001);
  const d = await c.deltaAsync(prof, out.etag);
  assert.strictEqual(d.count, 1);
});

test('the pages of the version a device began with are there after the next one is; not for other limits, nor once something is locked', async () => {
  const { c, add } = catalogue(50);
  const out = await c.payloadAsync(prof);
  add(9001); c.build();
  assert.strictEqual(c.given(prof, false, out.etag), out);
  assert.strictEqual(c.given(prof, false), out, 'the last one made');
  assert.strictEqual(c.given(prof, true), null, 'not the light one');
  assert.strictEqual(c.given({ id: 'k', kids: true, restrictions: {} }, false, out.etag), null, 'not a child’s');
  let locks = 'a';
  c.overrides = { sig: () => locks, apply: (x) => x, hasLocks: false };
  const two = await c.payloadAsync(prof);
  assert.strictEqual(c.given(prof, false), two);
  locks = 'b';
  assert.strictEqual(c.given(prof, false), null, 'a title locked since: not with its address');
  for (let i = 0; i < 6; i++) { add(9100 + i); c.build(); await c.payloadAsync(prof); }
  assert.ok(c._given.size <= 4);
  clearTimeout(c._givenTimer);
});

test('a build lets the catalogue a device waits for go first', async () => {
  const { c, add } = catalogue(20000);
  add(99001);
  let done = false;
  const built = c.buildAsync(5).then(() => { done = true; });
  let turns = 0;
  // (Turns the build takes while the payload is being made: it pauses instead.)
  const st = global.setTimeout;
  global.setTimeout = function (f, ms, ...a) { if (ms === 20) turns++; return st(f, ms, ...a); };
  let out;
  try { out = await c.payloadAsync(prof); } finally { global.setTimeout = st; }
  assert.ok(turns > 0, 'the build waited');
  assert.strictEqual(out.count, 20000);
  assert.strictEqual(done, false);
  await built;
  assert.strictEqual(c.items.length, 20001);
});

test('a series put together with another by its better read name: what was watched of its episodes goes along', () => {
  const d = { m: { old: ['Troudous Bin (Complete Series)', 'en'], other: ['Troudous Bin', 'en'], away: ['Else', 'en'] } };
  const alive = new Set(['other', 'away']);
  assert.strictEqual(Catalog.seriesMoved(d, new Map([['old', 'other'], ['away', 'other']]), (k) => alive.has(k)), 1, 'not one that’s still there');
  assert.deepStrictEqual(d, { m: { other: ['Troudous Bin', 'en'], away: ['Else', 'en'] }, also: { other: [['Troudous Bin (Complete Series)', 'en']] } });
  // …and to the next key, when that one changes as well before its episodes are read.
  alive.delete('other');
  Catalog.seriesMoved(d, new Map([['other', 'new']]), (k) => alive.has(k));
  assert.deepStrictEqual(d.also, { new: [['Troudous Bin (Complete Series)', 'en'], ['Troudous Bin', 'en']] });
  // The server joins the two (server.js needs a running server to be tried whole).
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /for \(const w of \[was, \.\.\.others\]\)/);
  assert.match(src, /Catalog\.seriesMoved\(epsNamed\.data, catalog\.renamed/);
});

// ---- TMDB's matches after an update that reads names another way: kept, unless the better name makes them doubtful
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), http = require('http');
const { Tmdb, ownYear } = require('../lib/tmdb');
const Titles = require('../lib/titles');
const { keyOf, norm } = require('../lib/catalog');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
/** Top-level functions of server.js, on their own: with these beside them. */
function fromServer(names, deps) {
  const src = names.map((name) => { const m = new RegExp(`^(?:(?:async )?function ${name}\\(.*?^}|const ${name} = [^\\n]*(?:;[^\\n]*|\\{\\n.*?^};))\\n`, 'ms').exec(SERVER); assert.ok(m, name); return m[0]; }).join('');
  return vm.runInNewContext(`${src};({ ${names.join(', ')} })`, Object.assign(deps, { setTimeout, clearTimeout, setImmediate, Date, console, Map, Set }));
}
const tmdbAt = (base) => new Tmdb({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'n310f-')), getKey: () => 'k', base: base || 'http://127.0.0.1:1' });
/** A catalogue as an older version had it — [name in the list, category, { its name, year, language then }] — built by this one. */
function updated(rows) {
  const items = rows.map(([name, group], i) => ({ name, group, type: 'movie', url: `http://p/movie/u/p/${i}.mp4` }));
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items, epgUrls: [] }]]) }, epg: epg0, getSettings: () => ({ hiddenGroups: [], hiddenKeys: [], groupRules: [] }) });
  const old = rows.map(([, , w], i) => ({ k: w.k || keyOf(`M:${norm(w.n)}:${w.y || ''}:${w.lg}`), t: 'movie', n: w.n, y: w.y, lg: [w.lg], src: 'A', u: items[i].url }));
  c.items = old; c.byKey = new Map(old.map((x) => [x.k, x]));
  return { c, old, now: (i) => c.items.find((x) => x.u === items[i].url) };
}

test('an update that reads names better keeps TMDB’s matches; only one that isn’t clearly the title is asked for again, one not found by the wrong name is looked for', async () => {
  const { c, old, now } = updated([
    ['Pulp Fiction (1994)', 'IN CINEMAS', { n: 'Pulp Fiction', y: 1994, lg: 'hi' }], // (only its language was wrong)
    ['Les Évadés (1994)', 'IN CINEMAS', { n: 'Les Évadés', y: 1994, lg: 'hi' }], // (…and TMDB calls it something else)
    ['(Re)Assignment (2016)', 'Movies', { n: 'Assignment', y: 2016, lg: 'en', k: 'qacoZPWIPkY' }], // (TMDB's is what it's called now)
    ['EN - IT (2017)', 'Movies', { n: '2017)', lg: 'en', k: 'fgwwawZfsTa' }], // (some other film was found for "2017)")
    ['EN - US (2019)', 'Movies', { n: '2019)', lg: 'en', k: 'RkTlrK1zYZx' }], // (nothing was)
  ]);
  const t = tmdbAt(), M = t.map.data.m, D = t.meta.data.m;
  const put = (i, id, title, y) => { M[old[i].k] = { id, type: 'movie' }; D[old[i].k] = { tmdb: id, title, y, poster: 'P' + id, v: 2, at: Date.now() }; };
  put(0, 680, 'Pulp Fiction', 1994); put(1, 278, 'The Shawshank Redemption', 1994); put(2, 1, '(Re)Assignment', 2016); put(3, 9, 'Class of 2017', 2020);
  M[old[4].k] = { none: Date.now(), sn: 1 };
  const S = fromServer(['metaOf', 'reMatched', 'moveMatches'], { catalog: c, tmdb: t });
  const on = {};
  c.decorate = (it) => { const m = S.metaOf(it.k); if (m) on[it.u] = m.poster; };
  c.build();
  const key = [0, 1, 2, 3, 4].map((i) => now(i).k);
  assert.ok(key.every((k, i) => k !== old[i].k), 'all of them have new keys');
  // There at once, not after the build that comes after this one.
  assert.deepStrictEqual([0, 1, 2, 3, 4].map((i) => on[now(i).u]), ['P680', 'P278', 'P1', 'P9', undefined]);
  await S.moveMatches(c.renamed, c.mergedKeys);
  assert.deepStrictEqual(key.map((k) => M[k] && [M[k].id, M[k].re || 0]), [[680, 0], [278, 0], [1, 0], [9, 1], undefined]);
  assert.deepStrictEqual(key.map((k) => D[k] && D[k].tmdb), [680, 278, 1, 9, undefined]);
  assert.strictEqual(t.doubtful(now(3)), false, 'nothing is taken off before the answer');
  // Built again with nothing changed: nothing is asked for.
  c.build(); await S.moveMatches(c.renamed, c.mergedKeys);
  assert.deepStrictEqual(key.map((k) => M[k] && [M[k].id, M[k].re || 0]), [[680, 0], [278, 0], [1, 0], [9, 1], undefined]);
});

test('a match asked for again by the better name stays until TMDB answers, and goes only for another one', async () => {
  let results = null, asked = 0;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); asked++;
    const j = u.pathname.startsWith('/search/') ? results && { results } : { id: Number(u.pathname.split('/')[2]), title: 'It', release_date: '2017-09-06' };
    res.writeHead(j ? 200 : 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j || {}));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const t = tmdbAt(`http://127.0.0.1:${srv.address().port}`), M = t.map.data.m, D = t.meta.data.m;
    const it = { k: 'K', t: 'movie', n: 'It', y: 2017, tmdb: 9 }; // (tmdb: a number, from the old match's details)
    const was = M.K = { id: 9, type: 'movie', re: 1, eg: 'x' }; D.K = { tmdb: 9, title: 'Class of 2017', v: 2, at: Date.now() };
    assert.strictEqual(await t.match(it), was, 'TMDB away: as it is');
    assert.strictEqual((await t.details(it)).tmdb, 9);
    assert.ok(M.K.re && D.K);
    t.pauseUntil = 0;
    results = [{ id: 9, title: 'It', release_date: '2017-09-06' }];
    assert.deepStrictEqual(await t.match(it), { id: 9, type: 'movie', eg: 'x' }, 'the same: with what was chosen for it');
    assert.ok(D.K);
    const n = asked; await t.match(it); assert.strictEqual(asked, n, 'once');
    M.K = { id: 9, type: 'movie', re: 1 };
    t.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-')); // (another folder: an answer may still be on its way into the last one)
    results = [{ id: 346364, title: 'It', release_date: '2017-09-06' }];
    assert.strictEqual((await t.details(it)).tmdb, 346364);
    assert.deepStrictEqual(M.K, { id: 346364, type: 'movie' });
    // None by that name: the old one goes, with its details.
    M.K = { id: 9, type: 'movie', re: 1 }; D.K = { tmdb: 9, title: 'Class of 2017', v: 2, at: Date.now() };
    t.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-'));
    results = [];
    assert.strictEqual(await t.details(it), null);
    assert.ok(M.K.none && !D.K);
  } finally { srv.closeAllConnections(); srv.close(); }
});

test('the job that looks titles up asks for those matches too, with the old poster on until then', async () => {
  const it = { k: 'M', t: 'movie', n: 'It', y: 2017, lg: ['en'], plot: 'Old.', poster: 'P9', logo: 'P9' };
  const t = Object.create(Tmdb.prototype);
  Object.assign(t, { getKey: () => 'k', wantExtras: () => false, map: { data: { m: { M: { id: 9, type: 'movie', re: 1 } } }, save() {} }, meta: { data: { m: { M: { tmdb: 9, plot: 'Old.', poster: 'P9' } } }, save() {} } });
  let had, answer = null;
  t.details = async (x) => { had = x.poster; if (!answer) throw new Error('timeout'); t.map.data.m.M = { id: answer.tmdb, type: 'movie' }; return (t.meta.data.m.M = answer); };
  const S = fromServer(['applyMeta', 'unMeta', 'startEnrich'], {
    enrichJob: null, enrichCounts: null, lastEnrich: null, Titles, tmdb: t, log() {}, userdata: { of: () => ({ data: { history: [], list: [] } }) }, tmdbOwnYear: ownYear, genresOf: (x) => x, applyLang() {},
    settings: () => ({}), accounts: { profiles: [{ id: 'p' }] }, hub: { toAll() {} }, fixSoon: new Set(), scheduleTmdbFix() {}, sameTmdbPending: async () => 0, mdblist: { compactOf: () => null }, known: { votes: () => 0 }, tmdbRebuild() {},
    catalog: { items: [it], get: () => it, version: '1', tmdbOf: () => null, filterFor: () => ({ test: () => true }), metaChanged() {} },
  });
  const go = async () => { S.startEnrich(true, { doubtful: [], maybe: [it] }); await new Promise((r) => setTimeout(r, 10)); };
  await go();
  assert.deepStrictEqual([had, it.poster, it.plot, t.map.data.m.M.id], ['P9', 'P9', 'Old.', 9], 'no answer: as it was');
  answer = { tmdb: 346364, title: 'It', poster: 'P346364' };
  await go();
  assert.deepStrictEqual([it.poster, it.logo, it.plot], ['P346364', 'P346364', undefined], 'another film: nothing of the old one stays');
  assert.match(SERVER, /\(m && \(m\.re \|\| /, 'autoEnrich picks them');
});

test('a renamed title’s match isn’t dropped for a “not found” its new name had', () => {
  const t = tmdbAt(), M = t.map.data.m;
  Object.assign(M, { a: { id: 5 }, A: { none: 1 }, b: { id: 6 }, B: { none: 1, manual: 1 }, c: { id: 7 }, C: { id: 8 } });
  t.migrateKeys(new Map([['a', 'A'], ['b', 'B'], ['c', 'C']]), new Set());
  assert.deepStrictEqual(M, { A: { id: 5 }, B: { none: 1, manual: 1 }, C: { id: 8 } });
});
