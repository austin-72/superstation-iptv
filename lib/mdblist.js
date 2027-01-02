'use strict';
/**
 * Ratings from more places, and lists, from MDBList (mdblist.com, a free API key): IMDb, Rotten Tomatoes (critics and
 * audience), Metacritic, Letterboxd and others for a film or series, by its TMDB number; and the items of an MDBList
 * list, for Home rows (lib/homelists.js). 3.0.0.
 *
 *   media(type, tmdbId)        → { imdb, ratings: [{ src, value, votes, url }], at } — one title, for its page (cached a week)
 *   compactOf(type, tmdbId)    → { i, t } — IMDb ×10 and Rotten Tomatoes %, for sorting the catalogue (or null)
 *   fill(titles)               → the library's IMDb and Rotten Tomatoes ratings, 200 titles a request (batch look-up)
 *   listItems(ref)             → { name, entries } — ref: 'user/slug' or a list's number
 *   test()                     → { ok, limit, used } or { ok: false, error }
 *
 * The free key allows about 1000 requests a day: they're counted here (state in mdblist.json), and the library fill
 * stops well short of that, so title pages and lists always have some left. A 429 waits until the next day.
 */
const path = require('path');
const crypto = require('crypto');
const { JsonFile } = require('./store');
const { fetchAny } = require('./net');

const BASE = process.env.MDBLIST_BASE || 'https://api.mdblist.com'; // (another address: tests only)
const WEEK = 7 * 86400e3;
const DAY_LIMIT = 950;      // of the free 1000 a day: what this server lets itself use
const FILL_SHARE = 0.6;     // of that, what the library fill may use (the rest is for pages and lists)
const BATCH = 200;          // titles per bulk request
const FRESH = 21 * 86400e3; // a library rating is asked for again after this long
const SHORT = 10 * 60e3;    // a 429 that asks for less than this isn't the day's limit
const DOWN_WAIT = 3 * 60e3; // MDBList not answering (network, timeouts, 5xx): not asked again for this long

/** The names the household sees, in the order shown. */
const SOURCES = [
  ['imdb', 'IMDb'], ['tomatoes', 'Rotten Tomatoes'], ['popcorn', 'Audience'], ['metacritic', 'Metacritic'],
  ['letterboxd', 'Letterboxd'], ['tmdb', 'TMDB'], ['trakt', 'Trakt'], ['rogerebert', 'Roger Ebert'], ['myanimelist', 'MyAnimeList'],
];
const SRC_ALIASES = { tomatoesaudience: 'popcorn', audience: 'popcorn', mal: 'myanimelist', metacriticuser: '' };

const dayOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; };
const typeOf = (t) => (t === 'show' || t === 'tv' || t === 'series' ? 'show' : 'movie');

/** One rating as MDBList sends it → { src, value, votes, url } in the scale people know (IMDb 7.8, RT 92 %…), or null. */
function tidyRating(r) {
  if (!r || typeof r !== 'object') return null;
  let src = String(r.source || '').toLowerCase();
  if (src in SRC_ALIASES) src = SRC_ALIASES[src];
  if (!src || !SOURCES.some((s) => s[0] === src)) return null;
  let v = num(r.value);
  const score = num(r.score);
  if (v === null && score === null) return null;
  // (value is in the source's own scale; score is out of 100. A source without its own value: from the score.)
  // (In the scale web/js/title.js shows: TMDB's and Trakt's as a percentage — out of 10, "7.8%" was shown — MyAnimeList's
  // out of 10 and Roger Ebert's out of 4 — "78 out of 4" was shown.)
  if (v === null) v = src === 'imdb' || src === 'myanimelist' ? score / 10 : src === 'letterboxd' ? score / 20 : src === 'rogerebert' ? score / 25 : score;
  if (v <= 0) return null;
  // (MDBList gives Letterboxd's out of 10 — Letterboxd's own stars are out of 5, as people know them.)
  if (src === 'letterboxd' && v > 5) v = v / 2;
  if (src === 'imdb' || src === 'tmdb' || src === 'myanimelist') v = Math.round(v * 10) / 10;
  else if (src === 'letterboxd' || src === 'rogerebert') v = Math.round(v * 10) / 10;
  else v = Math.round(v);
  const votes = num(r.votes);
  const url = typeof r.url === 'string' && /^https:\/\//.test(r.url) ? r.url : '';
  return { src, value: v, votes: votes && votes > 0 ? Math.round(votes) : 0, url };
}

