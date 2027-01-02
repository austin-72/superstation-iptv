'use strict';
// 3.0.10: the data on disk (damaged files, backups, restores), who may ask for what, and the admin's pages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), zlib = require('zlib');
const { spawn } = require('child_process');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310-'));
const freePort = () => require('./free-port')();

/** A server on its own data folder. as(name) signs a device in on a profile: { req }. */
async function server(dataDir, env = {}) {
  const port = await freePort();
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const me = { out: '', port, code: undefined, pid: app.pid };
  app.stdout.on('data', (d) => { me.out += d; }); app.stderr.on('data', (d) => { me.out += d; });
  app.on('exit', (c) => { me.code = c === null ? -1 : c; });
  me.client = () => {
    const c = { cookie: '' };
    c.raw = (method, p, body, headers = {}) => fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', ...(c.cookie ? { Cookie: c.cookie } : {}), ...headers }, body, redirect: 'manual' });
    c.req = async (method, p, body, headers = {}) => {
      const r = await c.raw(method, p, body !== undefined ? JSON.stringify(body) : undefined, { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers });
      const sc = r.headers.get('set-cookie'); if (sc) c.cookie = sc.split(';')[0];
      const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
      return { status: r.status, json: j, text: t, headers: r.headers };
    };
    return c;
  };
  me.exited = async (ms = 15000) => { for (let i = 0; i < ms / 50 && me.code === undefined; i++) await wait(50); return me.code; };
  me.stop = async () => { try { app.kill('SIGKILL'); } catch {} await me.exited(); };
  for (let i = 0; i < 2400 && !/Ready/.test(me.out) && me.code === undefined; i++) await wait(50);
  assert.match(me.out, /Ready/, me.out.slice(-600));
  // (With little to read it says so before it listens.)
  for (let i = 0; i < 100; i++) { try { await (await fetch(`http://127.0.0.1:${port}/icon.svg`)).arrayBuffer(); break; } catch { await wait(50); } }
  return me;
}
/** Signed in, and on the profile called `name` (made when it isn't there). */
async function on(s, name, more = {}) {
  const c = s.client();
  assert.strictEqual((await c.req('POST', '/api/login', { password: 'pw-test' })).status, 200);
  let p = (await c.req('GET', '/api/boot')).json.profiles.find((x) => x.name === name);
  if (!p) { const r = await c.req('POST', '/api/profiles', { name, ...more }); assert.strictEqual(r.status, 200, r.text); p = r.json; }
  const r = await c.req('POST', `/api/profiles/${p.id}/select`, { pin: more.pin });
  assert.strictEqual(r.status, 200, r.text);
  c.id = p.id;
  return c;
}

