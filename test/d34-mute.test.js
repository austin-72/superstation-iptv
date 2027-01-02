'use strict';
// 3.4.0: every copy of a title at providers that send nothing: two minutes of "Trying copy 4" before it said so.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const part = (s, from, to) => { const i = s.indexOf(from); assert.ok(i >= 0, from); return s.slice(i, s.indexOf(to, i) + to.length); };

test('no account answers, and a copy has been sat out: the others are left out; one that was only busy or not asked isn’t', () => {
  const src = read('web/js/player.js'), ctx = vm.createContext({ PP: {}, Date });
  for (const f of ['PP._nobody = ', 'PP._reorderAlts = ']) vm.runInContext(part(src, f, '\n};\n'), ctx);
  const p = (o) => Object.assign(Object.create(ctx.PP), { alt: -1, _altsLeft: [0, 1, 2], _triedAlts: [], _raced: { at: Date.now(), cur: -1, order: [{ alt: -1, mute: true }, { alt: 0, untested: true, mute: true }, { alt: 1, mute: true }, { alt: 2, mute: true }] } }, o);
  assert.strictEqual(p()._nobody(), true);
  assert.strictEqual(p({ _everStarted: true })._nobody(), false, 'it played before');
  assert.strictEqual(p({ _altsLeft: [] })._nobody(), false, 'no other copy: said as before');
  assert.strictEqual(p({ _raced: null })._nobody(), false);
  const r = (o) => ({ at: Date.now(), order: [{ alt: 0, mute: true }, { alt: 1, mute: true }, { alt: 2, ...o }] });
  assert.strictEqual(p({ _raced: r({ busy: true }), _triedAlts: [-1, 3] })._nobody(), false); assert.strictEqual(p({ _raced: r({ untested: true }), _triedAlts: [-1, 3] })._nobody(), false);
  assert.strictEqual(p({ _raced: r({ mute: true }) })._nobody(), false, 'this one wasn’t asked about: one more is tried'); assert.strictEqual(p({ _raced: r({ mute: true }), _triedAlts: [-1, 3] })._nobody(), true);
  const o = p({ _altsLeft: [0, 1, 2] }); o._reorderAlts({ order: [{ alt: 2, untested: true }, { alt: 0, untested: true, mute: true }, { alt: 1, mute: true }] }); assert.deepStrictEqual([...o._altsLeft], [2, 0, 1], 'another provider’s copy before those of the silent one');
});
test('…the server says which those are, and a conversion something has come for goes on', () => {
  const s = read('server.js'), c = read('web/js/player.js'), { probe } = require('../lib/health');
  assert.match(s, /if \(e\.untested && mutes\.has\(srcList\(it, e\.alt\)\)\) e\.mute = true;/); assert.match(c, /if \(w1\.stop\) return V\.api\('\/api\/play\/session', \{ body: \{ state: w1\.stop \} \}\)/);
  const m = /if \(!r\.ok && !ours && !r\.code && (\/.*?\/i)\.test/.exec(s); assert.ok(m); const re = vm.runInNewContext(m[1]);
  return probe('http://x/', {}, { timeout: 30, fetch: (u, o) => new Promise((ok, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' })))) }).then((r) => { assert.ok(!r.ok && !r.code && re.test(r.err), r.err); });
});
