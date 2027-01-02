/* Multiview: several live channels on screen at once. Sound comes from the one with focus (click it, or OK on a
   remote). Each tile is its own connection to the provider: the household's connection limits, "who's using it",
   take-over and priority viewers all apply to tiles too (they're reported with presence). */
'use strict';
(function () {
  var MAX_TV = 9, MAX_PHONE = 2;
  var state = { keys: [], focus: 0, layout: 'auto' }; // kept on this device
  var tiles = []; // { it, alt, el, v, hls, mts, token, tries }
  var active = false, view = null;
  var phone = function () { return window.innerWidth <= 760; };
  var max = function () { return phone() ? MAX_PHONE : MAX_TV; };

  function load() {
    var s = V.ls.get('multiview', null);
    if (s && s.keys) state = { keys: s.keys.filter(function (k) { return V.entry(k); }), focus: s.focus || 0, layout: s.layout || 'auto' };
    if (state.keys.length > max()) state.keys = state.keys.slice(0, max());
    if (state.focus >= state.keys.length) state.focus = 0;
  }
  function save() { V.ls.set('multiview', state); }

  // ---------------------------------------------------------------- presence: every tile is a connection
  function report(skip) {
    if (!S.conn) return Promise.resolve();
    var hide = V.pref('presence') === false;
    var multi = active ? tiles.filter(function (t, i) { return i !== skip && t.live; }).map(function (t) { return { k: t.it.k, n: hide ? '' : t.it.n, alt: t.alt, hidden: hide || undefined }; }) : [];
    var np = S.nowPlaying;
    return V.api('/api/presence', { body: { conn: S.conn, playing: np ? { k: np.k, n: np.n, alt: np.alt, pos: np.pos, hidden: np.hidden } : null, multi: multi } }).catch(function () {});
  }

  // ---------------------------------------------------------------- the provider's connections
  /** Before a tile starts: is there a free connection? Resolves { alt } to play, or null (cancelled).
      quiet: don't ask what to do when there isn't: { full: true }. */
  function claim(it, replacing, quiet, moved) {
    return report(replacing).then(function () {
      return V.api('/api/play/sources', { body: { k: it.k, origin: location.origin } });
    }).then(function (r) {
      var srcs = r.sources || [];
      if (!srcs.length) return { alt: -1 };
      var s0 = srcs[0];
      if (!r.allBusy) {
        // A priority viewer: take a connection from a standard profile automatically.
        // (Not this device's own tiles, though: ask which one to replace instead.)
        if (s0.bump && s0.bump.length) {
          var bump = s0.bump;
          if (bump.some(function (b) { return b.conn === S.conn && b.tile; })) {
            var others = (s0.by || []).filter(function (b) { return !(b.conn === S.conn && b.tile) && (b.mine || !b.priority); });
            if (others.length < bump.length) return busy(it, srcs);
            bump = others.slice(0, bump.length);
          }
          return takeOver(bump).then(function () { return { alt: s0.alt }; });
        }
        return { alt: s0.alt };
      }
      // (3.0.10: "which one to replace?" was asked while a channel here had another provider's copy to go to.)
      return (moved ? Promise.resolve(false) : makeRoom(srcs, replacing)).then(function (made) {
        return made ? claim(it, replacing, quiet, true) : quiet ? { full: true } : busy(it, srcs);
      });
    }, function () { return { alt: -1 }; });
  }
  /** Every provider that has this channel is full: does one of the tiles using them have a copy at another provider with
   *  a connection free? Then it goes on from there. → true when a connection came free. */
  function makeRoom(srcs, replacing) {
    var full = srcs.map(function (x) { return x.list; }), mine = [];
    srcs.forEach(function (x) { (x.by || []).forEach(function (b) { if (b.conn === S.conn && b.tile && mine.indexOf(b.k) < 0) mine.push(b.k); }); });
    var on = tiles.filter(function (t, i) { return i !== replacing && t.live && mine.indexOf(t.it.k) >= 0; });
    var next = function () {
      var t = on.shift();
      if (!t) return Promise.resolve(false);
      return V.api('/api/play/sources', { body: { k: t.it.k, origin: location.origin } }).then(function (r) {
        var to = (r.sources || []).filter(function (x) { return x.alt !== t.alt && !x.busy && !(x.bump && x.bump.length) && full.indexOf(x.list) < 0; })[0];
        if (!to || !active || tiles.indexOf(t) < 0) return next();
        t.alt = to.alt; t.tries = 0;
        start(t);
        // (A moment for the provider to see the old one gone.)
        return report().then(function () { return new Promise(function (ok) { setTimeout(function () { ok(true); }, 800); }); });
      }, next);
    };
    return next();
  }
  function takeOver(list) {
    list.forEach(function (b) { V.api('/api/devices/' + b.conn + '/command', { body: { cmd: 'takeover', k: b.k } }).catch(function () {}); });
    V.toast(V.t('Taking the connection…'), { ms: 3000 });
    return new Promise(function (res) { setTimeout(res, 3500); });
  }
  function busy(it, srcs) {
    var by = [];
    srcs.forEach(function (x) { (x.by || []).forEach(function (b) { if (!by.some(function (y) { return y.conn === b.conn && y.k === b.k; })) by.push(b); }); });
    var s0 = srcs[0], lim = s0.limit;
    var allowed = (s0.name || V.t('The provider')) + ' ' + V.t('allows {x} at a time.', { x: (lim === 1 ? V.t('one stream') : V.t('{n} streams', { n: lim })) });
    var mineHere = by.filter(function (b) { return b.mine && b.tile && b.conn === S.conn; });
    var others = by.filter(function (b) { return !(b.mine && b.tile && b.conn === S.conn); });
    var locked = srcs.every(function (x) { return x.locked; });
    var free = others.filter(function (b) { return b.mine || !b.priority; });
    var acts = [{ label: V.t('Cancel'), value: null }];
    // Your own tiles use them: offer to replace one.
    mineHere.forEach(function (b) {
      var idx = tiles.map(function (t) { return t.it.k; }).indexOf(b.k);
      if (idx >= 0) acts.push({ label: V.t('Replace “{n}”', { n: b.n }), value: { replace: idx } });
    });
    if (!locked && free.length) acts.push({ label: free[0].mine ? V.t('Move it here') : V.t('Take over'), primary: true, value: { take: true } });
    var who = others[0] || mineHere[0] || {};
    var body = '<p>' + (mineHere.length && !others.length ? V.t('Your multiview already uses every connection to this provider.') + ' ' : locked ? V.t('{name} has priority, and priority viewers can’t be taken over.', { name: V.esc(who.name) }) + ' ' : V.t('{esc} is watching “{esc2}” on {esc3}.', { esc: V.esc(who.name || V.t('Someone')), esc2: V.esc(who.n || ''), esc3: V.esc(who.device || V.t('another device')) }) + ' ') + V.esc(allowed) + '</p>';
    return V.dialog({ title: V.t('No free connection for “{n}”', { n: it.n }), body: body, actions: acts }).then(function (v) {
      if (!v) return null;
      if (v.take) return takeOver(free).then(function () { return { alt: s0.alt }; });
      // (Drawn again: the tiles after it moved up a place, and their data-i — what a click or Remove acts on — with them.)
      if (v.replace !== undefined) { removeTile(v.replace, true); draw(); return report().then(function () { return { alt: s0.alt }; }); }
      return null;
    });
  }

  // ---------------------------------------------------------------- one tile's playback
  function teardown(t) {
    t.token++;
    t.live = false;
    t.up = false;
    clearTimeout(t.retry);
    if (t.hls) { try { t.hls.destroy(); } catch (e) {} t.hls = null; }
    if (t.mts) { if (V.freeTs) V.freeTs(t.mts); try { t.mts.destroy(); } catch (e) {} t.mts = null; }
    endSession(t);
    if (t.v) { try { t.v.removeAttribute('src'); t.v.load(); } catch (e) {} }
  }
  // A channel this browser can't decode as it is (Dolby sound, an HEVC picture) comes through the server's conversion, as
  // in the player. Three tiles at most: each is an ffmpeg on the server, and a full server stops the oldest conversion
  // for a new one — someone else's film.
  var MAX_CONV = 3;
  function endSession(t) {
    clearInterval(t.ping); t.ping = null;
    if (t.ask) { V.Player.prototype._stopAsk(t.ask); t.ask = null; }
    if (t.sid) { V.api('/api/session/' + t.sid, { method: 'DELETE', keepalive: true }).catch(function () {}); t.sid = null; }
  }
  // (The page closed or reloaded: they end now, not 45 seconds later — each has a connection to the provider. 3.0.10)
  if (window.addEventListener) window.addEventListener('pagehide', function (e) { if (!e.persisted) tiles.forEach(endSession); });
  function convert(t, token) {
    if (tiles.filter(function (x) { return x !== t && (x.sid || x.ask); }).length >= MAX_CONV) return Promise.reject(V.techErr(V.t('This channel has to be converted, and multiview does that for {n} channels at a time.', { n: MAX_CONV }), { said: true }));
    var ask = t.ask = V.Player.prototype._askId();
    return V.api('/api/play/session', { body: { k: t.it.k, alt: t.alt, mode: 'remux', live: true, codecs: V.codecs(), caps: V.convCaps({}), saver: true, sign: V.signMedia() || undefined, start: ask } }).then(function (s) {
      if (t.ask === ask) t.ask = null;
      if (token !== t.token) { V.api('/api/session/' + s.sessionId, { method: 'DELETE' }).catch(function () {}); throw new Error('gone'); }
      t.sid = s.sessionId;
      t.ping = setInterval(function () {
        V.api('/api/session/' + s.sessionId + '/ping', { method: 'POST' }).then(function (r) { if (r && r.alive === false && t.sid === s.sessionId && t.up) again(t); }).catch(function () {});
      }, 15000);
      return { kind: 'hls', url: s.signed ? location.origin + s.signed : s.url };
    }, function (e) { if (t.ask === ask) t.ask = null; throw V.techErr(e.message, { said: true }); });
  }
  var cantDecode = function () { return V.techErr('format', { decode: true }); };
  function msg(t, text, spin) {
    var m = V.$('.mv-msg', t.el);
    if (!m) return;
    m.hidden = !text && !spin;
    m.innerHTML = (spin ? '<div class="spinner"></div>' : '') + (text ? '<span>' + V.esc(text) + '</span>' : '');
  }
  function start(t) {
    teardown(t);
    var token = ++t.token, it = t.it;
    t.live = true; // (counts as a connection from the moment it asks for one)
    msg(t, '', true);
    var mixed = location.protocol === 'https:' && /^http:/i.test(it.u || '') && V.mixedOk && !(V.relayOn && V.relayOn()) ? V.mixedOk(it.u) : Promise.resolve(false);
    mixed.then(function (mok) {
      return V.api('/api/play/reach', { body: { k: it.k, alt: t.alt, origin: location.origin, ua: navigator.userAgent, mixedOk: mok || undefined } }).catch(function () { return null; });
    }).then(function (info) {
      if (token !== t.token) return;
      var routes = info && !info.blocked && info.kind !== 'ffmpeg' ? V.Player.prototype._directRoutes(info, it).filter(function (r) { return r.kind === 'hls' || r.kind === 'ts' || r.kind === 'native'; }) : [];
      if ((S.settings.routing || '') === 'server') routes = [];
      if ((S.settings.routing || '') !== 'direct-only') routes.push({ via: 'relay' });
      var conv = S.settings.ffmpeg && (S.settings.routing || '') !== 'direct-only' ? { via: 'session' } : null;
      // (Known from last time — here or in the player — not to decode here as it is: straight to converting it.)
      if (conv && V.noDirect(it, t.alt)) routes = [];
      if (conv) routes.push(conv);
      tryRoute(t, token, routes, 0);
    });
  }
  function tryRoute(t, token, routes, i, bad, why) {
    if (token !== t.token) return;
    var r = routes[i];
    // (Can't be decoded here: the same bytes another way won't help, only a conversion. And that only then: a channel
    // that's down is no better converted.)
    while (r && (bad ? r.via !== 'session' : r.via === 'session' && i > 0)) r = routes[++i];
    // (One that was playing, and can't be had again at once: tried a few times more. The line gone for five seconds, each of them
    // stood there with "This channel didn't start" and a button, one by one, long after the line was back. 3.4.0)
    if (!r) return t.was && t.tries < 4 ? again(t) : failed(t, why || V.t('This channel didn’t start.'));
    var prep = r.via === 'session' ? convert(t, token) : r.via === 'relay'
      ? V.api('/api/play/relay', { body: { k: t.it.k, alt: t.alt, sniff: true, sign: V.signMedia() || undefined } }).then(function (x) { return { kind: x.kind, url: x.signed ? location.origin + x.signed : x.url }; }) // (a TV's own player has no sign-in: signed, as in player.js)
      : Promise.resolve({ kind: r.kind, url: r.url, native: r.native });
    prep.then(function (g) { return attach(t, token, g, r.via === 'direct' || r.via === 'split' ? 12000 : 25000); }).then(function () {
      if (token !== t.token) return;
      t.tries = 0;
      t.up = t.was = true; t.upAt = Date.now();
      msg(t, '');
    }, function (e) {
      if (token !== t.token) return;
      endSession(t);
      var d = (e && e.detail) || {};
      if (d.decode && r.via !== 'session') { bad = true; if (d.sure) V.noDirect(t.it, t.alt, true); }
      if (t.hls) { try { t.hls.destroy(); } catch (e) {} t.hls = null; }
      if (t.mts) { if (V.freeTs) V.freeTs(t.mts); try { t.mts.destroy(); } catch (e) {} t.mts = null; }
      tryRoute(t, token, routes, i + 1, bad, d.said ? V.tm(e.message) : why);
    });
  }
  function attach(t, token, g, wait) {
    var v = t.v;
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () { finish(new Error('timeout')); }, wait);
      var finish = function (e) { if (done) return; done = true; clearTimeout(timer); v.removeEventListener('playing', onPlay); v.removeEventListener('error', onErr); if (e) reject(e); else resolve(); };
      var onPlay = function () { finish(); };
      var onErr = function () { finish(v.error && v.error.code === 3 ? cantDecode() : new Error('media error')); };
      v.addEventListener('playing', onPlay);
      v.addEventListener('error', onErr);
      var play = function () { var p = v.play(); if (p && p.catch) p.catch(function () { if (!v.muted) { v.muted = true; v.play().catch(function () {}); sound(); } }); };
      var lost = function () { if (token === t.token && t.live && t.up) again(t); }; // (once: one break often says so twice)
      // (The tile was removed, or the page left, while its address was being fetched: don't start it.)
      if (token !== t.token || !active || tiles.indexOf(t) < 0) return finish(new Error('gone'));
      if (!g || !g.kind || g.kind === 'dash' || g.kind === 'ffmpeg') return finish(cantDecode());
      if ((g.kind === 'hls' && g.native) || g.kind === 'native') { v.src = g.url; play(); return; }
      if (g.kind === 'hls') {
        (window.Hls || !(window.MediaSource || window.ManagedMediaSource) ? Promise.resolve() : V.loadScript('/vendor/hls.min.js')) /* (no use where it can't play) */.then(function () {
          if (token !== t.token) return finish(new Error('gone'));
          if (!(window.Hls && Hls.isSupported())) { if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = g.url; return play(); } return finish(new Error('no hls')); }
          var h = new Hls({ enableWorker: true, maxBufferLength: 10, backBufferLength: 0, capLevelToPlayerSize: true, abrEwmaDefaultEstimate: 1500000, manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 3 });
          t.hls = h;
          h.on(Hls.Events.ERROR, function (_, d) { if (d.response && d.response.code === 410 && t.sid) return lost(); if (d.fatal) { if (!done) finish(/Incompatible|codec/i.test(d.details) ? cantDecode() : new Error(d.details)); else lost(); } });
          h.loadSource(g.url);
          h.attachMedia(v);
          play();
        }, function (e) { finish(e); });
        return;
      }
      if (g.kind === 'ts') {
        (window.mpegts ? Promise.resolve() : V.loadScript('/vendor/mpegts.js')).then(function () {
          if (token !== t.token) return finish(new Error('gone'));
          if (!(window.mpegts && mpegts.getFeatureList().mseLivePlayback)) return finish(cantDecode());
          var p = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: new URL(g.url, location.href).href }, { enableWorker: true, lazyLoad: false, autoCleanupSourceBuffer: true, liveBufferLatencyChasing: true, liveBufferLatencyMaxLatency: 20, liveBufferLatencyMinRemain: 8 });
          t.mts = p;
          p.on(mpegts.Events.ERROR, function (type, detail) { if (!done) finish(type === 'MediaError' || /Unsupported|Codec/i.test(detail) ? cantDecode() : new Error('ts error')); else lost(); });
          p.on(mpegts.Events.MEDIA_INFO, function (mi) {
            var MS = window.ManagedMediaSource || window.MediaSource;
            var no = function (k, c) { try { return !!c && MS && !MS.isTypeSupported(k + '/mp4;codecs="' + c + '"'); } catch (e) { return false; } };
            // (Its picture or sound isn't one for this browser: it played silent, or black.)
            if (mi && (no('video', mi.videoCodec) || no('audio', mi.audioCodec))) { if (!done) finish(V.techErr('format', { decode: true, sure: true })); else if (t.up) { V.noDirect(t.it, t.alt, true); again(t); } }
          });
          // (The provider ended the stream without an error, as many do when they drop someone: the tile stayed on its last
          // picture for good.)
          p.on(mpegts.Events.LOADING_COMPLETE, function () { if (!done) finish(new Error('ended')); else lost(); });
          p.attachMediaElement(v);
          p.load();
          play();
        }, function (e) { finish(e); });
        return;
      }
      finish(new Error('format'));
    });
  }
  // It stopped after it had started: try again a few times, then say so.
  function again(t) {
    t.up = false;
    if (Date.now() - t.upAt > 60000) t.revs = 0;
    if (++t.tries > 4) return failed(t, V.t('This channel stopped.'));
    msg(t, V.t('Reconnecting…'), true);
    clearTimeout(t.retry);
    t.retry = setTimeout(function () { if (active && tiles.indexOf(t) >= 0) start(t); }, 2500 * t.tries);
  }
  // A tile whose provider stopped sending without hanging up: nothing says so, and it stayed on its last picture. The time
  // not moving for 15 seconds while it's meant to be playing: started again (the player does the same: player.js _bind).
  function watchTiles() {
    tiles.forEach(function (t) {
      var v = t.v, now = Date.now();
      if (!t.up || !v || v.paused || document.hidden || v.currentTime !== t.ct) { t.ct = v ? v.currentTime : 0; t.ctAt = now; return; }
      if (now - t.ctAt > 15000) { t.ctAt = now; again(t); }
    });
  }
  /**
   * Those that stopped while they were on start again once the line is back — this device's, or the server's after a restart —
   * and, as not every break is heard of (the provider's own), by themselves after half a minute, one, two, four and eight (due).
   */
  function revive(due) {
    tiles.filter(function (t) { return t.lost && (due ? t.revs < 5 && Date.now() - t.lost > 30000 * Math.pow(2, t.revs) : Date.now() - t.lost < 30 * 60e3); }).reduce(function (pr, t) {
      return pr.then(function () {
        if (!active || !t.lost || tiles.indexOf(t) < 0) return;
        t.lost = 0; t.tries = 0; t.revs++;
        msg(t, V.t('Reconnecting…'), true);
        return claim(t.it, tiles.indexOf(t), true).then(function (c) { if (!active || tiles.indexOf(t) < 0) return; if (!c || c.full) return failed(t, V.t('No free connection for “{n}”', { n: t.it.n })); t.alt = c.alt; start(t); return report(); });
      });
    }, Promise.resolve());
  }
  function failed(t, text) {
    teardown(t);
    t.lost = t.was ? Date.now() : 0; t.revs = t.revs || 0;
    report();
    var m = V.$('.mv-msg', t.el);
    if (!m) return;
    m.hidden = false;
    m.innerHTML = '<span>' + V.esc(text) + '</span><button class="btn sm" data-act="retry">' + V.t('Try again') + '</button>';
  }

  // ---------------------------------------------------------------- drawing
  function layoutOf(n) {
    if (n <= 1) return 'one';
    if (phone()) return 'stack';
    if (n === 2) return 'two';
    var big = state.layout === 'big' || (state.layout === 'auto' && n === 3);
    if (big && n <= 4) return 'big';
    return 'grid';
  }
  function gridStyle(n, lay) {
    if (lay === 'grid') { var cols = Math.ceil(Math.sqrt(n)); var rows = Math.ceil(n / cols); return 'grid-template-columns:repeat(' + cols + ',1fr);grid-template-rows:repeat(' + rows + ',1fr)'; }
    if (lay === 'big') return 'grid-template-columns:3fr 1fr;grid-template-rows:repeat(' + (n - 1) + ',1fr)';
    if (lay === 'two') return 'grid-template-columns:1fr 1fr;grid-template-rows:1fr';
    return '';
  }
  function label(t) {
    var it = t.it, nn = V.epg.nowNext(it);
    return '<div class="mv-lab">' + (it.no ? '<span class="mv-no">' + it.no + '</span>' : '') + '<b class="truncate">' + V.esc(it.n) + '</b>' + (nn.now ? '<small class="truncate">' + V.esc(nn.now.t) + '</small>' : '') + '</div>';
  }
  function draw() {
    if (!view) return;
    var n = tiles.length, lay = layoutOf(n), had = V.tvMode ? document.activeElement : null, on0 = had && view.contains(had) ? had.getAttribute('data-mv') || had.getAttribute('data-lay') : null;
    var canLayout = !phone() && (n === 3 || n === 4);
    // (3.2.0: a remote stays where it was — on its channel, or the button pressed — and is on a channel to begin with. All of
    // it is drawn anew, and the focus was gone after every channel added or taken away.)
    var ae = document.activeElement, was = ae && ae.closest && view.contains && view.contains(ae) ? { tile: ae.closest('.mv-tile'), mv: ae.dataset.mv, lay: ae.dataset.lay } : null;
    view.innerHTML = '<div class="mv">' +
      '<header class="mv-bar"><button class="icon-btn" data-mv="back" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</button><h1>' + V.t('Multiview') + '</h1>' +
      '<span class="mv-hint dim small">' + (n ? (V.tvMode ? V.t('OK: sound · Hold OK: options') : V.t('Click a channel for its sound')) : '') + '</span><span class="sp"></span>' +
      (canLayout ? '<div class="chips mv-lay" role="group" aria-label="' + V.t('Layout') + '"><button class="chip' + (lay === 'grid' ? ' on' : '') + '" data-lay="equal" aria-pressed="' + (lay === 'grid') + '">' + V.icon('grid') + ' ' + V.t('Equal') + '</button><button class="chip' + (lay === 'big' ? ' on' : '') + '" data-lay="big" aria-pressed="' + (lay === 'big') + '">' + V.icon('mini') + ' ' + V.t('One big') + '</button></div>' : '') +
      (n < max() ? '<button class="btn" data-mv="add">' + V.icon('plus') + ' ' + V.t('Add a channel') + '</button>' : '<span class="dim small">' + (phone() ? V.t('Two channels at once on a phone') : V.t('Up to {MAX_TV} channels', { MAX_TV: MAX_TV })) + '</span>') +
      '</header>' +
      (n ? '<div class="mv-grid mv-' + lay + '" style="' + gridStyle(n, lay) + '"></div>'
        : '<div class="empty"><h2>' + V.t('Watch several channels at once') + '</h2><p>' + V.t('Add two or more live channels. Sound comes from the one you pick.') + '</p><button class="btn primary" data-mv="add">' + V.icon('plus') + ' ' + V.t('Add a channel') + '</button></div>') +
      '</div>';
    var grid = V.$('.mv-grid', view);
    tiles.forEach(function (t, i) {
      var on = i === state.focus;
      var el = t.el || document.createElement('div');
      if (!t.el) {
        el.innerHTML = '<video playsinline muted></video><div class="mv-msg" hidden></div><div class="mv-top"><span class="mv-snd"></span></div><div class="mv-info"></div>' +
          '<div class="mv-acts"><button class="pbtn" data-act="sound" aria-label="' + V.t('Sound from this channel') + '">' + V.icon('vol') + '</button><button class="pbtn" data-act="swap" aria-label="' + V.t('Change channel') + '">' + V.icon('tv') + '</button><button class="pbtn" data-act="full" aria-label="' + V.t('Full screen') + '">' + V.icon('fs') + '</button><button class="pbtn" data-act="remove" aria-label="' + V.t('Remove') + '">' + V.icon('x') + '</button></div>';
        t.el = el;
        t.v = V.$('video', el);
        // Played by the browser itself (native HLS — Safari, many TVs — or a plain stream): once it has started,
        // nothing else notices it dying (attach's listeners are gone by then), so the tile froze on its last picture.
        // (hls.js and mpegts.js streams report that themselves: see attach.)
        var dead = function () { if (t.up && !t.hls && !t.mts && active && tiles.indexOf(t) >= 0) { t.up = false; again(t); } };
        t.v.addEventListener('error', dead);
        t.v.addEventListener('ended', dead);
      }
      el.className = 'mv-tile' + (on ? ' on' : '') + (lay === 'big' && on ? ' big' : '');
      el.tabIndex = 0;
      el.dataset.i = i;
      el.setAttribute('aria-label', t.it.n + (on ? ' ' + V.t('— sound on') : ''));
      V.$('.mv-info', el).innerHTML = label(t);
      grid.appendChild(el);
    });
    var f = was ? (was.tile && tiles.some(function (t) { return t.el === was.tile; }) ? was.tile : was.mv || was.lay ? V.$(was.mv ? '[data-mv="' + was.mv + '"]' : '[data-lay="' + was.lay + '"]', view) : null) : null;
    if ((!f || was.mv === 'back') && V.tvMode && n && (was || !ae || ae === document.body) && !document.querySelector('dialog[open]')) f = (tiles[state.focus] || tiles[0]).el; // (Back is where a dialog that closes leaves it)
    if (f && f.focus) f.focus({ preventScroll: true });
    sound();
    // (A remote keeps its place; a channel just added has it. 3.2.0: nothing had, with a channel added or taken out.)
    if (V.tvMode && n && !V.$('dialog[open]') && !(document.activeElement && document.activeElement !== document.body && document.activeElement !== view)) {
      var to = had && tiles.some(function (t) { return t.el === had; }) ? had : on0 ? V.$('[data-mv="' + on0 + '"], [data-lay="' + on0 + '"]', view) : null;
      (to || tiles[n - 1].el).focus({ preventScroll: true });
    }
  }
  function sound() {
    tiles.forEach(function (t, i) {
      var on = i === state.focus;
      if (t.v) { t.v.muted = !on; if (on && t.v.paused && t.live) t.v.play().catch(function () {}); }
      if (t.el) {
        t.el.classList.toggle('on', on);
        var s = V.$('.mv-snd', t.el);
        if (s) s.innerHTML = on ? V.icon(t.v && t.v.muted ? 'mute' : 'vol') : '';
      }
    });
  }
  function setFocus(i) {
    if (i < 0 || i >= tiles.length) return;
    var relayout = layoutOf(tiles.length) === 'big' && i !== state.focus;
    state.focus = i; save();
    if (relayout) draw(); else sound();
    var t = tiles[i];
    if (t.v && t.v.muted && t.live) { t.v.muted = false; t.v.play().catch(function () {}); }
  }

  // ---------------------------------------------------------------- changes
  function addTile(it, alt) {
    var t = { it: it, alt: alt, el: null, v: null, token: 0, tries: 0, live: false };
    tiles.push(t);
    state.keys = tiles.map(function (x) { return x.it.k; });
    if (tiles.length === 1) state.focus = 0;
    save();
    draw();
    start(t);
    report();
  }
  function removeTile(i, quiet) {
    var t = tiles[i];
    if (!t) return;
    teardown(t);
    tiles.splice(i, 1);
    if (t.el) t.el.remove();
    if (state.focus >= tiles.length) state.focus = Math.max(0, tiles.length - 1);
    else if (i < state.focus) state.focus--;
    state.keys = tiles.map(function (x) { return x.it.k; });
    save();
    if (!quiet) { draw(); report(); }
  }
  function swapTile(i, it) {
    var t = tiles[i];
    if (!t) return;
    teardown(t);
    report();
    claim(it, i).then(function (c) {
      if (!active || tiles.indexOf(t) < 0) return; // (removed, or the page left, meanwhile)
      // (Cancelled: back to what it was — and reported again, as its connection was left out while it was asking.)
      if (!c) { start(t); report(); return; }
      t.it = it; t.alt = c.alt; t.tries = 0; t.was = false; t.lost = 0;
      state.keys = tiles.map(function (x) { return x.it.k; });
      save(); draw(); start(t); report();
    });
  }
  function add(it) {
    if (!it || it.t !== 'live') return;
    if (tiles.some(function (t) { return t.it.k === it.k; })) return V.toast(V.t('“{n}” is already in the multiview', { n: it.n }));
    if (tiles.length >= max()) return V.toast(phone() ? V.t('A phone shows two channels at once') : V.t('Multiview shows up to {MAX_TV} channels', { MAX_TV: MAX_TV }));
    // (Checked again once it has its connection: asking can take a while — a "which one to replace?" dialog — and another
    // add meanwhile, the same channel from the Add button while ?add= was still asking, made two tiles or one too many.)
    return claim(it).then(function (c) { if (c && active && tiles.length < max() && !tiles.some(function (t) { return t.it.k === it.k; })) addTile(it, c.alt); });
  }

  var own = function (c) { return /^mych:/.test(c.u || ''); }; // (one of the household's own channels is films and episodes: no stream for a tile. 3.4.0)
  /**
   * Choosing channels (3.2.0): the games on now, your channels and the ones people know, each with what's on it; or any
   * of them by name. many: how many more there's room for — several are ticked, then watched together. → [channel, …], or null.
   * (It was one long list by number, which closed after each: two games side by side took both their channels' names typed in.)
   */
  function pick(title, many) {
    var used = tiles.map(function (t) { return t.it.k; }), chosen = [], seen = {};
    many = many || 1;
    var list = S.live.filter(function (c) { return used.indexOf(c.k) < 0 && !own(c); });
    var tile = function (c, p, game) {
      var p0 = p || V.epg.nowNext(c).now, on = chosen.indexOf(c) >= 0;
      var name = game && V.gameName ? V.gameName(p0.gt || p0.t) : c.n, sub = game ? c.n : p0 && !p0.ph ? p0.t : '';
      return '<button class="mv-c' + (on ? ' on' : '') + '" data-k="' + V.esc(c.k) + '"' + (many > 1 ? ' aria-pressed="' + on + '"' : '') + '>' + V.art(c.i, c.n, 'art') + '<span class="b"><b class="truncate">' + V.esc(name) + '</b><small class="dim truncate">' + V.esc(sub) + '</small></span><span class="mv-tick">' + V.icon('check') + '</span></button>';
    };
    var part = function (name, items) { // (each channel once, in the first of them that has it)
      items = items.filter(function (x) { if (!x.c || used.indexOf(x.c.k) >= 0 || seen[x.c.k] || own(x.c) || (x.c.lk && V.parental && !V.parental.open(x.c))) return false; seen[x.c.k] = 1; return true; });
      return items.length ? '<h3>' + name + '</h3><div class="mv-cs">' + items.map(function (x) { return tile(x.c, x.p, x.game); }).join('') + '</div>' : '';
    };
    var plain = function (c) { return { c: c }; };
    var home = function () {
      seen = {};
      var now = V.liveNow ? V.liveNow() : { games: [], films: [], known: [] }, mine = V.yourChannels ? V.yourChannels('live') : list.filter(function (c) { return V.inList('favs', c.k); });
      var html = part(V.t('Games on now'), now.games.filter(function (x) { return x.w >= 34; }).slice(0, 9).map(function (x) { return { c: x.c, p: x.p, game: true }; })) + part(V.t('Your channels'), mine.slice(0, 24).map(plain));
      var known = now.known.slice(0, 30).map(function (x) { return { c: x.c, p: x.p }; });
      return html + part(V.t('On other channels'), known.length ? known : (V.chanOrder ? V.chanOrder(list) : list).slice(0, 60).map(plain));
    };
    return V.dialog({
      title: title || V.t('Add a channel'), cls: 'mv-pick-dlg', wide: true,
      body: '<div class="mv-find"><input class="input" type="search" data-f placeholder="' + V.t('Find a channel or number') + '" aria-label="' + V.t('Find a channel') + '">' + (many > 1 ? '<button class="btn primary" data-go disabled>' + V.t('Choose channels') + '</button>' : '') + '</div><div class="mv-pick"></div>',
      onOpen: function (d, finish) {
        var box = V.$('.mv-pick', d), go = V.$('[data-go]', d);
        var drawList = function (q) {
          var nq = V.norm(q || ''), tq = String(q || '').replace(/^\s+|\s+$/g, ''); // (a number typed with a space after it — TV keyboards — still finds the channel)
          if (!nq) { box.innerHTML = home() || '<p class="dim">' + V.t('No channels match.') + '</p>'; return; }
          var nn = V.normNames(list), hits = list.filter(function (c, i) { return nn[i].indexOf(nq) >= 0 || (c.no && String(c.no) === tq); });
          if (V.chanRank) hits = hits.map(function (c, i) { return { c: c, i: i, r: (V.norm(c.n).indexOf(nq) === 0 ? 1000 : 0) + V.chanRank(c) }; }).sort(function (a, b) { return b.r - a.r || a.i - b.i; }).map(function (x) { return x.c; });
          box.innerHTML = hits.length ? '<div class="mv-cs">' + hits.slice(0, 120).map(function (c) { return tile(c); }).join('') + '</div>' : '<p class="dim">' + V.t('No channels match.') + '</p>';
        };
        drawList('');
        V.$('[data-f]', d).addEventListener('input', function (e) { drawList(e.target.value); });
        if (go) go.addEventListener('click', function () { if (chosen.length) finish(chosen.slice()); });
        box.addEventListener('click', function (e) {
          var b = e.target.closest('[data-k]'), c = b && V.entry(b.dataset.k), i = chosen.indexOf(c);
          if (!c) return;
          if (many < 2) return finish([c]);
          if (i >= 0) chosen.splice(i, 1);
          else if (chosen.length >= many) return V.toast(phone() ? V.t('A phone shows two channels at once') : V.t('Multiview shows up to {MAX_TV} channels', { MAX_TV: MAX_TV }));
          else chosen.push(c);
          V.$$('.mv-c', box).forEach(function (x) { var on = chosen.some(function (y) { return y.k === x.dataset.k; }); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
          go.disabled = !chosen.length;
          go.textContent = !chosen.length ? V.t('Choose channels') : chosen.length + tiles.length > 1 ? V.t('Watch {n} together', { n: chosen.length + tiles.length }) : V.t('Watch 1, or choose another');
          // (The last there's room for: a remote is a press from watching them.)
          if (chosen.length === many && V.tvMode) go.focus();
        });
        // (On a TV the remote starts on the first channel, not in the box to type in; and a phone's keyboard would cover them.)
        if (V.tvMode || V.device.touch) setTimeout(function () { var f = V.$('.mv-c', box); if (f && document.documentElement.contains(f)) f.focus(); }, 60);
      },
    });
  }
  /** Those chosen, one after another: each asks for its own connection. */
  function addAll(list) { return (list || []).reduce(function (pr, it) { return pr.then(function () { if (active) return add(it); }); }, Promise.resolve()); }
  var room = function () { return max() - tiles.length; };

  function stopAll() { tiles.forEach(teardown); }
  /** Is a channel playing here? */
  function playing() { return active && tiles.some(function (t) { return t.v && !t.v.paused && !t.v.ended; }); }
  /** The screen stays on for them as for a film: the player's own lock, which it isn't using meanwhile. */
  function awake() { if (V.player && V.player._wakeLock && !(V.watch && V.watch.it)) V.player._wakeLock(playing()); }
  function full(i) {
    var t = tiles[i];
    if (!t) return;
    // The tiles stop while it plays full screen (they'd use connections of their own); Back comes back here.
    stopAll();
    active = false;
    report();
    V.play(t.it, { list: tiles.map(function (x) { return x.it; }) });
  }
  function tileMenu(i, anchor) {
    var t = tiles[i];
    if (!t) return;
    V.menu(anchor || t.el, [
      { header: t.it.n },
      // (The tile itself, not its place when the menu opened: a take-over meanwhile moves the ones after it up.)
      { label: V.t('Sound from this channel'), icon: 'vol', fn: function () { setFocus(tiles.indexOf(t)); } },
      { label: V.t('Change channel'), icon: 'tv', fn: function () { pick(V.t('Change “{n}”', { n: t.it.n })).then(function (l) { if (l) swapTile(tiles.indexOf(t), l[0]); }); } },
      { label: V.t('Full screen'), icon: 'fs', fn: function () { full(tiles.indexOf(t)); } },
      { sep: true },
      { label: V.t('Remove'), icon: 'x', fn: function () { removeTile(tiles.indexOf(t)); } },
    ], { align: 'left' });
  }

  // ---------------------------------------------------------------- the page
  V.route('multiview', function (v, r) {
    view = v;
    load();
    active = true;
    document.body.classList.add('mv-on');
    tiles = state.keys.map(function (k) { return { it: V.entry(k), alt: -1, el: null, v: null, token: 0, tries: 0, live: false }; }).filter(function (t) { return t.it && t.it.t === 'live' && !own(t.it); });
    var tick = null, watch = setInterval(function () { watchTiles(); revive(true); awake(); }, 2000);
    V.pageCleanup = function () { clearInterval(tick); clearInterval(watch); stopAll(); awake(); active = false; document.body.classList.remove('mv-on'); report(); view = null; };
    draw();
    tiles.forEach(function (t) { msg(t, '', true); }); // (they start one after another: not a black square until then)
    var adding = r.q.get('add') ? V.entry(r.q.get('add')) : null;
    if (adding && own(adding)) adding = null;
    if (r.q.get('add')) history.replaceState(null, '', '#/multiview');
    // The channels already here start one after another (each asks whether its provider has a free connection).
    var chain = Promise.resolve();
    tiles.slice().forEach(function (t) {
      chain = chain.then(function () {
        if (!active || tiles.indexOf(t) < 0) return;
        var i = tiles.indexOf(t);
        // (No connection free for it: said in its place, with Try again. Coming back to a layout asked about each in turn
        // — with the rest black meanwhile — and Cancel took the channel out of the layout for good. 3.0.10)
        return claim(t.it, i, true).then(function (c) { if (!active || tiles.indexOf(t) < 0) return; if (!c) { removeTile(tiles.indexOf(t)); return; } if (c.full) return failed(t, V.t('No free connection for “{n}”', { n: t.it.n })); t.alt = c.alt; start(t); return report(); });
      });
    });
    chain.then(function () {
      if (active && adding && !tiles.some(function (t) { return t.it.k === adding.k; })) return add(adding);
    }).then(function () {
      // Fewer than two: ask for another straight away.
      if (active && view === v && tiles.length < 2) setTimeout(function () { if (active && view === v) pick(tiles.length ? V.t('Add another channel') : V.t('Watch several channels at once'), room()).then(addAll); }, 300);
    });

    v.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mv], [data-lay], [data-act]');
      var tile = e.target.closest('.mv-tile');
      var i = tile ? +tile.dataset.i : -1;
      if (b && !active && b.dataset.mv !== 'back') return V.router.refresh(); // (stopped by the sleep timer: back to them first)
      if (b && b.dataset.mv === 'back') return V.router.back('#/live');
      if (b && b.dataset.mv === 'add') return pick('', room()).then(addAll);
      if (b && b.dataset.lay) { state.layout = b.dataset.lay === 'big' ? 'big' : 'equal'; save(); return draw(); }
      if (b && b.dataset.act && i >= 0) {
        e.stopPropagation();
        var a = b.dataset.act;
        if (a === 'sound') setFocus(i);
        else if (a === 'swap') { var sw = tiles[i]; pick(V.t('Change “{n}”', { n: sw.it.n })).then(function (l) { if (l) swapTile(tiles.indexOf(sw), l[0]); }); } // (the same tile, even if one before it went meanwhile)
        else if (a === 'full') full(i);
        else if (a === 'remove') removeTile(i);
        else if (a === 'retry') {
          var rt = tiles[i];
          rt.tries = 0; rt.lost = 0;
          // (The same tile, not whatever is at that place by the time the answer comes.)
          claim(rt.it, i).then(function (c) { if (!c || !active || tiles.indexOf(rt) < 0) return; rt.alt = c.alt; start(rt); report(); });
        }
        return;
      }
      if (i >= 0) setFocus(i);
    });
    v.addEventListener('dblclick', function (e) { var tile = e.target.closest('.mv-tile'); if (tile && !e.target.closest('[data-act]')) full(+tile.dataset.i); });
    v.addEventListener('keydown', function (e) {
      var tile = e.target.closest && e.target.closest('.mv-tile');
      if (!tile || e.target !== tile) return;
      var i = +tile.dataset.i;
      if (e.key === 'Enter' && e.defaultPrevented) return; // (a TV: when it's let go — held, its options: tv.js)
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i === state.focus && tiles[i].live) tileMenu(i, tile); else setFocus(i); } // (a remote with OK only — a console's — gets at the rest that way)
      else if (e.key === 'ContextMenu' || e.key === 'Info' || e.keyCode === 93 || e.keyCode === 457 || e.key === 'm') { e.preventDefault(); tileMenu(i, tile); }
      else if (e.key === 'f') { e.preventDefault(); full(i); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeTile(i); }
    });
    v.addEventListener('contextmenu', function (e) { var tile = e.target.closest('.mv-tile'); if (tile && !V.$('.popmenu')) { e.preventDefault(); tileMenu(+tile.dataset.i, tile); } });
    // Phones: a long press on a tile opens its options.
    var lp = null;
    v.addEventListener('touchstart', function (e) { var tile = e.target.closest('.mv-tile'); if (!tile || e.target.closest('[data-act]')) return; lp = setTimeout(function () { tileMenu(+tile.dataset.i, tile); }, 600); }, { passive: true });
    v.addEventListener('touchend', function () { clearTimeout(lp); });
    v.addEventListener('touchmove', function () { clearTimeout(lp); }, { passive: true });
    // What's on now: refresh the labels now and then.
    tick = setInterval(function () { if (!active) return clearInterval(tick); tiles.forEach(function (t) { if (t.el) V.$('.mv-info', t.el).innerHTML = label(t); }); }, 60000);
  });

  // Back from a full-screen tile: the page draws again (V.closePlayer refreshes it) and the tiles start again.
  V.on('playing', function () { if (active && V.watch.it) { stopAll(); active = false; report(); } });
  V.on('rt:connected', function () { if (active) { report(); revive(); } });
  V.on('net-back', function () { if (active) revive(); });

  // ---------------------------------------------------------------- ways in
  V.multiview = {
    /** Opens multiview with this channel added (from the player, a channel's menu…). */
    playing: playing,
    open: function (it) {
      if (V.watch && V.watch.it) V.closePlayer();
      V.router.go('#/multiview' + (it ? '?add=' + encodeURIComponent(it.k) : ''));
    },
    /** The sound that's heard: the one the sleep timer fades. */
    heard: function () { var t = tiles[state.focus]; return t && t.v ? t.v : tiles.filter(function (x) { return x.v; })[0].v; },
    /**
     * Nobody there any more (the sleep timer, or four hours without a press — ask): the channels stop and let go of their connections,
     * and one press has them back. (3.4.0)
     */
    rest: function (ask) {
      if (!active || !view) return;
      stopAll(); active = false; report();
      var f = V.$('.mv-grid', view);
      if (!f || !f.parentNode) return;
      var d = document.createElement('div');
      d.className = 'empty mv-rest';
      d.innerHTML = '<h2>' + (ask ? V.t('Are you still watching{x}?', { x: '' }) : V.t('Sleep timer: stopped')) + '</h2><button class="btn primary" data-mv="again">' + V.t('Continue watching') + '</button>';
      f.parentNode.replaceChild(d, f);
      var b = V.$('button', d); if (b && V.tvMode) b.focus();
    },
    /** Someone took a connection one of the tiles was using (see watch.js "takeover"). */
    takeover: function (d) {
      if (!active || !d.k) return false;
      var i = tiles.map(function (t) { return t.it.k; }).indexOf(d.k);
      if (i < 0) return false;
      var name = tiles[i].it.n;
      removeTile(i);
      V.toast((d.from || V.t('Someone')) + (d.priority ? ' ' + V.t('has priority and') : '') + ' ' + V.t('needed the connection “{name}” was using.', { name: name }), { ms: 10000 });
      return true;
    },
    get active() { return active; },
  };
  // The player's menu, on a live channel.
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      if (p.it && p.it.t === 'live' && S.live.length > 1 && !V.areaOff('multiview')) main.push({ label: V.t('Add to multiview'), value: '', fn: function () { V.multiview.open(p.it); } });
    };
  })(V.playerMenuExtras);
})();
