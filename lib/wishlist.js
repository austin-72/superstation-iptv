'use strict';
/**
 * Each profile's Wishlist (films and series that aren't here yet, found on TMDB or in a list row), the series it
 * follows (or has muted) with the bell on the series page, and its alerts: "on your wishlist and now here",
 * "3 new episodes of X". Alerts wait in the profile's inbox (Messages → New for you) until they're read.
 * Kept in wishlist.json.
 */
const ForKids = require('./forkids');
const path = require('path');
const { JsonFile } = require('./store');
const { HttpError, uid } = require('./util');

const MAX_WISH = 500;
const MAX_ALERTS = 100;

class Wishlist {
  constructor(dataDir) {
    // profiles: pid → { wish: [{ id, t, n, y, tmdb, p, at, got, gotAt }], follow: [show keys], mute: [show keys], alerts: [...] }
    this.store = new JsonFile(path.join(dataDir, 'wishlist.json'), { profiles: {} });
  }

  of(pid) {
    const d = this.store.data.profiles;
    const p = d[pid] || (d[pid] = {});
    for (const k of ['wish', 'follow', 'mute', 'alerts']) if (!Array.isArray(p[k])) p[k] = [];
    return p;
  }
  has(pid) { return !!this.store.data.profiles[pid]; }
  pids() { return Object.keys(this.store.data.profiles); }
  forget(pid) { delete this.store.data.profiles[pid]; this.store.save(); }