test('a damaged file: the save before it is used, stays whole until a new one is written, and it’s said', async () => {
  const { JsonFile } = require('../lib/store');
  const dir = tmp(), f = path.join(dir, 'p.json');
  const real = fs.promises.rename, realSync = fs.renameSync;
  try {
    for (const now of [false, true]) {
      fs.writeFileSync(f, '{"a":1,"b'); fs.writeFileSync(f + '.bak', '{"a":7}');
      const j = new JsonFile(f, { a: 0 });
      assert.strictEqual(j.data.a, 7, 'the last good copy');
      const told = JsonFile.damaged.filter((x) => x.file === f).pop();
      assert.ok(told && told.from === 'bak' && fs.existsSync(told.kept), 'told, and the damaged one kept');
      // Killed between the .bak being written and the new file put in place: one of the two has to be whole.
      let bak = '';
      const see = () => { bak = fs.readFileSync(f + '.bak', 'utf8'); };
      fs.promises.rename = async (...a) => { if (a[1] === f) see(); return real(...a); };
      fs.renameSync = (...a) => { if (a[1] === f) see(); return realSync(...a); };
      j.data.a = 8;
      if (now) j.flush(true); else await j.written();
      fs.promises.rename = real; fs.renameSync = realSync;
      assert.deepStrictEqual(JSON.parse(bak), { a: 7 });
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 8 });
      j.data.a = 9; j.flush(true);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')), { a: 8 }, 'and from then on as always');
      JsonFile.all.delete(j);
    }
    // There, and can't be read (a shared folder saying "busy"): left alone, and said.
    fs.unlinkSync(f); fs.mkdirSync(f);
    const b = new JsonFile(f, { a: 0 });
    assert.deepStrictEqual([b.readFailed, JsonFile.damaged[JsonFile.damaged.length - 1].from], [true, 'busy']);
    JsonFile.all.delete(b); fs.rmdirSync(f);
    // Neither can be read: it starts empty, that's said, and starting again and again doesn't fill the folder.
    for (let i = 0; i < 6; i++) {
      fs.writeFileSync(f, ''); fs.writeFileSync(f + '.bak', '{');
      JsonFile.all.delete(new JsonFile(f, { a: 0 }));
      await wait(3);
    }
    assert.strictEqual(JsonFile.damaged.filter((x) => x.file === f).pop().from, '');
    assert.strictEqual(fs.readdirSync(dir).filter((x) => x.startsWith('p.json.corrupt-')).length, 3);
  } finally { fs.promises.rename = real; fs.renameSync = realSync; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a restore is all of the backup or none of it, whenever the server is killed', () => {
  const { putRestored, RESTORING, RESTORED } = require('../lib/restore');
  const dir = tmp(), side = path.join(dir, RESTORING), rd = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  try {
    const half = () => { fs.mkdirSync(path.join(side, 'users'), { recursive: true }); fs.writeFileSync(path.join(side, 'users', 'a.json'), 'new'); fs.writeFileSync(path.join(side, 'settings.json'), 'new'); };
    fs.mkdirSync(path.join(dir, 'users')); fs.writeFileSync(path.join(dir, 'users', 'a.json'), 'old'); fs.writeFileSync(path.join(dir, 'settings.json'), 'old');
    half();
    assert.strictEqual(putRestored(dir), false, 'killed while it was being written: nothing of it');
    assert.deepStrictEqual([rd('users/a.json'), rd('settings.json'), fs.existsSync(side)], ['old', 'old', false]);
    half(); fs.writeFileSync(path.join(side, RESTORED), '');
    fs.renameSync(path.join(side, 'settings.json'), path.join(dir, 'settings.json')); // (one was already in place when it was killed)
    assert.strictEqual(putRestored(dir), true);
    assert.deepStrictEqual([rd('users/a.json'), rd('settings.json'), fs.existsSync(side)], ['new', 'new', false]);
    assert.strictEqual(putRestored(dir), false, 'nothing left to do');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a backup has what the server knows though a file can’t be read, not what is fetched again; a restore that can’t be written changes nothing', { timeout: 240000 }, async () => {
  const dir = tmp(), data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'meta-eps'), { recursive: true });
  fs.writeFileSync(path.join(data, 'meta-eps', '00.json'), JSON.stringify({ x: { at: 1, s: {} } }));
  fs.writeFileSync(path.join(data, 'homelists.json'), '{"sources":'); // (cut short, and no copy of it)
  fs.mkdirSync(path.join(data, 'backups'));
  for (const f of ['backup-2026-01-02-manual-1010.json.gz.tmp', 'backup-2026-01-02.json.gz']) fs.writeFileSync(path.join(data, 'backups', f), 'x');
  const s = await server(data);
  try {
    const a = await on(s, 'Alex', { pin: '4821' });
    // (Ten error reports at once, each as long as a device makes them: what it sends at a time.)
    const reps = Array.from('abcdefghij', (c) => ({ kind: 'error', message: `Oops ${c}`, stack: `at f (x.js:1:1)\n${'y'.repeat(300)}\n`.repeat(40).slice(0, 12000), crumbs: Array.from({ length: 50 }, () => ({ t: 100000, k: 'api', m: 'x'.repeat(240) })), ctx: { ua: 'u'.repeat(200), player: { item: 'x'.repeat(200) } }, extra: { attempts: Array.from({ length: 6 }, () => ({ via: 'direct', msg: 'm'.repeat(200) })) } }));
    assert.strictEqual((await a.req('POST', '/api/client-errors', { reports: reps })).json.n, 10);
    const over = (await a.req('GET', '/api/admin')).json.status.damaged;
    assert.deepStrictEqual(over.map((x) => [x.file, x.from]), [['homelists.json', '']], 'Admin → Overview is told');
    assert.deepStrictEqual(fs.readdirSync(path.join(data, 'backups')), ['backup-2026-01-02.json.gz'], 'half a backup, from a server stopped while it was made, is gone');
    assert.strictEqual((await a.req('PUT', '/api/admin/settings', { brand: { name: 'Before' } })).status, 200);
    await a.req('GET', '/api/admin/backup'); // (everything waiting is on disk)
    const f = path.join(data, 'settings.json');
    fs.unlinkSync(f); fs.symlinkSync('settings.json', f); // (there, and can't be read)
    const get = async () => JSON.parse(zlib.gunzipSync(Buffer.from(await (await a.raw('GET', '/api/admin/backup')).arrayBuffer())).toString());
    const b = await get();
    fs.unlinkSync(f);
    assert.ok(b.files['settings.json'], 'the settings are in the backup');
    assert.strictEqual(JSON.parse(Buffer.from(b.files['settings.json'], 'base64')).brand.name, 'Before');
    assert.deepStrictEqual(Object.keys(b.files).filter((x) => /meta-eps|corrupt/.test(x)), []);
    // Part of it can't be written (here: a folder where a file goes): the old data stays whole, and goes on being saved.
    assert.strictEqual((await a.req('PUT', '/api/admin/settings', { brand: { name: 'After' } })).status, 200);
    b.files['settings.json/x'] = Buffer.from('1').toString('base64');
    const bad = await a.raw('POST', '/api/admin/restore', Buffer.from(JSON.stringify(b)), { 'X-Admin-Pin': '4821' });
    assert.ok(bad.status >= 400, 'refused');
    for (let i = 0; i < 40 && !fs.existsSync(f); i++) await wait(50);
    assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).brand.name, 'After');
    assert.ok(!fs.existsSync(path.join(data, 'restoring')));
    // An older backup, with the episodes' details in it: put back whole.
    delete b.files['settings.json/x'];
    b.files['meta-eps/01.json'] = Buffer.from('{"y":{"at":2,"s":{}}}').toString('base64');
    const ok = await a.raw('POST', '/api/admin/restore', Buffer.from(JSON.stringify(b)), { 'X-Admin-Pin': '4821' });
    assert.strictEqual(ok.status, 200, await ok.text());
    assert.strictEqual(await s.exited(), 0);
    assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).brand.name, 'Before');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(data, 'meta-eps', '01.json'), 'utf8')).y.at, 2);
    assert.ok(fs.existsSync(path.join(data, 'meta-eps', '00.json')));
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a provider’s user name and password stay out of reports and the log, however its address is written', () => {
  const { scrub } = require('../lib/errors');
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/errors.js'), 'utf8');
  const page = new Function('V', src.slice(src.indexOf('var scrub = V.scrubText'), src.indexOf('/** The same for every string inside')) + 'return scrub;')({});
  for (const f of [scrub, page]) {
    for (const u of ['http://tv.example:8080/bobby/hunter2/12345.ts: Server returned 403', '"http://tv.example/bobby/hunter2/12345"', 'http://p.example/play/live.php?stream=5&play_token=hunter2',
      '/api/img?u=http%3A%2F%2Ftv.example%2Flive%2Fbobby%2Fhunter2%2F1.ts', '/api/img?u=http%3A%2F%2Ftv.example%2Fget.php%3Fusername%3Dbobby%26password%3Dhunter2%26type%3Dm3u']) {
      assert.doesNotMatch(f(u), /bobby|hunter2/, u);
      assert.match(f(u), /tv\.example|p\.example/, 'which provider it was still shows');
    }
    for (const u of ['https://home.example/api/show/123', 'https://image.example/t/p/w500/abc.jpg', 'at x (https://home.example/app.js?v=ab12:310:5)']) assert.strictEqual(f(u), u);
  }
});

