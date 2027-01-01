'use strict';
// 3.3.0: commercials on live channels: told from the programme by the channel's logo (web/js/addetect.js), on the server too
// (lib/adwatch.js), what's remembered of a channel, and the screen with the countdown (web/js/adbreak.js). Every picture is drawn here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const http = require('http'), net = require('net');
const { spawnSync, spawn } = require('child_process');
const cfg = require('../lib/config');
const AdFinder = require('../web/js/addetect.js');
const { AdWatch, AdBook, pack, unpack } = require('../lib/adwatch');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ads-'));
const { W, H } = AdFinder;

// ---------------------------------------------------------------- a channel, drawn
const rng = (s) => () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
/** One shot: soft shapes that move a little, another one for each number. */
function shot(n, t, Y) {
  const r = rng(n * 7919 + 13), b = 60 + r() * 90, l = [];
  for (let i = 0; i < 7; i++) l.push([r() * W, r() * H, 18 + r() * 60, (r() - 0.5) * 150, (r() - 0.5) * 14, (r() - 0.5) * 8]);
  for (let y = 0; y < H; y += 4) {
    for (let x = 0; x < W; x += 4) {
      let v = b;
      for (const [cx, cy, s, a, mx, my] of l) { const dx = x - cx - mx * t, dy = y - cy - my * t; if (dx * dx + dy * dy < s * s) v += a; }
      Y.fill(v < 25 ? 25 : v > 235 ? 235 : v, y * W + x, y * W + x + 4);
    }
    for (let k = 1; k < 4; k++) Y.copyWithin((y + k) * W, y * W, y * W + W);
  }
}
/** A channel's logo, lower right (or another, upper left): a ring and two bars, half see-through. */
function logo(Y, which) {
  const ox = which === 2 ? 24 : W - 62, oy = which === 2 ? 18 : H - 42;
  const on = which === 2 ? (x, y) => (x > 2 && x < 30 && (y < 5 || (y > 10 && y < 15))) || (x > 12 && x < 18 && y < 24) : (x, y) => { const d = Math.hypot(x - 13, y - 13); return (d < 13 && d > 8) || (x > 30 && x < 35 && y < 26) || (x > 34 && x < 46 && y > 20 && y < 26); };
  for (let y = 0; y < 28; y++) for (let x = 0; x < 48; x++) if (on(x, y)) { const i = (oy + y) * W + ox + x; Y[i] = Math.round(Y[i] * 0.35 + 235 * 0.65); }
}
/**
 * The parts of an hour, one after another: { s: seconds, logo: 0|1|2, every: seconds a shot lasts, edge: 'black'|'silent'|'both'|''
 * at its end }. → each(fn(Y, t)) at `fps`, and the moments at which it's black or silent.
 */
