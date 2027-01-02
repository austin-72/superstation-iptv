'use strict';
// 3.4.0, what the person who looks after the server uses: error reports that are one trouble kept as one, and what looks
// over said so; statistics that add up; a backup put back on another computer; Admin's older pages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const ROOT = process.env.SUPER_ROOT || path.join(__dirname, '..');
const js = (f) => fs.readFileSync(path.join(ROOT, 'web', 'js', f), 'utf8');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `d34-stat-${n}-`));
const DAY = 86400e3;
const { ErrorReports } = require(path.join(ROOT, 'lib', 'errors'));
const plain = (x) => JSON.parse(JSON.stringify(x));

/** web/js files in a small pretend of the app: { V, S }. */
function web(files, more = {}) {
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  const V = { t: fill, tc: (c, s, v) => fill(s, v), tm: (s) => s, tn: (n, one, many, v) => fill(n === 1 ? one : many, { n, ...v }), icon: () => '', esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), num: (n) => String(n), on() {}, ls: { get: (k, d) => d, set() {} },
    plural: (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`, fmtAgo: () => 'a while ago', locale: 'en-GB', adminTabs: {}, route() {}, routes: {}, sizeUnits: () => ['B', 'KB', 'MB', 'GB', 'TB'], $: () => null, $$: () => [], ...more.V };
  const S = { profile: { id: 'p1', admin: true }, admin: {}, settings: {}, ...more.S };
  const win = { addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({ V, S, window: win, document: { addEventListener() {}, documentElement: {}, body: {} }, location: { hash: '' }, setTimeout, clearTimeout, console, Date, Math, JSON, Object, Array, String, Number, ...more.g });
  for (const f of files) vm.runInContext(js(f), ctx, { filename: f });
  return { V, S };
}

const BUSY = (s, why) => `The server was busy and didn’t answer for ${s} s${why ? ` — while ${why}` : ''}`;

test('the server being busy for a moment is one report, whatever else was going on: with what it was, how often', () => {
  const r = new ErrorReports({ dataDir: tmp('held'), version: '3.4.0' });
  const a = r.addServer({ message: BUSY(4.2, 'refreshing Main, putting the catalogue together (sorting)') });
  const b = r.addServer({ message: BUSY('12.0', 'the computer or its disk held it up (the server itself was hardly working), 2 conversions playing') });
  const c = r.addServer({ message: BUSY(3) });
  assert.ok(a.id === b.id && b.id === c.id, 'one report');
  assert.strictEqual(r.list().length, 1);
  const x = r.list()[0];
  assert.deepStrictEqual([x.cause, x.count, x.busy.n, x.busy.long, x.busy.why], ['held', 3, 3, 12, { lists: 1, catalogue: 1, outside: 1, converting: 1, none: 1 }]);
  assert.deepStrictEqual(x.devices, {}, 'no device’s');
  assert.strictEqual(Object.values(x.busy.days).reduce((n, v) => n + v, 0), 3);
  assert.match(r.text([r.get(a.id)]), /Busy: 3×, the longest 12 s/);
  assert.notStrictEqual(r.addServer(new Error('something else')).id, a.id);
  // Nobody is needed for it: it isn't among the new problems Overview speaks of.
  assert.deepStrictEqual([r.summary('p1').open, r.summary('p1').fresh], [2, 1]);
  // Put away: back with the next version, as it's said, not with the next moment.
  r.setStatus(a.id, 'fixed');
  r.addServer({ message: BUSY(5, 'making a backup') });
  assert.strictEqual(r.get(a.id).status, 'fixed');
  r.version = '3.4.1';
  r.addServer({ message: BUSY(5, 'making a backup') });
  assert.strictEqual(r.get(a.id).status, 'open');
});

test('those kept one for each wording by earlier versions are put together at the first start', () => {
  const dir = tmp('old'), t0 = Date.now() - 20 * DAY;
  const old = (i, why, over = {}) => ({ id: 'old' + i, kind: 'server', title: BUSY(3 + i, why), where: '', first: t0 + i * DAY, last: t0 + (i + 3) * DAY, count: i + 1, devices: { 'unknown device': i + 1 }, versions: ['v' + i], items: {}, status: 'open', samples: [{ at: t0 + (i + 3) * DAY, server: '3.2.0', message: BUSY(3 + i, why) }], ...over });
  fs.writeFileSync(path.join(dir, 'error-reports.json'), JSON.stringify({ on: true, issues: [old(0, 'refreshing Main'), old(1, 'refreshing Main, making a backup'), old(2, 'making a backup', { status: 'fixed', fixedV: 'x' }), { ...old(3), id: 'other', title: 'EACCES: permission denied' }] }));
  const r = new ErrorReports({ dataDir: dir, version: '3.4.0' });
  assert.strictEqual(r.list().length, 2);
  const x = r.list().find((y) => y.cause === 'held');
  assert.deepStrictEqual([x.status, x.count, x.busy.long, x.busy.why, x.first, x.last, x.devices], ['open', 6, 5, { lists: 3, backup: 5 }, t0, t0 + 5 * DAY, {}]);
  assert.strictEqual(r.get(x.id).samples.length, 3);
  assert.strictEqual(r.addServer({ message: BUSY(4, 'refreshing Main') }).id, x.id, 'the next one goes on it');
  const again = new ErrorReports({ dataDir: dir, version: '3.4.0' }); // (not saved yet: read and put together once more)
  assert.strictEqual(again.list().find((y) => y.cause === 'held').count, 6);
});

test('a report that hasn’t come back for much longer than it used to take looks over, and says since when; never what somebody said', () => {
  const r = new ErrorReports({ dataDir: tmp('over'), version: '3.4.0' }), now = Date.now();
  const mk = (message, first, last, count, server, kind = 'error') => { const x = r.add({ kind, v: 'v1', message, extra: { note: 'hm' } }, { device: 'TV' }); Object.assign(x, { first: now - first * DAY, last: now - last * DAY, count }); x.samples[0].server = server; return x; };
  const daily = mk('one a day', 20, 9, 12, '3.2.0'), rare = mk('one a week', 40, 9, 5, '3.3.0'), once = mk('just once', 5, 5, 1, '3.3.0'), said = mk('It stops', 30, 30, 1, '3.0.0', 'user'), today = mk('this morning', 20, 0.1, 40, '3.4.0');
  assert.strictEqual(r.over(daily), null, 'the server has only just started: nothing can have come back');
  r.store.data.ran = [['3.3.0', now - 30 * DAY], ['3.4.0', now - 2 * DAY]];
  assert.deepStrictEqual(r.over(daily), { days: 9, v: '3.2.0', upd: true });
  assert.deepStrictEqual([r.over(rare), r.over(once), r.over(said), r.over(today)], [null, null, null, null]);
  assert.deepStrictEqual(r.list().filter((x) => x.over).map((x) => x.title), ['one a day']);
  assert.match(r.text(), /last [\d-]+ [\d:]+ UTC \(on version 3\.2\.0\) · looks over: not for 9 days/);
  r.setStatus(daily.id, 'fixed');
  assert.strictEqual(r.over(daily), null);
});

test('the reports’ page: what looks over comes last and isn’t new; the server being busy says what was going on', () => {
  const { V } = web(['adminerrors.js']);
  const I = (o) => ({ status: 'open', count: 1, last: 5, devices: {}, items: {}, ...o });
  const g = plain(V.errorGroups([I({ cause: 'app', last: 9, over: { days: 9 } }), I({ cause: 'server', last: 3, kind: 'server', devices: { 'unknown device': 2 } }), I({ cause: 'slow', last: 8, over: { days: 8 } }), I({ cause: 'slow', last: 2 })], 8));
  assert.deepStrictEqual(g.map((x) => [x.cause, x.fresh, x.over, x.list.length]), [['slow', 0, 1, 2], ['server', 0, 0, 1], ['app', 1, 0, 1]].sort((a, b) => 0 || (a[0] === 'app' ? -1 : 0)));
  assert.deepStrictEqual(g.find((x) => x.cause === 'server').devices, {});
  const say = V.heldSay({ n: 10, long: 10.6, why: { outside: 7, lists: 2, backup: 1, none: 1 }, days: {} }, Date.now());
  assert.match(say, /10 times since .*11 seconds at the longest.*asleep \(7\), fetching a list \(2\).*virus scan/);
  assert.match(V.heldSay({ n: 10, long: 4, why: { outside: 1, lists: 9 }, days: {} }, Date.now()), /less often/);
});

// ---------------------------------------------------------------- statistics
const { Stats } = require(path.join(ROOT, 'lib', 'stats'));
const statsPage = (A = {}) => web(['adminstats.js'], { S: { admin: { settings: {}, status: {}, ...A } } }).V;

test('every way a stream can come is in the page’s table and in one of its three groups: what’s added up is all there is', () => {
  const src = js('adminstats.js'), { ROUTES } = require(path.join(ROOT, 'lib', 'stats'));
  const groups = [...src.matchAll(/routes: \[([^\]]*)\]/g)].flatMap((m) => m[1].match(/\w+/g));
  assert.deepStrictEqual(groups.slice().sort(), ROUTES.slice().sort(), 'the groups');
  const rows = [...src.slice(src.indexOf('var ROUTES'), src.indexOf('var REASONS')).matchAll(/^ {4}\['(\w+)'/gm)].map((m) => m[1]);
  assert.deepStrictEqual(rows.sort(), ROUTES.slice().sort(), 'the table');
});

test('how long starts take: by device, by provider with those given up on, what’s usual, and against the days before', () => {
  const s = new Stats(tmp('stats')), real = Date.now;
  try {
    const t0 = real();
    Date.now = () => t0 - 10 * DAY;
    for (let i = 0; i < 12; i++) s.play({ route: 'direct', provider: 'a.example', host: 'x.example.org', profile: 'p1', startMs: 9000, device: 'TV', list: 'l1' });
    Date.now = () => t0;
    for (const ms of [1500, 2500, 2600, 3500, 40000]) { const id = s.play({ route: 'convert', provider: 'a.example', host: '192.168.1.2', profile: 'gone1', startMs: ms, device: 'PlayStation 4', list: 'l1', type: 'movie' }); s.watch(id, 60, 'gone1'); }
    s.play({ route: 'direct', provider: 'a.example', host: '192.168.1.2', profile: 'gone2', startMs: 2000, device: 'Phone', list: 'l2', type: 'live' });
    s.left('a.example', 9000);
    const r = s.summary(7, { p1: 'Ann' }, (h, ids) => ids.map((x) => x.toUpperCase()));
    const dev = Object.fromEntries(r.devices.map((d) => [d.name, [d.starts, d.startMs, d.slow || 0, d.conv || 0, d.secs]]));
    assert.deepStrictEqual(dev, { 'PlayStation 4': [5, 50100, 1, 5, 300], Phone: [1, 2000, 0, 0, 0] });
    assert.deepStrictEqual([r.hosts[0].name, r.hosts[0].lists, r.hosts[0].left, r.hosts[0].leftMs], ['a.example', ['L1', 'L2'], 1, 9000], 'by the lists’ names');
    assert.ok(r.start.usual > 2 && r.start.usual < 3, 'half of them: ' + r.start.usual);
    assert.deepStrictEqual(r.before, { n: 12, ms: 108000, s5: 12, s15: 0 });
    assert.strictEqual(s.summary(30).before, null, 'too few to compare with');
    assert.deepStrictEqual(r.profiles.map((p) => [p.name, p.plays]), [['Removed profile', 6]], 'those that are gone: one line');
    assert.deepStrictEqual(r.start.by, { movie: [5, 50100], live: [1, 2000] }, 'a channel’s apart from a film’s');
    assert.match(r.devFrom, /^\d{4}-/);
  } finally { Date.now = real; }
  // Most of a period's starts from before they were counted by seconds: no "usually" from the few that were.
  const o = new Stats(tmp('stats2')); o.play({ route: 'direct', provider: 'a', profile: 'p', startMs: 2000 }); Object.values(o.store.data.days)[0].start.n = 50;
  assert.strictEqual(o.summary(7).start.usual, 0);
});

test('time to start says what would make it shorter: the slow provider by name, the setting that’s off, the device where all is converted', () => {
  const V = statsPage();
  const d = { start: { n: 100, ms: 600000, cn: 40, c_pre: 4e4, c_look: 2e5, c_conv: 6e4, c_net: 4e3, c_play: 8e4 }, hosts: [{ name: 'a.example', lists: ['Main'], starts: 50, startMs: 150000 }, { name: 'b.example', lists: ['Delta'], starts: 20, startMs: 160000, left: 10, leftMs: 150000 }], devices: [{ name: 'PlayStation 4', starts: 30, startMs: 330000, conv: 29 }, { name: 'PC', starts: 70, startMs: 270000, conv: 3 }] };
  const on = { smartFailover: true, warmStart: true, quickStart: true };
  const t = plain(V.startAdvice(d, on, {}));
  assert.match(t[0].t, /^Delta takes 10\.3 s to begin, Main 3 s/);
  assert.deepStrictEqual(t[0].go, ['lists']);
  assert.ok(t.some((x) => /look inside the file: 5 s/.test(x.t) && !x.go) && t.some((x) => /on PlayStation 4 has to be converted/.test(x.t)) && t.length === 3);
  const off = plain(V.startAdvice(d, { ...on, warmStart: false, smartFailover: false }, {})).map((x) => x.go && x.go[1]);
  assert.ok(off.includes('Get ready when a title’s page opens') && off.includes('Switch to a working copy quickly'));
  assert.ok(plain(V.startAdvice({ ...d, start: { ...d.start, c_look: 1e4, c_conv: 2e5 } }, on, { encoders: ['h264_qsv'] })).some((x) => x.go && x.go[1] === 'Hardware encoder'));
  assert.deepStrictEqual(plain(V.startAdvice({ start: { n: 20, ms: 40000 }, hosts: [d.hosts[0]], devices: [] }, on, {})), [], 'nothing where nothing stands out');
  // The settings it leads to are on the pages it leads to.
  const admin = js('admin.js');
  for (const n of ['Switch to a working copy quickly', 'Get ready when a title’s page opens', 'Start conversions quickly', 'Hardware encoder', 'Software speed']) assert.ok(admin.includes(`V.t('${n}')`), n);
});

test('short of a connection: when no account had one left, not whenever somebody watches on an account of one', () => {
  const { Concurrency } = require(path.join(ROOT, 'lib', 'concurrency'));
  const H = 3600e3, t0 = Math.floor(Date.now() / H) * H - 5 * H;
  let use = new Map();
  const c = new Concurrency(tmp('conc'), { usage: () => use, lists: () => [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }, { id: 'C', name: 'Off', off: true }], limitOf: () => 1 }, { every: 0 });
  for (let i = 0; i < 30; i++) { use = new Map([['A', [1]], ...(i >= 20 ? [['B', [1]]] : [])]); c.sample(t0 + i * 60e3); }
  const r = c.report(1, 0, t0 + H);
  assert.deepStrictEqual([r.short, r.providers.find((p) => p.id === 'A').fullMins], [10, 30]);
  c.reset(); assert.strictEqual(c.report(1, 0, t0 + H).short, 0);
  const box = { innerHTML: '', _resize: 1 };
  const { V } = web(['adminconc.js'], { V: { api: () => ({ then(f) { f(said); return { catch() {} }; } }) }, g: { document: { documentElement: { contains: () => true } } } });
  const P = (o) => ({ id: 'A', name: 'Alpha', limit: 1, now: 0, peak: 1, avg: 0.2, mins: 600, fullMins: 400, away: 0, hours: [], grid: Array(7).fill(Array(24).fill([1, 1, 30])), ...o });
  let said = { days: 7, now: Date.now(), since: 1, providers: [P()], short: 0 };
  V.statsConc(box, 7);
  assert.ok(/There was always a free connection/.test(box.innerHTML) && !/every connection in use/.test(box.innerHTML) && !/ warn"|cc-c full/.test(box.innerHTML), box.innerHTML.slice(0, 400));
  said = { ...said, days: 8, short: 10, providers: [P({ away: 2 }), P({ id: 'B', name: 'Beta', limit: 3 })] };
  V.statsConc(box, 8);
  assert.ok(/No account had a connection left for <b>10\smin/.test(box.innerHTML) && /Alpha<\/b>: 2 people turned away/.test(box.innerHTML) && /Beta<\/b>: every connection in use for 6\sh\s40\smin/.test(box.innerHTML));
});

// ---------------------------------------------------------------- who watched how much
test('this week, month or year is compared with as much of the last one, not with all of it', () => {
  const { Viewing, dayKey } = require(path.join(ROOT, 'lib', 'viewing'));
  const real = Date.now, at = new Date(2026, 5, 17, 20, 0).getTime(); // (a Wednesday, 8 pm)
  const v = new Viewing({ dataDir: tmp('view'), catalog: () => new Map(), userdata: { of: () => ({ data: {} }) } });
  const D = v.of('p1').data;
  for (let i = 0; i < 400; i++) { const d = new Date(2026, 5, 17 - i, 12); D.days[dayKey(d.getTime())] = { s: 7200, e: 7200, f: 1, h: { 19: 3600, 22: 3600 } }; }
  D.days[dayKey(at)] = { s: 3600, e: 3600, h: { 19: 3600 } };
  try {
    Date.now = () => at;
    const w = v.summary('p1', 'week', 0);
    // Monday, Tuesday, and Wednesday's 7 pm hour of each week.
    assert.deepStrictEqual([w.total.s, w.previous.s, w.previous.f, w.soFar], [18000, 18000, 3, true]);
    assert.strictEqual(v.summary('p1', 'week', 1).previous.s, 7 * 7200, 'a week that’s over: against all of the one before');
    assert.strictEqual(v.summary('p1', 'week', 1).soFar, undefined);
    const m = v.summary('p1', 'month', 0);
    assert.strictEqual(m.previous.s, 16 * 7200 + 3600);
    Date.now = () => new Date(2026, 2, 31, 12).getTime(); // (31 March: February has no such day — all of it)
    assert.strictEqual(v.summary('p1', 'month', 0).previous.s, 28 * 7200);
  } finally { Date.now = real; }
});

// ---------------------------------------------------------------- backups
const net = require('net');
const { spawn } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A server of our own with an admin, Alex, PIN 4821: { req, dir, stop, out }. */
async function server(t, dir = tmp('srv'), env = {}) {
  const port = await require('./free-port')();
  const app = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir, NO_RESPAWN: '1', NO_FRONT: '1', SITE_PASSWORD: 'pw-test', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const me = { dir, out: '', app, base: `http://127.0.0.1:${port}`, stop: () => app.kill('SIGKILL') };
  app.stdout.on('data', (d) => { me.out += d; }); app.stderr.on('data', (d) => { me.out += d; });
  t.after(() => me.stop());
  let cookie = '';
  me.req = async (method, p, body, headers = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'X-App': '1', ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
    return { status: r.status, json: j, text };
  };
  for (let i = 0; i < 600 && !/Ready/.test(me.out) && app.exitCode === null; i++) await wait(100);
  assert.match(me.out, /Ready/, me.out.slice(-500));
  await me.req('POST', '/api/login', { password: 'pw-test' });
  const made = await me.req('POST', '/api/profiles', { name: 'Alex', pin: '4821', avatar: 3 });
  assert.strictEqual(made.status, 200, made.text);
  return me;
}

test('a backup’s day and how it came to be, in words', () => {
  const { V } = web(['admin.js'], { V: { fmtClock: (ms) => new Date(ms).toTimeString().slice(0, 5) } });
  const n = (name, at) => plain(V.backupName({ name, at }));
  const night = n('backup-2026-12-30.json.gz', new Date(2026, 11, 30, 3, 4).getTime()), copied = n('backup-2026-12-30.json.gz', new Date(2027, 0, 5, 9, 0).getTime()), hand = n('backup-2026-12-30-manual-1504.json.gz', 0), before = n('backup-2026-12-30-before-0907.json.gz', 0);
  assert.match(night.n, /30 Dec 2026, 03:04$/); assert.strictEqual(night.how, 'made at night');
  assert.match(copied.n, /30 Dec 2026$/, 'the day it’s of, not the day its file was copied');
  assert.match(hand.n, /15:04$/); assert.strictEqual(hand.how, 'made by hand');
  assert.match(before.n, /09:07$/); assert.match(before.how, /before another/);
  assert.deepStrictEqual(n('backup-the-move.json.gz', 0), { n: 'the-move', how: '' });
});

test('how things are now is kept before a backup goes back over them; the page can tell when the server has started again', { timeout: 120000 }, async (t) => {
  const s = await server(t);
  const ping = (await s.req('GET', '/api/ping')).json;
  assert.ok(ping.up > 0 && ping.up <= ping.t && (await s.req('GET', '/api/ping')).json.up === ping.up);
  assert.strictEqual((await s.req('POST', '/api/admin/backups?before=1')).status, 403, 'with the PIN, as what follows');
  assert.strictEqual((await s.req('POST', '/api/admin/backups?before=1', undefined, { 'X-Admin-Pin': '0000' })).status, 403);
  const hand = (await s.req('POST', '/api/admin/backups')).json.name;
  await s.req('POST', '/api/profiles', { name: 'Later', avatar: 2 });
  const r = await s.req('POST', '/api/admin/backups?before=1', undefined, { 'X-Admin-Pin': '4821' });
  assert.match(r.json.name, /^backup-\d{4}-\d\d-\d\d-before-\d{4}\.json\.gz$/);
  const l = (await s.req('GET', '/api/admin/backups')).json;
  assert.deepStrictEqual(l.list.map((x) => x.name), [r.json.name, hand], 'the newest first, whatever their names');
  assert.ok(Math.abs(l.now - Date.now()) < 60e3);
  const inside = (name) => JSON.parse(Buffer.from(JSON.parse(require('zlib').gunzipSync(fs.readFileSync(path.join(s.dir, 'backups', name)))).files['accounts.json'], 'base64')).profiles.map((p) => p.name);
  assert.deepStrictEqual([inside(r.json.name), inside(hand)], [['Alex', 'Later'], ['Alex']]);
  assert.strictEqual((await s.req('POST', `/api/admin/backups/${hand}/restore`, {}, { 'X-Admin-Pin': '4821' })).status, 200);
  for (let i = 0; i < 100 && s.app.exitCode === null; i++) await wait(100);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(s.dir, 'accounts.json'))).profiles.map((p) => p.name), ['Alex']);
  assert.ok(fs.existsSync(path.join(s.dir, 'backups', r.json.name)), 'and it’s there to come back to');
});

