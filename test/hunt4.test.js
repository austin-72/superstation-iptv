'use strict';
// 3.0.9: the catalogue's builds — the lists' entries packed beside the server, no build (and no new version for every
// device) when nothing anyone can see changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Lists } = require('../lib/lists');
const { Catalog } = require('../lib/catalog');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hunt4-'));
const epg0 = { has: () => false, resolve: () => null };
const keepEn = () => ({ langs: new Set(['en']), unknown: true });

/** A pretend Xtream provider: answers from `d` ({ live, vod, series, cats }), which the test changes. */
function provider(t, d) {
  const srv = http.createServer((req, res) => {
    const a = new URL(req.url, 'http://x').searchParams.get('action');
    const cats = [{ category_id: '1', category_name: 'EN | News' }, { category_id: '2', category_name: 'FR | Films' }, { category_id: '3', category_name: 'Movies' }, { category_id: '4', category_name: 'XXX ADULTS' }];
    const out = !a ? { user_info: { auth: 1, status: 'Active', active_cons: String(Math.random()) }, server_info: { timezone: 'UTC' } }
      : /categories/.test(a) ? cats : a === 'get_live_streams' ? d.live : a === 'get_vod_streams' ? d.vod : d.series;
    res.end(JSON.stringify(out));
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => { t.after(() => { srv.close(); srv.closeAllConnections(); }); ok(`http://127.0.0.1:${srv.address().port}`); }));
}
const vod = (id, name, cat = '3') => ({ stream_id: id, name, category_id: cat, container_extension: 'mkv', stream_icon: `http://pics/${id}.jpg` });

test('the lists’ items made beside the server: the same catalogue as making them here', async (t) => {
  const d = {
    live: [{ stream_id: 1, name: 'US: News One HD', category_id: '1' }, { stream_id: 2, name: 'FR: TF1', category_id: '1' }, { stream_id: 3, name: '##### SPORT #####', category_id: '1' },
      { stream_id: 4, name: 'US (ESPN+ 310) | Pacific vs. Denver Oct 31 5:00PM ET (2026-10-31 17:00:10)', category_id: '1' }, { stream_id: 5, name: 'Ünïcode 東京 \ud83c\udfc8 TV', category_id: '1' }],
    vod: Array.from({ length: 2300 }, (_, i) => vod(100 + i, `${i % 3 ? 'FR' : 'EN'} - Film ${i} (20${10 + (i % 10)})`, i % 3 ? '2' : '3')).concat([vod(9000, 'A Film Without a Tag (2001)'), vod(9001, 'EN - For Grown-ups', '4')]),
    series: [{ series_id: 7, name: 'EN - A Series', cover: '' }, { series_id: 8, name: 'FR - Une Série', cover: '' }],
  };
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }) });
  await lists.add({ type: 'xtream', name: 'P', server: await provider(t, d), username: 'u', password: 'p' });
  await lists.add({ type: 'file', name: 'F', fileName: 'f.m3u' }, Buffer.from('#EXTM3U\n#EXTINF:-1 tvg-id="a.fr" group-title="FR | TV",FR: Arte\nhttp://q/1.ts\n#EXTINF:-1 group-title="EN | TV",UK: Dave\nhttp://q/2.ts\n#EXTINF:1500 group-title="EN | SERIES",My Show S01 E02 - Pilot\nhttp://q/series/u/p/3.mkv\n'));
  const settings = { groupRules: [{ match: 'Movies', to: 'Films' }, { match: 'TV', hide: true, types: ['live'] }] };
  const splits = { [require('../lib/badcopies').copyId(lists.all()[0].id, 'movie', 'http://p/movie/u/p/100.mkv')]: { id: 77, y: 1999 } };
  const make = async (async, S = settings) => {
    const c = new Catalog({ lists, epg: epg0, getSettings: () => S });
    c.copySplit = (l, t, u) => splits[require('../lib/badcopies').copyId(l, t, u)] || null;
    c.splitList = () => splits;
    c.keepLangs = keepEn;
    if (async) await c.buildAsync(); else c.build();
    return c;
  };
  const plain = await make(false);
  lists.releaseItems();
  const packed = await make(true);
  clearTimeout(lists._releaseTimer);
  assert.ok(lists.packs.size === 2, 'both lists packed');
  assert.ok([...lists.parsed.values()].every((p) => !p.items), 'and no entries held as objects here');
  assert.ok(plain.items.length > 700 && plain._dropped > 1400);
  assert.strictEqual(JSON.stringify(packed.items), JSON.stringify(plain.items));
  assert.strictEqual(packed._dropped, plain._dropped);
  assert.deepStrictEqual([...packed.renamed], [...plain.renamed]);
  assert.deepStrictEqual(packed.adultInfo(), plain.adultInfo());
  assert.strictEqual(packed.adultInfo().n, 1);
  assert.ok(packed.items.some((x) => x.y === 1999 && x.tmdb === '77') && packed.items.some((x) => x.g === 'Films') && !packed.items.some((x) => x.n === 'Dave'));
  // Other settings: made again with them.
  const other = await make(true, { noAdult: true });
  assert.ok(other.items.some((x) => x.n === 'Dave') && !other.items.some((x) => x.adult) && !other.items.some((x) => x.g === 'Films'));
  // Other languages chosen: read again with them, not the pack made for the old ones.
  packed.keepLangs = () => ({ langs: new Set(['en', 'fr']), unknown: true });
  await packed.buildAsync();
  clearTimeout(lists._releaseTimer);
  assert.ok(packed.items.length > 2300 && !packed._dropped);
});

