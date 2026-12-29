'use strict';
// 3.2.0: what's recommended: known and liked titles, to each one's own taste, varied, not what they've seen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { Recs, season } = require('../lib/recs');
const { Taste, family, words } = require('../lib/taste');
const { Alike } = require('../lib/alike');
const { UserData } = require('../lib/userdata');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const DAY = 86400e3;

// ---- a made-up catalogue: sixty films and thirty series of each kind, half of them known; names no two of which are alike
const SYL = 'bal cor dun fen gor hal jin kel lom mar nev orl pim quo rus sel tav ulm vek wex yor zan'.split(' ');
const name = (n) => { let s = ''; for (let i = 0; i < 4; i++) { s += SYL[n % SYL.length]; n = Math.floor(n / 3) + 7 * i + 1; } return s[0].toUpperCase() + s.slice(1); };
const STORY = {
  Horror: 'A family is haunted by a demon in an old house and a priest comes for the exorcism.', Comedy: 'Two friends share an apartment and nothing goes right at the office party.',
  Western: 'A gunslinger rides into a frontier town to help the rancher against an outlaw gang.', Romance: 'She falls in love with the groom a week before the wedding, and kisses him.',
  'Science Fiction': 'The crew of a spaceship finds an alien planet on the far side of the galaxy.', Documentary: 'Wildlife of the ocean and the forests, animals in their natural habitat.',
};
function library() {
  const items = []; let n = 0;
  const add = (o) => { const it = { k: 'k' + ++n, t: 'movie', lg: ['en'], g: 'Films', ad: 0, poster: 'p', ...o }; if (!it.n) it.n = name(n * 37 + 5); items.push(it); return it; };
  for (const gn of Object.keys(STORY)) {
    for (let i = 0; i < 90; i++) add({ t: i < 60 ? 'movie' : 'show', gn: i % 3 ? [gn] : [gn, 'Drama'], sc: ['g:x'], plot: STORY[gn], y: 1990 + (i % 30), vo: i % 2 ? 4 : 1500 + i * 50, r: i % 2 ? 10 : 7.2, cast: `Star ${gn} ${i % 5}, Other ${i % 11}`, dir: `Maker ${gn} ${i % 4}`, tmdb: String(1000 + n) });
  }
  return { items, add };
}
function world(lib, data, o = {}) {
  const by = new Map(lib.items.map((x) => [x.k, x])), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29recs-'));
  const people = Object.keys(data).map((id) => ({ id, ...(o.who && o.who[id]) }));
  const catalog = { version: '1.a', items: lib.items, get: (k) => by.get(k) || null, filterFor: (p) => ({ test: (it) => !p.kids || !!it.kids, langs: ['en'], sig: p.id }), findTitle: (t) => lib.items.filter((x) => x.n === t).map((x) => x.k) };
  const full = (d) => ({ history: [], progress: {}, ratings: {}, list: [], hidden: [], impressions: {}, ...d });
  const recs = new Recs({ dir, catalog, userdata: { of: (id) => ({ data: full(data[id]) }) }, accounts: { profiles: people, profile: (id) => people.find((x) => x.id === id) }, tmdb: o.tmdb || null, about: o.about });
  return { recs, catalog, get: (k) => by.get(k), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const saw = (its, days = 1) => { const history = its.map((x, i) => ({ k: x.k, at: Date.now() - (days + i) * DAY, s: 6000, t: 'movie' })), progress = {}; for (const h of history) progress[h.k] = { p: 0, d: 6000, w: true, at: h.at }; return { history, progress }; };
const known = (gn, lib, t = 'movie') => lib.items.filter((x) => x.gn[0] === gn && x.t === t && x.vo > 1000);
const share = (l, f) => l.filter(f).length / l.length;

test('known and liked titles of the kind somebody watches; not a “10” from four people', async () => {
  const lib = library(), w = world(lib, { a: saw(known('Horror', lib).slice(0, 4)) }), r = await w.recs.compute('a');
  const top = r.top.map(w.get);
  assert.ok(share(top.slice(0, 10), (x) => x.vo > 1000) === 1, top.slice(0, 10).map((x) => x.gn[0] + x.vo).join());
  assert.ok(share(top.slice(0, 8), (x) => x.gn[0] === 'Horror') >= 0.9);
  for (const row of r.rows.filter((x) => !x.id.startsWith('genre:'))) assert.ok(share(row.keys.slice(0, 6).map(w.get), (x) => x.vo > 1000) >= 0.8, row.title);
  const b = r.rows.find((x) => x.id.startsWith('because:'));
  assert.ok(b && share(b.keys.slice(0, 6).map(w.get), (x) => x.gn[0] === 'Horror') === 1, 'what’s under “Because you watched…” is like it');
  w.done();
});

test('somebody new: what everybody knows, of more than one kind, and what they’re asked about too', async () => {
  const lib = library(), w = world(lib, { a: {} }), r = await w.recs.compute('a'), top = r.top.slice(0, 12).map(w.get);
  assert.strictEqual(share(top, (x) => x.vo > 1000), 1);
  assert.ok(new Set(top.map((x) => x.gn[0])).size >= 4);
  const q = (await w.recs.starters({ id: 'a' }, 24)).map(w.get);
  assert.strictEqual(q.length, 24);
  assert.ok(share(q, (x) => x.vo > 1000) > 0.9 && new Set(q.map((x) => x.gn[0])).size >= 5);
  assert.deepStrictEqual((await w.recs.starters({ id: 'kid', kids: true })), [], 'only what they may see');
  w.done();
});

test('the first picks don’t wait for TMDB; they’re made again with what it says', async () => {
  const lib = library(), asked = [], tmdb = { trouble: 0, enabled: () => true, related: async (it, o) => { asked.push(!!(o && o.saved)); return []; } };
  const w = world(lib, { a: saw(known('Horror', lib).slice(0, 4)) }, { tmdb }), touched = []; w.recs.touch = (id, ms) => touched.push(id + ms);
  const r = await w.recs.fresh('a');
  assert.ok(r.top.length > 10 && asked.length === 4 && asked.every(Boolean), 'only what’s kept from before');
  assert.deepStrictEqual(touched, ['a1000']);
  await w.recs.compute('a'); assert.strictEqual(asked.filter((x) => !x).length, 4);
  await w.recs.fresh('a'); assert.strictEqual(asked.length, 8, 'good for some hours now');
  w.done();
});

test('a series whose episodes nobody has opened since the server started counts all the same, and isn’t recommended', async () => {
  const lib = library(), show = known('Western', lib, 'show')[0], at = Date.now() - DAY;
  const eps = Array.from({ length: 20 }, (_, i) => ({ k: 'ep' + i, sk: show.k, at: at - i * 36e5, s: 1500, t: 'episode' }));
  const w = world(lib, { a: { history: eps, progress: { ep0: { p: 0, d: 1500, w: true, at, sk: show.k } } }, b: {} }), r = await w.recs.compute('a');
  assert.ok(!r.top.includes(show.k) && !r.rows.some((x) => x.keys.includes(show.k)));
  assert.strictEqual(r.rows[0].id, 'because:' + show.k);
  assert.ok(share(r.top.slice(0, 6).map(w.get), (x) => x.gn[0] === 'Western') > 0.8);
  assert.ok((await w.recs.compute('b')).household.includes(show.k), 'and it’s popular in the household');
  w.done();
});

test('not what they’ve seen in another copy, each film once, one of a film series and that the next one; nothing for adults', async () => {
  const lib = library(), [a, b, c] = known('Horror', lib);
  const copy = lib.add({ ...a, k: undefined, lg: ['fr'], n: 'Autre nom' }); copy.k = 'copy';
  const twice = lib.add({ ...c, lg: ['fr', 'en'] }); twice.k = 'twice';
  const parts = [1, 2, 3, 4, 5].map((i) => { const x = lib.add({ ...b, n: 'Deep Well' + (i > 1 ? ' ' + i : ''), y: 2000 + i, col: 77, vo: 9000, tmdb: 'p' + i }); x.k = 'part' + i; return x; });
  const x = lib.add({ ...b, n: 'Late Show', adult: true, vo: 9000, tmdb: 'x' }); x.k = 'adult';
  const w = world(lib, { a: saw([a, parts[1]]) }), r = await w.recs.compute('a'), all = [...r.top, ...r.rows.flatMap((y) => y.keys)];
  assert.ok(!all.includes('copy') && !all.includes('adult'));
  assert.ok(!(r.top.includes(c.k) && r.top.includes('twice')));
  assert.deepStrictEqual(r.top.filter((k) => /^part/.test(k)), ['part3']);
  w.done();
});

test('thumbs down, and films given up after a few minutes, count against what’s like them', async () => {
  const lib = library(), hor = known('Horror', lib), com = known('Comedy', lib), at = Date.now() - 3 * DAY;
  const d = saw([hor[0], hor[1]]);
  for (const x of com.slice(0, 4)) { d.history.push({ k: x.k, at, s: 200 }); d.progress[x.k] = { p: 200, d: 6000, at }; }
  d.ratings = { [known('Romance', lib)[0].k]: -1, [com[5].k]: -1 };
  d.hidden = known('Western', lib).slice(0, 30).map((x) => x.k); // (“Not interested” says less than a thumb down, however many there are)
  const w = world(lib, { a: d }), r = await w.recs.compute('a'), all = [...r.top.slice(0, 12), ...r.rows.flatMap((x) => x.keys.slice(0, 8))].map(w.get);
  assert.ok(!r.rows.some((x) => x.id === 'because:' + com[0].k), 'nothing “Because you watched” what they gave up');
  assert.ok(share(all, (x) => /Comedy|Romance/.test(x.gn[0])) < 0.2, all.map((x) => x.gn[0]).join());
  w.done();
});

test('Christmas films in December, not in January', async () => {
  assert.ok(season(new Date(2026, 11, 5)).xmas && !season(new Date(2026, 11, 28)).xmas && !season(new Date(2027, 0, 5)).xmas && season(new Date(2026, 9, 20)).halloween);
  const lib = library(); for (let i = 0; i < 20; i++) lib.add({ gn: ['Comedy'], sc: ['h:christmas'], plot: 'Santa and his elves lose the presents.', y: 2005, vo: 5000, r: 7.5, tmdb: 'c' + i });
  const xm = lib.items.filter((x) => x.sc[0] === 'h:christmas'), real = Date.now, got = [];
  for (const t of [new Date(2026, 11, 8), new Date(2027, 0, 25)]) {
    Date.now = () => t.getTime();
    try { const w = world(lib, { a: saw(xm.slice(0, 3)) }); got.push(share((await w.recs.compute('a')).top.slice(0, 10).map(w.get), (x) => x.sc[0] === 'h:christmas')); w.done(); } finally { Date.now = real; }
  }
  assert.ok(got[0] >= 0.5 && got[1] <= 0.1, got.join());
});

test('the same all day, a little different the day after; what was shown a lot makes way, and comes back', async () => {
  const lib = library(), d = saw(known('Horror', lib).slice(0, 3)), w = world(lib, { a: d }), real = Date.now;
  const one = (await w.recs.compute('a')).top, two = (await w.recs.compute('a')).top;
  assert.deepStrictEqual(one, two);
  Date.now = () => real() + DAY;
  try { assert.notDeepStrictEqual((await w.recs.compute('a')).top, one); } finally { Date.now = real; }
  d.impressions = { [one[0]]: 30 };
  assert.ok((await w.recs.compute('a')).top.indexOf(one[0]) !== 0);
  w.done();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29ud-')), ud = new UserData(dir);
  ud.impressions('p', ['x', 'x', 'x', 'x', 'y']);
  const f = ud.of('p').data, back = (n) => new Date(real() - n * DAY).toISOString().slice(0, 10);
  f.impDay = back(7); ud.impressions('p', ['x']);
  assert.ok(f.impressions.x > 2.5 && f.impressions.x < 3.5, 'half of four, and one: ' + f.impressions.x);
  f.impDay = back(60); ud.impressions('p', []);
  assert.deepStrictEqual(f.impressions, {});
  await ud.of('p').flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('for several people: what suits them all, and nobody has seen', async () => {
  const lib = library(), hor = known('Horror', lib), com = known('Comedy', lib);
  for (let i = 0; i < 6; i++) lib.add({ gn: ['Horror', 'Comedy'], sc: ['g:x'], plot: STORY.Horror + ' ' + STORY.Comedy, y: 2004, vo: 3000, r: 7.4, tmdb: 'b' + i });
  const both = lib.items.filter((x) => x.gn[0] === 'Horror' && x.gn[1] === 'Comedy');
  const w = world(lib, { a: saw(hor.slice(0, 3)), b: saw(com.slice(0, 3)) }), g = await w.recs.group(['a', 'b'], () => true);
  assert.ok(!g.keys.includes(hor[0].k) && !g.keys.includes(com[0].k));
  assert.ok(g.keys.slice(0, 5).filter((k) => both.some((x) => x.k === k)).length >= 3, g.keys.slice(0, 5).map((k) => w.get(k).gn.join('+')).join());
  assert.ok(g.common > 0);
  const kid = await w.recs.group(['a', 'b'], (it) => it.gn[0] === 'Western');
  assert.ok(kid.keys.length && kid.keys.every((k) => w.get(k).gn[0] === 'Western'), 'only what all of them may see');
  w.done();
});

test('More like this: the known ones first, its own series in order, and the answer from before while the catalogue is read anew', async () => {
  const lib = library(), seed = known('Horror', lib)[0];
  const parts = [3, 2, 1, 4].map((i) => { const x = lib.add({ ...seed, n: 'Old Mill' + (i > 1 ? ' ' + 'I'.repeat(i).replace('IIII', 'IV') : ''), y: 1990 + i, col: 5, vo: 4000, tmdb: 'm' + i }); x.k = 'mill' + i; return x; });
  const w = world(lib, { a: {} }), al = new Alike({ catalog: () => w.catalog, recs: w.recs, tmdb: null });
  const out = await al.of([parts[1].k]);
  assert.deepStrictEqual(out.filter((k) => /^mill/.test(k)), ['mill3', 'mill4', 'mill1'], 'what comes after it, then what came before');
  assert.ok(share(out.slice(0, 12).map(w.get), (x) => x.vo > 1000 && x.gn[0] === 'Horror') > 0.9);
  // The catalogue changes: whoever asks meanwhile isn't kept waiting, and a title that's new is found.
  const T = w.recs.taste.table; w.catalog.version = '2.a';
  let make; w.recs.taste._make = () => new Promise((ok) => { make = () => { delete w.recs.taste._make; ok(w.recs.taste._make()); }; });
  assert.strictEqual(await w.recs.taste.ready({ now: true }), T, 'the one there was');
  assert.deepStrictEqual(await al.of([parts[1].k]), out);
  make(); await w.recs.taste.ready(); await w.recs.taste.making; // (the table is there a moment before its making is over)
  assert.notStrictEqual(w.recs.taste.table, T);
  w.recs.taste.drop(Date.now() + 5 * 60e3); assert.ok(w.recs.taste.table);
  w.recs.taste.drop(Date.now() + 11 * 60e3); assert.strictEqual(w.recs.taste.table, null, 'let go of when nobody needs it');
  w.done();
});

test('what TMDB says a title is about counts; a word of a story by its meaning, not its ending', async () => {
  const lib = library(), a = known('Comedy', lib)[0], b = known('Comedy', lib)[4], c = known('Comedy', lib)[5];
  const about = (it) => (it === a || it === b ? ['bank heist', 'getaway car', 'aftercreditsstinger'] : it === c ? ['wedding cake', 'aftercreditsstinger'] : null);
  const w = world(lib, { a: {} }, { about }), T = await w.recs.taste.ready(), s = T.near(T.row(a.k), [T.row(b.k), T.row(c.k)], []);
  assert.ok(s[0] > s[1] + 0.05, s.join());
  const of = (t) => { const l = []; words(t, 5, (h) => l.push(h)); return l; };
  assert.deepStrictEqual(of('Haunted houses, burning'), of('HAUNT house burn'));
  assert.deepStrictEqual(['Star Trail: Picket', 'Star Trail', 'The Boxer IV', 'Boxer', 'Area'].map(family), ['star trail', 'star trail', 'boxer', 'boxer', 'area']);
  w.done();
});

test('it lets others through while it works', async () => {
  const items = Array.from({ length: 30000 }, (_, i) => ({ k: 'm' + i, t: i % 4 ? 'movie' : 'show', n: name(i * 31) + ' ' + name(i * 7 + 3), y: 1980 + (i % 45), vo: i % 900, r: 6 + (i % 30) / 10, gn: [['Horror', 'Comedy', 'Western', 'Romance'][i % 4], 'Drama'], lg: ['en'], plot: STORY[['Horror', 'Comedy', 'Western', 'Romance'][i % 4]] + ' ' + name(i), cast: 'A ' + (i % 500) + ', B ' + (i % 700), poster: 'p' }));
  const w = world({ items }, { a: saw(items.slice(0, 10)) });
  let turns = 0, on = true; const tick = () => { if (on) { turns++; setImmediate(tick); } }; setImmediate(tick);
  try { await w.recs.compute('a'); } finally { on = false; }
  assert.ok(turns >= 8, turns + ' turns');
  const T = w.recs.taste.table; let bytes = 0; for (const k in T) if (ArrayBuffer.isView(T[k])) bytes += T[k].byteLength;
  assert.ok(bytes / items.length < 700, Math.round(bytes / items.length) + ' bytes a title');
  w.done();
});

// ---- in the browser
function client(lib, o = {}) {
  const S = { movies: lib.filter((x) => x.t === 'movie'), shows: lib.filter((x) => x.t === 'show'), data: { hidden: o.hidden || [], progress: o.progress || {} } };
  const V = { t: (s) => s, inList: (l, k) => S.data.hidden.indexOf(k) >= 0, pctOf: (k) => (S.data.progress[k] ? 1 : 0), browseMemo: (k, f) => f(), hash: (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; } };
  const home = read('web/js/home.js'), title = read('web/js/title.js');
  vm.runInContext(home.slice(home.indexOf('V.MOODS = ['), home.indexOf('/** n items picked at random')) + '\n' + title.slice(title.indexOf('V.similar = function'), title.indexOf('// The page: a big picture')), vm.createContext({ V, S, Set, Date, Math, String, Object, parseInt }));
  return V;
}
test('moods: what fits, the known first, for the kids by its age rating; the device’s own guess of what’s alike', () => {
  let k = 0; const T = (gn, o) => ({ k: 'c' + ++k, t: 'movie', n: name(k * 11), y: 2000 + (k % 20), gn, fm: 40, r: 7, i: 'p', lg: ['en'], g: 'Films', ...o });
  const lib = [];
  for (let i = 0; i < 40; i++) lib.push(T(['Comedy']), T(['Comedy'], { fm: 5, r: 10 }), T(['Comedy', 'Horror']), T(['Animation', 'Family'], { kd: 1, c: 'G' }), T(['Animation', 'Horror'], { kd: 1, c: 'R' }), T(['Animation'], { kd: 1, c: 'TV-MA' }), T(['Thriller', 'Crime']), T(['Crime', 'Comedy']));
  const V = client(lib, { hidden: [lib[0].k], progress: { [lib[8].k]: 1 } });
  const fun = V.moodItems('funny');
  assert.ok(fun.slice(0, 30).every((x) => x.gn.join() === 'Comedy' && x.fm === 40), 'known ones, and only comedies');
  assert.ok(!fun.includes(lib[0]) && fun.indexOf(lib[8]) > 60, 'not the hidden one; what’s been watched last');
  assert.ok(V.moodItems('kids').every((x) => x.c === 'G'));
  assert.ok(V.moodItems('tense').every((x) => x.gn.join() === 'Thriller,Crime'));
  assert.deepStrictEqual(V.moodItems('tense').map((x) => x.k), V.moodItems('tense').map((x) => x.k), 'the same all day');
  assert.strictEqual(V.moodItems('learn').length, 0);
  const like = V.similar(lib[6], 10);
  assert.ok(like.length === 10 && like.every((x) => x.gn.join() === 'Thriller,Crime'));
  assert.ok(V.similar(lib[8], 5).every((x) => x.fm === 40 && x.gn.join() === 'Comedy'));
});

test('a film’s end card: the next of its series though nobody opened its page, and the server’s “More like this” less what’s been seen', async () => {
  const src = read('web/js/endcard.js'), cut = src.slice(src.indexOf('  var likeOf = {'), src.indexOf('  var pic = function'));
  const E = {}; for (const k of ['a', 'b', 'c', 'd', 'e']) E[k] = { k, t: 'movie', n: k };
  const asked = [], V = { entry: (k) => E[k], pctOf: (k) => (k === 'c' ? 1 : 0), inList: () => false, similar: () => [E.e, E.c], api: async (u) => { asked.push(u); return u === '/api/alike' ? { keys: ['c', 'd'] } : { name: 'The Series', parts: [{ id: 1, k: 'b' }, { id: 2, k: 'a2', me: 1 }, { id: 3, k: 'c' }, { id: 4, k: 'd' }] }; } };
  const likeFor = vm.runInContext('(function(){' + cut + ' return likeFor; })()', vm.createContext({ V, Promise, encodeURIComponent }));
  const o = likeFor(E.a); assert.strictEqual(likeFor(E.a), o); await o.ready;
  assert.deepStrictEqual(asked.sort(), ['/api/alike', '/api/collection/a']);
  assert.strictEqual(o.next.k, 'd', 'the first after it that hasn’t been seen');
  assert.strictEqual(o.name, 'The Series');
  assert.deepStrictEqual(Array.from(o.list, (x) => x.k), ['d', 'e']);
});
