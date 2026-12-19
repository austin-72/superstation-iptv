'use strict';
// Pictures at plain-http addresses passed along by the server for https pages (lib/imgproxy.js): only the
// catalogue's own, each fetched once and kept, a failure not asked about again for a while, a few at a time.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ImgProxy, viaServer } = require('../lib/imgproxy');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const answer = (status, type, body) => ({ ok: status === 200, status, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? type : h.toLowerCase() === 'content-length' ? String(body.length) : null) }, arrayBuffer: async () => body });

function setup(fetchImpl, allowed = ['http://logos.example/a.png', 'http://logos.example/b.png', 'http://logos.example/page.html']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-'));
  const asked = [];
  let inFlight = 0, most = 0;
  const px = new ImgProxy(dir, {
    allowed: (u) => allowed.includes(u),
    headers: () => ({ 'User-Agent': 'Test' }),
    atOnce: 2,
    fetch: async (u, o) => { asked.push([u, o.headers['User-Agent']]); inFlight++; most = Math.max(most, inFlight); try { return await fetchImpl(u); } finally { inFlight--; } },
  });
  return { px, dir, asked, most: () => most };
}

test('a logo of the catalogue: fetched once, kept, given from there after', async () => {
  const { px, asked } = setup(async () => answer(200, 'image/png', PNG));
  const a = await px.get('http://logos.example/a.png');
  assert.strictEqual(a.type, 'image/png');
  assert.ok(fs.readFileSync(a.file).equals(PNG));
  const again = await px.get('http://logos.example/a.png');
  assert.strictEqual(again.file, a.file);
  assert.deepStrictEqual(asked, [['http://logos.example/a.png', 'Test']]);
});

test('not just any address, and not anything but a picture', async () => {
  const { px, asked } = setup(async () => answer(200, 'text/html', Buffer.from('<script>')));
  await assert.rejects(px.get('http://elsewhere.example/x.png'), (e) => e.status === 404);
  await assert.rejects(px.get('https://logos.example/a.png'), (e) => e.status === 400);
  await assert.rejects(px.get('http://logos.example/page.html'), (e) => e.status === 404);
  // (Not asked again for a while.)
  await assert.rejects(px.get('http://logos.example/page.html'), (e) => e.status === 404);
  assert.strictEqual(asked.length, 1);
});

test('one request for everyone asking at once, and a few at a time', async () => {
  const { px, asked, most } = setup(async () => { await new Promise((r) => setTimeout(r, 20)); return answer(200, 'image/png', PNG); }, Array.from({ length: 6 }, (_, i) => `http://logos.example/${i}.png`));
  await Promise.all([0, 0, 0, 1, 2, 3, 4, 5].map((i) => px.get(`http://logos.example/${i}.png`)));
  assert.strictEqual(asked.length, 6);
  assert.ok(most() <= 2, 'at most two at once');
});

test('a host that doesn’t answer isn’t waited on for each of its pictures', async () => {
  const { px, asked } = setup(async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }, ['http://down.example/1.png', 'http://down.example/2.png']);
  await assert.rejects(px.get('http://down.example/1.png'), (e) => e.status === 404);
  await assert.rejects(px.get('http://down.example/2.png'), (e) => e.status === 404);
  assert.strictEqual(asked.length, 1);
});

test('the address a page shows a picture from', () => {
  assert.strictEqual(viaServer('http://h/a b.png'), '/api/img?u=' + encodeURIComponent('http://h/a b.png'));
  assert.strictEqual(viaServer('https://h/a.png'), 'https://h/a.png');
});

test('an answer with no length is read only up to the limit, not whole into memory', async () => {
  let pulled = 0;
  const big = () => ({ ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'image/png' : null) },
    body: { getReader: () => ({ read: async () => { pulled++; if (pulled > 10000) return { done: true }; return { done: false, value: new Uint8Array(64 * 1024) }; }, cancel: async () => {} }) },
    arrayBuffer: async () => { throw new Error('read whole'); } });
  const { px } = setup(async () => big());
  await assert.rejects(px.get('http://logos.example/a.png'), (e) => e.status === 404);
  assert.ok(pulled < 40, `stopped after ${pulled} pieces`);
});

test('pictures past their time are deleted from the folder', async () => {
  const { px, dir } = setup(async () => answer(200, 'image/png', PNG));
  const a = await px.get('http://logos.example/a.png');
  const old = path.join(dir, 'f'.repeat(40) + '.jpg');
  fs.writeFileSync(old, 'x');
  const past = new Date(Date.now() - 31 * 86400e3);
  fs.utimesSync(old, past, past);
  await px.sweep();
  clearTimeout(px._sweepTimer);
  assert.ok(!fs.existsSync(old));
  assert.ok(fs.existsSync(a.file));
});

test('redirects are followed a hop at a time, never to this machine or the local network', async () => {
  const redirect = (to) => ({ ok: false, status: 302, headers: { get: (h) => (h.toLowerCase() === 'location' ? to : null) } });
  const hops = { 'http://93.184.216.34/a.png': redirect('/b.png'), 'http://93.184.216.34/b.png': answer(200, 'image/png', PNG),
    'http://93.184.216.34/evil.png': redirect('http://127.0.0.1:8080/admin'), 'http://93.184.216.34/evil2.png': redirect('http://[::ffff:169.254.169.254]/x'),
    'http://93.184.216.34/loop.png': redirect('/loop.png'), 'http://192.168.1.5/lan.png': redirect('http://192.168.1.6/l.png'), 'http://192.168.1.6/l.png': answer(200, 'image/png', PNG) };
  const all = Object.keys(hops);
  const { px, asked } = setup(async (u) => hops[u], all);
  const got = await px.get('http://93.184.216.34/a.png');
  assert.strictEqual(got.type, 'image/png');
  await assert.rejects(px.get('http://93.184.216.34/evil.png'), (e) => e.status === 404);
  await assert.rejects(px.get('http://93.184.216.34/evil2.png'), (e) => e.status === 404);
  await assert.rejects(px.get('http://93.184.216.34/loop.png'), (e) => e.status === 404);
  assert.ok(!asked.some(([u]) => /127\.0\.0\.1|169\.254/.test(u)), 'never asked the local address');
  assert.strictEqual(asked.filter(([u]) => /loop/.test(u)).length, 6);
  // (A provider on the local network keeps its pictures, redirects and all.)
  assert.strictEqual((await px.get('http://192.168.1.5/lan.png')).type, 'image/png');
});
