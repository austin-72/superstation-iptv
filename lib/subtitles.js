'use strict';
/**
 * Subtitles found online for films and episodes that have none in the viewer's language.
 * Sources, best first: SubDL (free API key) and Addic7ed via Gestdown (no key), then OpenSubtitles.com as
 * a backup — its free plan allows only 5 downloads a day, so it's used when the others have nothing (and automatic
 * fetching leaves the last couple for choosing by hand). Files are converted to WebVTT and kept on disk (oldest
 * dropped past a size limit), so each subtitle is only ever downloaded once for the whole household.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { HttpError, log } = require('./util');

const BASE = process.env.OPENSUBTITLES_BASE || 'https://api.opensubtitles.com/api/v1';
const UA = 'SuperstationIPTV v2.5';
const MAX_FILES = 3000, MAX_BYTES = 300 * 1024 * 1024; // ~60 KB each: thousands of titles' worth

// Windows-1252's letters for the bytes from 128 up, and back.
let westByte = null;
function west() {
  if (!westByte) { westByte = new Map(); const d = new TextDecoder('windows-1252'); for (let b = 128; b < 256; b++) westByte.set(d.decode(Uint8Array.of(b)).charCodeAt(0), b); }
  return westByte;
}
const DOUBLED = /[\u00c2-\u00f4][\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]|\u00c3 /;
/**
 * A line that was turned into UTF-8 twice, by whoever made the file ("C\u00c3\u00a9tait l\u00e2\u20ac\u2122\u00c3\u00a9t\u00c3\u00a9" for "C'était l'été"), put right; every other
 * one as it is: only one whose letters, all of them, are the bytes of such text. (3.4.0: in files found online and in
 * films' own tracks alike, for every language.)
 */
function undoubled(s) {
  if (!DOUBLED.test(s)) return s;
  const back = (t) => {
    const out = Buffer.alloc(t.length);
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i), b = c < 128 ? c : west().get(c); if (b === undefined) return ''; out[i] = b; }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(out); } catch { return ''; }
  };
  return back(s) || back(s.replace(/\u00c3 /g, '\u00c3\u00a0')) || s; // (an "à", whose second half some programs make a plain space)
}

