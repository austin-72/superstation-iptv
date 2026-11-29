'use strict';
// People's pages ready ahead (lib/people.js): who is in the titles here, read from their details on disk; a person's
// page fetched once and kept small; the likeliest people fetched ahead.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { People, peopleOfTitle, scoreOf } = require('../lib/people');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
  const cache = path.join(dir, 'cache'); fs.mkdirSync(cache);
  const asked = [];
  const tmdb = {
    enabled: () => true,
    map: { data: { m: { a: { id: 1, type: 'movie' }, b: { id: 2, type: 'movie' }, c: { id: 3, type: 'tv' }, d: { id: 4, type: 'movie' } } } },
    cacheFile: (p, params) => path.join(cache, (p + JSON.stringify(params)).replace(/[^a-z0-9]+/gi, '_') + '.json'),
    get: async (p, params, ttl, o) => {
      asked.push([p, o && o.keep]);
      const id = Number(p.split('/')[2]);
      if (id === 999) return {};
      return { id, name: 'Robin Hale', biography: 'Makes films.', profile_path: '/rh.jpg', known_for_department: 'Directing', external_ids: { imdb_id: 'nm0000001' },
        combined_credits: { cast: [], crew: [{ id: 1, media_type: 'movie', title: 'One', release_date: '2001-01-01', job: 'Director', poster_path: '/one.jpg', vote_count: 900 }, { id: 77, media_type: 'movie', title: 'Elsewhere', release_date: '2010-01-01', job: 'Director', poster_path: '/else.jpg', vote_count: 50 }] } };
    },
  };
  const ext = (t) => (t === 'movie' ? 'credits,release_dates' : 'credits,content_ratings') + ',keywords,watch/providers';
  const put = (type, id, j) => fs.writeFileSync(tmdb.cacheFile(`/${type}/${id}`, { append_to_response: ext(type) }), JSON.stringify(j));
  // Alex Morgan stars in two films and a series; Robin Hale directs one; an extra is far down the cast.
  put('movie', 1, { id: 1, credits: { cast: [{ id: 10, name: 'Alex Morgan', character: 'Lead', order: 0, profile_path: '/am.jpg' }, ...Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, name: 'Extra ' + i, character: 'X', order: i + 1 }))], crew: [{ id: 20, name: 'Robin Hale', job: 'Director', department: 'Directing' }, { id: 21, name: 'Key Grip', job: 'Key Grip' }] } });
  put('movie', 2, { id: 2, credits: { cast: [{ id: 10, name: 'Alex Morgan', character: 'Sidekick', order: 1 }], crew: [] } });
  put('tv', 3, { id: 3, credits: { cast: [{ id: 10, name: 'Alex Morgan', character: 'Herself', order: 0 }], crew: [] }, created_by: [{ id: 30, name: 'Casey Brooks' }] });
  // (Title d has no details on disk yet.)
  const items = ['a', 'b', 'c', 'd'].map((k) => ({ k, t: k === 'c' ? 'show' : 'movie' }));
  const p = new People(dir, { tmdb, Tmdb: { job: (fn) => fn() }, items: () => items, on: () => true });
  return { p, dir, tmdb, asked, put };
}

test('who is in a title: the top-billed cast, the people who made it, a series\' creators', () => {
  const j = { id: 1, credits: { cast: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, name: 'P' + i, character: 'C (voice)', order: i })), crew: [{ id: 50, name: 'D', job: 'Director' }, { id: 51, name: 'G', job: 'Gaffer' }] }, created_by: [{ id: 60, name: 'Cr' }] };
  const ps = peopleOfTitle(j);
  assert.strictEqual(ps.filter((x) => x[5] === 0).length, 10);
  assert.strictEqual(ps[0][4], 'C');
  assert.ok(ps.some((x) => x[0] === 50 && x[4] === 'Director'));
  assert.ok(!ps.some((x) => x[0] === 51));
  assert.ok(ps.some((x) => x[0] === 60 && x[4] === 'Creator'));
});

test('the index: what is here of each person, found by number or name; built again only for new titles', async () => {
  const { p, put } = setup();
  await p.build();
  const alex = await p.indexed(10);
  assert.strictEqual(alex[0], 'Alex Morgan');
  assert.strictEqual(alex[1], '/am.jpg');
  assert.deepStrictEqual(alex[3].map((r) => r.split(':')[0]).sort(), ['m1', 'm2', 't3']);
  assert.ok(await p.indexed(20), 'the director');
  assert.ok(await p.indexed(30), 'the creator');
  assert.strictEqual(await p.indexed(21), null, 'not every job');
  assert.strictEqual(await p.indexed(111), null, 'not far down the cast');
  assert.strictEqual(await p.byName('Alex Morgan'), 10);
  assert.strictEqual(await p.byName('alex  morgan'), 10);
  assert.ok(!p.state.built.m4, 'no details yet: looked at next time');
  // The missing title's details arrive: only it is read the next time.
  put('movie', 4, { id: 4, credits: { cast: [{ id: 10, name: 'Alex Morgan', character: 'Cameo', order: 5 }], crew: [] } });
  await p.build();
  assert.strictEqual((await p.indexed(10))[3].length, 4);
  assert.ok(p.state.built.m4);
  // (Scores: the director, and the star in four titles, are fetched ahead; someone in one title isn't.)
  assert.ok(scoreOf(await p.indexed(20)) > 0);
  assert.ok(scoreOf(await p.indexed(10)) > 0);
  assert.strictEqual(scoreOf(['X', '', '', ['m1:0:7:Someone']]), 0);
});

test('a person\'s page: fetched once without filling the TMDB cache, kept small, given from there after', async () => {
  const { p, asked, dir } = setup();
  const a = await p.fetch(20);
  assert.strictEqual(a.name, 'Robin Hale');
  assert.deepStrictEqual(asked, [['/person/20', false]]);
  await p.full.flush();
  const b = await p.get(20);
  assert.strictEqual(b.bio, 'Makes films.');
  assert.strictEqual(b.imdb, 'nm0000001');
  const one = b.credits.find((c) => c.id === 1);
  assert.deepStrictEqual([one.type, one.as, one.year, one.title], ['movie', 'Director', 2001, 'One']);
  assert.match(one.poster, /\/w185\/one\.jpg$/);
  assert.strictEqual(asked.length, 1, 'not asked again');
  assert.ok(fs.statSync(path.join(dir, 'people', 'p-020.json')).size < 2000);
  // Someone TMDB doesn't know: remembered, not asked about on every open.
  assert.strictEqual(await p.fetch(999), null);
  assert.strictEqual(await p.get(999), null);
});

test('fetched ahead: the likeliest people, not those already kept', async () => {
  const { p, asked } = setup();
  await p.build();
  await p.fetch(20);
  asked.length = 0;
  await p.ahead();
  const who = asked.map((x) => x[0]).sort();
  assert.ok(who.includes('/person/10') && who.includes('/person/30'), JSON.stringify(who));
  assert.ok(!who.includes('/person/20'), 'already kept');
  assert.ok(!who.some((x) => /\/person\/1\d\d$/.test(x)), 'not the extras');
  assert.strictEqual(p.status.lastAhead.fetched, 2);
});
