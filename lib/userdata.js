'use strict';
const fs = require('fs');
const path = require('path');
const { JsonFile } = require('./store');
const { HttpError, uid, isGuestId } = require('./util');

const DEFAULT = {
  progress: {}, // key -> { p: position s, d: duration s, w: watched, at: ms, sk: show key, n: name }
  history: [], // newest first: { k, at, s: seconds watched, t: type, sk }
  list: [], // My List (movies/shows), newest first
  listAt: {}, // key -> when it was added to My List (ms)
  ratedAt: {}, // key -> when it was given a thumbs up or down (ms)
  favs: [], // favourite channels
  ratings: {}, // key -> 1 | -1
  bookmarks: [], // { id, k, sk, t, note, at } (sk: an episode's series)
  hidden: [], // "not interested"
  reminders: [], // { k, s, e, t, sw?, a? }
  searches: [],
  impressions: {}, // key -> times shown on the home screen without being opened
  home: { order: [], hidden: [], pinned: [] }, // rows
  prefs: {},
  days: {}, // 'YYYY-MM-DD' -> { s: seconds watched, movie, episode, live… } (Your week)
  newEps: {}, // show key -> { n: new episodes, at, eps: [keys] } (New episodes)
  queue: [], // play queue, next first: { k, t, n, sk, at } (see lib/playqueue.js)
};

const PREFS = {
  theme: 'midnight', uiScale: 1, reduceMotion: false, tvMode: 'auto', autoplayNext: true, autoSkipIntro: false, autoSkipCredits: false,
  previews: true, audioLang: '', subLang: '', subsDefault: false,
  subStyle: { size: 100, color: '#ffffff', bg: 'rgba(0,0,0,0.6)', edge: 'shadow', font: 'sans', pos: 0 },
  quality: 'auto', dataSaver: false, volume: 1, muted: false, speed: 1, presence: true, historyPaused: false, autoDeleteWatched: false,
  subsMode: '', // '' (use subsDefault) | 'off' | 'always' | 'foreign' (only when the audio isn't in your language)
  stillWatching: true, newEpisodeAlerts: true, onboarded: false,
  skipBack: 10, skipFwd: 10, // seconds the skip buttons, keys, double-taps and the phone remote jump
  reminderAction: 'note', // 'note' | 'switch' (change to the channel after a 10 s countdown)
};

// Channel lists of your own (Live TV, guide): lists, favourites' order, start-up groups, guide colours.
Object.assign(PREFS, { chanLists: [], favOrder: [], liveStart: '__last', guideStart: '__last', guideColours: true });
// Live TV opens on "For you" until someone chooses otherwise (3.2.0; "Where I was last time" is one of the choices), and
// the order channels are in: '' suggested (yours, then those people know), 'num' by number, 'az'.
Object.assign(PREFS, { liveStart: '__home', chanSort: '', localArea: '' }); // (localArea: the city whose stations are yours; '-' none)
// Alerts when something on the Wishlist arrives (lib/routes-p10.js).
Object.assign(PREFS, { wishlistAlerts: true });
// Sound settings in the player: clearer speech and night mode (smaller difference between loud and quiet).
Object.assign(PREFS, { clearDialogue: false, nightMode: false });
// Subtitle timing per title (film, episode, channel key → seconds; web/js/subtiming.js keeps it to the last 300).
Object.assign(PREFS, { subDelay: {} });
// The subtitles and sound chosen for a series, a film or a channel (web/js/trackmem.js keeps it to the last 300). (3.4.0)
Object.assign(PREFS, { picks: {} });
// The subtitles found online that were on in a film or episode, to be on again there (trackmem.js, the last 60). (3.4.0)
Object.assign(PREFS, { foundSubs: {} });
// A phone held upright: the video on top with its page below (web/js/watch.js). null: as the admin set it.
Object.assign(PREFS, { phoneDock: null });
// Settings → Look and the subtitles page: these were only kept on the device that set them until 3.0.0 (the server
// dropped them), so a reload lost them. movingBg / bannerTrailer null: automatic (web/js/settings.js, ambient.js);
// idleScreen '': automatic (10 minutes on a TV, never elsewhere), 'off', or minutes.
Object.assign(PREFS, { movingBg: null, timeEnds: false, autoFetchSubs: false, bannerTrailer: null, idleScreen: '' });

