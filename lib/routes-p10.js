'use strict';
/**
 * Home rows from TMDB lists, the Wishlist with new-arrival alerts (and the bell on series pages), and
 * "Your viewing" (stats and a year in review per profile). Registered from server.js at // [routes:p10].
 *
 * It listens in on three things the server already does, without changing them: seconds watched and progress
 * (userdata.played / userdata.progress → viewing totals and films finished) and new episodes found for a series
 * (userdata.addNewEpisodes → an alert in the inbox, or nothing when the profile muted that series).
 */
const { HomeLists } = require('./homelists');
const { Wishlist, forKids } = require('./wishlist');
const { Viewing } = require('./viewing');
const { HttpError, log } = require('./util');
const { parseWatchlist } = require('./watchlist-import');
const turns = require('./turns');
const { Tmdb } = require('./tmdb');
const { sameTitle } = require('./titles');

const IMG = 'https://image.tmdb.org/t/p/';
const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)

/**
 * deps: { route, requireProfile, requireAdmin, readJSON, D, catalog(), userdata, accounts, hub, tmdb }
 */
module.exports = function p10(deps) {
  const { route, requireProfile, requireAdmin, readJSON, D, userdata, accounts, hub, tmdb, mdblist } = deps;
  const cat = () => deps.catalog();
  const tmdbOf = (it) => (it && it.tmdb && it.tmdb !== '0' ? String(it.tmdb) : (() => { const m = tmdb && tmdb.map && tmdb.map.data.m[it.k]; return m && m.id ? String(m.id) : ''; })());
  const lists = new HomeLists({ dataDir: D, catalog: cat, tmdb, tmdbOf, mdblist });
  const wl = new Wishlist(D);
  const viewing = new Viewing({ dataDir: D, catalog: cat, userdata });

  const visibleFor = (prof) => {
    const f = cat().filterFor(prof);
    const hidden = new Set(userdata.of(prof.id).data.hidden || []);
    return (k) => { const it = cat().get(k); return !!it && !hidden.has(k) && f.test(it); };
  };
  const hiddenOf = (prof) => { const h = new Set(userdata.of(prof.id).data.hidden || []); return (k) => h.has(k); };
  /** Titles listed under another's entry on this profile's devices (3.4.0: a list's row left those out). */
  const asOf = (prof) => cat().standIns(prof).catch(() => new Map());
  const prefOn = (pid, k) => userdata.prefs(pid)[k] !== false;

  // ================================================================ listening in (see the note at the top)
  {
    const played = userdata.played.bind(userdata);
    userdata.played = (pid, b) => {
      try { viewing.of(pid); } catch {} // (first time: filled in from the history as it was before this sitting)
      const r = played(pid, b);
      try { if (b && !userdata.of(pid).data.prefs.historyPaused) viewing.record(pid, b); } catch (e) { log(`Viewing: ${e.message}`); }
      return r;
    };
    const progress = userdata.progress.bind(userdata);
    userdata.progress = (pid, b) => {
      const was = b && b.k ? !!(userdata.of(pid).data.progress[String(b.k).slice(0, 300)] || {}).w : true; // (as stored: lib/userdata.js key())
      const rec = progress(pid, b);
      try {
        // A film watched to the end here (not just marked as watched): ≥ 10 minutes of it played lately.
        if (rec && rec.w && !was) {
          const it = cat().get(b.k);
          const since = Date.now() - 12 * 3600e3;
          if (((it && it.t) || b.t) === 'movie' && userdata.of(pid).data.history.some((h) => h.k === b.k && h.at > since && h.s >= 600)) viewing.finished(pid);
        }
      } catch {}
      return rec;
    };
    // What's new, once it's played or marked watched: the alert of it is done, and every device hears of both.
    const news = (fn, keysOf) => (pid, b) => {
      const sk = String((b && b.sk) || ''), left = () => ((userdata.of(pid).data.newEps || {})[sk] || { n: 0 }).n, was = sk ? left() : 0;
      const r = fn(pid, b);
      try { if (b && (wl.played(pid, keysOf(b), sk) || (sk && left() !== was))) hub.toProfile(pid, 'alerts', { unread: wl.unread(pid), newEps: userdata.of(pid).data.newEps || {} }); } catch (e) { log(`Alerts: ${e.message}`); }
      return r;
    };
    userdata.played = news(userdata.played, (b) => [String(b.k || '')]);
    userdata.watchedMany = news(userdata.watchedMany.bind(userdata), (b) => (b.on && Array.isArray(b.eps) ? b.eps.map((e) => String((e && e.k) || '')) : []));
    const addNew = userdata.addNewEpisodes.bind(userdata);
    userdata.addNewEpisodes = (pid, sk, keys) => {
      if (wl.muted(pid, sk)) return false;
      const ok = addNew(pid, sk, keys);
      if (ok) {
        try {
          const show = cat().get(sk);
          const name = show ? show.n : 'a series';
          const eps = keys.map((k) => cat().get(k)).filter(Boolean);
          const last = eps[eps.length - 1];
          wl.alert(pid, { kind: 'episode', k: sk, show: name, title: keys.length > 1 ? `${keys.length} new episodes of ${name}` : `New episode of ${name}`, body: last ? last.et || `Season ${last.s}, episode ${last.e}` : '', i: show ? show.poster || show.logo || '' : '', n: keys.length, eps: keys });
        } catch (e) { log(`Alerts: ${e.message}`); }
      }
      return ok;
    };
    // Titles renamed or put together in the catalogue: the bells, wishes and alerts for them too.
    const migrate = userdata.migrateKeys.bind(userdata);
    userdata.migrateKeys = (pid, map) => { const n = migrate(pid, map); try { return n + wl.migrateKeys(pid, map); } catch (e) { log(`Wishlist: ${e.message}`); return n; } };
    // A profile removed: its rows, wishlist, alerts and viewing totals go too.
    const remove = userdata.remove.bind(userdata);
    userdata.remove = (pid) => { remove(pid); try { lists.forgetProfile(pid); wl.forget(pid); viewing.forget(pid); } catch {} };
  }
  /** Series a profile follows with the bell (server.js adds them to the ones it checks for new episodes). */
  const followsOf = (pid) => wl.follows(pid);

  // ================================================================ home rows from lists
  route('GET', '/api/homelists', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const rows = lists.rowsOf(prof.id).length ? lists.rowsView(prof, visibleFor(prof), await asOf(prof)) : [];
    // Never fetched yet (just added on another device, or the first fetch failed): try again in the background.
    for (const r of lists.rowsOf(prof.id)) { const s = lists.store.data.sources[r.src]; if (s && !s.at && !lists.busy.has(r.src) && Date.now() - (s.tried || 0) > 600e3) lists.refresh(r.src).catch(() => {}); }
    return { available: lists.available(prof.id), rows };
  });
  /** The wide pictures of a few titles by name (?k=a,b): what the light catalogue leaves out (web/js/home.js cwPics). */
  route('GET', '/api/home/pics', (req, res, p, q, ctx) => {
    const can = visibleFor(requireProfile(ctx)), out = {};
    for (const k of String(q.get('k') || '').split(',').slice(0, 40)) {
      const it = k && cat().get(k);
      if (it && it.bd && can(k)) out[k] = it.bd;
    }
    return out;
  });
  /** Genres and streaming services to build a row from (TMDB's, with its numbers). */
  route('GET', '/api/homelists/options', async (req, res, p, q, ctx) => {
    requireProfile(ctx);
    if (!lists.tmdbReady()) throw new HttpError(400, 'Rows like this need a TMDB key: the admin can add a free one in Admin → Recommendations.');
    const { TmdbMore } = require('./tmdbmore');
    try { return await new TmdbMore({ tmdb }).options(tmdb.getRegion ? tmdb.getRegion() : 'US'); } catch (e) { throw new HttpError(502, `TMDB didn’t answer (${e.message}).`); }
  });
  route('POST', '/api/homelists/rows', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const r = await lists.addRow(prof.id, b.kind ? { kind: b.kind, ref: b.ref, text: b.text } : String(b.text || ''));
    if (b.name) lists.renameRow(prof.id, r.row.id, b.name);
    return { row: r.row, existed: r.existed, rows: lists.rowsView(prof, visibleFor(prof), await asOf(prof)) };
  });
  route('PUT', '/api/homelists/rows/:id', async (req, res, p, q, ctx) => { const prof = requireProfile(ctx); return lists.renameRow(prof.id, p.id, obj(await readJSON(req)).name); });
  route('DELETE', '/api/homelists/rows/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); lists.removeRow(prof.id, p.id); return { ok: true }; });
  // A list's own page. (3.0.10: a kids profile gets only what's here for it, as on people's pages: the rest of a list is whatever it is.)
  const wholeList = async (prof, id) => {
    const out = lists.fullView(prof, id, visibleFor(prof), hiddenOf(prof), await asOf(prof));
    if (prof.kids) { out.items = out.items.filter((x) => x.k); out.total = out.items.length; }
    return out;
  };
  route('POST', '/api/homelists/rows/:id/refresh', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const r = lists.rowsOf(prof.id).find((x) => x.id === p.id);
    if (!r) throw new HttpError(404, 'No such row.');
    const s = lists.store.data.sources[r.src];
    if (s && s.at && Date.now() - s.at < 10 * 60e3) return wholeList(prof, p.id); // (fetched moments ago)
    await lists.refresh(r.src);
    return wholeList(prof, p.id);
  });
  route('GET', '/api/homelists/rows/:id', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const out = await wholeList(prof, p.id);
    const wished = wl.has(prof.id) ? wl.of(prof.id).wish : [];
    for (const x of out.items) if (!x.k && wished.some((w) => w.t === x.t && (x.tmdb && w.tmdb ? w.tmdb === x.tmdb : w.n.toLowerCase() === x.n.toLowerCase()))) x.wished = 1;
    return out;
  });

  // ================================================================ wishlist
  const wishOut = (prof, w, vis = visibleFor(prof), as = null) => {
    const o = { id: w.id, t: w.t, n: w.n, y: w.y || 0, at: w.at };
    if (w.tmdb) o.tmdb = w.tmdb;
    if (w.p) o.p = w.p;
    if (w.got && vis(w.got)) { o.k = (as && as.get(w.got)) || w.got; o.gotAt = w.gotAt; }
    return o;
  };
  /** The whole wishlist, as it's shown. (One look at what the profile may see for all of it: it was worked out for each wish.) */
  const wishesOut = async (prof) => {
    const l = wl.has(prof.id) ? wl.of(prof.id).wish : [], vis = visibleFor(prof), as = l.some((w) => w.got) ? await asOf(prof) : null;
    return l.map((w) => wishOut(prof, w, vis, as));
  };
  route('GET', '/api/wishlist', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    safeCheck();
    return { tmdb: !!(tmdb && tmdb.enabled()), list: await wishesOut(prof) };
  });
  route('POST', '/api/wishlist', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const e = { t: b.t === 'show' || b.t === 'tv' ? 'show' : 'movie', n: String(b.n || ''), y: b.y, tmdb: b.tmdb };
    const k = lists.matchEntry(e, null, visibleFor(prof));
    if (k) return { here: k };
    const w = wl.add(prof.id, { ...e, p: b.p });
    return { item: wishOut(prof, w) };
  });
  // A watchlist exported from Letterboxd or IMDb (or any CSV with a Title column): { csv } → what happened to its titles.
  route('POST', '/api/wishlist/import', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const text = typeof b.csv === 'string' ? b.csv : '';
    if (!text.trim()) throw new HttpError(400, 'Choose the exported file first.');
    if (text.length > 2e6) throw new HttpError(413, 'That file is too big for a watchlist (2 MB at most).');
    let list;
    try { list = parseWatchlist(text); } catch (e) { throw new HttpError(400, e.message); }
    const vis = visibleFor(prof);
    const before = new Set((wl.has(prof.id) ? wl.of(prof.id).wish : []).map((w) => w.id));
    const out = { format: list.format, total: list.entries.length, added: 0, here: 0, already: 0, skipped: list.skipped, full: 0 };
    let breath = Date.now();
    for (const e of list.entries) {
      if (Date.now() - breath > 20) { await turns.next(); breath = Date.now(); }
      if (lists.matchEntry(e, null, vis)) { out.here++; continue; }
      let w;
      try { w = wl.add(prof.id, e); } catch (err) { out.full++; continue; } // (the wishlist is full. 3.4.0: the rest is still looked at: what's here of it was counted as not fitting)
      if (before.has(w.id)) out.already++; else { out.added++; before.add(w.id); }
    }
    lookUpWishes(); // (in the background)
    return { ...out, list: await wishesOut(prof), looking: !!looking };
  });
  /**
   * What a list's file doesn't say of a wish: its TMDB number, by which it's surely known when it arrives, and its poster
   * (3.4.0: an imported watchlist was a page of empty boxes). By its IMDb number; else its name and year, when they're clearly the same.
   */
  let looking = null;
  async function lookUp({ pid, w }) {
    const tv = w.t === 'show', yearOf = (r) => parseInt(String(r.release_date || r.first_air_date || '').slice(0, 4), 10) || 0;
    let hit = null;
    if (w.imdb) { const j = await tmdb.get(`/find/${w.imdb}`, { external_source: 'imdb_id' }, 30 * 86400e3); hit = ((j && j[tv ? 'tv_results' : 'movie_results']) || [])[0] || null; }
    if (!hit) {
      const j = await tmdb.get(tv ? '/search/tv' : '/search/movie', { query: w.n, include_adult: 'false' }, 30 * 86400e3);
      const same = ((j && j.results) || []).filter((r) => r && r.id && [r.title, r.name, r.original_title, r.original_name].some((t) => t && sameTitle(w.n, w.y || 0, t, yearOf(r))));
      same.sort((a, b) => (w.y ? Math.abs(yearOf(a) - w.y) - Math.abs(yearOf(b) - w.y) : 0));
      if (w.y || same.length === 1) hit = same[0] || null; // (several of that name and no year given: it could be any of them)
    }
    w.asked = Date.now();
    if (hit && hit.id && !wl.of(pid).wish.some((x) => x !== w && x.t === w.t && x.tmdb === String(hit.id))) {
      w.tmdb = String(hit.id);
      if (hit.poster_path && !w.p) w.p = IMG + 'w185' + hit.poster_path;
    }
    wl.store.save();
  }
  function lookUpWishes() {
    if (looking || !(tmdb && tmdb.enabled()) || (deps.areaOff && deps.areaOff('wishlist'))) return looking;
    const l = wl.lacking();
    if (!l.length) return null;
    looking = Tmdb.job(async () => {
      // (TMDB away: the rest next time.)
      try { for (const x of l) await lookUp(x); } catch (e) { log(`Wishlist: ${e.message}`); } finally { looking = null; }
    });
    return looking;
  }
  setInterval(lookUpWishes, 3600e3).unref();
  setTimeout(lookUpWishes, 6 * 60e3).unref();
  route('DELETE', '/api/wishlist/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); wl.remove(prof.id, p.id); return { ok: true }; });
  route('GET', '/api/wishlist/search', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const s = String(q.get('q') || '').trim().slice(0, 100);
    if (!(tmdb && tmdb.enabled())) throw new HttpError(400, 'Searching for titles that aren’t here needs TMDB: the admin can add a free key in Admin → Recommendations.');
    if (s.length < 2) return { results: [] };
    let j;
    try { j = await tmdb.get('/search/multi', { query: s, include_adult: 'false' }, 86400e3); } catch (e) { throw new HttpError(502, /key/i.test(e.message) ? 'TMDB rejected the key — the admin can check it in Admin → Recommendations.' : `TMDB didn’t answer (${e.message}).`); }
    const vis = visibleFor(prof), as = await asOf(prof);
    const wished = wl.has(prof.id) ? wl.of(prof.id).wish : [];
    const out = [];
    for (const r of (j && j.results) || []) {
      if (r.media_type !== 'movie' && r.media_type !== 'tv') continue;
      if (r.adult) continue;
      if (prof.kids && !forKids(r)) continue; // (3.0.10: a child who searched here was shown everything there is, horror films too, with poster and story)
      const e = { t: r.media_type === 'tv' ? 'show' : 'movie', n: String(r.title || r.name || ''), y: parseInt(String(r.release_date || r.first_air_date || '').slice(0, 4), 10) || 0, tmdb: String(r.id) };
      if (!e.n) continue;
      if (r.poster_path) e.p = IMG + 'w185' + r.poster_path;
      e.plot = String(r.overview || '').slice(0, 240);
      const k = lists.matchEntry(e, null, vis);
      if (k) e.k = as.get(k) || k;
      const w = wished.find((x) => x.t === e.t && (x.tmdb ? x.tmdb === e.tmdb : x.n.toLowerCase() === e.n.toLowerCase()));
      if (w) e.wish = w.id;
      out.push(e);
      if (out.length >= 20) break;
    }
    return { results: out };
  });

  // The bell on a series page: follow (alerts even when it isn't in My List or being watched) or mute.
  route('GET', '/api/series-follow', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const x = wl.has(prof.id) ? wl.of(prof.id) : { follow: [], mute: [] }; return { follow: x.follow, mute: x.mute }; });
  route('PUT', '/api/series-follow/:sk', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const it = cat().visible(prof, p.sk);
    if (!it || it.t !== 'show') throw new HttpError(404, 'That series isn’t here.');
    return wl.setFollow(prof.id, it.k, b.on === true ? true : b.on === false ? false : null);
  });

  // ================================================================ alerts (Messages → New for you)
  const alertOut = (a) => ({ id: a.id, kind: a.kind, k: a.k, title: a.title, body: a.body, at: a.at, read: !!a.read, i: a.i || '', n: a.n || 0 });
  route('GET', '/api/alerts', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); safeCheck(); return { list: wl.alerts(prof.id).map(alertOut), unread: wl.unread(prof.id) }; });
  route('GET', '/api/alerts/unseen', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); safeCheck(); return { list: wl.takeUnseen(prof.id).map(alertOut), unread: wl.unread(prof.id) }; });
  // A device showed what has just come, to somebody who's there: not shown again when the app is next opened. (3.4.0: it was
  // enough that one was connected. New episodes come at night with the lists: a TV left on told an empty room, and that was it.)
  route('POST', '/api/alerts/seen', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); wl.takeUnseen(prof.id); return { ok: true }; });
  route('POST', '/api/alerts/read', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    wl.markRead(prof.id, b.all ? 'all' : (Array.isArray(b.ids) ? b.ids.map(String) : []));
    return { unread: wl.unread(prof.id) };
  });
  route('DELETE', '/api/alerts/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); wl.removeAlert(prof.id, p.id); return { unread: wl.unread(prof.id) }; });

  // Wished titles that have arrived: checked when the catalogue changes (a list refresh) or TMDB matched more titles.
  let lastSig = '';
  let failedAt = 0;
  function checkArrivals() {
    if (deps.areaOff && deps.areaOff('wishlist')) return; // (switched off: no alerts; looked at again when it's back on)
    const c = cat();
    if (!c.items.length) return;
    const sig = c.version + ':' + (tmdb && tmdb.map ? (tmdb.mapCount !== undefined ? tmdb.mapCount : Object.keys(tmdb.map.data.m).length) : 0);
    if (sig === lastSig || Date.now() - failedAt < 60e3) return;
    const prevSig = lastSig;
    lastSig = sig;
    if (!wl.pids().some((pid) => wl.of(pid).wish.length)) return;
    const vis = new Map();
    // (If matching throws, the same catalogue is looked at again a minute later: lastSig was already saved, so it
    // waited for the next catalogue change. Not sooner: the alert polls call this too.)
    let got;
    try { got = wl.arrivals((w, pid) => {
      const prof = accounts.profile(pid);
      if (!prof) return null;
      if (!vis.has(pid)) vis.set(pid, visibleFor(prof));
      return lists.matchEntry(w, null, vis.get(pid));
    }, (k, pid) => { const prof = accounts.profile(pid); if (prof && !vis.has(pid)) vis.set(pid, visibleFor(prof)); return !!prof && vis.get(pid)(k); }); } catch (e) { lastSig = prevSig; failedAt = Date.now(); throw e; }
    for (const [pid, arrived] of got) {
      if (!prefOn(pid, 'wishlistAlerts')) continue;
      for (const { w, k } of arrived) { const it = c.get(k); wl.alert(pid, { kind: 'wish', k, title: `${it ? it.n : w.n} is here`, body: 'It was on your wishlist.', i: (it && (it.poster || it.logo)) || w.p || '' }); }
      if (deps.tellHooks) deps.tellHooks('wishlist.arrived', pid, { titles: arrived.slice(0, 20).map(({ w, k }) => (c.get(k) || w).n), count: arrived.length });
      const first = arrived[0];
      const fit = c.get(first.k);
      // Several at once: one notification for all of them (each still has its own line in the inbox).
      hub.toProfile(pid, 'notify', arrived.length > 1
        ? { kind: 'wish', title: `${arrived.length} titles from your wishlist are here`, body: arrived.slice(0, 4).map((x) => (c.get(x.k) || x.w).n).join(', ') + (arrived.length > 4 ? '…' : ''), k: '' }
        : { kind: 'wish', title: `${fit ? fit.n : first.w.n} is here`, body: 'It was on your wishlist.', k: first.k, i: (fit && (fit.poster || fit.logo)) || '' });
    }
  }
  // (Also when someone looks at their wishlist or alerts: nothing to do unless the catalogue changed.)
  function safeCheck() { try { checkArrivals(); } catch (e) { log(`Wishlist: ${e.message}`); } }
  setInterval(safeCheck, 60e3).unref();
  setTimeout(safeCheck, 90e3).unref();
  // Lists for Home rows: fetched again about once a day (one at a time, a few seconds apart).
  setInterval(() => lists.refreshDue().catch(() => {}), 30 * 60e3).unref();
  setTimeout(() => lists.refreshDue().catch(() => {}), 5 * 60e3).unref();

  // ================================================================ your viewing
  route('GET', '/api/viewing', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    return viewing.summary(prof.id, String(q.get('period') || 'week'), parseInt(q.get('offset'), 10) || 0);
  });
  route('GET', '/api/viewing/review', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const now = new Date();
    const y = parseInt(q.get('year'), 10) || (now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1);
    // (A year like 1 or 99 would be read as 1901 or 1999 by Date and scan every record for nothing.)
    if (y < 2000) throw new HttpError(400, 'Pick a year from 2000 on.');
    if (y > now.getFullYear() || (y === now.getFullYear() && now.getMonth() < 11)) throw new HttpError(400, `${y} isn’t over yet — your year in review opens in December.`);
    return { ...viewing.review(prof.id, y), name: prof.name, avatar: prof.avatar };
  });
  route('GET', '/api/viewing/years', (req, res, p, q, ctx) => viewing.years(requireProfile(ctx).id));
  route('GET', '/api/admin/viewing', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    // (Clamped as viewing.summary() clamps it: otherwise ?offset=-1 or 60 gave each person's totals for one period
    // under the dates and label of another.)
    const period = String(q.get('period') || 'week'), offset = Math.max(0, Math.min(50, parseInt(q.get('offset'), 10) || 0));
    const people = accounts.profiles.map((pr) => {
      const s = viewing.summary(pr.id, period, offset);
      return { id: pr.id, name: pr.name, avatar: pr.avatar, total: s.total, previous: s.previous };
    });
    const sum = (k, which) => people.reduce((a, x) => a + (x[which][k] || 0), 0);
    const r = Viewing.range(['week', 'month', 'year'].includes(period) ? period : 'week', offset);
    return { period, offset, from: r.from, to: r.to, label: r.label, ...(offset === 0 ? { soFar: true } : {}), people, total: { s: sum('s', 'total'), l: sum('l', 'total'), m: sum('m', 'total'), e: sum('e', 'total'), o: sum('o', 'total'), f: sum('f', 'total') }, previous: { s: sum('s', 'previous'), f: sum('f', 'previous') } };
  });

  return {
    lists, wl, viewing, followsOf, checkArrivals, lookUpWishes,
    publicFlags: () => ({ homeLists: { tmdb: lists.tmdbReady(), mdblist: lists.mdblistReady() } }),
  };
};
