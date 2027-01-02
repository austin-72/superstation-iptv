'use strict';
// 3.0.9, seventh bug hunt: accounts, admin and what's around them — devices that lost the live connection, a profile's
// other devices, other apps' sign-in, what's saved by a title's key, recordings, saving and restoring.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const vm = require('vm');
const { spawn } = require('child_process');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(20); } return null; };
const freePort = () => require('./free-port')();
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `hunt7-${n}-`));
const root = path.join(__dirname, '..');

/** A server on its own data folder; device() is a browser of its own (its cookie, and its live connection). */
async function server(dataDir, env = {}) {
  const port = await freePort();
  const app = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const me = { out: '', code: undefined, base: `http://127.0.0.1:${port}` };
  app.stdout.on('data', (d) => { me.out += d; });
  app.stderr.on('data', (d) => { me.out += d; });
  app.on('exit', (c) => { me.code = c === null ? -1 : c; });
  me.stop = () => { try { app.kill('SIGKILL'); } catch {} };
  me.device = () => {
    const d = { cookie: '', conn: '', got: [] };
    d.raw = (method, p, body, headers = {}) => fetch(me.base + p, { method, headers: { 'X-App': '1', ...(d.cookie ? { Cookie: d.cookie } : {}), ...(d.conn ? { 'X-Conn': d.conn } : {}), ...headers }, body, redirect: 'manual' });
    d.req = async (method, p, body) => {
      const r = await d.raw(method, p, body !== undefined ? JSON.stringify(body) : undefined, body !== undefined ? { 'Content-Type': 'application/json' } : {});
      const sc = r.headers.get('set-cookie');
      if (sc) d.cookie = sc.split(';')[0];
      const t = await r.text();
      let j = null; try { j = JSON.parse(t); } catch {}
      return { status: r.status, json: j, text: t };
    };
    d.live = async () => {
      const r = await fetch(me.base + '/api/events?device=x&name=x', { headers: { Cookie: d.cookie } });
      (async () => {
        let buf = '';
        try {
          for await (const c of r.body) {
            buf += Buffer.from(c).toString('utf8');
            for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
              const f = buf.slice(0, i), e = /^event: (.*)$/m.exec(f), x = /^data: (.*)$/m.exec(f);
              if (e) { d.got.push([e[1], JSON.parse(x[1])]); if (e[1] === 'hello') d.conn = JSON.parse(x[1]).conn; }
            }
          }
        } catch {}
      })();
      assert.ok(await until(() => d.conn), 'the live connection');
    };
    return d;
  };
  await until(() => /Ready/.test(me.out) || me.code !== undefined, 30000);
  assert.match(me.out, /Ready/, me.out.slice(-600));
  return me;
}
const entry = (n, g, u, x = '') => `#EXTINF:-1 ${x} group-title="${g}",${n}\nhttp://198.51.100.7/${u}\n`;
/** Signed in as the admin (Alex), with Sam and a kids profile (Robin), and one uploaded list. */
async function household(srv, m3u) {
  const a = srv.device();
  await a.req('POST', '/api/login', { password: 'pw-test' });
  for (const p of [{ name: 'Alex', pin: '4821' }, { name: 'Sam', pin: '1111' }, { name: 'Robin', kids: true }]) assert.strictEqual((await a.req('POST', '/api/profiles', p)).status, 200);
  const ids = Object.fromEntries((await a.req('GET', '/api/boot')).json.profiles.map((x) => [x.name, x.id]));
  const as = async (name, pin) => { const d = srv.device(); await d.req('POST', '/api/login', { password: 'pw-test' }); assert.strictEqual((await d.req('POST', `/api/profiles/${ids[name]}/select`, pin ? { pin } : {})).status, 200); return d; };
  await a.req('POST', `/api/profiles/${ids.Alex}/select`, { pin: '4821' });
  assert.strictEqual((await a.raw('POST', '/api/admin/lists/upload?name=A&fileName=a.m3u', Buffer.from('#EXTM3U\n' + m3u))).status, 200);
  const items = await until(async () => { const c = (await a.req('GET', '/api/catalog')).json; return c && c.items && c.items.length ? c.items : null; });
  return { a, ids, as, items };
}

test('a device whose live connection was lost asks for what it missed once it is back', async () => {
  const conns = [];
  class ES { constructor() { this.h = {}; this.readyState = 1; conns.push(this); } addEventListener(n, f) { this.h[n] = f; } fire(n, d) { this.h[n]({ data: JSON.stringify(d) }); } close() { this.readyState = 2; } }
  const S = { profile: { id: 'p1' }, data: { progress: { film: { p: 100, d: 6000, at: 1000 }, mine: { p: 5, d: 6000, at: 1000 } }, prefs: {} }, catalogVersion: 'v1' };
  const asked = [], events = [];
  let me = { profile: { id: 'p1' }, data: { progress: { film: { p: 100, d: 6000, at: 1000 }, mine: { p: 5, d: 6000, at: 1000 } }, prefs: {} }, settings: {}, unread: 0, catalogVersion: 'v1' };
  const V = {
    debounce: (f) => () => setTimeout(f, 0), emit: (n, d) => events.push([n, d]), on() {}, device: { id: 'd', name: 'd' }, pref: () => true, updateUnread() {}, t: (x) => x, toast() {}, watch: {},
    api: (p) => { asked.push(p); return Promise.resolve(JSON.parse(JSON.stringify(me))); }, unsentProgress: () => ({ mine: { p: 900, d: 6000, at: 2000 } }), loadCatalog: () => { asked.push('catalog'); return Promise.resolve(); },
  };
  const w = { addEventListener() {}, EventSource: ES };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/realtime.js'), 'utf8'), { V, S, window: w, document: { body: {}, addEventListener() {} }, navigator: { onLine: true }, EventSource: ES, setTimeout, clearTimeout, setInterval() {}, location: {} });
  await V.refreshMe();
  asked.length = 0;
  V.rt.connect();
  conns[0].fire('hello', { conn: 'a' });
  await wait(20);
  assert.ok(!asked.includes('/api/me'), 'the first connection has nothing to catch up on');
  // Lost (the phone was locked); the TV watched on, a message came, the catalogue changed.
  conns[0].onerror();
  me = { ...me, data: { progress: { film: { p: 4000, d: 6000, at: 9000 }, mine: { p: 5, d: 6000, at: 1000 } }, prefs: {} }, unread: 2, catalogVersion: 'v2' };
  events.length = 0;
  conns[0].fire('hello', { conn: 'b' });
  await wait(20);
  assert.strictEqual(S.data.progress.film.p, 4000, 'where the other device got to');
  assert.strictEqual(S.data.progress.mine.p, 900, 'a place reached here and not sent yet stays');
  assert.strictEqual(S.unread, 2);
  assert.ok(events.some((e) => e[0] === 'catalog-stale'), 'the new catalogue is loaded');
  // Lost again for a moment, nothing new: the catalogue isn't read and indexed again.
  events.length = 0; asked.length = 0;
  conns[0].onerror();
  conns[0].fire('hello', { conn: 'c' });
  await wait(20);
  assert.ok(asked.includes('/api/me'));
  assert.ok(!asked.includes('catalog') && !events.some((e) => e[0] === 'catalog-stale'));
});

