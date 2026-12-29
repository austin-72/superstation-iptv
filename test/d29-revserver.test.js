'use strict';
// 3.2.0: found by reading the night's changes on the server: who a job is for, a recording still being watched as it ends,
// a request for more time after "no more today", a party a child wasn't asked to, a recording that's only half there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd29-rev-'));

test('a page’s job stays a page’s, and the server’s own its own, when both run in turns', () => {
  const lib = (f) => JSON.stringify(path.join(root, 'lib', f));
  const r = JSON.parse(execFileSync(process.execPath, ['-e', `
    const { Tmdb } = require(${lib('tmdb.js')}), turns = require(${lib('turns.js')}), { Catalog } = require(${lib('catalog.js')});
    turns.setPage(() => Tmdb.forPage(20e3));
    const seen = { own: [], page: [] }, spin = (ms) => { const e = Date.now() + ms; while (Date.now() < e); };
    const job = (n) => Catalog.runSliced((function* () { for (let i = 0; i < 8; i++) { seen[n].push(Tmdb.forPage(20e3)); spin(3); yield; } })(), 2);
    Promise.all([Tmdb.job(() => job('own')), Tmdb.page(() => job('page'))]).then(() => { console.log(JSON.stringify(seen)); process.exit(0); });`], { encoding: 'utf8' }).trim().split('\n').pop());
  assert.deepStrictEqual([...new Set(r.page)], [true], 'its TMDB requests go first and it goes before the server’s own work, to its end');
  assert.deepStrictEqual([...new Set(r.own)], [false], 'and a list’s refresh doesn’t pass for a page');
});

test('one job that throws doesn’t end the line for the others', () => {
  const r = execFileSync(process.execPath, ['-e', `process.on('uncaughtException', () => {});
    const turns = require(${JSON.stringify(path.join(root, 'lib/turns.js'))}); let n = 0;
    turns.back(() => { throw new Error('x'); }); turns.next(() => { throw new Error('y'); });
    (async () => { for (let i = 0; i < 5; i++) { await turns.back(); n++; } turns.back(() => { throw new Error('z'); }); await turns.next(); console.log(n + 1); process.exit(0); })();`], { encoding: 'utf8' });
  assert.strictEqual(r.trim(), '6');
});

test('a recording somebody is still watching as it ends is saved all the same (Windows won’t rename or delete it then)', async () => {
  const { Dvr } = require('../lib/dvr');
  const real = { renameSync: fs.renameSync, unlinkSync: fs.unlinkSync };
  let held = null;
  const guard = (f) => { if (held && path.basename(String(f)) === held) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); };
  fs.renameSync = (a, b) => { guard(a); return real.renameSync(a, b); };
  fs.unlinkSync = (f) => { guard(f); return real.unlinkSync(f); };
  try {
    const dvr = new Dvr(tmp(), { ffmpeg: () => ({ available: false }), source: () => null, programmes: () => [], allowed: () => true, connFree: () => true }, { tick: 1e9 });
    let now = 1.8e12;
    dvr.now = () => now; dvr.room = () => 500e9;
    fs.mkdirSync(dvr.dir, { recursive: true });
    const rec = (parts) => { const r = dvr.add('p1', { k: 'c' + parts, s: now + 1e6, e: now + 4e6, t: 'Harbour Lights' }); Object.assign(r, { state: 'saving', parts, started: now }); for (let i = 0; i < parts; i++) fs.writeFileSync(dvr._part(r, i), 'x'.repeat(3000)); return r; };
    // In one piece.
    const a = rec(1); held = `${a.id}.0.ts`;
    await dvr._finish(a);
    assert.deepStrictEqual([a.state, a.err], ['done', '']);
    assert.ok(fs.statSync(dvr.fileOf(a.id).path).size === 3000, 'all of it, there to be played');
    // In two: put together, and the pieces go once nobody reads them any more.
    const b = rec(2); held = `${b.id}.1.ts`;
    await dvr._finish(b);
    assert.deepStrictEqual([b.state, fs.statSync(b.file).size], ['done', 6000]);
    assert.ok(fs.existsSync(dvr._part(b, 1)));
    dvr._cleanup();
    assert.ok(fs.existsSync(dvr._part(b, 1)) && b.left.length === 1, 'still being read');
    held = null; dvr._cleanup();
    assert.ok(!fs.existsSync(dvr._part(b, 1)) && !b.left, 'gone, and forgotten');
    assert.ok(fs.existsSync(a.file) && fs.existsSync(b.file), 'the recordings themselves stay');
    // Taken away while somebody watches it: its file goes when they've stopped, not never.
    const c = rec(1); c.state = 'recording'; held = `${c.id}.0.ts`;
    dvr.remove('p1', c.id);
    await dvr.tick();
    assert.ok(fs.existsSync(dvr._part(c, 0)));
    held = null; await dvr.tick();
    assert.ok(!fs.existsSync(dvr._part(c, 0)) && !dvr._late.size);
    dvr.stop();
  } finally { Object.assign(fs, real); }
});

