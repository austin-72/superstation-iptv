'use strict';
// Today's (3.0.7) fixes to small pure functions: one check each, no server, no network.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('V.norm spells out letters that have no accent to take off', () => {
  const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0];
  const ctx = vm.createContext({ V: {}, String });
  vm.runInContext(NORM, ctx);
  const norm = ctx.V.norm;
  assert.strictEqual(norm('Søren'), 'soren');
  assert.strictEqual(norm('Straße'), 'strasse');
  assert.strictEqual(norm('Łódź'), 'lodz');
  assert.strictEqual(norm('Ærø'), 'aero');
  assert.strictEqual(norm('Œuvre'), 'oeuvre');
  assert.strictEqual(norm('Þór'), 'thor');
  assert.strictEqual(norm('Đorđe'), 'dorde');
  assert.strictEqual(norm('Iğdır'), 'igdir');
  assert.strictEqual(norm('Café Noir!'), 'cafe noir');
  assert.strictEqual(norm(null), '');
});

test('unzip: round trip, UTF-8 names, damaged input', () => {
  const { zip, unzip } = require('../lib/zip');
  const files = [
    { name: 'top/a.txt', data: 'hello' },
    { name: 'top/Ünïcødé – 名前.srt', data: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nhi\n') },
    { name: 'top/empty.bin', data: Buffer.alloc(0) },
    { name: 'top/big.bin', data: Buffer.alloc(100000, 7) },
  ];
  const buf = zip(files);
  const out = unzip(buf);
  assert.deepStrictEqual(out.map((f) => f.name), files.map((f) => f.name));
  for (let i = 0; i < files.length; i++) assert.ok(out[i].data.equals(Buffer.from(files[i].data)), files[i].name);

  assert.throws(() => unzip(Buffer.from('not a zip at all, just some text here')), /zip file/);
  // Cut short: the central directory is gone.
  assert.throws(() => unzip(buf.slice(buf.length - 22)), /damaged/);
  // A byte of the data changed: the CRC catches it.
  const bad = Buffer.from(buf);
  bad[30 + Buffer.byteLength(files[0].name) + 1] ^= 0xff;
  assert.throws(() => unzip(bad), /damaged|invalid|incorrect/i);
  // Central directory offset pointing past the end.
  const off = Buffer.from(buf);
  off.writeUInt32LE(buf.length + 100, buf.length - 22 + 16);
  assert.throws(() => unzip(off), /damaged/);
  // Too many files / too big.
  assert.throws(() => unzip(buf, { maxFiles: 2 }), /Too many/);
  assert.throws(() => unzip(buf, { maxBytes: 1000 }), /too big/);
});

test('unzip: a name without the UTF-8 flag that is not valid UTF-8 is read as Latin-1', () => {
  const { zip, unzip } = require('../lib/zip');
  const buf = zip([{ name: 'xé', data: 'x' }]);
  // Rewrite the name as Latin-1 (same length? 'é' is 2 bytes in UTF-8, so use a 2-byte Latin-1 name instead).
  const b = Buffer.from(buf);
  // clear the UTF-8 flag in the local and central headers
  b.writeUInt16LE(0, 6);
  const cd = b.length - 22 - (46 + 3);
  b.writeUInt16LE(0, cd + 8);
  // name bytes 'x' 0xC3 0xA9 → 'x' 0xE9 0x20 isn't the same length trick; just put an invalid UTF-8 byte in place.
  b[cd + 46 + 1] = 0xe9; b[cd + 46 + 2] = 0x21; // "xé!" in Latin-1
  const out = unzip(b);
  assert.strictEqual(out[0].name, 'x\u00e9!');
});

test('srtToVtt: times without hours get hours and a dot', () => {
  const { srtToVtt } = require('../lib/subtitles');
  const v = srtToVtt('1\n00:01,000 --> 00:02,5\nHello\n\n2\n01:02:03,4 --> 01:02:04,000\nWorld\n');
  assert.match(v, /^WEBVTT\n/);
  assert.match(v, /00:00:01\.000 --> 00:00:02\.500/);
  assert.match(v, /01:02:03\.400 --> 01:02:04\.000/);
  assert.doesNotMatch(v, /,\d{3}/);
  assert.match(v, /Hello/);
  assert.match(v, /World/);
  // Mixed: hours on one side only.
  assert.match(srtToVtt('00:59,000 --> 1:00:01,000\nX'), /00:00:59\.000 --> 01:00:01\.000/);
});

test('resolveStart: a weekday event that started under its length ago is on now', () => {
  const { resolveStart, DEFAULT_LEN } = require('../lib/events');
  // Sunday 2026-12-20 00:30 UTC; "Sat 23:00" started 90 minutes ago.
  const now = Date.UTC(2026, 11, 20, 0, 30);
  assert.strictEqual(new Date(now).getUTCDay(), 0);
  const len = 3 * 3600e3;
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 0, now, len), Date.UTC(2026, 11, 19, 23, 0));
  // Long over (len 1 h): next Saturday.
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 0, now, 3600e3), Date.UTC(2026, 11, 26, 23, 0));
  // Same weekday, on now / over.
  const sat = Date.UTC(2026, 11, 19, 23, 30);
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 0, sat, len), Date.UTC(2026, 11, 19, 23, 0));
  assert.strictEqual(resolveStart({ wd: 6, h: 20, mi: 0 }, 0, sat, 3600e3), Date.UTC(2026, 11, 26, 20, 0));
  // Later in the week.
  assert.strictEqual(resolveStart({ wd: 2, h: 20, mi: 0 }, 0, now, len), Date.UTC(2026, 11, 22, 20, 0));
  assert.ok(DEFAULT_LEN > 0);
  assert.strictEqual(resolveStart({ wd: 6 }, 0, now), null);
});

