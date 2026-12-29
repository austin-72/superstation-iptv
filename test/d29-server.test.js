'use strict';
// 3.2.0: how the server feels while it works — long jobs take turns, one slice at a time, behind whoever waits for an answer.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const path = require('path');
const lib = (f) => JSON.stringify(path.join(__dirname, '..', 'lib', f));
/** Runs code in a node of its own (lib/turns.js is one line for the whole process) → what it printed last, as JSON. */
const alone = (code) => JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', code], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').pop());

test('jobs take turns: one slice in each round of the event loop, however many are going', () => {
  const r = alone(`const turns = require(${lib('turns.js')});
    let round = 0, going = 4; const at = [];
    (function count() { round++; if (going) setImmediate(count); })();
    const job = async (n) => { for (let i = 0; i < 10; i++) { await turns.back(); at.push([round, n]); } going--; };
    Promise.all([job('a'), job('b'), job('c'), job('d')]).then(() => console.log(JSON.stringify(at)));`);
  assert.strictEqual(r.length, 40);
  assert.strictEqual(new Set(r.map((x) => x[0])).size, 40, 'never two in one round');
  assert.deepStrictEqual(r.slice(0, 8).map((x) => x[1]).join(''), 'abcdabcd', 'each in its turn');
});

// (By a clock of its own: how long things take is what's looked at, and the computer running the tests may be busy.)
const CLOCK = `let over = false, now = 1e6, was = 0; const timers = []; Date.now = () => now;
  global.setTimeout = (f, ms) => { timers.push({ at: now + (ms || 0), f }); };
  (function tick() { if (now === was && timers.length) now = Math.max(now, Math.min(...timers.map((t) => t.at))); was = now; for (const t of timers.splice(0)) if (t.at <= now) t.f(); else timers.push(t); if (!over) setImmediate(tick); })();`;

test('what a page waits for goes first, and the server’s own work still gets a slice now and then', () => {
  const r = alone(`${CLOCK} const turns = require(${lib('turns.js')});
    let page = false; turns.setPage(() => page);
    const at = [], next = (p) => { page = p; const t = turns.next(); page = false; return t; };
    const p = (async () => { for (let i = 0; i < 30; i++) { await next(true); at.push('p'); now += 8; } })();
    const o = (async () => { for (let i = 0; i < 6; i++) { await turns.back(); at.push('o'); now += 8; } })();
    Promise.all([p, o]).then(() => { over = true; console.log(JSON.stringify(at.join(''))); });`);
  assert.match(r, /^p{5,8}(op{5,8}){3}/, r);
  assert.strictEqual(r.length, 36);
});

test('a request that has just come in is answered before the next slice; one that waits for something else isn’t waited for', () => {
  const r = alone(`${CLOCK} const turns = require(${lib('turns.js')});
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = {};
    const first = async (res) => { turns.came(res); const t = now; await turns.back(); return now - t; };
    (async () => {
      out.none = await first({ headersSent: true });
      out.gone = await first({ destroyed: true });
      const quick = { headersSent: false }; setTimeout(() => { quick.headersSent = true; }, 15);
      out.quick = await first(quick);
      out.slow = await first({ headersSent: false }); // (never answered)
      await wait(turns.FRESH);
      const t = now; await turns.back(); out.old = now - t;
      turns.setPage(() => true); // (what a page waits for: only a breath between two slices, for another that has just come in)
      turns.came({ headersSent: false }); const u = now; await turns.next(); await turns.next(); out.page = now - u;
      over = true; console.log(JSON.stringify({ ...out, give: turns.GIVE }));
    })();`);
  assert.deepStrictEqual([r.none, r.gone], [0, 0]);
  assert.ok(r.quick >= 15 && r.quick <= 18, JSON.stringify(r));
  assert.ok(r.slow >= r.give - 3 && r.slow <= r.give + 3, 'waited, but got its slice all the same: ' + JSON.stringify(r));
  assert.strictEqual(r.old, 0, 'a request older than a moment is waiting for something else: ' + JSON.stringify(r));
  assert.ok(r.page >= 30 && r.page <= 36, 'a breath before each of the two: ' + JSON.stringify(r));
});

