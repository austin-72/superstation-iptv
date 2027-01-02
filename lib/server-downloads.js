'use strict';
/**
 * A server download writes directly into a folder library the admin opted into. The queue remembers catalogue
 * keys, never provider addresses or headers. Each job is resolved again as its owner when its turn comes.
 */
const fs = require('fs');
const path = require('path');
const { finished } = require('stream/promises');
const { HttpError, safeFilename, whole, uid } = require('./util');
const { JsonFile } = require('./store');
const { downloadAudio } = require('./download-audio');
const sources = require('./download-sources');
const { SideSubs } = require('./sidesubs');
const { code } = require('./langs');

const MARK = '.superstation-downloads'; // (in a folder the admin chose: how it's known again after a restart)
const ROOM = 2e9, ROOM_LEFT = 1e9; // free space needed to begin one, and below which one under way stops
const AGAIN = [2, 20, 90].map((m) => m * 60000); // (one that failed for no reason of its own — the provider dropped it — is tried again after these, then it says so)
const SCAN_EVERY = 15 * 60000; // a season being saved: its episodes show up this often, and at the end

const waiting = (j) => j.state === 'queued' || j.state === 'waiting';
const pending = (j) => waiting(j) || j.state === 'running';
const unavailable = () => new HttpError(409, 'Choose an enabled, writable media folder.');
const denied = () => new HttpError(403, 'This profile cannot save videos to the server.');
const invalid = () => new HttpError(400, 'Choose movies or episodes, a destination and a download quality.');
const failure = () => new HttpError(502, 'The video could not be saved. Check the source and available space.');

// Do not silently write to the system disk when a library volume goes away, or follow a replaced symlink.
// (Known again by a small file of our own in it, not by its device and inode numbers: a folder of the computer's shared
// into Docker gets new ones at each start, and saving to it would have been off after every restart.)
async function folder(list) {
  if (!list || list.type !== 'folder' || list.enabled === false || !list.folders || !list.folders[0]) throw unavailable();
  try {
    const dir = await fs.promises.realpath(list.folders[0]);
    if (!(await fs.promises.stat(dir)).isDirectory()) throw unavailable();
    await fs.promises.access(dir, fs.constants.W_OK | fs.constants.X_OK);
    return dir;
  } catch { throw unavailable(); }
}
const markIn = (dir) => fs.promises.readFile(path.join(dir, MARK), 'utf8').then((s) => (/^[a-f0-9]{12}$/.test(s.trim()) ? s.trim() : ''), () => '');
/** The folder's mark, made when it has none. */
async function mark(dir) {
  let id = await markIn(dir);
  if (!id) {
    id = uid();
    await fs.promises.writeFile(path.join(dir, MARK), id + '\n').catch(() => { throw unavailable(); });
  }
  return [dir, id];
}
async function space(dir) {
  try { const s = await fs.promises.statfs(dir); return s.blocks > 0 ? Number(s.bavail) * Number(s.bsize) : Infinity; } catch { return Infinity; }
}
const full = () => Object.assign(new Error(), { code: 'ENOSPC' });
/**
 * Gives a finished file its name, never over one that's there. A hard link does both at once, but a folder shared from
 * Windows or a NAS often can't make one: there the name is taken with an empty file first, and the film moved onto it.
 */
async function publish(part, file, link = fs.promises.link) {
  try { return await link(part, file); } catch (e) {
    if (['EEXIST', 'ENOSPC', 'ENOENT', 'EROFS'].includes(e.code)) throw e;
  }
  await (await fs.promises.open(file, 'wx')).close();
  try { await fs.promises.rename(part, file); } catch (e) { await fs.promises.unlink(file).catch(() => {}); throw e; }
}

