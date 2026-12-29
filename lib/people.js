'use strict';
/**
 * People's pages ready ahead (2.9.1). Every film's and series' details already on disk (lib/tmdb.js keeps TMDB's
 * answer for each title, with its cast and crew) say who is in what. From those:
 *
 *  - an index of everyone in the titles here — their name, photo, and which titles of the household's lists they're in
 *    — so anyone's page opens at once with what's here of theirs, even before TMDB has been asked about them;
 *  - then, in the background and at the pace of everything else asked of TMDB, the full page of the people most likely
 *    to be opened (directors and creators, anyone top-billed in two titles here, anyone in three), kept here in a
 *    compact form (a few kilobytes a person, not TMDB's whole answer), so their page has the photo, the biography and
 *    "Also known for" without waiting. A page opened for someone not fetched yet shows what's here at once and fills
 *    in the rest a moment later.
 *
 * Kept in data/people/: i-NNN.json (the index), n-NNN.json (names → who), p-NNN.json (the full pages), each split
 * into 256 parts by the person's TMDB number (or the name's), so a page reads one small file. Built again from scratch
 * every 30 days; between those, only titles not looked at yet are read. Admin → Recommendations → People's pages
 * switches the fetching ahead off (settings.peopleAhead).
 */
const fs = require('fs');
const path = require('path');
const { shapePerson, creditsOfPerson } = require('./tmdbmore');
const { readText } = require('./util');
const turns = require('./turns');

const SHARDS = 256;
const BUCKETS = 16;
const VERSION = 1;
const REBUILD = 30 * 86400e3;
const FRESH = 30 * 86400e3; // (a full page older than this is shown, and fetched again behind it)
const CAST = 10; // (the top-billed: who a person's page is about, rather than every extra)
const JOBS = new Set(['Director', 'Screenplay', 'Writer', 'Novel', 'Story', 'Characters', 'Creator', 'Original Music Composer', 'Director of Photography']);
const IMG = process.env.TMDB_IMG_BASE || 'https://image.tmdb.org/t/p/';
const imgOf = (p, size) => (p && /^\/[\w.-]+$/.test(p) ? IMG + size + p : '');
const normName = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const hashName = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % SHARDS; };
const str = (s, n) => String(s == null ? '' : s).slice(0, n);
const pause = () => turns.back();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** One kind of file split in 256 parts, the ones in use kept in memory (a few), written a moment after a change. */
class Shards {
  constructor(dir, prefix, keep = 24) { this.dir = dir; this.prefix = prefix; this.keep = keep; this.cache = new Map(); this.dirty = new Set(); this.writing = new Set(); this.q = Promise.resolve(); this.t = null; }
  file(n) { return path.join(this.dir, `${this.prefix}-${String(n).padStart(3, '0')}.json`); }
  async load(n) {
    if (this.cache.has(n)) { const v = this.cache.get(n); this.cache.delete(n); this.cache.set(n, v); return v; }
    let o = null, unread = false;
    for (let i = 0; ; i++) {
      try { o = JSON.parse(await fs.promises.readFile(this.file(n), 'utf8')); break; } catch (e) {
        // (3.0.12: there, but not to be read just now — a folder shared into Docker says so now and then: read again, and
        // not taken for an empty one. The next person added to it was written over the thousand it held.)
        if (!e.code || e.code === 'ENOENT') break;
        if (i >= 3) { unread = true; break; }
        await new Promise((ok) => setTimeout(ok, 60 * (i + 1)));
      }
    }
    if (!o || typeof o !== 'object') o = {};
    if (this.cache.has(n)) return this.cache.get(n); // (read twice at once: the first one's)
    if (unread) return o; // (not kept, so nothing is written over the file)
    this.cache.set(n, o);
    await this._trim();
    return o;
  }
  touch(n) {
    this.dirty.add(n);
    if (!this.t) this.t = setTimeout(() => { this.t = null; this.flush().catch(() => {}); }, 3000).unref();
  }
  /** One flush at a time (the timer's and a trim's could otherwise write the same piece at once). */
  flush() {
    const run = this.q.then(() => this._flush());
    this.q = run.catch(() => {});
    return run;
  }
  async _flush() {
    // (Each piece's object taken now, so a piece let go of from memory meanwhile is still written; a piece being
    // written isn't let go of either, or a read of it in the meantime would get the old file.)
    const list = [...this.dirty].map((n) => [n, this.cache.get(n)]);
    this.dirty.clear();
    for (const [n] of list) this.writing.add(n);
    try {
      for (let i = 0; i < list.length; i++) {
        const [n, o] = list[i];
        if (!o) continue;
        const f = this.file(n), tmp = `${f}.${process.pid}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tmp`;
        try {
          await fs.promises.writeFile(tmp, JSON.stringify(o));
          await fs.promises.rename(tmp, f);
        } catch (e) {
          // (Not written: this one and the rest are left to the next flush rather than dropped.)
          for (const [m, mo] of list.slice(i)) if (mo && this.cache.get(m) === mo) this.dirty.add(m);
          fs.promises.rm(tmp, { force: true }).catch(() => {});
          throw e;
        }
        this.writing.delete(n);
      }
    } finally { for (const [n] of list) this.writing.delete(n); }
  }
  async _trim() {
    if (this.cache.size <= this.keep) return;
    if (this.dirty.size) await this.flush();
    // (Oldest first, but never a piece changed since — or still being written: its change would be lost.)
    for (const n of [...this.cache.keys()]) {
      if (this.cache.size <= this.keep) break;
      if (!this.dirty.has(n) && !this.writing.has(n)) this.cache.delete(n);
    }
  }
  async clear() { await this.flush(); for (const n of [...this.cache.keys()]) if (!this.dirty.has(n) && !this.writing.has(n)) this.cache.delete(n); }
  async removeAll() {
    this.cache.clear(); this.dirty.clear();
    await this.q; // (a flush under way would otherwise write its pieces back after they're removed)
    this.cache.clear(); this.dirty.clear();
    for (let n = 0; n < SHARDS; n++) await fs.promises.rm(this.file(n), { force: true });
  }
}

