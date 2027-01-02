'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { readText } = require('./util');
const turns = require('./turns');

const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

function withDefaults(obj, defs) {
  for (const k of Object.keys(defs)) {
    if (obj[k] === undefined) obj[k] = structuredClone(defs[k]);
    else if (isPlain(obj[k]) && isPlain(defs[k])) withDefaults(obj[k], defs[k]);
  }
  return obj;
}

/** A damaged file, kept beside it as <file>.corrupt-<when>: its name. (The three newest only: a file that isn't saved
    again kept one more copy at every start, for ever.) */
function keepDamaged(f) {
  const to = `${f}.corrupt-${Date.now()}`;
  try {
    fs.copyFileSync(f, to);
    const dir = path.dirname(f), pre = path.basename(f) + '.corrupt-';
    for (const n of fs.readdirSync(dir).filter((x) => x.startsWith(pre)).sort().slice(0, -3)) fs.unlinkSync(path.join(dir, n));
  } catch {}
  return to;
}

/**
 * Files on the disk itself (fsync), not only handed to the system: the power gone in the seconds after a save, the new
 * file could be there under its name with nothing in it — and its .bak too, made in the same moment: accounts, settings
 * or a profile gone at the next start. Only when written in the background, where it holds nobody up (measured: 6 ms
 * a save instead of 3 for a small one, 16 instead of 4 for 120 KB). A folder that can't do it goes without.
 */
let canSync = true;
const cantSync = (e) => !!e && /^(EINVAL|ENOTSUP|EOPNOTSUPP|ENOSYS|EPERM)$/.test(e.code) && e.syscall === 'fsync';
async function writeDown(file, text, down) {
  if (!down || !canSync) return fs.promises.writeFile(file, text);
  try { await fs.promises.writeFile(file, text, { flush: true }); } catch (e) {
    if (!cantSync(e)) throw e;
    canSync = false;
    await fs.promises.writeFile(file, text);
  }
}

const BIG = 128 * 1024; // (bytes: a JsonFile this big is written in the background — see flush)

/**
 * A JSON file kept in memory and written back atomically (write temp file, then rename).
 * The previous version is kept as <file>.bak so a crash mid-write can never lose your lists.
 */
class JsonFile {
  /** delay: how long changes are gathered before writing (big files that change often use a longer one). */
  constructor(file, defaults = {}, { delay = 300, background = false, longest = 60e3, sure = false } = {}) {
    this.file = file;
    this.defaults = defaults;
    this.delay = delay;
    // longest: written after this long even while changes keep coming (see save).
    this.longest = longest;
    this._due = 0;
    // background: written without holding up the server (big files); on shutdown it's still written straight away.
    this.background = background;
    // sure: on the disk itself before it takes the old one's place, however big it is (small ones always are: writeDown).
    this.sure = sure;
    this._timer = null;
    this.data = this._load();
    // (3.4.0: found damaged, and had from elsewhere: written whole again now, not when something in it next changes. Every
    // night's backup took the damaged one meanwhile.)
    if (this._mend) { this._mend = false; this.save(); }
    // (Only when it isn't there yet: asked for each of forty files, it was half a second of every start on a slow folder.)
    if (!this._there) fs.mkdirSync(path.dirname(file), { recursive: true });
    JsonFile.all.add(this);
  }

