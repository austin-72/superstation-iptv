/* Remote-control / keyboard navigation: arrow keys move focus to the nearest item in that direction. */
'use strict';
(function () {
  var SEL = 'a[href], button:not([disabled]), [tabindex="0"], input:not([type=hidden]):not([disabled]), select, textarea, summary';
  // A visually hidden checkbox or radio (chips, switches) is reached through the label drawn for it.
  var rectOf = function (el) {
    var r = el.getBoundingClientRect();
    if (el.tagName === 'INPUT' && (r.width <= 2 || r.height <= 2)) { var l = el.closest('label'); if (l) return l.getBoundingClientRect(); }
    return r;
  };
  var visible = function (el) {
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
    // Inside a closed <details> (only its summary can be reached).
    var dt = el.closest('details:not([open])');
    if (dt && !(el.tagName === 'SUMMARY' && el.parentNode === dt)) return false;
    var r = rectOf(el);
    return r.width > 2 && r.height > 2 && r.bottom > -window.innerHeight && r.top < window.innerHeight * 2;
  };
  // (What stands beside something else on a page, top to bottom.)
  var COLUMNS = 'nav, aside, .groups, .sr-side, .trl-nav, .convs, .rn'; // (all of them on the page: looked for there, not in the whole document at every press)
  function scope() {
    var d = V.$$('dialog[open]').pop();
    if (d) return d;
    var pl = V.$('#player-layer'), note = document.activeElement;
    if (pl && !pl.hidden && !pl.classList.contains('mini') && note && note.closest && note.closest('#toasts')) return V.$('#toasts'); // (a note over the picture)
    // (In a list or a menu over the picture — channels, episodes, subtitles, settings — the arrows stay in it: Left went to a button underneath.)
    if (pl && !pl.hidden && !pl.classList.contains('mini')) { var on = document.activeElement; return (on && on.closest && on.closest('.vp-side, .vp-menu')) || pl; }
    var pf = V.$('#profiles');
    if (pf && !pf.hidden) return pf;
    return document.body;
  }
  /**
   * The page scrolled so that what has just got the focus is clear of the top bar and the bottom edge. (3.0.10: after Up
   * it was moved a fixed 120 px, at once, which stopped the smooth scroll that had just begun: going up past a row of
   * posters, or up from the episodes, the thing with the focus was above the screen or under the bar, a press or two in a
   * row. And browsers that don't know scroll-padding — Chrome before 69: Tizen 5, webOS 5 — always put it under the bar.)
   */
  function clearOfBar(el, dir) {
    var bar = V.$('#topbar'), vh = window.innerHeight, y = window.pageYOffset, p;
    if (el.closest('#topbar, #toasts, #player-layer')) return;
    // (In a list with its own scroll bar — the channel groups, the guide — it's that one that has moved.)
    for (p = el.parentNode; p && p !== document.body && p.nodeType === 1; p = p.parentNode) if (p.scrollHeight > p.clientHeight + (p.classList.contains('row-scroll') ? 60 : 1) && /auto|scroll/.test(getComputedStyle(p).overflowY)) return; // (a row that moves sideways counts as one too, by a few pixels of its cards' rings)
    var r = rectOf(el), top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0, to = y;
    // (Something playing small in the corner: what has the focus is above it, not underneath. 3.2.0)
    var mini = V.$('#player-layer.mini'), mr = mini && !mini.hidden ? mini.getBoundingClientRect() : null;
    if (mr && mr.height > 2 && r.right > mr.left && r.left < mr.right && r.height < mr.top - top - 24) vh = Math.min(vh, mr.top + 24);
    // Up to something that shows with the page at its top: the top, so its title comes back too.
    if (dir === 'up' && r.bottom + y <= vh - 40) to = 0;
    // (Going up, a little more than the thing itself: the name of its row.)
    else if (r.top < top + 12) to = y + r.top - top - (dir === 'up' ? 90 : 24);
    else if (r.bottom > vh - 40) to = y + Math.min(r.bottom - vh + 40, r.top - top - 24);
    if (Math.abs(to - y) < 2) return;
    var st = document.documentElement.style;
    if (st && 'scrollBehavior' in st) window.scrollTo({ top: Math.max(0, to), behavior: glide() });
    else window.scrollTo(0, Math.max(0, to));
  }
  // (3.2.0: an arrow held down where drawing is slow: straight to each. Every repeat began the sliding anew, some ten drawings
  // of the page for one step, and what has the focus was never quite where it was drawn.)
  var gliding = false;
  var glide = function () { if (V.reduceMotion() || (gliding && document.documentElement.classList.contains('lite'))) return 'auto'; V.glidedAt = Date.now(); return 'smooth'; }; // (glidedAt: ui.js scrollNow)
  /**
   * A note with something to press in it (Undo): with a remote it's what's under the last whole line on the screen. (3.2.0: it
   * came after the end of the page, thousands of posters down, and was gone after eight seconds.) Up from it, or the note
   * gone, is back where one was; Down goes on from there.
   */
  var noteFrom = null, miniFrom = null;
  V.noteOrigin = function () { return noteFrom && document.body.contains(noteFrom.el) ? noteFrom.el : null; };
  V.leaveNote = function () {
    var a = document.activeElement, n = noteFrom, view = V.$('#view');
    noteFrom = null;
    if (!n || (a && a !== document.body && !a.closest('#toasts'))) return false;
    if (a && a !== document.body) a.blur();
    // (Over the picture, whose buttons have gone meanwhile: the picture, not a button nobody sees.)
    var vp = n.el.closest('#player-layer .vp.idle');
    if (vp) { vp.focus(); return true; }
    if (document.body.contains(n.el) && visible(n.el)) n.el.focus({ preventScroll: true });
    else if (view && n.mark) V.focusBack(view, n.mark);
    last = n.last;
    V.focusNear();
    return true;
  };
  function move(dir, from, past) {
    var root = scope();
    if (noteFrom && from.closest('#toasts') && (dir === 'up' || dir === 'down')) {
      // (Several of them: one after another.)
      var notes = V.$$('#toasts .toast:not(.out) .toast-act').filter(visible), ni = notes.indexOf(from), nx = null;
      if (ni >= 0) for (ni += dir === 'down' ? 1 : -1; notes[ni] && !nx; ni += dir === 'down' ? 1 : -1) if (notes[ni].parentNode !== from.parentNode) nx = notes[ni];
      if (nx) { nx.focus({ preventScroll: true }); return true; }
      if (V.leaveNote()) { if (dir === 'down') move('down', document.activeElement, true); return true; }
    }
    var cur = rectOf(from);
    var cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
    var row = from.closest('.row-scroll, .chips, .tabs, .pf-grid, .vp-row, .vp-center, .hero-acts, .tp-acts, .toast');
    var best = null, cands = [], vh = window.innerHeight;
    // The bar at the top goes round: Left from Home is the picture at its other end (Settings, the other profiles), and Right
    // from there is Home again. (3.2.0: eight presses away, and Left from Home went nowhere.)
    if (V.tvMode && (dir === 'left' || dir === 'right') && root === document.body && from.closest('#topbar')) {
      var bar = V.$$('#topbar a[href], #topbar button').filter(visible), me = V.$('#topbar .me-btn'), i1 = bar.indexOf(from);
      var round = dir === 'right' && from === me ? bar.filter(function (x) { return !!x.closest('.mainnav'); })[0] : dir === 'left' && from.closest('.mainnav') && !bar.some(function (x, i) { return i < i1 && !!x.closest('.mainnav'); }) ? me : null;
      if (round) { round.focus({ preventScroll: true }); return true; }
    }
    V.$$(SEL, root).forEach(function (el) {
      if (el === from) return;
      // (Where it is, first: down a long list most of what's drawn is far above or below, and the rest is only asked
      // of what's near — not of every one of the thousand buttons a channel list has after some scrolling.)
      var r = rectOf(el);
      if (r.width <= 2 || r.height <= 2 || r.bottom <= -vh || r.top >= vh * 2) return;
      if (dir === 'down' ? r.bottom <= cy : dir === 'up' ? r.top >= cy : dir === 'right' ? r.right <= cx : r.left >= cx) return;
      if (!visible(el) || el.closest('[hidden], .row-btn, .skip-link') || (V.tvMode && el.id === 'brand')) return; // (the app's name: Home, which is beside it)
      if (root === document.body && el.closest('#player-layer:not(.mini), #profiles[hidden]')) return;
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var dx = x - cx, dy = y - cy;
      var main, cross;
      if (dir === 'right') { if (r.left < cur.right - 8 && dx <= 4) return; main = dx; cross = Math.abs(dy); }
      else if (dir === 'left') { if (r.right > cur.left + 8 && dx >= -4) return; main = -dx; cross = Math.abs(dy); }
      else if (dir === 'down') { if (r.top < cur.bottom - 8 && dy <= 4) return; main = dy; cross = Math.abs(dx); }
      else { if (r.bottom > cur.top + 8 && dy >= -4) return; main = -dy; cross = Math.abs(dx); }
      if (main <= 0) return;
      var d = main + cross * (dir === 'left' || dir === 'right' ? 3 : 1.2);
      // Stay in the same row when moving sideways.
      if ((dir === 'left' || dir === 'right') && row && !row.contains(el)) d += 2000;
      // Up/down: how far the gap is between the two edges, and how far apart they are sideways (0 if they overlap).
      var gap = dir === 'down' ? r.top - cur.bottom : dir === 'up' ? cur.top - r.bottom : 0;
      var side = Math.max(0, r.left - cur.right, cur.left - r.right);
      cands.push({ el: el, d: d, gap: gap, side: side, r: r });
    });
    // (What plays small in the corner lies over the lines there, nearer than the next of them: Up and Down pass it by.)
    var small = V.tvMode && root === document.body ? V.$('#player-layer.mini') : null;
    if (small && !small.hidden && (dir === 'up' || dir === 'down') && !small.contains(from)) cands = cands.filter(function (c) { return !small.contains(c.el); });
    // (A note lies over the last line there, too: only Down goes to it — Right from a programme went to the "Undo" on top of the one
    // beside it, and there was no way back to where one was. 3.2.0)
    if (V.tvMode && dir !== 'down' && !from.closest('#toasts')) cands = cands.filter(function (c) { return !c.el.closest('#toasts'); });
    // Up while scrolled down the page: the page's own things above come before the header bar fixed at the top.
    if (dir === 'up' && window.pageYOffset > 50 && !from.closest('#topbar')) {
      var below = cands.filter(function (c) { return !c.el.closest('#topbar'); });
      if (below.length) cands = below;
    }
    // The search page's keyboard beside its results: Up and Down stay in the one you're in while there's more of it, and
    // Right from the keyboard goes to what's found (the best match, or a poster on the same line), not the chips above.
    // Settings the same: its list of parts, and the part beside it. Admin's sections and the page beside them too (Down from
    // a button went to the list at the side, whose lines are closer together).
    var zone = from.closest('.sr-side, .search-out, .st-side, .st-wrap .settings, .adm-nav, .adm-main');
    if (zone) {
      var inZone = cands.filter(function (c) { return dir === 'up' || dir === 'down' ? zone.contains(c.el) : dir === 'right' && !zone.contains(c.el) && !!c.el.closest('.sr-rows, .adm-main') && c.r.top < vh; });
      // (Nothing found yet: not up to the buttons in the box above. 3.2.0)
      if (dir === 'right' && !inZone.length && zone.classList.contains('sr-side')) cands = cands.filter(function (c) { return zone.contains(c.el) || !!c.el.closest('.search-out'); });
      if (inZone.length && (dir !== 'right' || !cands.some(function (c) { return zone.contains(c.el) && c.r.bottom >= cur.top && c.r.top <= cur.bottom; }))) cands = inZone;
    }
    // Up and Down in a column (the groups of Live TV, the sections of Settings and of Admin) keep to it, past the space before
    // the next heading, and from beside it don't go into it: Left and Right do. (3.2.0: Down from the last of Admin's first
    // sections went into the page beside them, and the others couldn't be reached.)
    // (Which there are, once: a page has one or two, and a hundred things to look at.)
    var cols = V.tvMode && root === document.body && V.$('#view') ? V.$$(COLUMNS, V.$('#view')) : [], colOf = function (el) { for (var ci = cols.length; ci--;) if (cols[ci].contains(el)) return cols[ci]; return null; };
    if (cols.length && (dir === 'up' || dir === 'down') && !from.closest('#topbar, #toasts')) {
      var col = colOf(from), cr = col && col.getBoundingClientRect(), inCol = col ? cands.filter(function (c) { return col.contains(c.el); }) : [];
      cands = inCol.length ? inCol : cands.filter(function (c) {
        if (col) return (dir === 'down' ? c.r.top >= cr.bottom - 8 : c.r.bottom <= cr.top + 8) || !!c.el.closest('#topbar, #toasts');
        var b = colOf(c.el), br = b && b.getBoundingClientRect();
        return !b || br.bottom <= cur.top + 8 || br.top >= cur.bottom - 8;
      });
    }
    if (dir === 'up' || dir === 'down') {
      // The next line of things above/below comes first (even if what's in it is off to one side), then the nearest
      // one in that line — so Up from a row of chips reaches the filters above it rather than skipping to the header.
      // (Something that overlaps this one up/down — a tall row beside a short button — isn't "the next line".)
      var minGap = Infinity;
      var inToast = !!from.closest('#toasts');
      cands.forEach(function (c) { if (c.gap >= 0 && c.gap < minGap && (inToast || !c.el.closest('#toasts'))) minGap = c.gap; });
      cands.forEach(function (c) { c.band = c.gap >= 0 && c.gap <= minGap + 28 ? 0 : 1; });
      // A pop-up note floating at the bottom comes after the page itself (it's reached at the end of the page).
      if (!inToast) cands.forEach(function (c) { if (c.el.closest('#toasts')) c.band = 2; });
      cands.sort(function (a, b) { return a.band - b.band || (a.band ? a.d - b.d : a.side - b.side || a.d - b.d); });
      // Down from a page's name in the bar, and the first line holds nothing near it (Trailers, or the search box, at the far
      // right): the line after that. (3.2.0: Back and Down, and one was at the other side of the page.)
      if (dir === 'down' && V.tvMode && from.closest('#topbar .mainnav') && cands[0] && !cands[0].band && cands[0].side > window.innerWidth / 5) {
        var nearer = cands.filter(function (c) { return c.band === 1 && c.side < cands[0].side; });
        if (nearer.length) { minGap = Math.min.apply(null, nearer.map(function (c) { return c.gap; })); cands = nearer.filter(function (c) { return c.gap <= minGap + 28; }).sort(function (a, b) { return a.side - b.side || a.d - b.d; }); }
      }
      // (Over the picture too, from the player's buttons at the bottom: "Undo", and a reminder's "Cancel", were out of reach.)
      var note = dir === 'down' && V.tvMode && !past && !inToast && (root === document.body || (!cands.length && from.closest('.vp-ctrl'))) ? V.$$('#toasts .toast:not(.out) .toast-act').filter(visible)[0] : null;
      if (note && (!cands[0] || cands[0].band === 2 || cands[0].r.bottom > window.innerHeight)) { noteFrom = { el: from, mark: V.focusMark(V.$('#view')), last: last }; cands.unshift({ el: note }); }
      // Up into the bar: the page one is on (as Back does), not the app's name above whatever was at the left. From the
      // right of the screen still to Search and the rest there. (3.2.0)
      if (dir === 'up' && !from.closest('#topbar') && cands[0] && cands[0].el.closest('#topbar .mainnav')) {
        var tabOn = V.$('#topbar .mainnav a.on');
        if (tabOn && tabOn !== cands[0].el && visible(tabOn)) cands.unshift({ el: tabOn });
      }
      // Into Home's banner from above or below: its first button, Play or Resume. (3.2.0: Down from Home in the bar went to
      // "More info", which happens to be right under it.)
      // (And down to a dialog's buttons: Save or Start, not Close, which stands before it. 3.2.0)
      var foot = dir === 'down' && cands[0] && cands[0].el.closest('.dlg-f'), go = foot && !foot.contains(from) && V.$('.btn.primary:not([disabled])', foot);
      if (go && visible(go)) cands.unshift({ el: go });
      var acts = cands[0] && cands[0].el.closest('.hero-acts');
      if (acts && !acts.contains(from)) cands = cands.filter(function (c) { return acts.contains(c.el) && c.el.classList.contains('primary'); }).concat(cands);
    } else {
      // Left/right: things on the same line come first, so Right along the header doesn't drop into the page below.
      cands.forEach(function (c) { var q = c.r; c.band = q.bottom >= cur.top && q.top <= cur.bottom ? 0 : 1; });
      // Home's banner: "Right now" sits higher than the buttons and titles beside it, so it's never on their line.
      // Right from the last of them goes into it (not down to the chips under the banner); Left from it comes back.
      var hero = from.closest('.hero'), inRn = !!from.closest('.rn');
      if (hero && V.$('.rn', hero) && !cands.some(function (c) { return !c.band && hero.contains(c.el); })) {
        var across = cands.filter(function (c) { return hero.contains(c.el) && (dir === 'right' ? !inRn && !!c.el.closest('.rn') : inRn && !c.el.closest('.rn')); });
        if (across.length) { cands = across; row = null; }
      }
      // At the left/right edge of the page (the Live TV groups, say), stay put rather than jump up into the header
      // bar: Up gets there.
      // (Nor, from an end of the bar, down into the page. 3.2.0)
      var inTop = !!from.closest('#topbar');
      cands = cands.filter(function (c) { return inTop ? !!c.el.closest('#topbar') : !c.band || !c.el.closest('#topbar'); });
      // Live TV on a wide screen: Right from a channel goes to the panel about it (Watch, the heart, its programmes) and
      // Left from there back to that channel. (Only a channel on the same line as one of the panel's buttons got there:
      // from the first few, Right went up into the search box, and Left came back to another channel.)
      var ci = V.$('.ch-info', root), chr = ci && !ci.hidden && ci.offsetParent && (dir === 'right' ? from.closest('.chr') : from.closest('.ch-info'));
      if (chr) {
        var pair = cands.filter(function (c) { return dir === 'right' ? ci.contains(c.el) : c.el.classList.contains('chr') && c.el.getAttribute('data-k') === ci.getAttribute('data-k'); });
        if (pair.length) { cands = pair; cands.forEach(function (c) { c.band = 0; }); }
      }
      // At the end of a row of cards, chips or tabs, stay put rather than jumping to another line (or a pop-up note).
      if (row) cands = cands.filter(function (c) { return row.contains(c.el) || (!c.band && !c.el.closest('#toasts')); });
      // Nothing more on this line: stay put too, rather than go to something above or below that happens to be further that
      // way (from the last poster of a line to a button at the top). From a column to what's beside it, and back, it needn't be
      // on the line: the groups of Live TV, the sections of Settings, the search page's keyboard, a dialog's own columns. (3.2.0)
      if (V.tvMode && root === document.body && !inTop && !from.closest('#toasts, #player-layer')) cands = cands.filter(function (c) {
        if (!c.band) return true;
        if (!cols.length) return false;
        var a = colOf(from), b = colOf(c.el);
        return !!(a || b) && a !== b;
      });
      cands.sort(function (a, b) { return a.band - b.band || a.d - b.d; });
    }
    // What plays small in the corner: right of everything. Right from the end of a line goes to it (its cross first), and Left
    // from it back to where one was. (3.2.0: with a remote it was reached by luck, and went on with its sound.)
    if (small && !small.hidden) {
      if (dir === 'right' && !small.contains(from)) { cands = cands.filter(function (c) { return !small.contains(c.el); }); if (!cands.length) { var cross = V.$('[data-mini=close]', small) || V.$('[data-mini]', small); if (cross && visible(cross)) { miniFrom = from; cands = [{ el: cross }]; } } }
      // (Up and Down from it leave it too.)
      else if (dir !== 'right' && small.contains(from) && !(dir === 'left' && cands.some(function (c) { return small.contains(c.el) && !c.band; })) && miniFrom && document.body.contains(miniFrom) && visible(miniFrom)) cands = [{ el: miniFrom }];
    }
    // A line of things with one that's its place now (data-land, and .land on that one: a series' seasons and its episodes):
    // coming to it from above or below lands there, not on what happens to be nearest.
    var line = (dir === 'up' || dir === 'down') && cands[0] && (cands[0].el.closest('[data-land]') || (cands[0].el.classList.contains('eps-more') && V.$('[data-land]', cands[0].el.parentNode))); // (the season's … at its end: from an episode further along, too)
    if (line && !line.contains(from)) { var land = V.$('.land', line); if (land && land !== cands[0].el && visible(land)) cands.unshift({ el: land }); }
    // The nearest one that actually takes focus.
    for (var ci = 0; ci < cands.length && ci < 6; ci++) {
      cands[ci].el.focus({ preventScroll: true });
      if (document.activeElement === cands[ci].el) { best = cands[ci].el; break; }
    }
    // (Come to a box with something in it: at its end, so that Right goes on to Save beside it — not through it letter by letter.)
    if (best && V.tvMode && best.tagName === 'INPUT' && best.value && !best.hasAttribute('data-selall')) try { best.setSelectionRange(best.value.length, best.value.length); } catch (e2) {}
    if (best) {
      var sc = best.closest('.row-scroll');
      if (sc) { var r2 = best.getBoundingClientRect(), s = sc.getBoundingClientRect(); if (r2.left < s.left + 40 || r2.right > s.right - 40) sc.scrollBy({ left: r2.left - s.left - 48, behavior: glide() }); }
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: glide() });
      if (root === document.body) clearOfBar(best, dir);
      return true;
    }
    return false;
  }
  // Has a mouse (or a TV remote's pointer mode) been used here? Without one, and without touch, keys are all there is.
  var mouseUsed = false;
  document.addEventListener('mousemove', function (e) { if (e.movementX || e.movementY) mouseUsed = true; }, { passive: true });
  var remoteLike = function () { return V.tvMode || (!V.device.touch && !mouseUsed && !!V.device.tv); };
  // Where focus last was (page position), for when what had it disappears.
  var last = null, noteBelow = false;
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || el === document.body || !el.getBoundingClientRect) return;
    var q = rectOf(el);
    last = { x: q.left + q.width / 2, y: q.top + q.height / 2 + window.pageYOffset, hash: location.hash, root: scope() };
    // (A note's "▼ Undo" over the picture says so only while Down goes to it: on a channel it's the next channel.)
    var bel = V.tvMode && !!el.closest('.vp-ctrl, #toasts');
    if (bel !== noteBelow) { noteBelow = bel; document.body.classList[bel ? 'add' : 'remove']('note-below'); }
    // (Chosen by the page itself, above what's on the screen just now: Play, on a title's page drawn again.)
    away = V.tvMode && window.pageYOffset > 40 && offScreen(q) && q.bottom < 40 && Date.now() - (V.pressedAt || 0) > 600;
    seenAt = { el: el, top: q.top + window.pageYOffset, y: window.pageYOffset, x: last.x };
    if (V.tvMode && last.root === document.body && !el.closest('#toasts')) { onPage = last; last.sig = V.focusSig(el); var rw = el.closest('[data-row]'); last.row = rw && rw.getAttribute('data-row'); }
  }, true);
  /**
   * The page moved on by hand, with no key pressed, and what's chosen left behind: the right stick of a PlayStation's pad, a
   * remote's pointer or wheel, a finger. (3.2.1: focusNet below went by where the chosen thing is, and took it for pushed off
   * the screen by something new above it: scrolling down Movies on a PS4 jumped back to the top within a second, again and
   * again, and so did a page drawn again meanwhile.) Pushed off, it's further down the page than it was and the page hasn't
   * moved; left behind, the page has. (true: still so, for what has it now — the same place on a page drawn again.)
   */
  var seenAt = null, away = false;
  var offScreen = function (r) { return r.width > 0 && (r.bottom < 40 || r.top > window.innerHeight - 30); };
  V.scrolledAway = function (still) {
    var a = document.activeElement, view = V.$('#view');
    if (still) return (away = true);
    if (!V.tvMode || !a || !view || a === view || !view.contains(a)) return away;
    var r = rectOf(a);
    if (!offScreen(r)) return (away = false);
    // (Not while an arrow's own scrolling is on its way to it.)
    if (!away && seenAt && seenAt.el === a && Date.now() - (V.glidedAt || 0) > 900) away = Math.abs(r.top + window.pageYOffset - seenAt.top) < 4 || Math.abs(window.pageYOffset - seenAt.y) > 40;
    return away;
  };
  /** Then an arrow goes on from what's on the screen: the first line of it (Up: the last), nearest to where one was across. */
  function onScreen(dir) {
    var bar = V.$('#topbar'), top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0, vh = window.innerHeight, x = seenAt ? seenAt.x : 0, best = null, bd = Infinity;
    var all = V.$$(SEL, V.$('#view')).map(function (el) { return { el: el, r: rectOf(el) }; }).filter(function (c) { var m = c.r.top + c.r.height / 2; return c.r.width > 2 && c.r.height > 2 && m > top + 10 && m < vh - 10 && c.r.right > 0 && c.r.left < window.innerWidth && !c.el.closest('[hidden], .row-btn') && visible(c.el); });
    var whole = all.filter(function (c) { return c.r.top >= top - 4 && c.r.bottom <= vh + 4; }), cards = (whole.length ? whole : all).filter(function (c) { return c.el.getAttribute('data-k') !== null; });
    all = cards.length ? cards : whole.length ? whole : all;
    all.forEach(function (c) { var line = dir === 'up' ? vh - c.r.bottom : c.r.top - top, d = line * 20 + Math.abs(c.r.left + c.r.width / 2 - x); if (d < bd) { bd = d; best = c.el; } });
    return best;
  }
  /**
   * With a remote something on the screen always has the focus: when what had it was drawn again by itself (more of a title's
   * details came, a list was refreshed) and nothing has put it back within half a second or so, the same thing has it again,
   * or the nearest. (3.2.0: OK then did nothing until an arrow had been pressed.)
   */
  var onPage = null, lostAt = 0, offAt = 0, reading = null; // (reading: what had the remote as the page was moved on by itself, to read a long text)
  V.focusNet = function () {
    var a = document.activeElement, view = V.$('#view'), shell = V.$('#shell');
    if (view && view.style && view.style.minHeight) { offAt = lostAt = 0; return; } // (drawn again, and not all of it here yet: ui.js holdTall)
    // (Still chosen, but no longer on the screen: what's like a film came in above the name the remote had just gone down to.)
    if (V.tvMode && !document.hidden && a && view && a !== view && view.contains(a) && scope() === document.body) {
      var r = rectOf(a), out = offScreen(r), off = out && reading !== a && !V.scrolledAway() && Date.now() - (V.pressedAt || 0) > 600;
      if (!out) seenAt = { el: a, top: r.top + window.pageYOffset, y: window.pageYOffset, x: r.left + r.width / 2 };
      if (!off) offAt = 0; else if (!offAt) offAt = Date.now(); else { offAt = 0; clearOfBar(a, 'down'); }
    }
    if (!V.tvMode || document.hidden || (a && a !== document.body && a !== view) || !view || (shell && shell.hidden) || scope() !== document.body || V.$('.popmenu, .idle-screen')) { lostAt = 0; return; }
    if (!lostAt) { lostAt = Date.now(); return; }
    if (Date.now() - lostAt < 700) return;
    lostAt = 0;
    if (V.leaveNote()) return;
    var behind = V.scrolledAway();
    if (onPage && onPage.hash === location.hash) {
      if (a && a !== document.body) a.blur();
      V.focusBack(view, onPage);
      last = onPage;
      V.focusNear();
      a = document.activeElement;
      if (a && a !== document.body && !behind) clearOfBar(a, 'down');
    }
    if ((document.activeElement === document.body || document.activeElement === view) && V.startFocus) V.startFocus();
    if (behind) V.scrolledAway(true);
  };
  if (window.setInterval) window.setInterval(V.focusNet, 400);
  /** Of these, the one nearest to where focus last was on this page (null: it wasn't on this page). */
  var nearLast = function (list, root) {
    var first = null, bestD = Infinity;
    if (last && last.hash === location.hash && last.root === root) list.forEach(function (el) { var q = rectOf(el), dx = q.left + q.width / 2 - last.x, dy = q.top + q.height / 2 + window.pageYOffset - last.y, dd = dx * dx + dy * dy; if (dd < bestD) { bestD = dd; first = el; } });
    return first;
  };
  /**
   * The page was drawn again and what had the focus isn't on it any more (a row that has gone, a card that has moved out):
   * the nearest thing has it, so that something on the screen is always marked. (3.0.10: opening the app on a slow TV,
   * the first card had the focus, the banner and the rows then came in above it, and nothing was marked at all.)
   */
  V.focusNear = function () {
    var a = document.activeElement;
    if ((a && a !== document.body) || scope() !== document.body) return;
    var list = V.$$('#view button, #view a, #view .card').filter(visible), el = nearLast(list, document.body);
    if (el) el.focus({ preventScroll: true });
  };
  /**
   * A TV: where the remote was on the page as the player opened, and back there once it's made small or closed. (3.0.10:
   * the focus stayed in the player — inside the small one, with nothing on the page marked, and Down went on from the
   * corner of the screen: two channels further — or, closed, went to the first thing on the page.)
   */
  var kept = null;
  V.keepPlace = function () {
    var a = document.activeElement, view = V.$('#view');
    if (!V.tvMode || (a && a.closest && a.closest('#player-layer:not(.mini)'))) return; // (another channel from the player itself: still the first place)
    kept = a && view && a !== view && view.contains(a) ? { el: a, mark: V.focusMark(view), last: last, hash: location.hash } : null;
  };
  /** The small player closed with its own cross: back to where Right had come from, before the page is drawn again. (3.2.0: nothing was chosen for a second or two.) */
  V.leaveSmall = function () {
    var a = document.activeElement, el = miniFrom;
    miniFrom = null;
    if (V.tvMode && el && a && a.closest && a.closest('#player-layer.mini') && document.body.contains(el) && visible(el)) el.focus({ preventScroll: true });
  };
  V.returnToPlace = function () {
    var a = document.activeElement, view = V.$('#view');
    if (!V.tvMode || !view || (a && a !== document.body && !(a.closest && a.closest('#player-layer')))) return;
    if (!kept || kept.hash !== location.hash) return;
    if (a && a !== document.body) a.blur();
    if (view.contains(kept.el) && visible(kept.el)) kept.el.focus({ preventScroll: true });
    else if (kept.mark) V.focusBack(view, kept.mark);
    last = document.activeElement && document.activeElement !== document.body ? last : kept.last;
    V.focusNear();
  };
  /**
   * OK on a card — a poster, a channel, an episode, a programme: a short press opens or plays it, held down it opens its
   * options, as a long press does on a phone and the right button of a mouse. (3.2.0: only a remote with a menu key got to
   * them, and few have one.) So on a card a press counts when the button is let go. Where letting go of OK isn't told —
   * it hasn't been heard on this device yet, not once — it acts as it goes down, as it did.
   */
  V.HOLDS = 'a.card[data-k], a.lh-c[data-k], a.chr, .ep-play, .gp[data-s], .g-ch, .ol-b[data-k], .ol-card, .rn-row[data-rn-play], .mv-tile';
  var HOLD_MS = 550, held = null, heard = !!V.ls.get('okUp', 0);
  if (heard) document.documentElement.classList.add('holds'); // (an episode's … button goes: title.css)
  /** A card's options: whatever the right button of a mouse opens on it (ui.js, episodes.js, guide.js, onlater.js). */
  V.holdMenu = function (el) {
    var ev;
    try { ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window }); } catch (e) { ev = document.createEvent('Event'); ev.initEvent('contextmenu', true, true); }
    return !el.dispatchEvent(ev) || !!V.$('.popmenu');
  };
  var letGo = function () { if (held) clearTimeout(held.t); held = null; };
  document.addEventListener('keydown', function (e) {
    var ok = e.key === 'Enter' || e.keyCode === 13, now = Date.now(), h = held;
    if (!ok) { letGo(); return; }
    // (Still down: its repeats are for nobody — not for the menu that has just opened under them either. Some TVs don't
    // mark them as repeats: they come close on one another.)
    if (h && (e.repeat || !h.done || now - h.last < 250)) { h.last = now; e.preventDefault(); e.stopImmediatePropagation(); return; }
    letGo();
    var el = V.tvMode && heard && !e.repeat && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.target && e.target.closest ? e.target.closest(V.HOLDS) : null;
    if (!el || el !== e.target) return; // (a button on a card is a button)
    e.preventDefault();
    h = held = { el: el, last: now, done: false, sig: V.focusSig(el), t: setTimeout(function () {
      h.done = true; h.last = Date.now();
      V.ls.set('holdTip', 9); // (they know)
      var said = V.$('.tv-hold'); if (said) said.parentNode.removeChild(said);
      var on = document.activeElement;
      if (document.body.contains(el)) V.holdMenu(el); else if (on && on.closest && on.closest(V.HOLDS)) V.holdMenu(on);
    }, HOLD_MS) };
  }, true);
  document.addEventListener('keyup', function (e) {
    var h = held;
    if (!(e.key === 'Enter' || e.keyCode === 13)) return;
    if (!heard) { heard = true; V.ls.set('okUp', 1); document.documentElement.classList.add('holds'); }
    if (!h) return;
    letGo();
    if (h.done) return;
    // (Drawn again in the moment it was down — a minute gone by, something arrived: the same one, where the focus is now.)
    var el = document.body.contains(h.el) ? h.el : document.activeElement;
    if (el && (el === h.el || V.focusSig(el) === h.sig)) el.click();
  }, true);
  document.addEventListener('visibilitychange', letGo);
  /** Said quietly the first times the remote rests on a card, until it's been done: that there's more to a card than OK. */
  var tipT = null, tipped = false;
  document.addEventListener('focusin', function (e) {
    clearTimeout(tipT);
    var el = e.target;
    if (tipped || !V.tvMode || !heard || !el.closest || !el.closest(V.HOLDS) || (V.kidMode && V.kidMode())) return;
    var n = V.ls.get('holdTip', 0);
    if (n >= 3) { tipped = true; return; }
    tipT = setTimeout(function () {
      if (document.activeElement !== el || scope() !== document.body || V.$('.tv-tip, .popmenu') || V.$('#toasts > *')) return;
      tipped = true;
      V.ls.set('holdTip', n + 1);
      var tip = document.createElement('div');
      tip.className = 'tv-tip tv-hold';
      tip.setAttribute('role', 'status');
      tip.innerHTML = '<span>' + V.t('Hold <b>OK</b> for more') + '</span>';
      document.body.appendChild(tip);
      setTimeout(function () { tip.classList.add('out'); setTimeout(function () { if (tip.parentNode) tip.remove(); }, 400); }, 6000);
    }, 1400);
  }, true);
  /**
   * OK held down a little long, and arrows held down. A remote repeats a held key some 10 to 30 times a second.
   * - OK: only on what it was pressed on. (3.0.10: held for half a second on a poster it opened the film's page and, by
   *   then on its Play button, started the film; on a channel, it brought up the player's buttons.)
   * - Arrows: a repeat that has waited for the page is dropped. (On a slow TV they queued up behind the drawing, and the
   *   focus went on moving for seconds after the button was let go.)
   */
  var okOn = null;
  var late = function (e) {
    var ts = e.timeStamp || 0, now = ts > 1e12 ? Date.now() : window.performance && performance.now ? performance.now() : 0; // (before Chrome 49: by the clock)
    return ts > 0 && now - ts > 120;
  };
  document.addEventListener('keydown', function (e) {
    gliding = !!e.repeat; // (glide)
    var ok = e.key === 'Enter' || e.keyCode === 13;
    if (ok && !e.repeat) { okOn = e.target; return; }
    if (!e.repeat) return;
    if (ok ? e.target !== okOn : /^Arrow/.test(e.key) && scope() !== V.$('#player-layer') && late(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  /**
   * The TV apps in tv-apps/ are this same site opened inside a thin wrapper. Each gives the page a way out:
   * Android TV / Fire TV: TvApp.exit() (its own bridge); Samsung: tizen.application; LG: PalmSystem.
   * (A TV's ordinary browser has none of them, and there Back at Home does nothing, as before.)
   */
  var leaveAt = 0;
  V.inTvApp = function () { return !!((window.TvApp && window.TvApp.exit) || (window.tizen && window.tizen.application) || (window.PalmSystem && window.PalmSystem.platformBack)); };
  V.leaveApp = function () {
    try { if (window.TvApp && window.TvApp.exit) return window.TvApp.exit(); } catch (e) {}
    try { if (window.tizen && window.tizen.application) return window.tizen.application.getCurrentApplication().exit(); } catch (e2) {}
    try { if (window.PalmSystem && window.PalmSystem.platformBack) return window.PalmSystem.platformBack(); } catch (e3) {}
  };
  var still = null; // (asked for once: it's kept up to date by itself)
  V.reduceMotion = function () { if (!still) still = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : {}; return document.documentElement.classList.contains('reduce-motion') || !!still.matches; };
  document.addEventListener('keydown', function (e) {
    V.pressedAt = Date.now(); // (what can wait does, a moment: search.js schedule)
    var k = e.key;
    var dir = { ArrowRight: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up' }[k];
    var t = document.activeElement;
    var back = e.keyCode === 10009 || e.keyCode === 461 || k === 'BrowserBack' || k === 'GoBack';
    if (!back) V._homeTabAt = 0; // (the remote is on its way: Home in the bar no longer has to keep the focus)
    // (Back held down: one press. Its repeats would close a menu and then go back a page as well, go back several
    // pages, or — at Home in a TV app — count as the second press and leave the app.)
    if (back && e.repeat) {
      var plr = V.$('#player-layer');
      if (!(plr && !plr.hidden && !plr.classList.contains('mini'))) e.preventDefault();
      return;
    }
    // Back on a remote closes an open menu or dialog first (browsers only do that for Escape).
    if (back && V.$('.popmenu')) { e.preventDefault(); V.closeMenus(); return; }
    if (back && V.$('dialog[open]')) {
      var top = V.$$('dialog[open]').pop();
      if (top && top._dismiss) { e.preventDefault(); top._dismiss(); }
      return;
    }
    // Back button on TV remotes.
    if (back) {
      var pl = V.$('#player-layer');
      if (pl && !pl.hidden && !pl.classList.contains('mini')) return;
      e.preventDefault();
      // On one of the main sections (the ones in the top bar), Back goes up to that section's name in the bar first,
      // then from the bar to Home, then (at Home, in one of the TV apps) twice to leave — so Back never jumps out of a
      // section to wherever you happened to be before it. A page opened from one (a title, a channel) goes back to it.
      var page = document.body.dataset.page || 'home';
      var tab = V.$('#topbar .mainnav a[data-nav="' + page + '"]:not([hidden])');
      var inBar = !!(t && t.closest && t.closest('#topbar'));
      if (V.tvMode && tab && !inBar) { V.scrollNow(0); tab.focus({ preventScroll: true }); return; }
      if (V.tvMode && inBar && page !== 'home') { V.router.go('#/home'); V.focusHomeTab(); return; }
      // (Something still playing small: that stops first. Back, a few times, ends everything, wherever one is. 3.2.0)
      if (V.tvMode && inBar && page === 'home' && V.watch && V.watch.it && V.watch.mini && V.closePlayer) { V.closePlayer(); return; }
      if (V.tvMode && inBar && page === 'home' && !V.inTvApp()) return;
      // (Opened straight on this page, with nothing of the app's to go back to: Home, rather than leaving the app.)
      if (location.hash && location.hash !== '#/home') V.router.back('#/home');
      // At Home inside one of the TV apps (tv-apps/): Back twice leaves, as TV apps do.
      // (On a child's Home it goes to the first picture, and never out of the app: kidshome.js.)
      else if (V.kidMode && V.kidMode()) V.kidFocus();
      else if (V.inTvApp()) {
        if (Date.now() - leaveAt < 2500) V.leaveApp();
        else { leaveAt = Date.now(); V.toast(V.t('Press Back again to leave'), { ms: 2400 }); }
      }
      return;
    }
    if (k === '/' && !(t && t.closest && t.closest('input, textarea, select, [contenteditable]')) && S.profile && V.$('#player-layer').hidden !== false) { e.preventDefault(); V.router.go('#/search'); return; }
    if (k === '/' && !(t && t.closest && t.closest('input, textarea, select')) && S.profile && V.watch && V.watch.mini) { e.preventDefault(); V.router.go('#/search'); return; }
    // The remote's menu / info key (or the keyboard's menu key) on a card: its options (My List, hide…), as OK held down.
    if ((k === 'ContextMenu' || k === 'Info' || e.keyCode === 93 || e.keyCode === 457) && t && t.closest && t.closest(V.HOLDS)) {
      if (V.holdMenu(t.closest(V.HOLDS))) { e.preventDefault(); return; }
    }
    // The remote's play key on a film, an episode or a channel in a list: plays it, without its page first. (3.2.0)
    if ((k === 'MediaPlay' || k === 'MediaPlayPause') && t && t.closest && t.closest('a.card[data-k]') && !e.repeat && !(V.watch && V.watch.it)) {
      var pk = V.entry(t.closest('a.card').dataset.k);
      if (pk) { e.preventDefault(); V.play(pk); return; }
    }
    // OK on a drop-down list: the app's own menu of its choices, which a remote can walk (V.selectMenu).
    if (k === 'Enter' && t && t.tagName === 'SELECT' && !e.repeat && !t.multiple && V.selectMenu && V.selectMenu(t)) { e.preventDefault(); return; }
    // OK on a remote is Enter: tick a checkbox or pick a radio button (browsers only do that with Space).
    if (k === 'Enter' && t && t.tagName === 'INPUT' && (t.type === 'checkbox' || t.type === 'radio') && !e.repeat) { e.preventDefault(); t.click(); return; }
    if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
    if (t && (t.closest('input[type=text], input[type=search], input[type=password], input:not([type]), textarea, input[type=range], .g-canvas, .vp-seek, select') )) {
      // On a TV, Up/Down leave a text box or the seek bar (Left/Right still move the cursor / seek). A text area keeps
      // them while there's another line to go to.
      var vert = (dir === 'up' || dir === 'down') && V.tvMode;
      var ta = t.tagName === 'TEXTAREA' && vert && (dir === 'up' ? t.value.lastIndexOf('\n', t.selectionStart - 1) < 0 : t.value.indexOf('\n', t.selectionEnd) < 0);
      // And Left/Right leave a text box from its ends (to the buttons beside it — voice, the keyboard).
      var edge = false;
      if (V.tvMode && (dir === 'left' || dir === 'right') && (t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'TEXTAREA')) { // (3.2.0: a message's box too: Send beside it couldn't be reached)
        try { edge = dir === 'right' ? t.selectionEnd >= t.value.length : t.selectionStart <= 0 && t.selectionEnd <= 0; } catch (e2) { edge = true; }
      }
      // (A drop-down list, with a remote — on a TV, or nothing but keys used here: the arrows move on, not through its
      // choices, which would change it — and the page — with every press. OK opens its choices.)
      if (!(t.tagName === 'SELECT' && remoteLike()) && !(t.tagName === 'INPUT' && vert) && !(vert && t.closest('.vp-seek')) && !ta && !edge) return;
    }
    var pl2 = V.$('#player-layer');
    if (pl2 && !pl2.hidden && !pl2.classList.contains('mini') && !(t && t.closest('#toasts, .vp-menu, .vp-side, .vp-ctrl, .vp-top, .vp-center, .vp-msg, .vp-upnext, .vp-end, .vp-live, .vp-skip, dialog'))) return;
    if (t && (dir === 'left' || dir === 'right') && t.closest('.vp-skip')) return; // (the picture's own: watch.js)
    if (t && t.closest('.vp-menu') && (dir === 'up' || dir === 'down')) {
      e.preventDefault();
      var items = V.$$('.mi', t.closest('.vp-menu'));
      var i = items.indexOf(t);
      // (Focus on the menu itself, not an item: Down goes to the first, Up to the last.)
      var n = i < 0 ? items[dir === 'down' ? 0 : items.length - 1] : items[(i + (dir === 'down' ? 1 : -1) + items.length) % items.length];
      if (n) n.focus();
      return;
    }
    var from = t && t !== document.body ? t : null;
    if (!from) {
      var root = scope();
      var list = V.$$(root === document.body ? '#view button, #view a, #view .card' : SEL, root).filter(visible);
      if (!list.length && root === document.body) list = V.$$(SEL, V.$('#view')).filter(visible); // (a page with only a box to tick)
      if (!list.length) list = V.$$(SEL, root).filter(function (x) { return visible(x) && !x.closest('.skip-link, #brand'); }); // (a page with nothing in it yet: the header, so the remote isn't stuck)
      // Focus was lost because what had it was drawn again (a list refreshed after removing something, a pop-up
      // note closing): carry on from the nearest thing to where it was, rather than jumping back to the top.
      var first = nearLast(list, root) || list[0];
      if (root === document.body && window.pageYOffset > 40 && (!first || offScreen(rectOf(first)))) first = onScreen(dir) || first;
      if (first) { first.focus(); e.preventDefault(); }
      return;
    }
    if (reading !== from && scope() === document.body && (V.tvMode ? V.scrolledAway() : window.pageYOffset > 40 && V.$('#view') && V.$('#view').contains(from) && (from.id === 'view' || offScreen(rectOf(from))))) {
      // (With a keyboard on a computer the same: the wheel, then an arrow, was at the top again.)
      var seen = onScreen(dir);
      if (seen) { seen.focus({ preventScroll: true }); e.preventDefault(); if (document.activeElement === seen) { clearOfBar(seen, 'down'); return; } }
    }
    if (move(dir, from)) e.preventDefault();
    // Nothing more in that direction close by (a long table, text): scroll the page instead, so it can still be read
    // and whatever is further down can be reached.
    else if ((dir === 'up' || dir === 'down') && scope() === document.body) {
      // (Not while the rest of the page is on its way: Play went under the bar, with what comes after it not there yet. 3.2.0)
      if (V.tvMode && dir === 'down' && V.$('#view [data-loading], #view .spinner, #view .sk')) { e.preventDefault(); return; }
      reading = from;
      var y = window.pageYOffset;
      window.scrollBy(0, (dir === 'down' ? 1 : -1) * Math.round(window.innerHeight * 0.6));
      if (window.pageYOffset !== y) e.preventDefault();
    }
    // In a dialog, its own text: the page behind it scrolled instead, and a long text's end couldn't be read. (3.0.10)
    else if ((dir === 'up' || dir === 'down') && scope().tagName === 'DIALOG') {
      var db = V.$('.dlg-b', scope());
      if (db) db.scrollTop += (dir === 'down' ? 1 : -1) * Math.round(db.clientHeight * 0.6);
      e.preventDefault();
    }
  });
  /** Home in the top bar takes focus (the app opening, or Back from the bar): where a remote starts, on every device. */
  V.focusHomeTab = function () {
    V._homeTabAt = Date.now();
    var go = function (n) {
      var a = V.$('#topbar .mainnav a[data-nav=home]');
      var pl = V.$('#player-layer'); // (small in its corner, it's not in the way: Back to Home left the bar on the page before)
      if (a && a.offsetParent && !V.$('dialog[open]') && (!pl || pl.hidden !== false || pl.classList.contains('mini'))) { a.focus({ preventScroll: true }); return; }
      if (n < 20) setTimeout(function () { go(n + 1); }, 150);
    };
    go(0);
  };
  /** Moves focus with the arrow keys from `from` (for pages that handle arrows themselves, at their edges). */
  V.tvMove = function (dir, from) { return move(dir, from); };
})();
