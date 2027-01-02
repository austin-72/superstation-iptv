'use strict';
/**
 * Each night's backup in a second folder as well (3.4.0; Admin → Backups & updates; off until a folder is chosen). data/backups is on
 * the disk it's a backup of: one that breaks took both. In the folder chosen, this server has one of its own ("superstation-backups"),
 * with a note in it that says what it is and whose: two servers can be given the same folder, and a disk that isn't connected — its
 * mount point is an empty folder on this one — is never written to.
 *
 * That folder can be a network one, which can stop answering for good. So nothing here waits for it on the server's own thread, and only
 * one thing at a time is asked of it: each that never comes back would keep one of the few threads all files are read with.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const OWN = 'superstation-backups', NOTE = 'about this folder.txt';
const NIGHT = /^backup-\d{4}-\d\d-\d\d\.json\.gz$/;
const SILENT = 'That folder doesn’t answer.';
const fsp = fs.promises;
const nights = async (dir) => (await fsp.readdir(dir)).filter((f) => NIGHT.test(f)).sort();

/** What went wrong, for a person. */
function said(e) {
  if (e.code === 'ENOSPC' || e.code === 'EDQUOT') return 'There isn’t enough room in that folder.';
  if (['EACCES', 'EPERM', 'EROFS'].includes(e.code)) return 'The server can’t write in that folder.';
  if (['ENOENT', 'ENOTDIR', 'ENODEV', 'ESTALE', 'EHOSTDOWN', 'EIO'].includes(e.code)) return 'That folder isn’t there any more, or its disk isn’t connected.';
  return e.message;
}

class BackupCopy {
  /** from: the folder of backups · conf(): { dir, id } as kept in the settings · keep(): how many nights · docker: in a container · root: the app's program folder. */
  constructor({ dataDir, from, conf, keep, docker = false, root = '', log = () => {} }) {
    Object.assign(this, { dataDir, from, conf, keep, docker, root, log });
    this.failed = null; // { at, since, error }
    this.done = ''; this.of = ''; // the night that's in there, as far as is known; and in which folder that is
    this.at = 0; this.n = 0; this.same = false;
    this.looked = false; // since the server started: until then it isn't known what's there
    this.busy = false; this.moved = 0; this.asking = null;
  }

  /** The folder chosen, looked at and tried: what the settings keep of it. Throws what's wrong with it, in words. */
  async choose(dir, was = {}) {
    const id = (was && was.id) || crypto.randomBytes(6).toString('hex');
    if (!dir) { this._forget(); return { dir: '', id }; }
    if (!path.isAbsolute(dir)) throw new Error('That folder isn’t there.');
    if (this.asking) throw new Error(SILENT);
    let timer;
    this.asking = this._try(path.resolve(dir), id).finally(() => { this.asking = null; });
    this.asking.catch(() => {});
    try {
      const own = await Promise.race([this.asking, new Promise((r, no) => { timer = setTimeout(no, 15e3, new Error(SILENT)); })]);
      if (!was || was.dir !== own) this._forget();
      return { dir: own, id };
    } finally { clearTimeout(timer); }
  }
  async _try(dir, id) {
    // (Where it really is: by a link, or with a data folder that is one, each backup would have had the copies of those before it inside.)
    const real = (d) => fsp.realpath(d).catch(() => d), is = await real(dir);
    const within = (top, d) => { const r = path.relative(top, d); return r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
    if (within(this.dataDir, dir) || within(await real(this.dataDir), is)) throw new Error('That’s in the app’s own data folder: what happens to it happens to the copies too. Choose a folder somewhere else.');
    // (What lies in the app's "public" is given to whoever is signed in, children too: the sign-ins to the providers are in a backup.)
    if (this.root && (within(this.root, dir) || within(await real(this.root), is))) throw new Error('That’s in the app’s own folder: an update writes there, and some of it is shown to everybody. Choose a folder somewhere else.');
    const st = await fsp.stat(dir).catch(() => null);
    if (!st || !st.isDirectory()) throw new Error('That folder isn’t there.');
    if (this.docker && st.dev === (await fsp.stat('/')).dev) throw new Error('That folder is inside the app’s container: it’s gone with the next update. Connect a folder of the computer to the container first (“volumes” in docker-compose.yml), then choose that one.');
    try {
      if (path.basename(dir).startsWith(OWN) && await this._whose(dir) === id) return await this._mark(dir, id);
      for (let i = 1; i < 20; i++) {
        const own = path.join(dir, i > 1 ? `${OWN}-${i}` : OWN);
        await fsp.mkdir(own, { recursive: true });
        const whose = await this._whose(own);
        if (whose === id || (!whose && !(await nights(own)).length)) return await this._mark(own, id);
      }
    } catch (e) { throw new Error(said(e)); }
    throw new Error('The server can’t write in that folder.');
  }
  async _whose(dir) { try { return (/^Server: (\w+)/m.exec(await fsp.readFile(path.join(dir, NOTE), 'utf8')) || [])[1] || ''; } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } }
  async _mark(dir, id) {
    await fsp.writeFile(path.join(dir, NOTE), `Superstation keeps a copy of each night's backup here (Admin > Backups & updates).\nThe oldest ones are deleted by themselves. Keep them private: the sign-ins to your providers are in them.\nTo put one back: Admin > Backups & updates > Put one back from a file.\n\nServer: ${id}\n`);
    return dir;
  }
  _forget() { this.failed = null; this.done = ''; this.at = 0; this.n = 0; this.same = false; }