test('a list that takes long to come: the answer says so and it carries on; failing then, it stays with the reason', async () => {
  const http = require('http');
  const { Lists } = require('../lib/lists');
  const dir = tmp();
  const slow = http.createServer((req, res) => setTimeout(() => { if (req.url === '/bad') { res.writeHead(404); return res.end(); } res.end('#EXTM3U\n#EXTINF:-1,One\nhttp://198.51.100.7/1.ts\n'); }, req.url === '/quick' ? 0 : 250));
  await new Promise((ok) => slow.listen(0, '127.0.0.1', ok));
  const at = (p) => `http://127.0.0.1:${slow.address().port}${p}`;
  const lists = new Lists({ dir, media: {}, getSettings: () => ({ userAgent: 'x' }) });
  const settled = async (id) => { for (let i = 0; i < 80 && lists.running.has(id); i++) await wait(25); return lists.get(id).status; };
  try {
    const l = await lists.add({ type: 'url', url: at('/slow') }, undefined, { wait: 60 });
    assert.strictEqual(l.running, true);
    assert.strictEqual((await settled(l.id)).count, 1, 'it came all the same');
    const b = await lists.add({ type: 'url', url: at('/bad') }, undefined, { wait: 60 });
    assert.strictEqual(b.running, true);
    assert.match((await settled(b.id)).error, /404/);
    const q = await lists.add({ type: 'url', url: at('/quick') }, undefined, { wait: 5000 });
    assert.deepStrictEqual([q.running, q.status.count], [undefined, 1]);
    await assert.rejects(lists.add({ type: 'url', url: at('/bad') }, undefined, { wait: 5000 }), /404/);
    assert.strictEqual(lists.all().length, 3, 'one that failed while the page waited isn’t kept, as before');
  } finally { slow.close(); await lists.store.written(); lists.store.readFailed = true; clearTimeout(lists._releaseTimer); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the exported playlist leaves out what’s behind the parental lock when the admin wants that; host names are kept as names', { timeout: 240000 }, async () => {
  const dir = tmp();
  const s = await server(path.join(dir, 'data'));
  try {
    const a = await on(s, 'Alex', { pin: '4821' });
    const up = await a.raw('POST', '/api/admin/lists/upload?name=L&fileName=l.m3u', Buffer.from('#EXTM3U\n#EXTINF:-1 group-title="News",Open One\nhttp://198.51.100.7/1.ts\n#EXTINF:-1 group-title="Private",Shut One\nhttp://198.51.100.7/2.ts\n'));
    assert.strictEqual(up.status, 200, await up.text());
    for (let i = 0; i < 60 && ((await a.req('GET', '/api/catalog')).json.items || []).length < 2; i++) await wait(100);
    // (How many of each kind there are is counted once for each catalogue: right after a list more, too.)
    const counts = async () => (await a.req('GET', '/api/admin')).json.status.catalog.counts;
    assert.deepStrictEqual(await counts(), { live: 2 });
    const two = await a.raw('POST', '/api/admin/lists/upload?name=F&fileName=f.m3u', Buffer.from('#EXTM3U\n#EXTINF:-1 group-title="Films",A Film (2019)\nhttp://198.51.100.7/movie/u/p/1.mp4\n'));
    const id = (await two.json()).id;
    for (let i = 0; i < 60 && !(await counts()).movie; i++) await wait(100);
    assert.deepStrictEqual(await counts(), { live: 2, movie: 1 });
    await a.req('DELETE', '/api/admin/lists/' + id);
    for (let i = 0; i < 60 && (await counts()).movie; i++) await wait(100);
    assert.deepStrictEqual(await counts(), { live: 2 });
    assert.strictEqual((await a.req('POST', '/api/admin/locks/toggle', { kind: 'group', value: 'Private', on: true })).status, 200);
    const base = (await a.req('GET', '/api/admin')).json.status.exportBase;
    const names = async () => ((await s.client().req('GET', base + '/playlist.m3u')).text.match(/,(\w+ One)$/gm) || []).join();
    assert.strictEqual(await names(), ',Open One,,Shut One', 'as delivered: all of it, as before');
    assert.strictEqual((await a.req('PUT', '/api/admin/settings', { exportNoLocked: true })).json.exportNoLocked, true);
    assert.strictEqual(await names(), ',Open One', 'at once, not when the kept copy runs out');
    await a.req('POST', '/api/admin/locks/toggle', { kind: 'group', value: 'Private', on: false });
    assert.strictEqual(await names(), ',Open One,,Shut One');
    const h = await a.req('PUT', '/api/admin/settings', { allowedHosts: [' https://TV.example.com:8443/x?y ', 'tv2.example.com', 'http://'] });
    assert.deepStrictEqual(h.json.allowedHosts, ['tv.example.com', 'tv2.example.com']);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a broken list’s thousands of spaces or letters don’t hold the server up', () => {
  const { tidyGroup, stripShelf } = require('../lib/titles');
  const { parse } = require('../lib/parse');
  const long = ' '.repeat(40000), t = Date.now();
  assert.strictEqual(tidyGroup('NEWS' + long + 'x'), 'NEWS x');
  assert.strictEqual(stripShelf('One' + long + 'x', true), 'One x');
  const r = parse('<?xml version="1.0"?><playlist><trackList><track><title>One</title><location ' + 'a'.repeat(40000) + '>http://h.example/1.mp4</location></track></trackList></playlist>', 'http://h.example/');
  assert.strictEqual(r.items[0].name, 'One');
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`); // (it took over 10 s)
});

test('a list’s new copy: a folder that refuses the rename for a moment, and a server killed while an uploaded one is replaced', async () => {
  const http = require('http');
  const { Lists } = require('../lib/lists');
  const dir = tmp();
  const srv = http.createServer((req, res) => res.end('#EXTM3U\n#EXTINF:-1,One\nhttp://198.51.100.7/1.ts\n'));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const lists = new Lists({ dir, media: {}, getSettings: () => ({ userAgent: 'x' }) });
  const real = fs.promises.rename, realSync = fs.writeFileSync;
  try {
    let no = 1;
    const refused = Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    fs.promises.rename = async (a, b) => { if (/\.raw$/.test(b) && no-- > 0) throw refused; return real(a, b); };
    const l = await lists.add({ type: 'url', url: `http://127.0.0.1:${srv.address().port}/x.m3u` });
    assert.deepStrictEqual([l.status.ok, l.status.count], [true, 1], 'refused once');
    no = 99;
    await lists.refresh(l.id);
    assert.strictEqual(lists.get(l.id).status.ok, true, 'refused every time: written over the old one');
    fs.promises.rename = real;
    // An uploaded list replaced: until the new one is whole on disk, the old one is there.
    const up = await lists.add({ type: 'file', name: 'Up' }, Buffer.from('#EXTM3U\n#EXTINF:-1,Old\nhttp://198.51.100.7/o.ts\n'));
    const f = lists.rawFile(lists.get(up.id));
    let over = 0;
    fs.writeFileSync = (p, ...a) => { if (p === f) over++; return realSync(p, ...a); };
    await lists.replaceFile(up.id, Buffer.from('#EXTM3U\n#EXTINF:-1,New\nhttp://198.51.100.7/n.ts\n'));
    assert.strictEqual(over, 0, 'never written over in place');
    assert.match(fs.readFileSync(f, 'utf8'), /,New/);
  } finally { fs.promises.rename = real; fs.writeFileSync = realSync; srv.close(); await lists.store.written(); lists.store.readFailed = true; clearTimeout(lists._releaseTimer); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('time’s up: a watch party’s shared stream stops too, for that profile only', { timeout: 240000 }, async () => {
  const dir = tmp();
  const s = await server(path.join(dir, 'data'));
  try {
    const a = await on(s, 'Alex', { pin: '4821' }), kid = await on(s, 'Robin', { kids: true });
    assert.strictEqual((await a.req('PUT', '/api/admin/screentime/' + kid.id, { rule: { on: true, mode: 'same', same: { limit: 0 } } })).status, 200);
    const r = await kid.req('GET', '/api/fan?t=x');
    assert.strictEqual(r.status, 403, r.text);
    assert.ok(r.json.screentime.blocked);
    assert.notStrictEqual((await a.req('GET', '/api/fan?t=x')).status, 403);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Admin: “Test” says so when what’s typed isn’t saved yet; a key taken away isn’t tried', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/admin.js'), 'utf8');
  const calls = [], toasts = [], key = { value: '', defaultValue: 'old-key', focus() { this.focused = true; } };
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : any()), apply: () => any() });
  const V = new Proxy({
    t: (s) => s, tm: (s) => s, $: () => key, toast: (m) => { toasts.push(m); }, fail() {}, router: { refresh() { calls.push('refresh'); } }, esc: String,
    api: async (p) => { calls.push(p); return { ok: true }; }, put: async (p, b) => { calls.push(p); return { mdblistKey: b.mdblistKey }; },
  }, { get: (t, k) => (k in t ? t[k] : (t[k] = any())) });
  const S = { admin: {} };
  new Function('V', 'S', 'window', 'document', 'location', src)(V, S, any(), any(), any());
  const click = (a) => V.mdblistClick({ target: { closest: (q) => (q === `[${a}]` ? {} : null) } }, {});
  key.value = 'typed';
  click('data-mdb-test');
  assert.deepStrictEqual([calls, toasts, key.focused], [[], ['Save it first — the test uses what’s saved.'], true]);
  key.value = 'old-key';
  click('data-mdb-test');
  assert.deepStrictEqual(calls.splice(0), ['/api/admin/mdblist/test']);
  key.value = '';
  click('data-mdb-save'); await wait(20);
  assert.deepStrictEqual(calls.splice(0), ['/api/admin/settings', 'refresh']);
  key.value = 'new';
  click('data-mdb-save'); await wait(20);
  assert.deepStrictEqual(calls, ['/api/admin/settings', '/api/admin/mdblist/test', 'refresh']);
});

