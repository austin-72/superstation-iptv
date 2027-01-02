'use strict';
// 3.0.9: background jobs that did the same work over and over or held the server up, and the guide, events and alerts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Catalog } = require('../lib/catalog');
const { Epg } = require('../lib/epg');
const { EventGuide, parseEventName } = require('../lib/events');
const { SportsIndex } = require('../lib/follow');
const { JsonFile } = require('../lib/store');
const { Lists } = require('../lib/lists');
const { NewEpisodes } = require('../lib/newepisodes');
const Titles = require('../lib/titles');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'h6-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
/** A function of server.js on its own, with what it uses given to it. */
function fromServer(name, deps) {
  const m = new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`, 'm').exec(SERVER);
  assert.ok(m, name);
  return new Function(...Object.keys(deps), `${m[0]}\nreturn ${name};`)(...Object.values(deps));
}

test('the sports index looks at each kind of category once, and lets requests through between a few channels', () => {
  const now = Date.now();
  const cats = [['Cooking'], ['Drama', 'Series'], ['Premier League']];
  const chans = [];
  for (let c = 0; c < 64; c++) {
    const list = Array.from({ length: 50 }, (_, i) => ({ s: now + i * 36e5, e: now + (i + 1) * 36e5, t: i % 3 === 2 ? `Reds ${'abcdefghijklmnopqr'[(i - 2) / 3]} v Blues` : 'Something', c: cats[i % 3] }));
    chans.push({ it: { k: 'c' + c, t: 'live', n: 'Ch ' + c }, list: () => list });
  }
  const norm = String.prototype.normalize;
  let n = 0, yields = 0;
  String.prototype.normalize = function (...a) { if (/cooking|drama/.test(this)) n++; return norm.apply(this, a); };
  const idx = new SportsIndex();
  try { const g = idx.build(chans, now); while (!g.next().done) yields++; } finally { String.prototype.normalize = norm; }
  assert.ok(n <= 2, `the same two category lists were worked out ${n} times`);
  assert.ok(yields >= 4, `${yields} pauses for 64 channels`);
  assert.strictEqual(idx.games.length, 16);
  assert.strictEqual(idx.games[0].ks.length, 40);
});

test('what a provider said about a film’s copy is read from disk once, until it’s asked again or the list changes', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'xt'));
  const L = Object.create(Lists.prototype);
  L.dir = dir; L.get = (id) => ({ id, type: 'xtream' });
  const CF = require('../lib/copyfit');
  const file = (i) => path.join(dir, 'xt', `a-v${i}.json`);
  for (let i = 0; i < 20; i++) fs.writeFileSync(file(i), JSON.stringify({ info: { name: 'F', duration: '01:30:10', cast: 'A B', tmdb_id: i } }));
  const read = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (f, ...a) => { if (String(f).startsWith(dir)) reads++; return read(f, ...a); };
  try {
    L._vodMemo = new Map(); // (as after a pass over more copies than it keeps)
    const pass = () => Array.from({ length: 25 }, (_, i) => L.xtVodFacts('a', String(i), CF.factsOf));
    const one = pass();
    assert.strictEqual(one[3].len, 5410);
    assert.strictEqual(one[22], null);
    reads = 0; L._vodMemo.clear();
    assert.deepStrictEqual(pass(), one);
    assert.strictEqual(reads, 0, 'the second look reads nothing, also for the copies not asked about yet');
    // Asked about now: known from then on.
    L._xtCached = async () => ({ info: { duration: '02:00:05' } });
    await L.xtVod('a', '22');
    assert.strictEqual(L.xtVodFacts('a', '22', CF.factsOf).len, 7205);
    // Another account: nothing of the old one's.
    L._dropXt('a'); L._vodForget('a');
    for (let i = 0; i < 50 && fs.readdirSync(path.join(dir, 'xt')).length; i++) await wait(10);
    await wait(10);
    L._vodMemo.clear();
    assert.strictEqual(L.xtVodFacts('a', '3', CF.factsOf), null);
  } finally { fs.readFileSync = read; }
});

test('titles that are one TMDB entry are looked for in slices, with the same answer', async () => {
  const items = Array.from({ length: 6000 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + (i % 5900), y: 2000, lg: ['en'], alts: [] }));
  const c = Object.create(Catalog.prototype);
  Object.assign(c, { items, getSettings: () => ({}), keepLangs: () => null });
  c.tmdbOf = (k, it) => { const e = process.hrtime.bigint() + 20000n; while (process.hrtime.bigint() < e); return { id: it.n }; };
  let turns = 0, on = true;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  let got;
  try { got = await c.pendingSameTmdbAsync(); } finally { on = false; }
  assert.strictEqual(got.length, 100);
  assert.ok(turns >= 2, 'the server got a turn meanwhile');
  assert.deepStrictEqual(got, c.pendingSameTmdb());
  assert.doesNotMatch(SERVER, /catalog\.pendingSameTmdb\(\)/, 'the server never does it in one go');
});

function enrichRig(found) {
  let versions = 0;
  const items = [{ k: 'a', t: 'movie', n: 'Not on TMDB', lg: [] }, { k: 'b', t: 'movie', n: 'Neither', lg: [] }];
  const sent = [], checks = [];
  const deps = {
    enrichJob: null, enrichCounts: null, lastEnrich: null, Titles, log() {}, applyMeta() {}, userdata: { of: () => ({ data: { history: [], list: [] } }) },
    settings: () => ({}), accounts: { profiles: [{ id: 'p' }] }, hub: { toAll: (...a) => sent.push(a) }, fixSoon: new Set(), scheduleTmdbFix: (ms, only) => checks.push([[...deps.fixSoon], only]), tmdbRebuild: () => false, sameTmdbPending: async () => false,
    catalog: { items, version: '1', filterFor: () => ({ test: () => true }), metaChanged() { versions++; this.version += 'm'; } },
    tmdb: {
      enabled: () => true, wantExtras: () => false, doubtful: () => false, meta: { data: { m: {} }, save() {} }, map: { data: { m: {} }, save() {} },
      async enrich(todo, o) { for (const it of todo) { const m = found.includes(it.k) ? { title: it.n } : null; if (m) o.onItem(it, m); o.onDone(it, m); } },
    },
  };
  const start = fromServer('startEnrich', deps);
  return { start, sent, checks, versions: () => versions };
}
test('titles TMDB has nothing for, looked up again after a build, don’t give every device a new catalogue', async () => {
  const a = enrichRig([]);
  a.start(true); await wait(5);
  assert.strictEqual(a.versions(), 0);
  assert.strictEqual(a.sent.length, 0);
  const b = enrichRig(['b']);
  b.start(true); await wait(5);
  assert.strictEqual(b.versions(), 1);
  assert.strictEqual(b.sent.length, 1);
  assert.deepStrictEqual(b.checks, [[['b'], true]], 'and only that one’s match is checked, not every title’s');
});

test('new-episode alerts: a slow provider’s episodes aren’t new when they’re back; nothing about a series the profile may not see', async () => {
  const told = [];
  const S = { k: 's', t: 'show', n: 'Show', ad: 1, xt: { kind: 'series' } }, H = { k: 'h', t: 'show', n: 'Horror', c: 'R', ad: 1, xt: { kind: 'series' } };
  const eps = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ k: 'e' + (from + i), e: from + i, s: 1 }));
  let now = eps(1, 20);
  const seen = { data: { m: {} }, save() {} };
  const catalog = { get: (k) => ({ s: S, h: H })[k], shows: new Map(), filterFor: (p) => ({ test: (it) => p.id === 'grown' || it !== H }), episodes: async () => now };
  const followers = fromServer('seriesFollowers', {
    followsOf: () => [], catalog, overrides: {}, accounts: { profiles: [{ id: 'grown' }, { id: 'child' }] },
    userdata: { prefs: () => ({}), of: () => ({ data: { list: ['s', 'h'], history: [], progress: {} } }) },
  });
  const look = new NewEpisodes({ store: seen, catalog: () => catalog, followers, has: () => false, log() {}, tell: (pid, show, l) => told.push([pid, show.k, l.map((e) => e.k)]) });
  look.pause = 0;
  const check = () => look.check();
  await check();
  assert.strictEqual(told.length, 0);
  S.ad = H.ad = 2; now = eps(1, 12); // (the provider with the later ones didn't answer in time)
  await check();
  S.ad = H.ad = 3; now = eps(1, 21);
  await check();
  assert.deepStrictEqual(told.filter((x) => x[1] === 's'), [['grown', 's', ['e21']], ['child', 's', ['e21']]]);
  assert.deepStrictEqual(told.filter((x) => x[1] === 'h').map((x) => x[0]), ['grown']);
});

test('an event’s time with no zone is in the server’s time zone as set in Admin, not the one it started with', () => {
  const was = process.env.TZ;
  try {
    const now = Date.parse('2026-12-21T12:00:00Z');
    process.env.TZ = 'UTC';
    assert.strictEqual(parseEventName('PPV 03 | UFC 310: Pantoja vs Asakura 22 Dec 20:00', { now }).start, Date.parse('2026-12-22T20:00:00Z'));
    process.env.TZ = 'America/Chicago';
    assert.strictEqual(parseEventName('PPV 03 | UFC 310: Pantoja vs Asakura 22 Dec 20:00', { now }).start, Date.parse('2026-12-23T02:00:00Z'));
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('an event that ended early is over once, not a quarter of an hour later each time it’s looked at', () => {
  const g = new EventGuide();
  const t = Date.parse('2026-12-22T20:00:00Z'), min = 60e3;
  const on = [{ k: 'a', n: 'PPV 03 | Pantoja vs Asakura 2026-12-22 20:00', tz: 'UTC' }], off = [{ k: 'a', n: 'PPV 03 | NO EVENT', tz: 'UTC' }];
  g.update(on, t - 60 * min);
  assert.strictEqual(g.update(off, t + 60 * min), true);
  assert.strictEqual(g.map.get('ev:a')[0].e, t + 60 * min);
  assert.strictEqual(g.update(off, t + 75 * min), false, 'nothing changed');
  assert.strictEqual(g.map.get('ev:a')[0].e, t + 60 * min);
  g.update(on, t + 90 * min);
  assert.strictEqual(g.map.get('ev:a')[0].e, t + 180 * min, '(back on: until its usual end)');
});

test('a file that keeps changing is still written now and then', async () => {
  const f = path.join(tmp(), 'x.json');
  const j = new JsonFile(f, { n: 0 }, { delay: 60, longest: 150 });
  const end = Date.now() + 400;
  let there = false;
  while (Date.now() < end) { j.data.n++; j.save(); await wait(10); if (fs.existsSync(f)) there = true; }
  assert.ok(there, 'written while it was still being changed');
  await wait(100);
  assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).n, j.data.n);
});

test('a guide that names a channel but has nothing on it doesn’t keep another guide’s listings off it', () => {
  const e = new Epg(tmp());
  const p = [{ s: 1e12, e: 1e12 + 36e5, t: 'News' }];
  e.setSource('one', { channels: { 'BBC1.uk': { names: ['BBC One'] }, 'ITV.uk': { names: ['ITV'] } }, programmes: { 'ITV.uk': p } });
  e.setSource('two', { channels: { bbcone: { names: ['BBC One HD'] }, itv1: { names: ['ITV'] } }, programmes: { bbcone: p, itv1: p } });
  e.setOrder(['one', 'two']);
  assert.strictEqual(e.resolve({ tvgId: 'BBC1.uk', name: 'BBC One' }), 'bbcone');
  assert.strictEqual(e.resolve({ name: 'BBC ONE FHD' }), 'bbcone');
  assert.strictEqual(e.resolve({ tvgId: 'ITV.uk', name: 'ITV' }), 'ITV.uk', 'its own guide’s when that has listings');
  assert.strictEqual(e.resolve({ name: 'ITV' }), 'ITV.uk', 'the first guide’s first');
  assert.strictEqual(e.resolve({ tvgId: 'BBC1.uk', name: 'Something else' }), 'BBC1.uk', 'still known by its id');
  assert.strictEqual(e.resolve({ tvgId: 'BBC1.uk', epgOverride: 'picked' }), 'picked');
  e.setSource('three', { channels: { 'ABC.us': { names: ['ABC'] }, 'ABC.au': { names: ['ABC'] } }, programmes: { 'ABC.au': p } });
  assert.strictEqual(e.resolve({ tvgId: 'ABC.us', name: 'ABC' }), 'ABC.us', 'not another country’s channel of that name');
});

test('a list’s row and the wishlist find the copy of a film in the profile’s own language, not only the first', () => {
  const { HomeLists } = require('../lib/homelists');
  const items = [{ k: 'en', t: 'movie', n: 'The Nightmare Before Christmas', y: 1993, tmdb: '9479', lg: ['en'] }, { k: 'fr', t: 'movie', n: 'L’Étrange Noël de monsieur Jack', y: 1993, tmdb: '9479', lg: ['fr'] }];
  const hl = new HomeLists({ dataDir: tmp(), catalog: () => ({ version: '1', items, get: (k) => items.find((x) => x.k === k), findTitle: () => [] }), tmdb: null });
  const e = { t: 'movie', n: 'The Nightmare Before Christmas', y: 1993, tmdb: '9479' };
  hl.store.data.sources.src = { id: 'src', kind: 'tmdb-list', ref: '1', name: 'Christmas', at: Date.now() };
  hl.store.data.profiles.p = { rows: [{ id: 'r', src: 'src', name: 'Christmas' }] };
  hl.entries.set('src', [e, { t: 'movie', n: 'Not here', tmdb: '1' }]);
  const only = (lg) => (k) => items.find((x) => x.k === k).lg[0] === lg;
  assert.deepStrictEqual(hl.rowsView({ id: 'p' }, only('fr'))[0].keys, ['fr']);
  assert.deepStrictEqual(hl.rowsView({ id: 'p' }, only('en'))[0].keys, ['en']);
  assert.strictEqual(hl.fullView({ id: 'p' }, 'r', only('fr')).items[0].k, 'fr');
  assert.strictEqual(hl.matchEntry(e, null, only('fr')), 'fr');
  assert.strictEqual(hl.matchEntry(e, null, only('de')), null);
  assert.strictEqual(hl.matchEntry(e), 'en');
});

test('a followed team’s game moved by the guide takes its automatic reminder along; one that was removed stays removed', async () => {
  const { UserData } = require('../lib/userdata');
  const D = tmp(), ud = new UserData(path.join(D, 'users'));
  const base = Math.ceil(Date.now() / 36e5) * 36e5 + 5 * 36e5;
  const items = [{ k: 'a', t: 'live', n: 'Sport 1', epg: 'g' }, { k: 'b', t: 'live', n: 'Sport 2', epg: 'h' }];
  let where = 'g', s = base;
  const epg = { idx: {}, virtual: new Map(), setVirtual() {}, onChange() {}, range: (id) => (id === where ? [{ s, e: s + 72e5, t: 'Arsenal v Chelsea', c: ['Football'] }] : []) };
  const cat = { version: '1.a', items, get: (k) => items.find((x) => x.k === k), filterFor: () => ({ test: () => true }) };
  let put;
  const p8 = require('../lib/routes-p8')({ route: (m, p, f) => { if (m === 'PUT' && p === '/api/follow') put = f; }, requireProfile: () => ({ id: 'p' }), requireAdmin() {}, readJSON: async (b) => b, HttpError: Error, D, catalog: () => cat, epg,
    lists: { all: () => [] }, userdata: ud, accounts: { profiles: [{ id: 'p' }] }, hub: { toProfile() {}, toAll() {} }, overrides: {}, chanShift: () => 0 });
  await put({ teams: ['Arsenal'] });
  const auto = () => ud.of('p').data.reminders.filter((r) => r.a).map((r) => [r.k, r.s]);
  await p8.rebuildIndex(true);
  assert.deepStrictEqual(auto(), [['a', base]]);
  s = base + 15 * 60e3;
  await p8.rebuildIndex(true);
  assert.deepStrictEqual(auto(), [['a', s]], 'a quarter of an hour later');
  where = 'h';
  await p8.rebuildIndex(true);
  assert.deepStrictEqual(auto(), [['b', s]], 'on another channel');
  ud.reminder('p', { remove: { k: 'b', s } });
  s = base + 20 * 60e3;
  await p8.rebuildIndex(true);
  assert.deepStrictEqual(auto(), []);
  // A restart: the first index is made before the saved guides are read, and has no games in it.
  epg.loaded = false; where = '';
  await p8.rebuildIndex(true);
  epg.loaded = true; where = 'h';
  await p8.rebuildIndex(true);
  assert.deepStrictEqual(auto(), [], 'one removed by hand doesn’t come back after a restart');
});

test('the nightly rebuild of My channels has the catalogue made again only when a channel came out different', async () => {
  const { MyChannels } = require('../lib/mychannels');
  const items = [1, 2, 3].map((n) => ({ k: 'm' + n, t: 'movie', n: 'Film ' + n, g: 'Action', d: 6000 }));
  let changes = 0;
  const lists = { extras: [], guideProviders: {}, parsed: new Map(), _syncGuides() {}, onChange: () => changes++, guides: () => [] };
  const make = () => new MyChannels({ dir: tmp(), lists, catalog: { items, get: (k) => items.find((x) => x.k === k), visible: () => true }, getSettings: () => ({}) });
  await make().rebuildAll();
  assert.strictEqual(changes, 0, 'no channels: nothing to do');
  const m = make();
  await m.create({ name: 'Action', source: { type: 'category', value: 'Action' } });
  changes = 0;
  const at = m.all()[0].builtAt;
  await wait(3);
  await m.rebuildAll();
  assert.deepStrictEqual([changes, m.all()[0].builtAt], [0, at]);
  items.push({ k: 'm4', t: 'movie', n: 'Film 4', g: 'Action', d: 6000 });
  await m.rebuildAll();
  assert.strictEqual(changes, 1);
  const at2 = m.all()[0].builtAt;
  assert.notStrictEqual(at2, at);
  await wait(3);
  await m.update(m.all()[0].id, { name: 'More action' });
  assert.notStrictEqual(m.all()[0].builtAt, at2, 'its picture says the new name');
});

test('after a build that renames titles, the episodes’ details aren’t all read in one go', async () => {
  const { Tmdb } = require('../lib/tmdb');
  const dir = tmp();
  const a = new Tmdb({ dataDir: dir, getKey: () => '', base: '' });
  for (let i = 0; i < 200; i++) a.eps.data.m['old' + i] = { id: i, at: 1, s: {} };
  a.eps.flushNow();
  const b = new Tmdb({ dataDir: dir, getKey: () => '', base: '' });
  b.map.data.m.old1 = { id: 1, type: 'tv' };
  const read = fs.readFileSync;
  let sync = 0;
  fs.readFileSync = (f, ...x) => { if (/meta-eps/.test(String(f))) sync++; return read(f, ...x); };
  try {
    assert.strictEqual(b.migrateKeys(new Map(Array.from({ length: 200 }, (_, i) => ['old' + i, 'new' + i])), new Set()), 1);
    assert.strictEqual(sync, 0, 'nothing read there and then');
    assert.strictEqual(b.map.data.m.new1.id, 1);
    for (let i = 0; i < 4000 && !(b.eps.allIn() && 'new7' in b.eps.data.m); i++) await wait(5); // (as long as a busy machine needs)
  } finally { fs.readFileSync = read; }
  assert.strictEqual(b.eps.data.m.new7.id, 7);
  assert.ok(!('old7' in b.eps.data.m));
  b.eps.flushNow();
});

test('a series put together with another copy keeps its bell (or stays muted), and its place in a channel of picked titles', () => {
  const { Wishlist } = require('../lib/wishlist');
  const { MyChannels } = require('../lib/mychannels');
  const wl = new Wishlist(tmp());
  wl.setFollow('p', 'B', true); wl.setFollow('p', 'A', true); wl.setFollow('p', 'C', false);
  wl.alert('p', { kind: 'episode', k: 'B', title: 'x', eps: ['e1'] });
  const map = new Map([['B', 'A'], ['C', 'D'], ['e1', 'e2']]);
  assert.ok(wl.migrateKeys('p', map) > 0);
  assert.deepStrictEqual(wl.follows('p'), ['A']);
  assert.ok(wl.muted('p', 'D'));
  assert.deepStrictEqual([wl.alerts('p')[0].k, wl.alerts('p')[0].eps], ['A', ['e2']]);
  assert.strictEqual(wl.migrateKeys('p', map), 0);
  assert.strictEqual(wl.migrateKeys('nobody', map), 0);
  const A = { k: 'A', t: 'show', n: 'Show' };
  const src = { type: 'titles', kind: 'any', keys: ['B', 'gone'] };
  const got = MyChannels.prototype._matches.call({ catalog: { renamed: map, get: (k) => (k === 'A' ? A : null) } }, { source: src });
  assert.deepStrictEqual(got, [A]);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'lib', 'routes-p10.js'), 'utf8'), /userdata\.migrateKeys = /);
});

test('the look through the films’ copies starts without holding the server up, in the same order', async () => {
  const film = (i, o) => ({ k: 'f' + i, t: 'movie', n: 'F' + i, pop: i, xt: 1, ...o });
  const films = Array.from({ length: 3000 }, (_, i) => film(i, i % 2 ? { alts: [{}] } : {}));
  const asked = [];
  let slow = 0;
  const spin = () => { slow++; const e = process.hrtime.bigint() + 20000n; while (process.hrtime.bigint() < e); };
  const start = fromServer('startSurvey', {
    surveyJob: null, lastSurvey: null, log() {}, tmdbRebuild() {}, scheduleTmdbFix() {}, fixSoon: new Set(), settings: () => ({}), CopyFit: {}, setTimeout: (f) => setImmediate(f),
    copyVodRef: (it, alt) => (alt === -1 ? { lid: 'l', id: it.k } : null), goodCopies: () => [-1], vodInfo: async (l, id) => { asked.push(id); },
    lists: { get: () => ({ server: 'http://p' }), xtVodFacts: () => null, xtVodCached: () => null },
    // (Film 10 may be film 11's copy under another name: matched to the same entry, not surely.)
    catalog: { items: films, tmdbOf: (k) => { spin(); return k === 'f10' ? null : { id: k }; }, tmdbAny: (k) => ({ id: k === 'f10' ? 'f11' : k }) },
  });
  const t = Date.now();
  start(true);
  assert.ok(slow < 1500, `${slow} films looked at before it let go (${Date.now() - t} ms)`);
  for (let i = 0; i < 200 && asked.length < 4; i++) await wait(5);
  assert.deepStrictEqual(asked.slice(0, 4), ['f10', 'f2999', 'f2997', 'f2995']);
});

test('subtitles are lined up with the sound of the copy being watched, and each copy keeps its own timing', async () => {
  const D = tmp(), routes = {}, read = [], usedOf = [];
  const it = { k: 'm', t: 'movie', n: 'Film', u: 'http://a/1', src: 'A', alts: [{ u: 'http://b/1', l: 'B' }] };
  const told = [];
  const deps = {
    route: (m, p, f) => { routes[m + ' ' + p] = f; }, requireProfile: () => ({ id: 'p' }), requireAdmin() {}, readJSON: async (b) => b, readBody: async () => {}, D, catalog: () => ({ get: () => it }), lists: { all: () => [] }, accounts: { profiles: [], profile: () => null }, userdata: {},
    hub: { conns: new Set(), conn: () => null, toProfile: (pid, ev, d) => told.push(d) }, tmdb: null, fetch: async () => { throw new Error('no'); }, listUsage: () => new Map(), accountAlerts: () => [], COMMANDS: [], clientIp: () => '', defaultLangs: () => ['en'], item: () => it,
    srcList: (x, alt) => { usedOf.push(alt); return alt >= 0 ? x.alts[alt].l : x.src; }, connLimit: () => 5, inputOf: (x, alt) => { read.push(alt); return { input: alt >= 0 ? x.alts[alt].u : x.u, headers: {} }; },
    media: { available: true, ffmpegBin: path.join(D, 'no-ffmpeg'), _netArgs: () => [] },
  };
  const p5 = require('../lib/routes-p5')(deps);
  const tok = 'abcdef0123';
  fs.mkdirSync(path.dirname(p5.subs.file(tok)), { recursive: true });
  fs.writeFileSync(p5.subs.file(tok), 'WEBVTT\n\n' + Array.from({ length: 20 }, (_, i) => `00:01:${String(i * 2 + 10)}.000 --> 00:01:${String(i * 2 + 11)}.000\nLine ${i}\n`).join('\n'));
  const call = async (m, p, body, q = '') => { let sent; const r = await routes[m + ' ' + p](body, { writeHead() {}, end: (b) => { sent = String(b); } }, { id: tok }, new URLSearchParams(q), {}); return sent !== undefined ? sent : r; };
  await call('POST', '/api/opensubs/check', { k: 'm', id: tok, dur: 600, alt: 0 });
  for (let i = 0; i < 100 && !told.length; i++) await wait(5);
  assert.deepStrictEqual([read, [...new Set(usedOf)]], [[0], [0]], 'the copy that’s playing, and its provider’s connections');
  read.length = 0; told.length = 0;
  await call('POST', '/api/opensubs/check', { k: 'm', id: tok, dur: 600 });
  for (let i = 0; i < 100 && !told.length; i++) await wait(5);
  assert.deepStrictEqual(read, [-1], 'the main one when that is (or a page from before says nothing)');
  // What was found for one copy isn't used for another.
  await wait(400);
  const f = path.join(D, 'sub-sync.json'), saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  const [main, other] = Object.keys(saved.t.m.tried).sort((a, b) => a.length - b.length);
  assert.strictEqual(main, tok);
  saved.t.m.sync[other] = { a: 1, b: -6, at: 1000 };
  fs.writeFileSync(f, JSON.stringify(saved));
  const again = require('../lib/routes-p5')(deps);
  assert.ok(again.subs.has(tok));
  assert.match(await call('GET', '/api/opensubs/file/:id', {}, `k=m&c=${other.split('.')[1]}`), /00:01:04\.000 --> 00:01:05\.000\nLine 0/);
  assert.match(await call('GET', '/api/opensubs/file/:id', {}, 'k=m'), /00:01:10\.000 --> 00:01:11\.000\nLine 0/);
});

test('subtitle files from before UTF-8 are read as their language was written, not all as Western European', async () => {
  const { Subtitles, decodeText } = require('../lib/subtitles');
  const { pickFromDownload } = require('../lib/subsources');
  const enc = (coding, text) => { // (Node only decodes these: the table turned round)
    const t = new Map(); for (let b = 0; b < 256; b++) t.set(new TextDecoder(coding).decode(Buffer.from([b])), b);
    return Buffer.from([...text].map((c) => t.get(c)));
  };
  const srt = (t) => `1\r\n00:00:01,000 --> 00:00:02,000\r\n${t}\r\n`;
  const ru = 'Привет, как дела сегодня? Мы вас очень долго ждали.', pl = 'Źródło, żółć i gęś', sr = 'Šta radiš? Ništa, čekam te.';
  assert.strictEqual(decodeText(enc('windows-1251', srt(ru)), 'ru'), srt(ru));
  assert.strictEqual(decodeText(enc('windows-1250', srt(pl)), 'pl'), srt(pl));
  assert.strictEqual(decodeText(enc('windows-1253', srt('Γειά σου, τι κάνεις')), 'el'), srt('Γειά σου, τι κάνεις'));
  assert.strictEqual(decodeText(enc('windows-1250', srt(sr)), 'sr'), srt(sr), 'Serbian in Latin letters');
  assert.strictEqual(decodeText(enc('windows-1252', srt('It’s a café')), 'ru'), srt('It’s a café'), 'an English file under the wrong language');
  assert.strictEqual(decodeText(Buffer.from(srt(ru)), 'ru'), srt(ru), 'UTF-8 as it is');
  assert.strictEqual(decodeText(enc('windows-1252', 'Café')), 'Café');
  assert.strictEqual(decodeText(Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0xb5, 0xc4]), 'zh'), '你好的');
  // Through a source: the language is the one it was listed under.
  const s = new Subtitles({ dataDir: tmp(), getConf: () => ({}), fetch: async () => { throw new Error('no'); } });
  s.searches.set('q', { at: Date.now(), list: [{ id: 'sd:0:0:/subtitle/1.zip', lang: 'ru' }] });
  s.sources.subdl.download = async (id, o) => pickFromDownload(enc('windows-1251', srt(ru)), { decode: o.decode });
  const tok = await s.get('sd:0:0:/subtitle/1.zip', {});
  assert.ok(fs.readFileSync(s.file(tok), 'utf8').includes(ru));
  const ass = '[Script Info]\n[Events]\nFormat: Layer, Start, End, Text\nDialogue: 0,0:00:01.00,0:00:03.00,' + ru + '\n';
  assert.ok(pickFromDownload(enc('windows-1251', ass), { decode: (b) => decodeText(b, 'ru') }).toString().includes(ru), 'a styled file too');
});

test('what’s on now, for thousands of channels, is put together without holding the server up — the same answer', async () => {
  const src = /route\('GET', '\/api\/epg\/now', (async \(req, res, p, q, ctx\) => \{[\s\S]*?\n\})\);\n/.exec(SERVER)[1];
  const now = Date.now(), list = (i) => Array.from({ length: 6 }, (_, n) => ({ s: now + (n - 3) * 36e5 + 6e4, e: now + (n - 2) * 36e5 + 6e4, t: `T${i} “${n}”`, d: 'words ' + n }));
  const chans = Array.from({ length: 6000 }, (_, i) => ({ k: 'c' + i, epg: 'g' + i, sh: i % 5 ? 0 : 1 }));
  const zlib = require('zlib');
  let got = [], turns = 0, during = 0, on = true;
  const deps = { requireProfile: () => ({}), tvFilms: () => null, catalog: { version: '1', filterFor: () => ({ sig: '' }) }, Catalog, nowCache: new Map(), nowMaking: new Map(), epgVisible: () => chans, chanShift: (it) => it.sh * 36e5, zlib,
    epg: { range: (id) => { const e = process.hrtime.bigint() + 10000n; while (process.hrtime.bigint() < e); during = turns; return id === 'g7' ? [] : list(id); } }, progOut: (x) => ({ ...x }), sendGz: (req, res, raw, gz) => { got = [typeof raw === 'function' ? raw() : raw || got[0], gz || got[1]]; } };
  const h = new Function(...Object.keys(deps), `return ${src}`)(...Object.values(deps));
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  try { const q = new URLSearchParams(), both = [h({ headers: {} }, {}, {}, q, {}), h({ headers: { 'accept-encoding': 'gzip' } }, {}, {}, q, {})]; await Promise.all(both); } finally { on = false; }
  const o = JSON.parse(got[0]);
  assert.strictEqual(Object.keys(o.p).length, 5999);
  assert.ok(Math.abs(o.at - now) < 1000);
  assert.strictEqual(o.p.c8[0].t, 'Tg8 “0”');
  assert.deepStrictEqual(o.p.c8.map((x) => !!x.d), [false, false, true, true, true, true], 'descriptions for what’s on and coming up');
  assert.deepStrictEqual(zlib.gunzipSync(got[1]), got[0]);
  assert.ok(during >= 1, 'everything else got a turn before the last channel');
});

test('recommendations don’t wait for TMDB title by title once it isn’t answering, and are made again soon', async () => {
  const { Recs } = require('../lib/recs');
  const { Tmdb } = require('../lib/tmdb');
  const items = Array.from({ length: 40 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, gn: ['Drama'], lg: ['en'], y: 2000 }));
  const asked = [];
  const tmdb = { trouble: 0, enabled: () => true, related: async (it, o) => { asked.push(!!(o && o.saved)); if (!(o && o.saved)) tmdb.trouble++; return []; } };
  const cat = { version: '1.a', items, get: (k) => items.find((x) => x.k === k), findTitle: () => [], filterFor: () => ({ sig: '', test: () => true }) };
  const r = new Recs({ dir: tmp(), catalog: cat, tmdb, accounts: { profiles: [{ id: 'p' }], profile: () => ({ id: 'p' }) }, userdata: { of: () => ({ data: { history: items.slice(0, 12).map((x) => ({ k: x.k, at: Date.now(), s: 3600 })), progress: {}, ratings: {}, list: [], hidden: [] } }) } });
  const out = await r.compute('p');
  assert.deepStrictEqual(asked, [false, false, ...Array(10).fill(true)]);
  assert.ok(out.top.length > 0);
  assert.ok(Date.now() - out.at > 5 * 36e5, 'not kept for six hours');
  // From what's kept: no request.
  const t = new Tmdb({ dataDir: tmp(), getKey: () => 'k', base: 'http://127.0.0.1:1' });
  t.map.data.m.a = { id: 5, type: 'movie' };
  fs.writeFileSync(t.cacheFile('/movie/5/similar'), JSON.stringify({ results: [{ id: 6, title: 'Six', release_date: '2001-01-01' }] }));
  assert.deepStrictEqual((await t.related({ k: 'a', t: 'movie', n: 'A' }, { saved: true })).map((x) => x.id), [6]);
  assert.deepStrictEqual(await t.related({ k: 'z', t: 'movie', n: 'Z' }, { saved: true }), []);
  assert.strictEqual(t.trouble, 0);
});

const handler = (m, p) => new RegExp(`route\\('${m}', '${p}', (async \\(req, res, p, q, ctx\\) => \\{[\\s\\S]*?\\n\\})\\);\\n`).exec(SERVER)[1];
test('watching one title doesn’t have the recommendations worked out again every minute, only once it’s over', async () => {
  const { UserData } = require('../lib/userdata');
  const ud = new UserData(tmp()), touched = [];
  const deps = { requireProfile: () => ({ id: 'p' }), readObj: async (b) => b, userdata: ud, recs: { touch: (pid, ms) => touched.push(ms) }, changed() {}, hub: { toProfile() {} } };
  const h = new Function(...Object.keys(deps), `return ${handler('POST', '/api/played')}`)(...Object.values(deps));
  for (const k of ['a', 'a', 'a', 'b']) await h({ k, s: 60, t: 'movie' }, {}, {}, null, {});
  assert.deepStrictEqual(touched, [20e3, 90e3, 90e3, 20e3], '(reports come once a minute)');
});

test('something for several of you: only what everyone picked may watch', async () => {
  const items = [{ k: 'r', t: 'movie', lvl: 3 }, { k: 'g', t: 'movie', lvl: 0 }, { k: 'fr', t: 'movie', lvl: 0, lg: 'fr' }];
  const profs = { dad: { id: 'dad' }, kid: { id: 'kid', kids: true, langs: ['fr'] } };
  const deps = { requireProfile: () => profs.dad, accounts: { profile: (id) => profs[id] }, HttpError: Error,
    catalog: { get: (k) => items.find((x) => x.k === k), filterFor: (p) => ({ test: (it) => (!p.kids || it.lvl < 2) && !((p.langs || []).length && it.lg !== 'fr') }) },
    // (3.2.0: lib/recs.js group() weighs every title for each of them; which of them may be offered is the route's to say.)
    recs: { group: async (ids, may) => (assert.deepStrictEqual(ids, ['dad', 'kid']), { keys: items.filter(may).map((x) => x.k), common: 0 }) } };
  const h = new Function(...Object.keys(deps), `return ${handler('GET', '/api/recs/group')}`)(...Object.values(deps));
  assert.deepStrictEqual((await h({}, {}, {}, new URLSearchParams('ids=kid'), {})).keys.sort(), ['fr', 'g']);
});

test('“More like this” lets other requests through while it compares every film', async () => {
  const { Alike } = require('../lib/alike');
  const { Recs } = require('../lib/recs');
  const items = Array.from({ length: 20000 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, y: 2000, gn: ['Drama'], plot: `A story of number ${i % 97} and number ${i % 89}, told by somebody who was there.` }));
  const by = new Map(items.map((x) => [x.k, x])), cat = { version: '1', items, get: (k) => by.get(k) || null };
  const a = new Alike({ catalog: () => cat, recs: new Recs({ dir: tmp(), catalog: cat }), tmdb: null });
  let turns = 0, on = true;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  let out;
  try { out = await a.of(['m0'], { n: 3 }); } finally { on = false; }
  assert.strictEqual(out.length, 3);
  assert.ok(!out.includes('m0'));
  assert.ok(turns >= 2, `${turns} turns`);
});

test('smarter categories: what a keyword means is worked out once, and a few titles at a time', () => {
  const Smart = require('../lib/smartcats');
  const items = Array.from({ length: 600 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, g: 'Films', gn: ['Drama'], y: 2000 }));
  const norm = String.prototype.normalize;
  let n = 0;
  const t = Smart.tagger({ smart: { on: true } }, { meta: () => ({ kw: ['heist', 'time travel', 'christmas'], wp: ['Netflix'], nw: [], co: ['A24'], ol: 'en' }) });
  String.prototype.normalize = function (...a) { if (/heist|a24|netflix/.test(this)) n++; return norm.apply(this, a); };
  const c = Object.create(Catalog.prototype);
  let yields = 0, r;
  try { const g = c._tagSteps(items, t); while (!(r = g.next()).done) yields++; } finally { String.prototype.normalize = norm; }
  assert.strictEqual(r.value, 600);
  assert.deepStrictEqual(items[7].sc, items[8].sc);
  for (const id of ['h:christmas', 't:heist', 't:timetravel', 'st:a24', 'n:netflix', 'g:drama']) assert.ok(items[7].sc.includes(id), id);
  assert.ok(n <= 4, `${n} times`);
  assert.ok(yields >= 4);
});

test('the index for searching people and keywords makes each name plain once, a few titles at a time', async () => {
  const src = SERVER.slice(SERVER.indexOf('const TRANSLIT = {'), SERVER.indexOf('/** Every word typed starts a word of the name'));
  const items = Array.from({ length: 1500 }, (_, i) => ({ k: 'm' + i, t: 'movie', n: 'Film ' + i, cast: 'Zoë Kravitz, Tom Hanks', dir: 'Søren Olsen' }));
  const tmdb = { meta: { data: { m: Object.fromEntries(items.map((x) => [x.k, { title: 'Le ' + x.n, cast: 'Tom Hanks', dir: '', kw: ['Time travel'] }])) } } };
  const index = new Function('Catalog', 'catalog', 'tmdb', `let peopleIdx = null, peopleBuilding = null; const detailsIn = Promise.resolve();${src};return peopleIndex;`)({ ...Catalog, runSliced: (g) => { let n = 0, r; while (!(r = g.next()).done) n++; r.value.yields = n; return Promise.resolve(r.value); } }, { version: '1', items }, tmdb);
  const norm = String.prototype.normalize;
  let n = 0;
  String.prototype.normalize = function (...a) { if (/hanks|time travel/.test(this)) n++; return norm.apply(this, a); };
  let x;
  try { x = await index(); } finally { String.prototype.normalize = norm; }
  assert.ok(n <= 4, `${n} times`);
  assert.ok(x.yields >= 5, `${x.yields} pauses`);
  assert.strictEqual(x.people.get('zoe kravitz').cast.length, 1500);
  assert.strictEqual(x.people.get('soren olsen').dir.length, 1500);
  assert.strictEqual(x.people.size, 3);
  assert.strictEqual(x.kw.get('time travel').length, 1500);
  assert.ok(x.aka.get('le film 7').includes('m7'));
});

test('lining subtitles up with the sound lets other requests through between its steps', async () => {
  const C = require('../lib/subcheck'), F = require('./subfit-fixture');
  const film = F.film(55, 600);
  const cues = film.cues.map((c) => ({ s: c.s + 3, e: c.e + 3, text: c.text }));
  let turns = 0, on = true;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  let r;
  try { r = await C.syncByEar({ read: async (a, s) => film.pcm.slice(Math.round(a * C.RATE), Math.round((a + s) * C.RATE)), cues, dur: 600 }); } finally { on = false; }
  assert.strictEqual(r.state, 'ok');
  assert.ok(Math.abs(r.b + 3) < 0.5, String(r.b));
  assert.ok(turns >= 8, `${turns} turns`);
});

test('searching the guide finds what’s on nearest to now on every channel, not two weeks of the first few', async () => {
  const src = /route\('GET', '\/api\/epg\/search', ((?:async )?\(req, res, p, q, ctx\) => \{[\s\S]*?\n\})\);\n/.exec(SERVER)[1];
  const now = Date.now();
  const chans = Array.from({ length: 200 }, (_, i) => ({ k: 'c' + i, epg: 'g' + i, sh: i === 5 ? 36e5 : 0 }));
  const deps = { turns: require('../lib/turns'), requireProfile: () => ({}), chanKnown: () => 0, epgVisible: () => chans, chanShift: (it) => it.sh, translit: (s) => s, progOut: (x) => ({ ...x }), titleFinder: require('../lib/epg').titleFinder, userdata: { of: () => ({ data: {} }) },
    epg: { range: (id) => Array.from({ length: 100 }, (_, n) => ({ s: now + (n - 50) * 6 * 36e5, e: now + (n - 49) * 6 * 36e5, t: 'Evening news' })) } };
  const h = new Function(...Object.keys(deps), `return ${src}`)(...Object.values(deps));
  const r = await h({}, {}, {}, new URLSearchParams('q=news'), {});
  assert.strictEqual(r.length, 150);
  assert.strictEqual(new Set(r.map((x) => x.k)).size, 150, 'one each of a hundred and fifty channels');
  assert.ok(r.every((x) => Math.abs(x.s - now) < 36e5 + 1000 || (x.s <= now && x.e > now)));
  assert.deepStrictEqual(Object.keys(r[0]), ['k', 's', 'e', 't']);
  assert.deepStrictEqual(await h({}, {}, {}, new URLSearchParams('q=xyz'), {}), []);
});

test('“On later” is made a little at a time, once for several devices asking at the same moment', async () => {
  const now = Date.now(), routes = {};
  const items = Array.from({ length: 300 }, (_, i) => ({ k: 'c' + i, t: 'live', n: 'Ch ' + i, g: 'US', epg: 'g' + i }));
  let looked = 0;
  const spin = () => { const e = process.hrtime.bigint() + 300000n; while (process.hrtime.bigint() < e); };
  const cat = { version: '1', items, filterFor: () => ({ sig: '', test: () => true }), get: (k) => items.find((x) => x.k === k) };
  const asked = [];
  require('../lib/routes-p3')({ route: (m, p, f) => { routes[m + ' ' + p] = f; }, requireProfile: () => ({ id: 'p' }), requireAdmin() {}, readJSON() {}, HttpError: Error, serveFile() {}, catalog: () => cat, lists: {}, hub: { toAll() {} }, settings: () => ({}), progOut: (x) => x, scheduleRebuild() {}, nowCache: new Map(),
    chanShift: () => 2 * 36e5, overrides: { hasLocks: false, allowed: () => true, isLocked: () => true, unlockedUntil: () => 0 }, epg: { range: (id, from) => { looked++; asked.push(from); spin(); return [{ s: now, e: now + 36e5, t: 'Film ' + id, c: ['Movie'] }]; } } });
  let turns = 0, on = true;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  let a, b;
  const ask = () => routes['GET /api/onlater']({}, {}, {}, new URLSearchParams(), {});
  try { [a, b] = await Promise.all([ask(), ask()]); } finally { on = false; }
  assert.strictEqual(a.items.length, 300);
  assert.strictEqual(a, b);
  assert.strictEqual(looked, 300);
  assert.ok(turns >= 2, `${turns} turns`);
  // Locked items, once unlocked: their listings around now on a channel whose guide is shifted, too.
  asked.length = 0;
  await routes['GET /api/parental/items']({}, {}, {}, new URLSearchParams('keys=c1'), { sess: { id: 's' }, profile: { id: 'p' } });
  assert.ok(Math.abs(asked[0] - (now - 5 * 36e5)) < 5000, 'three hours before now in the guide’s own times');
});

test('an event on past midnight stays on, whether its name gives a day or only the time', () => {
  const at = (n, now) => parseEventName('PPV 03 | Pantoja vs Asakura ' + n, { tz: 'America/New_York', now: Date.parse(now) }).start;
  for (const n of ['11:00 PM ET', 'Tonight 11:00 PM ET', '23:00']) {
    assert.strictEqual(at(n, '2026-12-22T05:30:00Z'), Date.parse('2026-12-22T04:00:00Z'), n + ' at half past midnight');
    assert.strictEqual(at(n, '2026-12-22T03:00:00Z'), Date.parse('2026-12-22T04:00:00Z'), n + ' an hour before');
    assert.strictEqual(at(n, '2026-12-22T12:00:00Z'), Date.parse('2026-12-23T04:00:00Z'), n + ' the next morning');
  }
  const g = new EventGuide(), ch = [{ k: 'a', n: 'PPV 03 | Pantoja vs Asakura 11:00 PM ET', tz: '' }];
  g.update(ch, Date.parse('2026-12-22T03:00:00Z'));
  assert.strictEqual(g.update(ch, Date.parse('2026-12-22T05:30:00Z')), false, 'not listed a second time');
  assert.strictEqual(g.map.get('ev:a').length, 1);
});

test('people’s pages fetched ahead: every page is read once to see how old it is, not again every twelve hours', async () => {
  const { People } = require('../lib/people');
  const d = tmp();
  fs.mkdirSync(path.join(d, 'people'));
  const w = (f, o) => fs.writeFileSync(path.join(d, 'people', f), JSON.stringify(o));
  const credits = ['m1:0:1:x', 'm2:0:1:y'];
  w('i-001.json', { 1: ['Ann', '', 'Acting', credits], 257: ['Bob', '', 'Acting', credits], 513: ['Cee', '', 'Acting', credits] });
  w('p-001.json', { 1: { at: Date.now(), sp: { id: 1 }, cr: [] }, 257: { at: Date.now() - 40 * 86400e3, sp: { id: 257 }, cr: [] }, 513: { at: 1, none: 1 } });
  const asked = [];
  const P = new People(d, { tmdb: { enabled: () => true, get: async (p) => { asked.push(p); return null; }, map: { data: { m: {} } } }, Tmdb: { job: (f) => f() }, items: () => [], on: () => true });
  const read = fs.promises.readFile;
  let pages = 0;
  fs.promises.readFile = (f, ...a) => { if (/[\\/]p-\d+\.json$/.test(String(f))) pages++; return read(f, ...a); };
  try {
    await P.ahead();
    assert.deepStrictEqual(asked, ['/person/257'], 'only the one that’s old');
    assert.strictEqual(P.status.lastAhead.had, 2);
    assert.ok(pages >= 256);
    pages = 0;
    await P.ahead();
  } finally { fs.promises.readFile = read; }
  assert.strictEqual(pages, 0);
  assert.strictEqual(asked.length, 1, 'and that one isn’t asked for again');
  assert.strictEqual(P.status.lastAhead.had, 3);
});

test('fetching a subtitle doesn’t read the size of every one kept while everybody waits', async () => {
  const { Subtitles } = require('../lib/subtitles');
  const s = new Subtitles({ dataDir: tmp(), getConf: () => ({}), fetch: async () => { throw new Error('no'); } });
  fs.mkdirSync(s.dir, { recursive: true });
  for (let i = 0; i < 3005; i++) { const f = path.join(s.dir, `${i}.vtt`); fs.writeFileSync(f, 'x'); if (i < 10) fs.utimesSync(f, 1000 + i, 1000 + i); }
  s.sources.subdl.download = async () => Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  const behind = [], soon = s.os.pruneSoon;
  if (soon) s.os.pruneSoon = () => { const p = soon.call(s.os); behind.push(p); return p; };
  const stat = fs.statSync;
  let n = 0;
  fs.statSync = (f, ...a) => { n++; return stat(f, ...a); };
  try { await s.get('sd:0:0:/subtitle/1.zip', { lang: 'en' }); await s.get('sd:0:0:/subtitle/2.zip', { lang: 'en' }); } finally { fs.statSync = stat; }
  assert.ok(n < 20, `${n} looked at`);
  const left = () => fs.readdirSync(s.dir).filter((x) => x.endsWith('.vtt'));
  await Promise.all(behind);
  assert.ok(left().length <= 3002, String(left().length)); // (3,000, and what was fetched while it looked)
  assert.ok(!left().includes('0.vtt') && left().includes('3004.vtt'), 'the oldest went');
});

test('the languages of titles looked up long ago: nothing left to fill in is found out a few thousand titles at a time', async () => {
  const { Tmdb } = require('../lib/tmdb');
  const t = new Tmdb({ dataDir: tmp(), getKey: () => '', base: '' });
  for (let i = 0; i < 9000; i++) t.meta.data.m['m' + i] = { tmdb: i, ol: 'en' };
  t.meta.data.m.old = { tmdb: 5, type: 'movie' };
  t.meta.data.m.none = { tmdb: 6, type: 'movie' };
  fs.writeFileSync(t.cacheFile('/movie/5', { append_to_response: 'credits,release_dates' }), JSON.stringify({ id: 5, original_language: 'ko', spoken_languages: [{ iso_639_1: 'ko' }] }));
  let turns = 0, on = true, atEnd = -1;
  const tick = () => { if (on) { turns++; setImmediate(tick); } };
  setImmediate(tick);
  try { assert.strictEqual(await t.backfillLanguages(), 1); atEnd = turns; } finally { on = false; }
  assert.ok(atEnd >= 4, `${atEnd} turns for others`);
  assert.strictEqual(t.meta.data.m.old.ol, 'ko');
  assert.strictEqual(t.meta.data.m.none.noOl, 1);
});

test('the look for new code every minute finds the same as at the start, without reading every file in one go', async () => {
  const deps = { crypto: require('crypto'), fs, path, cfg: { root: path.join(__dirname, '..') } };
  const now = fromServer('codeSignature', deps)(), stat = fs.statSync;
  let n = 0;
  fs.statSync = (...a) => { n++; return stat(...a); };
  try { assert.strictEqual(await fromServer('codeSignatureLater', deps)(), now); } finally { fs.statSync = stat; }
  assert.strictEqual(n, 0);
  assert.doesNotMatch(/let lookingAtCode[\s\S]*?\}, 60e3\)\.unref\(\);/.exec(SERVER)[0].replace(/codeSignatureLater/g, ''), /codeSignature\(/);
});

test('a kept subtitle file with the wrong letters in it is put right when it’s used again; a good one is left alone', async () => {
  const { Subtitles, mendText } = require('../lib/subtitles');
  const west = new TextDecoder('windows-1252');
  const enc = (coding, text) => { const t = new Map(); for (let b = 0; b < 256; b++) t.set(new TextDecoder(coding).decode(Uint8Array.of(b)), b); return Buffer.from([...text].map((c) => t.get(c))); };
  const good = { ru: ['windows-1251', 'Привет, как дела сегодня?'], el: ['windows-1253', 'Γειά σου, τι κάνεις'], pl: ['windows-1250', 'Źródło, żółć i gęś, łąka'], sr: ['windows-1250', 'Šta radiš? Ništa, čekam te već dugo, ćerko. Čujem, dođi kući'] };
  for (const [lang, [c, t]] of Object.entries(good)) {
    assert.strictEqual(mendText(west.decode(enc(c, t)), lang), t, lang);
    assert.strictEqual(mendText(t, lang), null, lang + ' already right');
  }
  assert.strictEqual(mendText('It’s a café — “naïve”, señor', 'ru'), null);
  assert.strictEqual(mendText('Señor Muñoz mówi: café', 'pl'), null);
  assert.strictEqual(mendText('Bonjour, ça va très bien à l’été', 'fr'), null);
  const s = new Subtitles({ dataDir: tmp(), getConf: () => ({}), fetch: async () => { throw new Error('no'); } });
  const id = 'sd:0:0:/subtitle/9.zip', f = s.file(s.token(id)), vtt = (t) => `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${t}\n`;
  fs.mkdirSync(s.dir, { recursive: true });
  fs.writeFileSync(f, vtt(west.decode(enc(...good.ru))));
  await s.get(id, { lang: 'ru' });
  assert.strictEqual(fs.readFileSync(f, 'utf8'), vtt(good.ru[1]));
});

test('channels whose listings are read back from disk after a build are told of, so they get their categories', async () => {
  const e = new Epg(tmp());
  const p = [{ s: 1e12, e: 1e12 + 36e5, t: 'News', c: ['News'] }];
  e.setSource('g', { channels: { a: { names: ['A'] }, b: { names: ['B'] } }, programmes: { a: p, b: p } });
  let told = 0;
  e.onRead = () => { told++; assert.strictEqual(e.range('b', 1e12, 1e12 + 1).length, 1); };
  await e.useOnly(['a']);
  assert.deepStrictEqual([told, e.range('b', 1e12, 1e12 + 1).length], [0, 0]);
  await e.useOnly(['a', 'b']);
  assert.strictEqual(told, 1);
  assert.match(SERVER, /epg\.onRead = \(\) => \{[^\n]*smartRetag\(/);
});

test('the marks of what was checked are written now and then, not whole for every title', () => {
  const { TmdbFixes } = require('../lib/tmdbfix'), { CopySplits } = require('../lib/copysplit');
  for (const x of [new TmdbFixes(tmp()), new CopySplits(tmp())]) assert.ok(x.store.delay >= 5000 && x.store.background);
});
