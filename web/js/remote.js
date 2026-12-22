/* Phone and TV: approve a TV's sign-in code, use this device as a remote for another, and "play on the TV" mode. */
'use strict';

// ---------------------------------------------------------------- signing a TV in
/** Settings → Sign in a TV: type the code the TV shows. */
V.pairDialog = function (code) {
  return V.dialog({
    title: V.t('Sign in a TV'),
    body: '<p class="dim">' + V.t('On the TV, choose <b>Sign in with your phone</b>. Type the code it shows.') + '</p>' +
      '<label class="field"><span>' + V.t('Code') + '</span><input class="input code-input" data-code maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC-123" value="' + V.esc(code || '') + '"></label>' +
      '<label class="check"><input type="radio" name="as" value="me" checked><span>' + V.t('Open it as <b>{name}</b>', { name: V.esc(S.profile.name) }) + '</span></label>' +
      '<label class="check"><input type="radio" name="as" value="choose"><span>' + V.t('Let the TV choose a profile (“Who’s watching?”)') + '</span></label><div class="err" role="alert"></div>',
    actions: [{ label: V.t('Cancel') }, { label: V.t('Sign in'), primary: true, fn: function (d) {
      var c = V.$('[data-code]', d).value.trim();
      if (c.replace(/[^a-z0-9]/gi, '').length < 6) { V.$('.err', d).textContent = V.t('The code has 6 letters and numbers.'); return false; }
      return V.api('/api/pair/approve', { body: { code: c, as: V.$('[name=as]:checked', d).value } }).then(function (r) {
        V.toast(V.t('Signed in {device}. Control it with the remote button at the top.', { device: r.device }), { ms: 8000, action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote'); } } });
      }, function (e) { V.$('.err', d).textContent = V.tm(e.message); return false; }); // (the server's words are English)
    } }],
    onOpen: function (d) { var i = V.$('[data-code]', d); i.addEventListener('input', function () { var v = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); i.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3) : v; }); },
  });
};
// The QR code on the TV opens "#/pair?c=ABC123" on the phone.
V.route('pair', function (view, r) {
  var c = (r.q.get('c') || '').toUpperCase();
  view.innerHTML = V.empty(V.t('Sign in a TV'), V.t('Check the code matches the one on the TV.'));
  V.router.go('#/settings', true);
  setTimeout(function () { V.pairDialog(c.length === 6 ? c.slice(0, 3) + '-' + c.slice(3) : c); }, 100);
});

// ---------------------------------------------------------------- after switching to the direct address
// "#/play/<key>?t=120": play something (after switching address), then leave its page underneath.
V.route('play', function (view, r) {
  var it = V.entry(r.args[0]);
  if (!it) { V.router.go('#/home', true); return; }
  V.router.go(V.hrefOf(it), true);
  setTimeout(function () { V.play(it, { startAt: +(r.q.get('t') || 0) || undefined }); }, 50);
});

// ---------------------------------------------------------------- remote control
V.remote = V.remote || { watchers: {} };
V.remote.target = V.ls.session('remoteTarget') || null; // { conn, name, dev (that screen's device) } while "play on the TV" is on

V.route('remote', function (view, r) {
  var conn = r.args[0];
  if (!conn) return remoteList(view);
  remotePad(view, conn);
});