// ---------------------------------------------------------------- Admin's older pages
test('what has to be saved by a button: each form’s button and boxes are on its page, and the page is given to the guard', () => {
  const { V } = web(['admin.js', 'adminnav.js'], { V: { put: () => Promise.resolve({}), adminTabs: {} }, g: { MutationObserver: undefined } });
  const pages = { categories: js('admin.js') + js('smartcats.js'), integrations: js('integrations.js') }, all = js('admin.js') + js('core.js') + js('ui.js') + js('settings.js');
  assert.ok(V.adminForms.length >= 15);
  for (const [tab, btn, boxes, more] of V.adminForms) {
    const src = pages[tab] || all;
    for (const a of [btn, boxes, more || ''].join(',').match(/\[data-[\w-]+(?=[\]=^])/g)) {
      const name = a.slice(1);
      assert.ok(new RegExp(name.replace(/-/g, '\\-') + '[\\s="\'>]').test(src) || src.includes(name + '="'), `${tab}: ${a}`);
    }
  }
  assert.match(js('admin.js'), /V\.adminGuard\(tab, body\)/);
  // A save that the server took clears it, one it refused doesn't: by the answer, not the press. (The page itself: tried in a browser.)
  assert.match(js('adminnav.js'), /return p \? r\.then\(function \(v\) \{ setUn\(p\.f, p\.x, false\); return v; \}\) : r;/);
});