test('a refreshed list with nothing new that anyone here can see isn’t a reason to build the catalogue again', async (t) => {
  const d = { live: [{ stream_id: 1, name: 'US: News One', category_id: '1' }], vod: [vod(10, 'EN - One (2020)'), vod(11, 'FR - Deux (2020)', '2')], series: [] };
  let changed = 0, same = 0;
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }), onChange: () => { changed++; } });
  const opts = (keepLangs) => () => Object.assign(new Catalog({ lists, epg: epg0, getSettings: () => ({}) }), { keepLangs }).itemOpts();
  lists.itemOpts = opts(keepEn);
  lists.onSame = () => { same++; };
  const l = await lists.add({ type: 'xtream', name: 'P', server: await provider(t, d), username: 'u', password: 'p' });
  const c = new Catalog({ lists, epg: epg0, getSettings: () => ({}) });
  c.keepLangs = keepEn;
  assert.strictEqual(changed, 1);
  await lists.refresh(l.id);
  assert.deepStrictEqual([changed, same], [2, 0], 'nothing built from it yet');
  await c.buildAsync();
  assert.strictEqual(c.items.length, 2);
  await lists.refresh(l.id);
  assert.deepStrictEqual([changed, same], [2, 1], 'the very same list');
  d.vod.push(vod(12, 'FR - Trois (2021)', '2'));
  await lists.refresh(l.id);
  assert.deepStrictEqual([changed, same], [2, 2], 'a film in a language nobody here uses');
  assert.strictEqual(lists.get(l.id).status.count, 4);
  assert.strictEqual(JSON.parse(fs.readFileSync(lists.rawFile(lists.get(l.id)), 'utf8')).vod.length, 3, 'the saved copy is the new one');
  d.vod.push(vod(13, 'EN - Four (2022)'));
  await lists.refresh(l.id);
  assert.deepStrictEqual([changed, same], [3, 2]);
  await c.buildAsync();
  assert.strictEqual(c.items.length, 3);
  // The household watches French too now: what was the same for English isn't any more.
  lists.itemOpts = opts(() => ({ langs: new Set(['en', 'fr']), unknown: true }));
  await lists.refresh(l.id);
  assert.strictEqual(changed, 4);
  clearTimeout(lists._releaseTimer);
});

/** A catalogue over fixed entries: { c, items }. */
function fixed(items, more = {}) {
  const l = { id: 'A', name: 'A', enabled: true, type: 'xtream', server: 'http://p', tz: 'UTC' };
  const lists = { all: () => [l], parsed: new Map([['A', { items, epgUrls: [] }]]), ...more.lists };
  return new Catalog({ lists, epg: more.epg || epg0, getSettings: () => ({}) });
}

test('a film whose page was opened (the provider’s own details went on it) isn’t a change to the next build', async () => {
  const items = [{ name: 'Film A (2001)', type: 'movie', url: 'http://p/movie/u/p/1.mp4', group: 'Movies', xt: { kind: 'vod', id: 1 } },
    { name: 'A Series', type: 'show', url: '', group: 'Series', xt: { kind: 'series', id: 5 } }];
  let asked = 0;
  const c = fixed(items, { lists: {
    xtVod: async () => { asked++; return { duration_secs: 5400, genre: 'Drama', plot: 'A plot', backdrop_path: ['http://b/1.jpg'], mpaa_rating: 'PG' }; },
    xtSeries: async () => ({ info: { genre: 'Comedy', plot: 'Another' }, episodes: [{ id: 1, season: 1, episode: 1, title: 'One', url: 'http://p/series/u/p/1.mkv' }] }),
  } });
  c.build();
  const film = c.items.find((x) => x.t === 'movie').k, show = c.items.find((x) => x.t === 'show').k, v = c.version;
  await c.details(film);
  await c.episodes(show);
  assert.strictEqual(c.get(film).d, 5400);
  c.build();
  assert.strictEqual(c.sameAsBefore, true, 'the same lists: devices keep their copy');
  assert.strictEqual(c.version, v);
  assert.strictEqual(c.get(film).plot, 'A plot', 'what the provider said stays on it');
  assert.deepStrictEqual(c.get(show).gn, ['Comedy']);
  await c.details(film);
  assert.strictEqual(asked, 1, 'and isn’t asked for again');
  // The list says something else now: that wins, and it's a change.
  items[0].plot = 'The list’s own'; items[0].rating = 7;
  c.build();
  assert.strictEqual(c.get(film).plot, 'The list’s own');
  assert.strictEqual(c.sameAsBefore, false);
});

