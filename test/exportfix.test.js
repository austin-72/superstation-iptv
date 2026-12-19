// The playlist export made a slice at a time (server.js exportM3U) gives the same bytes as made in one go; the TMDB
// details count read from the store's index.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../lib/parse');
const { ShardedJson } = require('../lib/store');

test('playlist text made in slices is byte for byte the one made at once', () => {
  const items = [];
  for (let i = 0; i < 2000; i++) {
    items.push({
      name: `Item "${i}"\né`, url: i % 97 ? `http://p/${i}.mkv` : '', tvgId: i % 5 ? '' : `c${i}`, tvgName: `Item ${i}`, logo: i % 3 ? `http://i/${i}.png` : undefined,
      group: `G${i % 9}`, chno: i % 7 ? '' : i, headers: i % 11 ? {} : { 'User-Agent': 'UA', Referer: 'http://r', 'X-A': 'b' }, type: i % 4 ? 'series' : 'live',
      drm: i % 499 ? undefined : { type: 'clearkey', keys: { a: 'b' } },
    });
  }
  for (const epg of ['http://h/k/x/epg.xml', '']) {
    for (const step of [1, 7, 200, 5000]) {
      let s = P.head(epg);
      for (let i = 0; i < items.length; i += step) s += P.body(items.slice(i, i + step));
      assert.strictEqual(s + '\n', P.generate(items, epg), `slices of ${step}`);
    }
    assert.strictEqual(P.head(epg) + P.body([]) + '\n', P.generate([], epg));
  }
});

test('the details count follows keys set and deleted, from the index', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exportfix-'));
  const s = new ShardedJson(path.join(dir, 'meta'), { delay: 10 });
  for (let i = 0; i < 300; i++) s.data.m['k' + i] = { i };
  assert.strictEqual(s.count(), 300);
  s._groups(new Set([0])); // (the index, as a save makes it)
  assert.ok(s._keysOf);
  s.data.m.k1 = { again: 1 };
  delete s.data.m.k2;
  delete s.data.m.nothere;
  s.data.m.extra = 1;
  assert.strictEqual(s.count(), 300);
  assert.strictEqual(s.count(), Object.keys(s._raw).length);
  s.flushNow();
});
