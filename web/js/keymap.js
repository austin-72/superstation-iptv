/* Remote and keyboard buttons (Settings → Remote and keyboard): what the coloured buttons, number keys, Menu/Info,
   the media keys and a few spare keyboard keys do. Each device keeps its own choice (TV remotes differ); the
   profile's default is synced with its settings. Unset buttons keep doing what they always did.
   Also the actions themselves (V.actions), shared with the quick launcher (palette.js). */
'use strict';
(function () {
  // ------------------------------------------------------------ actions
  var player = function () { return V.watch && V.watch.it && V.player && V.player.started ? V.player : null; };
  var needPlayer = function (fn) { return function () { var p = player(); if (!p) return V.toast(V.t('Nothing is playing.')); fn(p); }; };
  var liveNow = function () { var it = V.watch && V.watch.it; return !!(it && (it.t === 'live' || it.t === 'radio' || it.t === 'catchup')); };
  var go = function (h) { return function () { V.router.go(h); }; };
  var SLEEPS = [15, 30, 60, 0];
  V.actions = {
    palette: { label: V.t('Quick launcher'), run: function () { if (V.palette) V.palette.open(); } },
    guide: { label: V.t('TV guide'), run: go('#/guide') },
    live: { label: V.t('Live TV'), run: go('#/live') },
    home: { label: V.t('Home'), run: go('#/home') },
    search: { label: V.t('Search'), run: go('#/search') },
    mylist: { label: V.t('My List'), run: go('#/mine') },
    favs: { label: V.t('Favourite channels'), run: go('#/live?g=__fav') },
    last: { label: V.t('Last channel'), run: function () { if (V.watch && V.watch.lastChannel) V.previousChannel(); else V.toast(V.t('No previous channel yet.')); } },
    subs: { label: V.t('Subtitles on / off'), run: needPlayer(function (p) { p.toggleSubs(); }) },
    subsnext: { label: V.t('Next subtitles'), run: needPlayer(function (p) {
      var s = p._tracks().subs;
      if (!s || !s.items.length) return p.osd(V.t('No subtitles for this'), 1200);
      var i = s.items.findIndex(function (x) { return x.on; });
      var n = s.items[(i + 1) % s.items.length];
      n.fn(); p.osd(V.t('Subtitles: {label}', { label: n.label }), 1500); p._menuRefresh();
    }) },
    audio: { label: V.t('Next audio track'), run: needPlayer(function (p) { p.cycleAudio(); }) },
    sleep: { label: V.t('Sleep timer (15, 30, 60 min, off)'), run: function () {
      // ("End of this video" reads as 1 ms left: not a timer in the cycle, so the next press starts it at 15.)
      var left = V.sleepLeft && V._sleepAt !== -1 ? Math.ceil(V.sleepLeft() / 60000) : 0;
      var next = 15;
      for (var i = 0; i < SLEEPS.length - 1; i++) if (left > 0 && left <= SLEEPS[i]) { next = SLEEPS[i + 1]; break; }
      V.setSleep(next);
    } },
    multiview: { label: V.t('Multiview'), run: function () { if (V.multiview && !V.areaOff('multiview')) V.multiview.open(V.watch && V.watch.it && V.watch.it.t === 'live' ? V.watch.it : null); } },
    pip: { label: V.t('Picture-in-picture'), run: needPlayer(function (p) { p.togglePip(); }) },
    soundonly: { label: V.t('Sound only'), run: needPlayer(function (p) { if (V.audioOnly && p.it && p.it.t === 'live') V.audioOnly.toggle(p); else p.osd(V.t('Sound only is for live channels'), 1500); }) },
    info: { label: V.t('Stream info'), run: needPlayer(function (p) { p.toggleStats(); }) },
    whatson: { label: V.t('What’s on (live TV)'), run: function () { if (liveNow()) V.showLiveCard(); else V.toast(V.t('Nothing live is playing.')); } },
    playpause: { label: V.t('Play / pause'), run: needPlayer(function (p) { p.togglePlay(); }) },
    settings: { label: V.t('Settings'), run: go('#/settings') },
  };
  // Other parts of the app, when they're there.
  var addIf = function (id, ok, a) { if (ok) V.actions[id] = a; };
  addIf('queue', V.queue, { label: V.t('Your queue'), run: go('#/mine/queue') });
  addIf('wishlist', V.routes.wishlist, { label: V.t('Wishlist'), run: go('#/wishlist') });
  addIf('follow', V.routes.follow, { label: V.t('Teams you follow (events)'), run: go('#/follow') });
  addIf('viewing', V.routes.viewing, { label: V.t('Your viewing'), run: go('#/viewing') });
  addIf('review', V.routes.review, { label: V.t('Year in review'), run: go('#/review') });
  V.actions.report = { label: V.t('Report a problem'), run: function () { if (V.reportProblem && V.player && V.player.it) V.reportProblem(V.player); else if (V.palette && V.palette.report) V.palette.report(); } };
  var PP = V.Player && V.Player.prototype;
  addIf('subsearlier', PP && PP.nudgeSubs, { label: V.t('Subtitles earlier (0.1 s)'), run: needPlayer(function (p) { p.nudgeSubs(-0.1); }) });
  addIf('subslater', PP && PP.nudgeSubs, { label: V.t('Subtitles later (0.1 s)'), run: needPlayer(function (p) { p.nudgeSubs(0.1); }) });
  addIf('dialogue', PP && PP.setSoundFx, { label: V.t('Clear dialogue on / off'), run: needPlayer(function (p) { p.setSoundFx('clearDialogue', !V.pref('clearDialogue')); }) });
  addIf('night', PP && PP.setSoundFx, { label: V.t('Night mode on / off'), run: needPlayer(function (p) { p.setSoundFx('nightMode', !V.pref('nightMode')); }) });
  /** The label for an action id (including "channel:<key>"). */
  V.actionLabel = function (id) {
    if (!id || id === 'default') return V.t('Usual');
    if (id === 'none') return V.t('Nothing');
    if (id.indexOf('channel:') === 0) { var c = V.entry(id.slice(8)); return V.t('Channel:') + ' ' + (c ? c.n : V.t('not available')); }
    return V.actions[id] ? V.actions[id].label : id;
  };
  V.runAction = function (id) {
    if (!id || id === 'default' || id === 'none') return;
    if (id.indexOf('channel:') === 0) { var c = V.entry(id.slice(8)); if (c) V.play(c); else V.toast(V.t('That channel isn’t available here.'), { error: true }); return; }
    var a = V.actions[id];
    if (a) a.run();
  };

  // ------------------------------------------------------------ buttons
  var B = function (id, label, names, codes, o) { o = o || {}; return { id: id, label: label, names: names, codes: codes, vk: o.vk, tizen: o.tizen, group: o.group, colour: o.colour, usual: o.usual || V.t('nothing') }; };
  var BUTTONS = [
    B('red', V.t('Red'), ['ColorF0Red'], [403], { vk: 'VK_RED', tizen: 'ColorF0Red', group: 'colour', colour: '#e53935' }),
    B('green', V.t('Green'), ['ColorF1Green'], [404], { vk: 'VK_GREEN', tizen: 'ColorF1Green', group: 'colour', colour: '#43a047' }),
    B('yellow', V.t('Yellow'), ['ColorF2Yellow'], [405], { vk: 'VK_YELLOW', tizen: 'ColorF2Yellow', group: 'colour', colour: '#fdd835' }),
    B('blue', V.t('Blue'), ['ColorF3Blue'], [406], { vk: 'VK_BLUE', tizen: 'ColorF3Blue', group: 'colour', colour: '#1e88e5' }),
    B('menu', V.t('Menu'), ['ContextMenu'], [93], { group: 'menu', usual: V.t('options for the highlighted poster or channel') }),
    // (The key's name, 'Info', is what the browser sends and what Samsung registers: never translated.)
    B('info', V.t('Info'), ['Info'], [457], { vk: 'VK_INFO', tizen: 'Info', group: 'menu', usual: V.t('options for the highlighted poster or channel') }),
    B('playpause', V.t('Play/Pause'), ['MediaPlayPause'], [179, 10252], { tizen: 'MediaPlayPause', group: 'media', usual: V.t('play / pause') }),
    B('play', V.t('Play'), ['MediaPlay'], [415, 250], { vk: 'VK_PLAY', tizen: 'MediaPlay', group: 'media', usual: V.t('play') }),
    B('pause', V.t('Pause'), ['MediaPause'], [19], { vk: 'VK_PAUSE', tizen: 'MediaPause', group: 'media', usual: V.t('pause') }),
    B('stop', V.t('Stop'), ['MediaStop'], [413, 178], { vk: 'VK_STOP', tizen: 'MediaStop', group: 'media' }),
    B('rewind', V.t('Rewind'), ['MediaRewind'], [412, 227], { vk: 'VK_REWIND', tizen: 'MediaRewind', group: 'media', usual: V.t('back a few seconds') }),
    B('ffwd', V.t('Fast forward'), ['MediaFastForward'], [417, 228], { vk: 'VK_FAST_FWD', tizen: 'MediaFastForward', group: 'media', usual: V.t('forward a few seconds') }),
    B('next', V.t('Next track'), ['MediaTrackNext'], [176, 10233, 425], { vk: 'VK_TRACK_NEXT', tizen: 'MediaTrackNext', group: 'media' }),
    B('prev', V.t('Previous track'), ['MediaTrackPrevious'], [177, 10232, 424], { vk: 'VK_TRACK_PREV', tizen: 'MediaTrackPrevious', group: 'media' }),
  ];
  for (var d = 0; d <= 9; d++) BUTTONS.push(B(String(d), String(d), [String(d)], [48 + d, 96 + d], { tizen: String(d), group: 'number', usual: V.t('channel number on live TV') }));
  [['F2', 113], ['F4', 115], ['F8', 119], ['F9', 120]].forEach(function (f) { BUTTONS.push(B(f[0], f[0], [f[0]], [f[1]], { group: 'spare' })); });
  var byId = {};
  BUTTONS.forEach(function (b) { byId[b.id] = b; });
  var desktop = function () { return !V.device.tv && !V.tvMode && !V.device.touch; };

  /** Which of our buttons a key press is (or null). */
  var buttonOf = function (e) {
    var k = e.key, c = e.keyCode || e.which;
    for (var i = 0; i < BUTTONS.length; i++) {
      var b = BUTTONS[i];
      if (b.group === 'number' && e.shiftKey) continue;
      if (b.names.indexOf(k) >= 0) return b;
      if (b.vk && typeof window[b.vk] === 'number' && window[b.vk] === c) return b;
      // (Key codes only when the browser doesn't name the key: 93 or 19 can be other keys on some keyboards.)
      if ((!k || k === 'Unidentified' || /^U\+/.test(k)) && b.codes.indexOf(c) >= 0) return b;
      if (b.group !== 'number' && b.group !== 'spare' && b.group !== 'menu' && b.codes.indexOf(c) >= 0 && c >= 400) return b;
    }
    return null;
  };
  V.remoteButtons = BUTTONS;
  V.remoteButtonOf = buttonOf;

  // Samsung (Tizen): the coloured, number and media keys only reach the page once registered. (LG webOS, Android
  // TV and HbbTV browsers send the coloured keys as 403–406 without asking.)
  try {
    var tid = window.tizen && window.tizen.tvinputdevice;
    if (tid) {
      var supported = {};
      try { tid.getSupportedKeys().forEach(function (k) { supported[k.name] = true; }); } catch (e) {}
      BUTTONS.concat([{ tizen: 'ChannelUp' }, { tizen: 'ChannelDown' }]).forEach(function (b) { if (b.tizen && (supported[b.tizen] || !Object.keys(supported).length)) { try { tid.registerKey(b.tizen); } catch (e) {} } });
    }
  } catch (e) {}

  // ------------------------------------------------------------ the mapping (this device, else the profile's default)
  var mapping = function () {
    var local = V.ls.get('remoteKeys', null);
    if (local && typeof local === 'object') return local;
    var def = V.pref && V.pref('remoteKeys');
    return def && typeof def === 'object' ? def : {};
  };
  var ownHere = function () { var l = V.ls.get('remoteKeys', null); return !!(l && typeof l === 'object'); };
  var setHere = function (id, act) {
    var m = Object.assign({}, mapping());
    if (!act || act === 'default') delete m[id]; else m[id] = act;
    V.ls.set('remoteKeys', m);
  };
  V.remoteMapping = mapping;

  var inLivePlayer = function () { var l = V.$('#player-layer'); return !!(l && !l.hidden && !(V.watch && V.watch.mini) && liveNow()); };
  window.addEventListener('keydown', function (e) {
    if (!S.profile || e.ctrlKey || e.metaKey || e.altKey) return;
    var b = buttonOf(e);
    if (!b) return;
    var t = e.target;
    if (V.$('dialog[open]') || V.$('.popmenu')) return; // dialogs and menus keep their own keys
    if ((b.group === 'number' || b.group === 'spare' || b.group === 'menu') && t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
    if (b.group === 'spare' && !desktop()) return;
    var act = mapping()[b.id];
    if (!act || act === 'default') return;
    // Number keys keep changing channel while live TV is playing.
    if (b.group === 'number' && inLivePlayer()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (V.crumb) V.crumb('key', 'button ' + b.id + ' → ' + act);
    V.runAction(act);
  }, true);

  // ------------------------------------------------------------ Settings → Remote and keyboard
  var GROUPS = [['colour', V.t('Coloured buttons')], ['menu', V.t('Menu and Info')], ['media', V.t('Media keys')], ['number', V.t('Number keys')], ['spare', V.t('Spare keyboard keys')]];
  var actionOptions = function (cur, b) {
    var ids = ['default', 'none'].concat(Object.keys(V.actions));
    var html = ids.map(function (id) { return '<option value="' + id + '"' + (id === (cur || 'default') ? ' selected' : '') + '>' + V.esc(V.actionLabel(id)) + '</option>'; }).join('');
    if (cur && cur.indexOf('channel:') === 0) html += '<option value="' + V.esc(cur) + '" selected>' + V.esc(V.actionLabel(cur)) + '</option>';
    return html + '<option value="__channel">' + V.t('A channel…') + '</option>';
  };
  function section() {
    var m = mapping();
    var rows = GROUPS.filter(function (g) { return g[0] !== 'spare' || desktop(); }).map(function (g) {
      var list = BUTTONS.filter(function (b) { return b.group === g[0]; });
      return '<h3>' + g[1] + '</h3>' + (g[0] === 'number' ? '<p class="dim small">' + V.t('While live TV is playing, the number keys still go to a channel number.') + '</p>' : '') +
        '<div class="km-grid">' + list.map(function (b) {
          var hid = 'km-u-' + b.id;
          return '<label class="field km-row"><span>' + (b.colour ? '<i class="km-dot" style="background:' + b.colour + '"></i>' : '') + (b.group === 'number' || b.group === 'spare' ? V.esc(b.label) : V.t('{label} button', { label: V.esc(b.label) })) + '</span><select class="input" data-km="' + b.id + '" aria-describedby="' + hid + '">' + actionOptions(m[b.id], b) + '</select><small class="dim km-usual" id="' + hid + '">' + V.t('Usual: {usual}', { usual: V.esc(b.usual) }) + '</small></label>';
        }).join('') + '</div>';
    }).join('');
    return '<section class="card-sec" id="st-remote">' + V.secHead('Remote and keyboard') + '<p class="dim">' + V.t('Choose what the buttons do on <b>this device</b> (remotes differ). Buttons left on “Usual” work as they always have.') + (ownHere() ? '' : ' ' + V.t('This device is using your profile’s default.')) + '</p>' +
      '<div class="btn-row"><button class="btn" data-km-detect>' + V.icon('remote') + ' ' + V.t('Press a button to see what it’s called') + '</button></div>' + rows +
      '<div class="btn-row"><button class="btn" data-km-def>' + V.t('Make this my default on all my devices') + '</button>' + (ownHere() ? '<button class="btn" data-km-usedef>' + V.t('Use my default here') + '</button>' : '') + '<button class="btn ghost" data-km-reset>' + V.t('Back to the usual buttons') + '</button></div></section>';
  }
  /** Pick a channel for a button. Resolves to its key, or null. */
  function pickChannel() {
    return V.dialog({
      title: V.t('Which channel?'),
      body: '<label class="field"><span>' + V.t('Channel name or number') + '</span><input class="input" type="search" data-cq autocomplete="off" autofocus></label><div class="km-chs"></div>',
      onOpen: function (d, finish) {
        var box = V.$('.km-chs', d);
        var draw = function (q) {
          q = q.trim();
          var list = /^\d+$/.test(q) ? (S.live || []).concat(S.radio || []).filter(function (c) { return String(c.no) === q; }) : [];
          list = list.concat(q ? V.search.find(q, { types: ['live', 'radio'], limit: 30 }) : (V.favChannels ? V.favChannels('any') : []).concat(V.recentChannels ? V.recentChannels() : [])).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 30);
          box.innerHTML = list.map(function (c) { return '<button class="side-ch" data-k="' + V.esc(c.k) + '"><span class="num">' + V.esc(c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="sc-t"><span class="truncate">' + V.esc(c.n) + '</span></span></button>'; }).join('') ||
            '<p class="dim">' + (q ? V.t('No channel matches “{q}”.', { q: V.esc(q) }) : V.t('Type a channel’s name or number.')) + '</p>';
        };
        draw('');
        V.$('[data-cq]', d).addEventListener('input', V.debounce(function (e) { draw(e.target.value); }, 120));
        box.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) finish(b.dataset.k); });
      },
    });
  }
  /** "Press a button to see what it's called". */
  function detector(view) {
    var last = null;
    V.dialog({
      title: V.t('Press a button'),
      body: '<p class="dim">' + V.t('Press any button on your remote or keyboard. Back (or Esc) closes this.') + '</p><div class="km-det" aria-live="polite"><span class="dim">' + V.t('Waiting…') + '</span></div>',
      actions: [{ label: V.t('Change what it does'), fn: function () { if (!last) { V.toast(V.t('Press a button first.')); return false; } } , value: 'change' }, { label: V.t('Close'), primary: true }],
      onOpen: function (d) {
        var out = V.$('.km-det', d);
        d.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' || e.keyCode === 10009 || e.keyCode === 461 || e.key === 'GoBack' || e.key === 'BrowserBack') return;
          var b = buttonOf(e);
          var nav = /^Arrow|^Enter$|^Tab$/.test(e.key);
          if (!nav) { e.preventDefault(); e.stopPropagation(); }
          // (Not on the arrows or OK: they're how a remote reaches "Change what it does", and they'd forget the
          // button just pressed — OK on that action then said "Press a button first".)
          if (!nav) last = b;
          var code = V.t('key “{x}”, code', { x: (e.key || '?') }) + ' ' + (e.keyCode || e.which || 0) + (e.code ? ', ' + e.code : '');
          out.innerHTML = b ? '<b class="km-name">' + (b.colour ? '<i class="km-dot" style="background:' + b.colour + '"></i>' : '') + (b.group === 'number' || b.group === 'spare' ? V.esc(b.label) : V.t('{label} button', { label: V.esc(b.label) })) + '</b><span>' + V.t('Does now: <b>{esc}</b>', { esc: V.esc(V.actionLabel(mapping()[b.id]) === V.t('Usual') ? b.usual.charAt(0).toUpperCase() + b.usual.slice(1) : V.actionLabel(mapping()[b.id])) }) + '</span><small class="dim">' + V.esc(code) + '</small>'
            : '<b class="km-name">' + V.esc(nav ? V.t('That one moves around the app') : V.t('Not one this app can change')) + '</b><small class="dim">' + V.esc(code) + '</small>';
        }, true);
      },
    }).then(function (v) {
      if (v !== 'change' || !last) return;
      var sel = V.$('[data-km="' + last.id + '"]', view);
      if (sel) { sel.scrollIntoView({ block: 'center' }); sel.focus(); }
    });
  }
  var origSettings = V.routes.settings;
  V.routes.settings = function (view, r) {
    origSettings(view, r);
    var keysBtn = V.$('[data-a=keys]', view);
    var after = keysBtn ? keysBtn.closest('section') : null;
    var wrap = document.createElement('div');
    wrap.innerHTML = section();
    var sec = wrap.firstChild;
    if (after && after.parentNode) after.parentNode.insertBefore(sec, after.nextSibling); else (V.$('.settings', view) || view).appendChild(sec);
    // (Drawn again: the focus goes to the same control in the new copy, else the first button, for TV remotes.)
    var redraw = function (focusSel) {
      var w = document.createElement('div'); w.innerHTML = section(); var n = w.firstChild;
      sec.parentNode.replaceChild(n, sec); sec = n; bind();
      if (focusSel) { var f = V.$(focusSel, sec) || V.$('[data-km-detect]', sec); if (f) f.focus({ preventScroll: true }); }
    };
    var bind = function () {
      sec.addEventListener('change', function (e) {
        var s = e.target.closest('[data-km]');
        if (!s) return;
        e.stopPropagation();
        var id = s.dataset.km;
        if (s.value === '__channel') {
          pickChannel().then(function (k) { if (k) { setHere(id, 'channel:' + k); V.toast(V.t('Saved for this device')); } redraw('[data-km="' + id + '"]'); });
          return;
        }
        var own = ownHere();
        setHere(id, s.value);
        V.toast(V.t('Saved for this device'));
        // (The first change here gives this device its own buttons: the note and "Use my default here" follow.)
        if (!own) redraw('[data-km="' + id + '"]');
      });
      sec.addEventListener('click', function (e) {
        if (e.target.closest('[data-km-detect]')) detector(sec);
        else if (e.target.closest('[data-km-def]')) { V.setPref('remoteKeys', Object.assign({}, mapping())); V.toast(V.t('Saved as your default — your other devices use it unless they have their own.')); }
        else if (e.target.closest('[data-km-usedef]')) { V.ls.del('remoteKeys'); redraw('[data-km-def]'); V.toast(V.t('This device uses your default now')); }
        else if (e.target.closest('[data-km-reset]')) { V.ls.set('remoteKeys', {}); redraw('[data-km-reset]'); V.toast(V.t('The buttons work as usual on this device')); }
      });
    };
    bind();
    // "#/settings?s=remote" (from the quick launcher): straight to this section.
    if (r && r.q && r.q.get('s') === 'remote') setTimeout(function () { sec.scrollIntoView({ block: 'start' }); var f = V.$('select, button', sec); if (f) f.focus({ preventScroll: true }); }, 80);
  };
})();