  _load() {
    // A file that's there but can't be read just now (a shared Windows folder in Docker saying "busy", too many files
    // open) is NOT a damaged file: it's tried again, and if it still can't be read nothing is written over it —
    // starting from empty and saving that used to wipe a profile's data. Only a file that reads but isn't JSON falls
    // back to its .bak (and a copy of it is kept).
    this.readFailed = false;
    let kept = '';
    for (const f of [this.file, this.file + '.bak']) {
      for (let attempt = 0; ; attempt++) {
        let text;
        try { text = readText(f); } catch (e) {
          if (e.code === 'ENOENT') break;
          if (attempt < 3) { sleep(60 * (attempt + 1)); continue; }
          console.warn(`Could not read ${f}: ${e.message} — it is left as it is (nothing will be saved over it until the server restarts)`);
          this.readFailed = true;
          JsonFile.damaged.push({ file: this.file, from: 'busy', kept: '', at: Date.now() }); // (said too: what's changed meanwhile looks saved, and isn't)
          return structuredClone(this.defaults);
        }
        this._there = true;
        this._big = text.length > BIG; // (see flush)
        try {
          const data = withDefaults(JSON.parse(text), this.defaults);
          if (kept) { JsonFile.damaged.push({ file: this.file, from: 'bak', kept, at: Date.now() }); this._mend = true; }
          return data;
        } catch (e) {
          console.warn(`Could not read ${f}: ${e.message}`);
          const k = keepDamaged(f);
          // (3.0.10: the next save doesn't copy this one over the .bak: that was the last good copy, and a server killed
          // between that and the rename was left with two damaged ones.)
          kept = kept || k;
          if (f === this.file) {
            this._badFile = true;
            // (Stopped while the new one was being written over it: that one is whole beside it, newer than the .bak.)
            const at = (x) => { try { return fs.statSync(this.file + x).mtimeMs; } catch { return 0; } };
            for (const x of ['.tmp', '.tmp-bg']) {
              if (!at(x) || at(x) < at('.bak')) continue;
              try { const data = withDefaults(JSON.parse(fs.readFileSync(this.file + x, 'utf8')), this.defaults); JsonFile.damaged.push({ file: this.file, from: 'bak', kept, at: Date.now() }); this._mend = true; return data; } catch {}
            }
          }
          break;
        }
      }
    }
    // (3.0.10: and the admin is told — Admin → Overview. It was only a line in the log: a profile, the lists or the
    // settings were empty from one day to the next, with nothing to say why or that a backup has them.)
    // (3.4.0: and what the newest backup has of it is taken, where there is one: a day's changes lost, not all of it.)
    if (kept && JsonFile.rescue) {
      try {
        const r = JsonFile.rescue(this.file);
        if (r) {
          const data = withDefaults(JSON.parse(r.text), this.defaults);
          console.warn(`${this.file}: what the backup of ${new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')} UTC has is used`);
          JsonFile.damaged.push({ file: this.file, from: 'backup', of: r.at, kept, at: Date.now() });
          this._mend = true;
          return data;
        }
      } catch {}
    }
    if (kept) JsonFile.damaged.push({ file: this.file, from: '', kept, at: Date.now() });
    return structuredClone(this.defaults);
  }

  save() {
    if (JsonFile.frozen) return;
    clearTimeout(this._timer);
    // (3.0.9: not put off for ever. Each change starts the wait again, so a file changed more often than its delay — the
    // TMDB matches while thousands of titles are looked up, for hours; the statistics while someone is watching through
    // the server — was only written once that stopped, and all of it was lost if the server was killed before then.)
    if (!this._due) this._due = Date.now() + this.longest;
    this._timer = setTimeout(() => this.flush(false), Math.max(0, Math.min(this.delay, this._due - Date.now())));
  }

  /**
   * Saved within `ms`, or with the next thing that is: for what changes every few seconds and is right in memory all along
   * (a server told to stop writes it first). (3.4.0: where somebody is in a film, told every ten seconds. After a year a
   * profile's file is a megabyte, written twice each time, its spare too: three quarters of a gigabyte an hour for each film on.)
   */
  later(ms) {
    if (JsonFile.frozen || this._timer) return;
    if (!this._due) this._due = Date.now() + Math.max(ms, this.longest);
    this._timer = setTimeout(() => this.flush(false), ms);
  }

  flush(now) {
    clearTimeout(this._timer);
    this._timer = null;
    this._due = 0;
    if (JsonFile.frozen || this.readFailed) return;
    // (A file that has grown big — a profile's file with thousands of places to resume from, saved after every
    // progress report — is written in the background too: four file operations plus a copy of it for the .bak,
    // each slow on a shared Windows folder in Docker, held every request up while each player reported in.)
    // (3.0.9: and a small one, when it's a save whose moment has come (now: false): the sign-ins, noted once a minute
    // for each device in use, recordings, screen time — four file operations each time with everything waiting.)
    if (now === false || ((this.background || this._big) && !now)) return this._flushBg();
    const tmp = this.file + '.tmp';
    this._gen = (this._gen || 0) + 1; // (a background write still under way is older: it must not replace this one)
    try {
      const text = JSON.stringify(this.data);
      this._big = text.length > BIG;
      fs.writeFileSync(tmp, text);
      // (3.0.10: the spare is written beside the old one and put in its place once whole: copied straight over it, a full
      // disk left it empty. And never from a file a full disk cut short: see below.)
      if (!this._torn && !this._badFile && fs.existsSync(this.file)) {
        try { fs.copyFileSync(this.file, this.file + '.bak.tmp'); fs.renameSync(this.file + '.bak.tmp', this.file + '.bak'); } catch { try { fs.unlinkSync(this.file + '.bak.tmp'); } catch {} }
      }
      try {
        fs.renameSync(tmp, this.file);
      } catch (e) {
        // Windows / Docker Desktop folders sometimes refuse a rename for a moment (EPERM/EBUSY): write in place.
        // (_torn, 3.0.10: until that's done the file may be cut short — the disk full: the next try made its spare from
        // it, and accounts or settings were then empty in both, and gone after a restart.)
        // (Not even that: the new one, which is whole, is then the spare. The one there can be from long before — it isn't
        // made either on a full disk — or there's none, and a server that stopped then started with that, or with nothing.)
        this._torn = true;
        try { fs.copyFileSync(tmp, this.file); } catch (e2) { try { fs.renameSync(tmp, this.file + '.bak'); } catch {} throw e2; }
        try { fs.unlinkSync(tmp); } catch {}
      }
      this._torn = false;
      this._badFile = false;
      this._fails = 0;
      // (Written while everyone waits: the disk is asked to have it afterwards, behind their backs. Not at shutdown.)
      if (now !== true && canSync && (this.sure || !this._big)) fs.promises.open(this.file, 'r+').then((h) => h.sync().catch(() => {}).then(() => h.close())).catch(() => {});
    } catch (e) {
      // Disk full or the folder is busy: keep the data in memory and try again shortly instead of crashing.
      // (3.0.10: the part written goes: a big file's took the last of the room, and none of the small ones could be saved either.)
      try { fs.unlinkSync(tmp); } catch {}
      this._fails = (this._fails || 0) + 1; this._why = e.code || e.message;
      if (this._fails === 1 || this._fails % 20 === 0) console.error(`Could not save ${path.basename(this.file)}: ${e.message} (will keep trying)`);
      if (!this._timer) this._timer = later(Math.min(60000, 2000 * this._fails), () => this.flush()); // (a try again alone keeps no script from ending)
    }
  }