test('which hardware encoders work here: each tried, with why not; the chosen one’s own answer as it was', async () => {
  const { Media } = require(path.join(ROOT, 'lib', 'media'));
  const dir = tmp('hw'), bin = path.join(dir, 'ffmpeg');
  // (A pretend ffmpeg with two of them built in, of which the chip here can do one.)
  fs.writeFileSync(bin, '#!/bin/sh\ncase "$*" in *h264_nvenc*) exit 0;; *h264_qsv*) echo "No such device" >&2; exit 1;; esac\nexit 1\n', { mode: 0o755 });
  const m = Object.create(Media.prototype);
  Object.assign(m, { cfg: { vaapiDevice: path.join(dir, 'none'), hwaccel: '' }, getSettings: () => ({ hwaccel: 'qsv' }), ffmpegBin: bin, available: true, encoders: new Set(['h264_nvenc', 'h264_qsv', 'h264_vaapi']), hwCheck: null });
  const r = await m.findHw();
  assert.deepStrictEqual(r.map((x) => [x.id, x.ok]), [['vaapi', false], ['nvenc', true], ['qsv', false], ['videotoolbox', false]]);
  assert.match(r[2].why, /No such device/); assert.match(r[3].why, /wasn’t built with/);
  assert.strictEqual(m.hwCheck, null, 'looking changes nothing of what’s chosen');
  const c = await m.testHw();
  assert.deepStrictEqual([c.want, c.ok, m.hwCheck], ['qsv', false, c]);
});

