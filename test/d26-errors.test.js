'use strict';
/** 3.0.12: what the household's own error reports said, one by one. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const tmp = (n) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `d26-${n}-`)); fs.chmodSync(d, 0o777); return d; };

/**
 * A server's conversions (lib/media.js) in a process of its own, as in Docker (the temp folder: `tmpdir`), and never as
 * root, whom no folder refuses. `body` runs with m (its Media), fs, path, and say(x), what the test gets to see.
 * An ffmpeg that writes a playlist and waits stands in for the real one.
 */
function server(tmpdir, data, body) {
  const bin = path.join(tmpdir, '..', path.basename(tmpdir) + '-ffmpeg');
  if (!fs.existsSync(bin)) fs.writeFileSync(bin, '#!/bin/sh\nfor f; do :; done\nprintf "#EXTM3U\\n#EXTINF:4,\\nseg00000.ts\\n" > "$f"\nexec sleep 20\n', { mode: 0o755 });
  const code = `const fs = require('fs'), path = require('path'); const real = fs.existsSync; fs.existsSync = (p) => p === '/.dockerenv' || real(p);
    const say = (x) => process.stdout.write('SAY ' + JSON.stringify(x) + '\\n');
    const { Media } = require(${JSON.stringify(path.join(ROOT, 'lib/media.js'))});
    const m = new Media({ ffmpeg: ${JSON.stringify(bin)}, ffprobe: 'none' }, ${JSON.stringify(data)}, () => ({})); m.available = true;
    (async () => { ${body} })().catch((e) => say({ error: e.message })).then(() => { if (!m.stay) { m.stopAll(); process.exit(0); } });`;
  const p = spawn(process.execPath, ['-e', code], { env: { ...process.env, TMPDIR: tmpdir, CONVERT_TMP: '' }, stdio: ['ignore', 'pipe', 'inherit'], ...(process.getuid && process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {}) });
  p.out = '';
  p.said = () => p.out.split('\n').filter((l) => l.startsWith('SAY ')).map((l) => JSON.parse(l.slice(4)));
  p.first = new Promise((ok) => { p.stdout.on('data', (d) => { p.out += d; if (/^SAY .*\n/m.test(p.out)) ok(); }); p.on('exit', ok); });
  p.over = new Promise((ok) => p.on('close', ok));
  return p;
}
const linux = { skip: process.platform !== 'linux' && 'Docker’s own case', timeout: 20000 };
const START = "const s = await m._start({ input: 'x', headers: {}, live: false, seek: 0, transcode: false, audioOnly: false, audioTrack: 0, height: 0, label: 'film', owner: 'p' }); say({ dir: s.dir, there: fs.existsSync(path.join(s.dir, 'index.m3u8')) });";

test('the conversions’ folder taken by another user while the server runs: the next film still starts, in another folder of the temp disk', linux, async () => {
  const t = tmp('taken'), data = tmp('data');
  const p = server(t, data, `fs.renameSync(m.tmpDir, m.tmpDir + '.gone'); fs.mkdirSync(m.tmpDir, { mode: 0o555 }); say(m.tmpDir); { ${START} } { ${START} }`);
  await p.over;
  const [was, one, two] = p.said();
  assert.ok(one && one.there, JSON.stringify(one));
  assert.ok(two && two.there, JSON.stringify(two));
  assert.ok(one.dir.startsWith(t + path.sep) && !one.dir.startsWith(was + path.sep), one.dir + ': not the data folder');
  assert.strictEqual((p.out.match(/Conversions can’t use the folder/g) || []).length, 1, 'said once');
});

test('a folder that another user left there doesn’t send the conversions to the data folder', linux, async () => {
  const t = tmp('left'), data = tmp('data');
  fs.mkdirSync(path.join(t, 'superstation-conv'));
  // (Something in it that no conversion made: where the tests run as an ordinary user it's this server's own user's, and an empty one is cleared.)
  fs.writeFileSync(path.join(t, 'superstation-conv', 'note.txt'), 'x');
  fs.chmodSync(path.join(t, 'superstation-conv'), 0o555);
  let p = server(t, data, START);
  await p.over;
  assert.ok(p.said()[0].there && p.said()[0].dir.startsWith(t + path.sep), JSON.stringify(p.said()));
  assert.ok(!fs.existsSync(path.join(data, 'tmp')));
  // The one with this user's own name can't be used either: another beside it, and it's said.
  const own = path.dirname(p.said()[0].dir);
  fs.rmSync(own, { recursive: true, force: true });
  fs.writeFileSync(own, 'a file');
  p = server(t, data, START);
  await p.over;
  assert.ok(p.said()[0].there && p.said()[0].dir.startsWith(own + '-'), JSON.stringify(p.said()));
  assert.match(p.out, /Conversions can’t use the folder/);
  assert.ok(fs.existsSync(path.join(own)) && fs.existsSync(path.join(t, 'superstation-conv', 'note.txt')), 'what isn’t ours stays');
});