/** Who is in a title, from TMDB's answer for it: [[person, name, photo, department, role, crew 0/1, billing]]. */
function peopleOfTitle(j) {
  const out = [];
  if (!j || !j.id) return out;
  const cr = j.credits || {}, ag = j.aggregate_credits || {};
  const cast = (cr.cast && cr.cast.length ? cr.cast : ag.cast || []).slice().sort((a, b) => (a.order ?? 999) - (b.order ?? 999)).slice(0, CAST);
  cast.forEach((c, i) => {
    if (!c || !c.id || c.adult) return;
    const role = c.character || (c.roles && c.roles[0] && c.roles[0].character) || '';
    out.push([c.id, str(c.name, 100), c.profile_path || '', c.known_for_department || 'Acting', str(role, 60).replace(/\s*\((voice|uncredited)\)\s*$/i, ''), 0, i]);
  });
  const crew = cr.crew && cr.crew.length ? cr.crew : ag.crew || [];
  for (const c of crew) {
    if (!c || !c.id || c.adult) continue;
    const job = c.job || (c.jobs && c.jobs[0] && c.jobs[0].job) || '';
    if (JOBS.has(job)) out.push([c.id, str(c.name, 100), c.profile_path || '', c.known_for_department || c.department || '', job, 1, 99]);
  }
  for (const c of j.created_by || []) if (c && c.id) out.push([c.id, str(c.name, 100), c.profile_path || '', 'Creator', 'Creator', 1, 0]);
  return out;
}

