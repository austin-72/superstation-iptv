'use strict';
/**
 * The DVR's routes (lib/dvr.js does the recording) and its links into the rest of the server: recordings play like
 * the server's own files ("rec:<id>" items, files under the "dvr" library), a running recording counts as a viewer of
 * its channel's provider connection, and who may record follows Admin → DVR. Registered from server.js with one line.
 */
const { Dvr } = require('./dvr');
const { HttpError } = require('./util');

/**
 * deps: { route, requireProfile, requireAdmin, readJSON, D, catalog(), epg, chanShift, inputOf, srcList, connLimit,
 *         listUsage, accounts, hub, media, lists, hooks, overrides, starting() }
 */
module.exports = function p12(deps) {
  const { route, requireProfile, requireAdmin, readJSON, D, epg, chanShift, inputOf, srcList, connLimit, listUsage, accounts, hub, media, lists, hooks, userdata } = deps;
  const cat = () => deps.catalog();
  const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)
  const isChannel = (it) => !!it && (it.t === 'live' || it.t === 'radio');
  // A running recording's "viewer" id: not its own id (other profiles see who's using a connection).
  const connId = (recId) => 'dvr:' + require('crypto').createHash('sha256').update('dvr-conn:' + recId).digest('hex').slice(0, 12);

  const allowedProfile = (prof) => {
    if (!prof || prof.guest) return false; // (a guest: recordings are kept, and shared)
    const a = dvr.cfg.access;
    if (a === 'off') return false;
    if (a === 'priority') return !!(prof.priority || prof.admin);
    return true;
  };
  const programmes = (k, from, to) => {
    const it = cat().get(k);
    if (!it || !it.epg) return [];
    const sh = chanShift(it);
    return epg.range(it.epg, from - sh, to - sh).map((x) => ({ s: x.s + sh, e: x.e + sh, t: x.t, st: x.st || '', ep: x.ep || '', d: x.d || '' }));
  };

  const dvr = new Dvr(D, {
    ffmpeg: () => ({ bin: media.ffmpegBin, available: media.available, netArgs: (input, headers) => media._netArgs(input, { headers }) }),
    ready: () => !(deps.starting && deps.starting()) && cat().items.length > 0,
    source: (k) => {
      const it = cat().get(k);
      if (!isChannel(it)) return null;
      const src = inputOf(it, -1);
      return src && !src.local ? { input: src.input, headers: src.headers || {}, list: srcList(it, -1), name: it.n } : null;
    },
    programmes,
    vcodec: async (file) => ((await media.probe(file)) || {}).vcodec || '',
    allowed: (pid) => allowedProfile(accounts.profile(pid)),
    // (Its limits as they are now. Not its languages: those are what it likes to see listed, not what it may watch. And
    // the parental PIN only for a kids profile, which can't ever enter it: someone else did when they chose to record.)
    mayWatch: (pid, k) => {
      const prof = accounts.profile(pid), it = cat().get(k), ov = deps.overrides;
      if (!prof || !it) return true; // (said elsewhere)
      if (prof.kids && ov && ov.hasLocks && ov.isLocked(it, (x) => cat().get(x))) return false;
      return !!cat().visible({ ...prof, langs: [], unknownLang: true }, k);
    },
    connFree: (k, recId, without) => {
      const it = cat().get(k);
      if (!it) return false;
      const limit = connLimit(it, -1);
      const lid = srcList(it, -1);
      if (!limit) { if (deps.held) deps.held.giveWay(lid, 0, 1); return true; } // (a check of its channels stops all the same)
      const users = (listUsage().get(lid) || []).filter((c) => !c.bg && c.id !== connId(recId) && !(without && c.id === connId(without)));
      // (The stream relay's connections beyond the one its films count as, once server.js passes relayExtra.)
      const used = users.length + (deps.relayExtra ? deps.relayExtra(lid) || 0 : 0);
      if (used >= limit) return false;
      // (Pictures over a seek bar, subtitles being read, a download: they stop for a programme that is only on once —
      // it was started beside them, one connection too many. 3.0.10: lib/held.js)
      if (deps.held) deps.held.giveWay(lid, limit, used + 1);
      return true;
    },
    // (Watched to the end by its own profile — where a film counts as watched: lib/userdata.js.)
    watchedAt: (pid, id) => { if (!userdata) return 0; const x = userdata.of(pid).data.progress['rec:' + id]; return x && x.w ? x.at || 1 : 0; },
    // (A full disk: the admins hear of it too — it's theirs to make room, whoever's recording it is.)
    notify: (pid, r, what) => { for (const c of hub.conns) if (c.pid === pid || (what === 'full' && (accounts.profile(c.pid) || {}).admin)) hub.send(c, 'dvr', { what, id: r.id, t: r.t, err: r.err || '' }); },
  });

  // ------------------------------------------------------------ links into the rest of the server
  // Running recordings are "viewers" of their channel (they hold a provider connection; nobody can bump them).
  hooks.dvrConns = () => dvr.running().map((r) => ({ id: connId(r.id), pid: r.pid, deviceName: 'Recording', playing: { k: r.k, n: r.t, at: r.started }, rec: true }));
  // "rec:<id>": a finished recording, played like the server's own files.
  hooks.dvrItem = (prof, k) => {
    const r = dvr.find(k.slice(4));
    if (!r || (r.pid !== prof.id && !prof.admin)) throw new HttpError(404, 'That recording isn’t here any more.');
    if (r.state !== 'done') throw new HttpError(409, 'It’s still being recorded.');
    return { k, t: 'movie', n: r.t, u: `local:dvr:${r.id}`, loc: { list: 'dvr', id: r.id }, src: '', g: 'Recordings' };
  };
  hooks.dvrRenamed = (map) => dvr.migrateKeys(map);
  // A recording's file: only for its own profile (and the admin).
  hooks.dvrOwnerOk = (prof, id) => { const r = dvr.find(id); return !!r && !!prof && (prof.admin || r.pid === prof.id); };
  // The server stopping or restarting (any way): end the recorders, which carry on after the restart.
  process.on('exit', () => dvr.stop());
  const libraryItem = lists.libraryItem.bind(lists);
  lists.libraryItem = (listId, id) => (listId === 'dvr' ? dvr.fileOf(id) : libraryItem(listId, id));

  // ------------------------------------------------------------ what devices see
  const canRecord = (prof) => {
    if (allowedProfile(prof)) return;
    throw new HttpError(403, dvr.cfg.access === 'off' ? 'Recording is turned off (Admin → DVR).' : 'Only priority profiles can record (Admin → DVR).');
  };
  const nameOf = (pid) => (accounts.profile(pid) || {}).name || '';
  const listFor = (prof) => {
    const recs = prof.admin ? dvr.store.data.recs : dvr.of(prof.id);
    return recs.filter((r) => r.state !== 'cancelled' && r.state !== 'skipped').map((r) => ({ ...dvr.view(r), who: r.pid !== prof.id ? nameOf(r.pid) : '' }));
  };
  const channelOf = (ctx, k) => {
    const it = deps.item(ctx, String(k || ''));
    if (!isChannel(it)) throw new HttpError(400, 'Only TV and radio channels can be recorded.');
    return it;
  };

  // (3.0.9: the profile's other devices — and its own, when the admin changes something of it: a programme set to record
  // on the phone wasn't marked in the TV's guide, nor one cancelled there, until the page was loaded again.)
  const changed = (ctx, pid) => hub.toProfile(pid, 'dvr', { what: 'changed' }, ctx.conn);
  const ownerOf = (id) => { const r = dvr.find(id) || dvr.store.data.rules.find((x) => x.id === id); return r ? r.pid : ''; };
  route('GET', '/api/dvr', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const rules = (prof.admin ? dvr.store.data.rules : dvr.rulesOf(prof.id)).map((x) => ({ id: x.id, k: x.k, ch: x.ch, t: x.t, keepN: x.keepN || 0, who: x.pid !== prof.id ? nameOf(x.pid) : '' }));
    return { can: allowedProfile(prof), access: dvr.cfg.access, ffmpeg: media.available, recs: listFor(prof), rules, pre: dvr.cfg.pre, post: dvr.cfg.post };
  });
  // Record one programme: { k, s, e, t, st?, ep?, d? } (times as the device shows them).
  route('POST', '/api/dvr/record', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    canRecord(prof);
    media.requireFfmpeg();
    const b = obj(await readJSON(req));
    const it = channelOf(ctx, b.k);
    const r = dvr.add(prof.id, { k: it.k, ch: it.n, s: b.s, e: b.e, t: b.t, st: b.st, ep: b.ep, d: b.d });
    changed(ctx, prof.id);
    return dvr.view(r);
  });
  // Record what's on now (until it ends; an hour when the channel has no guide).
  route('POST', '/api/dvr/now', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    canRecord(prof);
    media.requireFfmpeg();
    const b = obj(await readJSON(req));
    const it = channelOf(ctx, b.k);
    // Already recording this channel (the guide may have moved the programme's times since): that one.
    // (Or waiting for a free connection, or for its stream to come back: asking again added another recording of it
    // each time — from "now", so not seen as the same — and each then took a connection of its own once one was free.)
    // (Not one in its end padding: the programme before, which ended already — "Record this" then recorded nothing.)
    const now = Date.now();
    const on = dvr.store.data.recs.find((r) => (r.state === 'recording' || r.state === 'waiting') && r.k === it.k && r.pid === prof.id && r.e > now);
    if (on) return dvr.view(on);
    const cur = programmes(it.k, now - 1000, now + 1000).find((x) => x.s <= now && x.e > now);
    const mins = Math.max(5, Math.min(720, Number(b.minutes) || 60));
    // (Guide entries of a whole day, or that began long ago: record from now, for at most 12 hours.)
    const s0 = cur && (cur.e - cur.s > 12 * 3600e3 - 60e3 || now - cur.s > 6 * 3600e3) ? now : cur && cur.s;
    const r = cur
      ? dvr.add(prof.id, { k: it.k, ch: it.n, s: s0, e: Math.min(cur.e, s0 + 12 * 3600e3 - 60e3), t: cur.t, st: cur.st, ep: cur.ep, d: cur.d })
      : dvr.add(prof.id, { k: it.k, ch: it.n, s: now, e: now + mins * 60e3, t: it.n });
    changed(ctx, prof.id);
    return dvr.view(r);
  });
  // Record every episode: { k, t }.
  route('POST', '/api/dvr/series', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    canRecord(prof);
    media.requireFfmpeg();
    const b = obj(await readJSON(req));
    const it = channelOf(ctx, b.k);
    const rule = dvr.addRule(prof.id, { k: it.k, ch: it.n, t: b.t });
    changed(ctx, prof.id);
    return { id: rule.id, k: rule.k, ch: rule.ch, t: rule.t, recs: listFor(prof).filter((r) => r.rule === rule.id).length };
  });
  route('PUT', '/api/dvr/rules/:id', async (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const b = obj(await readJSON(req)); const x = dvr.setRule(prof.id, p.id, b && typeof b === 'object' ? b : {}, !!prof.admin); changed(ctx, x.pid); return { id: x.id, keepN: x.keepN || 0 }; });
  route('DELETE', '/api/dvr/rules/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx), own = ownerOf(p.id); dvr.removeRule(prof.id, p.id, !!prof.admin); changed(ctx, own); return { ok: true }; });
  route('POST', '/api/dvr/:id/stop', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const r = dvr.stopNow(prof.id, p.id, !!prof.admin); changed(ctx, r.pid); return dvr.view(r); });
  route('PUT', '/api/dvr/:id', async (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const b = obj(await readJSON(req)); const r = dvr.setKeep(prof.id, p.id, !!b.keep, !!prof.admin); changed(ctx, r.pid); return dvr.view(r); });
  route('DELETE', '/api/dvr/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx), own = ownerOf(p.id); dvr.remove(prof.id, p.id, !!prof.admin); changed(ctx, own); return { ok: true }; });

  // ------------------------------------------------------------ Admin → DVR
  const adminView = () => ({ config: dvr.cfg, defaultDir: require('path').join(D, 'recordings'), usage: dvr.usage(), ffmpeg: media.available, running: dvr.running().length, scheduled: dvr.store.data.recs.filter((r) => r.state === 'scheduled' || r.state === 'waiting').length });
  route('GET', '/api/admin/dvr', (req, res, p, q, ctx) => { requireAdmin(ctx); return adminView(); });
  route('PUT', '/api/admin/dvr', async (req, res, p, q, ctx) => { requireAdmin(ctx); dvr.setConfig(await readJSON(req)); return adminView(); });

  return { dvr };
};