test('catalog norm: names of only signs keep a key; certLevel reads "Rated R"', () => {
  const { norm, certLevel } = require('../lib/catalog');
  assert.notStrictEqual(norm('?!'), '');
  assert.notStrictEqual(norm('?!'), norm('#'));
  assert.strictEqual(norm('?!'), '?!');
  assert.strictEqual(norm('  #  '), '#');
  assert.strictEqual(norm('The Matrix'), 'matrix');
  assert.strictEqual(norm('1917'), '1917');
  assert.notStrictEqual(norm('ΑΝΤ1'), norm('ΕΡΤ1'));
  assert.strictEqual(certLevel('Rated R'), certLevel('R'));
  assert.ok(certLevel('Rated R') >= 3);
  assert.strictEqual(certLevel('rated: pg-13'), certLevel('PG-13'));
  assert.strictEqual(certLevel('FSK 16'), 3);
  assert.strictEqual(certLevel(''), -1);
});

test('langs: "IL: KAN" is Hebrew, "AR: LN+" is Spanish', () => {
  const L = require('../lib/langs');
  assert.deepStrictEqual(L.detect('IL: KAN').langs, ['he']);
  assert.deepStrictEqual(L.detect('AR: LN+').langs, ['es']);
});

test('i18n: Accept-Language with q=0 / Q=0 is never picked', () => {
  const { I18n } = require('../lib/i18n');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n307-'));
  try {
    fs.writeFileSync(path.join(dir, 'fr.json'), JSON.stringify({ name: 'Français', text: {} }));
    fs.writeFileSync(path.join(dir, 'de.json'), JSON.stringify({ name: 'Deutsch', text: {} }));
    const tr = new I18n(dir);
    const pick = (al) => tr.pick({ headers: { 'accept-language': al } });
    assert.strictEqual(pick('fr;q=0, de'), 'de');
    assert.strictEqual(pick('fr;Q=0, de;q=0.5'), 'de');
    assert.strictEqual(pick('fr;Q=0'), 'en');
    assert.strictEqual(pick('de;q=0.3, fr-CA;Q=0.9'), 'fr');
    assert.strictEqual(pick('fr;q=0.0'), 'en');
    assert.strictEqual(pick(''), 'en');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('compat.js Array.prototype.fill honours start and end', () => {
  const src = read('web/js/compat.js');
  const line = /def\(Array\.prototype, 'fill', (function[\s\S]*?\}\));/.exec(src);
  assert.ok(line, 'fill fill-in found');
  const fill = vm.runInNewContext('(' + line[1].slice(0, -1) + ')', { Math });
  const f = (arr, ...a) => fill.apply(arr, a);
  assert.deepStrictEqual(f([1, 2, 3, 4, 5], 0), [0, 0, 0, 0, 0]);
  assert.deepStrictEqual(f([1, 2, 3, 4, 5], 0, 1, 3), [1, 0, 0, 4, 5]);
  assert.deepStrictEqual(f([1, 2, 3, 4, 5], 0, -2), [1, 2, 3, 0, 0]);
  assert.deepStrictEqual(f([1, 2, 3, 4, 5], 0, 1, -1), [1, 0, 0, 0, 5]);
  assert.deepStrictEqual(f([1, 2, 3], 0, 5), [1, 2, 3]);
  assert.deepStrictEqual(f([1, 2, 3], 0, -10, 10), [0, 0, 0]);
  assert.deepStrictEqual(f(new Array(3), 'x'), ['x', 'x', 'x']);
  // Same as the built-in.
  for (const [s, e] of [[undefined, undefined], [1, undefined], [-1, undefined], [2, 1], [NaN, 2], [1.7, 2.9]]) {
    assert.deepStrictEqual(f([1, 2, 3, 4], 9, s, e), [1, 2, 3, 4].fill(9, s, e), `${s},${e}`);
  }
});

test('adminstats dur(): whole minutes, no "60 min"', () => {
  const src = read('web/js/adminstats.js');
  const m = /var dur = (function \(s\) \{[\s\S]*?\n  \});/.exec(src);
  assert.ok(m, 'dur found');
  const dur = vm.runInNewContext('(' + m[1] + ')', { Math });
  assert.strictEqual(dur(0), '0');
  assert.strictEqual(dur(undefined), '0');
  assert.strictEqual(dur(42), '42 s');
  assert.strictEqual(dur(59.6), '1 min');
  assert.strictEqual(dur(90), '2 min');
  assert.strictEqual(dur(3590), '1 h');
  assert.strictEqual(dur(3600), '1 h');
  assert.strictEqual(dur(7190), '2 h');
  assert.strictEqual(dur(3660), '1 h 1 min');
  assert.strictEqual(dur(5400), '1 h 30 min');
});

test('V.norm (browser) and snorm (server) agree', () => {
  const NORM = /V\.norm = function[\s\S]*?\n\};/.exec(read('web/js/core.js'))[0];
  const ctx = vm.createContext({ V: {}, String });
  vm.runInContext(NORM, ctx);
  const srv = read('server.js');
  const S = ['TRANSLIT', 'translit', 'snorm'].map((n) => new RegExp('^const ' + n + ' = .*$', 'm').exec(srv)[0]).join('\n');
  const snorm = vm.runInNewContext(S + '\nsnorm', { String });
  for (const s of ['Søren Kierkegaard', 'Straße', 'Łódź', 'ÆØÅ', 'Þóra', 'İstanbul', 'Iğdır', 'Œdipe', 'Đokić', 'Ðiðrik', 'Amélie', 'ﬁlm', 'Ⅻ', '名探偵コナン', 'Ёлки', 'Spider-Man: No Way Home', '', null]) {
    assert.strictEqual(ctx.V.norm(s), snorm(s), String(s));
  }
});

test('srtToVtt: missing blank lines and bare numbers in text', () => {
  const { srtToVtt } = require('../lib/subtitles');
  const v = srtToVtt('1\n00:00:01,000 --> 00:00:02,000\nA\n2\n00:00:03,000 --> 00:00:04,000\nB\n   \n3\n00:05,000 --> 00:06,000\n42\n');
  const cues = v.split(/\n\n/).filter((b) => /-->/.test(b));
  assert.strictEqual(cues.length, 3, v);
  assert.match(cues[0], /\nA$/);
  assert.match(cues[1], /\nB$/);
  assert.match(cues[2], /00:00:05\.000 --> 00:00:06\.000\n42\n?$/);
  assert.strictEqual(srtToVtt('\ufeffWEBVTT\n\n00:01.000 --> 00:02.000\nX'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nX\n');
});

test('unzip: stored entries, folders skipped, backslashes, truncated stored entry', () => {
  const { unzip, crc32 } = require('../lib/zip');
  // A hand-made zip with stored (method 0) entries and no UTF-8 flag.
  const make = (entries) => {
    const loc = [], cen = []; let off = 0;
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8'), data = Buffer.from(e.data);
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(10, 4); lh.writeUInt32LE(crc32(data), 14);
      lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(data.length, 20);
      ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
      loc.push(lh, name, data); cen.push(ch, name); off += 30 + name.length + data.length;
    }
    const cd = Buffer.concat(cen), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return Buffer.concat([...loc, cd, end]);
  };
  const z = make([{ name: 'dir/', data: '' }, { name: 'dir\\Ünï.txt', data: 'stored data' }]);
  const out = unzip(z);
  assert.deepStrictEqual(out.map((f) => f.name), ['dir/Ünï.txt'], 'UTF-8 name without the flag, backslash turned');
  assert.strictEqual(out[0].data.toString(), 'stored data');
  // The stored entry's size made larger than the file: damaged, not a short file.
  const big = Buffer.from(z);
  const cdAt = big.readUInt32LE(big.length - 22 + 16);
  const second = cdAt + 46 + 4; // after "dir/"
  big.writeUInt32LE(100000, second + 20);
  assert.throws(() => unzip(big), /damaged/);
});

test('certLevel: more spellings', () => {
  const { certLevel } = require('../lib/catalog');
  assert.strictEqual(certLevel('Rated: R'), certLevel('R'));
  assert.strictEqual(certLevel('RATED PG'), certLevel('PG'));
  assert.strictEqual(certLevel('Age 12'), 2);
  assert.strictEqual(certLevel('MA15+'), 3);
  assert.strictEqual(certLevel('Ages 6+'), 0);
});

test('langs: the channel after a country prefix does not decide the language', () => {
  const L = require('../lib/langs');
  for (const s of ['IL: KAN 11', 'IL | KAN', 'IL: KAN HD']) assert.deepStrictEqual(L.detect(s).langs, ['he'], s);
  for (const s of ['AR: LN+ HD', '|AR| LN+', 'AR: TN']) assert.deepStrictEqual(L.detect(s).langs, ['es'], s);
});

test('resolveStart: weekday on-now case in named and fixed zones', () => {
  const { resolveStart } = require('../lib/events');
  const len = 3 * 3600e3;
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 'Europe/London', Date.UTC(2026, 11, 20, 0, 30), len), Date.UTC(2026, 11, 19, 23, 0));
  // New York: Sunday 04:30 UTC is still Saturday 23:30 there.
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 'America/New_York', Date.UTC(2026, 11, 20, 4, 30), len), Date.UTC(2026, 11, 20, 4, 0));
  // Sunday 01:30 in New York (06:30 UTC): Saturday 23:00 there began 2.5 h ago.
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0 }, 'America/New_York', Date.UTC(2026, 11, 20, 6, 30), len), Date.UTC(2026, 11, 20, 4, 0));
  // The event's own zone (+60 min) wins over the default.
  assert.strictEqual(resolveStart({ wd: 6, h: 23, mi: 0, zone: 60 }, 0, Date.UTC(2026, 11, 19, 23, 30), len), Date.UTC(2026, 11, 19, 22, 0));
});

