/* 3.0.0: Home's banner plays the featured title's trailer (muted, behind the words) a few seconds after the page
   settles, as streaming services do; and on a TV left alone a while, an idle screen shows big pictures of titles
   here, one after another, instead of the same still page (which also spares an OLED screen). Both are in
   Settings → Look. Styles: web/css/p29.css. Trailers: the provider's or TMDB's (server.js /api/trailers), played by
   YouTube's own player (web/js/trailers.js). */
'use strict';
(function () {
  var pf = function () { return (S.data && S.data.prefs) || {}; };
  var reduced = function () { return !!pf().reduceMotion || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
  var phone = function () { return !!(window.matchMedia && matchMedia('(max-width: 760px)').matches); };

  // ---------------------------------------------------------------- the banner's trailer
  /** On unless turned off — and on a slow device or TV, a phone, with Reduce motion or while saving data, off unless turned on. */
  V.bannerTrailerOn = function () {
    if (V.areaOff('trailers')) return false;
    var v = pf().bannerTrailer;
    if (v === true || v === false) return v;
    return !V.lite() && !phone() && !reduced() && !(V.dataSaver && V.dataSaver());
  };
  var YT = /^https:\/\/www\.youtube(-nocookie)?\.com$/;
  var cur = null; // { hero, frame, k, seq } — the banner trailer playing now
  var seq = 0;
  var endedAt = {}; // title → when its trailer played to the end here (not again for a while)
  var post = function (c, func, args) { try { if (c && c.frame && c.frame.contentWindow) c.frame.contentWindow.postMessage(JSON.stringify(func === 'listening' ? { event: 'listening', id: 'hero', channel: 'widget' } : { event: 'command', func: func, args: args || [] }), '*'); } catch (e) {} };
  var stop = function () {
    seq++;
    var c = cur;
    cur = null;
    if (!c) return;
    if (c.io) try { c.io.disconnect(); } catch (e) {}
    c.hero.classList.remove('trl-on');
    var box = c.box;
    setTimeout(function () { if (box && box.parentNode) box.parentNode.removeChild(box); }, 700); // (after it has faded)
    var b = V.$('.hero-snd', c.hero); if (b) b.hidden = true;
  };
  V.stopBannerTrailer = stop;
  // What YouTube's player says (it's asked to: post 'listening'): playing → shown over the picture; ended or an error
  // (a video that can't be embedded, say) → the picture again. Nothing is shown before it's actually playing.
  window.addEventListener('message', function (e) {
    var c = cur;
    if (!c || !YT.test(e.origin || '') || e.source !== (c.frame && c.frame.contentWindow)) return;
    var d = null;
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (!d) return;
    var st = d.event === 'onStateChange' ? d.info : d.event === 'infoDelivery' && d.info && typeof d.info.playerState === 'number' ? d.info.playerState : null;
    if (d.event === 'onError') { stop(); return; }
    if (st === 1) {
      if (!c.hero.classList.contains('trl-on')) { c.hero.classList.add('trl-on'); var b = V.$('.hero-snd', c.hero); if (b) b.hidden = false; if (c.off) post(c, 'pauseVideo'); }
    } else if (st === 0) { endedAt[c.k] = Date.now(); stop(); }
  });
  // (Fills the banner like its picture does: 16:9 scaled to cover, a little larger so YouTube's edges don't show.)
  var fit = function (c) {
    if (!c || !c.box) return;
    var w = c.box.offsetWidth, h = c.box.offsetHeight;
    if (!w || !h) return;
    var fw = w, fh = w * 9 / 16;
    if (fh < h) { fh = h; fw = h * 16 / 9; }
    c.frame.style.width = Math.ceil(fw * 1.12) + 'px';
    c.frame.style.height = Math.ceil(fh * 1.12) + 'px';
  };
  window.addEventListener('resize', V.throttle ? V.throttle(function () { fit(cur); }, 200) : function () { fit(cur); });
  /** Called by Home once its banner is drawn (it: the film or series it shows). */
  V.heroTrailer = function (view, it) {
    stop();
    if (!it || (it.t !== 'movie' && it.t !== 'show') || !V.bannerTrailerOn()) return;
    var hero = V.$('.hero', view), bg = hero && V.$('.hero-bg', hero);
    if (!bg) return;
    if (endedAt[it.k] && Date.now() - endedAt[it.k] < 30 * 60e3) return;
    var my = seq;
    var still = function () { return my === seq && document.body.contains(hero) && !document.hidden && !(V.watch && V.watch.it); };
    setTimeout(function () {
      if (!still()) return;
      V.api('/api/trailers?k=' + encodeURIComponent(it.k)).then(function (res) {
        var t = res && res[it.k], id = t && V.ytId(t.v);
        if (!id || !still()) return;
        var box = document.createElement('div');
        box.className = 'hero-trl';
        box.setAttribute('aria-hidden', 'true');
        var src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin);
        box.innerHTML = '<iframe src="' + V.esc(src) + '" title="" tabindex="-1" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe>';
        bg.appendChild(box);
        var c = cur = { hero: hero, box: box, frame: V.$('iframe', box), k: it.k, muted: true };
        fit(c);
        c.frame.addEventListener('load', function () { post(c, 'listening'); setTimeout(function () { if (cur === c) post(c, 'listening'); }, 1500); });
        // Off the screen (scrolled down to the rows), it pauses; back on, it carries on.
        if (window.IntersectionObserver) {
          // (c.off is kept even before it plays: coming back to the page, or starting while scrolled away, it stays paused.)
          c.io = new IntersectionObserver(function (es) { var e = es[es.length - 1]; c.off = !(e.intersectionRatio > 0.3); if (cur === c && c.hero.classList.contains('trl-on')) post(c, c.off ? 'pauseVideo' : 'playVideo'); }, { threshold: [0, 0.3, 0.6] });
          c.io.observe(hero);
        }
        // The sound button (shown while it plays): muted to start with, as streaming services do.
        var acts = V.$('.hero-acts', hero);
        if (acts && !V.$('.hero-snd', acts)) {
          acts.insertAdjacentHTML('beforeend', '<button class="icon-btn lg hero-snd" hidden aria-label="' + V.t('Trailer sound on') + '" aria-pressed="false">' + V.icon('mute') + '</button>');
        }
        var sb = V.$('.hero-snd', hero);
        if (sb) sb.onclick = function () {
          if (cur !== c) return;
          c.muted = !c.muted;
          post(c, c.muted ? 'mute' : 'unMute');
          if (!c.muted) post(c, 'setVolume', [70]);
          sb.innerHTML = V.icon(c.muted ? 'mute' : 'vol');
          sb.setAttribute('aria-pressed', String(!c.muted));
          sb.setAttribute('aria-label', c.muted ? V.t('Trailer sound on') : V.t('Trailer sound off'));
        };
      }).catch(function () {});
    }, 4000);
  };
  // (Something starts playing, the page changes or goes to the background: the trailer stops.)
  V.on('playing', stop);
  V.on('route', function (r) { if (!r || r.name !== 'home') stop(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && cur) post(cur, 'pauseVideo'); else if (cur && !cur.off && cur.hero.classList.contains('trl-on')) post(cur, 'playVideo'); });

  // ---------------------------------------------------------------- the idle screen
  /** Minutes of nothing pressed before it comes up (0: never). Automatic: 10 on a TV, never elsewhere. */
  V.idleMinutes = function () {
    var v = pf().idleScreen;
    if (v === 'off') return 0;
    if (/^\d+$/.test(String(v || ''))) return Math.max(1, Math.min(120, +v));
    return V.tvMode ? 10 : 0;
  };
  var idleT = null, idle = null; // idle: { el, timer, pool, i, shown }
  var busy = function () {
    if (document.hidden || !S.profile || !S.data) return true;
    if (V.watch && V.watch.it) return true; // (a player is open, even paused or small: it has its own screen)
    if (V.$('dialog[open]')) return true;
    var pg = document.body.dataset.page || '';
    // (The Trailers page plays trailers with their sound: an idle screen over it left one playing underneath.)
    return /^(setup|login|profiles|admin|trailers)$/.test(pg);
  };
  // The pictures: the films and series here that are popular worldwide and not hidden or finished, a few dozen,
  // in a shuffled order. On the light catalogue (TVs) titles come without their big picture: fetched one ahead.
  var poolOf = function () {
    var hidden = {};
    ((S.data && S.data.hidden) || []).forEach(function (k) { hidden[k] = 1; });
    // (Only the best 80 are kept, in the order a stable sort gives — not a copy and sort of the whole catalogue.)
    var cmp = function (a, b) { return (b.pp || 0) - (a.pp || 0) || (b.r || 0) - (a.r || 0); };
    var top = [];
    var consider = function (x) {
      var n = top.length;
      if (n >= 80 && cmp(x, top[n - 1]) >= 0) return;
      if (!(!hidden[x.k] && (x.bd || x.i) && !(S.data.progress && S.data.progress[x.k] && S.data.progress[x.k].w))) return;
      var p = n;
      while (p > 0 && cmp(x, top[p - 1]) < 0) p--;
      top.splice(p, 0, x);
      if (top.length > 80) top.pop();
    };
    (S.movies || []).forEach(consider);
    (S.shows || []).forEach(consider);
    for (var i = top.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = top[i]; top[i] = top[j]; top[j] = t; }
    return top;
  };
  var bdOf = function (it) {
    if (it.bd) return Promise.resolve(it.bd);
    if (!V.details) return Promise.resolve('');
    return V.details(it.k).then(function (d) { return (d && d.bd) || ''; }, function () { return ''; });
  };
  var SLIDE = 12000;
  var showNext = function () {
    var s = idle;
    if (!s) return;
    var tries = 0;
    var step = function () {
      if (s !== idle) return;
      if (!s.pool.length || tries++ > 6) { s.timer = setTimeout(showNext, SLIDE); return; }
      var it = s.pool[s.i % s.pool.length];
      s.i++;
      bdOf(it).then(function (bd) {
        if (s !== idle) return;
        if (!bd) return step();
        var img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.onload = function () {
          if (s !== idle) return;
          var slide = document.createElement('div');
          slide.className = 'idle-slide' + (reduced() ? '' : ' kb' + (s.i % 4));
          slide.innerHTML = '<img alt="" src="' + V.esc(bd) + '" referrerpolicy="no-referrer">';
          var stage = V.$('.idle-stage', s.el);
          stage.appendChild(slide);
          // (The one before fades out underneath, then goes.)
          setTimeout(function () { slide.classList.add('on'); }, 30);
          var old = V.$$('.idle-slide', stage).filter(function (x) { return x !== slide; });
          setTimeout(function () { old.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); }, 2200);
          s.shown = it;
          var cap = V.$('.idle-cap', s.el);
          cap.classList.remove('on');
          setTimeout(function () {
            if (s !== idle) return;
            cap.innerHTML = '<div class="idle-kind">' + V.esc(it.t === 'show' ? V.t('Series') : V.t('Movie')) + '</div><div class="idle-t">' + V.esc(it.n) + '</div><div class="idle-m">' + V.esc([it.y, (it.gn || []).slice(0, 2).join(' · ')].filter(Boolean).join(' · ')) + '</div>';
            cap.classList.add('on');
          }, 600);
          s.timer = setTimeout(showNext, SLIDE);
        };
        img.onerror = function () { step(); };
        img.src = bd;
      });
    };
    step();
  };
  var tickClock = function () {
    if (!idle) return;
    var c = V.$('.idle-clock', idle.el);
    if (c) c.textContent = V.fmtClock(Date.now());
  };
  var openIdle = function () {
    if (idle || busy()) return;
    var pool = poolOf();
    if (!pool.length) return;
    if (V.stopBannerTrailer) V.stopBannerTrailer();
    var el = document.createElement('div');
    el.className = 'idle-screen';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', V.t('Idle screen: press any button to go back'));
    el.innerHTML = '<div class="idle-stage"></div><div class="idle-shade"></div><div class="idle-clock num"></div><div class="idle-cap"></div>' +
      '<div class="idle-hint">' + (V.tvMode ? V.t('OK: open this title · Any other button: back') : V.t('Click or press any key to go back')) + '</div>';
    document.body.appendChild(el);
    idle = { el: el, pool: pool, i: 0, timer: null, clock: setInterval(tickClock, 15000), shown: null };
    tickClock();
    setTimeout(function () { el.classList.add('on'); }, 30);
    showNext();
  };
  var closeIdle = function (open) {
    var s = idle;
    if (!s) return;
    idle = null;
    V._idleClosedAt = Date.now();
    clearTimeout(s.timer); clearInterval(s.clock);
    s.el.classList.remove('on');
    setTimeout(function () { if (s.el.parentNode) s.el.parentNode.removeChild(s.el); }, 500);
    if (open && s.shown && V.hrefOf) V.router.go(V.hrefOf(s.shown));
  };
  V.closeIdleScreen = function () { closeIdle(false); };
  var armedAt = 0;
  var arm = function () {
    armedAt = Date.now();
    clearTimeout(idleT);
    var m = V.idleMinutes();
    if (!m) return;
    idleT = setTimeout(function () { if (busy()) arm(); else openIdle(); }, m * 60000);
  };
  // Anything pressed, moved or touched: the timer starts again — and an idle screen that's up goes, the press doing
  // nothing else (OK on a TV opens the title shown).
  var act = function (e) {
    if (idle) {
      if (e.type === 'pointermove' || e.type === 'mousemove') { if (!idle.moved) { idle.moved = { x: e.clientX, y: e.clientY }; return; } if (Math.abs(e.clientX - idle.moved.x) + Math.abs(e.clientY - idle.moved.y) < 30) return; }
      var ok = e.type === 'keydown' && (e.key === 'Enter' || e.keyCode === 13) && V.tvMode;
      try { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); } catch (x) {}
      closeIdle(ok);
    } else if ((e.type === 'pointermove' || e.type === 'wheel') && Date.now() - armedAt < 1000) return; // (a moving mouse sends dozens a second: a new timer each time is needless work on a slow TV — a second late is nothing in minutes)
    arm();
  };
  ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'].forEach(function (t) { window.addEventListener(t, act, { capture: true, passive: t !== 'keydown' && t !== 'pointerdown' }); });
  // (A click that closed it is swallowed too: it mustn't press what was under it.)
  window.addEventListener('click', function (e) { if (V._idleClosedAt && Date.now() - V._idleClosedAt < 400) { e.preventDefault(); e.stopPropagation(); } }, true);
  V.on('prefs', function (k) { if (k === 'idleScreen') arm(); });
  V.on('playing', function () { closeIdle(false); arm(); });
  setTimeout(arm, 3000);
})();
