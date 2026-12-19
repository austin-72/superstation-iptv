// 3.0.0: ratings from more places and lists from MDBList (lib/mdblist.js), MDBList lists as Home rows
// (lib/homelists.js), and settings that the server used to drop (lib/userdata.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { MdbList, tidyRating } = require('../lib/mdblist');
const { parseSource } = (() => { const m = require('../lib/homelists'); return { parseSource: m.parseSource || null }; })();

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-'));
const res = (status, body) => ({ status, ok: status >= 200 && status < 300, headers: new Map(), json: async () => body, body: { cancel: async () => {} } });

test('ratings are tidied into the scales people know', () => {
  assert.deepStrictEqual(tidyRating({ source: 'imdb', value: 7.84, score: 78, votes: 412345, url: 'https://www.imdb.com/title/tt1/' }), { src: 'imdb', value: 7.8, votes: 412345, url: 'https://www.imdb.com/title/tt1/' });
  assert.strictEqual(tidyRating({ source: 'tomatoes', value: 92, score: 92 }).value, 92);
  assert.strictEqual(tidyRating({ source: 'tomatoesaudience', value: 88 }).src, 'popcorn');
  assert.strictEqual(tidyRating({ source: 'letterboxd', value: 3.87 }).value, 3.9);
  assert.strictEqual(tidyRating({ source: 'letterboxd', value: 9.2, score: 92 }).value, 4.6, 'MDBList sends it out of 10: shown out of 5, as Letterboxd does');
  assert.strictEqual(tidyRating({ source: 'metacriticuser', value: 9.2 }), null, 'Metacritic’s user score is left out');
  assert.strictEqual(tidyRating({ source: 'letterboxd', value: null, score: 78 }).value, 3.9, 'from the score when there is no value');
  assert.strictEqual(tidyRating({ source: 'imdb', value: null, score: null }), null);
  assert.strictEqual(tidyRating({ source: 'imdb', value: 0 }), null, 'no rating yet');
  assert.strictEqual(tidyRating({ source: 'somethingelse', value: 5 }), null);
  assert.strictEqual(tidyRating({ source: 'tomatoes', value: 90, url: 'javascript:alert(1)' }).url, '', 'only https addresses');
});

test('a title’s ratings are asked once and kept a week; the key never shows in what is kept', async () => {
  const asked = [];
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'SECRETKEY', fetch: async (u) => { asked.push(u); return res(200, { ids: { imdb: 'tt0111161' }, ratings: [{ source: 'imdb', value: 9.3, votes: 3000000 }, { source: 'tomatoes', value: 89 }, { source: 'metacritic', value: 82 }] }); } });
  const r = await m.media('movie', 278);
  assert.strictEqual(asked.length, 1);
  assert.match(asked[0], /^https:\/\/api\.mdblist\.com\/tmdb\/movie\/278\?apikey=SECRETKEY$/);
  assert.strictEqual(r.imdb, 'tt0111161');
  assert.deepStrictEqual(r.ratings.map((x) => [x.src, x.value]), [['imdb', 9.3], ['tomatoes', 89], ['metacritic', 82]]);
  await m.media('movie', 278);
  assert.strictEqual(asked.length, 1, 'from what was kept');
  assert.deepStrictEqual(m.compactOf('movie', 278), { i: 93, t: 89 }, 'its page also fills what the library is sorted by');
  assert.strictEqual(m.compactOf('show', 278), null, 'films and series apart');
  m.store.flush ? m.store.flush() : m.store.save();
  assert.ok(!JSON.stringify(m.store.data).includes('SECRETKEY'));
  assert.strictEqual(m.used(), 1);
});

test('a refused key, a missing title and a daily limit say so plainly; the limit waits until tomorrow', async () => {
  let next = res(401, { error: 'Invalid API key' });
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async () => next });
  await assert.rejects(m.media('movie', 1), /rejected the API key/);
  next = res(404, {});
  assert.deepStrictEqual((await m.media('movie', 2)).ratings, []);
  next = res(429, {});
  await assert.rejects(m.media('movie', 3), /daily limit/);
  next = res(200, { ratings: [] });
  await assert.rejects(m.media('movie', 4), /wait|tomorrow/, 'no more requests today after a 429');
  assert.ok(m.data.pause > Date.now());
  const t = await m.test();
  assert.strictEqual(t.ok, false);
});

