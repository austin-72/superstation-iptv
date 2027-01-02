/* The play queue: films, series and episodes lined up to play one after another ("Play next", "Add to queue" on
   title pages and in the … menus). When something ends, the next one starts with the usual "Up next" countdown
   (watch.js asks V.queue.after). The queue is kept on the server with the profile's other data, so it's the same on
   every device of the profile; something leaves it when it starts playing. View and change it in My stuff → Queue
   or from the player's menu (Your queue). */
'use strict';
(function () {
  var Q = V.queue = {};
  var list = Q.list = function () { return (S.data && S.data.queue) || []; };
  var find = function (k) { var l = list(); for (var i = 0; i < l.length; i++) if (l[i].k === k) return l[i]; return null; };
  Q.has = function (k) { return !!find(k); };
  var alive = function (el) { return document.documentElement.contains(el); };
  var queueable = function (it) { return !!it && (it.t === 'movie' || it.t === 'show' || it.t === 'episode'); };
  Q.queueable = queueable;

  // ------------------------------------------------------------ what each entry is
  /** The catalogue item for an entry, or a stand-in from what was saved (episodes some series only load when opened). */
  var entryOf = function (q) {
    var it = V.entry(q.k);
    if (it) return it;
    var show = q.sk ? V.entry(q.sk) : null;
    return { k: q.k, t: q.t, n: q.n || (show && show.n) || V.t('Unknown'), sk: q.sk, i: show ? show.i : '', missing: true };
  };
  /** Episodes of series that only load when opened: load them, so queued ones can be shown and played. */
  var warmed = {};
  var warm = function (redraw) {
    list().forEach(function (q) {
      var show = q.t === 'episode' && q.sk && !V.entry(q.k) ? V.entry(q.sk) : null;
      if (!show || warmed[show.k]) return;
      warmed[show.k] = 1;
      V.loadEpisodes(show).then(function () { if (redraw) redraw(); }, function () {});
    });
  };
  /** The first queued thing that isn't what's playing (marked queued: true, for watch.js). */
  Q.after = function (it) {
    if (V.areaOff('queue')) return null; // (switched off: what's queued doesn't decide what plays next)
    var l = list();
    for (var i = 0; i < l.length; i++) {
      var q = l[i];
      if (it && (q.k === it.k || (q.t === 'show' && q.k === it.sk))) continue;
      var e = entryOf(q);
      // (One that isn't here any more is passed over: it was "up next", and nothing came after it. It stays in the list: a provider
      // that leaves a film out one day often has it back the next. 3.4.0)
      if (e.missing && !(q.sk && V.entry(q.sk)) && !S.catalogLoading) continue;
      return Object.assign({}, e, { queued: true, qk: q.k });
    }
    return null;
  };

  // ------------------------------------------------------------ changing it
  var local = function (op) {
    var l = list().slice();
    var i = -1;
    l.forEach(function (x, j) { if (x.k === op.k || (op.item && x.k === op.item.k)) i = j; });
    if (op.op === 'add' || op.op === 'next') {
      if (i >= 0) l.splice(i, 1);
      var e = { k: op.item.k, t: op.item.t, n: op.item.n, sk: op.item.sk, at: Date.now() };
      if (op.op === 'next') l.unshift(e); else l.push(e);
    } else if (op.op === 'remove') { if (i >= 0) l.splice(i, 1); }
    else if (op.op === 'played') l = l.filter(function (x) { return x.k !== op.k && !(op.sk && x.t === 'show' && x.k === op.sk); });
    else if (op.op === 'move' && i >= 0) { var x = l.splice(i, 1)[0]; l.splice(V.clamp(i + op.by, 0, l.length), 0, x); }
    else if (op.op === 'clear') l = [];
    else if (op.op === 'back') op.items.forEach(function (x) { if (!l.some(function (y) { return y.k === x.k; })) l.splice(V.clamp(x.at, 0, l.length), 0, { k: x.k, t: x.t, n: x.n, sk: x.sk, at: Date.now() }); });
    return l;
  };
  /** Changes it here at once, then on the server (whose answer is the truth: another device may have changed it too). */
  var send = function (op, done) { // (done: it's that way here already)
    if (!S.data) return Promise.resolve([]);
    if (!done) S.data.queue = local(op);
    changed();
    return V.api('/api/queue', { body: op }).then(function (r) { S.data.queue = r.queue || []; changed(); return S.data.queue; }, function (e) {
      V.fail(e);
      return V.api('/api/queue').then(function (r) { S.data.queue = r.queue || []; changed(); });
    });
  };
  var itemOf = function (it) { return { k: it.k, t: it.t, n: it.t === 'episode' ? ((V.showOf(it) || {}).n || it.n) + ' ' + V.epLabel(it) : it.n, sk: it.sk || '' }; };
  Q.add = function (it, next) {
    if (!queueable(it)) return;
    send({ op: next ? 'next' : 'add', item: itemOf(it) });
    V.toast(next ? V.t('“{nameOf}” plays next', { nameOf: nameOf(it) }) : V.t('Added to your queue'), { action: { label: V.t('See queue'), fn: Q.open } });
  };
  /** Taken out, with Undo: back where they were (3.2.0). */
  var backTo = function (gone, said) { V.toast(said, { action: { label: V.t('Undo'), fn: function () { send({ op: 'back', items: gone }); } } }); };
  Q.remove = function (k) { return send({ op: 'remove', k: k }); };
  var takeOut = function (k) {
    var i = list().map(function (x) { return x.k; }).indexOf(k), q = list()[i];
    if (!q) return;
    send({ op: 'remove', k: k });
    backTo([{ k: q.k, t: q.t, n: q.n, sk: q.sk, at: i }], V.t('Removed “{n}”', { n: titleOf(entryOf(q)) }));
  };
  Q.move = function (k, by) { return send({ op: 'move', k: k, by: by }); };
  Q.clear = function () { return send({ op: 'clear' }); };
  var clearAll = function () { var was = list().map(function (q, i) { return { k: q.k, t: q.t, n: q.n, sk: q.sk, at: i }; }); Q.clear(); backTo(was, V.t('Queue cleared')); };
  /** Plays an entry (or what Q.after returned). */
  Q.play = function (x) {
    var q = find(x.qk || x.k) || x;
    var it = V.entry(q.k);
    if (it) return V.play(it);
    var show = q.sk ? V.entry(q.sk) : null;
    if (!show && S.catalogLoading && !x.asked) return V.wantItems([q.k, q.sk]).then(function () { Q.play(Object.assign({}, x, { asked: true })); }); // (still on its way here: it was "not available any more", and taken out)
    if (!show) { V.toast(V.t('“{x}” isn’t available any more', { x: (q.n || V.t('That')) }), { error: true }); Q.remove(q.k); return; }
    V.loadEpisodes(show).then(function () {
      var ep = V.entry(q.k);
      if (ep) V.play(ep); else { V.toast(V.t('That episode isn’t available any more'), { error: true }); Q.remove(q.k); }
    }).catch(V.fail);
  };

  // Something starts playing: it leaves the queue (a queued series when any of its episodes starts).
  V.on('playing', function (it) {
    if (!it || !queueable(it) || !S.data) return;
    if (list().some(function (q) { return q.k === it.k || (q.t === 'show' && q.k === it.sk); })) send({ op: 'played', k: it.k, sk: it.sk || '' });
    else nextButton();
  });

  // ------------------------------------------------------------ menus
  var nameOf = function (it) { return it.t === 'episode' ? ((V.showOf(it) || {}).n || it.n) + ' ' + V.epLabel(it) : it.n; };
  /** "Play next" and "Add to queue" (or "Remove from queue") for a … menu. */
  Q.menuItems = function (it) {
    if (!queueable(it) || V.areaOff('queue')) return [];
    var inQ = Q.has(it.k);
    return [
      { label: V.t('Play next'), icon: 'skipnext', fn: function () { Q.add(it, true); } },
      inQ ? { label: V.t('Remove from queue'), icon: 'x', fn: function () { Q.remove(it.k); V.toast(V.t('Removed from your queue')); } } : { label: V.t('Add to queue'), icon: 'playlist', fn: function () { Q.add(it, false); } },
    ];
  };
  /** The queue button on a title page. */
  Q.menu = function (anchor, it) {
    V.menu(anchor, [{ header: V.t('Your queue') + (list().length ? ' (' + list().length + ')' : '') }].concat(Q.menuItems(it), [{ label: V.t('See your queue'), icon: 'list', fn: Q.open }]));
  };
  var prevItemExtras = V.itemMenuExtras;
  V.itemMenuExtras = function (items, it, isCh) {
    if (prevItemExtras) prevItemExtras(items, it, isCh);
    var add = Q.menuItems(it);
    if (!add.length) return;
    // Right after Play / Details.
    var at = 0;
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].icon === 'play') at = i + 1;
    if (at && items[at] && items[at].icon === 'info') at++;
    items.splice.apply(items, [at || 1, 0].concat(add));
  };
  var prevPlayerExtras = V.playerMenuExtras;
  V.playerMenuExtras = function (p, main, pages) {
    if (prevPlayerExtras) prevPlayerExtras(p, main, pages);
    if (!p.it || p.it.t === 'catchup' || V.areaOff('queue')) return;
    var n = list().length;
    // (Opened once the menu has closed and given the focus back, so the focus can go into the panel.)
    main.push({ label: V.t('Your queue'), value: n ? V.plural(n, 'title') : V.t('Empty'), fn: function () { setTimeout(Q.openSide, 0); } });
  };

  // ------------------------------------------------------------ the queue view (My stuff → Queue, and in the player)
  /** Opens the queue: beside the video while watching, otherwise its page. */
  Q.open = function () {
    if (V.watch && V.watch.it && !V.watch.mini && !V.$('#player-layer').hidden) return Q.openSide();
    V.router.go('#/mine/queue');
  };
  var subOf = function (it, q) {
    if (it.missing && !(q.sk && V.entry(q.sk)) && !S.catalogLoading) return V.t('No longer available');
    if (it.missing) return it.t === 'episode' ? V.t('Episode') : V.TYPE_NAMES[it.t] || '';
    if (it.t === 'episode') return [V.epLabel(it), it.et].filter(Boolean).join(' · ');
    if (it.t === 'show') return V.t('Series · carries on where you left off');
    return [V.t('Movie'), it.y, it.d ? V.fmtLen(it.d) : ''].filter(Boolean).join(' · ');
  };
  var titleOf = function (it) { return it.t === 'episode' ? ((V.showOf(it) || {}).n || it.n) : it.n; };
  // (3.2.0: a row plays; its handle moves it — dragged with a finger or the mouse, or, on a remote and a keyboard, taken up
  // with OK, moved with Up and Down, and put down with OK. It was four buttons a row, and a press for every place it moved.)
  var held = ''; // (the one that's been taken up)
  var rows = function (compact) {
    var l = list();
    return '<ol class="q-list' + (compact ? ' compact' : '') + '">' + l.map(function (q, i) {
      var it = entryOf(q);
      // An episode's own still is landscape; posters (films, series, an episode without a still) stay uncropped, upright.
      var wide = it.t === 'episode' && !!it.i && !it.missing;
      var img = it.i || (it.t === 'episode' ? (V.showOf(it) || {}).i : '');
      var pct = it.t === 'movie' || it.t === 'episode' ? V.pctOf(it.k) : 0;
      var t = titleOf(it);
      return '<li class="q-row' + (held === q.k ? ' held' : '') + '" data-k="' + V.esc(q.k) + '"><button class="q-main" data-q="play" aria-label="' + V.t('Play {t}', { t: V.esc(t) }) + '"><span class="q-n num">' + (i + 1) + '</span>' +
        '<span class="q-slot"><span class="q-art ' + (wide ? 'wide' : 'tall') + '" style="--tint:' + V.tint(t) + '">' + (img ? '<img src="' + V.esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false" data-rm>' : '<span class="ini">' + V.esc(V.initials(t)) + '</span>') + (pct > 0 && pct < 1 ? '<span class="bar"><i style="width:' + Math.round(pct * 100) + '%"></i></span>' : '') + '</span></span>' +
        '<span class="q-b"><b class="truncate">' + V.esc(t) + '</b><span class="dim small truncate">' + V.esc(subOf(it, q)) + '</span></span></button>' +
        '<span class="q-acts"><button class="icon-btn q-grip" data-q="grip" aria-pressed="' + (held === q.k) + '" aria-label="' + V.t('Move {t}: press, then up or down', { t: V.esc(t) }) + '" title="' + V.t('Move') + '"' + (l.length > 1 ? '' : ' disabled') + '>' + V.icon('sort') + '</button>' +
        '<button class="icon-btn" data-q="del" aria-label="' + V.t('Remove {t} from the queue', { t: V.esc(t) }) + '" title="' + V.t('Remove') + '">' + V.icon('x') + '</button></span></li>';
    }).join('') + '</ol>';
  };
  /** How long it all is, and when it's over: '' unless each says how long it is. */
  var lengthOf = function (l) {
    var secs = 0, ok = l.length > 0;
    l.forEach(function (q) { var it = entryOf(q), pr = V.progressOf(it.k); if (!it.d || it.t === 'show') ok = false; else secs += it.d - (V.midway(pr) && pr.p < it.d ? pr.p : 0); });
    return ok ? ' · ' + V.fmtLen(secs) + ' · ' + V.t('ends at {t}', { t: V.fmtClock(Date.now() + secs * 1000) }) : '';
  };
  var EMPTY_TEXT = V.t('Choose <b>Play next</b> or <b>Add to queue</b> on a film, series or episode (on its page or in its {icon} menu). They play one after another, on any of your devices.', { icon: V.icon('dots', 'tiny') });
  /** Draws the queue into host and keeps it up to date. compact: the player's side panel. */
  var draw = function (host, compact) {
    var l = list();
    var focus = document.activeElement && host.contains(document.activeElement) ? document.activeElement : null;
    var keep = focus && focus.closest('[data-k]') ? { k: focus.closest('[data-k]').dataset.k, q: focus.dataset.q } : null;
    host.innerHTML = (l.length ? '<div class="page-tools q-tools">' + (compact ? '' : '<span class="dim">' + V.plural(l.length, 'title') + V.esc(lengthOf(l)) + '</span><span class="sp"></span>') +
      '<button class="btn sm primary" data-q="start">' + V.icon('play') + ' ' + V.t('Play the queue') + '</button><button class="btn sm" data-q="clear">' + V.icon('trash') + ' ' + V.t('Clear') + '</button></div>' + rows(compact)
      : (compact ? '<p class="dim">' + V.t('Your queue is empty.') + '</p><p class="dim small">' + EMPTY_TEXT + '</p>' : V.empty(V.t('Your queue is empty'), EMPTY_TEXT, '<div class="btn-row empty-acts"><a class="btn" href="#/movies">' + V.t('Browse movies') + '</a><a class="btn" href="#/series">' + V.t('Browse series') + '</a></div>', 'playlist')));
    // Keep the focus where it was (a remote moving something up several times in a row).
    if (keep) {
      var row = V.$('[data-k="' + (window.CSS && CSS.escape ? CSS.escape(keep.k) : keep.k) + '"]', host);
      var b = row && (V.$('[data-q="' + keep.q + '"]:not([disabled])', row) || V.$('[data-q=play]', row));
      if (b) { b.focus({ preventScroll: true }); if (held && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); } else { var f = V.$('[data-q]', host) || V.$('a[href], button', host); if (f) f.focus(); }
    } else if (focus) {
      // (Play the queue or Clear: the same button, or the first one there is once it's empty.)
      var same = focus.dataset.q && V.$('[data-q="' + focus.dataset.q + '"]', host), first = same || V.$('[data-q], a[href], button', host);
      if (first) first.focus();
    }
    warm(function () { if (alive(host)) draw(host, compact); });
  };
  var act = function (e, host, compact) {
    var b = e.target.closest('[data-q]');
    if (!b || b.disabled) return false;
    e.stopPropagation();
    var a = b.dataset.q;
    var row = b.closest('[data-k]');
    var k = row && row.dataset.k;
    if (a === 'start') { var first = Q.after(null) || list()[0]; if (first) Q.play(first); }
    else if (a === 'clear') clearAll();
    else if (a === 'play') Q.play(find(k) || { k: k });
    else if (a === 'grip') {
      var was = host._dragged; host._dragged = false;
      if (was) return true;
      if (V.device.touch && !V.tvMode) {
        var n = list().length, i = list().map(function (x) { return x.k; }).indexOf(k), by = function (d, label, icon) { return { label: label, icon: icon, fn: function () { Q.move(k, d); } }; };
        V.menu(b, [i ? by(-i, V.t('To the top'), 'up') : null, i > 1 ? by(-1, V.t('Move up'), 'up') : null, i < n - 2 ? by(1, V.t('Move down'), 'down') : null, i < n - 1 ? by(n - 1 - i, V.t('To the end'), 'down') : null]);
      } else hold(host, held === k ? '' : k);
    }
    else if (a === 'del') {
      // Focus moves to the next row's same button (or the previous row's), so a remote can keep going.
      var sib = row.nextElementSibling || row.previousElementSibling;
      takeOut(k);
      if (sib) { var nb = V.$('[data-k="' + (window.CSS && CSS.escape ? CSS.escape(sib.dataset.k) : sib.dataset.k) + '"] [data-q=del]', host); if (nb) nb.focus(); }
    }
    return true;
  };
  /** Taken up (k), or put down (''). What it was moved by meanwhile is sent once, as it's put down (back: it goes back where it was). */
  var heldBy = 0;
  var hold = function (host, k, back) {
    var was = held, by = heldBy;
    held = k; heldBy = 0;
    if (was && by && back) { S.data.queue = local({ op: 'move', k: was, by: -by }); changed(); } else if (was && by) send({ op: 'move', k: was, by: by }, true);
    V.$$('.q-row', host).forEach(function (r) { var on = !!k && r.dataset.k === k, g = V.$('.q-grip', r); r.classList.toggle('held', on); if (g) g.setAttribute('aria-pressed', on); });
    if (k) V.announce(V.t('Up and down move it, OK puts it down'));
  };
  var keys = function (e, host) {
    if (!held) return;
    var up = e.key === 'ArrowUp', down = e.key === 'ArrowDown';
    if (up || down) { e.preventDefault(); e.stopPropagation(); var i = list().map(function (x) { return x.k; }).indexOf(held); if (up ? i > 0 : i < list().length - 1) { var by = up ? -1 : 1; heldBy += by; S.data.queue = local({ op: 'move', k: held, by: by }); changed(); } }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'Escape' || e.key === 'Esc' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461) { e.preventDefault(); e.stopPropagation(); hold(host, '', true); }
  };
  /** Its handle dragged: the rows make way, and it lands where it's let go. */
  var drag = function (e, host) {
    var g = e.target.closest && e.target.closest('.q-grip'), row = g && g.closest('.q-row');
    if (!row || g.disabled || (e.button !== undefined && e.button > 0)) return;
    var touch = e.type === 'touchstart', at = function (x) { var p = touch ? (x.changedTouches && x.changedTouches[0]) || x : x; return p.clientY; };
    var y0 = at(e), scroll0 = window.pageYOffset, all = V.$$('.q-row', host), from = all.indexOf(row), h = row.offsetHeight, to = from, moved = false, last = y0;
    var box = host.closest('.side-list') || null, box0 = box ? box.scrollTop : 0, tick = null;
    var place = function () {
      var dy = last - y0 + (window.pageYOffset - scroll0) + (box ? box.scrollTop - box0 : 0);
      if (!moved && Math.abs(dy) < 5) return;
      if (!moved) { moved = true; hold(host, ''); host.classList.add('q-dragging'); row.classList.add('held'); }
      to = V.clamp(from + Math.round(dy / h), 0, all.length - 1);
      all.forEach(function (r, i) { r.style.transform = r === row ? 'translateY(' + dy + 'px)' : i > from && i <= to ? 'translateY(' + -h + 'px)' : i < from && i >= to ? 'translateY(' + h + 'px)' : ''; });
    };
    var move = function (x) { last = at(x); if (x.cancelable) x.preventDefault(); place(); };
    var end = function () {
      clearInterval(tick);
      (touch ? ['touchmove', 'touchend', 'touchcancel'] : ['mousemove', 'mouseup']).forEach(function (n, i) { document.removeEventListener(n, i ? end : move, touch ? { passive: false } : false); });
      if (!moved) return;
      host._dragged = !touch; // (the click that follows a mouse's drag isn't one)
      setTimeout(function () { host._dragged = false; }, 50);
      host.classList.remove('q-dragging');
      all.forEach(function (r) { r.style.transform = ''; });
      row.classList.remove('held');
      if (to !== from) Q.move(row.dataset.k, to - from);
    };
    // (Near the top or the foot of the screen, the list goes along.)
    tick = setInterval(function () { if (!moved) return; var dir = last < 110 ? -1 : last > window.innerHeight - 90 ? 1 : 0; if (dir) { if (box) box.scrollTop += dir * 8; else window.scrollBy(0, dir * 8); place(); } }, 16);
    (touch ? ['touchmove', 'touchend', 'touchcancel'] : ['mousemove', 'mouseup']).forEach(function (n, i) { document.addEventListener(n, i ? end : move, touch ? { passive: false } : false); });
    if (!touch) e.preventDefault();
  };
  var views = []; // drawn queues to update when it changes: { host, compact }
  Q.render = function (host, compact) {
    views = views.filter(function (v) { return alive(v.host) && v.host !== host; });
    views.push({ host: host, compact: !!compact });
    draw(host, compact);
    host.addEventListener('click', function (e) { act(e, host, compact); });
    host.addEventListener('keydown', function (e) { keys(e, host); });
    host.addEventListener('mousedown', function (e) { drag(e, host); });
    host.addEventListener('touchstart', function (e) { drag(e, host); }, { passive: true });
    host.addEventListener('focusout', function () { setTimeout(function () { if (held && !host.contains(document.activeElement)) hold(host, ''); }, 60); });
  };
  Q.openSide = function () {
    var side = V.$('.vp-side', V.player.host);
    if (V.watch.side === 'queue') return V.closeSide();
    V.closeSide();
    V.watch.side = 'queue';
    V.watch.sideOff = V.overBack(function () { V.closeSide(); });
    side.hidden = false;
    side.innerHTML = '<header><h3>' + V.t('Your queue') + '</h3><button class="pbtn" data-side-x aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></header><div class="side-list q-side"></div>';
    side.onclick = function (e) { if (e.target.closest('[data-side-x]')) { e.stopPropagation(); V.closeSide(); } };
    var host = V.$('.q-side', side);
    Q.render(host, true);
    var f = V.$('[data-q]', host) || V.$('[data-side-x]', side);
    if (f) f.focus();
  };
  // Closing a side panel with Back: the focus goes back to the player (not to the page behind it).
  var prevClose = V.closeSide;
  V.closeSide = function () {
    var had = V.watch && V.watch.side;
    prevClose.apply(this, arguments);
    var a = document.activeElement;
    if (had && V.player && V.watch.it && !V.watch.mini && (!a || a === document.body)) V.player.el.focus();
  };
  function changed() {
    views = views.filter(function (v) { return alive(v.host); });
    views.forEach(function (v) { draw(v.host, v.compact); });
    nextButton();
    marks();
    V.emit('queue');
  }
  /** Queue buttons on title pages, and the count on the Queue tab. */
  function marks() {
    V.$$('[data-a=queue][data-qk]').forEach(function (b) { b.setAttribute('aria-pressed', Q.has(b.dataset.qk)); });
    var tab = V.$('.tab[href="#/mine/queue"]');
    if (tab) tab.textContent = V.t('Queue') + (list().length ? ' (' + list().length + ')' : '');
  }
  // Changed on another device (or the profile's data was reloaded).
  V.on('data', function (f) { if (f === '*' || f === 'queue') { views = views.filter(function (v) { return alive(v.host); }); views.forEach(function (v) { draw(v.host, v.compact); }); nextButton(); marks(); } });

  /** The player's Next button: also for films when something is queued. */
  function nextButton() {
    var p = V.player, it = V.watch && V.watch.it;
    if (!p || !it || !V.upNext) return;
    var b = V.$('[data-a=next]', p.host);
    if (!b) return;
    var nx = V.upNext(it);
    var sh = it.t === 'episode' && V.showOf ? V.showOf(it) : null;
    b.hidden = !nx && !(sh && !sh._eps); // (episodes still on their way: watch.js p.onNext)
    var label = nx && nx.queued ? V.t('Play next in your queue:') + ' ' + titleOf(nx) : V.t('Next episode');
    b.setAttribute('aria-label', label);
    b.title = label;
    b.setAttribute('data-n', nx && nx.queued ? V.t('Play next') : label); // (its name on a TV: playerui.css)
  }
})();