test('something run by hand beside the server leaves its pieces alone; what a killed server left is cleared by the next', linux, async () => {
  const t = tmp('two'), data = tmp('data');
  const a = server(t, data, `m.stay = true; ${START} setTimeout(() => {}, 15000);`);
  try {
    await a.first;
    const mine = a.said()[0];
    assert.ok(mine.there);
    const b = server(t, tmp('data2'), `m.stay = false; ${START} process.kill(process.pid, 'SIGKILL');`);
    await b.over;
    const other = b.said()[0];
    assert.ok(other.there && path.dirname(other.dir) !== path.dirname(mine.dir), 'a folder of its own');
    assert.ok(fs.existsSync(path.join(mine.dir, 'index.m3u8')), 'the running server’s film is still there');
    a.kill('SIGKILL');
    await a.over;
    const c = server(t, data, 'say({ dir: m.tmpDir, left: fs.readdirSync(m.tmpDir).filter((x) => x[0] !== "."), all: fs.readdirSync(path.dirname(m.tmpDir)) });');
    await c.over;
    const now = c.said()[0];
    assert.strictEqual(now.dir, path.dirname(mine.dir), 'its usual folder again');
    assert.deepStrictEqual(now.left, []);
    assert.deepStrictEqual(now.all, [path.basename(now.dir)], 'and the other one is gone');
  } finally { a.kill('SIGKILL'); }
});

test('CONVERT_TMP naming a folder with other things in it: only what conversions left there goes', () => {
  const dir = tmp('chosen'), was = process.env.CONVERT_TMP;
  fs.writeFileSync(path.join(dir, 'holiday.mp4'), 'x');
  fs.mkdirSync(path.join(dir, '0123456789ab'));
  process.env.CONVERT_TMP = dir;
  let m;
  try { m = new (require('../lib/media').Media)({ ffmpeg: 'none', ffprobe: 'none' }, tmp('data'), () => ({})); } finally { if (was === undefined) delete process.env.CONVERT_TMP; else process.env.CONVERT_TMP = was; }
  assert.strictEqual(m.tmpDir, dir);
  assert.ok(fs.existsSync(path.join(dir, 'holiday.mp4')));
  assert.ok(!fs.existsSync(path.join(dir, '0123456789ab')));
});

