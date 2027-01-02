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
  const { route, requireProfile, requireAdmin, readJSON, D, epg, chanShift, inputOf, srcList, connLimit, listUsage, accounts, hub, media, lists, hooks, userdata, working = (it) => it, firstCopy = () => -1, allOver = () => '' } = deps;
  const cat = () => deps.catalog();
  const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)
  // (Not a channel of one's own, which is films and episodes one after another and has no stream: it kept trying for the
  // whole hour and had recorded nothing. 3.4.0)
  const isChannel = (it) => !!it && (it.t === 'live' || it.t === 'radio') && !/^mych:/.test(it.u || '');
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

  // The copies of a channel a recording can be made from, one for each list, in the order they're worth trying (server.js
  // appCopies): a list with a connection free first. r.from: the list that one was chosen from. (3.4.0)
  const copies = (k) => {
    const own = cat().get(k), seen = new Set();
    if (!isChannel(own)) return [];
    return (deps.appCopies ? deps.appCopies(null, own) : [{ it: working(own) }]).map((c) => ({ it: c.it, l: srcList(c.it, -1) })).filter((c) => !seen.has(c.l) && seen.add(c.l));
  };
  const copyFrom = (k, from) => { const l = copies(k); return (from && l.find((c) => c.l === from)) || l[0] || null; };
  /** How many connections of that copy's list others use; recId: this recording's own isn't counted, nor that of `without`. */
  const usedBy = (l, recId, without) => (listUsage().get(l) || []).filter((c) => !c.bg && c.id !== connId(recId) && !(without && c.id === connId(without))).length
    // (The stream relay's connections beyond the one its films count as, once server.js passes relayExtra.)
    + (deps.relayExtra ? deps.relayExtra(l) || 0 : 0);
  const unlucky = new Map(); // recording → the lists nothing came from
  const dvr = new Dvr(D, {
    ffmpeg: () => ({ bin: media.ffmpegBin, available: media.available, netArgs: (input, headers) => media._netArgs(input, { headers }) }),
    ready: () => !(deps.starting && deps.starting()) && cat().items.length > 0,
    choose: (r, some, without) => {
      const l = copies(r.k), bad = unlucky.get(r.id) || new Set();
      if (some && r.from && l.some((c) => c.l === r.from)) return r.from;
      const free = (c) => { const n = connLimit(c.it, -1); return !n || usedBy(c.l, r.id, without) < n; };
      const c = l.find((x) => !bad.has(x.l) && free(x)) || l.find(free) || l[0];
      return c ? c.l : '';
    },
    failed: (r) => {
      const bad = unlucky.get(r.id) || new Set();
      bad.add(r.from);
      if (copies(r.k).every((c) => bad.has(c.l))) bad.clear(); // (all of them: from the first again)
      unlucky.set(r.id, bad);
      if (unlucky.size > 200) unlucky.delete(unlucky.keys().next().value);
    },
    source: (k, from) => {
      const c = copyFrom(k, from);
      if (!c) return null;
      const it = c.it, src = inputOf(it, -1);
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
    // (None of the channel's accounts works any more: said, rather than waiting for a connection that wouldn't help. 3.3.0)
    over: (k) => { const it = cat().get(k); return it && allOver(it); },
    connFree: (k, recId, without, from) => {
      const c = copyFrom(k, from);
      if (!c) return false;
      const limit = connLimit(c.it, -1), lid = c.l;
      if (!limit) { if (deps.held) deps.held.giveWay(lid, 0, 1); return true; } // (a check of its channels stops all the same)
      const used = usedBy(lid, recId, without);
      if (used >= limit) return false;
      // (Pictures over a seek bar, subtitles being read, a download: they stop for a programme that is only on once —
      // it was started beside them, one connection too many. 3.0.10: lib/held.js)
      if (deps.held) deps.held.giveWay(lid, limit, used + 1);
      return true;
    },
    limitsOf: (r) => copies(r.k).filter((c) => r.state !== 'recording' || !r.from || c.l === r.from).map((c) => ({ list: c.l, limit: connLimit(c.it, -1) })),
    // (Watched to the end by its own profile — where a film counts as watched: lib/userdata.js.)
    watchedAt: (pid, id) => { if (!userdata) return 0; const x = userdata.of(pid).data.progress['rec:' + id]; return x && x.w ? x.at || 1 : 0; },
    // (A full disk: the admins hear of it too — it's theirs to make room, whoever's recording it is.)
    notify: (pid, r, what) => { if (what === 'done') setTimeout(pictures, 1000).unref();
      if (deps.tellHooks && (what === 'done' || what === 'failed')) deps.tellHooks(what === 'done' ? 'recording.finished' : 'recording.failed', pid, { title: r.t, channel: r.ch || '', ...(what === 'failed' ? { error: r.err || '' } : null) });
      for (const c of hub.conns) if (c.pid === pid || (what === 'full' && (accounts.profile(c.pid) || {}).admin)) hub.send(c, 'dvr', { what, id: r.id, t: r.t, err: r.err || '' }); },
  });

  // ------------------------------------------------------------ links into the rest of the server
  // Running recordings are "viewers" of their channel (they hold a provider connection; nobody can bump them).
  // (Which copy that is. Not by `copies`: that asks who's using what, which asks this.)
  const altOf = (it, from) => { const i = !it || !from || it.src === from ? -1 : (it.alts || []).findIndex((a) => a.l === from); return it && from && (it.src === from || i >= 0) ? i : firstCopy(it); };
  // (Two that are recorded from one stream: one.)
  hooks.dvrConns = () => dvr.running().filter((r) => !dvr.rides(r)).map((r) => ({ id: connId(r.id), pid: r.pid, deviceName: 'Recording', playing: { k: r.k, n: r.t, at: r.started, alt: altOf(cat().get(r.k), r.from) }, rec: true }));
  // "rec:<id>": a finished recording, played like the server's own files.
  hooks.dvrItem = (prof, k) => {
    const r = dvr.find(k.slice(4));
    if (!r || (r.pid !== prof.id && !prof.admin) || r.state === 'deleted') throw new HttpError(404, 'That recording isn’t here any more.');
    // (While it's still being recorded: what there is so far, going on as it's recorded. No connection of its own. 3.2.0)
    const g = dvr.growing(r);
    if (!g && r.state !== 'done') throw new HttpError(409, r.state === 'saving' ? 'It’s being saved. Try again in a moment.' : 'It’s still being recorded.');
    if (g) return { k, t: 'movie', n: r.t, u: `local:dvr:${r.id}`, loc: { list: 'dvr', id: r.id }, src: '', g: 'Recordings', d: Math.round(g.secs), growing: true };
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
  // (Whose the other one is, isn't said: its name only when it's this profile's own, or for the admin.)
  const viewOf = (prof, r, clash) => {
    const c = clash.get(r.id), other = c && dvr.store.data.recs.find((x) => x.t === c.with && x.pid === prof.id);
    return { ...dvr.view(r), who: r.pid !== prof.id ? nameOf(r.pid) : '', ...(c ? { clash: { from: c.from, limit: c.limit, with: other || prof.admin ? c.with : '' } } : {}) };
  };
  const listFor = (prof) => {
    const recs = prof.admin ? dvr.store.data.recs : dvr.of(prof.id), clash = dvr.clashes();
    return recs.filter((r) => r.state !== 'cancelled' && r.state !== 'skipped' && r.state !== 'deleted').map((r) => viewOf(prof, r, clash));
  };

  /**
   * A picture out of each recording, for its page (3.2.0): made once it's saved, and for the ones already here the first
   * time they're looked at; one at a time, out of the way of what's being watched. The devices are told when there are new.
   */
  let drawing = false;
  const pictures = async () => {
    if (drawing || !media.available) return;
    drawing = true;
    const told = new Set();
    try {
      for (let r; (r = dvr.store.data.recs.find((x) => x.state === 'done' && x.pic === undefined && x.file));) {
        r.pic = 0;
        const secs = Math.max(0, (r.ended && r.started ? r.ended - r.started : r.e - r.s) / 1000);
        // (Past the opening and the adverts before it; a recording cut short has less than its programme's time.)
        for (const at of [secs * 0.35, 240, 45, 3]) { try { await media.thumbnail(r.file, dvr.picFile(r), at); r.pic = 1; break; } catch {} }
        if (r.state === 'cancelled') { try { require('fs').unlinkSync(dvr.picFile(r)); } catch {} }
        told.add(r.pid);
      }
    } finally { drawing = false; }
    if (told.size) { dvr.save(); for (const c of hub.conns) if (told.has(c.pid) || (accounts.profile(c.pid) || {}).admin) hub.send(c, 'dvr', { what: 'changed' }); }
  };
  const channelOf = (ctx, k) => {
    const it = deps.item(ctx, String(k || ''));
    if (!isChannel(it)) throw new HttpError(400, 'Only TV and radio channels can be recorded.');
    return it;
  };

  // (A child: not a programme for grown-ups that a children's channel shows at night, which isn't played there either. 3.2.0)
  const forThem = (prof, it, s, e) => {
    if (!prof.kids || !cat().grownOn || !(s > 0 && e > s) || e - s > 86400e3) return;
    const l = programmes(it.k, s - 12 * 3600e3, e + 12 * 3600e3), g = cat().grownOn(prof, it, l);
    if (g && l.some((x) => g.has(x) && x.e > s + 60e3 && x.s < e - 60e3)) throw new HttpError(403, 'That isn’t for a children’s profile.');
  };

  // (3.0.9: the profile's other devices — and its own, when the admin changes something of it: a programme set to record
  // on the phone wasn't marked in the TV's guide, nor one cancelled there, until the page was loaded again.)
  const changed = (ctx, pid) => hub.toProfile(pid, 'dvr', { what: 'changed' }, ctx.conn);
  const ownerOf = (id) => { const r = dvr.find(id) || dvr.store.data.rules.find((x) => x.id === id); return r ? r.pid : ''; };
  route('GET', '/api/dvr', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const rules = (prof.admin ? dvr.store.data.rules : dvr.rulesOf(prof.id)).map((x) => ({ id: x.id, k: x.k, ch: x.ch, t: x.t, keepN: x.keepN || 0, who: x.pid !== prof.id ? nameOf(x.pid) : '' }));
    if (dvr.store.data.recs.some((r) => r.state === 'done' && r.pic === undefined && r.file)) setTimeout(pictures, 300).unref();
    // (Somebody looks at one that waits for a connection, maybe having just let go of theirs: tried now, not at the next round.)
    if (dvr.store.data.recs.some((r) => r.state === 'waiting' && !r.parts && r.pid === prof.id)) dvr.tick().catch(() => {});
    return { can: allowedProfile(prof), access: dvr.cfg.access, ffmpeg: media.available, recs: listFor(prof), rules, pre: dvr.cfg.pre, post: dvr.cfg.post, space: dvr.space() };
  });
  route('GET', '/api/dvr/:id/pic', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx), r = dvr.find(p.id);
    if (!r || (r.pid !== prof.id && !prof.admin) || !r.pic) throw new HttpError(404, 'No picture');
    deps.serveFile(req, res, dvr.picFile(r), { type: 'image/jpeg', cache: 'private, max-age=604800' });
  });
  // Several taken away at once ("the ones I've seen"), and put back: { ids }.
  route('POST', '/api/dvr/trash', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx), b = obj(await readJSON(req)), ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 500).map(String), back = [], own = new Set();
    for (const id of ids) { own.add(ownerOf(id)); try { if (dvr.trash(prof.id, id, !!prof.admin)) back.push(id); } catch (e) { if (ids.length === 1) throw e; } }
    for (const pid of own) if (pid) changed(ctx, pid);
    return { back };
  });
  route('POST', '/api/dvr/restore', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx), b = obj(await readJSON(req)), ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 500).map(String), own = new Set();
    let n = 0;
    for (const id of ids) { try { own.add(dvr.restore(prof.id, id, !!prof.admin).pid); n++; } catch {} }
    if (ids.length && !n) throw new HttpError(404, 'That recording isn’t here any more.');
    for (const pid of own) changed(ctx, pid);
    return { n };
  });
  route('POST', '/api/dvr/rules/:id/restore', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const x = dvr.restoreRule(prof.id, p.id, !!prof.admin); changed(ctx, x.pid); return { id: x.id }; });
  // Record one programme: { k, s, e, t, st?, ep?, d? } (times as the device shows them).
  route('POST', '/api/dvr/record', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    canRecord(prof);
    media.requireFfmpeg();
    const b = obj(await readJSON(req));
    const it = channelOf(ctx, b.k);
    forThem(prof, it, Number(b.s), Number(b.e));
    const r = dvr.add(prof.id, { k: it.k, ch: it.n, s: b.s, e: b.e, t: b.t, st: b.st, ep: b.ep, d: b.d, m: typeof b.m === 'string' && (cat().get(b.m) || {}).t === 'movie' ? b.m : '' });
    changed(ctx, prof.id);
    return viewOf(prof, r, dvr.clashes());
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
    forThem(prof, it, now, cur ? Math.min(cur.e, now + 12 * 3600e3) : now + mins * 60e3);
    // (Guide entries of a whole day, or that began long ago: record from now, for at most 12 hours.)
    const s0 = cur && (cur.e - cur.s > 12 * 3600e3 - 60e3 || now - cur.s > 6 * 3600e3) ? now : cur && cur.s;
    const r = cur
      ? dvr.add(prof.id, { k: it.k, ch: it.n, s: s0, e: Math.min(cur.e, s0 + 12 * 3600e3 - 60e3), t: cur.t, st: cur.st, ep: cur.ep, d: cur.d })
      : dvr.add(prof.id, { k: it.k, ch: it.n, s: now, e: now + mins * 60e3, t: it.n });
    changed(ctx, prof.id);
    return viewOf(prof, r, dvr.clashes());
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
  route('PUT', '/api/dvr/:id', async (req, res, p, q, ctx) => { const prof = requireProfile(ctx); const b = obj(await readJSON(req)); const r = b && b.more !== undefined ? dvr.setMore(prof.id, p.id, b.more, !!prof.admin) : dvr.setKeep(prof.id, p.id, !!b.keep, !!prof.admin); changed(ctx, r.pid); return dvr.view(r); });
  route('DELETE', '/api/dvr/:id', (req, res, p, q, ctx) => { const prof = requireProfile(ctx), own = ownerOf(p.id); dvr.remove(prof.id, p.id, !!prof.admin); changed(ctx, own); return { ok: true }; });

  // ------------------------------------------------------------ Admin → DVR
  const adminView = () => ({ config: dvr.cfg, defaultDir: require('path').join(D, 'recordings'), usage: dvr.usage(), ffmpeg: media.available, running: dvr.running().length, scheduled: dvr.store.data.recs.filter((r) => r.state === 'scheduled' || r.state === 'waiting').length });
  route('GET', '/api/admin/dvr', (req, res, p, q, ctx) => { requireAdmin(ctx); return adminView(); });
  route('PUT', '/api/admin/dvr', async (req, res, p, q, ctx) => { requireAdmin(ctx); dvr.setConfig(await readJSON(req)); return adminView(); });

  return { dvr };
};
