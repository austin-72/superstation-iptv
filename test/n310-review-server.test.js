'use strict';
// 3.0.10: what a second look at that version's server changes found.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310r-'));
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the guide: channels linked while the first index is being made keep their listings; a guide that comes in as an index is put in place is in it', async () => {
  const { Epg } = require('../lib/epg');
  const now = Date.now(), dir = tmp(), progs = {}, channels = {};
  for (let i = 0; i < 3000; i++) { progs['c' + i] = [{ s: now - 1e6, e: now + 1e6, t: 'P' + i }]; channels['c' + i] = { names: ['Chan ' + i] }; }
  fs.writeFileSync(path.join(dir, 'g.json'), JSON.stringify({ channels, programmes: progs }));
  fs.writeFileSync(path.join(dir, 'keep.json'), '["c1","c2"]');
  const e = new Epg(dir, { background: true });
  e.load();
  while (!e.loaded) await new Promise((r) => setImmediate(r));
  await e.useOnly(['c1', 'c3']);
  await e.ready;
  assert.strictEqual((e.nowNext('c3').now || {}).t, 'P3');
  assert.strictEqual((e.nowNext('c1').now || {}).t, 'P1');
  assert.strictEqual(e.nowNext('c2').now, null);

  const f = new Epg(tmp(), { background: true });
  await f.load();
  const guide = (t) => f._trim({ channels: { x: { names: ['X'] } }, programmes: { x: [{ s: now - 1, e: now + 1e6, t }] } }, 'a');
  f.sources.set('a', guide('old'));
  // (The guides are looked at when the index is begun, and again when it's made: right after that another one comes in.)
  const real = f._inputs.bind(f);
  let n = 0, late = null;
  f._inputs = () => { const r = real(); if (++n === 2) Promise.resolve().then(() => { f.sources.set('a', guide('new')); late = f.rebuildLater(); }); return r; };
  await f.rebuildLater();
  await late;
  assert.strictEqual(f.nowNext('x').now.t, 'new');
});

test('what’s on now is compressed as it’s made: never the whole of it in one piece', async () => {
  const from = SERVER.indexOf("route('GET', '/api/epg/now'"), to = SERVER.indexOf("route('GET', '/api/epg/range'");
  const zlib = require('zlib'), Catalog = require('../lib/catalog').Catalog;
  const now = Date.now(), channels = [], list = [];
  for (let i = 0; i < 20; i++) list.push({ s: now - 60e3 + (i - 2) * 1800e3, e: now - 60e3 + (i - 1) * 1800e3, t: 'Programme ' + i, d: 'words '.repeat(60) });
  for (let i = 0; i < 1500; i++) channels.push({ k: 'k' + i, epg: 'e' + i });
  let handler = null, biggest = 0, made = 0;
  const realConcat = Buffer.concat;
  const route = (m, p, fn) => { handler = fn; };
  const sent = [];
  new Function('route', 'requireProfile', 'catalog', 'nowCache', 'nowMaking', 'Catalog', 'epgVisible', 'chanShift', 'epg', 'progOut', 'zlib', 'tvFilms', 'sendGz', SERVER.slice(from, to))(
    route, () => ({}), { version: 'v1', filterFor: () => ({ sig: 's' }) }, new Map(), new Map(), Catalog, () => { made++; return channels; }, () => 0, { range: () => list }, (x) => ({ ...x }), zlib, () => null,
    (req, res, raw, gz) => sent.push(gz && /gzip/.test(req.headers['accept-encoding'] || '') ? gz : raw));
  Buffer.concat = (l, n) => { const b = realConcat(l, n); biggest = Math.max(biggest, b.length); return b; };
  try {
    // (Two at once, then one that takes no gzip: made once, the same for all.)
    await Promise.all([handler({ headers: { 'accept-encoding': 'gzip' } }, {}, {}, new URLSearchParams(), {}), handler({ headers: { 'accept-encoding': 'gzip' } }, {}, {}, new URLSearchParams(), {})]);
  } finally { Buffer.concat = realConcat; }
  await handler({ headers: {} }, {}, {}, new URLSearchParams(), {});
  for (const i of [0, 1]) sent[i] = zlib.gunzipSync(sent[i]);
  assert.strictEqual(made, 1);
  assert.strictEqual(sent.length, 3);
  assert.ok(sent[0].equals(sent[1]) && sent[0].equals(sent[2]));
  assert.ok(sent[0].length > 5e6 && biggest < sent[0].length / 4, `${sent[0].length} bytes, ${biggest} in one piece`);
  const j = JSON.parse(sent[0]);
  assert.strictEqual(Object.keys(j.p).length, 1500);
  assert.deepStrictEqual(j.p.k1499.map((x) => [x.t, !!x.d]), list.map((x, i) => [x.t, i >= 2 && i < 9]));
});

