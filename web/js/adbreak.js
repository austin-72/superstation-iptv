/* Commercials on a live channel (3.3.0): the sound goes off, the channel goes small into a corner and a countdown says how long it
   will be, until the programme is back. On for everyone as delivered; off for good in Settings → Playing, or for one channel from
   the screen itself ("Off for this channel") and from the player's settings, which is also where it's turned on again.

   When a break begins and ends is found out in one of two places:
   - by the server, for a channel it converts: it has each piece some seconds before this device shows it (lib/adwatch.js);
   - here, from the picture itself, where the browser lets a page look at it (addetect.js). On a PlayStation and some TVs
     it doesn't: a channel that comes straight from its provider there is left as it is.
   How long it will be is what this channel's last breaks were: "about", until its end is known. */
'use strict';
(function () {
  var EVERY = 20000; // the server is asked again this often: it stops looking when nobody asks any more
  var st = null; // the channel being played: { it, p, v, sid, brk: { at, len, end }, past, off, got: [], skip, finder… }
  var card = null; // what's on the screen: { at, had: muted before }

  var off = function (k) { return !!((V.pref('adsOff') || {})[k]); };
  /** Is it to be done for this at all? */
  function wanted(p) {
    var it = p && p.it;
    return !!(it && it.t === 'live' && !p.vod && V.pref('adBreaks') !== false && !V.areaOff('adbreaks') && !off(it.k));
  }
  V.adsOffFor = function (it, on) {
    var was = V.pref('adsOff') || {}, now = {}, ks = Object.keys(was).slice(-199);
    ks.forEach(function (k) { if (k !== it.k) now[k] = 1; });
    if (on) now[it.k] = 1;
    V.setPref('adsOff', now);
  };

  // ------------------------------------------------------------------ finding out
  function begin(p) {
    var same = st && st.it && p.it && st.it.k === p.it.k && st.p === p;
    if (!wanted(p)) return stop();
    // (The same channel, started over — the provider dropped it, another copy: what's known of it stays, and so does a break.)
    var old = same ? st : null;
    halt();
    st = { it: p.it, p: p, v: p.video, sid: p.sessionId, brk: null, past: [], off: null, got: [], skip: !!(old && old.skip), known: old && old.known, finder: old && old.finder, lastT: old && old.lastT, lastAt: old && old.lastAt, t0: Date.now() };
    st.tick = setInterval(tick, 250);
    if (st.sid) ask(st); else here(st);
  }
  function halt() { if (st) { clearInterval(st.tick); clearInterval(st.look); clearTimeout(st.again); } }
  function stop() {
    if (!st) { hide(); return; }
    halt(); learned(st); st = null; hide();
  }

  // ---- by the server
  function ask(s) {
    clearTimeout(s.again);
    if (st !== s) return;
    V.api('/api/ads/live/' + encodeURIComponent(s.sid), { body: { k: s.it.k }, noWait: true }).then(function (r) {
      if (st !== s) return;
      if (!r || !r.on) { if (!s.heard) here(s); return; }
      s.heard = true; heard(s, r);
      // (Often at first: where this device is in the channel is worked out from what it has fetched, and the least of a few is right.)
      s.again = setTimeout(function () { ask(s); }, Date.now() - s.t0 < 30000 ? 4000 : EVERY);
    }, function () { if (st === s) s.again = setTimeout(function () { ask(s); }, EVERY); });
  }
  function heard(s, r) {
    place(s, r);
    s.brk = r.brk || null;
    s.past = r.past || [];
    tick();
  }
  V.on('ads', function (d) { if (st && st.heard && d && d.on) heard(st, d); });
  /**
   * Where this device is, on the server's clock: what to add to the video's own time. hls.js says which piece is where; for a
   * device's own player it's the end of the last piece it asked for and the end of what it holds. (Asked for and not here yet, that's
   * a piece too much: the least of the last few is right.)
   */
  function place(s, r) {
    var v = s.v, h = s.p.hls, i, at = {};
    (r.pieces || []).forEach(function (x) { at[x[0]] = x[1]; });
    try {
      var lv = h && h.levels && h.levels[h.currentLevel >= 0 ? h.currentLevel : 0], fr = lv && lv.details && lv.details.fragments;
      if (fr) for (i = fr.length - 1; i >= 0; i--) { var m = /seg(\d+)\./.exec(fr[i].relurl || fr[i].url || ''); if (m && at[+m[1]] !== undefined) { s.off = at[+m[1]] - fr[i].start; s.sure = true; return; } }
    } catch (e) {}
    if (r.got === undefined) return;
    var end = 0;
    try { end = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0; } catch (e) {}
    var o = r.got - (end > v.currentTime ? end : v.currentTime + 5);
    s.got.push({ at: Date.now(), o: o });
    s.got = s.got.filter(function (x) { return Date.now() - x.at < 150000; }).slice(-10);
    s.off = Math.min.apply(null, s.got.map(function (x) { return x.o; }));
  }

  // ---- here, from the picture
  var canvas = null, cx = null;
  function here(s) {
    if (!V.AdFinder || V.ls.get('adBlind', 0) > Date.now() - 14 * 86400e3) return;
    try {
      if (!cx) { canvas = document.createElement('canvas'); canvas.width = V.AdFinder.W; canvas.height = V.AdFinder.H; cx = canvas.getContext('2d', { willReadFrequently: true }); }
    } catch (e) { cx = null; }
    if (!cx || !window.Uint8Array) return;
    s.off = 0;
    var go = function (k) {
      if (st !== s) return;
      if (!s.finder) {
        var known = k || { logos: [], lens: [], sure: false };
        s.finder = new V.AdFinder({ logos: known.logos.map(unpack).filter(Boolean), lens: known.lens, sure: known.sure });
      } else if (s.lastT !== undefined && s.lastT !== null) s.finder.shift(s.v.currentTime - s.lastT - (Date.now() - s.lastAt) / 1000);
      s.finder.on = function (e) { said(s, e); };
      if (s.finder.brk && !s.finder.brk.quiet) s.brk = { at: s.finder.brk.at, len: s.finder.brk.len };
      s.dark = 0; s.looks = 0; s.cost = 0;
      s.look = setInterval(function () { look(s); }, document.documentElement.classList.contains('lite') ? 500 : 330);
    };
    if (s.finder) return go();
    V.api('/api/ads/channel?k=' + encodeURIComponent(s.it.k)).then(go, function () { go(null); });
  }
  function look(s) {
    var v = s.v, t = v.currentTime;
    if (st !== s || v !== s.p.video) return;
    if (v.paused || v.seeking || v.readyState < 3 || !v.videoWidth || document.hidden || t === s.lastT || s.p._aoActive) return;
    var W = V.AdFinder.W, H = V.AdFinder.H, t0 = V.now ? V.now() : Date.now(), Y = new Uint8Array(W * H), d;
    try { cx.drawImage(v, 0, 0, W, H); d = cx.getImageData(0, 0, W, H).data; } catch (e) { clearInterval(s.look); return; } // (from another site, without leave: the browser won't say what it shows)
    var sum = 0;
    for (var i = 0, j = 0; i < Y.length; i++, j += 4) { var y = (d[j] * 77 + d[j + 1] * 151 + d[j + 2] * 28) >> 8; Y[i] = y; sum += y; }
    // (Drawn where a page can't see it, as on a PlayStation: black from the first look to the twentieth. Not tried again for two weeks.)
    if (!s.lit) { if (sum / Y.length > 18) s.lit = true; else if (++s.dark > 60) { clearInterval(s.look); V.ls.set('adBlind', Date.now()); } return; }
    s.lastT = t; s.lastAt = Date.now();
    s.finder.look(Y, t);
    // (A slow device: less often, then not at all. What plays comes first.)
    s.cost += (V.now ? V.now() : Date.now()) - t0;
    if (++s.looks === 20) {
      var each = s.cost / 20; s.looks = 0; s.cost = 0;
      if (each > 70) { clearInterval(s.look); if (V.crumb) V.crumb('ads', 'looking takes ' + Math.round(each) + ' ms here: not done'); }
      else if (each > 25 && !s.slow) { s.slow = true; clearInterval(s.look); s.look = setInterval(function () { look(s); }, 600); }
    }
  }
  function said(s, e) {
    if (e.type === 'start') s.brk = { at: e.at, len: e.len };
    else if (e.type === 'end' || e.type === 'off') { if (s.brk) s.past = [{ at: s.brk.at, end: e.at }]; s.brk = null; learned(s); }
    tick();
  }
  function learned(s) {
    var f = s && s.finder, l = f ? f.logos.filter(function (x) { return x.good; }) : [];
    if (!l.length || (S.profile && S.profile.guest)) return;
    V.api('/api/ads/channel', { body: { k: s.it.k, logos: l.map(pack), lens: f.lens, sure: f.sure }, keepalive: true }).catch(function () {});
  }
  // (A logo as the server keeps it: lib/adwatch.js pack and unpack.)
  function pack(L) {
    var p = L.i.map(function (i, n) { return [i, L.x[n], L.y[n]]; }), o = '', lim = function (v) { return Math.max(-127, Math.min(127, Math.round(v / 2))) & 255; };
    if (p.length > 320) p = p.sort(function (a, b) { return Math.abs(b[1]) + Math.abs(b[2]) - Math.abs(a[1]) - Math.abs(a[2]); }).slice(0, 320).sort(function (a, b) { return a[0] - b[0]; });
    p.forEach(function (x) { o += String.fromCharCode(x[0] & 255, x[0] >> 8, lim(x[1]), lim(x[2])); });
    return { c: L.c, d: btoa(o) };
  }
  function unpack(o) {
    try {
      var b = atob(o.d), L = { c: o.c, i: [], x: [], y: [] }, s8 = function (v) { return (v > 127 ? v - 256 : v) * 2; };
      for (var n = 0; n + 4 <= b.length; n += 4) { var i = b.charCodeAt(n) | b.charCodeAt(n + 1) << 8; if (i < V.AdFinder.N) { L.i.push(i); L.x.push(s8(b.charCodeAt(n + 2))); L.y.push(s8(b.charCodeAt(n + 3))); } }
      return L.i.length ? L : null;
    } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ on the screen
  /** What this device is showing just now: in a break? */
  function now(s) {
    if (s.off === null || s.v !== s.p.video) return null;
    var pos = s.v.currentTime + s.off, b = s.brk;
    if (b && pos >= b.at - 0.1) return { at: b.at, left: b.at + b.len - pos, sure: false };
    for (var i = s.past.length - 1; i >= 0; i--) if (pos >= s.past[i].at - 0.1 && pos < s.past[i].end) return { at: s.past[i].at, left: s.past[i].end - pos, sure: true };
    return null;
  }
  function tick() {
    var s = st;
    if (!s) return;
    if (!s.p.started || !wanted(s.p)) { if (!s.p.started) hide(); else stop(); return; }
    var b = now(s);
    // ("Show the commercials": not this one. Until it's over; the channel starting over in the middle of it doesn't bring it back.)
    if (!b && s.skip && s.off !== null && Date.now() - s.t0 > 20000) s.skip = false;
    if (b && s.skipAt === b.at) s.skip = true; // (it was thought to be over, and wasn't)
    if (!b || s.skip) return hide();
    if (!card) show(s, b);
    draw(b);
  }
  function draw(b) {
    var el = V.$('.vp-ad', st.p.host), n = Math.max(0, Math.ceil(b.left));
    if (!el) return;
    var say = b.left <= 0.5 && !b.sure ? V.t('Commercial break, back any moment…')
      : b.sure ? V.tn(n, 'Commercial break, {n} second remaining…', 'Commercial break, {n} seconds remaining…')
      : V.tn(n, 'Commercial break, about {n} second remaining…', 'Commercial break, about {n} seconds remaining…');
    var h = V.$('.ad-h', el);
    // (The digits all as wide as each other, or the line moves with each second; only them: the font's comma would stand apart.)
    if (h.getAttribute('data-s') !== say) { h.setAttribute('data-s', say); h.innerHTML = V.esc(say).replace(/\d[\d.,\s\u00a0\u202f]*\d|\d/, '<span class="ad-n">$&</span>'); }
    card.most = Math.max(card.most || 1, b.left);
    V.$('.ad-bar i', el).style.width = Math.round(Math.max(0, Math.min(1, 1 - b.left / card.most)) * 1000) / 10 + '%';
  }
  function show(s, b) {
    var p = s.p, host = p.host, el = V.$('.vp-ad', host), nn = V.epg.nowNext(s.it), left = Math.max(0, b.left) * 1000;
    if (!el) { el = document.createElement('div'); el.className = 'vp-ad'; var top = V.$('.vp-top', host); top.parentNode.insertBefore(el, top); el.addEventListener('click', press); }
    // (What it will be when it's back: what's on, or what follows when that begins first.)
    var on = nn.next && !nn.next.ph && nn.next.s - Date.now() < left ? nn.next : nn.now && !nn.now.ph ? nn.now : null;
    el.innerHTML = '<div class="ad-in"><div class="ad-ch">' + V.art(s.it.i, s.it.n, 'art ad-logo') + '<span class="truncate">' + V.esc(s.it.n) + '</span></div>' +
      '<div class="ad-h" aria-hidden="true"></div><div class="ad-bar" aria-hidden="true"><i></i></div><span class="sr-only" role="status">' + V.t('Commercial break. The sound is off until the programme is back.') + '</span>' +
      (on ? '<div class="ad-next"><span class="dim">' + (on === nn.next ? V.t('Up next') : V.t('Then back to')) + '</span> <b>' + V.esc(on.t) + '</b></div>' : '') +
      '<div class="ad-acts"><button class="btn" data-ad="show">' + V.icon('vol') + ' ' + V.t('Show the commercials') + '</button><button class="btn" data-ad="off">' + V.t('Off for this channel') + '</button></div></div>';
    el.hidden = false;
    p.el.classList.add('ad');
    card = { at: b.at, most: b.left };
    hush(s, true);
    // (A remote: on the first of the two, unless it's in the middle of something else.)
    var a = document.activeElement;
    if (V.tvMode && !V.watch.mini && !V.watch.side && (a === p.el || a === document.body || !a)) { try { V.$('button', el).focus({ preventScroll: true }); } catch (e) {} }
    if (V.crumb) V.crumb('ads', 'a break' + (s.heard ? ' (the server’s)' : ''));
    if (V.relayout) V.relayout();
  }
  function hide() {
    if (!card) return;
    var p = st ? st.p : V.player, el = p && p.host && V.$('.vp-ad', p.host), was = el && el.contains(document.activeElement);
    card = null;
    if (!p || !p.el) return;
    p.el.classList.remove('ad');
    if (el) { el.hidden = true; el.innerHTML = ''; }
    if (was) { try { p.el.focus({ preventScroll: true }); } catch (e) {} }
    hush(st || { p: p, v: p.video }, false);
    if (V.relayout) V.relayout();
  }
  function hush(s, on) {
    var p = s.p, v = p.video;
    if (on) {
      if (v.muted) return; // (off already: it stays as the viewer has it)
      p._adMuted = true; v.muted = true; p._volUi();
      return;
    }
    if (!p._adMuted) return;
    var played = !v.paused;
    v.muted = false; p._volUi(); p._adMuted = false;
    // (Apple's browsers may stop a video whose sound comes on by itself: then it plays on without, and says so.)
    if (played) setTimeout(function () {
      if (!v.paused || p.video !== v || !p.started || v.ended) return;
      p._autoMuted = true; v.muted = true; p._volUi();
      var q = v.play(); if (q && q.catch) q.catch(function () {});
      V.toast(V.t('The programme is back'), { action: { label: V.t('Unmute'), fn: function () { p.toggleMute(false); } } });
    }, 400);
  }
  function press(e) {
    var b = e.target.closest('[data-ad]'), s = st;
    if (!b || !s) return;
    e.stopPropagation();
    if (b.getAttribute('data-ad') === 'show') return seen();
    var it = s.it;
    V.adsOffFor(it, true); stop();
    V.toast(V.t('Commercials on {n} are left as they are from now on. It’s in the player’s settings.', { n: it.n }), { action: { label: V.t('Undo'), fn: function () { V.adsOffFor(it, false); if (V.player.it && V.player.it.k === it.k && V.player.started) begin(V.player); } } });
  }
  /** This break as it is: picture and sound. */
  function seen() { if (st && card) { st.skip = true; st.skipAt = card.at; hide(); } }
  /** Left and Right on a remote: between the two buttons (watch.js). */
  V.adStep = function (d) { var l = V.$$('.vp-ad button', V.player.host), i = l.indexOf(document.activeElement); var b = l[Math.max(0, Math.min(l.length - 1, i + d))]; if (b) b.focus(); };

  V.on('player-started', function (p) { if (p && p === V.player) begin(p); });
  V.on('player-teardown', function (p) { if (st && st.p === p) { halt(); if (card) hide(); } });
  V.on('playing', function (it) { if (st && it && it.k !== st.it.k) stop(); });
  V.on('stopped', stop);
  V.on('prefs', function (k) { if (k !== 'adBreaks' && k !== 'adsOff') return; var p = V.player; if (p && p.started && wanted(p)) { if (!st) begin(p); } else stop(); });
  // (The sound turned on during one — the button, a key, the phone: the viewer wants to hear it.)
  V.on('player-started', function (p) {
    var v = p && p.video;
    if (!v || v._adHooked) return;
    v._adHooked = true;
    v.addEventListener('volumechange', function () { if (card && p._adMuted && p.video === v && !v.muted) { p._adMuted = false; p._volUi(); seen(); } });
  });

  // ------------------------------------------------------------------ the player's settings: this channel
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      if (!p.it || p.it.t !== 'live' || p.vod || V.areaOff('adbreaks') || V.pref('adBreaks') === false) return;
      var it = p.it, no = off(it.k);
      main.push({ label: V.t('Commercials on this channel'), icon: 'mute', value: no ? V.t('Left as they are') : V.t('Muted'), fn: function () { V.adsOffFor(it, !no); } });
    };
  })(V.playerMenuExtras);
})();
