/* Player settings and small extras: skip lengths, buffer size, rewinding live TV, what the app does when it opens,
   what a reminder does, shuffle play for a series, and the extra entries in the player's and titles' menus. */
'use strict';
(function () {
  // ---------------------------------------------------------------- settings
  var opt = function (list, cur) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(cur) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(''); };
  V.playerPrefsHtml = function () {
    var secs = V.SKIP_CHOICES.map(function (n) { return [n, V.t('{n} seconds', { n: n })]; });
    var onOpen = V.ls.get('onOpen', 'home');
    var chosen = V.ls.get('onOpenChannel', '');
    // (Not every channel in the list: 33,000 options were 2 MB of the Settings page, drawn each time it opened —
    // seconds on a TV. The chosen one, favourites and the ones watched lately; any other through "Another channel…".)
    var chans = [], seenK = {};
    var put = function (c) { if (c && (c.t === 'live' || c.t === 'radio') && !seenK[c.k] && chans.length < 60) { seenK[c.k] = 1; chans.push(c); } };
    put(V.entry(chosen));
    ((S.data && S.data.favs) || []).map(V.entry).forEach(put);
    (V.recentChannels ? V.recentChannels() : []).forEach(put);
    return '<section class="card-sec player-prefs">' + V.secHead('Player') +
      '<div class="grid2"><label class="field"><span>' + V.t('Skip back') + '</span><select class="input" data-pref-num="skipBack">' + opt(secs, V.skipLen('back')) + '</select></label>' +
      '<label class="field"><span>' + V.t('Skip forward') + '</span><select class="input" data-pref-num="skipFwd">' + opt(secs, V.skipLen('fwd')) + '</select></label>' +
      '<label class="field wide"><span>' + V.t('When a reminder starts') + '</span><select class="input" data-pref-sel="reminderAction">' + opt([['note', V.t('Show a note')], ['switch', V.t('Switch to the channel (10 s countdown)')]], V.pref('reminderAction') || 'note') + '</select></label></div>' +
      '<h3>' + V.t('On this device') + '</h3>' +
      '<div class="grid2"><label class="field"><span>' + V.t('Buffer') + '</span><select class="input" data-ls-sel="bufferSize">' + opt([['normal', V.tc('buffer', 'Normal')], ['large', V.t('Large (for a patchy connection)')], ['xlarge', V.t('Extra large (for unreliable providers)')]], V.tune.bufKind()) + '</select><small class="dim">' + V.t('More buffer: fewer pauses, a few seconds more behind live.') + '</small></label>' +
      '<label class="field"><span>' + V.t('Rewind live TV') + '</span><select class="input" data-ls-sel="rewindMin">' + opt([[0, V.t('Off')], [5, V.t('Up to 5 minutes')], [15, V.t('Up to 15 minutes')], [30, V.t('Up to 30 minutes')]], V.ls.get('rewindMin', 15)) + '</select><small class="dim">' + V.t('Keeps what this device has already played, so you can go back and pause. Uses this device’s memory, nothing on the server.') + '</small></label>' +
      '<label class="field"><span>' + V.t('When the app opens') + '</span><select class="input" data-ls-sel="onOpen">' + opt([['home', V.t('Home')], ['last', V.t('The last channel I watched')], ['channel', V.t('A channel I choose')]], onOpen) + '</select></label>' +
      '<label class="field" data-open-ch' + (onOpen === 'channel' ? '' : ' hidden') + '><span>' + V.t('Channel') + '</span><select class="input" data-ls-sel="onOpenChannel"><option value="">' + V.t('Choose a channel…') + '</option>' + chans.map(function (c) { return '<option value="' + V.esc(c.k) + '"' + (c.k === chosen ? ' selected' : '') + '>' + V.esc((c.no ? c.no + ' · ' : '') + c.n) + '</option>'; }).join('') + '<option value="__find">' + V.t('Another channel…') + '</option></select></label></div>' +
      '</section>';
  };
  V.bindPlayerPrefs = function (view) {
    view.addEventListener('change', function (e) {
      var t = e.target;
      if (t.dataset.prefNum) { V.setPref(t.dataset.prefNum, +t.value); V.toast(V.t('Saved')); }
      else if (t.dataset.lsSel === 'onOpenChannel' && t.value === '__find') {
        var was = V.ls.get('onOpenChannel', '');
        t.value = was;
        // (A saved channel that's no longer in the list has no option: the box was left blank, not "Choose a channel…".)
        if (t.selectedIndex < 0) t.selectedIndex = 0;
        V.channelPick(V.t('The channel to open on')).then(function (c) {
          if (!c) return;
          // (Compared as values, not through a selector: a key with a quote in it never matched, and was added twice.)
          var has = false;
          for (var oi = 0; oi < t.options.length; oi++) if (t.options[oi].value === c.k) has = true;
          if (!has) t.options[0].insertAdjacentHTML('afterend', '<option value="' + V.esc(c.k) + '">' + V.esc((c.no ? c.no + ' · ' : '') + c.n) + '</option>');
          t.value = c.k;
          V.ls.set('onOpenChannel', c.k);
          V.toast(V.t('Saved'));
        });
      }
      else if (t.dataset.lsSel) {
        var k = t.dataset.lsSel, v = k === 'rewindMin' ? +t.value : t.value;
        V.ls.set(k, v);
        if (k === 'onOpen') { var box = V.$('[data-open-ch]', view); if (box) box.hidden = v !== 'channel'; }
        V.toast(k === 'bufferSize' || k === 'rewindMin' ? V.t('Saved — applies from the next channel or video') : V.t('Saved'));
      }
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
  /** Right after the app opens on Home (once per tab): play the last or a chosen channel, if this device wants that. */
  V.startupPlay = function () {
    var mode = V.ls.get('onOpen', 'home');
    if (mode === 'home' || V.ls.session('openedOnce')) return;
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
