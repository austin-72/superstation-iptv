'use strict';
/**
 * Screen time and bedtime for profiles (enforced here, on the server), and the profile's default remote-button
 * mapping (synced with the profile's settings). Registered from server.js with one line.
 *
 * Enforcement: the playback routes refuse to start anything for a profile whose time is up (their handlers are
 * wrapped below, so the routes themselves stay as they are), a profile still watching is told to stop (and its
 * server conversions are stopped), and the minutes are counted here from what the devices already report while
 * playing: presence (what each open app is playing, including multiview tiles), the playback reports sent every
 * few seconds while the picture moves, and the server's own conversions. A profile counts once a minute however
 * many devices, tiles or parties it watches on.
 */
const { ScreenTime, localParts, serverTz, hhmm } = require('./screentime');
const { PREFS } = require('./userdata');
const { sendJSON, log } = require('./util');

// The profile's default remote and keyboard buttons (each device can have its own; see web/js/keymap.js).
if (!('remoteKeys' in PREFS)) PREFS.remoteKeys = null;

const FRESH = 90e3; // a report this recent means "still playing"

/**
 * deps: { route, routes, requireProfile, requireAdmin, readJSON, HttpError, D, accounts, hub, media, social }
 */
module.exports = function p11(deps) {
  const { route, routes, requireProfile, requireAdmin, readJSON, HttpError, D, accounts, hub, media } = deps;
  const st = new ScreenTime(D);
  const TICK = Math.max(100, Number(process.env.SCREENTIME_TICK_MS) || 15000);

  const fmtAt = (t, tz) => hhmm(localParts(t, tz).min);
  const message = (s) => {
    // ("Tomorrow" only when it is: in the small hours after a late bedtime, the next start is later this morning.)
    const sameDay = s.nextAt && localParts(s.nextAt, s.tz).date === localParts(Date.now(), s.tz).date;
    const again = s.nextAt ? ` You can watch again ${s.reason === 'limit' && !sameDay ? 'tomorrow' : 'at ' + fmtAt(s.nextAt, s.tz)}.` : '';
    if (s.reason === 'limit') return `That’s all for today.${again}`;
    if (s.reason === 'early') return `It’s a bit early for TV.${again}`;
    return `It’s past bedtime.${again}`;
  };
  const view = (s) => (s.limited ? { ...s, message: s.blocked ? message(s) : '', nextAtText: s.nextAt ? fmtAt(s.nextAt, s.tz) : '' } : s);
  const stateOf = (prof) => (!prof || prof.admin ? { limited: false } : view(st.state(prof.id)));
  const blockedFor = (ctx) => { const s = stateOf(ctx.profile); return s.limited && s.blocked ? s : null; };
  const obj = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}); // (a body of null, a number or a list)

  // ------------------------------------------------------------ what the devices report
  const samples = new Map(); // profile → last playback report (each device sends one every 10 s while the picture moves)
  const reports = new Map(); // profile → last "watched N seconds" report
  /** Wraps an existing route's handler (found by method and an example path). */
  const wrap = (method, example, fn) => {
    const r = routes.find((x) => x.method === method && x.re.test(example));
    if (!r) { log(`Screen time: no route for ${method} ${example}`); return; }
    const orig = r.handler;
    r.handler = (req, res, p, q, ctx) => fn(orig, req, res, p, q, ctx);
  };
  // Starting playback: refused while a profile's time is up.
  const refuse = (orig, req, res, p, q, ctx) => {
    const s = blockedFor(ctx);
    if (s) {
      // (Whatever is still playing on that device stops too.)
      const c = ctx.conn && hub.conn(ctx.conn);
      if (c && c.pid === ctx.profile.id) hub.send(c, 'screentime', { ...s, stop: true });
      return sendJSON(res, 403, { error: s.message, screentime: s });
    }
    return orig(req, res, p, q, ctx);
  };
  for (const [m, ex] of [
    ['POST', '/api/play/sources'], ['POST', '/api/play/relay'], ['POST', '/api/play/session'], ['POST', '/api/play/reach'],
    ['POST', '/api/play/external'], ['POST', '/api/party/x/stream'], ['GET', '/api/dash'], ['GET', '/api/file/x'],
    ['GET', '/api/download/x'], ['GET', '/api/mychannels/x/now'],
    // (and the streams themselves, so a player that ignores "stop" can't keep going: live streams come through the
    // relay, media folders and recordings straight from disk; a Chromecast's signed address has no profile)
    ['GET', '/api/proxy'], ['GET', '/api/local/x/y'], ['GET', '/api/proxy/stalker/x/live/y'],
    ['GET', '/api/fan'], // (3.0.10: a watch party's shared stream too: its pieces went on after bedtime)
    ['POST', '/api/cast/link'],
  ]) wrap(m, ex, refuse);
  wrap('POST', '/api/presence/stats', async (orig, req, res, p, q, ctx) => {
    const out = await orig(req, res, p, q, ctx);
    // (The route checked that the device belongs to this profile.)
    if (out && out.ok && ctx.profile) samples.set(ctx.profile.id, Date.now());
    return out;
  });
  wrap('POST', '/api/stats/watch', async (orig, req, res, p, q, ctx) => {
    const out = await orig(req, res, p, q, ctx);
    if (ctx.profile) reports.set(ctx.profile.id, Date.now());
    return out;
  });
  wrap('POST', '/api/presence', async (orig, req, res, p, q, ctx) => {
    const out = await orig(req, res, p, q, ctx);
    // Something started on a profile whose time is up (an old page, a device that didn't hear): tell it to stop.
    const s = blockedFor(ctx);
    if (s) for (const c of hub.conns) if (c.pid === ctx.profile.id && (c.playing || (c.multi && c.multi.length))) hub.send(c, 'screentime', { ...s, stop: true });
    return out;
  });

  /** Profiles watching something right now (each counted once). */
  function watchingNow(now) {
    const set = new Set();
    for (const c of hub.conns) {
      if (!c.pid) continue;
      if (c.multi && c.multi.length) { set.add(c.pid); continue; }
      const pl = c.playing;
      if (!pl) continue;
      // Just started, or the device has reported the picture moving lately (a paused player stops reporting).
      if (now - (pl.at || 0) < FRESH || now - (samples.get(c.pid) || 0) < FRESH || now - (reports.get(c.pid) || 0) < FRESH) set.add(c.pid);
    }
    // The tuner for other apps, when the admin has it keep to its profile's screen time (off as delivered).
    if (deps.tuner) for (const pid of deps.tuner.tunerWatching()) set.add(pid);
    // Conversions on this server: it is sending the video itself.
    for (const s of media.sessions.values()) if (s.owner && !s.exited && now - s.lastAccess < 60e3) set.add(s.owner);
    return set;
  }

  // ------------------------------------------------------------ counting, warnings and stopping
  const sent = new Map(); // pid → what the profile's devices were last told
  const sig = (s) => JSON.stringify([s.limited, s.left, s.blocked, s.reason, s.allowance, s.stopped, s.asked, s.bedtime, s.from, s.nextAt ? Math.round(s.nextAt / 60000) : 0]);
  function push(pid, force) {
    const prof = accounts.profile(pid);
    const s = stateOf(prof);
    const k = sig(s);
    if (!force && sent.get(pid) === k) return s;
    sent.set(pid, k);
    hub.toProfile(pid, 'screentime', s);
    return s;
  }
  function tick() {
    const now = Date.now();
    for (const [k, t] of samples) if (now - t > FRESH * 2) samples.delete(k);
    const watching = watchingNow(now);
    const limited = st.limitedIds().filter((id) => { const p = accounts.profile(id); return p && !p.admin; });
    const counted = new Set(st.tick(watching, now).filter((id) => limited.includes(id)));
    const online = new Set();
    for (const c of hub.conns) online.add(c.pid);
    for (const pid of limited) {
      // (watching: through the tuner, a profile has no page open — and is only counted once a minute.)
      if (!online.has(pid) && !counted.has(pid) && !watching.has(pid)) continue;
      const s = push(pid);
      if (s.blocked && watching.has(pid)) {
        // Time's up and still watching: every device of this profile stops, and so do its conversions here.
        hub.toProfile(pid, 'screentime', { ...s, stop: true });
        for (const m of [...media.sessions.values()]) if (m.owner === pid) media.stopSession(m.id);
        if (deps.tuner) deps.tuner.stopTuner(pid);
      }
    }
    for (const pid of [...sent.keys()]) if (!online.has(pid)) sent.delete(pid);
  }
  setInterval(() => { try { tick(); } catch (e) { log('Screen time:', e && e.message); } }, TICK).unref();

  /** Who answers requests for more time: the admin, and profiles with the manager role. */
  const deciders = () => accounts.profiles.filter((x) => x.admin || (x.manager === true && !x.kids));
  const notOwn = (who, pid) => { if (!who.admin && who.id === pid) throw new HttpError(403, 'Someone else has to answer your own request.'); };

  // ------------------------------------------------------------ viewers
  route('GET', '/api/screentime', (req, res, p, q, ctx) => stateOf(requireProfile(ctx)));
  route('POST', '/api/screentime/ask', async (req, res, p, q, ctx) => {
    const prof = requireProfile(ctx);
    if (prof.admin) throw new HttpError(400, 'There’s no limit to ask about.');
    const b = obj(await readJSON(req).catch(() => ({})));
    const r = st.ask(prof.id, b.minutes, b.note);
    // A pop-up with Give / Not today on every device the admin has open (and on the next one they open, while it waits);
    // the request also waits in Admin → Profiles. Managers get it too (not for their own request).
    for (const a of deciders()) if (a.id !== prof.id) hub.toProfile(a.id, 'screentime', { ask: { id: r.id, pid: prof.id, name: prof.name, minutes: r.minutes, note: r.note } });
    return push(prof.id, true);
  });

  // ------------------------------------------------------------ the admin
  const profileOr404 = (id) => {
    const prof = accounts.profile(id);
    if (!prof) throw new HttpError(404, 'Profile not found');
    if (prof.admin) throw new HttpError(400, 'The admin profile has no screen time limits.');
    return prof;
  };
  route('GET', '/api/admin/screentime', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    for (const id of Object.keys(st.d.rules)) if (!accounts.profile(id)) st.forget(id);
    const out = {};
    for (const prof of accounts.profiles) if (!prof.admin) out[prof.id] = { ...st.adminView(prof.id), state: stateOf(prof) };
    return { tz: serverTz(), profiles: out, pending: st.pending().map((x) => ({ ...x, name: (accounts.profile(x.pid) || {}).name || '' })) };
  });
  // Requests still waiting (shown as pop-ups when the admin opens the app).
  route('GET', '/api/admin/screentime/pending', (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    return st.pending().filter((x) => accounts.profile(x.pid)).map((x) => ({ id: x.id, pid: x.pid, name: accounts.profile(x.pid).name, minutes: x.minutes, note: x.note, at: x.at }));
  });
  route('PUT', '/api/admin/screentime/:pid', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const prof = profileOr404(p.pid);
    const b = await readJSON(req);
    st.setRule(prof.id, b && b.rule ? b.rule : null);
    const s = push(prof.id, true);
    return { ...st.adminView(prof.id), state: s };
  });
  route('POST', '/api/admin/screentime/:pid/grant', async (req, res, p, q, ctx) => {
    const who = requireAdmin(ctx);
    const prof = profileOr404(p.pid);
    notOwn(who, prof.id);
    const b = obj(await readJSON(req));
    st.grant(prof.id, b.minutes);
    const s = push(prof.id, true);
    hub.toProfile(prof.id, 'screentime', { ...s, granted: Math.round(Number(b.minutes)) });
    return { ...st.adminView(prof.id), state: s };
  });
  // "No more today" (3.2.0): whatever is playing on the profile's devices stops now, with "That's all for today".
  route('POST', '/api/admin/screentime/:pid/stop', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const prof = profileOr404(p.pid);
    st.stop(prof.id);
    const s = push(prof.id, true);
    hub.toProfile(prof.id, 'screentime', { ...s, stop: true });
    for (const m of [...media.sessions.values()]) if (m.owner === prof.id) media.stopSession(m.id);
    return { ...st.adminView(prof.id), state: s };
  });
  route('POST', '/api/admin/screentime/:pid/reset', async (req, res, p, q, ctx) => {
    requireAdmin(ctx);
    const prof = profileOr404(p.pid);
    const b = await readJSON(req).catch(() => ({}));
    st.resetToday(prof.id, { clearUsed: !!(b && b.clearUsed) });
    const s = push(prof.id, true);
    return { ...st.adminView(prof.id), state: s };
  });
  route('POST', '/api/admin/screentime/requests/:id', async (req, res, p, q, ctx) => {
    const who = requireAdmin(ctx);
    const b = obj(await readJSON(req));
    const waiting = st.pending().find((x) => x.id === p.id);
    if (waiting) notOwn(who, waiting.pid);
    const { req: r, state } = st.answer(p.id, !!b.ok, b.minutes);
    const s = push(r.pid, true);
    // (The viewer's devices say "You've got N more" or "Not today" — one note, no chat message as well.)
    // Only when this answer decided it: a request someone else already answered (two deciders' pop-ups) is left as it
    // was, so the viewer isn't told "You've got 30 more" after it was declined, or told twice.
    if (waiting) hub.toProfile(r.pid, 'screentime', r.status === 'approved' ? { ...s, granted: r.gave || r.minutes } : { ...s, declined: true });
    for (const a of deciders()) hub.toProfile(a.id, 'screentime', { answered: r.id }); // (the pop-up closes on everyone's devices)
    return { request: r, state: view(state) };
  });

  return { screenTime: st, watchingNow, tick, timeUp: (prof) => { const s = stateOf(prof); return s.limited && s.blocked ? s.message : ''; } };
};
