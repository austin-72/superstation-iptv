'use strict';
// 3.1.0: saving to the server, a download's list and sound, and Movies and Series by list, with a real server, a pretend
// provider and ffmpeg. (The rules one by one: server-downloads, download-sources and library-sources.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn, spawnSync } = require('child_process');
const cfg = require('../lib/config');
const { ServerDownloads } = require('../lib/server-downloads');
const { Held } = require('../lib/held');
const { JsonFile } = require('../lib/store');

const skip = spawnSync(cfg.ffmpeg, ['-version']).status !== 0 && 'no ffmpeg';
const probe = cfg.ffprobe || cfg.ffmpeg.replace(/ffmpeg([^/\\]*)$/, 'ffprobe$1');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `saving-${n}-`));
const until = async (fn, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms;) { const x = await fn(); if (x) return x; await wait(100); } return false; };
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

// ---------------------------------------------------------------- folders as they are in Docker on Windows
const admin = { id: 'a', admin: true };
function queueIn(link) {
  const root = tmp('q'), dir = path.join(root, 'videos');
  fs.mkdirSync(dir);
  const it = { k: 'a', t: 'movie', n: 'Trees', y: 2020 };
  const seen = [];
  const deps = {
    D: root, changed() {}, settings: () => ({}), accounts: { realProfile: () => admin }, link,
    lists: { all: () => [{ id: 'dest', type: 'folder', name: 'Videos', folders: [dir] }], refresh: async () => {} },
    item: () => it, itemAsync: async () => it, copiesFor: () => [-1], inputOf: () => ({ input: 'https://example.invalid/a' }), dlSpot: () => null, held: new Held({ used: () => 0 }),
    media: { canDecode: () => true, soundCopies: () => true, hdrKind: () => '', probe: async () => ({ height: 1080, duration: 60, vcodec: 'hevc', acodec: 'aac', audio: [{ i: 0, codec: 'aac' }] }), mp4(i, o, r, out) { seen.push(o); out.end('video'); } },
  };
  const open = () => { const q = new ServerDownloads(deps); q.wake = () => {}; return q; };
  return { root, dir, q: open(), open, seen, one: { destination: 'dest', keys: ['a'], height: 0 }, file: path.join(dir, 'movies', 'Trees (2020).mp4') };
}
const nolinks = async () => { throw Object.assign(new Error('no links here'), { code: 'EPERM' }); };

test('a folder that can’t make hard links gets the film all the same, and never loses one that’s there', async () => {
  const x = queueIn(nolinks);
  await x.q.configure({ destinations: ['dest'], access: 'admin' });
  await x.q.add(admin, x.one);
  await x.q.next();
  assert.strictEqual(x.q.data.jobs[0].state, 'done', x.q.data.jobs[0].error);
  assert.strictEqual(fs.readFileSync(x.file, 'utf8'), 'video');
  assert.deepStrictEqual(fs.readdirSync(x.dir).sort(), ['.superstation-downloads', 'movies'], 'nothing left over');
  assert.deepStrictEqual([x.seen[0].transcode, x.seen[0].videoTag], [false, 'hvc1'], '“Original” keeps an HEVC picture as it is');
  // One that turns up while it's being saved: kept.
  fs.unlinkSync(x.file);
  const mp4 = x.q.deps.media.mp4;
  x.q.deps.media.mp4 = (i, o, r, out) => { fs.writeFileSync(x.file, 'mine'); mp4(i, o, r, out); };
  await x.q.add(admin, x.one);
  await x.q.next();
  assert.deepStrictEqual([x.q.data.jobs[1].state, x.q.data.jobs[1].error], ['failed', 'A file already exists at the destination.']);
  assert.strictEqual(fs.readFileSync(x.file, 'utf8'), 'mine');
  JsonFile.flushAll();
});

