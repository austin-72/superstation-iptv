'use strict';
// 3.0.10: the server's memory, and the moments it didn't answer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { Epg } = require('../lib/epg');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310m-'));
const lib = (f) => JSON.stringify(path.join(__dirname, '..', 'lib', f));
/** Runs code in a node of its own that can clean up memory (gc) → what it printed, as JSON. */
const alone = (code) => JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', code], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').pop());

const H = 3600e3, T0 = Math.floor(Date.now() / H) * H;
/** A guide: channels c0…, each with `n` programmes of `len` hours from `from` hours on. */
const guide = (chans, n, len, from, tag) => ({
  channels: Object.fromEntries(chans.map((c) => [c, { names: ['Name ' + c], icon: '' }])),
  programmes: Object.fromEntries(chans.map((c) => [c, Array.from({ length: n }, (_, i) => ({ s: T0 + (from + i * len) * H, e: T0 + (from + (i + 1) * len) * H, t: `${tag} ${c} ${i % 5}`, d: 'what it is about '.repeat(4) + (i % 5), c: ['Drama', 'Crime'] }))])),
});
const all = (epg) => JSON.stringify([[...epg.idx.programmes], [...epg.idx.channels], [...epg.idx.names], [...epg.idx.lower], [...epg.idx.withProgs]]);

test('a guide fetched: the guides are put together in slices, and only the channels it has are merged again', async () => {
  const dir = tmp(), chans = Array.from({ length: 1500 }, (_, i) => 'c' + i);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(guide(chans, 40, 1, 0, 'A')));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(guide(chans, 40, 3, -9, 'B')));
  fs.writeFileSync(path.join(dir, 'x.json'), JSON.stringify(guide(chans.slice(0, 200), 10, 1, 50, 'X')));
  const epg = new Epg(dir, { background: true });
  epg.setOrder(['x', 'a', 'b']);
  epg.load(); await epg.ready;
  assert.ok(epg.has('c7') && epg.idx.programmes.get('c7').length > 50, 'both guides’ listings');
  const before = epg.idx;
  // (x has nothing for c900 on: what a and b have for it is as it was.)
  epg.setSource('x', guide(chans.slice(0, 200), 10, 1, 60, 'new'), { soon: true });
  clearTimeout(epg._soonT);
  let told = 0, turns = 0, making = true;
  // (A slow computer: every look at the clock is 20 ms later, so each step is a slice of its own.)
  const clock = Date.now; let now = clock(); Date.now = () => (now += 20);
  epg.onChange = () => { told++; };
  const count = () => { if (making) { turns++; setImmediate(count); } };
  setImmediate(count);
  try {
    const done = epg.rebuildLater();
    assert.strictEqual(epg.idx, before, 'the one in use stays meanwhile');
    assert.strictEqual(epg.rebuildLater(), done, 'one at a time');
    await done;
  } finally { making = false; Date.now = clock; }
  assert.ok(turns >= 10, `others got their turn (${turns})`);
  assert.strictEqual(told, 1);
  assert.strictEqual(epg.idx.programmes.get('c900'), before.programmes.get('c900'), 'not merged again');
  assert.ok(epg.idx.programmes.get('c7').some((p) => /^new/.test(p.t)));
  // The same as made at once from the same files.
  await epg._writes.get('x');
  const once = new Epg(dir, {});
  once.setOrder(['x', 'a', 'b']);
  assert.strictEqual(all(epg), all(once));
});

test('a guide that changes while they are put together is in the result', async () => {
  const epg = new Epg(tmp(), { background: true });
  epg.load(); await epg.ready;
  const chans = Array.from({ length: 3000 }, (_, i) => 'c' + i);
  epg.setSource('a', guide(chans, 10, 1, 0, 'A'), { soon: true });
  epg.setSource('b', guide(chans, 10, 2, 5, 'B'), { soon: true });
  clearTimeout(epg._soonT);
  const done = epg.rebuildLater();
  await new Promise((r) => setImmediate(r));
  epg.setSource('a', guide(['c1'], 3, 1, 0, 'late'), { soon: true });
  clearTimeout(epg._soonT);
  await done;
  assert.strictEqual(epg.idx.programmes.get('c1')[0].t, 'late c1 0');
  assert.strictEqual(epg.idx.programmes.get('c2').length, 10, 'and what the older one had is gone');
  await Promise.all([...epg._writes.values()]);
});