test('channels moved by what the guide has on now, and an event that’s over: not a new version for every device', () => {
  const items = [{ name: 'Channel One', type: 'live', url: 'http://p/live/u/p/1.ts', group: 'General', tvgId: 'one' },
    { name: 'US (ESPN+ 310) | Pacific vs. Denver Oct 31 5:00PM ET (2026-10-31 17:00:10)', type: 'live', url: 'http://p/live/u/p/2.ts', group: 'Events' },
    { name: 'Channel Two', type: 'live', url: 'http://p/live/u/p/3.ts', group: 'General' }];
  const epg = { has: (id) => id === 'one' || epg.virtual.has(id), resolve: (x) => (x.tvgId === 'one' ? 'one' : null), virtual: new Map() };
  const c = fixed(items, { epg });
  let on = 'g:movies', other = 'g:news';
  c.tagger = () => ({ on: true, tag: (it) => (it.epg === 'one' ? [on] : [other]) });
  c.build();
  const ev = c.items.find((x) => x.rn);
  epg.virtual = new Map([['ev:' + ev.k, []]]);
  assert.strictEqual(c.epgChanged(), true);
  const v = c.version;
  c.build();
  assert.strictEqual(c.version, v);
  // Later on: films over, news on; the event long done (its listings are gone).
  on = 'g:news'; epg.virtual = new Map();
  c.build();
  assert.strictEqual(c.version, v, 'the same lists: the same version');
  assert.deepStrictEqual(c.items.find((x) => x.tvgId === 'one').sc, ['g:movies'], 'and the server says what devices have');
  assert.ok(c.items.find((x) => x.rn).epg);
  // A channel without a guide going elsewhere (the admin's own words, say) is a change.
  other = 'g:sports';
  c.build();
  assert.notStrictEqual(c.version, v);
  assert.deepStrictEqual(c.items.find((x) => x.tvgId === 'one').sc, ['g:news']);
});

test('a round of refreshes: lists due soon go with the one that is due, and what changed is built once at its end', async () => {
  const asked = [];
  let ended = 0;
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }), onRound: () => { ended++; } });
  const H = 3600e3, now = Date.now();
  const l = (id, ago, more) => ({ id, type: 'xtream', name: id, enabled: true, refreshHours: 12, status: { ok: true, at: now - ago * H, triedAt: now - ago * H }, ...more });
  lists.store.data.lists = [l('soon', 11.2), l('new', 5), l('due', 12.1), l('off', 20, { enabled: false }), l('manual', 90, { refreshHours: 0 })];
  assert.deepStrictEqual(lists.listsDue(now), ['soon', 'due']);
  lists.store.data.lists = [l('soon', 11.2), l('new', 5)];
  assert.deepStrictEqual(lists.listsDue(now), [], 'none is refreshed early on its own');
  // (What the scheduler tells the server: each refresh is one of a round, and when the round is over.)
  const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const cb = new Function('scheduleRebuild', 'S', `with (S) { return { ${/ {2}onChange: \(round\)[^\n]*/.exec(srv)[0]}\n${/ {2}onRound:[^\n]*/.exec(srv)[0]} }; }`);
  const S = { rebuildAt: 0 };
  const h = cb((ms) => { asked.push(ms); S.rebuildAt = Date.now() + ms; }, S);
  h.onChange(true); h.onChange(true); h.onChange(true);
  assert.strictEqual(asked.length, 1, 'three lists changed: one build planned');
  assert.ok(asked[0] >= 5 * 60e3);
  h.onRound();
  assert.deepStrictEqual(asked.slice(1), [1500], 'as soon as the last one is in');
  S.rebuildAt = 0;
  h.onRound();
  assert.strictEqual(asked.length, 2, 'nothing changed: nothing built');
  h.onChange();
  assert.strictEqual(asked[2], 1500, 'a list the admin refreshed: straight away');
  assert.strictEqual(ended, 0);
});

