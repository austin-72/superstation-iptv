'use strict';
// 3.0.10: a brand-new installation, updating it, and what's around the server while it starts and stops.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await fn(); if (v) return v; await wait(20); } return null; };
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `n310-setup-${n}-`));

/** The real server on its own data folder. `opts.args` go to Node, `opts.env` to the server. */
async function server(dataDir, { env = {}, args = [], ready = true, script = path.join(root, 'server.js') } = {}) {
  const port = await freePort();
  const app = spawn(process.execPath, [...args, script], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, NO_RESPAWN: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const me = { app, out: '', cookie: '', base: `http://127.0.0.1:${port}`, port };
  app.stdout.on('data', (d) => { me.out += d; });
  app.stderr.on('data', (d) => { me.out += d; });
  me.gone = () => app.exitCode !== null || app.signalCode !== null;
  me.raw = (method, p, body, headers = {}) => fetch(me.base + p, { method, headers: { 'X-App': '1', ...(me.cookie ? { Cookie: me.cookie } : {}), ...headers }, body, redirect: 'manual' });
  me.req = async (method, p, body, headers = {}) => {
    const r = await me.raw(method, p, body !== undefined ? JSON.stringify(body) : undefined, { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers });
    const sc = r.headers.get('set-cookie');
    if (sc) me.cookie = sc.split(';')[0];
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, json: j, text: t, headers: r.headers };
  };
  me.stop = () => { try { app.kill('SIGKILL'); } catch {} };
  if (ready) { await until(() => /\] Ready /.test(me.out) || me.gone()); assert.match(me.out, /\] Ready /, me.out.slice(-600)); }
  return me;
}