function film(parts, fps = 5) {
  const ends = []; let at = 0;
  parts.forEach((p) => { at += p.s; ends.push(at); });
  return {
    length: at, ends,
    each(fn) {
      let n = 1, prev = -1; const Y = new Uint8Array(W * H);
      for (let f = 0; f < at * fps; f++) {
        const t = f / fps, i = ends.findIndex((e) => t < e), p = parts[i], from = ends[i] - p.s, k = i * 1000 + Math.floor((t - from) / (p.every || 6));
        if (k !== prev) { prev = k; n++; }
        shot(n, (t - from) % (p.every || 6), Y);
        if (p.logo) logo(Y, p.logo);
        const edge = /black|both/.test(p.edge || '') && ends[i] - t <= 0.4;
        if (edge) Y.fill(16);
        fn(Y, t, p, /silent|both/.test(p.edge || '') && ends[i] - t <= 0.4);
      }
    },
  };
}
const show = (s, o) => ({ s, logo: 1, every: 4, edge: 'both', ...o }), ad = (s, o) => ({ s, logo: 0, every: 2.5, edge: 'both', ...o });
/** The finder over a film, sound and all. → what it said, each with when it said so. */
function watched(parts, o = {}) {
  const said = [], F = o.finder || new AdFinder({ logos: o.logos, lens: o.lens, sure: o.sure });
  let quiet = false;
  F.on = (e) => { if (e.type !== 'logo') said.push({ ...e, at: Math.round(e.at), seen: Math.round(e.seen) }); };
  film(parts, o.fps).each((Y, t, p, silent) => { if (o.sound !== false && silent && !quiet) F.mark(t, 'silent'); quiet = silent; F.look(Y, t); });
  return { said, F };
}
/** What's kept of a channel after a while of it: its logo. */
let keptLogos = null;
const known = (o) => { if (!keptLogos) keptLogos = watched([show(250, { edge: '' })]).F.logos.filter((l) => l.good).map(pack); return { logos: keptLogos.map(unpack), lens: [61, 59, 60], sure: true, ...o }; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} should be within ${by} of ${b}`);

// ---------------------------------------------------------------- telling them apart
test('a channel seen for the first time: its logo is learned, then a break is known about seconds after it begins and as it ends', () => {
  const { said, F } = watched([show(180), ad(30), ad(15), ad(30), ad(30), show(130), ad(30), ad(30), ad(60), show(20)]);
  assert.ok(F.logos.some((l) => l.c === 3 && l.good), 'the logo, lower right');
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end', 'start', 'end']);
  near(said[0].at, 180, 2); assert.ok(said[0].seen - 180 <= 10, 'said after ' + (said[0].seen - 180) + ' s');
  near(said[1].at, 285, 2); assert.ok(said[1].seen - 285 <= 4); near(said[1].len, 105, 3);
  near(said[2].at, 415, 2); assert.ok(said[2].seen - 415 <= 6, 'sooner the second time');
  near(said[3].at, 535, 2);
  assert.strictEqual(F.sure, true); assert.strictEqual(F.lens.length, 2);
});

test('the next time that channel is watched it’s known from the start, and how long its breaks are', () => {
  const k = known(); assert.strictEqual(k.logos.length, 1); assert.strictEqual(k.logos[0].c, 3);
  const { said } = watched([show(20), ad(30), ad(30), show(20)], k);
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']);
  near(said[0].at, 20, 2); near(said[0].len, 60, 1, 'the middle one of the last');
  assert.ok(said[0].seen <= 26);
});

test('turned on in the middle of a break: known as one once two ads in a row have ended; not with its length', () => {
  const { said, F } = watched([ad(11), ad(30), ad(15), ad(30), show(30)], known());
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']);
  assert.ok(said[0].seen <= 58); near(said[1].at, 86, 2);
  assert.deepStrictEqual(F.lens, [61, 59, 60]);
});

test('a programme that loses its logo for a while isn’t a break: no cuts as in ads, no black or silent moment', () => {
  const { said } = watched([show(60, { edge: '' }), show(40, { logo: 0, every: 12, edge: '' }), show(60, { edge: '' })], known());
  assert.deepStrictEqual(said, []);
});

test('a black moment or a silence in the programme alone means nothing', () => {
  assert.deepStrictEqual(watched([show(40), show(30), show(15), show(60), show(30), show(30)], known()).said, []);
  // (Also where the logo isn't known: shots this long aren't ads'.)
  assert.deepStrictEqual(watched([show(20, { every: 8 }), show(30, { every: 8 }), show(30, { every: 8 }), show(30, { every: 8 })]).said, []);
});

test('after the break another programme, with another logo: the sound isn’t kept from it for long', () => {
  const { said } = watched([show(60), ad(30), ad(30), show(90, { logo: 2, edge: '' })], known());
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']);
  near(said[1].at, 120, 12); assert.ok(said[1].seen - 120 <= 45, 'after ' + (said[1].seen - 120) + ' s');
});

test('…and one that begins without any logo at all', () => {
  const { said } = watched([show(60), ad(30), ad(30), show(90, { logo: 0, edge: '' })], known());
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']);
  near(said[1].at, 120, 2); assert.ok(said[1].seen - 120 <= 36, 'after ' + (said[1].seen - 120) + ' s');
});

test('much longer than they were: a wrong guess that it’s over is taken back at the next ad’s end, and the length learned', () => {
  const { said, F } = watched([show(40), ad(30), ad(30), ad(15), ad(45), ad(30), show(30, { edge: '' })], known());
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end', 'start', 'end']);
  assert.strictEqual(said[2].at, said[0].at, 'the same break'); assert.ok(said[2].seen - said[1].seen <= 15);
  near(said[3].at, 190, 2); near(F.lens[F.lens.length - 1], 150, 2);
});

test('a guess that was right: the length is the one to the last ad’s end, also when the logo comes back late', () => {
  const { said, F } = watched([show(40), ad(30), ad(30), ad(15), show(50, { logo: 0, edge: '' }), show(30, { edge: '' })], known());
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']);
  assert.strictEqual(F.lens.length, 4); near(F.lens[3], 75, 2);
});

test('a few points that stay in a corner, in ads too, aren’t the channel’s logo when there is a real one', () => {
  // (A small bright mark, upper right, in everything: known as a logo of this channel, as one was from a film's black bars.)
  const mark = (Y) => { for (let y = 20; y < 26; y++) Y.fill(240, y * W + W - 40, y * W + W - 33); };
  const G = new AdFinder(), blank = new Uint8Array(W * H).fill(90); mark(blank); G.look(blank, 0);
  const few = { c: 1, i: [], x: [], y: [] }; G.g[1].x.forEach((x, i) => { const y = G.g[1].y[i]; if (x || y) { few.i.push(i); few.x.push(x); few.y.push(y); } });
  assert.ok(few.i.length >= 24 && few.i.length < 90, String(few.i.length));
  const k = known(), said = [], F = new AdFinder({ ...k, logos: [...k.logos, few], on: (e) => said.push(e) });
  film([show(30), ad(30), ad(30), show(15)]).each((Y, t, p, silent) => { mark(Y); if (silent) F.mark(t, 'silent'); F.look(Y, t); });
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end']); near(said[0].at, 30, 2); near(said[1].at, 90, 2);
});

test('from the picture alone, three times a second, as a browser looks', () => {
  const { said } = watched([show(40), ad(30), ad(30), show(40), ad(30), ad(30), show(20)], { ...known(), sound: false, fps: 3 });
  assert.deepStrictEqual(said.map((e) => e.type), ['start', 'end', 'start', 'end']);
  near(said[2].at, 140, 2); near(said[3].at, 200, 2);
});

test('the channel started over in the middle of one: shift() moves what’s known along with it', () => {
  const F = watched([show(40), ad(30), ad(6)], known()).F;
  assert.ok(F.brk); const on = F.t - F.brk.at, t = F.t;
  F.shift(-t + 1); near(F.t, 1, 0.01); near(F.t - F.brk.at, on, 0.01);
});

// ---------------------------------------------------------------- what's remembered
test('what’s known of a channel: kept small, read back the same, rubbish refused, the oldest forgotten', () => {
  const dir = tmp(), l = known().logos.map(pack);
  assert.ok(Buffer.from(l[0].d, 'base64').length <= 320 * 4);
  assert.deepStrictEqual(pack(unpack(l[0])), l[0]);
  let now = 1e12; const b = new AdBook(dir, { now: () => now++ });
  b.note('c1', { logos: l, lens: [61.2, 5, 9999, 'x'], sure: 1 });
  assert.deepStrictEqual(b.get('c1'), { logos: l, lens: [61], sure: true });
  assert.deepStrictEqual(b.get('c2'), { logos: [], lens: [], sure: false });
  for (const bad of [null, {}, { c: 9, d: l[0].d }, { c: 1, d: 'AAAA' }, { c: 1, d: 5 }, { c: 1, d: 'A'.repeat(5000) }]) assert.strictEqual(unpack(bad), null, JSON.stringify(bad));
  b.note('c1', { logos: [{ c: 1, d: 'AAAA' }], lens: 'no', sure: true });
  assert.deepStrictEqual(b.get('c1').logos, l, 'a bad one doesn’t take the good one’s place');
  for (let i = 0; i < 430; i++) b.note('x' + i, { logos: [], lens: [], sure: false });
  assert.ok(Object.keys(b.f.data.ch).length <= 420); assert.ok(!b.f.data.ch.c1 && b.f.data.ch.x429);
});

// ---------------------------------------------------------------- on the server
const hasFfmpeg = spawnSync(cfg.ffmpeg, ['-version']).status === 0;
/** The film as a conversion makes it: two-second pieces with sound. */
function pieces(parts, dir, fps = 10) {
  const raw = path.join(dir, 'v.raw'), pcm = path.join(dir, 'a.raw'), f = film(parts, fps), v = fs.openSync(raw, 'w'), a = fs.openSync(pcm, 'w'), per = 8000 / fps; let n = 0;
  f.each((Y, t, p, silent) => { fs.writeSync(v, Y); const s = Buffer.alloc(per * 2); if (!silent) for (let i = 0; i < per; i++, n++) s.writeInt16LE(Math.round(6000 * Math.sin(n * 0.35)), i * 2); fs.writeSync(a, s); });
  fs.closeSync(v); fs.closeSync(a);
  const r = spawnSync(cfg.ffmpeg, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-r', String(fps), '-i', raw, '-f', 's16le', '-ar', '8000', '-ac', '1', '-i', pcm, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-g', String(fps * 2), '-keyint_min', String(fps * 2), '-sc_threshold', '0', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(dir, 'all%05d.ts'), path.join(dir, 'all.m3u8')]);
  assert.strictEqual(r.status, 0, String(r.stderr)); fs.unlinkSync(raw); fs.unlinkSync(pcm);
  return [...fs.readFileSync(path.join(dir, 'all.m3u8'), 'utf8').matchAll(/#EXTINF:([\d.]+),\s*\n(\S+)/g)].map((m) => [m[1], m[2]]);
}

test('the server finds them in the pieces it makes, tells the device that asked, and remembers the channel', { skip: !hasFfmpeg && 'no ffmpeg', timeout: 120000 }, async () => {
  const data = tmp(), made = tmp(), dir = tmp();
  const s = { id: 's1', dir, live: true, seg: 'mpegts', at: 3 }, told = [];
  const w = new AdWatch({ dataDir: data, sessions: () => new Map([['s1', s]]), ffmpeg: () => cfg.ffmpeg, tell: (c, m) => told.push([c, m]), max: 1 });
  try {
    w.book.note('c1', { ...known(), logos: known().logos.map(pack) });
    const l = pieces([show(24), ad(15), ad(15), ad(15), show(15)], made);
    const list = (n) => { const from = Math.max(0, n - 48); fs.writeFileSync(path.join(dir, 'index.m3u8'), `#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:${from}\n` + l.slice(from, n).map(([d, f], i) => `#EXTINF:${d},\nseg${String(from + i).padStart(5, '0')}.ts\n`).join('')); };
    for (let i = 0; i < 5; i++) fs.copyFileSync(path.join(made, l[i][1]), path.join(dir, `seg${String(i).padStart(5, '0')}.ts`));
    list(5);
    let st = w.watch('s1', 'c1', 'conn');
    assert.strictEqual(st.on, true); assert.strictEqual(st.known, true); assert.strictEqual(st.brk, null);
    assert.deepStrictEqual(w.watch('nope', 'c1', 'conn'), { on: false });
    for (let n = 6; n <= l.length; n++) { const f = `seg${String(n - 1).padStart(5, '0')}.ts`; fs.copyFileSync(path.join(made, l[n - 1][1]), path.join(dir, f)); list(n); await wait(140); }
    for (let i = 0; i < 100 && told.length < 2; i++) await wait(200);
    assert.strictEqual(told.length, 2, JSON.stringify(told)); assert.strictEqual(told[0][0], 'conn');
    near(told[0][1].brk.at, 24, 1.5); near(told[0][1].brk.len, 60, 1);
    assert.strictEqual(told[1][1].brk, null); near(told[1][1].past[0].end, 69, 1.5);
    st = w.watch('s1', 'c1', 'conn');
    near(st.got, 8, 0.3, 'the end of the piece it fetched last'); near(st.pieces[0][1], st.pieces[0][0] * 2, 0.3); assert.ok(st.pieces.length <= 30);
    assert.strictEqual(w.runs.size, 1);
    // Another conversion while this computer already looks at as many as it may: not that one.
    const s2 = { id: 's2', dir: tmp(), live: true }; w.sessions = () => new Map([['s1', s], ['s2', s2]]);
    assert.deepStrictEqual(w.watch('s2', 'c2', null), { on: false, full: true });
    // The conversion over: nothing of it goes on running.
    const pid = [...w.runs.values()][0].proc.pid; w.sessions = () => new Map(); w.sweep();
    assert.strictEqual(w.runs.size, 0); await wait(300); assert.throws(() => process.kill(pid, 0));
    assert.ok(w.book.get('c1').lens.length >= 3);
  } finally { w.close(); }
});