  /**
   * Written in the background, and waited for: resolves once what's in memory now is on disk (or couldn't be put there:
   * it's tried again, as any save is). For what must be down before the next step, without everyone waiting for the disk.
   */
  async written() {
    if (JsonFile.frozen || this.readFailed) return;
    clearTimeout(this._timer); this._timer = null; this._due = 0;
    // (One under way may be of before the last change: once more after it.)
    if (this._bg) await this._bg;
    clearTimeout(this._timer); this._timer = null; this._again = false;
    await this._flushBg();
  }

  _flushBg() {
    if (this._bg) { this._again = true; return this._bg; }
    // (Its own temp file: a write straight away on shutdown used the same one while this was still writing to it,
    // and this then put its older copy in place of the newer one.)
    const tmp = this.file + '.tmp-bg';
    const text = JSON.stringify(this.data);
    this._big = text.length > BIG;
    const gen = this._gen = (this._gen || 0) + 1;
    let failed = false;
    this._bg = (async () => {
      try {
        await writeDown(tmp, text, this.sure || !this._big);
        if (gen !== this._gen) { await fs.promises.unlink(tmp).catch(() => {}); return; }
        // (The spare written beside the old one, and never made from a file cut short: see flush.)
        const spare = this.file + '.bak.tmp-bg';
        if (!this._torn && !this._badFile) await fs.promises.copyFile(this.file, spare).then(() => (gen === this._gen ? fs.promises.rename(spare, this.file + '.bak') : fs.promises.unlink(spare))).catch(() => fs.promises.unlink(spare).catch(() => {}));
        if (gen !== this._gen) { await fs.promises.unlink(tmp).catch(() => {}); return; }
        try { await fs.promises.rename(tmp, this.file); } catch { this._torn = true; try { await fs.promises.copyFile(tmp, this.file); } catch (e) { if (gen === this._gen) await fs.promises.rename(tmp, this.file + '.bak').catch(() => {}); throw e; } await fs.promises.unlink(tmp).catch(() => {}); }
        this._torn = false;
        // (A write straight away (flushAll before a backup, or shutdown) made while this rename or copy was under way
        // may have landed first, and this older copy over it: written again, at once, with what's in memory now.)
        if (gen !== this._gen && !JsonFile.frozen) { this.flush(true); return; }
        this._badFile = false;
        this._fails = 0;
      } catch (e) {
        await fs.promises.unlink(tmp).catch(() => {}); // (see flush)
        this._fails = (this._fails || 0) + 1; this._why = e.code || e.message;
        if (this._fails === 1 || this._fails % 20 === 0) console.error(`Could not save ${path.basename(this.file)}: ${e.message} (will keep trying)`);
        failed = true;
      }
    })().finally(() => {
      this._bg = null;
      // (3.0.9: one that failed — a full disk — after a while, longer each time, as when written straight away: it was
      // tried again at once, three times a second for as long as the disk stayed full.)
      if (failed && !this._timer && !JsonFile.frozen) { this._again = false; this._timer = later(Math.min(60000, 2000 * this._fails), () => this.flush(false)); }
      else if (this._again) { this._again = false; this.save(); }
    });
    return this._bg;
  }

  replace(data) {
    this.data = withDefaults(data, this.defaults);
    this.flush();
  }