test('TMDB asked about titles it doesn’t know: not a new catalogue for every device', { timeout: 240000 }, async (t) => {
  let asked = 0;
  const tm = http.createServer((req, res) => { asked++; res.setHeader('Content-Type', 'application/json'); res.end(/\/search\//.test(req.url) ? '{"results":[]}' : '{}'); });
  await new Promise((ok) => tm.listen(0, '127.0.0.1', ok));
  const port = await new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const app = require('child_process').spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp(), NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', TMDB_BASE: `http://127.0.0.1:${tm.address().port}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { app.kill('SIGKILL'); tm.close(); tm.closeAllConnections(); });
  let out = '', cookie = '';
  app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const until = async (fn, ms = 20000) => { for (let i = 0; i < ms / 40; i++) { const r = await fn(); if (r) return r; await new Promise((ok) => setTimeout(ok, 40)); } throw new Error('waited too long: ' + out.slice(-1500)); };
  const req = async (method, p, body) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', ...(cookie ? { Cookie: cookie } : {}), ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const txt = await r.text();
    let j = null; try { j = JSON.parse(txt); } catch {}
    return { status: r.status, etag: r.headers.get('etag'), j };
  };
  await until(() => /Ready/.test(out));
  await req('POST', '/api/login', { password: 'pw-test' });
  assert.strictEqual((await req('POST', '/api/profiles', { name: 'Admin', pin: '1234' })).status, 200);
  await req('PUT', '/api/admin/settings', { tmdbKey: 'k', tmdbAuto: false });
  assert.strictEqual((await req('POST', '/api/admin/lists/upload?name=F&fileName=f.m3u', Buffer.from('#EXTM3U\n#EXTINF:-1 group-title="Movies",EN - Unheard Of (2001)\nhttp://q/movie/1.mp4\n'))).status, 200);
  await until(() => /Catalogue: 1 items/.test(out));
  const v = await until(async () => { const r = await req('GET', '/api/catalog'); return r.j && r.j.items && r.j.items.length === 1 && r.j.base; });
  await req('POST', '/api/admin/tmdb/enrich', { mode: 'missing' });
  const last = await until(async () => { const r = await req('GET', '/api/admin/tmdb/enrich'); return r.j && r.j.last; });
  assert.ok(asked > 0 && last.found === 0, 'asked, and found nothing');
  assert.strictEqual((await req('GET', '/api/catalog')).j.base, v);
});

test('a TV’s light catalogue doesn’t push out the versions phones and computers get their changes from', async () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ name: `Film ${i} (2001)`, type: 'movie', url: `http://p/movie/u/p/${i}.mp4`, group: 'Movies' }));
  const c = fixed(items);
  const prof = { id: 'a', langs: [] };
  c.build();
  const had = (await c.payloadAsync(prof)).etag;
  // Two versions later (a new film each time), a TV having loaded each of them:
  for (const n of [100, 101]) {
    await c.payloadAsync(prof, true);
    items.push({ name: `Film ${n} (2001)`, type: 'movie', url: `http://p/movie/u/p/${n}.mp4`, group: 'Movies' });
    c.build();
    await c.payloadAsync(prof, true);
    await c.payloadAsync(prof);
  }
  const d = await c.deltaAsync(prof, had);
  assert.ok(d && d.count === 2, 'just the two new films, not everything');
  const j = JSON.parse(d.raw);
  assert.deepStrictEqual(j.set.map((x) => x.n).sort(), ['Film 100', 'Film 101']);
  assert.deepStrictEqual([j.delta, j.del, j.base], [true, [], c.version]);
  assert.deepStrictEqual(JSON.parse(require('zlib').gunzipSync(d.gz)), j);
  // The page's text is what JSON.stringify makes of it all.
  const r = await c.payloadAsync(prof), page = JSON.parse(r.raw(0));
  assert.strictEqual(r.raw(0).toString(), JSON.stringify(page));
  assert.strictEqual(page.items.length, 32);
});

test('channels keep their numbers when a list gains or loses one: only that one is a change for the devices', async () => {
  const live = (l, i, no) => ({ name: `US: ${l} Channel ${i}`, type: 'live', url: `http://${l}/live/u/p/${i}.ts`, group: 'General', chno: String(no) });
  const lists = [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }, { id: 'B', name: 'B', enabled: true, type: 'xtream' }];
  const a = [1, 2, 3, 4].map((i) => live('a', i, i)), b = [1, 2, 3].map((i) => live('b', i, i));
  const c = new Catalog({ lists: { all: () => lists, parsed: new Map([['A', { items: a, epgUrls: [] }], ['B', { items: b, epgUrls: [] }]]) }, epg: epg0, getSettings: () => ({}) });
  for (let i = 0; i < 20; i++) b.push({ name: `Film ${i}`, type: 'movie', url: `http://b/movie/u/p/${i}.mp4`, group: 'Movies' });
  const nums = () => Object.fromEntries(c.items.filter((x) => x.t === 'live').map((x) => [x.n, x.num]));
  c.build();
  // (Each provider counts from 1: the first list's numbers are its own, the second's counted on.)
  assert.deepStrictEqual(nums(), { 'a Channel 1': 1, 'a Channel 2': 2, 'a Channel 3': 3, 'a Channel 4': 4, 'b Channel 1': 5, 'b Channel 2': 6, 'b Channel 3': 7 });
  const prof = { id: 'p', langs: [] };
  const had = (await c.payloadAsync(prof)).etag;
  a.push(live('a', 9, 5)); // (the first list's fifth: its own number is one the second list's first had)
  b.splice(1, 1);
  c.build();
  assert.deepStrictEqual(nums(), { 'a Channel 1': 1, 'a Channel 2': 2, 'a Channel 3': 3, 'a Channel 4': 4, 'a Channel 9': 5, 'b Channel 1': 8, 'b Channel 3': 7 });
  const d = JSON.parse((await c.deltaAsync(prof, had)).raw);
  assert.deepStrictEqual([d.set.length, d.del.length], [2, 1]);
  // The lists in another order: numbered afresh.
  lists.reverse();
  c.build();
  assert.deepStrictEqual([nums()['b Channel 1'], nums()['b Channel 3'], nums()['a Channel 2']], [1, 3, 2]);
});