/** MDBList's own lists (GET /lists/official): their slugs, and what the household sees them called. */
const OFFICIAL = {
  trending: 'Trending', popular: 'Popular', 'most-watched-week': 'Most watched this week', 'most-watched': 'Most watched',
  anticipated: 'Most anticipated', 'justwatch-streaming-charts': 'Top on streaming', moviemeter: 'IMDb’s most popular',
};

/** A list's items as MDBList sends them (movies and shows, or one list) → [{ t, n, y, tmdb, imdb }] in its order. */
function entriesOf(j) {
  let items = Array.isArray(j) ? j : [].concat(j.movies || [], j.shows || []);
  // (In its order: rank — which starts at 0 on MDBList's own lists — else as sent.)
  const rk = (x, i) => { const n = Number(x && x.rank); return Number.isFinite(n) && x.rank !== null && x.rank !== '' ? n : 1e9 + i; };
  items = items.map((x, i) => [x, rk(x, i)]).sort((a, b) => a[1] - b[1]).map((p) => p[0]);
  const entries = [];
  for (const x of items) {
    if (!x || typeof x !== 'object') continue;
    const mt = String(x.mediatype || x.media_type || x.type || '').toLowerCase();
    const t = mt === 'show' || mt === 'tv' ? 'show' : 'movie';
    const tmdb = x.tmdb_id || x.tmdbid || (x.ids && x.ids.tmdb) || x.id;
    const imdb = x.imdb_id || x.imdbid || (x.ids && x.ids.imdb) || '';
    const e = { t, n: String(x.title || '').slice(0, 200), y: Number(x.release_year || x.year) || 0 };
    if (tmdb && /^\d+$/.test(String(tmdb))) e.tmdb = String(tmdb);
    if (typeof imdb === 'string' && /^tt\d+$/.test(imdb)) e.imdb = imdb;
    if (e.n || e.tmdb || e.imdb) entries.push(e);
    if (entries.length >= 1000) break;
  }
  return entries;
}

/**
 * A list's answer that isn't a list: MDBList can answer 200 with { error: '…' } (a bad key, a list it won't show), or
 * with something else entirely. Read as a list it had no titles, and the copy kept of the list was replaced by an
 * empty one — the row vanished from Home until the next day's fetch. Thrown instead, so the last copy stays.
 */
function listError(j) {
  if (Array.isArray(j)) return;
  if (!j || typeof j !== 'object') throw new Error('MDBList sent an answer that wasn’t a list');
  if (j.error && !Array.isArray(j.movies) && !Array.isArray(j.shows)) throw new Error(`MDBList: ${String(j.error).slice(0, 160)}`);
}

/** An answer about a title that isn't one: an error said with status 200, or something else entirely. (One without ratings is fine.) */
function notOne(j) {
  if (j && typeof j === 'object' && !Array.isArray(j)) { if (!j.error) return; throw new Error(`MDBList: ${String(j.error).slice(0, 160)}`); }
  throw new Error('MDBList sent an answer that wasn’t a list');
}

class MdbList {
  /** deps: { dataDir, getKey() → the API key ('' when none), fetch (tests), log } */
  constructor({ dataDir, getKey, fetch, log }) {
    this.getKey = getKey;
    this.fetch = fetch || fetchAny;
    this.log = log || (() => {});
    // m: 'movie:123' → { imdb, r: [[src, value, votes, url]], at }; c: 'movie:123' → [imdb×10, rt%, at];
    // day/used: requests today; pause: no requests before this (a 429); bulkOff: the bulk endpoint refused (until)
    this.store = new JsonFile(path.join(dataDir, 'mdblist.json'), { m: {}, c: {}, day: '', used: 0, pause: 0, bulkOff: 0, err: '' }, { delay: 3000, background: true });
    this.filling = null;
    // MDBList not answering (network, timeouts, 5xx): no request before this (in memory only). Without it every title
    // page opened asked again, waited up to 15 s for a service that's down, and spent the day's requests on it.
    this.downUntil = 0;
    this.status = { running: false, done: 0, total: 0, at: 0, error: '' };
  }

  enabled() { return !!this.getKey(); }
  get data() { return this.store.data; }

  // ------------------------------------------------------------ the day's requests
  used() { return this.data.day === dayOf() ? this.data.used : 0; }
  left(share = 1) { return Math.max(0, Math.floor(DAY_LIMIT * share) - this.used()); }
  _count() {
    const d = dayOf();
    if (this.data.day !== d) { this.data.day = d; this.data.used = 0; }
    this.data.used++;
    this.store.save();
  }