test('“Ready” is said only once the server can be reached; an idle connection outlives a proxy’s', { timeout: 240000 }, async () => {
  const dir = tmp('ready');
  // (The port opening late, as on a busy machine.)
  const slow = path.join(dir, 'slow.js');
  fs.writeFileSync(slow, "const n=require('net'),l=n.Server.prototype.listen;n.Server.prototype.listen=function(...a){setTimeout(()=>l.apply(this,a),700);return this;};");
  const s = await server(path.join(dir, 'data'), { args: ['-r', slow] });
  try {
    const r = await s.req('GET', '/icon.svg'); // (refused before)
    assert.strictEqual(r.status, 200);
    const keep = /timeout=(\d+)/.exec(r.headers.get('keep-alive') || '');
    assert.ok(keep && +keep[1] > 120, `kept ${keep && keep[1]} s`);
  } finally { s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('what keeps the server from starting is said in words, in the log and on the page', { timeout: 60000 }, async () => {
  const dir = tmp('start');
  const file = path.join(dir, 'data');
  fs.writeFileSync(file, 'x'); // (a file where the data folder should be: refused to an administrator too)
  const all = [];
  try {
    const run = async (opts, data = path.join(dir, 'ok')) => { const s = await server(data, { ready: false, ...opts }); all.push(s); return s; };
    const [port, host, cert, plain, front] = await Promise.all([
      run({ env: { PORT: 'web' } }), run({ env: { HOST: '192.0.2.1' } }), run({ env: { HTTPS_CERT: path.join(dir, 'no.pem'), HTTPS_KEY: file } }),
      run({}, file), run({ env: { NO_RESPAWN: '' } }, file),
    ]);
    for (const [s, re] of [[port, /The port must be a number/], [host, /“192\.0\.2\.1” isn’t an address of this computer/], [cert, /HTTPS_CERT can’t be read/], [plain, /is a file, not a folder/]]) {
      assert.ok(await until(() => s.gone()));
      assert.strictEqual(s.app.exitCode, 1);
      assert.match(s.out, re);
      assert.doesNotMatch(s.out, /\n {4}at /, 'not the code it was in');
    }
    // Under the front, which goes on trying: the page doesn't say it's back in a moment.
    let j = null;
    assert.ok(await until(async () => { const r = await front.req('GET', '/__front').catch(() => null); j = r && r.json; return j && j.problem; }), front.out);
    assert.strictEqual(j.problem, 'Its data folder isn’t a folder.');
    assert.ok(!JSON.stringify(j).includes(dir), 'and doesn’t tell a visitor where things are');
  } finally { for (const s of all) { try { s.app.kill('SIGTERM'); } catch {} } fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a server that stops again each time it is started: the page says so', { timeout: 60000 }, async () => {
  const dir = tmp('again');
  fs.writeFileSync(path.join(dir, 'bad.js'), 'process.exit(1)');
  const port = await freePort();
  const app = spawn(process.execPath, ['-e', `require(${JSON.stringify(path.join(root, 'lib/front.js'))}).startFront({ script: ${JSON.stringify(path.join(dir, 'bad.js'))}, port: ${port}, host: '127.0.0.1', dataDir: ${JSON.stringify(dir)} })`], { stdio: 'ignore' });
  try {
    const ask = async () => { try { return await (await fetch(`http://127.0.0.1:${port}/__front`)).json(); } catch { return null; } };
    assert.ok(await until(async () => { const j = await ask(); return j && /stops again/.test(j.problem || ''); }, 20000));
  } finally { app.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------ the first list
/** A provider with something wrong, by path. */
async function provider() {
  const LIST = '#EXTM3U\n#EXTINF:-1 group-title="News",Channel One\nhttp://198.51.100.7/one.ts\n';
  const p = {};
  p.srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ok') return res.end(LIST);
    if (u.pathname === '/half') { res.writeHead(200, { 'Content-Length': 9999 }); res.write(LIST); return setTimeout(() => req.socket.destroy(), 30); }
    if (u.pathname === '/words') return res.end('Your subscription has expired');
    if (u.pathname === '/player_api.php') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(u.searchParams.get('action') ? '[]' : '{"user_info":{"auth":1,"status":"Expired"},"server_info":{}}'); }
    res.writeHead(503); res.end();
  });
  await new Promise((ok) => p.srv.listen(0, '127.0.0.1', ok));
  p.base = `http://127.0.0.1:${p.srv.address().port}`;
  p.close = () => { p.srv.closeAllConnections(); p.srv.close(); };
  return p;
}

test('a first list with something wrong: what it is, in words', { timeout: 60000 }, async () => {
  const dir = tmp('list'), p = await provider();
  const s = await server(path.join(dir, 'data'), { env: { TMDB_BASE: 'http://127.0.0.1:1/3' } });
  try {
    await s.req('POST', '/api/login', { password: 'pw-test' });
    assert.strictEqual((await s.req('POST', '/api/profiles', { name: 'Alex', pin: '4821' })).status, 200);
    const add = (b) => s.req('POST', '/api/admin/lists', b);
    const why = async (b) => { const r = await add(b); assert.strictEqual(r.status, 400, r.text); return r.json.error; };
    const at = (x) => ({ type: 'url', url: p.base + x });
    assert.strictEqual(await why(at('/half')), 'Couldn’t download it: the server closed the connection'); // ("terminated")
    assert.strictEqual(await why(at('/words')), 'This isn’t a playlist. The server answered: “Your subscription has expired”');
    assert.strictEqual(await why({ type: 'url', url: 'http://127.0.0.1:1/x.m3u' }), 'Couldn’t download it: the server refused to connect');
    assert.strictEqual(await why({ type: 'url', url: p.base.replace('http:', 'https:') + '/ok' }), 'Couldn’t download it: it isn’t a secure address — try http:// instead of https://');
    assert.match(await why(at('/503')), /HTTP 503 \(a problem on the provider’s side\)/);
    assert.strictEqual(await why({ type: 'xtream', server: p.base, username: 'u', password: 'x' }), 'The provider says this account has run out.');
    const state = async () => (await s.req('GET', '/api/catalog/state')).json;
    assert.deepStrictEqual(await state(), { building: false, total: 0 });
    assert.strictEqual((await add({ type: 'url', url: ` ${p.base}/ok\n` })).status, 200, 'pasted with a space');
    // Its channel isn't in the catalogue yet: that's said (Home, and the setup guide), not that there is nothing.
    assert.deepStrictEqual(await state(), { building: true, total: 0 });
    assert.strictEqual((await s.req('GET', '/api/admin')).json.status.catalog.building, true);
    assert.ok(await until(async () => (await state()).total === 1)); assert.strictEqual((await state()).building, false);
    const t = await s.req('PUT', '/api/admin/settings', { tmdbKey: 'abc' }).then(() => s.req('POST', '/api/admin/tmdb/test'));
    assert.deepStrictEqual(t.json, { ok: false, error: 'TMDB can’t be reached: the server refused to connect' });
  } finally { s.stop(); p.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------ after an update, on the devices
const vm = require('vm');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
/** A stand-in for a browser, enough for the files named to load. */
function page(files, { fetch: net, ...over } = {}) {
  const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, getAttribute: () => null, appendChild() {}, append() {}, remove() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
  const on = {};
  const doc = Object.assign(el(), { body: el(), documentElement: el(), createElement: el, cookie: '', readyState: 'complete', activeElement: null, addEventListener() {} });
  const none = { getItem: () => null, setItem() {}, removeItem() {} };
  const w = { console, document: doc, navigator: { userAgent: 'x', onLine: true }, location: { hash: '', search: '', origin: 'https://x', reload() { w.reloads = (w.reloads || 0) + 1; } }, history: {}, screen: {}, localStorage: none, sessionStorage: none,
    setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 5)), clearTimeout, setInterval: () => 0, clearInterval() {}, addEventListener(n, f) { (on[n] = on[n] || []).push(f); }, URL, URLSearchParams, Promise, Map, Set, Blob, ArrayBuffer, AbortController, matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: net, ...over };
  w.window = w; w.on = on;
  vm.createContext(w);
  for (const f of files) vm.runInContext(read(f), w, { filename: f });
  return w;
}

test('an old script or old styles under the new version’s page: found out, and the page opened again once the new ones can be had', async () => {
  const run = async ({ js, css, page: mine = 'new', busy = 0, again }) => {
    let asked = 0;
    const w = page(['web/js/i18n.js', 'web/js/core.js', 'web/js/realtime.js'], {
      APP_V: js, getComputedStyle: () => ({ getPropertyValue: () => ` ${css}` }),
      // (As the service worker answers while the new ones can't be had: with the old ones it kept.)
      fetch: async (u) => { asked++; const v = asked <= busy ? 'old' : 'new'; return { ok: true, text: async () => (u === '/' ? `<script src="/app.js?v=${v}">` : /\.css/.test(u) ? `a{}\n:root{--app-v:${v}}` : `window.APP_V="${v}";`) }; },
    });
    w.document.querySelector = (q) => (/^script/.test(q) ? { getAttribute: () => '/app.js?v=' + mine } : null);
    const kept = {}; w.V.ls = { session: (k, v) => (v === undefined ? kept[k] : (kept[k] = v)) };
    let offered = 0;
    w.V.$$ = () => []; w.V.toast = () => { offered++; };
    w.V.checkApp('new'); w.V.checkApp('new');
    await wait(80);
    const got = [w.reloads || 0, asked];
    // (The page came back with the old ones all the same: offered, not opened over and over.)
    if (again) { w.V._newApp = ''; w.V.checkApp('new'); await wait(80); return [w.reloads, offered]; }
    return got;
  };
  assert.deepStrictEqual(await run({ js: 'new', css: 'new' }), [0, 0], 'all new: nothing to do');
  assert.deepStrictEqual(await run({ js: 'old', css: 'new' }), [1, 3]);
  assert.deepStrictEqual(await run({ js: 'new', css: 'old' }), [1, 3]);
  assert.deepStrictEqual(await run({ js: 'old', css: 'old', busy: 4 }), [1, 9], 'not before they come');
  assert.deepStrictEqual(await run({ js: 'old', css: 'old', again: true }), [2, 1]); // (offered, and once more by itself two minutes later: the pauses are 5 ms here)
  assert.deepStrictEqual(await run({ js: undefined, css: '' }), [0, 0], 'a browser that can’t tell');
  assert.strictEqual((await run({ js: 'old', css: 'old', page: 'old' }))[0], 1, 'an old page: as before');
});

test('the app’s script or styles not to be had as the page opens: waited for, not a spinner for ever', async () => {
  const answers = [503, 0, 200], asked = [];
  function XHR() { this.open = (m, u) => { this.u = u; }; this.setRequestHeader = () => {}; this.send = () => { if (!/^\/app/.test(this.u)) return; asked.push(this.u); this.status = answers.shift(); setImmediate(() => (this.status ? this.onload() : this.onerror())); }; }
  let w = page(['web/early.js'], { XMLHttpRequest: XHR });
  w.on.error.forEach((f) => f({ target: { tagName: 'IMG', src: '/x.png' } }));
  w.on.error.forEach((f) => f({ target: { tagName: 'SCRIPT', src: '/app.js?v=1' } }));
  await wait(80);
  assert.deepStrictEqual([w.reloads, asked.length], [1, 3]);
  // The styles alone: asked for again, the page stays.
  answers.push(200); let put = null;
  w = page(['web/early.js'], { XMLHttpRequest: XHR });
  w.document.querySelector = () => ({ href: '/app.css?v=1', sheet: null, parentNode: { replaceChild(n) { put = n; } } });
  w.on.load.forEach((f) => f());
  await wait(40);
  assert.deepStrictEqual([put && put.href, w.reloads], ['/app.css?v=1', undefined]);
});

test('the server’s script and styles say which version they are; an error in an older script is filed under its own', { timeout: 60000 }, async () => {
  const dir = tmp('ver'), s = await server(path.join(dir, 'data'));
  try {
    await s.req('POST', '/api/login', { password: 'pw-test' });
    const v = (await s.req('GET', '/api/boot')).json.app;
    assert.match(v, /^v[0-9a-f]{9}$/, "a letter first: older browsers read what looks like a number as one");
    const js = (await s.req('GET', '/app.js?v=' + v)).text;
    assert.ok(js.startsWith(`window.APP_V="${v}";`));
    assert.ok((await s.req('GET', '/app.css?v=' + v)).text.endsWith(`\n:root{--app-v:${v}}`));
    assert.ok((await s.req('GET', '/')).text.includes(`/app.js?v=${v}"`));
  } finally { s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
  const sent = [];
  const w = page(['web/js/errors.js'], { APP_V: 'aaa', fetch: async (u, o) => { sent.push(...JSON.parse(o.body).reports); return { status: 200 }; }, innerWidth: 1, innerHeight: 1 });
  w.document.querySelectorAll = () => [{ src: 'https://x/app.js?v=bbb' }];
  delete w.V; vm.runInContext(read('web/js/errors.js'), w);
  w.V.reportError('error', { message: 'x is not a function', stack: 'TypeError: x\n    at f (https://x/app.js?v=bbb:10:5)' });
  await until(() => sent.length, 3000);
  assert.strictEqual(sent[0].v, 'aaa'); assert.match(sent[0].stack, /app\.js\?v=aaa:10:5/);
});

test('an update waiting for a restart: the admin restarts it from the page, where something starts it again', { timeout: 90000 }, async () => {
  const dir = tmp('restart');
  const s = await server(path.join(dir, 'data'), { env: { NO_RESPAWN: '' } }), alone = await server(path.join(dir, 'alone'));
  try {
    for (const x of [s, alone]) {
      assert.strictEqual((await x.req('POST', '/api/login', { password: 'pw-test' })).status, 200);
      assert.strictEqual((await x.req('POST', '/api/profiles', { name: 'Alex', pin: '4821' })).status, 200);
    }
    const go = (x, pin) => x.req('POST', '/api/admin/update/restart', {}, pin ? { 'X-Admin-Pin': pin } : {});
    assert.strictEqual((await alone.req('GET', '/api/admin/update')).json.canRestart, false);
    assert.strictEqual((await go(alone, '4821')).status, 409, 'nothing would start it again');
    const was = (await s.req('GET', '/api/admin/update')).json;
    assert.strictEqual(was.canRestart, true);
    assert.strictEqual((await go(s)).status, 403);
    assert.strictEqual((await go(s, '1111')).status, 403);
    assert.strictEqual((await go(s, '4821')).status, 200);
    let now = null;
    assert.ok(await until(async () => { const r = await s.req('GET', '/api/admin/update').catch(() => null); now = r && r.status === 200 && r.json; return now && now.started > was.started; }, 60000), s.out.slice(-500));
  } finally { alone.stop(); s.app.kill('SIGTERM'); await until(() => s.gone(), 5000); s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an update from a .zip: put in place whole, also when it was cut off half-way, and running after a restart', { timeout: 120000 }, async () => {
  const dir = tmp('zip'), app = path.join(dir, 'app');
  for (const f of ['server.js', 'package.json', 'lib', 'web', 'public', 'relay', 'extension']) fs.cpSync(path.join(root, f), path.join(app, f), { recursive: true });
  const at = (f) => path.join(app, f), pkg = (v) => JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), version: v });
  // Cut off: the program file already moved, the other two not. (Its new lib file is needed by its new server.js.)
  fs.writeFileSync(at('lib/util.js.new'), fs.readFileSync(at('lib/util.js'), 'utf8') + '\nmodule.exports.NEW = 1;\n');
  fs.writeFileSync(at('package.json.new'), pkg('9.0.1'));
  fs.writeFileSync(at('.update'), JSON.stringify(['server.js', 'lib/util.js', 'package.json']));
  const s = await server(path.join(dir, 'data'), { env: { NO_RESPAWN: '' }, script: at('server.js') });
  try {
    assert.match(s.out, /cut off half-way has been finished/);
    assert.ok(!fs.existsSync(at('.update')) && !fs.existsSync(at('lib/util.js.new')) && /NEW = 1/.test(fs.readFileSync(at('lib/util.js'), 'utf8')));
    await s.req('POST', '/api/login', { password: 'pw-test' });
    assert.strictEqual((await s.req('POST', '/api/profiles', { name: 'Alex', pin: '4821' })).status, 200);
    const pin = { 'X-Admin-Pin': '4821' }, info = async () => { const r = await s.req('GET', '/api/admin/update').catch(() => null); return r && r.json; };
    assert.strictEqual((await info()).version, '9.0.1');
    // The next one, as a .zip of the project's folder.
    const { zip } = require('../lib/zip');
    const file = (n, data) => ({ name: 'superstation-iptv/' + n, data: Buffer.from(data) });
    const up = await s.raw('POST', '/api/admin/update', zip([file('server.js', fs.readFileSync(at('server.js'))), file('package.json', pkg('9.0.2')), file('web/login.html', '<p>new</p>')]), pin);
    const j = await up.json(); assert.deepStrictEqual([up.status, j.files, j.version], [200, 3, '9.0.2'], JSON.stringify(j));
    assert.deepStrictEqual(fs.readdirSync(app).filter((f) => /\.new$|^\.update/.test(f)), []);
    let u = await info(); assert.deepStrictEqual([u.version, u.onDisk, u.needsRestart], ['9.0.1', '9.0.2', true]);
    assert.strictEqual((await s.req('POST', '/api/admin/update/restart', {}, pin)).status, 200);
    assert.ok(await until(async () => { u = await info(); return u && u.version === '9.0.2'; }, 60000), s.out.slice(-600));
    assert.strictEqual(u.needsRestart, false);
  } finally { s.app.kill('SIGTERM'); await until(() => s.gone(), 5000); s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('in a container with a memory limit the server keeps to its share of that, not of the whole computer', { timeout: 60000 }, async () => {
  const dir = tmp('mem'), big = path.join(dir, 'big.js');
  fs.writeFileSync(big, 'process.constrainedMemory = () => 10 * 2 ** 30; require("os").totalmem = () => 64 * 2 ** 30;');
  const s = await server(path.join(dir, 'data'), { env: { NO_RESPAWN: '', NODE_OPTIONS: '' }, args: ['-r', big] });
  try {
    const gb = +/memory limit ([\d.]+) GB/.exec(s.out)[1]; // (12 GB before)
    assert.ok(gb >= 5.9 && gb < 6.5, gb + ' GB');
  } finally { s.app.kill('SIGTERM'); await until(() => s.gone(), 5000); s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a new install opened by its computer’s name answers; by a domain name it says what to do, on a page', { timeout: 60000 }, async () => {
  const dir = tmp('host'), s = await server(path.join(dir, 'data'), { env: { SITE_PASSWORD: '' } });
  // (fetch sets the Host itself.)
  const get = (host, accept) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: s.port, path: '/', headers: { Host: host, Accept: accept } }, (r) => { let t = ''; r.on('data', (d) => { t += d; }).on('end', () => ok([r.statusCode, r.headers['content-type'], t])); }).on('error', no));
  try {
    const a = await get('nas:8080', 'text/html');
    assert.strictEqual(a[0], 200); assert.match(a[2], /Set up/);
    const b = await get('tv.example.com', 'text/html,*/*');
    assert.strictEqual(b[0], 403); assert.match(b[1], /text\/html/); assert.match(b[2], /doesn’t answer to “tv\.example\.com”.*ALLOWED_HOSTS/);
    assert.doesNotMatch((await get('<b>x</b>.com', 'text/html'))[2], /<b>/);
    const c = await get('tv.example.com', '*/*');
    assert.match(JSON.parse(c[2]).error, /ALLOWED_HOSTS/);
    assert.doesNotMatch(s.out, /from a phone/, 'on 127.0.0.1 only: nothing else reaches it');
  } finally { s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('big text: what stuck out of its place, or was cut off, has room', () => {
  const css = (f) => read('web/css/' + f).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css('p28.css'), /\.view-home \.hero \{ min-height: 0; height: auto; (?![^}]*max-height)/, 'the banner is as high as its words');
  assert.match(css('p28.css'), /\.view-home \.hero-acts \{ flex-wrap: wrap; \}/);
  assert.match(css('pages.css'), /\.prof-row > \.grow \{ flex-basis: 12rem; \}/, 'Change PIN goes under the picture');
  assert.match(css('base.css'), /\.grid2 \{[^}]*minmax\(14rem, 1fr\)\); grid-template-columns: repeat\(auto-fit, minmax\(min\(14rem, 100%\), 1fr\)\)/, 'after the plain one, for browsers without min()');
});

test('“Send to someone” opens at once, and lists the people once they are known', async () => {
  let answer; const social = new Promise((ok) => { answer = ok; });
  const w = page(['web/js/i18n.js', 'web/js/core.js'], { fetch: async () => {} });
  const V = w.V, S = V.S; let dlg = null, closed = 0;
  const parts = { '.faces': { innerHTML: '', addEventListener() {}, q: {} }, '[data-msg]': { value: '' } }, first = { focus() { this.at = 1; } };
  parts['.faces'].q['.face:not([disabled])'] = first;
  V.areaOff = () => false; V.icon = V.avatar = () => ''; V.toast = () => {}; S.profile = { id: 'me' };
  V.dialog = (o) => { dlg = o; o.onOpen({ q: parts }, () => { closed++; }); return Promise.resolve(); };
  V.$ = (q, d) => d.q[q] || null; V.api = (p) => (p === '/api/social?for=a' ? social : Promise.reject(new Error(p)));
  // (3.2.0: in social.js, one press on a picture sends it.)
  const src = read('web/js/social.js'), at = src.indexOf('V.peopleFor = function'); vm.runInContext(src.slice(at, src.indexOf('/** A search dialog', at)), w);
  V.shareDialog({ k: 'a', n: 'A Film', t: 'movie' });
  assert.ok(dlg && /spinner/.test(dlg.body), 'there before the answer');
  answer({ profiles: [{ id: 'me', name: 'Me' }, { id: 'sam', name: 'Sam' }, { id: 'kim', name: 'Kim', can: false }] }); await wait(10);
  assert.match(parts['.faces'].innerHTML, /data-p="sam"[^]*data-p="kim"[^>]* disabled[^]*data-p="all"/); assert.doesNotMatch(parts['.faces'].innerHTML, /data-p="me"/);
  assert.deepStrictEqual([first.at, closed], [1, 0]);
});