test('the guide: a channel fewer in use takes only its programmes out, and the list of those in use is saved behind', async () => {
  const { Epg } = require('../lib/epg');
  const dir = tmp(), T = Date.now();
  const e = new Epg(dir, {});
  const p = (t) => [{ s: T, e: T + 3600e3, t }];
  e.setSource('g', { channels: { 'a.us': { names: ['Aé HD'] }, 'b.us': { names: ['B'] }, 'c.us': {} }, programmes: { 'a.us': p('A'), 'b.us': p('B'), 'c.us': p('C') } });
  await e.useOnly(['a.us', 'b.us']);
  const was = e.idx;
  let whole = 0;
  const orig = e.rebuild;
  e.rebuild = function (...a) { whole++; return orig.apply(this, a); };
  const done = e.useOnly(['a.us']);
  assert.strictEqual(whole, 0, 'the index isn’t made again whole');
  assert.notStrictEqual(e.idx, was, 'but it’s a new one, for what goes by it');
  assert.deepStrictEqual([...e.idx.programmes.keys()], ['a.us']);
  assert.ok(e.has('b.us') && e.resolve({ name: 'Ae' }) === 'a.us' && e.resolve({ name: 'C' }) === 'c.us');
  assert.strictEqual(fs.existsSync(path.join(dir, 'keep.json')) && fs.readFileSync(path.join(dir, 'keep.json'), 'utf8').includes('b.us'), true, 'not written while everyone waits');
  await done;
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'keep.json'), 'utf8')), ['a.us']);
  await e.useOnly(['b.us']); // (needed again: read back)
  assert.strictEqual(e.range('b.us', T, T + 1).length, 1);
});

test('the sports index lets requests through as it goes over the guide', () => {
  const { SportsIndex, isSport } = require('../lib/follow');
  const now = Date.now();
  const chans = Array.from({ length: 200 }, (_, i) => ({ it: { k: 'c' + i, n: 'Sports ' + i, g: 'Sports' }, list: () => [{ s: now, e: now + 7200e3, t: 'Lakers vs Celtics', c: ['Basketball'] }] }));
  const x = new SportsIndex();
  const g = x.build(chans, now);
  let steps = 0;
  while (!g.next().done) steps++;
  assert.ok(steps >= 10, `200 channels in ${steps} steps`);
  assert.strictEqual(x.games.length, 1);
  assert.strictEqual(x.games[0].ks.length, 40);
  for (let i = 0; i < 2; i++) assert.deepStrictEqual([['Basketball'], ['Event'], ['Drama'], ['Premier League'], []].map((c) => isSport({ t: 'x', c }, { g: 'Films', n: 'A' })), [true, false, false, true, false]);
});

test('an Xtream refresh’s big answers go to the other thread as they came: not made into text here', async (t) => {
  const P = require('../lib/parse'), orig = P.decodeText;
  const sizes = [];
  P.decodeText = (b) => { sizes.push(b.length); return orig(b); };
  t.after(() => { P.decodeText = orig; });
  const d = { live: [{ stream_id: 1, name: 'US: Café Ünï 東京', category_id: '1' }], vod: Array.from({ length: 400 }, (_, i) => vod(i + 1, `EN - Film ${i} (2020)`)), series: [] };
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }) });
  const l = await lists.add({ type: 'xtream', name: 'P', server: await provider(t, d), username: 'u', password: 'p' });
  assert.strictEqual(l.status.count, 401);
  assert.ok(sizes.length === 1 && sizes[0] < 500, 'only the account’s own short answer');
  assert.strictEqual(lists.itemsFor(lists.get(l.id)).items[0].name, 'US: Café Ünï 東京');
});

test('films called like a language or country tag, and names that start with a bracket, keep their names', () => {
  const T = [['EN - IT (2017)', 'IT', 2017], ['EN - US (2019)', 'US', 2019], ['|EN| NO [2012]', 'NO', 2012], ['EN - AUSTRALIA (2008) 4K', 'Australia', 2008], ['EN - BRAZIL - 1985', 'Brazil', 1985],
    ['EN - IT: Chapter Two (2019)', 'IT: Chapter Two', 2019], ['EN - (500) Days of Summer (2009)', '(500) Days of Summer', 2009], ['EN - [REC] (2007)', '[Rec]', 2007],
    // …and what they were before, for names with real tags.
    ['EN - 1917 (2019)', '1917', 2019], ['EN - 2012', '2012', 0], ['EN - FR - Le Film (2010)', 'Le Film', 2010], ['EN (US) - The Film (2011)', 'The Film', 2011], ['EN - [4K] Another (2012)', 'Another', 2012]];
  const c = fixed(T.map(([name], i) => ({ name, type: 'movie', url: `http://p/movie/u/p/${i}.mkv`, group: 'EN | FILMS' })));
  c.build();
  for (const [i, [name, n, y]] of T.entries()) {
    const it = c.items.find((x) => x.u === `http://p/movie/u/p/${i}.mkv`);
    assert.ok(it, name);
    assert.deepStrictEqual([it.n, it.y || 0], [n, y], name);
    if (!/FR/.test(name)) assert.deepStrictEqual(it.lg, ['en'], name);
  }
});

