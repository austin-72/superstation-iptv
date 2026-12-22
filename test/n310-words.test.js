'use strict';
// 3.0.10: the words people read, in English and in French, and the documents beside the code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const vm = require('vm');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const js = (f) => read('web', 'js', f);
const slice = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const FR = JSON.parse(read('web', 'lang', 'fr.json')).text;
const plain = (s) => String(s).replace(/[\u00a0\u202f]/g, ' ');
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
const until = async (fn, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); } return null; };
const ask = (port, p, headers = {}) => new Promise((ok) => { http.get({ host: '127.0.0.1', port, path: p, headers }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, text: t })); }).on('error', () => ok(null)); });

/** The app's own words, numbers and dates (i18n.js, core.js), in English or French. */
function app(lang) {
  const window = { V: { LANGS: lang === 'fr' ? { fr: FR } : {} } };
  vm.runInNewContext(js('i18n.js'), { window, document: { documentElement: { getAttribute: () => lang }, cookie: '' }, location: {}, console, Number, String, RegExp, Math, Date });
  const V = window.V;
  vm.runInNewContext(slice(js('core.js'), 'V.plural = ', 'V.initials = '), { V, Date, Intl, Math, String });
  if (!V.locale) V.locale = 'en-US';
  return V;
}

test('what the server says when something goes wrong is said in French too', () => {
  const V = app('fr');
  for (const m of [
    'The media server didn’t answer (timed out)', 'The media server refused the login or key.', 'That doesn’t look like a Plex server.', 'That doesn’t look like a Jellyfin/Emby server.',
    'The media server answered HTTP 500', 'The account works, but the library is empty (or this account can’t see it).', 'The portal didn’t answer.',
    'The guide stopped part way (12 programmes, the last one had 40000): kept the last one', 'Not a valid XMLTV file (no <tv> element found)', 'example.org answered with an error (HTTP 503). It may be busy or have moved things; try again later.',
    'users is a folder in the data folder — nothing was changed.', 'That isn’t a zip file.', 'The zip file is damaged.', 'Too many wrong codes. Wait a few minutes.', 'This is locked. Enter the parental PIN to watch it.',
    'This video’s format (VVC) is one the server’s ffmpeg can’t convert (ffmpeg 6.1). A newer ffmpeg may.', 'This video’s format (VVC) is one the server’s ffmpeg can’t convert. A newer ffmpeg may.',
    'The proxy didn’t answer', 'The proxy rejected the username or password', 'The proxy refused (HTTP 403)', 'MDBList refused (HTTP 400)', 'Paste a TMDB list, collection or keyword link, or an MDBList list’s.',
    'Recording is turned off (Admin → DVR).', 'Making subtitles is turned off on this server.', 'It has no sound to make subtitles from.', 'No titles were found in that file.', 'That season pack has no file for episode 4 (10 files, none of them it).',
  ]) assert.notStrictEqual(V.tm(m), m, m);
  // (A reason inside another one is said in French as well.)
  assert.strictEqual(plain(V.tm('The media server didn’t answer (that address couldn’t be found)')), 'Le serveur multimédia n’a pas répondu (cette adresse est introuvable)');
  // ("série" beside "films", and a day as 2026-12-01.)
  assert.strictEqual(plain(V.tm('The series came back empty: the saved copy of them is kept for a few hours.')), 'Liste vide reçue (séries) : la copie enregistrée est conservée quelques heures.');
  assert.strictEqual(plain(V.tm('The provider says this account ran out on 2026-12-05.')), 'Le fournisseur indique que ce compte a expiré le 5 décembre 2026.');
});

test('French: no line breaks before a colon, a question mark, a percent sign or a closing quote', () => {
  const bad = [];
  for (const [k, v] of Object.entries(FR)) for (const s of [].concat(v)) if (/ [:;!?»%](?!\w)|« /.test(s.replace(/<[^>]*>/g, ''))) bad.push(k);
  assert.deepStrictEqual(bad, []);
});

