'use strict';
/**
 * The provider connections this server holds for something else than a stream somebody watches: a film being read for
 * its subtitles or its intro, the pictures over the seek bar, a look inside, a download (3.0.10).
 *
 * They were only refused where an account allows a single connection; with two or more nothing counted them. On an
 * account of two, one person's subtitles (the whole film is read for them, for minutes) took the second connection, the
 * next person to press Play was told it was free, and the provider refused one of them, or cut off the first.
 * Now each is counted here while it runs. They only start where there's room, and they stop, the ones least missed
 * first, when somebody watching (or a recording) needs the connection.
 */
const ORDER = { preview: 0, next: 1, look: 1, intro: 2, making: 3, test: 4, inside: 5, subs: 6, download: 7 }; // (who goes first)
const AFTER = 5000;

class Held {
  /** deps: { used(list) → connections taken by whoever is watching, and recordings; onNeed(list): a connection there is about to be used } */
  constructor(deps) { this.deps = deps; this.all = new Set(); this.gave = new Map(); }

  /**
   * One more: { list, kind (see ORDER), k: its title, n: how many connections (1), on() → false once it's over (else it
   * lasts until it's let go), stop() ends it }. → let go of it.
   */
  take(e) {
    const x = { n: 1, at: Date.now(), ...e };
    if (!x.list) return () => {};
    this.all.add(x);
    this._need(x.list);
    return () => { this.all.delete(x); };
  }
  _need(list) { if (this.deps.onNeed) { try { this.deps.onNeed(list); } catch {} } }
  of(list) {
    const out = [];
    for (const x of this.all) {
      if (x.on && !x.on()) { this.all.delete(x); continue; }
      if (x.list === list) out.push(x);
    }
    return out;
  }
  /** Connections of this list held here. */
  count(list) { return this.of(list).reduce((n, x) => n + x.n, 0); }
  /**
   * Is there room for `more` of these? (Not for a few seconds after something had to stop: whoever it was for may not have
   * said yet what they watch, and it would begin again in their place.) limit: what the account allows (0: not known, or no limit); used: as deps.used, when known better.
   */
  room(list, limit, more = 1, used = this.deps.used(list)) {
    if (!(limit > 0)) return true;
    return Date.now() - (this.gave.get(list) || 0) >= AFTER && used + this.count(list) + more <= limit;
  }
  /**
   * Room for one more of this kind, also in the place of what matters less: the subtitles somebody asked for before a
   * season being read for its intros. (Not in anybody's place just after something stopped, as above.) → it's there.
   */
  claim(list, limit, kind, used = this.deps.used(list)) {
    if (this.room(list, limit, 1, used)) return true;
    const more = this.of(list).reduce((n, x) => n + (ORDER[x.kind] >= ORDER[kind] || !x.stop ? x.n : 0), 0);
    if (Date.now() - (this.gave.get(list) || 0) < AFTER || used + more + 1 > limit) return false;
    this.giveWay(list, limit, used + 1);
    return true;
  }
  /** `used` connections are needed by people watching (the one about to start among them): what no longer fits stops. → how many did. */
  giveWay(list, limit, used) {
    if (!list) return 0;
    this._need(list);
    if (!(limit > 0)) return 0;
    let over = used + this.count(list) - limit, n = 0;
    if (over <= 0) return 0;
    for (const x of this.of(list).filter((y) => y.stop).sort((a, b) => (ORDER[a.kind] - ORDER[b.kind]) || (b.at - a.at))) {
      if (over <= 0) break;
      this.all.delete(x);
      over -= x.n; n++;
      this.gave.set(list, Date.now());
      try { x.stop(); } catch {}
    }
    return n;
  }
  /**
   * What's been got ready on the stream relay's shared connections (n: 0, as the relay counts those): its film keeps the
   * account's connection while something there still reads it. Somebody is about to watch something else (not k): it stops. (3.4.0)
   */
  clear(list, k) {
    let n = 0;
    for (const x of this.of(list)) if (x.n === 0 && x.k !== k && x.stop) { this.all.delete(x); n++; this.gave.set(list, Date.now()); try { x.stop(); } catch {} }
    return n;
  }
  /** Nobody watches this title any more: what's read of it for its viewer stops at once. */
  left(k) { for (const x of [...this.all]) if (x.k === k && x.viewer && x.stop) { this.all.delete(x); try { x.stop(); } catch {} } }
}

module.exports = { Held };