test('a profile changed elsewhere: the page follows, a playing TV loads its catalogue afterwards', async () => {
  let es = null;
  class ES { constructor() { this.h = {}; es = this; } addEventListener(n, f) { this.h[n] = f; } fire(n, d) { this.h[n]({ data: JSON.stringify(d) }); } close() {} }
  const S = { profile: { id: 'p1' }, data: { progress: {}, prefs: {} } };
  const did = [], page = { page: 'home' };
  const V = {
    debounce: (f) => f, emit: (n, d) => { if (n === 'catalog-stale') did.push(['later', d.now]); }, on() {}, device: { id: 'd', name: 'd' }, pref: () => true, updateUnread() {}, t: (x) => x, toast() {}, watch: {},
    api: () => Promise.resolve({ profile: { id: 'p1', admin: true }, data: { progress: {}, prefs: {} }, settings: {} }), renderShell: () => did.push('shell'), loadCatalog: () => { did.push('catalog'); return Promise.resolve(); }, router: { refresh: () => did.push('page') }, canManage: () => S.profile.admin,
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/realtime.js'), 'utf8'), { V, S, window: { addEventListener() {}, EventSource: ES }, document: { body: { dataset: page }, addEventListener() {} }, navigator: { onLine: true }, EventSource: ES, setTimeout, clearTimeout, setInterval() {}, location: {} });
  V.rt.connect();
  const after = async (d) => { did.length = 0; es.fire('profile', d); await wait(10); return did.slice(); };
  assert.deepStrictEqual(await after({}), ['catalog', 'shell', 'page']);
  assert.deepStrictEqual(await after({ look: true }), ['shell'], 'a new picture: only the top bar');
  page.page = 'admin';
  assert.deepStrictEqual(await after({}), ['catalog', 'shell'], 'not under an admin busy in Admin');
  page.page = 'home'; S.catLite = true; V.watch = { it: {} };
  assert.deepStrictEqual(await after({}), [['later', true], 'shell']);
});

test('one server: a profile’s other devices, other apps’ sign-in and bedtime', { timeout: 240000 }, async (t) => {
  const srv = await server(path.join(tmp('one'), 'data'));
  try {
    const { a, ids, as, items } = await household(srv, entry('Kids One', 'Kids', 'live/2.ts') + entry('Cartoon Film (2019)', 'Kids Movies', 'movie/3.mp4') + entry('Big Film (2020)', 'Movies', 'movie/5.mp4'));
    assert.strictEqual(items.length, 3);
    const phone = await as('Sam', '1111'), tv = await as('Sam', '1111');
    await phone.live(); await tv.live();

    await t.test('languages chosen on one device reach the profile’s others', async () => {
      assert.strictEqual((await phone.req('PUT', '/api/me', { langs: ['fr'] })).status, 200);
      assert.ok(await until(() => tv.got.some((e) => e[0] === 'profile' && !e[1].look), 2000), 'the TV loads its catalogue again');
      assert.ok(!phone.got.some((e) => e[0] === 'profile'), 'the phone itself did already');
      tv.got.length = 0;
      await phone.req('PUT', '/api/me', { avatar: 3 });
      assert.ok(await until(() => tv.got.some((e) => e[0] === 'profile' && e[1].look), 2000), 'a new picture: without the catalogue');
    });

    await t.test('an app asking for many things at once with the right password isn’t locked out', async () => {
      await a.req('PUT', '/api/admin/outputs', { xtream: { enabled: true } });
      const l = (await a.req('POST', `/api/admin/outputs/logins/${ids.Robin}`, { password: 'secret12' })).json;
      const api = (pw, act) => fetch(`${srv.base}/player_api.php?username=${l.user}&password=${pw}&action=${act}`);
      const st = await Promise.all(Array.from({ length: 20 }, () => api('secret12', 'get_short_epg&stream_id=1').then((r) => r.status)));
      assert.deepStrictEqual([...new Set(st)], [200], st.join());
      // Bedtime: the kids profile's login starts nothing either.
      const film = (await (await api('secret12', 'get_vod_streams')).json())[0];
      const play = () => fetch(`${srv.base}/movie/${l.user}/secret12/${film.stream_id}.mp4`, { redirect: 'manual' }).then((r) => r.status);
      assert.strictEqual(await play(), 302);
      await a.req('PUT', `/api/admin/screentime/${ids.Robin}`, { rule: { on: true, mode: 'same', same: { limit: 0 } } });
      assert.strictEqual(await play(), 403, 'time’s up in other apps too');
      // Different wrong passwords at once are still counted one by one.
      const bad = await Promise.all(Array.from({ length: 14 }, (_, i) => api('wrong-' + i, '').then((r) => r.status)));
      assert.ok(bad.includes(429), bad.join());
    });

    await t.test('a programme set to record on one device is marked on the others', async () => {
      const news = items.find((i) => i.t === 'live');
      tv.got.length = 0; phone.got.length = 0;
      const heard = async () => { const e = await until(() => tv.got.find((x) => x[0] === 'dvr'), 2000); tv.got.length = 0; return e && e[1].what; };
      const r = await phone.req('POST', '/api/dvr/record', { k: news.k, s: Date.now() + 3600e3, e: Date.now() + 7200e3, t: 'Later' });
      if (r.status === 501) return; // (no ffmpeg on this machine)
      assert.strictEqual(await heard(), 'changed');
      await a.req('DELETE', `/api/dvr/${r.json.id}`);
      assert.strictEqual(await heard(), 'changed', 'cancelled by the admin');
      assert.ok(phone.got.filter((x) => x[0] === 'dvr').length === 1, 'not told of its own');
    });

    await t.test('the new admin’s open devices hear that they are the admin', async () => {
      tv.got.length = 0;
      assert.strictEqual((await a.req('POST', `/api/admin/profiles/${ids.Sam}/make-admin`)).status, 200);
      assert.ok(await until(() => tv.got.some((e) => e[0] === 'profile'), 2000));
    });
  } finally { srv.stop(); }
});

test('a channel put in with another has its key from then on: its lock, recordings and personal lists go with it', { timeout: 240000 }, async () => {
  const dir = path.join(tmp('keys'), 'data');
  const srv = await server(dir);
  try {
    const { a, ids, as } = await household(srv, entry('FOX NEWS', 'News', 'live/1.ts') + entry('Kids One', 'Kids', 'live/2.ts'));
    await a.raw('POST', '/api/admin/lists/upload?name=B&fileName=b.m3u', Buffer.from('#EXTM3U\n' + entry('US| FOX NEWS', 'US| NEWS', 'live/21.ts') + entry('US| CNN', 'US| NEWS', 'live/22.ts')));
    // (3.0.10: a title made of several copies keeps its key when another comes first — test/n310-catalog.test.js. One that
    // is put in with another only now has that one's from then on.)
    const two = await until(async () => { const l = ((await a.req('GET', '/api/catalog')).json.items || []).filter((i) => i.n === 'FOX NEWS'); return l.length === 2 ? l : null; });
    const fox = async (other) => until(async () => { const l = ((await a.req('GET', '/api/catalog')).json.items || []).filter((i) => i.n === 'FOX NEWS'); return l.length === 1 && l[0].k !== other ? l[0] : null; });
    const was = two && two.find((i) => i.lg);
    assert.ok(was, 'two channels: one with no language, one in English');
    const sam = await as('Sam', '1111');
    const now = Date.now();
    assert.strictEqual((await sam.req('POST', '/api/dvr/record', { k: was.k, s: now + 3600e3, e: now + 7200e3, t: 'The News' })).status, 200);
    await sam.req('PUT', '/api/me/prefs', { chanLists: [{ id: 'l1', name: 'Mine', keys: ['x', was.k] }], favOrder: [was.k] });
    const list = (await sam.req('POST', '/api/lists', { name: 'Ours' })).json;
    await sam.req('PUT', `/api/lists/${list.id}`, { add: { k: was.k } });
    await a.req('PUT', `/api/admin/channels/${was.k}`, { lock: true });
    const kid = await as('Robin');
    await a.req('PUT', '/api/admin/settings', { defaultLangs: ['en'] });
    const is = await fox(was.k);
    assert.ok(is, 'one now, with the other list’s key');
    assert.strictEqual(is.lk, 1, 'still locked');
    assert.notStrictEqual((await kid.req('POST', '/api/play/sources', { k: is.k })).status, 200);
    assert.strictEqual((await sam.req('POST', '/api/play/sources', { k: is.k })).status, 423);
    assert.strictEqual((await sam.req('GET', '/api/dvr')).json.recs[0].k, is.k, 'the recording follows the channel');
    const me = (await sam.req('GET', '/api/me')).json.data;
    assert.deepStrictEqual(me.prefs.chanLists[0].keys, ['x', is.k]);
    assert.deepStrictEqual(me.prefs.favOrder, [is.k]);
    assert.deepStrictEqual((await sam.req('GET', '/api/social')).json.lists[0].items.map((x) => x.k), [is.k]);
    assert.ok(ids.Sam);
  } finally { srv.stop(); }
});

test('the bells on series and picked titles of a 24/7 channel follow a changed key', () => {
  const { Wishlist } = require('../lib/wishlist');
  const { MyChannels } = require('../lib/mychannels');
  const w = new Wishlist(tmp('wl'));
  w.setFollow('p', 'old', true); w.setFollow('p', 'quiet', false); w.setFollow('p', 'same', true);
  assert.strictEqual(w.migrateKeys('p', new Map([['old', 'new'], ['quiet', 'q2']])), 2);
  assert.deepStrictEqual([w.of('p').follow, w.of('p').mute], [['same', 'new'], ['q2']]);
  const c = { source: { type: 'titles', keys: ['old', 'k'] }, entries: [['old', 60], ['e1', 60, 'old']] };
  const m = { all: () => [c], store: { save() {} } };
  assert.strictEqual(MyChannels.prototype.migrateKeys.call(m, new Map([['old', 'new']])), 3);
  assert.deepStrictEqual(c, { source: { type: 'titles', keys: ['new', 'k'] }, entries: [['new', 60], ['e1', 60, 'new']] });
});

test('a backup restored while a file is being written: the restored one stays; a restore that fails goes on saving', async () => {
  // (A process of its own: a restore stops all saving in it.)
  const dir = tmp('restore');
  const script = `
    const fs = require('fs'), path = require('path');
    const { JsonFile } = require(${JSON.stringify(path.join(root, 'lib/store.js'))});
    const src = fs.readFileSync(${JSON.stringify(path.join(root, 'server.js'))}, 'utf8');
    const fn = /(?:async )?function restoreFiles\\(data\\) \\{[\\s\\S]*?\\n\\}\\n/.exec(src)[0];
    class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }
    const D = ${JSON.stringify(dir)}, SNAP_FILE = path.join(D, 'snap'), APP_IDS = ['x'];
    const restoreFiles = new Function('fs', 'path', 'JsonFile', 'HttpError', 'D', 'SNAP_FILE', 'APP_IDS', 'putRestored', 'RESTORING', 'RESTORED', fn + 'return restoreFiles;')(fs, path, JsonFile, HttpError, D, SNAP_FILE, APP_IDS, ...Object.values(require(${JSON.stringify(path.join(root, 'lib/restore.js'))})));
    // (A slow shared folder: the rename takes a while once it has been asked for.)
    const rename = fs.promises.rename;
    let renaming = false;
    fs.promises.rename = (a, b) => { renaming = true; return new Promise((ok) => setTimeout(ok, 120)).then(() => rename(a, b)); };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      const f = new JsonFile(path.join(D, 'accounts.json'), {}, { background: true, delay: 1 });
      f.data.v = 'before';
      f.flush();
      while (!renaming) await wait(2);
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
      await restoreFiles({ app: 'x', files: { 'accounts.json': b64({ v: 'restored' }) } });
      f.data.v = 'after'; f.save();
      await wait(250);
      const first = JSON.parse(fs.readFileSync(f.file, 'utf8')).v;
      // The next one can't be written: what's in memory is saved again, and later changes too.
      JsonFile.frozen = false;
      fs.mkdirSync(path.join(D, 'folder.json'));
      let err = '';
      try { await restoreFiles({ app: 'x', files: { 'accounts.json': b64({ v: 'restored 2' }), 'folder.json': 'e30=' } }); } catch (e) { err = e.code; }
      f.data.w = 1; f.save();
      await wait(400);
      console.log(JSON.stringify([first, err, JSON.parse(fs.readFileSync(f.file, 'utf8'))]));
    })();`;
  const out = await new Promise((ok) => { let s = ''; const c = spawn(process.execPath, ['-e', script]); c.stdout.on('data', (d) => { s += d; }); c.stderr.on('data', (d) => { s += d; }); c.on('close', () => ok(s)); });
  assert.deepStrictEqual(JSON.parse(out), ['restored', 'EISDIR', { v: 'after', w: 1 }], out);
});

test('a recording that had no room to be put together is, once there is room', { skip: !fs.existsSync('/dev/full') && 'no /dev/full' }, async () => {
  const { Dvr } = require('../lib/dvr');
  const dir = tmp('dvr');
  const notes = [];
  const dvr = new Dvr(dir, { ffmpeg: () => ({ available: false }), source: () => null, programmes: () => [], allowed: () => true, connFree: () => true, notify: (pid, r, what) => notes.push(what) }, { tick: 1e9 });
  try {
    let now = Date.now();
    dvr.now = () => now;
    const r = dvr.add('p1', { k: 'c1', s: now + 300e3, e: now + 400e3, t: 'Made' });
    r.dir = path.join(dir, 'recordings');
    fs.mkdirSync(r.dir, { recursive: true });
    r.parts = 2; r.state = 'saving';
    for (let i = 0; i < 2; i++) fs.writeFileSync(path.join(r.dir, `${r.id}.${i}.ts`), Buffer.alloc(3000, i + 1));
    const ts = path.join(r.dir, `${r.id}.ts`);
    now += 600e3;
    for (let i = 0; i < 2; i++) { // (still full ten minutes later)
      fs.symlinkSync('/dev/full', ts);
      if (i) { now += 11 * 60e3; await dvr.tick(); } else await dvr._finish(r);
      assert.ok(await until(() => r.state === 'failed', 3000));
      try { fs.unlinkSync(ts); } catch {}
    }
    assert.deepStrictEqual(notes, ['failed'], 'its viewer is told, once');
    await dvr.tick();
    assert.strictEqual(r.state, 'failed', 'not every few seconds');
    now += 11 * 60e3;
    await dvr.tick();
    assert.ok(await until(() => r.state === 'done', 3000), r.err);
    assert.strictEqual(fs.statSync(r.file).size, 6000, 'all of it');
    assert.deepStrictEqual([r.err, notes], ['', ['failed', 'done']]);
  } finally { dvr.stop(); }
});

test('a locked channel shown some hours shifted has its programme on now once unlocked', () => {
  const routes = {};
  const it = { k: 'c', t: 'live', n: 'Film channel', g: 'Films', epg: 'g1', eoff: 5, lg: [] };
  const H = 3600e3, now = Date.now();
  const progs = Array.from({ length: 48 }, (_, i) => ({ s: now - 24 * H + i * H - 1, e: now - 24 * H + (i + 1) * H - 1, t: 'P' + i }));
  require('../lib/routes-p3')({
    route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, requireProfile: (c) => c.profile, requireAdmin() {}, HttpError: Error, hub: {}, settings: () => ({}), nowCache: new Map(), lists: {},
    catalog: () => ({ get: () => it, filterFor: () => ({ test: () => true }) }), overrides: { allowed: () => true, isLocked: () => true, unlockedUntil: () => 0 },
    epg: { range: (id, a, b) => progs.filter((x) => x.e > a && x.s < b) }, progOut: (x) => ({ s: x.s, e: x.e, t: x.t }), chanShift: (x) => (x.eoff || 0) * H,
  });
  const r = routes['GET /api/parental/items']({}, {}, {}, new URLSearchParams('keys=c'), { profile: { id: 'p' }, sess: { id: 's' } });
  assert.ok(r.guide.c.some((x) => x.s + 5 * H <= now && x.e + 5 * H > now), 'what is on now, as the device shows it');
});

test('Admin → Channels writes out only the channels on the page asked for', () => {
  const routes = {};
  let written = 0;
  const items = Array.from({ length: 3000 }, (_, i) => ({ k: 'k' + i, t: 'live', n: 'Channel ' + i, num: 3000 - i, g: 'G' + i % 9, src: 'l1', lg: [], get tvgId() { written++; return 't' + i; } }));
  const { Overrides } = require('../lib/overrides');
  const ov = new Overrides(tmp('ov'));
  ov.set('gone', { hide: true, n: 'Hidden one' }, { n0: 'Hidden one', t: 'live', g0: 'G1' });
  require('../lib/routes-p3')({
    route: (m, p, fn) => { routes[`${m} ${p}`] = fn; }, requireProfile: (c) => c.profile, requireAdmin() {}, HttpError: Error, hub: {}, settings: () => ({}), nowCache: new Map(),
    lists: { all: () => [{ id: 'l1', name: 'One' }] }, catalog: () => ({ items }), overrides: ov, epg: {}, progOut: (x) => x, chanShift: () => 0,
  });
  const ask = (q) => routes['GET /api/admin/channels']({}, {}, {}, new URLSearchParams(q), {});
  const r = ask('from=100&n=50');
  assert.strictEqual(written, 50);
  assert.deepStrictEqual([r.total, r.items.length, r.items[0].num, r.items[0].srcName], [3000, 50, 101, 'One']);
  assert.deepStrictEqual(ask('show=hidden').items.map((x) => [x.k, x.hidden]), [['gone', true]]);
  assert.deepStrictEqual(ask('show=changed').items.map((x) => x.k), ['gone']);
});

test('what a guest watches isn’t written down in “Your viewing” either', () => {
  const { Viewing } = require('../lib/viewing');
  const dir = tmp('guest'), id = 'guest-0123456789ab';
  fs.mkdirSync(path.join(dir, 'viewing'));
  fs.writeFileSync(path.join(dir, 'viewing', 'guest-ffffffffffff.json'), '{}'); // (left by an earlier version)
  const { JsonFile } = require('../lib/store');
  const v = new Viewing({ dataDir: dir, catalog: () => ({ get: () => null }), userdata: { of: () => ({ data: {} }) } });
  v.record(id, { k: 'film', s: 900, t: 'movie', n: 'A film' });
  assert.strictEqual(v.summary(id, 'week').total.m, 900, 'the guest sees it while there');
  v.record('p1', { k: 'film', s: 900, t: 'movie', n: 'A film' });
  JsonFile.flushAll();
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'viewing')).sort(), ['p1.json']);
  v.forget(id);
  assert.strictEqual(v.summary(id, 'week').total.m, 0);
});

