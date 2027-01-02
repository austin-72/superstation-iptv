'use strict';
/**
 * Putting a backup's files in place (server.js restoreFiles). They are written in <data>/restoring first; once all of
 * them are there, an empty file RESTORED is added, and only then does each take the place of the one it replaces. So
 * the data is the old one or the new one, never some of each: a server killed before that mark goes on with what it
 * had, one killed after it finishes the job at the next start (which calls this before anything is read).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const RESTORING = 'restoring', RESTORED = '.whole';
const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };

/**
 * Moves what is in <data>/restoring into the data folder. True when there was a whole restore and all of it is in
 * place. again: what can't be moved now is left there for the next start (which doesn't keep it any longer).
 */
function putRestored(dataDir, { again = false } = {}) {
  const side = path.join(dataDir, RESTORING);
  if (!fs.existsSync(side)) return false;
  let ok = fs.existsSync(path.join(side, RESTORED)); // (no mark: it never got that far — the old data stands)
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(side, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name), from = path.join(side, r), to = path.join(dataDir, r);
      if (r === RESTORED) continue;
      if (e.isDirectory()) { fs.mkdirSync(to, { recursive: true }); walk(r); continue; }
      for (let i = 0; ; i++) {
        // (Windows / Docker Desktop folders sometimes refuse a rename for a moment: again, then written in place.)
        try { try { fs.renameSync(from, to); } catch { fs.copyFileSync(from, to); fs.unlinkSync(from); } break; } catch (err) {
          if (i < 3) { sleep(60 * (i + 1)); continue; }
          console.warn(`Restoring ${r}: ${err.message}`);
          ok = false;
          break;
        }
      }
    }
  };
  const whole = ok;
  try { if (whole) walk(''); } catch (e) { console.warn(`Restoring: ${e.message}`); ok = false; }
  if (whole && !ok && again) return false;
  try { fs.rmSync(side, { recursive: true, force: true }); } catch {}
  return ok;
}

/**
 * A file of the data folder as the newest backup that has it whole keeps it: { text, at: of when that backup is }, or null. For one
 * found damaged along with its spare (lib/store.js) — a power cut, a disk that's failing: last night's accounts, lists or history
 * instead of none at all. (3.4.0) Only that one file is taken out of each, without making the others into anything.
 */
let unpacked = null; // (the backup looked in last, unpacked: several files are often damaged together)
function fromBackups(dataDir, file) {
  const dir = path.join(dataDir, 'backups'), key = Buffer.from(JSON.stringify(path.relative(dataDir, file).split(path.sep).join('/')) + ':"');
  let names;
  try { names = fs.readdirSync(dir).filter((f) => /^backup-[\w-]+\.json\.gz$/.test(f)).map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at); } catch { return null; }
  for (const { f, at } of names.slice(0, 10)) {
    try {
      if (!unpacked || unpacked.f !== f) { unpacked = { f, buf: zlib.gunzipSync(fs.readFileSync(path.join(dir, f))) }; setTimeout(() => { unpacked = null; }, 10e3).unref(); }
      const buf = unpacked.buf, i = buf.indexOf(key), end = i < 0 ? -1 : buf.indexOf(0x22, i + key.length);
      if (end < 0) continue;
      const text = Buffer.from(buf.toString('latin1', i + key.length, end), 'base64').toString('utf8');
      JSON.parse(text); // (damaged by then already: the one before)
      return { text, at };
    } catch {}
  }
  return null;
}

module.exports = { putRestored, RESTORING, RESTORED, fromBackups };