test('the catalogue is put together the same in turns as in one go, and while requests keep coming in', async () => {
  const { Catalog } = require('../lib/catalog'), turns = require('../lib/turns');
  const items = [];
  for (let i = 0; i < 3000; i++) {
    items.push({ name: `EN - Film ${i % 1400} (${2000 + (i % 3)})`, type: 'movie', url: `http://p/movie/u/p/${i}.mp4`, group: 'EN | Drama', tmdb: i % 5 ? '' : String(i % 1400) });
    if (i % 3 === 0) items.push({ name: `US| Station ${i % 300}`, type: 'live', url: `http://p/live/u/p/${i}.ts`, group: i % 2 ? 'US | News' : 'News', tvgId: 's' + (i % 300) });
    if (i % 4 === 0) items.push({ name: `Show ${i % 700}${i % 8 ? '' : ' - The Series'}`, type: 'show', url: '', group: 'Series', tmdb: String(9000 + (i % 700)), xt: { kind: 'series', id: i } });
  }
  const make = () => new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items, epgUrls: [] }]]) }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ hiddenGroups: [], hiddenKeys: [], groupRules: [] }) });
  const a = make(), b = make();
  a.build();
  let on = true, held = 0;
  const came = setInterval(() => { turns.came({ headersSent: false }); held++; }, 5);
  try { await b.buildAsync(5); } finally { on = false; clearInterval(came); }
  assert.ok(held > 0 && !on);
  assert.deepStrictEqual(b.items, a.items);
  assert.deepStrictEqual([...b.renamed], [...a.renamed]);
  assert.ok(a.items.length < items.length, 'copies put together');
});

test('which titles TMDB’s charts are, and the names a child’s guide goes by: the same made a little at a time', async () => {
  const { Trending } = require('../lib/smartcats'), { Catalog } = require('../lib/catalog');
  const items = Array.from({ length: 9000 }, (_, i) => ({ k: 'k' + i, t: i % 3 ? 'movie' : 'show', n: i % 3 ? `Film ${i}` : `Show ${i % 900}`, tmdb: String(i % 4000), c: i % 2 ? 'TV-G' : 'TV-MA', lg: ['en'] }))
    .concat(Array.from({ length: 50 }, (_, i) => ({ k: 'l' + i, t: 'live', n: `24/7 Show ${i * 3}`, kids: true, lg: ['en'] })));
  const cat = { version: '1.a', items }, tmdb = { map: { data: { m: { k1: { id: 77 }, k2: { none: 1 } } } }, mapCount: 2 };
  const one = new Trending({ tmdb, catalog: () => cat }), two = new Trending({ tmdb, catalog: () => cat });
  one._index();
  const p = two.prepare();
  assert.strictEqual(two.prepare(), p, 'one at a time');
  await p;
  assert.deepStrictEqual([...two.idx.m], [...one.idx.m]);
  const was = two.idx;
  assert.strictEqual(two._index(), was, 'and used as it is');
  cat.version = '2.b'; cat.items = items.slice(100);
  await two.prepare();
  assert.notStrictEqual(two.idx, was);
  assert.strictEqual(two.idx.m.get('movie1') && two.idx.m.get('movie1').includes('k1'), false);

  const c = new Catalog({ lists: { all: () => [], parsed: new Map() }, epg: null, getSettings: () => ({}) }), d = new Catalog({ lists: { all: () => [], parsed: new Map() }, epg: null, getSettings: () => ({}) });
  c.items = d.items = items; c.version = d.version = '3.c';
  await Catalog.runSliced(c.kidNameSteps());
  assert.deepStrictEqual(c._seriesNamed('show 3'), d._seriesNamed('show 3'));
  const kid = { id: 'p', kids: true, restrictions: { maxCert: 1 } }, chan = { k: 'x', t: 'live', n: 'Cartoons', kids: true }, list = [{ t: 'Show 3', s: 1, e: 2 }, { t: 'Show 6', s: 2, e: 3 }];
  assert.deepStrictEqual(c.grownOn(kid, chan, list), d.grownOn(kid, chan, list));
  assert.deepStrictEqual([...c._showNames.by], [...d._showNames.by]);
});