test('a channel that started over within a minute is still in its break', async () => {
  let now = 5e6; const w = new AdWatch({ dataDir: tmp(), sessions: () => new Map(), ffmpeg: () => 'none', now: () => now });
  w.book.note('c1', { ...known(), logos: known().logos.map(pack) });
  const s = { dir: tmp(), live: true }, told = []; w.tell = (r, m) => told.push(m);
  w.left.set('c1', { at: now, brk: { at: 100, len: 90 }, gone: 20 }); now += 5000;
  const r = (() => { w.sessions = () => new Map([['s', s]]); w.watch('s', 'c1', null); return w.runs.get(s.dir); })();
  film([ad(10)]).each((Y, t) => { r.at = t; r.finder.look(Y, t); r._resume(); });
  assert.ok(r.brk, 'still in it'); near(10 - r.brk.at, 35, 2, 'for as long as it has been'); assert.strictEqual(r.brk.len, 90);
  w.close();
});

// ---------------------------------------------------------------- the routes, on a real server
test('asked for by a device: only real channels, kept for all of them, and nothing when it’s switched off for everyone', { timeout: 60000 }, async () => {
  const pl = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }); r.end('#EXTM3U\n#EXTINF:-1 group-title="News",Daily News\nhttp://127.0.0.1:1/news.m3u8\n'); }).listen(0, '127.0.0.1');
  await new Promise((r) => pl.once('listening', r));
  const port = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
  const app = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp(), NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', cookie = ''; app.stdout.on('data', (d) => { out += d; }); app.stderr.on('data', (d) => { out += d; });
  const api = async (method, u, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method, headers: { 'X-App': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  try {
    for (let i = 0; i < 400 && !/Ready/.test(out) && app.exitCode === null; i++) await wait(100);
    assert.match(out, /Ready/, out);
    assert.strictEqual((await api('GET', '/api/ads/channel?k=x')).status, 401, 'nobody without the site’s password');
    assert.strictEqual((await api('POST', '/api/login', { password: 'pw-test' })).status, 200);
    assert.strictEqual((await api('POST', '/api/profiles', { name: 'Ann', pin: '1234' })).status, 200);
    assert.strictEqual((await api('POST', '/api/admin/lists', { type: 'url', name: 'Test', url: `http://127.0.0.1:${pl.address().port}/list.m3u` })).status, 200);
    let it; for (let i = 0; i < 50 && !it; i++) { const c = (await api('GET', '/api/catalog')).json; it = c && c.items && c.items[0]; if (!it) await wait(200); }
    assert.ok([400, 404].includes((await api('GET', '/api/ads/channel?k=nothing')).status));
    assert.ok([400, 404].includes((await api('POST', '/api/ads/channel', { k: 'nothing', logos: [], lens: [], sure: true })).status));
    const u = '/api/ads/channel?k=' + encodeURIComponent(it.k), k = known(), logos = k.logos.map(pack);
    assert.deepStrictEqual((await api('GET', u)).json, { logos: [], lens: [], sure: false });
    assert.deepStrictEqual((await api('POST', '/api/ads/channel', { k: it.k, logos, lens: [61], sure: true })).json, { ok: true });
    assert.deepStrictEqual((await api('GET', u)).json, { logos, lens: [61], sure: true });
    assert.deepStrictEqual((await api('POST', '/api/ads/live/abc', { k: it.k })).json, { on: false }, 'no such conversion');
    const boot = (await api('GET', '/api/me/data')).json || {}; if (boot.prefs) { assert.strictEqual(boot.prefs.adBreaks, true); assert.deepStrictEqual(boot.prefs.adsOff, {}); }
    assert.deepStrictEqual((await api('PUT', '/api/admin/settings', { off: { adbreaks: true } })).json.off, { adbreaks: true });
    assert.strictEqual((await api('GET', u)).status, 403);
  } finally { app.kill('SIGKILL'); pl.close(); }
});
test('on for everyone as delivered, and a switch for the whole server', () => {
  const u = read('lib/userdata.js'), s = read('server.js');
  assert.match(u, /adBreaks: true, adsOff: \{\}/);
  assert.match(s, /\['adbreaks', \/\^\\\/api\\\/ads\\\/\/, false\]/); assert.match(s, /const AREAS = \[[^\]]*'adbreaks'/); assert.ok(/adbreaks/.test(read('web/js/core.js')) && /adbreaks/.test(read('web/js/admin.js')));
});

