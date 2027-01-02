'use strict';
// 3.4.0: a list whose account has run out isn't fetched whole again and again: its account is asked about, and the rest once it's renewed.
const test = require('node:test');
const assert = require('node:assert');
const { Lists } = require('../lib/lists');
const H = 3600e3, DAY = 24 * H;
function lists(st, account, says) {
  const l = { id: 'a', enabled: true, refreshHours: 12, type: 'xtream', status: st, account }, asked = [];
  const o = Object.assign(Object.create(Lists.prototype), { store: { data: { lists: [l] }, save: () => asked.push('saved') }, parsed: new Map([['a', {}]]), all: () => [l], get: () => l, accountStatus: async () => { asked.push('asked'); if (says) Object.assign(l.account, says); return l.account; } });
  return { o, l, asked };
}
const now = Date.now(), out = { status: 'Expired', expires: now - DAY, checkedAt: now - H };

test('still run out: only asked about, and not again for two hours', async () => {
  const { o, l, asked } = lists({ ok: false, partial: true, fails: 20, triedAt: now - 3 * H, at: now - 3 * H }, { ...out });
  assert.deepStrictEqual(o.listsDue(now), ['a']);
  assert.strictEqual(await o._stillOver('a', now), true); assert.deepStrictEqual(asked, ['asked', 'saved']);
  assert.deepStrictEqual(o.listsDue(now + 1.9 * H), []); assert.deepStrictEqual(o.listsDue(now + 2.1 * H), ['a']); assert.strictEqual(l.status.triedAt, now - 3 * H);
});
test('renewed: fetched right away; and once a day in any case', async () => {
  assert.strictEqual(await lists({ ok: false, fails: 20, triedAt: now - 3 * H }, { ...out }, { status: 'Active', expires: now + 90 * DAY, checkedAt: now })  .o._stillOver('a', now), false);
  const old = lists({ ok: false, fails: 90, triedAt: now - 25 * H, askedAt: now - 2.1 * H }, { ...out }); assert.strictEqual(await old.o._stillOver('a', now), false); assert.deepStrictEqual(old.asked, []);
});
test('a list that failed for another reason, one that’s whole, or one never read goes on as it was', async () => {
  for (const [st, acc] of [[{ ok: false, fails: 3, triedAt: now - H }, { status: 'Active', expires: now + DAY, checkedAt: now }], [{ ok: true, at: now - 13 * H }, { ...out }], [{ ok: false, fails: 1, triedAt: now - H }, undefined]]) { const x = lists(st, acc); assert.strictEqual(await x.o._stillOver('a', now), false); assert.deepStrictEqual(x.asked, []); }
  const x = lists({ ok: false, fails: 1, triedAt: now - H }, { ...out }); x.o.parsed.clear(); assert.strictEqual(await x.o._stillOver('a', now), false);
});
test('which list a stream’s host belongs to: every host, however short its address', () => {
  const o = Object.assign(Object.create(Lists.prototype), { parsed: new Map([['a', { items: [...Array.from({ length: 50 }, (_, i) => ({ url: `http://a.tv/m/u/p/${i}.mp4` })), { url: 'http://cdn.a.tv:8080/live/u/p/1.ts' }, { url: 'rtmp://r.tv/x' }, { url: 'http://q.tv?x=1' }, {}] }]]) });
  o._hosts({ id: 'a', server: 'https://panel.a.tv' });
  assert.deepStrictEqual([...o.hostOwner.keys()].sort(), ['a.tv', 'cdn.a.tv', 'panel.a.tv', 'q.tv', 'r.tv']); assert.strictEqual(o.ownerOf('http://cdn.a.tv:8080/live/u/p/9.ts'), 'a');
});
