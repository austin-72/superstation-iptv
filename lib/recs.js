'use strict';
const fs = require('fs');
const path = require('path');
const { log, isGuestId, readText } = require('./util');
const { Tmdb } = require('./tmdb');
const { Taste, breather, sure, FLAG, THEME, GENRE, CAST, MAKER, TOPIC } = require('./taste');

const DAY = 86400e3;
const SEEDS = 25; // (titles watched that say what somebody likes; each is compared with every candidate)
const SUM = 0.6; // (what several of their titles say together, beside what one says)
const MADE = 2; // (how they're made: ones saved by another way of making them are made again)
const STALE = 3 * DAY; // (how old what's shown while new ones are made may be)
const SAME = 0.27, NEAR = 0.16; // (how alike counts as "points to it", and what may be in a "Because you watched" row)
const POOL = 10000; // (candidates: the best known and liked of what this person may see)
// What a channel's smart category says about somebody who watches it, in the genres films and series have.
const OF_CHANNEL = { 'g:sports': 't:sportsfilm', 'h:christmas': 'h:christmas', 'g:comedy': 'comedy', 'g:drama': 'drama', 'g:documentary': 'documentary', 'g:horror': 'horror', 'g:scifi': 'science fiction', 'g:western': 'western', 'g:crime': 'crime', 'g:action': 'action', 'g:romance': 'romance', 'g:kids': 'kids', 'g:animation': 'animation', 'g:reality': 'reality', 'g:history': 'history', 'g:music': 'music', 'g:family': 'family' };