test('a playlist that can’t be read at the moment ffmpeg replaces it: read again, or the last one given', async () => {
  const { Media } = require('../lib/media');
  const m = new Media({ ffmpeg: 'none', ffprobe: 'none' }, tmp('list'), () => ({}));
  const dir = tmp('sess'), file = path.join(dir, 'index.m3u8'), s = { dir };
  const real = fs.promises.readFile;
  let bad = 0;
  fs.promises.readFile = (f, ...a) => (f === file && bad-- > 0 ? Promise.reject(Object.assign(new Error('ENODATA: no data available, read'), { code: 'ENODATA' })) : real(f, ...a));
  try {
    await assert.rejects(m.readList(s, file), { code: 'ENOENT' }, 'not written yet: as before');
    bad = 99;
    fs.writeFileSync(file, 'one');
    await assert.rejects(m.readList(s, file), { code: 'ENODATA' }, 'never read, and it stays so: an error');
    bad = 2;
    assert.strictEqual(await m.readList(s, file), 'one');
    fs.writeFileSync(file, 'two');
    bad = 99;
    const t = Date.now();
    assert.strictEqual(await m.readList(s, file), 'one', 'the one read last');
    assert.ok(Date.now() - t < 800);
    bad = 0;
    assert.strictEqual(await m.readList(s, file), 'two');
  } finally { fs.promises.readFile = real; }
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const at = src.indexOf("route('GET', '/api/session/:sid/:file'");
  assert.ok(!/readFile\(file/.test(src.slice(at, src.indexOf("route('GET', '/api/ping'", at))), 'the playlist’s answer reads it that way');
});

test('half-written files of an interrupted save go, but only beside a whole file that’s no older', async () => {
  const { JsonFile } = require('../lib/store');
  const dir = tmp('json'), at = (f, s) => fs.utimesSync(f, s, s), now = Date.now() / 1000;
  for (const n of ['a', 'b', 'c']) { fs.writeFileSync(path.join(dir, n + '.json'), n === 'c' ? '{ cut sh' : '{"x":1}'); at(path.join(dir, n + '.json'), now - 100); }
  for (const x of ['a.json.tmp', 'a.json.bak.tmp', 'c.json.tmp-bg', 'other.json.tmp']) { fs.writeFileSync(path.join(dir, x), '{'); at(path.join(dir, x), now - 500); }
  fs.writeFileSync(path.join(dir, 'b.json.tmp'), '{"x":2}'); // (newer than b.json)
  const files = ['a', 'b', 'c'].map((n) => new JsonFile(path.join(dir, n + '.json')));
  try {
    assert.strictEqual(await JsonFile.clearLeftovers(), 2);
    const left = fs.readdirSync(dir).filter((x) => /tmp/.test(x)).sort();
    assert.deepStrictEqual(left, ['b.json.tmp', 'c.json.tmp-bg', 'other.json.tmp']);
  } finally { for (const f of files) JsonFile.all.delete(f); }
});

test('a provider that refuses, however it says so, is one report with its name; a failure of ours keeps its own', () => {
  const { ErrorReports } = require('../lib/errors');
  const r = new ErrorReports({ dataDir: tmp('rep') });
  r.sourceOf = (k, alt) => (k === 'gone' ? null : alt === 2 ? { id: 'l2', name: 'Two' } : { id: 'l1', name: 'One' });
  const said = (message, k, n, vias, alt = -1) => r.add({ kind: 'playback', v: 'v1', message, extra: { item: { k, n }, attempts: vias.map((via) => ({ via, alt })) } }, {});
  const a = said('The provider’s server had a problem (500). Try again in a moment.', 'e1', 'An episode', ['session', 'direct', 'session', 'direct']);
  const b = said('The provider refused this stream (4xx). The account may be in use on another device, or this copy is down.', 'e1', 'An episode', ['session', 'direct', 'session', 'direct']);
  const c = said('The provider says this stream doesn’t exist (404). It may have been removed — try again later or pick another source.', 'm', 'A film', ['direct', 'session']);
  assert.ok(a.id === b.id && b.id === c.id, 'one report');
  assert.strictEqual(c.where, 'One');
  assert.deepStrictEqual(c.items, { 'An episode': 2, 'A film': 1 });
  assert.strictEqual(c.count, 3);
  assert.match(r.text([c]), /Where: One/);
  assert.notStrictEqual(said('Couldn’t reach the provider’s server. Try again in a moment.', 'm', 'A film', ['session'], 2).id, a.id, 'another provider: its own');
  const x = said('It didn’t start in time.', 'm', 'A film', ['session']), y = said('It didn’t start in time.', 'm', 'A film', ['direct', 'session']);
  assert.ok(x.id !== a.id && x.id !== y.id, 'not the provider’s word: as before');
  assert.strictEqual(said('The provider refused this stream (403).', 'gone', 'x', ['session']).where, '', 'no telling whose: as before');
});

test('“Cast this video” with no device around says so in plain words, and nothing when its list is only closed', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'web/js/watch.js'), 'utf8').replace(/\r\n/g, '\n');
  const at = src.indexOf('V.cast = function'), said = [];
  let menu;
  const V = { player: { video: {} }, watch: { it: {} }, t: (x) => x, tm: (x) => x, toast: (x) => said.push(x), api: () => ({ then: () => ({ catch() {}, then() {} }) }) };
  const from = src.indexOf('else if (v.remote && v.remote.prompt)', at), to = src.indexOf("  V.api('/api/devices')", from);
  for (const e of [{ name: 'NotFoundError', message: "Failed to execute 'prompt' on 'RemotePlayback': No remote playback devices found." }, { name: 'NotAllowedError', message: 'The prompt was dismissed.' }]) {
    menu = [];
    new Function('V', 'v', 'items', 'if (0) {}\n' + src.slice(from, to))(V, { remote: { prompt: () => Promise.reject(e) } }, menu);
    menu[0].fn();
    await new Promise((ok) => setImmediate(ok));
  }
  assert.deepStrictEqual(said, ['No devices found']);
});