test('a file whose changes never stop is still written now and then', async () => {
  const { JsonFile } = require('../lib/store');
  const f = new JsonFile(path.join(tmp('busy'), 'stats.json'), { n: 0 }, { delay: 80, longest: 200 });
  const iv = setInterval(() => { f.data.n++; f.save(); }, 10); // (a stream going through the server: every piece is counted)
  try {
    assert.ok(await until(() => fs.existsSync(f.file), 900), 'written while the changes go on');
    const n = JSON.parse(fs.readFileSync(f.file, 'utf8')).n;
    assert.ok(await until(() => JSON.parse(fs.readFileSync(f.file, 'utf8')).n > n, 900), 'and again');
  } finally { clearInterval(iv); }
  // Quiet: written once, after its own delay, as before.
  await wait(200);
  let writes = 0; const flush = f.flush; f.flush = function (x) { writes++; return flush.call(this, x); };
  for (let i = 0; i < 5; i++) { f.data.n = -i; f.save(); }
  await wait(200);
  assert.deepStrictEqual([writes, JSON.parse(fs.readFileSync(f.file, 'utf8')).n], [1, -4]);
});

test('the server saying “not now” isn’t reported as a bug in the app', () => {
  const src = fs.readFileSync(path.join(root, 'web/js/core.js'), 'utf8');
  const fail = /V\.fail = function \(e\) \{[\s\S]*?\n\};/.exec(src)[0];
  const told = [], said = [];
  const V = { reportError: (k, e) => told.push(e.message), toast: (m) => said.push(m), tm: (m) => m };
  vm.runInNewContext(fail, { V, console: { warn() {} } });
  const err = (m, status) => Object.assign(new Error(m), { status });
  V.fail(err('The server is restarting — back in a moment.', 503));
  V.fail(err('This needs ffmpeg, which the server couldn’t find.', 501));
  V.fail(err('Not found', 404));
  assert.deepStrictEqual([told, said.length], [[], 3], 'said, not reported');
  V.fail(err('Cannot read properties of undefined', 500));
  V.fail(new TypeError('x is not a function'));
  assert.strictEqual(told.length, 2, 'real ones still are');
});

