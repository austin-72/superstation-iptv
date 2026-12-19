'use strict';
process.env.RELAY_ALLOW_PRIVATE = '1';
process.env.RELAY_CACHE_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'n33-'));
const test = require('node:test');
const assert = require('assert');
const { EventEmitter } = require('events');
const { drained } = require('../relay/relay.js');

test('drained resolves at once for an answer already destroyed (no hang after the viewer left)', async () => {
  const res = new EventEmitter();
  res.destroyed = true;
  const r = await Promise.race([drained(res).then(() => 'ok'), new Promise((ok) => setTimeout(() => ok('hung'), 200))]);
  assert.strictEqual(r, 'ok');
});

test('drained waits for drain or close on a live answer', async () => {
  const res = new EventEmitter();
  res.destroyed = false;
  let done = false;
  const p = drained(res).then(() => { done = true; });
  await new Promise((ok) => setImmediate(ok));
  assert.strictEqual(done, false);
  res.emit('drain');
  await p;
  assert.strictEqual(done, true);
  assert.strictEqual(res.listenerCount('close'), 0);
});

test('proxy playlist rewrite leaves inline data: and skd: key URIs alone', () => {
  const { Proxy } = require('../lib/proxy.js');
  const p = new Proxy(() => ({ userAgent: 'x' }));
  const out = p.rewritePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,AAAA"\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://abc"\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXTINF:2,\ns.ts\n', 'http://cdn/a.m3u8', {});
  assert.ok(out.includes('URI="data:text/plain;base64,AAAA"'));
  assert.ok(out.includes('URI="skd://abc"'));
  assert.ok(/URI="\/api\/proxy\?d=/.test(out));
});

test('a whole film is not started from a 206 that begins somewhere else than asked', async () => {
  const http = require('http');
  const { Whole } = require('../relay/relay.js');
  const SIZE = 8 << 20;
  const srv = http.createServer((req, res) => {
    // (always answers from byte 0, whatever was asked)
    res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes 0-${SIZE - 1}/${SIZE}`, 'Content-Length': SIZE });
    res.end(Buffer.alloc(SIZE));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  try {
    const w = new Whole('n33test', { u: `http://127.0.0.1:${srv.address().port}/f.mp4`, e: Date.now() / 1000 + 60 });
    assert.strictEqual(await w.begin(4 << 20), false);
    assert.strictEqual(w.have, null);
    const w0 = new Whole('n33test0', { u: `http://127.0.0.1:${srv.address().port}/f.mp4`, e: Date.now() / 1000 + 60 });
    assert.strictEqual(await w0.begin(0), true);
    w0.stopRun(); clearTimeout(w0.idleTimer); w0.remove();
  } finally { srv.close(); srv.closeAllConnections(); }
});
