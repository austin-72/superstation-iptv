// 3.0.10: a provider's connections. A pretend provider counts how many each account has open and refuses the one too
// many (or cuts the oldest), and whole evenings are played against the real server.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn, execFileSync, spawnSync } = require('child_process');

const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'); // (another copy of the app, to see the old one fail)
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return v; await wait(40); } };
const freePort = () => require('./free-port')();

/** max: { account: connections allowed }; how: 'refuse' (HTTP 458), or 'cut' (the oldest is cut off). */
async function provider(files, max, how = 'refuse') {
  let lag = 0, slow = 3000; // (how long a connection that ended still counts, ms; how much of a film comes each tenth of a second)
  const gone = new Set(), acc = {}, of = (u) => acc[u] || (acc[u] = { open: new Set(), peak: 0, refused: 0, cut: 0, log: [] });
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/player_api.php') {
      const name = u.searchParams.get('username'), a = u.searchParams.get('action') || '';
      const live = (n) => Array.from({ length: n }, (_, i) => ({ stream_id: 100 + i, name: `${name} Channel ${i + 1}`, category_id: '1', stream_icon: '' }));
      const data = {
        '': { user_info: { auth: 1, username: name, status: 'Active', exp_date: '0', max_connections: String(max[name] || 0), allowed_output_formats: ['ts'] }, server_info: { timezone: 'UTC' } },
        get_live_categories: [{ category_id: '1', category_name: 'Live' }], get_live_streams: live(12).concat([{ stream_id: 150, name: 'Shared News', category_id: '1' }, { stream_id: 151, name: 'Shared Sport', category_id: '1' }]), // (the last two: on every account)
        get_vod_categories: [{ category_id: '2', category_name: 'Movies' }],
        get_vod_streams: Array.from({ length: 4 }, (_, i) => ({ stream_id: 200 + i, name: `${name} Film ${'ABCD'[i]} (2020)`, category_id: '2', container_extension: 'mkv' })),
        get_series_categories: [], get_series: [],
        get_vod_info: { info: { duration_secs: 60, video: { codec_name: 'h264', pix_fmt: 'yuv420p' }, audio: { codec_name: 'aac' } }, movie_data: {} },
      }[a];
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(data || []));
    }
    const m = /^(?:\/(live|movie))?\/(u\d\w*)\/p\/(\d+)(?:\.\w+)?$/.exec(u.pathname);
    if (!m) { res.writeHead(404); return res.end(); }
    if (gone.has(m[2] + m[3])) { res.writeHead(404); return res.end(); }
    const a = of(m[2]), who = String(req.headers['user-agent'] || '');
    if (max[m[2]] && a.open.size >= max[m[2]]) {
      if (how === 'refuse') { a.refused++; a.log.push(`refused ${who} ${m[3]}`); res.writeHead(458); return res.end('Max connections'); }
      const old = [...a.open][0]; a.cut++; a.log.push(`cut ${old.who} ${old.id}`); a.open.delete(old); old.res.destroy();
    }
    const c = { res, who, id: m[3] };
    a.open.add(c); a.peak = Math.max(a.peak, a.open.size);
    res.on('close', () => (lag ? setTimeout(() => a.open.delete(c), lag) : a.open.delete(c)));
    const buf = +m[3] >= 200 ? files.film : files.live;
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), film = +m[3] >= 200;
    let o = film && r ? +r[1] : 0;
    res.writeHead(film && r ? 206 : 200, { 'Content-Type': film ? 'video/x-matroska' : 'video/mp2t', ...(film ? { 'Accept-Ranges': 'bytes', 'Content-Length': buf.length - o, ...(r ? { 'Content-Range': `bytes ${o}-${buf.length - 1}/${buf.length}` } : {}) } : {}) });
    if (req.method === 'HEAD') return res.end();
    // (A film's beginning at once, then slowly: reading all of it takes minutes, as a real one does.)
    const first = 200000, step = () => (film ? slow : 60000);
    const push = (n) => { const e = Math.min(buf.length, o + n); res.write(buf.subarray(o, e)); o = e; if (o >= buf.length) { if (film) { res.end(); return false; } o = 0; } return true; };
    if (!push(first)) return;
    const t = setInterval(() => { if (res.destroyed || !push(step())) clearInterval(t); }, 100);
    res.on('close', () => clearInterval(t));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  return { of, gone, port: srv.address().port, how: (h) => { how = h; }, lag: (ms) => { lag = ms; }, slow: (n) => { slow = n; }, url: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

function makeFiles(dir) {
  const srt = path.join(dir, 's.srt'), z = (n) => String(n).padStart(2, '0');
  fs.writeFileSync(srt, Array.from({ length: 58 }, (_, i) => `${i + 1}\n00:00:${z(i)},000 --> 00:00:${z(i)},900\nLine ${i + 1}\n`).join('\n'));
  const film = path.join(dir, 'film.mkv'), live = path.join(dir, 'live.ts');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine', '-i', srt, '-t', '60', '-map', '0:v', '-map', '1:a', '-map', '2:s', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '900k', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt', film]);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mpegts', live]);
  return { film: fs.readFileSync(film), live: fs.readFileSync(live) };
}