test('the sign-in page says in French how long to wait after too many wrong passwords', async () => {
  const el = {}, get = (id) => el[id] || (el[id] = { value: 'x', textContent: '', select() {}, focus() {}, setAttribute() {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, style: {} });
  const document = { getElementById: get, documentElement: { lang: 'fr' }, addEventListener() {}, querySelector: () => null, body: get('body') };
  const window = { V: { LANGS: { fr: FR } }, Promise, addEventListener() {} };
  const said = /`(Too many wrong tries[^`]*)`/.exec(read('lib', 'accounts.js'))[1].replace(/\$\{.*\}/, '5');
  const fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: said }) });
  window.fetch = fetch;
  vm.runInNewContext(read('web', 'login.js'), { window, document, fetch, location: { search: '', hash: '', replace() {} }, navigator: {}, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, TypeError, Error, JSON, Object, console, localStorage: { getItem: () => null, setItem() {} } });
  get('f').onsubmit({ preventDefault() {} });
  await until(() => get('err').textContent, 2000);
  assert.strictEqual(plain(get('err').textContent), 'Trop d’essais erronés. Attendez 5 min, puis réessayez.');
});

test('the player’s settings: a name too long for one line has a second, on every screen', () => {
  // (Measured in a browser at 1280 wide: five names were cut in French, "Brightness & colour" in English.)
  const css = JSON.parse(read('web', 'order.json')).css.map((f) => read('web', 'css', f)).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/^\.vp-menu\.big \.mi \.mtx \.ml \{([^}]*)\}/gm)].map((m) => m[1]);
  assert.match(rules[rules.length - 1], /white-space: normal[^}]*line-clamp: 2/);
});

test('why changes can’t be saved is said in words, not as EACCES', () => {
  const V = app('en');
  vm.runInNewContext(slice(js('admin.js'), 'V.saveWhy = ', '\n};') + '\n};', { V });
  assert.deepStrictEqual(['ENOSPC', 'EACCES', 'EROFS', 'EBUSY', 'EIO'].map(V.saveWhy), ['the disk is full', 'the server may not write there (EACCES)', 'the disk is read-only', 'another program is using the file', 'EIO']);
});

test('several titles from the wishlist arriving at once are said in French, as one is; so is what holds a connection', () => {
  const V = app('fr');
  vm.runInNewContext(slice(js('realtime.js'), 'V.noteText = ', '\n};') + '\n};', { V, String });
  assert.strictEqual(V.noteText({ kind: 'wish', title: '3 titles from your wishlist are here', body: 'A, B, C' }).title, '3 titres de votre liste de souhaits sont arrivés');
  assert.strictEqual(V.noteText({ kind: 'wish', title: 'Harbor Lights is here', body: '' }).title, 'Harbor Lights est disponible');
  for (const d of ['Recording', 'HDHomeRun tuner', 'Making subtitles', 'Checking subtitles']) assert.notStrictEqual(V.tm(d), d);
});

test('numbers and dates are written the app’s way, not the browser’s', () => {
  // (Without a language given, a French app in an English browser wrote 1,234 — in French, one and a quarter.)
  for (const f of fs.readdirSync(path.join(root, 'web', 'js'))) assert.doesNotMatch(js(f), /\.toLocale(?:|Date|Time)String\(\)/, f);
  const V = app('fr'), en = app('en');
  assert.strictEqual(en.fmtLen(7200), '2 h');
  assert.strictEqual(en.fmtLen(5400), '1 h 30 min');
  const line = (W) => { W.esc = String; vm.runInNewContext(slice(js('admin.js'), 'V.listUniqLine = ', '/** What went wrong'), { V: W, Number }); return plain(W.listUniqLine({ live: [1, 0], show: [1234, 5], movie: [2, 1] }).replace(/<[^>]*>/g, '')); };
  assert.strictEqual(line(V), '1 chaîne en direct (0 seulement ici) · 1 234 séries (5 seulement ici) · 2 films (1 seulement ici)');
  assert.match(line(en), /^1 live channel \(0 only here\) · 1,234 series \(5 only here\) · 2 films/);
  const money = (W) => vm.runInNewContext('(function () {' + slice(js('titlemore.js'), 'var money = ', 'var personHref') + 'return money; })()', { V: W, Number, Math });
  assert.deepStrictEqual([1.5e6, 25e6, 2.34e9, 1e6, 300000].map(money(V)).map(plain), ['1,5 million $', '25 millions $', '2,3 milliards $', '1 million $', '300 mille $']);
  assert.deepStrictEqual([1.5e6, 25e6, 2.34e9, 1e6, 300000].map(money(en)), ['$1.5 million', '$25 million', '$2.3 billion', '$1 million', '$300 thousand']);
});

test('French: one connection is “autorisée”, two are “autorisées”', () => {
  // (The words after a count agreed with many, always: "1 connexion autorisées", "1 film terminés", "1 épisode ajoutés aux Téléchargements".)
  const V = app('fr'), en = app('en');
  const src = fs.readdirSync(path.join(root, 'web', 'js')).map(js).join('\n');
  const said = (W, key, n, one) => {
    const at = src.indexOf(`'${key}', '${key}', {`);
    assert.ok(at > 0 && /V\.tn\([^']*$/.test(src.slice(at - 80, at)), key);
    return plain(W.tn(n, key, key, { count: W.plural(n, one) }));
  };
  assert.deepStrictEqual([1, 2].map((n) => said(V, '· {count} allowed', n, 'connection')), ['· 1 connexion autorisée', '· 2 connexions autorisées']);
  assert.deepStrictEqual([1, 2].map((n) => said(V, '· {count} finished', n, 'film')), ['· 1 film terminé', '· 2 films terminés']);
  assert.deepStrictEqual([1, 2].map((n) => said(V, '{count} added to Downloads', n, 'episode')), ['1 épisode ajouté aux Téléchargements', '2 épisodes ajoutés aux Téléchargements']);
  assert.deepStrictEqual([1, 2].map((n) => said(en, '{count} selected', n, 'channel')), ['1 channel selected', '2 channels selected']);
});

test('“Back in a moment” is said in the visitor’s language, and why the server can’t start', { timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n310-words-'));
  const port = await freePort(), file = path.join(dir, 'data');
  fs.writeFileSync(file, ''); // (a file where the data folder should be)
  const p = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: file, NO_RESPAWN: '', IPTV_CHILD: '' }, stdio: 'ignore' });
  try {
    const fr = await until(() => ask(port, '/', { Accept: 'text/html', 'Accept-Language': 'fr-FR,fr;q=0.9' }));
    assert.strictEqual(fr.status, 503);
    assert.match(fr.text, /<html lang="fr">[\s\S]*<h1>De retour dans un instant<\/h1><p>Le serveur redémarre\./);
    assert.doesNotMatch(fr.text, /Still starting|can’t start/);
    vm.runInNewContext('(function () {' + /<script>([\s\S]*)<\/script>/.exec(fr.text)[1] + '})', {}); // (its script can still be read)
    const en = await ask(port, '/', { Accept: 'text/html', 'Accept-Language': 'en' });
    assert.match(en.text, /<html lang="en">[\s\S]*<h1>Back in a moment<\/h1><p>The server is restarting\./);
    const why = await until(async () => { const r = await ask(port, '/__front', { 'Accept-Language': 'fr' }); const j = r && JSON.parse(r.text); return j && j.problem; });
    assert.strictEqual(why, 'Son dossier de données n’est pas un dossier.');
  } finally { p.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('someone taken off the server, or at a name it doesn’t answer to, is told in their language', { timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n310-words-'));
  fs.writeFileSync(path.join(dir, 'bans.json'), JSON.stringify({ list: [{ id: 'b1', ip: '192.0.2.7', at: Date.now(), until: Date.now() + 30 * 60e3, reason: '' }] }));
  const port = await freePort();
  const p = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', TRUST_PROXY: '1', SITE_PASSWORD: '' }, stdio: 'ignore' });
  try {
    const h = { Accept: 'text/html', 'Accept-Language': 'fr' };
    const name = await until(() => ask(port, '/', { ...h, Host: 'tv.example.com' }));
    assert.strictEqual(name.status, 403);
    assert.match(plain(name.text), /<html lang="fr">[\s\S]*Ce serveur ne répond pas à « tv\.example\.com »\./);
    const out = await ask(port, '/', { ...h, Host: 'nas', 'X-Forwarded-For': '192.0.2.7' });
    assert.match(out.text, /<html lang="fr">[\s\S]*<h1>Vous avez été exclu<\/h1>[\s\S]*vous pourrez revenir <b>dans (?:29|30) minutes<\/b>/);
    const en = await ask(port, '/', { Accept: 'text/html', Host: 'nas', 'X-Forwarded-For': '192.0.2.7' });
    assert.match(en.text, /<h1>You’ve been removed<\/h1><p>The admin has taken you off this server — you can come back <b>in (?:29|30) minutes<\/b>\.<\/p>/);
  } finally { p.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the documents name what’s there: every file of the code, everything kept in the data folder, the page updates are on', () => {
  const arch = read('ARCHITECTURE.md'), readme = read('README.md');
  const last = fs.readdirSync(path.join(root, 'lib')).map((f) => +(/^routes-p(\d+)\.js$/.exec(f) || [])[1] || 0).reduce((a, b) => Math.max(a, b));
  assert.ok(arch.includes(`\`routes-p${last}.js\``), 'the last routes file');
  for (const d of ['lib', 'web/js']) for (const f of fs.readdirSync(path.join(root, d))) if (f.endsWith('.js') && !/^routes-p\d+\.js$/.test(f)) assert.ok(arch.includes('`' + f + '`') || arch.includes('`lib/' + f + '`'), `${d}/${f} isn’t in ARCHITECTURE.md`);
  const data = slice(readme, '## Data', '## Limits');
  for (const f of ['server.js', ...fs.readdirSync(path.join(root, 'lib')).map((x) => 'lib/' + x)].filter((x) => x.endsWith('.js'))) {
    for (const m of read(f).matchAll(/path\.join\((?:D|dataDir|d\.dir|cfg\.dataDir), '([\w.-]+)'(\)|,)/g)) {
      if (/^(restoring|meta\.json)$/.test(m[1])) continue; // (only while a backup is put back; what meta/ was before 2.9)
      assert.ok(data.includes('`' + m[1] + '`') || data.includes('`' + m[1] + '/`'), `${m[1]} (${f}) isn’t in the README's Data section`);
    }
  }
  assert.ok(readme.includes('Admin → Backups & updates') && !/Other apps & backup/.test(readme));
});
