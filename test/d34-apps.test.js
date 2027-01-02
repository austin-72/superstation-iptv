'use strict';
// What surrounds the app (3.4.0): how the server is started and looked after, the front in front of it, the Docker files,
// the page that opens, the TV apps and the browser helper.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const tls = require('tls');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = await fn(); if (x) return x; await wait(100); } return false; };
const freePort = (host = '127.0.0.1') => require('./free-port')(host);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd34-apps-'));
/** The server as it's really started, under its front. → { out(), stop() } */
function start(env, args = []) {
  const e = { ...process.env, SITE_PASSWORD: 'pw-test', MAX_MEMORY_MB: '1024', ...env };
  for (const k of ['NO_RESPAWN', 'NO_FRONT', 'IPTV_CHILD', 'IPTV_FRONT']) if (!(k in env)) delete e[k];
  if (!('TZ' in env)) delete e.TZ;
  let out = '';
  const p = spawn(process.execPath, [path.join(ROOT, 'server.js'), ...args], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const gone = new Promise((ok) => p.on('exit', ok));
  return { p, out: () => out, stop: async () => { p.kill('SIGTERM'); await Promise.race([gone, wait(15000)]); p.kill('SIGKILL'); } };
}

const openssl = (() => { try { execFileSync('openssl', ['version']); return true; } catch { return false; } })();
test('a renewed https certificate is taken into use while the server runs, and by the front when it restarts', { timeout: 180000, skip: !openssl && 'no openssl here' }, async () => {
  const dir = tmp(), cert = path.join(dir, 'cert.pem'), key = path.join(dir, 'key.pem');
  const make = (name) => { execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key + '.n', '-out', cert + '.n', '-days', '30', '-subj', `/CN=${name}`], { stdio: 'ignore' }); };
  make('old.example.com'); fs.renameSync(cert + '.n', cert); fs.renameSync(key + '.n', key);
  const port = await freePort();
  const shown = () => new Promise((ok) => { const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => { const c = s.getPeerCertificate(); s.destroy(); ok(c.subject && c.subject.CN); }); s.on('error', () => ok('')); });
  const app = start({ PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), HTTPS_CERT: cert, HTTPS_KEY: key, TLS_LOOK_MS: '200' });
  try {
    assert.ok(await until(() => /is running/.test(app.out())), app.out());
    assert.strictEqual(await shown(), 'old.example.com');
    // Plain http at the same port: shown the way, rather than nothing.
    const http = await new Promise((ok) => require('http').get({ host: '127.0.0.1', port, path: '/a?b=1', headers: { Host: 'tv.example.com:' + port } }, (r) => { r.resume(); ok([r.statusCode, r.headers.location]); }).on('error', (e) => ok([0, e.message])));
    assert.deepStrictEqual(http, [307, `https://tv.example.com:${port}/a?b=1`]);
    // (When it runs out is known to Admin, and said there two weeks before: adminhome.js.)
    const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), until30 = new Function('cfg', 'crypto', 'fs', /const certUntil = [^\n]*/.exec(src)[0] + 'return certUntil()')({ httpsCert: cert, httpsKey: key }, require('crypto'), fs);
    assert.ok(Math.abs(until30 - Date.now() - 30 * 86400e3) < 86400e3);
    const needs = piece('js/adminhome.js', '  V.adminNeeds = function (A) {', '\n  };', { esc: String, bold: String, dot: String, day: (t) => new Date(t).toISOString().slice(0, 10), V: { t: (x, v) => x.replace(/\{(\w+)\}/g, (m, k) => v[k]), tn: () => '', fmtAgo: String } }).V.adminNeeds;
    const says = (days) => needs({ status: { cert: Date.now() + days * 86400e3 }, settings: { setupDone: 1 }, lists: [{ status: {} }].slice(1), guides: [] }).filter((x) => x.icon === 'lock').map((x) => [x.sev, x.t.replace(/\d{4}-\d\d-\d\d/, 'then')]);
    assert.strictEqual(JSON.stringify([says(30), says(10), says(-1)]), JSON.stringify([[], [[1, 'The https certificate runs out on then']], [[0, 'The https certificate has run out']]]));
    // Half of it there: the old one stays, nothing breaks.
    make('new.example.com'); fs.renameSync(cert + '.n', cert);
    await until(() => /can’t be used yet/.test(app.out()), 5000);
    assert.strictEqual(await shown(), 'old.example.com');
    fs.renameSync(key + '.n', key);
    assert.ok(await until(async () => await shown() === 'new.example.com', 10000), 'the new one is shown to whoever connects now');
    assert.match(app.out(), /The new https certificate is in use/);
    // The server stops: what the front says meanwhile comes under the new certificate too.
    const kid = Number(execFileSync('pgrep', ['-P', String(app.p.pid)]).toString().trim().split('\n')[0]);
    process.kill(kid, 'SIGKILL');
    await wait(150);
    assert.strictEqual(await shown(), 'new.example.com');
  } finally { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('options as --port=…, values that came with their quotes, and a time zone that isn’t one', () => {
  const conf = (env, args = [], what = 'c') => JSON.parse(execFileSync(process.execPath, ['-e', `process.argv.splice(1, 0, 'server.js');const c=require(${JSON.stringify(path.join(ROOT, 'lib', 'config.js'))});console.log(JSON.stringify(${what}))`, '--', ...args], { env: { PATH: process.env.PATH, ...env } }).toString());
  assert.strictEqual(conf({}, ['--port=9123']).port, 9123);
  assert.strictEqual(conf({ PORT: '9000' }, ['--port', '9124']).port, 9124);
  assert.ok(conf({}, ['--data=/srv/a=b']).dataDir.endsWith(path.normalize('/srv/a=b')));
  const c = conf({ PORT: '"9125"', TRUST_PROXY: "'1'", ALLOWED_HOSTS: 'https://tv.example.com/, Other.example.com:8443' });
  assert.deepStrictEqual([c.port, c.trustProxy, c.allowedHosts], [9125, true, ['tv.example.com', 'other.example.com']]);
  assert.strictEqual(conf({ TZ: '"Europe/Paris"' }, [], 'process.env.TZ'), 'Europe/Paris');
  assert.deepStrictEqual(['0.0.0.0', '192.0.2.7', '::1'].map((HOST) => conf({ HOST }).ownHost), ['127.0.0.1', '192.0.2.7', '[::1]']);
});

test('Docker’s health check: a server that’s restarting is well, one that can’t start isn’t', { timeout: 180000 }, async () => {
  const dir = tmp(), port = await freePort(), env = { PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data') };
  const ask = () => new Promise((ok) => { let o = ''; const p = spawn(process.execPath, [path.join(ROOT, 'lib', 'healthcheck.js')], { env: { PATH: process.env.PATH, ...env } }); p.stdout.on('data', (d) => { o += d; }); p.on('exit', (code) => ok([code, o.trim()])); });
  const docker = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  assert.match(docker, /HEALTHCHECK [^\n]*CMD \["node", "\/app\/lib\/healthcheck\.js"\]/);
  assert.deepStrictEqual(await ask(), [1, ''], 'nothing there');
  const app = start(env);
  try {
    assert.ok(await until(() => /is answering/.test(app.out())), app.out());
    assert.deepStrictEqual(await ask(), [0, '']);
    process.kill(Number(execFileSync('pgrep', ['-P', String(app.p.pid)]).toString().trim().split('\n')[0]), 'SIGKILL');
    await wait(100);
    const [code, said] = await ask();
    assert.strictEqual(code, 0, 'restarting');
    assert.ok(said === 'restarting' || /is answering[^]*is answering/.test(app.out()), 'the front answered, or the server was back already');
  } finally { await app.stop(); }
  // The data folder is a file: the front stays, and says it can't start.
  fs.writeFileSync(path.join(dir, 'file'), '');
  env.DATA_DIR = path.join(dir, 'file');
  const bad = start(env);
  try {
    assert.ok(await until(() => /is a file, not a folder/.test(bad.out())), bad.out());
    assert.strictEqual((await ask())[0], 1);
  } finally { await bad.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a wrong TZ is said, and the zone chosen in Admin goes', { timeout: 120000 }, async () => {
  const dir = tmp(), port = await freePort();
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ timeZone: 'Asia/Tokyo' }));
  const app = start({ PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, TZ: 'Europe/Londn' });
  try {
    assert.ok(await until(() => /is running/.test(app.out())), app.out());
    assert.match(app.out(), /TZ is “Europe\/Londn”, which isn’t a time zone/);
    const B = `http://127.0.0.1:${port}`, call = (p, o = {}) => fetch(B + p, { ...o, headers: { 'X-App': '1', 'Content-Type': 'application/json', ...o.headers } });
    const ck = (r) => (r.headers.getSetCookie() || []).map((x) => x.split(';')[0]).join('; ');
    const headers = { Cookie: ck(await call('/api/login', { method: 'POST', body: '{"password":"pw-test"}' })) };
    const boot = await (await call('/api/boot', { headers })).json();
    assert.ok(boot, 'signed in');
    const made = await (await call('/api/profiles', { method: 'POST', headers, body: JSON.stringify({ name: 'Nora', pin: '2468' }) })).json();
    await call(`/api/profiles/${made.id || (made.profile || {}).id}/select`, { method: 'POST', headers, body: JSON.stringify({ pin: '2468' }) });
    const st = await (await call('/api/admin', { headers })).json();
    assert.deepStrictEqual((st.status || st).tz, { now: 'Asia/Tokyo', env: '' });
  } finally { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the container’s user joins the group of the graphics device passed in, also with PUID and PGID', { skip: process.platform === 'win32' }, () => {
  const dir = tmp(), bin = path.join(dir, 'bin'), etc = path.join(dir, 'etc'), dri = path.join(dir, 'dri');
  for (const d of [bin, etc, dri, path.join(dir, 'data')]) fs.mkdirSync(d);
  const card = path.join(dri, 'renderD128');
  fs.writeFileSync(card, ''); fs.chmodSync(card, 0o660);
  const gid = fs.statSync(card).gid, members = () => ((new RegExp(`^[^:]*:[^:]*:${gid}:(.*)$`, 'm').exec(fs.readFileSync(path.join(etc, 'group'), 'utf8')) || [])[1] || '').split(',');
  const put = (n, t) => { fs.writeFileSync(path.join(bin, n), '#!/bin/sh\n' + t, { mode: 0o755 }); };
  put('id', 'echo 0\n');
  put('chown', 'exit 0\n');
  // (As BusyBox's: -g number name, or user group.)
  put('addgroup', `if [ "$1" = -g ]; then echo "$3:x:$2:" >> ${etc}/group; else sed -i -e "s/^\\($2:.*:\\)\\(.*\\)$/\\1\\2,$1/" -e "s/:,/:/" ${etc}/group; fi\n`);
  // (Who may open the device is who's in its group; the data folder is everybody's here.)
  put('su-exec', `who="$1"; shift\ncase "$*" in *dri/*) grep -q "^[^:]*:[^:]*:${gid}:\\(.*,\\)*$who\\(,.*\\)*$" ${etc}/group; exit $?;; esac\n[ "$2" = -c ] && exit 0\necho "as $who: $*"\n`);
  const script = path.join(dir, 'entry.sh');
  fs.writeFileSync(script, fs.readFileSync(path.join(ROOT, 'docker-entrypoint.sh'), 'utf8').replace(/\/tmp\//g, dir + '/').replace(/\/dev\/dri/g, dri).replace(/\/etc\//g, etc + '/'));
  const run = (env = {}) => execFileSync('/bin/sh', [script, 'node', 'server.js'], { env: { PATH: bin + ':' + process.env.PATH, DATA_DIR: path.join(dir, 'data'), ...env } }).toString();
  const fresh = () => { fs.writeFileSync(path.join(etc, 'passwd'), 'root:x:0:0:root:/root:/bin/sh\nnode:x:1000:1000::/home/node:/bin/sh\n'); fs.writeFileSync(path.join(etc, 'group'), 'node:x:1000:\n'); };
  try {
    fresh();
    assert.match(run(), /Graphics: .*as node: node server\.js/s);
    assert.deepStrictEqual(members(), ['node']);
    assert.strictEqual(run(), 'as node: node server.js\n', 'started again: nothing to do');
    fresh();
    assert.match(run({ PUID: '99', PGID: '100' }), /as host: node server\.js/);
    assert.deepStrictEqual(members(), ['host']);
    assert.match(fs.readFileSync(path.join(etc, 'passwd'), 'utf8'), /^host:x:99:100:/m);
    run({ PUID: '99', PGID: '100' });
    assert.strictEqual(fs.readFileSync(path.join(etc, 'passwd'), 'utf8').match(/^host:/gm).length, 1);
    // No graphics (most people): who it runs as is what it was.
    fresh(); fs.rmSync(card);
    assert.strictEqual(run({ PUID: '99', PGID: '100' }), 'as 99:100: node server.js\n');
    assert.strictEqual(run(), 'as node: node server.js\n');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the TV apps: while the server restarts they open its “Back in a moment” page, and say a server that’s away is looked for', { timeout: 120000 }, async () => {
  const http = require('http');
  const front = fs.readFileSync(path.join(ROOT, 'lib', 'front.js'), 'utf8');
  assert.match(front, /icon\\\.svg/);
  // The front by itself, its server never there.
  const dir = tmp(), script = path.join(ROOT, 'server.js'), port = await freePort(), never = path.join(dir, 'never.js');
  fs.writeFileSync(never, 'setInterval(() => {}, 1e3)');
  fs.mkdirSync(path.join(dir, 'public')); fs.copyFileSync(path.join(path.dirname(script), 'public', 'icon.svg'), path.join(dir, 'public', 'icon.svg'));
  const p = spawn(process.execPath, ['-e', `require(${JSON.stringify(path.join(ROOT, 'lib', 'front.js'))}).startFront({script:${JSON.stringify(never)},port:${port},host:'127.0.0.1',dataDir:${JSON.stringify(dir)}})`], { stdio: 'ignore' });
  const get = (u) => new Promise((ok) => http.get({ host: '127.0.0.1', port, path: u }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok([r.statusCode, r.headers['content-type'], t])); }).on('error', () => ok([0])));
  try {
    await until(async () => (await get('/x'))[0]);
    const [code, type, text] = await get('/icon.svg?t=1');
    assert.deepStrictEqual([code, type], [200, 'image/svg+xml']);
    assert.match(text, /<svg/);
    assert.strictEqual((await get('/app.js'))[0], 503);
  } finally { p.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the TV apps on Samsung and LG: looked for while “Opening…” shows, and in French on a French TV', async () => {
  const vm = require('vm');
  const run = (lang, answers) => {
    const el = () => ({ hidden: true, value: '', textContent: '', innerHTML: '', focus() {}, selectionStart: 0 }), els = {};
    const seen = { asked: [], opened: '', waits: [] };
    const ctx = {
      document: { documentElement: {}, getElementById: (id) => els[id] || (els[id] = el()), addEventListener() {}, activeElement: null },
      localStorage: { getItem: () => 'http://192.0.2.5:8080', setItem() {} }, location: { replace: (u) => { seen.opened = u; } }, navigator: { language: lang }, Date, window: {},
      Image: function () { const me = this; Object.defineProperty(me, 'src', { set(v) { seen.asked.push(v); setTimeout(() => (answers ? me.onload() : me.onerror()), 1); } }); },
      setTimeout: (fn, ms) => { if (ms > 1000) { if (ms < 8000) seen.waits.push({ fn, ms }); return 1; } return setTimeout(fn, ms); }, clearTimeout() {},
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tv-apps', 'tizen', 'app.js'), 'utf8'), ctx);
    return { els, seen };
  };
  let { els, seen } = run('en-GB', true);
  assert.strictEqual(seen.asked.length, 1, 'asked for straight away');
  await wait(20);
  assert.strictEqual(seen.opened, '', 'Up can still be pressed');
  assert.ok(seen.waits[0].ms <= 2000);
  seen.waits[0].fn();
  assert.strictEqual(seen.opened, 'http://192.0.2.5:8080/');
  assert.strictEqual(seen.asked.length, 1, 'and not asked for twice');
  ({ els, seen } = run('fr-CA', false));
  assert.match(els['ask-h'].innerHTML, /Où est votre serveur/);
  await wait(20); seen.waits[0].fn(); await wait(20);
  assert.match(els.err.textContent, /^Rien ne répond à http:\/\/192\.0\.2\.5:8080\. L’appli réessaie/);
  assert.ok(seen.waits.some((w) => w.ms === 5000), 'looked for again');
});

test('the Android TV app keeps the screen on while something plays, hands other apps’ addresses over, and looks again', () => {
  const java = fs.readFileSync(path.join(ROOT, 'tv-apps', 'android', 'app', 'src', 'main', 'java', 'org', 'superstation', 'tv', 'MainActivity.java'), 'utf8');
  const res = (...p) => fs.readFileSync(path.join(ROOT, 'tv-apps', 'android', 'app', 'src', 'main', ...p), 'utf8');
  for (const re of [/public void keepScreenOn\(boolean on\)/, /FLAG_KEEP_SCREEN_ON/, /Intent\.parseUri\(url, Intent\.URI_INTENT_SCHEME\)/, /onRenderProcessGone/, /postDelayed\(again/]) assert.match(java, re);
  assert.match(res('AndroidManifest.xml'), /smallestScreenSize\|density/);
  // Every text in French too, but the name and the example address; none that isn't there in English.
  const names = (t) => (t.match(/<string name="(\w+)"/g) || []).map((x) => x.slice(14, -1)).sort();
  const en = names(res('res', 'values', 'strings.xml')), fr = names(res('res', 'values-fr', 'strings.xml'));
  assert.deepStrictEqual(en.filter((n) => !fr.includes(n)), ['app_name', 'ask_hint']);
  assert.deepStrictEqual(fr.filter((n) => !en.includes(n)), []);
  // The page's side: said once for each change, also where the browser has no lock to give (http).
  const src = fs.readFileSync(path.join(ROOT, 'web', 'js', 'player.js'), 'utf8'), at = src.indexOf('PP._wakeLock = function');
  const said = [], ctx = { PP: {}, navigator: {}, window: { TvApp: { keepScreenOn: (x) => said.push(x) } } };
  require('vm').runInNewContext(src.slice(at, src.indexOf('\n};\n', at) + 3), ctx);
  const p = Object.create(ctx.PP);
  p._wakeLock(true); p._wakeLock(true); p._wakeLock(false); p._wakeLock(false);
  assert.deepStrictEqual(said, [true, false]);
});

test('the idle screen stays away from channels playing side by side', () => {
  const src = fs.readFileSync(path.join(ROOT, 'web', 'js', 'ambient.js'), 'utf8'), at = src.indexOf('  var busy = function () {');
  const ctx = { document: { hidden: false, body: { dataset: { page: 'multiview' } } }, S: { profile: {}, data: {} }, V: { $: () => null, watch: { it: null }, multiview: { playing: () => true } } };
  require('vm').runInNewContext(src.slice(at, src.indexOf('\n  };', at) + 5) + ';this.busy = busy;', ctx);
  assert.strictEqual(ctx.busy(), true);
  ctx.V.multiview.playing = () => false;
  assert.strictEqual(ctx.busy(), false);
  assert.match(fs.readFileSync(path.join(ROOT, 'web', 'js', 'multiview.js'), 'utf8'), /playing: playing,/);
});

/** A piece of a script of the page's, run by itself. */
const piece = (file, from, to, ctx) => { const s = fs.readFileSync(path.join(ROOT, 'web', file), 'utf8'), a = s.indexOf(from); assert.ok(a >= 0, from); require('vm').runInNewContext(s.slice(a, s.indexOf(to, a) + to.length), ctx); return ctx; };
test('the app opens in the look it had: put on before anything is drawn, and not when the device has changed sides since', () => {
  const ls = {}, page = () => { const set = {}, meta = {}; return { set, meta, el: { style: { setProperty: (k, v) => { set[k] = v; } }, className: '', dataset: {}, classList: { toggle() {} } } }; };
  const V = { THEMES: [], ls: { get: (k, d) => (k in ls ? JSON.parse(ls[k]) : d), set: (k, v) => { ls[k] = JSON.stringify(v); } }, areaOff: () => false, BASIC_THEMES: [] };
  let light = true, p = page();
  const win = (pg) => ({ V, document: { documentElement: pg.el, querySelector: () => pg.meta }, matchMedia: () => ({ matches: light }), localStorage: { getItem: (k) => ls[k.slice(3)] || null }, JSON, window: { matchMedia: 1 } });
  V.$ = () => p.meta;
  V.theme = (id) => ({ id, dark: id !== 'light', c: { bg: id === 'light' ? '#f4f5f8' : '#07131f', text: '#123' } });
  piece('js/themes.js', 'V.applyTheme = function', '\n};\n', win(p));
  const early = () => { p = page(); piece('early.js', "(function(){try{var p=JSON.parse(localStorage.getItem('ip.paint')", '})();', win(p)); return p; };
  V.applyTheme('light');
  assert.deepStrictEqual([early().set['--bg'], p.el.style.colorScheme, p.el.className, p.meta.content], ['#f4f5f8', 'light', ' theme-light', '#f4f5f8']);
  V.applyTheme('ocean');
  assert.deepStrictEqual([early().set['--bg'], p.el.style.colorScheme, p.el.className], ['#07131f', 'dark', '']);
  V.applyTheme('auto'); // (light by day)
  assert.strictEqual(early().set['--bg'], '#f4f5f8');
  light = false;
  assert.deepStrictEqual(early().set, {}, 'dark by now: the app sees to it');
});

test('installed on an iPhone: opened again within half an hour, it’s on the page it was left at', () => {
  const ls = {}, run = (hash, o = {}) => {
    const ctx = { navigator: { standalone: o.standalone !== false }, location: { hash }, S: { profile: { id: o.p || 'p1' } }, document: { addEventListener() {} }, history: { replaceState: (a, b, h) => { ctx.location.hash = h; } },
      V: { routes: { title: 1, home: 1, multiview: 1 }, ls: { get: () => ls.place || null, del: () => { delete ls.place; } } }, Date };
    piece('js/main.js', 'V.backWhere = function', '\n};\n', ctx);
    ctx.V.backWhere();
    return ctx.location.hash;
  };
  const left = (h, ago = 5) => { ls.place = { h, p: 'p1', at: Date.now() - ago * 60e3 }; };
  left('#/title/abc?s=2'); assert.strictEqual(run(''), '#/title/abc?s=2');
  assert.strictEqual(run(''), '', 'once');
  left('#/title/abc', 40); assert.strictEqual(run(''), '');
  left('#/title/abc'); assert.strictEqual(run('#/title/other'), '#/title/other', 'opened on a link');
  left('#/title/abc'); assert.strictEqual(run('', { p: 'p2' }), '', 'somebody else');
  left('#/title/abc'); assert.strictEqual(run('', { standalone: false }), '');
  left('#/multiview'); assert.strictEqual(run(''), '');
  assert.match(fs.readFileSync(path.join(ROOT, 'web', 'js', 'main.js'), 'utf8'), /V\.backWhere\(\);\n[^\n]*\n\s*if \(!location\.hash/);
});

test('“Can’t reach the server” behind a proxy asks again by itself; what the app is told of itself to install it', { timeout: 120000 }, async () => {
  const main = fs.readFileSync(path.join(ROOT, 'web', 'js', 'main.js'), 'utf8');
  assert.match(main, /if \(down\) setTimeout\(load, 10000\);/);
  const dir = tmp(), port = await freePort();
  const app = start({ PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir });
  try {
    assert.ok(await until(() => /is running/.test(app.out())), app.out());
    const B = `http://127.0.0.1:${port}`, r = await fetch(B + '/api/login', { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json' }, body: '{"password":"pw-test"}' });
    const Cookie = r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
    const m = await (await fetch(B + '/manifest.webmanifest', { headers: { Cookie, 'Accept-Language': 'fr' } })).json();
    const mask = m.icons.find((i) => i.purpose === 'maskable');
    assert.ok(mask, 'an icon for Android’s shapes');
    const pic = await fetch(B + mask.src, { headers: { Cookie } });
    assert.deepStrictEqual([pic.status, pic.headers.get('content-type')], [200, 'image/png']);
    assert.ok(m.shortcuts.length >= 3 && m.shortcuts.every((s) => s.name && /^\/#\/\w+$/.test(s.url)));
    assert.strictEqual(m.shortcuts[1].name, 'Rechercher');
  } finally { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the relay says which port it can’t have and ends, and stops when it’s asked to', { timeout: 60000 }, async () => {
  const dir = tmp(), taken = net.createServer();
  await new Promise((ok) => taken.listen(0, ok));
  const port = taken.address().port, free = await freePort('0.0.0.0');
  const relay = (env) => { let out = ''; const p = spawn(process.execPath, [path.join(ROOT, 'relay', 'relay.js')], { env: { PATH: process.env.PATH, RELAY_SECRET: '0123456789abcdef01', RELAY_CACHE_DIR: dir, ...env } }); p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); return { p, out: () => out, gone: new Promise((ok) => p.on('exit', (code, sig) => ok(sig || code))) }; };
  try {
    const a = relay({ PORT: String(port) });
    assert.strictEqual(await a.gone, 1);
    assert.match(a.out(), new RegExp(`can’t use port ${port}: another program has it already\\. Set PORT`));
    const b = relay({ PORT: String(free), PROXY_PORT: String(port), PROXY_USER: 'a', PROXY_PASS: 'b' });
    assert.strictEqual(await b.gone, 1, 'not half of it');
    assert.match(b.out(), /Set PROXY_PORT/);
    const c = relay({ PORT: String(free) });
    assert.ok(await until(() => /on port/.test(c.out()), 10000));
    c.p.kill('SIGTERM');
    assert.strictEqual(await c.gone, 0, 'by itself, not by the signal: the first process of a container is only stopped that way');
  } finally { taken.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('“Back in a moment” goes on by itself on an old TV too (no fetch), and not at a proxy’s error page', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'front.js'), 'utf8'), a = src.indexOf('const page = (name,'), b = src.indexOf('const answer = (req');
  const html = new Function('esc', 'inScript', src.slice(a, b) + ';return page')((s) => s, (s) => JSON.stringify(s))('', { lang: 'en', t: (s) => s });
  assert.ok(!/color-mix|=>|\blet\b|\bconst\b/.test(html));
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1], el = () => ({ textContent: '' }), q = [], asked = [];
  let loads = 0, answer = null;
  function X() { this.open = (m, u) => asked.push(u); this.send = () => { Object.assign(this, answer); this.onload(); }; }
  require('vm').runInNewContext(script, { document: { querySelector: el }, location: { reload: () => { loads++; } }, XMLHttpRequest: X, setTimeout: (f) => q.push(f), Date, Math, JSON });
  const step = (o) => { answer = o; const f = q.shift(); assert.ok(f, 'asks again'); f(); };
  step({ status: 503, responseText: '{"ready":false}' });
  step({ status: 502, responseText: '<h1>Bad gateway</h1>' });
  step({ status: 503, responseText: 'no available server' });
  assert.strictEqual(loads, 0);
  step({ status: 200, responseText: '<!doctype html>' });
  assert.deepStrictEqual([loads, asked.length], [1, 4]);
});

test('a screen’s own name: a TV stick isn’t a phone, an iPad isn’t a Mac, the TV app isn’t a browser', () => {
  const name = (ua, touch) => { const win = touch ? { ontouchstart: null } : {}; const ctx = { V: { ls: { get: () => '', set() {} }, uid: () => 'x', t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => v[k]) }, navigator: { userAgent: ua, maxTouchPoints: touch ? 5 : 0 }, window: win }; piece('js/core.js', 'V.device = (function', '\n})();', ctx); return ctx.V.device.name; };
  const W = 'AppleWebKit/537.36 (KHTML, like Gecko)';
  assert.strictEqual(name(`Mozilla/5.0 (Linux; Android 11; AFTKA Build/RS8; wv) ${W} Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36 Android TV SuperstationTV/1.0`), 'Android TV');
  assert.strictEqual(name(`Mozilla/5.0 (Linux; Android 11; AFTKA) ${W} Chrome/118.0.0.0 Mobile Safari/537.36`), 'Chrome on Android TV');
  assert.strictEqual(name(`Mozilla/5.0 (Linux; Android 14; Pixel 8) ${W} Chrome/140.0.0.0 Mobile Safari/537.36`, true), 'Chrome on Android phone');
  assert.strictEqual(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', true), 'Safari on iPad');
  assert.strictEqual(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), 'Safari on Mac');
});

test('--help, --version, an option spelt wrong, and --set-password=…', () => {
  const dir = tmp(), run = (...args) => require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'server.js'), ...args], { env: { PATH: process.env.PATH, DATA_DIR: dir, PORT: '1' }, timeout: 20000 });
  try {
    const help = run('--help');
    assert.strictEqual(help.status, 0);
    for (const o of ['--port', '--data', '--set-pin']) assert.ok(help.stdout.toString().includes(o), o);
    assert.match(run('--version').stdout.toString(), /^\d+\.\d+\.\d+\n$/);
    const set = run('--set-password=--secret--');
    assert.match(set.stdout.toString(), /Site password changed/);
    assert.strictEqual(set.stderr.toString(), '', 'the password isn’t taken for an option');
    assert.match(run('--set-password', 'other-one', '--prot', '81').stderr.toString(), /--prot isn’t an option of this server/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('signed in at a name’s https address, its http address can be signed in to as well', () => {
  const { Accounts } = require('../lib/accounts');
  const dir = tmp(), a = new Accounts(dir, { defaultPassword: 'x' });
  try {
    // A browser: a Secure cookie isn't replaced, nor shown, over http.
    const jar = new Map(), take = (set, https) => { for (const c of [].concat(set)) { const [n, v] = c.split(';')[0].split('='), secure = /; Secure/.test(c); if (!https && jar.get(n) && jar.get(n).secure) continue; jar.set(n, { v, secure }); } };
    const req = (https) => ({ headers: { cookie: [...jar].filter(([, c]) => c.v && (https || !c.secure)).map(([n, c]) => `${n}=${c.v}`).join('; ') } });
    const sign = (https) => { const t = a.newSession({}); take(a.cookie(typeof t === 'string' ? t : t.token, https), https); };
    sign(true);
    assert.ok(a.session(req(true))); assert.ok(!a.session(req(false)));
    sign(false);
    assert.ok(a.session(req(false)), 'over http too');
    assert.ok(a.session(req(true)));
    // Signed out over https: gone there, both of them.
    a.logout(req(true)); take(a.clearCookie(), true);
    assert.ok(!a.session(req(true)));
    // Plain http alone, as most homes: an older version knows the first of the two.
    jar.clear(); sign(false);
    assert.ok(jar.has('iptv_sid') && a.session({ headers: { cookie: 'iptv_sid=' + jar.get('iptv_sid').v } }));
  } finally { require('../lib/store').JsonFile.flushAll(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('behind a proxy nobody told the server of: a TV’s code leads to https, and the admin is told', { timeout: 120000 }, async () => {
  const dir = tmp(), port = await freePort();
  const app = start({ PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir });
  const http = require('http');
  const call = (method, p, h = {}, body) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'X-App': '1', 'Content-Type': 'application/json', ...h } }, (x) => { let t = ''; x.on('data', (d) => { t += d; }); x.on('end', () => ok({ json: (() => { try { return JSON.parse(t); } catch { return null; } })(), cookie: [].concat(x.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ') })); }); r.on('error', no); r.end(body && JSON.stringify(body)); });
  try {
    assert.ok(await until(() => /is running/.test(app.out())), app.out());
    const via = { Host: 'pc.tail0000.ts.net', 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '100.64.0.9' };
    assert.match((await call('POST', '/api/pair/start', via, {})).json.link, /^https:\/\/pc\.tail0000\.ts\.net\/#\/pair\?c=/);
    assert.match((await call('POST', '/api/pair/start', { Host: '192.168.1.20:8080' }, {})).json.link, /^http:\/\/192\.168\.1\.20:8080\//);
    const Cookie = (await call('POST', '/api/login', {}, { password: 'pw-test' })).cookie;
    const made = (await call('POST', '/api/profiles', { Cookie }, { name: 'Nora', pin: '2468' })).json;
    await call('POST', `/api/profiles/${made.id || made.profile.id}/select`, { Cookie }, { pin: '2468' });
    const proxy = async () => { const j = (await call('GET', '/api/admin', { Cookie })).json; return (j.status || j).proxy; };
    assert.strictEqual(await proxy(), false);
    await call('GET', '/api/me', { Cookie, ...via });
    assert.strictEqual(await proxy(), true);
  } finally { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('cloned on Windows, what runs inside the image keeps its line endings', () => {
  const attrs = fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8');
  assert.match(attrs, /^\*\.sh\s+text eol=lf$/m);
  assert.match(attrs, /^\*\.bat\s+text eol=crlf$/m);
  assert.match(attrs, /^public\/vendor\/\*\*\s+-text$/m, 'or their checksums don’t fit');
  const docker = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  assert.match(docker, /sed -i 's\/\\r\$\/\/' \/usr\/local\/bin\/docker-entrypoint\.sh/);
});

test('a browser that keeps no cookies is told so, rather than asked for the password again and again', async () => {
  for (const [status, want] of [[401, 'told'], [200, 'in'], [503, 'in'], [0, 'in']]) {
    const seen = [], ctx = piece('login.js', 'function into(kept)', '\n  }\n', { location: { pathname: '/', search: '', hash: '#/home', reload: () => seen.push('in') }, fetch: () => (status ? Promise.resolve({ status }) : Promise.reject(new Error('away'))) });
    ctx.into(() => seen.push('told'));
    await wait(5);
    assert.deepStrictEqual(seen, [want], String(status));
  }
});
