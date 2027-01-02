'use strict';
// 3.4.0: on an account of one connection, the next film is asked for a moment after the last one was closed, and its provider
// may not have noticed yet: refused then, it's asked again, for some seconds. It was "in use on another device", at once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn, spawnSync } = require('child_process');
const ff = process.env.FFMPEG_PATH || 'ffmpeg', skip = spawnSync(ff, ['-version']).status !== 0 && 'no ffmpeg';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await wait(25); } return false; };
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d34-${n}-`));

test('from one film to another on an account of one, with a provider that takes two seconds to notice', { skip, timeout: 120000 }, async () => {
  const film = path.join(tmp('film'), 'f.mp4'); spawnSync(ff, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=25', '-f', 'lavfi', '-i', 'sine', '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac', '-movflags', '+faststart', film]);
  const size = fs.statSync(film).size; let open = 0, last = 0, refused = 0, other = false;
  const prov = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action') || '', busy = open > 0 || Date.now() - last < 2000 || other;
    if (u.pathname === '/player_api.php') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(!a ? { user_info: { auth: 1, status: 'Active', exp_date: String(Math.round(Date.now() / 1000) + 9e6), max_connections: '1', active_cons: busy ? '1' : '0' }, server_info: { timezone: 'UTC' } } : a === 'get_vod_categories' ? [{ category_id: '1', category_name: 'Films' }] : a === 'get_vod_streams' ? ['One Long Road (2011)', 'Two Small Boats (2012)'].map((name, i) => ({ stream_id: 41 + i, name, category_id: '1', container_extension: 'mp4' })) : [])); }
    if (!/^\/movie\//.test(u.pathname)) { r.writeHead(404); return r.end(); }
    if (busy) { refused++; r.writeHead(403); return r.end(); }
    open++; let over = false; const end = () => { if (!over) { over = true; open--; last = Date.now(); } }; r.on('close', end);
    const m = /bytes=(\d+)-/.exec(q.headers.range || ''), from = m ? +m[1] : 0; r.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': size - from, ...(m ? { 'Content-Range': `bytes ${from}-${size - 1}/${size}` } : {}) });
    const b = fs.readFileSync(film); let at = from; const go = () => { if (over) return; r.write(b.subarray(at, at += size / 60 | 0)); if (at >= size) r.end(); else setTimeout(go, 100); }; go();
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  const port = await require('./free-port')();
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('data'), NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) }); const c = r.headers.getSetCookie(); if (c.length) cookie = c.map((x) => x.split(';')[0]).join('; '); return r.json().catch(() => null); };
  try {
    assert.ok(await until(() => /Ready/.test(out), 30000), out);
    await api('POST', '/api/login', { password: 'pw-test' }); await api('POST', '/api/profiles', { name: 'Ann', pin: '1234' });
    await api('POST', '/api/admin/lists', { type: 'xtream', name: 'One', server: `http://127.0.0.1:${prov.address().port}`, username: 'u', password: 'p' });
    let l = []; assert.ok(await until(async () => { l = ((await api('GET', '/api/catalog')) || {}).items || []; return l.length === 2; }, 20000), out);
    const play = (i) => api('POST', '/api/play/session', { k: l[i].k, mode: 'remux', codecs: ['h264'], sign: true });
    await wait(2500); const a = await play(0); assert.ok(a.sessionId, JSON.stringify(a) + out);
    await wait(500); await api('DELETE', `/api/session/${a.sessionId}`); const was = refused, b = await play(1);
    assert.ok(b.sessionId, JSON.stringify(b)); assert.ok(refused > was, 'it was refused at first'); assert.strictEqual(b.mode, 'remux');
    await api('DELETE', `/api/session/${b.sessionId}`); await wait(12500); other = true;
    const t = Date.now(), c = await play(0); assert.match(c.error, /in use on another device/); assert.ok(Date.now() - t < 6000, 'somebody else’s connection: said at once');
  } finally { app.kill('SIGKILL'); prov.closeAllConnections(); prov.close(); }
});
