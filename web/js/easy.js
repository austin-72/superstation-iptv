/* Making things easier to find:
   - the phone remote: a Remote button in the top bar whenever another of your screens is open (with a dot while it
     plays something), "Use as a remote" in the profile menu, a nudge when your TV starts playing, and on the TV a QR
     code that opens its remote on your phone (profile menu, player menu, and a one-time tip);
   - Settings: a row of section links at the top (sticky), so nothing is a long scroll away. */
'use strict';
(function () {
  var isTV = function () { return !!V.tvMode; };

  // ------------------------------------------------------------ other screens (for the Remote button)
  var screens = [];
  var told = {}; // conn|item → shown the "playing on your TV" nudge (once each, this session)
  var poll = null;
  var refresh = function () {
    if (!S.profile || isTV() || document.hidden) return;
    V.api('/api/devices').then(function (devs) {
      screens = (devs || []).filter(function (d) { return d.conn !== S.conn && d.ok !== false; }); // (someone else's screen: only once they've allowed it)
      drawButton();
      nudge();
    }).catch(function () {});
  };
  var start = function () {
    clearInterval(poll);
    if (isTV()) { screens = []; drawButton(); return; }
    refresh();
    poll = setInterval(refresh, 20000);
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  V.on('rt:connected', start);
  // (Also on moving to another page, at most every 5 s: a screen that just opened shows up sooner.)
  var lastLook = 0;
  V.on('route', function () { if (Date.now() - lastLook > 5000) { lastLook = Date.now(); refresh(); } });

  /** This profile's other screens, as last heard (TVs first): where something can be played, or controlled. */
  V.screens = function () { return screens.slice().sort(function (a, b) { return (b.tv ? 1 : 0) - (a.tv ? 1 : 0); }); };
  /**
   * Is the app at work on that screen? A TV on standby, or a phone in a pocket, keeps its connection for a quarter of an hour, and
   * takes whatever is sent without a word: the film was closed here, and nothing came on there. It says where it is when it's
   * asked (V.remoteWatch). → true, false (no answer) or 'gone' (3.4.0)
   */
  V.answers = function (conn, name) {
    if (!S.conn) return Promise.resolve(true); // (it would have nowhere to answer to)
    return new Promise(function (ok) {
      var done = false, T = 0, said = setTimeout(function () { V.toast(V.t('Waiting for {names}…', { names: name || V.t('the TV') }), { ms: 3500 }); }, 900);
      var end = function (v) { if (done) return; done = true; clearTimeout(T); clearTimeout(said); off(); ok(v); };
      var off = V.on('devstate', function (d) { if (d && d.from === conn) end(true); });
      T = setTimeout(function () { end(false); }, 6000);
      V.api('/api/devices/' + encodeURIComponent(conn) + '/command', { body: { cmd: 'watch' } }).catch(function (e) { end(e && e.status === 404 ? 'gone' : true); });
    });
  };
  /**
   * Plays it on another screen, where it was left (or pos). What plays here is closed first: the provider sees one viewer
   * move, not two at once. The phone then is the remote for it. (o: sure — without asking whether it's awake; twice — looked for already)
   */
  var sentTo = {};
  V.playOn = function (d, it, pos, o) {
    o = o || {};
    var gone = function () { refresh(); V.toast(V.t('{name} isn’t open any more.', { name: d.name }), { error: true }); };
    return (o.sure ? Promise.resolve(true) : V.answers(d.conn, d.name)).then(function (is) {
      // (Its connection is another one since it was listed here — its page loaded again, its network blinked, the server restarted:
      // the same screen by its own name. 3.4.0)
      if (is === 'gone') return (o.twice || !d.deviceId ? Promise.resolve([]) : V.api('/api/devices').catch(function () { return []; })).then(function (l) {
        var now = l.filter(function (x) { return x.ok !== false && x.deviceId === d.deviceId && x.conn !== S.conn && x.conn !== d.conn; })[0];
        return now ? V.playOn(now, it, pos, { twice: true }) : gone();
      });
      if (!is) { V.toast(V.t('{name} isn’t answering. It may be asleep.', { name: d.name }), { error: true, ms: 9000, action: { label: V.t('Send it anyway'), fn: function () { V.playOn(d, it, pos, { sure: true }); } } }); return; }
      var here = V.watch && V.watch.it, same = here && (here.k === it.k || (here.t === 'catchup' && here.catchupOf === it.k)), p = V.progressOf(it.k);
      var live = it.t === 'live' || it.t === 'radio', at = pos;
      if (same && V.player.vod && here.t !== 'catchup') at = V.player._seekFrom();
      if (at === undefined && !live && it.t !== 'show' && V.midway(p)) at = Math.max(0, p.p - 5);
      if (here && V.closePlayer) V.closePlayer();
      sentTo[d.conn] = Date.now() + 40000; // (its starting there is no news here: nudge)
      return V.api('/api/devices/' + encodeURIComponent(d.conn) + '/command', { body: { cmd: 'play', k: it.t === 'catchup' ? it.catchupOf : it.k, sk: it.sk || undefined, pos: live ? undefined : at } }).then(function () {
        if (V.device.touch) { V.router.go('#/remote/' + encodeURIComponent(d.conn)); return; }
        V.toast(V.t('Playing “{n}” on {name}', { n: it.n, name: d.name }), { action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote/' + encodeURIComponent(d.conn)); } } });
      }).catch(function (e) {
        // (Not sent after all: it goes on here, where it had just been closed.)
        if (same) V.play(here, { startAt: V.player.vod ? at : undefined, here: true });
        if (e && e.status === 404) gone(); else V.fail(e);
      });
    });
  };
  /** "Play on …" for a menu: one line for each of the other screens (three at most). */
  V.playOnItems = function (it) {
    if (isTV() || !it) return [];
    return V.screens().slice(0, 3).map(function (d) { return { label: V.t('Play on {name}', { name: d.name + (d.profile ? ' · ' + d.profile : '') }), icon: 'cast', fn: function () { V.playOn(d, it); } }; });
  };

  var playingOn = function () { return screens.filter(function (d) { return d.playing && !d.playing.hidden; }); };
  /** Where the Remote button goes: straight to the one other screen, or the list. */
  var target = function () {
    var pl = playingOn();
    var one = pl.length === 1 ? pl[0] : screens.length === 1 ? screens[0] : null;
    return one ? '#/remote/' + encodeURIComponent(one.conn) : '#/remote';
  };
  var drawButton = function () {
    var bar = V.$('#topbar');
    if (!bar) return;
    var b = V.$('#remote-btn');
    if (!screens.length || isTV()) { if (b) b.hidden = true; return; }
    if (!b) {
      b = document.createElement('a');
      b.id = 'remote-btn';
      b.className = 'icon-btn remote-btn';
      b.innerHTML = V.icon('remote') + '<span class="rb-dot" hidden></span>';
      var msgs = V.$('[data-nav=messages]', bar);
      bar.insertBefore(b, msgs || V.$('#me-btn', bar));
    }
    var pl = playingOn();
    b.hidden = false;
    b.href = target();
    var label = pl.length ? V.t('Remote — {x} on {name}', { x: (pl[0].playing.n || V.t('playing')), name: pl[0].name }) : V.t('Use this as a remote for {name}', { name: screens.length === 1 ? screens[0].name : V.t('another screen') });
    b.setAttribute('aria-label', label);
    b.title = label;
    V.$('.rb-dot', b).hidden = !pl.length;
  };
  // Your TV started playing something while you're on this phone: offer the remote (once per thing per screen).
  var nudge = function () {
    if (S.nowPlaying || V.player && V.player.started || document.body.dataset.page === 'remote') { playingOn().forEach(function (d) { told[d.conn + '|' + d.playing.k] = true; }); return; } // (nor on the remote itself: it says so)
    playingOn().forEach(function (d) {
      var key = d.conn + '|' + d.playing.k;
      if (V.remote && V.remote.target && V.remote.target.conn === d.conn || sentTo[d.conn] > Date.now()) told[key] = true; // (sent there from here: its bar says so)
      if (told[key] || !d.tv || d.profile) return; // (only your own TVs, not someone else's screen)
      var fresh = Date.now() - (d.playing.at || 0) < 60000;
      told[key] = true;
      if (!fresh) return;
      V.toast(V.t('“{x}” is playing on {name}', { x: (d.playing.n || V.t('Something')), name: d.name }), { ms: 7000, action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote/' + encodeURIComponent(d.conn)); } } });
    });
  };
  // (The first look marks what's already playing as seen, so opening the app doesn't greet you with a toast.)
  var primed = false;
  var firstNudge = nudge;
  nudge = function () { if (!primed) { primed = true; playingOn().forEach(function (d) { told[d.conn + '|' + d.playing.k] = true; }); return; } firstNudge(); };

  // ------------------------------------------------------------ on another device a moment ago, carried on here
  // (Home left open — a TV on it since the morning — went on showing what was last watched here: what's been started on the
  // phone since wasn't in Continue watching until the page was opened again. Drawn again when another title comes first.)
  var firstCw = null;
  var cwFirst = function () { var c = V.continueWatching()[0]; return c ? c.it.k : ''; };
  var freshHome = function () {
    if (!S.data || document.hidden || document.body.dataset.page !== 'home' || (V.watch && V.watch.it && !V.watch.mini) || firstCw === null) return;
    var k = cwFirst();
    if (k === firstCw) return;
    firstCw = k;
    V.redraw();
  };
  V.on('route', function (r) { firstCw = r && r.name === 'home' && S.data ? cwFirst() : null; });
  V.on('remote-progress', V.debounce(freshHome, 3000));
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(freshHome, 1500); });

  // ------------------------------------------------------------ the TV: control it from your phone
  /** The address that opens this screen's remote on a phone. */
  // (d: this device, for when it has another connection by then: remote.js.)
  var remoteLink = function () { return location.origin + '/#/remote' + (S.conn ? '/' + encodeURIComponent(S.conn) + '?d=' + encodeURIComponent(V.device.id) : ''); };
  V.phoneRemoteDialog = function () {
    var link = remoteLink();
    return V.dialog({
      title: V.t('Use your phone as a remote'), cls: 'pr-d',
      body: '<div class="pr-dlg"><img class="pr-qr" alt="" src="/api/qr?text=' + encodeURIComponent(link) + '" data-rm>' +
        '<div class="pr-txt"><ol class="pr-steps"><li>' + V.t('Point your phone’s camera at the code') + ' <span class="dim">' + V.t('(or open <b>{host}</b> on it)', { host: V.esc(location.host) }) + '</span>.</li>' +
        '<li>' + V.t('Sign in and pick <b>{name}</b>.', { name: V.esc(S.profile.name) }) + '</li>' +
        '<li>' + V.t('Your phone shows the remote for <b>{esc}</b>: play, pause, skip, channels, subtitles and volume. Anything you pick on the phone can play here too.', { esc: V.esc(V.device.name || V.t('this TV')) }) + '</li></ol>' +
        '<p class="dim small">' + V.t('Later, the') + ' <span class="pr-ic">' + V.icon('remote') + '</span> ' + V.t('button at the top of the app on your phone opens it straight away while this TV is on.') + '</p></div></div>',
      actions: [{ label: V.t('Done'), primary: true }],
    });
  };
  // A one-time tip on a TV, a little while after it opens.
  var tipLater = function () {
    if (!isTV() || V.ls.get('tipPhoneRemote', false)) return;
    setTimeout(function () {
      if (!isTV() || V.ls.get('tipPhoneRemote', false) || (V.player && V.player.it)) return; // (.it, not .started: it lay over a channel that was still connecting. 3.0.10)
      V.ls.set('tipPhoneRemote', true);
      // (A note in the corner that can't take focus or cover what's on screen: it goes after 8 s, or on any key.
      // Settings → TV and remote has it for good.)
      var tip = document.createElement('div');
      tip.className = 'tv-tip';
      tip.setAttribute('role', 'status');
      tip.innerHTML = V.icon('remote') + '<span>' + V.t('Tip: you can use your phone as the remote — <b>Settings → TV and remote</b>') + '</span>';
      document.body.appendChild(tip);
      var gone = function () { document.removeEventListener('keydown', gone, true); tip.classList.add('out'); setTimeout(function () { tip.remove(); }, 400); };
      setTimeout(gone, 8000);
      setTimeout(function () { document.addEventListener('keydown', gone, true); }, 600);
    }, 25000);
  };
  V.on('rt:connected', tipLater);

  // The player's menu (More): on a TV, "Control from your phone"; elsewhere, nothing new.
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      if (isTV()) main.push({ label: V.t('Control from your phone'), value: '', fn: function () { V.phoneRemoteDialog(); } });
      // (Sent, or played on, from where you're watching it: only a title's own page had them.)
      if (p.it) V.playOnItems(p.it).forEach(function (x) { main.push({ label: x.label, icon: x.icon, value: '', fn: x.fn }); });
      if (p.it && V.shareDialog && !V.areaOff('messages') && !(S.profile && S.profile.guest) && !(V.kidMode && V.kidMode()) && p.it.t !== 'catchup') main.push({ label: V.t('Send to someone…'), icon: 'send', value: '', fn: function () { V.shareDialog(p.it, { pos: p.vod && p._seekFrom() > 60 ? p._seekFrom() : 0 }); } });
    };
  })(V.playerMenuExtras);

  // The profile menu: "Use as a remote" (phones and computers) or "Control from your phone" (TVs).
  var menu = V.profileMenu;
  V.profileMenu = function (btn) {
    var realMenu = V.menu;
    V.menu = function (b, items, o) {
      V.menu = realMenu;
      var add = isTV()
        ? { label: V.t('Control from your phone'), icon: 'remote', fn: function () { V.phoneRemoteDialog(); } }
        : { label: V.t('Use as a remote'), icon: 'remote', hint: screens.length ? (playingOn()[0] || screens[0]).name : '', fn: function () { V.router.go(target()); } };
      var at = 0;
      for (var i = 0; i < items.length; i++) if (items[i] && items[i].label === V.t('Downloads')) at = i + 1;
      items.splice(at || 3, 0, add);
      return realMenu(b, items, o);
    };
    try { return menu.apply(this, arguments); } finally { V.menu = realMenu; }
  };
})();
