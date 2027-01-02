'use strict';
/**
 * Integrations and admin tools: subtitles found online, the live viewing dashboard, the connection speed test,
 * API keys (for Home Assistant and scripts) and webhooks. Registered from server.js with one line.
 */
const path = require('path');
const crypto = require('crypto');
const { JsonFile } = require('./store');
const fs = require('fs');
const { Subtitles, RESERVE, tidyVtt } = require('./subtitles');
const { cuesOf, retimeVtt, syncByEar, hearPieces, listen } = require('./subcheck');
const { ApiKeys, SCOPES } = require('./apikeys');
const { Webhooks, EVENTS } = require('./webhooks');
const { HttpError, sendJSON, log } = require('./util');
const turns = require('./turns');

/** Moves every cue by `secs` (cues that end before 0 are dropped). */
/**
 * Moves every cue in a WebVTT file by secs (back, when negative): a conversion that started part-way through has its
 * clock at 0 there. Cues that end before the new 0 are dropped. Times may be "hh:mm:ss.mmm" or "mm:ss.mmm" (ffmpeg
 * writes the short form under an hour — the end times of those weren't moved, so every earlier line stayed on screen
 * at once from 0:00).
 */
function shiftVtt(text, secs) {
  const ts = (t) => { const p = t.split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  // (Rounded to the millisecond first: 59.9996 s would otherwise print as "…:60.000", which players reject.)
  const fmt = (t0) => { const t = Math.round(t0 * 1000) / 1000, h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${x.toFixed(3).padStart(6, '0')}`; };
  const re = /^((?:\d+:)?\d{2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}[.,]\d{3})(.*)$/;
  return String(text).replace(/\r\n?/g, '\n').split(/\n\n+/).map((blk) => {
    const lines = blk.split('\n');
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) return blk;
    const m = re.exec(lines[i]);
    const a = ts(m[1].replace(',', '.')) + secs, b = ts(m[2].replace(',', '.')) + secs;
    if (b <= 0) return null;
    lines[i] = `${fmt(Math.max(0, a))} --> ${fmt(b)}${m[3]}`;
    return lines.join('\n');
  }).filter((x) => x !== null).join('\n\n');
}

const mask = (s) => (s ? '•'.repeat(Math.max(4, Math.min(12, String(s).length - 4))) + String(s).slice(-4) : '');
const masked = (v) => typeof v === 'string' && v.includes('•');

/**
 * deps: { route, requireProfile, requireAdmin, readJSON, readBody, D, catalog(), lists, accounts, userdata, hub, tmdb,
 *         fetch, listUsage, srcList, connLimit, accountAlerts, COMMANDS, clientIp, proxyHeaders(list) }
 */
module.exports = function p5(deps) {
  const { route, requireProfile, requireAdmin, D, lists, accounts, userdata, hub, tmdb } = deps;
  // A body of `null` or a bare number is read as {} (rather than "Cannot read properties of null" further on).
  const readJSON = async (req) => { const b = await deps.readJSON(req); return b && typeof b === 'object' ? b : {}; };
  const conf = new JsonFile(path.join(D, 'integrations.json'), { subdl: { apiKey: '' }, sources: { gestdown: true }, opensubtitles: { apiKey: '', username: '', password: '' } });
  if (!conf.data.subdl) conf.data.subdl = { apiKey: '' };
  if (!conf.data.sources) conf.data.sources = { gestdown: true };
  const subs = new Subtitles({ dataDir: D, getConf: () => conf.data, fetch: deps.fetch, log: deps.log });
  const tmdbOf = (it) => (it && it.tmdb && it.tmdb !== '0' ? String(it.tmdb) : (() => { const m = tmdb && tmdb.map && tmdb.map.data.m[it.k]; return m && m.id ? String(m.id) : ''; })());
  const keys = new ApiKeys(D);
  const hooks = new Webhooks(D, { fetch: deps.fetch });

  // ================================================================ admin: integrations
  const adminView = () => {
    const o = conf.data.opensubtitles;
    return {
      subdl: { apiKey: mask((conf.data.subdl || {}).apiKey) }, sources: { gestdown: conf.data.sources.gestdown !== false },
      subListen: ['always', 'never'].includes(conf.data.subListen) ? conf.data.subListen : 'spare', canListen: !!(deps.media && deps.media.available),
      opensubtitles: { apiKey: mask(o.apiKey), username: o.username || '', password: o.password ? '••••••••' : '', quota: subs.quota, reserve: RESERVE },
      // (A source that stopped working — a key that ran out, a site that's gone — was only in the server's log.)
      trouble: Object.entries(subs.trouble).filter(([k]) => subs.active().includes(k)).map(([k, x]) => ({ source: subs.label(k), at: x.at, error: x.error })),
      apiKeys: keys.list(), scopes: SCOPES, webhooks: hooks.list(), events: EVENTS, deliveries: hooks.log.slice(0, 30),
    };
  };
  route('GET', '/api/admin/integrations', (req, res, p, q, ctx) => { requireAdmin(ctx); return adminView(); });
  route('PUT', '/api/admin/integrations', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = await readJSON(req);
    const put = (into, from, fields) => { for (const f of fields) if (from && typeof from === 'object' && f in from && !masked(from[f])) into[f] = String(from[f] || '').trim().slice(0, 300); };
    put(conf.data.opensubtitles, b.opensubtitles, ['apiKey', 'username', 'password']);
    put(conf.data.subdl, b.subdl, ['apiKey']);
    if (b.sources && typeof b.sources === 'object') for (const k of ['gestdown']) if (k in b.sources) conf.data.sources[k] = !!b.sources[k];
    if (['spare', 'always', 'never'].includes(b.subListen)) conf.data.subListen = b.subListen;
    subs.clear();
    conf.save();
    return adminView();
  });
  route('POST', '/api/admin/integrations/opensubtitles/test', async (req, res, p, q, ctx) => { requireAdmin(ctx); try { return await subs.os.test(); } catch (e) { return { ok: false, error: e.message }; } });
  // Tries each subtitle source with a well-known film.
  route('POST', '/api/admin/integrations/subtitles/test', async (req, res, p, q, ctx) => { requireAdmin(ctx); return subs.test(); });

  route('POST', '/api/admin/apikeys', async (req, res, p, q, ctx) => { requireAdmin(ctx); const b = await readJSON(req); if (b.profile && !accounts.profile(b.profile)) throw new HttpError(400, 'No such profile'); return keys.create(b); });
  route('DELETE', '/api/admin/apikeys/:id', (req, res, p, q, ctx) => { requireAdmin(ctx); keys.revoke(p.id); return { ok: true }; });
  route('POST', '/api/admin/webhooks', async (req, res, p, q, ctx) => { requireAdmin(ctx); return hooks.save(await readJSON(req)); });
  route('PUT', '/api/admin/webhooks/:id', async (req, res, p, q, ctx) => { requireAdmin(ctx); return hooks.save(await readJSON(req), p.id); });
  route('DELETE', '/api/admin/webhooks/:id', (req, res, p, q, ctx) => { requireAdmin(ctx); hooks.remove(p.id); return { ok: true }; });
  route('GET', '/api/admin/webhooks/:id/secret', (req, res, p, q, ctx) => { requireAdmin(ctx); return { secret: hooks.secret(p.id) }; });
  route('POST', '/api/admin/webhooks/:id/test', async (req, res, p, q, ctx) => { requireAdmin(ctx); return hooks.test(p.id); });
  route('GET', '/api/admin/webhooks/log', (req, res, p, q, ctx) => { requireAdmin(ctx); return hooks.log.slice(0, 60); });

  // ================================================================ subtitles (SubDL, Addic7ed via Gestdown; OpenSubtitles as the backup)
  /**
   * What the household has found out about subtitles for each title, kept so it is found out once:
   *   t[k] = { at, bad: { token: why }, sync: { token: { a, b, z, at } }, tried: { token: at } }
   * bad: marked wrong by a viewer ("viewer"), or lined up with the sound nowhere ("sound"). sync: video time =
   * a × file time + b, found by listening (a = 1, b = 0: checked, and in time as it is).
   */
  const memo = new JsonFile(path.join(D, 'sub-sync.json'), { t: {} });
  if (!memo.data.t || typeof memo.data.t !== 'object') memo.data.t = {};
  const mem = (k, make) => { let m = memo.data.t[k]; if (!m && make) { m = memo.data.t[k] = { at: Date.now(), bad: {}, sync: {}, tried: {} }; const ks = Object.keys(memo.data.t); if (ks.length > 4000) ks.sort((x, y) => (memo.data.t[x].at || 0) - (memo.data.t[y].at || 0)).slice(0, 500).forEach((x) => delete memo.data.t[x]); } return m || null; };
  const badOf = (k) => (tok) => { const m = mem(k); return (m && m.bad && m.bad[tok]) || ''; };
  const syncOf = (k, tok) => { const m = k && mem(k); const s = m && m.sync && m.sync[tok]; return s && isFinite(s.a) && isFinite(s.b) ? s : null; };
  /**
   * The copy of the title being watched (its number, as the player counts them), and the name its timing is kept under:
   * the file's own for the main copy, with a mark of the copy's address for another. (3.0.9: it was always the main copy
   * that was listened to, whichever was playing: subtitles were moved to fit another cut's sound, or nothing could be
   * read because the main copy's provider was down, and it took a connection from a provider nobody was watching.)
   */
  const altOf = (it, v) => (Number.isInteger(v) && v >= 0 && it.alts && it.alts[v] ? v : -1);
  const copyTag = (it, alt) => (alt >= 0 ? crypto.createHash('sha1').update(String(it.alts[alt].u)).digest('hex').slice(0, 10) : '');
  const timed = (tok, tag) => (tag ? `${tok}.${tag}` : tok);
  /** The address a device loads a fetched file from: with the title and copy (for its timing) and a number that changes when the timing does. */
  const fileUrl = (tok, k, tag = '') => { const s = syncOf(k, timed(tok, tag)); return `/api/opensubs/file/${tok}?k=${encodeURIComponent(k)}${tag ? '&c=' + tag : ''}${s && (s.a !== 1 || s.b) ? '&v=' + Math.round((s.at || 0) / 1000).toString(36) : ''}`; };
  const movedBy = (s) => (s && (s.a !== 1 || Math.abs(s.b) >= 0.05) ? { secs: Math.round(s.b * 10) / 10, speed: s.a !== 1 } : null);

  const subQuery = (it, langs, extra = {}) => {
    const cat = deps.catalog();
    // (The length only as the device measured it from the video: a provider's own figure is often rounded or wrong,
    // and a file is turned away for running a little past it.)
    const more = { dur: Number(extra.dur) > 60 ? Number(extra.dur) : 0, fps: Number(extra.fps) || 0, kind: extra.kind === 'foreign' ? 'foreign' : '', skip: badOf(it.k), name: it.n };
    // What TMDB's details of the title add (lib/tmdb.js, lib/tmdbmore.js): its IMDb number — tried when a site has
    // nothing under the TMDB number, before falling back to the name — and the other names it goes by, so a copy
    // named "La.Casa.de.Papel…" isn't doubted for Money Heist.
    const metaOf = (x) => (x && tmdb && tmdb.meta && tmdb.meta.data.m[x.k]) || null;
    const akaOf = (m) => (m ? [m.ot, ...(m.aka || [])].filter((t) => typeof t === 'string' && t).slice(0, 12) : []);
    if (it.t === 'episode') {
      const show = it.sk ? cat.get(it.sk) : null;
      const sm = metaOf(show);
      // (A series shown here in another order — DVD order, numbered straight through: subtitle sites go by the
      // season and episode it was first shown as.)
      const em = show && tmdb && tmdb.eps && tmdb.eps.data.m[show.k];
      const x = em && em.eg && em.s && em.s[it.s] && em.s[it.s][it.e];
      const aired = x && Number.isInteger(x[6]) && Number.isInteger(x[7]) && x[6] > 0 && x[7] > 0 ? { season: x[6], episode: x[7] } : { season: it.s, episode: it.e };
      return { parentTmdb: show ? tmdbOf(show) : '', parentImdb: (sm && sm.im) || '', query: show ? show.n : it.show || it.n, ...aired, epTitle: it.et || '', aka: akaOf(sm), langs, ...more };
    }
    const m = metaOf(it);
    return { tmdb: tmdbOf(it), imdb: (m && m.im) || it.imdb || '', query: it.n, year: it.y || undefined, aka: akaOf(m), langs, ...more };
  };
  const profLangs = (prof, q) => {
    const asked = String(q.get('langs') || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (asked.length) return asked;
    return (Array.isArray(prof.langs) && prof.langs.length ? prof.langs : deps.defaultLangs() || []).slice(0, 4).concat(['en']);
  };
  const subOut = (x) => ({
    id: x.id, fileId: x.id, source: x.source, from: x.from, lang: x.lang, name: x.name, downloads: x.downloads || 0, hi: !!x.hi, machine: !!x.machine, fromTrusted: !!x.fromTrusted, pack: !!x.pack, cached: !!x.cached, costly: !!x.costly,
    kind: x.kind, what: x.what, tags: x.tags || [], warn: x.warn || [], bad: x.bad || '', note: x.note || '', best: !!x.best, votes: x.votes || 0, rating: x.rating || 0,
  });
  /** What a fetched file's length against the video's says, in words (for one picked by hand: shown, not refused). */
  const fitWords = (f) => (f.ok ? '' : f.why === 'long' ? `Its lines run on ${f.over > 90 ? Math.round(f.over / 60) + ' min' : Math.round(f.over) + ' s'} after this video ends: it’s probably for a longer copy, or another title.`
    : f.why === 'short' ? 'Its lines stop long before this video ends: it’s probably for something shorter, or one part of two.'
      : f.why === 'sparse' ? `It has only ${f.lines} line${f.lines === 1 ? '' : 's'}: probably just the foreign-language parts.` : 'It has no lines in it.');

  // ---- listening: does the file match the sound, and by how much is it off? (lib/subcheck.js)
  const listenMode = () => (['always', 'never'].includes(conf.data.subListen) ? conf.data.subListen : 'spare');
  const hearing = new Map(); // "k|token" → { k, tok, name, pid, list, at, child }
  let hearingNow = null;
  /**
   * May the server read this title's sound now? Reading it from a provider is one more connection to that provider
   * for a minute or so — never taken when it might be the viewer's.
   *   local files, and films the stream relay already holds: always free.
   *   otherwise 'spare' (the default): only when the provider's limit is known and one is free; 'always': whenever
   *   the limit isn't known to be reached; asked for by hand: as 'always'.
   */
  const mayListen = (it, src, byHand, alt = -1) => {
    if (!deps.media || !deps.media.available) return { ok: false, why: 'This server has no ffmpeg to listen with.' };
    const mode = listenMode();
    if (mode === 'never') return { ok: false, why: 'Checking subtitles against the sound is turned off on this server.' };
    if (src.local || (src.viaRelay && src.whole)) return { ok: true, free: true };
    const list = deps.srcList(it, alt), limit = deps.connLimit(it, alt);
    const used = (deps.listUsage().get(list) || []).filter((c) => !c.bg).length + (deps.relayExtra ? deps.relayExtra(list) || 0 : 0) + (deps.held ? deps.held.count(list) : 0);
    if (limit && used >= limit) return { ok: false, why: `That would need one more connection to the provider, and ${limit === 1 ? 'its one connection is' : 'all ' + limit + ' of its connections are'} in use${limit === 1 ? ' by this video' : ''}.` };
    if (!limit && mode === 'spare' && !byHand) return { ok: false, why: 'It isn’t known how many connections the provider allows.' };
    return { ok: true, list };
  };
  if (deps.dvrHooks) {
    // (While it reads from a provider it holds one of that provider's connections: listed with whoever is watching.)
    const prev = deps.dvrHooks.dvrConns;
    deps.dvrHooks.dvrConns = () => [...(prev ? prev() : []), ...[...hearing.values()].filter((j) => j.list && j === hearingNow).map((j) => ({ id: 'sublisten:' + j.tok.slice(0, 12), pid: j.pid, deviceName: 'Checking subtitles', playing: { k: j.k, n: j.name, at: j.at }, rec: true, bg: !!deps.held }))];
    process.on('exit', () => { for (const j of hearing.values()) { try { j.child && j.child.kill('SIGKILL'); } catch {} } });
  }
  const tell = (j, data) => { if (j.pid) hub.toProfile(j.pid, 'subsync', { k: j.k, id: j.tok, ...data }); };
  const hear = async (j) => {
    hearingNow = j;
    let r = { state: 'unknown' };
    // (Its connection needed by somebody watching: it stops there, and may be done another time. 3.0.10: lib/held.js)
    const free = deps.held && j.list ? deps.held.take({ list: j.list, kind: 'making', k: j.k, stop: () => { j.gaveWay = true; try { j.child && j.child.kill('SIGKILL'); } catch {} } }) : null;
    try {
      const cues = cuesOf(fs.readFileSync(subs.file(j.tok), 'utf8'));
      const ff = { bin: deps.media.ffmpegBin, netArgs: (input, headers) => deps.media._netArgs(input, { headers }) };
      if (j.conv) r = await hearPieces({ pieces: () => deps.media.pieces(j.input, j.pid), ff, cues, dur: j.dur, onChild: (c) => { j.child = c; } });
      else r = await syncByEar({ cues, dur: j.dur, read: (start, secs) => j.gaveWay ? Promise.reject(new Error('its connection was needed')) : listen(ff, { input: j.input, headers: j.headers, local: j.local, start, secs, onChild: (c) => { j.child = c; } }) });
    } catch (e) { r = { state: 'unknown', err: e.message }; }
    if (free) free();
    if (j.gaveWay) r = { state: 'unknown' };
    hearingNow = null;
    hearing.delete(j.key);
    // (hear() runs in the background with nobody awaiting it: an error past this point — saving, say — was an
    // unhandled rejection, the device never heard back, and the checks queued behind it never started.)
    try {
      const m = mem(j.k, true);
      m.at = Date.now();
      if (r.state === 'ok') {
        // (Under 0.4 s isn't worth moving: it is hardly seen, and the measure isn't much finer than that.)
        const b = Math.abs(r.b) < 0.4 && r.a === 1 ? 0 : Math.round(r.b * 1000) / 1000;
        m.sync[j.sid] = { a: r.a, b, z: r.z, at: Date.now() };
        delete m.bad[j.tok];
        tell(j, { state: 'ok', url: fileUrl(j.tok, j.k, j.tag), moved: movedBy(m.sync[j.sid]), byHand: j.byHand });
      } else if (r.state === 'mismatch') {
        m.bad[j.tok] = 'sound';
        tell(j, { state: 'mismatch', cut: !!r.cut, byHand: j.byHand });
      } else {
        if (!j.gaveWay && !r.gone) m.tried[j.sid] = Date.now();
        tell(j, { state: 'unknown', byHand: j.byHand, why: r.err || '' });
      }
      memo.save();
      if (deps.log && (r.state !== 'unknown' || r.err)) deps.log(`Subtitles: listened to “${j.name}” — ${r.state === 'ok' ? (m.sync[j.sid].a !== 1 ? 'another speed, corrected' : m.sync[j.sid].b ? `moved ${m.sync[j.sid].b} s` : 'in time') : r.state === 'mismatch' ? 'those subtitles don’t match it' : 'couldn’t tell (' + r.err + ')'}`);
    } catch (e) {
      if (deps.log) deps.log(`Subtitles: listening to “${j.name}” went wrong: ${e.message}`);
      try { tell(j, { state: 'unknown', byHand: j.byHand, why: e.message }); } catch {}
    }
    const next = [...hearing.values()].find((x) => !x.child && x !== j);
    if (next) hear(next);
  };
  /**
   * Checks a fetched file against the title's sound, in the background; the device hears the outcome as a "subsync"
   * event. → { started } | { known: … } | { no: why }
   */
  const check = (it, tok, prof, { dur, byHand = false, alt = -1 } = {}) => {
    const tag = copyTag(it, alt), sid = timed(tok, tag);
    const have = syncOf(it.k, sid);
    if (have && !byHand) return { known: true, moved: movedBy(have) };
    const m = mem(it.k);
    if (!byHand && m && ((m.bad && m.bad[tok]) || (m.tried && Date.now() - (m.tried[sid] || 0) < 14 * 86400e3))) return { no: 'tried' };
    const src = deps.inputOf ? deps.inputOf(it, alt) : null;
    if (!src) return { no: 'That title isn’t here any more.' };
    // (From the conversion it's watched through, where there's one: no connection at all. lib/subcheck.js hearPieces)
    const conv = !src.local && listenMode() !== 'never' && !!(deps.media && deps.media.watched && deps.media.available && deps.media.watched(src.input, prof.id));
    const may = conv ? { ok: true, free: true } : mayListen(it, src, byHand, alt);
    if (!may.ok) return { no: may.why };
    const key = it.k + '|' + sid;
    if (hearing.has(key)) { if (byHand) hearing.get(key).byHand = true; return { started: true }; } // (already at it: the answer is owed to whoever asked)
    if (hearing.size >= 4) return { no: 'The server is busy checking other subtitles. Try again in a minute.' };
    const show = it.t === 'episode' && it.sk ? deps.catalog().get(it.sk) : null;
    const j = { key, k: it.k, tok, tag, sid, pid: prof.id, name: show ? `${show.n} S${it.s || '?'}E${it.e || '?'}` : it.n, input: src.input, headers: src.headers || {}, local: !!src.local, list: may.free ? '' : may.list || '', dur: Number(dur) > 60 ? Number(dur) : it.d || 0, at: Date.now(), byHand, conv };
    hearing.set(key, j);
    if (!hearingNow) hear(j);
    return { started: true };
  };

  route('GET', '/api/opensubs/search', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const it = deps.item(ctx, String(q.get('k') || ''));
    if (it.t !== 'movie' && it.t !== 'episode') throw new HttpError(400, 'Subtitles can be found for films and episodes.');
    const list = await subs.search({ ...subQuery(it, profLangs(prof, q), { dur: q.get('dur'), fps: q.get('fps') }), hi: q.get('hi') === '1' });
    return { list: list.slice(0, 60).map(subOut), quota: subs.quota, warnings: list.warnings || [], listen: listenMode() !== 'never' && !!(deps.media && deps.media.available) };
  });
  route('POST', '/api/opensubs/get', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = await readJSON(req);
    // (Older pages send an OpenSubtitles file id on its own.)
    const id = /^\d+$/.test(String(b.id || b.fileId || '')) ? `os:${b.id || b.fileId}` : String(b.id || b.fileId || '');
    // (With the title it is for: an episode's own name helps find its file in a season's zip, and its length is checked.)
    let it = null;
    if (b.k) { try { it = deps.item(ctx, String(b.k)); } catch {} }
    const tok = await subs.get(id, { title: it && it.et });
    if (!it) return { url: `/api/opensubs/file/${tok}`, quota: subs.quota };
    const dur = Number(b.dur) > 60 ? Number(b.dur) : 0;
    const out = { url: fileUrl(tok, it.k, copyTag(it, altOf(it, b.alt))), id: tok, quota: subs.quota, warn: fitWords(subs.fitOf(tok, dur)) };
    // (Picked by hand: no longer "wrong for this title", whoever said so.)
    const m = mem(it.k); if (m && m.bad && m.bad[tok] === 'viewer') { delete m.bad[tok]; memo.save(); }
    if (!out.warn && !prof.guest) { const c = check(it, tok, prof, { dur, alt: altOf(it, b.alt) }); out.checking = !!c.started; if (c.known) out.moved = c.moved; }
    return out;
  });
  /**
   * The best match in the viewer's first language, fetched — for "fetch subtitles automatically". Free sources first;
   * OpenSubtitles only when the page says the title has been watched for a while (costly: true) and it leaves a couple
   * of downloads for choosing by hand. The file is checked against the video's length before it is given, and against
   * its sound afterwards (when the server may listen): the device is told if it was moved, or doesn't match.
   */
  route('POST', '/api/opensubs/auto', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = await readJSON(req);
    if (!subs.enabled()) return { none: true, why: 'off' };
    const it = deps.item(ctx, String(b.k || ''));
    if (it.t !== 'movie' && it.t !== 'episode') return { none: true };
    const lang = String(b.lang || '').slice(0, 2) || profLangs(prof, new URLSearchParams()).slice(0, 1)[0];
    const got = await subs.auto({ ...subQuery(it, [lang], { dur: b.dur, fps: b.fps, kind: b.kind }), hi: !!b.hi }, lang, { allowCostly: !!b.costly });
    if (!got) return { none: true, quota: subs.quota };
    const out = { url: fileUrl(got.token, it.k, copyTag(it, altOf(it, b.alt))), id: got.token, lang: got.lang, name: got.name, what: got.what, source: got.source, from: got.from, quota: subs.quota };
    if (got.unsure) out.unsure = true;
    else if (!prof.guest && got.kind !== 'foreign') { const c = check(it, got.token, prof, { dur: b.dur, alt: altOf(it, b.alt) }); out.checking = !!c.started; if (c.known) out.moved = c.moved; }
    return out;
  });
  /** "These are the wrong subtitles": not given for this title again (anyone in the household), until picked by hand. */
  route('POST', '/api/opensubs/bad', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    if (prof.guest) throw new HttpError(403, 'Guests can’t change this.');
    const b = await readJSON(req);
    const it = deps.item(ctx, String(b.k || ''));
    const tok = String(b.id || '').replace(/[^0-9a-f]/gi, '');
    if (!tok || !subs.has(tok)) throw new HttpError(400, 'Bad subtitle');
    const m = mem(it.k, true);
    m.bad[tok] = 'viewer'; m.at = Date.now();
    for (const x of Object.keys(m.sync)) if (x === tok || x.startsWith(tok + '.')) delete m.sync[x];
    memo.save();
    return { ok: true };
  });
  /** "Fix the timing by listening": asked for by hand. The outcome comes as a "subsync" event. */
  route('POST', '/api/opensubs/check', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    if (prof.guest) throw new HttpError(403, 'Guests can’t ask for this.');
    const b = await readJSON(req);
    const it = deps.item(ctx, String(b.k || ''));
    if (it.t !== 'movie' && it.t !== 'episode') throw new HttpError(400, 'Only for films and episodes.');
    const tok = String(b.id || '').replace(/[^0-9a-f]/gi, '');
    if (!tok || !subs.has(tok)) throw new HttpError(400, 'Bad subtitle');
    const c = check(it, tok, prof, { dur: b.dur, byHand: true, alt: altOf(it, b.alt) });
    if (c.no) throw new HttpError(409, c.no === 'tried' ? 'It couldn’t tell last time either.' : c.no);
    return { started: true };
  });
  route('GET', '/api/opensubs/file/:id', (req, res, p, q, ctx) => {
    requireProfile(ctx);
    const f = subs.file(p.id);
    let body;
    try { body = Buffer.from(tidyVtt(fs.readFileSync(f, 'utf8'))); } catch { throw new HttpError(404, 'Not downloaded'); } // (ones kept from before 3.0.10)
    // Timing found by listening, for this title (the same file can fit one copy and be off on another).
    const s = syncOf(String(q.get('k') || ''), timed(String(p.id).replace(/[^0-9a-f]/gi, ''), String(q.get('c') || '').replace(/[^0-9a-f]/gi, '')));
    if (s && (s.a !== 1 || s.b)) body = Buffer.from(retimeVtt(body.toString('utf8'), s.a, s.b));
    // A conversion that started part-way through: its clock starts at 0, so the cues move back by that much.
    const off = Number(q.get('offset')) || 0;
    if (off > 0) body = Buffer.from(shiftVtt(body.toString('utf8'), -off));
    res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'private, max-age=86400' });
    res.end(body);
  });

  // ================================================================ live viewing dashboard
  /** conn id → { samples: [...], last } — about five minutes of reports per playing device, in memory only. */
  const live = new Map();
  const num = (v, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
  route('POST', '/api/presence/stats', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = await readJSON(req);
    const c = hub.conn(String(b.conn || ''));
    if (!c || c.pid !== prof.id) return { ok: false };
    const s = b.s || {};
    const smp = {
      t: Date.now(), route: String(s.route || '').slice(0, 20), br: num(s.br, 1e6), bw: num(s.bw, 1e7), w: num(s.w, 9999), h: num(s.h, 9999),
      buf: num(s.buf, 3600), stalls: num(s.stalls, 1000), stallMs: num(s.stallMs, 600000), dropped: num(s.dropped, 1e7), frames: num(s.frames, 1e8), lvl: String(s.lvl || '').slice(0, 20),
      // Through the stream relay; why it went through this server (see Statistics); remux or transcode.
      sr: !!s.sr, why: String(s.why || '').slice(0, 20), mode: String(s.mode || '').slice(0, 20),
    };
    const e = live.get(c.id) || { samples: [] };
    e.samples.push(smp);
    while (e.samples.length > 30 || (e.samples.length && smp.t - e.samples[0].t > 5 * 60e3)) e.samples.shift();
    e.last = smp;
    live.set(c.id, e);
    return { ok: true };
  });
  const summary = (e) => {
    if (!e || !e.samples.length) return null;
    const s = e.samples, last = e.last;
    const first = s[0];
    const dropped = Math.max(0, last.dropped - first.dropped), frames = Math.max(0, last.frames - first.frames);
    const bws = s.map((x) => x.bw).filter(Boolean);
    return {
      route: last.route, sr: last.sr, why: last.why, mode: last.mode, bitrate: last.br, bandwidth: bws.length ? Math.round(bws.reduce((a, b) => a + b, 0) / bws.length) : 0, w: last.w, h: last.h, buffer: last.buf,
      stalls: s.reduce((a, x) => a + x.stalls, 0), stallSecs: Math.round(s.reduce((a, x) => a + x.stallMs, 0) / 1000), droppedPct: frames ? Math.round((dropped / frames) * 1000) / 10 : 0,
      minutes: Math.max(1, Math.round((last.t - first.t) / 60e3)), age: Date.now() - last.t, level: last.lvl,
    };
  };
  const health = (x) => (!x ? '' : x.stalls >= 3 || x.droppedPct > 10 || (x.buffer < 2 && x.route !== 'browser') ? 'poor' : x.stalls || x.droppedPct > 3 || x.buffer < 5 ? 'fair' : 'good');
  route('GET', '/api/admin/watching', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    for (const id of live.keys()) if (!hub.conn(id) || !hub.conn(id).playing) live.delete(id);
    const cat = deps.catalog();
    const { norm } = require('./bans');
    const mine = norm(deps.clientIp(req));
    const rows = [...hub.conns].filter((c) => c.playing).map((c) => {
      const st = summary(live.get(c.id));
      const it = cat.get(c.playing.k);
      const lid = it ? deps.srcList(it, Number.isInteger(c.playing.alt) ? c.playing.alt : -1) : '';
      const l = lid && lists.all().find((x) => x.id === lid);
      // (Its address — what removing it bans — and the other devices there now, who'd be turned away with it.)
      const ip = norm(c.ip);
      const there = ip ? [...hub.conns].filter((o) => o !== c && norm(o.ip) === ip && o.deviceId !== c.deviceId) : [];
      const shared = [...new Map(there.map((o) => [o.deviceId || o.id, ((accounts.profile(o.pid) || {}).name || '') + (o.deviceName ? ' on ' + o.deviceName : '')])).values()];
      const local = !!ip && require('./outputs').privateIp(ip);
      return { conn: c.id, ip, you: !!ip && ip === mine, shared, local, profile: (accounts.profile(c.pid) || {}).name || '', device: c.deviceName, k: c.playing.k, n: c.playing.hidden ? '' : c.playing.n, hidden: !!c.playing.hidden, at: c.playing.at, list: l ? l.name : '', lid: l ? l.id : '', stats: st, health: health(st) };
    });
    const use = deps.listUsage();
    // Every provider (all enabled lists but the household's own folders and files): its account, its connections in use,
    // and who's watching from it.
    const conns = lists.all().filter((l) => l.enabled && l.type !== 'folder' && l.type !== 'file').map((l) => {
      const users = use.get(l.id) || [];
      const a = l.account || null;
      const hasAccount = !!((lists.xtAccountOf && lists.xtAccountOf(l)) || l.type === 'stalker');
      return {
        id: l.id, name: l.name, type: l.type, used: users.length, limit: Number(a && a.maxConnections) || 0,
        measured: l.connTest ? Math.max(...['live', 'show', 'movie'].map((k) => (l.connTest[k] && l.connTest[k].max) || 0)) : 0,
        hasAccount, account: a ? { status: a.status || '', expires: a.expires || null, max: a.maxConnections || '', active: a.activeConnections === undefined ? '' : a.activeConnections, trial: !!a.trial, error: a.error || '', checkedAt: a.checkedAt || 0 } : null,
        // (Uses that aren't a device playing: a recording, another app.)
        other: users.filter((c) => !rows.some((r) => r.conn === c.id)).map((c) => ({ who: (accounts.profile(c.pid) || {}).name || '', device: c.deviceName || '', n: (c.playing && c.playing.n) || '' })),
      };
    });
    return { rows, lists: conns, bans: deps.bansList ? deps.bansList() : [], at: Date.now() };
  });

  // ================================================================ speed test
  const RAND = crypto.randomBytes(1024 * 1024); // incompressible
  const tests = new Map(); // session → last start
  let running = 0;
  const gate = (ctx) => {
    const sid = (ctx.sess && ctx.sess.id) || 'x';
    const last = tests.get(sid) || 0;
    if (Date.now() - last < 4000) throw new HttpError(429, 'One test at a time — try again in a few seconds.');
    tests.set(sid, Date.now());
    if (tests.size > 500) tests.clear();
  };
  route('GET', '/api/speedtest/ping', () => ({ t: Date.now() }));
  route('GET', '/api/speedtest/down', (req, res, p, q, ctx) => {
    requireProfile(ctx);
    if (running >= 3) throw new HttpError(429, 'Someone else is testing right now — try again in a moment.');
    const mb = Math.max(1, Math.min(50, parseInt(q.get('mb'), 10) || 8));
    running++;
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': mb * RAND.length, 'Cache-Control': 'no-store', 'Content-Encoding': 'identity' });
    let sent = 0;
    const done = () => { if (running > 0 && !res._p5done) { res._p5done = true; running--; } };
    res.on('close', done);
    const pump = () => { while (sent < mb) { sent++; if (!res.write(RAND)) return res.once('drain', pump); } res.end(); done(); };
    pump();
  });
  route('POST', '/api/speedtest/up', async (req, res, p, q, ctx) => {
    requireProfile(ctx);
    const t0 = Date.now();
    let n = 0;
    const max = 30 * 1024 * 1024;
    await new Promise((resolve, reject) => {
      req.on('data', (c) => { n += c.length; if (n > max) { req.destroy(); reject(new HttpError(413, 'Too much')); } });
      req.on('end', resolve);
      req.on('error', reject);
    });
    return { bytes: n, ms: Math.max(1, Date.now() - t0) };
  });
  /** Something to test a provider with: a live channel (or a film) from that list. */
  const probeOf = (prof, listId) => {
    const cat = deps.catalog();
    const f = cat.filterFor(prof);
    // (Not a locked channel's address: this goes to every profile.)
    const ov = deps.overrides;
    const want = (it) => it.src === listId && it.u && /^https?:/i.test(it.u) && f.test(it) && !(ov && ov.hasLocks && ov.isLocked(it));
    const it = cat.items.find((x) => x.t === 'live' && want(x)) || cat.items.find((x) => x.t === 'movie' && want(x));
    return it || null;
  };
  route('GET', '/api/speedtest/targets', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    return lists.all().filter((l) => l.enabled && l.type !== 'folder' && l.type !== 'file').map((l) => {
      const it = probeOf(prof, l.id);
      if (!it) return null;
      const lim = deps.connLimit(it), used = (deps.listUsage().get(l.id) || []).length;
      return { id: l.id, name: l.name, k: it.k, u: it.u, kind: it.t, busy: lim > 0 && used >= lim, headers: !!(it.h && Object.keys(it.h).length) };
    }).filter(Boolean);
  });
  route('POST', '/api/speedtest/provider', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    gate(ctx);
    const b = await readJSON(req);
    const it = probeOf(prof, String(b.list || ''));
    if (!it) throw new HttpError(404, 'Nothing to test on that list.');
    const lim = deps.connLimit(it), used = (deps.listUsage().get(it.src) || []).length;
    if (lim > 0 && used + (deps.held ? deps.held.count(it.src) : 0) >= lim) return { busy: true, error: 'Every connection to this provider is in use right now, so it can’t be tested without cutting someone off.' };
    const stop = new AbortController();
    const free = deps.held ? deps.held.take({ list: it.src, kind: 'test', k: it.k, stop: () => stop.abort() }) : null;
    try { return await measure(it, deps.proxyHeaders(it), stop.signal); } finally { if (free) free(); }
  });
  /** Reads a short sample from the provider: time to first byte, then how fast it comes (≤ 6 s, ≤ 12 MB). */
  async function measure(it, headers, stop) {
    const ac = new AbortController();
    if (stop) stop.addEventListener('abort', () => ac.abort(), { once: true });
    const timer = setTimeout(() => ac.abort(), 12000);
    const t0 = Date.now();
    try {
      let url = it.u;
      let r = await deps.fetch(url, { headers, signal: ac.signal, redirect: 'follow' });
      const ct = r.headers.get('content-type') || '';
      if (r.ok && (/mpegurl/i.test(ct) || /\.m3u8(\?|$)/i.test(url))) {
        // A playlist: follow it to the first (or best) stream, then to a segment.
        for (let hop = 0; hop < 2; hop++) {
          const text = await r.text();
          const lines = text.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#'));
          if (!lines.length) break;
          const next = new URL(lines[lines.length > 3 && /\.ts|\.m4s|\.aac/i.test(lines[0]) ? lines.length - 2 : 0], r.url || url).href;
          url = next;
          r = await deps.fetch(url, { headers, signal: ac.signal, redirect: 'follow' });
          if (!/mpegurl/i.test(r.headers.get('content-type') || '') && !/\.m3u8(\?|$)/i.test(url)) break;
        }
      }
      const ttfb = Date.now() - t0;
      if (!r.ok) return { ok: false, error: `The provider said ${r.status}.`, ttfb };
      const reader = r.body.getReader();
      let n = 0;
      const t1 = Date.now();
      while (Date.now() - t1 < 6000 && n < 12 * 1024 * 1024) { const { done, value } = await reader.read(); if (done) break; n += value.length; }
      try { ac.abort(); } catch {}
      const secs = Math.max(0.2, (Date.now() - t1) / 1000);
      return { ok: true, ttfb, bytes: n, mbps: Math.round(((n * 8) / secs / 1e6) * 10) / 10, by: 'server' };
    } catch (e) {
      return { ok: false, error: ac.signal.aborted ? 'The provider was too slow to answer.' : `Couldn’t reach the provider (${(e.cause && e.cause.message) || e.message}).` };
    } finally { clearTimeout(timer); }
  }

  // ================================================================ events → webhooks
  const lastPlaying = new Map(); // conn → k
  const lastHidden = new Map(); // conn → whether what it plays is hidden
  const leaving = new Map(); // "device|profile" → what it played when its connection ended: { k, t, now() }
  const BACK_MS = Number(process.env.PRESENCE_BACK_MS) || 40e3;
  function onPresence(c, gone) {
    const was = lastPlaying.get(c.id) || null;
    const now = c.playing ? c.playing.k : null;
    // (Whether the title was hidden is kept too: "stopped" came with the title and k of a hidden playback.)
    const wasHidden = lastHidden.get(c.id) || false;
    if (was === now) { if (now) lastHidden.set(c.id, wasHidden || !!c.playing.hidden); return; }
    const base = { profile: (accounts.profile(c.pid) || {}).name || '', device: c.deviceName || '', conn: c.id };
    const info = (k, playing) => { const it = deps.catalog().get(k); const hidden = playing && playing.hidden; return { k: hidden ? undefined : k, title: hidden ? undefined : (it ? it.n : (playing && playing.n) || ''), type: it ? it.t : '', hidden: !!hidden }; };
    const stopped = () => hooks.emit('playback.stopped', { ...base, ...info(was, wasHidden ? { hidden: true } : null) });
    // (Its live connection ended, not its player: on a poor line, or through a proxy that ends long ones, a device comes
    // straight back and goes on. "Stopped" and "started" were sent each time, and the lights went on in the middle of
    // the film: told only when it isn't back soon.)
    const dev = c.deviceId && `${c.deviceId}|${c.pid}`;
    if (was && gone && dev) {
      const back = leaving.get(dev); if (back) back.now(); // (another page of the same device)
      const x = { k: was, now: () => { clearTimeout(x.t); leaving.delete(dev); stopped(); } };
      x.t = setTimeout(x.now, BACK_MS); x.t.unref();
      leaving.set(dev, x);
    } else if (was) stopped();
    const back = now && dev && leaving.get(dev);
    if (back && back.k === now) { clearTimeout(back.t); leaving.delete(dev); } else if (back) back.now();
    if (now && !(back && back.k === now)) hooks.emit('playback.started', { ...base, ...info(now, c.playing) });
    if (now) { lastPlaying.set(c.id, now); lastHidden.set(c.id, !!c.playing.hidden); } else { lastPlaying.delete(c.id); lastHidden.delete(c.id); live.delete(c.id); }
  }
  /** A device's live connection ended: playback stopped there (webhook), and its viewing reports go. */
  function onClose(c) {
    onPresence({ ...c, playing: null }, true);
    lastPlaying.delete(c.id);
    lastHidden.delete(c.id);
    live.delete(c.id);
  }
  function onSignIn(prof, sess) { hooks.emit('profile.signed_in', { profile: prof.name, device: (sess && sess.name) || '' }); }

  const fired = new Set();
  setInterval(() => {
    const now = Date.now();
    // Reminders that have just come due.
    for (const prof of accounts.profiles) {
      let rems = [];
      try { rems = userdata.of(prof.id).data.reminders || []; } catch {}
      for (const r of rems) {
        const id = `${prof.id}:${r.k}:${r.s}`;
        if (r.s <= now + 30e3 && r.s > now - 120e3 && !fired.has(id)) {
          fired.add(id);
          const ch = deps.catalog().get(r.k);
          hooks.emit('reminder.due', { profile: prof.name, channel: ch ? ch.n : '', k: r.k, programme: r.t || '', starts: new Date(r.s).toISOString() });
        }
      }
    }
    if (fired.size > 5000) fired.clear();
    // Lists that failed to refresh (once per failure).
    for (const l of lists.all()) {
      const st = l.status || {};
      if (l.enabled && st.ok === false && st.error && !hooks.toldAlready('fail:' + l.id, 1)) { hooks.emit('list.failed', { list: l.name, id: l.id, error: st.error }); }
      if (st.ok) hooks.toldAlready('fail:' + l.id, null);
    }
    // Provider accounts running out (once a day per list; once run out, once: it was told every day for as long as the list was there).
    const today = new Date().toDateString();
    for (const a of deps.accountAlerts()) if (a.kind === 'expiry' && !hooks.toldAlready('exp:' + a.id, a.days < 0 ? 'over' : today)) { hooks.emit('account.expiring', { list: a.list, id: a.id, days: a.days }); }
  }, 30e3).unref();

  // ================================================================ API for automations (Bearer keys)
  const fold = (t) => { t = String(t).toLowerCase(); if (/[^\x00-\x7f]/.test(t)) t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); return t.replace(/['\u2019\u2018`]/g, '').replace(/[^\p{L}\p{N}+]+/gu, ' ').trim(); };
  const ART = /^(?:the|a|an|le|la|les|l) /;
  /** What's called that (folded), the best first: [[item, 5 the very name … 1 those letters somewhere in it]]. */
  async function titlesLike(cat, s, ok) {
    const bare = s.replace(ART, ''), hits = [];
    let breath = Date.now();
    for (const it of cat.items) {
      if (Date.now() - breath > 20) { await turns.next(); breath = Date.now(); }
      const n = fold(it.n), i = n.indexOf(bare);
      if (i < 0 || !ok(it)) continue;
      const b = n.replace(ART, '');
      hits.push([it, n === s ? 5 : b === bare ? 4 : b.startsWith(bare + ' ') ? 3 : b.startsWith(bare) ? 2.5 : (' ' + n).includes(' ' + bare) ? 2 : 1]);
    }
    return hits.sort((a, b) => b[1] - a[1] || (b[0].pop || 0) - (a[0].pop || 0));
  }
  /** The one meant by a name somebody said: its very name, give or take accents and "the", else the best known that begins with it. */
  const meant = async (cat, text, ok) => { const s = fold(String(text).slice(0, 200)); const h = s.length > 1 ? (await titlesLike(cat, s, ok))[0] : null; return h && h[1] >= 3 ? h[0] : null; };
  /** /api/v1/… — called before cookie sessions; returns true when it answered. */
  async function handleApi(req, res, pathname, q) {
    const key = keys.verify(req.headers.authorization, deps.clientIp(req));
    if (!key) throw new HttpError(401, 'A valid API key is needed: Authorization: Bearer <key> (Admin → API & automations).');
    const need = (scope) => { if (!ApiKeys.allows(key, scope)) throw new HttpError(403, `This key can’t do that (it’s “${key.scope}”).`); };
    const prof = key.profile ? accounts.profile(key.profile) : null;
    // A key made for a profile that has since been removed must not turn into a key for the whole household.
    if (key.profile && !prof) throw new HttpError(403, 'This key’s profile has been removed. Make a new key (Admin → API & automations).');
    const cat = deps.catalog();
    const vis = (k) => (prof ? cat.visible(prof, k) : cat.get(k));
    const conns = () => [...hub.conns].filter((c) => !prof || c.pid === prof.id);
    const devOut = (c) => ({ id: c.id, name: c.deviceName, profile: (accounts.profile(c.pid) || {}).name || '', playing: c.playing && !c.playing.hidden ? { k: c.playing.k, title: c.playing.n, since: new Date(c.playing.at).toISOString(), position: c.playing.pos || 0 } : null, connected: new Date(c.at).toISOString() });
    const body = async () => (req.method === 'POST' ? await readJSON(req) : {});
    let m;
    const send = (o) => { sendJSON(res, 200, o); return true; };
    if (req.method === 'GET' && pathname === '/api/v1/now') { need('read'); return send(conns().filter((c) => c.playing).map(devOut)); }
    if (req.method === 'GET' && pathname === '/api/v1/devices') { need('read'); return send(conns().map(devOut)); }
    if (req.method === 'GET' && pathname === '/api/v1/channels') {
      need('read');
      const f = prof ? cat.filterFor(prof) : null;
      return send(cat.items.filter((it) => (it.t === 'live' || it.t === 'radio') && (!f || f.test(it))).map((it) => ({ k: it.k, name: it.n, number: it.num || null, group: it.g, type: it.t })));
    }
    if (req.method === 'GET' && pathname === '/api/v1/search') {
      need('read');
      // (3.0.10: the whole catalogue, the best first: the name itself, without its "The", how it starts, a word of it. It
      // stopped at the first 400 with those letters anywhere in them, and "amelie" or "spider man" found nothing.)
      const s = fold(String(q.get('q') || '').slice(0, 200));
      if (s.length < 2) return send([]);
      const f = prof ? cat.filterFor(prof) : null;
      const hits = await titlesLike(cat, s, (it) => it.t !== 'episode' && (!f || f.test(it)));
      return send(hits.slice(0, 25).map(([it]) => ({ k: it.k, title: it.n, type: it.t, year: it.y || null, number: it.num || null })));
    }
    // (3.4.0: a parent's answer from another app, and a house that says when it's enough.)
    if (pathname === '/api/v1/screentime' && deps.screen) {
      if (req.method === 'GET') { need('read'); return send(deps.screen().list(prof)); }
      if (req.method === 'POST') { need('admin'); return send(deps.screen().change((await body()) || {}, prof)); }
    }
    if (req.method === 'GET' && pathname === '/api/v1/status') {
      need('admin');
      return send({ lists: lists.all().map((l) => ({ id: l.id, name: l.name, enabled: l.enabled, ok: l.status && l.status.ok, items: l.status && l.status.count, error: (l.status && l.status.error) || null, expires: l.account && l.account.expires ? new Date(l.account.expires).toISOString() : null })), alerts: deps.accountAlerts(), watching: [...hub.conns].filter((c) => c.playing).length });
    }
    if (req.method === 'POST' && (m = pathname.match(/^\/api\/v1\/lists\/([^/]+)\/refresh$/))) { need('admin');
      // (Whether it worked is said — it was "ok" also when the provider refused — and a slow one is "running" after 45 s:
      // proxies give up at 100.)
      const v = await Promise.race([lists.refresh(m[1]), new Promise((r) => setTimeout(r, 45e3, null).unref())]);
      const st = (v && v.status) || {};
      return send(!v ? { ok: true, running: true } : st.ok === false ? { ok: false, error: st.error || '' } : { ok: true, items: st.count });
    }
    if (req.method === 'POST' && (m = pathname.match(/^\/api\/v1\/devices\/([^/]+)\/(play|command)$/))) {
      need('control');
      const c = hub.conn(m[1]);
      if (!c || (prof && c.pid !== prof.id)) throw new HttpError(404, 'That device isn’t connected.');
      const b = await body();
      const owner = accounts.profile(c.pid);
      if (m[2] === 'play') {
        let it = b.k ? (prof ? cat.visible(prof, String(b.k)) : cat.get(String(b.k))) : null;
        if (!it && b.channel !== undefined) { const n = Number(b.channel); const f = owner ? cat.filterFor(owner) : null; it = n ? cat.items.find((x) => x.t === 'live' && x.num === n && (!f || f.test(x))) : await meant(cat, b.channel, (x) => x.t === 'live' && (!f || f.test(x))); }
        if (!it && b.title) { const f = owner ? cat.filterFor(owner) : null; it = await meant(cat, b.title, (x) => x.t !== 'episode' && (!f || f.test(x))); } // (3.4.0: as it's said — "amelie", "spider man" — found nothing, though the search did)
        if (!it || (owner && !cat.visible(owner, it.k))) throw new HttpError(404, 'Nothing like that to play on that device.');
        hub.send(c, 'command', { cmd: 'play', k: it.k, from: `API: ${key.name}`, pos: b.position === undefined || b.position === null ? undefined : Number(b.position) || 0 }); // (not said: where it was left)
        return send({ ok: true, playing: { k: it.k, title: it.n } });
      }
      const cmd = String(b.cmd || '');
      const allowed = ['pause', 'resume', 'toggle', 'stop', 'zap', 'channel', 'volume', 'mute', 'seek', 'skip', 'next', 'subs', 'sleep', 'live'];
      if (!allowed.includes(cmd) || !deps.COMMANDS.includes(cmd)) throw new HttpError(400, `Unknown command. One of: ${allowed.join(', ')}.`);
      const out = { cmd, from: `API: ${key.name}`, conn: '' };
      for (const k of ['pos', 'd', 'v', 'i', 'n', 'dir', 'min']) if (b[k] !== undefined) out[k] = Number(b[k]) || 0;
      if (typeof b.on === 'boolean') out.on = b.on;
      hub.send(c, 'command', out);
      return send({ ok: true });
    }
    if (req.method === 'GET' && (m = pathname.match(/^\/api\/v1\/items\/([^/]+)$/))) { need('read'); let k = m[1]; try { k = decodeURIComponent(k); } catch {} const it = vis(k); if (!it) throw new HttpError(404, 'Not found'); return send({ k: it.k, title: it.n, type: it.t, year: it.y || null, group: it.g, plot: it.plot || '' }); }
    throw new HttpError(404, 'No such API endpoint. See Admin → API & automations.');
  }

  return {
    handleApi, onPresence, onClose, onSignIn, hooks, keys, subs,
    publicFlags: () => ({ subtitles: subs.enabled(), opensubtitles: subs.enabled(), subListen: subs.enabled() && listenMode() !== 'never' && !!(deps.media && deps.media.available) }),
  };
};
module.exports.shiftVtt = shiftVtt;
