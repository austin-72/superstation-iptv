'use strict';
// Watch-party sharing fixes (lib/fanout.js): non-ASCII signatures, reversed ranges, a long TS request keeping its party active.
const test = require('node:test');
const assert = require('node:assert');
const { Fanout } = require('../lib/fanout');

function fakeRes() {
  const r = { status: 0, headers: {}, body: null, writableLength: 0, on() {} };
  r.writeHead = (s, h) => { r.status = s; r.headers = h || {}; };
  r.write = () => true;
  r.end = (b) => { r.body = b ? Buffer.from(b) : Buffer.alloc(0); };
  return r;
}

test('a signature with non-ASCII characters is refused with 403, not a crash', () => {
  const fan = new Fanout({ fetch: async () => { throw new Error('no'); } });
  const d = new URL('http://x' + fan.sign({ p: 'a', u: 'http://h.invalid/x', m: 'seg' })).searchParams.get('d');
  assert.throws(() => fan.verify(d, 'é'.repeat(32)), (e) => e.status === 403);
});

test('a file range whose end is before its start answers 416 without asking the provider', async () => {
  let calls = 0;
  const fan = new Fanout({ fetch: async () => { calls++; throw new Error('no'); } });
  const q = new URL('http://x' + fan.sign({ p: 'a', u: 'http://h.invalid/f.mp4', m: 'file' })).searchParams;
  const res = fakeRes();
  await fan.handle({ headers: { range: 'bytes=500-100' } }, res, q);
  assert.strictEqual(res.status, 416);
  assert.strictEqual(calls, 0);
});

test('a member on one long TS request keeps the party active', () => {
  let now = 1000;
  const fan = new Fanout({ now: () => now, fetch: () => new Promise(() => {}) });
  const t = { p: 'party1', u: 'http://h.invalid/live.ts', m: 'ts' };
  fan.register(t.p, { k: 'x', u: t.u, m: 'ts' });
  fan._touch(t.p);
  const res = fakeRes();
  fan._ts({}, res, t);
  const b = fan.ts.get(t.u);
  now += 60000;
  assert.strictEqual(fan.active('party1'), false);
  const pkt = Buffer.alloc(188 * 2); pkt[0] = 0x47; pkt[188] = 0x47; pkt[2] = 0x11; pkt[190] = 0x11;
  fan._data(b, pkt);
  assert.strictEqual(fan.active('party1'), true);
  fan._close(b);
});