test('certLevel: unrated spellings stay unknown', () => {
  const { certLevel } = require('../lib/catalog');
  assert.strictEqual(certLevel('Rated NC-17'), 4);
  assert.strictEqual(certLevel('rated:R'), certLevel('R'));
  assert.strictEqual(certLevel('Rated TV-14'), certLevel('TV-14'));
  assert.strictEqual(certLevel(null), -1);
});

test('catalog norm: a name of only quality tags keeps its old empty key, whatever its case', () => {
  const { norm } = require('../lib/catalog');
  assert.strictEqual(norm('BACKUP'), norm('Backup'));
  assert.strictEqual(norm('4K'), norm('4k'));
  assert.strictEqual(norm('The'), norm('THE'));
  assert.strictEqual(norm('HD'), '', 'saved keys stay as they were');
  assert.notStrictEqual(norm('?!'), norm('#'), 'names of pure signs still stay apart');
});

test('compat.js string fill-ins match the built-ins', () => {
  const src = read('web/js/compat.js');
  const get = (name) => {
    const m = new RegExp("def\\(String\\.prototype, '" + name + "', (function[^\\n]*\\}\\));").exec(src);
    assert.ok(m, name);
    return vm.runInNewContext('(' + m[1].slice(0, -1) + ')', { String });
  };
  const cases = {
    padStart: [[5, '0'], [2, '0'], [6, 'ab'], [4], [5, '']],
    padEnd: [[5, '0'], [2, '0'], [6, 'ab'], [4], [5, '']],
    startsWith: [['ab'], ['bc', 1], ['x'], ['']],
    endsWith: [['bc'], ['abc'], ['x'], ['']],
    repeat: [[0], [1], [3]],
    includes: [['b'], ['b', 2], ['']],
  };
  for (const [name, list] of Object.entries(cases)) {
    const fn = get(name);
    for (const args of list) assert.deepStrictEqual(fn.apply('abc', args), 'abc'[name](...args), `${name}(${args})`);
  }
});