function nameOf(s) {
  // A playlist can use the URL as the title. Don't put it in job history or filenames.
  if (/(:\/\/|[?&](?:user(?:name)?|pass(?:word)?|token)=)/i.test(s)) return 'Untitled';
  let name = safeFilename(s).replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
  if (Buffer.byteLength(name) > 160) { while (Buffer.byteLength(name) > 160) name = name.slice(0, -1); name = whole(name).replace(/[. ]+$/, ''); } // (not ending in half an emoji, nor in a dot or a space: no folder on Windows can)
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = '_' + name;
  return name;
}

function relativeFile(it) {
  if (it.t === 'episode') {
    const show = nameOf(it.show || it.n.split(/ S\d+E\d+/i)[0]);
    const s = Number(it.s) || 0, e = Number(it.e) || 0;
    return ['shows', show, 'Season ' + s, show + ' S' + String(s).padStart(2, '0') + 'E' + String(e).padStart(2, '0') + '.mp4'];
  }
  const name = nameOf(it.n);
  const year = /^\d{4}$/.test(it.y) && !name.includes('(' + it.y + ')') ? ' (' + it.y + ')' : '';
  return ['movies', name + year + '.mp4'];
}

async function outputPath(dir, parts) {
  for (const component of parts.slice(0, -1)) {
    dir = path.join(dir, component);
    try { await fs.promises.mkdir(dir); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    // Never descend into a symlink, including one that happens to point inside the library.
    if (!(await fs.promises.lstat(dir)).isDirectory()) throw unavailable();
  }
  return path.join(dir, parts[parts.length - 1]);
}

function mp4Options(media, job, pr) {
  if (!pr.vcodec) throw failure();
  const tracks = pr.audio || [];
  // (The same choice as for a download to a device: lib/download-audio.js.)
  const { audioTrack, noAudio } = downloadAudio(tracks, job, (codec) => media.canDecode(codec));
  // "Original" keeps the picture as it is in what an MP4 can hold: a library is for every device, and one that can't
  // play it has it converted then. A smaller size is always H.264.
  const transcode = job.height ? pr.vcodec !== 'h264' || /10le|12le|422|444/.test(pr.pixfmt || '') || pr.height > job.height
    : !['h264', 'hevc', 'av1'].includes(pr.vcodec);
  return {
    height: job.height, transcode, videoTag: !transcode && pr.vcodec === 'hevc' ? 'hvc1' : '',
    audioTrack, noAudio: noAudio || !tracks.length, copySound: media.soundCopies(tracks.find((a) => a.i === audioTrack)),
    hdr: media.hdrKind(pr), interlaced: !!pr.field,
  };
}

/**
 * A film's own text subtitles beside it, as the library and every other media program look for them (3.4.0): "Trees (2020).en.srt".
 * (An MP4 keeps none of them: a film saved here had lost every one.)
 */
const z = (n, l = 2) => String(n).padStart(l, '0');
const srtTime = (s) => { const t = Math.round(s * 1000); return `${z(Math.floor(t / 3600e3))}:${z(Math.floor(t / 60e3) % 60)}:${z(Math.floor(t / 1000) % 60)},${z(t % 1000, 3)}`; };
const srtText = (x) => x.replace(/<(?!\/?[ibu]>)[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&(?:lrm|rlm);/g, '').replace(/&amp;/g, '&');
async function besides(file, tracks, aside) {
  for (let i = 0; i < 500 && !aside.over; i++) aside.poll(true);
  const base = file.replace(/\.[^.]+$/, ''), used = new Set();
  for (const t of tracks) {
    const x = aside.tracks.get(t.i);
    if (!x || !x.list || !x.list.length) continue;
    const kind = t.forced || /\b(?:forced|foreign|signs?|songs?)\b/i.test(t.title) ? '.forced' : /\b(?:sdh|cc|hearing)\b/i.test(t.title) ? '.sdh' : '';
    const lang = code(t.lang) || 'und';
    let name = lang + kind;
    for (let n = 2; used.has(name); n++) name = `${lang}${kind}.${n}`;
    used.add(name);
    const text = x.list.slice().sort((a, b) => a[0] - b[0]).map((c, i) => `${i + 1}\n${srtTime(c[0])} --> ${srtTime(c[1])}\n${srtText(c[2])}\n`).join('\n');
    await fs.promises.writeFile(`${base}.${name}.srt`, text, { flag: 'wx' }).catch(() => {}); // (never over one that's there)
  }
}

class ServerDownloads {
  constructor(deps) {
    this.deps = deps;
    this.store = new JsonFile(path.join(deps.D, 'server-downloads.json'), { access: 'admin', roots: {}, jobs: [] }, { sure: true });
    this.data = this.store.data;
    this.active = null;
    this.unseen = new Map(); // folder → since when files saved in it wait to be looked at
  }

  enabled() { return Object.keys(this.data.roots).length > 0; }
  allowed(profile) {
    if (!profile || profile.guest) return false;
    return !!profile.admin || (this.deps.settings().allowDownloads !== false &&
      (this.data.access === 'everyone' || (this.data.access === 'priority' && !!profile.priority)));
  }
  folders() { return this.deps.lists.all().filter((l) => l.type === 'folder'); }
  async target(id) {
    const expected = this.data.roots[id];
    if (!Array.isArray(expected)) throw unavailable();
    const dir = await folder(this.folders().find((l) => l.id === id));
    const id2 = await markIn(dir);
    if (expected !== this.data.roots[id] || dir !== expected[0] || !id2 || id2 !== expected[1]) throw unavailable();
    return dir;
  }
  async configure(body) {
    const { destinations, access } = body;
    if (!Array.isArray(destinations) || !['admin', 'priority', 'everyone'].includes(access)) throw unavailable();
    const lists = this.folders();
    if (destinations.length > lists.length) throw unavailable();
    const roots = {};
    for (const id of new Set(destinations)) {
      const list = lists.find((l) => l.id === id);
      roots[id] = await mark(await folder(list));
    }
    Object.assign(this.data, { access, roots });
    this.store.save();
    if (this.active && !this.permitted(this.active.job)) this.active.ac.abort();
    this.deps.changed();
    this.wake();
  }
  async adminView() {
    const folders = await Promise.all(this.folders().map(async (l) => ({
      id: l.id, name: l.name, writable: await folder(l).then(() => true, () => false),
    })));
    return { folders, access: this.data.access, destinations: Object.keys(this.data.roots) };
  }
  async view(prof) {
    if (prof.guest) throw denied();
    const destinations = [];
    if (this.allowed(prof)) {
      for (const l of this.folders()) {
        if (await this.target(l.id).catch(() => null)) destinations.push({ id: l.id, name: l.name });
      }
    }
    const jobs = this.data.jobs.filter((j) => prof.admin || j.pid === prof.id).map((j) => {
      const { pid, sk, interrupted, source, noSubs, after, tries, ...publicJob } = j;
      if (this.active && this.active.job === j && this.active.out) publicJob.bytes = this.active.out.bytesWritten;
      // (How far it is, and how long the rest takes at that rate. 3.4.0)
      const run = this.active && this.active.job === j && this.active;
      if (run && run.secs > 0 && run.dur > 0) { const part = Math.min(0.999, run.secs / run.dur); publicJob.part = part; if (Date.now() - run.at > 10000) publicJob.left = Math.round((Date.now() - run.at) / 1000 * (1 - part) / part); }
      if (j.state === 'waiting' && tries && after > Date.now()) publicJob.again = after;
      return publicJob;
    });
    return { destinations, jobs, admin: !!prof.admin };
  }

  permitted(job) {
    const owner = this.deps.accounts.realProfile(job.pid);
    return this.allowed(owner) && Array.isArray(this.data.roots[job.destination]) ? owner : null;
  }
  async add(prof, body) {
    if (!this.allowed(prof)) throw denied();
    const { keys, destination, height = 720, audio, audioLang = '', sources: refs = {} } = body;
    if (!Array.isArray(keys) || !keys.length || keys.length > 500 || ![0, 480, 720, 1080].includes(height) ||
        typeof destination !== 'string' || typeof audioLang !== 'string' || !/^([a-z]{2,3})?$/.test(audioLang) ||
        !refs || typeof refs !== 'object' || (audio !== undefined && (keys.length !== 1 || !Number.isInteger(audio) || audio < 0 || audio > 64))) throw invalid();
    await this.target(destination);
    const jobs = [], pendingKeys = new Set(this.data.jobs.filter((j) => j.destination === destination && pending(j)).map((j) => j.k));
    for (const k of new Set(keys)) {
      if (typeof k !== 'string') throw invalid();
      // A folder is shared by the household. Never carry a session's temporary parental unlock into it.
      const it = this.deps.item({ profile: prof }, k);
      if (it.t !== 'movie' && it.t !== 'episode') throw invalid();
      if (it.growing) throw new HttpError(409, 'It’s still being recorded.'); // (only the half there is by now)
      if (pendingKeys.has(it.k)) continue;
      const source = Object.prototype.hasOwnProperty.call(refs, k) ? refs[k] : undefined;
      if (source !== undefined && !/^[a-f0-9]{32}$/.test(source)) throw invalid();
      jobs.push({ id: uid(), pid: prof.id, k: it.k, sk: it.sk || '', title: nameOf(it.n), destination,
        height, audioLang, audio, source, state: 'queued', error: '', bytes: 0 });
    }
    if (!jobs.length) throw new HttpError(409, 'Already in the queue.');
    if (this.data.jobs.filter(pending).length + jobs.length > 500) throw new HttpError(409, 'The queue is full.');
    this.data.jobs.push(...jobs);
    this.store.save();
    this.wake();
  }
  change(prof, id, move) {
    const jobs = this.data.jobs;
    const mine = (j) => !prof.guest && (prof.admin || prof.id === j.pid);
    const j = jobs.find((x) => x.id === id && mine(x));
    if (!j) throw new HttpError(404, 'No such download.');
    const i = jobs.indexOf(j);
    if (move === 'cancel') {
      if (!pending(j)) jobs.splice(i, 1);
      else {
        j.state = 'cancelled';
        if (this.active && this.active.job === j) this.active.ac.abort();
      }
    } else if (move === 'retry' && ['failed', 'cancelled'].includes(j.state)) {
      if (!this.permitted(j)) throw denied();
      if (jobs.filter(pending).length >= 500) throw new HttpError(409, 'The queue is full.');
      if (jobs.some((x) => pending(x) && x.k === j.k && x.destination === j.destination)) throw new HttpError(409, 'Already in the queue.');
      jobs.splice(i, 1);
      const { after, tries, ...rest } = j;
      jobs.push({ ...rest, id: uid(), state: 'queued', error: '', bytes: 0 });
    } else if (['up', 'down'].includes(move) && waiting(j)) {
      const step = move === 'up' ? -1 : 1;
      for (let n = i + step; n >= 0 && n < jobs.length; n += step) {
        if (waiting(jobs[n]) && mine(jobs[n])) { [jobs[i], jobs[n]] = [jobs[n], j]; break; }
      }
    } else throw new HttpError(409, 'This download cannot be changed.');
    this.remember();
    this.wake();
  }

  remember() {
    let kept = 0;
    this.data.jobs = this.data.jobs.slice().reverse().filter((j) => pending(j) || ++kept <= 100).reverse();
    this.store.save();
  }
  start() {
    // A restart never assumes a partial conversion completed. Start from the source again.
    for (const j of this.data.jobs) if (j.state === 'running') { j.state = 'queued'; j.interrupted = true; }
    this.wake();
  }
  wake(delay = 0) {
    if (this.active) return;
    clearTimeout(this.timer);
    const left = this.data.jobs.filter(waiting).map((j) => j.after || 0);
    if (left.length) this.timer = setTimeout(() => this.next(), Math.max(delay, Math.min(...left) - Date.now(), 0)).unref();
  }
  async next() {
    if (this.active) return;
    // (One whose provider has no connection free, or that has just failed, doesn't hold up the others: they may be another's. 3.4.0)
    const job = this.data.jobs.find((j) => waiting(j) && !(j.after > Date.now()));
    if (!job) return this.wake();
    const run = this.active = { job, ac: new AbortController() };
    job.state = 'running'; delete job.after;
    this.store.save();
    try {
      await this.save(run);
    } catch (e) {
      if (job.state !== 'cancelled') {
        if (run.full) e = full();
        // (Subtitles in it that couldn't be copied out never cost the film: once more, without them.)
        const again = !!run.aside && !run.busy && !run.full && !job.noSubs && (e.status === 502 || (!e.status && !['EEXIST', 'ENOSPC'].includes(e.code)));
        if (again) job.noSubs = true;
        const later = !again && !run.busy && e.status === 502 && (job.tries || 0) < AGAIN.length;
        if (later) { job.tries = (job.tries || 0) + 1; job.after = Date.now() + AGAIN[job.tries - 1]; }
        if (run.busy) job.after = Date.now() + 20000;
        job.state = again ? 'queued' : run.busy || later ? 'waiting' : 'failed';
        // Never expose a filesystem path, provider URL or ffmpeg diagnostics.
        if (!run.busy && !again && !later) job.error = e.code === 'EEXIST' ? 'A file already exists at the destination.'
          : e.code === 'ENOSPC' ? 'The destination is full.'
          : e.gone ? e.message
          : e.status === 409 ? unavailable().message
          : e.status === 403 ? denied().message
          : e.status === 404 || e.status === 423 ? 'This title is no longer available to the profile.' : failure().message;
      }
    } finally {
      this.active = null;
      this.remember();
      this.look();
      this.wake();
    }
  }

  /** Has the folders read again: once their queue is done, not after each episode (it's a whole new catalogue each time). */
  look() {
    for (const [id, at] of this.unseen) {
      if (this.data.jobs.some((j) => pending(j) && j.destination === id) && Date.now() - at < SCAN_EVERY) continue;
      this.unseen.delete(id);
      // A refresh failure cannot invalidate the completed file. The next folder scan will see it.
      this.deps.lists.refresh(id, { again: true }).catch(() => {});
    }
  }

  async save(run) {
    const { job, ac } = run, signal = ac.signal;
    const { media, held } = this.deps;
    const owner = this.permitted(job);
    if (!owner) throw denied();
    const dir = await this.target(job.destination);
    if (!/^[a-f0-9]{12}$/.test(job.id)) throw invalid();
    const part = path.join(dir, '.download-' + job.id + '.part');
    if (job.interrupted) {
      await fs.promises.unlink(part).catch((e) => { if (e.code !== 'ENOENT') throw e; });
      delete job.interrupted;
    }
    const it = await this.deps.itemAsync({ profile: owner }, job.k, job.sk);
    if (!['movie', 'episode'].includes(it.t)) throw invalid();
    const copies = this.deps.copiesFor(owner, it);
    if (!copies.length) throw denied();
    let alt;
    try { alt = sources.resolve(it, copies, job.source); } catch (e) { throw Object.assign(e, { gone: true }); }
    const src = this.deps.inputOf(it, alt);
    if (!src) throw failure();
    const file = await outputPath(dir, relativeFile(it));
    if (fs.existsSync(file)) throw Object.assign(new Error(), { code: 'EEXIST' });
    if (await space(dir) < ROOM) throw full();
    signal.throwIfAborted();

    // Same connection accounting as the browser's download. Give way to a viewer or recording and try again later.
    const spot = this.deps.dlSpot(it, alt, src);
    if (spot && !held.claim(spot.lid, spot.limit, 'download')) { run.busy = true; throw failure(); }
    const release = spot && held.take({ list: spot.lid, kind: 'download', k: it.k, stop: () => { run.busy = true; ac.abort(); } });
    try {
      const pr = await media.probe(src.input, { headers: src.headers, signal });
      if (!pr) throw failure();
      const opts = mp4Options(media, job, pr);
      signal.throwIfAborted();
      // Checkpoint the running job before creating its partial file, including for very short inputs.
      this.store.flush(true);
      const handle = await fs.promises.open(part, 'wx'); // (readable by the other programs a media folder is for)
      const watch = setInterval(async () => { if (await space(dir) < ROOM_LEFT && !signal.aborted) { run.full = true; ac.abort(); } }, 30000);
      if (watch.unref) watch.unref();
      let side = '';
      try {
        const out = run.out = handle.createWriteStream({ signal });
        // media.mp4 writes the same stream to an HTTP response or to our private temporary file.
        out.writeHead = () => {};
        const complete = finished(out), text = (pr.subs || []).filter((s) => s.text);
        if (text.length && media.tmpDir && !job.noSubs) {
          side = path.join(media.tmpDir, uid());
          await fs.promises.mkdir(side, { recursive: true });
          run.aside = new SideSubs(side, text);
          if (!run.aside.tracks.size) run.aside = null;
        }
        run.at = Date.now(); run.dur = pr.duration || 0;
        try { media.mp4(src.input, { ...opts, headers: src.headers, aside: run.aside || null, progress: (s) => { run.secs = s; } }, null, out); }
        catch (e) { out.destroy(e); }
        await complete;
        if (!out.bytesWritten) throw failure();
        // ffmpeg may exit successfully after an upstream disconnect. Do not publish a visibly cut-short film.
        const check = await media.probe(part, { signal });
        if (!check || !check.vcodec || (!opts.noAudio && !check.acodec) ||
            (pr.duration > 0 && check.duration < pr.duration - Math.max(2, pr.duration * 0.01))) throw failure();
        if (dir !== await this.target(job.destination) || file !== await outputPath(dir, relativeFile(it))) throw unavailable();
        if (!this.permitted(job)) throw denied();
        signal.throwIfAborted();
        await handle.close().catch(() => {}); // (Windows doesn't move a file that's open)
        await publish(part, file, this.deps.link);
        if (run.aside) await besides(file, text, run.aside).catch(() => {});
        job.bytes = out.bytesWritten;
        job.state = 'done'; delete job.tries;
        if (!this.unseen.has(job.destination)) this.unseen.set(job.destination, Date.now());
      } finally {
        clearInterval(watch);
        if (side) fs.rm(side, { recursive: true, force: true }, () => {});
        await handle.close().catch(() => {});
        await fs.promises.unlink(part).catch(() => {});
      }
    } finally { if (release) release(); }
  }
}

function install(deps) {
  const { route, requireProfile, requireAdmin, readObj } = deps;
  const queue = new ServerDownloads(deps);
  route('GET', '/api/admin/server-downloads', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    return queue.adminView();
  });
  route('PUT', '/api/admin/server-downloads', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    await queue.configure(await readObj(req));
    return queue.adminView();
  });
  route('GET', '/api/server-downloads', (req, res, p, q, ctx) => queue.view(requireProfile(ctx)));
  route('POST', '/api/server-downloads', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    await queue.add(prof, await readObj(req));
    return queue.view(prof);
  });
  route('PUT', '/api/server-downloads/:id', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    queue.change(prof, p.id, (await readObj(req)).move);
    return queue.view(prof);
  });
  route('DELETE', '/api/server-downloads/:id', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    queue.change(prof, p.id, 'cancel');
    return queue.view(prof);
  });
  return queue;
}
module.exports = { ServerDownloads, install, nameOf };