function remoteList(view) {
  view.innerHTML = V.pageHead(V.t('Remote')) + '<p class="dim">' + V.t('Pick a screen to control.') + '</p><div class="remote-devs"><div class="spinner"></div></div>' +
    '<div class="btn-row"><button class="btn" data-pair>' + V.icon('tv') + ' ' + V.t('Sign in a TV') + '</button></div>';
  var shown = null;
  var draw = function () {
    V.api('/api/devices').then(function (devs) {
      var others = devs.filter(function (d) { return d.conn !== S.conn; });
      var box = V.$('.remote-devs', view);
      if (!box) return;
      var html = others.length ? others.map(function (d) {
        // Someone else's screen: asked first (what's on it isn't shown until they allow it).
        if (d.ok === false) return '<button class="remote-dev rm-ask" data-ask="' + V.esc(d.conn) + '"' + (d.asked ? ' disabled' : '') + '>' + V.icon(d.tv ? 'tv' : 'devices') + '<span><b>' + V.esc(d.name) + '</b>' + (d.profile ? ' <span class="chip sm">' + V.esc(d.profile) + '</span>' : '') + '<small class="dim">' + (d.asked ? V.t('Asked — waiting for an answer on that screen') : V.t('Ask to use it as a remote')) + '</small></span>' + V.icon('lock') + '</button>';
        return '<a class="remote-dev" href="#/remote/' + encodeURIComponent(d.conn) + '">' + V.icon(d.tv ? 'tv' : 'devices') + '<span><b>' + V.esc(d.name) + '</b>' + (d.profile ? ' <span class="chip sm">' + V.esc(d.profile) + '</span>' : '') + '<small class="dim">' + (d.playing ? V.t('Playing {esc}', { esc: V.esc(d.playing.n || '') }) : V.t('Nothing playing')) + '</small></span>' + V.icon('next') + '</a>';
      }).join('') : V.empty(V.t('No other screens open'), '', '<ol class="rm-steps"><li>' + V.t('Open the app on your TV or computer.') + '</li><li>' + V.t('Pick <b>{name}</b> there — it shows up here in a few seconds.', { name: V.esc(S.profile.name) }) + '</li></ol><p class="dim small">' + V.t('TV not signed in yet? Choose “Sign in with your phone” on it, then <b>Sign in a TV</b> below.') + '</p>');
      if (html !== shown) { shown = html; box.innerHTML = html; } // (not redrawn every 5 seconds when nothing changed)
      // (3.0.10: the wheel turned for ever, and the reason came up as a note again every five seconds.)
    }).catch(function (e) { var box = V.$('.remote-devs', view); if (box && shown === null) box.innerHTML = V.failed(e); });
  };
  draw();
  var t = setInterval(draw, 5000);
  var off = V.on('remote-answer', function (d) { if (d.ok) V.router.go('#/remote/' + encodeURIComponent(d.conn)); else draw(); });
  V.pageCleanup = function () { clearInterval(t); off(); };
  V.$('[data-pair]', view).onclick = function () { V.pairDialog(); };
  V.$('.remote-devs', view).addEventListener('click', function (e) {
    var b = e.target.closest('[data-ask]');
    if (b) { b.disabled = true; V.remoteAsk(b.dataset.ask).then(function () { shown = null; draw(); }, function () { b.disabled = false; }); }
  });
}

/** Ask the person at another profile's screen to let this phone be its remote. */
V.remoteAsk = function (conn) {
  return V.api('/api/devices/' + encodeURIComponent(conn) + '/ask', { method: 'POST' }).then(function (r) {
    if (r && r.asked) V.toast(V.t('Asked — they need to allow it on that screen'), { ms: 6000 });
    return r;
  }).catch(function (e) { V.fail(e); throw e; });
};