// ---------------------------------------------------------------- on the screen
/** As much of a page as web/js/adbreak.js needs, and a player in it on a channel. go(s): time goes by. */
function page(o = {}) {
  let now = 1e9, ids = 0; const now_ = { brk: null, past: [] }, timers = new Map(), on = {}, calls = [], toasts = [], prefs = { adBreaks: true, adsOff: {}, ...o.prefs };
  const classes = () => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  const part = () => { const a = {}; return { style: {}, innerHTML: '', getAttribute: (k) => a[k], setAttribute: (k, v) => { a[k] = v; }, focus() { doc.activeElement = this; } }; };
  const parts = {}; let card = null;
  const body = part(), doc = { body, activeElement: body, hidden: false, documentElement: { classList: classes() }, createElement: () => ({ hidden: true, set innerHTML(h) { this.html = h; for (const k of ['.ad-h', '.ad-bar i', 'button']) parts[k] = part(); }, get innerHTML() { return this.html; }, addEventListener: (n, f) => { card.press = f; }, contains: (x) => Object.values(parts).includes(x), className: '' }) };
  const host = { top: { parentNode: { insertBefore: (el) => { card = Object.assign(el, { in: true }); } } } };
  const video = { currentTime: 10, paused: false, muted: !!o.muted, buffered: { length: 0 }, listen: {}, addEventListener(n, f) { this.listen[n] = f; } };
  const p = { it: { k: 'c1', t: 'live', n: 'Daily News' }, el: { classList: classes(), focus() {} }, host, video, started: true, sessionId: o.sid === undefined ? 's1' : o.sid, _volUi() {}, toggleMute() {} };
  const V = {
    pref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; V.emit('prefs', k); }, areaOff: () => !!o.off, on: (n, f) => { (on[n] = on[n] || []).push(f); }, emit: (n, a) => (on[n] || []).forEach((f) => f(a)),
    t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && v[k] !== undefined ? v[k] : m)), tn: (n, one, many) => (n === 1 ? one : many).replace('{n}', n), esc: String, icon: () => '', art: () => '',
    $: (s, r) => (s === '.vp-top' ? host.top : s === '.vp-ad' ? card : parts[s] || null), $$: () => [], epg: { nowNext: () => ({}) }, ls: { get: (k, d) => d, set() {} }, player: p, watch: {}, tvMode: !!o.tv, toast: (m, a) => toasts.push([m, a]), AdFinder,
    api: (u, b) => { calls.push([u, b]); return Promise.resolve(o.answer ? o.answer(u) : { on: true, brk: now_.brk, past: now_.past, pieces: [], got: video.currentTime + 5 }); },
  };
  const ctx = vm.createContext({ V, S: { profile: {} }, document: doc, window: {}, Math, Object, Array, String, Number, Promise, encodeURIComponent, Date: { now: () => now }, setInterval: (f, ms) => { timers.set(++ids, { f, ms, at: now + ms, again: true }); return ids; }, clearInterval: (i) => timers.delete(i), setTimeout: (f, ms) => { timers.set(++ids, { f, ms, at: now + ms }); return ids; }, clearTimeout: (i) => timers.delete(i) });
  vm.runInContext(read('web/js/adbreak.js'), ctx);
  const turn = () => new Promise((r) => setImmediate(r));
  return {
    V, p, video, prefs, toasts, calls, doc, parts,
    async start() { V.emit('player-started', p); await turn(); await turn(); },
    async go(s) { for (let i = 0; i < s * 4; i++) { now += 250; if (!video.paused) video.currentTime += 0.25; for (const [id, t] of [...timers]) if (timers.has(id) && t.at <= now) { if (t.again) t.at += t.ms; else timers.delete(id); t.f(); } await turn(); } },
    /** What the server says: a break that began `ago` seconds before what's showing, and is usually `len` long. */
    brk(at, len) { now_.brk = { at, len }; now_.past = []; V.emit('ads', { on: true, ...now_, pieces: [] }); }, over(at, end) { now_.brk = null; now_.past = [{ at, end }]; V.emit('ads', { on: true, ...now_, pieces: [] }); },
    get text() { return card && !card.hidden ? (parts['.ad-h'].getAttribute('data-s') || '') : null; },
    press(what) { card.press({ target: { closest: () => ({ getAttribute: () => what }) }, stopPropagation() {} }); },
  };
}

