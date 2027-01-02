/*
 * What plays next, got ready before this one ends; and what an open title page's Play would start (3.4.0).
 *
 * Most films and episodes here are converted by the server, and the next episode's conversion was only begun once it was on
 * the screen: 4 to 7 seconds of spinner between two episodes, and 20 to 30 when its provider had nothing to say. Now
 * the whole of it — which copy, which way, the conversion's first pieces — is done 40 seconds before the "Up next" card, by
 * the player's own rules (player.js), and load() takes it over. A copy that gives nothing is found out meanwhile, while
 * there's still something to watch, and the next copy is got ready instead.
 *
 * Only where the provider has room beside what's playing (server.js earlyRoom), only for what has to be converted, and
 * it's let go of when something else is played, the player is closed, or nobody has used it after 4 minutes.
 *
 * The same for the film or episode a title page's Play button would start, on a console or a TV, where nearly everything is
 * converted, and on any device where most of what it played lately was: 6 to 7 seconds of spinner for each. Its first 20 seconds are made while the page is being read, and no more
 * than those (lib/media.js park); it's let go of as soon as the page is left, or after a minute and a quarter.
 */
'use strict';
(function () {
  var now = null, bad = {}, later = 0; // (now: what's being got ready; bad: copies that gave nothing, by title; later: not before then)
  var EARLY = 40, KEEP = 4 * 60e3, PAGE = 75e3, SILENT = 10000, FORGET = 15 * 60e3;

  /** Lets go of it, on the server too. */
  var letGo = function (x, silent) {
    if (!x) return;
    x.over = true;
    clearTimeout(x.t); clearInterval(x.pings);
    if (x.stop) V.api('/api/play/session', { body: { cancel: x.stop, silent: silent || undefined }, keepalive: true }).catch(function () {});
    if (x.s) V.api('/api/session/' + x.s.sessionId, { method: 'DELETE' }).catch(function () {});
    x.stop = '';
  };
  V.aheadDrop = function (y) { var x = y || now; if (!y) now = null; if (x && x.got) x.got(null); letGo(x); }; // (y: one that was taken, and isn't wanted after all)

  /** Copies (as /api/play/sources gives them) in order, those that gave nothing a moment ago after the others that are free. */
  V.aheadOrder = function (k, srcs) {
    var b = bad[k];
    if (!b || Date.now() - b.at > FORGET) return srcs;
    var is = function (x) { return b.alts.indexOf(x.alt) >= 0 && !x.busy; };
    var free = srcs.filter(function (x) { return !x.busy && !is(x); });
    return free.length ? free.concat(srcs.filter(is), srcs.filter(function (x) { return x.busy; })) : srcs;
  };

  /**
   * load() starts `it` at `startAt`: what was got ready for it, or null. Anything else that was is let go of. (it: null when
   * it's played some other way: a copy the viewer chose, a watch party's stream.)
   */
  V.aheadTake = function (it, startAt) {
    var x = now;
    now = null;
    if (!x) return null;
    // (Pressed while its copy and its way are still being looked up: what Play does first as well, so that's waited for — not
    // begun all over, the provider's connection let go of in the middle and refused for the next few seconds.)
    if (it && x.k === it.k && Math.abs(x.startAt - startAt) <= 0.5 && !x.p && !x.over && !x.done && x.view) {
      now = x;
      return { soon: new Promise(function (ok) {
        var t = setTimeout(function () { got(null); }, 6000);
        var got = x.got = function (y) { x.got = null; clearTimeout(t); if (now === x) now = null; if (!y && !x.done) letGo(x); else { clearTimeout(x.t); clearInterval(x.pings); } ok(y); };
      }) };
    }
    if (!it || x.k !== it.k || Math.abs(x.startAt - startAt) > 0.5 || !x.p || x.over) { letGo(x); return null; }
    clearTimeout(x.t); clearInterval(x.pings);
    return x;
  };

  /** The player as it will be with the next one in it: whatever it finds out is kept here, not in the one that's playing. */
  var standIn = function (p, nx) {
    var g = Object.create(p), none = function () {};
    var picks = { a: p._audioPick, s: p._fileSub >= 0 ? p._subOn : null, off: p._subsOff };
    g._audioPick = null;
    g._keepPicks(nx, picks);
    g.it = nx; g.alt = -1; g.vod = true; g.token = p.token;
    g.reachInfo = null; g._preReach = null; g._warmS = null; g._altsLeft = []; g._fmt = {}; g._busyAlts = []; g._mixedOk = false;
    g._msg = none; g._step = none; g._untilThere = function () { return Promise.resolve(false); };
    return g;
  };

  var notNow = function (x, secs) {
    var mine = now === x;
    if (mine) now = null;
    if (x.got) { x.view = null; x.got(null); } // (somebody waits for it: as any other start, then)
    letGo(x); later = Date.now() + secs * 1000;
    // (A page still open then is tried again, three times at the most.)
    if (mine && x.view && (x.again = (x.again || 0) + 1) < 4) setTimeout(function () { if (!now && x.view.isConnected && !document.hidden && !(V.watch && V.watch.it) && !(V.screenTime && V.screenTime.over())) { begin(null, x.it, x.startAt, x.view, x.look); now.again = x.again; } }, secs * 1000);
  };
  // (Nothing to get ready: not asked again for this title. On its page, when no copy gave anything: is it there at all? title.js says so.)
  var giveUp = function (x) {
    if (now !== x) return;
    x.done = true;
    if (x.got) return x.got(null);
    if (x.tried.length) V.api('/api/play/sources', { body: { k: x.k, early: true } }).then(function (r) { V.seemsMissing(x.it, !!(r && r.missing)); }, function () {});
  };
  /** The server looks inside it, for a start that's converted after all (watch.js V.warmPlay). */
  var justLook = function (x, alt) { x.done = true; if (x.got) x.got(null); else x.look(alt); return undefined; };

  /** One copy after the other, until one is there. */
  var next = function (x) {
    var p = V.player;
    if (x.over || now !== x) return;
    var src = V.aheadOrder(x.k, x.r.sources).filter(function (s) { return !s.busy && !(s.bump && s.bump.length) && x.tried.indexOf(s.alt) < 0; })[0];
    if (!src || x.tried.length >= 3) return giveUp(x);
    x.tried.push(src.alt);
    var g = standIn(p, x.it);
    g.alt = src.alt; g._connLimit = src.limit || 0;
    g._altsLeft = x.r.sources.map(function (s) { return s.alt; }).filter(function (a) { return x.tried.indexOf(a) < 0; });
    x.r.sources.forEach(function (s) { if (typeof s.fmt === 'number') g._fmt[s.alt] = s.fmt; });
    g._busyAlts = x.r.sources.filter(function (s) { return s.busy; }).map(function (s) { return s.alt; });
    if (x.r.reach && x.r.reach.alt === src.alt) g._preReach = { k: x.k, alt: src.alt, info: x.r.reach.info, mok: !!x.mok, token: g.token };
    return g._plan(x.it).then(function (plan) { return x.tried.length > 1 ? plan : g._directCopy(x.it, '', plan); }).then(function (plan) {
      if (x.over || now !== x) return;
      plan = g._usualOrder(plan, x.it);
      if (x.startAt > 5) plan = g._notFromStart(plan);
      // (Plays as it is, straight from its provider: there's nothing the server could get ready.)
      if (!plan.length || plan[0].via !== 'session') return x.view ? justLook(x, src.alt) : giveUp(x);
      if (g.alt !== src.alt) x.tried.push(g.alt);
      var body = g._sessionBody(plan[0], x.startAt), stop = p._askId();
      x.alt = g.alt; x.plan = plan; x.info = g.reachInfo; x.key = JSON.stringify(body); x.stop = stop; x.at = Date.now();
      // (The Source menu and "the next copy" go by this order: the one that's ready first.)
      x.r = Object.assign({}, x.r, { sources: x.r.sources.filter(function (s) { return s.alt === g.alt; }).concat(x.r.sources.filter(function (s) { return s.alt !== g.alt; })) });
      var gone = function () {
        clearTimeout(x.t);
        x.stop = ''; x.p = null;
        var b = bad[x.k] && Date.now() - bad[x.k].at < FORGET ? bad[x.k] : (bad[x.k] = { alts: [] });
        b.at = Date.now(); b.alts.push(g.alt);
        if (V.crumb) V.crumb('player', 'what plays next: copy ' + (g.alt + 2) + ' gave nothing');
        next(x);
      };
      var asked = V.api('/api/play/session', { body: Object.assign({ start: stop, early: x.view ? 'page' : true }, body) });
      x.p = asked.then(function (s) { if (!s.sessionId) { var e = new Error('no room'); e.why = s.why || 'busy'; throw e; } return s; });
      if (x.got) { x.p.then(null, function () {}); x.got(x); }
      x.p.then(function (s) {
        if (x.stop !== stop) return;
        clearTimeout(x.t);
        x.stop = '';
        x.s = s;
        if (V.crumb) V.crumb('player', (x.view ? 'what this page plays' : 'what plays next') + ' is ready (copy ' + (g.alt + 2) + ', ' + (Date.now() - x.at) + ' ms)');
        if (x.over || now !== x) return;
        V.seemsMissing(x.it, false);
        x.t = setTimeout(function () { if (now === x) V.aheadDrop(); }, x.view ? PAGE : KEEP);
        x.pings = setInterval(function () { V.api('/api/session/' + s.sessionId + '/ping', { method: 'POST' }).then(function (r) { if (r && r.alive === false && now === x) { x.s = null; notNow(x, 5); } }, function () {}); }, 25000);
      }, function (e) {
        if (x.stop !== stop || x.over || now !== x) return;
        // (No room now: what's playing is still being fetched. In a while, perhaps.)
        // (x.p: what Play would take over, with nothing in it.)
        if (e.why) { x.stop = ''; x.p = null; return e.why === 'busy' ? notNow(x, 8) : x.view ? (x.done = true) : giveUp(x); }
        if (e.offline || e.down || e.status === 503 || !e.status) { x.stop = ''; return notNow(x, 15); }
        // (Its account is busy, not this copy gone: a provider counts a stream for some seconds after it's over.)
        if (/in use on another device|limiting connections|too many/i.test(e.message || '')) { x.stop = ''; return notNow(x, 12); }
        gone();
      });
      x.t = setTimeout(function look() {
        if (x.stop !== stop || x.over || now !== x) return;
        V.api('/api/play/session', { body: { state: stop } }).then(function (r) {
          if (x.stop !== stop || x.over || now !== x) return;
          // (Something has come, only slowly: this copy, then. Nothing at all: the next one.)
          if (!r || r.got !== false) { x.t = setTimeout(look, 5000); return; }
          V.api('/api/play/session', { body: { cancel: stop, silent: true } }).catch(function () {});
          gone();
        }, function () { x.t = setTimeout(look, 5000); });
      }, SILENT);
    });
  };

  var begin = function (it, nx, startAt, view, look) {
    var p = V.player, x = now = { k: nx.k, it: nx, from: it && it.k, startAt: startAt, tried: [], begun: Date.now(), view: view, look: look };
    var fail = function () { if (now === x) notNow(x, 30); };
    (nx.lz && !nx.u ? V.fetchAddresses([nx.k]) : Promise.resolve()).then(function () {
      return location.protocol === 'https:' && /^http:/i.test(nx.u || '') && !V.relayOn() ? V.mixedOk(nx.u) : false;
    }).then(function (mok) {
      x.mok = !!mok;
      return V.api('/api/play/sources', { body: { k: nx.k, early: true, origin: location.origin, caps: V._caps || (V._caps = V.playCaps()), mixedOk: mok || undefined, reach: { ua: navigator.userAgent } } });
    }).then(function (r) {
      if (x.over || now !== x || V.player !== p) return;
      var first = (r.sources || [])[0];
      if (view) V.seemsMissing(nx, !!r.missing); // (what plays next: passed over only once it has been tried just now)
      if (!first) return giveUp(x);
      if (r.allBusy || (first.bump && first.bump.length)) return notNow(x, 10);
      // (An address this page can't reach itself, where the viewer is asked first whether to switch: theirs to answer.)
      if (first.mixed && !first.proxy && r.directAddress && S.settings.directSwitch !== 'off') return giveUp(x);
      x.r = r;
      return next(x);
    }).then(null, fail);
  };

  /**
   * A title page is open, and its Play would start this from there (watch.js V.warmPlay). look(alt): what was done instead,
   * for a device that plays it as it is: a look inside. → false when this device isn't one of those converted for.
   */
  V.aheadPage = function (it, startAt, view, look) {
    var x = now;
    if (!V.player || !((V.signMedia && V.signMedia()) || V.mostlyConverted()) || !(S.settings && S.settings.ffmpeg) || (V.party && V.party.current) || it.offlineUrl || it.growAt) return false;
    if (x && x.view === view && x.k === it.k && Math.abs(x.startAt - startAt) < 0.5 && !x.over) return true;
    V.aheadDrop();
    begin(null, it, startAt, view, look);
    return true;
  };
  /** Were most of the last eight films and episodes on this device converted by the server? (An iPhone with a list full of MKVs.) was: one more, how it played. */
  V.mostlyConverted = function (was) {
    var l = String(V.ls.get('converted', '') || '');
    if (was !== undefined) { l = (l + (was ? 'c' : 'd')).slice(-8); V.ls.set('converted', l); }
    return l.split('c').length > 4;
  };
  var pageLeft = function () { if (now && now.view && (!now.view.isConnected || document.hidden)) V.aheadDrop(); };
  window.addEventListener('hashchange', function () { setTimeout(pageLeft, 50); setTimeout(pageLeft, 600); });
  document.addEventListener('visibilitychange', pageLeft);

  /** Every few seconds: is it time? */
  V.aheadLook = function () {
    var p = V.player, it = V.watch && V.watch.it, x = now;
    if (x && x.view) { if (it && it.k !== x.k) V.aheadDrop(); else pageLeft(); return; }
    if (x && (!it || (x.from !== it.k && x.k !== it.k))) { V.aheadDrop(); return; }
    if (x && x.done && V.missing[x.k]) { var other = V.upNext(it); if (other && other.k !== x.k) x = now = null; } // (the one after it, then)
    if (x || Date.now() < later || !p || !it || !p.vod || !p.started || p.video.paused || document.hidden || !(S.settings && S.settings.ffmpeg)) return;
    if ((it.t !== 'episode' && it.t !== 'movie') || it.growAt || V.watch.mych || (V.party && V.party.current) || V.pref('autoplayNext') === false || V._sleepAt === -1) return; // (the sleep timer on "End of this video": nothing follows)
    var d = p.duration, pos = p.position, m = p.markers;
    if (!d || !isFinite(d) || d < 120) return;
    if (pos < (m && m.credits ? m.credits.start : d - 25) - EARLY || d - pos < 2) return;
    if (V.asksNext && V.asksNext(1)) return; // ("Are you still watching?" comes first: made for nothing, over somebody's connection, until it was let go of)
    var up = V.upNext(it);
    if (!up || up.here) return;
    var nx = V.entry(up.k);
    if (!nx || (nx.t !== 'episode' && nx.t !== 'movie') || nx.offlineUrl || nx.k === it.k || (V.downloads && V.downloads.instead && V.downloads.instead(nx))) return; // (downloaded: played from this device)
    // (From its beginning, or where it was left when it comes from the queue: as V.playUpNext and V.play have it.)
    var was = up.queued ? V.progressOf(nx.k) : null;
    begin(it, nx, was && (V.midway ? V.midway(was) : !was.w && was.p > 20) ? Math.max(0, was.p - 5) : 0);
  };
  setInterval(V.aheadLook, 4000);
})();