test('two programmes one after the other on one connection: the first one’s padding gives way to the second', { skip: process.platform === 'win32' }, async () => {
  const { Dvr } = require('../lib/dvr');
  const dir = tmp('b2b');
  // (A pretend recorder: writes a little to its file, the last argument, and goes on until it's told to stop.)
  const bin = path.join(dir, 'rec.sh');
  fs.writeFileSync(bin, '#!/bin/sh\ntrap "exit 0" INT TERM\nfor a; do out="$a"; [ "$a" = +faststart ] && exit 1; done\nhead -c 4000 /dev/zero > "$out"\nwhile :; do sleep 0.05; done\n');
  fs.chmodSync(bin, 0o755);
  let now = Date.now();
  let dvr = null;
  dvr = new Dvr(dir, {
    ffmpeg: () => ({ bin, available: true, netArgs: () => [] }), source: () => ({ input: 'x', headers: {} }), programmes: () => [], allowed: () => true,
    connFree: (k, id, without) => dvr.running().filter((r) => r.id !== id && r.id !== without).length < 1, // (one connection)
  }, { tick: 1e9 });
  dvr.now = () => now;
  try {
    const M = 60e3, t0 = now + 10 * M;
    const a = dvr.add('p1', { k: 'c1', s: t0, e: t0 + 30 * M, t: 'First' }), b = dvr.add('p1', { k: 'c2', s: t0 + 30 * M, e: t0 + 60 * M, t: 'Second' }); // (on another channel: two on the same one share its stream since 3.4.0)
    now = t0; await dvr.tick();
    assert.strictEqual(a.state, 'recording');
    assert.ok(await until(() => { try { return fs.statSync(path.join(dir, 'recordings', `${a.id}.0.ts`)).size === 4000; } catch { return false; } }, 3000));
    now = t0 + 29.5 * M; await dvr.tick();
    assert.deepStrictEqual([a.state, b.state], ['recording', 'waiting'], 'the second one’s early minute doesn’t cut the first short');
    now = t0 + 30 * M + 1000; await dvr.tick();
    assert.ok(await until(() => b.state === 'recording', 3000), `the second starts on time (${a.state}, ${b.state})`);
    assert.ok(await until(() => ['saving', 'done'].includes(a.state), 3000), a.state);
  } finally { dvr.stop(); }
});

