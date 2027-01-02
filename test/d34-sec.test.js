'use strict';
// 3.4.0, looked over by somebody who wrote none of it: what can be reached or held up with odd input, and where the work of two
// people meets — copies of backups, files two read at once, conversions nobody watches.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const tmp = (n = 'd34x-') => fs.mkdtempSync(path.join(os.tmpdir(), n));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(20); } return false; };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('a channel’s name of a thousand signs doesn’t hold the server up; headings are still left out', () => {
  const { Catalog } = require('../lib/catalog');
  const c = new Catalog({ lists: { all: () => [] }, epg: null, getSettings: () => ({}) }), l = { id: 'x', name: 'x', type: 'url' };
  c._grules = [];
  const it = (name) => c._item(l, { name, type: 'live', group: 'News', url: 'http://h/live/u/p/1.ts' }, new Map());
  for (const s of ['#'.repeat(1500) + 'x', ' '.repeat(1500) + 'x', '#'.repeat(700) + 'a' + '#'.repeat(700) + '!']) {
    const t = Date.now(); it(s);
    assert.ok(Date.now() - t < 500, `${JSON.stringify(s.slice(0, 3))}: ${Date.now() - t} ms`);
  }
  assert.strictEqual(it('##### SPORT #####'), null);
  assert.strictEqual(it('✦●✦ HARBOUR SPORT ✦●✦'), null);
  assert.strictEqual(it('Harbour News').n, 'Harbour News');
});

/** A folder of backups with one night's in it, and what looks after the copies of it. */
function copies(size = 1e6, more = {}) {
  const dir = tmp(), data = path.join(dir, 'data'), from = path.join(data, 'backups'), box = { dir, data, conf: {} };
  fs.mkdirSync(from, { recursive: true });
  for (const x of ['a', 'b']) fs.mkdirSync(path.join(dir, x));
  fs.writeFileSync(path.join(from, 'backup-2027-01-01.json.gz'), Buffer.alloc(size, 7));
  const { BackupCopy } = require('../lib/backupcopy');
  box.c = new BackupCopy({ dataDir: data, from, conf: () => box.conf, keep: () => 7, ...more });
  box.in = (x) => fs.readdirSync(path.join(dir, x, 'superstation-backups')).filter((f) => /\.gz$/.test(f));
  return box;
}
test('another folder for the backups’ copies, chosen while one is still being written: the copy goes there too', async () => {
  const b = copies(60e6);
  b.conf = await b.c.choose(path.join(b.dir, 'a'), {});
  const first = b.c.run({ now: true });
  assert.ok(b.c.busy);
  b.conf = await b.c.choose(path.join(b.dir, 'b'), b.conf);
  await b.c.run({ now: true }); // (as the page asks: it's busy with the other one)
  await first;
  assert.deepStrictEqual(b.in('b'), ['backup-2027-01-01.json.gz']);
  const s = b.c.state();
  assert.deepStrictEqual([s.n, s.failed, path.basename(path.dirname(s.dir))], [1, null, 'b'], 'and what’s said is about that one');
  fs.rmSync(b.dir, { recursive: true, force: true });
});
test('the backups’ copies never go into the data folder by another way to it, nor into the app’s own folder', async () => {
  const b = copies(1000, { root: ROOT });
  const link = path.join(b.dir, 'link'), no = (d, re) => assert.rejects(b.c.choose(d, {}), re);
  fs.symlinkSync(b.data, link);
  await no(b.data, /own data folder/);
  await no(link, /own data folder/);
  fs.mkdirSync(path.join(b.data, 'sub'));
  await no(path.join(link, 'sub'), /own data folder/);
  await no(path.join(ROOT, 'public'), /app’s own folder/);
  await no(ROOT, /app’s own folder/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'public', 'superstation-backups')));
  // (One that only begins with two dots is a folder like any other.)
  fs.mkdirSync(path.join(b.dir, '..copies'));
  assert.match((await b.c.choose(path.join(b.dir, '..copies'), {})).dir, /superstation-backups$/);
  assert.match(read('server.js'), /new BackupCopy\(\{[^\n]*root: cfg\.root/);
  fs.rmSync(b.dir, { recursive: true, force: true });
});