  /** What was noted is of one key: a new one (a paid one, or because the old one was used up) starts afresh. (It was
      told "it carries on tomorrow" by the server itself, without MDBList being asked.) */
  _keyIs(key) {
    const kid = crypto.createHash('sha256').update(key).digest('hex').slice(0, 10), d = this.data;
    if (d.kid === kid) return;
    if (d.kid) { d.pause = 0; d.bulkOff = 0; d.used = 0; d.err = ''; this.downUntil = 0; }
    d.kid = kid;
    this.store.save();
  }

  /** One request: → the answer's JSON. Throws a short message the admin can read. */
  async _req(p, { method = 'GET', body, params, force = false } = {}) {
    const key = this.getKey();
    if (!key) throw new Error('No MDBList key');
    this._keyIs(key);
    // (force: the admin's "test the key" asks anyway.)
    if (!force && Date.now() < this.downUntil) throw new Error('MDBList isn’t answering just now: it is asked again in a few minutes');
    if (Date.now() < (this.data.pause || 0)) throw new Error(this.data.pause - Date.now() < SHORT ? 'MDBList isn’t answering just now: it is asked again in a few minutes' : 'MDBList asked to wait (its daily limit): it carries on tomorrow');
    if (this.left() <= 0) throw new Error('This server’s MDBList requests for today are used up: it carries on tomorrow');
    const q = new URLSearchParams(params || {});
    q.set('apikey', key);
    this._count();
    let res;
    try {
      res = await this.fetch(`${BASE}${p}?${q}`, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
    } catch (e) { this.downUntil = Date.now() + DOWN_WAIT; throw new Error(`MDBList didn’t answer (${(e.cause && e.cause.code) || e.message})`); }
    this.downUntil = res.status >= 500 ? Date.now() + DOWN_WAIT : 0;
    if (res.status === 401 || res.status === 403) {
      let msg = '';
      try { const j = await res.json(); msg = (j && (j.error || j.message)) || ''; } catch {}
      const e = new Error(/key/i.test(msg) || res.status === 401 ? 'MDBList rejected the API key' : `MDBList refused (${msg || 'HTTP ' + res.status})`);
      e.status = res.status;
      throw e;
    }
    if (res.status === 429) {
      try { await res.body?.cancel(); } catch {}
      // (Too many at once, not too many today: it says how long to wait. That was taken for the day's limit too, and
      // there were no ratings or lists until midnight for a few seconds' wait.)
      const ra = res.headers && res.headers.get('retry-after'), wait = ra ? (/^\d+$/.test(ra) ? Number(ra) * 1000 : Date.parse(ra) - Date.now()) : NaN;
      if (wait >= 0 && wait < SHORT) {
        this.data.pause = Date.now() + Math.max(1000, wait);
        this.store.save();
        throw new Error('MDBList isn’t answering just now: it is asked again in a few minutes');
      }
      // (Until the start of the next day, UTC — MDBList's day.)
      const t = new Date(); t.setUTCHours(24, 5, 0, 0);
      this.data.pause = t.getTime();
      this.store.save();
      throw new Error('MDBList’s daily limit is reached: it carries on tomorrow');
    }
    if (res.status === 404) { try { await res.body?.cancel(); } catch {} return null; }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = String((j && (j.error || j.detail || j.message)) || '').slice(0, 160); } catch {}
      throw new Error(`MDBList answered HTTP ${res.status}${msg ? ': ' + msg : ''}`);
    }
    try { return await res.json(); } catch { throw new Error('MDBList sent an answer that wasn’t a list'); }
  }

  async test() {
    try {
      const j = await this._req('/user', { force: true });
      if (j && j.error) return { ok: false, error: String(j.error) };
      const limit = Number(j && (j.api_requests || j.limits && j.limits.api_requests)) || 0;
      const used = Number(j && (j.api_requests_count || j.limits && j.limits.api_requests_count)) || 0;
      this.data.err = ''; this.store.save();
      return { ok: true, limit, used, user: (j && (j.username || j.user_name)) || '' };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  // ------------------------------------------------------------ one title
  _key(type, id) { return `${typeOf(type)}:${id}`; }
  /** What's known already (nothing asked): → { imdb, ratings, at } or null. */
  cached(type, id) {
    const m = this.data.m[this._key(type, id)];
    return m ? { imdb: m.imdb || '', ratings: (m.r || []).map((x) => ({ src: x[0], value: x[0] === 'letterboxd' && x[1] > 5 ? Math.round(x[1] * 5) / 10 : x[1], votes: x[2] || 0, url: x[3] || '' })), at: m.at } : null; // (Letterboxd: kept out of 10 before 3.0.1)
  }
  /** A title's ratings, for its page: from what's kept when under a week old, else asked (and kept). */
  async media(type, id) {
    if (!id || !/^\d+$/.test(String(id))) return null;
    const k = this._key(type, id);
    const have = this.cached(type, id);
    if (have && Date.now() - have.at < WEEK) return have;
    let j;
    // (3.4.0: an error said with status 200 was kept as "no ratings" for a week, in place of the ones there were.)
    try { j = await this._req(`/tmdb/${typeOf(type)}/${id}`); if (j !== null && (typeof j !== 'object' || !Array.isArray(j.ratings))) notOne(j); } catch (e) { this.data.err = e.message; if (have) return have; throw e; }
    this.data.err = '';
    const ratings = (j && Array.isArray(j.ratings) ? j.ratings : []).map(tidyRating).filter(Boolean);
    const imdb = (j && j.ids && typeof j.ids.imdb === 'string' && /^tt\d+$/.test(j.ids.imdb)) ? j.ids.imdb : (j && typeof j.imdbid === 'string' ? j.imdbid : '');
    this.data.m[k] = { imdb, r: ratings.map((x) => [x.src, x.value, x.votes || 0, x.url || ''].filter((v, i) => i < 2 || v)), at: Date.now() };
    // (Its page's ratings also go into what the library is sorted by.)
    const i = ratings.find((x) => x.src === 'imdb'), t = ratings.find((x) => x.src === 'tomatoes');
    if (i || t) this.data.c[k] = [i ? Math.round(i.value * 10) : 0, t ? t.value : -1, Date.now()];
    this._trim();
    this.store.save();
    return this.cached(type, id);
  }
  _trim() {
    const keys = Object.keys(this.data.m);
    if (keys.length <= 20000) return;
    keys.sort((a, b) => (this.data.m[a].at || 0) - (this.data.m[b].at || 0));
    for (const k of keys.slice(0, keys.length - 20000)) delete this.data.m[k];
  }

  // ------------------------------------------------------------ the library (for sorting)
  /** → { i: IMDb ×10 (0: none), t: Rotten Tomatoes % (-1: none) } or null. */
  compactOf(type, id) {
    const c = id && this.data.c[this._key(type, id)];
    return c && (c[0] > 0 || c[1] >= 0) ? { i: c[0], t: c[1] } : null;
  }
  /** How many titles have library ratings. */
  count() { let n = 0; for (const k in this.data.c) { const c = this.data.c[k]; if (c[0] > 0 || c[1] >= 0) n++; } return n; }

  /**
   * IMDb and Rotten Tomatoes ratings for the library's films and series (titles: [{ type, id }]), many at a time
   * (MDBList's bulk endpoint), those not asked for in the last three weeks first. → how many titles got new ratings.
   * Stops when its share of today's requests is used; carries on next time.
   */
  async fill(titles) {
    if (this.filling) return this.filling;
    if (!this.enabled()) return 0;
    this._keyIs(this.getKey());
    if (Date.now() < (this.data.bulkOff || 0)) return 0;
    const run = (async () => {
      const now = Date.now();
      const want = { movie: [], show: [] };
      const seen = new Set();
      for (const x of titles) {
        if (!x || !x.id || !/^\d+$/.test(String(x.id))) continue;
        const k = this._key(x.type, x.id);
        if (seen.has(k)) continue;
        seen.add(k);
        const c = this.data.c[k];
        if (c && now - (c[2] || 0) < FRESH) continue;
        want[typeOf(x.type)].push(Number(x.id));
      }
      const total = want.movie.length + want.show.length;
      this.status = { running: true, done: 0, total, at: now, error: '' };
      let got = 0;
      try {
        for (const type of ['movie', 'show']) {
          const ids = want[type];
          for (let i = 0; i < ids.length; i += BATCH) {
            // (MDBList's batch look-up: up to 200 titles a request, every rating of each. Its /rating endpoint takes
            // only 10 titles a request on a free key, one source at a time — it answered HTTP 400 to more.)
            if (this.left(FILL_SHARE) < 1) { this.status.error = 'Today’s share of MDBList requests is used: it carries on tomorrow.'; return got; }
            const batch = ids.slice(i, i + BATCH);
            const res = {};
            let j;
            try { j = await this._req(`/tmdb/${type}`, { method: 'POST', body: { ids: batch } }); } catch (e) {
              // (A key that may not ask in batches: title pages still work; the library waits a week.)
              if (e.status === 403) { this.data.bulkOff = Date.now() + WEEK; this.store.save(); this.status.error = 'MDBList won’t give ratings in bulk to this key: title pages still show them.'; return got; }
              throw e;
            }
            // (3.4.0: an error with status 200 — "API limit reached" — was taken for 200 titles without a rating, and so were
            // all the batches after it: the library's ratings were gone for three weeks.)
            const list = Array.isArray(j) ? j : j && Array.isArray(j.items) ? j.items : null;
            if (!list) throw new Error(j && j.error ? `MDBList: ${String(j.error).slice(0, 160)}` : 'MDBList sent an answer that wasn’t a list');
            for (const m of list) {
              const id = Number(m && ((m.ids && m.ids.tmdb) || m.tmdbid || m.tmdb_id));
              if (!id) continue;
              const rs = (Array.isArray(m.ratings) ? m.ratings : []).map(tidyRating).filter(Boolean);
              const r = res[id] = {};
              for (const x of rs) if (x.src === 'imdb' || x.src === 'tomatoes') r[x.src] = x.value;
            }
            await new Promise((ok) => setTimeout(ok, 1100)); // (about one request a second)
            const at = Date.now();
            for (const id of batch) {
              const r = res[id] || {};
              const iv = r.imdb > 0 ? Math.round(r.imdb * 10) : 0;
              const tv = r.tomatoes >= 0 ? Math.round(r.tomatoes) : -1;
              const k = this._key(type, id), was = this.data.c[k];
              if (!res[id] && was && (was[0] > 0 || was[1] >= 0)) { was[2] = at; continue; } // (left out of the answer: what's known stays)
              if ((iv || tv >= 0) && (!was || was[0] !== iv || was[1] !== tv)) got++;
              this.data.c[k] = [iv, tv, at];
            }
            this.status.done += batch.length;
            this.data.err = '';
            this.store.save();
          }
        }
      } catch (e) { this.status.error = e.message; this.data.err = e.message; }
      return got;
    })();
    this.filling = run;
    try { return await run; } finally { this.filling = null; this.status.running = false; this.status.at = Date.now(); this.store.save(); }
  }

  // ------------------------------------------------------------ lists (Home rows)
  /**
   * One of MDBList's own lists, for films or for series (3.0.2: the ready-made rows in "Add a row"): slug one of
   * OFFICIAL, type 'movie' | 'show'. → { name, entries }. One request; MDBList keeps them up to date.
   */
  async officialItems(slug, type) {
    if (!OFFICIAL[slug]) throw new Error('That isn’t one of MDBList’s lists.');
    const t = typeOf(type);
    const j = await this._req(`/lists/official/${slug}/items`, { params: { mediatype: t, limit: '1000' } });
    if (!j) throw new Error('MDBList doesn’t have that list right now.');
    listError(j);
    return { name: `${OFFICIAL[slug]}${t === 'show' ? ' series' : ' films'}`, entries: entriesOf(j) };
  }

  /**
   * An MDBList list's titles in its order: ref 'user/slug' or a list's number. → { name, entries: [{ t, n, y, tmdb, imdb }] }.
   */
  async listItems(ref) {
    const r = String(ref || '');
    const byNum = /^\d+$/.test(r);
    if (!byNum && !/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(r)) throw new Error('That isn’t an MDBList list.');
    let name = '';
    try {
      const info = await this._req(`/lists/${r}`);
      const one = Array.isArray(info) ? info[0] : info;
      name = (one && one.name) || '';
    } catch (e) { if (/key|limit|wait/i.test(e.message)) throw e; }
    const j = await this._req(`/lists/${r}/items`, { params: { limit: '1000' } });
    if (!j) throw new Error('MDBList doesn’t know that list (or it’s private).');
    listError(j);
    const entries = entriesOf(j);
    return { name: name || `MDBList list ${r}`, entries };
  }
}

module.exports = { MdbList, tidyRating, SOURCES, OFFICIAL };