test('one channel newly used: only its listings are read back, the others stay as they are', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(guide(['one', 'two', 'three'], 5, 1, 0, 'A')));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(guide(['two', 'four'], 5, 1, 9, 'B')));
  const epg = new Epg(dir, { offsets: { b: 1 } });
  await epg.useOnly(['one', 'two']);
  assert.strictEqual(epg.idx.programmes.has('three'), false);
  const one = epg.sources.get('a').programmes.one;
  await epg.useOnly(['one', 'four']);
  assert.strictEqual(epg.sources.get('a').programmes.one, one, 'not read again');
  assert.deepStrictEqual([...epg.idx.programmes.keys()], ['one', 'four']);
  assert.strictEqual(epg.idx.programmes.get('four')[0].s, T0 + 10 * H, 'with the guide’s offset');
  assert.deepStrictEqual(Object.keys(epg.sources.get('b').programmes), ['four'], 'and what isn’t used any more goes');
  await epg._keepSaved;
});

test('what a guide says again and again is in memory once', async () => {
  const mb = alone(`
    const { Readable } = require('stream'), { parseXMLTV } = require(${lib('xmltv.js')}), { readGuideAsync } = require(${lib('guidefile.js')});
    const line = (i) => '<programme start="' + (20300101000000 + (i % 24) * 10000) + ' +0000" stop="20300102000000 +0000" channel="c' + (i % 500) + '"><title>The same film</title><desc>' + 'About this film. '.repeat(60) + (i % 7) + '</desc><category>Drama</category><category>Crime</category></programme>';
    const xml = '<tv>' + Array.from({ length: 20000 }, (_, i) => line(i)).join('') + '</tv>';
    (async () => {
      gc(); const a = process.memoryUsage().heapUsed;
      const g = await parseXMLTV(Readable.from([Buffer.from(xml)]));
      gc(); const b = process.memoryUsage().heapUsed;
      const buf = Buffer.from(JSON.stringify({ channels: g.channels, programmes: g.programmes }));
      const same = g.programmes.c0[0].c === g.programmes.c1[0].c;
      gc(); const c = process.memoryUsage().heapUsed;
      const f = await readGuideAsync(buf, null);
      gc(); const d = process.memoryUsage().heapUsed;
      console.log(JSON.stringify({ parsed: (b - a) / 1048576, read: (d - c) / 1048576, same, n: g.programmeCount, eq: JSON.stringify(f.programmes) === JSON.stringify(g.programmes), d: g.programmes.c3[0].d.length }));
    })();`);
  assert.strictEqual(mb.n, 20000);
  assert.ok(mb.eq && mb.same && mb.d > 1000);
  assert.ok(mb.parsed < 8, `${mb.parsed.toFixed(1)} MB for 20,000 programmes with the same few descriptions`); // (over 20 before)
  assert.ok(mb.read < 8, `read from its file: ${mb.read.toFixed(1)} MB`);
});

const { ShardedJson } = require('../lib/store');
const { Tmdb } = require('../lib/tmdb');
const files = (dir) => fs.readdirSync(dir).filter((f) => /^[0-9a-f]{2}\.json$/.test(f)).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
const episodes = (i) => ({ id: i, at: 1000 + i, s: { 1: { 1: ['One “é” ' + i, 'plot '.repeat(80), '', '2020-01-01', 40, 7.5], 2: ['Two', '', '', '', 0, 0] } }, nx: null, end: 1, ls: [1], ...(i % 3 ? {} : { miss: 1 }) });