test('Admin’s search finds things by what’s wrong or wanted, in everyday words', () => {
  const tabs = { overview: 'Overview', stats: 'Statistics', lists: 'Lists', guides: 'TV guides', profiles: 'Profiles', content: 'Languages & content', categories: 'Categories', playback: 'Playback', network: 'Network & proxies', recs: 'Recommendations', brand: 'Brand', security: 'Security', api: 'API & automations', apps: 'Backups & updates', channels: 'Channels', health: 'Channel health', errors: 'Error reports', dvr: 'DVR' };
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const { V } = web(['adminfind.js'], { V: { norm, routes: { viewing() {} }, $$: (sel) => (sel === '#view .adm-nav .adm-l' ? Object.keys(tabs).map((id) => ({ getAttribute: () => '#/admin/' + id, textContent: tabs[id] })) : []) } });
  const top = (q) => V.adminSearch(q).slice(0, 3).map((x) => x.n);
  for (const [q, want] of [['why is it so slow', 'Time to start'], ['takes forever to start', 'Time to start'], ['move to another computer', 'Backups'], ['undo', 'Backups'], ['who watched what', 'Who watched how much'], ['how much does dana watch', 'Who watched how much'], ['no sound', 'Error reports'], ['freezes', 'Error reports'], ['forgot pin', 'Profiles'], ['delete provider', 'Lists'], ['fetch again', 'Lists'], ['category names', 'Tidy category names'], ['all in use', 'Watching at once'], ['email', 'Webhooks'], ['name of the app', 'Brand']]) assert.ok(top(q).includes(want), `${q} → ${want}, not ${top(q)}`);
});