  /** Brings that folder up to date: the newest night's there, and no more nights than are kept here. Never throws. */
  async run({ now = false } = {}) {
    const { dir, id } = this.conf() || {};
    if (!dir || this.busy || this.asking) return;
    if (this.failed && !now && Date.now() - this.failed.at < 55 * 60e3) return; // (a computer that's asleep: asked again in an hour)
    this.busy = true;
    this.moved = Date.now();
    try {
      await this._copy(dir, id);
      this.failed = null;
    } catch (e) {
      const c = this.conf() || {};
      if (c.dir === dir) this.failed = { at: Date.now(), since: this.failed ? this.failed.since : Date.now(), error: said(e) };
      this.log(`The copy of the backup in ${dir} couldn’t be made: ${e.message}`);
    } finally { this.busy = false; this.looked = true; }
    // (Another folder was chosen while that one was being written to: what's known is the old one's, and the new one is still empty.)
    if ((this.conf() || {}).dir !== dir) { this._forget(); return this.run({ now: true }); }
  }
  async _copy(dir, id) {
    const step = async (p) => { const r = await p; this.moved = Date.now(); return r; };
    if (this.of !== dir) { this._forget(); this.of = dir; } // (of: the folder what's known is about)
    const last = (await nights(this.from).catch(() => [])).pop();
    if (last && last === this.done) return;
    if (await step(this._whose(dir)) !== id) throw Object.assign(new Error('not the folder that was chosen'), { code: 'ENOENT' });
    this.same = (await step(fsp.stat(dir))).dev === (await fsp.stat(this.dataDir)).dev;
    for (const f of await step(fsp.readdir(dir))) if (f.endsWith('.tmp') && NIGHT.test(f.slice(0, -4))) await step(fsp.unlink(path.join(dir, f)).catch(() => {}));
    let there = await step(nights(dir));
    const keep = this.keep(), to = last && path.join(dir, last);
    if (last) {
      const own = await fsp.stat(path.join(this.from, last)), has = there.includes(last) ? (await step(fsp.stat(to))).size : -1;
      if (has !== own.size) {
        const s = await step(fsp.statfs(dir).catch(() => null)), short = s && s.blocks ? own.size + 20e6 - s.bavail * s.bsize : 0;
        if (short > 0) {
          // (The oldest goes first, when it's due to go once this one is there, and that's enough.)
          const old = keep > 1 && there.length >= keep && there[0] !== last ? path.join(dir, there[0]) : '';
          if (!old || (await step(fsp.stat(old))).size < short) throw Object.assign(new Error('no room'), { code: 'ENOSPC' });
          await step(fsp.unlink(old));
        }
        const tmp = to + '.tmp', src = fs.createReadStream(path.join(this.from, last), { highWaterMark: 1 << 20 });
        src.on('data', () => { this.moved = Date.now(); });
        try {
          await pipeline(src, fs.createWriteStream(tmp, { flush: true }));
          if ((await fsp.stat(tmp)).size !== own.size) throw new Error('The copy isn’t whole.');
          await fsp.utimes(tmp, own.atime, own.mtime).catch(() => {});
          await step(fsp.rename(tmp, to));
        } catch (e) { await fsp.unlink(tmp).catch(() => {}); throw e; }
        this.log(`The backup ${last} is copied to ${dir}.`);
        there = await step(nights(dir));
      }
      if (keep > 0) { for (const f of there.slice(0, -keep)) await step(fsp.unlink(path.join(dir, f)).catch(() => {})); there = there.slice(-keep); }
      this.at = own.mtimeMs;
      this.done = last;
    } else if (there.length) this.at = (await step(fsp.stat(path.join(dir, there[there.length - 1])))).mtimeMs;
    this.n = there.length;
  }

  /** For Admin: null when it's off. */
  state() {
    const { dir } = this.conf() || {};
    if (!dir) return null;
    const stuck = this.busy && Date.now() - this.moved > 5 * 60e3;
    return { dir, at: this.at, n: this.n, same: this.same, busy: (this.busy || !this.looked) && !stuck, failed: stuck ? { at: this.moved, since: this.failed ? this.failed.since : this.moved, error: SILENT } : this.failed };
  }
}

module.exports = { BackupCopy };
