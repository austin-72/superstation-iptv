'use strict';
const fs = require('fs');
const path = require('path');
const { hash, log } = require('./util');

const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mkv', '.avi', '.mov', '.webm', '.ts', '.m2ts', '.mts', '.wmv', '.flv', '.mpg', '.mpeg', '.vob', '.3gp', '.ogv', '.divx']);
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma', '.alac', '.aiff']);
const NATIVE_CONTAINER = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav']);
const NATIVE_VIDEO = new Set(['h264', 'vp8', 'vp9', 'av1', 'theora']);
const NATIVE_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le']);
const EMPTY_KEPT = 3 * 86400e3; // how long what was in a media folder that's suddenly empty is kept
const IMG = ['.jpg', '.jpeg', '.png', '.webp'];

const JUNK = /\b(2160p|1080p|720p|480p|4k|uhd|hdr10?|dv|bluray|blu ray|brrip|bdrip|webrip|web dl|web|hdtv|dvdrip|x264|x265|h264|h 264|h265|hevc|aac|ac3|dts|atmos|remux|proper|repack|extended|unrated|10bit|xvid)\b.*$/i;

const tidyOld = (s) => String(s || '').replace(/[._]+/g, ' ').replace(JUNK, '').replace(/[\s\-[(]+$/, '').replace(/\s+/g, ' ').trim();
// (3.4.0: some of those are words too: "Charlotte's Web" was "Charlotte's", "The Extended Family" "The", and every series
// called "Web …" one "Unknown show". As a tag they're in capitals or in brackets, at the end of the name; and a name doesn't begin with one.)
const HARD = /(?<=\S[\s([-]+)(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu ray|brrip|bdrip|webrip|web dl|hdtv|dvdrip|x264|x265|h264|h 264|h265|hevc|aac|ac3|dts|remux|10bit|xvid)\b.*$/i;
const SOFT_IN = /(?:\s*[([]\s*(?:web|dv|atmos|proper|repack|extended|unrated)(?: (?:cut|edition|version))?\s*[)\]])+\s*$/i;
const SOFT = /(?<=\S)(?:[\s-]+(?:WEB|DV|ATMOS|PROPER|REPACK|EXTENDED|UNRATED))+\s*$/;
const tidyNew = (s) => {
  let t = String(s || '').replace(/[._]+/g, ' ').replace(HARD, '').replace(/[\s\-[(]+$/, '').replace(/\s+/g, ' ').trim();
  const u = t.replace(SOFT_IN, ''), v = u.replace(SOFT, '');
  if (/[\p{L}\p{N}]/u.test(u)) t = /[a-z]/.test(v) ? v : u; // (a name all in capitals keeps its words: "DARK WEB")
  return t.replace(/[\s\-[(]+$/, '').trim();
};
const ONLY_TAGS = /^[\s\-[(]*(?:(?:WEB|DV|ATMOS|PROPER|REPACK|EXTENDED|UNRATED)\b[\s\-)\]]*)*(?:$|(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu ray|brrip|bdrip|webrip|web dl|hdtv|dvdrip|[xh] ?26[45]|hevc|10bit|xvid)\b)/; // (nothing of an episode's own after its number)
const SEASON_OLD = /^(season|series|s)[\s._-]*\d+$/i;
// (3.4.0: in the household's other languages, and with more after the number: "Saison 1", "Season 2 (2019)", "Season 1 - Extended".)
const SEASON_DIR = /^(?:(?:season|series|saison|staffel|temporada|stagione|seizoen|sezon|säsong|sæson|sesong)[\s._-]*\d{1,3}(?:\s*[-–([].*)?|s[\s._-]*\d+)$/i;
const EP_WORD = '(?:e|ep|episode|épisode|episodio|episódio|folge|aflevering|odcinek|avsnitt|afsnit)';
const EP_IN_DIR = new RegExp(`^(.*?)(?<![\\p{L}\\p{N}])${EP_WORD}\\s*(\\d{1,3})(?![\\p{L}\\p{N}])(.*)$`, 'iu');

/** What a file is, by its name and its folders'. old: as it was read before 3.4.0 (lib/library.js was). */
function parseName(file, root, old = false) {
  const tidy = old ? tidyOld : tidyNew;
  const ext = path.extname(file).toLowerCase();
  const base = path.basename(file, path.extname(file));
  const clean = base.replace(/[._]+/g, ' ');
  const dir = path.dirname(file);
  const parent = path.basename(dir);
  const grand = path.basename(path.dirname(dir));
  const isSeasonDir = (d) => (old ? SEASON_OLD : SEASON_DIR).test(d) || /^specials$/i.test(d); // ("Season.02", "Season_2" too)
  const showFromDirs = () => {
    if (isSeasonDir(parent) && path.dirname(dir) !== root) return tidy(grand);
    if (dir !== root) return tidy(parent);
    return '';
  };

  if (AUDIO_EXT.has(ext)) {
    const track = clean.match(/^(\d{1,3})[\s.-]+(.*)$/);
    return {
      type: 'audio',
      title: tidy(track ? track[2] : clean) || clean,
      album: dir !== root ? parent : '',
      artist: dir !== root && path.dirname(dir) !== root ? grand : '',
      track: track ? parseInt(track[1], 10) : null,
    };
  }

  let m = clean.match(/^(.*?)[\s-]*\b[Ss](\d{1,2})[\s.]?[Ee](\d{1,3})(?:[-Ee]+\d{1,3})?\b(.*)$/) ||
    clean.match(/^(.*?)[\s-]*\b(\d{1,2})x(\d{2,3})\b(.*)$/);
  if (!m && isSeasonDir(parent)) {
    const e = clean.match(old ? /^(.*?)\b(?:e|ep|episode)\s*(\d{1,3})\b(.*)$/i : EP_IN_DIR) ||
      // (In a season folder, a bare number is the episode: "01 - Pilot.mkv", "Show - 03.mkv" were listed as films.)
      clean.match(/^()(\d{1,3})(?=$|\s*-\s|\s+\D)(.*)$/) || clean.match(/^(.*?)\s+-\s+(\d{1,3})(?=$|\s+-\s)(.*)$/);
    const sn = parent.match(/(\d+)/);
    if (e) m = [null, e[1], sn ? sn[1] : '0', e[2], e[3]];
  }
  if (m) {
    const show = tidy(m[1]) || showFromDirs() || 'Unknown show';
    return {
      type: 'episode',
      show,
      season: parseInt(m[2], 10),
      episode: parseInt(m[3], 10),
      title: !old && ONLY_TAGS.test(m[4]) ? '' : tidy(m[4].replace(/^[\s-]+/, '')) || '',
    };
  }

  // (The film's year is the last one in its name, or one in brackets: "Blade Runner 2049 (2017)" was "Blade Runner", 2049.)
  const years = [...clean.matchAll(/[([\s]((?:19|20)\d{2})(?![0-9a-z])/gi)];
  const year = years.find((y) => /^[([]/.test(y[0])) || years[years.length - 1] || null;
  let title = clean;
  if (year && year.index > 0) title = clean.slice(0, year.index);
  title = tidy(title) || (!old && year && year.index > 0 ? clean.slice(0, year.index).replace(/[\s\-[(]+$/, '').trim() : '') || clean; // ("UHD Life (2020)" is "UHD Life")
  return { type: 'movie', title, year: year ? parseInt(year[1], 10) : null };
}

/** Is a real path (symlinks followed) inside a folder's real path? */
const within = (real, rootReal) => real === rootReal || real.startsWith(rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep);

function findImage(dir, names, have) {
  for (const n of names) {
    for (const e of IMG) {
      // (During a scan the folder's listing is already known: no disk lookup per name.)
      if (have) { const hit = have.get((n + e).toLowerCase()); if (hit) return path.join(dir, hit); continue; }
      const p = path.join(dir, n + e);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/**
 * Your own media folders (movies, shows, music, home video). Files are scanned in place:
 * nothing is copied or moved. Titles are worked out from file and folder names
 * ("Show Name/Season 1/Show Name S01E02.mkv", "Movie Title (1999).mp4").
 */
class Library {
  constructor({ folders, store, media, thumbDir }) {
    this.folders = folders; // () => [absolute folder paths]
    this.store = store; // JsonFile { items: {id: item}, scannedAt }
    this.media = media;
    this.thumbDir = thumbDir;
    fs.mkdirSync(thumbDir, { recursive: true });
    this.scanning = false;
    this.progress = { found: 0, probed: 0, toProbe: 0 };
    this.thumbQueue = Promise.resolve();
  }

  items() {
    return Object.values(this.store.data.items);
  }

  /**
   * A file to serve, or null. Its real path (symlinks followed) must still be inside its media folder's: a symlink
   * leading out of the folder, or a file swapped for one after the scan, isn't served (nor are such subtitles).
   */
  get(id) {
    const it = this.store.data.items[id];
    if (!it || !this.inside(it.path, it.root)) return null;
    const subs = (it.subs || []).filter((s) => s && this.inside(s.path, it.root));
    return subs.length === (it.subs || []).length ? it : { ...it, subs };
  }

  /** Is this file really inside the media folder `root` (or, for an item saved without one, any of the folders)? */
  inside(file, root) {
    let real;
    try { real = fs.realpathSync(file); } catch { return false; }
    for (const r of root ? [root] : this.folders() || []) {
      try { if (within(real, fs.realpathSync(r))) return true; } catch {}
    }
    return false;
  }

  status() {
    return { scanning: this.scanning, scannedAt: this.store.data.scannedAt, count: Object.keys(this.store.data.items).length, ...this.progress };
  }

  async scan() {
    if (this.scanning) return this.status();
    this.scanning = true;
    this.progress = { found: 0, probed: 0, toProbe: 0 };
    const started = Date.now();
    // Each folder is listed once per scan: listing it again for every file in it (posters, subtitles) made a scan of
    // a folder with thousands of files take minutes and hold up the server.
    this._dirs = new Map();
    this.problems = []; // (told to the admin: lib/lists.js)
    try {
      const folders = this.folders() || [];
      const old = this.store.data.items;
      const next = {};
      const emptySince = this.store.data.emptySince || {}, emptyNow = {};
      for (const root of folders) {
        const visited = new Set();
        const keep = (dir) => { let n = 0; for (const id in old) if (old[id].root === root && !next[id] && (!dir || old[id].path.startsWith(dir + path.sep))) { next[id] = old[id]; this.progress.found++; n++; } return n; };
        // (The folder itself may be a symlink: what's inside is compared with where it really is.)
        let rootReal;
        // (A folder that can't be reached now — a network drive or USB disk not mounted — keeps what was found in it last
        // time: dropping it emptied the library until the next scan, and everything came back as newly added, to probe again.)
        try { rootReal = await fs.promises.realpath(root); } catch {
          // (3.0.10: and said, asked again every half hour until it's back: the admin saw "500 items" and none would play.)
          keep();
          this.problems.push(`The folder “${root}” can’t be reached just now (a disk or network drive that isn’t connected?): what was in it is kept.`);
          continue;
        }
        this._unread = [];
        const before = this.progress.found;
        await this._walk(root, root, visited, rootReal, async (file, st) => {
          const id = hash(file);
          const prev = old[id];
          const ext = path.extname(file).toLowerCase();
          const parsed = parseName(file, root), before = parseName(file, root, true);
          // (Read another way till 3.4.0: kept, so that what was watched and listed by that is its still — lib/catalog.js _item.)
          const was = ['type', 'title', 'year', 'show', 'season', 'episode'].some((k) => (before[k] || '') !== (parsed[k] || '')) ? before : undefined;
          const item = {
            id, path: file, root, ext,
            kind: AUDIO_EXT.has(ext) ? 'audio' : 'video',
            size: st.size, mtime: st.mtimeMs,
            addedAt: prev ? prev.addedAt : Date.now(),
            ...parsed, ...(was ? { was } : null),
          };
          if (prev && prev.size === st.size && prev.mtime === st.mtimeMs && prev.probe) item.probe = prev.probe;
          item.poster = this._poster(file, item, root);
          item.subs = this._subs(file, root);
          next[id] = item;
          this.progress.found++;
        });
        // (3.0.10: a folder in it that couldn't be read this once — a network drive that dropped out half way — keeps what
        // it had: all of it was gone until the next scan, and then came back as newly added.)
        for (const dir of this._unread) if (keep(dir)) this.problems.push(`The folder “${dir}” couldn’t be read just now: what was in it is kept.`);
        // (And with nothing left at all, as the place a disk was mounted at is without it: for three days.)
        if (this.progress.found === before && !(emptySince[root] < Date.now() - EMPTY_KEPT) && keep()) {
          emptyNow[root] = emptySince[root] || Date.now();
          this.problems.push(`The folder “${root}” is empty now (a disk or network drive that isn’t connected?): what was in it is kept for three days.`);
        }
      }
      this.store.data.emptySince = emptyNow;
      // (3.0.10: a file renamed or moved — the same size and date, its old name gone — isn't a new one: it was listed as
      // just added, and looked into with ffprobe again.)
      const moved = new Map(), sig = (i) => `${i.size}|${i.mtime}|${i.ext}`;
      for (const id in old) if (!next[id]) moved.set(sig(old[id]), moved.has(sig(old[id])) ? null : old[id]);
      if (moved.size) for (const id in next) { const was = !old[id] && moved.get(sig(next[id])); if (was) { next[id].addedAt = was.addedAt; if (was.probe && !next[id].probe) next[id].probe = was.probe; } }
      this.store.data.items = next;
      this.store.data.scannedAt = Date.now();
      this.store.save();
      log(`Library scan: ${Object.keys(next).length} files in ${folders.length} folder(s), ${Date.now() - started} ms`);
    } finally {
      this.scanning = false;
      this._dirs = null;
    }
    this._probeAll();
    return this.status();
  }

  async _walk(dir, root, visited, rootReal, onFile) {
    let real;
    try { real = await fs.promises.realpath(dir); } catch { return; }
    if (visited.has(real) || !within(real, rootReal)) return; // (a symlink out of the media folder isn't followed)
    visited.add(real);
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (this._unread && e.code !== 'ENOENT') this._unread.push(dir); return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('@') || e.name === '$RECYCLE.BIN') continue;
      const full = path.join(dir, e.name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      if (e.isSymbolicLink()) {
        try { const st = await fs.promises.stat(full); isDir = st.isDirectory(); isFile = st.isFile(); } catch { continue; }
        if (isFile) { try { if (!within(await fs.promises.realpath(full), rootReal)) continue; } catch { continue; } }
      }
      if (isDir) await this._walk(full, root, visited, rootReal, onFile);
      else if (isFile) {
        const ext = path.extname(e.name).toLowerCase();
        if (!VIDEO_EXT.has(ext) && !AUDIO_EXT.has(ext)) continue;
        if (/sample/i.test(e.name) && /sample/i.test(path.basename(e.name, ext).split(/[-. ]/).pop())) continue;
        // (3.0.10: a film's trailer beside it, "Heat (1995)-trailer.mkv", was a copy of the film: played instead of it, or as its backup.)
        // (Only with the film there: a video of one's own called that stays.)
        const tr = /^(.+)-trailer\d?\.[^.]+$/i.exec(e.name);
        if (tr && entries.some((x) => x !== e && x.name.toLowerCase().startsWith(tr[1].toLowerCase() + '.') && VIDEO_EXT.has(path.extname(x.name).toLowerCase()))) continue;
        // (Nothing in it: a file only just begun to be copied here. It's listed once there's something to play. 3.0.10)
        try { const st = await fs.promises.stat(full); if (st.size > 0) await onFile(full, st); } catch {}
      }
    }
  }

  /** A folder's subtitle files and file names (read once per scan): { subs, lower: Map(lower-case name → name) }. */
  _listing(dir) {
    const hit = this._dirs && this._dirs.get(dir);
    if (hit) return hit;
    let names;
    try { names = fs.readdirSync(dir); } catch { names = []; }
    const lower = new Map();
    for (const n of names) if (!lower.has(n.toLowerCase())) lower.set(n.toLowerCase(), n);
    const out = { subs: names.filter((n) => /\.(srt|vtt|ass|ssa)$/i.test(n)), lower, names };
    if (this._dirs) this._dirs.set(dir, out);
    return out;
  }

  _poster(file, item, root) {
    const dir = path.dirname(file);
    const base = path.basename(file, path.extname(file));
    const have = (d) => (this._dirs ? this._listing(d).lower : undefined);
    const own = findImage(dir, [base, `${base}-poster`, `${base}-thumb`], have(dir));
    if (own) return own;
    if (item.type === 'episode') {
      return findImage(dir, ['poster', 'folder', 'cover'], have(dir)) || (dir !== root ? findImage(path.dirname(dir), ['poster', 'folder', 'cover'], have(path.dirname(dir))) : null);
    }
    if (dir === root) return null;
    return findImage(dir, ['poster', 'folder', 'cover', 'movie', 'front', 'albumart', 'AlbumArtSmall'], have(dir));
  }

  _subs(file, root) {
    const dir = path.dirname(file);
    const base = path.basename(file, path.extname(file));
    let names, all;
    if (this._dirs) { const l = this._listing(dir); names = l.subs; all = l.names; }
    else try { names = all = fs.readdirSync(dir); } catch { return []; }
    // (Another video whose name starts with this one's — "Movie.mkv" beside "Movie 2.mkv" — keeps its own subtitles:
    // "Movie 2.en.srt" was also offered with "Movie".)
    // (Whatever their capitals: "heat (1995).en.srt" beside "Heat (1995).mkv" is its, as the pictures are. 3.0.10)
    const low = base.toLowerCase(), starts = (n, b) => n.toLowerCase().startsWith(b);
    const longer = all.filter((n) => VIDEO_EXT.has(path.extname(n).toLowerCase())).map((n) => path.basename(n, path.extname(n)).toLowerCase())
      .filter((b) => b.length > low.length && b.startsWith(low));
    // (3.0.10: those in a "Subs" folder beside it, as releases come — "Subs/2_English.srt" — when it's the only film
    // there, or by its name: it had none.)
    const box = dir !== root && all.find((n) => /^(?:subs?|subtitles?)$/i.test(n));
    const alone = box && all.filter((n) => VIDEO_EXT.has(path.extname(n).toLowerCase()) && !/[-. ](?:sample|trailer\d?)\.[^.]+$/i.test(n)).length === 1;
    const inBox = !box ? [] : this._listing(path.join(dir, box)).subs.filter((n) => alone || (starts(n, low) && !longer.some((b) => starts(n, b))))
      .map((n) => ({ path: path.join(dir, box, n), label: n.replace(/\.[^.]+$/, '').slice(starts(n, low) ? base.length : 0).replace(/^[\d.\s_-]+/, '') || 'Subtitles', lang: '' }));
    return names
      .filter((n) => /\.(srt|vtt|ass|ssa)$/i.test(n) && starts(n, low) && !longer.some((b) => starts(n, b)))
      .map((n) => {
        const mid = n.slice(base.length).replace(/\.(srt|vtt|ass|ssa)$/i, '').replace(/^[.\s_-]+/, '');
        return { path: path.join(dir, n), label: mid || 'Subtitles', lang: (mid.match(/^[a-z]{2,3}\b/i) || [''])[0].toLowerCase() };
      }).concat(inBox);
  }

  async _probeAll() {
    if (!this.media.probeAvailable) return;
    // (One run at a time: a scan finishing while the last one's files were still being probed started a second run
    // over the same files, and each was probed twice, six ffprobes at once.)
    if (this._probing) { this._probeAgain = true; return; }
    this._probing = true;
    try { do { this._probeAgain = false; await this._probeRun(); } while (this._probeAgain); } finally { this._probing = false; }
  }
  async _probeRun() {
    const pending = this.items().filter((i) => !i.probe);
    this.progress.toProbe = pending.length;
    let n = 0;
    const worker = async () => {
      while (pending.length) {
        const it = pending.shift();
        const p = await this.media.probe(it.path);
        const cur = this.store.data.items[it.id];
        // (A scan may have swapped in a new entry meanwhile: a file changed since it was probed isn't given the old
        // file's details — the next run, which the scan asks for, probes it again.)
        if (cur && cur.size === it.size && cur.mtime === it.mtime) cur.probe = p || { failed: true };
        this.progress.probed++;
        if (++n % 25 === 0) this.store.save();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    this.store.save();
  }

  /** True when the browser can play the file directly (no ffmpeg needed). */
  isNative(item) {
    if (!NATIVE_CONTAINER.has(item.ext)) return false;
    const p = item.probe;
    if (!p || p.failed) return item.ext !== '.mov';
    if (item.kind === 'audio' || !p.vcodec || p.vcodec === 'mjpeg' || p.vcodec === 'png') return !p.acodec || NATIVE_AUDIO.has(p.acodec);
    if (!NATIVE_VIDEO.has(p.vcodec)) return false;
    if (p.pixfmt && /10le|12le|422|444/.test(p.pixfmt) && p.vcodec === 'h264') return false;
    return !p.acodec || NATIVE_AUDIO.has(p.acodec);
  }

  canCopyVideo(item) {
    const p = item.probe;
    return !!(p && p.vcodec === 'h264' && !(p.pixfmt && /10le|12le|422|444/.test(p.pixfmt)));
  }

  /** Returns a path to a poster/thumbnail image, generating one with ffmpeg if needed. */
  async thumb(item) {
    if (item.poster && fs.existsSync(item.poster) && this.inside(item.poster, item.root)) return item.poster;
    if (item.kind !== 'video') throw new Error('no artwork');
    // (No ffmpeg — not installed, or not found yet just after start — is no verdict on the file: a mark written then kept
    // the file without a picture for good, even once ffmpeg was there.)
    if (this.media && this.media.available === false) throw new Error('no artwork');
    const out = path.join(this.thumbDir, `${item.id}-${Math.round(item.mtime)}.jpg`);
    if (fs.existsSync(out)) return out;
    const failMark = out + '.fail';
    if (fs.existsSync(failMark)) throw new Error('no artwork');
    const dur = (item.probe && item.probe.duration) || 0;
    const at = dur ? Math.min(dur * 0.2, 600) : 30;
    const job = this.thumbQueue.then(() => this.media.thumbnail(item.path, out, at)
      .catch(() => this.media.thumbnail(item.path, out, 1))
      .catch((e) => { fs.writeFileSync(failMark, ''); throw e; }));
    this.thumbQueue = job.catch(() => {});
    return job;
  }
}

module.exports = { Library, parseName };