/** How likely a person's page is to be opened, from what's here of theirs: directors and the top-billed first. */
function scoreOf(rec) {
  let made = 0, top = 0;
  for (const r of rec[3]) { const p = r.split(':'); if (p[1] === '1' && /^(Director|Creator)$/.test(p.slice(3).join(':'))) made++; else if (p[1] === '0' && +p[2] < 4) top++; }
  const n = rec[3].length;
  if (!(made || top >= 2 || n >= 3)) return 0;
  return made * 3 + top * 2 + n;
}

class People {
  /** deps: { tmdb, Tmdb (the class: its job queue), items () → catalogue items, pageFile (type, id) → file, on () → bool, log } */
  constructor(dataDir, deps) {
    this.deps = deps;
    this.dir = path.join(dataDir, 'people');
    fs.mkdirSync(this.dir, { recursive: true });
    this.idx = new Shards(this.dir, 'i', 16);
    this.names = new Shards(this.dir, 'n', 16);
    this.full = new Shards(this.dir, 'p', 32);
    this.stateFile = path.join(this.dir, 'state.json');
    try { this.state = JSON.parse(readText(this.stateFile)); } catch { this.state = null; }
    if (!this.state || this.state.v !== VERSION || typeof this.state.built !== 'object') this.state = { v: VERSION, at: 0, built: {}, people: 0 };
    this.status = { building: false, titles: 0, read: 0, people: this.state.people || 0, built: this.state.at || 0, ahead: null, lastAhead: null };
    this.busy = null; this.aheadRun = null; this.soon = new Set();
    this.pageAt = null; // (person → when their full page was fetched; Infinity: TMDB has none — see ahead())
  }
  _saveState() { try { fs.writeFileSync(this.stateFile + '.tmp', JSON.stringify(this.state)); fs.renameSync(this.stateFile + '.tmp', this.stateFile); } catch {} }

  detailsFile(type, id) {
    const extra = (type === 'movie' ? 'credits,release_dates' : 'credits,content_ratings') + ',keywords,watch/providers';
    return this.deps.tmdb.cacheFile(`/${type}/${id}`, { append_to_response: extra });
  }