test('the server goes on, at rest, when its output can no longer be written', { skip: process.platform !== 'linux', timeout: 240000 }, async () => {
  const { execFileSync } = require('child_process');
  for (const front of [false, true]) {
    const port = await freePort(), dir = path.join(tmp('pipe'), 'data');
    const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, SITE_PASSWORD: 'pw-test', MAX_MEMORY_MB: '1024' };
    for (const k of ['NO_RESPAWN', 'NO_FRONT', 'IPTV_CHILD', 'IPTV_FRONT']) delete env[k];
    if (!front) env.NO_RESPAWN = '1';
    const app = spawn(process.execPath, [path.join(root, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', code;
    app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', () => {}); app.on('exit', (c) => { code = c; });
    try {
      assert.ok(await until(() => /Ready/.test(out), 15000), out);
      const get = () => fetch(`http://127.0.0.1:${port}/`, { headers: { Accept: 'text/html' } }).then((r) => r.status, () => 0);
      assert.ok(await until(async () => await get() === 200));
      const kid = front ? Number(execFileSync('pgrep', ['-P', String(app.pid)]).toString().trim().split('\n')[0]) : app.pid;
      app.stdout.destroy(); app.stderr.destroy();
      await wait(100);
      // Something to say in each: a line in the server's log; the server stopped, which the front says.
      await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: '{"password":"pw-test"}' });
      const cookie = async () => (await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST', headers: { 'X-App': '1' }, body: '{"password":"pw-test"}' })).headers.get('set-cookie').split(';')[0];
      if (!front) {
        const h = { 'X-App': '1', 'Content-Type': 'application/json', Cookie: await cookie() };
        await fetch(`http://127.0.0.1:${port}/api/profiles`, { method: 'POST', headers: h, body: '{"name":"Alex","pin":"4821"}' });
        await fetch(`http://127.0.0.1:${port}/api/admin/backups`, { method: 'POST', headers: h, body: '{}' }); // (logs "Backup made by hand")
        const cpu = () => { const f = fs.readFileSync(`/proc/${kid}/stat`, 'utf8').split(') ')[1].split(' '); return Number(f[11]) + Number(f[12]); }; // (hundredths of a second)
        await wait(900);
        const c0 = cpu();
        await wait(700);
        assert.ok(cpu() - c0 < 20, `at rest (it used ${cpu() - c0} hundredths of a second in 0.7 s)`);
      } else {
        process.kill(kid, 'SIGKILL');
        await wait(300);
        assert.strictEqual(code, undefined, 'the front is still there');
        assert.ok(await until(async () => await get() === 200, 12000), 'and starts the server again');
      }
    } finally { try { app.kill(front && code === undefined ? 'SIGTERM' : 'SIGKILL'); } catch {} }
  }
});

test('“Play on the TV” goes on after the TV’s connection changed', async () => {
  const src = fs.readFileSync(path.join(root, 'web/js/remote.js'), 'utf8');
  const sent = [], here = [];
  let devs = [{ conn: 'new', deviceId: 'tv', ok: true }, { conn: 'x', deviceId: '', ok: false }];
  const V = {
    ls: { session: () => null }, route() {}, on() {}, $: () => null, t: (s) => s, toast() {}, fail(e) { throw e; }, play: (it, o) => here.push(o.here),
    api: (p, o) => {
      if (p === '/api/devices') return Promise.resolve(devs);
      const conn = p.split('/')[3];
      return devs.some((d) => d.conn === conn) ? (sent.push([conn, o.body.k]), Promise.resolve({ ok: true })) : Promise.reject(Object.assign(new Error('gone'), { status: 404 }));
    },
  };
  vm.runInNewContext(src, { V, S: { conn: 'phone' }, document: { body: { dataset: {} } }, Promise, Object, setTimeout, clearTimeout });
  V.drawRemoteBar = () => {};
  V.setRemoteTarget({ conn: 'old', name: 'TV', dev: 'tv' });
  assert.strictEqual(V.playOnTarget({ k: 'film', n: 'Film' }, {}), true);
  assert.ok(await until(() => sent.length || here.length, 1000));
  assert.deepStrictEqual([sent, here, V.remote.target.conn], [[['new', 'film']], [], 'new']);
  // Really gone: it plays here, as before.
  devs = [];
  V.playOnTarget({ k: 'film', n: 'Film' }, {});
  assert.ok(await until(() => here.length, 1000));
  assert.deepStrictEqual([here, V.remote.target], [[true], null]);
});

test('leaving a profile without a connection still ends on “Who’s watching?”', async () => {
  const src = fs.readFileSync(path.join(root, 'web/js/profiles.js'), 'utf8');
  const fn = /V\.leaveProfile = function \(lock\) \{[\s\S]*?\n\};/.exec(src)[0];
  let shown = 0;
  const S = { profile: { id: 'p' }, data: {}, boot: { profiles: [{ id: 'p', name: 'Sam' }] } };
  const V = { rt: { close() {} }, flushPrefs: () => Promise.resolve(), api: () => Promise.reject(Object.assign(new Error('You’re offline.'), { offline: true })), epg: { clear() {} }, ls: { get: () => 'midnight' }, applyTheme() {}, showProfiles() { shown++; } };
  let lost = null;
  const onLost = (e) => { lost = e; };
  process.on('unhandledRejection', onLost);
  try {
    vm.runInNewContext(fn, { V, S, Map, Promise });
    V.leaveProfile();
    await wait(30);
  } finally { process.off('unhandledRejection', onLost); }
  assert.deepStrictEqual([shown, S.boot.profiles.length, lost], [1, 1, null]);
});

test('a backup too big to be one string can be put back', () => {
  const zlib = require('zlib');
  const src = /function readBackup\(raw[\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(root, 'server.js'), 'utf8'));
  assert.ok(src, 'read a file at a time');
  const readBackup = new Function('zlib', src[0] + 'return readBackup;')(zlib);
  const b64 = (s) => Buffer.from(s).toString('base64');
  const data = { app: 'x', version: '3.0.9', createdAt: '2026-12-21', files: { 'accounts.json': b64('{"a":"é"}'), 'users/a "b"\\é.json': b64('x'), 'empty.json': '', '__proto__x': b64('y') } };
  const text = Buffer.from(JSON.stringify(data));
  for (const raw of [text, zlib.gzipSync(text)]) {
    assert.deepStrictEqual(readBackup(raw), data);
    assert.deepStrictEqual(readBackup(raw, 10), data, 'taken apart: the same');
  }
  assert.deepStrictEqual(readBackup(Buffer.from('{"app":"x","files":{}}'), 10), { app: 'x', files: {} });
  for (const cut of [text.length - 1, text.length - 2, text.length - 12, 60, 20]) assert.throws(() => readBackup(text.subarray(0, cut), 10), undefined, `cut at ${cut}`);
});

test('a piece of a big store that is busy when read is tried again, and never written over unread', async () => {
  const { ShardedJson, shardOf } = require('../lib/store');
  const dir = path.join(tmp('pieces'), 'meta');
  let s = new ShardedJson(dir, { delay: 10 });
  const keys = Array.from({ length: 300 }, (_, i) => 'k' + i);
  for (const k of keys) s.data.m[k] = { v: k };
  await s.flush(); ShardedJson.all.delete(s);
  const piece = (k) => path.join(dir, shardOf(k).toString(16).padStart(2, '0') + '.json');
  const a = piece('k1'), b = piece(keys.find((k) => piece(k) !== a));
  const inB = keys.filter((k) => piece(k) === b);
  const read = fs.readFileSync, warn = console.warn;
  for (const lazy of [false, true]) {
    let busyA = 2;
    fs.readFileSync = function (f, ...x) {
      if ((f === a && busyA-- > 0) || f === b) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return read.call(fs, f, ...x);
    };
    console.warn = () => {};
    try {
      s = new ShardedJson(dir, { delay: 10, lazy });
      assert.deepStrictEqual(s.data.m.k1, { v: lazy ? 'changed' : 'k1' }, 'busy for a moment: read all the same');
      s.data.m[inB[0]] = { v: 'new' }; s.data.m.k1 = { v: 'changed' };
      await s.flush(); s.flushNow();
    } finally { fs.readFileSync = read; console.warn = warn; ShardedJson.all.delete(s); }
    assert.deepStrictEqual(Object.keys(JSON.parse(read(b, 'utf8'))).sort(), inB.slice().sort(), 'busy for longer: left as it was');
    assert.strictEqual(JSON.parse(read(a, 'utf8')).k1.v, 'changed');
  }
});

test('a channel a profile may no longer watch isn’t recorded for it any more', async () => {
  const { Catalog } = require('../lib/catalog');
  const routes = {};
  const chan = { k: 'c1', t: 'live', n: 'Channel', g: 'Films', lg: ['en'], u: 'http://198.51.100.7/1.ts', src: 'l1', epg: 'g1', kids: true };
  const c = new Catalog({ lists: { all: () => [], parsed: new Map() }, epg: {}, getSettings: () => ({ defaultLangs: [] }) });
  c.items = [chan]; c.byKey = new Map([['c1', chan]]);
  const profiles = { kid: { id: 'kid', kids: true, restrictions: { types: [], maxCert: 1, blockedGroups: [] } }, sam: { id: 'sam', langs: ['fr'], restrictions: { types: [], maxCert: '', blockedGroups: [] } } };
  const now = Date.now(), H = 3600e3;
  const locks = new Set();
  const { dvr } = require('../lib/routes-p12')({
    route: (m, p, f) => { routes[`${m} ${p}`] = f; }, requireProfile: (x) => x.profile, D: tmp('may'), epg: { range: () => [{ s: now + H, e: now + 2 * H, t: 'Show', st: 'One' }] }, chanShift: () => 0,
    inputOf: () => ({ input: 'x', headers: {} }), srcList: () => 'l1', connLimit: () => 0, listUsage: () => new Map(), accounts: { profile: (id) => profiles[id] }, hub: { conns: new Set(), toProfile() {} },
    media: { available: true, ffmpegBin: '/bin/false', _netArgs: () => [] }, lists: { libraryItem() {} }, hooks: {}, catalog: () => c,
    overrides: { get hasLocks() { return locks.size > 0; }, isLocked: (it) => locks.has(it.k) },
  });
  try {
    const scheduled = (pid) => dvr.of(pid).filter((r) => r.state === 'scheduled').length;
    for (const pid of ['kid', 'sam']) { dvr.addRule(pid, { k: 'c1', ch: 'Channel', t: 'Show' }); assert.strictEqual(scheduled(pid), 1); }
    const start = (pid) => { const r = dvr.of(pid)[0]; r.s = Date.now() - 1000; r.e = Date.now() + 60e3; dvr._start(r); const st = r.state; dvr.remove(pid, r.id); return st; };
    // Locked: not for the kids profile; for a grown-up, who entered the PIN when choosing it, still.
    locks.add('c1');
    assert.strictEqual(start('kid'), 'failed');
    assert.strictEqual(start('sam'), 'recording', 'a channel not in its languages is still recorded');
    dvr.store.data.recs = [];
    dvr.scan();
    assert.deepStrictEqual([scheduled('kid'), scheduled('sam')], [0, 1]);
    // Blocked by category.
    locks.clear();
    profiles.kid.restrictions.blockedGroups = ['films'];
    dvr.store.data.recs = [];
    dvr.scan();
    assert.strictEqual(scheduled('kid'), 0);
    profiles.kid.restrictions.blockedGroups = [];
    dvr.scan();
    assert.strictEqual(scheduled('kid'), 1, 'and again once it may');
  } finally { dvr.stop(); }
});

test('a 24/7 channel keeps its series when their provider doesn’t answer as it’s made again', async () => {
  const { MyChannels } = require('../lib/mychannels');
  const show = { k: 'show', t: 'show', n: 'A show', g: 'Drama', lg: ['en'] };
  let down = false;
  const catalog = { items: [show], get: (k) => (k === 'show' ? show : null), episodes: async () => { if (down) throw new Error('timed out'); return [{ k: 'e1', d: 60 }, { k: 'e2', d: 90 }]; } };
  const lists = { extras: [], guideProviders: {}, parsed: new Map(), guides: () => [], _syncGuides() {}, onChange() {} };
  const log = console.log; console.log = () => {};
  try {
    const m = new MyChannels({ dir: tmp('mych'), catalog, lists, getSettings: () => ({}) });
    const c = await m.create({ name: 'Drama all day', source: { type: 'category', value: 'Drama', kind: 'show' }, order: 'order' });
    const was = JSON.stringify(m.get(c.id).entries);
    assert.strictEqual(m.get(c.id).entries.length, 2);
    down = true;
    await m.rebuildAll();
    assert.strictEqual(JSON.stringify(m.get(c.id).entries), was);
    assert.strictEqual(lists.parsed.get('mych').items.length, 1, 'still a channel');
  } finally { console.log = log; }
});

test('episodes watched stay watched when TMDB names their series differently', async () => {
  const { Catalog } = require('../lib/catalog');
  const { UserData } = require('../lib/userdata');
  const items = [{ name: 'Tom and Jerry', type: 'show', url: '', group: 'Cartoons', xt: { kind: 'series', id: 7 } }];
  const eps = [{ id: 1, season: 1, episode: 1, url: 'http://p/1.mkv' }, { id: 2, season: 1, episode: 2, url: 'http://p/2.mkv' }, { id: 3, season: 0, episode: 0, url: 'http://p/3.mkv' }];
  const lists = { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items, epgUrls: [] }]]), xtSeries: async () => ({ info: {}, episodes: eps }) };
  const c = new Catalog({ lists, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ hiddenGroups: [], hiddenKeys: [], groupRules: [] }) });
  let name = '', lang = null;
  c.decorate = (it) => { if (name) it.n = name; if (lang) it.lg = [lang]; };
  const u = new UserData(tmp('eps'));
  const last = {};
  let moves = 0;
  c.onEpisodes = (show, now, list) => { const was = last[show.k]; last[show.k] = now; if (was && String(was) !== String(now)) moves += u.migrateKeys('p', Catalog.episodeKeysMoved(list, was, now)); };
  const log = console.log; console.log = () => {};
  try {
    c.build();
    const sk = c.items.find((i) => i.t === 'show').k;
    for (const e of await c.episodes(sk)) u.progress('p', { k: e.k, p: 100 + e.e, d: 1000, sk, t: 'episode' });
    const check = async (what) => { for (const e of await c.episodes(sk)) assert.strictEqual((u.of('p').data.progress[e.k] || {}).p, 100 + e.e, `${what}: S${e.s}E${e.e}`); };
    name = 'Tom & Jerry'; c.build();
    await check('another name');
    lang = 'de'; c.build();
    await check('another language');
    assert.ok(moves >= 6);
    const n = moves; c.build(); await check('the same again');
    assert.strictEqual(moves, n);
    assert.strictEqual(Object.keys(u.of('p').data.progress).length, 3);
  } finally { console.log = log; }
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /catalog\.onEpisodes = /);
});

