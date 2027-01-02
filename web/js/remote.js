/* Phone and TV: approve a TV's sign-in code, use this device as a remote for another, and "play on the TV" mode. */
'use strict';

// ---------------------------------------------------------------- signing a TV in
/** Settings → Sign in a TV: type the code the TV shows. */
V.pairDialog = function (code) {
  return V.dialog({
    title: V.t('Sign in a TV'), cls: 'pr-d',
    // (code: from the TV's QR code: there's nothing to type, only to look at.)
    body: '<p class="dim"' + (code ? ' tabindex="-1" autofocus style="outline:none"' : '') + '>' + (code ? V.t('Check the code matches the one on the TV.') : V.t('On the TV, choose <b>Sign in with your phone</b>. Type the code it shows.')) + '</p>' +
      '<label class="field"><span>' + V.t('Code') + '</span><input class="input code-input" data-code maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC-123" value="' + V.esc(code || '') + '"></label>' +
      '<label class="check"><input type="radio" name="as" value="me" checked><span>' + V.t('Open it as <b>{name}</b>', { name: V.esc(S.profile.name) }) + (S.profile.hasPin && !S.profile.kids && ((S.boot || {}).profiles || []).some(function (p) { return p.kids; }) ? ' <small class="dim">' + V.t('— without asking for your PIN there: not for a TV the children use') + '</small>' : '') + '</span></label>' +
      '<label class="check"><input type="radio" name="as" value="choose"><span>' + V.t('Let the TV choose a profile (“Who’s watching?”)') + '</span></label><div class="err" role="alert"></div>',
    actions: [{ label: V.t('Cancel') }, { label: V.t('Sign in'), primary: true, fn: function (d) {
      var c = V.$('[data-code]', d).value.trim();
      if (c.replace(/[^a-z0-9]/gi, '').length < 6) { V.$('.err', d).textContent = V.t('The code has 6 letters and numbers.'); return false; }
      var as = V.$('[name=as]:checked', d).value, had = null;
      // (The screens there are already: the new one is told by not being among them.)
      return V.api('/api/devices').then(function (l) { had = l.map(function (x) { return x.conn; }); }, function () {}).then(function () { return V.api('/api/pair/approve', { body: { code: c, as: as } }); }).then(function (r) {
        // (3.2.0: on a phone, on to its remote, which opens as the TV does. One was left on the settings page.)
        if (as === 'me' && had && V.device.touch && !V.tvMode) { V.remote.fresh = { at: Date.now(), had: had, name: r.device }; V.router.go('#/remote', true); return; }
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
  V.router.go('#/home', true);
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
  remotePad(view, conn, r.q && r.q.get ? r.q.get('d') : '');
});

function remoteList(view) {
  view.innerHTML = V.pageHead(V.t('Remote')) + '<p class="dim">' + V.t('Pick a screen to control.') + '</p><div class="remote-devs"><div class="spinner"></div></div>' +
    '<div class="btn-row"><button class="btn" data-pair>' + V.icon('tv') + ' ' + V.t('Sign in a TV') + '</button></div>';
  var shown = null;
  var draw = function () {
    V.api('/api/devices').then(function (devs) {
      var others = devs.filter(function (d) { return d.conn !== S.conn; });
      var box = V.$('.remote-devs', view), fr = V.remote.fresh;
      if (!box) return;
      // (A TV signed in a moment ago: straight to its remote once it's there.)
      if (fr && Date.now() - fr.at > 90000) fr = V.remote.fresh = null;
      var now = fr && others.filter(function (d) { return d.ok !== false && fr.had.indexOf(d.conn) < 0; })[0];
      if (now) { V.remote.fresh = null; V.router.go('#/remote/' + encodeURIComponent(now.conn), true); return; }
      var html = fr ? '<div class="empty"><div class="spinner"></div><h2>' + V.t('{device} is signed in', { device: V.esc(fr.name || V.t('the TV')) }) + '</h2><p>' + V.t('Its remote opens here in a moment.') + '</p></div>' : others.length ? others.map(function (d) {
        // Someone else's screen: asked first (what's on it isn't shown until they allow it).
        if (d.ok === false) return '<button class="remote-dev rm-ask" data-ask="' + V.esc(d.conn) + '"' + (d.asked ? ' disabled' : '') + '>' + V.icon(d.tv ? 'tv' : 'devices') + '<span><b>' + V.esc(d.name) + '</b>' + (d.profile ? ' <span class="chip sm">' + V.esc(d.profile) + '</span>' : '') + '<small class="dim">' + (d.asked ? V.t('Asked — waiting for an answer on that screen') : V.t('Ask to use it as a remote')) + '</small></span>' + V.icon('lock') + '</button>';
        return '<a class="remote-dev" href="#/remote/' + encodeURIComponent(d.conn) + '">' + V.icon(d.tv ? 'tv' : 'devices') + '<span><b>' + V.esc(d.name) + '</b>' + (d.profile ? ' <span class="chip sm">' + V.esc(d.profile) + '</span>' : '') + '<small class="dim">' + (d.playing ? V.t('Playing {esc}', { esc: V.esc(d.playing.n || '') }) : V.t('Nothing playing')) + '</small></span>' + V.icon('next') + '</a>';
      }).join('') : V.empty(V.t('No other screens open'), '', '<ol class="rm-steps"><li>' + V.t('Open the app on your TV or computer.') + '</li><li>' + V.t('Pick <b>{name}</b> there — it shows up here in a few seconds.', { name: V.esc(S.profile.name) }) + '</li></ol><p class="dim small">' + V.t('TV not signed in yet? Choose “Sign in with your phone” on it, then <b>Sign in a TV</b> below.') + '</p>');
      if (html !== shown) { shown = html; box.innerHTML = html; } // (not redrawn every 5 seconds when nothing changed)
      // (3.0.10: the wheel turned for ever, and the reason came up as a note again every five seconds.)
    }).catch(function (e) { var box = V.$('.remote-devs', view); if (box && shown === null) box.innerHTML = V.failed(e); });
  };
  draw();
  var t = setInterval(draw, V.remote.fresh ? 2000 : 5000);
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
function remotePad(view, conn, dev) {
  view.innerHTML = '<div class="spinner"></div>';
  V.api('/api/devices').then(function (devs) {
    // (Left before the answer came: this page's container is gone. Opening the remote now would keep asking that
    // screen for its state every 10 s, and put its clean-up in place of the next page's.)
    if (!view.isConnected) return;
    var d = devs.filter(function (x) { return x.conn === conn; })[0];
    // (Its code was read, or the page kept, before it connected again: the same screen by its own name.)
    var same = !d && dev && devs.filter(function (x) { return x.ok !== false && x.deviceId === dev && x.conn !== S.conn; })[0];
    if (same) { V.router.go('#/remote/' + encodeURIComponent(same.conn) + '?d=' + encodeURIComponent(dev), true); return; }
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

/**
 * The remote itself (3.2.0): the whole screen of a phone, worked with one thumb. Three pages, chosen along the bottom:
 *  - Playing: the title, where it is (the time runs on between two words from the TV), seek, back/pause/forward, and one
 *    line of round buttons — subtitles, sound, episodes, sleep, stop; the volume. What the TV asks ("Are you still
 *    watching?", Skip intro) is answered here too.
 *  - Arrows: OK and the arrows (held down they repeat), Back, Home and the options in the corners, and a box to type in:
 *    what's typed here is typed on the TV, as it's typed.
 *  - Find: this phone's own list — what's half watched, channels, or a search — played on the TV with one press.
 * It opens on Playing while something plays there, else on the arrows, and goes to Playing when something starts.
 */
function remotePadOpen(view, conn) {
  var st = null, got = 0, name = '', isTv = true, seek = null, artOf = '', pane = '', touched = 0, lost = false;
  // (The screen's connection is gone — it reloaded, or closed: first see whether it's back on a new one, and wait for it
  // otherwise. Nothing once this page has been left.)
  var gone = false;
  var tell = function (c, extra) { return V.api('/api/devices/' + encodeURIComponent(conn) + '/command', { body: Object.assign({ cmd: c }, extra || {}) }); };
  var cmd = function (c, extra) {
    return tell(c, extra).catch(function (e) {
      if (gone) return;
      if (e.status !== 404) return c === 'watch' ? null : V.fail(e);
      follow(function () { setLost(true); });
    });
  };
  var buzz = function (ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) {} };
  var btn = function (cls, attrs, icon, label) { return '<button type="button" class="' + cls + '" ' + attrs + ' aria-label="' + label + '" title="' + label + '">' + icon + '</button>'; };
  // (A round button with its name under it, like the ones on a title's page.)
  var pill = function (attrs, icon, label) { return '<button type="button" class="rmt-pill" ' + attrs + '><span class="rmt-ic">' + icon + '</span><span class="rmt-l">' + label + '</span></button>'; };
  var back = V.skipLen('back'), fwd = V.skipLen('fwd');
  view.innerHTML = '<div class="rmt" data-pane="">' +
    '<header class="rmt-h">' + btn('icon-btn', 'data-back', V.icon('back'), V.t('Back')) +
      '<button type="button" class="rmt-dev" data-devs aria-haspopup="menu">' + V.icon('tv') + '<span><b class="rm-dev truncate">' + V.t('Remote') + '</b><small class="rmt-st truncate" role="status">' + V.t('Connecting…') + '</small></span>' + V.icon('next', 'rmt-ch') + '</button>' +
      btn('icon-btn', 'data-here aria-pressed="false"', V.icon('cast'), V.t('Pick things to play here')) + '</header>' +
    '<div class="rmt-b">' +
    // ---- what's playing
    '<section class="rmt-p" data-p="now" hidden>' +
      '<div class="rmt-what"><div class="rm-art"></div><div class="rm-info"><div class="rm-t"></div><div class="rm-s dim"></div></div></div>' +
      '<div class="rm-msg" hidden><p></p><div class="rm-acts"></div></div>' +
      '<div class="rm-seek" hidden><input type="range" min="0" max="100" value="0" data-seek aria-label="' + V.t('Position') + '"><div class="rm-times num"><span class="rm-t1"></span><span class="rm-t3 dim"></span><span class="rm-t2"></span></div></div>' +
      '<div class="rm-main">' + btn('rm-b', 'data-c="skip" data-d="-' + back + '"', V.skipIcon('back'), V.t('Back {skipLen} seconds', { skipLen: back })) + btn('rm-b', 'data-c="zap" data-dir="-1" data-live hidden', V.icon('next', 'rm-up'), V.t('Channel up')) + btn('rm-b big', 'data-c="toggle"', V.icon('play'), V.t('Play or pause')) + btn('rm-b', 'data-c="zap" data-dir="1" data-live hidden', V.icon('next', 'rm-down'), V.t('Channel down')) + btn('rm-b', 'data-c="skip" data-d="' + fwd + '"', V.skipIcon('fwd'), V.t('Forward {skipLen} seconds', { skipLen: fwd })) + '</div>' +
      '<div class="rmt-second"><button type="button" class="btn" data-c="prev" hidden>' + V.icon('skipprev') + ' ' + V.t('Previous') + '</button><button type="button" class="btn primary" data-c="skipnow" hidden></button><button type="button" class="btn" data-c="next" hidden>' + V.tc('episode', 'Next') + ' ' + V.icon('skipnext') + '</button></div>' +
      '<div class="rmt-pills">' + pill('data-c="subs"', V.icon('cc'), V.t('Subtitles')) + pill('data-c="audio" hidden', V.icon('headphones'), V.t('Audio')) +
        pill('data-c="restart" data-live hidden', V.icon('restart'), V.t('Start over')) + pill('data-c="live" data-live hidden', V.icon('tv'), V.t('Go live')) + pill('data-num data-live hidden', V.icon('keyboard'), V.t('Number')) +
        pill('data-say hidden', V.icon('chat'), V.t('Chat')) + pill('data-sleep', V.icon('moon'), V.t('Sleep timer')) + pill('data-c="stop"', V.icon('x'), V.t('Stop')) + '</div>' +
      '<div class="rm-vol">' + btn('icon-btn', 'data-c="mute"', V.icon('vol'), V.t('Mute')) + btn('icon-btn', 'data-vb="-1"', '<b>−</b>', V.t('Quieter')) + '<input type="range" min="0" max="100" value="100" data-vol aria-label="' + V.t('Volume') + '">' + btn('icon-btn', 'data-vb="1"', V.icon('plus'), V.t('Louder')) + '</div>' +
      '<div class="rmt-idle" hidden></div>' +
    '</section>' +
    // ---- working the TV's own screen: arrows, OK, Back, the main pages, and typing
    '<section class="rmt-p" data-p="keys" hidden>' +
      '<form class="rmt-type"><span class="rmt-ti">' + V.icon('keyboard') + '</span><input class="input" data-tvq autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search" aria-label="' + V.t('Type on the TV') + '" placeholder="' + V.t('Type here to search on the TV') + '">' + btn('icon-btn', 'data-tvclear hidden', V.icon('x'), V.t('Clear')) + '</form>' +
      '<div class="rm-dpad">' +
        btn('rm-k co', 'data-key="GoBack"', V.icon('back') + '<small>' + V.t('Back') + '</small>', V.t('Back')) + btn('rm-k up', 'data-key="ArrowUp"', V.icon('next'), V.tc('key', 'Up')) + btn('rm-k co', 'data-tvnav="home"', V.icon('home') + '<small>' + V.t('Home') + '</small>', V.t('Home')) +
        btn('rm-k left', 'data-key="ArrowLeft"', V.icon('back'), V.t('Left')) + btn('rm-k ok', 'data-key="Enter"', 'OK', 'OK') + btn('rm-k right', 'data-key="ArrowRight"', V.icon('next'), V.t('Right')) +
        btn('rm-k co', 'data-key="ContextMenu"', V.icon('dots') + '<small>' + V.t('Options') + '</small>', V.t('Options')) + btn('rm-k down', 'data-key="ArrowDown"', V.icon('next'), V.tc('key', 'Down')) + btn('rm-k co', 'data-c="toggle"', V.icon('play') + '<small>' + V.t('Pause') + '</small>', V.t('Play or pause')) + '</div>' +
      '<div class="rmt-go" role="group" aria-label="' + V.t('Pages on the TV') + '">' + [['live', 'tv', V.t('Live TV')], ['guide', 'clock', V.t('Guide')], ['movies', 'film', V.t('Movies')], ['series', 'stack', V.t('Series')], ['mine', 'bookmark', V.t('My List')]].map(function (x) { return pill('data-tvnav="' + x[0] + '"', V.icon(x[1]), x[2]); }).join('') + '</div>' +
    '</section>' +
    // ---- picking something on the phone
    '<section class="rmt-p" data-p="find" hidden>' +
      '<div class="rmt-type"><span class="rmt-ti">' + V.icon('search') + '</span><input class="input" type="search" data-chq autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="' + V.t('Find something to play on the TV') + '" placeholder="' + V.t('Movies, series, channels…') + '"></div>' +
      '<div class="chips rm-grps" role="group" aria-label="' + V.t('What to show') + '"></div><div class="rm-chl"></div>' +
      '<button type="button" class="btn block" data-target></button>' +
    '</section></div>' +
    '<nav class="rmt-tabs" role="tablist">' + [['now', 'play', V.t('Playing')], ['keys', 'grid', V.t('Arrows')], ['find', 'search', V.t('Find')]].map(function (x) { return '<button type="button" role="tab" data-tab="' + x[0] + '" aria-selected="false">' + V.icon(x[1]) + '<span>' + x[2] + '</span></button>'; }).join('') + '</nav></div>';
  document.body.classList.add('rm-on'); // (a phone: the app's bar gives way, social.css)
  var $ = function (q) { return V.$(q, view); };
  var box = $('.rmt'), tvq = $('[data-tvq]');

  // ------------------------------------------------------------ which page
  var show = function (p, byHand) {
    if (p === pane) return;
    pane = p;
    box.setAttribute('data-pane', p);
    V.$$('.rmt-p', view).forEach(function (s) { s.hidden = s.getAttribute('data-p') !== p; });
    V.$$('[data-tab]', view).forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === p)); });
    if (byHand && p !== 'now') V.ls.set('rm.idle', p); // (where it opens while nothing plays there)
    if (p === 'find') found($('[data-chq]').value.trim());
  };
  var idlePane = function () { var p = V.ls.get('rm.idle', 'keys'); return p === 'find' ? 'find' : 'keys'; };

  // ------------------------------------------------------------ what the TV says
  var status = function (t, bad) { var s = $('.rmt-st'); if (s.textContent !== t) s.textContent = t; box.classList.toggle('off', !!bad); };
  var setLost = function (on) {
    if (gone || lost === on) return;
    lost = on;
    if (on) status(V.t('Not open any more. Waiting for it…'), true); else draw();
  };
  /** Where it is now: what the TV said last, and the time since. */
  var posNow = function () { var p = st.pos || 0; if (!st.paused && st.started) p += (Date.now() - got) / 1000 * (st.rate || 1); return st.dur ? Math.min(p, st.dur) : p; };
  var times = function () {
    if (!st || st.idle || !st.vod || !st.dur) return;
    var p = seek !== null ? seek : posNow(), left = Math.max(0, st.dur - p), sk = $('[data-seek]');
    if (seek === null) { if (+sk.max !== st.dur) sk.max = st.dur; sk.value = p; }
    sk.style.setProperty('--at', (st.dur ? Math.min(100, p / st.dur * 100) : 0) + '%');
    $('.rm-t1').textContent = V.fmtDur(p);
    $('.rm-t2').textContent = '−' + V.fmtDur(left);
    $('.rm-t3').textContent = st.paused ? V.t('Paused') : V.t('Ends at {t}', { t: V.fmtClock(Date.now() + left / (st.rate || 1) * 1000) });
  };
  var setPill = function (q, icon, label, show) { var b = $(q); b.hidden = !show; if (!show) return; var i = V.$('.rmt-ic', b), l = V.$('.rmt-l', b); if (icon && i._i !== icon) { i._i = icon; i.innerHTML = V.icon(icon); } if (l.textContent !== label) l.textContent = label; };
  var draw = function () {
    if (!st || gone) return;
    var idle = !!st.idle, on = !idle;
    var asks = st.field && !st.field.q && st.field.l;
    status(asks ? V.t('Type on the TV: {what}', { what: st.field.l }) : idle ? V.t('Nothing playing') : st.paused ? V.t('Paused') : V.t('Playing'), false);
    V.$$('.rmt-what, .rm-seek, .rm-main, .rmt-second, .rmt-pills, .rm-vol', view).forEach(function (x) { x.hidden = idle; });
    V.$$('[data-c=toggle]', view).forEach(function (b) {
      var i = idle || st.paused ? 'play' : 'pause';
      if (b._i === i) return;
      b._i = i;
      b.innerHTML = V.icon(i) + (b.classList.contains('co') ? '<small>' + (i === 'play' ? V.t('Play') : V.t('Pause')) + '</small>' : '');
    });
    $('.rm-dpad [data-c=toggle]').disabled = idle;
    var m = $('.rm-msg'), acts = (on && st.acts) || [];
    var said = on && st.msg ? st.msg + '|' + acts.join('|') : '';
    if (m._said !== said) {
      m._said = said; m.hidden = !said;
      V.$('p', m).textContent = said ? st.msg : '';
      V.$('.rm-acts', m).innerHTML = said ? acts.map(function (a, i) { return '<button type="button" class="btn sm' + (i ? '' : ' primary') + '" data-act="' + i + '">' + V.esc(a) + '</button>'; }).join('') : '';
    }
    // The TV has a box to type in: said here, with what it's called.
    var f = st.field, ph = f && !f.q ? V.t('Type on the TV: {what}', { what: f.l || '…' }) : V.t('Type here to search on the TV');
    if (tvq.placeholder !== ph) { tvq.placeholder = ph; tvq.type = f && f.pw ? 'password' : 'text'; if (document.activeElement !== tvq) { tvq.value = f && f.v || ''; } drawClear(); }
    box.classList.toggle('typing', !!(f && !f.q));
    if (idle) { drawIdle(); artOf = ''; return; }
    $('.rmt-idle').hidden = true;
    // (Only when the picture changes: put in again with every update from the screen — once a second — it flashed.)
    var artNow = (st.i || '') + '|' + (st.n || '');
    if (artNow !== artOf) { artOf = artNow; $('.rm-art').innerHTML = V.art(st.i, st.n, 'art'); $('.rm-art').classList.toggle('ch', !st.vod); $('.rm-t').textContent = st.n + (st.no ? ' · ' + st.no : ''); }
    var sub = !st.started ? V.t('Starting…') : st.sub && st.sub !== st.n ? st.sub : '';
    if ($('.rm-s').textContent !== sub) $('.rm-s').textContent = sub;
    $('.rm-seek').hidden = !(st.vod && st.dur);
    times();
    V.$$('[data-live]', view).forEach(function (x) { x.hidden = !!st.vod; });
    V.$$('.rm-main [data-c=skip]', view).forEach(function (x) { x.hidden = !st.vod; });
    $('[data-c=next]').hidden = !st.next;
    $('[data-c=prev]').hidden = !st.prev;
    var sn = $('[data-c=skipnow]'); sn.hidden = !st.skip; if (st.skip && sn.textContent !== st.skip) sn.textContent = st.skip;
    // (On: which ones. The first of them is Off.)
    var sOn = !!st.subs && st.subs.on > 0;
    setPill('[data-c=subs]', '', sOn && st.subs.items.length > 2 ? st.subs.items[st.subs.on] || st.subs.value : V.t('Subtitles'), !!st.subs);
    $('[data-c=subs]').classList.toggle('on', sOn);
    setPill('[data-c=audio]', '', st.audio && st.audio.value ? st.audio.value : V.t('Audio'), !!(st.audio && st.audio.items.length > 1));
    setPill('[data-sleep]', '', st.sleep ? V.t('{m} min', { m: st.sleep }) : V.t('Sleep timer'), true);
    $('[data-sleep]').classList.toggle('on', !!st.sleep);
    $('[data-say]').hidden = !st.party;
    var vol = $('[data-vol]');
    if (document.activeElement !== vol || Date.now() - touched > 1500) vol.value = Math.round((st.muted ? 0 : st.vol) * 100);
    var mu = $('[data-c=mute]'), mi = st.muted || !st.vol ? 'mute' : 'vol';
    if (mu._i !== mi) { mu._i = mi; mu.innerHTML = V.icon(mi); }
  };
  /** Nothing playing there: what was being watched, to go on with on the TV. */
  var drawIdle = function () {
    var el = $('.rmt-idle'), cw = V.continueWatching().slice(0, 3), sig = cw.map(function (x) { return x.it.k; }).join('|') + '|' + name;
    el.hidden = false;
    if (el._sig === sig) return;
    el._sig = sig;
    el.innerHTML = '<div class="rmt-none">' + V.icon('tv') + '<h2>' + V.t('Nothing playing') + '</h2></div>' + (cw.length ? '<h3 class="small dim">' + V.t('Carry on, on {name}', { name: V.esc(name || V.t('the TV')) }) + '</h3><div class="rm-chl">' + cw.map(function (x) { return rowOf(x.it); }).join('') + '</div>' : '') +
      '<button type="button" class="btn block" data-tab="find">' + V.icon('search') + ' ' + V.t('Find something') + '</button>';
  };
  var rowOf = function (it) {
    var live = it.t === 'live' || it.t === 'radio', show = it.t === 'episode' ? V.showOf(it) : null, p = V.progressOf(it.k), nn = live ? V.epg.nowNext(it) : {};
    var sub = live ? (nn.now ? nn.now.t : it.ev || it.g || '') : it.t === 'episode' ? V.epLabel(it) + (it.et ? ' · ' + it.et : '') : [it.y, it.t === 'show' ? V.t('Series') : V.t('Movie')].filter(Boolean).join(' · ');
    if (!live && V.midway(p) && p.d) sub += ' · ' + V.fmtLeft(p.d - p.p);
    return '<button type="button" class="rmt-row' + (live ? ' ch' : '') + '" data-k="' + V.esc(it.k) + '"' + (it.sk ? ' data-sk="' + V.esc(it.sk) + '"' : '') + '>' + V.art(it.i || (show && show.i) || '', show ? show.n : it.n, 'art') + '<span class="rmt-rt"><b class="truncate">' + (live && it.no ? '<span class="num dim">' + it.no + '</span> ' : '') + V.esc(show ? show.n : it.n) + '</b><small class="truncate dim">' + V.esc(sub) + '</small></span>' + V.icon('play') + '</button>';
  };
  var first = true;
  var off = V.on('devstate', function (d) {
    if (d.from !== conn || gone) return;
    var was = st;
    st = d.state || { idle: true }; got = Date.now();
    lost = false;
    draw();
    if (first) { first = false; if (!st.idle && !touched) show('now'); return; }
    // (Something has started there — OK pressed on Play, a row of Find: on to its buttons, unless a thumb is still at it,
    // or something's being typed. Stopped: back to the arrows.)
    if (was && was.idle && !st.idle && document.activeElement !== tvq && !(st.field && !st.field.q)) { tvq.value = sentText = ''; drawClear(); } // (what was searched for has been found)
    if (was && was.idle && !st.idle && pane !== 'now' && document.activeElement !== tvq) { var w = Math.max(0, 900 - (Date.now() - touched)); setTimeout(function () { if (!gone && st && !st.idle && pane !== 'now' && Date.now() - touched >= 850) show('now'); }, w); }
    else if (was && !was.idle && st.idle && pane === 'now') show(idlePane());
  });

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
  // (Each second: the time runs on; and a TV that has said nothing for a while is said to.)
  var looks = 0;
  var tick = setInterval(function () {
    if (gone || document.hidden) return;
    if (seek === null) times();
    if (lost) { looks = (looks + 1) % 4; if (!looks) follow(); return; }
    if (got && Date.now() - got > 9000) status(V.t('Not answering — trying again…'), true);
  }, 1000);
  // (The phone taken up again: how it is now, straight away. Its live connection back: the TV is told where to answer.)
  var look = function () { if (!document.hidden && !gone) hello(); };
  document.addEventListener('visibilitychange', look);
  var offs = [off, V.on('rt:connected', look), V.on('caught-up', function () { if (!gone && st && st.idle) { $('.rmt-idle')._sig = ''; drawIdle(); } })];
  V.api('/api/devices').then(function (devs) { if (gone) return; var d = devs.filter(function (x) { return x.conn === conn; })[0]; if (d) { name = d.name; isTv = !!d.tv; devId = d.deviceId || ''; var tg = V.remote.target; if (tg && tg.dev && tg.dev === devId && tg.conn !== conn) V.setRemoteTarget({ conn: conn, name: tg.name, dev: devId }); $('.rm-dev').textContent = d.name + (d.profile ? ' · ' + d.profile : ''); drawTarget(); if (st && st.idle) draw(); } else V.router.go('#/remote', true); }).catch(function () {}); // (offline a moment: the page tries again)
  V.pageCleanup = function () { clearInterval(t); clearInterval(tick); clearTimeout(numT); clearTimeout(typeT); stopRepeat(); document.removeEventListener('visibilitychange', look); offs.forEach(function (f) { f(); }); document.body.classList.remove('rm-on'); tell('unwatch').catch(function () {}); gone = true; };
  var drawTarget = function () {
    var on = V.remote.target && V.remote.target.conn === conn, b = $('[data-target]'), h = $('[data-here]');
    b.classList.toggle('primary', !!on); b.setAttribute('aria-pressed', String(!!on));
    b.innerHTML = V.icon('cast') + ' ' + (on ? V.t('What you play in the app plays there: on') : V.t('Browse the app, play it there'));
    h.classList.toggle('on', !!on); h.setAttribute('aria-pressed', String(!!on));
  };
  drawTarget();

  // ------------------------------------------------------------ presses
  // An arrow held down goes on, as on the TV's own remote.
  var repT = 0, repN = 0;
  var stopRepeat = function () { clearTimeout(repT); repT = 0; };
  var press = function (k) { touched = Date.now(); buzz(8); cmd('key', { key: k }); };
  var pad = $('.rm-dpad');
  var held = false; // (the click that ends a press already counted)
  pad.addEventListener('pointerdown', function (e) {
    var b = e.target.closest('[data-key]');
    if (!b || e.button) return;
    held = true;
    var k = b.getAttribute('data-key');
    press(k);
    stopRepeat(); repN = 0;
    if (k.indexOf('Arrow') === 0) repT = setTimeout(function rep() { press(k); repN++; repT = setTimeout(rep, repN > 6 ? 110 : 190); }, 450);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { pad.addEventListener(n, function () { stopRepeat(); if (n === 'pointercancel') held = false; }); });
  pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  var optimistic = function (c, d) {
    if (!st || st.idle) return;
    var p = posNow();
    if (c === 'toggle') { st.pos = p; st.paused = !st.paused; } else if (c === 'skip' && st.vod) st.pos = V.clamp(p + d, 0, st.dur || 1e9); else if (c === 'mute') st.muted = !st.muted; else return;
    got = Date.now(); draw();
  };
  view.addEventListener('click', function (e) {
    var b = e.target.closest('[data-key]');
    if (b) { if (held) { held = false; return; } press(b.getAttribute('data-key')); return; } // (no pointer events — or a screen reader, a keyboard: the click is the press)
    if (e.target.closest('[data-back]')) { V.router.back('#/home'); return; }
    if ((b = e.target.closest('[data-tab]'))) { show(b.getAttribute('data-tab'), true); return; }
    if ((b = e.target.closest('[data-act]'))) { buzz(); cmd('act', { i: +b.getAttribute('data-act') }); $('.rm-msg').hidden = true; return; }
    b = e.target.closest('[data-c]');
    if (b) {
      var c = b.dataset.c, extra = {};
      touched = Date.now();
      if (b.dataset.d) extra.d = +b.dataset.d;
      if (b.dataset.dir) extra.dir = +b.dataset.dir;
      if ((c === 'subs' || c === 'audio') && st && st[c] && st[c].items.length > 2) {
        return V.menu(b, [{ header: c === 'subs' ? V.t('Subtitles') : V.t('Audio') }].concat(st[c].items.map(function (label, i) { return { label: label, checked: i === st[c].on, fn: function () { cmd(c, { i: i }); } }; })));
      }
      buzz(15);
      if (c === 'stop') return stopIt();
      optimistic(c, extra.d);
      cmd(c, extra);
      return;
    }
    if ((b = e.target.closest('[data-vb]'))) {
      if (!st || st.idle) return;
      var v = V.clamp((st.muted ? 0 : st.vol) + +b.getAttribute('data-vb') * 0.1, 0, 1);
      st.vol = Math.round(v * 100) / 100; st.muted = false; got = got || Date.now(); draw(); buzz(8); cmd('volume', { v: st.vol });
      return;
    }
    var nb = e.target.closest('[data-tvnav]');
    if (nb) { touched = Date.now(); buzz(); cmd('nav', { to: nb.dataset.tvnav }); show('keys'); return; }
    if (e.target.closest('[data-tvclear]')) { tvq.value = ''; drawClear(); typed(); tvq.focus(); return; }
    if (e.target.closest('[data-num]')) return numberPad();
    if (e.target.closest('[data-say]')) return sayIt();
    if (e.target.closest('[data-sleep]')) return V.menu(e.target.closest('[data-sleep]'), [{ header: V.t('Sleep timer') }].concat([0, 15, 30, 45, 60, 90].map(function (m) { return { label: m ? V.t('{m} minutes', { m: m }) : V.t('Off'), checked: m === 0 ? !(st && st.sleep) : false, fn: function () { cmd('sleep', { min: m }); } }; })));
    if (e.target.closest('[data-target], [data-here]')) {
      if (V.remote.target && V.remote.target.conn === conn) { V.setRemoteTarget(null); V.toast(V.t('Playing on this device again')); drawTarget(); return; }
      V.setRemoteTarget({ conn: conn, name: name || V.t('the TV'), dev: devId });
      V.toast(V.t('Now anything you press Play on here plays on {x}.', { x: (name || V.t('the TV')) }), { ms: 6000 });
      drawTarget();
      if (e.target.closest('[data-target]')) V.router.go('#/home');
      return;
    }
    if (e.target.closest('[data-devs]')) return pickScreen(e.target.closest('[data-devs]'));
    var rg = e.target.closest('[data-rmgrp]');
    if (rg) { V.ls.set('rm.grp', rg.dataset.rmgrp); found(''); return; }
    if ((b = e.target.closest('[data-ch]'))) { cmd('channel', { n: +b.getAttribute('data-ch') }); buzz(); return; }
    var ch = e.target.closest('[data-k]');
    if (ch) {
      buzz(15);
      var it = V.entry(ch.dataset.k), pr = it && V.progressOf(it.k);
      ch.classList.add('sent');
      cmd('play', { k: ch.dataset.k, sk: ch.dataset.sk || undefined, pos: it && it.t !== 'show' && it.t !== 'live' && it.t !== 'radio' && V.midway(pr) ? Math.max(0, pr.p - 5) : undefined });
      touched = 0;
      if (st && !st.idle) show('now'); // (something plays there already: its page shows the new one as soon as the TV says so)
    }
  });
  /** Stop: at once, and one press starts it again where it was. */
  var stopIt = function () {
    var was = st && !st.idle ? { k: st.k, sk: st.sk, n: st.n, pos: st.vod ? Math.max(0, posNow()) : undefined } : null;
    cmd('stop');
    if (was && was.k) V.toast(V.t('Stopped on {x}', { x: name || V.t('the TV') }), { action: { label: V.t('Undo'), fn: function () { tell('play', { k: was.k, sk: was.sk, pos: was.pos }).catch(V.fail); } } });
  };
  /** The other screens, and signing one in. */
  var pickScreen = function (b) {
    V.api('/api/devices').then(function (devs) {
      if (gone) return;
      var others = devs.filter(function (d) { return d.conn !== S.conn && d.ok !== false; });
      V.menu(b, [{ header: V.t('Your screens') }].concat(others.map(function (d) { return { label: d.name + (d.profile ? ' · ' + d.profile : ''), icon: d.tv ? 'tv' : 'devices', checked: d.conn === conn, hint: d.playing && d.conn !== conn ? d.playing.n || '' : '', fn: function () { if (d.conn !== conn) V.router.go('#/remote/' + encodeURIComponent(d.conn), true); } }; }), [{ sep: true }, { label: V.t('All screens'), icon: 'devices', fn: function () { V.router.go('#/remote'); } }, { label: V.t('Sign in a TV'), icon: 'tv', fn: function () { V.pairDialog(); } }]), { align: 'left' });
    }).catch(V.fail);
  };
  /** In a watch party on that screen: a word or a face for the others, from the phone in one's hand. */
  var sayIt = function () {
    V.dialog({
      title: st && st.party && st.party.length ? V.t('To {names}', { names: st.party.join(', ') }) : V.t('Watch party'), cls: 'rm-say',
      body: '<div class="party-react">' + (V.REACTIONS || []).map(function (e) { return '<button type="button" class="react-btn" data-e="' + e + '" aria-label="' + V.t('React {e}', { e: e }) + '">' + e + '</button>'; }).join('') + '</div><form class="party-form"><input class="input" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="' + V.t('Say something') + '" aria-label="' + V.t('Chat message') + '"><button class="icon-btn primary" aria-label="' + V.t('Send') + '">' + V.icon('send') + '</button></form>',
      onOpen: function (d, finish) {
        d.addEventListener('click', function (e) { var b = e.target.closest('[data-e]'); if (b) { buzz(); cmd('say', { emoji: b.getAttribute('data-e') }); } });
        V.$('form', d).onsubmit = function (e) { e.preventDefault(); var i = V.$('input', d), t = i.value.trim(); if (t) cmd('say', { text: t }); finish(); };
      },
    });
  };
  /** A channel's number: typed on big keys, gone to after a moment, or with Go. */
  var numT = 0;
  var numberPad = function () {
    var val = '';
    V.dialog({
      title: V.t('Channel number'), cls: 'rm-numdlg',
      body: '<div class="rm-numval num" aria-live="polite">–</div><div class="rm-numpad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 'x', 0, 'go'].map(function (n) { return '<button type="button" class="rm-k' + (n === 'go' ? ' ok' : '') + '" data-n="' + n + '" aria-label="' + (n === 'x' ? V.t('Clear') : n === 'go' ? V.t('Go') : n) + '">' + (n === 'go' ? V.t('Go') : n === 'x' ? V.icon('backspace') : n) + '</button>'; }).join('') + '</div>',
      onOpen: function (d, finish) {
        var go = function () { clearTimeout(numT); if (val) cmd('channel', { n: +val }); finish(); };
        d.addEventListener('click', function (e) {
          var x = e.target.closest('[data-n]');
          if (!x) return;
          var n = x.getAttribute('data-n');
          buzz(8); clearTimeout(numT);
          if (n === 'go') return go();
          val = n === 'x' ? val.slice(0, -1) : (val + n).slice(0, 6); // (up to 6 digits, as on the player: with several providers "12345" went to channel 2345)
          V.$('.rm-numval', d).textContent = val || '–';
          if (val) numT = setTimeout(go, 2500);
        });
      },
      onClose: function () { clearTimeout(numT); },
    });
  };

  // ------------------------------------------------------------ typing on the TV
  var typeT = 0, sentText = '';
  var drawClear = function () { $('[data-tvclear]').hidden = !tvq.value; };
  var typed = function (enter) {
    clearTimeout(typeT);
    var v = tvq.value;
    if (v === sentText && !enter) return;
    sentText = v; touched = Date.now();
    cmd('text', { text: v, enter: !!enter });
  };
  tvq.addEventListener('input', function () { drawClear(); clearTimeout(typeT); typeT = setTimeout(typed, 300); });
  $('form.rmt-type').addEventListener('submit', function (e) { e.preventDefault(); typed(true); tvq.blur(); });

  // ------------------------------------------------------------ this phone's own list
  var found = function (q) {
    var grp = V.ls.get('rm.grp', ''), cw = V.continueWatching().map(function (x) { return x.it; }), chans = S.live.length || S.radio.length, html = '';
    if (grp === '' && !cw.length) grp = 'recent';
    // Your groups as chips: what you're watching, recent & favourites, then your own lists.
    var chips = $('.rm-grps');
    chips.hidden = !!q;
    if (!q) chips.innerHTML = [cw.length ? { v: '', l: V.t('Continue watching') } : null, chans ? { v: 'recent', l: V.t('Recent & favourites') } : null, chans ? { v: '__fav', l: V.t('Favourites') } : null, S.data.list.length ? { v: 'list', l: V.t('My List') } : null].filter(Boolean).concat(chans && V.myLists ? V.myLists().map(function (l) { return { v: '__my:' + l.id, l: l.name }; }) : []).map(function (x) { return '<button type="button" class="chip sm' + (x.v === grp ? ' on' : '') + '" data-rmgrp="' + V.esc(x.v) + '" aria-pressed="' + (x.v === grp) + '">' + V.esc(x.l) + '</button>'; }).join('');
    var items;
    if (q) {
      if (/^\d{1,6}$/.test(q)) html = '<button type="button" class="rmt-row" data-ch="' + q + '"><span class="art rmt-no num">' + q + '</span><span class="rmt-rt"><b>' + V.t('Channel {n}', { n: q }) + '</b></span>' + V.icon('next') + '</button>';
      items = V.search.find(q, { limit: 40 }).filter(function (x) { return x.t !== 'episode'; });
    } else if (grp === '') items = cw.slice(0, 20);
    else if (grp === 'list') items = S.data.list.map(V.entry).filter(Boolean).slice(0, 60);
    else if (grp !== 'recent') items = V.channelsFor(grp, 'live').slice(0, 200);
    else items = V.recentChannels().concat(V.favChannels ? V.favChannels('any') : S.data.favs.map(V.entry).filter(Boolean)).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 30);
    V.$('[data-p=find] .rm-chl', view).innerHTML = html + items.map(rowOf).join('') || '<p class="dim center">' + (q ? V.t('Nothing found') : V.t('Favourite and recently watched channels show up here.')) + '</p>';
  };
  var chq = $('[data-chq]');
  chq.addEventListener('input', V.debounce(function () { if (!gone) found(chq.value.trim()); }, 150));
  chq.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); chq.blur(); } });

  // ------------------------------------------------------------ dragging
  var sk = $('[data-seek]');
  var seekT = 0; // (the timer that lets the TV's position show again after a drag — cleared when a new drag starts)
  sk.addEventListener('input', function () { clearTimeout(seekT); seek = +sk.value; times(); });
  sk.addEventListener('change', function () { var to = seek === null ? +sk.value : seek; cmd('seek', { pos: to }); if (st) { st.pos = to; got = Date.now(); } clearTimeout(seekT); seekT = setTimeout(function () { seek = null; }, 1500); });
  $('[data-vol]').addEventListener('input', V.throttle(function (e) { touched = Date.now(); cmd('volume', { v: +e.target.value / 100 }); }, 150));
  show(idlePane()); // (there at once, not when the TV has answered)
}

/** "Play on the TV" mode: Play buttons on this device send to the chosen screen instead. */
V.setRemoteTarget = function (t) {
  V.remote.target = t;
  V.ls.session('remoteTarget', t);
  V.drawRemoteBar();
  clearTimeout(link.T);
  link.T = setTimeout(V.linkTarget, 400);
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
  // (3.2.0: with what's on there, and its pause: the remote itself is only needed for the rest.)
  var s = link.st && !link.st.idle && link.of === t.conn ? link.st : null;
  bar.innerHTML = (s ? '<button class="icon-btn rb-pp" data-pp aria-label="' + V.t('Play or pause') + '">' + V.icon(s.paused ? 'play' : 'pause') + '</button>' : V.icon('cast')) + '<a class="rb-t" href="#/remote/' + encodeURIComponent(t.conn) + '">' + (s ? '<b class="truncate">' + V.esc(s.n) + '</b><small class="truncate">' + V.esc(t.name) + '</small>' : '<span class="truncate">' + V.t('Playing on <b>{name}</b>', { name: V.esc(t.name) }) + '</span>') + '</a><a class="btn sm" href="#/remote/' + encodeURIComponent(t.conn) + '">' + V.icon('remote') + ' ' + V.t('Remote') + '</a><button class="icon-btn" data-off aria-label="' + V.t('Play here instead') + '">' + V.icon('x') + '</button>';
  V.$('[data-off]', bar).onclick = function () { V.setRemoteTarget(null); V.toast(V.t('Playing on this device again')); };
  var pp = V.$('[data-pp]', bar);
  if (pp) pp.onclick = function () { s.paused = !s.paused; V.drawRemoteBar(); V.api('/api/devices/' + encodeURIComponent(t.conn) + '/command', { body: { cmd: 'toggle' } }).catch(V.fail); };
};
/** What the screen being played on says of itself, while its bar shows (not on the remote's own page, which asks by itself). */
var link = { st: null, of: '', sig: '' };
V.linkTarget = function () {
  var t = V.remote.target;
  clearTimeout(link.T);
  if (!t) return;
  link.T = setTimeout(V.linkTarget, 12000);
  if (document.hidden || !S.conn || document.body.dataset.page === 'remote') return;
  V.api('/api/devices/' + encodeURIComponent(t.conn) + '/command', { body: { cmd: 'watch' } }).catch(function () {});
};
V.on('devstate', function (d) {
  var t = V.remote.target;
  if (!t || d.from !== t.conn) return;
  link.st = d.state; link.of = d.from;
  var sig = d.from + (d.state && !d.state.idle ? '|' + d.state.n + '|' + d.state.paused : '');
  if (sig !== link.sig) { link.sig = sig; V.drawRemoteBar(); }
});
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
  // (Asleep: it took this without a word, and it was said to be playing there. 3.4.0)
  (again || !V.answers ? Promise.resolve(true) : V.answers(t.conn, t.name)).then(function (is) {
    if (is) return send();
    V.toast(V.t('{name} isn’t answering. It may be asleep.', { name: t.name }), { error: true, ms: 9000, action: { label: V.t('Play here instead'), fn: function () { V.play(it, Object.assign({}, opts, { here: true })); } } });
  });
  var send = function () { return V.api('/api/devices/' + encodeURIComponent(t.conn) + '/command', { body: { cmd: 'play', k: k, sk: it.sk || undefined, pos: opts && opts.startAt } }).then(function () {
    V.toast(V.t('Playing “{n}” on {name}', { n: it.n, name: t.name }), { action: { label: V.t('Remote'), fn: function () { V.router.go('#/remote/' + encodeURIComponent(t.conn)); } } });
  }).catch(function (e) {
    if (e.status !== 404) return V.fail(e);
    // (3.0.9: after a restart of the server, or of the TV's page, every Play on the phone played on the phone instead —
    // with the TV there, on its new connection.)
    return (again ? Promise.resolve(false) : V.findTarget()).then(function (found) {
      if (found) return V.playOnTarget(it, opts, true);
      V.setRemoteTarget(null); V.toast(V.t('{name} isn’t connected any more — playing here.', { name: t.name })); V.play(it, Object.assign({}, opts, { here: true }));
    });
  }); };
  return true;
};
V.on('rt:connected', function () { V.drawRemoteBar(); V.linkTarget(); });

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