test('the saved catalogue a start begins with isn’t kept once another has taken its place', async () => {
  // (It stayed for as long as the server ran, held by what waits for ffmpeg: a hundred megabytes and more.)
  const fs = require('fs'), os = require('os'), { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29s-')), pre = path.join(dir, 'pre.js');
  const items = Array.from({ length: 200 }, (_, i) => ({ k: 'k' + i, t: 'movie', n: 'Film ' + i, g: 'Movies', lg: ['en'], u: `http://p/${i}.mp4`, src: 'gone' }));
  fs.mkdirSync(path.join(dir, 'data'));
  await require('../lib/catsnap').save(path.join(dir, 'data', 'catalog.snapshot'), { v: 1, sig: 'another', version: '1.a', lists: {} }, items);
  fs.writeFileSync(pre, `if (require('worker_threads').isMainThread) {
    const c = require(${lib('catsnap.js')}), load = c.load; let ref = null, n = 0;
    c.load = (...a) => load(...a).then((s) => { ref = new WeakRef(s.items); return s; });
    setInterval(() => { if (!ref) return; gc(); const there = ref.deref(); if (!there) { console.log('LET GO'); process.exit(0); } if (++n > 600) { console.log('KEPT'); process.exit(1); } }, 100);
  }`);
  const out = await new Promise((ok) => {
    let s = '';
    const p = spawn(process.execPath, ['--expose-gc', '-r', pre, path.join(__dirname, '..', 'server.js')], { env: { ...process.env, DATA_DIR: path.join(dir, 'data'), PORT: '0', HOST: '127.0.0.1', NO_FRONT: '1', NO_RESPAWN: '1', SITE_PASSWORD: 'x', TMDB_BASE: 'http://127.0.0.1:1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (d) => { s += d; }); p.stderr.on('data', (d) => { s += d; });
    p.on('exit', () => ok(s));
  });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.match(out, /with the saved catalogue: 200 items/);
  assert.match(out, /LET GO/, out.slice(-600));
});

test('picks a little old are shown at once, and new ones worked out meanwhile; not under other limits', async () => {
  const { Recs } = require('../lib/recs'), fs = require('fs'), os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd29srv-'));
  const it = { k: 'a', t: 'movie', n: 'The Lost Harbour', gn: ['Drama'], sc: [], lg: ['en'] }, limits = { sig: 'x' };
  const recs = new Recs({ dir, catalog: { version: '2.a', items: [it], get: (k) => (k === 'a' ? it : null), filterFor: () => ({ test: () => true, sig: limits.sig, langs: ['en'] }) }, userdata: { of: () => ({ data: { history: [], progress: {}, ratings: {}, list: [], hidden: [], impressions: {} } }) }, accounts: { profiles: [{ id: 'p' }], profile: () => ({ id: 'p' }) }, tmdb: null });
  const made = await recs.fresh('p'), later = [];
  const old = { ...made, version: '1', top: ['was'], at: Date.now() - 20 * 3600e3 };
  recs.touch = (pid) => later.push(pid);
  fs.writeFileSync(recs.file('p'), JSON.stringify(old));
  assert.deepStrictEqual([(await recs.fresh('p')).top, later], [['was'], ['p']], 'the ones of yesterday, at once');
  assert.notDeepStrictEqual((await recs.fresh('p', 0)).top, ['was'], 'asked for new ones: those');
  fs.writeFileSync(recs.file('p'), JSON.stringify(old)); limits.sig = 'y';
  assert.notDeepStrictEqual((await recs.fresh('p')).top, ['was'], 'other limits: never the old ones');
  limits.sig = 'x'; fs.writeFileSync(recs.file('p'), JSON.stringify({ ...old, at: Date.now() - 5 * 86400e3 }));
  assert.notDeepStrictEqual((await recs.fresh('p')).top, ['was'], 'days old: made again first');
  assert.strictEqual(later.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the films by name, got ready ahead: before the server’s other work as soon as a page waits for them', () => {
  const r = alone(`const turns = require(${lib('turns.js')}), { Kinds } = require(${lib('tvkinds.js')});
    let page = false; turns.setPage(() => page);
    const used = [], b = turns.back, p = turns.page; turns.back = (f) => { used.push('own'); return b(f); }; turns.page = (f) => { used.push('page'); return p(f); };
    const now = Date.now; let t = 0; Date.now = () => now() + (t += 1);
    const k = new Kinds(), items = Array.from({ length: 20000 }, (_, i) => ({ k: 'k' + i, t: 'movie', n: 'Film ' + i }));
    const a = k.films(items, '1', () => 20); setTimeout(() => { page = true; k.films(items, '1', () => 20); page = false; }, 0);
    a.then(() => console.log(JSON.stringify([used[0], used[used.length - 1], k.byName.size])));`);
  assert.deepStrictEqual(r, ['own', 'page', 20000]);
});