test('more time given to somebody with no limits after “no more today”: their request is answered, not left waiting', () => {
  const { ScreenTime } = require('../lib/screentime');
  const s = new ScreenTime(tmp(), { now: () => Date.parse('2026-12-29T18:00:00Z'), tzDefault: () => 'UTC' });
  s.stop('kid');
  const r = s.ask('kid', 30, 'please');
  const { req, state } = s.answer(r.id, true);
  assert.deepStrictEqual([req.status, req.gave, state.blocked, state.left], ['approved', 30, false, 30], 'it said “Not today” to the child, and asked the parent again'); // (3.2.1: the 30 minutes, not the rest of the day)
  assert.strictEqual(s.pending().length, 0);
});

test('a party everybody was asked to, on something a child can’t have, isn’t among the child’s', () => {
  const { Social } = require('../lib/social');
  const profiles = [{ id: 'mum' }, { id: 'dad' }, { id: 'kid', kids: true }];
  const s = new Social(tmp(), { hub: { toProfiles() {}, toProfile() {}, online: () => ['mum', 'dad', 'kid'] }, accounts: { profiles, profile: (id) => profiles.find((x) => x.id === id) } });
  s.canSee = (pid) => pid !== 'kid';
  const p = s.createParty('mum', { k: 'm1', n: 'The Long Night', t: 'movie' });
  s.send('mum', { to: 'all', text: 'Join in', party: p.id, item: { k: 'm1', n: 'The Long Night' } });
  assert.strictEqual(s.partiesFor('dad').length, 1);
  assert.strictEqual(s.partiesFor('kid').length, 0);
});

test('what a child can be sent: by the title and its series both, and nothing behind the parental PIN', () => {
  const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8'), at = src.indexOf('social.canSee = '), code = src.slice(at, src.indexOf('\n};', at) + 3);
  const items = { film: { k: 'film' }, show: { k: 'show', ok: true }, chan: { k: 'chan', ok: true, locked: true } };
  const social = {}, accounts = { profile: (id) => ({ id, kids: id === 'kid' }) };
  const catalog = { get: (k) => items[k] || null, visible: (prof, k) => (!prof.kids || items[k].ok ? items[k] : null) };
  new Function('social', 'accounts', 'catalog', 'overrides', code)(social, accounts, catalog, { hasLocks: true, isLocked: (it) => !!it.locked });
  assert.strictEqual(social.canSee('kid', { k: 'e1', sk: 'show' }), true, 'an episode, by its series');
  assert.strictEqual(social.canSee('kid', { k: 'film', sk: 'show' }), false, 'a film that says it’s of a children’s series');
  assert.strictEqual(social.canSee('kid', { k: 'chan' }), false, 'a locked channel');
  assert.strictEqual(social.canSee('dad', { k: 'chan' }), true);
  assert.strictEqual(social.canSee('kid', { k: 'gone' }), true, 'one that isn’t in the lists: its page says so');
});

test('a recording that breaks off says why without the provider’s address and sign-in', async () => {
  const { Dvr } = require('../lib/dvr');
  const dir = tmp(), bin = path.join(dir, 'ff');
  fs.writeFileSync(bin, '#!/bin/sh\necho "[hls] keepalive request failed for http://tv.example/live/someuser/somepass/1.ts" >&2\nexit 1\n', { mode: 0o755 });
  const dvr = new Dvr(dir, { ffmpeg: () => ({ available: true, bin, netArgs: () => [] }), source: () => ({ input: 'http://tv.example/live/someuser/somepass/1.ts', headers: {} }), programmes: () => [], allowed: () => true, connFree: () => true }, { tick: 1e9 });
  dvr.room = () => 500e9;
  const now = Date.now(), r = dvr.add('p1', { k: 'c1', s: now - 6e4, e: now + 36e5, t: 'Harbour Lights' });
  for (let i = 0; i < 100 && !r.drops; i++) await new Promise((ok) => setTimeout(ok, 30));
  assert.strictEqual(r.drops, 1);
  assert.match(r.err, /keepalive request failed/);
  assert.doesNotMatch(JSON.stringify(dvr.view(r)), /someuser|somepass/);
  dvr.stop();
});