const nodata = () => Object.assign(new Error('ENODATA: no data available, read'), { code: 'ENODATA' });
test('the people kept in files of a thousand: one that can’t be read just now isn’t taken for an empty one and written over', async () => {
  const { People } = require('../lib/people');
  const dir = tmp('people');
  const P = new People(dir, { tmdb: { enabled: () => false, map: { data: { m: {} } } }, Tmdb: { job: (f) => f() }, items: () => [], on: () => false });
  const S = P.full, file = S.file(7), real = fs.promises.readFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"7":{"n":"Somebody"}}');
  let bad = 99;
  fs.promises.readFile = (f, ...a) => (f === file && bad-- > 0 ? Promise.reject(nodata()) : real(f, ...a));
  try {
    (await S.load(7))[263] = { n: 'Somebody else' }; S.touch(7);
    await S.flush();
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"7":{"n":"Somebody"}}', 'as it was');
    bad = 1;
    assert.deepStrictEqual(await S.load(7), { 7: { n: 'Somebody' } }, 'a moment later it’s read');
  } finally { fs.promises.readFile = real; }
  assert.deepStrictEqual(await S.load(8), {}, 'none there yet: empty, as before');
});

test('a list’s saved copy that can’t be read for a moment is read again as the catalogue is built, not left out of it', async () => {
  const { Lists } = require('../lib/lists');
  const lists = new Lists({ dir: tmp('lists'), media: {}, getSettings: () => ({}) });
  const l = { id: 'l1', name: 'One', type: 'other' }, file = lists.rawFile(l), real = fs.readFileSync;
  fs.writeFileSync(file, '#EXTM3U\n#EXTINF:-1 group-title="Live",A channel\nhttp://127.0.0.1/a.ts\n');
  const p = { items: null };
  lists.parsed.set(l.id, p);
  let bad = 2;
  fs.readFileSync = (f, ...a) => { if (f === file && bad-- > 0) throw nodata(); return real(f, ...a); };
  try { for (const x of lists.itemSteps(l)) await x; } finally { fs.readFileSync = real; }
  assert.strictEqual((lists.parsed.get(l.id).items || []).length, 1);
});

test('a film saved as a file that its provider refuses: the page that asked is told, not only that it began', { timeout: 60000 }, async () => {
  const http = require('http');
  const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
  const prov = http.createServer((req, res) => { res.writeHead(500); res.end(); });
  const at = await listen(prov), free = http.createServer(), port = await listen(free);
  await new Promise((ok) => free.close(ok));
  const app = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp('app'), NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = '';
  app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const until = async (fn) => { for (const t = Date.now(); Date.now() - t < 20000;) { const v = await fn(); if (v) return v; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('waited too long: ' + out.slice(-400)); };
  const req = async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: typeof body === 'string' ? body : body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, j: await r.json().catch(() => null) };
  };
  const ac = new AbortController();
  try {
    await until(() => /Ready/.test(out));
    await req('POST', '/api/login', { password: 'pw-test' });
    const me = (await req('POST', '/api/profiles', { name: 'Dad', pin: '4821' })).j;
    await req('POST', `/api/profiles/${me.id}/select`, { pin: '4821' });
    await req('POST', '/api/admin/lists/upload?name=A&fileName=a.m3u', `#EXTM3U\n#EXTINF:-1 group-title="Movies",A Film (2020)\nhttp://127.0.0.1:${at}/movie/a.mp4\n`);
    const it = await until(async () => { const c = (await req('GET', '/api/catalog')).j; return c && c.items && c.items[0]; });
    const ev = await fetch(`http://127.0.0.1:${port}/api/events?device=d&name=PC`, { headers: { Cookie: cookie }, signal: ac.signal });
    let heard = '';
    (async () => { for await (const b of ev.body) heard += Buffer.from(b); })().catch(() => {});
    await until(() => /event: hello/.test(heard));
    assert.strictEqual((await req('GET', `/api/download/${it.k}`)).status, 502);
    assert.strictEqual((await req('GET', `/api/download/${it.k}?file=1`)).status, 502);
    await until(() => /event: dlfail\n/.test(heard));
    assert.strictEqual(heard.split('event: dlfail\n').length, 2, 'only for the one the browser saves: the page reads the other’s answer itself');
    assert.match(heard, /event: dlfail\ndata: \{"n":"A Film[^"]*","error":"Couldn’t read the video\."\}/);
  } finally { ac.abort(); app.kill('SIGKILL'); prov.close(); }
});