  /** The index: who is in the titles here (only the titles not read yet; everything again every 30 days). */
  build(force = false) {
    if (this.busy) return this.busy;
    this.busy = this._build(force).catch((e) => { if (this.deps.log) this.deps.log(`People: the index couldn't be built (${e.message})`); }).finally(() => { this.busy = null; this.status.building = false; });
    return this.busy;
  }
  async _build(force) {
    const { tmdb } = this.deps;
    const map = tmdb.map.data.m;
    const titles = new Map();
    let looked = 0;
    for (const it of this.deps.items() || []) {
      if ((++looked & 4095) === 0) await pause(); // (3.0.10: 106,000 of them in one go: up to a fifth of a second)
      if (it.t !== 'movie' && it.t !== 'show') continue;
      const mt = map[it.k];
      if (mt && mt.id && (mt.type === 'movie' || mt.type === 'tv')) titles.set((mt.type === 'tv' ? 't' : 'm') + mt.id, mt.type);
    }
    if (!titles.size) return;
    const again = force || !this.state.at || Date.now() - this.state.at > REBUILD;
    if (again) {
      await this.idx.removeAll(); await this.names.removeAll();
      this.state = { v: VERSION, at: 0, built: {}, people: 0 };
    }
    const todo = [...titles.keys()].filter((r) => !this.state.built[r]);
    this.status.building = true; this.status.titles = todo.length; this.status.read = 0;
    if (!todo.length) { if (again) { this.state.at = Date.now(); this._saveState(); } return; }
    if (this.deps.log) this.deps.log(`People: reading who is in ${todo.length.toLocaleString('en-US')} titles${again ? ' (the whole index again)' : ''}`);
    // Pass 1: each title's people, as lines into 16 files by person (so pass 2 holds one sixteenth at a time).
    const tmp = (b) => path.join(this.dir, `tmp-${b}.ndjson`);
    for (let b = 0; b < BUCKETS; b++) await fs.promises.rm(tmp(b), { force: true });
    const lines = Array.from({ length: BUCKETS }, () => []);
    const spill = async (b) => { if (lines[b].length) { await fs.promises.appendFile(tmp(b), lines[b].join('\n') + '\n'); lines[b] = []; } };
    let breath = Date.now();
    // (Titles read: marked built only once every pass has gone through — a pass that fails part way leaves them to be
    // read again next time, rather than missing from the index for good. Pass 2 adds a title to someone only once.)
    const read = [];
    for (const ref of todo) {
      if (Date.now() - breath > 25) { await pause(); breath = Date.now(); }
      const type = titles.get(ref), id = ref.slice(1);
      let j = null;
      for (const f of [this.detailsFile(type, id), this.deps.pageFile ? this.deps.pageFile(type, id) : null]) {
        if (!f) continue;
        try { j = JSON.parse(await fs.promises.readFile(f, 'utf8')); } catch { j = null; }
        if (j && j.id) break;
      }
      this.status.read++;
      if (!j || !j.id) continue; // (its details aren't here yet: looked at next time)
      read.push(ref);
      for (const p of peopleOfTitle(j)) {
        const b = (p[0] % SHARDS) % BUCKETS;
        lines[b].push(JSON.stringify([p[0], p[1], p[2], p[3], `${ref}:${p[5]}:${p[6]}:${p[4]}`]));
        if (lines[b].length >= 4000) await spill(b);
      }
    }
    for (let b = 0; b < BUCKETS; b++) await spill(b);
    const ntmp = (b) => path.join(this.dir, `tmp-n${b}.ndjson`);
    for (let b = 0; b < BUCKETS; b++) await fs.promises.rm(ntmp(b), { force: true });
    const nameLines = Array.from({ length: BUCKETS }, () => []);
    const spillName = async (b) => { if (nameLines[b].length) { await fs.promises.appendFile(ntmp(b), nameLines[b].join('\n') + '\n'); nameLines[b] = []; } };
    // Pass 2: into the index, a sixteenth at a time.
    let people = this.state.people || 0;
    for (let b = 0; b < BUCKETS; b++) {
      let text = '';
      try { text = await fs.promises.readFile(tmp(b), 'utf8'); } catch { continue; }
      const byShard = new Map();
      for (const l of text.split('\n')) { if (!l) continue; let a; try { a = JSON.parse(l); } catch { continue; } const s = a[0] % SHARDS; (byShard.get(s) || byShard.set(s, []).get(s)).push(a); }
      text = '';
      for (const [s, list] of byShard) {
        const o = await this.idx.load(s);
        const touchedNames = new Map();
        for (const [pid, name, prof, dept, ref] of list) {
          let rec = o[pid];
          if (!rec) { rec = o[pid] = [name, prof, dept, []]; people++; }
          if (!rec[1] && prof) rec[1] = prof;
          if (!rec[2] && dept) rec[2] = dept;
          const head = ref.split(':')[0];
          const at = rec[3].findIndex((x) => x.split(':')[0] === head);
          if (at < 0) { if (rec[3].length < 400) rec[3].push(ref); } else if (ref.split(':')[1] === '1' && rec[3][at].split(':')[1] === '0') rec[3][at] = rec[3][at] + ' / ' + ref.split(':').slice(3).join(':');
          touchedNames.set(pid, rec);
        }
        this.idx.touch(s);
        // (Names → who, for a page asked for by name: put by name into files of their own, pass 3.)
        for (const [pid, rec] of touchedNames) {
          const nn = normName(rec[0]);
          if (nn.length < 3) continue;
          const ns = hashName(nn);
          nameLines[ns % BUCKETS].push(JSON.stringify([ns, nn, pid, rec[3].length]));
          if (nameLines[ns % BUCKETS].length >= 4000) await spillName(ns % BUCKETS);
        }
        await pause();
      }
      await this.idx.flush();
      await fs.promises.rm(tmp(b), { force: true });
    }
    await this.idx.clear();
    for (let b = 0; b < BUCKETS; b++) await spillName(b);
    // Pass 3: names → who (the one with the most here first), a sixteenth at a time.
    for (let b = 0; b < BUCKETS; b++) {
      let text = '';
      try { text = await fs.promises.readFile(ntmp(b), 'utf8'); } catch { continue; }
      const byShard = new Map();
      for (const l of text.split('\n')) { if (!l) continue; let a; try { a = JSON.parse(l); } catch { continue; } (byShard.get(a[0]) || byShard.set(a[0], []).get(a[0])).push(a); }
      text = '';
      for (const [ns, list] of byShard) {
        const no = await this.names.load(ns);
        for (const [, nn, pid, n] of list) {
          const l = no[nn] || (no[nn] = []);
          const e = l.find((x) => x[0] === pid);
          if (e) e[1] = n; else l.push([pid, n]);
          l.sort((x, y) => y[1] - x[1]);
          if (l.length > 8) l.length = 8;
        }
        this.names.touch(ns);
        await pause();
      }
      await this.names.flush();
      await fs.promises.rm(ntmp(b), { force: true });
    }
    await this.names.clear();
    for (const ref of read) this.state.built[ref] = 1;
    this.state.people = people;
    if (again || !this.state.at) this.state.at = Date.now();
    this._saveState();
    this.status.people = people; this.status.built = this.state.at;
    if (this.deps.log) this.deps.log(`People: ${people.toLocaleString('en-US')} people in the titles here`);
  }