test('episode details are kept compressed: the same answers, the same files, and changes are kept', async (t) => {
  const dir = tmp(), D = path.join(dir, 'meta-eps');
  t.after(() => ShardedJson.all.clear());
  const w = new ShardedJson(D, { delay: 5 });
  for (let i = 0; i < 400; i++) w.data.m['s' + i] = episodes(i);
  await w.flush(); ShardedJson.all.delete(w);
  const before = files(D);
  const tm = new Tmdb({ dataDir: dir, getKey: () => 'k', base: 'http://127.0.0.1:1' }), eps = tm.eps;
  assert.deepStrictEqual(eps.data.m.s5, episodes(5), 'asked for before they are read');
  await eps.warm();
  await eps._zipLoose();
  assert.strictEqual(eps.count(), 400);
  for (const k of ['s0', 's5', 's399']) assert.ok(Buffer.isBuffer(eps._raw[k].b), k + ' is compressed');
  for (let i = 0; i < 400; i++) assert.deepStrictEqual(eps.data.m['s' + i], episodes(i));
  assert.ok(eps._open.size <= 30);
  assert.strictEqual(eps.data.m.s399, eps.data.m.s399, 'the same object while it’s in use');
  assert.strictEqual(eps.data.m.nope, undefined);
  assert.strictEqual('s7' in eps.data.m, true); assert.strictEqual('nope' in eps.data.m, false);
  assert.deepStrictEqual([eps.brief('s3'), eps.brief('s4'), eps.brief('nope')], [{ at: 1003, miss: true, s: true, n: 2 }, { at: 1004, miss: false, s: true, n: 2 }, undefined]);
  assert.deepStrictEqual(Object.entries(eps.data.m).length, 400);
  // Every piece written again: byte for byte what it was.
  for (let i = 0; i < 64; i++) eps.dirty.add(i);
  await eps.flush();
  assert.deepStrictEqual(files(D), before);
  // Changed, dropped, moved: what's read after a restart.
  eps.data.m.s1 = episodes(900); eps.data.m.new = eps.data.m.s2; delete eps.data.m.s3;
  assert.deepStrictEqual(eps.data.m.s1, episodes(900)); assert.strictEqual(eps.brief('s1').at, 1900);
  await eps.flush(); await eps._zipLoose();
  assert.deepStrictEqual(eps.data.m.s1, episodes(900));
  const again = new ShardedJson(D);
  assert.deepStrictEqual([again.data.m.s1, again.data.m.new, again.data.m.s2, 's3' in again.data.m, again.count()], [episodes(900), episodes(2), episodes(2), false, 400]);
});

test('details of titles that aren’t in the catalogue are put away, and there when asked for', async (t) => {
  const dir = tmp(), D = path.join(dir, 'meta');
  t.after(() => ShardedJson.all.clear());
  const of = (i) => ({ tmdb: i, title: 'Film ' + i, plot: 'about it '.repeat(30) + i, kw: ['a long keyword', 'another keyword'], y: 2000, ol: 'en' });
  const w = new ShardedJson(D, { delay: 5 });
  for (let i = 0; i < 3000; i++) w.data.m['m' + i] = of(i);
  await w.flush(); ShardedJson.all.delete(w);
  const before = files(D);
  const { meta } = new Tmdb({ dataDir: dir, getKey: () => 'k', base: 'http://127.0.0.1:1' });
  assert.strictEqual(await meta.park(() => true), 0, 'not before they are all read');
  await meta.warm(8);
  const used = (k) => +k.slice(1) < 1000;
  const n = await meta.park(used);
  assert.ok(n > 1800 && n <= 2000, `${n} put away`);
  assert.strictEqual(Object.values(meta._raw).filter((v) => v.b).length, n);
  assert.strictEqual(meta._raw.m5.title, 'Film 5', 'those in use stay as they are');
  for (let i = 0; i < 64; i++) meta.dirty.add(i);
  await meta.flush();
  assert.deepStrictEqual(files(D), before, 'the files as before');
  // Back in the lists: the same details, which can be changed in place as ever, and are kept.
  const m = meta.data.m.m2500;
  assert.deepStrictEqual(m, of(2500));
  m.im = 'tt1'; meta.touch('m2500');
  await meta.park(used);
  assert.strictEqual(meta.data.m.m2500, m, 'asked for once: not put away again');
  await meta.flush();
  const again = new ShardedJson(D);
  assert.deepStrictEqual(again.data.m.m2500, { ...of(2500), im: 'tt1' });
  for (let i = 0; i < 3000; i++) if (i !== 2500) assert.deepStrictEqual(meta.data.m['m' + i], of(i));
});

