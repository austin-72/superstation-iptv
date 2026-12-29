'use strict';
/**
 * Titles alike: "More like this" on a title's page (lib/routes-p15.js), "movies like …" in search, and what's offered
 * when a film ends.
 *
 * For one title, or for a set of them (the page's "More" button: what is like the ones already shown), the films or
 * series here most like them: by what they're made of and how well known and liked they are (lib/taste.js), and TMDB's
 * own "recommended" and "similar" lists when TMDB is on (people who liked one also liked the other). Another copy of the
 * same title (another list, another language) shows once.
 */
const { breather, sure, P, FLAG } = require('./taste');

class Alike {
  /** { catalog: () => Catalog, recs: Recs (its taste), tmdb } */
  constructor({ catalog, recs, tmdb }) {
    this.catalog = catalog;
    this.recs = recs;
    this.tmdb = tmdb;
  }

  /**
   * seeds: [key]; o: { filter(it) → bool (what the profile may see), skip: [key] (already shown), n (how many),
   * langs: [the profile's languages], tmdbSeeds (how many seeds TMDB is asked about) }. → [key], the most alike first.
   */
  async of(seedKeys, o = {}) {
    const cat = this.catalog();
    const ask = [];
    if (!seedKeys || !seedKeys.length) return [];
    for (const k of seedKeys.slice(0, o.tmdbSeeds || 8)) { const it = cat.get(k); if (it && (it.t === 'movie' || it.t === 'show')) ask.push(it); }
    const lists = this.tmdb && this.tmdb.enabled && this.tmdb.enabled() && o.tmdb !== false ? await Promise.all(ask.map((s) => this.tmdb.related(s).catch(() => []))) : [];
    let T = await this.recs.taste.ready({ now: true });
    if (T.row(seedKeys[0]) < 0) T = await this.recs.taste.ready(); // (new since)
    const seeds = [];
    for (const k of seedKeys) { const r = T.row(k); if (r >= 0 && !seeds.includes(r)) seeds.push(r); }
    if (!seeds.length) return [];
    const type = T.type[seeds[0]], n = Math.max(1, Math.min(200, o.n || 60));
    // (The seeds themselves and what was already shown, in any of their copies, aren't offered.)
    const not = new Set(seeds.map((r) => T.film[r]));
    for (const k of o.skip || []) { const r = T.row(k); if (r >= 0) not.add(T.film[r]); }
    const said = new Map(); // row → how strongly TMDB says so
    lists.forEach((rel, i) => { for (const x of rel || []) if ((x.type === 'tv') === !!type) for (const k of cat.findTitle(x.title, x.year, x.id)) { const r = T.row(k); if (r >= 0) said.set(r, (said.get(r) || 0) + (x.w || 0) / ask.length); } });
    const like = T.like(seeds), one = seeds[0];
    const best = [];
    const breath = breather();
    let low = 0;
    for (let r = 0; r < T.n; r++) {
      if (!(r & 1023)) { const w = breath(); if (w) await w; }
      if (T.type[r] !== type || not.has(T.film[r])) continue;
      let s = T.alike(like, r) + (seeds.length === 1 && T.group[r] === T.group[one] ? P.fam : 0);
      const t = said.get(r);
      if (t) s += 0.5 * t * sure(s);
      if (s < 0.12) continue;
      if (seeds.length === 1) s *= T.fits(one, r);
      s *= T.worth[r];
      if (s <= low) continue;
      if ((o.filter && !(T.item(r) && o.filter(T.item(r)))) || (T.flags[r] & FLAG.adult && !(T.flags[one] & FLAG.adult))) continue;
      best.push({ r, s });
      // (Only the best few hundred are kept in mind.)
      if (best.length > n * 6 + 400) { best.sort((a, b) => b.s - a.s); best.length = n * 3 + 200; low = best[best.length - 1].s; }
    }
    best.sort((a, b) => b.s - a.s);
    const at = new Map(), out = [];
    for (const x of best) { const f = T.film[x.r], i = at.get(f); if (i === undefined) { if (out.length >= n) continue; at.set(f, out.length); out.push(x.r); } else if (T.better(x.r, out[i], o.langs)) out[i] = x.r; }
    // The other parts of its film series in their order, the next one first; four of them near the start, the rest further on.
    if (seeds.length === 1 && T.group[one]) {
      const is = (r) => T.group[r] === T.group[one], when = (r) => (T.year[r] < T.year[one] ? 1e4 : 0) + T.year[r];
      const parts = out.filter(is).sort((a, b) => when(a) - when(b)), places = out.map((r, i) => (is(r) ? i : -1)).filter((i) => i >= 0);
      places.forEach((i, n) => { out[i] = parts[n]; });
      const late = places.filter((i) => i < 16).slice(4).map((i) => out[i]);
      if (late.length && out.length > 16) { const rest = out.filter((r) => !late.includes(r)); rest.splice(16, 0, ...late); return rest.map((r) => T.keys[r]); }
    }
    return out.map((r) => T.keys[r]);
  }
}

module.exports = { Alike };