test('downloads begun and let go of: four go on being made, not one for each that was asked for', async () => {
  const { Spool } = require('../lib/download-spool'), dir = tmp();
  const s = new Spool({ media: { tmpDir: dir, room: async () => 1e13 } }), over = [], jobs = [];
  const begin = async (k) => { const j = await s.start(k, { make() {}, over: () => over.push(k) }); jobs.push(j); await wait(3); return j; };
  const kept = await begin('somebody waits for this one');
  kept.readers = 1;
  for (let i = 0; i < 9; i++) await begin('k' + i);
  assert.deepStrictEqual([...s.jobs.keys()], ['somebody waits for this one', 'k5', 'k6', 'k7', 'k8']);
  assert.deepStrictEqual(over, ['k0', 'k1', 'k2', 'k3', 'k4'], 'their provider’s connections are let go of');
  // (One that’s whole takes no processor: it stays to be fetched.)
  jobs[9].out.end(); assert.ok(await until(() => jobs[9].done));
  await begin('k9'); assert.ok(s.jobs.has('k8') && s.jobs.has('k5'));
  s.stopAll(); clearInterval(s.timer); await wait(600); fs.rmSync(dir, { recursive: true, force: true });
});

test('the relay: pictures of the seek bar read side by side each get their own bytes', { timeout: 60000 }, async () => {
  const SECRET = 'test-secret-0123456789abcdef', { relayUrl } = require('../lib/streamrelay');
  const size = 40 * 1024 * 1024, film = Buffer.alloc(size), cache = tmp('relay-cache-');
  for (let i = 0; i < size; i += 4) film.writeUInt32LE(i, i);
  const prov = http.createServer((q, r) => {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1;
    r.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${b}/${size}` } : {}) });
    r.end(film.subarray(a, b + 1));
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  const port = await require('./free-port')();
  const relay = spawn(process.execPath, [path.join(ROOT, 'relay', 'relay.js')], { env: { ...process.env, RELAY_SECRET: SECRET, PORT: String(port), RELAY_ALLOW_PRIVATE: '1', RELAY_CACHE_DIR: cache, RELAY_BLOCK_MB: '4' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; relay.stdout.on('data', (d) => { out += d; }); relay.stderr.on('data', (d) => { out += d; });
  try {
    assert.ok(await until(() => /Stream relay/.test(out)), out);
    const u = relayUrl(`http://127.0.0.1:${port}`, SECRET, `http://127.0.0.1:${prov.address().port}/movie/joe/s3cret/film.mp4`, {}, 3600, { w: 1, i: 'f1' });
    assert.strictEqual(Buffer.from(await (await fetch(u)).arrayBuffer()).length, size);
    await wait(300);
    const t0 = Date.now(); let n = 0, wrong = 0, broken = 0;
    const reader = async (len) => {
      while (Date.now() - t0 < 5000) {
        const at = 4 * Math.floor(Math.random() * (size - len) / 4); n++;
        try {
          const b = Buffer.from(await (await fetch(u, { headers: { 'X-Only-Here': '1', Range: `bytes=${at}-${at + len - 1}` } })).arrayBuffer());
          if (!b.equals(film.subarray(at, at + len))) wrong++;
        } catch { broken++; }
      }
    };
    await Promise.all([reader(4e6), reader(4e6), reader(1000), reader(1000), reader(300000)]);
    assert.ok(n > 30, String(n));
    assert.deepStrictEqual({ wrong, broken }, { wrong: 0, broken: 0 }, `of ${n}`);
  } finally { relay.kill(); prov.closeAllConnections(); prov.close(); fs.rmSync(cache, { recursive: true, force: true }); }
});

test('screen time: what’s only got ready for an open page isn’t watched', () => {
  const { HttpError } = require('../lib/util'), sam = { id: 'sam', name: 'Sam', kids: true }, media = { sessions: new Map(), stopSession() {} };
  const need = (ctx) => ctx.profile;
  const p11 = require('../lib/routes-p11')({ route() {}, routes: [], requireProfile: need, requireAdmin: need, readJSON: async (r) => r.body, HttpError, D: tmp(), accounts: { profiles: [sam], profile: (id) => (id === 'sam' ? sam : null) }, hub: { conns: new Set(), toProfile() {}, send() {} }, media });
  const s = { owner: 'sam', early: true, exited: false, lastAccess: Date.now() };
  media.sessions.set('a', s);
  assert.deepStrictEqual([...p11.watchingNow(Date.now())], []);
  s.early = false; // (Play was pressed)
  assert.deepStrictEqual([...p11.watchingNow(Date.now())], ['sam']);
});

test('a full server: what’s only got ready goes before anybody’s conversion, and before anybody is refused one', async () => {
  const { Media } = require('../lib/media'), S = { maxSessions: 2, maxTranscodes: 1 };
  const m = new Media({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', hwaccel: '' }, tmp(), () => S), gone = [];
  m.requireFfmpeg = () => {}; m.room = async () => 1e13;
  let n = 0;
  m._start = async (o) => { const s = { id: 's' + n++, dir: 'd' + n, owner: o.owner, transcode: o.transcode, exited: false, lastAccess: Date.now() }; m.sessions.set(s.id, s); if (o.began) o.began(s); return s; };
  m.stopSession = (id) => { gone.push(id); m.sessions.delete(id); };
  const go = (owner, video, early) => m.startSession({ input: 'x', video, owner, early, began: (x) => { if (early) x.early = true; } });
  const watched = await go('a', 'copy', false);
  watched.lastAccess -= 50e3; // (paused a while)
  const ready = await go('a', 'h264', true);
  await go('b', 'h264', false);
  assert.deepStrictEqual(gone, [ready.id], 'not "already converting as many as it’s allowed to", and the paused one stays');
  // Another one to be got ready doesn't put anybody off.
  S.maxSessions = 5;
  await assert.rejects(go('c', 'h264', true), (e) => e.status === 503);
  assert.deepStrictEqual(gone, [ready.id]);
  // Room for as many as it may have at a time: the one got ready goes there too.
  S.maxSessions = 3; S.maxTranscodes = 0;
  const two = await go('c', 'copy', true); two.lastAccess += 60e3;
  await go('d', 'copy', false);
  assert.deepStrictEqual(gone, [ready.id, two.id]);
  assert.match(read('server.js'), /media\.startSession\(\{ early, began:/);
  m.stopAll();
});

test('a child whose time is up looks at a film’s page: nothing is got ready, so "That’s all for today" doesn’t come up over it', () => {
  const src = read('web/js/watch.js'), i = src.indexOf('V.warmPlay = function'), asked = [];
  let up = true;
  const V = { missing: {}, watch: {}, entry: () => ({}), progressOf: () => null, midway: () => false, seemsMissing() {}, screenTime: { over: () => up }, aheadPage: (it) => { asked.push('ahead ' + it.k); return true; }, api: (u) => { asked.push(u); return Promise.resolve({}); } };
  const ctx = vm.createContext({ V, S: { settings: { ffmpeg: true } }, warmed: {}, warmT: null, warmNextT: null, Math, clearTimeout() {}, setTimeout: (f) => f() });
  vm.runInContext(src.slice(i, src.indexOf('\n};', i) + 3), ctx);
  V.warmPlay({ k: 'f', t: 'movie' }, false, {});
  assert.deepStrictEqual(asked, []);
  up = false;
  V.warmPlay({ k: 'f', t: 'movie' }, false, {});
  assert.deepStrictEqual(asked, ['ahead f']);
  // (Nor again on a page that was open when it ran out: web/js/ahead.js asks once more in half a minute.)
  assert.match(read('web/js/ahead.js'), /!document\.hidden && !\(V\.watch && V\.watch\.it\) && !\(V\.screenTime && V\.screenTime\.over\(\)\)\) \{ begin\(/);
  // (over: as web/js/screentime.js has it.)
  assert.match(read('web/js/screentime.js'), /over: function \(\) \{ return limited\(\) && !!st\.blocked; \}/);
});

test('a download’s name is never cut in the middle of a sign', () => {
  const { safeFilename: safe } = require('../lib/util');
  assert.match(read('server.js'), /const safe = safeFilename\(it\.n \|\| 'video'\);/);
  assert.ok(encodeURIComponent(safe('a'.repeat(119) + '🎬 and more')));
  assert.strictEqual(safe('Harbour: Part 1/2'), 'Harbour Part 1 2');
  assert.strictEqual(safe('Harbour 🎬'), 'Harbour 🎬');
});
