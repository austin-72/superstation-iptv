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
  function scope() {
    var d = V.$$('dialog[open]').pop();
    if (d) return d;
    var pl = V.$('#player-layer');
    if (pl && !pl.hidden && !pl.classList.contains('mini')) return pl;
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
    for (p = el.parentNode; p && p !== document.body && p.nodeType === 1; p = p.parentNode) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return;
    var r = rectOf(el), top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0, to = y;
    // Up to something that shows with the page at its top: the top, so its title comes back too.
    if (dir === 'up' && r.bottom + y <= vh - 40) to = 0;
    // (Going up, a little more than the thing itself: the name of its row.)
    else if (r.top < top + 12) to = y + r.top - top - (dir === 'up' ? 90 : 24);
    else if (r.bottom > vh - 40) to = y + Math.min(r.bottom - vh + 40, r.top - top - 24);
    if (Math.abs(to - y) < 2) return;
    var st = document.documentElement.style;
    if (st && 'scrollBehavior' in st) window.scrollTo({ top: Math.max(0, to), behavior: V.reduceMotion() ? 'auto' : 'smooth' });
    else window.scrollTo(0, Math.max(0, to));
  }
  function move(dir, from) {
    var root = scope();
    var cur = rectOf(from);
    var cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
    var row = from.closest('.row-scroll, .chips, .tabs, .pf-grid, .vp-row, .vp-center, .hero-acts, .tp-acts, .toast');
    var best = null, cands = [], vh = window.innerHeight;
    V.$$(SEL, root).forEach(function (el) {
      if (el === from) return;
      // (Where it is, first: down a long list most of what's drawn is far above or below, and the rest is only asked
      // of what's near — not of every one of the thousand buttons a channel list has after some scrolling.)
      var r = rectOf(el);
      if (r.width <= 2 || r.height <= 2 || r.bottom <= -vh || r.top >= vh * 2) return;
      if (dir === 'down' ? r.bottom <= cy : dir === 'up' ? r.top >= cy : dir === 'right' ? r.right <= cx : r.left >= cx) return;
      if (!visible(el) || el.closest('[hidden], .row-btn, .skip-link')) return;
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
    // Up while scrolled down the page: the page's own things above come before the header bar fixed at the top.
    if (dir === 'up' && window.pageYOffset > 50 && !from.closest('#topbar')) {
      var below = cands.filter(function (c) { return !c.el.closest('#topbar'); });
      if (below.length) cands = below;
    }
    // The search page's keyboard beside its results: Up and Down stay in the one you're in while there's more of it, and
    // Right from the keyboard goes to what's found (the best match, or a poster on the same line), not the chips above.
    var zone = from.closest('.sr-side, .search-out');
    if (zone) {
      var inZone = cands.filter(function (c) { return dir === 'up' || dir === 'down' ? zone.contains(c.el) : dir === 'right' && !zone.contains(c.el) && !!c.el.closest('.sr-rows') && c.r.top < vh; });
      if (inZone.length && (dir !== 'right' || !cands.some(function (c) { return zone.contains(c.el) && c.r.bottom >= cur.top && c.r.top <= cur.bottom; }))) cands = inZone;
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
      if (!from.closest('#topbar')) cands = cands.filter(function (c) { return !c.band || !c.el.closest('#topbar'); });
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
      cands.sort(function (a, b) { return a.band - b.band || a.d - b.d; });
    }
    // The nearest one that actually takes focus.
    for (var ci = 0; ci < cands.length && ci < 6; ci++) {
      cands[ci].el.focus({ preventScroll: true });
      if (document.activeElement === cands[ci].el) { best = cands[ci].el; break; }
    }
    if (best) {
      var sc = best.closest('.row-scroll');
      if (sc) { var r2 = best.getBoundingClientRect(), s = sc.getBoundingClientRect(); if (r2.left < s.left + 40 || r2.right > s.right - 40) sc.scrollBy({ left: r2.left - s.left - 48, behavior: V.reduceMotion() ? 'auto' : 'smooth' }); }
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: V.reduceMotion() ? 'auto' : 'smooth' });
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
  var last = null;
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || el === document.body || !el.getBoundingClientRect) return;
    var q = rectOf(el);
    last = { x: q.left + q.width / 2, y: q.top + q.height / 2 + window.pageYOffset, hash: location.hash, root: scope() };
  }, true);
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
  V.reduceMotion = function () { return document.documentElement.classList.contains('reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); };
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
      if (V.tvMode && tab && !inBar) { window.scrollTo(0, 0); tab.focus({ preventScroll: true }); return; }
      if (V.tvMode && inBar && page !== 'home') { V.router.go('#/home'); V.focusHomeTab(); return; }
      if (V.tvMode && inBar && page === 'home' && !V.inTvApp()) return;
      // (Opened straight on this page, with nothing of the app's to go back to: Home, rather than leaving the app.)
      if (location.hash && location.hash !== '#/home') V.router.back('#/home');
      // At Home inside one of the TV apps (tv-apps/): Back twice leaves, as TV apps do.
      else if (V.inTvApp()) {
        if (Date.now() - leaveAt < 2500) V.leaveApp();
        else { leaveAt = Date.now(); V.toast(V.t('Press Back again to leave'), { ms: 2400 }); }
      }
      return;
    }
    if (k === '/' && !(t && t.closest && t.closest('input, textarea, select, [contenteditable]')) && S.profile && V.$('#player-layer').hidden !== false) { e.preventDefault(); V.router.go('#/search'); return; }
    if (k === '/' && !(t && t.closest && t.closest('input, textarea, select')) && S.profile && V.watch && V.watch.mini) { e.preventDefault(); V.router.go('#/search'); return; }
    // The remote's menu / info key (or the keyboard's menu key) on a poster or channel: its options (My List, hide…).
    if ((k === 'ContextMenu' || k === 'Info' || e.keyCode === 93 || e.keyCode === 457) && t && t.closest && t.closest('a.card') && V.itemMenu) {
      var card = t.closest('a.card'), ent = V.entry(card.dataset.k);
      if (ent) { e.preventDefault(); V.itemMenu(card, ent); return; }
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
      if (V.tvMode && (dir === 'left' || dir === 'right') && t.tagName === 'INPUT' && t.type !== 'range') {
        try { edge = dir === 'right' ? t.selectionEnd >= t.value.length : t.selectionStart <= 0 && t.selectionEnd <= 0; } catch (e2) { edge = true; }
      }
      // (A drop-down list, with a remote — on a TV, or nothing but keys used here: the arrows move on, not through its
      // choices, which would change it — and the page — with every press. OK opens its choices.)
      if (!(t.tagName === 'SELECT' && remoteLike()) && !(t.tagName === 'INPUT' && vert) && !(vert && t.closest('.vp-seek')) && !ta && !edge) return;
    }
    var pl2 = V.$('#player-layer');
    if (pl2 && !pl2.hidden && !pl2.classList.contains('mini') && !(t && t.closest('.vp-menu, .vp-side, .vp-ctrl, .vp-top, .vp-center, .vp-msg, .vp-upnext, .vp-end, .vp-live, .vp-skip, dialog'))) return;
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
      if (!list.length) list = V.$$(SEL, root).filter(visible); // (a page with nothing in it yet: the header, so the remote isn't stuck)
      // Focus was lost because what had it was drawn again (a list refreshed after removing something, a pop-up
      // note closing): carry on from the nearest thing to where it was, rather than jumping back to the top.
      var first = nearLast(list, root) || list[0];
      if (first) { first.focus(); e.preventDefault(); }
      return;
    }
    if (move(dir, from)) e.preventDefault();
    // Nothing more in that direction close by (a long table, text): scroll the page instead, so it can still be read
    // and whatever is further down can be reached.
    else if ((dir === 'up' || dir === 'down') && scope() === document.body) {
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
