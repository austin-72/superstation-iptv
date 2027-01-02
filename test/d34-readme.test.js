'use strict';
// 3.4.0, what's written about the app against what it does: README.md, ARCHITECTURE.md and the words in Admin.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.env.SUPER_ROOT || path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const t = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));

test('Admin → Categories says "Off" beside Smarter categories until they’re switched on', () => {
  const V = { t, tc: (c, s) => s, on() {}, ls: { get: () => null }, adminTabs: {}, $: () => null, $$: () => [], emit() {} }, S = { admin: { settings: {}, status: {} } };
  vm.runInNewContext(read('web/js/adminnav.js'), { V, S, document: { addEventListener() {} }, window: { addEventListener() {} }, location: {}, setTimeout, clearTimeout });
  const h = { tagName: 'H2', getAttribute: () => null, firstChild: { nodeType: 3, nodeValue: 'Smarter categories' }, textContent: 'Smarter categories' };
  const sec = { getAttribute: () => null, firstElementChild: h };
  assert.strictEqual(V.adminNow(sec), 'Off', 'a new install has no such setting yet');
  S.admin.settings.smart = { on: true };
  assert.strictEqual(V.adminNow(sec), 'On');
});

test('"Simple: just watching" in the setup guide turns off all that the same button in Admin does', async () => {
  const V = { t, tc: (c, s) => s, route() {}, applyAreas() {}, AREAS: { messages: [], trailers: [], people: [], logos: [], reviews: [], adbreaks: [] } };
  let sent = null;
  V.adminSave = (p) => { sent = p; return Promise.resolve(); };
  vm.runInNewContext(read('web/js/setupguide.js').replace('var RENDER = {', 'var RENDER = V.RENDER = {'), { V, S: {}, Intl, document: {}, location: {} });
  const body = {};
  V.RENDER.extras(body, { settings: {} }, () => {});
  body.onclick({ target: { closest: () => ({ dataset: { areas: 'simple' } }) } });
  assert.deepStrictEqual(Object.keys(sent.off).sort(), Object.keys(V.AREAS).sort());
  assert.ok(sent.allowDownloads === false && sent.allowParties === false);
});

test('README names the start-up options there are, and Admin pages by their names', () => {
  const md = read('README.md');
  const asked = new Set(['server.js', 'docker-entrypoint.sh', ...fs.readdirSync(path.join(ROOT, 'lib')).filter((f) => f.endsWith('.js')).map((f) => 'lib/' + f)].map(read).join('\n').match(/\bprocess\.env\.[A-Z_]+|\$\{?P[UG]ID/g).map((x) => x.replace(/^.*[.${]/, '')));
  const table = md.slice(md.indexOf('| Environment variable |'), md.indexOf('### Branding'));
  const named = table.split('\n').filter((l) => /^\| `/.test(l)).flatMap((l) => l.split('|')[1].match(/[A-Z_]+/g));
  assert.ok(named.length > 15);
  for (const k of named) assert.ok(asked.has(k), `${k} is in README and nothing reads it`);
  const tabs = ['Channels', 'DVR', ...[...read('web/js/admin.js').match(/var names = \{.*\};/)[0].matchAll(/V\.t\('([^']+)'\)/g)].map((m) => m[1]), ...fs.readdirSync(path.join(ROOT, 'web/js')).flatMap((f) => [...read('web/js/' + f).matchAll(/\[+'[\w-]+', V\.t\('([^']+)'\), '[\w-]+'\]/g)].map((m) => m[1]))];
  for (const f of ['README.md', 'docker-compose.yml', 'Dockerfile', 'relay/relay.js', 'relay/docker-compose.yml']) {
    for (const m of read(f).replace(/\*/g, '').matchAll(/Admin → ([^\n]{0,40})/g)) assert.ok(tabs.some((x) => m[1].startsWith(x)), `${f}: Admin has no “${m[1]}”`);
  }
});

test('ARCHITECTURE.md names every file of the server and the app, and none that isn’t there', () => {
  const md = read('ARCHITECTURE.md');
  const files = ['lib', 'web/js', 'relay', 'web', 'tools'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.(js|html|css)$/.test(f)));
  for (const f of files) if (!/^routes-p\d+\.js$/.test(f)) assert.ok(new RegExp('(^|[^\\w.-])' + f.replace(/\./g, '\\.')).test(md), `${f} isn’t in ARCHITECTURE.md`);
  const all = new Set(files.concat(fs.readdirSync(path.join(ROOT, 'web/css')), fs.readdirSync(path.join(ROOT, 'lib/shared')), fs.readdirSync(ROOT)));
  for (const m of md.matchAll(/`(?:lib\/|web\/js\/|web\/css\/|css\/|web\/|relay\/|shared\/)?([a-z][\w-]*\.(?:js|css|html))`/g)) assert.ok(all.has(m[1]), `ARCHITECTURE.md names ${m[1]}, which isn’t there`);
});