test('a break: the sound off, the channel small, the seconds counted down; then all as it was', async () => {
  const g = page(); await g.start(); await g.go(2);
  assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false);
  const t = g.video.currentTime; g.brk(t + 3, 100); await g.go(2);
  assert.strictEqual(g.text, null, 'known about before it’s on the screen here: not yet'); await g.go(2);
  assert.match(g.text, /^Commercial break, about (99|100) seconds remaining…$/); assert.ok(g.video.muted && g.p.el.classList.contains('ad'));
  await g.go(10); assert.match(g.text, /about (89|90) seconds/);
  g.over(t + 3, t + 23); await g.go(1); assert.match(g.text, /^Commercial break, [78] seconds remaining…$/, 'its end is known: no "about"');
  await g.go(7); assert.match(g.text || '', /^(Commercial break, 1 second remaining…)?$/); await g.go(2);
  assert.strictEqual(g.text, null); assert.ok(!g.video.muted && !g.p.el.classList.contains('ad'));
});

test('longer than they are as a rule: "any moment", not below zero', async () => {
  const g = page(); await g.start(); await g.go(1); g.brk(g.video.currentTime, 5); await g.go(9);
  assert.strictEqual(g.text, 'Commercial break, back any moment…'); assert.ok(g.video.muted);
});