/** The real server, with a list per account of the pretend provider. */
async function house(max, how, { relay = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n310c-'));
  const files = makeFiles(dir), prov = await provider(files, max, how), port = await freePort(), data = path.join(dir, 'data');
  let out = '', admin = '';
  const app = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const base = `http://127.0.0.1:${port}`;
  const call = async (dev, method, p, body, signal) => {
    const r = await fetch(base + p, { method, signal, headers: { 'X-App': '1', 'X-Conn': dev.conn || '', 'Content-Type': 'application/json', Cookie: dev.cookie || '' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.getSetCookie(); if (sc.length) dev.cookie = sc.map((c) => c.split(';')[0]).join('; ');
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, body: j, text: t, headers: r.headers };
  };
  let rl = null;
  const h = { dir, prov, base, port, out: () => out, close: () => { app.kill('SIGKILL'); if (rl) rl.kill('SIGKILL'); prov.close(); process.once('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }); } };
  try {
    assert.ok(await until(() => /Ready/.test(out), 30000), out);
    /** A device with a profile of its own: its live connection, what it plays, and the stream it takes from the provider. */
    h.device = async (name) => {
      const d = { name };
      d.api = (m, p, b, s) => call(d, m, p, b, s);
      await d.api('POST', '/api/login', { password: 'pw-test' });
      const pr = await d.api('POST', '/api/profiles', { name, avatar: 1, pin: '1234' });
      assert.ok(pr.body && pr.body.id, pr.text);
      d.pid = pr.body.id;
      await d.api('POST', `/api/profiles/${d.pid}/select`, { pin: '1234' });
      const ev = http.get(base + '/api/events?device=' + name, { headers: { Cookie: d.cookie } });
      d.conn = await new Promise((ok, no) => { ev.on('error', no); ev.on('response', (r) => { let t = ''; r.on('data', (c) => { t += c; const m = /"conn":"([^"]+)"/.exec(t); if (m) ok(m[1]); }); }); });
      ev.on('error', () => {}); d.ev = ev;
      /** Plays it, as the player does: says so, asks which copy, and opens the stream. → whether the provider gave it */
      d.play = async (it, { ask = true } = {}) => {
        d.stop();
        await d.api('POST', '/api/presence', { conn: d.conn, playing: { k: it.k, n: it.n } });
        d.sources = ask ? (await d.api('POST', '/api/play/sources', { k: it.k, origin: base })).body : null;
        if (d.sources && d.sources.allBusy) return false;
        const alt = d.sources ? d.sources.sources[0].alt : -1;
        const r = await new Promise((ok) => { d.stream = http.get(alt >= 0 ? it.a[alt].u || it.a[alt] : it.u, { headers: { 'User-Agent': 'viewer-' + name } }, ok).on('error', () => ok(null)); });
        if (r) { r.resume(); d.ended = false; r.on('close', () => { d.ended = true; }); r.on('error', () => {}); }
        await d.api('POST', '/api/presence', { conn: d.conn, playing: { k: it.k, n: it.n, alt } });
        return !!r && r.statusCode < 300;
      };
      d.stop = () => { if (d.stream) { d.stream.destroy(); d.stream = null; } };
      d.leave = async () => { d.stop(); await d.api('POST', '/api/presence', { conn: d.conn, playing: null }); };
      return d;
    };
    h.a = await h.device('Alex');
    for (const u of Object.keys(max)) await h.a.api('POST', '/api/admin/lists', { type: 'xtream', name: u, server: prov.url, username: u, password: 'p' });
    h.items = await until(async () => { const c = (await h.a.api('GET', '/api/catalog')).body; return c && c.items && c.items.filter((x) => x.t === 'live').length === 12 * Object.keys(max).length + 2 && ((c.items.find((x) => x.n === 'Shared News') || {}).a || []).length === Object.keys(max).length - 1 && c.items.some((x) => x.t === 'movie') ? c.items : null; }, 20000);
    assert.ok(h.items, 'the catalogue: ' + out);
    if (relay) {
      const at = await freePort(), url = `http://127.0.0.1:${at}`;
      await h.a.api('PUT', '/api/admin/settings', { relay: { url } });
      const secret = (await h.a.api('GET', '/api/admin/relay/secret')).body.secret;
      let said = '';
      rl = spawn(process.execPath, [path.join(ROOT, 'relay', 'relay.js')], { env: { ...process.env, PORT: String(at), RELAY_SECRET: secret, RELAY_ALLOW_PRIVATE: '1', RELAY_CACHE_DIR: path.join(dir, 'relay'), HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
      rl.stdout.on('data', (d) => { said += d; }); rl.stderr.on('data', (d) => { said += d; });
      assert.ok(await until(async () => { const t = await h.a.api('POST', '/api/admin/relay/test'); return t.body && t.body.ok; }, 15000), said);
      h.relaySaid = () => said;
    }
    h.film = (u, x) => h.items.find((i) => i.t === 'movie' && new RegExp(`${u} Film ${x}`, 'i').test(i.n));
    h.chan = (u, n) => h.items.find((i) => i.t === 'live' && new RegExp(`${u} Channel ${n}$`, 'i').test(i.n));
    h.b = await h.device('Bea');
    // (The account's limit is known once the list has been read; nothing of that is a stream.)
    for (const u of Object.keys(max)) await until(() => !prov.of(u).open.size);
    return h;
  } catch (e) { h.close(); throw e; }
}
module.exports = { house, until, wait };
if (!module.parent || process.env.NODE_TEST_CONTEXT) {

test('the household’s evening: never more connections than each account allows, and nobody watching is cut off', { timeout: 150000, skip: !hasFfmpeg && 'needs ffmpeg' }, async (t) => {
  const h = await house({ u1: 1, u2: 2, u3: 3 });
  const u1 = h.prov.of('u1'), u2 = h.prov.of('u2'), u3 = h.prov.of('u3');
  const quiet = async () => { await h.a.leave(); await h.b.leave(); assert.ok(await until(() => !u1.open.size && !u2.open.size && !u3.open.size, 8000), 'all given back: ' + [u1, u2, u3].map((u) => [...u.open].map((c) => c.who + ' ' + c.id)).join(' / ')); for (const u of [u1, u2, u3]) { u.peak = u.refused = 0; u.log.length = 0; } };
  const fine = (u, max) => { assert.deepStrictEqual([u.log, u.peak <= max], [[], true], 'at most ' + u.peak); };
  const subs = (d, film) => d.api('GET', `/api/subs/${film.k}/0?alt=-1&soon=1&at=0`);
  const sessions = async (d, it, extra) => d.api('POST', '/api/play/session', { k: it.k, alt: -1, codecs: ['h264'], mode: 'remux', live: it.t === 'live', ...extra });
  try {
    await t.test('one person’s subtitles never take the connection the next to press Play needs', async () => {
      const film = h.film('u2', 'A');
      assert.ok(await h.a.play(film));
      const s = await subs(h.a, film);
      assert.strictEqual(s.status, 200, s.text);
      assert.match(s.text, /Line 1/);
      assert.strictEqual(u2.open.size, 2, 'the film, and its reading for the subtitles');
      assert.ok(await h.b.play(h.chan('u2', 1)), 'the channel starts: ' + u2.log.join(', '));
      assert.strictEqual(h.a.ended, false, 'and the film goes on');
      // Asked for again: said why not, and nothing opened.
      const again = await subs(h.a, film);
      assert.strictEqual(again.status, 409, again.text);
      assert.match(again.text, /in use right now/);
      assert.strictEqual((await h.a.api('GET', `/api/frame/${film.k}?t=20`)).headers.get('x-frame'), 'busy', 'no picture over the seek bar either');
      fine(u2, 2);
      // The other person stops: there's room again.
      await h.b.leave();
      assert.ok(await until(async () => (await subs(h.a, film)).status === 200, 8000));
      // And the reading ends with the film it was for.
      await h.a.play(h.chan('u2', 2));
      assert.ok(await until(() => u2.open.size === 1, 3000), 'the subtitles of the film they left are no longer read');
      fine(u2, 2);
      await quiet();
    });
    await t.test('a download is counted, waits for a connection, and gives way to somebody watching', async () => {
      const film = h.film('u2', 'B'), free = async () => (await h.a.api('GET', `/api/downloads/active?k=${film.k}`)).body;
      assert.ok(await h.a.play(h.chan('u2', 1)));
      assert.ok(await until(async () => (await free()).free, 8000));
      const dl = h.a.api('GET', `/api/download/${film.k}`).then(() => 'whole', () => 'broken off');
      assert.ok(await until(() => u2.open.size === 2));
      assert.strictEqual((await h.a.api('GET', `/api/downloads/active?k=${h.film('u2', 'A').k}`)).body.free, false); // (another one; this one's being made already, and a second device shares it. 3.4.0)
      assert.ok(await h.b.play(h.chan('u2', 3)), u2.log.join(', '));
      assert.strictEqual(h.a.ended, false);
      assert.strictEqual(await dl, 'broken off');
      assert.deepStrictEqual([(await free()).gave, (await free()).gave], [true, undefined], 'its page hears why, once');
      const no = await h.a.api('GET', `/api/download/${film.k}`);
      assert.strictEqual(no.status, 503, no.text);
      fine(u2, 2);
      await quiet();
    });
    await t.test('a recording takes over from subtitles being read, and waits for people watching', async () => {
      const film = h.film('u2', 'C'), rec = { k: h.chan('u2', 5).k, t: 'The match', s: Date.now() - 60e3, e: Date.now() + 3600e3 };
      await h.a.play(film);
      assert.ok(await until(async () => (await subs(h.a, film)).status === 200, 8000));
      const r = await h.b.api('POST', '/api/dvr/record', rec);
      assert.ok(r.status < 300, r.text);
      assert.ok(await until(() => [...u2.open].some((c) => c.id === '104'), 8000), 'recording');
      assert.strictEqual(u2.open.size, 2);
      assert.strictEqual(h.a.ended, false);
      assert.strictEqual(await h.b.play(h.chan('u2', 6)), false, 'no third one: said to be busy');
      fine(u2, 2);
      const id = (await h.b.api('GET', '/api/dvr')).body.recs.find((x) => x.t === 'The match').id;
      await h.b.api('DELETE', `/api/dvr/${id}`);
      assert.ok(await until(() => u2.open.size === 1, 8000));
      assert.ok(await h.b.play(h.chan('u2', 6)));
      await h.b.api('POST', '/api/dvr/record', { ...rec, t: 'Another' });
      await wait(600);
      assert.strictEqual((await h.b.api('GET', '/api/dvr')).body.recs.find((x) => x.t === 'Another').state, 'waiting');
      const id2 = (await h.b.api('GET', '/api/dvr')).body.recs.find((x) => x.t === 'Another').id;
      await h.b.api('DELETE', `/api/dvr/${id2}`);
      fine(u2, 2);
      await quiet();
    });
    await t.test('one connection: zapping through ten converted channels', async () => {
      for (let i = 1; i <= 10; i++) {
        const it = h.chan('u1', i), start = 'z' + i;
        await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: { k: it.k, n: it.n } });
        await h.a.api('POST', '/api/play/sources', { k: it.k, origin: h.base });
        const s = sessions(h.a, it, { start });
        if (i === 10) { const r = await s; assert.strictEqual(r.status, 200, r.text); await h.a.api('DELETE', '/api/session/' + r.body.sessionId); break; }
        await wait(i % 3 ? 60 : 400);
        await h.a.api('POST', '/api/play/session', { cancel: start });
      }
      fine(u1, 1);
      await quiet();
    });
    await t.test('one connection: Play pressed while the title’s page is still having it looked at', async () => {
      const film = h.film('u1', 'A');
      const w = await h.a.api('POST', '/api/play/warm', { k: film.k, alt: -1 });
      assert.strictEqual(w.body.ok, true, w.text);
      assert.ok(await h.a.play(film), u1.log.join(', '));
      fine(u1, 1);
      await quiet();
    });
    await t.test('four tiles on an account of three: the fourth is told, not refused; a film’s subtitles stop for the third', async () => {
      const film = h.film('u3', 'A');
      assert.ok(await h.b.play(film));
      assert.strictEqual((await subs(h.b, film)).status, 200);
      const tiles = [];
      let told = 0;
      for (let i = 1; i <= 4; i++) {
        const it = h.chan('u3', i);
        const r = (await h.a.api('POST', '/api/play/sources', { k: it.k, origin: h.base })).body;
        if (r.allBusy) { told++; continue; }
        const q = await new Promise((ok) => { const x = http.get(it.u, { headers: { 'User-Agent': 'tile' } }, (y) => { y.resume(); ok({ x, y }); }); });
        assert.strictEqual(q.y.statusCode, 200, 'tile ' + i + ': ' + u3.log);
        tiles.push({ q, k: it.k, n: it.n, alt: -1 });
        await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: null, multi: tiles.map(({ k, n, alt }) => ({ k, n, alt })) });
      }
      assert.deepStrictEqual([tiles.length, told], [2, 2]);
      assert.strictEqual(h.b.ended, false);
      fine(u3, 3);
      tiles.forEach((x) => x.q.x.destroy());
      await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: null, multi: [] });
      await quiet();
    });
    await t.test('two people on one converted channel share the conversion; it goes on when the first leaves', async () => {
      const it = h.chan('u2', 9), last = async (d, id) => Number((/seg(\d+)\.ts\s*$/.exec((await d.api('GET', `/api/session/${id}/index.m3u8`)).text) || [])[1]);
      const on = (d, playing) => d.api('POST', '/api/presence', { conn: d.conn, playing });
      await on(h.a, { k: it.k, n: it.n, alt: -1 });
      const a = (await sessions(h.a, it)).body;
      assert.ok(await until(() => u2.open.size === 1), 'the look inside is over');
      const t0 = Date.now(), b = (await sessions(h.b, it)).body;
      await on(h.b, { k: it.k, n: it.n, alt: -1 });
      assert.ok(b.sessionId && b.sessionId !== a.sessionId, JSON.stringify(b));
      assert.ok(Date.now() - t0 < 2500, 'at once: ' + (Date.now() - t0));
      assert.deepStrictEqual([u2.open.size, u2.peak <= 2], [1, true]);
      // They count as one: there's room for something else on this account of two.
      const free = (await h.a.api('GET', '/api/admin/stats/concurrency')).body.providers.find((x) => x.name === 'u2');
      assert.strictEqual(free.now, 1);
      const n = await last(h.b, b.sessionId);
      await h.a.api('DELETE', '/api/session/' + a.sessionId);
      assert.strictEqual((await h.a.api('GET', `/api/session/${a.sessionId}/index.m3u8`)).status, 410);
      assert.ok(await until(async () => (await last(h.b, b.sessionId)) > n, 8000), 'goes on for the other');
      assert.strictEqual(u2.open.size, 1);
      // (Whoever left it and asks again has a new one: they may have left because it no longer played.)
      const c = (await sessions(h.a, it)).body;
      assert.strictEqual(u2.open.size, 2);
      await h.a.api('DELETE', '/api/session/' + c.sessionId);
      await h.b.api('DELETE', '/api/session/' + b.sessionId);
      assert.ok(await until(() => !u2.open.size, 3000), 'and ends with the last of them');
      fine(u2, 2);
      await quiet();
    });
    await t.test('the last connection of an account: the look inside is let go of before the conversion begins', async () => {
      const it = h.chan('u2', 10);
      assert.ok(await h.a.play(h.chan('u2', 1)));
      h.prov.lag(700);
      await h.b.api('POST', '/api/presence', { conn: h.b.conn, playing: { k: it.k, n: it.n, alt: -1 } });
      const s = await sessions(h.b, it);
      h.prov.lag(0);
      assert.strictEqual(s.status, 200, s.text);
      fine(u2, 2);
      await h.b.api('DELETE', '/api/session/' + s.body.sessionId);
      await quiet();
    });
    await t.test('another app that signs in here (an Xtream login) tunes in: subtitles being read make room for it', async () => {
      const film = h.film('u2', 'A'), q = 'username=Alex&password=box-pass';
      await h.a.api('PUT', '/api/admin/outputs', { xtream: { enabled: true } });
      const l = await h.a.api('POST', `/api/admin/outputs/logins/${h.a.pid}`, { password: 'box-pass' });
      assert.ok(l.status < 300, l.text);
      const chans = JSON.parse(await (await fetch(`${h.base}/player_api.php?${q}&action=get_live_streams`)).text());
      const ch = chans.find((x) => /u2 Channel 8$/i.test(x.name));
      assert.ok(ch, JSON.stringify(chans).slice(0, 300));
      await h.a.play(film);
      assert.ok(await until(async () => (await subs(h.a, film)).status === 200 && u2.open.size === 2, 8000));
      const r = await fetch(`${h.base}/live/Alex/box-pass/${ch.stream_id}.ts`, { redirect: 'manual' });
      assert.strictEqual(r.status, 302);
      assert.ok(await until(() => u2.open.size === 1, 2000), 'the film alone, and room for the app');
      assert.strictEqual(h.a.ended, false);
      await quiet();
    });
    await t.test('a player going on to a backup copy has room made for it at that provider', async () => {
      const film = h.film('u2', 'B');
      await h.a.play(film);
      assert.ok(await until(async () => (await subs(h.a, film)).status === 200 && u2.open.size === 2, 8000));
      const it = h.chan('u2', 3);
      assert.strictEqual((await h.b.api('POST', '/api/play/reach', { k: it.k, alt: -1, origin: h.base })).status, 200);
      assert.ok(await h.b.play(it, { ask: false }), u2.log.join(', '));
      assert.strictEqual(h.a.ended, false);
      fine(u2, 2);
      await quiet();
    });
    await t.test('a channel one provider hasn’t got: that copy goes last for a while, not all of that provider’s', async () => {
      const news = h.items.find((x) => x.n === 'Shared News'), sport = h.items.find((x) => x.n === 'Shared Sport');
      const order = async (it) => (await h.b.api('POST', '/api/play/sources', { k: it.k, origin: h.base })).body.sources;
      const [n0, s0] = [await order(news), await order(sport)];
      assert.strictEqual(n0[0].alt, -1);
      const menu = (await h.b.api('GET', `/api/title/${news.k}/sources?ask=0`)).body.sources;
      assert.deepStrictEqual(menu.map((x) => [x.alt, x.name, x.size]), n0.map((x) => [x.alt, x.name, '']), 'the menu says whose each copy is');
      // (Before that: a device told to play another provider's copy counts there from then on, not once it plays.)
      const at = async () => (await h.a.api('GET', '/api/admin/stats/concurrency')).body.providers.reduce((o, x) => { o[x.name] = x.now; return o; }, {});
      const main = n0[0].name;
      const tiles = [{ k: h.chan(main, 12).k, n: '' }, { k: h.chan(main, 11).k, n: '' }, { k: h.chan(main, 10).k, n: '' }].slice(0, Number(main[1]));
      await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: null, multi: tiles });
      await h.b.api('POST', '/api/presence', { conn: h.b.conn, playing: { k: news.k, n: news.n } });
      const told = (await order(news))[0];
      assert.notStrictEqual(told.alt, -1);
      assert.deepStrictEqual([(await at())[main], (await at())[told.name]], [tiles.length, 1], 'counted where it plays');
      await h.b.api('POST', '/api/presence', { conn: h.b.conn, playing: { k: news.k, n: news.n } });
      assert.strictEqual((await at())[told.name], 1);
      await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: null, multi: [] });
      await h.b.leave();
      h.prov.gone.add(n0[0].name + '150');
      const race = (await h.b.api('POST', '/api/play/race', { k: news.k, exclude: [] })).body.order;
      assert.strictEqual(race.find((x) => x.alt === -1).ok, false, JSON.stringify(race));
      assert.deepStrictEqual((await order(sport)).map((x) => x.alt), s0.map((x) => x.alt), 'its other channels are played from it as before');
      assert.strictEqual((await order(news)).pop().alt, -1, 'the one it hasn’t got goes last');
      await h.b.api('POST', '/api/stats/play', { k: news.k, alt: -1, route: 'native', ms: 900 });
      assert.strictEqual((await order(news))[0].alt, -1, 'it played again: back to the good one');
    });
    await t.test('a provider that cuts the oldest off: the film is never the one', async () => {
      h.prov.how('cut');
      const film = h.film('u2', 'D');
      assert.ok(await h.a.play(film));
      assert.ok(await until(async () => (await subs(h.a, film)).status === 200, 8000));
      assert.ok(await h.b.play(h.chan('u2', 7)));
      await wait(300);
      assert.strictEqual(h.a.ended, false);
      assert.strictEqual(u2.cut, 0, u2.log.join(', '));
      await quiet();
    });
  } finally { if (process.env.SAY) console.log(h.out()); h.close(); }
});

test('one connection, through a relay that keeps films whole: a film’s own subtitles, beside the film', { timeout: 90000, skip: !hasFfmpeg && 'needs ffmpeg' }, async () => {
  const h = await house({ u1: 1 }, 'refuse', { relay: true });
  try {
    const u = h.prov.of('u1'), film = h.film('u1', 'A');
    await h.a.api('POST', '/api/presence', { conn: h.a.conn, playing: { k: film.k, n: film.n, alt: -1 } });
    const { url } = (await h.a.api('POST', '/api/play/reach', { k: film.k, origin: h.base })).body;
    let got = 0, over = false;
    const s = http.get(url, (r) => { r.on('data', (d) => { got += d.length; }); r.on('close', () => { over = true; }); });
    assert.ok(await until(() => got > 200000));
    const p = await h.a.api('GET', `/api/probe/${film.k}?alt=-1`);
    assert.strictEqual(p.status, 200, p.text);
    assert.strictEqual(p.body.subs.length, 1);
    const t = await h.a.api('GET', `/api/subs/${film.k}/0?alt=-1&soon=1&at=0`);
    assert.strictEqual(t.status, 200, t.text);
    assert.match(t.text, /Line 1/);
    const was = got;
    assert.ok(await until(() => got > was, 5000) && !over, 'the film goes on');
    assert.deepStrictEqual([u.peak, u.log], [1, []]);
    s.destroy();
  } finally { if (process.env.SAY) console.log(h.out(), h.relaySaid && h.relaySaid()); h.close(); }
});

test('a file played as it is: the sound in the language the profile asks for, only where the file’s first is another', () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(ROOT, 'web', 'js', 'player.js'), 'utf8');
  const fn = (n) => { const m = new RegExp(n.replace('.', '\\.') + ' = function[\\s\\S]*?\\n\\};').exec(src); return m ? m[0] : ''; };
  let pref = 'fr';
  const ctx = vm.createContext({ PP: {}, V: { pref: (k) => (k === 'audioLang' ? pref : ''), langName: (x) => ({ fr: 'French', fre: 'French', en: 'English', eng: 'English' })[x] || x }, S: { profile: {} } });
  vm.runInContext(/var sameLang = function[\s\S]*?\n\};/.exec(src)[0] + ['V.sideSound', 'V.soundIn', 'PP._keptAudio', 'PP._askedLang'].map(fn).join('\n'), ctx);
  const run = (langs, more = {}) => {
    const loads = [], direct = { via: 'direct', kind: 'native', url: 'http://p/film.mp4' };
    const p = Object.assign({ it: { k: 'f', t: 'movie' }, alt: -1, video: {}, attempt: direct, _audioPick: null, _fileTracks: { audio: langs.map((lang, i) => ({ i, lang, ...(more.titles ? { title: more.titles[i] } : {}) })) }, _seekFrom: () => 3, load(it, o) { loads.push(o); } }, ctx.PP, more.p || {});
    p._keptAudio(); p._keptAudio();
    return loads.map((o) => [o.plan.map((x) => x.via).join(), o.startAt, p._audioPick.i]);
  };
  assert.deepStrictEqual(run(['eng', 'fre']), [['session,direct', 3, 1]], 'once, and as it was if that can’t be made');
  for (const l of [['fre', 'eng'], ['eng', 'ger'], ['', 'fre'], ['und', 'fre'], ['eng']]) assert.deepStrictEqual(run(l), [], l.join());
  assert.deepStrictEqual(run(['eng', 'fre'], { titles: ['', 'Commentary'] }), [], 'not a commentary');
  assert.deepStrictEqual(run(['eng', 'fre'], { p: { video: { audioTracks: [1, 2] } } }), [], 'a browser that changes it itself');
  pref = '';
  assert.deepStrictEqual(run(['eng', 'fre']), [], 'nobody else’s changes');
});

test('who stops first when a connection is needed: what’s least missed; and it isn’t begun again in its place', () => {
  const { Held } = require(path.join(ROOT, 'lib', 'held'));
  let used = 1;
  const asked = [], h = new Held({ used: () => used, onNeed: (l) => asked.push(l) }), gone = [];
  const put = (kind, n) => h.take({ list: 'L', kind, n: n || 1, k: kind, stop: () => gone.push(kind) });
  put('download'); put('subs'); put('preview'); const let1 = put('look'); put('intro', 2);
  h.take({ list: 'M', kind: 'preview', stop: () => gone.push('M') });
  assert.strictEqual(h.count('L'), 6);
  let1(); assert.strictEqual(h.count('L'), 5);
  assert.deepStrictEqual([h.room('L', 6), h.room('L', 7), h.room('L', 0)], [false, true, true], 'an account with no known limit: as always');
  assert.strictEqual(h.giveWay('L', 7, 2), 0, 'room for all');
  assert.strictEqual(h.giveWay('L', 4, 2), 2);
  assert.deepStrictEqual(gone, ['preview', 'intro']);
  assert.strictEqual(h.room('L', 9), false, 'not at once after');
  assert.strictEqual(h.room('M', 3), true);
  h.giveWay('L', 1, 1);
  assert.deepStrictEqual(gone.slice(2), ['subs', 'download']);
  // Subtitles asked for take the place of what matters less, not of a download, nor of somebody watching.
  const k = new Held({ used: () => used }); gone.length = 0;
  const on2 = (kind, n) => k.take({ list: 'L', kind, n: n || 1, stop: () => gone.push(kind) });
  on2('intro', 2);
  assert.deepStrictEqual([k.claim('L', 2, 'preview'), gone], [false, []]);
  assert.strictEqual(k.claim('L', 3, 'subs'), true); assert.deepStrictEqual(gone, ['intro']);
  k.gave.clear(); on2('download'); on2('subs');
  assert.deepStrictEqual([k.claim('L', 3, 'subs'), k.claim('L', 4, 'subs'), gone], [false, true, ['intro']]);
  let on = true; h.take({ list: 'L', kind: 'subs', on: () => on, stop() {} });
  assert.strictEqual(h.count('L'), 1); on = false; assert.strictEqual(h.count('L'), 0);
  assert.ok(asked.length >= 6, 'a check of the provider’s channels hears of each');
});

test('subtitles being made from a film’s sound: its connection given to somebody watching, then begun again', { skip: process.platform === 'win32' }, async () => {
  const { SubGen } = require(path.join(ROOT, 'lib', 'subgen'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n310g-')), bin = path.join(dir, 'ff'), runs = path.join(dir, 'runs');
  // (Its last argument is a file only as ffmpeg; as the speech program it's an option, and a file called "-pp" was left in the project.)
  fs.writeFileSync(bin, `#!/bin/sh\necho x >> ${runs}\nif [ $(wc -l < ${runs}) = 1 ]; then exec sleep 20; fi\nfor f in "$@"; do :; done\ncase "$f" in /*) head -c 9000 /dev/zero > "$f";; esac\n`, { mode: 0o755 });
  const n = () => { try { return fs.readFileSync(runs, 'utf8').length / 2; } catch { return 0; } };
  let free = true, held = 0;
  const notes = [], g = new SubGen(dir, { ffmpeg: () => ({ bin, available: true, netArgs: () => [] }), connFree: () => free, notify: (j, w) => notes.push(w), reading: () => { held++; return () => { held--; }; } }, { waitMs: 30 });
  g.available = true; g.kind = 'cpp'; g.foundBin = bin; g.model = 'm';
  g.start({ k: 'f', name: 'F', input: 'http://127.0.0.1:9/f', local: false, pid: 'p', limit: 1 });
  assert.ok(await until(() => n() === 1));
  const j = g.current;
  assert.deepStrictEqual([j.state, held], ['audio', 1]);
  free = false; g.giveWay(j);
  assert.ok(await until(() => j.state === 'waiting'), j.state + ' ' + j.err);
  assert.deepStrictEqual([held, notes], [0, []], 'let go of, and nobody told it failed');
  free = true;
  assert.ok(await until(() => n() >= 2 && j.state !== 'waiting' && held === 0));
  assert.ok(await until(() => !g.current)); g.stop();
  fs.rm(dir, { recursive: true, force: true }, () => {});
});

test('a download kept in the app waits for a connection, and one that was stopped begins again', async () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(ROOT, 'web', 'js', 'downloads.js'), 'utf8');
  const said = [], timers = [], files = {};
  let answer = { free: false }, sent = 0, broken = true;
  const V = {
    t: (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o && o[k]) || m), en: (s) => s, tm: (s) => s, on() {}, emit() {}, ls: { get: (k, d) => d, set() {}, del() {} }, toast: (m) => said.push(m), showOf: () => null, icon: () => '', esc: (s) => s,
    idb: { set() {}, all: async () => [], get: async () => null, del() {} }, api: async (p) => { assert.match(p, /downloads\/active\?k=f/); return answer; }, fmtSize: String, guessKind: () => 'native', $: () => null, $$: () => [], router: { go() {} }, progressOf: () => null, route() {},
  };
  const dir = { getFileHandle: async (n) => ({ createWritable: async () => ({ write: async (c) => { files[n] = (files[n] || 0) + c.length; }, close: async () => {}, abort: async () => { files[n] = 0; } }) }), removeEntry: async () => {} };
  class FileSystemFileHandle { createWritable() {} }
  const fetch = async () => { sent++; let n = 0; return { ok: true, headers: { get: (h) => (h === 'Content-Length' ? '20' : '') }, body: { getReader: () => ({ cancel: async () => {}, read: async () => { if (n++ < 2) return { value: new Uint8Array(10) }; if (broken) { broken = false; answer = { free: true, gave: true }; throw new TypeError('network error'); } return { done: true }; } }) } }; };
  const window = { isSecureContext: true, FileSystemFileHandle };
  const ctx = vm.createContext({ V, S: { settings: { allowDownloads: true, routing: 'server' }, profile: { id: 'p' } }, window, FileSystemFileHandle, navigator: { storage: { getDirectory: async () => dir } }, document: { addEventListener() {}, createElement: () => ({}) }, fetch, AbortController, Promise, Date, Math, JSON, Map, Object, Number, Array, String, encodeURIComponent, console, URL, setInterval: () => 0, clearInterval() {}, clearTimeout() {}, setTimeout: (f, ms) => { timers.push(f); return timers.length; } });
  window.V = V; V.S = ctx.S;
  vm.runInContext(src, ctx);
  V.downloads.start({ k: 'f', t: 'movie', n: 'Film', u: 'http://p/f.mp4' }, { quality: 0, quiet: true });
  const rec = () => V.downloads.list()[0];
  assert.ok(await until(() => rec().status === 'queued' && rec().wait), JSON.stringify(rec()));
  assert.deepStrictEqual([sent, said], [0, []], 'nothing asked of the provider, and no failure said');
  // A connection is free: it begins; then it is stopped for somebody watching, and waits again.
  answer = { free: true };
  const later = () => { rec().till = 0; timers.splice(0).forEach((f) => f()); };
  later();
  assert.ok(await until(() => sent === 1 && rec().status === 'queued' && rec().wait), JSON.stringify([sent, rec()]));
  assert.deepStrictEqual(said, []);
  answer = { free: true };
  later();
  assert.ok(await until(() => rec().status === 'done'), JSON.stringify([sent, rec()]));
  assert.deepStrictEqual([sent, rec().size, said], [2, 20, ['Downloaded: Film']]);
});