test('saving a small file doesn’t hold the server up either, and a full disk isn’t tried three times a second', async () => {
  const { JsonFile } = require('../lib/store');
  const f = new JsonFile(path.join(tmp('small'), 'accounts.json'), { n: 0 }, { delay: 5 });
  const mine = (p) => String(p).startsWith(f.file);
  const was = {}, held = [];
  for (const n of ['writeFileSync', 'copyFileSync', 'renameSync', 'existsSync']) { was[n] = fs[n]; fs[n] = function (p, ...a) { if (mine(p)) held.push(n); return was[n].call(fs, p, ...a); }; }
  const write = fs.promises.writeFile, err = console.error;
  try {
    for (let i = 1; i <= 3; i++) { f.data.n = i; f.save(); await wait(60); await f._bg; }
    assert.deepStrictEqual(held, []);
    assert.strictEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')).n, 3);
    assert.strictEqual(JSON.parse(fs.readFileSync(f.file + '.bak', 'utf8')).n, 2, 'the one before is kept, as always');
    // The disk is full.
    let tries = 0;
    console.error = () => {};
    fs.promises.writeFile = async (p, ...a) => { if (mine(p)) { tries++; throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); } return write.call(fs.promises, p, ...a); };
    f.data.n = 4; f.save();
    await wait(500);
    assert.strictEqual(tries, 1);
    assert.ok(f._timer, 'tried again later');
    // (Stopping: written straight away; once there's room, saved.)
    fs.promises.writeFile = write;
    f.flush(true);
    assert.strictEqual(JSON.parse(fs.readFileSync(f.file, 'utf8')).n, 4);
  } finally { Object.assign(fs, was); fs.promises.writeFile = write; console.error = err; clearTimeout(f._timer); }
});

test('a live connection that went silent is made again', async () => {
  const conns = [];
  class ES { constructor() { this.h = {}; this.readyState = 1; conns.push(this); } addEventListener(n, f) { this.h[n] = f; } fire(n, d) { this.h[n]({ data: JSON.stringify(d) }); } close() { this.readyState = 2; } }
  let now = 1e12, tick = null, asked = 0;
  const S = { profile: { id: 'p1' }, data: { progress: {}, prefs: {} }, heardCatalog: 'v1' };
  const V = {
    debounce: (f) => f, emit() {}, on() {}, device: { id: 'd', name: 'd' }, pref: () => true, updateUnread() {}, t: (x) => x, toast() {}, watch: {},
    api: (p) => { if (p === '/api/me') asked++; return Promise.resolve({ profile: { id: 'p1' }, data: { progress: {}, prefs: {} }, settings: {}, catalogVersion: 'v1' }); },
  };
  class FakeDate extends Date { static now() { return now; } }
  vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/realtime.js'), 'utf8'), { V, S, Date: FakeDate, window: { addEventListener() {}, EventSource: ES }, document: { body: {}, addEventListener() {} }, navigator: { onLine: true }, EventSource: ES, setTimeout, clearTimeout, setInterval: (f, ms) => { if (ms === 20000) tick = f; }, location: {} });
  const pass = (s) => { for (; s > 0; s -= 20) { now += 20000; tick(); } };
  V.rt.connect();
  conns[0].fire('hello', { conn: 'a' });
  // A server from before this says nothing the page can see: left alone.
  pass(300);
  assert.strictEqual(conns.length, 1);
  for (let i = 0; i < 10; i++) { conns[0].fire('ka', 1); pass(20); }
  assert.strictEqual(conns.length, 1);
  // The page asleep for an hour, the connection fine: what the server said is only on its way in.
  now += 3600e3; tick(); pass(20); conns[0].fire('ka', 1); pass(60);
  assert.strictEqual(conns.length, 1);
  // Nothing more.
  pass(60);
  assert.strictEqual(conns.length, 2, 'connected again');
  assert.strictEqual(asked, 0);
  conns[1].fire('hello', { conn: 'b' });
  await wait(5);
  assert.strictEqual(asked, 1, 'and what was missed is asked for');
  assert.match(fs.readFileSync(path.join(root, 'lib/social.js'), 'utf8'), /event: ka/);
});

test('two entries that become one title keep the place watched last', () => {
  const { UserData } = require('../lib/userdata');
  const u = new UserData(tmp('merge'));
  const d = u.of('p').data;
  for (const flip of [false, true]) {
    const a = ['stays', { p: 300, d: 6000, w: false, at: 1000 }], b = ['goes', { p: 3600, d: 6000, w: false, at: 9000 }];
    d.progress = Object.fromEntries(flip ? [b, a] : [a, b]);
    u.migrateKeys('p', new Map([['goes', 'stays']]));
    assert.deepStrictEqual(d.progress, { stays: { p: 3600, d: 6000, w: false, at: 9000 } });
    d.progress = Object.fromEntries([['stays', { p: 0, d: 6000, w: true, at: 1000 }], b, ['other', { p: 5, at: 1 }]]);
    u.migrateKeys('p', new Map([['goes', 'stays']]));
    assert.deepStrictEqual(d.progress, { stays: { p: 3600, d: 6000, w: true, at: 9000 }, other: { p: 5, at: 1 } });
  }
});