test('TMDB’s details as objects only where they are used: half the memory and less', async () => {
  const dir = tmp();
  const mb = alone(`
    const { ShardedJson } = require(${lib('store.js')}), { Tmdb } = require(${lib('tmdb.js')}), path = require('path');
    const D = ${JSON.stringify(dir)}, x = (i, n) => { let s = ''; for (let j = 0; s.length < n; j++) s += ((i * 7919 + j * 104729) % 9973).toString(36) + ' '; return s; };
    (async () => {
      const a = new ShardedJson(path.join(D, 'meta'), { delay: 5 }), b = new ShardedJson(path.join(D, 'meta-eps'), { delay: 5 });
      for (let i = 0; i < 8000; i++) a.data.m['m' + i] = { tmdb: i, plot: x(i, 300), cast: x(i + 1, 120), kw: Array.from({ length: 12 }, (_, j) => 'a keyword of films ' + (i + j) % 200), co: ['Some Pictures Company ' + i % 50] };
      for (let i = 0; i < 800; i++) { const s = { 1: {} }; for (let e = 0; e < 25; e++) s[1][e] = ['Title ' + e, x(i + e, 250), 'https://image.tmdb.org/t/p/w300/' + x(e, 20), '2020-01-01', 40, 7]; b.data.m['s' + i] = { id: i, at: 1, s }; }
      await a.flush(); await b.flush(); ShardedJson.all.clear(); a.data = b.data = a._raw = b._raw = null;
      const base = () => { gc(); gc(); const m = process.memoryUsage(); return m.heapUsed + m.external; };
      const t = new Tmdb({ dataDir: D, getKey: () => 'k', base: 'http://127.0.0.1:1' });
      const m0 = base(); await t.meta.warm(8); if (t.meta.park) await t.meta.park((k) => +k.slice(1) < 4000); const m1 = base();
      await t.eps.warm(); if (t.eps._zipLoose) await t.eps._zipLoose(); const m2 = base();
      console.log(JSON.stringify({ meta: (m1 - m0) / 1048576, eps: (m2 - m1) / 1048576 })); process.exit();
    })();`);
  assert.ok(mb.meta < 6, `8,000 titles' details: ${mb.meta.toFixed(1)} MB`); // (10 before)
  assert.ok(mb.eps < 5, `800 series' episodes: ${mb.eps.toFixed(1)} MB`); // (9 before)
});

test('a list’s items kept from one build to the next are kept compressed, and make the same catalogue', async () => {
  const { Lists } = require('../lib/lists'), { Catalog } = require('../lib/catalog');
  const dir = tmp(), n = 3000;
  fs.mkdirSync(path.join(dir, 'lists'), { recursive: true });
  const vod = Array.from({ length: n }, (_, i) => ({ num: i + 1, name: `EN - Фильм Dark River ${i} (20${10 + (i % 10)})`, stream_type: 'movie', stream_id: i + 1, stream_icon: `http://p/${i}.jpg`, rating: '6.1', added: '1600000000', category_id: '1', container_extension: 'mkv' }));
  fs.writeFileSync(path.join(dir, 'lists', 'L.json'), JSON.stringify({ info: { user_info: { auth: 1 } }, cats: { live: [], vod: [{ category_id: '1', category_name: 'EN - DRAMA' }], series: [] }, live: [], vod, series: [], fetchedAt: 1 }));
  fs.writeFileSync(path.join(dir, 'lists', 'lists.json'), JSON.stringify({ lists: [{ id: 'L', type: 'xtream', name: 'L', enabled: true, server: 'http://p', username: 'u', password: 'p', status: { ok: true, at: 1 } }], guides: [] }));
  const make = async (packed) => {
    const lists = new Lists({ dir: path.join(dir, 'lists'), media: null, getSettings: () => ({}) });
    const cat = new Catalog({ lists, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ defaultLangs: [] }) });
    if (packed) { lists.itemOpts = () => cat.itemOpts(); cat.splitList = () => ({}); lists.fromSnapshot({ L: {} }); } else await lists.loadSavedAsync();
    await cat.buildAsync(); clearTimeout(lists._releaseTimer);
    return { lists, cat };
  };
  const a = await make(true), b = await make(false);
  assert.strictEqual(a.cat.items.length, n);
  const plain = (c) => c.items.map((it) => JSON.stringify([it.k, it.n, it.y, it.u, it.lg, it.g, it.r, it.logo]));
  assert.deepStrictEqual(plain(a.cat), plain(b.cat));
  const kept = a.lists.packs.get('L').bytes, whole = Buffer.byteLength(JSON.stringify(a.cat.items));
  assert.ok(kept < whole / 4, `${kept} bytes kept of ${whole}`); // (about as many as that before)
  const items = plain(a.cat);
  a.cat._builtAt = 0; await a.cat.buildAsync(); clearTimeout(a.lists._releaseTimer); // (from what's kept)
  assert.deepStrictEqual(plain(a.cat), items);
});