test('srtToVtt: CRLF, arrows without spaces, extra blank lines, tags; decodeText', () => {
  const { srtToVtt, decodeText } = require('../lib/subtitles');
  assert.strictEqual(srtToVtt('1\r\n00:00:01,000 --> 00:00:02,000\r\n{\\an8}<i>Hi</i>\r\n\r\n2\r\n00:00:03,000-->00:00:04,000\r\n<font color="red">Yo</font>\r\n'),
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000 line:0\n<i>Hi</i>\n\n00:00:03.000 --> 00:00:04.000\nYo\n');
  assert.strictEqual(srtToVtt('00:01,000 --> 00:02,000\nA\n\n\n\n00:03,000 --> 00:04,000\nB'),
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nA\n\n00:00:03.000 --> 00:00:04.000\nB\n');
  assert.strictEqual(srtToVtt(''), 'WEBVTT\n');
  const t = 'Ça va — ok';
  assert.strictEqual(decodeText(Buffer.from(t, 'utf8')), t);
  assert.strictEqual(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')])), t);
  assert.strictEqual(decodeText(Buffer.from([0x43, 0x61, 0x66, 0xe9])), 'Café');
});

test('resolveStart: plain times, today/tomorrow, dates without a year', () => {
  const { resolveStart } = require('../lib/events');
  const now = Date.UTC(2026, 11, 19, 21, 0), len = 3 * 3600e3;
  const r = (p) => resolveStart(p, 0, now, len);
  assert.strictEqual(r({ h: 20, mi: 0 }), Date.UTC(2026, 11, 19, 20, 0), 'on now');
  assert.strictEqual(r({ h: 22, mi: 0 }), Date.UTC(2026, 11, 19, 22, 0), 'later today');
  assert.strictEqual(r({ h: 17, mi: 0 }), Date.UTC(2026, 11, 20, 17, 0), 'over: tomorrow');
  assert.strictEqual(r({ h: 17, mi: 0, rel: 0 }), Date.UTC(2026, 11, 19, 17, 0));
  assert.strictEqual(r({ h: 17, mi: 0, rel: 1 }), Date.UTC(2026, 11, 20, 17, 0));
  assert.strictEqual(r({ h: 20, mi: 0, mo: 1, d: 2 }), Date.UTC(2027, 0, 2, 20, 0), 'nearest year');
  assert.strictEqual(r({ h: 20, mi: 0, dmy: [13, 1] }), Date.UTC(2027, 0, 13, 20, 0));
  assert.strictEqual(r({ h: 20, mi: 0, y: 2027, mo: 13, d: 1 }), null);
  // Month first in a US zone.
  assert.strictEqual(resolveStart({ h: 20, mi: 0, dmy: [1, 3] }, 'America/New_York', now, len), Date.UTC(2027, 0, 4, 1, 0));
});

test('adminstats hours()', () => {
  const src = read('web/js/adminstats.js');
  const m = /var hours = (function \(s\) \{[\s\S]*?\});/.exec(src);
  assert.ok(m);
  const hours = vm.runInNewContext('(' + m[1] + ')', { Math, V: { num: (n, o) => n.toLocaleString('en', o) } });
  assert.strictEqual(hours(1800), '30 min');
  assert.strictEqual(hours(5400), '1.5 h');
  assert.strictEqual(hours(36000), '10 h');
  assert.strictEqual(hours(3590), '1.0 h', 'not "60 min"');
  assert.strictEqual(hours(35990), '10 h', 'not "10.0 h"');
  assert.strictEqual(hours(0), '0 min');
});

test('i18n: fill, t with forms, cookie choice, script', () => {
  const { I18n, fill } = require('../lib/i18n');
  assert.strictEqual(fill('{n} of {total} {x}', { n: 0, total: 3 }), '0 of 3 {x}');
  assert.strictEqual(fill('a {b}', null), 'a {b}');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n307b-'));
  try {
    fs.writeFileSync(path.join(dir, 'fr.json'), JSON.stringify({ name: 'Français', text: { day: ['jour', 'jours'], 'Hi {who}': 'Salut {who}', sep: 'a\u2028b' } }));
    const tr = new I18n(dir);
    assert.strictEqual(tr.t('fr', 'day'), 'jour');
    assert.strictEqual(tr.t('fr', 'Hi {who}', { who: 'Léa' }), 'Salut Léa');
    assert.strictEqual(tr.t('fr', 'toString'), 'toString');
    assert.strictEqual(tr.t('xx', 'Save'), 'Save');
    assert.strictEqual(tr.pick({ headers: { cookie: 'a=1; iptv_lang=FR', 'accept-language': 'de' } }), 'fr');
    assert.strictEqual(tr.pick({ headers: { cookie: 'iptv_lang=zz', 'accept-language': 'fr-CH;q=0.8' } }), 'fr');
    assert.strictEqual(tr.pick(null), 'en');
    const js = tr.script('fr');
    assert.ok(!/[\u2028\u2029]/.test(js));
    const window = {};
    vm.runInNewContext(js, { window });
    assert.strictEqual(window.V.LANGS.fr.sep, 'a\u2028b');
    assert.strictEqual(tr.script('en'), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('unzip: archive comment, tiny and empty buffers', () => {
  const { zip, unzip } = require('../lib/zip');
  const z = zip([{ name: 'a', data: 'x' }]);
  const c = Buffer.from('a plain archive comment');
  const b = Buffer.concat([z, c]);
  b.writeUInt16LE(c.length, z.length - 22 + 20);
  assert.deepStrictEqual(unzip(b).map((f) => f.name), ['a']);
  assert.throws(() => unzip(Buffer.alloc(10)), /zip file/);
  assert.throws(() => unzip(Buffer.alloc(0)), /zip file/);
  assert.deepStrictEqual(unzip(zip([])), []);
});

test('langs: KAN / LN+ in groups and spacing variants; Kannada still found', () => {
  const L = require('../lib/langs');
  const he = [{ name: 'KAN 11', group: 'ISRAEL' }, { name: 'KAN 11', group: 'IL | Israel' }, { name: 'IL : KAN' }, { name: 'IL|KAN' }, { name: 'IL: KAN 11 4K' }];
  for (const it of he) assert.deepStrictEqual(L.detect(it).langs, ['he'], JSON.stringify(it));
  assert.deepStrictEqual(L.detect({ name: 'LN+', group: 'ARGENTINA' }).langs, ['es']);
  assert.deepStrictEqual(L.detect('IN: KANNADA MOVIES').langs, ['kn']);
  assert.deepStrictEqual(L.detect('KN: Colors Kannada').langs, ['kn']);
});

test('resolveStart: weekdays across a daylight-saving change', () => {
  const { resolveStart } = require('../lib/events');
  const len = 3 * 3600e3;
  // Sunday 2027-03-14 New York moves to EDT: next Saturday 20:00 is 00:00 UTC, the Sunday 20:00 that day too.
  assert.strictEqual(resolveStart({ wd: 6, h: 20, mi: 0 }, 'America/New_York', Date.UTC(2027, 2, 14, 8, 0), len), Date.UTC(2027, 2, 21, 0, 0));
  assert.strictEqual(resolveStart({ wd: 0, h: 20, mi: 0 }, 'America/New_York', Date.UTC(2027, 2, 13, 8, 0), len), Date.UTC(2027, 2, 15, 0, 0));
});