// The tags WebVTT knows (and the times of a karaoke line); the ones files carry besides, from web pages and SubStation.
const VTT_TAG = /^<(\/?)(i|b|u|c|v|lang|ruby|rt)((?:[.\s][^<>]*)?)>$/i;
const OTHER_TAG = /^<\/?(?:font|span|p|div|br|strong|em|s|strike|center|small|big|a|h\d)(?:[\s/][^<>]*)?>$/i;
const CHARS = { quot: '"', apos: '\'', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', eacute: 'é', egrave: 'è' };
/**
 * The words of one cue as WebVTT wants them. (3.0.10: a "<" that is no tag — "I <3 you", "if a < b" — made the browser
 * take the rest of the line for one, and everything after it wasn't shown; "&quot;" and "&#39;" were shown as they are.)
 */
function cueWords(text) {
  return undoubled(String(text))
    .replace(/<[^<>]*>|</g, (t) => {
      if (t === '<') return '&lt;';
      const m = VTT_TAG.exec(t);
      if (m) return `<${m[1]}${m[2].toLowerCase()}${m[3]}>`;
      if (/^<\d\d:[\d:.]+>$/.test(t)) return t;
      if (/^<br/i.test(t)) return '\n';
      return OTHER_TAG.test(t) ? '' : '&lt;' + t.slice(1);
    })
    .replace(/&(?:#(\d{2,6})|#x([\da-f]{2,5})|([a-z]{4,6}));/gi, (t, d, x, n) => {
      if (n) return CHARS[n.toLowerCase()] || t;
      const c = d ? parseInt(d, 10) : parseInt(x, 16);
      return c === 60 ? '&lt;' : c === 38 ? '&amp;' : c >= 32 && c < 0x110000 ? String.fromCodePoint(c) : '';
    })
    .replace(/\n{2,}/g, '\n');
}
// SubStation's marks inside an SRT line: "{\an8}" puts it at the top (over a sign, or burnt-in words at the bottom).
// (Each pair of brackets looked into by itself: in one expression, 60 KB of "\an8" after a "{" that never closes took 8 s.)
const atTop = (raw) => raw.includes('{') && (raw.match(/\{[^{}]*\}/g) || []).some((x) => /\\(?:an[789]|a[567])(?!\d)|^\{an[789]\}$/.test(x));
// A drawing (a sign's background, in SubStation files) as the numbers it is made of: "m 0 0 l 100 0 100 100".
const DRAWING = /^\s*m\s+-?[\d.]+\s+-?[\d.]+(?:\s+(?:[mnlbspc]|-?[\d.]+))+\s*$/;
/** A WebVTT text's cues put right (cueWords), its times and everything else left as they are. For files kept from before 3.0.10. */
function tidyVtt(vtt) {
  return String(vtt).split(/\n{2,}/).map((b) => {
    const l = b.split('\n'), i = l.findIndex((x) => /-->/.test(x));
    return i < 0 || i > 1 || !(/[<&]/.test(b) || DOUBLED.test(b)) ? b : [...l.slice(0, i + 1), cueWords(l.slice(i + 1).join('\n'))].join('\n');
  }).join('\n\n');
}

/** SRT (or already-VTT) text → WebVTT. Handles BOMs, CRLF, "," millisecond separators and stray numbering. */
function srtToVtt(text) {
  // (Lines of nothing but spaces count as the blank line between cues: otherwise the next cue's number and times
  // were shown as words of the one before.)
  let s = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/^[ \t]+$/gm, '').trim();
  if (/^WEBVTT/.test(s)) return s + '\n';
  // (3.4.0: times with spaces in them and a broken arrow — "00: 00: 01,000 -> 00: 00: 03,500", what translating programs
  // make of them — or written with one digit, or a colon before the thousandths: no line of such a file was shown.)
  s = s.replace(/^[ \t]*(\d{1,2})[ \t]*:[ \t]*(\d{1,2})[ \t]*:[ \t]*(\d{1,2})[ \t]*[,.:][ \t]*(\d{1,3})[ \t]*[-\u2013\u2014]{1,3}[ \t]*>[ \t]*(\d{1,2})[ \t]*:[ \t]*(\d{1,2})[ \t]*:[ \t]*(\d{1,2})[ \t]*[,.:][ \t]*(\d{1,3})(?!\d)/gm,
    (m, ...x) => `${[0, 4].map((i) => `${x[i].padStart(2, '0')}:${x[i + 1].padStart(2, '0')}:${x[i + 2].padStart(2, '0')},${x[i + 3]}`).join(' --> ')}`);
  // Some files use '.' or ',' with fewer digits; normalise every timing line.
  // (Times without hours — "00:01,000 --> 00:02,000" — kept their commas, which WebVTT doesn't read: hours added.)
  s = s.replace(/(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})/g,
    (m, h1 = '0', m1, s1, f1, h2 = '0', m2, s2, f2) => `${h1.padStart(2, '0')}:${m1}:${s1}.${f1.padEnd(3, '0')} --> ${h2.padStart(2, '0')}:${m2}:${s2}.${f2.padEnd(3, '0')}`);
  // Some files leave out the blank line between cues: start a new cue at each timing line (and at the number line
  // just before it) that follows text, else the next cue's number was shown as a line of the one before. A line of
  // just a number is only taken for a cue number when a timing line comes straight after it, so text like "42" stays.
  const all = s.split('\n'), joined = [];
  const timing = (l) => /^\d{2}:\d{2}:\d{2}\.\d{3}\s*-->/.test(l || '');
  for (let i = 0; i < all.length; i++) {
    const prev = joined.length ? joined[joined.length - 1] : '';
    if (prev && /^\d+$/.test(all[i].trim()) && timing(all[i + 1])) joined.push('');
    else if (prev && timing(all[i]) && !(/^\d+$/.test(prev.trim()) && (joined.length < 2 || joined[joined.length - 2] === ''))) joined.push('');
    joined.push(all[i]);
  }
  const blocks = joined.join('\n').split(/\n{2,}/).map((b) => b.split('\n'));
  // (3.0.10: words after a blank line in the middle of a cue — two "\N" in a row in a SubStation track — belong to it:
  // they weren't shown.)
  const cues = [];
  for (const lines of blocks) {
    let i = 0;
    if (/^\d+$/.test((lines[0] || '').trim()) && /-->/.test(lines[1] || '')) i = 1; // the cue number
    if (/-->/.test(lines[i] || '')) cues.push({ time: lines[i].trim(), text: lines.slice(i + 1) });
    else if (cues.length && lines.some((l) => l.trim() && !/^\s*\d+\s*$/.test(l))) cues[cues.length - 1].text.push(...lines);
  }
  const out = ['WEBVTT', ''];
  let last = '';
  for (const c of cues) {
    const raw = c.text.join('\n');
    // Strip SubStation-style tags ({\an8}) that browsers show literally; keep <i>, <b>, <u>.
    const words = cueWords(raw.replace(/\{\\[^{}]*\}|\{an\d\}/g, ''));
    // (Drawings, and the same line several times over for its outline and shadow: SubStation tracks have both.)
    if (DRAWING.test(words.replace(/<[^>]*>/g, ''))) continue;
    const time = atTop(raw) && !/\sline:/.test(c.time) ? c.time + ' line:0' : c.time;
    if (last === time + words && words) continue;
    last = time + words;
    out.push(time, words, '');
  }
  return out.join('\n');
}

// How files that aren't UTF-8 were written, by their language. (3.0.9: all were read as Western European, so a Russian
// file from before UTF-8 came out as "Ïðèâåò", a Polish one as "Ÿród³o", for everyone who picked it.)
const OLD_CODING = {};
for (const [c, ls] of [['windows-1251', 'ru uk be bg mk sr'], ['windows-1250', 'pl cs sk hu sl hr bs ro sq'], ['windows-1253', 'el'], ['windows-1254', 'tr az'], ['windows-1255', 'he'], ['windows-1256', 'ar fa ur'],
  ['windows-1257', 'lt lv et'], ['windows-874', 'th'], ['windows-1258', 'vi'], ['gb18030', 'zh'], ['shift_jis', 'ja'], ['euc-kr', 'ko']]) for (const l of ls.split(' ')) OLD_CODING[l] = c;