  /** What's here of a person, from the index: [name, photo path, department, refs] or null. */
  async indexed(pid) { pid = Number(pid); if (!(pid > 0)) return null; const o = await this.idx.load(pid % SHARDS); return o[pid] || null; }
  /** The person a name means, from the index (the one with the most here) → TMDB number or 0. */
  async byName(name) { const nn = normName(name); if (nn.length < 3) return 0; const o = await this.names.load(hashName(nn)); const l = o[nn]; return l && l.length ? l[0][0] : 0; }

  /** A person's full page as lib/tmdbmore.js person() gives it ({ …shapePerson, credits }), from what's kept, or null. */
  async get(pid) {
    pid = Number(pid);
    if (!(pid > 0)) return null;
    const o = await this.full.load(pid % SHARDS), r = o[pid];
    if (!r || r.none) return null;
    if (Date.now() - (r.at || 0) > FRESH) this.fetchSoon(pid);
    return { ...r.sp, credits: (r.cr || []).map((c) => ({ id: c[1], type: c[0] === 't' ? 'tv' : 'movie', as: c[2] || '', n: c[3] || 0, year: c[4] || 0, pop: c[5] || 0, title: c[6] || '', poster: c[7] ? imgOf(c[7], 'w185') : '' })) };
  }
  /** Asked of TMDB now (the page waits), kept compact. → as get(), or null. */
  async fetch(pid) {
    pid = Number(pid);
    const { tmdb } = this.deps;
    if (!(pid > 0) || !tmdb.enabled()) return null;
    const j = await tmdb.get(`/person/${pid}`, { append_to_response: 'combined_credits,external_ids' }, 0, { keep: false });
    const s = pid % SHARDS, o = await this.full.load(s);
    for (const m of [this.pageAt, this._scan]) if (m) m.set(pid, !j || !j.id || j.adult ? Infinity : Date.now());
    if (!j || !j.id || j.adult) { o[pid] = { at: Date.now(), none: 1 }; this.full.touch(s); return null; }
    const sp = shapePerson(j), credits = creditsOfPerson(j);
    // (Every credit as a few numbers and its part; the title and poster only for the best known 60 — the ones "Also
    // known for" can show. A title here is drawn from the household's own lists.)
    const top = new Set(credits.slice().sort((a, b) => b.pop - a.pop).slice(0, 60));
    const posterPath = (u) => { const m = /\/w185(\/[\w.-]+)$/.exec(u || ''); return m ? m[1] : ''; };
    o[pid] = { at: Date.now(), sp, cr: credits.map((c) => { const a = [c.type === 'tv' ? 't' : 'm', c.id, str(c.as, 80), c.n || 0, c.year || 0, Math.round(c.pop || 0)]; if (top.has(c)) a.push(str(c.title, 120), posterPath(c.poster)); return a; }) };
    this.full.touch(s);
    return { ...sp, credits };
  }
  /** Fetched behind a page that showed what's here (or an old full page): as a background job, once at a time each. */
  fetchSoon(pid) {
    if (this.soon.has(pid) || this.soon.size > 50) return;
    this.soon.add(pid);
    this.deps.Tmdb.job(() => this.fetch(pid)).catch(() => {}).finally(() => this.soon.delete(pid));
  }

