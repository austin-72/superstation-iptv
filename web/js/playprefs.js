/* Player settings and small extras: skip lengths, buffer size, rewinding live TV, what the app does when it opens,
   what a reminder does, shuffle play for a series, and the extra entries in the player's and titles' menus. */
'use strict';
(function () {
  // ---------------------------------------------------------------- settings (Settings → Playing, This device)
  // What this device can open on: Home, another page of the app, or a channel (the last one, or one that's chosen).
  var PAGES = [['live', V.t('Live TV')], ['guide', V.t('TV guide')], ['movies', V.t('Movies')], ['series', V.t('Series')], ['mine', V.t('My List')]];
  V.openChoices = function () {
    var c = V.entry(V.ls.get('onOpenChannel', ''));
    return [['home', V.t('Home')]].concat(PAGES.filter(function (p) { return !V.pageOff(p[0]) && !(p[0] === 'live' || p[0] === 'guide') || (S.live || []).length; }), [['last', V.t('The last channel I watched')]], c ? [['channel', c.n]] : [], [['__find', c ? V.t('Another channel…') : V.t('A channel I choose…')]]);
  };
  V.openChosen = function () { var m = V.ls.get('onOpen', 'home'); return m === 'channel' && !V.entry(V.ls.get('onOpenChannel', '')) ? 'home' : m; };
  V.bindPlayerPrefs = function (view, page) {
    view.addEventListener('change', function (e) {
      var t = e.target, k = t.getAttribute && t.getAttribute('data-ls-sel');
      if (!k) return;
      if (k === 'onOpen' && t.value === '__find') {
        // (Not every channel in the list — 33,000 would be 2 MB of page —: they're found by name or number.)
        V.channelPick(V.t('The channel to open on')).then(function (c) {
          if (c) { V.ls.set('onOpenChannel', c.k); V.ls.set('onOpen', 'channel'); }
          page.redraw('onOpen');
        });
        return;
      }
      V.ls.set(k, k === 'rewindMin' ? +t.value : t.value);
      if (k === 'bufferSize' || k === 'rewindMin') V.toast(V.t('Saved — applies from the next channel or video'));
    });
  };

  /** A channel picked from all of them, with a search (favourites first): resolves to the channel, or nothing. */
  V.channelPick = function (title) {
    var all = (S.live || []).concat(S.radio || []);
    var favs = all.filter(function (c) { return V.inList('favs', c.k); });
    var list = favs.concat(all.filter(function (c) { return favs.indexOf(c) < 0; }));
    var row = function (c) { var nn = V.epg.nowNext(c); return '<button class="mv-pick-i" data-k="' + V.esc(c.k) + '">' + (c.no ? '<span class="num">' + c.no + '</span>' : '') + V.art(c.i, c.n, 'art sm') + '<span class="b"><b>' + V.esc(c.n) + '</b>' + (nn.now ? '<small class="dim">' + V.esc(nn.now.t) + '</small>' : '') + '</span></button>'; };
    return V.dialog({
      title: title || V.t('Choose a channel'), cls: 'mv-pick-dlg',
      body: '<input class="input" type="search" data-f placeholder="' + V.t('Find a channel or number') + '" aria-label="' + V.t('Find a channel') + '"><div class="mv-pick"></div>',
      onOpen: function (d, finish) {
        var box = V.$('.mv-pick', d);
        var draw = function (q) {
          var nq = V.norm(q || ''), nn = nq ? V.normNames(list) : null;
          var rows = [];
          for (var i = 0; i < list.length && rows.length < 200; i++) { var c = list[i]; if (!nq || nn[i].indexOf(nq) >= 0 || String(c.no) === q) rows.push(c); }
          box.innerHTML = rows.map(row).join('') || '<p class="dim">' + V.t('No channels match.') + '</p>';
        };
        draw('');
        V.$('[data-f]', d).addEventListener('input', function (e) { draw(e.target.value); });
        box.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) finish(V.entry(b.dataset.k)); });
      },
    });
  };

  // ---------------------------------------------------------------- when the app opens
  V.on('playing', function (it) { if (it && (it.t === 'live' || it.t === 'radio')) V.ls.set('lastChannelK', it.k); });
  /**
   * The app is about to open on Home (once per tab): on another page instead, if this device wants that, before anything is
   * drawn. (Not over a page asked for in the address, nor for a child's own simple pages, whose Home is theirs.)
   */
  V.startPage = function () {
    var mode = V.ls.get('onOpen', 'home');
    if (V.ls.session('openedOnce') || location.hash !== '#/home' || !PAGES.some(function (p) { return p[0] === mode; }) || V.pageOff(mode) || (V.kidMode && V.kidMode())) return;
    V.ls.session('openedOnce', 1);
    try { history.replaceState(null, '', '#/' + mode); } catch (e) {}
  };
  /** Right after the app opens on Home (once per tab): play the last or a chosen channel, if this device wants that. */
  V.startupPlay = function () {
    var mode = V.ls.get('onOpen', 'home');
    if ((mode !== 'last' && mode !== 'channel') || V.ls.session('openedOnce')) return; // (a page: V.startPage, before)
    V.ls.session('openedOnce', 1);
    if (!/^#\/home\b/.test(location.hash || '#/home')) return; // opened on a link to somewhere else
    var it = V.entry(mode === 'last' ? V.ls.get('lastChannelK', '') : V.ls.get('onOpenChannel', ''));
    // (After the first page has settled: a page drawn after it would shrink the player to the mini player.)
    if (it) setTimeout(function () { if (!V.watch.it && /^#\/home\b/.test(location.hash || '#/home')) V.play(it); }, 600);
  };

  // ---------------------------------------------------------------- reminders that switch channel
  /** "X starts now": switch to the channel after a 10 s countdown (Cancel / Switch now). */
  V.reminderSwitch = function (c, r) {
    if (V.watch && V.watch.it && V.watch.it.k === c.k) return;
    var box = V.$('#toasts');
    if (!box) return V.play(c);
    var t = document.createElement('div');
    t.className = 'toast rem-switch';
    t.setAttribute('role', 'alert');
    var left = 10;
    var text = function () { return V.t('“{t}” is starting on {n} — switching in {left} s', { t: r.t, n: c.n, left: left }); };
    t.innerHTML = '<span data-t>' + V.esc(text()) + '</span><button class="toast-act" data-go>' + V.t('Switch now') + '</button><button class="toast-act" data-no>' + V.t('Cancel') + '</button>';
    var timer, before = document.activeElement;
    var close = function () {
      clearInterval(timer);
      // (Focus was on its buttons: back to where it was, so a remote's arrows still have somewhere to start.)
      var had = t.contains(document.activeElement);
      t.classList.add('out');
      setTimeout(function () { t.remove(); }, 250);
      if (had && before && before !== document.body && before.focus && document.documentElement.contains(before)) { try { before.focus({ preventScroll: true }); } catch (e) {} }
    };
    var go = function () { close(); if (!(V.watch && V.watch.it && V.watch.it.k === c.k)) V.play(c); };
    V.$('[data-go]', t).onclick = go;
    V.$('[data-no]', t).onclick = close;
    box.appendChild(t);
    timer = setInterval(function () {
      // Taken away meanwhile (signed out, toasts cleared): no switching.
      if (!t.isConnected) return clearInterval(timer);
      left--;
      if (left <= 0) go(); else V.$('[data-t]', t).textContent = text();
    }, 1000);
    // On a TV the remote can reach it at once.
    if (V.tvMode) setTimeout(function () { var b = V.$('[data-no]', t); if (b) b.focus(); }, 50);
  };

  // ---------------------------------------------------------------- shuffle play
  var listOf = function (show) {
    return V.episodesOf(show.k);
  };
  /** Plays a random episode (unwatched ones first), then keeps picking at random until something else is played. */
  V.shuffleShow = function (show) {
    if (!show) return;
    return V.loadEpisodes(show).then(function (eps) {
      eps = eps && eps.length ? eps : listOf(show);
      if (!eps.length) return V.toast(V.t('No episodes found'), { error: true });
      V.watch.shuffle = { sk: show.k, played: {}, next: {} };
      var first = pick(null, eps);
      V.play(first, { startAt: 0 });
      V.toast(V.t('Shuffle on — episodes play in random order'));
    }).catch(V.fail);
  };
  var pick = function (cur, list) {
    var sh = V.watch.shuffle;
    var pool = list.filter(function (e) { return (!cur || e.k !== cur.k) && !sh.played[e.k]; });
    var fresh = pool.filter(function (e) { var pr = V.progressOf(e.k); return !(pr && pr.w); });
    var cand = fresh.length ? fresh : pool;
    if (!cand.length) { sh.played = {}; cand = list.filter(function (e) { return !cur || e.k !== cur.k; }); }
    return cand[Math.floor(Math.random() * cand.length)] || null;
  };
  var origNext = V.nextEpisode;
  V.nextEpisode = function (ep) {
    var sh = V.watch && V.watch.shuffle;
    if (!sh || !ep || ep.sk !== sh.sk) return origNext(ep);
    if (sh.next[ep.k] !== undefined) return sh.next[ep.k];
    var show = V.entry(sh.sk);
    var n = pick(ep, show ? listOf(show) : V.episodesOf(sh.sk));
    // (None: the episodes aren't known just now. Kept, that was the answer for good: "the last episode". 3.1.1)
    if (n) sh.next[ep.k] = n;
    return n;
  };
  V.on('playing', function (it) {
    var sh = V.watch && V.watch.shuffle;
    if (!sh) return;
    if (it && it.t === 'episode' && it.sk === sh.sk) {
      sh.played[it.k] = 1;
      // A pick that points at what has now played is used up: kept, the shuffle went round the same order again
      // once every episode had played (and a replayed episode offered one just watched).
      for (var nk in sh.next) if (sh.next[nk] && sh.next[nk].k === it.k) delete sh.next[nk];
    }
    else V.watch.shuffle = null; // something else: shuffle ends
  });
  V.on('stopped', function () { if (V.watch) V.watch.shuffle = null; });

  // ---------------------------------------------------------------- menus
  V.playerMenuExtras = function (p, main, pages) {
    if (V.avsyncMenu) V.avsyncMenu(p, main, pages);
    if (V.audioOnlyMenu) V.audioOnlyMenu(p, main);
    if (V.extPlayerMenu) V.extPlayerMenu(p, main);
  };
  V.itemMenuExtras = function (items, it) {
    var at = items.indexOf(items.filter(function (x) { return x && x.sep; })[0]);
    if (at < 0) at = items.length;
    var add = [];
    if (it.t === 'show') add.push({ label: V.t('Shuffle play'), icon: 'shuffle', fn: function () { V.shuffleShow(it); } });
    else if (it.t === 'live' || it.t === 'radio' || it.t === 'movie' || it.t === 'episode') add.push({ label: V.t('Open in another app…'), icon: 'openapp', fn: function () { V.openInApp(it); } });
    items.splice.apply(items, [at, 0].concat(add));
  };
})();