test('a screen that shows "is using the connection" or an error isn’t counted as watching', () => {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(ROOT, 'web', 'js', 'player.js'), 'utf8');
  const fn = (n) => { const m = new RegExp(n.replace('.', '\\.') + ' = function[\\s\\S]*?\\n\\};').exec(src); return m ? m[0] : ''; };
  const told = [], msgs = [];
  const V = { t: (x) => x, tn: (n, a) => a, tm: (x) => x, icon: () => '', announce() {}, $: () => null, watch: { it: {} }, rt: { presence: (x) => told.push(x && x.k) }, api: async () => ({}) };
  const ctx = vm.createContext({ PP: {}, V, S: { settings: {} }, setTimeout: () => 0, setInterval: () => 0 });
  vm.runInContext(['PP._useSources', 'PP._notWatching', 'PP._error'].map(fn).join('\n'), ctx);
  const p = Object.assign({ token: 1, it: { k: 'c', t: 'live', n: 'C' }, el: { classList: { add() {} } }, _teardownMedia() {}, _healthFail() {}, _msg(m) { msgs.push(m); }, load() {} }, ctx.PP);
  const by = [{ conn: 'x', pid: 'o', name: 'Bea', device: 'TV', n: 'Film', k: 'f' }];
  assert.strictEqual(p._useSources({ allBusy: true, sources: [{ alt: -1, limit: 1, busy: true, name: 'P', by }] }, p.it, 1, {}), false);
  assert.deepStrictEqual(told, [null]);
  msgs[0].actions[0].fn(); // ("Take over": on its way again)
  assert.deepStrictEqual(told, [null, 'c']);
  p._error(new Error('No.'));
  assert.deepStrictEqual(told, [null, 'c', null]);
  // A film that is over ("Are you still watching?" all night on a TV) neither; gone back in it, it is again.
  const ended = /  v\.addEventListener\('ended', function \(\) \{[\s\S]*?\n  \}\);/.exec(src)[0], on = {};
  ctx.v = { addEventListener: (n, f) => { on[n] = f; } }; ctx.self = Object.assign(p, { started: true, vod: true, duration: 100, position: 99, video: ctx.v, alt: 2, _heard() {}, _saveProgress() {}, _wakeLock() {} });
  vm.runInContext(fn('PP._watching') + '\n' + fn('PP._over') + '\nself._watching = PP._watching; self._over = PP._over;\n' + ended, ctx);
  told.length = 0; on.ended();
  assert.deepStrictEqual(told, [null]);
  on.playing();
  assert.deepStrictEqual(told, [null, 'c']);
});

