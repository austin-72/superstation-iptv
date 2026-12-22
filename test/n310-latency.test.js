'use strict';
// 3.0.10: what held the whole server up — and how long a start takes.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs'), os = require('os'), path = require('path');

const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310l-'));

test('a password or PIN is worked out beside the server, and wrong ones sent together still count one by one', async () => {
  const { Accounts } = require('../lib/accounts'), { Overrides } = require('../lib/overrides');
  const { JsonFile } = require('../lib/store');
  const a = new Accounts(tmp(), { defaultPassword: 'right-one' });
  const admin = a.create({ name: 'A', pin: '4821' }, null, {});
  const sess = a.sessionOf(a.newSession('1.1.1.1', ''));
  const o = new Overrides(tmp());
  o.setPin('1234');
  const real = crypto.scryptSync;
  let here = 0;
  crypto.scryptSync = (...x) => { here++; return real(...x); };
  try {
    await a.loginAhead('right-one', '1.1.1.1');
    assert.ok(a.login('right-one', '1.1.1.1', ''));
    await a.pinAhead(admin.id, '4821', sess);
    assert.strictEqual(a.select(sess, admin.id, '4821').id, admin.id);
    a.lock(sess, admin.id);
    assert.throws(() => a.select(sess, admin.id), { status: 401 }, 'asked without one: needed');
    await o.unlockAhead('s', admin, '1234');
    assert.ok(o.unlock('s', admin, '1234') > Date.now());
    assert.strictEqual(here, 0, 'nothing worked out in the server’s own thread');
    // Twenty wrong ones at once: locked out after as many as before, and the rest aren't even worked out.
    const one = async (pw) => { await a.loginAhead(pw, '2.2.2.2'); try { a.login(pw, '2.2.2.2', ''); return 200; } catch (e) { return e.status; } };
    const got = await Promise.all(Array.from({ length: 20 }, (_, i) => one('wrong' + i)));
    const first = got.indexOf(429);
    assert.ok(first > 2 && first < 12 && got.slice(0, first).every((x) => x === 401) && got.slice(first).every((x) => x === 429), got.join());
    assert.strictEqual(await one('right-one'), 429, 'and the right one has to wait too');
    assert.strictEqual(here, 0);
    // (What was worked out isn't kept: the same guess later is worked out again.)
    await new Promise((r) => setImmediate(r));
    a.login('right-one', '3.3.3.3', '');
    assert.strictEqual(here, 1);
  } finally { crypto.scryptSync = real; for (const f of JsonFile.all) clearTimeout(f._timer); }
});

