'use strict';
/**
 * How well known films and series are, for search: how many people have rated each on TMDB (data/known.json). 3.1.3.
 *
 * TMDB's popularity is this week's: a new film nobody will remember is above a classic everybody knows. The number of
 * ratings says who's famous, but it has only been kept with a title's details since 3.0.0, and the best known are the
 * ones whose details are the oldest. TMDB gives its most-rated titles as a list, twenty at a time: the 6,000 films and
 * 3,000 series at the top of it are 450 requests, once a month, in the background and behind every page's own.
 *
 *   votes(type, tmdbId)  → how many ratings, or 0 when it isn't one of them
 *   refresh()            → asks for the list when it's a month old; true when there's a new one
 */
const path = require('path');
const { JsonFile } = require('./store');

const MONTH = 30 * 86400e3, AGAIN = 6 * 3600e3;
const PAGES = { movie: 300, show: 150 };

class Known {
  constructor({ dataDir, tmdb, log = () => {}, pages = PAGES }) {
    this.tmdb = tmdb; this.log = log; this.pages = pages;
    this.file = new JsonFile(path.join(dataDir, 'known.json'), { at: 0, tried: 0, movie: {}, show: {} }, { delay: 1000 });
    this.going = null;
  }
  votes(type, id) { const m = id && this.file.data[type]; return (m && m[id]) || 0; }
  count() { const d = this.file.data; return Object.keys(d.movie || {}).length + Object.keys(d.show || {}).length; }
  due(now = Date.now()) {
    const d = this.file.data;
    return this.tmdb.enabled() && now - (d.at || 0) > MONTH && now - (d.tried || 0) > AGAIN;
  }
  refresh() {
    if (this.going) return this.going;
    if (!this.due()) return Promise.resolve(false);
    this.going = this._refresh().finally(() => { this.going = null; });
    return this.going;
  }
  async _refresh() {
    const d = this.file.data, got = { movie: {}, show: {} };
    d.tried = Date.now();
    let n = 0;
    try {
      for (const type of ['movie', 'show']) {
        for (let page = 1; page <= this.pages[type]; page++) {
          const j = await this.tmdb.get(`/discover/${type === 'show' ? 'tv' : 'movie'}`, { sort_by: 'vote_count.desc', include_adult: 'false', page: String(page) }, 0, { keep: false });
          const list = (j && j.results) || [];
          for (const r of list) if (r && r.id && r.vote_count > 0) { got[type][r.id] = r.vote_count; n++; }
          if (!list.length || page >= (j.total_pages || 0)) break;
        }
      }
    } catch (e) {
      // (What did come is kept beside what was there; the rest another time.)
      for (const type of ['movie', 'show']) d[type] = { ...d[type], ...got[type] };
      this.file.save();
      this.log(`TMDB’s best-known titles: ${n} read, then ${e.message}`);
      return n > 0;
    }
    if (n) { d.movie = got.movie; d.show = got.show; }
    d.at = Date.now();
    this.file.save();
    if (n) this.log(`TMDB’s best-known titles: ${n.toLocaleString('en-US')} read, for search`);
    return n > 0;
  }
}

module.exports = { Known };
