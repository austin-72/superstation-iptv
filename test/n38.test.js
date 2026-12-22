// n38: adding a profile as the admin after its PIN changed elsewhere; the Xtream login's lockouts kept when many
// addresses have tried.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Accounts } = require('../lib/accounts');
const { Outputs } = require('../lib/outputs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n38-'));

test('"only the admin can add profiles": a device whose admin PIN was changed elsewhere is not the admin', async () => {
  const acc = new Accounts(tmp(), { defaultPassword: 'house-password' });
  const a = acc.create({ name: 'Admin', pin: '1234' });
  const oldDev = { id: 'd1' }, newDev = { id: 'd2' };
  acc.select(oldDev, a.id, '1234');
  acc.select(newDev, a.id, '1234');
  const S = { adminOnlyProfiles: true };
  acc.create({ name: 'Kim' }, oldDev, S); // (still current: allowed)
  await new Promise((ok) => setTimeout(ok, 5));
  acc.update(a.id, { pin: '9999' }, { byAdmin: true, sess: newDev });
  assert.throws(() => acc.create({ name: 'Lee' }, oldDev, S), (e) => e.status === 403);
  acc.create({ name: 'Lee' }, newDev, S); // (the device that changed it still is)
});

test('Xtream login: many addresses trying don\'t lift every lockout', async () => {
  const out = new Outputs({ dir: tmp(), accounts: { profile: () => null }, clientIp: () => '10.0.0.1' });
  const until = Date.now() + 15 * 60e3;
  for (let i = 0; i < 5001; i++) out.fails.set(`ip${i}`, { n: 10, since: Date.now(), blockedUntil: until });
  out.fails.set('old', { n: 1, since: 0, blockedUntil: 0 });
  assert.strictEqual(await out._auth({}, 'x', 'y'), null);
  assert.ok(out.fails.get('ip0') && out.fails.get('ip0').blockedUntil === until, 'a locked address stays locked');
  assert.ok(!out.fails.has('old'), 'unlocked entries are dropped');
  assert.strictEqual(out.fails.get('10.0.0.1|').n, 1); // (3.0.10: counted for each address and login; names that aren't one together)
});