test('Admin → DVR: limits that delete recordings already made ask first; who may record doesn’t take away what’s typed', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/dvr.js'), 'utf8');
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : any()), apply: () => any() });
  const puts = [], asked = [], cfg = { access: 'everyone', dir: '', maxGB: 0, keepDays: 0, watchedDays: 0, pre: 1, post: 2 };
  const answer = () => ({ config: cfg, usage: { count: 3, bytes: 9e9, free: 1e12 }, ffmpeg: true });
  let yes = false, fields = {};
  const V = new Proxy({
    t: (s) => s, tm: (s) => s, esc: String, plural: String, adminTabs: {}, adminExtraTabs: [], toast() {}, fail() {},
    api: async () => answer(), put: async (p, b) => { puts.push(b); Object.assign(cfg, b); return answer(); }, confirm: async (m) => { asked.push(m); return yes; },
    $: () => null, $$: () => Object.keys(fields).map((k) => ({ dataset: { dvr: k }, value: String(fields[k]) })),
  }, { get: (t, k) => (k in t ? t[k] : (t[k] = any())) });
  new Function('V', 'S', 'window', 'document', 'location', src)(V, { profile: {} }, any(), any(), any());
  const body = {}; V.adminTabs.dvr(body); await wait(5);
  const save = async (f) => { fields = { dir: '', maxGB: 0, keepDays: 0, watchedDays: 0, pre: 1, post: 2, ...f }; body.onclick({ target: { closest: (q) => (q === '[data-dvr-save]' ? {} : null) } }); await wait(10); return [asked.splice(0).length, puts.splice(0).length]; };
  assert.deepStrictEqual(await save({ pre: 5 }), [0, 1], 'nothing would go');
  assert.deepStrictEqual(await save({ maxGB: 20 }), [0, 1], 'room for all of them');
  assert.deepStrictEqual(await save({ maxGB: 5 }), [1, 0], 'asked; not saved');
  yes = true;
  assert.deepStrictEqual(await save({ keepDays: 7 }), [1, 1]);
  assert.deepStrictEqual(await save({ keepDays: 30 }), [0, 1], 'kept longer');
  body.innerHTML = 'typed';
  body.onchange({ target: { name: 'dvr-access', value: 'off' } }); await wait(5);
  assert.deepStrictEqual([puts, body.innerHTML], [[{ access: 'off' }], 'typed']);
});

