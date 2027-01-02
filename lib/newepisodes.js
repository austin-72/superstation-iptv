'use strict';
/**
 * New episodes of the series people follow: which ones have come since they were last looked at, told once. (In server.js
 * until 3.4.0.) Looked at after each new catalogue, and once more a little later where a provider didn't answer.
 *
 * Kept for each series (shows-seen.json): { ad, eps, at }: when its provider says it last changed, as of the last
 * time every provider of it answered; the episodes known (ones once known stay known); when it was looked at }.
 */
const DAY = 86400e3;
const MANY = 40;            // more at once than this is a whole series listed again, not new episodes
const KNOWN_FOR = 2 * DAY;  // how old the episodes a series' page last showed may be, to tell what's new since then
const AGAIN = 10 * 60e3;    // where a provider didn't answer: once more after this, then twice as long, and so on
const TRIES = 5;            // …so many times, and no more until the next catalogue
const GIVE_UP = 8;          // one that never answers (in so many looks): the others' word is taken
const PAUSE = 800;          // between two series asked for
const SLOW = 20e3;          // what a slower copy's provider gets once another has answered

class NewEpisodes {
  /**
   * d: { store (JsonFile, { m }), catalog(), followers() → Map(series key → [profile ids]),
   *      has(pid, episode key) → it has been played there, tell(pid, show, episodes) → was it told,
   *      told(show, [profile ids it was told to], episodes), log, over(list) → its account has run out }
   */
  constructor(d) { this.d = d; this.busy = null; this.more = false; this.timer = null; this.tries = 0; this.tried = new Map(); /* series → looks in a row that not every provider answered */ this.pause = PAUSE; this.again = AGAIN; }

  get seen() { return this.d.store.data.m; }

  /** A new catalogue (or a provider's answer hoped for): looked at now, or once more after the look that's being done. */
  check(retry) {
    if (!retry) this.tries = 0;
    // (3.4.0: it was left out: several lists come in one after another, and what the last of them brought was told a day later.)
    if (this.busy) { this.more = true; return this.busy; }
    clearTimeout(this.timer);
    this.timer = null;
    const run = async () => {
      let left;
      do { this.more = false; left = await this._look(); } while (this.more);
      if (left && this.tries < TRIES) {
        this.timer = setTimeout(() => this.check(true).catch((e) => this.d.log('New episodes:', e.message)), this.again * 2 ** this.tries++);
        if (this.timer.unref) this.timer.unref();
      }
      return left;
    };
    this.busy = run().finally(() => { this.busy = null; });
    return this.busy;
  }

  /** → how many series couldn't be asked for completely. */
  async _look() {
    const cat = this.d.catalog(), seen = this.seen, followers = this.d.followers();
    const down = new Map(); // list → how many of its series it didn't answer for, in a row
    let left = 0;
    for (const [sk, pids] of followers) {
      const show = cat.get(sk);
      if (!show) continue;
      try { if (!(await this._one(cat, show, sk, pids, down))) left++; } catch (e) { left++; this.d.log(`New episodes of “${show.n}”: ${e.message}`); }
    }
    for (const k of Object.keys(seen)) if (!followers.has(k) && Date.now() - (seen[k].at || 0) > 200 * DAY) delete seen[k];
    this.d.store.save();
    return left;
  }

  /** One series. → whether that's done (false: to be asked for again). */
  async _one(cat, show, sk, pids, down) {
    const seen = this.seen, now = Date.now(), ad = show.ad || 0;
    let prev = seen[sk], eps, whole = true;
    if (show.xt && show.xt.kind === 'series') {
      // Xtream: the series list says when a series last changed; only then are its episodes asked for.
      if (prev && prev.ad && ad && ad <= prev.ad) return true;
      const from = (show.xts || [show.xt]).map((x) => x.l).filter((l) => !(this.d.over && this.d.over(l)));
      // (A provider that's down: not waited for again with every series of it.)
      if (from.length && from.every((l) => down.get(l) >= 3)) return false;
      const ask = async (maxAge) => {
        const said = { wait: from.some((l) => down.get(l) >= 3) ? 2500 : SLOW };
        try { return { list: await cat.episodes(sk, maxAge, said), said }; } catch (e) { said.whole = false; return { said, e }; } finally {
          for (const l of from) down.set(l, said.whole !== false || (said.out && !said.out.has(l)) ? 0 : (down.get(l) || 0) + 1);
          await new Promise((ok) => setTimeout(ok, this.pause));
        }
      };
      let r;
      if (!prev) {
        // The first look at it: what its page showed when somebody began it is what's known. (3.4.0: that was noted as if it
        // were today's: an episode that had come since, in the night after they began it, was never told of.)
        r = await ask(KNOWN_FOR);
        if (r.list && r.said.whole !== false && ad > r.said.at) { prev = { ad: 0, eps: r.list.map((e) => e.k) }; r = null; }
      }
      if (!r) r = await ask(0);
      // (3.4.0: not every provider answered — an older answer was given instead, or nothing. It was noted as today's all the
      // same: the new episode was told of when the next one came, a week later, or never.)
      const n = r.said.whole !== false ? 0 : (this.tried.get(sk) || 0) + 1;
      whole = !n || n >= GIVE_UP;
      if (whole) this.tried.delete(sk); else this.tried.set(sk, n);
      if (r.e) { if (whole && prev) { prev.ad = ad; prev.at = now; } return whole; }
      if (!whole && !prev) return false; // (nothing to compare with later: part of a series isn't all there was)
      eps = r.list;
    } else eps = (cat.shows.get(sk) || []).map((k) => cat.get(k)).filter(Boolean);

    const keys = eps.map((e) => e.k);
    if (!prev) { seen[sk] = { ad, eps: keys, at: now }; return true; }
    const known = new Set(prev.eps || []);
    const fresh = eps.filter((e) => !known.has(e.k));
    // (3.0.9: those known before stay known. An answer without them — one of the series' providers slow or down just
    // then — had them all announced as new the next time it was complete.)
    seen[sk] = { ad: whole ? ad : prev.ad || 0, eps: [...new Set((prev.eps || []).concat(keys))], at: now };
    if (fresh.length && fresh.length <= MANY) {
      const to = pids.filter((pid) => {
        // (3.4.0: not one this person has played already: its series' page showed it before this looked.)
        const his = fresh.filter((e) => !this.d.has(pid, e.k));
        return his.length && this.d.tell(pid, show, his);
      });
      if (to.length && this.d.told) this.d.told(show, to, fresh);
    }
    return whole;
  }

  /** Series with another key in the new catalogue (map: old → new): what's known of them goes along. (3.4.0) */
  moved(map, has) {
    let n = 0;
    if (!map || !map.size) return n;
    for (const [k, rec] of Object.entries(this.seen)) {
      if (rec.eps && rec.eps.some((e) => map.has(e))) { rec.eps = [...new Set(rec.eps.map((e) => map.get(e) || e))]; n++; }
      const to = map.get(k);
      if (!to || to === k || has(k)) continue;
      const there = this.seen[to];
      if (!there) this.seen[to] = rec;
      // (Put together with one that's known too: what either knew is known, and its episodes are asked for afresh.)
      else if (there.eps || rec.eps) { there.eps = [...new Set((there.eps || []).concat(rec.eps || []))]; there.ad = 0; }
      delete this.seen[k];
      n++;
    }
    if (n) this.d.store.save();
    return n;
  }
}

module.exports = { NewEpisodes };