  /** Forget pending writes and stop writing (a backup was just restored over these files; a restart follows). */
  static discardAll() {
    JsonFile.frozen = true;
    // (A background write still under way stops too: it would put the old data back over the restored file.)
    for (const f of JsonFile.all) { clearTimeout(f._timer); f._timer = null; f._gen = (f._gen || 0) + 1; }
  }

  /**
   * Before a backup is restored over these files: nothing more is written, and writes already under way are waited for.
   * (3.0.9: discardAll can't stop a rename or copy the system has already been given: it landed after the restored
   * file, and the profile, settings or accounts it belonged to were the old ones again after the restart.)
   */
  static async settleAll() {
    JsonFile.discardAll();
    await Promise.all([...[...JsonFile.all].map((f) => f._bg), ...[...ShardedJson.all].map((s) => s._writing)].filter(Boolean).map((p) => p.catch(() => {})));
  }
  /** The restore didn't happen after all (the disk is full): saving goes on. */
  static resumeAll() {
    JsonFile.frozen = false;
    for (const f of JsonFile.all) f.save();
    for (const s of ShardedJson.all) s.save();
  }

  /**
   * Half-written files left beside the ones they were for by a server stopped in the middle of a save (3.0.12: they
   * stayed until that same file was next written the same way, which can be never: 34 MB beside the TMDB matches).
   * Only beside a file that's whole, and no older: a newer one may be all there is of the last change. How many went.
   */
  static async clearLeftovers() {
    const dirs = new Map();
    for (const f of JsonFile.all) { const d = path.dirname(f.file); if (!dirs.has(d)) dirs.set(d, []); dirs.get(d).push(f); }
    let n = 0;
    for (const [d, files] of dirs) {
      let names;
      try { names = new Set(await fs.promises.readdir(d)); } catch { continue; }
      for (const f of files) {
        const not = () => JsonFile.frozen || f._bg || f.readFailed || f._badFile || f._torn; // (being written, or not whole)
        for (const x of ['.tmp', '.tmp-bg', '.bak.tmp', '.bak.tmp-bg']) {
          if (!names.has(path.basename(f.file) + x) || not()) continue;
          try {
            const [a, b] = await Promise.all([fs.promises.stat(f.file), fs.promises.stat(f.file + x)]);
            if (a.mtimeMs < b.mtimeMs || !a.size || not()) continue;
            fs.unlinkSync(f.file + x);
            n++;
          } catch {}
        }
      }
    }
    return n;
  }

  static flushAll() {
    if (JsonFile.frozen) return;
    for (const f of JsonFile.all) {
      if (f._timer || f._bg || f._again) {
        try { f.flush(true); } catch (e) { console.error('Save failed for', f.file, e.message); }
      }
    }
  }
}
JsonFile.all = new Set();
/** Files whose last changes couldn't be written (a full disk): [{ file, why }] — tried again until they are. */
JsonFile.unsaved = () => [...JsonFile.all].filter((f) => f._fails > 0).map((f) => ({ file: f.file, why: f._why || '' }));
JsonFile.rescue = null; // (file) → { text, at } from the newest backup that has it whole, or null: set by server.js (lib/restore.js)
JsonFile.damaged = []; // files found damaged since the start: { file, from: 'bak' (the save before it is in use) | 'backup' (a backup's, of: of when) | '' (started empty) |
// 'busy' (there, but it couldn't be read: nothing is written over it until the next start), kept, at }

/**
 * A big map ({ m: { key: value } }) kept in many small files instead of one huge one: data/<name>/00.json … 3f.json.
 * Only the files whose keys changed are written, in the background (a 160 MB meta.json written in one go froze the
 * server for most of a minute on Docker Desktop for Windows). Use it like a JsonFile: change `data.m[key]` (setting or
 * deleting a key marks its file), then `save()`. A change inside a value (`data.m[k].at = 0`) needs `touch(k)`.
 * The old single file (`legacy`) is read once and moved into the folder.
 */