test('the setup guide shows a list still on its way as that, and looks again until it’s in', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/setupguide.js'), 'utf8');
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : any()), apply: () => any() });
  let page, refreshing = true, asked = 0; const later = [];
  const els = {}, view = { innerHTML: '' };
  const answer = () => ({ lists: [{ id: 'a', name: 'Big', refreshing, status: { count: refreshing ? 0 : 7 } }], status: { catalog: { counts: {} }, tmdb: {} }, settings: {} });
  const V = new Proxy({ t: (s) => s, tm: (s) => s, esc: String, plural: (n, w) => `${n} ${w}`, icon: () => '', route: (n, f) => { page = f; }, $: (q) => (q === 'dialog[open]' ? null : els[q] || (els[q] = {})), api: async () => { asked++; return answer(); } }, { get: (t, k) => (k in t ? t[k] : (t[k] = any())) });
  new Function('V', 'S', 'window', 'document', 'location', 'setTimeout', src)(V, { profile: { admin: true } }, any(), { documentElement: { contains: () => true } }, any(), (f) => later.push(f));
  page(view, { q: new Map([['s', 'lists']]) }); await wait(5);
  assert.match(els['.sg-step'].innerHTML, /Big<\/b> <span class="dim">Refreshing…/);
  refreshing = false;
  later.shift()(); await wait(5);
  assert.strictEqual(asked, 2);
  assert.match(els['.sg-step'].innerHTML, /7 item/);
  assert.strictEqual(later.length, 0, 'and no more after that');
});