test('the same folder under new numbers after a restart is still the one chosen; another in its place isn’t', async () => {
  const x = queueIn();
  await x.q.configure({ destinations: ['dest'], access: 'admin' });
  JsonFile.flushAll();
  fs.cpSync(x.dir, x.dir + '2', { recursive: true });
  fs.renameSync(x.dir, x.dir + '-old');
  fs.renameSync(x.dir + '2', x.dir);
  const q = x.open();
  assert.strictEqual((await q.view(admin)).destinations.length, 1);
  fs.unlinkSync(path.join(x.dir, '.superstation-downloads')); // (an empty folder where the disk was)
  assert.strictEqual((await q.view(admin)).destinations.length, 0);
});

test('a disk that’s nearly full isn’t filled', async (t) => {
  const x = queueIn();
  await x.q.configure({ destinations: ['dest'], access: 'admin' });
  t.mock.method(fs.promises, 'statfs', async () => ({ blocks: 1000, bavail: 10, bsize: 4096 }));
  await x.q.add(admin, x.one);
  await x.q.next();
  assert.deepStrictEqual([x.q.data.jobs[0].state, x.q.data.jobs[0].error, x.seen.length], ['failed', 'The destination is full.', 0]);
  JsonFile.flushAll();
});

// ---------------------------------------------------------------- the whole of it
/** Six seconds of film, `h` lines high, with English and French sound. */
function film(h) {
  const f = path.join(tmp('film'), h + '.mkv');
  const r = spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${h * 2}x${h}:rate=25`, '-f', 'lavfi', '-i', 'sine=440', '-f', 'lavfi', '-i', 'sine=880', '-map', '0', '-map', '1', '-map', '2', '-t', '6',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=fra', f]);
  assert.strictEqual(r.status, 0, String(r.stderr));
  return fs.readFileSync(f);
}
async function provider(data, name) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), a = u.searchParams.get('action') || '';
    if (u.pathname === '/player_api.php') {
      const j = !a ? { user_info: { auth: 1, status: 'Active', exp_date: '0', max_connections: '2' }, server_info: { timezone: 'UTC' } } : a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Drama' }]
        : a === 'get_vod_streams' ? [{ stream_id: 7, name: 'Trees (2020)', category_id: '1', container_extension: 'mkv' }, { stream_id: 8, name: `Only on ${name} (2019)`, category_id: '1', container_extension: 'mkv' }] : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(j));
    }
    if (!u.pathname.startsWith('/movie/')) { res.writeHead(404); return res.end(); }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), s = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes', 'Content-Length': z - s + 1, ...(m ? { 'Content-Range': `bytes ${s}-${z}/${data.length}` } : {}) });
    res.end(data.subarray(s, z + 1));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

test('a film saved to the server: from the list chosen, with the sound chosen; and Movies by list', { skip, timeout: 120000 }, async () => {
  const one = await provider(film(120), 'one'), two = await provider(film(240), 'two');
  const port = await freePort(), data = tmp('data'), videos = tmp('videos');
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
  const person = () => {
    let cookie = '';
    return async (method, u, body) => {
      const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const sc = r.headers.getSetCookie(); if (sc.length) cookie = [...new Map((cookie ? cookie.split('; ') : []).concat(sc.map((c) => c.split(';')[0])).map((c) => [c.split('=')[0], c])).values()].join('; ');
      return { status: r.status, body: await r.json().catch(() => null) };
    };
  };
  const api = person();
  const film0 = async () => ((await api('GET', '/api/catalog')).body.items || []).find((i) => i.n.startsWith('Trees'));
  try {
    assert.ok(await until(() => /Ready/.test(out)), out);
    await api('POST', '/api/login', { password: 'pw-test' });
    await api('POST', '/api/profiles', { name: 'Alex', avatar: 1, pin: '1234' });
    for (const [n, p] of [['First', one], ['Second', two]]) await api('POST', '/api/admin/lists', { type: 'xtream', name: n, server: p.base, username: 'u', password: 'p' });
    const made = await api('POST', '/api/admin/lists', { type: 'folder', name: 'Films', folder: videos });
    assert.strictEqual(made.status, 200, JSON.stringify(made.body));
    const it = await until(async () => { const x = await film0(); return x && x.alts ? x : (await film0()); });
    assert.ok(it, out);
    const srcs = await until(async () => { const r = (await api('GET', '/api/downloads/sources/' + encodeURIComponent(it.k))).body.sources; return r && r.length === 2 && r; });
    assert.deepStrictEqual(srcs.map((s) => s.name).sort(), ['First', 'Second']);
    const ref = srcs.find((s) => s.name === 'Second').refs[it.k];
    // The tracks shown are of the copy chosen, and it says which one that is.
    const look = (await api('GET', `/api/probe/${encodeURIComponent(it.k)}?for=download&source=${ref}`)).body;
    assert.deepStrictEqual([look.height, look.source, look.audio.length], [240, ref, 2], JSON.stringify(look));

    // Off until the admin chooses a folder.
    assert.strictEqual((await api('GET', '/api/server-downloads')).body.destinations.length, 0);
    const dest = (await api('GET', '/api/admin/server-downloads')).body.folders[0];
    assert.strictEqual(dest.writable, true);
    assert.strictEqual((await api('PUT', '/api/admin/server-downloads', { destinations: [dest.id], access: 'admin' })).status, 200);
    const asked = await api('POST', '/api/server-downloads', { keys: [it.k], destination: dest.id, height: 0, audio: 1, sources: { [it.k]: ref } });
    assert.strictEqual(asked.status, 200, JSON.stringify(asked.body));
    const job = await until(async () => { const j = (await api('GET', '/api/server-downloads')).body.jobs[0]; return ['done', 'failed'].includes(j.state) && j; }, 60000);
    assert.strictEqual(job && job.state, 'done', JSON.stringify(job) + out);
    const saved = path.join(videos, 'movies', 'Trees (2020).mp4');
    const st = JSON.parse(spawnSync(probe, ['-v', 'error', '-show_streams', '-of', 'json', saved]).stdout).streams;
    assert.deepStrictEqual(st.map((s) => [s.codec_type, s.height || (s.tags && s.tags.language)]), [['video', 240], ['audio', 'fra']]);
    // It's in the catalogue as one more copy of the film, by itself.
    assert.ok(await until(async () => ((await api('GET', '/api/downloads/sources/' + encodeURIComponent(it.k))).body.sources || []).some((s) => s.name === 'Films')), 'the folder was read again');

    // Movies by list: the admin's, until it's given to everyone.
    const all = (await api('GET', '/api/library-sources')).body;
    assert.deepStrictEqual(all.lists.map((l) => [l.name, l.local]), [['First', false], ['Second', false], ['Films', true]]);
    const id = (n) => all.lists.find((l) => l.name === n).id;
    const has = async (who, s) => (await who('GET', '/api/library-sources?type=movie&source=' + encodeURIComponent(s))).body.keys.length;
    assert.deepStrictEqual([await has(api, id('First')), await has(api, id('Second')), await has(api, '@local')], [2, 2, 1]);
    const kid = person();
    await kid('POST', '/api/login', { password: 'pw-test' });
    const sam = await api('POST', '/api/profiles', { name: 'Sam', avatar: 2 });
    assert.strictEqual(sam.status, 200, JSON.stringify(sam.body));
    const who = (await kid('GET', '/api/boot')).body.profiles.find((p) => p.name === 'Sam');
    assert.strictEqual((await kid('POST', `/api/profiles/${who.id}/select`, {})).status, 200);
    assert.strictEqual((await kid('GET', '/api/library-sources')).status, 403);
    assert.strictEqual((await kid('GET', `/api/item/${encodeURIComponent(it.k)}?source=${id('First')}`)).status, 403);
    assert.strictEqual((await api('PUT', '/api/admin/settings', { sourceFilter: true })).status, 200);
    assert.strictEqual(await has(kid, id('First')), 2);
    assert.strictEqual((await kid('GET', '/api/server-downloads')).body.destinations.length, 0, 'saving is still the admins’');
  } finally { srv.kill('SIGKILL'); one.close(); two.close(); }
});