const cap = (s) => s.replace(/(^|[\s-])(\S)/g, (m, a, c) => a + c.toUpperCase());
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** 0–1 for a number, the same for the same seed: dice(…) of the person and the day. */
const throwOf = (seed, n) => { let h = Math.imul(seed ^ n, 0x5bd1e995); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** 0–1, the same all day for the same thing. */
function dice(...what) { let h = 0x811c9dc5; for (const c of what.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }
/** For somebody nothing is known of yet: what everybody knows, and most like; more of these years than of old. (Without any ratings here: as good as it gets.) */
const known = (T, r) => 0.02 + 0.3 * T.worth[r] + 0.004 * T.fame[r] + (0.7 * clamp((T.fame[r] - 28) / 18, 0, 1) + 0.3 * clamp((T.good[r] - 6) / 2.4, 0, 1)) * (T.flags[r] & (FLAG.talk | FLAG.doc | FLAG.other) ? 0.3 : 1) * (0.75 + 0.25 * clamp((T.year[r] - 1970) / 45, 0, 1));
/** Christmas films from the middle of November until Boxing Day, Halloween's in October: at other times they wait. */
function season(t) { const d = new Date(t), m = d.getMonth() + 1, day = d.getDate(); return { xmas: (m === 11 && day >= 15) || (m === 12 && day <= 26), halloween: m === 10 }; }

/**
 * Recommendations, per profile, saved on disk (users/<id>.recs.json) and refreshed as the profile watches.
 *
 * What somebody watched says what they like: each title as much as they watched of it and how lately (a hundred episodes
 * more than one film, but not a hundred times), thumbs up and My List too; thumbs down and films given up after a few
 * minutes against. Every known and liked title they may see is compared with each of those (lib/taste.js), and TMDB's
 * "people who liked X also liked Y" and what others in the household watch are added. Titles shown again and again
 * without being opened make way for others, and each day is a little different from the last. The rows are then made one
 * after another, each varied in itself (one film of a series, not all one kind) and without what the ones before it show.
 * (3.2.0: before, it was one picture of everything watched, and nobody had a say in how well known a title is: a "10"
 * from three people came before what everybody knows.)
 */
class Recs {
  constructor({ dir, catalog, userdata, accounts, tmdb, about }) {
    this.dir = dir;
    this.catalog = catalog;
    this.userdata = userdata;
    this.accounts = accounts;
    this.tmdb = tmdb;
    this.taste = new Taste({ catalog, about });
    this.timers = new Map();
    this.running = new Map();
    // (3.0.10: let go of when nobody has needed it for ten minutes.)
    setInterval(() => { if (!this.running.size) this.taste.drop(); }, 5 * 60e3).unref();
  }

  file(pid) { return path.join(this.dir, `${pid}.recs.json`); }

  get(pid) {
    if (isGuestId(pid)) return (this.guestRecs && this.guestRecs.get(pid)) || null; // (a guest's: not on disk)
    try { return JSON.parse(readText(this.file(pid))); } catch { return null; }
  }
  /** A guest left: its recommendations go too. */
  forget(pid) { clearTimeout(this.timers.get(pid)); this.timers.delete(pid); if (this.guestRecs) this.guestRecs.delete(pid); }

  /** Something changed for this profile: recompute soon (debounced). */
  touch(pid, delay = 20000) {
    clearTimeout(this.timers.get(pid));
    this.timers.set(pid, setTimeout(() => { this.timers.delete(pid); this.compute(pid).catch((e) => log('Recommendations failed:', e.message)); }, delay));
  }

  async fresh(pid, maxAgeMs = 6 * 3600e3) {
    const r = this.get(pid);
    // (Also made under the limits this profile has now: an admin tightening its age limit, languages or adult setting —
    // or turning adult content off for everyone — mustn't leave it shown titles it may no longer see for six hours.)
    const prof = this.accounts.profile(pid);
    const sig = prof ? this.catalog.filterFor(prof).sig : '';
    const same = !!r && r.fsig === sig && r.made === MADE;
    if (same && r.version === this.catalog.version.split('.')[0] && Date.now() - r.at < maxAgeMs) return r;
    // (3.2.0: only a little old — the lists have come in again since, or it's the evening after: these at once, and new ones
    // worked out meanwhile for the next time Home asks, in five minutes. Working them out reads every title's story: some
    // seconds, for the first to open the app each day and for each person after every refresh of a list.)
    if (same && maxAgeMs && Date.now() - r.at < STALE) { if (!this.timers.has(pid) && !this.running.has(pid)) Tmdb.job(() => this.touch(pid, 3000)); return r; }
    // (3.2.0: none at all yet: at once, by what's known here, and again with what TMDB says of what they watched — that's two
    // requests for each title, a few a second, and Home had no picks until the last was in.)
    if (!r && this.tmdb && this.tmdb.enabled()) { const now = await this.compute(pid, { saved: true }); this.touch(pid, 1000); return now; }
    return this.compute(pid);
  }

  /** o.saved: with what's kept of TMDB's answers, without asking it anything. */
  async compute(pid, o = {}) {
    if (o.saved) return this._compute(pid, o); // (not behind one that's waiting for TMDB)
    if (this.running.has(pid)) return this.running.get(pid);
    const job = this._compute(pid).finally(() => { this.running.delete(pid); });
    this.running.set(pid, job);
    return job;
  }

  /**
   * What this profile has watched and what that says: { seeds: Map(key → { w: how much it says, at, watched }), seen: keys
   * not to offer, no: Map(key → how much against), chan: Map(genre or theme of the channels watched → how much) }.
   */
  _tastes(ud, now) {
    const cat = this.catalog, by = new Map(), chan = new Map(), seen = new Set(), no = new Map(), seeds = new Map();
    // (A series' episodes are only known once somebody has opened it since the server started: by the series they were
    // saved with. Before 3.2.0 everything watched of a series said nothing after a restart, and it was recommended.)
    const unit = (k, sk) => { const it = cat.get(k); if (it && it.t !== 'episode') return it; return cat.get((it && it.sk) || sk) || (it || null); };
    for (const h of ud.history) {
      const it = unit(h.k, h.sk);
      if (!it) continue;
      const age = Math.max(0, now - h.at) / DAY;
      if (it.t === 'live') { for (const c of it.sc || []) if (OF_CHANNEL[c]) chan.set(OF_CHANNEL[c], (chan.get(OF_CHANNEL[c]) || 0) + Math.pow(0.5, age / 30) * Math.min(1, (h.s || 0) / 1800)); continue; }
      if (it.t !== 'movie' && it.t !== 'show') continue;
      let x = by.get(it.k);
      if (!x) by.set(it.k, (x = { it, at: h.at, eps: new Set(), s: 0, part: 0, n: 0 }));
      x.at = Math.max(x.at, h.at); x.s += h.s || 0; x.n++; x.eps.add(h.k);
      const p = ud.progress[h.k];
      x.part = Math.max(x.part, p && p.w ? 1 : p && p.d ? p.p / p.d : 0);
    }
    for (const [k, p] of Object.entries(ud.progress)) { const it = unit(k, p.sk); if (it) seen.add(it.k); }
    for (const [k, x] of by) {
      const age = Math.max(0, now - x.at) / DAY, late = 0.15 + 0.85 * Math.pow(0.5, age / 60);
      seen.add(k);
      let w;
      if (x.it.t === 'show') w = x.eps.size < 2 && x.part < 0.25 && x.s < 600 ? (age > 1.5 ? -0.2 : 0.1) : 0.4 + 0.4 * Math.log2(1 + x.eps.size);
      else { const f = Math.max(x.part, Math.min(1, x.s / 5000)); w = f >= 0.6 ? 1 : f >= 0.2 ? 0.5 : age > 1.5 ? -0.3 : 0.1; } // (given up after a few minutes, and not gone back to: not to their liking)
      if (w < 0) no.set(k, -w * late); else seeds.set(k, { w: w * late, at: x.at, watched: true });
    }
    const add = (k, w, watched) => { const it = unit(k); if (!it || (it.t !== 'movie' && it.t !== 'show')) return; seen.add(it.k); const s = seeds.get(it.k); if (s) { s.w += w; s.watched = s.watched || watched; } else seeds.set(it.k, { w, at: 0, watched }); };
    for (const [k, v] of Object.entries(ud.ratings)) { if (v > 0) { no.delete(k); add(k, 0.9, true); } else if (v < 0) { const it = unit(k); if (it) { seen.add(it.k); seeds.delete(it.k); no.set(it.k, 1); } } }
    ud.list.slice(0, 200).forEach((k, i) => add(k, i < 40 ? 0.3 : 0.1, false));
    for (const k of ud.hidden) { seen.add(k); if (seeds.has(k)) seeds.get(k).w *= 0.3; else if (!no.has(k)) no.set(k, 0.3); } // ("Not interested": a little against)
    return { seeds, seen, no, chan };
  }

  /**
   * Every title this person may see and hasn't yet, scored: { T, cand: rows, score, liking (0–1), worth…, like: what they
   * watched, compared with each }.
   */
  async _score(pid, profile, breath, o = {}) {
    const cat = this.catalog, ud = this.userdata.of(pid).data, now = Date.now();
    const { seeds, seen, no, chan } = this._tastes(ud, now);
    const list = [...seeds.entries()].filter(([, s]) => s.w > 0).sort((a, b) => b[1].w - a[1].w).slice(0, SEEDS);

    // TMDB: what people who liked those also liked.
    const said = new Map(); // seed → [{ k, w }]
    let down = !!o.saved; // TMDB isn't answering (saved: or isn't to be asked, only what's kept from before)
    if (this.tmdb && this.tmdb.enabled()) {
      let stop = false;
      for (let i = 0, n = 1; i < list.length && !stop; i += n) {
        n = i < 2 ? 1 : 5;
        // (3.0.9: once it has failed twice in a row, only what's kept from before. Each of 25 titles waited out its own
        // pause and time limit: recommendations came after one to four minutes, or never, while TMDB was down.)
        down = down || this.tmdb.trouble > 1;
        // (3.2.0: after two of them, five at a time. What's kept from before is there at once either way; somebody's first took seconds.)
        await Promise.all(list.slice(i, i + n).map(async ([k]) => {
          const it = cat.get(k), l = [];
          if (!it) return;
          let rel = [];
          try { rel = await this.tmdb.related(it, down ? { saved: true } : undefined); } catch (e) { if (/key/.test(e.message)) stop = true; }
          for (const r of rel) for (const ck of cat.findTitle(r.title, r.year, r.id)) { const c = cat.get(ck); if (c && c.k !== k && c.t === (r.type === 'tv' ? 'show' : 'movie')) l.push({ k: ck, w: r.w }); }
          said.set(k, l);
        }));
      }
    }

    // From here on with the titles as they are now (T), by their row in it.
    const T = await this.taste.ready();
    const filter = cat.filterFor(profile), langs = filter.langs || [], day = Math.floor((now - new Date(now).getTimezoneOffset() * 60e3) / DAY), when = season(now);
    // Films not to offer, by film: in every copy of them.
    const not = new Set();
    for (const k of [...seen, ...no.keys()]) { const r = T.row(k); if (r >= 0) not.add(T.film[r]); }
    // What others here watch.
    const house = new Map();
    for (const p of this.accounts.profiles) {
      if (p.id === pid) continue;
      const had = new Set();
      for (const h of this.userdata.of(p.id).data.history.slice(0, 300)) {
        const it = cat.get(h.k), r = T.row(it && it.t !== 'episode' ? h.k : (it && it.sk) || h.sk || h.k);
        if (r < 0 || had.has(T.film[r])) continue;
        had.add(T.film[r]);
        house.set(r, (house.get(r) || 0) + Math.pow(0.5, Math.max(0, now - h.at) / (30 * DAY)));
      }
      const w = breath(); if (w) await w;
    }

    // 1. The candidates: what this person may see and hasn't, once each, the best known and liked first.
    const { film, type, flags, worth } = T;
    const may = await this._mask(T, filter, breath);
    const copy = new Int32Array(T.films).fill(-1); // film → the copy to show
    for (let r = 0; r < T.n; r++) {
      if (!may[r] || flags[r] & FLAG.adult) continue; // (nothing for adults on a page everyone walks past)
      const f = film[r], c = copy[f];
      if (c < 0) copy[f] = r; else if (T.better(r, c, langs)) copy[f] = r;
      if (!(r & 1023)) { const w = breath(); if (w) await w; }
    }
    const hist = new Uint32Array(256);
    for (let f = 0; f < T.films; f++) { const r = copy[f]; if (r >= 0 && !not.has(f)) hist[(worth[r] * 255) | 0]++; }
    let least = 255; for (let n = 0; least > 0 && (n += hist[least]) < POOL; least--);
    const cand = [], at = new Map(); // at: row → place in cand
    const put = (r) => { if (r < 0 || at.has(r) || not.has(film[r])) return; at.set(r, cand.length); cand.push(r); };
    for (let f = 0; f < T.films; f++) { const r = copy[f]; if (r >= 0 && worth[r] * 255 >= least) put(r); }
    for (const l of said.values()) for (const x of l) { const r = T.row(x.k); if (r >= 0) put(copy[film[r]]); }
    for (const r of house.keys()) put(copy[film[r]]);
    const N = cand.length;

    // 2. How much each is to this person's liking: compared with every title that says something.
    const like = []; // { r, w, k, s: Float32Array(how alike, by candidate), title }
    const sum = new Float32Array(N), most = new Float32Array(N), from = new Uint8Array(N); // from: how many of their titles point to it
    const compare = async (r, lk, w, o = {}) => {
      const s = new Float32Array(N);
      if (r >= 0) T.near(r, cand, s); else for (let i = 0; i < N; i++) s[i] = T.alike(lk, cand[i]);
      { const b = breath(); if (b) await b; }
      if (r >= 0) for (let i = 0; i < N; i++) { const c = cand[i]; if (T.group[c] === T.group[r]) s[i] += 0.15; if (s[i] > 0.05) s[i] *= T.fits(r, c); }
      if (o.said) for (const x of o.said) { const q = T.row(x.k), i = q >= 0 ? at.get(copy[film[q]]) : undefined; if (i !== undefined) s[i] += 0.4 * x.w * sure(s[i]); }
      for (let i = 0; i < N; i++) { const a = s[i]; if (a < 0.08) continue; const v = w * a * Math.sqrt(a); sum[i] += v; if (v > most[i]) most[i] = v; if (a >= SAME && r >= 0) from[i]++; }
      { const b = breath(); if (b) await b; }
      return s;
    };
    for (const [k, s] of list) { const r = T.row(k); if (r < 0) continue; like.push({ k, r, w: s.w, at: s.at, watched: s.watched, s: await compare(r, null, s.w, { said: said.get(k) }) }); }
    // (Interests picked in the profile, and what the channels they watch show: as if they had watched something of it.)
    const more = [];
    for (const g of profile.interests || []) more.push([[[g.toLowerCase(), GENRE, 1]], 0.7]);
    const chans = [...chan.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), cmax = chans.length ? chans[0][1] : 0;
    for (const [c, w] of chans) if (cmax > 0.5) more.push([c === 't:sportsfilm' ? [[c, THEME, 1], ['sport', TOPIC, 1]] : [[c, c[1] === ':' ? THEME : GENRE, 1]], (0.6 * w) / cmax]);
    for (const [l, w] of more) { const lk = T.likeOf(l); if (lk) await compare(-1, lk, w); }
    // What they didn't like, against.
    for (const [k, w] of [...no.entries()].reverse().sort((a, b) => b[1] - a[1]).slice(0, 16)) { // (thumbs down first, the latest of them)
      const r = T.row(k); if (r < 0) continue;
      const near = T.near(r, cand, new Float32Array(N));
      for (let i = 0; i < N; i++) { const c = cand[i], same = T.group[c] === T.group[r], a = (near[i] > 0.2 ? near[i] * T.fits(r, c) : 0) + (same ? 0.4 : 0); if (a > 0.25) sum[i] -= w * (a - 0.1); }
      const b = breath(); if (b) await b;
    }
    const says = like.length + more.length;
    let peak = 0;
    const liking = new Float32Array(N);
    for (let i = 0; i < N; i++) { const v = Math.max(0, says ? most[i] + SUM * Math.max(0, sum[i] - most[i]) - Math.max(0, -sum[i]) : 1); liking[i] = v; if (v > peak) peak = v; }

    // 3. The score: to their liking, worth it, in season, not shown too often already; and a little different every day.
    const imp = ud.impressions || {}, groupAt = new Map();
    for (const x of like) if (x.watched && !type[x.r]) groupAt.set(T.group[x.r], Math.max(groupAt.get(T.group[x.r]) || 0, T.year[x.r]));
    const next = new Map(); // a film series they've begun: the part after the last one seen; one they haven't: its first
    for (const c of cand) { if (type[c]) continue; const g = T.group[c], y = T.year[c], last = groupAt.get(g) || 0; if (!y || y < last || worth[c] < 0.35) continue; const b = next.get(g); if (b === undefined || y < T.year[b]) next.set(g, c); }
    if (peak) for (let i = 0; i < N; i++) liking[i] /= peak;
    const score = new Float32Array(N), today = Math.floor(dice(pid, day) * 2 ** 31);
    for (let i = 0; i < N; i++) {
      const c = cand[i], fl = flags[c]; let s = says ? (0.04 + liking[i]) * (0.1 + worth[c]) : known(T, c);
      if (T.good[c] < 6.2) s *= clamp(0.4 + (T.good[c] - 4.8) * 0.43, 0.3, 1); // (few enjoy a bad film because it's like a good one)
      if (fl & (FLAG.xmas | FLAG.halloween | FLAG.cam | FLAG.short | FLAG.other | FLAG.unrated) || !(fl & FLAG.picture)) {
        if (fl & FLAG.xmas && !when.xmas) s *= 0.15;
        if (fl & FLAG.halloween && !when.halloween && !(fl & FLAG.horror)) s *= 0.4;
        if (fl & FLAG.cam) s *= 0.4;
        if (fl & FLAG.short) s *= 0.4;
        if (fl & FLAG.other && !says) s *= 0.2;
        if (fl & FLAG.unrated) s *= 0.6;
        if (!(fl & FLAG.picture)) s *= 0.7;
      }
      if (may[c] === 1) s *= 0.7;
      if (!type[c] && next.has(T.group[c]) && next.get(T.group[c]) !== c) s *= 0.7;
      score[i] = s * (0.88 + 0.24 * throwOf(today, film[c]));
    }
    for (const [r, h] of house) { const i = at.get(copy[film[r]]); if (i !== undefined) score[i] *= 1 + (says ? 0.05 : 0.3) * Math.log1p(h); }
    // (How often each was shown without being opened: lib/userdata.js impressions.)
    const shown = new Map();
    for (const k in imp) { const r = T.row(k), i = r >= 0 ? at.get(copy[film[r]]) : undefined; if (i !== undefined && !shown.has(i)) { shown.set(i, imp[k]); score[i] /= 1 + 0.05 * imp[k]; } }
    { const b = breath(); if (b) await b; }
    return { T, now, day, when, filter, langs, down, not, may, house, copy, cand, at, like, says, from, liking, score, groupAt, shown, today, seeds: list.length };
  }

  async _compute(pid, o = {}) {
    const t0 = Date.now();
    const profile = this.accounts.profile(pid);
    if (!profile) return null;
    const cat = this.catalog, breath = breather();
    const { T, now, day, when, filter, down, not, house, copy, cand, at, like, says, from, liking, score, groupAt, shown, today, seeds: seedsN } = await this._score(pid, profile, breath, o);
    const { film, type, flags, worth } = T, N = cand.length;

    // 4. The rows.
    const used = new Map(); // film → how many rows show it (near their start)
    const alike = (a, b) => T.near(a, [b], [0])[0];
    const pick = (list, n, o) => this._pick(T, cand, groupAt, list, n, o);
    const show = (rows, n = 10) => { for (const r of rows.slice(0, n)) used.set(film[r], (used.get(film[r]) || 0) + 1); return rows.map((r) => T.keys[r]); };
    // (Only the best are put in order, not all 14,000 of them: the best thousand, and what a row asks for besides.)
    const least = N > 1000 ? Float32Array.from(score).sort()[N - 1000] : 0, every = [];
    for (let i = 0; i < N; i++) if (score[i] > 0 && score[i] >= least) every.push([i, score[i]]);
    every.sort((a, b) => b[1] - a[1]);
    const wt = [0, 0]; for (const x of like) wt[type[x.r]] += x.w;
    const top = pick(every, 30, { of: 260, begun: true, vary: says ? 0.45 : 0.8, shows: says ? clamp(wt[1] / (wt[0] + wt[1] || 1), 0.25, 0.75) : 0.45 });
    const topKeys = show(top, 12);
    { const b = breath(); if (b) await b; }

    const rows = [];
    const nameOf = (x) => (cat.get(x.k) || {}).n || '';
    // "Because you watched…": of what they watched lately and most, a few unlike each other, not the same ones every day.
    const seedsNow = like.filter((x) => x.watched && x.w > 0).map((x) => [x, x.w * (0.6 + 0.8 * throwOf(today ^ 7, film[x.r])) * (x.at && now - x.at < 5 * DAY ? 1.4 : 1) * (flags[x.r] & FLAG.xmas && !when.xmas ? 0.3 : 1)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    const chosen = [];
    for (const x of seedsNow) {
      if (rows.length >= 4) break;
      if (chosen.some((y) => T.group[y.r] === T.group[x.r] || alike(y.r, x.r) > 0.45)) continue;
      const best = [];
      let hi = 0;
      for (let i = 0; i < N; i++) {
        const c = cand[i];
        if (type[c] !== type[x.r] || x.s[i] < NEAR) continue;
        const s = x.s[i] * (0.15 + worth[c]) * (used.has(film[c]) ? 0.35 : 1) * (score[i] > 0 ? 1 : 0.3) * clamp(0.4 + (T.good[c] - 4.8) * 0.43, 0.3, 1) / (1 + 0.04 * (shown.get(i) || 0)) * (flags[c] & FLAG.xmas && !when.xmas ? 0.2 : 1) * (flags[c] & FLAG.cam ? 0.4 : 1) * (0.94 + 0.12 * throwOf(today + x.r, film[c]));
        if (s > hi && T.group[c] !== T.group[x.r]) hi = s; // (the other films of its series are far more like it than anything else)
        best.push([i, s]);
      }
      const keys = pick(best.filter((y) => y[1] > hi * 0.3), 20, { of: 60, vary: 0.25, group: 2 });
      { const b = breath(); if (b) await b; }
      if (keys.length < clamp(N / 12, 3, 8)) continue;
      chosen.push(x);
      rows.push({ id: 'because:' + x.k, title: `Because you watched ${nameOf(x)}`, seed: x.k, keys: show(keys) });
    }
    // What several of the things they watched point to.
    const multi = every.filter(([i]) => from[i] >= 2).map(([i, s]) => [i, s * Math.sqrt(from[i]) * (used.has(film[cand[i]]) ? 0.5 : 1)]);
    if (multi.length >= 4 && like.length > 1) {
      const keys = pick(multi, 20, { of: 120, vary: 0.35, group: 2 }), tally = new Map();
      for (const c of keys) for (const x of like) if (x.watched && x.s[at.get(c)] >= SAME) tally.set(x, (tally.get(x) || 0) + x.s[at.get(c)]);
      const names = [...tally.entries()].sort((a, b) => b[1] - a[1]), two = names.slice(0, 1); // (two that aren't of one series)
      for (const y of names) if (two.length < 2 && T.group[y[0].r] !== T.group[two[0][0].r]) two.push(y);
      if (keys.length >= clamp(N / 12, 4, 8) && two.length > 1) rows.unshift({ id: 'mix:all', title: `Because you watched ${two.map(([x]) => nameOf(x)).join(', ')}${tally.size > 2 ? ' and more' : ''}`, keys: show(keys), seeds: [...tally.keys()].slice(0, 6).map((x) => x.k) });
    }

    // The people behind what they like: actors and directors in several of their titles (of different film series).
    const people = (field, kind, first, limit) => {
      const w = new Map();
      for (const x of like) {
        const it = cat.get(x.k); let pos = 0;
        for (const raw of String((it && it[field]) || '').split(',').slice(0, first)) {
          const nm = raw.trim(), id = nm.toLowerCase(); pos++;
          if (!nm) continue;
          let p = w.get(id); if (!p) w.set(id, (p = { id, name: nm, kind, field, w: 0, films: new Set(), groups: new Set() }));
          if (!p.films.has(film[x.r])) { p.films.add(film[x.r]); p.groups.add(T.group[x.r]); p.w += x.w / Math.sqrt(pos); }
        }
      }
      return [...w.values()].filter((p) => p.films.size >= 2).sort((a, b) => b.groups.size - a.groups.size || b.w - a.w).slice(0, limit * 3);
    };
    const others = [];
    for (const [ps, min, limit] of [[people('cast', CAST, 4, 2), 4, 2], [people('dir', MAKER, 2, 1), 3, 1]]) {
      let n = 0;
      for (const p of ps) {
        if (n >= limit) break;
        const l = [];
        for (const r0 of T.with(p.name, p.kind)) { const i = at.get(copy[film[r0]]); if (i !== undefined && !l.some((y) => y[0] === i) && String((T.item(cand[i]) || {})[p.field] || '').toLowerCase().includes(p.id)) l.push([i, (0.3 + worth[cand[i]]) * (0.5 + liking[i]) * (used.has(film[cand[i]]) ? 0.7 : 1)]); }
        const well = l.filter(([i]) => worth[cand[i]] > 0.35);
        const keys = pick(well.length >= Math.max(min, 6) ? well : l, 20, { vary: 0.1, group: 3 });
        if (keys.length < min) continue;
        n++;
        others.push(p.field === 'cast' ? { id: 'cast:' + p.id, title: `More with ${p.name}`, keys: show(keys) } : { id: 'dir:' + p.id, title: `Directed by ${p.name}`, keys: show(keys) });
      }
    }
    rows.push(...others);
    { const b = breath(); if (b) await b; }

    // Their genres: the ones they watch more than there is of them (everybody watches some drama).
    const gw = new Map(); let gsum = 0;
    for (const x of like) { const it = cat.get(x.k), l = (it && it.gn) || []; gsum += x.w; for (const g of l) gw.set(g.toLowerCase(), (gw.get(g.toLowerCase()) || 0) + x.w); }
    for (const g of profile.interests || []) { gw.set(g.toLowerCase(), (gw.get(g.toLowerCase()) || 0) + 1.2); gsum += 0.6; }
    const best = [...gw.entries()].map(([g, w]) => [g, (w / (gsum || 1)) / Math.sqrt(T.shareOf(g) + 0.02), w / (gsum || 1)]).filter((x) => x[2] >= 0.2 && x[1] > 0.6 && x[0] !== 'tv movie').sort((a, b) => b[1] - a[1]).slice(0, 3);
    const isOf = (c, g) => ((T.item(c) || {}).gn || []).some((y) => y.toLowerCase() === g);
    let left = null; // (every title, in order: only when the best thousand haven't enough of one)
    for (const [g] of best) {
      const find = (l) => { const got = []; for (const x of l) { if (got.length >= 90) break; const c = cand[x[0]]; if (!used.has(film[c]) && isOf(c, g)) got.push(x); } return got; };
      let l = find(every);
      if (l.length < 40 && N > every.length) l = find(left || (left = Array.from(score, (s, i) => [i, s]).sort((a, b) => b[1] - a[1])));
      const keys = pick(l, 18, { of: 90, vary: 0.4 });
      { const b = breath(); if (b) await b; }
      if (keys.length >= 5) rows.push({ id: 'genre:' + g, title: `${cap(g)} picks for you`, keys: show(keys) });
    }

    // Popular in the household.
    const hh = [...house.entries()].map(([r, w]) => [copy[film[r]], w]).filter(([r]) => r >= 0 && !not.has(film[r])).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([r]) => T.keys[r]);
    const hero = topKeys.find((k) => { const it = cat.get(k); return it && (it.bd || it.logo); }) || topKeys[0] || null;
    // (Without TMDB: made again in half an hour, not in six.)
    const out = { at: Date.now() - (down ? 5.5 * 3600e3 : 0), made: MADE, version: cat.version.split('.')[0], top: topKeys, rows, household: hh, hero, seeds: seedsN, ms: Date.now() - t0, fsig: filter.sig };
    if (isGuestId(pid) && !this.accounts.profile(pid)) return out; // (the guest left while this was worked out: not kept)
    if (isGuestId(pid)) (this.guestRecs || (this.guestRecs = new Map())).set(pid, out);
    else fs.writeFileSync(this.file(pid), JSON.stringify(out));
    return out;
  }

  /**
   * The best n of these ([[place in cand, score]], any order), each unlike the ones before it. o.vary: how much that
   * counts; o.group: how many of one film series; o.shows: about which part of them are series.
   */
  _pick(T, cand, groupAt, from0, n, o = {}) {
    const type = T.type, near = new Float32Array(300);
    const pool = from0.filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, o.of || 160), out = [], groups = new Map();
    if (!pool.length) return [];
    const top = pool[0][1], left = pool.map(([i, s]) => ({ c: cand[i], v: s / top, m: 0 }));
    let shows = 0, begun = 0;
    while (out.length < n && left.length) {
      let bi = -1, bv = -Infinity;
      for (let j = 0; j < left.length; j++) {
        const x = left[j];
        let v = x.v - (o.vary === undefined ? 0.5 : o.vary) * x.m;
        if (o.shows !== undefined && out.length) v += 0.35 * (type[x.c] ? o.shows - shows / out.length : shows / out.length - o.shows);
        if (o.begun && groupAt.has(T.group[x.c])) v -= 0.16 * begun; // (not one follow-up after another of what they've seen)
        if (v > bv) { bv = v; bi = j; }
      }
      const x = left.splice(bi, 1)[0], g = T.group[x.c], had = groups.get(g) || 0;
      if (had >= (o.group || 1)) continue;
      groups.set(g, had + 1);
      if (type[x.c]) shows++;
      if (groupAt.has(T.group[x.c])) begun++;
      out.push(x.c);
      T.near(x.c, left.map((y) => y.c), near);
      for (let j = 0; j < left.length; j++) if (near[j] > left[j].m) left[j].m = near[j];
    }
    return out;
  }

  /**
   * Something for several people: what all of them may see, nobody has seen, and everybody would like — the least keen
   * one counts most. (With what TMDB has said before: somebody is waiting.) → { keys, common: how many of them suit everyone }.
   */
  async group(ids, may) {
    const breath = breather(), each = [];
    for (const id of ids) { const p = this.accounts.profile(id); if (p) each.push(await this._score(id, p, breath, { saved: true })); }
    // (The catalogue changed in the middle of it: those worked out before are done again.)
    const T = each[each.length - 1].T;
    for (let i = 0; i < each.length; i++) if (each[i].T !== T) each[i] = await this._score(ids[i], this.accounts.profile(ids[i]), breath, { saved: true });
    if (each.some((x) => x.T !== T)) return { keys: [], common: 0 };
    const seen = new Set(), film = new Map(); // film → { r: row, l: [how much each likes it], s }
    for (const x of each) for (const f of x.not) seen.add(f);
    each.forEach((x, n) => x.cand.forEach((r, i) => {
      const f = T.film[r]; if (seen.has(f)) return;
      let m = film.get(f); if (!m) film.set(f, (m = { r, l: new Array(each.length).fill(0), s: 0 }));
      // (How they'd like it, by where it stands among the rest: somebody who has watched one film likes nothing much, by the numbers.)
      m.l[n] = x.says ? x.liking[i] : 0.35; m.s += x.score[i] / each.length;
    }));
    const cand = [], list = []; let common = 0;
    for (const m of film.values()) {
      const it = T.item(m.r); if (!it || !may(it)) continue;
      const min = Math.min(...m.l), mean = m.l.reduce((a, b) => a + b, 0) / m.l.length;
      if (min >= 0.12 && T.worth[m.r] > 0.4) common++;
      list.push([cand.length, (0.02 + min * 0.85 + mean * 0.15) * (0.1 + T.worth[m.r]) * (m.s > 0 ? 1 : 0.3) * (T.good[m.r] < 6 ? 0.6 : 1) * (T.flags[m.r] & FLAG.xmas && !each[0].when.xmas ? 0.15 : 1) * (T.flags[m.r] & (FLAG.cam | FLAG.short) ? 0.4 : 1)]);
      cand.push(m.r);
    }
    const w = breath(); if (w) await w;
    return { keys: this._pick(T, cand, new Map(), list, 40, { of: 250, vary: 0.35 }).map((r) => T.keys[r]), common };
  }

  /** What to ask somebody new about ("What do you like?"): what nearly everybody knows, of every kind, one of each series. */
  async starters(profile, n = 48) {
    const T = await this.taste.ready(), may = await this._mask(T, this.catalog.filterFor(profile), breather()), best = new Map();
    for (let r = 0; r < T.n; r++) {
      if (!may[r] || T.flags[r] & (FLAG.adult | FLAG.cam | FLAG.short) || !(T.flags[r] & FLAG.picture)) continue;
      const s = known(T, r), had = best.get(T.group[r]); if (!had || s > had[1]) best.set(T.group[r], [r, s]);
    }
    const all = [...best.values()].sort((a, b) => b[1] - a[1]).slice(0, 1500), per = new Map(), out = [];
    for (const most of [3, 6, 60]) for (const [r] of all) { // (three of each genre first)
      if (out.length >= n) break;
      if (out.includes(r)) continue;
      const it = T.item(r), g = ((it && it.gn) || []).map((x) => T.type[r] + x).find((x) => (per.get(x) || 0) < most);
      if (!g) continue;
      per.set(g, (per.get(g) || 0) + 1); out.push(r);
    }
    return out.map((r) => T.keys[r]);
  }

  /** Which rows a profile may see (1), and which of those in its own languages (3): worked out once for each set of limits. */
  async _mask(T, filter, breath) {
    const id = filter.sig || filter;
    let m = T.masks.get(id);
    if (m) return m;
    const langs = new Set(filter.langs || []);
    m = new Uint8Array(T.n);
    for (let r = 0; r < T.n; r++) { const it = T.item(r); if (it && filter.test(it)) m[r] = !langs.size || !it.lg || !it.lg.length || it.lg.some((l) => langs.has(l)) ? 3 : 1; if (!(r & 255)) { const w = breath(); if (w) await w; } }
    if (T.masks.size > 20) T.masks.clear();
    T.masks.set(id, m);
    return m;
  }
}

module.exports = { Recs, dice, season };