test('a channel’s copies keep the picture their names say, for the player’s Source menu; the order they’re tried in stays', () => {
  const { Catalog } = require(path.join(ROOT, 'lib', 'catalog'));
  const names = ['Sky Sports 1 SD', 'Sky Sports 1 FHD', 'Sky Sports 1 UHD', 'Sky Sports 1', 'Sky Sports 1 HD'];
  const items = names.map((name, i) => ({ name, type: 'live', url: `http://p/live/u/p/${i}.ts`, group: 'Sports' }));
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'url' }], parsed: new Map([['A', { items, epgUrls: [] }]]) }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.build();
  assert.strictEqual(c.items.length, 1);
  const it = c.items[0];
  assert.deepStrictEqual([it, ...it.alts].map((x) => [x.u.slice(-4), x.pq || '']), [['0.ts', 'SD'], ['1.ts', 'FHD'], ['2.ts', '4K'], ['3.ts', ''], ['4.ts', 'HD']]);
});

test('a watch party that changes channel lets go of the one it had first', async () => {
  const { Fanout } = require(path.join(ROOT, 'lib', 'fanout'));
  let open = 0, peak = 0;
  const fan = new Fanout({ fetch: async (u, { signal }) => {
    peak = Math.max(peak, ++open);
    let stop;
    signal.addEventListener('abort', () => { open--; if (stop) stop(); });
    return { ok: true, body: { getReader: () => ({ read: () => new Promise((ok) => { stop = () => ok({ done: true }); }) }) } };
  } });
  const member = () => { const l = {}; return { writeHead() {}, write() {}, end() { this.gone(); }, on: (n, f) => { l[n] = f; }, gone() { if (l.close) { const f = l.close; l.close = null; f(); } } }; };
  const on = (party, u) => { const r = member(); fan._ts({}, r, { m: 'ts', p: party, u }); return r; };
  fan.register('P', { k: '1', url: 'x', u: 'http://p/1.ts' });
  const a = on('P', 'http://p/1.ts'), b = on('P', 'http://p/1.ts');
  await wait(5); assert.strictEqual(open, 1);
  // One has left already, the other is on the way.
  a.gone(); setTimeout(() => b.gone(), 120);
  const t0 = Date.now();
  assert.strictEqual(await fan.letGo('P'), true);
  assert.ok(Date.now() - t0 < 1000);
  assert.strictEqual(open, 0, 'closed before the next one is asked for');
  fan.register('P', { k: '2', url: 'y', u: 'http://p/2.ts' });
  const c = on('P', 'http://p/2.ts');
  await wait(5); assert.deepStrictEqual([open, peak], [1, 1]);
  // Somebody reconnecting is still waited for; the party's end isn't; and another party's channel is left alone.
  c.gone(); assert.strictEqual(open, 1);
  fan.forget('P'); assert.strictEqual(open, 0);
  fan.register('Q', { k: '3', url: 'z', u: 'http://p/3.ts' }); fan.register('R', { k: '3', url: 'z', u: 'http://p/3.ts' });
  const q = on('Q', 'http://p/3.ts'), r = on('R', 'http://p/3.ts');
  await wait(5);
  assert.strictEqual(await fan.letGo('Q'), false);
  assert.strictEqual(open, 1);
  q.gone(); fan.forget('R'); r.gone(); assert.strictEqual(open, 0);
});

test('a season’s intros are looked for a moment later when there’s no room as the episode starts', async () => {
  const { Markers } = require(path.join(ROOT, 'lib', 'markers'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n310m-'));
  const eps = [1, 2].map((e) => ({ k: 'e' + e, t: 'episode', sk: 'S', s: 1, e, n: 'E', src: 'L' }));
  const answers = [null, true, true], read = [];
  const m = new Markers({ dataDir: dir, catalog: { get: (k) => eps.find((e) => e.k === k), shows: new Map([['S', ['e1', 'e2']]]), extra: new Map() }, media: { available: true, ffmpegBin: 'x', ffprobeBin: 'x' }, inputOf: (e) => ({ input: e.k }), allowed: () => answers.shift() });
  m._detector = { detectSeason: async (x) => { read.push(x.length); return []; } };
  m.againMs = 20;
  m.want('e1');
  assert.ok(await until(() => read.length === 1, 2000), JSON.stringify([read, answers]));
  answers.push(false); read.length = 0; m.store.data.seasons = {}; m.want('e1'); await wait(60);
  assert.deepStrictEqual([read, answers], [[], []], 'an account of one: never');
  clearTimeout(m.store._timer); fs.rm(dir, { recursive: true, force: true }, () => {});
});
}