  // ------------------------------------------------------------ wishlist
  /** { t: 'movie'|'show', n, y, tmdb?, p? } → the entry (an existing one when it's already there). */
  add(pid, e) {
    const t = e && (e.t === 'show' || e.t === 'tv') ? 'show' : 'movie';
    const n = String((e && e.n) || '').trim().slice(0, 200);
    if (!n) throw new HttpError(400, 'Which title?');
    const y = Math.max(0, Math.min(3000, parseInt(e.y, 10) || 0));
    const tmdb = /^\d+$/.test(String(e.tmdb || '')) ? String(e.tmdb) : '';
    const imdb = /^tt\d{5,10}$/.test(String(e.imdb || '')) ? String(e.imdb) : '';
    const p = this.of(pid);
    // (Two IMDb ids that differ are two titles, even with the same name: "Dune" 1984 and 2021 from an imported list
    // both matched an earlier "Dune" with no year, and the second was counted as already there.)
    const same = (x) => x.t === t && (tmdb && x.tmdb ? x.tmdb === tmdb : imdb && x.imdb ? x.imdb === imdb : x.n.toLowerCase() === n.toLowerCase() && (!y || !x.y || x.y === y));
    const have = p.wish.find(same);
    if (have) {
      // (The IMDb id an import brings is kept on the entry already there: it's matched by it when it arrives.)
      if (imdb && !have.imdb) { have.imdb = imdb; this.store.save(); }
      return have;
    }
    if (p.wish.length >= MAX_WISH) throw new HttpError(400, `Your wishlist is full (${MAX_WISH}). Remove a few first.`);
    const w = { id: uid(), t, n, y, at: Date.now() };
    if (tmdb) w.tmdb = tmdb;
    if (imdb) w.imdb = imdb; // (from an imported IMDb list: matched by it when it arrives)
    if (e.p && /^https:\/\/image\.tmdb\.org\//.test(String(e.p))) w.p = String(e.p).slice(0, 300);
    p.wish.unshift(w);
    this.store.save();
    return w;
  }

  /** Wishes still waiting that came without their TMDB number — from a file — and haven't been looked up lately. → [{ pid, w }] (3.4.0) */
  lacking(max = 500) {
    const out = [];
    for (const pid of this.pids()) for (const w of this.of(pid).wish) if (!w.tmdb && !w.got && !(w.asked > Date.now() - 30 * 86400e3) && out.length < max) out.push({ pid, w });
    return out;
  }

  remove(pid, id) {
    if (!this.has(pid)) return false; // (nothing to remove: no empty record made for it)
    const p = this.of(pid);
    const n = p.wish.length;
    p.wish = p.wish.filter((w) => w.id !== id);
    this.store.save();
    return p.wish.length !== n;
  }

  /**
   * Wished titles that are here now: match(entry) → key | null. Marks them and returns the newly arrived
   * [{ w, k }] for each profile: Map(pid → [...]).
   * here(key, pid): is that one there still? One that arrived and has gone again (away: since when) is looked for like the
   * rest: back under another name it was "Waiting" for good (3.4.0). Told of again only after three days without it.
   */
  arrivals(match, here = () => true) {
    let changed = false;
    const out = new Map();
    for (const pid of this.pids()) {
      const p = this.of(pid);
      for (const w of p.wish) {
        if (w.got && here(w.got, pid)) { if (w.away) { delete w.away; changed = true; } continue; }
        const k = match(w, pid);
        if (!k) { if (w.got && !w.away) { w.away = Date.now(); changed = true; } continue; }
        if (w.got) {
          const long = w.away && Date.now() - w.away > 3 * 86400e3;
          delete w.away;
          changed = true;
          if (!long) { w.got = k; continue; }
        }
        w.got = k;
        w.gotAt = Date.now();
        if (!out.has(pid)) out.set(pid, []);
        out.get(pid).push({ w, k });
      }
    }
    if (out.size || changed) this.store.save();
    return out;
  }

  // ------------------------------------------------------------ the bell on series pages
  /** on: true = follow, false = mute, null = back to automatic. */
  setFollow(pid, sk, on) {
    if (on !== true && on !== false && !this.has(pid)) return { follow: false, mute: false }; // (already automatic)
    const p = this.of(pid);
    p.follow = p.follow.filter((x) => x !== sk);
    p.mute = p.mute.filter((x) => x !== sk);
    if (on === true) p.follow.unshift(sk);
    if (on === false) p.mute.unshift(sk);
    p.follow = p.follow.slice(0, 500);
    p.mute = p.mute.slice(0, 500);
    this.store.save();
    return { follow: on === true, mute: on === false };
  }
  /**
   * Titles put together with another copy, or renamed, in the catalogue (map: old key → new key): the bells, the arrived
   * wishes and the alerts go along. (3.0.9: only the profile's own file did. A series followed with the bell, once put
   * in with another copy of it, was never announced again, and one that was muted was.)
   */
  migrateKeys(pid, map) {
    if (!this.has(pid) || !map || !map.size) return 0;
    const p = this.of(pid);
    let n = 0;
    const to = (k) => { const v = k && map.get(k); if (!v || v === k) return k; n++; return v; };
    for (const f of ['follow', 'mute']) if (p[f].some((k) => map.has(k))) p[f] = [...new Set(p[f].map(to))];
    for (const w of p.wish) if (w.got) w.got = to(w.got);
    for (const a of p.alerts) { a.k = to(a.k); if (Array.isArray(a.eps)) a.eps = a.eps.map(to); }
    if (n) this.store.save();
    return n;
  }
  follows(pid) { return this.has(pid) ? this.of(pid).follow : []; }
  muted(pid, sk) { return this.has(pid) && this.of(pid).mute.includes(sk); }

  // ------------------------------------------------------------ alerts (the inbox)
  /**
   * Adds an alert, or updates the unread one about the same title (so a series gets one alert, counting its new
   * episodes). a: { kind: 'wish'|'episode', k, title, body, i, n, eps } → the alert.
   */
  alert(pid, a, { seen = false } = {}) {
    const p = this.of(pid);
    const same = p.alerts.find((x) => x.k === a.k && x.kind === a.kind && !x.read);
    if (same) {
      if (a.kind === 'episode') { same.eps = [...new Set([...(same.eps || []), ...(a.eps || [])])].slice(-50); same.n = same.eps.length || (same.n || 1) + (a.n || 1); }
      same.title = a.kind === 'episode' && same.n > 1 && a.show ? `${same.n} new episodes of ${a.show}` : a.title;
      same.body = a.body || same.body;
      same.at = Date.now();
      same.seen = same.seen && seen;
      // (newest first)
      p.alerts = [same, ...p.alerts.filter((x) => x !== same)];
      this.store.save();
      return same;
    }
    const x = { id: uid(), kind: a.kind, k: a.k || '', title: String(a.title || '').slice(0, 200), body: String(a.body || '').slice(0, 300), at: Date.now(), read: false, seen: !!seen };
    if (a.i) x.i = String(a.i).slice(0, 500);
    if (a.n) x.n = a.n;
    if (a.eps) x.eps = a.eps.slice(-50);
    p.alerts.unshift(x);
    if (p.alerts.length > MAX_ALERTS) p.alerts.length = MAX_ALERTS;
    this.store.save();
    return x;
  }

  alerts(pid) { return this.has(pid) ? this.of(pid).alerts : []; }
  unread(pid) { return this.alerts(pid).filter((a) => !a.read).length; }

  /** ids: [..] or 'all'. */
  markRead(pid, ids) {
    let n = 0;
    for (const a of this.alerts(pid)) if (!a.read && (ids === 'all' || ids.includes(a.id))) { a.read = true; a.seen = true; n++; }
    if (n) this.store.save();
    return n;
  }
  /**
   * Something was played, or marked watched (keys; sk: their series): an alert about it has done its work. (3.4.0: the count
   * on the messages button stayed after the new episode was watched, until the alerts were opened.) → whether any changed.
   */
  played(pid, keys, sk) {
    let n = 0;
    for (const a of this.alerts(pid)) {
      if (a.read || (a.k !== sk && !keys.includes(a.k))) continue;
      if (a.kind === 'episode' && Array.isArray(a.eps)) {
        const left = a.eps.filter((k) => !keys.includes(k));
        if (left.length === a.eps.length) continue;
        a.eps = left;
        a.n = left.length;
        const m = /^(?:\d+ new episodes|New episode) of (.+)$/.exec(a.title);
        if (left.length && m) a.title = left.length > 1 ? `${left.length} new episodes of ${m[1]}` : `New episode of ${m[1]}`;
        if (!left.length) a.read = a.seen = true;
      } else a.read = a.seen = true;
      n++;
    }
    if (n) this.store.save();
    return n > 0;
  }
  /** The ones no device has shown yet (the profile wasn't online): shown once, next time the app opens. */
  takeUnseen(pid) {
    const out = this.alerts(pid).filter((a) => !a.seen && !a.read);
    for (const a of out) a.seen = true;
    if (out.length) this.store.save();
    return out;
  }
  removeAlert(pid, id) {
    if (!this.has(pid)) return;
    const p = this.of(pid);
    p.alerts = p.alerts.filter((a) => a.id !== id);
    this.store.save();
  }
}

/**
 * A title of TMDB's search that a kids profile may see: for the family or for children, and not horror,
 * crime, a thriller or war. (Genres by TMDB's numbers. Nothing else here says who it's for: its age rating isn't in a search's answer.)
 */
const forKids = (r) => {
  const g = (r && Array.isArray(r.genre_ids) ? r.genre_ids : []).map(Number);
  if (g.some((x) => [27, 53, 80, 10752, 10768].includes(x))) return false;
  // (3.2.0: a cartoon that isn't "Family" or "Kids" may be one for grown-ups: only when it's a children's one everybody knows.)
  const n = ForKids.plain(r.title || r.name || r.n);
  return !ForKids.isGrown(n) && (g.includes(10751) || g.includes(10762) || (g.includes(16) && ForKids.isKnown(n)));
};

module.exports = { Wishlist, forKids };