/** A remote for one screen: straight away for your own; someone else's once they've allowed it. */
function remotePad(view, conn) {
  view.innerHTML = '<div class="spinner"></div>';
  V.api('/api/devices').then(function (devs) {
    // (Left before the answer came: this page's container is gone. Opening the remote now would keep asking that
    // screen for its state every 10 s, and put its clean-up in place of the next page's.)
    if (!view.isConnected) return;
    var d = devs.filter(function (x) { return x.conn === conn; })[0];
    if (!d) {
      var tg = V.remote.target;
      return (tg && tg.conn === conn ? V.findTarget() : Promise.resolve(false)).then(function (found) { if (view.isConnected) V.router.go(found ? '#/remote/' + encodeURIComponent(V.remote.target.conn) : '#/remote', true); });
    }
    if (d.ok !== false) return remotePadOpen(view, conn);
    var drawAsk = function (asked) {
      view.innerHTML = V.pageHead(V.t('Remote')) + '<div class="rm-asking">' + V.empty(d.name + (d.profile ? ' (' + d.profile + ')' : ''), asked ? V.t('Waiting for them to allow it on that screen…') : V.t('This is someone else’s screen. They need to allow your phone to be its remote.'), asked ? '' : '<button class="btn primary" data-ask>' + V.icon('remote') + ' ' + V.t('Ask to connect') + '</button>') + '</div>';
      var b = V.$('[data-ask]', view);
      if (b) b.onclick = function () { b.disabled = true; V.remoteAsk(conn).then(function () { drawAsk(true); }, function () { b.disabled = false; }); };
    };
    drawAsk(d.asked);
    var off = V.on('remote-answer', function (a) {
      if (a.conn !== conn) return;
      // (A "no" keeps listening: asked again from the button drawn back, a "yes" then still opens the remote —
      // it used to stay on "Waiting…" for good.)
      if (a.ok) { off(); V.pageCleanup = null; remotePadOpen(view, conn); } else drawAsk(false);
    });
    V.pageCleanup = function () { off(); };
  }).catch(V.fail);
}