  /** The full pages of the people most likely to be opened, fetched ahead (not again while fresh). */
  ahead() {
    if (this.aheadRun || !this.deps.on() || !this.deps.tmdb.enabled()) return this.aheadRun;
    const st = this.status.ahead = { running: true, total: 0, done: 0, fetched: 0, had: 0, failed: 0, started: Date.now() };
    const run = this.aheadRun = (async () => {
      const cands = [];
      // (3.0.9: when each page was fetched is remembered from the first look on: every twelve hours all of them, 280 MB,
      // were read again to find that nearly every one was still fresh.)
      const known = this.pageAt, scan = this._scan = known || new Map();
      for (let s = 0; s < SHARDS; s++) {
        const o = await this.idx.load(s);
        if (!known) { const f = await this.full.load(s); for (const pid of Object.keys(f)) if (!scan.has(Number(pid))) scan.set(Number(pid), f[pid].none ? Infinity : f[pid].at || 0); }
        for (const pid of Object.keys(o)) {
          const sc = scoreOf(o[pid]);
          if (!sc) continue;
          if (Date.now() - (scan.get(Number(pid)) || 0) < FRESH) { st.had++; continue; }
          cands.push([sc, Number(pid)]);
        }
        await pause();
      }
      this.pageAt = scan; this._scan = null;
      await this.idx.clear();
      cands.sort((a, b) => b[0] - a[0]);
      st.total = cands.length + st.had; st.done = st.had;
      if (cands.length && this.deps.log) this.deps.log(`People: fetching ${cands.length.toLocaleString('en-US')} people's pages ahead (${st.had.toLocaleString('en-US')} already here)`);
      // (Five hundred at a time, most likely first, in the order they're kept in: each part of data/people is read
      // and written once for those rather than once a person.)
      const order = [];
      for (let i = 0; i < cands.length; i += 500) order.push(...cands.slice(i, i + 500).sort((a, b) => a[1] % SHARDS - b[1] % SHARDS));
      for (const [, pid] of order) {
        if (this.aheadRun !== run || !this.deps.on() || !this.deps.tmdb.enabled()) { st.stopped = true; break; }
        try { const r = await this.deps.Tmdb.job(() => this.fetch(pid)); if (r) st.fetched++; else st.failed++; } catch (e) { if (/key/i.test(e.message)) { st.error = e.message; break; } st.failed++; await wait(2000); }
        st.done++;
        await wait(120); // (room for everything else asked of TMDB)
      }
      await this.full.flush();
    })().catch(() => {}).finally(() => {
      st.running = false; st.finished = Date.now();
      this.status.lastAhead = st; this.status.ahead = null;
      if (this.aheadRun === run) this.aheadRun = null;
      if (this.deps.log && st.fetched) this.deps.log(`People: ${st.fetched.toLocaleString('en-US')} people's pages fetched ahead`);
    });
    return run;
  }
  stopAhead() { this.aheadRun = null; }
  /** How it stands (Admin → Recommendations). */
  info() { return { on: this.deps.on(), ...this.status, ahead: this.status.ahead }; }
}

module.exports = { People, peopleOfTitle, scoreOf, normName, imgOf };