test('the sound stays as the viewer had it: muted before is muted after; turned on during one shows the commercials', async () => {
  let g = page({ muted: true }); await g.start(); await g.go(1); const t = g.video.currentTime; g.brk(t, 60); await g.go(2); assert.ok(g.text);
  g.over(t, t + 3); await g.go(3); assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, true);
  g = page(); await g.start(); await g.go(1); g.brk(g.video.currentTime, 60); await g.go(2); assert.ok(g.video.muted);
  g.video.muted = false; g.video.listen.volumechange(); await g.go(5);
  assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false);
});

test('"Show the commercials" is for this break, also when the channel starts over; the next one is muted again', async () => {
  const e = page(); await e.start(); await e.go(25); const at = e.video.currentTime; e.brk(at, 60); await e.go(2); e.press('show'); await e.go(5); e.over(at, at + 4); await e.go(3); e.brk(at, 120); await e.go(2);
  assert.strictEqual(e.text, null, 'thought to be over, and wasn’t: the same one');
  const g = page(); await g.start(); await g.go(1); const t = g.video.currentTime; g.brk(t, 60); await g.go(2);
  g.press('show'); await g.go(3); assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false);
  g.V.emit('player-teardown', g.p); await g.start(); g.brk(t + 8, 52); await g.go(4); assert.strictEqual(g.text, null, 'not asked for again');
  g.over(t + 8, t + 20); await g.go(30); const u = g.video.currentTime; g.brk(u, 60); await g.go(1); assert.ok(g.text, 'the next one'); assert.ok(g.video.muted);
});