test('what was saved in 3.0.9 is found again, whatever the versions since made of its name: also names both 3.0.9 and 3.0.10 read better, and episodes that were films', () => {
  const { Catalog } = require('../lib/catalog');
  // (name, kind, category, and the keys 3.0.9 gave: from its own code)
  const was = [
    ['(Re)Assignment 1995 REMUX', 'movie', 'EN| ACTION', ['R0wWCMae6Wp']],
    ['NF - (Re)Assignment', 'show', 'IN CINEMAS', ['2Qy81GzXP0R']],
    ['IT (1995) 4K', 'movie', 'IN CINEMAS', ['yJ1827SX6Ev']],
    ['Fargo S01 Ep03', 'series', 'EN| SERIES', ['YJhU9HRCZFr']],
    ['Lost Season 1 Episode 2', 'series', 'EN| SERIES', ['FMDEm2Ngp9F']],
    ['La Casa T01E03', 'series', '', ['CSqJ9w_7sWq']],
    ['Class of 1999 [S01E02]', 'series', 'EN| SERIES', ['sIM-ALEZEUt', 'bIxmciGe9nn']],
    ['(Re)Assignment (1995) S01E02', 'series', 'EN CARTELERA', ['82JlUzUZtsK', 'lJsCcqoV6Ob']],
    ['Heat 1995 BDRip AAC', 'movie', 'FRENCH MOVIES', ['5WwGif_i7SD']],
    ['ESPN HD 60FPS', 'live', 'US| SPORTS', ['nDLz3Iq10Iu']],
    ['Severance S01E02', 'series', 'IN CINEMAS', ['VDMAhYWqaR2', 'kE8KF7Gu0-K']],
  ];
  was.forEach(([name, type, group, keys], i) => {
    const item = { name, type, group, url: type === 'show' ? '' : `http://p/${type}/u/p/${i}.mkv`, ...(type === 'show' ? { xt: { kind: 'series', id: i } } : {}) };
    const c = new Catalog({ lists: { all: () => [{ id: 'l0', name: 'l0', enabled: true, type: 'xtream' }], parsed: new Map([['l0', { items: [item] }]]) }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
    c.build();
    for (const k of keys) assert.ok(c.byKey.has(k) || c.byKey.has(c.renamed.get(k)), `${name} [${group}]: ${k}`);
  });
});

test('texts guides share are let go of when there are too many: a guide with millions of its own doesn’t fail or fill the memory', () => {
  const { once } = require('../lib/xmltv');
  const real = Map.prototype.set;
  let most = 0;
  Map.prototype.set = function (k, v) { const r = real.call(this, k, v); if (k === v && this.size > most) most = this.size; return r; };
  try { for (let i = 0; i < 1.6e6; i++) once(i.toString(36), true); } finally { Map.prototype.set = real; }
  assert.ok(most <= 1.5e6, `${most} at once`);
  const a = once('one' + ' and the same', true);
  assert.strictEqual(once('one and' + ' the same', true), a);
});

test('the DVR waits for the channels just after a start, but stops a recording at its end though every list was taken out since', async () => {
  const { Dvr } = require('../lib/dvr');
  let ready = false, now = Date.now();
  const d = new Dvr(tmp(), { ready: () => ready, ffmpeg: () => ({ available: false }), source: () => null, programmes: () => [], allowed: () => true, connFree: () => true });
  clearInterval(d._timer);
  d.now = () => now;
  try {
    const r = { id: 'r1', pid: 'p', k: 'c', ch: '', t: 'Match', s: now - 60e3, e: now + 60e3, pre: 0, post: 0, state: 'recording', started: now, drops: 0, parts: 1 };
    d.store.data.recs.push(r);
    const p = { proc: { kill() {} }, at: now, part: 1 };
    d.procs.set('r1', p);
    now += 120e3;
    await d.tick();
    assert.ok(!p.stopping, 'not looked at before the channels are in');
    ready = true; now -= 90e3;
    await d.tick();
    ready = false; now += 90e3; // (the last list deleted)
    await d.tick();
    assert.strictEqual(p.stopping, 'stop');
  } finally { d.stop(); }
});

test('TMDB’s details put away compressed: one changed inside just as that’s done keeps the change', async () => {
  const { ShardedJson, shardOf } = require('../lib/store');
  const dir = tmp(), s = new ShardedJson(dir, { lazy: true, delay: 5 });
  // (Keys of one piece, so they're put away together.)
  const keys = [];
  for (let i = 0; keys.length < 8; i++) if (shardOf('k' + i) === 3) keys.push('k' + i);
  for (const k of keys) s.data.m[k] = { tmdb: k, plot: 'p '.repeat(50) };
  await s.warm(4);
  const o = s.data.m[keys[2]];
  // (Right after the last of them was asked about: they're being compressed then.)
  const n = await s.park((k) => { if (k === keys[7]) queueMicrotask(() => { o.im = 'tt1'; s.touch(keys[2]); }); return false; });
  assert.strictEqual(n, 7);
  assert.strictEqual(s.data.m[keys[2]].im, 'tt1');
  assert.strictEqual(s.data.m[keys[1]].tmdb, keys[1]);
  s.flushNow();
  assert.strictEqual(new ShardedJson(dir, { lazy: true }).data.m[keys[2]].im, 'tt1');
});

test('a save that can neither be put in place nor copied there is kept whole beside it, and used at the next start', async () => {
  const { JsonFile } = require('../lib/store');
  const P = fs.promises, real = { rn: P.rename, cf: P.copyFile, rns: fs.renameSync, cfs: fs.copyFileSync };
  const no = (c) => { throw Object.assign(new Error(c), { code: c }); };
  const err = console.error, warn = console.warn;
  console.error = console.warn = () => {};
  try {
    for (const now of [false, true]) for (const killed of [false, true]) {
      const f = path.join(tmp(), 'accounts.json');
      fs.writeFileSync(f, '{"v":1}');
      const j = new JsonFile(f, { v: 0 });
      j.data.v = 2;
      // (The disk is full and the folder refuses to rename over the file: nothing of the spare, half of the file.)
      const half = (a, b) => { if (b === f) fs.writeFileSync(f, '{"v'); no('ENOSPC'); };
      P.copyFile = async (a, b) => half(a, b); fs.copyFileSync = half;
      const ref = (fn) => (a, b) => (b === f || (killed && b === f + '.bak') ? no('EPERM') : fn(a, b));
      P.rename = async (a, b) => ref(real.rn)(a, b); fs.renameSync = ref(real.rns);
      const { unlinkSync } = fs, { unlink } = P;
      if (killed) { fs.unlinkSync = () => {}; P.unlink = async () => {}; } // (stopped there: nothing tidied up)
      if (now) j.flush(true); else await j.written();
      Object.assign(P, { rename: real.rn, copyFile: real.cf, unlink }); Object.assign(fs, { renameSync: real.rns, copyFileSync: real.cfs, unlinkSync });
      clearTimeout(j._timer); JsonFile.all.delete(j);
      const k = new JsonFile(f, { v: 0 });
      JsonFile.all.delete(k);
      assert.strictEqual(k.data.v, 2, `${now ? 'at once' : 'in the background'}${killed ? ', killed' : ''}`);
    }
  } finally { Object.assign(P, { rename: real.rn, copyFile: real.cf }); Object.assign(fs, { renameSync: real.rns, copyFileSync: real.cfs }); console.error = err; console.warn = warn; }
});