const OTHER_LETTERS = /^windows-(?:1251|1253|1255|1256|874)$/;
function oldText(buf, lang) {
  let coding = OLD_CODING[String(lang || '').slice(0, 2).toLowerCase()];
  // (Letters of their own: whole words are then past ASCII. Only one here and there: Serbian in Latin letters, or an
  // English file listed under the wrong language.)
  if (coding && OTHER_LETTERS.test(coding)) {
    let high = 0, words = 0, run = 0;
    for (let i = 0; i <= buf.length; i++) { if (buf[i] >= 0x80) { high++; run++; } else { if (run > 2) words += run; run = 0; } }
    if (words * 2 < high) coding = /^sr/i.test(lang) ? 'windows-1250' : '';
  }
  // (Chinese: the mainland's coding or Taiwan's — the one in which the commonest words turn up.)
  const read = (c) => { try { return new TextDecoder(c).decode(buf); } catch { return ''; } };
  if (coding === 'gb18030') { const a = read('gb18030'), b = read('big5'), n = (s) => (s.match(/[的是不我一有了在你他]/g) || []).length; return n(b) > n(a) ? b : a; }
  return (coding && read(coding)) || read('windows-1252') || buf.toString('latin1');
}

/**
 * Text that was read as Western European (Windows-1252) though its language is written otherwise, as every such file
 * was before 3.0.9, put right: back to the bytes it came from (every byte has a letter of its own there), read again.
 * null: it wasn't — a letter in it is none of Windows-1252's, or hardly anything comes out differently.
 */
function mendText(text, lang) {
  if (!OLD_CODING[String(lang || '').slice(0, 2).toLowerCase()]) return null;
  west();
  const out = Buffer.alloc(text.length);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i), b = c < 128 ? c : westByte.get(c); if (b === undefined) return null; out[i] = b; }
  const now = oldText(out, lang);
  let n = 0;
  for (const ch of now) { const c = ch.codePointAt(0); if (c > 127 && !westByte.has(c) && c !== 0xfffd && ++n >= 5) return now; }
  return null;
}

/** Decodes a downloaded file whatever its encoding: UTF-8 if valid, else the usual for old files in its language (lang), or Windows-1252. */
function decodeText(buf, lang) {
  // (UTF-16 ones — common from Windows tools — start with a byte-order mark; read as Windows-1252 they came out as
  // letters between NULs, with no timings to be found.)
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  // (3.4.0: without that mark too: every other byte is 0.)
  if (buf.length >= 8 && !buf[1] && !buf[3] && !buf[5] && buf[0] && buf[2] && buf[4]) return new TextDecoder('utf-16le').decode(buf);
  if (buf.length >= 8 && !buf[0] && !buf[2] && !buf[4] && buf[1] && buf[3] && buf[5]) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch {}
  // (3.4.0: UTF-8 with a bad byte in it somewhere — a line added by another program, a file cut short — is still UTF-8:
  // for the one letter every other one was wrong, "Ã©" for "é", all through the film.)
  const loose = new TextDecoder('utf-8').decode(buf), bad = (loose.match(/\ufffd/g) || []).length, good = (loose.match(/[\u0080-\ufffc]/g) || []).length;
  if (good > bad * 4) return loose.replace(/\ufffd+/g, '');
  return oldText(buf, lang);
}

class OpenSubtitles {
  /** getConf() → { apiKey, username, password }; fetch: the app's fetch (honours outgoing proxies). */
  constructor({ dataDir, getConf, fetch, base = BASE }) {
    this.dir = path.join(dataDir, 'subtitles');
    fs.mkdirSync(this.dir, { recursive: true });
    this.getConf = getConf;
    this.fetch = fetch;
    this.base = base;
    this.searches = new Map(); // query → { at, list }
    this.downloading = new Map(); // file id → the download under way
    this.token = null; // { value, at, base }
    this.quota = null; // { remaining, resetAt } from the last download
  }

  enabled() { const c = this.getConf() || {}; return !!c.apiKey; }

