'use strict';
// An Xtream account's answers read beside the server (lib/xtworker.js): put together, turned into entries and saved
// there; a part that didn't load kept from the saved copy; the refresh's own error told as such.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const run = (workerData) => new Promise((resolve) => {
  const w = new Worker(path.join(__dirname, '..', 'lib', 'xtworker.js'), { workerData });
  let head = null; const items = [];
  w.on('message', (m) => {
    if (m.fail || m.error) { resolve(m); w.terminate(); }
    else if (m.head) head = m.head;
    else if (m.items) { items.push(...m.items); w.postMessage(1); }
    else if (m.done) resolve({ head, items });
  });
  w.on('error', (e) => resolve({ error: e.message }));
});
const list = { id: 'x1', type: 'xtream', name: 'Prov', server: 'http://panel.example', username: 'u', password: 'p' };
const info = { user_info: { auth: 1, allowed_output_formats: ['ts'] }, server_info: { timezone: 'UTC' } };
const J = (x) => ({ t: JSON.stringify(x) });

test('the answers become entries and the saved copy, beside the server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtw-'));
  const out = path.join(dir, 'x1.json.tmp');
  const texts = [J([{ category_id: '1', category_name: 'News' }]), J([{ stream_id: 7, name: 'Channel Seven', category_id: '1', num: 7 }]),
    J([]), J([{ stream_id: 9, name: 'A Film (2020)', container_extension: 'mkv' }]), J([]), J([{ series_id: 3, name: 'A Series', cover: '' }])];
  const r = await run({ list, info, texts, saved: path.join(dir, 'none.json'), out });
  assert.ok(!r.fail && !r.error, JSON.stringify(r));
  assert.strictEqual(r.items.length, 3);
  assert.deepStrictEqual(r.items.map((x) => x.type).sort(), ['live', 'movie', 'show']);
  assert.strictEqual(r.items.find((x) => x.type === 'live').group, 'News');
  const saved = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.strictEqual(saved.live.length, 1);
  assert.strictEqual(saved.vod[0].name, 'A Film (2020)');
  assert.deepStrictEqual(r.head.problems, []);
});

test('a part that didn’t load: kept from the saved copy, and said; with none saved, the refresh fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtw-'));
  const savedFile = path.join(dir, 'x1.json');
  fs.writeFileSync(savedFile, JSON.stringify({ info, cats: { live: [], vod: [], series: [] }, live: [], vod: [{ stream_id: 1, name: 'Old Film' }], series: [] }));
  const texts = [J([]), J([{ stream_id: 7, name: 'Seven' }]), J([]), { e: 'Couldn’t download it: timed out' }, J([]), { t: '<html>Too many requests</html>' }];
  // (The series part isn't JSON either, and the saved copy has none: fails, saying which part.)
  const bad = await run({ list, info, texts, saved: path.join(dir, 'nothing.json'), out: path.join(dir, 'o.tmp') });
  assert.match(bad.fail || '', /didn’t send the films/);
  const r = await run({ list, info, texts, saved: savedFile, out: path.join(dir, 'o.tmp') });
  assert.ok(!r.fail && !r.error, JSON.stringify(r));
  assert.ok(r.items.some((x) => x.name === 'Old Film'), 'the films kept from the saved copy');
  assert.strictEqual(r.head.problems.length, 2);
  assert.match(r.head.problems.join(' '), /films didn’t load \(Couldn’t download it: timed out\)/);
});
