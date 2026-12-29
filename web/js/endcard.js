/* When something finishes playing.
   - An episode: the next one with a picture and its story, playing by itself after a countdown (Autoplay, a switch
     right there and in the player's menu), plus Previous, Random episode, All episodes and Watch again. After the
     last episode: Previous, Random, Watch again and the series' page.
   - A film: the next film of its series (TMDB collection) first, then films like it.
   Also: the episodes of a series are fetched as soon as one of its episodes plays, so "next" is known in time (a
   series from an Xtream list only has its episodes once they've been asked for — autoplay used to find nothing). */
'use strict';
(function () {
  var COUNT = 10; // seconds before the next episode plays by itself
  var timer = null;
  var autoplay = function () { return V.pref('autoplayNext') !== false; };
  V.setAutoplay = function (on) { V.setPref('autoplayNext', !!on); V.player.osd(on ? V.t('Autoplay on') : V.t('Autoplay off'), 1200); };

  // ------------------------------------------------------------ episodes: next, previous, random
  var listOf = function (ep) {
    return V.episodesOf(ep.sk);
  };
  V.prevEpisode = function (ep) {
    if (!ep || ep.t !== 'episode') return null;
    var list = listOf(ep);
    for (var i = 0; i < list.length; i++) if (list[i].k === ep.k) return list[i - 1] || null;
    var prev = null;
    for (var j = 0; j < list.length; j++) if (list[j].s < ep.s || (list[j].s === ep.s && list[j].e < ep.e)) prev = list[j];
    return prev;
  };
  V.randomEpisode = function (ep) {
    var list = listOf(ep).filter(function (e) { return e.k !== ep.k; });
    if (!list.length) return null;
    var fresh = list.filter(function (e) { var p = V.progressOf(e.k); return !(p && p.w); });
    var pool = fresh.length ? fresh : list;
    return pool[Math.floor(Math.random() * pool.length)];
  };
  V.playPrevEpisode = function () { var it = V.watch.it; if (!it) return; var pv = V.prevEpisode(it); if (pv) V.play(pv, { startAt: 0 }); else if (V.player) V.player.osd(V.t('This is the first episode'), 1500); };
  // Fetch the series' episodes as soon as one plays (so the next one is known before this one ends).
  // (And when a new catalogue comes while it plays: that brings a new entry for the series, without them. 3.1.1)
  var readEps = function (it) {
    if (it && it.t === 'episode') { var show = V.showOf(it); if (show && V.loadEpisodes) V.loadEpisodes(show).then(function () { if (V.watch.it === it) { var b = V.$('[data-a=next]', V.player.host); if (b) b.hidden = !V.upNext(it); if (V.remotePush) V.remotePush(); } }).catch(function () {}); }
  };
  V.on('playing', function (it) { hide(); readEps(it); });
  V.on('catalog', function () { readEps(V.watch && V.watch.it); });
  V.on('stopped', hide);

  // ------------------------------------------------------------ the card
  function box() {
    var host = V.player && V.player.host;
    if (!host) return null;
    var b = V.$('.vp-end', host);
    if (!b) { b = document.createElement('div'); b.className = 'vp-end'; b.hidden = true; var msg = V.$('.vp-msg', host); (msg ? msg.parentNode : host).appendChild(b); }
    // (The viewer plays or seeks the finished title again: the card — and its countdown — goes.)
    var v = V.player.video;
    if (v && !v._endHooked) { v._endHooked = true; var shown = function () { var e2 = V.player && V.$('.vp-end', V.player.host); return e2 && !e2.hidden; }; v.addEventListener('play', function () { if (shown()) hide(); }); v.addEventListener('seeking', function () { if (shown() && !v.ended) hide(); }); }
    return b;
  }
  function hide() { clearInterval(timer); timer = null; var b = V.player && V.player.host && V.$('.vp-end', V.player.host); if (b) { b.hidden = true; b.innerHTML = ''; over(false); } }
  // (The controls under it, which showed through and could be walked to with a remote, are away while it's there: playerui.css.)
  function over(on) { var el = V.player.el; if (el && el.classList) el.classList.toggle('over', on); }
  V.hideEndCard = hide;
  var sw = function () { return '<label class="ve-auto"><input type="checkbox" data-ve-auto' + (autoplay() ? ' checked' : '') + '><span class="ve-sw" aria-hidden="true"></span><span>' + V.t('Autoplay') + '</span></label>'; };
  var art = function (x, fallback) { return V.art((x && x.i) || (fallback && fallback.i) || '', (x && x.n) || '', 'art'); };
  var focusFirst = function (b) { if (document.activeElement && b.contains(document.activeElement) && document.activeElement !== b) return; var f = V.$('[data-ve-first]', b) || V.$('button', b); if (f && (V.tvMode || V.device.tv || (document.activeElement && V.player.el.contains(document.activeElement)))) f.focus(); };

  /** An episode ended (it: the episode; nx: what plays next, if anything). */
  V.showEpisodeEnd = function (it, nx, o) {
    o = o || {};
    var b = box();
    if (!b) return;
    var show = V.showOf(it) || {};
    var pv = V.prevEpisode(it);
    var rnd = listOf(it).length > 2;
    var queued = nx && nx.queued;
    var head = nx
      ? '<div class="ve-next"><div class="ve-art">' + art(nx, show) + '</div><div class="ve-info"><div class="dim small">' + (queued ? V.t('Next in your queue') : V.t('Next episode')) + (nx.t === 'episode' ? ' · ' + V.esc(V.epLabel(nx)) : '') + '</div>' +
        '<div class="ve-t">' + V.esc(nx.t === 'episode' ? (nx.et || nx.n) : nx.n) + '</div>' + (nx.plot ? '<p class="ve-plot">' + V.esc(nx.plot) + '</p>' : '') + (nx.d ? '<div class="dim small">' + V.fmtLen(nx.d) + '</div>' : '') + '</div></div>'
      : o.unsure ? '<div class="ve-done"><div class="ve-t">' + V.t('Couldn’t get the episodes just now') + '</div></div>'
      : '<div class="ve-done"><div class="ve-t">' + V.t('That was the last episode') + (show.n ? ' ' + V.t('of “{n}”', { n: V.esc(show.n) }) : '') + '</div></div>';
    b.innerHTML = '<div class="ve-box"><div class="ve-top"><span class="dim small">' + V.esc(show.n || it.show || '') + ' ' + V.t('· {it} finished', { it: V.esc(V.epLabel(it)) }) + '</span><span class="sp"></span>' + (nx ? sw() : '') + '<button class="pbtn" data-ve="x" aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></div>' + head +
      '<div class="ve-acts">' +
        (nx ? '<button class="btn primary" data-ve="next" data-ve-first>' + V.icon('play') + ' <span class="ve-c">' + (queued ? V.t('Play next') : V.t('Next episode')) + '</span></button>' : '') +
        (o.unsure ? '<button class="btn primary" data-ve="retry" data-ve-first>' + V.icon('restart') + ' ' + V.t('Try again') + '</button>' : '') +
        (pv ? '<button class="btn" data-ve="prev">' + V.icon('back') + ' ' + V.t('Previous episode') + '</button>' : '') +
        (rnd ? '<button class="btn" data-ve="random">' + V.icon('shuffle') + ' ' + V.t('Random episode') + '</button>' : '') +
        '<button class="btn" data-ve="episodes">' + V.icon('stack') + ' ' + V.t('All episodes') + '</button>' +
        '<button class="btn" data-ve="again"' + (nx || o.unsure ? '' : ' data-ve-first') + '>' + V.icon('restart') + ' ' + V.t('Watch again') + '</button>' +
        (!nx && show.k ? '<button class="btn" data-ve="page">' + V.t('Series page') + '</button>' : '') +
      '</div></div>';
    b.hidden = false; over(true);
    var left = o.count || COUNT, until = Date.now() + left * 1000;
    var tick = function () {
      var c = V.$('.ve-c', b);
      if (!c) return;
      // No countdown when Autoplay is off, the viewer said "Not now", left the player (mini) or is choosing an
      // episode themselves — or something else is playing by now.
      var off = !autoplay() || o.noAuto || V.watch.mini || V.watch.side || V.watch.it !== it || b.hidden;
      if (off) { until = Date.now() + left * 1000; c.textContent = queued ? V.t('Play next') : V.t('Next episode'); if (V.watch.it !== it || b.hidden) { clearInterval(timer); timer = null; } return; }
      c.textContent = (queued ? V.t('Play next') : V.t('Next episode')) + ' ' + V.t('in {left} s', { left: left });
      // (By the clock: a page behind another window gets its timers late. It waited there altogether, so a film in a small
      // window of its own, on a TV through AirPlay, or behind something else stopped after one episode. V.autoNext asks
      // whether anybody's there. 3.1.1)
      left = Math.ceil((until - Date.now()) / 1000);
      // (The card goes first: "Are you still watching?" came up behind it, out of reach, with the countdown at 0 — and
      // that looked like Autoplay not working. 3.1.1)
      if (left <= 0) { hide(); V.autoNext ? V.autoNext(nx) : V.playUpNext(nx); }
    };
    clearInterval(timer);
    // (What plays next gets its head start now too, if the last minute and a half didn't give it one: credits
    // skipped, say. web/js/watch.js warmPlay; once per title.)
    if (nx && nx.k && V.warmPlay) V.warmPlay(nx, true);
    if (nx) { tick(); timer = setInterval(tick, 1000); }
    b.onclick = function (e) {
      e.stopPropagation();
      if (V.stillHere) V.stillHere();
      var a = e.target.closest('[data-ve]');
      if (!a) return;
      var w = a.dataset.ve;
      if (w === 'x') { hide(); return; }
      if (w === 'next') { hide(); V.playUpNext(nx); }
      else if (w === 'retry') { hide(); V.onEnded(); }
      else if (w === 'prev') { hide(); V.play(pv, { startAt: 0 }); }
      else if (w === 'random') { var r = V.randomEpisode(it); hide(); if (r) V.play(r, { startAt: 0 }); }
      else if (w === 'again') { hide(); V.play(it, { startAt: 0 }); }
      else if (w === 'episodes') { V.openSide('episodes'); }
      else if (w === 'page') { V.setMini(true); V.router.go(V.hrefOf(show)); }
    };
    // (Switched on: a countdown again even after "Not now" — o.noAuto kept it off for good. The interval starts over,
    // so the next second isn't cut short: tick() counts one down itself.)
    b.onchange = function (e) { if (e.target.hasAttribute('data-ve-auto')) { V.setAutoplay(e.target.checked); if (e.target.checked) o.noAuto = false; clearInterval(timer); timer = setInterval(tick, 1000); tick(); } };
    focusFirst(b);
  };

  // A film's "You might like" pictures: fetched in its last two minutes, so they're there the moment it ends (they
  // used to start loading only then — on a slow connection or TV the card came up with empty boxes), loaded straight
  // away rather than when "near the screen" (some TV browsers never looked again at a box that had been hidden), and a
  // picture that won't load tries the other source, then shows initials. (3.1.1: the title, in letters meant for a big
  // poster, ran out of the card at both ends, over the name written under it.)
  // (3.2.0: what the title's page has under "More like this" — the server's, which knows what each film is about and who
  // made it: lib/alike.js — less what they've seen; the guess made here only when it doesn't answer. And the next film of
  // its series asked for then too. That was only known when the film's own page had been open before it.)
  var likeOf = { k: '', list: [], next: null, ready: null };
  var fresh = function (x) { return x && x.t === 'movie' && V.pctOf(x.k) < 0.9 && !V.inList('hidden', x.k); };
  var likeFor = function (it) {
    if (likeOf.k === it.k) return likeOf;
    var o = likeOf = { k: it.k, list: [], next: null, ready: null };
    var like = V.api('/api/alike', { body: { k: it.k, n: 40 } }).then(function (r) { return ((r && r.keys) || []).map(V.entry).filter(fresh); }).catch(function () { return []; }).then(function (l) {
      if (l.length < 6 && V.similar) V.similar(it, 24).forEach(function (x) { if (fresh(x) && l.indexOf(x) < 0) l.push(x); });
      o.list = l.slice(0, 12);
    });
    // Its film series (from TMDB): the first part after this one that's here and not finished.
    var series = V.api('/api/collection/' + encodeURIComponent(it.k)).then(function (c) {
      var after = false;
      ((c && c.parts) || []).forEach(function (p) { var x = p.k && V.entry(p.k); if (p.me || (x && x.k === it.k)) after = true; else if (after && !o.next && x && V.pctOf(x.k) < 0.9) { o.next = x; o.name = c.name; } });
    }).catch(function () {});
    o.ready = Promise.all([like, series]);
    return o;
  };
  var pic = function (x) {
    var alt = x.i2 && x.i2 !== x.i ? ' data-alt="' + V.esc(x.i2) + '"' : '';
    return '<div class="art">' + (x.i || x.i2 ? '<img src="' + V.esc(x.i || x.i2) + '" alt="" decoding="async" referrerpolicy="no-referrer" data-fallback="' + V.esc(V.initials(x.n)) + '"' + (x.i ? alt : '') + '>' : '<span class="ini">' + V.esc(V.initials(x.n)) + '</span>') + '</div>';
  };
  var fetched = {};
  V.on('player-started', function (p) {
    var v = p && p.video;
    if (!v || v._likeHooked) return;
    v._likeHooked = true;
    v.addEventListener('timeupdate', function () {
      var it = V.watch.it, d = V.player && V.player.duration;
      if (!it || it.t !== 'movie' || !d || !isFinite(d) || d - V.player.position > 120 || fetched[it.k]) return;
      fetched[it.k] = 1;
      var o = likeFor(it);
      o.ready.then(function () { o.list.concat(o.next || []).forEach(function (x) { if (x.i) { var im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = x.i; } }); });
    });
  });

  /** A film ended: the next film of its series, then others like it. */
  V.showMovieEnd = function (it) {
    var b = box();
    if (!b) return;
    var o = likeFor(it);
    var draw = function (seriesNext, colName) {
      var items = (seriesNext ? [seriesNext] : []).concat(o.list.filter(function (x) { return !seriesNext || x.k !== seriesNext.k; })).slice(0, 12);
      // (Drawn again when the film's series arrives: a TV viewer already moving along the row keeps their place.)
      var had = document.activeElement && b.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') || document.activeElement.getAttribute('data-ve') : null;
      b.innerHTML = '<div class="ve-box wide"><div class="ve-top"><span class="dim small">' + V.t('“{n}” finished', { n: V.esc(it.n) }) + '</span><span class="sp"></span><button class="pbtn" data-ve="x" aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></div>' +
        (seriesNext ? '<div class="ve-next"><div class="ve-art poster">' + art(seriesNext) + '</div><div class="ve-info"><div class="dim small">' + V.t('Next in {esc}', { esc: V.esc(colName || V.t('the series')) }) + '</div><div class="ve-t">' + V.esc(seriesNext.n) + '</div>' + (seriesNext.plot ? '<p class="ve-plot">' + V.esc(seriesNext.plot) + '</p>' : '') + (seriesNext.y ? '<div class="dim small">' + seriesNext.y + '</div>' : '') + '</div></div>' : '') +
        (items.length > (seriesNext ? 1 : 0) ? '<div class="dim small ve-h">' + (seriesNext ? V.t('More like this') : V.t('You might like')) + '</div><div class="ve-row">' + items.filter(function (x) { return !seriesNext || x.k !== seriesNext.k; }).map(function (x) {
          return '<button class="ve-card" data-k="' + V.esc(x.k) + '"><span class="ve-p" style="--tint:' + V.tint(x.n) + '">' + pic(x) + '</span><span class="ve-n">' + V.esc(x.n) + '</span><span class="dim small">' + (x.y || '') + '</span></button>';
        }).join('') + '</div>' : '') +
        '<div class="ve-acts">' + (seriesNext ? '<button class="btn primary" data-ve="play" data-k="' + V.esc(seriesNext.k) + '" data-ve-first>' + V.icon('play') + ' ' + V.t('Play “{n}”', { n: V.esc(seriesNext.n) }) + '</button>' : '') +
        '<button class="btn" data-ve="again"' + (seriesNext ? '' : ' data-ve-first') + '>' + V.icon('restart') + ' ' + V.t('Watch again') + '</button><button class="btn" data-ve="close">' + V.t('Close') + '</button></div></div>';
      b.hidden = false; over(true);
      var back = had && (V.$('[data-k="' + had.replace(/"/g, '') + '"]', b) || V.$('[data-ve="' + had.replace(/"/g, '') + '"]', b));
      if (back) back.focus(); else focusFirst(b);
    };
    b.onclick = function (e) {
      e.stopPropagation();
      var c = e.target.closest('[data-k]');
      var a = e.target.closest('[data-ve]');
      if (a && a.dataset.ve === 'x') { hide(); return; }
      if (a && a.dataset.ve === 'close') { hide(); V.closePlayer(); return; }
      if (a && a.dataset.ve === 'again') { hide(); V.play(it, { startAt: 0 }); return; }
      if (c) { var x = V.entry(c.dataset.k); if (x) { hide(); V.play(x, { startAt: V.progressOf(x.k) && !V.progressOf(x.k).w ? V.progressOf(x.k).p : 0 }); } }
    };
    draw(o.next, o.name);
    // (Skipped to the end before they were here: drawn again when they are.)
    if (!o.list.length && !o.next) o.ready.then(function () { if (V.watch.it === it && !b.hidden && (o.list.length || o.next)) draw(o.next, o.name); });
  };

  // ------------------------------------------------------------ the player's menu: Autoplay
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      if (p.it && p.it.t === 'episode') main.push({ label: V.t('Autoplay next episode'), value: autoplay() ? V.t('On') : V.t('Off'), fn: function () { V.setAutoplay(!autoplay()); } });
    };
  })(V.playerMenuExtras);
})();