test('the library is asked for 200 titles a request (the batch look-up), keeps to its share of the day, and skips what is fresh', async () => {
  const calls = [];
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async (u, o) => {
    const b = JSON.parse(o.body);
    calls.push([u.replace(/\?.*/, ''), b.ids.length, o.method]);
    assert.ok(b.ids.every((x) => typeof x === 'number'), 'numbers, as MDBList wants');
    return res(200, b.ids.map((id) => ({ ids: { tmdb: id }, ratings: [{ source: 'imdb', value: id % 2 ? 7.1 : null }, { source: 'tomatoes', value: 55 }, { source: 'metacritic', value: 60 }] })));
  } });
  const realSet = global.setTimeout;
  global.setTimeout = (fn) => realSet(fn, 0); // (no waiting between requests in the test)
  try {
    const titles = Array.from({ length: 450 }, (_, i) => ({ type: i < 400 ? 'movie' : 'show', id: String(i + 1) }));
    titles.push({ type: 'movie', id: '1' }, { type: 'movie', id: 'x' });
    const got = await m.fill(titles);
    assert.deepStrictEqual(calls.map((c) => [c[0].replace(/^.*\.com/, ''), c[1], c[2]]), [['/tmdb/movie', 200, 'POST'], ['/tmdb/movie', 200, 'POST'], ['/tmdb/show', 50, 'POST']], 'films in two requests of 200, series in one of 50');
    assert.strictEqual(got, 450);
    assert.deepStrictEqual(m.compactOf('movie', '1'), { i: 71, t: 55 });
    assert.deepStrictEqual(m.compactOf('movie', '2'), { i: 0, t: 55 }, 'no IMDb rating: only Rotten Tomatoes');
    calls.length = 0;
    assert.strictEqual(await m.fill(titles), 0);
    assert.strictEqual(calls.length, 0, 'asked three weeks ago at most: not again');
    // Today's share: the fill stops before it, so pages keep some.
    m.data.used = 569; m.data.day = new Date().toISOString().slice(0, 10);
    m.data.c = {};
    await m.fill(titles);
    assert.ok(calls.length <= 1);
    assert.match(m.status.error, /share/);
  } finally { global.setTimeout = realSet; }
});

test('MDBList’s own words come with a refusal', async () => {
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async () => res(400, { error: 'Too many ids (max 10)' }) });
  await m.fill([{ type: 'movie', id: '5' }]);
  assert.match(m.status.error, /HTTP 400: Too many ids/);
});

test('a key that may not ask in bulk: the library waits a week, pages still work', async () => {
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async () => res(403, { error: 'Supporters only' }) });
  assert.strictEqual(await m.fill([{ type: 'movie', id: '5' }]), 0);
  assert.ok(m.data.bulkOff > Date.now());
  assert.match(m.status.error, /bulk/);
});

test('an MDBList list’s items, in its order, either shape of answer', async () => {
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async (u) => {
    if (/\/lists\/someone\/top-films\?/.test(u)) return res(200, [{ id: 9, name: 'Top films' }]);
    if (/\/items\?/.test(u)) return res(200, { movies: [{ id: 603, rank: 2, title: 'The Matrix', release_year: 1999, imdb_id: 'tt0133093', mediatype: 'movie' }], shows: [{ id: 1396, rank: 1, title: 'Breaking Bad', release_year: 2008, mediatype: 'show' }] });
    return res(404, {});
  } });
  const r = await m.listItems('someone/top-films');
  assert.strictEqual(r.name, 'Top films');
  assert.deepStrictEqual(r.entries, [{ t: 'show', n: 'Breaking Bad', y: 2008, tmdb: '1396' }, { t: 'movie', n: 'The Matrix', y: 1999, tmdb: '603', imdb: 'tt0133093' }]);
  const m2 = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async (u) => (/\/items\?/.test(u) ? res(200, [{ tmdb_id: 11, title: 'Star Wars', mediatype: 'movie', rank: 1 }]) : res(200, {})) });
  assert.deepStrictEqual((await m2.listItems('123')).entries, [{ t: 'movie', n: 'Star Wars', y: 0, tmdb: '11' }]);
  await assert.rejects(m.listItems('../etc'), /isn’t an MDBList list/);
});