function remotePadOpen(view, conn) {
  var st = null, name = '', seek = null, artOf = '';
  // (The screen's connection is gone — it reloaded, or closed: first see whether it's back on a new one, and only
  // then go to the list. Nothing once this page has been left.)
  var gone = false;
  var cmd = function (c, extra) {
    return V.api('/api/devices/' + encodeURIComponent(conn) + '/command', { body: Object.assign({ cmd: c }, extra || {}) }).catch(function (e) {
      if (gone) return;
      if (e.status !== 404) return V.fail(e);
      follow(function () { if (!gone) { V.toast(V.t('That screen isn’t open any more.')); V.router.go('#/remote', true); } });
    });
  };
  view.innerHTML = '<div class="remote">' +
    '<header class="rm-h"><a class="icon-btn" href="#/remote" aria-label="' + V.t('All screens') + '">' + V.icon('back') + '</a><b class="rm-dev truncate">' + V.t('Remote') + '</b><span class="sp"></span><button class="btn sm" data-target>' + V.icon('cast') + ' ' + V.t('Pick things to play here') + '</button></header>' +
    '<div class="rm-now"><div class="rm-art"></div><div class="rm-info"><div class="rm-t">' + V.t('Connecting…') + '</div><div class="rm-s dim"></div></div></div>' +
    '<div class="rm-seek" hidden><span class="num rm-t1"></span><input type="range" min="0" max="100" value="0" data-seek aria-label="' + V.t('Position') + '"><span class="num rm-t2"></span></div>' +
    '<div class="rm-main">' +
    '<button class="rm-b" data-c="skip" data-d="-' + V.skipLen('back') + '" aria-label="' + V.t('Back {skipLen} seconds', { skipLen: V.skipLen('back') }) + '">' + V.skipIcon('back') + '</button>' +
    '<button class="rm-b big" data-c="toggle" aria-label="' + V.t('Play or pause') + '">' + V.icon('play') + '</button>' +
    '<button class="rm-b" data-c="skip" data-d="' + V.skipLen('fwd') + '" aria-label="' + V.t('Forward {skipLen} seconds', { skipLen: V.skipLen('fwd') }) + '">' + V.skipIcon('fwd') + '</button></div>' +
    '<div class="rm-row rm-live" hidden><button class="btn" data-c="zap" data-dir="-1">' + V.icon('up') + ' ' + V.t('Channel up') + '</button><button class="btn" data-c="zap" data-dir="1">' + V.icon('down') + ' ' + V.t('Channel down') + '</button><button class="btn" data-c="live">' + V.t('Go live') + '</button><button class="btn" data-c="restart">' + V.icon('restart') + ' ' + V.t('Start over') + '</button></div>' +
    '<div class="rm-row"><button class="btn" data-c="prev" hidden>' + V.icon('back') + ' ' + V.t('Previous episode') + '</button><button class="btn" data-c="next" hidden>' + V.icon('skipnext') + ' ' + V.t('Next episode') + '</button><button class="btn" data-c="subs">' + V.icon('cc') + ' ' + V.t('Subtitles') + '</button><button class="btn" data-c="audio">' + V.t('Audio') + '</button><button class="btn" data-sleep>' + V.icon('moon') + ' ' + V.t('Sleep timer') + '</button><button class="btn danger" data-c="stop">' + V.t('Stop') + '</button></div>' +
    '<div class="rm-vol"><button class="icon-btn" data-c="mute" aria-label="' + V.t('Mute') + '">' + V.icon('vol') + '</button><input type="range" min="0" max="100" value="100" data-vol aria-label="' + V.t('Volume') + '"></div>' +
    '<div class="rm-msg" hidden></div>' +
    // Working the TV's screen itself: arrows, OK, Back, the main pages, and searching by typing on the phone.
    '<details class="rm-nav"' + (V.ls.get('rm.nav', true) ? ' open' : '') + '><summary>' + V.t('Move around on the TV') + '</summary>' +
      '<div class="rm-dpad"><button class="rm-k up" data-key="ArrowUp" aria-label="' + V.tc('key', 'Up') + '">' + V.icon('next') + '</button><button class="rm-k left" data-key="ArrowLeft" aria-label="' + V.t('Left') + '">' + V.icon('back') + '</button>' +
      '<button class="rm-k ok" data-key="Enter">OK</button><button class="rm-k right" data-key="ArrowRight" aria-label="' + V.t('Right') + '">' + V.icon('next') + '</button><button class="rm-k down" data-key="ArrowDown" aria-label="' + V.tc('key', 'Down') + '">' + V.icon('next') + '</button></div>' +
      '<div class="rm-row"><button class="btn" data-key="GoBack">' + V.icon('back') + ' ' + V.t('Back') + '</button><button class="btn" data-tvnav="home">' + V.icon('home') + ' ' + V.t('Home') + '</button><button class="btn" data-tvnav="live">' + V.icon('tv') + ' ' + V.t('Live TV') + '</button><button class="btn" data-tvnav="guide">' + V.icon('clock') + ' ' + V.t('Guide') + '</button><button class="btn" data-tvnav="movies">' + V.icon('film') + ' ' + V.t('Movies') + '</button><button class="btn" data-tvnav="series">' + V.icon('stack') + ' ' + V.t('Series') + '</button></div>' +
      '<div class="inline"><input class="input" type="search" data-tvq placeholder="' + V.t('Search on the TV') + '" enterkeyhint="search"><button class="btn" data-tvsearch>' + V.icon('search') + '</button></div>' +
    '</details>' +
    '<div class="rm-numpad" hidden>' + [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, 'go'].map(function (n) { return n === '' ? '<span></span>' : '<button class="rm-k" data-num="' + n + '">' + (n === 'go' ? V.t('Go') : n) + '</button>'; }).join('') + '<div class="rm-numval num" aria-live="polite"></div></div>' +
    '<section class="rm-ch"><div class="inline"><input class="input" type="search" data-chq placeholder="' + V.t('Find a channel or type its number') + '"><button class="btn" data-go>' + V.t('Go') + '</button></div><div class="chips rm-grps" role="group" aria-label="' + V.t('Channel group') + '"></div><div class="rm-chl"></div></section></div>';
  var $ = function (q) { return V.$(q, view); };
  var draw = function () {
    if (!st) return;
    if (st.idle) { $('.rm-t').textContent = V.t('Nothing playing'); $('.rm-s').textContent = V.t('Pick something below or on any page, and choose “Play on…”.'); $('.rm-art').innerHTML = ''; artOf = ''; $('.rm-seek').hidden = true;
      // (And what goes with a channel or an episode: after Stop, "Connecting…", Channel up and Next episode stayed. 3.0.10)
      ['.rm-live', '[data-c=next]', '[data-c=prev]', '.rm-msg'].forEach(function (q) { $(q).hidden = true; });
      return; }
    // (Only when the picture changes: put in again with every update from the screen — once a second — it flashed.)
    var artNow = (st.i || '') + '|' + (st.n || '');
    if (artNow !== artOf) { artOf = artNow; $('.rm-art').innerHTML = V.art(st.i, st.n, 'art'); }
    $('.rm-t').textContent = st.n + (st.no ? ' · ' + st.no : '');
    $('.rm-s').textContent = st.sub || '';
    V.$('[data-c=toggle]', view).innerHTML = V.icon(st.paused ? 'play' : 'pause');
    $('.rm-seek').hidden = !(st.vod && st.dur);
    if (st.vod && st.dur && !seek) { var sk = $('[data-seek]'); sk.max = st.dur; sk.value = st.pos; $('.rm-t1').textContent = V.fmtDur(st.pos); $('.rm-t2').textContent = '−' + V.fmtDur(Math.max(0, st.dur - st.pos)); }
    $('.rm-live').hidden = st.vod;
    V.$('[data-c=next]', view).hidden = !st.next;
    V.$('[data-c=prev]', view).hidden = !st.prev;
    V.$('.rm-numpad', view).hidden = st.vod;
    if (document.activeElement !== $('[data-vol]')) $('[data-vol]').value = Math.round((st.muted ? 0 : st.vol) * 100);
    V.$('[data-c=mute]', view).innerHTML = V.icon(st.muted ? 'mute' : 'vol');
    V.$('[data-c=subs]', view).textContent = V.t('Subtitles') + (st.subs ? ': ' + st.subs.value : '');
    V.$('[data-c=audio]', view).hidden = !st.audio;
    V.$('[data-sleep]', view).innerHTML = V.icon('moon') + (st.sleep ? ' ' + st.sleep + ' min' : ' ' + V.t('Sleep timer'));
    var m = $('.rm-msg'); m.hidden = !st.msg; m.textContent = st.msg || '';
  };
  var off = V.on('devstate', function (d) { if (d.from === conn) { st = d.state; draw(); } });
  // (The screen reconnected — its page reloaded, its network blinked: it has a new connection, and this remote follows
  // it there instead of talking to the old one.)
  var devId = '';
  var following = false;
  function follow(orElse) {
    if (!devId || following) { if (orElse && !devId) orElse(); return; }
    following = true;
    V.api('/api/devices').then(function (devs) {
      following = false;
      if (gone) return;
      if (!orElse && devs.some(function (x) { return x.conn === conn; })) return;
      var d = devs.filter(function (x) { return x.ok !== false && x.deviceId === devId && x.conn !== S.conn && x.conn !== conn; })[0];
      if (d) V.router.go('#/remote/' + encodeURIComponent(d.conn), true);
      else if (orElse) orElse();
    }).catch(function () { following = false; });
  }
  var hello = function () { cmd('watch'); follow(); };
  hello();
  var t = setInterval(hello, 10000);
  V.api('/api/devices').then(function (devs) { if (gone) return; var d = devs.filter(function (x) { return x.conn === conn; })[0]; if (d) { name = d.name; devId = d.deviceId || ''; var tg = V.remote.target; if (tg && tg.dev && tg.dev === devId && tg.conn !== conn) V.setRemoteTarget({ conn: conn, name: tg.name, dev: devId }); $('.rm-dev').textContent = d.name; drawTarget(); } else V.router.go('#/remote', true); }).catch(function () {}); // (offline a moment: the page tries again)
  // (And a channel number still being typed: not sent to the screen after this page has been left.)
  V.pageCleanup = function () { clearInterval(t); clearTimeout(numT); off(); cmd('unwatch'); gone = true; };
  var drawTarget = function () { var on = V.remote.target && V.remote.target.conn === conn; var b = $('[data-target]'); b.classList.toggle('primary', !!on); b.innerHTML = V.icon('cast') + (on ? ' ' + V.t('Playing things here: on') : ' ' + V.t('Pick things to play here')); };
  view.addEventListener('click', function (e) {
    var b = e.target.closest('[data-c]');
    if (b) {
      var c = b.dataset.c, extra = {};
      if (b.dataset.d) extra.d = +b.dataset.d;
      if (b.dataset.dir) extra.dir = +b.dataset.dir;
      if ((c === 'subs' || c === 'audio') && st && st[c] && st[c].items.length > 2) {
        return V.menu(b, st[c].items.map(function (label, i) { return { label: label, checked: i === st[c].on, fn: function () { cmd(c, { i: i }); } }; }));
      }
      if (c === 'stop') return V.confirm(V.t('Stop playing on {x}?', { x: (name || V.t('that screen')) }), { ok: V.t('Stop') }).then(function (ok) { if (ok) cmd('stop'); });
      cmd(c, extra);
      if (navigator.vibrate) navigator.vibrate(15);
      return;
    }
    var kb = e.target.closest('[data-key]');
    if (kb) { cmd('key', { key: kb.dataset.key }); if (navigator.vibrate) navigator.vibrate(10); return; }
    var nb = e.target.closest('[data-tvnav]');
    if (nb) { cmd('nav', { to: nb.dataset.tvnav }); return; }
    if (e.target.closest('[data-tvsearch]')) { tvSearch(); return; }
    var nu = e.target.closest('[data-num]');
    if (nu) {
      var nv = $('.rm-numval');
      if (nu.dataset.num === 'go') { if (nv.textContent) cmd('channel', { n: +nv.textContent }); nv.textContent = ''; return; }
      nv.textContent = (nv.textContent + nu.dataset.num).slice(-6); // (up to 6 digits, as on the player: with several providers "12345" went to channel 2345)
      clearTimeout(numT); numT = setTimeout(function () { if (nv.textContent) { cmd('channel', { n: +nv.textContent }); nv.textContent = ''; } }, 2000);
      return;
    }
    if (e.target.closest('[data-sleep]')) return V.menu(e.target.closest('[data-sleep]'), [0, 15, 30, 45, 60, 90].map(function (m) { return { label: m ? V.t('{m} minutes', { m: m }) : V.t('Off'), fn: function () { cmd('sleep', { min: m }); } }; }));
    if (e.target.closest('[data-target]')) {
      if (V.remote.target && V.remote.target.conn === conn) V.setRemoteTarget(null); else { V.setRemoteTarget({ conn: conn, name: name || V.t('the TV'), dev: devId }); V.toast(V.t('Now anything you press Play on here plays on {x}.', { x: (name || V.t('the TV')) }), { ms: 6000 }); }
      drawTarget();
      return;
    }
    var rg = e.target.closest('[data-rmgrp]');
    if (rg) { V.ls.set('rm.grp', rg.dataset.rmgrp); chList(''); return; }
    var ch = e.target.closest('[data-k]');
    if (ch) { cmd('play', { k: ch.dataset.k }); return; }
    if (e.target.closest('[data-go]')) goCh();
  });
  var numT = 0;
  var tvSearch = function () { var q = $('[data-tvq]').value.trim(); cmd('nav', { to: 'search', q: q }); };
  $('[data-tvq]').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tvSearch(); } });
  view.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('rm-nav')) V.ls.set('rm.nav', e.target.open); }, true);
  var goCh = function () { var q = $('[data-chq]').value.trim(); if (/^\d+$/.test(q)) cmd('channel', { n: +q }); };
  $('[data-chq]').addEventListener('keydown', function (e) { if (e.key === 'Enter') goCh(); });
  var chList = function (q) {
    var grp = V.ls.get('rm.grp', '');
    var items = q ? V.search.find(q, { types: ['live', 'radio'], limit: 60 }) : grp ? V.channelsFor(grp, 'live').slice(0, 200) : V.recentChannels().concat(V.favChannels ? V.favChannels('any') : S.data.favs.map(V.entry).filter(Boolean)).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 30);
    // Your groups as chips: recent & favourites, then your own lists.
    var chips = V.$('.rm-grps');
    if (chips && V.myLists) chips.innerHTML = [{ v: '', l: V.t('Recent & favourites') }, { v: '__fav', l: V.t('Favourites') }].concat(V.myLists().map(function (l) { return { v: '__my:' + l.id, l: l.name }; })).map(function (x) { return '<button class="chip sm' + (x.v === grp ? ' on' : '') + '" data-rmgrp="' + V.esc(x.v) + '" aria-pressed="' + (x.v === grp) + '">' + V.esc(x.l) + '</button>'; }).join('');
    $('.rm-chl').innerHTML = items.map(function (c) { var nn = V.epg.nowNext(c); return '<button class="side-ch" data-k="' + V.esc(c.k) + '"><span class="num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="sc-t"><span class="truncate">' + V.esc(c.n) + '</span><small class="truncate dim">' + V.esc(nn.now ? nn.now.t : c.ev || c.g) + '</small></span></button>'; }).join('') || '<p class="dim">' + V.t('Favourite and recently watched channels show up here.') + '</p>';
  };
  chList('');
  $('[data-chq]').addEventListener('input', V.debounce(function (e) { chList(e.target.value.trim()); }, 150));
  var sk = $('[data-seek]');
  var seekT = 0; // (the timer that lets the TV's position show again after a drag — cleared when a new drag starts)
  sk.addEventListener('input', function () { clearTimeout(seekT); seek = +sk.value; $('.rm-t1').textContent = V.fmtDur(seek); });
  sk.addEventListener('change', function () { cmd('seek', { pos: seek }); clearTimeout(seekT); seekT = setTimeout(function () { seek = null; }, 1500); });
  $('[data-vol]').addEventListener('input', V.throttle(function (e) { cmd('volume', { v: +e.target.value / 100 }); }, 150));
}