  async _req(p, { method = 'GET', body, auth = false, base } = {}) {
    const c = this.getConf() || {};
    if (!c.apiKey) throw new HttpError(400, 'Subtitles aren’t set up — the admin adds an OpenSubtitles API key in Admin → Integrations.');
    const headers = { 'Api-Key': c.apiKey, 'User-Agent': UA, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (auth && this.token) headers.Authorization = `Bearer ${this.token.value}`;
    let r;
    try {
      r = await this.fetch((base || this.base) + p, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    } catch (e) { throw new HttpError(502, `OpenSubtitles didn’t answer (${(e.cause && e.cause.message) || e.message}).`); }
    let j = null;
    const t = await r.text();
    try { j = t ? JSON.parse(t) : null; } catch {}
    if (r.status === 401 || r.status === 403) throw Object.assign(new HttpError(502, 'OpenSubtitles turned down the API key or account. The admin can check it in Admin → Integrations.'), { refused: r.status });
    // (Too many requests in a few seconds, not today's downloads: "used up" was said, for the rest of the evening.)
    if (r.status === 429) throw new HttpError(429, 'OpenSubtitles is busy; try again in a minute.');
    if (r.status === 406) {
      const reset = j && (j.reset_time_utc || j.reset_time);
      const err = new HttpError(429, `Today’s OpenSubtitles downloads are used up${reset ? ` (more ${typeof reset === 'string' && /T/.test(reset) ? 'after ' + new Date(reset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'in ' + reset})` : ''}. Pick one from another source, or try again later.`);
      err.quota = true;
      // (Noted: fetching automatically went on asking, for each film, for a file it couldn't have.)
      const at = j && Date.parse(j.reset_time_utc);
      this.quota = { remaining: 0, resetAt: at ? j.reset_time_utc : null, at: Date.now() };
      throw err;
    }
    if (!r.ok) throw new HttpError(502, `OpenSubtitles said ${r.status}${j && j.message ? ': ' + j.message : ''}.`);
    return j;
  }

  /** What's left today, as last heard; null once the day it was of is over. (Without that, "0 left" at 23:50 kept the
      downloads refused, and their buttons grey, until 23:50 the next day.) */
  left() { const q = this.quota, at = q && q.resetAt && Date.parse(q.resetAt); return at && at < Date.now() ? null : q; }

  /** Signs in to the account (if one is set; a VIP account gets far more downloads a day); kept for 12 hours. */
  async _login() {
    const c = this.getConf() || {};
    if (!c.username || !c.password) return;
    if (this.token && Date.now() - this.token.at < 12 * 3600e3 && this.token.user === c.username) return;
    // (Refused: not tried again with the same name and password — OpenSubtitles shuts out addresses that keep on, and
    // each download did. Admin → Integrations: a change there, or its Test, tries afresh.)
    const as = crypto.createHash('sha256').update(`${c.username}\n${c.password}`).digest('hex');
    if (this.refusedAs === as) return;
    this.token = null;
    let j;
    try { j = await this._req('/login', { method: 'POST', body: { username: c.username, password: c.password } }); } catch (e) { if (e.refused === 401) this.refusedAs = as; throw e; }
    if (j && j.token) {
      // The login may name a different API host for this account (e.g. vip-api).
      const b = j.base_url ? `https://${String(j.base_url).replace(/^https?:\/\//, '').replace(/\/+$/, '')}/api/v1` : null;
      this.token = { value: j.token, at: Date.now(), user: c.username, base: this.base === 'https://api.opensubtitles.com/api/v1' ? b : null };
    }
  }

  /**
   * Finds subtitles. q: { tmdb, imdb, parentTmdb, parentImdb, query, year, season, episode, langs: ['en','fr'], hi }.
   * Returns [{ fileId, lang, name, downloads, hi, rating, fromTrusted, machine }] best first.
   */
  async search(q) {
    const params = new URLSearchParams();
    const langs = (q.langs || []).map((l) => String(l).slice(0, 2).toLowerCase()).filter(Boolean);
    if (langs.length) params.set('languages', [...new Set(langs)].sort().join(','));
    if (q.season) { // an episode: by the show's ids where known
      if (q.parentTmdb) params.set('parent_tmdb_id', String(q.parentTmdb));
      else if (q.parentImdb) params.set('parent_imdb_id', String(q.parentImdb).replace(/^tt/, ''));
      else if (q.query) params.set('query', q.query);
      params.set('season_number', String(q.season));
      if (q.episode) params.set('episode_number', String(q.episode));
    } else if (q.tmdb) params.set('tmdb_id', String(q.tmdb));
    else if (q.imdb) params.set('imdb_id', String(q.imdb).replace(/^tt/, ''));
    else if (q.query) { params.set('query', q.query); if (q.year) params.set('year', String(q.year)); }
    else throw new HttpError(400, 'Not enough to search with.');
    if (q.moviehash) params.set('moviehash', q.moviehash);
    // The API wants its parameters sorted and lower-case (it redirects otherwise).
    const qs = new URLSearchParams([...params.entries()].sort((a, b) => a[0].localeCompare(b[0]))).toString();
    const hit = this.searches.get(qs);
    // (An answer missing a source that failed is kept a minute only, so that source is asked again soon.)
    if (hit && Date.now() - hit.at < ((hit.warnings || []).length ? 60e3 : 6 * 3600e3)) return hit.list;
    let j = await this._req('/subtitles?' + qs);
    // (Nothing under the TMDB number: under the IMDb one, when it is known.)
    const imdb = String((q.season ? q.parentImdb : q.imdb) || '').replace(/^tt/, '');
    if (!((j && j.data) || []).length && /^\d{5,10}$/.test(imdb) && (params.has('parent_tmdb_id') || params.has('tmdb_id'))) {
      const p2 = new URLSearchParams(params);
      p2.delete('parent_tmdb_id'); p2.delete('tmdb_id');
      p2.set(q.season ? 'parent_imdb_id' : 'imdb_id', String(Number(imdb)));
      j = await this._req('/subtitles?' + new URLSearchParams([...p2.entries()].sort((a, b) => a[0].localeCompare(b[0]))).toString());
    }
    const list = [];
    for (const d of (j && j.data) || []) {
      const a = d.attributes || {};
      const f = (a.files || [])[0] || {};
      if (!f.file_id) continue;
      // What OpenSubtitles filed it under: another season or episode than was asked for is another episode's.
      const fd = a.feature_details || {};
      if (q.season && q.episode && ((fd.season_number && +fd.season_number !== +q.season) || (fd.episode_number && +fd.episode_number !== +q.episode))) continue;
      list.push({
        fileId: f.file_id, lang: a.language || '', name: a.release || f.file_name || fd.title || 'Subtitles',
        downloads: a.new_download_count || a.download_count || 0, hi: !!a.hearing_impaired, rating: a.ratings || 0, votes: a.votes || 0, fromTrusted: !!a.from_trusted, machine: !!(a.machine_translated || a.ai_translated),
        raw: { name: String(a.release || ''), file: String(f.file_name || ''), comment: String(a.comments || ''), hi: !!a.hearing_impaired, foreign: !!a.foreign_parts_only, fps: a.fps || 0, machine: !!a.machine_translated, ai: !!a.ai_translated, files: (a.files || []).length },
      });
    }
    // Best first: the viewer's first language, real (not machine) translations, trusted uploaders, most downloaded.
    const order = langs;
    list.sort((a, b) => ((order.indexOf(a.lang.slice(0, 2)) + 99) % 99 - (order.indexOf(b.lang.slice(0, 2)) + 99) % 99) || (a.machine - b.machine) || ((!!q.hi === a.hi ? 0 : 1) - (!!q.hi === b.hi ? 0 : 1)) || (b.fromTrusted - a.fromTrusted) || (b.downloads - a.downloads));
    this.searches.set(qs, { at: Date.now(), list });
    if (this.searches.size > 300) this.searches.delete(this.searches.keys().next().value);
    return list;
  }

  file(fileId) { return path.join(this.dir, `${String(fileId).replace(/\D/g, '')}.vtt`); }
  has(fileId) { try { return fs.statSync(this.file(fileId)).size > 0; } catch { return false; } }

  /** Downloads one subtitle file (once), converts it to WebVTT and returns its path. */
  async download(fileId, lang) {
    const id = String(fileId).replace(/\D/g, '');
    if (!id) throw new HttpError(400, 'Bad subtitle');
    const f = this.file(id);
    if (this.has(id)) { try { const now = new Date(); fs.utimesSync(f, now, now); } catch {} return f; }
    // (Two asks for the same file at once — two devices, or a pick by hand while automatic fetching runs — share one
    // download: each would otherwise use up one of the few the account is allowed a day.)
    let p = this.downloading.get(id);
    if (!p) { p = this._download(id, f, lang).finally(() => this.downloading.delete(id)); this.downloading.set(id, p); }
    return p;
  }

  async _download(id, f, lang) {
    try { await this._login(); } catch (e) { log(`OpenSubtitles sign-in: ${e.message}`); }
    const ask = () => this._req('/download', { method: 'POST', body: { file_id: Number(id), sub_format: 'srt' }, auth: true, base: this.token && this.token.base });
    let j;
    try { j = await ask(); } catch (e) {
      // (A sign-in that ended early — the account signed out elsewhere, its password changed: a new one, once. Every
      // download was refused for up to twelve hours, and the API key blamed.)
      if (!e.refused || !this.token) throw e;
      this.token = null;
      try { await this._login(); } catch (x) { log(`OpenSubtitles sign-in: ${x.message}`); }
      j = await ask();
    }
    if (!j || !j.link) throw new HttpError(502, 'OpenSubtitles didn’t give a download link.');
    if (j.remaining !== undefined) this.quota = { remaining: j.remaining, resetAt: j.reset_time_utc || null, at: Date.now() };
    let r;
    try { r = await this.fetch(j.link, { signal: AbortSignal.timeout(30000) }); } catch (e) { throw new HttpError(502, `Couldn’t download the subtitles (${(e.cause && e.cause.message) || e.message}).`); }
    if (!r.ok) throw new HttpError(502, `Couldn’t download the subtitles (${r.status}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) throw new HttpError(502, 'That subtitle file is too big.');
    const vtt = srtToVtt(decodeText(buf, lang));
    // (An error page or empty file was kept as an empty subtitle for good: every later pick of it showed nothing.)
    if (!/-->/.test(vtt)) throw new HttpError(502, 'That subtitle file was empty or in a format this player can’t show.');
    const tmp = f + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(tmp, vtt);
    fs.renameSync(tmp, f);
    this.pruneSoon();
    return f;
  }

  /**
   * The same behind whatever is going on, at most once an hour. (3.0.9: each file fetched had the size and date of all
   * 3,000 kept ones read in one go: seconds in which nobody was answered, on a Windows folder shared into Docker.)
   */
  async pruneSoon() {
    if (Date.now() - (this.pruned || 0) < 3600e3) return;
    this.pruned = Date.now();
    const files = [];
    try {
      for (const x of await fs.promises.readdir(this.dir)) {
        if (!x.endsWith('.vtt')) continue;
        const p = path.join(this.dir, x);
        try { const st = await fs.promises.stat(p); files.push({ p, size: st.size, at: st.mtimeMs }); } catch {}
      }
    } catch { return; }
    files.sort((a, b) => b.at - a.at);
    let total = 0;
    for (let i = 0; i < files.length; i++) { total += files[i].size; if (i >= MAX_FILES || total > MAX_BYTES) await fs.promises.unlink(files[i].p).catch(() => {}); }
  }
  /** Keeps the cache within its limits: the least recently used files go first. */
  prune(maxFiles = MAX_FILES, maxBytes = MAX_BYTES) {
    let files;
    try { files = fs.readdirSync(this.dir).filter((x) => x.endsWith('.vtt')).map((x) => { const p = path.join(this.dir, x); const st = fs.statSync(p); return { p, size: st.size, at: st.mtimeMs }; }); } catch { return; }
    files.sort((a, b) => b.at - a.at);
    let total = 0;
    files.forEach((x, i) => { total += x.size; if (i >= maxFiles || total > maxBytes) { try { fs.unlinkSync(x.p); } catch {} } });
  }

  async test() { await this._req('/infos/formats'); this.refusedAs = ''; this.token = null; try { await this._login(); } catch (e) { return { ok: true, account: false, error: e.message }; } return { ok: true, account: !!this.token }; }
}

const { SubDL, Gestdown } = require('./subsources');
const { describe, otherTitle, judge, KIND_LABEL } = require('./subnames');
const { cuesOf, fit } = require('./subcheck');
const RANK = { subdl: 0, gestdown: 1, opensubtitles: 3 };
const LABEL = { subdl: 'SubDL', gestdown: 'Addic7ed', opensubtitles: 'OpenSubtitles' };
const RESERVE = 2; // OpenSubtitles downloads kept back from automatic fetching, for choosing by hand

/**
 * All the sources together. getConf() → { subdl: { apiKey }, sources: { gestdown }, opensubtitles: {…} }.
 * Ids: "os:<file id>" (OpenSubtitles), "sd:…" (SubDL), "gd:…" (Gestdown). Each is cached under a
 * token: OpenSubtitles keeps its old "<file id>.vtt" names, the others a short hash of the id.
 */
class Subtitles {
  constructor({ dataDir, getConf, fetch, osBase, log }) {
    this.getConf = getConf;
    this.log = log || (() => {});
    this.said = new Map(); // problem → when it was last written in the server log
    this.trouble = {}; // source → { at, error }: its last search didn't work (for Admin → Integrations)
    this.os = new OpenSubtitles({ dataDir, getConf: () => (getConf() || {}).opensubtitles || {}, fetch, base: osBase });
    this.dir = this.os.dir;
    const src = () => (getConf() || {}).sources || {};
    this.sources = {
      subdl: new SubDL({ fetch, getKey: () => (((getConf() || {}).subdl) || {}).apiKey || '' }),
      gestdown: new Gestdown({ fetch, isOn: () => src().gestdown !== false }),
    };
    this.searches = new Map();
    this.getting = new Map(); // token → the download under way
  }
  get quota() { return this.os.left(); }
  label(source) { return LABEL[source] || source; }
  active() { return Object.keys(this.sources).filter((k) => this.sources[k].enabled()).concat(this.os.enabled() ? ['opensubtitles'] : []); }
  enabled() { return this.active().length > 0; }
  clear() { this.trouble = {}; this.searches.clear(); this.os.searches.clear(); this.os.token = null; this.os.refusedAs = ''; for (const s of Object.values(this.sources)) if (s.shows) s.shows.clear(); }

  token(id) {
    const m = /^os:(\d+)$/.exec(String(id));
    if (m) return m[1];
    // (SubDL's are kept under new names from 2.5: the file picked out of a season's zip used to be the biggest one
    // when its name didn't say the episode, and those wrong ones are still in the cache under the old names.)
    return crypto.createHash('sha1').update(String(id) + (/^sd:/.test(String(id)) ? '#2' : '')).digest('hex').slice(0, 24);
  }
  file(token) { return path.join(this.dir, `${String(token).replace(/[^0-9a-f]/gi, '')}.vtt`); }
  has(token) { try { return fs.statSync(this.file(token)).size > 0; } catch { return false; } }

  /** Searches every source at once (a slow or failing one doesn't hold up the rest). Best first. */
  async search(q) {
    const key = JSON.stringify([q.tmdb, q.parentTmdb, q.imdb, q.parentImdb, q.moviehash, q.query, q.year, q.season, q.episode, q.langs, this.active()]);
    const hit = this.searches.get(key);
    // (An answer missing a source that failed is kept a minute only, so that source is asked again soon.)
    if (hit && Date.now() - hit.at < ((hit.warnings || []).length ? 60e3 : 6 * 3600e3)) return Object.assign(this._mark(hit.list, q), { warnings: hit.warnings || [] });
    const errors = [];
    const tasks = Object.entries(this.sources).filter(([, s]) => s.enabled()).map(([k, s]) => s.search(q).then((l) => { delete this.trouble[k]; return l; }, (e) => { errors.push(`${LABEL[k]}: ${e.message}`); this.trouble[k] = { at: Date.now(), error: e.message }; return []; }));
    if (this.os.enabled()) {
      tasks.push(this.os.search(q).then((l) => { delete this.trouble.opensubtitles; return l; }).then((l) => l.map((x) => ({ id: `os:${x.fileId}`, source: 'opensubtitles', lang: String(x.lang || '').slice(0, 2).toLowerCase(), name: x.name, downloads: x.downloads, hi: x.hi, machine: x.machine, fromTrusted: x.fromTrusted, rating: x.rating, votes: x.votes, raw: x.raw })),
        (e) => { errors.push(`OpenSubtitles: ${e.message}`); this.trouble.opensubtitles = { at: Date.now(), error: e.message }; return []; }));
    }
    const list = (await Promise.all(tasks)).flat();
    // A source that failed while others answered used to be dropped without a word (SubDL "never worked", silently):
    // in the server log (once an hour per problem), and with the results, for the page to show.
    for (const e of errors) { if (Date.now() - (this.said.get(e) || 0) > 3600e3) { this.said.set(e, Date.now()); this.log(`Subtitles: ${e}`); } }
    if (!list.length && errors.length) throw new HttpError(502, `Couldn’t search for subtitles — ${errors.join(' · ')}`);
    if (list.length || !errors.length) {
      this.searches.set(key, { at: Date.now(), list, warnings: errors });
      if (this.searches.size > 300) this.searches.delete(this.searches.keys().next().value);
    }
    return Object.assign(this._mark(list, q), { warnings: errors });
  }
  /**
   * Each listing read for what it is (lib/subnames.js), the ones that plainly belong to something else left out, and
   * the rest put best fit first. q.dur / q.fps: the video's length and frame rate when the page knows them; q.kind:
   * 'foreign' when only the foreign-language parts are wanted; q.skip(token): ones this household marked wrong.
   */
  _mark(list, q) {
    const order = (q.langs || []).map((l) => String(l).slice(0, 2).toLowerCase());
    const li = (l) => { const i = order.indexOf(l); return i < 0 ? 99 : i; };
    const out = [];
    // A name that isn't the title's ("La.Casa.de.Papel" for Money Heist) is doubted — unless half the listings carry
    // it: then it is simply what this show's copies are called.
    const others = list.map((x) => { const raw = x.raw || { name: x.name, hi: x.hi }; const d = x._d || (x._d = describe(raw)); return otherTitle(d, raw, q); });
    const alias = new Map();
    for (const o of others) if (o && o.alias) alias.set(o.alias, (alias.get(o.alias) || 0) + 1);
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      const raw = x.raw || { name: x.name, hi: x.hi };
      const d = x._d;
      let other = others[i];
      if (other && other.alias && alias.get(other.alias) >= Math.max(2, list.length / 2)) other = null;
      if (other && other.drop) continue;
      const cached = this.has(this.token(x.id)), costly = x.source === 'opensubtitles' && !cached;
      const j = judge(d, { ...x, cached, costly }, q);
      // What this household found out about it for this title: said to be wrong by a viewer ("viewer"), or lined up
      // with the sound nowhere when the server listened ("sound" — a strong hint, not proof).
      const marked = q.skip ? q.skip(this.token(x.id)) : '';
      const bad = j.bad || (other && other.doubt ? other.why : '') || (marked === 'viewer' ? 'someone here marked it as wrong for this' : '');
      const unsure = marked === 'sound';
      if (unsure) j.warn.unshift('Didn’t line up with this video’s sound when the server listened.');
      // (Ones already here cost nothing to try; OpenSubtitles' cost one of a few downloads a day.)
      const score = j.score + (cached ? 10 : 0) - (costly ? 10 : 0) - RANK[x.source];
      out.push({
        id: x.id, source: x.source, lang: x.lang, name: d.release || 'No release name given', downloads: x.downloads || 0, hi: d.kind === 'sdh', machine: !!(x.machine || d.machine), fromTrusted: !!x.fromTrusted, pack: !!x.pack,
        cached, costly, from: LABEL[x.source], kind: d.kind, what: KIND_LABEL[d.kind], tags: j.tags, warn: j.warn, bad, note: d.note, score: Math.round(score * 10) / 10,
        votes: x.votes || 0, rating: x.rating || 0, unsure,
      });
    }
    const wantForeign = q.kind === 'foreign';
    // Your first language first; then ones that may not be this title's last; the kind asked for; then best fit.
    out.sort((a, b) => (li(a.lang) - li(b.lang)) || (!!a.bad - !!b.bad) || (((a.kind === 'foreign') !== wantForeign) - ((b.kind === 'foreign') !== wantForeign)) || (!!a.machine - !!b.machine) || (a.unsure - b.unsure) || (b.score - a.score));
    const seen = new Set();
    for (const x of out) { if (!x.bad && !x.unsure && !x.machine && (x.kind === 'foreign') === wantForeign && !seen.has(x.lang)) { seen.add(x.lang); x.best = true; } }
    return out;
  }

  /** The language a listing was found under (what its file is written in: see decodeText), '' when it isn't known. */
  _langOf(id) { for (const s of this.searches.values()) for (const x of s.list) if (x.id === id) return x.lang || ''; return ''; }
  /** Fetches one subtitle (once) and returns its token. */
  async get(id, opts = {}) {
    id = String(id || '');
    if (!opts.lang) opts = { ...opts, lang: this._langOf(id) };
    const tok = this.token(id);
    const f = this.file(tok);
    if (this.has(tok)) { this._mend(tok, f, opts.lang); try { const now = new Date(); fs.utimesSync(f, now, now); } catch {} return tok; }
    if (/^os:\d+$/.test(id)) { await this.os.download(id.slice(3), opts.lang); return tok; }
    const src = { sd: 'subdl', gd: 'gestdown' }[id.slice(0, 2)];
    if (!src || id[2] !== ':') throw new HttpError(400, 'Bad subtitle');
    // (The same file asked for twice at once is fetched once.)
    let p = this.getting.get(tok);
    if (!p) { p = this._get(id, src, tok, f, opts).finally(() => this.getting.delete(tok)); this.getting.set(tok, p); }
    return p;
  }

  /** A file kept from before 3.0.9 with the wrong letters in it: put right the first time it's used again (mendText). */
  _mend(tok, f, lang) {
    if (!this.mended) this.mended = new Set();
    if (!lang || this.mended.has(tok)) return;
    this.mended.add(tok);
    try {
      const t = mendText(fs.readFileSync(f, 'utf8'), lang);
      if (!t) return;
      const tmp = f + '.' + crypto.randomBytes(4).toString('hex');
      fs.writeFileSync(tmp, t);
      fs.renameSync(tmp, f);
      this.log(`Subtitles: a kept ${lang} file had the wrong letters in it: put right`);
    } catch {}
  }

  async _get(id, src, tok, f, opts) {
    const buf = await this.sources[src].download(id, { ...opts, decode: (b) => decodeText(b, opts.lang) }).catch((e) => { this.log(`Subtitles: ${LABEL[src]} download: ${e.message}`); throw e; });
    const vtt = srtToVtt(decodeText(buf, opts.lang));
    if (!/-->/.test(vtt)) throw new HttpError(502, 'That subtitle file was empty or in a format this player can’t show.');
    const tmp = f + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(tmp, vtt);
    fs.renameSync(tmp, f);
    this.os.pruneSoon();
    return tok;
  }

  /** A fetched file against the video's length (seconds; 0: not known): { ok, why, last, over, lines }. */
  fitOf(token, dur) {
    let cues = [];
    try { cues = cuesOf(fs.readFileSync(this.file(token), 'utf8')); } catch {}
    return { ...fit(cues, Number(dur) || 0), lines: cues.length };
  }

  /**
   * The best match in one language, fetched — for "fetch subtitles automatically". Free sources (and anything already
   * saved here) first; OpenSubtitles only when allowed and it would leave RESERVE downloads for choosing by hand.
   * Only whole subtitles that pass for this title: not ones named for something else, not foreign-parts-only ones
   * (unless q.kind asks for those), not ones this household marked wrong (q.skip), and — once fetched — not ones
   * that don't fit the video's length (q.dur): lines running on after it has ended, or far too few of them.
   */
  async auto(q, lang, { allowCostly = false } = {}) {
    const wantForeign = q.kind === 'foreign';
    const list = (await this.search({ ...q, langs: [lang] })).filter((x) => x.lang === lang && !x.machine && !x.bad && (x.kind === 'foreign') === wantForeign);
    const quotaOk = () => !this.quota || this.quota.remaining === undefined || this.quota.remaining > RESERVE || Date.now() - (this.quota.at || 0) > 24 * 3600e3;
    let tries = 0, last = null, near = null;
    const passed = [];
    // (Ones that didn't line up with the sound come after every other: better than none, if nothing else fits.)
    for (const x of list) {
      if (x.costly && !(allowCostly && quotaOk())) continue;
      if (++tries > 6) break; // (a broken download, or a file that doesn't fit, moves on to the next match — but not forever)
      let tok;
      try { tok = await this.get(x.id, { title: q.epTitle }); } catch (e) { last = e; continue; }
      const f = this.fitOf(tok, q.dur);
      // (Foreign-parts-only files are meant to have few lines.)
      if (!f.ok && !(wantForeign && f.why === 'sparse')) {
        passed.push(`${x.name}: ${f.why}`);
        // (Running a little past the end can also be a copy with its closing credits cut: kept as a last resort.)
        if (!near && f.why === 'long' && f.over <= Math.max(90, (Number(q.dur) || 0) * 0.08)) near = { token: tok, ...x, fit: f };
        continue;
      }
      return { token: tok, ...x, fit: f, passed };
    }
    if (near) return { ...near, passed, loose: true };
    if (last && last.status !== 429 && !last.noEpisode && tries > 0 && !passed.length && !list.some((x) => !x.costly)) throw last;
    return null;
  }

  async test() {
    const out = {};
    const q = { tmdb: '603', query: 'The Matrix', year: 1999, langs: ['en'] };
    for (const [k, s] of Object.entries(this.sources)) {
      if (!s.enabled()) { out[k] = { on: false }; continue; }
      try { const l = await s.search(q); delete this.trouble[k]; out[k] = { on: true, ok: true, found: l.length }; } catch (e) { this.trouble[k] = { at: Date.now(), error: e.message }; out[k] = { on: true, ok: false, error: e.message }; }
    }
    if (this.os.enabled()) { try { out.opensubtitles = { on: true, ...(await this.os.test()) }; } catch (e) { out.opensubtitles = { on: true, ok: false, error: e.message }; } } else out.opensubtitles = { on: false };
    return out;
  }
}

module.exports = { OpenSubtitles, Subtitles, srtToVtt, tidyVtt, decodeText, mendText, RESERVE };