test('a provider’s new sign-in is tried before it takes the place of the one that works; the same account twice is asked about', { timeout: 120000 }, async (t) => {
  const http = require('http');
  const prov = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action') || '', who = u.searchParams.get('username');
    if (u.pathname !== '/player_api.php') { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', 'application/json');
    if (u.searchParams.get('password') !== 'good') return r.end(JSON.stringify({ user_info: { auth: 0 } }));
    r.end(JSON.stringify(!a ? { user_info: { auth: 1, status: who === 'old' ? 'Expired' : 'Active', exp_date: who === 'old' ? '1600000000' : '', max_connections: '1' }, server_info: {} } : /categories/.test(a) ? [{ category_id: '1', category_name: 'News' }] : a === 'get_live_streams' ? [{ stream_id: 1, name: 'Channel One', category_id: '1' }] : []));
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  t.after(() => { prov.close(); prov.closeAllConnections(); });
  const addr = `http://127.0.0.1:${prov.address().port}`, s = await server(t);
  const spec = { type: 'xtream', server: addr, username: 'u', password: 'good', name: 'Main', check: true };
  const l = (await s.req('POST', '/api/admin/lists', spec)).json;
  assert.ok(l.id && l.status.ok, JSON.stringify(l));
  const twice = await s.req('POST', '/api/admin/lists', { ...spec, name: 'Again' });
  assert.deepStrictEqual([twice.status, twice.json.error], [409, 'That’s already here, as “Main”.']);
  assert.strictEqual((await s.req('POST', '/api/admin/lists', { ...spec, check: undefined, name: 'Again' })).status, 200, 'asked for all the same: added');
  const put = (b) => s.req('PUT', `/api/admin/lists/${l.id}`, b), now = async () => (await s.req('GET', '/api/admin')).json.lists.find((x) => x.id === l.id);
  for (const [b, why] of [[{ password: 'typo' }, /rejected that username or password/], [{ username: 'old' }, /ran out on 2020-09-13/], [{ server: 'http://127.0.0.1:1' }, /refused to connect/]]) {
    const r = await put({ name: 'New name', ...b, check: true });
    assert.strictEqual(r.status, 409, JSON.stringify(b)); assert.match(r.json.error, why);
  }
  let x = await now();
  assert.deepStrictEqual([x.name, x.username, x.server, x.status.ok, x.refreshing], ['Main', 'u', addr, true, false], 'nothing was changed');
  assert.strictEqual((await put({ name: 'New name', password: '••••••••', check: true })).status, 200, 'nothing new in the sign-in: nothing is asked');
  assert.strictEqual((await put({ password: 'typo' })).status, 200, 'saved anyway');
  for (let i = 0; i < 50 && (x = await now()).refreshing; i++) await wait(100);
  assert.deepStrictEqual([x.name, x.status.ok], ['New name', false]);
});

// ---------------------------------------------------------------- the data folder after a power cut, or nearly full
test('a file damaged along with its spare comes from the newest backup that has it whole, is written whole again, and it’s said', async () => {
  const zlib = require('zlib'), { JsonFile } = require(path.join(ROOT, 'lib', 'store')), { fromBackups } = require(path.join(ROOT, 'lib', 'restore'));
  const dir = tmp('resc'), bk = path.join(dir, 'backups'), f = path.join(dir, 'users', 'p1.json');
  fs.mkdirSync(bk); fs.mkdirSync(path.join(dir, 'users'));
  const backup = (name, files, at) => { const p = path.join(bk, name); fs.writeFileSync(p, zlib.gzipSync(JSON.stringify({ app: 'superstation-iptv', files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString('base64')])) }))); fs.utimesSync(p, new Date(at), new Date(at)); };
  const now = Date.now();
  backup('backup-2026-06-01.json.gz', { 'settings.json': '{}', 'users/p1.json': '{"list":["old"]}' }, now - 3 * DAY);
  backup('backup-2026-06-02.json.gz', { 'users/p1.json': '{"list":["last night’s"]}', 'users/p10.json': '{}' }, now - 2 * DAY);
  backup('backup-2026-06-03.json.gz', { 'users/p1.json': '{"list":["las' }, now - 1 * DAY); // (damaged by then)
  fs.writeFileSync(path.join(bk, 'backup-2026-06-04.json.gz'), 'cut short');
  fs.writeFileSync(f, ''); fs.writeFileSync(f + '.bak', '{"list":');
  JsonFile.rescue = (x) => fromBackups(dir, x);
  const j = new JsonFile(f, { list: [], more: 1 }, { delay: 10 });
  try {
    assert.deepStrictEqual(j.data, { list: ['last night’s'], more: 1 });
    const told = JsonFile.damaged.filter((x) => x.file === f).pop();
    assert.ok(told.from === 'backup' && Math.abs(told.of - (now - 2 * DAY)) < 5000 && fs.existsSync(told.kept));
    for (let i = 0; i < 100 && !/last night/.test(fs.readFileSync(f, 'utf8')); i++) await wait(20);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f)), { list: ['last night’s'], more: 1 }, 'the next backup has it whole');
    // The save before it is enough: as before, but it too is written whole again at once.
    const g = path.join(dir, 'settings.json'); fs.writeFileSync(g, '{"a'); fs.writeFileSync(g + '.bak', '{"a":7}');
    const s = new JsonFile(g, {}, { delay: 10 });
    for (let i = 0; i < 100 && fs.readFileSync(g, 'utf8') !== '{"a":7}'; i++) await wait(20);
    assert.deepStrictEqual([s.data, fs.readFileSync(g, 'utf8')], [{ a: 7 }, '{"a":7}']);
    // In none of them: empty, as before.
    const n = path.join(dir, 'new.json'); fs.writeFileSync(n, 'x');
    const e = new JsonFile(n, { z: 1 });
    assert.deepStrictEqual([e.data, JsonFile.damaged[JsonFile.damaged.length - 1].from], [{ z: 1 }, '']);
    for (const x of [s, e]) JsonFile.all.delete(x);
  } finally { JsonFile.rescue = null; JsonFile.all.delete(j); }
});