test('“Part Two” and “Part 2” of the same year are one film, and Part One stays another', () => {
  const N = ['EN - Dune: Part Two (2024)', 'EN - Dune Part 2 (2024) 4K', 'EN - Dune Part II (2024)', 'EN - Dune: Part One (2024)', 'EN - Dune (2024)'];
  const c = fixed(N.map((name, i) => ({ name, type: 'movie', url: `http://p/movie/u/p/${i}.mkv`, group: 'EN | FILMS' })));
  c.build();
  assert.deepStrictEqual(c.items.map((x) => [x.n, (x.alts || []).length]), [['Dune: Part Two', 2], ['Dune: Part One', 0], ['Dune', 0]]);
});

test('a channel an hour behind (“ITV +1”) isn’t a backup copy of “ITV 1”; what was saved by its old key moves over', () => {
  const N = ['UK: ITV 1', 'UK: ITV1 HD', 'UK: ITV +1', 'UK: ITV1 +1', 'UK: E4 +1', 'UK| E4+1 HD', 'UK: E4', 'FR: CANAL+ 1', 'FR: CANAL+ 1 HD'];
  const c = fixed(N.map((name, i) => ({ name, type: 'live', url: `http://p/live/u/p/${i}.ts`, group: 'TV' })));
  c.build();
  assert.deepStrictEqual(c.items.map((x) => [x.n, (x.alts || []).length]), [['ITV 1', 1], ['ITV +1', 0], ['ITV1 +1', 0], ['E4 +1', 1], ['E4', 0], ['CANAL+ 1', 1]]);
  const { keyOf } = require('../lib/catalog');
  assert.strictEqual(c.renamed.get(keyOf('L:e41:en:UK:live')), c.items.find((x) => x.n === 'E4 +1').k);
});

test('a series and its remake years later are two, when the providers’ TMDB numbers say so', () => {
  const S = [['EN - One Piece (1999)', 1999, '37854'], ['EN - One Piece (2023)', 2023, '111110'], ['|EN| One Piece', 2023, '111110'], ['EN - One Piece', 0, ''],
    ['EN - Long Show', 2005, '1'], ['EN - Long Show', 2023, ''], ['EN - Other Show', 2005, '2'], ['EN - Other Show', 2006, '3']];
  const c = fixed(S.map(([name, year, tmdb], i) => ({ name, year, tmdb, type: 'show', url: '', group: 'EN | SERIES', xt: { kind: 'series', id: i } })));
  c.build();
  const got = c.items.map((x) => [x.n, x.y, (x.xts || [x.xt]).map((z) => z.id).join()]);
  assert.deepStrictEqual(got, [['One Piece', 1999, '0,3'], ['One Piece', 2023, '1,2'], ['Long Show', 2005, '4,5'], ['Other Show', 2005, '6,7']]);
  const k = c.items.map((x) => x.k);
  c.build();
  assert.deepStrictEqual(c.items.map((x) => x.k), k, 'the same keys each time');
});

test('a series called by its year, a name with letters in brackets, an episode’s name without its quality', () => {
  const N = [['EN - 1923 S01E01', 'series'], ['EN - Yellowstone - 2018 S01E01 - The Pilot 1080p', 'series'], ['EN - Yellowstone (2018) S01E02 [4K]', 'series'], ['EN - (Re)Assignment (2016)', 'movie'], ['EN - Some Film (Fr) (2016)', 'movie']];
  const c = fixed(N.map(([name, type], i) => ({ name, type, url: `http://p/x/${i}.mkv`, group: 'EN' })));
  c.build();
  const eps = c.items.filter((x) => x.t === 'episode').map((x) => [x.show, x.s, x.e, x.et]);
  assert.deepStrictEqual(eps, [['1923', 1, 1, ''], ['Yellowstone', 1, 1, 'The Pilot'], ['Yellowstone', 1, 2, '']]);
  assert.deepStrictEqual(c.items.filter((x) => x.t === 'movie').map((x) => x.n), ['(Re)Assignment', 'Some Film']);
});