test('"Off for this channel": at once, kept, can be undone; the setting for all of them too', async () => {
  const g = page(); await g.start(); await g.go(1); g.brk(g.video.currentTime, 60); await g.go(1); assert.ok(g.text);
  g.press('off'); await g.go(1);
  assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false); assert.deepStrictEqual({ ...g.prefs.adsOff }, { c1: 1 });
  assert.match(g.toasts[0][0], /^Commercials on Daily News are left as they are/);
  const n = g.calls.length; await g.start(); await g.go(30); assert.strictEqual(g.calls.length, n, 'and nobody is asked about it');
  g.toasts[0][1].action.fn(); await g.go(1); assert.deepStrictEqual({ ...g.prefs.adsOff }, {}); assert.ok(g.calls.length > n);
  g.brk(g.video.currentTime, 60); await g.go(1); assert.ok(g.text);
  g.V.setPref('adBreaks', false); assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false);
  const h = page({ off: true }); await h.start(); await h.go(10); assert.strictEqual(h.calls.length, 0, 'switched off for everyone');
});

test('another channel, or the player closed, in the middle of one: nothing of it stays', async () => {
  const g = page(); await g.start(); await g.go(1); g.brk(g.video.currentTime, 60); await g.go(1); assert.ok(g.video.muted);
  g.p.it = { k: 'c2', t: 'live', n: 'Other' }; g.V.emit('playing', g.p.it); await g.go(1); assert.strictEqual(g.text, null); assert.strictEqual(g.video.muted, false);
  const h = page(); await h.start(); await h.go(1); h.brk(h.video.currentTime, 60); await h.go(1); h.V.emit('stopped'); assert.strictEqual(h.video.muted, false); assert.strictEqual(h.text, null);
  const f = page(); f.p.it = { k: 'f', t: 'movie', n: 'A film' }; await f.start(); await f.go(5); assert.strictEqual(f.calls.length, 0, 'only live channels');
});