test('a backup isn’t begun on a disk that’s nearly full; the oldest night’s goes first when it was due to', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), at = src.indexOf('const isNightly'), code = src.slice(at, src.indexOf('let backupRunning = null;', at));
  assert.ok(at > 0 && /backupRunning = roomForBackup\(name\)\.then/.test(src));
  const gone = [], list = ['backup-2026-06-03.json.gz', 'backup-2026-06-02-manual-1200.json.gz', 'backup-2026-06-02.json.gz', 'backup-2026-06-01.json.gz'].map((name) => ({ name, size: 100e6 }));
  let free = 1e9;
  const room = vm.runInNewContext(`(() => { ${code}; return roomForBackup; })()`, { path, BACKUPS: '/b', Error, diskState: async () => ({ free }), backupList: () => list.filter((b) => !gone.includes(b.name)), settings: () => ({ backupDays: 3 }), fs: { unlinkSync: (f) => { gone.push(path.basename(f)); free += 100e6; } } });
  await room('backup-2026-06-04.json.gz'); assert.deepStrictEqual(gone, []);
  free = 250e6; await room('backup-2026-06-04.json.gz');
  assert.deepStrictEqual(gone, ['backup-2026-06-01.json.gz']);
  free = 250e6; await assert.rejects(room('backup-2026-06-04.json.gz'), /nearly full/); assert.strictEqual(gone.length, 1, 'fewer than are kept: none of them goes');
  await assert.rejects(room('backup-2026-06-04-manual-0900.json.gz'), /nearly full/);
  free = -1; await room('backup-2026-06-04.json.gz');
});

test('a profile’s blocked categories are chosen from those there are: what was typed in other capitals is the same one, what isn’t there stays', async () => {
  let dlg = null;
  const box = { innerHTML: '', on: {}, addEventListener(n, f) { this.on[n] = f; } }, q = { value: '', addEventListener() {} };
  const norm = (s) => String(s || '').toLowerCase().trim();
  const { V } = web(['admin.js'], { V: { norm, debounce: (f) => f, typeCount: (k, n) => `${n} ${k}`, dialog: (o) => { dlg = o; return Promise.resolve(); }, $: (sel) => (sel === '[data-gl]' ? box : q), api: () => Promise.resolve({ groups: [{ name: 'Films', types: { movie: 3 } }, { name: 'News', types: { live: 9 } }] }) }, g: { Set } });
  V.categoryPicker('What Sam doesn’t see', ['news', 'Gone']);
  dlg.onOpen({});
  await wait(5);
  assert.ok(box.innerHTML.indexOf('value="News" checked') > 0 && box.innerHTML.indexOf('News') < box.innerHTML.indexOf('Films'), box.innerHTML);
  box.on.change({ target: { checked: true, value: 'Films' } });
  assert.deepStrictEqual(plain(dlg.actions[1].fn()).sort(), ['Films', 'Gone', 'News']);
  assert.match(js('admin.js'), /noSuch\(li, rs\.blockedGroups\)/);
});

