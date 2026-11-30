// 3.0.0: while the catalogue is built, each provider's raw entries are let go as soon as they're read in — only the list
// being read is in memory, not every list at once. A build right after another keeps them (read once, not each time).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Lists } = require('../lib/lists');
const { Catalog } = require('../lib/catalog');

const m3u = (n) => '#EXTM3U\n' + Array.from({ length: n }, (_, i) => `#EXTINF:-1 group-title="Movies",Film ${i} (20${10 + (i % 10)})\nhttp://p/movie/u/p/${i}.mp4`).join('\n') + '\n';

test('each list’s entries go once read into the catalogue, and come back from its saved copy for the next build', async () => {
  const lists = new Lists({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'mem-')), media: {}, getSettings: () => ({}) });
  const a = await lists.add({ type: 'file', name: 'A', fileName: 'a.m3u' }, Buffer.from(m3u(30)));
  const b = await lists.add({ type: 'file', name: 'B', fileName: 'b.m3u' }, Buffer.from(m3u(20)));
  const cat = new Catalog({ lists, epg: { has: () => false, resolve: () => null }, getSettings: () => ({}) });
  const seen = [];
  const orig = lists.releaseItemsOf.bind(lists);
  lists.releaseItemsOf = (l) => { seen.push([l.id, Object.values(Object.fromEntries([...lists.parsed].map(([id, p]) => [id, !!p.items])))]); orig(l); };
  cat.build();
  const films = cat.items.filter((i) => i.t === 'movie').length;
  assert.ok(films > 0);
  assert.strictEqual(lists.parsed.get(a.id).items, null);
  assert.strictEqual(lists.parsed.get(b.id).items, null);
  assert.deepStrictEqual(seen.map((x) => x[0]), [a.id, b.id], 'one at a time, as each is read');
  assert.deepStrictEqual(seen[1][1], [false, true], 'the first gone before the second is let go');
  // Right after: a burst (an admin trying settings) keeps them for the build after that.
  cat.build();
  assert.strictEqual(cat.items.filter((i) => i.t === 'movie').length, films, 'read again from the saved copies');
  assert.ok(lists.parsed.get(a.id).items && lists.parsed.get(a.id).items.length === 30);
  cat._builtAt = 0;
  cat.build();
  assert.strictEqual(lists.parsed.get(a.id).items, null);
  assert.strictEqual(cat.items.filter((i) => i.t === 'movie').length, films);
  clearTimeout(lists._releaseTimer);
});