test('a kept list is never one made for other settings or an older copy, whatever happens while it is read', async (t) => {
  const d = { live: [{ stream_id: 1, name: 'News One', category_id: '3' }], vod: [vod(10, 'Film One (2020)')], series: [] };
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }) });
  const c = new Catalog({ lists, epg: epg0, getSettings: () => ({}) });
  lists.itemOpts = () => c.itemOpts();
  const l = await lists.add({ type: 'xtream', name: 'P', server: await provider(t, d), username: 'u', password: 'p' });
  await c.buildAsync();
  assert.deepStrictEqual(c.items.map((x) => x.lg.join()), ['', '']);
  // Its language set by the admin while it's being refreshed: what that refresh made is for the old setting.
  const orig = lists._xtRefreshBeside.bind(lists);
  lists._xtRefreshBeside = async (...a) => { const r = await orig(...a); lists.get(l.id).lang = 'fr'; return r; };
  await lists.refresh(l.id);
  lists._xtRefreshBeside = orig;
  await c.buildAsync();
  assert.deepStrictEqual(c.items.map((x) => x.lg.join()), ['fr', 'fr']);
  // Refreshed back to what the catalogue in use has while a build reads a newer copy (and too big to be kept): either
  // that build has the copy on disk, or another one is asked for.
  let changed = 0;
  lists.onChange = () => { changed++; }; lists.onSame = () => {};
  const was = fs.readFileSync(lists.rawFile(lists.get(l.id)));
  const keep = lists._keepPack;
  lists._keepPack = () => {};
  const newer = JSON.parse(was); newer.vod[0].name = 'Film Two (2021)';
  fs.writeFileSync(lists.rawFile(lists.get(l.id)), JSON.stringify(newer));
  lists.packs.clear();
  let go; const held = new Promise((ok) => { go = ok; });
  const real = lists.packSteps.bind(lists);
  lists.packSteps = function* (...a) {
    const g = real(...a);
    let r = g.next();
    if (!r.done) { const p = r.value; yield p.then(() => held); r = g.next(); } // (read, but not taken yet)
    while (!r.done) { yield r.value; r = g.next(); }
    return r.value;
  };
  const build = c.buildAsync();
  await new Promise((ok) => setTimeout(ok, 50));
  await lists.refresh(l.id);
  go();
  await build;
  lists.packSteps = real; lists._keepPack = keep;
  assert.ok(changed > 0 || c.items.some((x) => x.n === 'Film One'), 'not left with a film the list no longer has');
  clearTimeout(lists._releaseTimer);
});

test('tidied category names switched off and on again: the categories follow at the next build', () => {
  const S = {}, items = [{ name: 'EN - Film (2001)', type: 'movie', url: 'http://p/movie/u/p/1.mkv', group: '|EN| VOD ACTION' }];
  const c = new Catalog({ lists: { all: () => [{ id: 'A', enabled: true, type: 'folder' }], parsed: new Map([['A', { items }]]) }, epg: epg0, getSettings: () => S });
  const g = () => { c.build(); return c.items[0].g; };
  const tidy = g();
  S.tidyGroups = false;
  const plain = g();
  assert.notStrictEqual(plain, tidy);
  S.tidyGroups = true;
  assert.strictEqual(g(), tidy);
});

test('“Show 1x03” and “Show S01E01E02” are episodes; films called “10x10” or “Toyota 4x4” are films', async () => {
  const E = (name, u = 'v') => `#EXTINF:1500 group-title="EN | X",${name}\nhttp://q/${u}/${encodeURIComponent(name)}.mkv\n`;
  const N = [E('EN - The Show 1x03'), E('EN - The Show 1x13 - The Name'), E('The Show S01E01E02 - Both of Them'), E('The Show S02E01-E02'), E('24 1x01'), E('CSI - 1x02 - Cool Change'), E('Other 1x3', 'series'),
    E('EN - 10x10 (2018)'), E('EN - 8x10 Tasveer'), E('Toyota 4x4'), E('EN - Love 10x10 (2018)'), E('Clip 1920x1080'), E('2x4 (1997)')];
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }) });
  await lists.add({ type: 'file', name: 'F', fileName: 'f.m3u' }, Buffer.from('#EXTM3U\n' + N.join('')));
  const c = new Catalog({ lists, epg: epg0, getSettings: () => ({}) });
  c.build();
  clearTimeout(lists._releaseTimer);
  assert.deepStrictEqual(c.items.filter((x) => x.t === 'episode').map((x) => [x.show, x.s, x.e, x.et]), [['The Show', 1, 3, ''], ['The Show', 1, 13, 'The Name'], ['The Show', 1, 1, 'Both of Them'], ['The Show', 2, 1, 'E01–E02'], ['24', 1, 1, ''], ['CSI', 1, 2, 'Cool Change'], ['Other', 1, 3, '']]);
  assert.strictEqual(c.items.filter((x) => x.t === 'movie').length, 6);
});

