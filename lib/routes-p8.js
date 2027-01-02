'use strict';
/**
 * Following teams and competitions (Events on Home and in On later, automatic reminders) and event / PPV channels
 * (listings made from their names). Registered from server.js with one line; everything it needs is passed in.
 *
 * Data: data/follow.json — per profile what it follows and its reminder switches, the games already given an
 * automatic reminder (so one that was removed isn't added again), and the admin's "hide empty event channels".
 */
const path = require('path');
const { JsonFile } = require('./store');
const { EventGuide, stampZoneSteps, stampZoneFor } = require('./events');
const { SportsIndex, aboutProgramme, nk, teamsOf, teamCanon, HD } = require('./follow');
const chanfame = require('./chanfame');
const { log } = require('./util');
const turns = require('./turns');

const DEFAULT = { p: {}, auto: {}, admin: { hideEmptyEvents: true } };
const MAX = 100;
const tick = () => turns.back();
/** Runs a generator to its end, 20 ms at a time, letting requests through in between: a promise of what it returns. */
const inSlices = async (g) => {
  for (;;) {
    const end = Date.now() + 20;
    let r;
    while (!(r = g.next()).done && Date.now() < end);
    if (r.done) return r.value;
    await tick();
  }
};
const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)

module.exports = function routesP8({ route, requireProfile, requireAdmin, readJSON, HttpError, D, catalog: cat, epg, lists, userdata, accounts, hub, overrides, chanShift, nowCache, areaOff, isDown = () => false }) {
  const store = new JsonFile(path.join(D, 'follow.json'), DEFAULT);
  // A profile removed: what it followed and its automatic reminders' record go too (they stayed in follow.json for good).
  if (userdata && userdata.remove) {
    const remove = userdata.remove.bind(userdata);
    userdata.remove = (pid) => { remove(pid); if (store.data.p[pid] || store.data.auto[pid]) { delete store.data.p[pid]; delete store.data.auto[pid]; store.save(); } };
  }
  const guide = new EventGuide();
  const names = new JsonFile(path.join(D, 'event-names.json'), { m: {} }, { delay: 5000, background: true }); // (see EventGuide.names)
  for (const [n, x] of Object.entries(names.data.m || {})) if (x && x.s && x.at) guide.names.set(n, x);
  const keepNames = () => { names.data.m = Object.fromEntries(guide.names); names.data.g = Object.fromEntries(index.first); names.save(); }; // (g: when two sides last played: SportsIndex.first)
  const index = new SportsIndex();
  for (const [k, t] of Object.entries(names.data.g || {})) if (t > 0) index.first.set(k, t);

  // ------------------------------------------------------------ event channels → listings
  let evSeen = '', evAt = 0, evAhead = null;
  const evLearnt = {};
  /** Reads the event channels' names again (after a list refresh, and every 15 minutes for "Sat 20:00"-style names). */
  // ahead: the entries of a catalogue being put together, just before its channels are linked to the guide (3.0.10): the
  // events a refreshed list's new names tell of had no listings, and channels no game, until the names were next looked
  // at, up to half a minute later — and their links then made another version of the catalogue, which every device
  // loaded all of a second time.
  function refreshEvents(force) {
    const g = refreshSteps(force);
    let r;
    while (!(r = g.next()).done);
    return r.value;
  }
  /**
   * The same in slices, letting requests through in between. (3.0.12: with 10,000 event channels the server didn't answer
   * for 2 to 6 s while their names were read, every 15 minutes, day and night, and at the end of every build. Nothing
   * is put in place before all of them are read.)
   */
  function refreshSoon(force) {
    if (evGoing) return evSoon || Promise.resolve(false); // (being done, here or by a build)
    evSoon = inSlices(refreshSteps(force)).finally(() => { evSoon = null; });
    return evSoon;
  }
  // (One at a time: a build's, whose names are newer, or one that can't wait takes the place of one being done in slices.)
  let evGoing = null, evSoon = null, evDone = 0, evAheadAt = 0;
  function* refreshSteps(force, ahead) {
    if (evGoing && evGoing.ahead && !ahead) return false;
    const c = cat();
    if (!ahead && (!c || !c.items || !c.items.length)) return false;
    // (3.0.12: a build has read its new names, and its catalogue is in place in a few seconds: the old one's names, read in
    // between, took their events away again — and brought every device a second new version half a minute later.)
    if (!ahead && evAheadAt && c._building && Date.now() - evAheadAt < 5 * 60e3) return false;
    const all = lists.all();
    const base = String(c.version).split('.')[0] + JSON.stringify(all.map((l) => [l.id, l.evTz || l.tz || '']));
    if (!force && base === evSeen && Date.now() - evAt < 15 * 60e3) return false;
    const me = evGoing = { ahead: !!ahead };
    try { return yield* readEvents(c, all, base, ahead, me); } finally { if (evGoing === me) { evGoing = null; evDone = Date.now(); evAheadAt = ahead ? evDone : 0; } }
  }
  function* readEvents(c, all, base, ahead, me) {
    evSeen = ahead ? '' : base; evAt = Date.now(); // (ahead: looked at again on the finished one, which finds nothing new)
    const items = ahead || c.items;
    // (Overtaken, or another catalogue in place by now: that one's names are read next, half a minute from here at most.)
    const late = () => { if (evGoing === me && (ahead || c.items === items)) return false; if (evGoing === me) evSeen = ''; return true; };
    const bySrc = new Map();
    let n = 0;
    for (const it of items) { if ((++n & 4095) === 0) yield; if (it.rn) { let a = bySrc.get(it.src); if (!a) bySrc.set(it.src, (a = [])); a.push(it); } }
    // The zone the admin chose for a list's event times; otherwise the one its names show they're written in
    // (lib/events.js stampZone), then the provider's own.
    const chans = [];
    for (const l of all) {
      const a = bySrc.get(l.id);
      if (!a) continue;
      const zones = l.evTz ? null : yield* stampZoneSteps(a.map((it) => it.rn));
      const sig = zones ? JSON.stringify([...zones]) : '';
      if (zones && zones.size && evLearnt[l.id] !== sig) { evLearnt[l.id] = sig; log(`Event channels: ${l.name || l.id} writes its times in ${[...zones].map(([t, z]) => `UTC${z}${t === '*' ? '' : ` (${t || 'no country'})`}`).join(', ')}`); }
      for (const it of a) { if ((++n & 255) === 0) yield; const own = l.evTz || stampZoneFor(it.rn, zones); chans.push({ k: it.k, n: it.rn, tz: own || l.tz || '', sure: !!own }); }
      if (late()) return false;
    }
    const g = guide.steps(chans);
    let r;
    while (!(r = g.next()).done) { yield; if (late()) return false; }
    const changed = r.value;
    if (guide.namesNew) { guide.namesNew = false; keepNames(); }
    // (Over by what's known of its name from before: said so on its channel, and it's among those with nothing on. 3.4.0)
    if (ahead || changed) for (const it of items) { if ((++n & 4095) === 0) yield; if (it.rn && !it.evs && it.t === 'live') { const e = guide.info.get(it.k); if (e && e.ended) it.evs = 'ended'; } }
    if (ahead) { if (changed) { epg.virtual = new Map(guide.map); evAhead = ahead; if (nowCache) nowCache.clear(); } return changed; } // (linked by the build itself)
    const undone = evAhead && evAhead !== c.items; // (that build came to nothing, or another took its place)
    evAhead = null;
    if (changed || undone || (chans.length && !epg.virtual.size)) {
      epg.setVirtual(new Map(guide.map)); // (relinks the channels; devices hear about it if the links changed)
      if (nowCache) nowCache.clear();
    }
    return changed;
  }

  // ------------------------------------------------------------ the sports index
  let idxSig = '', building = null, lastIdx = null;
  const indexSig = () => { const c = cat(); return `${c ? c.version : ''}|${guide.version}`; };
  let idxDone = 0, idxSaid = 0;
  function rebuildIndex(force) {
    if (building) return building;
    const c = cat();
    if (!c || !c.items) return Promise.resolve();
    const sig = indexSig();
    // Once per guide or list update (and every 30 minutes, as the window moves on), never per request.
    if (!force && sig === idxSig && epg.idx === lastIdx && Date.now() - index.builtAt < 30 * 60e3) return Promise.resolve();
    idxSig = sig; lastIdx = epg.idx;
    const steps = function* () {
      const chans = [];
      let n = 0;
      for (const it of c.items) {
        if ((++n & 4095) === 0) yield;
        if (it.t !== 'live' || !it.epg) continue;
        const sh = chanShift(it);
        chans.push({ it, list: (from, to) => (sh ? epg.range(it.epg, from - sh, to - sh).map((p) => ({ ...p, s: p.s + sh, e: p.e + sh, o: p })) : epg.range(it.epg, from, to)) });
      }
      yield* index.build(chans);
    };
    const t0 = Date.now();
    // (A breath every 20 ms, not every 2,000 channels: those, three days of programmes each, took up to 0.7 s.)
    building = inSlices(steps()).then(() => { if (index.firstNew) { index.firstNew = false; keepNames(); } if (nowCache) nowCache.clear(); }).then(() => {
      // (Said once every six hours, or when it took long: made again every quarter of an hour, it was four lines in ten of a log somebody reads to find what's wrong. 3.4.0)
      const ms = Date.now() - t0;
      if (ms > 10e3 || Date.now() - idxSaid > 6 * 3600e3) { idxSaid = Date.now(); log(`Sports index: ${index.games.length} games, ${index.teams.size} teams in ${ms} ms`); }
    })
      .catch((e) => log('Sports index:', e.message)).finally(() => { building = null; idxDone = Date.now(); });
    return building.then(() => moveReminders()).catch((e) => log('Reminders:', e.message)).then(() => autoAll()).finally(() => { idxDone = Date.now(); });
  }

  // ------------------------------------------------------------ what a profile follows
  const conf = (pid) => {
    const o = store.data.p[pid] || {};
    return { teams: Array.isArray(o.teams) ? o.teams : [], comps: Array.isArray(o.comps) ? o.comps : [], auto: o.auto !== false, sw: !!o.sw };
  };
  const cleanNames = (a) => {
    const out = [], seen = new Set();
    for (const x of Array.isArray(a) ? a : []) {
      const n = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const k = nk(n);
      if (k && !seen.has(k)) { seen.add(k); out.push(n); }
    }
    return out.slice(0, MAX);
  };

  /** The best channel for a game that this profile can watch: one it's allowed; one people here know (3.2.0), HD, then its favourites. */
  function bestChannel(g, prof, f, favs, hidden, now = Date.now()) {
    const c = cat();
    let best = null, bs = -100, n = 0;
    const here = new RegExp(`^\\s*\\|?\\s*${{ US: 'USA?', UK: '(?:UK|GB)' }[chanfame.region()] || chanfame.region()}\\b`); // (of a provider's numbered ones, this country's: "US (PEACOCK 34)" before "AU (STAN 31)". 3.4.0)
    for (const k of g.ks) {
      const it = c.get(k);
      if (SportsIndex.on(g, k)[1] <= now) continue; // (over there already)
      // (Not a channel this profile hid, as everywhere else: Home's Events and its automatic reminders went to it.)
      if (!it || (hidden && hidden.has(k)) || !f.test(it) || (overrides.hasLocks && overrides.isLocked(it))) continue;
      n++;
      const s = (it.rn && here.test(it.rn) ? 0.4 : 0) + (it.hd || HD.test(it.n) ? 2 : 0) + (favs && favs.has(k) ? 1 : 0) + (it.rn ? 0 : 0.5) + (it.rn ? 0 : ((chanfame.of(it) || { fm: 0 }).fm) / 12);
      const w = isDown(k) ? s - 50 : s; // (3.4.0: one that hasn't played lately only when no other has it)
      if (w > bs) { bs = w; best = it; }
    }
    if (!best) return null;
    const [s, e] = SportsIndex.on(g, best.k);
    return { it: best, n, s, e };
  }

  /** For a search: the games of the team or competition typed ({ games, sport: its name }), or {}. */
  function gamesNamed(prof, q) {
    if (areaOff && areaOff('follow')) return {};
    const fo = index.named(q);
    if (!fo) return {};
    const games = eventsFor(prof, { hours: 72, fo }).slice(0, 24);
    return games.length ? { games, sport: fo.teams[0] || fo.comps[0], sure: fo.sure } : {};
  }

  function eventsFor(prof, { hours = 72, fo = conf(prof.id) } = {}) {
    if (!fo.teams.length && !fo.comps.length) return [];
    const c = cat();
    const f = c.filterFor(prof);
    let favs = null, hidden = null;
    try { const ud = userdata.of(prof.id).data; favs = new Set(ud.favs || []); hidden = new Set(ud.hidden || []); } catch {}
    const now = Date.now();
    const out = [];
    for (const { g, why, team } of index.matching(fo, { now, until: now + hours * 3600e3 })) {
      const ch = bestChannel(g, prof, f, favs, hidden);
      if (!ch) continue;
      const o = { id: g.id, s: ch.s, e: ch.e, t: g.t, k: ch.it.k, why, live: ch.s <= now };
      if (!g.lv) o.old = 1; // (nobody says it's live: it may be an old one)
      if (g.st) o.st = g.st;
      if (g.lg) o.lg = g.lg;
      if (team) o.team = 1;
      if (ch.n > 1) o.also = ch.n - 1;
      out.push(o);
      if (out.length >= 200) break;
    }
    // On now first, then by start time.
    out.sort((a, b) => (b.live - a.live) || a.s - b.s);
    return out;
  }

  // ------------------------------------------------------------ automatic reminders for followed teams' games
  function autoFor(prof) {
    // (No index yet, just after a start: every game would look unfollowed and its reminder be taken away. autoAll runs
    // once the first one is built.)
    if (!index.builtAt) return;
    // (3.0.9: nor while the saved guides are still being read, which takes longer than that first index waits, or without
    // a catalogue: with no games in it, every automatic reminder was taken away after each restart and set again once
    // the guides were in — the ones the person had removed too.)
    if (epg.loaded === false || !(cat() && cat().items && cat().items.length)) return;
    const fo = conf(prof.id);
    const done = store.data.auto[prof.id] || {};
    const now = Date.now();
    let dirty = false, changed = false;
    for (const id of Object.keys(done)) if (done[id].e < now) { delete done[id]; dirty = true; }
    const want = new Map();
    if (fo.auto && fo.teams.length) {
      const c = cat();
      const f = c.filterFor(prof);
      let favs = null, hidden = null;
      try { const ud = userdata.of(prof.id).data; favs = new Set(ud.favs || []); hidden = new Set(ud.hidden || []); } catch {}
      for (const { g } of index.matching(fo, { now, teamsOnly: true, until: now + 48 * 3600e3 })) {
        const ch = bestChannel(g, prof, f, favs, hidden);
        if (ch && ch.s > now + 60e3) want.set(g.id, { g, k: ch.it.k, s: ch.s, e: ch.e });
      }
    }
    let rems = [];
    try { rems = userdata.of(prof.id).data.reminders || []; } catch { return; }
    // (The same game called by another hour, as the guide moved it or another channel has it from earlier: known by that now.
    // 3.4.0: its reminder came back after somebody had taken it away.)
    for (const [id, w] of want) {
      if (done[id]) continue;
      const two = id.split('|')[0], was = id.includes('~') && Object.keys(done).find((o) => !want.has(o) && o.split('|')[0] === two && Math.abs(done[o].s - w.s) <= 3 * 3600e3);
      if (was) { done[id] = done[was]; delete done[was]; dirty = true; }
    }
    // Ones set automatically that no longer fit (unfollowed, or switched off): taken away again.
    for (const [id, d] of Object.entries(done)) {
      // (A game starting within the minute is left out of want above, not unfollowed: its reminder stays.)
      if (want.has(id) || d.s <= now + 60e3) continue;
      if (rems.some((r) => r.a && r.k === d.k && r.s === d.s)) { userdata.reminder(prof.id, { remove: { k: d.k, s: d.s } }); changed = true; }
      delete done[id]; dirty = true;
    }
    for (const [id, w] of want) {
      const d = done[id];
      if (d) { // (already set once: if it was removed since, it stays removed)
        // (3.0.9: the guide moved the game a little — a later kick-off is still the same game — or took it off the channel
        // the reminder is for: the reminder goes along. It came at the old time, or for a channel without the game.)
        // (3.4.0: at the time it has on that channel.)
        const k = w.g.ks.includes(d.k) ? d.k : w.k, [s, e] = k === w.k ? [w.s, w.e] : SportsIndex.on(w.g, k);
        if (d.s === s && d.k === k) continue;
        const r = rems.find((x) => x.a && x.k === d.k && x.s === d.s);
        if (r) {
          userdata.reminder(prof.id, { remove: { k: d.k, s: d.s } });
          userdata.reminder(prof.id, { add: { k, s, e, t: w.g.t, sw: !!r.sw, auto: 1 } });
          changed = true;
        }
        done[id] = { k, s, e };
        dirty = true;
        continue;
      }
      userdata.reminder(prof.id, { add: { k: w.k, s: w.s, e: w.e, t: w.g.t, sw: fo.sw, auto: 1 } });
      done[id] = { k: w.k, s: w.s, e: w.e };
      dirty = changed = true;
    }
    if (dirty) { if (Object.keys(done).length) store.data.auto[prof.id] = done; else delete store.data.auto[prof.id]; store.save(); }
    if (changed) hub.toProfile(prof.id, 'data', { field: 'reminders' });
  }
  // (A breath after each profile: a dozen of them, each with its teams looked for among all there are, in one go.)
  async function autoAll() {
    if (areaOff && areaOff('follow')) return; // (switched off by the admin: no new reminders)
    for (const prof of accounts.profiles.slice()) {
      if (!store.data.p[prof.id] && !store.data.auto[prof.id]) continue;
      await tick();
      if (!accounts.profiles.includes(prof)) continue; // (removed meanwhile)
      try { autoFor(prof); } catch (e) { log('Follow reminders:', e.message); }
    }
  }

  /**
   * Reminders people set themselves go along when the guide moves their programme: the same title on that channel,
   * within an hour and a half. (3.0.10: only followed teams' did. A film put back twenty minutes had its reminder at the
   * old time, and its bell was gone from the guide.) The one still at its time stays: another showing isn't a move.
   */
  const sameGame = (x) => {
    const two = teamsOf(x.t).map((y) => teamCanon(nk(y))).sort().join('~'), t = nk(x.t);
    return index.games.find((g) => Math.abs(g.s - x.s) <= 90 * 60e3 && ((two && g.tm.slice().sort().join('~') === two) || nk(g.t) === t));
  };
  async function moveReminders() {
    const c = cat();
    if (epg.loaded === false || !c || !c.items || !c.items.length) return;
    const now = Date.now(), HALF = 90 * 60e3;
    for (const prof of accounts.profiles.slice()) {
      let rems = [], changed = false;
      await tick();
      if (!accounts.profiles.includes(prof)) continue;
      try { rems = (userdata.of(prof.id).data.reminders || []).slice(); } catch { continue; }
      for (const x of rems) {
        const it = !x.a && x.t && x.s > now ? c.get(x.k) : null;
        if (!it || (!it.epg && !it.rn)) continue;
        const sh = chanShift(it), t = nk(x.t);
        let best = null;
        if (it.epg) for (const p of epg.range(it.epg, x.s - HALF - sh, x.s + HALF + 1 - sh)) {
          if (!t || nk(p.t) !== t || p.e + sh <= now) continue;
          const d = Math.abs(p.s + sh - x.s);
          if (d <= HALF && (!best || d < best.d)) best = { d, s: p.s + sh, e: p.e + sh };
        }
        // (3.4.0: providers put a game on another of their numbered channels from one day to the next: "PPV 03" has another
        // one on now, and the reminder would have said the game was starting there.)
        if (!best && it.rn && index.builtAt) {
          const g = sameGame(x);
          let hid = null; try { hid = new Set(userdata.of(prof.id).data.hidden || []); } catch {}
          const ch = g && bestChannel(g, prof, c.filterFor(prof), null, hid);
          if (!ch || ch.it.k === x.k || rems.some((o) => o.k === ch.it.k && o.s === ch.s)) continue;
          userdata.reminder(prof.id, { remove: { k: x.k, s: x.s } });
          userdata.reminder(prof.id, { add: { k: ch.it.k, s: ch.s, e: ch.e, t: x.t, sw: !!x.sw } });
          changed = true;
          continue;
        }
        if (!best || !best.d || rems.some((o) => o.k === x.k && o.s === best.s)) continue;
        userdata.reminder(prof.id, { remove: { k: x.k, s: x.s } });
        userdata.reminder(prof.id, { add: { k: x.k, s: best.s, e: best.e, t: x.t, sw: !!x.sw } });
        changed = true;
      }
      if (changed) hub.toProfile(prof.id, 'data', { field: 'reminders' });
    }
  }

  if (cat()) cat().beforeLinks = function* (items) { try { yield* refreshSteps(true, items); } catch (e) { log('Event channels:', e.message); } };
  // Event names read again as lists refresh, the index kept up to date, reminders added: all in the background.
  const timer = setInterval(() => {
    fresh().catch((e) => log('Event channels:', e.message));
  }, 30e3);
  timer.unref();
  setTimeout(() => { refreshSoon(true).catch((e) => log('Event channels:', e.message)).then(linked).then(() => rebuildIndex(true)).catch(() => {}); }, 3000).unref();
  // (The index goes by the channels' links: once those are made, or it had last round's and was made again for nothing.)
  const linked = () => (cat() && cat().linking) || Promise.resolve();
  const fresh = () => refreshSoon().catch((e) => log('Event channels:', e.message)).then(linked).then(() => rebuildIndex());
  // A guide that's just been read: index it a few seconds later (several guides often arrive together).
  let soon = null;
  const onGuide = epg.onChange;
  epg.onChange = () => {
    onGuide();
    clearTimeout(soon);
    soon = setTimeout(() => linked().then(() => rebuildIndex()).catch(() => {}), 3000);
    soon.unref();
  };

  // ------------------------------------------------------------ routes
  route('GET', '/api/follow', (req, res, p, q, ctx) => { const prof = requireProfile(ctx); return conf(prof.id); });
  route('PUT', '/api/follow', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const o = { ...conf(prof.id) };
    if ('teams' in b) o.teams = cleanNames(b.teams);
    if ('comps' in b) o.comps = cleanNames(b.comps);
    if ('auto' in b) o.auto = !!b.auto;
    if ('sw' in b) o.sw = !!b.sw;
    store.data.p[prof.id] = o;
    store.save();
    // Reminders that were set to switch (or not) follow the new choice.
    if ('sw' in b) {
      try {
        const f = userdata.of(prof.id);
        let n = 0;
        for (const r of f.data.reminders) if (r.a && !!r.sw !== o.sw) { if (o.sw) r.sw = 1; else delete r.sw; n++; }
        if (n) { f.save(); hub.toProfile(prof.id, 'data', { field: 'reminders' }); }
      } catch {}
    }
    if (!(areaOff && areaOff('follow'))) autoFor(prof); // (like autoAll: switched off, no new reminders)
    return o;
  });
  route('POST', '/api/follow/toggle', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    const b = obj(await readJSON(req));
    const kind = b.kind === 'comp' ? 'comps' : b.kind === 'team' ? 'teams' : null;
    if (!kind) throw new HttpError(400, 'Follow a team or a competition.');
    const name = String(b.n || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!nk(name)) throw new HttpError(400, 'Give a name to follow.');
    const o = { ...conf(prof.id) };
    const k = nk(name);
    const has = o[kind].some((x) => nk(x) === k);
    const on = b.on === undefined ? !has : !!b.on;
    if (on && !has) { if (o[kind].length >= MAX) throw new HttpError(400, `You can follow up to ${MAX}.`); o[kind] = o[kind].concat(name); }
    if (!on) o[kind] = o[kind].filter((x) => nk(x) !== k);
    store.data.p[prof.id] = o;
    store.save();
    if (!(areaOff && areaOff('follow'))) autoFor(prof); // (like autoAll: switched off, no new reminders)
    return { ...o, on };
  });
  route('GET', '/api/follow/suggest', (req, res, p, q, ctx) => {
    requireProfile(ctx);
    fresh().catch(() => {});
    return index.suggest(String(q.get('q') || '').slice(0, 60), Math.max(1, Math.min(30, Number(q.get('n')) || 12)));
  });
  /** A programme's teams and competition, for its Follow button. */
  route('GET', '/api/follow/about', (req, res, p, q, ctx) => {
    requireProfile(ctx);
    const cats = String(q.get('c') || '').split('|').filter(Boolean).slice(0, 5);
    const a = aboutProgramme({ t: String(q.get('t') || '').slice(0, 200), st: String(q.get('st') || '').slice(0, 200), c: cats });
    // "Chiefs" when the guide also says "Kansas City Chiefs": offer the full name.
    a.teams = a.teams.map((n) => { const ks = [...index.teamKeys(n)]; const t = ks.length === 1 && index.teams.get(ks[0]); return t && t.n ? t.n : n; });
    return a;
  });
  route('GET', '/api/follow/events', (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    fresh().catch(() => {});
    const fo = conf(prof.id);
    return { at: Date.now(), following: fo.teams.length + fo.comps.length, items: eventsFor(prof, { hours: Math.max(1, Math.min(72, Number(q.get('h')) || 72)) }) };
  });

  // Admin: event channels found, and whether empty ones are hidden from Live TV.
  route('GET', '/api/admin/events', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    refreshEvents();
    let total = 0, timed = 0, empty = 0;
    const sample = [];
    for (const [k, ev] of guide.info) {
      total++;
      if (ev.start) timed++;
      if (ev.none) empty++;
      if (sample.length < 8 && ev.start) { const it = cat().get(k); sample.push({ k, n: it ? it.n : ev.chan, t: ev.title, s: ev.start }); }
    }
    return { hideEmpty: store.data.admin.hideEmptyEvents !== false, total, timed, empty, sample: sample.sort((a, b) => a.s - b.s) };
  });
  route('PUT', '/api/admin/events', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const b = obj(await readJSON(req));
    store.data.admin.hideEmptyEvents = b.hideEmpty !== false;
    store.save();
    hub.toAll('settings', { hideEmptyEvents: store.data.admin.hideEmptyEvents });
    return { hideEmpty: store.data.admin.hideEmptyEvents };
  });

  return {
    publicFlags: () => ({ hideEmptyEvents: store.data.admin.hideEmptyEvents !== false }),
    refreshEvents, refreshSoon, rebuildIndex, gamesNamed, moveReminders, guide, index,
    /** What this is doing, or was a moment ago, in words (server.js busyDoing), or ''. */
    busy: () => [evGoing || Date.now() - evDone < 5000 ? 'reading the event channels’ names' : '', building || Date.now() - idxDone < 5000 ? 'looking up which games are on, and their reminders' : ''].filter(Boolean).join(', '),
  };
};