const SHARDS = 64;
const shardOf = (k) => { let h = 2166136261; const s = String(k); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % SHARDS; };
const later = (ms, fn) => setTimeout(fn, ms).unref();
// (Off the main thread. A copy of its own size: what comes back sits in a piece of 16 KB, all of which stayed.)
const squeeze = (text) => new Promise((ok, no) => zlib.deflateRaw(text, { level: 1 }, (e, b) => { if (e) return no(e); const own = Buffer.allocUnsafeSlow(b.length); b.copy(own); ok(own); }));
/** One value kept as compressed text (see ShardedJson's zip), with the little that's asked of all of them. */
class Zipped {
  constructor(b, brief) { this.b = b; this.brief = brief; }
  text() { return zlib.inflateRawSync(this.b).toString(); }
}
/** Several values nobody is likely to ask for, compressed together (see ShardedJson.park). */
class Parked {
  constructor(keys, b) { this.keys = keys; this.b = b; }
  open() { return JSON.parse(zlib.inflateRawSync(this.b).toString()); }
}
class ShardedJson {
  /**
   * lazy: each piece is read the first time one of its keys is asked for (or changed), not all at the start — for a
   * store that's looked at a key at a time (each series' episode details: 170 MB, read on every start before).
   *
   * (3.0.10, both for lazy ones only: a big heap is what the memory clean-up goes through, with everything stopped.)
   * zip: values are kept compressed and made into an object when asked for (the last few stay). For a store that's big,
   * asked for one key at a time, and whose values are never changed in place: only set. zip(value) → the few facts
   * about each that loops over all of them need, without opening it: brief(key).
   * share(values): called with each piece's values as they're read, to have texts that come again and again in memory once.
   */
  constructor(dir, { legacy = '', delay = 15000, lazy = false, zip = null, share = null } = {}) {
    this.dir = dir;
    this._zip = lazy ? zip : null;
    this._loose = new Set(); // (zip: keys whose value isn't compressed yet)
    this._open = new Map(); // (zip: the values last asked for)
    this._asked = new Set(); // (park: keys asked for while they were put away: not put away again)
    this._cold = !!this._zip; // (is anything kept compressed?)
    this.delay = delay;
    this.dirty = new Set();
    this.unread = new Set(); // (pieces on disk that couldn't be read: see readPiece)
    this._timer = null;
    this._writing = null;
    fs.mkdirSync(dir, { recursive: true });
    const m = {};
    let found = false;
    const loaded = new Set();
    // (3.0.10: each piece's keys noted as it's read. All 250,000 of them gone through at once, the first time they were
    // counted, saved or put away, was 0.2 to 0.4 s with everyone waiting.)
    const noted = Array.from({ length: SHARDS }, () => new Set());
    if (lazy) this._keysOf = noted;
    const take = (o) => {
      if (share) share(o);
      for (const k of Object.keys(o)) {
        if (k in m) continue;
        m[k] = o[k];
        if (this._keysOf) this._keysOf[shardOf(k)].add(k);
        if (this._zip) this._loose.add(k);
      }
      if (this._zip) this._zipSoon();
    };
    const readPiece = (i) => {
      loaded.add(i);
      if (!lazy) this._keysOf = null; // (keys added behind the proxy's back: the per-piece key index is made again when next needed)
      const f = path.join(dir, `${i.toString(16).padStart(2, '0')}.json`);
      for (const ff of [f, f + '.bak']) {
        // (3.0.9: one that's there but can't be read just now — a shared Windows folder saying "busy" — is tried again,
        // and if it still can't, never written over until the server restarts, as a JsonFile isn't: it was taken for a
        // damaged one, and the next save of the piece left only what was new in it.)
        let text = null;
        for (let attempt = 0; text === null; attempt++) {
          try { text = readText(ff); } catch (e) {
            if (e.code === 'ENOENT') break;
            if (attempt < 3) { sleep(60 * (attempt + 1)); continue; }
            console.warn(`Could not read ${ff}: ${e.message} — it is left as it is (nothing will be saved over it until the server restarts)`);
            this.unread.add(i);
            return;
          }
        }
        if (text === null) continue;
        try {
          const o = JSON.parse(text);
          // (Lazily: never over a key set since the start — its piece is always read before one is.)
          if (lazy) take(o); else Object.assign(m, o);
          found = true; break;
        } catch (e) {
          // (Kept aside like a JsonFile's: the next write of this piece would otherwise replace it for good.)
          console.warn(`Could not read ${ff}: ${e.message}`); keepDamaged(ff);
        }
      }
    };
    // (Once every piece is in, nothing to check: a look-up costs no more than an eager store's.)
    const need = (k) => { if (lazy && loaded.size < SHARDS && typeof k === 'string') { const i = shardOf(k); if (!loaded.has(i)) readPiece(i); } };
    const needAll = () => { if (lazy) for (let i = 0; i < SHARDS; i++) if (!loaded.has(i)) readPiece(i); };
    this._needAll = needAll;
    this._need = lazy ? need : null;
    this._needPiece = (i) => { if (lazy && !loaded.has(i)) readPiece(i); }; // (a piece about to be written: it's all here first)
    this.allIn = () => !lazy || loaded.size >= SHARDS;
    // The pieces not read yet, read in the background without holding the server up: `side` files side by side (on a slow
    // shared folder most of the time is waiting for each), each made into objects in a step of its own. One that's asked
    // for, changed or written meanwhile is read at once, there (need): what comes back here for it later is left aside,
    // so nothing newer is ever lost. Asked twice: the same reading.
    const text = async (i) => {
      const f = path.join(dir, `${i.toString(16).padStart(2, '0')}.json`);
      for (const ff of [f, f + '.bak']) {
        try { return await fs.promises.readFile(ff, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') return null; }
      }
      return ''; // (none: nothing in this piece yet)
    };
    // (after: made into objects from then on; the first `side` files are read meanwhile.)
    const readAll = async (side, after) => {
      let at = 0;
      // (3.0.10: made into objects one at a time, others let through after each. Eight of them read side by side were often
      // in together, and made one after another without a pause: half a second at a time, all through a start.)
      let turn = after || Promise.resolve();
      const one = async () => {
        while (at < SHARDS) {
          const i = at++;
          if (loaded.has(i)) continue;
          const t = await text(i), before = turn;
          let next;
          turn = new Promise((r) => { next = r; });
          await before;
          turns.back(next);
          if (loaded.has(i)) continue; // (read meanwhile)
          let o = null;
          if (t) { try { o = JSON.parse(t); } catch {} }
          if (t !== '' && !o) { readPiece(i); continue; } // (busy or damaged: as when asked for, which says so and what then)
          loaded.add(i);
          if (o) take(o);
          // (As they come, not all of them as objects first. The last ones after: everything is in, for who waits for that.)
          if (this._zip && this._loose.size > 500 && loaded.size < SHARDS) await this._zipLoose();
          await turns.back();
        }
      };
      await Promise.all(Array.from({ length: side }, one));
    };
    this.warm = (side = 1, after = null) => (lazy ? this._warm || (this._warm = readAll(side, after)) : Promise.resolve());
    if (lazy) found = fs.readdirSync(dir).some((f) => /^[0-9a-f]{2}\.json(\.bak)?$/.test(f));
    else for (let i = 0; i < SHARDS; i++) readPiece(i);
    // The old one-file store: read it once, write it out in pieces, and move it aside.
    if (!found && legacy) {
      needAll();
      for (const f of [legacy, legacy + '.bak']) {
        try {
          const old = JSON.parse(readText(f));
          Object.assign(m, (old && old.m) || {});
          for (let i = 0; i < SHARDS; i++) this.dirty.add(i);
          break;
        } catch {}
      }
      if (this.dirty.size) {
        this._keysOf = null;
        this._flushSync(m);
        for (const f of [legacy, legacy + '.bak']) { try { fs.renameSync(f, path.join(dir, 'old-' + path.basename(f))); } catch {} }
      }
    }
    const self = this;
    // Keys in the index of their piece (see _groups), kept up to date as keys are set and deleted.
    const noteSet = (k) => { if (self._keysOf && typeof k === 'string') self._keysOf[shardOf(k)].add(k); };
    const noteDel = (k) => { if (self._keysOf && typeof k === 'string') self._keysOf[shardOf(k)].delete(k); };
    this.data = {
      m: new Proxy(m, lazy ? {
        get(t, k) { need(k); return self._cold ? self._warmOf(k, t[k]) : t[k]; },
        has(t, k) { need(k); return k in t; },
        ownKeys(t) { needAll(); return Reflect.ownKeys(t); },
        getOwnPropertyDescriptor(t, k) { need(k); if (self._cold) { const v = self._warmOf(k, t[k]), d = Reflect.getOwnPropertyDescriptor(t, k); if (d) d.value = v; return d; } return Reflect.getOwnPropertyDescriptor(t, k); },
        set(t, k, v) { need(k); t[k] = v; if (self._zip) { self._open.delete(k); self._loose.add(k); self._zipSoon(); } noteSet(k); if (typeof k === 'string') self.dirty.add(shardOf(k)); return true; },
        deleteProperty(t, k) { need(k); if (k in t) { delete t[k]; self._open.delete(k); self._loose.delete(k); noteDel(k); if (typeof k === 'string') self.dirty.add(shardOf(k)); } return true; },
      } : {
        set(t, k, v) { t[k] = v; noteSet(k); if (typeof k === 'string') self.dirty.add(shardOf(k)); return true; },
        deleteProperty(t, k) { if (k in t) { delete t[k]; noteDel(k); if (typeof k === 'string') self.dirty.add(shardOf(k)); } return true; },
      }),
    };
    this._raw = m;
    ShardedJson.all.add(this);
  }
  /** How many keys: from the per-piece index when it's there (64 sizes added up, not 250,000 keys listed). */
  count() {
    if (this._keysOf) { let n = 0; for (const set of this._keysOf) n += set.size; return n; }
    return Object.keys(this._raw).length;
  }
  // (_asked: changed inside while it was being compressed to be put away — see park — it was put away as it had been.)
  touch(k) { if (this._parking) this._asked.add(k); this.dirty.add(shardOf(k)); this.save(); }
  /** What's in the map for k, as the object it stands for. */
  _warmOf(k, v) {
    if (v instanceof Zipped) {
      const had = this._open.get(k);
      const o = had !== undefined ? had : JSON.parse(v.text());
      if (had !== undefined) this._open.delete(k); // (the latest last)
      else if (this._open.size >= 30) this._open.delete(this._open.keys().next().value);
      this._open.set(k, o);
      return o;
    }
    if (v instanceof Parked) {
      // (All of what was put away with it: opening the same sixteen for each of them would be sixteen times the work.
      // The others go back at the next park.)
      const vals = v.open();
      for (let i = 0; i < v.keys.length; i++) if (this._raw[v.keys[i]] === v) this._raw[v.keys[i]] = vals[i];
      this._asked.add(k);
      return this._raw[k];
    }
    return v;
  }
  /** The few facts zip() noted of a value, without opening it (undefined: there's none for this key). */
  brief(k) {
    this._need(k);
    const v = this._raw[k];
    return v === undefined ? undefined : v instanceof Zipped ? v.brief : this._zip(this._warmOf(k, v));
  }
  _zipSoon() { if (!this._zipT) this._zipT = later(5000, () => { this._zipT = null; this._zipLoose(); }); }
  /** Compresses what was read or set since, a few at a time (never at once with another: the same run). */
  _zipLoose() {
    return this._zipping || (this._zipping = (async () => {
      while (this._loose.size) {
        const some = [];
        for (const k of this._loose) { some.push([k, this._raw[k]]); if (some.length >= 8) break; }
        await Promise.all(some.map(async ([k, v]) => {
          const b = v && typeof v === 'object' && !(v instanceof Zipped) ? await squeeze(JSON.stringify(v)) : null;
          if (this._raw[k] !== v) return; // (set again meanwhile: still loose)
          this._loose.delete(k);
          if (b) this._raw[k] = new Zipped(b, this._zip(v));
        }));
        await turns.back();
      }
    })().catch((e) => { console.warn(`Couldn’t compress ${this.dir}: ${e.message}`); }).finally(() => { this._zipping = null; }));
  }
  /**
   * The values of keys not in use — used(key) false: TMDB's details of titles the lists had once, or have in languages
   * nobody here sees — put away, sixteen at a time compressed as one, about a third of the memory. One that's asked for is
   * there as before (and from then on stays). In the background; → how many were put away.
   */
  async park(used) {
    if (!this._need || !this.allIn() || this._parking) return 0;
    this._parking = true;
    let n = 0;
    try {
      this._cold = true;
      this._index();
      for (const keys of this._keysOf) {
        let some = [];
        const put = async () => {
          const vals = some.map((k) => this._raw[k]), p = new Parked(some, await squeeze(JSON.stringify(vals)));
          for (let i = 0; i < p.keys.length; i++) if (this._raw[p.keys[i]] === vals[i] && !this._asked.has(p.keys[i])) { this._raw[p.keys[i]] = p; n++; }
          some = [];
        };
        for (const k of [...keys]) {
          const v = this._raw[k];
          if (!v || typeof v !== 'object' || v instanceof Parked || this._asked.has(k) || used(k)) continue;
          some.push(k);
          if (some.length >= 16) { await put(); await turns.back(); }
        }
        if (some.length >= 4) await put();
        await turns.back();
      }
    } finally { this._parking = false; }
    return n;
  }
  save() {
    if (JsonFile.frozen || !this.dirty.size) return;
    clearTimeout(this._timer);
    // (Written at least every minute while changes keep coming, not only after a quiet moment.)
    const due = this._first || (this._first = Date.now());
    this._timer = setTimeout(() => this.flush(), Math.max(0, Math.min(this.delay, due + 60000 - Date.now())));
  }
  _index() {
    if (this._keysOf) return;
    const idx = Array.from({ length: SHARDS }, () => new Set());
    for (const k of Object.keys(this._raw)) idx[shardOf(k)].add(k);
    this._keysOf = idx;
  }
  /** A piece as its file has it. (Compressed values go in as they are, not made into objects and back.) */
  _text(o) {
    if (!this._cold) return JSON.stringify(o);
    const open = new Map(), out = [];
    for (const k of Object.keys(o)) {
      let v = o[k];
      if (v instanceof Parked) { let l = open.get(v); if (!l) open.set(v, l = v.open()); v = l[v.keys.indexOf(k)]; }
      const s = v instanceof Zipped ? v.text() : JSON.stringify(v);
      if (s !== undefined) out.push(JSON.stringify(k) + ':' + s);
    }
    return '{' + out.join(',') + '}';
  }
  _groups(only) {
    if (this._needPiece) for (const i of only) this._needPiece(i);
    // (Each save walked and hashed every key — 250,000 of TMDB's details, about every 15 s while they're fetched —
    // to find the few in the changed pieces: a third of a second or more of the server held up each time. Each
    // piece's keys are now kept in an index, made once and then kept up to date by set/delete.)
    this._index();
    const g = new Map();
    for (const i of only) {
      const o = {};
      for (const k of this._keysOf[i]) if (Object.prototype.hasOwnProperty.call(this._raw, k)) o[k] = this._raw[k];
      g.set(i, o);
    }
    return g;
  }
  /** The changed pieces, to be written now. (A change can be what first reads its piece: looked at once that's done.) */
  _due() {
    const only = new Set(this.dirty); this.dirty.clear();
    if (this._needPiece) for (const i of only) this._needPiece(i);
    for (const i of this.unread) only.delete(i);
    return only;
  }
  _file(i) { return path.join(this.dir, `${i.toString(16).padStart(2, '0')}.json`); }
  _flushSync(m) {
    this._gen = (this._gen || 0) + 1; // (a background write still under way stops: what it has left is older)
    const raw = this._raw; this._raw = m || raw;
    if (m && m !== raw) this._keysOf = null; // (another map's keys: its own index)
    const only = this._due();
    for (const [i, o] of this._groups(only)) {
      const f = this._file(i);
      try { fs.writeFileSync(f + '.tmp', this._text(o)); try { fs.renameSync(f + '.tmp', f); } catch { try { fs.copyFileSync(f + '.tmp', f); } catch (e) { fs.renameSync(f + '.tmp', f + '.bak'); throw e; } fs.unlinkSync(f + '.tmp'); } } catch (e) { try { fs.unlinkSync(f + '.tmp'); } catch {} this.dirty.add(i); console.error(`Could not save ${f}: ${e.message}`); }
    }
    if (!m) this._raw = raw;
    else if (m !== raw) this._keysOf = null;
  }
  /** Writes the changed pieces in the background, one at a time (letting requests through in between). */
  flush() {
    clearTimeout(this._timer); this._timer = null; this._first = 0;
    if (JsonFile.frozen || !this.dirty.size) return this._writing || Promise.resolve();
    if (this._writing) return this._writing.then(() => this.flush());
    const only = this._due();
    // (The pieces being written are remembered: on shutdown they're written straight away too — they had left `dirty`,
    // so the ones not reached yet were lost. Own temp files, and stopping once that happened, as for a JsonFile.)
    this._inflight = only;
    const gen = this._gen = (this._gen || 0) + 1;
    this._writing = (async () => {
      const groups = this._groups(only);
      for (const [i, o] of groups) {
        if (gen !== this._gen || JsonFile.frozen) break; // (or a backup was restored over these files)
        const f = this._file(i), tmp = f + '.tmp-bg';
        try {
          await fs.promises.writeFile(tmp, this._text(o));
          if (gen !== this._gen || JsonFile.frozen) { await fs.promises.unlink(tmp).catch(() => {}); break; }
          // (3.0.10: cut short by a full disk, the piece is read from its .bak, where the whole one goes then.)
          try { await fs.promises.rename(tmp, f); } catch { try { await fs.promises.copyFile(tmp, f); } catch (e) { await fs.promises.rename(tmp, f + '.bak'); throw e; } await fs.promises.unlink(tmp).catch(() => {}); }
          // (A write straight away (flushAll on shutdown or before a backup) made while this rename or copy was under
          // way may have landed first, and this older piece over it: written again, at once, as a JsonFile does.)
          if (gen !== this._gen && !JsonFile.frozen) { this.dirty.add(i); this._flushSync(); break; }
        } catch (e) { await fs.promises.unlink(tmp).catch(() => {}); this.dirty.add(i); console.error(`Could not save ${f}: ${e.message} (will keep trying)`); }
        await turns.back();
      }
    })().finally(() => { this._writing = null; this._inflight = null; if (this.dirty.size) this.save(); });
    return this._writing;
  }
  /** On shutdown: whatever is still pending, written now. */
  flushNow() {
    clearTimeout(this._timer); this._timer = null;
    if (this._inflight) for (const i of this._inflight) this.dirty.add(i);
    if (!JsonFile.frozen && this.dirty.size) this._flushSync();
  }
}
ShardedJson.all = new Set();
// (JsonFile.flushAll, used on shutdown and before backups, writes these too.)
const flushAll0 = JsonFile.flushAll;
JsonFile.flushAll = function () { flushAll0.call(JsonFile); if (!JsonFile.frozen) for (const s of ShardedJson.all) { try { s.flushNow(); } catch (e) { console.error('Save failed for', s.dir, e.message); } } };

module.exports = { JsonFile, ShardedJson, shardOf };