test('TMDB’s saved details read behind: what’s asked for, changed or written meanwhile stays, and a file that can’t be read isn’t written over', async (t) => {
  const { ShardedJson, shardOf } = require('../lib/store');
  const dir = tmp();
  let s = new ShardedJson(dir, { delay: 5 });
  t.after(() => ShardedJson.all.clear());
  for (let i = 0; i < 600; i++) s.data.m['k' + i] = { n: i };
  await s.flush(); ShardedJson.all.delete(s);
  const real = fs.promises.readFile, realSync = fs.readFileSync, warn = console.warn;
  t.after(() => { fs.promises.readFile = real; fs.readFileSync = realSync; console.warn = warn; });
  console.warn = () => {};
  let open = 0, most = 0, sync = 0, go;
  const gate = new Promise((ok) => { go = ok; });
  const bad = path.join(dir, shardOf('k7').toString(16).padStart(2, '0') + '.json');
  const busy = (f) => { if (String(f) === bad) throw Object.assign(new Error('EBUSY: busy'), { code: 'EBUSY' }); };
  fs.promises.readFile = async (f, ...a) => { open++; most = Math.max(most, open); try { const x = await real(f, ...a); await gate; busy(f); return x; } finally { open--; } };
  fs.readFileSync = (f, ...a) => { if (String(f).startsWith(dir)) { sync++; busy(f); } return realSync(f, ...a); };
  s = new ShardedJson(dir, { delay: 5, lazy: true });
  assert.strictEqual(sync, 0, 'nothing read while everyone waits');
  const all = s.warm(8);
  assert.strictEqual(s.warm(8), all, 'asked twice: one reading');
  await new Promise((ok) => setTimeout(ok, 20));
  assert.strictEqual(most, 8, 'side by side');
  // Meanwhile (the files are all still on their way): one looked at, one changed, one new, one taken out — and saved.
  const free = (k) => shardOf(k) !== shardOf('k7');
  const [a, b, c] = ['k1', 'k2', 'k3', 'k4', 'k5'].filter(free);
  assert.deepStrictEqual(s.data.m[a], { n: +a.slice(1) });
  s.data.m[b] = { n: 'new' };
  delete s.data.m[c];
  await s.flush();
  s.data.m['fresh'] = 1;
  go();
  await all;
  assert.deepStrictEqual([s.data.m[b], c in s.data.m, s.data.m.fresh], [{ n: 'new' }, false, 1], 'what was read before the change doesn’t come back');
  assert.ok(Object.keys(s.data.m).filter((k) => free(k)).length > 550);
  // The piece that was busy: something new in it isn't saved over it.
  const was = realSync(bad, 'utf8');
  s.data.m.k7 = { n: 'x' };
  await s.flush();
  s.flushNow();
  assert.strictEqual(realSync(bad, 'utf8'), was);
  ShardedJson.all.delete(s);
  fs.promises.readFile = real; fs.readFileSync = realSync;
  s = new ShardedJson(dir);
  assert.deepStrictEqual([s.data.m[b], c in s.data.m, s.data.m.k7, Object.keys(s.data.m).length], [{ n: 'new' }, false, { n: 7 }, 600]);
});

test('a list’s refresh and a series’ page leave nobody waiting for the disk', async (t) => {
  const d = { live: [{ stream_id: 1, name: 'News One', category_id: '3' }], vod: [], series: [] };
  const lists = new Lists({ dir: tmp(), media: {}, getSettings: () => ({ userAgent: 'x' }) });
  const l = await lists.add({ type: 'xtream', name: 'P', server: await provider(t, d), username: 'u', password: 'p' });
  const names = ['readFileSync', 'writeFileSync', 'copyFileSync', 'renameSync', 'existsSync'], real = names.map((n) => fs[n]), seen = [];
  t.after(() => names.forEach((n, i) => { fs[n] = real[i]; }));
  names.forEach((n, i) => { fs[n] = (f, ...a) => { if (String(f).startsWith(lists.dir)) seen.push(n + ' ' + path.basename(String(f))); return real[i](f, ...a); }; });
  let running = 0;
  const ask = lists._xtRefreshBeside.bind(lists);
  lists._xtRefreshBeside = (...a) => { running = JSON.parse(real[0](path.join(lists.dir, 'lists.json'), 'utf8')).lists[0].status.running; seen.length = 0; return ask(...a); };
  await lists.refresh(l.id);
  assert.ok(running, 'on disk that it had begun, before anything of it runs');
  let asked = 0;
  const get = () => lists._xtCached(lists.get(l.id), 's5', 60e3, async () => { asked++; return { info: {}, episodes: { 1: [] } }; });
  await get(); await get();
  assert.strictEqual(asked, 1, 'kept');
  assert.deepStrictEqual(seen, []);
  assert.deepStrictEqual(fs.readdirSync(path.join(lists.dir, 'xt')), [`${l.id}-s5.json`]);
});

test('the saved catalogue: pieces unpacked ahead come in order, and a cut or damaged file is still refused', async () => {
  const catsnap = require('../lib/catsnap');
  const f = path.join(tmp(), 'c.snap'), items = Array.from({ length: 9001 }, (_, i) => ({ k: 'k' + i, t: 'movie', n: 'Film ' + i }));
  await catsnap.save(f, { v: 1, a: 1 }, items, [{ x: 1 }, { x: 2 }]);
  const buf = await catsnap.read(f);
  for (const from of [f, buf, Promise.resolve(buf)]) {
    const s = await catsnap.load(from);
    assert.deepStrictEqual([s.items, s.extras, s.head], [items, [{ x: 1 }, { x: 2 }], { v: 1, a: 1, count: 9001 }]);
  }
  for (const cut of [buf.length - 1, buf.length - 30, buf.length >> 1, 40]) await assert.rejects(catsnap.load(buf.subarray(0, cut)), /cut short|incomplete/);
  assert.strictEqual(await catsnap.read(f + 'x'), null);
  assert.strictEqual(await catsnap.load(null), null);
  // Put back in place: names are found at once, also before their index is made.
  const c = fixed([]);
  c.restore(items, { version: 'v' });
  assert.deepStrictEqual(c.findTitle('Film 77'), ['k77']);
});
