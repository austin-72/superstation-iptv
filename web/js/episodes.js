/* The episodes on a series' page (title.js): the seasons as one line of numbers, then the season you're in, open at the
   episode you're at. On a computer and a phone it is a list, with the ones you've seen before it folded away; on a TV one
   row, that a remote goes along, so what comes under it on the page is one press down and not one per episode. */
'use strict';
(function () {
  var L = V.epl = {};
  /** A season longer than this many is shown in parts of PART: "1–50", "51–100"… */
  var LONG = 60, PART = 50;
  var PLAIN = /^(?:episode|\u00e9pisode|episodio|epis\u00f3dio|folge|aflevering|odcinek|avsnitt|afsnit)\s*\d+$/i;

  /** What's known of each season: [{ s, eps, soon, seen }], the specials last. coming: episodes that aren't here yet (TMDB's). */
  L.seasons = function (eps, coming) {
    var by = {}, out = [];
    var of = function (s) { if (!by[s]) { by[s] = { s: s, eps: [], soon: [], seen: 0 }; out.push(by[s]); } return by[s]; };
    eps.forEach(function (e) { var x = of(e.s); x.eps.push(e); if (V.pctOf(e.k) >= 1) x.seen++; });
    (coming || []).forEach(function (c) { of(c.s).soon.push(c); });
    return out.sort(function (a, b) { return (!a.s - !b.s) || a.s - b.s; });
  };

  /** Numbers skipped between two episodes that are here: { from, to }, or null. (Only between them, and only a few: a
   *  bigger jump is a way of numbering — 101, 201 — and not episodes that are missing.) */
  L.gap = function (a, b) {
    if (!a || !b || !(a.e > 0) || !(b.e > 0) || a.s !== b.s || a.s === 0) return null;
    var n = b.e - a.e - 1;
    return n >= 1 && n <= 12 && n === Math.floor(n) ? { from: a.e + 1, to: b.e - 1 } : null;
  };

  /** A long season's parts, by place in the list: [{ from, to, label }]; [] when it isn't long. */
  L.parts = function (list) {
    var out = [];
    if (list.length <= LONG) return out;
    for (var i = 0; i < list.length; i += PART) {
      var z = Math.min(list.length, i + PART) - 1;
      out.push({ from: i, to: z, label: list[i].e === list[z].e ? String(list[i].e) : list[i].e + '–' + list[z].e });
    }
    return out;
  };

  /** How many of the first ones are folded away when the place you're at is number `at` of the list: all before it — in
   *  two columns only whole lines, so the one before it may stay. (One isn't worth a button.) */
  L.fold = function (at, cols) {
    var n = at - at % (cols || 1);
    return n >= 2 ? n : 0;
  };

  /** "12. The Last Train"; "Episode 12" when it has no name of its own. */
  L.name = function (e) {
    var t = e.et && String(e.et).replace(/^\s+|\s+$/g, '');
    if (t && e.e != null && PLAIN.test(t)) t = ''; // (TMDB's own "Episode 12": not "12. Episode 12")
    return e.e == null ? t || V.epLabel(e) || e.n : t ? e.e + '. ' + t : V.t('Episode {n}', { n: e.e });
  };

  // The season (and part) someone went to on a series' page, for a few minutes: the page is drawn again under them when a
  // new catalogue arrives, and Back from a title picked there comes to it. Not once Play goes to another episode.
  var left = {};
  /**
   * Draws them in `host`. o: { it, eps, coming, resume(eps) → V.resumePoint's, changed(eps) after something was marked,
   * order() → whether another order of episodes can be picked }.
   * → { season() (the one that's shown), update(eps, coming) (more is known of them) }.
   */
  V.episodeList = function (host, o) {
    var it = o.it, eps = o.eps, coming = o.coming || [], tv = !!V.tvMode;
    var rp = o.resume(eps), seasons = L.seasons(eps, coming), begun = false;
    // It opens where you are: the season of the episode Play goes to — or, with all of it seen, of the last one you saw
    // (what's still to come is there), not season 1 again.
    var homeOf = function () { var h = rp.done && coming.length ? rp.done : rp.ep; return h ? h.s : seasons[0].s; };
    var was = left[it.k], shown = homeOf(), touched = false, part = 0, folded = 0, cols = 1, now = [], timer = 0;
    var here = function () { return rp.ep ? rp.ep.k : ''; }, keepPlace = function () { left[it.k] = { s: shown, part: part, ep: here(), at: Date.now() }; };
    if (was && (was.ep !== here() || Date.now() - was.at > 5 * 60e3 || !seasons.some(function (x) { return x.s === was.s; }))) was = null;
    if (was) { shown = was.s; touched = true; }
    var seasonOf = function (s) { return seasons.filter(function (x) { return x.s === s; })[0]; };
    var nameOf = function (s) { return s ? V.t('Season {s}', { s: s }) : V.t('Specials'); };
    var placeOf = function (list) { var k = rp.ep && !rp.done ? rp.ep.k : ''; for (var i = 0; i < list.length; i++) if (list[i].k === k) return i; return -1; };

    host.innerHTML = '<div class="eps-h"><h2 class="sr-only">' + V.t('Episodes') + '</h2>' +
      (seasons.length > 1 ? '<span class="eps-sl" aria-hidden="true">' + V.t('Season') + '</span><div class="eps-ss chips" role="group" aria-label="' + V.t('Season') + '" data-land></div>' : '<span class="eps-one">' + V.esc(seasons[0].eps.length ? V.plural(seasons[0].eps.length, 'episode') : nameOf(seasons[0].s)) + '</span>') +
      // (A TV, one season: its choices are in each episode's menu — here they were the first thing under Play, before the episodes.)
      (tv && seasons.length < 2 ? '' : '<button type="button" class="icon-btn eps-more" aria-haspopup="menu" aria-label="' + V.t('More for this season') + '" title="' + V.t('More for this season') + '">' + V.icon('dots') + '</button>') + '</div>' +
      '<div class="eps-parts chips" role="group" aria-label="' + V.t('Episodes') + '" data-land hidden></div><div class="eps' + (tv ? ' eps-row row-scroll' : '') + '"' + (tv ? ' data-land' : '') + '></div>';
    var strip = V.$('.eps-ss', host), pbar = V.$('.eps-parts', host), box = V.$('.eps', host);

    /** One of a line of choices brought to the middle of it. */
    var middle = function (line, b) { if (line && b && line.scrollWidth > line.clientWidth) line.scrollLeft = Math.max(0, b.offsetLeft - line.offsetLeft - (line.clientWidth - b.offsetWidth) / 2); };
    var drawStrip = function () {
      if (!strip) return;
      strip.innerHTML = seasons.map(function (x) {
        var all = x.eps.length > 0 && x.seen === x.eps.length, on = x.s === shown;
        return '<button type="button" class="chip' + (on ? ' on land' : '') + (all ? ' done' : '') + '" data-s="' + x.s + '" aria-pressed="' + on + '" aria-label="' + V.esc(nameOf(x.s) + ', ' + (x.eps.length ? V.plural(x.eps.length, 'episode') : V.t('{soon} coming', { soon: x.soon.length })) + (all ? ', ' + V.t('Watched') : '')) + '">' + (x.s ? x.s : V.t('Specials')) + (all ? V.icon('check', 'tiny') : '') + '</button>';
      }).join('');
    };
    var markStrip = function () {
      if (strip) V.$$('.chip', strip).forEach(function (b) { var on = +b.getAttribute('data-s') === shown; b.classList.toggle('on', on); b.classList.toggle('land', on); b.setAttribute('aria-pressed', String(on)); });
    };

    var art = function (e, no) {
      var img = e.i, alt = e.i2 && e.i2 !== img ? ' data-alt="' + V.esc(e.i2) + '"' : '';
      // (The number is under the picture: all there is when there's none, or when it doesn't load.)
      return '<span class="ep-art" style="--tint:' + V.tint(it.n) + '"><span class="ep-no num" aria-hidden="true">' + no + '</span>' + (img ? '<img src="' + V.esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer"' + alt + '>' : '');
    };
    // (What's playing now, if it's one of these: a phone held upright has this list under the video, and it went on
    // pointing at the episode before.)
    var airing = function () { var w = V.watch && V.watch.it; return w && w.t === 'episode' && (w.sk === it.k || V.showOf(w) === it) ? w.k : ''; };
    var row = function (e) {
      var pct = V.pctOf(e.k), seen = pct >= 1, half = pct > 0 && !seen, on = airing(), cur = on ? on === e.k : !!(rp.ep && !rp.done && rp.ep.k === e.k), p = half ? V.progressOf(e.k) : null, no = e.e == null ? '' : e.e;
      var left = p && p.d ? V.fmtLeft(p.d - p.p) : '';
      var say = V.epLabel(e) + (e.et ? ' ' + e.et : '') + (seen ? ', ' + V.t('Watched') : left ? ', ' + left : '');
      return '<div class="ep' + (cur ? ' cur' : '') + (seen ? ' seen' : half ? ' half' : '') + '" data-k="' + V.esc(e.k) + '"><button type="button" class="ep-play" data-ep="play" aria-label="' + V.t('Play {esc}', { esc: V.esc(say) }) + '">' + art(e, no) +
        '<span class="ep-pl">' + V.icon('play') + '</span>' + (seen ? '<span class="ep-ok">' + V.icon('check') + '</span>' : '') + (half ? '<span class="bar"><i style="width:' + pct * 100 + '%"></i></span>' : '') + '</span></button>' +
        '<div class="ep-body"><div class="ep-t"><b>' + V.esc(L.name(e)) + '</b>' + (V.isNewEpisode(it.k, e.k) ? ' <span class="badge new">' + V.t('New') + '</span>' : '') + '</div>' +
        '<div class="ep-m dim">' + [on === e.k ? '<span class="ep-left">' + V.t('Playing') + '</span>' : left ? '<span class="ep-left">' + V.esc(left) + '</span>' : cur && begun ? '<span class="ep-left">' + V.t('Up next') + '</span>' : '', e.d && !left ? V.fmtLen(e.d) : '', e.air ? V.esc(V.epAirDate(e.air)) : '', e.r ? '★ ' + e.r : '', V.downloads && V.downloads.here(e.k) ? '<span class="ep-here">' + V.icon('download', 'tiny') + ' ' + V.t('On this device') + '</span>' : ''].filter(Boolean).join(' · ') + '</div>' +
        (e.plot ? '<p class="dim">' + V.esc(e.plot) + '</p>' : '') + '</div>' +
        '<button type="button" class="icon-btn" data-ep="menu" aria-haspopup="menu" aria-label="' + V.t('More for this episode') + '">' + V.icon('dots') + '</button></div>';
    };
    // Episodes after the last one here (TMDB's): still to air, or aired and not on the lists yet. Not playable.
    var soonRow = function (c) {
      return '<div class="ep ep-soon" aria-disabled="true"><span class="ep-play">' + art(c, c.e) + '<span class="ep-when">' + V.esc(c.out ? V.t('Not here yet') : V.airsOn(c.air, true)) + '</span></span></span>' +
        '<div class="ep-body"><div class="ep-t"><b>' + V.esc(L.name(c)) + '</b></div><div class="ep-m dim">' + [c.air ? V.esc(c.out ? V.t('Aired {epAirDate} · not on your lists yet', { epAirDate: V.epAirDate(c.air) }) : V.airsOn(c.air)) : V.t('Date not known yet'), c.d ? V.fmtLen(c.d) : ''].filter(Boolean).join(' · ') + '</div>' + (c.plot ? '<p class="dim">' + V.esc(c.plot) + '</p>' : '') + '</div></div>';
    };
    var gapRow = function (g) {
      return '<div class="ep-gap dim">' + (g.from === g.to ? V.t('Episode {n} isn’t here', { n: g.from }) : V.t('Episodes {a}–{b} aren’t here', { a: g.from, b: g.to })) + '</div>';
    };

    /** The season (and part of it) that's chosen. keep: the same one drawn again — what was unfolded stays, and the place in a TV's row. */
    var draw = function (keep) {
      begun = eps.some(function (e) { return V.pctOf(e.k) > 0; });
      var se = seasonOf(shown), list = se.eps, parts = L.parts(list), at = placeOf(list), i;
      if (!keep) { part = 0; parts.forEach(function (x, n) { if (at >= x.from && at <= x.to) part = n; }); }
      if (was) { if (was.s === shown && was.part < Math.max(1, parts.length)) part = was.part; was = null; }
      pbar.hidden = !parts.length;
      pbar.innerHTML = parts.map(function (x, n) { return '<button type="button" class="chip sm' + (n === part ? ' on land' : '') + '" data-p="' + n + '" aria-pressed="' + (n === part) + '">' + x.label + '</button>'; }).join('');
      now = parts.length ? list.slice(parts[part].from, parts[part].to + 1) : list;
      at = placeOf(now);
      cols = tv ? 1 : (box.clientWidth || 0) >= 900 ? 2 : 1;
      if (!keep) folded = tv ? 0 : L.fold(at, cols);
      var last = !parts.length || part === parts.length - 1, sl = box.scrollLeft, h = '';
      if (folded) h += '<button type="button" class="btn eps-fold" data-unfold>' + V.icon('next') + '<span>' + V.t('Episodes {a}–{b}', { a: now[0].e, b: now[folded - 1].e }) + '</span>' + (now.slice(0, folded).every(function (e) { return V.pctOf(e.k) >= 1; }) ? '<span class="dim">' + V.t('Watched') + '</span>' : '') + '</button>';
      for (i = folded; i < now.length; i++) { var g = i > folded ? L.gap(now[i - 1], now[i]) : null; h += (g ? gapRow(g) : '') + row(now[i]); }
      if (last) h += se.soon.map(soonRow).join('');
      // (No pictures and no stories in the whole season: short lines, not a column of empty boxes.)
      var bare = !tv && now.length > 0 && !now.some(function (e) { return e.i || e.plot; });
      box.classList.toggle('eps-bare', bare);
      box.classList.toggle('eps-two', cols === 2);
      box.innerHTML = h;
      if (tv) {
        var rows = V.$$('.ep', box), to = rows[at < 0 ? 0 : at], b = to && V.$('.ep-play', to);
        if (b) b.classList.add('land');
        if (keep) box.scrollLeft = sl;
      }
    };
    /** The row at the episode you're at (with the one before it there too), and the chosen season and part in sight. */
    var place = function () {
      var rows = tv ? V.$$('.ep', box) : [], at = tv ? placeOf(now) : -1;
      if (tv) box.scrollLeft = at > 0 ? rows[at - 1].offsetLeft - rows[0].offsetLeft : 0;
      middle(strip, V.$('.chip.on', strip || host));
      if (!pbar.hidden) middle(pbar, V.$('.chip.on', pbar));
    };
    var choose = function (s) { clearTimeout(timer); timer = 0; if (s === shown) return; shown = s; markStrip(); draw(); place(); keepPlace(); };
    drawStrip(); draw();
    // (Once the rest of what came with the episodes is on the page too: a slow TV works out where things are once.)
    Promise.resolve().then(function () { if (document.documentElement.contains(host)) place(); });

    /** After something was marked: the numbers, where Play goes, and the list again, the focus where it was — on episode
     *  k's menu, or the season's, when it came from there. by: from somewhere else (the player, another device). */
    var again = function (k, by) {
      var el = document.activeElement, inIt = !el || el === document.body || host.contains(el), row = by && inIt && el && el.closest && el.closest('[data-k]');
      var what = row ? el.getAttribute('data-ep') : 'menu', chip = by && inIt && el && el.getAttribute ? el.getAttribute('data-s') !== null ? strip : el.getAttribute('data-p') !== null ? pbar : null : null;
      if (by && !row) inIt = false;
      if (row) k = row.getAttribute('data-k');
      rp = o.resume(eps); seasons = L.seasons(eps, coming);
      drawStrip(); draw(true); middle(strip, strip && V.$('.chip.on', strip));
      if (chip) { var cb = V.$('.chip.on', chip); if (cb) cb.focus({ preventScroll: true }); }
      if (k && inIt) { var r = V.$$('.ep', box).filter(function (x) { return x.getAttribute('data-k') === k; })[0], m = r && V.$('[data-ep=' + (what || 'menu') + ']', r); if (m) m.focus({ preventScroll: true }); }
      else if (!k && inIt) { var mb = V.$('.eps-more', host); if (mb) mb.focus({ preventScroll: true }); }
      o.changed(eps);
    };
    // An episode seen to its end while its series' page is under the small player, or on another device: ticked here too.
    var nSeen = function (l) { return l.reduce(function (n, x) { return n + x.seen; }, 0); }, wait = 0;
    // (And let go with the page: it kept each series opened, all its episodes drawn, until something was played.)
    var gone = V.on('route', function () { if (!document.documentElement.contains(host)) { gone(); off(); if (offPlaying) offPlaying(); } });
    var off = V.on('progress', function () {
      if (!document.documentElement.contains(host)) return off();
      clearTimeout(wait);
      wait = setTimeout(function () { if (document.documentElement.contains(host) && nSeen(L.seasons(eps, [])) !== nSeen(seasons)) again('', true); }, 400);
    });
    /** Several marked at once, with a way back: a press on the wrong line would change a whole season. */
    var mark = function (list, on, k) {
      var P = S.data.progress, was = list.map(function (e) { return P[e.k]; });
      var last = eps.indexOf(list[list.length - 1]), behind = on && rp.ep && !rp.done && eps.indexOf(rp.ep) > last && !!Object.keys(P).length;
      V.markWatched(list, on, behind).then(function () {
        V.toast(on ? V.tn(list.length, '{n} episode marked as watched', '{n} episodes marked as watched') : V.tn(list.length, '{n} episode marked as not watched', '{n} episodes marked as not watched'), { action: { label: V.t('Undo'), fn: function () {
          var back = list.filter(function (e, i) { return was[i] && was[i].w; }), none = list.filter(function (e, i) { return !(was[i] && was[i].w); });
          Promise.all([on ? V.markWatched(none, false) : null, on ? null : V.markWatched(back, true, true)]).then(function () {
            list.forEach(function (e, i) { if (was[i] && !was[i].w) V.saveProgress(e, was[i].p, was[i].d, true); });
            if (document.documentElement.contains(host)) again(k);
          }).catch(V.fail);
        } } });
      }).catch(V.fail);
      again(k);
    };
    var unseen = function (l) { return l.filter(function (e) { return V.pctOf(e.k) < 1; }); };

    host.onclick = function (e) {
      touched = true;
      var b = e.target.closest('[data-s], [data-p], [data-unfold], .eps-more, [data-ep], [data-k]');
      if (!b) return;
      if (b.hasAttribute('data-s')) return choose(+b.getAttribute('data-s'));
      if (b.hasAttribute('data-p')) { part = +b.getAttribute('data-p'); folded = 0; draw(true); keepPlace(); if (tv) box.scrollLeft = 0; middle(pbar, V.$('.chip.on', pbar)); var pb = V.$('[data-p="' + part + '"]', pbar); if (pb) pb.focus({ preventScroll: true }); return; }
      if (b.hasAttribute('data-unfold')) { folded = 0; draw(true); var first = V.$('.ep-play', box); if (first && e.detail === 0) first.focus({ preventScroll: true }); return; }
      if (b.classList.contains('eps-more')) return seasonMenu(b);
      var r = b.closest('[data-k]'), ep = r && V.entry(r.getAttribute('data-k'));
      if (!ep) return;
      if (b.getAttribute('data-ep') === 'menu') episodeMenu(b, ep); else V.play(ep);
    };
    host.addEventListener('focusin', function () { touched = true; });
    // With a remote: a season shows as the focus comes to it, a moment later (each would be drawn on the way to a far one);
    // Down, before that moment is over, goes into the season the focus is on.
    if (tv && strip) {
      strip.addEventListener('focusin', function (e) { var b = e.target.closest('[data-s]'); clearTimeout(timer); timer = 0; if (b && +b.getAttribute('data-s') !== shown) timer = setTimeout(function () { choose(+b.getAttribute('data-s')); }, 260); });
      strip.addEventListener('keydown', function (e) { var b = e.target.closest('[data-s]'); if (b && timer && (e.key === 'ArrowDown' || e.keyCode === 40)) choose(+b.getAttribute('data-s')); });
    }
    if (tv) box.addEventListener('focusin', function (e) {
      var b = e.target.closest('.ep-play'), was = V.$('.land', box);
      if (b && b !== was) { if (was) was.classList.remove('land'); b.classList.add('land'); }
    });
    // (The menu key on a remote or a keyboard: the options of the episode that has the focus.)
    box.addEventListener('keydown', function (e) {
      if (!(e.key === 'ContextMenu' || e.key === 'Info' || e.keyCode === 93 || e.keyCode === 457)) return;
      var r = e.target.closest('[data-k]'), ep = r && V.entry(r.getAttribute('data-k'));
      if (ep) { e.preventDefault(); e.stopPropagation(); episodeMenu(V.$('[data-ep=menu]', r), ep); }
    });

    if (!tv) var offPlaying = V.on('playing', function () { if (document.documentElement.contains(box)) draw(true); else offPlaying(); });
    // (OK held on a TV — tv.js V.holdMenu — and the right button of a mouse, as on a card.)
    box.addEventListener('contextmenu', function (e) {
      var r = e.target.closest('.ep[data-k]'), ep = r && V.entry(r.getAttribute('data-k'));
      if (!ep) return;
      e.preventDefault(); e.stopPropagation();
      episodeMenu(V.tvMode ? V.$('.ep-play', r) : V.$('[data-ep=menu]', r), ep);
    });

    function episodeMenu(b, ep) {
      var p2 = V.progressOf(ep.k), upTo = ep.s ? unseen(eps.filter(function (e, i) { return e.s && i <= eps.indexOf(ep); })) : [];
      V.menu(b, [
        { label: V.midway(p2) ? V.t('Resume') : V.t('Play'), icon: 'play', fn: function () { V.play(ep); } },
        p2 ? { label: V.t('Play from the start'), icon: 'restart', fn: function () { V.play(ep, { startAt: 0 }); } } : null,
        { label: p2 && p2.w ? V.t('Mark as not watched') : V.t('Mark as watched'), icon: 'check', fn: function () { if (p2 && p2.w) V.del('/api/history?k=' + encodeURIComponent(ep.k)).then(function () { delete S.data.progress[ep.k]; again(ep.k); }).catch(V.fail); else { V.saveProgress(ep, ep.d || 1, ep.d || 1, true); again(ep.k); } } },
        upTo.length > 1 ? { label: V.t('Mark everything up to here as watched'), icon: 'check', fn: function () { mark(upTo, true, ep.k); } } : null,
        { label: V.t('Send to someone…'), icon: 'send', area: 'messages', fn: function () { V.shareDialog(ep); } },
        V.downloads && !V.device.tv ? V.downloads.menuItem(ep) : null,
        V.canParty() ? { label: V.t('Watch together…'), icon: 'party', fn: function () { V.party.startDialog(ep); } } : null,
      ].concat(V.queue && !V.areaOff('queue') ? [{ sep: true }].concat(V.queue.menuItems(ep)) : [], tv && !strip ? [{ sep: true }].concat(seasonItems()) : []), tv ? { align: 'left', beside: true } : null);
    }
    function seasonMenu(b) { V.menu(b, [{ header: nameOf(shown) }].concat(seasonItems())); }
    function seasonItems() {
      var l = seasonOf(shown).eps, todo = unseen(l), s = shown;
      return [
        l.length ? { label: V.t('Play from episode {n}', { n: l[0].e }), icon: 'play', fn: function () { V.play(l[0], { startAt: 0 }); } } : null,
        todo.length ? { label: V.t('Mark the season as watched'), icon: 'check', fn: function () { mark(todo, true); } } : null,
        l.length > todo.length ? { label: V.t('Mark the season as not watched'), icon: 'x', fn: function () { mark(l.filter(function (e) { return S.data.progress[e.k]; }), false); } } : null,
        l.length && (S.settings.allowDownloads || S.profile.admin) && !V.device.tv ? { label: V.t('Download this season'), icon: 'download', fn: function () { V.downloads.chooseSeries(it, s); } } : null,
        o.order && o.order() ? { label: V.t('Episodes in the wrong order?'), icon: 'sort', fn: function () { V.episodeOrder(it); } } : null,
      ];
    }
    return {
      season: function () { return shown; },
      /** The same episodes with more known of them (their own names and pictures), and what's to come: as it was left.
       *  → false when it has to be made again (seasons that weren't there). */
      update: function (eps2, coming2) {
        var next = L.seasons(eps2, coming2 || []);
        if ((next.length > 1) !== !!strip || !next.some(function (x) { return x.s === shown; })) return false;
        eps = eps2; coming = coming2 || [];
        // (Nobody has done anything with it yet: where you are may be somewhere else now, a new season say.)
        if (!touched) { rp = o.resume(eps); seasons = next; shown = homeOf(); drawStrip(); draw(); place(); o.changed(eps); } else again('', true);
        return true;
      }
    };
  };
})();