test('a full disk: said in words, not filed as an error of the server’s; changes that can’t be written show in Admin', { timeout: 240000 }, async () => {
  const { JsonFile } = require('../lib/store');
  const dir = tmp(), f = path.join(dir, 'd', 'x.json');
  const unsaved = () => JsonFile.unsaved().filter((x) => x.file.startsWith(dir)); // (a busy machine writes an earlier test's file late, its folder gone)
  let s = null, j = null;
  try {
    j = new JsonFile(f, { a: 0 });
    fs.rmdirSync(path.join(dir, 'd')); // (can't be written: as with a disk that's full)
    j.data.a = 1; j.flush(true);
    assert.deepStrictEqual(unsaved(), [{ file: f, why: 'ENOENT' }]);
    fs.mkdirSync(path.join(dir, 'd')); j.flush(true);
    assert.deepStrictEqual([unsaved(), JSON.parse(fs.readFileSync(f, 'utf8')).a], [[], 1]);
    JsonFile.all.delete(j);
    // The server, with no room for a backup.
    const stub = path.join(dir, 'full.js');
    fs.writeFileSync(stub, `const fs = require('fs'), { Writable } = require('stream'), real = fs.createWriteStream;
      fs.createWriteStream = (p, ...a) => (/backups/.test(String(p)) ? new Writable({ write(c, e, cb) { cb(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })); } }) : real(p, ...a));`);
    s = await server(path.join(dir, 'data'), { NODE_OPTIONS: `--require ${stub}` });
    const a = await on(s, 'Alex', { pin: '4821' });
    const r = await a.req('POST', '/api/admin/backups');
    assert.deepStrictEqual([r.status, r.json.error], [507, 'The server’s disk is full. Make some room on it and try again.']);
    assert.deepStrictEqual((await a.req('GET', '/api/admin/errors')).json.issues.filter((x) => !/server was busy/.test(x.title)), []);
    assert.deepStrictEqual((await a.req('GET', '/api/admin')).json.status.unsaved, []);
  } finally { JsonFile.all.delete(j); if (s) await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Admin → Channel health: a setting that couldn’t be saved goes back to what it was', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web/js/health.js'), 'utf8');
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? undefined : any()), apply: () => any() });
  const failed = [], A = { opts: { on: false, from: 1, to: 6, gap: 10, skipAfter: 3 }, summary: {}, providers: [], names: {}, failing: { items: [], total: 0 } };
  const V = new Proxy({ t: (s) => s, tn: (n, s) => s, tm: (s) => s, esc: String, plural: String, icon: () => '', adminTabs: {}, adminExtraTabs: [], toast() {}, fail: (e) => failed.push(e.message), $: () => null, $$: () => [],
    api: async () => A, put: async () => { throw new Error('no'); } }, { get: (t, k) => (k in t ? t[k] : (t[k] = any())) });
  new Function('V', 'S', 'window', 'document', 'location', 'setInterval', src)(V, { profile: {} }, any(), any(), any(), () => 0);
  const body = { isConnected: true, addEventListener() {}, contains: () => false, querySelector: () => null };
  V.adminTabs.health(body); await wait(10);
  assert.match(body.innerHTML, /data-o="on">/, 'off, as saved');
  body.innerHTML = 'switched by hand';
  body.onchange({ target: { type: 'checkbox', checked: true, dataset: { o: 'on' }, hasAttribute: () => false } }); await wait(10);
  assert.deepStrictEqual(failed, ['no']);
  assert.match(body.innerHTML, /data-o="on">/);
});