test('the people to search for take half the memory, and are found as before', async () => {
  const r = alone(`
    const S = require('fs').readFileSync(${JSON.stringify(path.join(__dirname, '..', 'server.js'))}, 'utf8'), { Catalog } = require(${lib('catalog.js')});
    const src = S.slice(S.indexOf('const TRANSLIT = {'), S.indexOf('const qnorm = ')) + /const qnorm = .*\\n/.exec(S)[0];
    const items = Array.from({ length: 6000 }, (_, i) => ({ k: 'm' + i, t: i % 9 ? 'movie' : 'show', n: 'Film ' + i, y: 1950 + i % 70, cast: Array.from({ length: 6 }, (_, j) => 'Given' + (i * 6 + j) + ' Name' + (i * 5 + j)).join(', ') }));
    Object.assign(items[0], { cast: 'Paul Newman, Zoë Kravitz, Jean-Paul Belmondo, ZOË KRAVITZ', dir: 'Rob Paulsen' }); Object.assign(items[9], { cast: 'Adrian Paul', dir: 'Paul Newman' });
    const by = new Map(items.map((i) => [i.k, i])), cat = { version: '1', items, get: (k) => by.get(k), filterFor: () => ({ test: () => true }) };
    const [index, hits, q] = new Function('Catalog', 'catalog', 'tmdb', 'detailsIn', 'let peopleIdx = null, peopleBuilding = null;' + src + ';return [peopleIndex, peopleHits, qnorm];')(Catalog, cat, { meta: { data: { m: {} } } }, Promise.resolve());
    (async () => {
      gc(); gc(); const a = process.memoryUsage().heapUsed;
      const x = await index();
      gc(); gc(); const each = (process.memoryUsage().heapUsed - a) / x.people.size;
      const f = (s, role, n) => hits(x, {}, q(s), role || '', n || 9).map((h) => [h.name, h.role, h.cast, h.dir]);
      console.log(JSON.stringify({ n: x.people.size, each, zoe: f('zoë'), paul: f('paul').map((h) => h[0]), dir: f('paul', 'dir').map((h) => h[0]), bel: f('jean bel'), pa: f('pau').map((h) => h[0]), no: f('aul') }));
    })();`);
  assert.ok(r.n > 35000, `${r.n} people`);
  assert.ok(r.each < 600, `${Math.round(r.each)} bytes each`); // (760 before)
  assert.deepStrictEqual(r.zoe, [['Zoë Kravitz', 'cast', ['m0'], []]]);
  assert.deepStrictEqual(r.paul.slice().sort(), ['Adrian Paul', 'Jean-Paul Belmondo', 'Paul Newman', 'Rob Paulsen']);
  assert.strictEqual(r.paul[3], 'Rob Paulsen', 'the whole word first');
  assert.deepStrictEqual(r.dir, ['Paul Newman', 'Rob Paulsen']);
  assert.deepStrictEqual(r.bel, [['Jean-Paul Belmondo', 'cast', ['m0'], []]]);
  assert.deepStrictEqual(r.pa, [], 'three letters: whole words only');
  assert.deepStrictEqual(r.no, []);
});

test('reading a guide that comes in faster than it’s read lets others in', async () => {
  const { Readable } = require('stream'), { parseXMLTV } = require('../lib/xmltv');
  const one = (i) => `<programme start="20300101000000 +0000" stop="20300101010000 +0000" channel="c${i % 50}"><title>T ${i}</title><desc>${'about it '.repeat(30)}</desc></programme>`;
  const xml = Buffer.from('<tv>' + Array.from({ length: 24000 }, (_, i) => one(i)).join('') + '</tv>');
  // (As a download is: pieces that are all there already.)
  const pieces = []; for (let i = 0; i < xml.length; i += 16384) pieces.push(new Uint8Array(xml.subarray(i, i + 16384)));
  const body = new ReadableStream({ start(c) { for (const p of pieces) c.enqueue(p); c.close(); } });
  let last = performance.now(), worst = 0, on = true;
  const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) setImmediate(tick); };
  setImmediate(tick);
  const t = performance.now();
  const g = await parseXMLTV(Readable.fromWeb(body));
  const took = performance.now() - t; on = false;
  worst = Math.max(worst, performance.now() - last);
  assert.strictEqual(g.programmeCount, 24000);
  assert.ok(worst < took / 3, `nobody was let in for ${Math.round(worst)} of ${Math.round(took)} ms`);
});
