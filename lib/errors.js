// Error reports: problems that happen on viewers' devices (and server errors) are sent here automatically, grouped
// into issues and kept so they can be looked at and fixed (Admin → Error reports, or data/error-reports.txt).
//
// Each report says what went wrong (message, stack — mapped from the bundled /app.js back to web/js/<file>:<line>, with
// the line of code), where (page, device, browser, screen, profile), what was playing (route, position, the player's
// state) and the last things that happened before it (pages, clicks, keys, server calls, player events).
// Secrets never get in: stream addresses lose their user names, passwords and tokens, on the device and again here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JsonFile } = require('./store');

const MAX_ISSUES = 300;
const MAX_SAMPLES = 5;
const KINDS = { error: 'Error', rejection: 'Unhandled promise error', console: 'Logged error', shown: 'Error shown to the viewer', playback: 'Playback failed', resource: 'File didn’t load', startup: 'App didn’t start', freeze: 'Page froze', slow: 'Slow to start', server: 'Server error', user: 'Reported by a viewer', copy: 'Doesn’t look like the right video' };
// A viewer's own "Report a problem": never grouped with others or dropped as a repeat, but limited per device.
const USER_PER_HOUR = 12;

/** Removes passwords, user names and tokens from text that may hold stream addresses or keys. */
function scrub(s) {
  if (s == null) return s;
  return String(s)
    .replace(/(\/\/)[^/@\s:]+:[^/@\s]+@/g, '$1…:…@') // http://user:pass@host
    .replace(/(\/(?:live|movie|movies|series|timeshift|timeshifts|play|hls|stream)\/)[^/\s?#]+\/[^/\s?#]+\//gi, '$1…/…/') // Xtream /live/user/pass/
    // (3.0.10: the short way most playlists write a channel, http://host/user/pass/123 — it went into reports whole; and an
    // address inside another one, or a portal's play_token.)
    .replace(/(\bhttps?:\/\/[^/\s"'<>]+\/)(?!(?:api|[ckhr])\/)[^/\s?#"'<>]+\/[^/\s?#"'<>]+\/(?=\d+(?:\.\w{2,5})?(?![\w/.-]))/gi, '$1…/…/')
    .replace(/(%2F(?:live|movies?|series|timeshifts?|play|hls|stream)%2F)(?:(?!%2F)[^\s&"'])+%2F(?:(?!%2F)[^\s&"'])+%2F/gi, '$1…%2F…%2F')
    .replace(/((?:%3F|%26)(?:username|password|token|mac|auth|key)%3D)(?:(?!%26)[^\s&"'])+/gi, '$1…')
    .replace(/([?&;](?:username|user|password|pass|pwd|token|access_token|play_token|auth|key|api_key|apikey|api-key|sig|signature|mac|sn|serial|e|hash|session|sid)=)[^&#\s"']+/gi, '$1…')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, '$1 …')
    .replace(/\biptv_[A-Za-z0-9_-]{16,}/g, 'iptv_…')
    .replace(/([A-Za-z0-9_-]{48,})/g, (m) => m.slice(0, 6) + '…');
}
/**
 * Likely secrets in a viewer's own words ("my PIN is 4321", "password: hunter2"): the number after PIN, code or
 * passcode, and whatever follows "password", are replaced with "…". (The same is done on the device: problem.js.)
 */
const NOTE_WORDS = /^(are|and|or|but|not|doesn'?t|does|did|didn'?t|won'?t|isn'?t|wrong|again|for|the|a|an|it|in|on|box|field|screen|prompt|page|keeps|asked|needed|needs|required|works?|changed?)[.,;:!?]*$/i;
function scrubNote(s) {
  return String(s == null ? '' : s).replace(/\b(pin ?codes?|pass ?codes?|pins?|codes?|passwords?|passwd|pwd|pw)\b((?:\s+(?:is|was|=|of|to|it'?s|its))*\s*[:=#-]?\s*)(\S+)/gi, (m, w, mid, tok) => {
    if (NOTE_WORDS.test(tok)) return m;
    if (/^p(ass ?w|w)/i.test(w) && !/^pass ?codes?$/i.test(w)) return w + mid + '…';
    if (/^codes?$/i.test(w) ? /\d{4,}/.test(tok) : /\d/.test(tok)) return w + mid + '…';
    return m;
  });
}
const clip = (s, n) => { s = s == null ? '' : String(s); return s.length > n ? s.slice(0, n) + '…' : s; };
/** Deep copy with every string scrubbed and clipped, depth/size limited. */
function clean(v, depth = 0, n = 400) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return clip(scrub(v), n);
  if (depth > 4) return undefined;
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => clean(x, depth + 1, n));
  // (A client's "__proto__" key would set the copy's prototype instead, so it seemed to have whatever keys that held.)
  if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 60)) if (k !== '__proto__') o[clip(k, 40)] = clean(v[k], depth + 1, n); return o; }
  return undefined;
}

/** Groups messages that differ only by numbers, quoted names or addresses. */
function normMsg(m) {
  return String(m || '').toLowerCase()
    .replace(/https?:\/\/\S+/g, 'URL').replace(/“[^”]*”|"[^"]*"|'[^']*'|‘[^’]*’/g, '…')
    .replace(/\b[0-9a-f]{8,}\b/g, 'ID').replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// What a stream's provider said, as the player passes it on (lib/media.js friendlyFfmpegError).
/**
 * What a problem comes down to (3.2.0), for Admin → Error reports to put together: 'said' (somebody reported it), 'copy'
 * (may be the wrong film), 'refused', 'busy', 'gone' and 'down' (the provider said no, has every connection in use, hasn't
 * got it any more, or has a problem itself), 'format' (the device can't play it), 'slow', 'play' (any other reason),
 * 'held' (the server's computer was busy), 'server', 'start' (the app froze or didn't open) and 'app' (a fault in it).
 */
function causeOf(is) {
  const k = is.kind, m = String(is.title || '');
  if (k === 'user') return 'said';
  if (k === 'copy' || k === 'slow') return k;
  if (k === 'server') return /^The server was busy and didn’t answer/.test(m) ? 'held' : 'server';
  if (k === 'startup' || k === 'freeze') return 'start';
  if (k !== 'playback') return 'app';
  if (/connections? (?:are|is) in use|every connection|too many streams/i.test(m)) return 'busy';
  if (/doesn’t exist|no longer|\b(?:404|410)\b|missing or broken|isn’t available/i.test(m)) return 'gone';
  if (/refused|limiting connections|\b(?:401|403|429|4xx)\b/i.test(m)) return 'refused';
  if (/server had a problem|couldn’t reach|\b5\d\d\b/i.test(m)) return 'down';
  if (/timed out|in time\b|too slow/i.test(m)) return 'slow';
  if (/decod|codec|format|DRM|copy-protect|isn’t a playable/i.test(m)) return 'format';
  return 'play';
}
/**
 * "The server was busy and didn't answer for 4 s — while …" (server.js, by itself): one report for all of them (3.4.0). What
 * else was going on is in its title, so each mixture of jobs was a report of its own: 50 of 71 open ones, all the same
 * trouble. What it was each time is counted on the one report instead (busy: { n, long: the longest in seconds, why, days }).
 */
const HELD = /^The server was busy and didn’t answer/;
const HELD_WHY = [
  ['outside', /the computer or its disk held it up/], ['memory', /cleaning up memory/], ['lists', /\brefreshing /], ['catalogue', /putting the catalogue together|linking the channels|saving the catalogue/],
  ['guides', /the TV guides/], ['backup', /making a backup/], ['details', /TMDB|copies’ lengths|episode details|who is in each title|people’s pages|into categories|recommendations/], ['converting', /conversions? playing/],
];
/** What was going on, as the title says it: some of HELD_WHY's, or 'none'. */
const heldWhy = (title) => { const w = String(title).split(' — while ').slice(1).join(' '), l = HELD_WHY.filter(([, re]) => re.test(w)).map(([k]) => k); return l.length ? l : ['none']; };
const heldSecs = (title) => Number((/for ([\d.]+) s/.exec(String(title)) || [])[1]) || 0;
const HELD_DAYS = 60;
const plainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const DAY = 86400e3;
const HELD_FP = 'server|busy', idOf = (fp) => crypto.createHash('sha1').update(fp).digest('hex').slice(0, 10), heldId = () => idOf(HELD_FP);
/** Whether an open report says a title didn't play: every way failed, or somebody said so. (Slow, or maybe the wrong film: it played.) */
const notPlayed = (is) => is.status === 'open' && (is.kind === 'playback' || (is.kind === 'user' && (is.samples || []).some((s) => s && s.extra && (s.extra.failed === true || s.extra.choice === 'play'))));
const MAX_KEYS = 60; // titles kept by key on one report (a provider's refusals are one report, whatever was asked for)
const PROVIDER_SAID = /^The provider (refused this stream|says this stream doesn’t exist|is limiting)|^The provider’s server had a problem|^Couldn’t reach the provider/;

/** What the app had tried when it gave up: { ways, copies } — how many ways of playing, on how many copies; null when nothing was. */
function triedOf(s) {
  const at = s && s.extra && Array.isArray(s.extra.attempts) ? s.extra.attempts : [];
  return at.length ? { ways: at.length, copies: new Set(at.map((a) => (Number.isInteger(a.alt) ? a.alt : -1))).size, conv: at.some((a) => a.via === 'session') } : null;
}

class ErrorReports {
  /**
   * opts: { dataDir, log, version, root } — root: the app folder (for server stack frames and code lines).
   * sourceOf(title's key, copy) → { id, name } of the list it comes from, or null: set by server.js.
   * titleOf(title's key) → { n, sk } (its name; an episode's series), or null: set by server.js.
   * onUser(profile, title's key): somebody reported a title themselves.
   */
  constructor({ dataDir, log = () => {}, version = '', root = '' }) {
    this.log = log;
    this.version = version;
    this.root = root;
    this.store = new JsonFile(path.join(dataDir, 'error-reports.json'), { on: true, issues: [] }, { delay: 2000, background: true });
    // (Written without holding the server up: 300 issues with 5 samples each is tens of MB, and while errors keep
    // coming it was written every 2 s, each time stopping every request for a few hundred ms.)
    if (!Array.isArray(this.store.data.issues)) this.store.data.issues = [];
    this.txtFile = path.join(dataDir, 'error-reports.txt');
    this.bundles = new Map(); // bundle version → { files: [{ file, start, end }], src: Map(file → lines) }
    this.rate = new Map(); // ip → { at, n }
    this.hour = { at: 0, n: 0 };
    this.lineCache = new Map();
    this.userRate = new Map(); // ip|profile → [times] (viewers' own reports)
    try { this._ran(); this._oneHeld(); } catch (e) { log(`Error reports: ${e.message}`); }
  }
  /** Since when which version of the server runs here ([[version, when], …], the last twelve): see over(). */
  _ran() {
    const d = this.store.data;
    if (!Array.isArray(d.ran)) d.ran = [];
    const last = d.ran[d.ran.length - 1];
    if (!this.version || (Array.isArray(last) && last[0] === this.version)) return;
    d.ran.push([this.version, Date.now()]);
    if (d.ran.length > 12) d.ran.splice(0, d.ran.length - 12);
    this.store.save();
  }
  /** The reports of the server being busy kept one for each wording, by versions before 3.4.0: put together as one. */
  _oneHeld() {
    const old = this.store.data.issues.filter((x) => x && x.kind === 'server' && HELD.test(x.title || '')), id = heldId();
    if (!old.length || (old.length === 1 && old[0].id === id)) return;
    old.sort((a, b) => b.last - a.last);
    const open = old.some((x) => x.status === 'open'), one = { ...old[0], id, status: open ? 'open' : 'fixed', count: 0, devices: {}, versions: [], items: {}, samples: [], busy: { n: 0, long: 0, why: {}, days: {} } };
    if (open) { delete one.fixedAt; delete one.fixedV; delete one.fixedSeen; delete one.fixedOn; }
    for (const x of old) {
      const n = Number(x.count) || 1, b = plainObj(x.busy) ? x.busy : null, samples = Array.isArray(x.samples) ? x.samples : [];
      one.count += n;
      one.first = Math.min(one.first, x.first || one.first);
      one.busy.n += b ? b.n : n;
      one.busy.long = Math.max(one.busy.long, b ? b.long : 0, heldSecs(x.title), ...samples.map((s) => heldSecs(s && s.message)));
      if (b) { for (const k of ['why', 'days']) for (const [w, c] of Object.entries(b[k] || {})) one.busy[k][w] = (one.busy[k][w] || 0) + c; } else for (const w of heldWhy(x.title)) one.busy.why[w] = (one.busy.why[w] || 0) + n;
      for (const v of x.versions || []) if (!one.versions.includes(v)) one.versions.push(v);
      one.samples.push(...samples);
    }
    one.versions = one.versions.slice(-6);
    one.samples = one.samples.sort((a, b) => b.at - a.at).slice(0, MAX_SAMPLES);
    this.store.data.issues = this.store.data.issues.filter((x) => !old.includes(x)).concat(one);
    this.store.save();
    this._writeText();
    this.log(`Error reports: ${old.length} of the server being busy for a moment are one now`);
  }
  /**
   * Whether an open report looks over: it hasn't come back for three times as long as it usually took to (four days at the
   * least, a week when it came once, a month at the most), with the server having run a day of it. → { days it hasn't, v: the version it was last seen on,
   * upd: whether there has been an update since }, or null. Never what somebody reported themselves: that wants an answer.
   */
  over(is, now = Date.now()) {
    if (!is || is.status !== 'open' || is.kind === 'user') return null;
    const gap = is.count > 1 ? (is.last - is.first) / (is.count - 1) : 0, ran = this.store.data.ran || [], began = Array.isArray(ran[ran.length - 1]) ? ran[ran.length - 1][1] : now;
    if (now - is.last < (is.count > 1 ? Math.min(30 * DAY, Math.max(4 * DAY, 3 * gap)) : 7 * DAY) || now - began < DAY) return null;
    const v = ((is.samples || [])[0] || {}).server || '';
    return { days: Math.floor((now - is.last) / DAY), v, upd: !!v && v !== this.version && is.last < began };
  }
  get on() { return this.store.data.on !== false; }
  set on(v) { this.store.data.on = !!v; this.store.save(); }

  // ------------------------------------------------------------ mapping /app.js back to web/js files
  /**
   * Called when the web bundle is built: which lines of /app.js came from which file. The bundle is each file as
   * "/* name *\/\n" + its text, joined with "\n;\n" (see buildBundle in server.js).
   */
  setBundle(v, parts, later) {
    const src = new Map();
    const linesOf = (list) => {
      const files = [];
      let line = 1; // the "/* name */" line
      for (const p of list || []) {
        const lines = p.text.split('\n');
        files.push({ file: p.file, start: line + 1, end: line + lines.length });
        src.set(p.file, lines);
        line += lines.length + 2;
      }
      return files;
    };
    this.bundles.set(v, { files: linesOf(parts), admin: linesOf(later), src }); // (admin: /admin.js, made the same way)
    while (this.bundles.size > 3) this.bundles.delete(this.bundles.keys().next().value);
    this.current = v;
  }
  /** "…/app.js?v=x:1234:56" → { file: 'web/js/player.js', line, col, code }. */
  _mapApp(line, col, v, admin) {
    const b = this.bundles.get(v) || (v ? null : this.bundles.get(this.current));
    if (!b) return null;
    const f = (admin ? b.admin : b.files).find((x) => line >= x.start && line <= x.end);
    if (!f) return null;
    const l = line - f.start + 1;
    const lines = b.src.get(f.file) || [];
    return { file: `web/js/${f.file}`, line: l, col, code: clip((lines[l - 1] || '').trim(), 220) };
  }
  _codeLine(rel, line) {
    if (!this.root || !/^(server\.js|lib\/[\w.-]+\.js)$/.test(rel)) return '';
    let lines = this.lineCache.get(rel);
    if (!lines) { try { lines = fs.readFileSync(path.join(this.root, rel), 'utf8').split('\n'); } catch { lines = []; } this.lineCache.set(rel, lines); if (this.lineCache.size > 40) this.lineCache.delete(this.lineCache.keys().next().value); }
    return clip((lines[line - 1] || '').trim(), 220);
  }
  /**
   * Rewrites a stack so each frame names the source file and line (and adds that line of code). Returns
   * { stack, frames: [{ fn, file, line, col, code }] }. Works for Chrome/Edge/Node ("at fn (url:l:c)") and
   * Safari/Firefox ("fn@url:l:c").
   */
  mapStack(stack, v) {
    const out = [], frames = [];
    for (const raw of String(stack || '').split('\n').slice(0, 40)) {
      // (A line longer than any real stack line isn't matched: a crafted one — "at", thousands of spaces — took the
      // pattern seconds, with the whole server waiting.)
      const m = raw.length > 400 ? null : /^\s*(?:at\s+(?:(.*?)\s+\()?|(.*?)@)?(.*?):(\d+):(\d+)\)?\s*$/.exec(raw);
      if (!m || !m[3]) { out.push(scrub(raw)); continue; }
      const fn = (m[1] || m[2] || '').trim() || '(anonymous)';
      const url = m[3], line = +m[4], col = +m[5];
      let fr = null;
      if (/\/(app|admin)\.js(\?|$)/.test(url)) {
        const vm = /[?&]v=([\w-]+)/.exec(url);
        fr = this._mapApp(line, col, vm ? vm[1] : v, /\/admin\.js/.test(url));
      } else if (this.root && url.startsWith(this.root)) {
        const rel = path.relative(this.root, url).split(path.sep).join('/');
        fr = { file: rel, line, col, code: this._codeLine(rel, line) };
      } else if (/^(node:|internal\/)/.test(url)) {
        fr = { file: url, line, col, code: '' };
      } else if (/\/vendor\//.test(url)) {
        fr = { file: url.replace(/^.*\/vendor\//, 'public/vendor/').replace(/\?.*$/, ''), line, col, code: '' };
      }
      if (fr) { frames.push({ fn, ...fr }); out.push(`    at ${fn} (${fr.file}:${fr.line}:${fr.col})${fr.code ? '\n        > ' + fr.code : ''}`); }
      else out.push(scrub(raw));
    }
    return { stack: out.join('\n'), frames };
  }

  // ------------------------------------------------------------ receiving
  /** Too many reports from one place: drop the rest for a while. */
  allowed(ip) {
    const now = Date.now();
    if (now - this.hour.at > 3600e3) this.hour = { at: now, n: 0 };
    if (++this.hour.n > 2000) return false;
    let r = this.rate.get(ip);
    if (!r || now - r.at > 60e3) { r = { at: now, n: 0 }; this.rate.set(ip, r); }
    if (this.rate.size > 500) this.rate.delete(this.rate.keys().next().value);
    return ++r.n <= 40;
  }

  /** A viewer's own reports: at most USER_PER_HOUR an hour from one device and profile. */
  userAllowed(key) {
    const now = Date.now();
    const list = (this.userRate.get(key) || []).filter((t) => now - t < 3600e3);
    if (list.length >= USER_PER_HOUR) { this.userRate.set(key, list); return false; }
    list.push(now);
    this.userRate.delete(key);
    this.userRate.set(key, list);
    if (this.userRate.size > 500) this.userRate.delete(this.userRate.keys().next().value);
    return true;
  }

  /**
   * One report from a device. meta: { device, profile, ip }. Returns the issue (or null when off or not usable).
   * Reports a viewer sent themselves (kind "user") are kept even when automatic collection is off.
   */
  add(rep, meta = {}) {
    if (!rep || typeof rep !== 'object') return null;
    const kind = Object.prototype.hasOwnProperty.call(KINDS, rep.kind) ? rep.kind : 'error'; // (not "constructor", "toString"…)
    if (!this.on && kind !== 'user') return null;
    if (kind === 'user' && !this.userAllowed(`${meta.ip || ''}|${meta.profile || ''}`)) return null;
    const v = clip(String(rep.v || ''), 20);
    const message = clip(scrub(rep.message || rep.name || 'Unknown error'), 1000);
    const mapped = this.mapStack(clip(String(rep.stack || ''), 12000), v);
    // A source position without a stack (old browsers, "error" events): map that too.
    let where = mapped.frames.find((f) => !/^(public\/vendor|node:|internal)/.test(f.file)) || null;
    if (!where && rep.source && rep.source.line) {
      const s = rep.source;
      where = /\/app\.js/.test(s.file || '') ? this._mapApp(+s.line, +s.col || 0, v) : { file: clip(scrub(s.file || ''), 200), line: +s.line, col: +s.col || 0, code: '' };
      if (where) where.fn = '';
    }
    const extra = clean(rep.extra, 0, 600) || {};
    // (What the report's pages expect: lists of objects — anything else made the report impossible to open.)
    if ('attempts' in extra) extra.attempts = Array.isArray(extra.attempts) ? extra.attempts.filter((a) => a && typeof a === 'object') : [];
    if ('raced' in extra) extra.raced = Array.isArray(extra.raced) ? extra.raced.filter((a) => a && typeof a === 'object') : [];
    if (kind === 'user' && extra.note) extra.note = scrubNote(extra.note);
    let fp;
    // Each viewer's report is its own issue, so no note is lost among others.
    if (kind === 'user') fp = ['user', Date.now(), crypto.randomBytes(6).toString('hex')].join('|');
    else if (kind === 'playback') fp = ['playback', normMsg(message), (extra.attempts || []).map((a) => a && a.via).join('>')].join('|');
    else if (kind === 'resource') fp = ['resource', normMsg(message)].join('|');
    else fp = [kind === 'rejection' || kind === 'console' ? 'error' : kind, normMsg(message), where ? `${where.file}:${where.fn || where.line}` : ''].join('|');
    // (3.0.12: a provider that refuses or breaks down isn't something to mend here, and each way of saying no — a 500, a
    // 4xx ten seconds later — was a report of its own, times every order things were tried in. One for each provider,
    // with its name and the titles, which is what the admin can take up with it.)
    let from = null;
    if (kind === 'playback' && PROVIDER_SAID.test(message) && this.sourceOf) {
      const last = (extra.attempts || []).slice(-1)[0] || {}, item = extra.item && typeof extra.item === 'object' ? extra.item : {};
      try { from = this.sourceOf(String(item.k || ''), Number.isInteger(last.alt) ? last.alt : -1); } catch {}
      if (from) { fp = ['playback', 'provider', from.id].join('|'); where = null; extra.provider = clip(from.name, 60); }
    }
    const sample = {
      at: Date.now(), clientAt: Number(rep.at) || 0, v, server: this.version, kind,
      device: clip(meta.device || '', 80), profile: clip(meta.profile || '', 60),
      message, name: clip(scrub(rep.name || ''), 80), stack: clip(mapped.stack, 9000), where,
      page: clip(scrub(rep.page || ''), 200), count: Math.max(1, Math.min(10000, Number(rep.count) || 1)),
      ctx: clean(rep.ctx, 0, 300) || {}, extra, crumbs: (Array.isArray(rep.crumbs) ? rep.crumbs.slice(-60) : []).filter((c) => c && typeof c === 'object' && !Array.isArray(c))
        // (Only what a step has — when, what kind, what, how many times: anything else in one made each sample up to
        // a quarter of a MB, kept and written over and over.)
        .map((c) => clean({ t: c.t, k: c.k, m: c.m, n: c.n }, 1, 300)),
    };
    return this._record(fp, kind, message, where, sample, from ? { ...meta, from: extra.provider } : meta);
  }

  /** A server error (a request that failed with a 500, or an exception nothing caught). meta: { method, path, profile, device, where } */
  addServer(err, meta = {}) {
    if (!this.on) return null;
    try {
      const message = clip(scrub((err && err.message) || String(err)), 1000);
      const mapped = this.mapStack(String((err && err.stack) || ''), '');
      const where = mapped.frames.find((f) => !/^(node:|internal)/.test(f.file)) || null;
      const fp = HELD.test(message) ? HELD_FP : ['server', normMsg(message), where ? `${where.file}:${where.fn || where.line}` : ''].join('|');
      const sample = {
        at: Date.now(), v: this.current || '', server: this.version, kind: 'server', device: clip(meta.device || '', 80), profile: clip(meta.profile || '', 60),
        message, name: clip((err && err.name) || '', 80), stack: clip(mapped.stack, 9000), where, page: clip(scrub(meta.path ? `${meta.method || ''} ${meta.path}` : meta.where || ''), 200), count: 1,
        ctx: { node: process.version, platform: process.platform, uptime: Math.round(process.uptime()), rss: process.memoryUsage().rss }, extra: {}, crumbs: [],
      };
      return this._record(fp, 'server', message, where, sample, meta);
    } catch { return null; }
  }

  _record(fp, kind, message, where, sample, meta) {
    const issues = this.store.data.issues;
    const id = idOf(fp);
    let is = issues.find((x) => x.id === id);
    const fresh = !is;
    if (!is) {
      is = { id, kind, title: message, where: where ? `${where.file}:${where.line}${where.fn ? ' in ' + where.fn : ''}` : '', first: sample.at, last: sample.at, count: 0, devices: {}, versions: [], items: {}, status: 'open', samples: [] };
      issues.push(is);
    }
    // What the viewer said, kept on the issue so the list can show it.
    if (kind === 'user') { const ex = sample.extra || {}; is.choice = clip(ex.choiceLabel || ex.choice || '', 80); is.note = clip(ex.note || '', 600); }
    // Marked fixed, but it happened again on a newer version of the app: open again.
    let back = false;
    // (A TV still on a bundle where it was already seen before it was marked fixed says nothing new: not again.)
    const seen = kind !== 'server' && sample.v && Array.isArray(is.fixedSeen) && is.fixedSeen.includes(sample.v);
    // (The server being busy for a moment is never quite over: put away, it's back with the next version, as it's said, not with the next moment.)
    const held = fp === HELD_FP;
    if (is.status === 'fixed' && !seen && (held ? is.fixedOn !== this.version : !is.fixedV || sample.v !== is.fixedV || kind === 'server')) { is.status = 'open'; is.reopened = (is.reopened || 0) + 1; back = true; }
    is.last = sample.at;
    is.count += sample.count;
    is.title = message;
    if (where) is.where = `${where.file}:${where.line}${where.fn ? ' in ' + where.fn : ''}`;
    else if (meta.from) is.where = meta.from;
    if (held) {
      const b = plainObj(is.busy) ? is.busy : (is.busy = { n: 0, long: 0, why: {}, days: {} }), d = dayOf(sample.at);
      b.n++; b.long = Math.max(b.long, heldSecs(message)); b.days[d] = (b.days[d] || 0) + 1;
      for (const w of heldWhy(message)) b.why[w] = (b.why[w] || 0) + 1;
      for (const k of Object.keys(b.days).sort().slice(0, -HELD_DAYS)) delete b.days[k];
    }
    const dev = sample.device || (kind === 'server' ? '' : 'unknown device'); // (the server's own doing: no device's)
    // (Own keys only: a device or title named "constructor" or "toString" read Object's and stored "function Object() …1".)
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    if (dev && (own(is.devices, dev) || Object.keys(is.devices).length < 20)) is.devices[dev] = (own(is.devices, dev) ? is.devices[dev] : 0) + sample.count;
    if (sample.v && !is.versions.includes(sample.v)) { is.versions.push(sample.v); if (is.versions.length > 6) is.versions.shift(); }
    const item = sample.extra && sample.extra.item && sample.extra.item.n;
    if (item && item !== '__proto__' && (own(is.items, item) || Object.keys(is.items).length < 30)) is.items[item] = (own(is.items, item) ? is.items[item] : 0) + 1;
    // (3.2.0: and by key, with its series: "Why didn't this play?" in a title's menu. The latest ones.)
    const ik = item && sample.extra.item.k && clip(String(sample.extra.item.k), 300);
    if (ik && ik !== '__proto__') {
      const t = this.titleOf ? this.titleOf(ik) : null, sk = (t && t.sk) || sample.extra.item.sk;
      if (!is.keys || typeof is.keys !== 'object') is.keys = {};
      for (const k of [ik, sk && clip(String(sk), 300)]) if (k && k !== '__proto__') { delete is.keys[k]; is.keys[k] = sample.at; }
      const all = Object.keys(is.keys);
      if (all.length > MAX_KEYS) for (const k of all.sort((a, b) => is.keys[a] - is.keys[b]).slice(0, all.length - MAX_KEYS)) delete is.keys[k];
    }
    is.samples.unshift(sample);
    if (is.samples.length > MAX_SAMPLES) is.samples.length = MAX_SAMPLES;
    if (issues.length > MAX_ISSUES) {
      issues.sort((a, b) => (a.status === 'fixed') - (b.status === 'fixed') || b.last - a.last);
      issues.length = MAX_ISSUES;
    }
    this.store.save();
    this._writeText();
    if (fresh || back) this.log(`Error report (${fresh ? 'new' : 'back again'}): ${KINDS[kind] || kind} — ${clip(message, 160)}${is.where ? ` — at ${is.where}` : ''}${dev ? ` (${dev})` : ''}. Details: Admin → Error reports, or data/error-reports.txt`);
    return is;
  }

  // ------------------------------------------------------------ looking at them
  /** fresh: how many of the open ones came (or came again) since this profile last opened the page. (Not the server having
      been busy for a moment: it caught up by itself, and nobody is needed for it. 3.4.0) */
  summary(pid) { const open = this.store.data.issues.filter((x) => x.status === 'open'), seen = this.seenAt(pid), fresh = open.filter((x) => x.last > seen && x.id !== heldId()); return { on: this.on, open: open.length, last: (fresh.length ? fresh : open).reduce((m, x) => Math.max(m, x.last), 0), fresh: fresh.length }; }
  /** When a profile last looked at the reports. Never: a day ago, so what was there long before isn't all "new" at once. */
  seenAt(pid) { const s = this.store.data.seen; return (s && Object.prototype.hasOwnProperty.call(s, String(pid)) && Number(s[pid])) || Date.now() - 86400e3; }
  look(pid) { const d = this.store.data; if (!d.seen || typeof d.seen !== 'object') d.seen = {}; d.seen[String(pid)] = Date.now(); this.store.save(); }
  list() {
    return this.store.data.issues.slice().sort((a, b) => b.last - a.last).map((x) => ({ ...x, samples: undefined, sample: x.samples[0], label: KINDS[x.kind] || x.kind, cause: causeOf(x), tried: triedOf(x.samples[0]), over: this.over(x) || undefined, who: [...new Set((x.samples || []).map((s) => s.profile).filter(Boolean))].slice(0, 4) }));
  }
  /** The reports a title (a series: any of its episodes) is in. */
  about(k) {
    k = String(k || '');
    return k ? this.store.data.issues.filter((x) => (x.keys && typeof x.keys === 'object' && Object.prototype.hasOwnProperty.call(x.keys, k)) || (x.samples || []).some((s) => { const i = s && s.extra && s.extra.item; return !!i && (i.k === k || i.sk === k); })) : [];
  }
  /** Those still open that say it didn't play: how many, and when it last didn't. */
  whyNot(k) { const l = this.about(k).filter(notPlayed); return { n: l.length, last: l.reduce((m, x) => Math.max(m, (x.keys && x.keys[k]) || x.last), 0) }; }
  get(id) { return this.store.data.issues.find((x) => x.id === id) || null; }
  setStatus(id, status) {
    const is = this.get(id);
    if (!is) return null;
    is.status = status === 'fixed' ? 'fixed' : 'open';
    is.fixedAt = is.status === 'fixed' ? Date.now() : undefined;
    is.fixedV = is.status === 'fixed' ? this.current || '' : undefined;
    is.fixedOn = is.status === 'fixed' ? this.version : undefined;
    is.fixedSeen = is.status === 'fixed' ? (is.versions || []).slice() : undefined;
    this.store.save(); this._writeText();
    return is;
  }
  remove(id) { const a = this.store.data.issues; const i = a.findIndex((x) => x.id === id); if (i >= 0) a.splice(i, 1); this.store.save(); this._writeText(); return i >= 0; }
  clear(which = 'all') { this.store.data.issues = which === 'fixed' ? this.store.data.issues.filter((x) => x.status !== 'fixed') : []; this.store.save(); this._writeText(); }

  /** Plain text of the issues (newest first) — for pasting into a bug report or a chat. */
  text(issues, { samples = 2 } = {}) {
    issues = issues || this.list().filter((x) => x.status === 'open');
    const when = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '');
    const lines = [`Error reports — ${issues.length} issue${issues.length === 1 ? '' : 's'} · server ${this.version} · app ${this.current || '?'} · written ${when(Date.now())}`, ''];
    for (const x of issues) {
      const is = x.samples ? x : this.get(x.id) || x;
      lines.push('='.repeat(100));
      lines.push(`[${is.id}] ${KINDS[is.kind] || is.kind}: ${is.title}`);
      if (is.kind === 'user') { lines.push(`Viewer chose: ${is.choice || '?'}`); lines.push(`Viewer’s note: ${is.note ? is.note.replace(/\s*\n\s*/g, ' / ') : '(none)'}`); }
      lines.push(`Status: ${is.status}${is.reopened ? ` (came back ${is.reopened}×)` : ''} · ${is.count}× · first ${when(is.first)} · last ${when(is.last)}${((v) => (v && v !== this.version ? ` (on version ${v})` : ''))(((is.samples || [])[0] || {}).server)}${((o) => (o ? ` · looks over: not for ${o.days} days` : ''))(this.over(is))}`);
      if (is.where) lines.push(`Where: ${is.where}`);
      if (plainObj(is.busy)) lines.push(`Busy: ${is.busy.n}×, the longest ${is.busy.long} s · what was going on: ${Object.entries(is.busy.why || {}).sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} (${n})`).join(', ')}`);
      if (Object.keys(is.devices || {}).length) lines.push(`Devices: ${Object.entries(is.devices || {}).map(([d, n]) => `${d} (${n})`).join(', ')}`);
      lines.push(`App versions: ${(is.versions || []).join(', ')}`);
      if (Object.keys(is.items || {}).length) lines.push(`Titles: ${Object.entries(is.items).map(([n, c]) => `${n} (${c})`).join(', ')}`);
      for (const s of (is.samples || []).slice(0, samples)) {
        lines.push('-'.repeat(100));
        lines.push(`${when(s.at)} · ${s.device}${s.profile ? ' · profile ' + s.profile : ''} · app ${s.v || '?'} · server ${s.server}${s.count > 1 ? ` · ${s.count}× on this page` : ''}`);
        if (s.page) lines.push(`Page: ${s.page}`);
        lines.push(`Message: ${s.name && !s.message.startsWith(s.name) ? s.name + ': ' : ''}${s.message}`);
        if (s.stack) lines.push('Stack:', s.stack);
        else if (s.where) lines.push(`At: ${s.where.file}:${s.where.line}:${s.where.col}${s.where.code ? '\n        > ' + s.where.code : ''}`);
        if (s.extra && Object.keys(s.extra).length) lines.push('Details: ' + JSON.stringify(s.extra, null, 1).replace(/\n\s*/g, ' '));
        if (s.ctx && s.ctx.player) lines.push('Player: ' + JSON.stringify(s.ctx.player).replace(/\n\s*/g, ' '));
        if (s.ctx) { const c = { ...s.ctx }; delete c.player; lines.push('Device: ' + JSON.stringify(c)); }
        if (s.crumbs && s.crumbs.length) { lines.push('Before it (oldest first; seconds before the error):'); for (const c of s.crumbs) lines.push(`  -${((c && c.t) / 1000 || 0).toFixed(1)}s ${c && c.k}: ${c && c.m}`); }
      }
      lines.push('');
    }
    return lines.join('\n');
  }
  _writeText() {
    clearTimeout(this._tt);
    this._tt = setTimeout(() => {
      // (Written in the background: it's several MB when there are many issues.)
      let text; try { text = this.text(null, { samples: 3 }); } catch { return; }
      const tmp = this.txtFile + '.tmp';
      fs.promises.writeFile(tmp, text).then(() => fs.promises.rename(tmp, this.txtFile)).catch(() => {});
    }, 3000);
    if (this._tt.unref) this._tt.unref();
  }

  /** The routes: POST /api/client-errors (any signed-in device) and the admin's. */
  install({ route, requireAdmin, readBody, HttpError, clientIp }) {
    route('POST', '/api/client-errors', async (req, res, p, q, ctx) => {
      // (3.0.10: a device sends ten at a time, each up to some 30 KB: past 256 KB they were refused by hanging up, so it
      // kept them and sent the same ten again at every start, and none ever came.)
      const buf = await readBody(req, 1024 * 1024);
      let b;
      try { b = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON body'); }
      let reps = b && Array.isArray(b.reports) ? b.reports.slice(0, 20) : []; // (a body of just `null` threw: a 500 and a server error report)
      // Off: only what a viewer reported themselves.
      if (!this.on) { reps = reps.filter((r) => r && r.kind === 'user'); if (!reps.length) return { ok: true, off: true }; }
      if (!this.allowed(clientIp(req))) return { ok: false, slow: true };
      const meta = { device: (ctx.sess && ctx.sess.name) || '', profile: (ctx.profile && ctx.profile.name) || '', ip: clientIp(req) };
      let n = 0;
      for (const r of reps) if (this.add(r, meta)) { n++; if (r.kind === 'user' && this.onUser && ctx.profile && r.extra && r.extra.item && r.extra.item.k) this.onUser(ctx.profile, String(r.extra.item.k)); }
      return { ok: true, n };
    }, 'site');
    // (Without each issue's latest full report: the page only shows the summary, and opens one by one —
    // 300 full reports made this answer tens of MB.)
    // (k: only those a title is in.)
    route('GET', '/api/admin/errors', (req, res, p, q, ctx) => {
      requireAdmin(ctx);
      const k = (q && q.get('k')) || '', mine = k && new Set(this.about(k).map((x) => x.id));
      const about = k ? { k, n: ((this.titleOf && this.titleOf(k)) || {}).n || '' } : undefined;
      // (What it says of this title: a provider's one report goes by what was asked of it last, whichever title that was.)
      const said = (x) => { const s = k && (this.get(x.id).samples || []).find((y) => { const i = y && y.extra && y.extra.item; return !!i && (i.k === k || i.sk === k || (x.keys && this.titleOf && (this.titleOf(i.k) || {}).sk === k)); }); return s ? { title: s.message, cause: causeOf({ kind: x.kind, title: s.message }), tried: triedOf(s), last: s.at } : {}; };
      return { on: this.on, about, issues: this.list().filter((x) => !mine || mine.has(x.id)).map((x) => ({ ...x, ...said(x), sample: undefined, keys: undefined })), kinds: KINDS, current: this.current || '', seen: this.seenAt((ctx.profile || {}).id) };
    });
    // ("about": how many open ones say a title didn't play. A title's menu asks.)
    route('GET', '/api/admin/errors/:id', (req, res, p, q, ctx) => { requireAdmin(ctx); if (p.id === 'about') return this.whyNot(q.get('k')); const is = this.get(p.id); if (!is) throw new HttpError(404, 'Not found'); return { ...is, label: KINDS[is.kind] || is.kind, text: this.text([is], { samples: MAX_SAMPLES }) }; });
    route('GET', '/api/admin/errors-report.txt', (req, res, p, q, ctx) => {
      requireAdmin(ctx);
      const all = this.list();
      const cause = q.get('cause') || '';
      const pick = (q.get('all') === '1' ? all : all.filter((x) => x.status === 'open')).filter((x) => !cause || x.cause === cause);
      const body = Buffer.from(this.text(pick, { samples: 3 }));
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="error-reports-${new Date().toISOString().slice(0, 10)}.txt"`, 'Cache-Control': 'no-store' });
      res.end(body);
    });
    route('PUT', '/api/admin/errors/:id', async (req, res, p, q, ctx) => {
      requireAdmin(ctx);
      let b; try { b = JSON.parse((await readBody(req, 16384)).toString('utf8') || '{}') || {}; } catch { throw new HttpError(400, 'Invalid JSON body'); }
      // ("seen": looked at now, by this profile. "some": several at once — everything with one cause.)
      if (p.id === 'seen') { this.look((ctx.profile || {}).id); return { ok: true }; }
      if (p.id === 'some') { const ids = Array.isArray(b.ids) ? b.ids.slice(0, MAX_ISSUES) : []; return { ok: true, n: ids.filter((id) => this.setStatus(String(id), b.status)).length }; }
      const is = this.setStatus(p.id, b.status);
      if (!is) throw new HttpError(404, 'Not found');
      return { ok: true, status: is.status };
    });
    route('DELETE', '/api/admin/errors/:id', (req, res, p, q, ctx) => { requireAdmin(ctx); if (p.id === 'all' || p.id === 'fixed') this.clear(p.id); else this.remove(p.id); return { ok: true }; });
    route('PUT', '/api/admin/errors-settings', async (req, res, p, q, ctx) => {
      requireAdmin(ctx);
      let b; try { b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}') || {}; } catch { throw new HttpError(400, 'Invalid JSON body'); }
      if (typeof b === 'object' && 'on' in b) this.on = !!b.on;
      return { on: this.on };
    });
  }
}

module.exports = { ErrorReports, scrub, scrubNote, normMsg, KINDS, causeOf };
