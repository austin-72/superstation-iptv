'use strict';
/**
 * Which provider connections the household is using right now, per list: { listId: [viewer, …] }.
 * A viewer is a live connection (a browser tab) with what it's playing; each multiview tile counts as a viewer of its
 * own (same shape, `tile: true`), and a watch party sharing one connection (lib/fanout.js) counts once.
 * listOf(k, alt) → list id of that copy, or ''; sharedPartyOf(conn) → party id when it watches its party's shared stream;
 * freed(playing) → true when that play no longer holds a provider connection (the stream relay has the whole film).
 * pooled(playing) → true when that play is a film the stream relay fetches whole: the relay shares the account's
 * connections between all of those (it's told how many it may use), so together they count once — as one entry with
 * `relayShared: true` and the plays in `viewers` ({ id, pid, tile }).
 * idle: paused for a good while (web/js/player.js _idlePause): its provider let go of it long ago, and a tab left open on a paused
 * episode in the morning kept an account of one connection "in use" all day, for everyone else and for recordings. (3.3.0)
 * (3.0.10: those of a watch party, or of a channel converted once for several, are in `viewers` too, with their device's
 * name; `party: true` for a party, which changes channel together. Only the first of them was known: that one gone to
 * another channel, or its place taken by somebody else, the connection counted as free while the others were on it.)
 */
const mineOnly = (c, me) => !!me && (c.party ? (c.viewers || []).some((v) => v.id === me) : (c.viewers || [c]).every((v) => v.id === me && !v.tile));
function listUsage(conns, { listOf, sharedPartyOf, freed, pooled }) {
  const use = new Map();
  const shared = new Map();
  const pools = new Map();
  const add = (c, pl, tile) => {
    if (!pl || !pl.k || pl.idle) return;
    if (freed && freed(pl)) return;
    const l = listOf(pl.k, Number.isInteger(pl.alt) ? pl.alt : -1);
    if (!l) return;
    if (!tile && sharedPartyOf) {
      const party = sharedPartyOf(c);
      if (party) {
        const v = { id: c.id, pid: c.pid, tile: false, deviceName: c.deviceName }, had = shared.get(l + '|' + party);
        if (had) { had.viewers.push(v); return; }
        const e = { ...c, viewers: [v], ...(/^conv:/.test(party) ? {} : { party: true }) };
        shared.set(l + '|' + party, e);
        (use.get(l) || use.set(l, []).get(l)).push(e);
        return;
      }
    }
    // (A watch party's shared stream goes through this server, not the relay's shared connections.)
    if (pooled && pooled(pl)) {
      const v = { id: c.id, pid: c.pid, tile: !!tile };
      const p = pools.get(l);
      if (p) { p.viewers.push(v); return; }
      const e = { id: c.id, pid: c.pid, deviceName: c.deviceName, playing: pl, tile: !!tile, relayShared: true, viewers: [v] };
      pools.set(l, e);
      (use.get(l) || use.set(l, []).get(l)).push(e);
      return;
    }
    (use.get(l) || use.set(l, []).get(l)).push(tile ? { id: c.id, pid: c.pid, deviceName: c.deviceName, playing: pl, tile: true } : c);
  };
  for (const c of conns) {
    add(c, c.playing, false);
    for (const t of c.multi || []) add(c, t, true);
  }
  return use;
}
module.exports = { listUsage, mineOnly };