test('MDBList list links become Home rows; external ones say why not', async () => {
  const { HomeLists } = require('../lib/homelists');
  const cat = { version: 1, items: [{ k: 'm1', t: 'movie', n: 'The Matrix', tmdb: '603' }], get: (k) => cat.items.find((x) => x.k === k), findTitle: () => [] };
  const mdb = { enabled: () => true, listItems: async (ref) => ({ name: 'Picks ' + ref, entries: [{ t: 'movie', n: 'The Matrix', y: 1999, tmdb: '603' }, { t: 'movie', n: 'Missing', y: 2001, tmdb: '999' }] }) };
  const hl = new HomeLists({ dataDir: tmp(), catalog: () => cat, tmdb: { enabled: () => false }, mdblist: mdb });
  assert.deepStrictEqual(hl.available(), { tmdb: false, mdblist: true });
  const r = await hl.addRow('p1', 'https://mdblist.com/lists/someone/top-films');
  assert.strictEqual(hl.store.data.sources[r.row.src].kind, 'mdblist');
  assert.strictEqual(hl.store.data.sources[r.row.src].ref, 'someone/top-films');
  await assert.rejects(hl.addRow('p1', 'https://mdblist.com/lists/someone/external/2868'), /external/);
  const off = new HomeLists({ dataDir: tmp(), catalog: () => cat, tmdb: { enabled: () => false }, mdblist: { enabled: () => false } });
  await assert.rejects(off.addRow('p1', 'https://mdblist.com/lists/someone/top-films'), /MDBList key/);
  void parseSource;
});

test('settings the server used to drop are kept now (moving background, time it ends, subtitles fetched, and the new ones)', () => {
  const { UserData, PREFS } = require('../lib/userdata');
  for (const k of ['movingBg', 'timeEnds', 'autoFetchSubs', 'bannerTrailer', 'idleScreen']) assert.ok(k in PREFS, k);
  const ud = new UserData(tmp());
  const p = ud.setPrefs('a', { movingBg: false, timeEnds: true, autoFetchSubs: true, bannerTrailer: true, idleScreen: '20', nonsense: 1 });
  assert.strictEqual(p.movingBg, false);
  assert.strictEqual(p.timeEnds, true);
  assert.strictEqual(p.idleScreen, '20');
  assert.ok(!('nonsense' in p));
});

test('MDBList’s own lists as ready-made rows: films or series, in their order (their ranks start at 0)', async () => {
  const asked = [];
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async (u) => {
    asked.push(u.replace(/apikey=[^&]*/, 'apikey=K'));
    return res(200, { movies: [{ id: 2, rank: 1, title: 'Second', mediatype: 'movie', ids: { tmdb: 2 } }, { id: 1, rank: 0, title: 'First', mediatype: 'movie', ids: { tmdb: 1 } }], shows: [] });
  } });
  const r = await m.officialItems('trending', 'movie');
  assert.strictEqual(r.name, 'Trending films');
  assert.deepStrictEqual(r.entries.map((e) => e.n), ['First', 'Second'], 'rank 0 first');
  assert.match(asked[0], /\/lists\/official\/trending\/items\?.*mediatype=movie/);
  assert.strictEqual((await m.officialItems('most-watched-week', 'show')).name, 'Most watched this week series');
  await assert.rejects(m.officialItems('../user', 'movie'), /isn’t one of MDBList’s lists/);
  const { HomeLists } = require('../lib/homelists');
  const cat = { version: 1, items: [{ k: 'm1', t: 'movie', n: 'First', tmdb: '1' }], get: (k) => cat.items.find((x) => x.k === k), findTitle: () => [] };
  const hl = new HomeLists({ dataDir: tmp(), catalog: () => cat, tmdb: { enabled: () => false }, mdblist: m });
  const row = await hl.addRow('p1', { kind: 'mdblist-official', ref: 'trending:movie' });
  assert.strictEqual(row.row.name, 'Trending films');
  await assert.rejects(hl.addRow('p1', { kind: 'mdblist-official', ref: 'trending:people' }), /isn’t one of MDBList’s lists/);
});

test('MDBList down (5xx, no answer): title pages don’t ask again for a few minutes; the admin’s test still asks', async () => {
  let n = 0, next = () => res(503, {});
  const m = new MdbList({ dataDir: tmp(), getKey: () => 'k', fetch: async () => { n++; return next(); } });
  await assert.rejects(m.media('movie', 1), /HTTP 503/);
  await assert.rejects(m.media('movie', 2), /isn’t answering/);
  assert.strictEqual(n, 1, 'not asked again straight away');
  assert.strictEqual(m.used(), 1, 'no requests of the day spent on it');
  next = () => { throw new Error('timeout'); };
  await m.test();
  assert.strictEqual(n, 2);
  m.downUntil = Date.now() - 1; next = () => res(200, { ratings: [{ source: 'imdb', value: 7 }] });
  assert.strictEqual((await m.media('movie', 3)).ratings[0].value, 7, 'asked again once the wait is over');
  assert.strictEqual(m.downUntil, 0);
});