test('new episodes are announced only of series the profile may still see', async () => {
  const fn = /function seriesFollowers\(\) \{[\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(root, 'server.js'), 'utf8'))[0];
  const shows = { ok: { k: 'ok', t: 'show', n: 'Fine' }, blocked: { k: 'blocked', t: 'show', n: 'Blocked' }, locked: { k: 'locked', t: 'show', n: 'Locked' } };
  const cat = { get: (k) => shows[k] || { k, s: 1, e: 2 }, filterFor: (p) => ({ test: (it) => !(p.kids && it.k === 'blocked') }), shows: new Map(Object.keys(shows).map((k) => [k, [k + '1', k + '2']])) };
  const told = [];
  const followers = new Function('accounts', 'userdata', 'catalog', 'followsOf', 'overrides', `${fn} return seriesFollowers;`)(
    { profiles: [{ id: 'kid', kids: true }, { id: 'sam' }] },
    { prefs: () => ({}), of: () => ({ data: { list: Object.keys(shows), history: [], progress: {} } }) },
    cat, () => [], { hasLocks: true, isLocked: (it) => it.k === 'locked' });
  const look = new (require('../lib/newepisodes').NewEpisodes)({
    store: { data: { m: Object.fromEntries(Object.keys(shows).map((k) => [k, { eps: [k + '1'], at: 1 }])) }, save() {} },
    catalog: () => cat, followers, has: () => false, log() {}, tell: (pid, show) => told.push(pid + ':' + show.k) });
  const run = () => look.check();
  await run();
  assert.deepStrictEqual(told.sort(), ['kid:ok', 'sam:blocked', 'sam:locked', 'sam:ok']);
});

test('a setting changed while the server can’t be reached is kept and sent again', async () => {
  const src = /\/\/ Changes made close together[\s\S]*?V\.unsentPrefs = [^\n]*\n/.exec(fs.readFileSync(path.join(root, 'web/js/store.js'), 'utf8'))[0];
  const sent = [], timers = [];
  let fails = null;
  let said = 0;
  const V = { debounce: (f) => f, fail() { said++; }, flushProgress: () => Promise.resolve(), api: (p, o) => { sent.push(o.body); return fails ? Promise.reject(fails) : Promise.resolve({}); } };
  const change = vm.runInNewContext(`var progressGen = 0, pendingProgress = {}, retryProgressT = 0; ${src}; (function (k, v) { prefPatch[k] = v; return sendPrefs(); })`, { V, Object, Promise, setTimeout: (f, ms) => { if (ms === 30000) timers.push(f); return timers.length || 1; }, clearTimeout() {} });
  const mine = () => JSON.parse(JSON.stringify(V.unsentPrefs()));
  fails = Object.assign(new Error('Can’t reach the server.'), { offline: true });
  await change('theme', 'ocean');
  await change('theme', 'forest'); await change('volume', 0.5);
  assert.deepStrictEqual(mine(), { theme: 'forest', volume: 0.5 }, 'the last of each');
  assert.strictEqual(timers.length, 1);
  timers[0](); await wait(5);
  assert.deepStrictEqual([said, timers.length, mine()], [3, 2, { theme: 'forest', volume: 0.5 }], 'still away: tried again later, and not said again');
  fails = null; sent.length = 0;
  timers[1](); await wait(5);
  assert.deepStrictEqual([JSON.parse(JSON.stringify(sent)), mine()], [[{ theme: 'forest', volume: 0.5 }], {}]);
  // Turned down: not sent again. And nothing goes on to the next profile.
  fails = Object.assign(new Error('no'), { status: 400 });
  await change('theme', 'x');
  assert.deepStrictEqual(mine(), {});
  fails = Object.assign(new Error('offline'), { offline: true });
  await change('theme', 'y');
  await V.flushPrefs();
  assert.deepStrictEqual(mine(), {});
});

test('an intro marked by hand, and the copy of a channel put first, follow a changed key', () => {
  const { Markers } = require('../lib/markers');
  const { Health } = require('../lib/health');
  const eps = { e1: { k: 'e1', t: 'episode' }, n1: { k: 'n1', t: 'episode' } };
  const m = new Markers({ dataDir: tmp('mk'), catalog: { get: (k) => eps[k] }, media: {}, inputOf() {} });
  m.set('e1', 'intro', 10, 70);
  m.store.data.m.n1 = { intro: { start: 1, end: 2 }, credits: null, src: 'audio' };
  m.store.data.seasons['old:2'] = { done: true, keys: ['e1', 'e9'] };
  assert.strictEqual(m.migrateKeys(new Map([['old', 'new'], ['e1', 'n1'], ['zz', 'y']])), 3);
  assert.deepStrictEqual(m.get('n1'), { intro: { start: 10, end: 70 }, credits: null, src: 'manual' }, 'marked by hand wins over worked out');
  assert.deepStrictEqual([m.get('e1').intro, m.store.data.seasons], [null, { 'new:2': { done: true, keys: ['n1', 'e9'] } }]);
  const h = new Health(tmp('hl'), { catalog: () => ({ items: [] }) });
  h.prefer('c1', 'copy-b'); h.prefer('c2', 'copy-a');
  assert.strictEqual(h.migrateKeys(new Map([['c1', 'c9']])), 1);
  assert.deepStrictEqual(h.d.prefer, { c2: 'copy-a', c9: 'copy-b' });
  // Both are among what the server moves when keys change.
  const src = /function moveSaved\(map\) \{[\s\S]*?\n\}/.exec(fs.readFileSync(path.join(root, 'server.js'), 'utf8'))[0];
  assert.match(src, /markers\.migrateKeys\(map\)[\s\S]*p9Hooks\.renamed\(map\)/);
});

test('Your viewing: a series whose key changed is listed once, with all its time', () => {
  const { Viewing } = require('../lib/viewing');
  const items = { a: { k: 'a', t: 'show', n: 'The Show' } };
  const dir = tmp('vw');
  const v = new Viewing({ dataDir: dir, catalog: () => ({ get: (k) => items[k] }), userdata: { of: () => ({ data: {} }) } });
  v.record('p', { k: 'a:1', t: 'episode', sk: 'a', s: 1200 });
  items.b = { k: 'b', t: 'show', n: 'The Show' }; delete items.a;
  const map = new Map([['a', 'b'], ['x', 'y']]);
  assert.strictEqual(v.migrateKeys('p', map), 1);
  v.record('p', { k: 'b:2', t: 'episode', sk: 'b', s: 600 });
  for (const per of ['week', 'month', 'year']) assert.deepStrictEqual(v.summary('p', per).shows, [{ k: 'b', n: 'The Show', s: 1800, here: true }], per);
  assert.strictEqual(v.migrateKeys('nobody', map), 0);
  assert.ok(!fs.existsSync(path.join(dir, 'viewing', 'nobody.json')));
  assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /p10\.viewing\.migrateKeys\(pr\.id, map\)/);
});