test('where a wrong site password was typed is known to the admin, who can keep that address out; a slip put right is forgotten', { timeout: 120000 }, async (t) => {
  const s = await server(t, undefined, { TRUST_PROXY: '1' });
  const from = (ip, password) => s.req('POST', '/api/login', { password }, { 'X-Forwarded-For': ip, Cookie: '', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0.0.0 Safari/537.36' });
  for (let i = 0; i < 4; i++) assert.strictEqual((await from('203.0.113.9', 'guess' + i)).status, 401);
  assert.strictEqual((await from('203.0.113.20', 'pw-tets')).status, 401);
  const look = async () => (await s.req('GET', '/api/admin')).json;
  let A = await look();
  assert.deepStrictEqual(A.tried.map((x) => [x.ip, x.n, x.device]), [['203.0.113.20', 1, 'Chrome on Windows'], ['203.0.113.9', 4, 'Chrome on Windows']]);
  // (The cookie of this sign-in isn't the admin's: a server call of its own.)
  const r = await fetch(s.base + '/api/login', { method: 'POST', headers: { 'X-App': '1', 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.20' }, body: JSON.stringify({ password: 'pw-test' }) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await s.req('POST', '/api/admin/bans', { ip: '203.0.113.9', minutes: 1440 })).status, 200);
  A = await look();
  assert.deepStrictEqual(A.tried.map((x) => [x.ip, x.out]), [['203.0.113.9', true]]);
  assert.strictEqual((await from('203.0.113.9', 'pw-test')).status, 403, 'turned away, the right password too');
  assert.strictEqual((await s.req('POST', '/api/admin/bans', { ip: '127.0.0.1' })).status, 400, 'not one’s own');
});

test('wrong site passwords: kept for a month and fifty addresses, and said on Overview when it looks like guessing', () => {
  const { Bans } = require(path.join(ROOT, 'lib', 'bans'));
  const b = new Bans(tmp('bans')), real = Date.now;
  try {
    for (let i = 0; i < 60; i++) b.tried('198.51.100.' + i, 'TV');
    b.tried('__proto__', 'x');
    assert.strictEqual(b.tries().length, 50);
    Date.now = () => real() + 31 * DAY;
    assert.strictEqual(b.tries().length, 0);
    b.tried('::ffff:198.51.100.7', 'TV'); b.tried('198.51.100.7', 'TV');
    assert.deepStrictEqual(b.tries().map((x) => [x.ip, x.n]), [['198.51.100.7', 2]], 'one address, however it’s written');
  } finally { Date.now = real; }
  const { V } = web(['adminhome.js'], { V: { setupProgress: null } });
  const need = (tried) => V.adminNeeds({ lists: [{ name: 'Main', enabled: true, status: { ok: true, at: Date.now() } }], guides: [], settings: { setupDone: true }, status: {}, tried }).filter((x) => /guessing/.test(x.t)).length;
  assert.deepStrictEqual([need([{ n: 2, last: Date.now() }]), need([{ n: 40, last: Date.now() }]), need([{ n: 40, last: Date.now(), out: true }]), need(undefined)], [0, 1, 0, 0]);
});

test('a list or a guide switched off is said, with a way back; a group of reports says what was said', async () => {
  const puts = [], toasts = [];
  const { V } = web(['admin.js'], { V: { put: (p, b) => { puts.push([p, b.enabled]); return Promise.resolve({}); }, toast: (m, o) => { toasts.push([m, o || {}]); }, api: () => Promise.resolve({ lists: [], guides: [], settings: {} }), empty: () => '' }, g: { setInterval: () => 1, clearInterval() {} } });
  const body = { innerHTML: '', contains: () => false };
  V.adminTabs.lists(body, { lists: [], settings: {} });
  const sw = (on) => ({ target: { hasAttribute: (a) => a === 'data-en', checked: on, closest: () => ({ dataset: { id: 'l1' } }) } });
  body.onchange(sw(false)); await wait(5);
  assert.deepStrictEqual(plain(puts), [['/api/admin/lists/l1', false]]);
  assert.match(toasts[0][0], /is off\. What only this list has is gone for everyone\./);
  toasts[0][1].action.fn(); await wait(5);
  assert.deepStrictEqual(plain(puts[1]), ['/api/admin/lists/l1', true]);
  assert.match(toasts[1][0], /is on$/);
  // Every cause whose name alone says nothing of what happened has its messages shown.
  const src = js('adminerrors.js');
  for (const c of ['play', 'format', 'app', 'server']) assert.match(src, new RegExp(`var SAID = \\{[^}]*\\b${c}: 1`));
});

test('a list switched off and on again, or given a new password, keeps its TV guide: the offset and the choices made by hand are that guide’s', { timeout: 120000 }, async (t) => {
  const http = require('http');
  let pass = 'good', asked = 0;
  const day = new Date(Date.now() + 3600e3).toISOString().slice(0, 13).replace(/[-T]/g, '') + '0000 +0000', end = new Date(Date.now() + 7200e3).toISOString().slice(0, 13).replace(/[-T]/g, '') + '0000 +0000';
  const prov = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), a = u.searchParams.get('action') || '', ok = u.searchParams.get('password') === pass;
    if (u.pathname === '/xmltv.php') { if (!ok) { r.statusCode = 403; return r.end(); } asked++; return r.end(`<?xml version="1.0"?><tv><channel id="one.x"><display-name>Channel One</display-name></channel><programme start="${day}" stop="${end}" channel="one.x"><title>Evening News</title></programme></tv>`); }
    if (u.pathname !== '/player_api.php') { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', 'application/json');
    r.end(JSON.stringify(!ok ? { user_info: { auth: 0 } } : !a ? { user_info: { auth: 1, status: 'Active', max_connections: '1' }, server_info: {} } : /categories/.test(a) ? [{ category_id: '1', category_name: 'News' }] : a === 'get_live_streams' ? [{ stream_id: 1, name: 'Channel One', epg_channel_id: 'one.x', category_id: '1' }] : []));
  });
  await new Promise((ok) => prov.listen(0, '127.0.0.1', ok));
  t.after(() => { prov.close(); prov.closeAllConnections(); });
  const s = await server(t), guides = async () => (await s.req('GET', '/api/admin')).json.guides;
  const until = async (f, what) => { for (let i = 0; i < 150; i++) { const x = await f(); if (x) return x; await wait(100); } assert.fail(what); };
  const l = (await s.req('POST', '/api/admin/lists', { type: 'xtream', server: `http://127.0.0.1:${prov.address().port}`, username: 'u', password: 'good', name: 'Main' })).json;
  const g = await until(async () => (await guides()).find((x) => x.status && x.status.ok), 'the guide came');
  assert.strictEqual((await s.req('PUT', `/api/admin/guides/${g.id}/offset`, { hours: 2 })).status, 200);
  const put = (b) => s.req('PUT', `/api/admin/lists/${l.id}`, b), offset = async (id) => (await s.req('GET', '/api/admin/guide-offsets')).json.offsets[id];
  await put({ enabled: false });
  assert.deepStrictEqual(await guides(), [], 'off: its guide is too');
  let was = asked;
  await put({ enabled: true });
  let now = await until(async () => (await guides())[0], 'on: back');
  assert.deepStrictEqual([now.id, now.enabled, await offset(now.id)], [g.id, true, 2], 'the same one');
  await until(async () => asked > was && (await guides())[0].status.ok, 'and its listings are fetched again');
  // A new password: another address for the same guide.
  pass = 'better'; was = asked;
  await put({ password: 'better' });
  now = await until(async () => { const x = (await guides())[0]; return asked > was && x && x.status.ok && /password=better/.test(x.url) && x; }, 'fetched with the new password');
  assert.deepStrictEqual([(await guides()).length, now.id, await offset(now.id)], [1, g.id, 2]);
  // One the admin had switched off stays off.
  await s.req('PUT', `/api/admin/guides/${g.id}`, { enabled: false });
  await put({ enabled: false }); await put({ enabled: true });
  now = await until(async () => (await guides())[0], 'back');
  assert.deepStrictEqual([now.id, now.enabled], [g.id, false]);
  // Removed: nothing of it is kept (its guide's address has the password in it).
  await put({ enabled: false }); await s.req('DELETE', `/api/admin/lists/${l.id}`);
  await until(async () => !/better/.test(fs.readFileSync(path.join(s.dir, 'lists', 'lists.json'), 'utf8')), 'the password went with it');
});

test('a manager who fetches a list again hears that it couldn’t be, not that it was', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8'), { scrub } = require(path.join(ROOT, 'lib', 'errors'));
  const forManager = vm.runInNewContext(`(() => { ${/const forManager = .*\n/.exec(src)[0]}; return forManager; })()`, { scrub, String, HttpError: Error });
  const r = async (x, who = {}) => plain(await forManager(who, Promise.resolve(x)));
  assert.deepStrictEqual(await r({ status: { ok: false, error: 'No answer from http://u:secret@tv.example/x' } }), { ok: false, error: 'No answer from http://…:…@tv.example/x' });
  assert.deepStrictEqual([await r({ status: { ok: true } }), await r({ running: true }), await r({ name: 'Main' }, { admin: true })], [{ ok: true }, { running: true }, { name: 'Main' }]);
  const at = js('admin.js').indexOf('V.adminTabs.manage = ');
  assert.match(js('admin.js').slice(at, at + 9000), /var no = x && x\.ok === false;/);
});

test('each night’s backup in a second folder too: this server’s own in it, as many nights as here, never on a disk that isn’t connected', async () => {
  const { BackupCopy } = require(path.join(ROOT, 'lib', 'backupcopy'));
  const data = tmp('bc-data'), disk = tmp('bc-disk'), from = path.join(data, 'backups'), night = (d) => `backup-2031-01-0${d}.json.gz`;
  fs.mkdirSync(from);
  const made = (d, text) => fs.writeFileSync(path.join(from, night(d)), text || `night ${d}`);
  let conf = {};
  const c = new BackupCopy({ dataDir: data, from, conf: () => conf, keep: () => 2 });
  const ls = (d) => fs.readdirSync(d).filter((f) => /^backup/.test(f)).sort();
  await c.run();
  assert.strictEqual(c.state(), null, 'off until a folder is chosen');
  await assert.rejects(c.choose(path.join(data, 'x')), /own data folder/);
  await assert.rejects(c.choose(path.join(disk, 'nowhere')), /isn’t there/);
  await assert.rejects(new BackupCopy({ dataDir: data, from, conf: () => conf, keep: () => 2, docker: true }).choose('/'), /container/);
  conf = await c.choose(disk);
  const own = conf.dir;
  assert.deepStrictEqual([path.dirname(own), fs.readdirSync(disk).length], [disk, 1]);
  assert.strictEqual((await c.choose(own, conf)).dir, own, 'chosen again, or the folder it’s in: the same one');
  assert.strictEqual((await c.choose(disk, conf)).dir, own);
  made(1); made(2); fs.writeFileSync(path.join(from, 'backup-2031-01-02-manual-1200.json.gz'), 'by hand');
  fs.writeFileSync(path.join(own, night(1) + '.tmp'), 'half of one'); fs.writeFileSync(path.join(own, 'backup-of-mine.json.gz'), 'somebody’s own');
  await c.run();
  assert.deepStrictEqual(ls(own), [night(2), 'backup-of-mine.json.gz'].sort());
  assert.strictEqual(fs.readFileSync(path.join(own, night(2)), 'utf8'), 'night 2');
  assert.deepStrictEqual([c.state().n, c.state().failed, c.state().busy, c.state().same], [1, null, false, true]);
  made(3); await c.run(); made(4); await c.run();
  assert.deepStrictEqual(ls(own), [night(3), night(4), 'backup-of-mine.json.gz'], 'as many nights as here; only the nights’ are its to delete');
  // Another server given the same folder keeps its own in one of its own.
  const other = new BackupCopy({ dataDir: tmp('bc-two'), from, conf: () => ({}), keep: () => 2 });
  assert.notStrictEqual((await other.choose(disk)).dir, own);
  // The disk isn't connected: its mount point is there, and empty.
  made(5); fs.renameSync(own, own + '.away'); fs.mkdirSync(own);
  await c.run();
  assert.match(c.state().failed.error, /isn’t connected/);
  assert.deepStrictEqual(fs.readdirSync(own), [], 'nothing is written there');
  const since = c.state().failed.since;
  fs.rmdirSync(own); fs.renameSync(own + '.away', own);
  await c.run();
  assert.ok(c.state().failed, 'asked again in an hour, not every few minutes');
  c.failed.at -= 3600e3; await c.run();
  assert.deepStrictEqual([c.state().failed, c.state().n, ls(own).includes(night(5))], [null, 2, true]);
  assert.ok(since > 0);
  // No room: the oldest, due to go once this one is there, goes first — when that's enough; otherwise all of them stay.
  made(6);
  const statfs = fs.promises.statfs, free = async (n) => { try { fs.promises.statfs = async () => ({ blocks: 1e6, bavail: n, bsize: 1 }); await c.run({ now: true }); } finally { fs.promises.statfs = statfs; } };
  await free(0);
  assert.match(c.state().failed.error, /enough room/);
  assert.deepStrictEqual(ls(own).slice(0, -1), [night(4), night(5)]);
  await free(20e6 + 2);
  assert.deepStrictEqual([c.state().failed, ls(own).slice(0, -1)], [null, [night(5), night(6)]]);
  conf = await c.choose('', conf);
  assert.strictEqual(c.state(), null);
  assert.ok(ls(own).length > 1, 'those there stay');
});

test('a second folder for the backups: one that stops answering holds nothing up, and is asked one thing at a time', async () => {
  const { BackupCopy } = require(path.join(ROOT, 'lib', 'backupcopy'));
  const data = tmp('bc-slow'), from = path.join(data, 'backups'), disk = tmp('bc-silent');
  fs.mkdirSync(from); fs.writeFileSync(path.join(from, 'backup-2031-01-01.json.gz'), 'x');
  let conf = {}, asked = 0;
  const c = new BackupCopy({ dataDir: data, from, conf: () => conf, keep: () => 7 });
  conf = await c.choose(disk);
  c._whose = () => { asked++; return new Promise(() => {}); };
  c.run(); await wait(30); await c.run({ now: true }); await c.run({ now: true });
  assert.strictEqual(asked, 1);
  assert.strictEqual(c.state().busy, true);
  c.moved -= 6 * 60e3;
  assert.deepStrictEqual([c.state().busy, c.state().failed.error], [false, 'That folder doesn’t answer.']);
});

test('the second folder on Admin’s pages: offered, how it’s going, and on Overview once it has failed for more than a day', { timeout: 60000 }, async (t) => {
  const { V } = web(['admin.js'], { V: { adminPage() {} } });
  assert.match(V.backupCopySay(null, 7), /data-bcopy.*another folder/);
  assert.match(V.backupCopySay(null, 7, 'That folder isn’t there.'), /role="alert".*isn’t there/);
  const ok = V.backupCopySay({ dir: '/mnt/<b>', at: 1, n: 3 }, 7), bad = V.backupCopySay({ dir: '/mnt/x', at: 1, n: 3, failed: { at: 1, since: 1, error: 'That folder doesn’t answer.' } }, 7);
  assert.ok(/3 nights are there/.test(ok) && ok.includes('/mnt/&#60;b&#62;') && !/Try now|same disk/.test(ok), ok);
  assert.ok(/doesn’t answer.*Try now/.test(bad) && !/nights are there/.test(bad), bad);
  assert.match(V.backupCopySay({ dir: '/mnt/x', at: 1, n: 1, same: true }, 7), /same disk/);
  const home = web(['adminhome.js'], { V: { setupProgress: null } }).V;
  const need = (since) => home.adminNeeds({ lists: [{ name: 'Main', enabled: true, status: { ok: true, at: Date.now() } }], guides: [], settings: { setupDone: true }, status: { backupCopy: { dir: '/mnt/x', failed: since && { at: Date.now(), since: Date.now() - since, error: 'x' } } } }).filter((x) => /aren’t copied/.test(x.t)).length;
  assert.deepStrictEqual([need(0), need(9 * 3600e3), need(2 * DAY)], [0, 0, 1], 'a computer that’s off at night isn’t news');
  const s = await server(t);
  const no = await s.req('PUT', '/api/admin/backups/copy', { dir: path.join(s.dir, 'backups') });
  assert.deepStrictEqual([no.status, /own data folder/.test(no.text)], [400, true]);
  const l = (await s.req('GET', '/api/admin/backups')).json;
  assert.strictEqual(l.copy, null);
  assert.strictEqual((await s.req('PUT', '/api/admin/backups/copy', { dir: '' })).status, 200);
});