// Commercials on live channels: muted, with a countdown (web/js/adbreak.js). On for everyone; adsOff: channels it's off for, key → 1.
Object.assign(PREFS, { adBreaks: true, adsOff: {} });

// Taken out of Continue watching by hand: film or series key → when. There till it's watched again (web/js/store.js).
Object.assign(PREFS, { cwOff: {} });

// Keys and names come from the device: kept to a sane length (a 5 MB "key" sent thousands of times grew the
// profile's file — and the memory holding it — without limit).
const key = (v) => String(v == null ? '' : v).slice(0, 300);

const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * A guest's (lib/accounts.js): kept in memory while the guest watches — so it can carry on where it stopped — and never
 * written anywhere. Not seen by others: what it watches isn't shown as watched here, nor asked to be told about.
 */
function guestFile() {
  const data = JSON.parse(JSON.stringify(DEFAULT));
  data.prefs = { presence: false, onboarded: true, newEpisodeAlerts: false, wishlistAlerts: false };
  return { data, guest: true, save() {}, later() {}, flush() {} };
}

/** Everything that belongs to one profile: progress, history, lists, bookmarks, ratings, settings. */
class UserData {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.files = new Map();
  }

  of(pid) {
    let f = this.files.get(pid);
    // (Written in the background: a busy profile's file is about 1 MB, and writing it — and its .bak — every few
    // seconds while something plays held the whole server for ~16 ms each time.)
    if (!f) { f = isGuestId(pid) ? guestFile() : new JsonFile(path.join(this.dir, `${pid}.json`), DEFAULT, { background: true, sure: true }); this.files.set(pid, f); }
    return f;
  }

  remove(pid) {
    if (isGuestId(pid)) { this.files.delete(pid); return; } // (a guest's: in memory only)
    // A save still waiting to be written (or the one on shutdown) would put the deleted profile's file back.
    const f = this.files.get(pid);
    const unlink = () => { for (const ext of ['.json', '.json.bak', '.recs.json']) { try { fs.unlinkSync(path.join(this.dir, pid + ext)); } catch {} } };
    // (A background write still under way stops before putting its file in place; one already past that point
    // is waited for and its file removed again.)
    // (readFailed: the store's own "never write this file" switch — so a late save() on it does nothing either.)
    if (f) { clearTimeout(f._timer); f._timer = null; f._gen = (f._gen || 0) + 1; f.readFailed = true; JsonFile.all.delete(f); if (f._bg) f._bg.then(unlink, () => {}); }
    this.files.delete(pid);
    unlink();
  }

  prefs(pid) { return { ...PREFS, ...this.of(pid).data.prefs, subStyle: { ...PREFS.subStyle, ...(this.of(pid).data.prefs.subStyle || {}) } }; }

  setPrefs(pid, patch) {
    const f = this.of(pid);
    for (const [k, v] of Object.entries(patch || {})) {
      if (!Object.prototype.hasOwnProperty.call(PREFS, k)) continue; // (not `in`: "__proto__", "constructor"… are in every object)
      if (k === 'subStyle' && v && typeof v === 'object') f.data.prefs.subStyle = { ...PREFS.subStyle, ...(f.data.prefs.subStyle || {}), ...v };
      else f.data.prefs[k] = v;
    }
    f.save();
    return this.prefs(pid);
  }

  /** Saves where you are in a video. Counts as watched past ~92% (or within the last 3 minutes of a long one). */
  progress(pid, body) {
    const { p, d, sk, n, t, ago } = body && typeof body === 'object' ? body : {};
    const k = body && body.k ? key(body.k) : '';
    const f = this.of(pid);
    if (!k) throw new HttpError(400, 'key required');
    if (f.data.prefs.historyPaused) return null;
    const pos = Math.max(0, Number(p) || 0), dur = Math.max(0, Number(d) || 0);
    const watched = dur > 0 && (pos / dur > 0.92 || (dur > 1200 && dur - pos < 180));
    const prev = f.data.progress[k] || {};
    // ago: how long before sending the device took this position (one it couldn't send then — offline, a failed
    // request — is sent with its next one, maybe hours later). Without it, that old position replaced the newer one
    // another device had saved since, and Continue Watching jumped back. (By the server's clock: devices' differ.)
    const at = Date.now() - Math.max(0, Math.min(30 * 86400e3, Number(ago) || 0));
    if (prev.at && prev.at > at) return prev;
    const rec = { p: watched ? 0 : pos, d: dur, w: watched || !!prev.w, at };
    if (sk) rec.sk = key(sk);
    if (n) rec.n = String(n).slice(0, 200);
    if (t) rec.t = String(t).slice(0, 20);
    const off = f.data.prefs.cwOff; // (watched again: back in Continue watching)
    if (off && typeof off === 'object') { delete off[k]; if (sk) delete off[key(sk)]; }
    f.data.progress[k] = rec;
    this._trimProgress(f.data.progress);
    if (watched || !prev.at) f.save(); else f.later(60e3); // (begun, and seen to the end: at once)
    return rec;
  }

  /**
   * Many episodes of one series marked watched (on) or not (their history stays), without having been played:
   * { sk, on, ago, eps: [{ k, d, n }] } in order. ago: how long ago the last of them counts as watched (ms) — one marked
   * behind the episode you're at mustn't become the one you're at. → how many
   */
  watchedMany(pid, body) {
    const f = this.of(pid), P = f.data.progress;
    const eps = (Array.isArray(body && body.eps) ? body.eps : []).filter((e) => e && typeof e === 'object' && e.k).slice(0, 2000);
    if (!eps.length || (body.on && f.data.prefs.historyPaused)) return 0;
    const last = Date.now() - Math.max(0, Math.min(3650 * 86400e3, Number(body.ago) || 0)), sk = body.sk ? key(body.sk) : '';
    eps.forEach((e, i) => {
      const k = key(e.k);
      if (!body.on) { delete P[k]; return; }
      P[k] = { p: 0, d: Math.max(0, Number(e.d) || 0) || 1, w: true, at: last - (eps.length - 1 - i), t: 'episode' };
      if (sk) P[k].sk = sk;
      if (e.n) P[k].n = String(e.n).slice(0, 200);
    });
    this._trimProgress(P);
    if (body.on) this._notNew(f, sk, eps.map((e) => key(e.k))); // (3.4.0: marked watched, its "3 new episodes" stayed)
    f.save();
    return eps.length;
  }

  /** The 5,000 latest places are kept. */
  _trimProgress(P) {
    const keys = Object.keys(P);
    if (keys.length <= 5000) return;
    keys.sort((a, b) => P[a].at - P[b].at);
    for (const x of keys.slice(0, keys.length - 5000)) delete P[x];
  }

  /** Episodes that aren't news any more: played, or marked watched. */
  _notNew(f, sk, ks) {
    const ne = sk && f.data.newEps && f.data.newEps[sk];
    if (!ne) return;
    ne.eps = (ne.eps || []).filter((x) => !ks.includes(x));
    ne.n = ne.eps.length;
    if (!ne.n) delete f.data.newEps[sk];
  }

  /** A play event for history and recommendations (seconds actually watched in this sitting). */
  played(pid, { k, s, t, sk, n }) {
    const f = this.of(pid);
    if (!k || f.data.prefs.historyPaused) return null;
    k = key(k); if (sk) sk = key(sk); if (t) t = String(t).slice(0, 20);
    const h = f.data.history;
    // (Two tablets on one profile, each at something else: they took turns at the top, two lines more every minute, and a day of
    // that had pushed everything before it out of the 3,000. 3.4.0)
    for (let i = 1; i < 6 && i < h.length && h[0].k !== k && Date.now() - h[i].at < 10 * 60e3; i++) if (h[i].k === k) { h.unshift(h.splice(i, 1)[0]); break; }
    const last = h[0];
    if (last && last.k === k && Date.now() - last.at < 6 * 3600e3) { last.at = Date.now(); last.s = (last.s || 0) + (Number(s) || 0); } else h.unshift({ k, at: Date.now(), s: Number(s) || 0, t, sk, ...(n ? { n: String(n).slice(0, 200) } : {}) });
    if (h.length > 3000) h.length = 3000;
    // Time watched per day (Your week).
    const secs = Math.max(0, Math.min(4 * 3600, Number(s) || 0));
    if (secs) {
      const days = f.data.days || (f.data.days = {});
      const dk = dayKey();
      const d = days[dk] || (days[dk] = { s: 0 });
      d.s += secs;
      const kind = t === 'episode' || t === 'show' ? 'episode' : t === 'movie' ? 'movie' : t === 'live' || t === 'catchup' ? 'live' : 'other';
      d[kind] = (d[kind] || 0) + secs;
      const keys = Object.keys(days).sort();
      for (const old of keys.slice(0, Math.max(0, keys.length - 70))) delete days[old];
    }
    this._notNew(f, sk, [k]);
    delete f.data.impressions[k];
    if (sk) delete f.data.impressions[sk];
    f.save();
    return h[0];
  }

  toggle(pid, field, k, on) {
    const f = this.of(pid);
    k = key(k);
    const list = f.data[field];
    if (!Array.isArray(list)) throw new HttpError(400, 'Unknown list');
    const has = list.includes(k);
    const want = on === undefined ? !has : !!on;
    if (want && !has) list.unshift(k);
    if (!want && has) f.data[field] = list.filter((x) => x !== k);
    if (f.data[field].length > 5000) f.data[field].length = 5000;
    // (When each title went on My List: it's sorted by that, after what was played recently.)
    if (field === 'list') {
      const at = f.data.listAt || (f.data.listAt = {});
      if (want && !has) at[k] = Date.now();
      if (!want) delete at[k];
      if (Object.keys(at).length > 6000) for (const x of Object.keys(at)) if (!f.data.list.includes(x)) delete at[x];
    }
    f.save();
    return want;
  }

  rate(pid, k, v) {
    const f = this.of(pid);
    k = key(k);
    if (!v) delete f.data.ratings[k]; else f.data.ratings[k] = v > 0 ? 1 : -1;
    const at = f.data.ratedAt || (f.data.ratedAt = {});
    if (!v) delete at[k]; else at[k] = Date.now();
    f.save();
  }

  addBookmark(pid, { k, sk, t, note, n }) {
    const f = this.of(pid);
    if (!k) throw new HttpError(400, 'key required');
    const b = { id: uid(), k: key(k), t: Math.max(0, Number(t) || 0), note: String(note || '').slice(0, 500), n: String(n || '').slice(0, 200), at: Date.now() };
    if (sk) b.sk = key(sk); // (an episode's series: a page that hasn't opened it finds the episode by it. 3.4.0)
    f.data.bookmarks.unshift(b);
    if (f.data.bookmarks.length > 2000) f.data.bookmarks.length = 2000;
    f.save();
    return b;
  }
  editBookmark(pid, id, note) {
    const f = this.of(pid);
    const b = f.data.bookmarks.find((x) => x.id === id);
    if (!b) throw new HttpError(404, 'Bookmark not found');
    b.note = String(note || '').slice(0, 500);
    f.save();
    return b;
  }
  removeBookmark(pid, id) {
    const f = this.of(pid);
    f.data.bookmarks = f.data.bookmarks.filter((x) => x.id !== id);
    f.save();
  }

  setReminders(pid, list) {
    const f = this.of(pid);
    // (Only the fields a reminder has, its key and title kept short: what the device sends is stored as it is.)
    f.data.reminders = (Array.isArray(list) ? list : []).filter((r) => r && r.k && r.s > Date.now() - 3600e3).slice(0, 200)
      .map((r) => ({ k: key(r.k), s: Number(r.s) || 0, e: Number(r.e) || (Number(r.s) || 0) + 3600e3, t: String(r.t || '').slice(0, 200), ...(r.sw ? { sw: 1 } : {}), ...(r.a ? { a: 1 } : {}) }));
    f.save();
  }

  /** Add or remove one reminder (so devices with an older copy of the list can't wipe each other's). */
  reminder(pid, { add, remove }) {
    const f = this.of(pid);
    let list = f.data.reminders.filter((r) => r && r.k && r.e > Date.now());
    // (The key as stored — cut to 300 by key() — and the start as a number: else a long key or a start sent as text never matched.)
    if (remove) { const rk = key(remove.k), rs = Number(remove.s) || 0; list = list.filter((r) => !(r.k === rk && r.s === rs)); }
    if (add && add.k && !list.some((r) => r.k === key(add.k) && r.s === (Number(add.s) || 0))) {
      // (No end time: an hour after the start — kept only while r.e > now, one with e: 0 was dropped at once.)
      const r = { k: key(add.k), s: Number(add.s) || 0, e: Number(add.e) || (Number(add.s) || 0) + 3600e3, t: String(add.t || '').slice(0, 200) };
      if (add.sw) r.sw = 1; // switch to the channel when it starts
      if (add.auto) r.a = 1; // set automatically (a followed team's game: lib/routes-p8.js)
      list.push(r);
    }
    f.data.reminders = list.slice(-200);
    f.save();
    return f.data.reminders;
  }

  /** Forget one recent search (or all when q is empty). */
  removeSearch(pid, q) {
    const f = this.of(pid);
    f.data.searches = q ? f.data.searches.filter((x) => x !== q) : [];
    f.save();
  }

  addSearch(pid, q) {
    const f = this.of(pid);
    q = String(q || '').trim().slice(0, 80);
    if (!q || f.data.prefs.historyPaused) return;
    const lq = q.toLowerCase();
    f.data.searches = [q, ...f.data.searches.filter((x) => x.toLowerCase() !== lq && !lq.startsWith(x.toLowerCase()))].slice(0, 10);
    f.save();
  }

  impressions(pid, keys) {
    const f = this.of(pid);
    const imp = f.data.impressions, today = dayKey();
    // (3.2.0: counted less as time goes by, by half in a week. A good title shown for two days was hardly offered again, ever.)
    if (f.data.impDay !== today) {
      const days = f.data.impDay ? Math.max(1, Math.round((Date.parse(today) - Date.parse(f.data.impDay)) / 86400e3)) : 0;
      if (days) for (const k of Object.keys(imp)) { const n = Math.round(imp[k] * Math.pow(0.5, days / 7) * 100) / 100; if (n < 0.3) delete imp[k]; else imp[k] = n; }
      f.data.impDay = today;
    }
    for (const k of (Array.isArray(keys) ? keys : []).slice(0, 200).map(key)) imp[k] = (imp[k] || 0) + 1;
    const all = Object.keys(imp);
    if (all.length > 4000) for (const k of all.slice(0, all.length - 4000)) delete imp[k];
    f.save();
  }

  setHome(pid, home) {
    const f = this.of(pid);
    const h = home || {};
    const list = (a, n) => (Array.isArray(a) ? a : []).map(String).slice(0, n);
    f.data.home = { order: list(h.order, 60), hidden: list(h.hidden, 60), pinned: list(h.pinned, 30) };
    f.save();
    return f.data.home;
  }

  /** progressOnly: just forget where you were (Remove from Continue Watching), keep the history. */
  clearHistory(pid, k, progressOnly = false) {
    const f = this.of(pid);
    if (k) k = key(k); // (as stored: keys are cut to 300)
    if (k && progressOnly) { delete f.data.progress[k]; for (const [x, p] of Object.entries(f.data.progress)) if (p.sk === k) delete f.data.progress[x]; }
    else if (k) { f.data.history = f.data.history.filter((h) => h.k !== k && h.sk !== k); delete f.data.progress[k]; for (const [x, p] of Object.entries(f.data.progress)) if (p.sk === k) delete f.data.progress[x]; } else { f.data.history = []; f.data.progress = {}; f.data.searches = []; }
    if (f.data.failed && !(k && progressOnly)) f.data.failed = k ? f.data.failed.filter((x) => x.k !== k && x.sk !== k) : [];
    f.save();
  }

  /**
   * What didn't play for this profile lately (3.2.0: Settings → Help), the latest first: { k, sk, t, n, show, s, e, at, why
   * (causeOf in lib/errors.js), alt, c (how many times), ok (when it played since), told (reported by them) }. Asked for by
   * that page alone, so not in snapshot(). Nothing is kept while the history is paused.
   */
  didntPlay(pid, x) {
    const f = this.of(pid);
    if (!x || !x.k || f.data.prefs.historyPaused) return;
    const k = key(x.k), had = (f.data.failed || []).find((y) => y.k === k && !y.ok);
    const cut = (v) => (v ? String(v).slice(0, 200) : undefined);
    const row = { k, sk: x.sk ? key(x.sk) : undefined, t: cut(x.t), n: cut(x.n), show: cut(x.show), s: Number.isInteger(x.s) ? x.s : undefined, e: Number.isInteger(x.e) ? x.e : undefined, at: Date.now(), why: cut(x.why), alt: Number.isInteger(x.alt) ? x.alt : -1, c: ((had && had.c) || 0) + 1, told: (had && had.told) || undefined };
    f.data.failed = [row].concat((f.data.failed || []).filter((y) => y.k !== k)).slice(0, 8);
    f.save();
  }
  /** One of those played after all (ok), or has been reported (told). t: only as this (a channel's archive isn't the channel). */
  failedNow(pid, k, what, t) {
    const f = this.of(pid), r = (f.data.failed || []).find((y) => y.k === key(k));
    if (r && !r[what] && (!t || !r.t || r.t === t)) { r[what] = Date.now(); f.save(); }
  }
  failed(pid, days = 14) { return (this.of(pid).data.failed || []).filter((x) => x.at > Date.now() - days * 86400e3); }

  /**
   * Titles were renamed or merged in the catalogue (map: old key → new key): move everything saved under the old keys.
   * Returns how many things moved.
   */
  migrateKeys(pid, map) {
    if (!map || !map.size) return 0;
    const f = this.of(pid);
    const d = f.data;
    let n = 0;
    const to = (k) => { const v = k && map.get(k); if (v) { n++; return v; } return k; };
    const arr = (a) => { const out = []; for (const k of a || []) { const x = to(k); if (!out.includes(x)) out.push(x); } return out; };
    const obj = (o) => { const out = {}; for (const [k, v] of Object.entries(o || {})) { const x = to(k); if (!Object.prototype.hasOwnProperty.call(out, x) || x === k) out[x] = v; } return out; };
    // (3.0.9: two entries that are one title now, both watched: where it was watched last, and watched if either was —
    // whichever had the key that stayed won, so a film finished yesterday was back at five minutes from last month.)
    const prog = {};
    for (const [k, v] of Object.entries(d.progress || {})) {
      const x = to(k), had = Object.prototype.hasOwnProperty.call(prog, x) ? prog[x] : null;
      prog[x] = !had ? v : { ...((v.at || 0) > (had.at || 0) ? v : had), w: !!(v.w || had.w) };
    }
    d.progress = prog;
    for (const p of Object.values(d.progress)) if (p.sk) p.sk = to(p.sk);
    for (const h of d.history) { h.k = to(h.k); if (h.sk) h.sk = to(h.sk); }
    d.list = arr(d.list); d.favs = arr(d.favs); d.hidden = arr(d.hidden);
    d.ratings = obj(d.ratings); d.impressions = obj(d.impressions); d.newEps = obj(d.newEps);
    // (The episodes in each, too: else playing one under its new key never takes it off the New episodes count.)
    for (const ne of Object.values(d.newEps)) if (ne && Array.isArray(ne.eps)) ne.eps = arr(ne.eps);
    if (d.listAt) d.listAt = obj(d.listAt);
    if (d.ratedAt) d.ratedAt = obj(d.ratedAt);
    for (const b of d.bookmarks) { b.k = to(b.k); if (b.sk) b.sk = to(b.sk); }
    for (const x of d.failed || []) { x.k = to(x.k); if (x.sk) x.sk = to(x.sk); }
    for (const r of d.reminders) r.k = to(r.k);
    for (const q of d.queue || []) { q.k = to(q.k); if (q.sk) q.sk = to(q.sk); }
    // (3.0.9: the channel lists it made, its favourites' order and its subtitle timing: a channel whose key changed
    // was gone from them, though still a favourite.)
    const pr = d.prefs || {};
    if (Array.isArray(pr.chanLists)) for (const l of pr.chanLists) if (l && Array.isArray(l.keys)) l.keys = arr(l.keys);
    if (Array.isArray(pr.favOrder)) pr.favOrder = arr(pr.favOrder);
    if (pr.subDelay && typeof pr.subDelay === 'object') pr.subDelay = obj(pr.subDelay);
    if (pr.picks && typeof pr.picks === 'object') pr.picks = obj(pr.picks);
    if (pr.foundSubs && typeof pr.foundSubs === 'object') pr.foundSubs = obj(pr.foundSubs);
    if (pr.cwOff && typeof pr.cwOff === 'object') pr.cwOff = obj(pr.cwOff);
    if (pr.adsOff && typeof pr.adsOff === 'object') pr.adsOff = obj(pr.adsOff); // (3.4.0: a channel whose commercials are to be heard)
    if (n) f.save();
    return n;
  }

  /** Time watched over the last `days` days, per day (oldest first). */
  week(pid, days = 7) {
    const d = this.of(pid).data.days || {};
    const out = [];
    // (By calendar date, not 24-hour steps: across a clock change a day is 23 or 25 hours long, and the steps skipped
    // a day or listed one twice, counting its time twice in the last 7 days.)
    const t = new Date(); t.setHours(12, 0, 0, 0);
    t.setDate(t.getDate() - (days - 1));
    for (let i = 0; i < days; i++, t.setDate(t.getDate() + 1)) { const k = dayKey(t.getTime()); out.push({ day: k, ...(d[k] || { s: 0 }) }); }
    return out;
  }

  /** New episodes arrived for a show this profile follows. */
  addNewEpisodes(pid, showKey, epKeys) {
    const f = this.of(pid);
    const ne = f.data.newEps || (f.data.newEps = {});
    const cur = ne[showKey] || { eps: [] };
    // (Nothing new: all already listed. Not by the count — at the cap of 50 a new one keeps it at 50, and was dropped.)
    const had = new Set(cur.eps || []);
    if (!epKeys.some((k) => !had.has(k))) return false;
    const eps = [...new Set([...(cur.eps || []), ...epKeys])].slice(-50);
    ne[showKey] = { n: eps.length, at: Date.now(), eps };
    f.save();
    return true;
  }
  clearNewEpisodes(pid, showKey) {
    const f = this.of(pid);
    if (f.data.newEps && f.data.newEps[showKey]) { delete f.data.newEps[showKey]; f.save(); return true; }
    return false;
  }

  /** Everything the app needs at start-up for this profile. */
  snapshot(pid) {
    const d = this.of(pid).data;
    return {
      progress: d.progress, history: d.history.slice(0, 400), list: d.list, favs: d.favs, ratings: d.ratings, bookmarks: d.bookmarks.slice(0, 500),
      hidden: d.hidden, reminders: d.reminders, searches: d.searches, home: d.home, prefs: this.prefs(pid), newEps: d.newEps || {},
      queue: d.queue || [], listAt: d.listAt || {}, ratedAt: d.ratedAt || {},
    };
  }
}

module.exports = { UserData, PREFS, dayKey };