test('a change heard of while requests can’t get through is asked for again', async () => {
  let es = null, again = null, down = null, asked = 0;
  class ES { constructor() { this.h = {}; this.readyState = 1; es = this; } addEventListener(n, f) { this.h[n] = f; } fire(n, d) { this.h[n]({ data: JSON.stringify(d) }); } close() {} }
  const S = { profile: { id: 'p1' }, data: { progress: {}, prefs: {}, list: [] } };
  const V = {
    debounce: (f) => () => setImmediate(f), emit() {}, on() {}, device: { id: 'd', name: 'd' }, pref: () => true, updateUnread() {}, t: (x) => x, toast() {}, watch: {},
    api: (p) => { if (p !== '/api/me') return Promise.resolve({}); asked++; return down ? Promise.reject(down) : Promise.resolve({ profile: { id: 'p1' }, data: { progress: {}, prefs: {}, list: ['film'] }, settings: {}, unread: 0 }); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/realtime.js'), 'utf8'), { V, S, window: { addEventListener() {}, EventSource: ES }, document: { body: {}, addEventListener() {} }, navigator: { onLine: true }, EventSource: ES, setTimeout: (f, ms) => { if (ms === 10000) { again = f; return 1; } return setTimeout(f, ms); }, clearTimeout, setInterval() {}, location: {} });
  V.rt.connect(); es.fire('hello', { conn: 'a' });
  down = Object.assign(new Error('You’re offline.'), { offline: true });
  es.fire('data', { field: 'list' }); await wait(20);
  assert.ok(again, 'later');
  let f = again; again = null; f(); await wait(20);
  assert.ok(again, 'still away: later again');
  down = null; again(); again = null; await wait(20);
  assert.deepStrictEqual([...S.data.list], ['film']);
  // Turned away (signed out): not asked over and over.
  down = Object.assign(new Error('no'), { status: 401 }); asked = 0;
  es.fire('data', { field: 'list' }); await wait(20);
  assert.deepStrictEqual([asked, again], [1, null]);
});

/** A catalogue of one list's entries: [name, type] → { c, by(name) }. */
function shelf(entries, more = {}) {
  const { Catalog } = require('../lib/catalog');
  const l = { id: 'l', type: 'm3u', enabled: true };
  const items = entries.map((x, i) => (Array.isArray(x) ? { name: x[0], type: x[1] === 'episode' ? 'series' : x[1], url: `http://127.0.0.1/${x[1] === 'episode' ? 'series' : x[1]}/${i}`, group: 'Things' } : x));
  const c = new Catalog({ lists: { all: () => [l], parsed: new Map([['l', { items }]]), ...more }, epg: null, getSettings: () => ({}) });
  c.build();
  return c;
}

test('titles whose names are read better since 3.0.9 take along what was saved by their old keys', () => {
  // (Keys as 3.0.8 made them.)
  const was = { 'EN - IT (2017)': ['movie', 'fgwwawZfsTa', 'IT'], 'EN - US (2019)': ['movie', 'RkTlrK1zYZx', 'US'], 'IT: Chapter Two (2019)': ['movie', 'sn_SJbiJj8S', 'IT: Chapter Two'],
    '(Re)Assignment (2016)': ['movie', 'qacoZPWIPkY', '(Re)Assignment'], 'EN - (500) Days of Summer (2009)': ['movie', 'jN-5N3LDlJg', '(500) Days of Summer'], 'ITV +1': ['live', 'TFtDRFO9KVF', 'ITV +1'], 'EN - 1923 S01E01': ['episode', 'tDKXU1d4tcc', '1923 S01E01'] };
  const c = shelf(Object.entries(was).map(([n, x]) => [n, x[0]]));
  for (const [n, [, old, now]] of Object.entries(was)) { const it = c.get(c.renamed.get(old) || old); assert.ok(it, n); assert.strictEqual(it.n, now); }
  assert.strictEqual((c.get(c.renamed.get('wSVvw8WoRkO')) || {}).n, '1923', 'the series too');
  // What TMDB had for the wrong name isn't taken for the right one's.
  assert.ok(c.reread.has('fgwwawZfsTa') && !c.reread.has('TFtDRFO9KVF'));
  // An ordinary name is only read once more when a new rule had a say in it.
  const plain = shelf([['EN - Heat (1995)', 'movie'], ['UK: BBC One', 'live']]);
  assert.strictEqual(plain.reread.size, 0);
  const { asBefore } = require('../lib/langs');
  assert.strictEqual(asBefore.on, false);
});

test('two series of one name keep their episodes apart, and an Xtream series read better takes its episodes along', async () => {
  const xt = (id, name, y, tmdb) => ({ type: 'show', name, year: y, tmdb, group: 'Series', xt: { kind: 'series', id } });
  const moved = [];
  const c = shelf([xt(1, 'EN - One Piece (1999)', 1999, '37854'), xt(2, 'EN - One Piece (2023)', 2023, '111110'), xt(3, 'EN - US (2019)', 2019)], {
    xtSeries: async (l, id) => ({ info: {}, episodes: [{ id: `${id}1`, season: 1, episode: 1, title: 'One', url: `http://127.0.0.1/${id}1` }] }),
  });
  const { Catalog, keyOf, norm } = require('../lib/catalog');
  c.onEpisodes = (show, now, eps, before) => { if (before) moved.push(...Catalog.episodeKeysMoved(eps, before, now)); };
  const shows = c.items.filter((x) => x.t === 'show');
  const eps = {};
  for (const s of shows) eps[`${s.n} ${s.y}`] = (await c.episodes(s.k))[0];
  assert.notStrictEqual(eps['One Piece 1999'].k, eps['One Piece 2023'].k);
  assert.strictEqual(c.get(eps['One Piece 1999'].k).u, 'http://127.0.0.1/11');
  assert.strictEqual(c.get(eps['One Piece 2023'].k).u, 'http://127.0.0.1/21');
  assert.deepStrictEqual(moved, [[keyOf(`E:${norm('2019)')}:1:1:en`), eps['US 2019'].k]]);
});

test('a portal’s page that fails is asked for again, and what still doesn’t come is kept from the saved copy', async () => {
  const { Stalker } = require('../lib/stalker');
  const s = new Stalker(), l = { id: 'S', name: 'Portal', portal: 'http://127.0.0.1:9/c/', mac: '00:1A:79:00:00:01' };
  s._relogin = async () => ({}); s.account = async () => ({});
  let fail = () => false; const asked = [];
  s.call = async (x, q) => {
    if (q.action === 'get_genres') return [];
    if (q.action === 'get_all_channels') return [{ id: 1, name: 'One' }];
    if (fail(q)) { asked.push(q.p || q.action); throw new Error('HTTP 503'); }
    if (q.action === 'get_categories') return q.type === 'vod' ? [{ id: '5', title: 'Films' }] : [];
    const p = Number(q.p);
    return { total_items: 6, max_page_items: 2, data: [1, 2].map((i) => ({ id: `${p}${i}`, name: `Film ${p}${i}` })) };
  };
  const names = (d) => d.vod.map((v) => v.id).sort().join();
  const all = '11,12,21,22,31,32';
  const whole = await s.load(l, () => null);
  assert.strictEqual(names(whole), all);
  let once = 0;
  fail = (q) => q.p === '2' && !once++;
  assert.strictEqual(names(await s.load(l, () => null)), all, 'one lost answer: asked for again');
  for (const [why, f] of [['a page', (q) => q.p === '3'], ['the first page', (q) => q.p === '1'], ['the categories', (q) => q.action === 'get_categories' || q.p]]) {
    fail = f;
    const d = await s.load(l, () => whole);
    assert.strictEqual(names(d), all, why);
    assert.strictEqual(d.vodCats.length, 1, why);
  }
  // Another portal's copy isn't mixed in; and with nothing saved, what came is what there is.
  fail = (q) => q.p === '3';
  assert.strictEqual(names(await s.load({ ...l, mac: '00:1A:79:00:00:02' }, () => whole)), '11,12,21,22');
  // A portal that stopped answering isn't asked for every page there is.
  asked.length = 0; fail = (q) => q.action === 'get_ordered_list';
  const call = s.call;
  s.call = async (x, q) => (q.action === 'get_categories' ? Array.from({ length: 200 }, (_, i) => ({ id: String(i), title: 'C' + i })) : call(x, q));
  await s.load(l, () => whole);
  assert.ok(asked.length <= 26, String(asked.length));
});

test('requests with nonsense in them are turned down or tidied, not filed as errors of the server', async () => {
  const { UserData } = require('../lib/userdata');
  const u = new UserData(tmp('ud'));
  assert.deepStrictEqual(u.setHome('p', { order: 5, hidden: 'x', pinned: [1] }), { order: [], hidden: [], pinned: ['1'] });
  const srv = await server(tmp('bad'));
  try {
    const { a } = await household(srv, '#EXTINF:-1 group-title="A",One\nhttp://127.0.0.1:9/1.ts\n');
    assert.strictEqual((await a.req('POST', '/api/admin/lists-order', { ids: 5 })).status, 400);
    for (const [p, b] of [['/api/home', { order: 5 }], ['/api/admin/settings', { proxies: [null], groupRules: [null], relay: 5 }], ['/api/admin/integrations', { subdl: 5, opensubtitles: 'x' }], ['/api/admin/errors-settings', 5]]) assert.strictEqual((await a.req('PUT', p, b)).status, 200, p);
    // (Not that this computer was too busy with other tests to answer: that's reported too.)
    assert.deepStrictEqual((await a.req('GET', '/api/admin/errors')).json.issues.filter((x) => !/^The server was busy/.test(x.title)), []);
  } finally { srv.stop(); }
});