/** "Play on the TV" mode: Play buttons on this device send to the chosen screen instead. */
V.setRemoteTarget = function (t) {
  V.remote.target = t;
  V.ls.session('remoteTarget', t);
  V.drawRemoteBar();
};
V.drawRemoteBar = function () {
  var bar = V.$('#remote-bar');
  var t = V.remote.target;
  var casts = !t && !!V.castBar && !!V.castBar(); // (a Chromecast: watch.js)
  if (!t && !casts) { if (bar) bar.remove(); document.body.classList.remove('remote-on'); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'remote-bar'; document.body.appendChild(bar); }
  document.body.classList.add('remote-on');
  bar.classList.toggle('casts', casts);
  if (casts) { V.castBar(bar); return; }
  bar.onclick = null;
  bar.innerHTML = V.icon('cast') + '<span class="truncate">' + V.t('Playing on <b>{name}</b>', { name: V.esc(t.name) }) + '</span><a class="btn sm" href="#/remote/' + encodeURIComponent(t.conn) + '">' + V.icon('remote') + ' ' + V.t('Remote') + '</a><button class="icon-btn" data-off aria-label="' + V.t('Play here instead') + '">' + V.icon('x') + '</button>';
  V.$('[data-off]', bar).onclick = function () { V.setRemoteTarget(null); V.toast(V.t('Playing on this device again')); };
};
/** The screen being played on has a new connection (its page reloaded, its network blinked, the server restarted): go on with that one. → true when found. */
V.findTarget = function () {
  var t = V.remote.target;
  if (!t || !t.dev) return Promise.resolve(false);
  return V.api('/api/devices').then(function (devs) {
    var d = devs.filter(function (x) { return x.ok !== false && x.deviceId === t.dev && x.conn !== S.conn && x.conn !== t.conn; })[0];
    if (!d || V.remote.target !== t) return false;
    V.setRemoteTarget({ conn: d.conn, name: t.name, dev: t.dev });
    return true;
  }).catch(function () { return false; });
};
/** Called by V.play: true when it was sent to the TV instead. */
V.playOnTarget = function (it, opts, again) {
  var t = V.remote.target;
  if (!t || (opts && opts.here)) return false;
  var k = it.t === 'catchup' ? it.catchupOf : it.k;
  V.api('/api/devices/' + encodeURIComponent(t.conn) + '/command', { body: { cmd: 'play', k: k, sk: it.sk || undefined, pos: opts && opts.startAt } }).then(function () {
    V.toast(V.t('Playing “{n}” on {name}', { n: it.n, name: t.name }), { action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote/' + encodeURIComponent(t.conn)); } } });
  }).catch(function (e) {
    if (e.status !== 404) return V.fail(e);
    // (3.0.9: after a restart of the server, or of the TV's page, every Play on the phone played on the phone instead —
    // with the TV there, on its new connection.)
    return (again ? Promise.resolve(false) : V.findTarget()).then(function (found) {
      if (found) return V.playOnTarget(it, opts, true);
      V.setRemoteTarget(null); V.toast(V.t('{name} isn’t connected any more — playing here.', { name: t.name })); V.play(it, Object.assign({}, opts, { here: true }));
    });
  });
  return true;
};
V.on('rt:connected', function () { V.drawRemoteBar(); });

// ---------------------------------------------------------------- asked to be someone's remote
// Another profile's phone wants to use this screen as its remote: the person here decides. (Until they allow it,
// that phone doesn't see what's playing here, and can't control it.)
V.on('remote-ask', function (d) {
  if (!d || !d.id) return;
  var who = (d.from || V.t('Someone')) + (d.device ? ' (' + d.device + ')' : '');
  V.dialog({
    title: V.t('Use this screen as a remote?'),
    body: '<p>' + V.t('<b>{who}</b> wants to use their phone as the remote for this screen. If you allow it, they’ll see what’s playing here and can control it.', { who: V.esc(who) }) + '</p>',
    actions: [{ label: V.t('Don’t allow'), value: false }, { label: V.t('Allow'), primary: true, value: true }],
  }).then(function (allow) {
    allow = allow === true;
    return V.api('/api/remote-ask/' + encodeURIComponent(d.id), { body: { allow: allow } }).then(function () {
      if (allow) V.toast(V.t('{name} can now use their phone as this screen’s remote', { name: d.from || V.t('They') }), { ms: 8000, action: { label: V.t('Stop'), fn: function () { V.api('/api/remote-ok/stop', { method: 'POST' }).then(function () { V.toast(V.t('No other phones can control this screen now')); }).catch(V.fail); } } });
    });
  }).catch(V.fail);
});
// The answer, on the phone that asked (the Remote pages also act on it).
V.on('remote-answer', function (d) {
  if (!d) return;
  var onRemote = document.body.dataset.page === 'remote';
  if (d.ok && !onRemote) V.toast((d.name || V.t('The screen')) + ' ' + V.t('allowed your phone as its remote'), { ms: 7000, action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote/' + encodeURIComponent(d.conn)); } } });
  else if (d.ok) V.toast(V.t('{name} allowed it', { name: d.name || V.t('The screen') }));
  else V.toast((d.name || V.t('The screen')) + ' ' + V.t('didn’t allow it'), { error: true });
});