test('a start asks the disk little: the server’s files are looked for once and read whole, as a data file is', () => {
  const { execFileSync } = require('child_process');
  const { readText } = require('../lib/util');
  const f = path.join(tmp(), 'x.json'), text = JSON.stringify({ a: 'é“' + 'x'.repeat(300000) });
  fs.writeFileSync(f, text);
  assert.strictEqual(readText(f), text);
  // (Counted from inside: Node's own small reads and looks go through these two.)
  const code = `
    const fs = require('fs'), M = require('module');
    let looks = 0; const r = M._findPath; M._findPath = function (q) { if (/^\\.\\/|lib/.test(q)) looks++; return r.apply(this, arguments); };
    require('./lib/quickload');
    const a = require('./lib/catalog'), b = require('./lib/lists'), { JsonFile } = require('./lib/store');
    let small = 0; const rs = fs.readFileSync; fs.readFileSync = function (f, o) { if (o) small++; return rs.apply(this, arguments); };
    const d = new JsonFile(${JSON.stringify(f)}, {}).data;
    const err = (() => { try { require('./lib/nothing-there'); } catch (e) { return e.code; } })();
    console.log(JSON.stringify({ looks, small, n: d.a.length, same: b === require(${JSON.stringify(path.join(ROOT, 'lib', 'lists.js'))}), cat: typeof a.Catalog, err, file: require.cache[${JSON.stringify(path.join(ROOT, 'lib', 'store.js'))}].filename }));`;
  const got = JSON.parse(execFileSync(process.execPath, ['-e', code], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').pop());
  assert.ok(got.looks < 10, `${got.looks} looked for`); // (some thirty files; the rest: what isn't a script)
  delete got.looks;
  assert.deepStrictEqual(got, { small: 0, n: 300002, same: true, cat: 'function', err: 'MODULE_NOT_FOUND', file: path.join(ROOT, 'lib', 'store.js') });
});

/** Runs fn and → how long the longest list of keys made in one go was, and how many turns others got. */
async function watched(fn) {
  const keys = Object.keys;
  let longest = 0, turns = 0, on = true;
  const count = () => { if (on) { turns++; setImmediate(count); } };
  setImmediate(count);
  Object.keys = (o) => { const k = keys(o); longest = Math.max(longest, k.length); return k; };
  try { await fn(); } finally { on = false; Object.keys = keys; }
  return { longest, turns };
}

test('TMDB’s details: made into objects a piece at a time, and nothing goes through all of their keys at once', async () => {
  const { ShardedJson, JsonFile } = require('../lib/store'), { Tmdb } = require('../lib/tmdb');
  const dir = tmp(), first = new ShardedJson(path.join(dir, 'meta'), {});
  for (let i = 0; i < 6400; i++) first.data.m['k' + i] = { tmdb: i, title: 'T' + i, ol: 'en' };
  first._flushSync();
  // One piece a turn, also when their files are all in at once.
  let turn = 0, on = true;
  const seen = [];
  const count = () => { if (on) { turn++; setImmediate(count); } };
  setImmediate(count);
  const s = new ShardedJson(path.join(dir, 'meta'), { lazy: true, share: () => seen.push(turn) });
  await s.warm(8);
  on = false;
  assert.strictEqual(seen.length, 64);
  assert.strictEqual(new Set(seen).size, 64, 'each in a turn of its own');
  const w = await watched(async () => {
    assert.strictEqual(s.count(), 6400);
    s.data.m.new1 = { tmdb: 1, ol: 'en' }; delete s.data.m.k5;
    assert.strictEqual(s.count(), 6400);
    assert.ok(await s.park((k) => k === 'k7') > 6300); // (sixteen at a time: a few are left over)
  });
  assert.ok(w.longest < 1000, `${w.longest} keys at once`);
  assert.deepStrictEqual(s.data.m.k9, { tmdb: 9, title: 'T9', ol: 'en' });
  // A read of one piece, a change, and the file it's written to: all there again.
  const a = new ShardedJson(path.join(dir, 'meta'), { lazy: true });
  a.data.m.k5.title = 'changed'; a.touch('k5'); a.data.m.x9 = { tmdb: 5 };
  a._flushSync();
  const b = new ShardedJson(path.join(dir, 'meta'), { lazy: true });
  assert.strictEqual(b.data.m.k5.title, 'changed');
  assert.strictEqual(Object.keys(b.data.m).length, 6401);
  assert.strictEqual(b.count(), 6401);
  // The languages looked for in them, and the count of matches while nothing changes.
  const t = new Tmdb({ dataDir: dir, getKey: () => '', base: '' });
  await t.meta.warm();
  for (let i = 0; i < 3000; i++) t.map.data.m['k' + i] = { id: i };
  assert.strictEqual(t.mapCount, 3000);
  const now = Date.now;
  try {
    const q = await watched(async () => {
      assert.strictEqual(await t.backfillLanguages(), 0);
      Date.now = () => now() + 3600e3;
      assert.strictEqual(t.mapCount, 3000);
    });
    assert.ok(q.longest < 1000, `${q.longest} keys at once`);
  } finally { Date.now = now; }
  t.map.data.m.more = { id: 1 }; t.map.save();
  assert.strictEqual(t.mapCount, 3001, 'counted again once something changed');
  for (const x of ShardedJson.all) clearTimeout(x._timer);
  for (const f of JsonFile.all) clearTimeout(f._timer);
});

test('what recommendations are made from is let go of when nobody has asked for ten minutes', () => {
  const { Recs } = require('../lib/recs');
  const r = new Recs({ dir: tmp(), catalog: { version: 'a.1' } });
  const it = { k: 'a', t: 'movie', n: 'Heat', gn: ['Crime'], y: 1995 };
  const f = r.features(it);
  assert.strictEqual(r.features(it), f);
  r.dropFeatures(Date.now() + 5 * 60e3);
  assert.strictEqual(r.featCache.size, 1);
  r.running.set('p', 1); r.dropFeatures(Date.now() + 11 * 60e3); r.running.clear();
  assert.strictEqual(r.featCache.size, 1, 'not while they are being used');
  r.dropFeatures(Date.now() + 11 * 60e3);
  assert.strictEqual(r.featCache.size, 0);
  assert.deepStrictEqual([...r.features(it)], [...f]);
});

test('the details wait for the saved catalogue to be in place; one asked for before that is there all the same', async () => {
  const { ShardedJson } = require('../lib/store');
  const dir = tmp(), first = new ShardedJson(dir, {});
  for (let i = 0; i < 640; i++) first.data.m['k' + i] = { i };
  first._flushSync();
  let made = 0, go;
  const s = new ShardedJson(dir, { lazy: true, share: () => { made++; } });
  const all = s.warm(8, new Promise((r) => { go = r; }));
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(made, 0);
  assert.deepStrictEqual(s.data.m.k3, { i: 3 });
  assert.strictEqual(made, 1);
  s.data.m.k3 = { i: 'new' };
  go();
  await all;
  assert.strictEqual(made, 64);
  assert.deepStrictEqual(s.data.m.k3, { i: 'new' });
  assert.strictEqual(s.count(), 640);
  // (In the server: put in place, none there, or gone wrong — each lets them go on.)
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(src, /warm\(8, afterSaved\)/);
  assert.strictEqual(src.match(/\bcatalogIn\(\);/g).length, 3);
});
