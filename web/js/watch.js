/* Watching: the full-screen player layer, mini player, skip intro, up next, channel zapping, side panels and keys. */
'use strict';

V.watch = { it: null, list: null, mini: false };

/** Plays an item. opts: { startAt, list (for channel up/down), resume: true|false (ask), party, quiet } */
/**
 * A head start for the film or episode a page's Play button would start: the server looks inside it now, so the
 * conversion (most plays here) doesn't wait for that when Play is pressed. Not on slow devices' behalf alone — it's
 * the server that gains. Half a second after the page settles, once per title, never while something is playing.
 */
var warmed = {}, warmT = null, warmNextT = null;
/** Is a film's or episode's file missing at every provider that lists it, as far as was seen? Its page says so (title.js missingNote). */
V.missing = {};
V.seemsMissing = function (it, is) {
  if (!is && !V.missing[it.k]) return;
  if (is) V.missing[it.k] = 1; else delete V.missing[it.k];
  if (V.missingNote) V.missingNote();
};
V.warmPlay = function (it, next, view, startAt) {
  // (Without ffmpeg there's nothing to look inside ahead; what plays next can still be fetched ahead by the relay.)
  if (!it || (it.t !== 'movie' && it.t !== 'episode') || (warmed[it.k] && !V.missing[it.k]) || !S.settings || !(S.settings.ffmpeg || (next && V.relayOn && V.relayOn()))) return;
  if (V.downloads && V.downloads.instead && V.downloads.instead(it)) return; // (played from this device)
  // (Time is up: it won't be played. Asked about all the same, "That's all for today" came up over each page a child only looked at — on a TV again every half a minute. 3.4.0)
  if (V.screenTime && V.screenTime.over()) return;
  clearTimeout(next ? warmNextT : warmT);
  var tm = setTimeout(function () {
    if (!next && V.watch && V.watch.it) return;
    if (!V.entry(it.k)) return;
    warmed[it.k] = 1;
    // (tell: wait to hear whether its provider has the file at all. lib/missing.js, 3.4.0)
    var look = function (alt) {
      return V.api('/api/play/warm', { body: { k: it.k, alt: alt, next: next ? true : undefined, tell: next ? undefined : true } }).then(function (w) {
        if (w && w.ok && !next) V.seemsMissing(it, !!w.missing);
        if (w && !w.ok && (w.why === 'soon' || w.why === 'busy')) delete warmed[it.k]; // (not this time: it may be asked again)
      }, function () { delete warmed[it.k]; });
    };
    // (On a console or a TV the start itself is got ready, each time the page is opened: ahead.js. 3.4.0)
    if (!next && view && V.aheadPage) {
      var p = V.progressOf(it.k), from = startAt !== undefined ? startAt : V.midway(p) ? Math.max(0, p.p - 5) : 0;
      if (V.aheadPage(it, from, view, look)) { delete warmed[it.k]; return; }
    }
    V.api('/api/play/sources', { body: { k: it.k, early: next ? true : undefined } }).then(function (r) {
      var first = r && r.sources && r.sources[0];
      V.seemsMissing(it, !!(r && r.missing));
      if (!first || (!next && V.watch && V.watch.it)) return;
      return look(first.alt);
    }).catch(function () { delete warmed[it.k]; });
  }, 600);
  if (next) warmNextT = tm; else warmT = tm;
};

// What plays next gets the same head start in the last 90 seconds of an episode or film (when the provider's account
// has a connection to spare beside the one playing), so "Next episode" and autoplay start sooner.
setInterval(function () {
  var p = V.player, it = V.watch && V.watch.it;
  if (!p || !it || !p.vod || !p.started || !V.upNext || document.hidden) return;
  var d = p.duration;
  if (!d || !isFinite(d) || d - p.position > 90 || d - p.position < 3) return;
  var nx = V.upNext(it);
  if (nx && nx.it) nx = nx.it;
  if (nx && nx.k) V.warmPlay(nx, true);
}, 15000);

/**
 * hls.js (400 KB), ahead of the first play, only where it can play anything: a PlayStation and the older TVs have no Media
 * Source and play HLS themselves. Once the first page is there (main.js), not before the app itself as it was: a slow device
 * was fetching and reading it just when it had the most to do. → a promise while it's on its way (it always ends well), else null.
 */
V.hlsAhead = function () {
  if (window.Hls || !(window.MediaSource || window.ManagedMediaSource)) return null;
  return V._hlsP || (V._hlsP = V.loadScript('/vendor/hls.min.js').catch(function () {}).then(function () { V._hlsP = null; }));
};

V.play = function (it, opts) {
  opts = opts || {};
  // (_addr: the second half of one Play — the address of a film from the light catalogue has arrived. Counted once,
  // timed from the press, and dropped if something else was played, or the player closed, in between.)
  if (opts._addr) { if (opts._seq !== V._playSeq) return; }
  else {
    V._playSeq = (V._playSeq || 0) + 1;
    V._clickAt = Date.now(); // ("Time to start": counted from here — player.js _statStart)
    if (it && it.k) V.ls.session('playedHere', it.k);
    if (V.homePlayed) V.homePlayed(it); // (Home orders its rows by what's watched at this time of day: home.js)
  }
  if (!it) return;
  if (!opts._addr && !opts.mini && V.keepPlace) V.keepPlace(); // (a TV: where to put the remote back afterwards)
  // "Play on the TV" mode (Remote): send it there instead.
  if (V.playOnTarget && V.playOnTarget(it, opts)) return;
  // (3.4.0: it's on this device, downloaded: from here, which takes nobody's connection and no line. It was only played from
  // the Downloads page: a child pressed Play on an episode that was on the tablet, and was told the provider was busy.)
  if (!it.offlineUrl && !opts._addr && !opts.streamed && opts.alt === undefined && V.downloads && V.downloads.instead && V.downloads.instead(it) && !(V.party && V.party.current)) {
    return V.downloads.play(it.k, opts, function () { V.play(it, Object.assign({}, opts, { streamed: true })); });
  }
  // A 24/7 channel from My channels: plays whatever is on it now (see mychannels.js).
  if (V.mychPlay && /^mych:/.test(it.u || '') && !opts.mych) return V.mychPlay(it, opts);
  V.watch.mych = opts.mych || null;
  // An episode: its series' episodes are asked for straight away, alongside starting it, so "Next episode" knows where
  // to go from the start (they took a second or two — longer on a PlayStation — after the video had begun).
  if (it.t === 'episode') { var sh0 = V.showOf(it); if (sh0 && !sh0._eps) V.loadEpisodes(sh0).catch(function () {}); }
  // From the light catalogue (TVs, consoles): the stream address is fetched now.
  // (The player comes up at once with its spinner — on a PlayStation, Play used to look as if nothing had happened.)
  if (it.lz && !it.u && !opts._addr && !opts.mini) {
    V.$('#player-layer').hidden = false; document.body.classList.add('watching');
    if (V.player && V.player._msg) V.player._msg({ spin: true, title: it.n });
    var seq1 = V._playSeq;
    return V.fetchAddresses([it.k]).then(function () { V.play(it, Object.assign({}, opts, { _addr: true, _seq: seq1 })); }, function (e) { if (seq1 !== V._playSeq) return; V.closePlayer(); V.fail(e); });
  }
  if (it.lz && !it.u && !opts._addr) { var seq2 = V._playSeq; return V.fetchAddresses([it.k]).then(function () { V.play(it, Object.assign({}, opts, { _addr: true, _seq: seq2 })); }, V.fail); }
  if (it.t === 'show') return V.loadEpisodes(it).then(function (eps) { var r = V.resumePoint(it, eps); if (r.ep) V.play(r.ep, Object.assign({}, opts, { startAt: r.pos })); else V.toast(V.t('No episodes found'), { error: true }); }).catch(V.fail);
  // (Play pressed before hls.js is here, just after opening the app: what the server is asked for goes by it — V.convCaps.)
  var hls = !opts._hls && V.hlsAhead && V.hlsAhead(), seq3 = V._playSeq;
  // (The player is there at once with its spinner meanwhile, as above: on a slow line nothing at all happened for some seconds.)
  if (hls && !opts.mini) { V.$('#player-layer').hidden = false; document.body.classList.add('watching'); if (V.player && V.player._msg) V.player._msg({ spin: true, title: it.n }); }
  if (hls) return Promise.race([hls, new Promise(function (ok) { setTimeout(ok, 5000); })]).then(function () { V.play(it, Object.assign({}, opts, { _addr: true, _seq: seq3, _hls: true })); });
  // (Episodes fetched on demand live only in the server's memory; after a server restart it reads the series again
  // itself when the player asks for one — the series goes along with the player's calls: core.js, server.js itemAsync.
  // This used to be a separate check before every first episode of a series.)
  var p = V.progressOf(it.k);
  var startAt = opts.startAt;
  if (startAt === undefined) startAt = V.midway(p) && (it.t === 'movie' || it.t === 'episode') ? Math.max(0, p.p - 5) : 0;
  var layer = V.$('#player-layer');
  layer.hidden = false;
  document.body.classList.add('watching');
  V.watch.it = it;
  if (opts.list) V.watch.list = opts.list;
  else if (it.t === 'live' || it.t === 'radio') V.watch.list = V.watch.list && V.watch.list.indexOf(it) >= 0 ? V.watch.list : (it.t === 'live' ? S.live : S.radio);
  V.setMini(opts.mini === true ? true : false);
  if (it.t === 'live' || it.t === 'radio') V.watch.lastChannel = V.watch.channel && V.watch.channel !== it ? V.watch.channel : V.watch.lastChannel, V.watch.channel = it;
  // (A channel picked from a page — the guide, a channel card — is someone there too: those clicks aren't on the
  // player, so after hours of browsing the 4-hour "still watching?" check below asked within a minute of starting it.)
  // (Not when another party member's zap moved us: on a forgotten TV in a party that's no one here, and the host
  // changing channel every so often kept that TV from ever asking. Joining the party yourself — opts.party — is.)
  if ((it.t === 'live' || it.t === 'radio') && !(opts.fromParty && !opts.party)) V.watch.lastTouch = Date.now();
  // In a watch party that shares one connection, play the party's stream (through the server).
  var pc = V.party && V.party.current;
  // (alt: a copy picked on its page, "Choose a source" — it was left out here, and the copy that goes first played
  // whichever was picked. 3.0.9)
  V.player.load(it, { startAt: startAt, alt: Number.isInteger(opts.alt) ? opts.alt : undefined, share: pc && pc.share && it.t !== 'catchup' ? pc.id : undefined, hold: opts.hold || undefined });
  V.player.own = opts.mych || null; // (a title on a channel of one's own: it's the channel that's watched — player.js. 3.4.0)
  V.watch.upnextDismissed = false;
  V.watch.skipped = {};
  // (An episode whose series' episodes are still on their way: the button's there already — see p.onNext.)
  var shw = it.t === 'episode' ? V.showOf(it) : null;
  V.$('[data-a=next]', V.player.host).hidden = !(opts.mych && opts.mych.next) && !V.upNext(it) && !(shw && !shw._eps);
  V.$('[data-a=episodes]', V.player.host).hidden = it.t !== 'episode';
  V.$('[data-a=channels]', V.player.host).hidden = !(it.t === 'live' || it.t === 'radio' || it.t === 'catchup');
  V.$('[data-a=bookmark]', V.player.host).hidden = !(it.t === 'movie' || it.t === 'episode');
  V.$('[data-a=party]', V.player.host).hidden = !V.canParty() || it.t === 'catchup';
  V.relayout(); // (where each control sits, for this kind of title on this screen: playerlayout.js)
  V.closeSide();
  if (it.t === 'live' || it.t === 'radio') V.showLiveCard(true);
  V.rt.presence({ k: it.t === 'catchup' ? it.catchupOf : it.k, n: it.n, pos: startAt });
  if (!opts.party && V.party && V.party.current && V.party.current.k !== it.k && !opts.fromParty) V.party.changeItem(it);
  if (!opts.mini) setTimeout(function () { V.player.el.focus(); }, 50);
  if (V.tvMode && it.t !== 'live' && it.t !== 'radio') V.drawLiveCard(); // (the channel before it stood there until this one played)
  V.emit('playing', it);
};

/** Out of full screen, whichever way this browser spells it (Safari before 16.4 and older TVs: webkit…): closing the
    player there used to leave a blank full screen. */
V.leaveFullscreen = function () {
  try {
    if (document.fullscreenElement && document.exitFullscreen) { var p = document.exitFullscreen(); if (p && p.catch) p.catch(function () {}); }
    else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch (e) {}
};
V.closePlayer = function () {
  if (V.watch.mini && V.leaveSmall) V.leaveSmall();
  V._playSeq = (V._playSeq || 0) + 1; // (a Play still waiting for its address is off)
  if (V.party && V.party.current) V.party.leave();
  if (V.watch.side) V.closeSide(); // (a list open beside it goes too, with what a phone's Back had to do for it: the next Back did nothing)
  V.player.stop();
  V.$('#player-layer').hidden = true;
  document.body.classList.remove('watching', 'mini-playing', 'docked');
  fullBack(false);
  behind(false);
  V.$('#player-layer').classList.remove('dock');
  V.watch.dock = false;
  V.watch.it = null;
  V.rt.presence(null);
  V.leaveFullscreen();
  document.title = (S.settings.brand || {}).name || document.title;
  V.emit('stopped');
  if (V.router) V.router.refresh();
  if (V.returnToPlace) V.returnToPlace();
};

// A phone's Back while the video fills the screen: it goes small, on the page it was started from — a list beside it or the
// settings close first (V.overBack in core.js; closeSide below, player.js _closeMenu).
var fullOff = null;
var fullBack = function (on) {
  if (!!on === !!fullOff) return;
  if (on) { fullOff = V.overBack(function () { fullOff = null; if (V.tvMode && V.$('.vp-end:not([hidden])', V.player.host)) V.closePlayer(); else V.setMini(true); }); return; }
  var f = fullOff; fullOff = null; f();
};
// The page behind a video that fills the screen is out of reach of Tab and of a screen reader too: they went on through it,
// unseen. (Not on a TV: its remote is kept in the player as it is — tv.js.)
var behind = function (full) { var sh = V.$('#shell'); if (sh && 'inert' in sh) sh.inert = !!full && !V.tvMode; };

V.setMini = function (on) {
  var layer = V.$('#player-layer');
  // (Back before anything plays — its address, or hls.js, still being fetched: that's off. It went small, empty, and then came up all the same.)
  if (on && !V.watch.it && !layer.hidden) return V.closePlayer();
  V.watch.mini = !!on;
  // (Not small, on a phone held upright: the video at the top and its page below it, as on YouTube — see V.dockable.)
  var dock = !on && !layer.hidden && V.dockable(V.watch.it);
  var was = !!V.watch.dock;
  V.watch.dock = dock;
  layer.classList.toggle('mini', !!on);
  layer.classList.toggle('dock', dock);
  document.body.classList.toggle('mini-playing', !!on && !layer.hidden);
  document.body.classList.toggle('docked', dock);
  document.body.classList.toggle('watching', !on && !dock && !layer.hidden);
  fullBack(!on && !dock && !layer.hidden);
  behind(!on && !dock && !layer.hidden);
  if (on) V.leaveFullscreen();
  // (Small, its settings and the list beside it aren't seen: a phone's Back isn't for them. It did nothing, once for each.)
  if (on && V.player._menuOff) V.player._closeMenu();
  if (on && V.watch.sideOff) { var so = V.watch.sideOff; V.watch.sideOff = null; so(); }
  if (dock) {
    var page = V.dockPageOf(V.watch.it);
    if (!V.onDockPage(V.router.parse())) V.router.go(page);
    else if (!was) window.scrollTo(0, 0);
  }
  V.relayout();
  if (on) V.drawMiniBar();
  if (on && V.returnToPlace) V.returnToPlace();
  if (!on && !dock) setTimeout(function () { V.player.el.focus(); }, 30);
  if (dock !== was) V.emit('dock', dock);
};

// ---------------------------------------------------------------- a phone held upright: the video on top, its page below
// Films, episodes and channels on a phone (or a tablet) held upright play in a strip across the top, with the title's
// page — or the channel's — scrolling below it, as on YouTube. Turned sideways, or with Full screen, the player fills
// the screen; held upright again, it's back on top. Going to another page makes it the small floating player. On
// unless the admin (Admin → Playback) or the profile (Settings → Playback) turned it off.
var DOCK_MQ = window.matchMedia ? window.matchMedia('(orientation: portrait) and (max-width: 900px)') : null;
V.dockWanted = function () {
  var p = V.pref('phoneDock');
  return p === true || p === false ? p : !(S.settings && S.settings.phoneDock === false);
};
V.dockable = function (it) {
  if (!it || !/^(movie|episode|live|radio)$/.test(it.t) || V.tvMode || !V.device || !V.device.touch || !DOCK_MQ || !DOCK_MQ.matches) return false;
  if (document.fullscreenElement || document.webkitFullscreenElement) return false;
  return V.dockWanted();
};
// (3.2.0: a recording has no page of its own, nor has a download without a connection: the page they're on. It was "Not
// found", and offline there was no way back from it.)
var dockOwn = function (it) { return /^rec:/.test(it.k) ? 'recordings' : it.offlineUrl && !V.entry(it.sk || it.k) ? 'downloads' : ''; };
/** The page that goes below the video: the film's or series' page, or the channel's. */
V.dockPageOf = function (it) {
  var own = dockOwn(it);
  if (own) return '#/' + own + (own === 'downloads' && it.sk ? '?of=' + encodeURIComponent(it.sk) : '');
  if (it.t === 'live' || it.t === 'radio') return '#/channel/' + encodeURIComponent(it.k);
  var sh = it.t === 'episode' ? V.showOf(it) : null;
  return '#/title/' + encodeURIComponent(sh ? sh.k : it.k);
};
/** Is r (a route) the page of what's playing? (A series' page for any of its episodes.) */
V.onDockPage = function (r) {
  var it = V.watch.it;
  if (!it || !r) return false;
  if (dockOwn(it)) return r.name === dockOwn(it);
  if (it.t === 'live' || it.t === 'radio') return r.name === 'channel' && r.args[0] === it.k;
  if (r.name !== 'title') return false;
  if (r.args[0] === it.k) return true;
  var sh = it.t === 'episode' ? V.showOf(it) : null, e = V.entry(r.args[0]);
  return !!(sh && e && (e === sh || (e.t === 'episode' && V.showOf(e) === sh)));
};
var redock = function () {
  var l = V.$('#player-layer');
  if (!l || l.hidden || V.watch.mini || !V.watch.it) return;
  if (V.dockable(V.watch.it) !== !!V.watch.dock) V.setMini(false);
};
if (DOCK_MQ) { if (DOCK_MQ.addEventListener) DOCK_MQ.addEventListener('change', redock); else if (DOCK_MQ.addListener) DOCK_MQ.addListener(redock); }
document.addEventListener('fullscreenchange', redock);
document.addEventListener('webkitfullscreenchange', redock);
V.on('prefs', function (k) { if (k === 'phoneDock') redock(); });

// ---------------------------------------------------------------- live info card & zapping
/**
 * What's on the channel. The bar at the top says it (name, programme, times, how far, what's next: player.js _titles) on
 * a phone and a computer; on a TV it's this card over the buttons, big enough for across the room, in place of that. It
 * comes and goes with the controls. (It was both, everywhere, one above the other, and the card stayed when the rest had
 * gone — over the pause button of a phone on its side.) auto: the channel has just been changed.
 */
V.showLiveCard = function (auto) {
  V.drawLiveCard();
  if (!auto && V.player) V.player._wake(true);
};
V.drawLiveCard = function () {
  var it = V.watch.it, p = V.player, box = V.$('.vp-live', p.host), live = !!it && (it.t === 'live' || it.t === 'radio');
  box.hidden = !live || !V.tvMode;
  // The two buttons that go with it: the programme from its beginning, and the channel before this one.
  var nn = live ? V.epg.nowNext(it) : {}, last = live && V.watch.lastChannel, b = V.$('.vz [data-a=restart]', p.host), l = V.$('.vz [data-a=lastch]', p.host);
  // (A film or episode: on a TV, where the way back to its beginning is a long one; elsewhere it's in the settings, playerui.js.)
  if (b) b.hidden = !(live ? nn.now && !nn.now.ph && V.catchup.available(it) : V.tvMode && it && (it.t === 'movie' || it.t === 'episode'));
  if (l) {
    l.hidden = !last || last === it;
    if (last) { var back = V.t('Back to {n}', { n: last.n }); l.setAttribute('aria-label', back); l.title = back; l.setAttribute('data-n', back); }
  }
  // (A phone held upright hasn't room for both: Start over is on the channel's page right under the video. playerui.css)
  if (b) b.classList.toggle('pb-under', !!l && !l.hidden);
  if (box.hidden) return;
  var row = V.$('.vp-ctrl', p.host);
  if (box.parentNode !== row) row.insertBefore(box, row.firstChild);
  var pct = nn.now ? V.clamp((Date.now() - nn.now.s) / (nn.now.e - nn.now.s), 0, 1) : 0;
  box.innerHTML = '<div class="lc-logo">' + V.art(it.i, it.n, 'art') + '</div><div class="lc-body"><div class="lc-ch"><b class="num">' + (it.no || '') + '</b> ' + V.esc(it.n) + '</div>' +
    (nn.now ? '<div class="lc-now">' + V.esc(nn.now.t) + '</div><div class="lc-time">' + V.fmtClock(nn.now.s) + ' – ' + V.fmtClock(nn.now.e) + ' · ' + V.fmtLeft((nn.now.e - Date.now()) / 1000) + '</div><div class="bar"><i style="width:' + pct * 100 + '%"></i></div>' : '') +
    (nn.next ? '<div class="lc-next">' + V.t('Next {s} ·', { s: V.fmtClock(nn.next.s) }) + ' ' + V.esc(nn.next.t) + '</div>' : '') + '</div>';
};

/** The channels Channel up and down go through: the list it was started from, or every channel in Live TV's order. (3.2.0: by number, and after the first came whatever a provider had put beside it.) */
V.zapList = function () {
  var l = V.watch.list || S.live;
  return l === S.live && V.channelsShown ? V.channelsShown('', 'live') : l;
};
V.zapAll = function () { var l = V.watch.list; return !l || l === S.live || l === S.radio || (l.length === S.live.length && l[0] && l[0].t === 'live'); };
V.zap = function (dir) {
  var it = V.watch.it;
  var list = V.zapList();
  if (!it || !list.length) return;
  var cur = it.t === 'catchup' ? V.entry(it.catchupOf) : V.watch.mych ? V.watch.mych.ch : it;
  var i = list.indexOf(cur);
  // (Not in this list: the next one is its first channel, the previous its last — (-1 - 1) used to land on the one before last.)
  // (Watching from the archive: the channel is looked up in today's catalogue, and one that has been updated since the
  // list was made isn't the same object: found by its key, or Channel down went to the list's first channel.)
  if (i < 0 && cur) for (var j = 0; j < list.length; j++) if (list[j].k === cur.k) { i = j; break; }
  if (i < 0) i = dir > 0 ? -1 : 0;
  // (Where the last press got to, while nothing else has been played: on a TV the channel is only "the one playing" once
  // its address has arrived, and two quick presses of Down moved one channel on.)
  var z = V.watch.zapping;
  var to = (z && z.seq === V._playSeq && z.list === list ? z.i : i) + dir;
  var ch = list[(to % list.length + list.length) % list.length];
  var go = function (small) { V.play(ch, { list: list, mini: small || undefined }); V.watch.zapping = { seq: V._playSeq, list: list, i: to }; };
  // The key held down, or pressed again and again: the names go by, and the one it stops on is played. (Each channel on
  // the way was asked for and started: 30 a second, each a connection to the provider dropped a moment later, and the
  // one stopped on had to wait for them — or was refused, on an account that allows one stream.) A single press, and
  // the first of several, still plays at once.
  var now = Date.now(), quick = now - (V.watch.zapAt || 0) < 400;
  V.watch.zapAt = now;
  clearTimeout(V.watch.zapT);
  if (!quick) return go();
  var seq = V._playSeq;
  V.watch.zapping = { seq: seq, list: list, i: to };
  V.player.osd((ch.no ? ch.no + ' · ' : '') + ch.n, 1500);
  V.watch.zapT = setTimeout(function () { if (seq === V._playSeq) go(V.watch.mini); }, 300); // (not once something else was played, or the player closed; made small meanwhile, it stays small)
};
/** The channel of this number; a station's first, when it's the radio that's listened to or looked at. */
V.chanNo = function (num) {
  var of = function (l) { return (l || []).filter(function (c) { return c.no === num; })[0]; };
  return (document.body.dataset.page === 'radio' || V.watch.list && V.watch.list[0] && V.watch.list[0].t === 'radio' ? of(S.radio) : null) || of(S.live) || of(S.radio);
};
V.zapTo = function (num) {
  var hit = V.chanNo(num), off = V.$('#player-layer').hidden || V.watch.mini;
  if (hit) V.play(hit); else if (off) V.toast(V.t('No channel {num}', { num: num })); else V.player.osd(V.t('No channel {num}', { num: num }), 1500);
};
V.previousChannel = function () { if (V.watch.lastChannel) V.play(V.watch.lastChannel); };

// ---------------------------------------------------------------- skip intro / credits & up next
/** What has just come up over the picture is what OK presses (3.4.0: in TV mode on a computer too, where OK paused the film instead) — not while somebody is in a menu or a list over it. */
V.takeRemote = function (b) { var at = document.activeElement; if (b && !(at && at.closest && at.closest('.vp-menu, .vp-side, .vp-msg, .vp-end, .popmenu, dialog'))) b.focus(); };
V.watchTick = function (pos, tot) {
  var p = V.player, it = V.watch.it;
  if (!it || !p.vod) return;
  var skip = V.$('.vp-skip', p.host);
  var m = p.markers;
  var showSkip = null;
  // (Skipped with the button, and gone back into it since: the button again. Skipped by itself, it's left alone then. 3.4.0)
  if (V.watch.skipped.intro && m && m.intro && pos > m.intro.end + 3 && !V.pref('autoSkipIntro')) V.watch.skipped.intro = false;
  if (V.watch.skipped.recap && m && m.recap && pos > m.recap.end + 3) V.watch.skipped.recap = false;
  if (m && m.recap && pos >= m.recap.start - 0.5 && pos < m.recap.end - 1.5) showSkip = { kind: 'recap', to: m.recap.end, label: V.t('Skip recap') };
  if (m && m.intro && pos >= m.intro.start - 0.5 && pos < m.intro.end - 1.5) showSkip = { kind: 'intro', to: m.intro.end, label: V.t('Skip intro') };
  if (m && m.credits && pos >= m.credits.start && pos < m.credits.end - 2) {
    var nx = V.upNext(it);
    showSkip = { kind: 'credits', to: m.credits.end, label: nx ? (nx.queued ? V.t('Play next') : V.t('Next episode')) : V.t('Skip credits'), next: nx };
  }
  var cardOn = !it.growAt && (it.t === 'episode' || (it.t === 'movie' && V.upNext(it))) && tot > 60 && !V.watch.upnextDismissed && V._sleepAt !== -1 && !V.watch.mych && V.pref('autoplayNext') !== false;
  // (Something after the credits — a last scene, not just the ten seconds of a logo: the card waits for its end, once the
  // credits are over, and "Skip end credits automatically" goes to it, not past it to the next episode. 3.4.0)
  var scene = !!(m && m.credits) && tot - m.credits.end > 35;
  var startAt = scene && pos >= m.credits.end - 1 ? tot - 25 : m && m.credits ? m.credits.start : tot - 25;
  // (growAt: a recording still being made has no end yet: watched as it's made, it was always in its last seconds, with the queue's next one offered over it. dvr.js)
  // (The "Up next" card plays the next one too: this button lay under it, and a remote could be on the one below.)
  if (showSkip && showSkip.next && cardOn && pos >= startAt && !V.pref('autoSkipCredits')) showSkip = null;
  if (showSkip && !V.watch.skipped[showSkip.kind]) {
    // (Not past the credits by itself when the sleep timer is to stop at the end of this one: the next one came on, and the
    // one after that, all night. 3.4.0)
    var auto = showSkip.kind === 'recap' ? false : showSkip.kind === 'intro' ? V.pref('autoSkipIntro') : V.pref('autoSkipCredits') && V._sleepAt !== -1 && (it.t !== 'movie' || m.src === 'manual'); // (a film's by its chapters only: what's hidden in them isn't known)
    if (auto && scene && showSkip.next) showSkip.next = null;
    // (Said: a jump nobody pressed anything for looked like a fault. 3.4.0)
    if (auto) { V.watch.skipped[showSkip.kind] = true; doSkip(showSkip); if (!showSkip.next && p.osd) p.osd(showSkip.kind === 'intro' ? V.t('Intro skipped') : V.t('Credits skipped'), 1800); return; }
    if (skip.hidden || skip.dataset.kind !== showSkip.kind) {
      skip.hidden = false; skip.dataset.kind = showSkip.kind;
      skip.innerHTML = V.icon('skipnext') + '<span>' + showSkip.label + '</span>';
      skip.onclick = function (e) { e.stopPropagation(); V.watch.skipped[showSkip.kind] = true; V.watch.skipped.byUser = true; V.stillHere(); hideSkip(); doSkip(showSkip); };
      if (V.device.tv || V.tvMode) V.takeRemote(skip);
    }
  } else if (!skip.hidden) hideSkip();

  // Up next: in the last 25 s of an episode (or when credits start) — or of a film when something is queued.
  if (cardOn) {
    // (The next one starts when this one ends: with credits marked, "Play in 15 s" stood still for a minute or more. 3.0.10)
    if (pos >= startAt && pos < tot) V.showUpNext(Math.ceil((tot - pos) / (p.video.playbackRate || 1)));
    else { var un = V.$('.vp-upnext', p.host); if (un && !un.hidden && pos < startAt) un.hidden = true; } // (sought back)
  }
  // (A remote that was on it goes back to the picture, not nowhere.)
  function hideSkip() { var on = document.activeElement === skip; skip.hidden = true; if (on) try { p.el.focus({ preventScroll: true }); } catch (e) {} }
  function doSkip(s) {
    if (s.next) { V.seenToEnd(); if (V.watch.skipped.byUser) V.playUpNext(s.next); else V.autoNext(s.next); return; }
    p.seek(s.to);
  }
};

/** What plays after this: the next thing in the viewer's queue (playqueue.js), else the next episode. */
V.upNext = function (it) {
  if (!it || (it.t !== 'episode' && it.t !== 'movie')) return null;
  var nx = (V.queue && V.queue.after(it)) || (it.t === 'episode' && V.downloads.after(it)); // (from this device: the next one that's on it too)
  if (nx || it.t !== 'episode') return nx || null;
  // (3.4.0: one that isn't there at its provider, as ahead.js found while this one was ending, is passed over.)
  var first = nx = V.nextEpisode(it);
  for (var i = 0; nx && V.missing[nx.k] && i < 5; i++) nx = V.nextEpisode(nx);
  return nx || first;
};
/** On to the next one from the end of this one (its credits, the Up next card): this one has been seen. (3.2.0: a ten-minute
 *  cartoon left at its credits stayed in Continue watching with a minute to go, before the one that was playing.) */
V.seenToEnd = function () {
  var p = V.player, it = V.watch.it, d = p && p.vod && p.duration;
  if (it && (it.t === 'movie' || it.t === 'episode') && d > 0 && isFinite(d) && p.position / d > 0.8) V.saveProgress(it, d, d, true);
};
V.playUpNext = function (nx) { if (nx && nx.queued && V.queue) V.queue.play(nx); else if (nx && nx.here) V.downloads.play(nx.k, { startAt: 0 }); else if (nx) V.play(nx, { startAt: 0 }); };

V.showUpNext = function (secs) {
  var it = V.watch.it;
  var nx = V.upNext(it);
  var box = V.$('.vp-upnext', V.player.host);
  if (!nx) return;
  if (box.hidden) {
    box.hidden = false;
    var what = [nx.queued ? V.t('from your queue') : '', V.epLabel(nx)].filter(Boolean).join(' · ');
    box.innerHTML = '<div class="un-art">' + V.art(nx.i || (V.showOf(nx) || {}).i, nx.n, 'art') + '</div><div class="un-body"><div class="dim small">' + V.t('Up next') + (what ? ' · ' + V.esc(what) : '') + '</div><div class="un-t">' + V.esc(nx.queued && nx.t === 'episode' ? ((V.showOf(nx) || {}).n || nx.n) + (nx.et ? ' · ' + nx.et : '') : nx.et || nx.n) + '</div>' +
      '<div class="un-acts"><button class="btn primary" data-un="play">' + V.icon('play') + ' <span class="un-c">' + V.t('Play now') + '</span></button><button class="btn" data-un="x">' + V.t('Not now') + '</button>' +
      '<label class="ve-auto sm" title="' + V.t('Play the next episode by itself') + '"><input type="checkbox" data-un-auto checked><span class="ve-sw" aria-hidden="true"></span><span>' + V.t('Autoplay') + '</span></label></div></div>';
    box.onchange = function (e) { if (e.target.hasAttribute('data-un-auto') && !e.target.checked) { e.stopPropagation(); if (V.setAutoplay) V.setAutoplay(false); else V.setPref('autoplayNext', false); V.watch.upnextDismissed = true; box.hidden = true; } };
    box.onclick = function (e) {
      if (e.target.closest('.ve-auto')) { e.stopPropagation(); return; }
      var b = e.target.closest('[data-un]');
      if (!b) return;
      e.stopPropagation();
      V.stillHere();
      if (b.dataset.un === 'play') { V.seenToEnd(); V.playUpNext(nx); } else { V.watch.upnextDismissed = true; box.hidden = true; if (V.device.tv || V.tvMode) try { V.player.el.focus({ preventScroll: true }); } catch (x) {} }
    };
    if (V.device.tv || V.tvMode) V.takeRemote(V.$('[data-un=play]', box));
  }
  // (An episode's end card counts five more, V.onEnded: in the same count. "Play in 1 s" was followed by "Next episode in 5 s". 3.4.0)
  if (it.t === 'episode') secs += 5;
  var c = V.$('.un-c', box);
  if (c) c.textContent = secs > 60 ? V.t('Play now') : V.t('Play in {max} s', { max: Math.max(0, secs) });
};

/** o.sure: whether there's a next episode has been looked up (V.lastOne). o.failed: it couldn't be. */
V.onEnded = function (o) {
  var it = V.watch.it;
  o = o && (o.sure || o.failed) ? o : {}; // (the player calls it with itself)
  // (And closed a while later, as the timer does: the conversion and the provider's connection were kept all night. 3.4.0)
  if (V._sleepAt === -1) { V._sleepAt = 0; if (V.party && V.party.rest) V.party.rest(); /* (what the others go on to isn't for here) */ V.toast(V.t('Sleep timer: stopped')); clearTimeout(V._sleepT); V._sleepT = setTimeout(function () { if (V.watch.it === it && V.player.video.paused) V.closePlayer(); }, 10 * 60000); return; }
  if (V.screenTime && V.screenTime.thatsIt && V.screenTime.thatsIt()) return; // (a minute of TV left: not another one begun, to be cut off at once)
  if (V.watch.mych && V.mychNext) return V.mychNext();
  var nx = V.upNext(it);
  if (it && it.t === 'episode' && !nx && !o.sure && !o.failed && V.showOf(it)) return V.lastOne(it);
  var auto = V.pref('autoplayNext') !== false && !V.watch.upnextDismissed;
  // The "up next" corner already counted down: straight on. Otherwise the end card (endcard.js) — with its own
  // countdown when Autoplay is on.
  var corner = V.$('.vp-upnext', V.player.host);
  var counted = !!(corner && !corner.hidden);
  if (corner) corner.hidden = true;
  if (it && it.t === 'episode' && V.showEpisodeEnd) return V.showEpisodeEnd(it, nx, { count: counted ? 5 : 10, noAuto: !auto, unsure: !nx && !!o.failed }); // ("Not now": no countdown)
  if (nx && auto && counted) return V.autoNext(nx);
  if (it && it.t === 'movie' && nx && auto) return V.autoNext(nx);
  if (it && it.t === 'movie' && V.showMovieEnd) return V.showMovieEnd(it);
  if (it && (it.t === 'movie' || it.t === 'episode')) V.player._msg({ title: V.t('Finished'), sub: it.n, actions: [{ label: V.t('Watch again'), fn: function () { V.play(it, { startAt: 0 }); } }].concat(nx ? [{ label: V.t('Play next'), fn: function () { V.playUpNext(nx); } }] : []).concat([{ label: V.t('Close'), primary: true, fn: V.closePlayer }]) });
};

/**
 * No next episode as far as is known here: the server is asked before it's called the last one. (3.1.1: the list may not
 * have come, or be from before today's new episode; "That was the last episode" in the middle of a series.)
 */
V.lastOne = function (it) {
  var p = V.player, tok = p.token, done = false;
  var then = function (o) {
    if (done) return;
    done = true;
    if (V.watch.it !== it || p.token !== tok || (!p.video.paused && !p.video.ended)) return; // (something else by now, or gone back in it)
    p._msg(null);
    V.onEnded(o);
  };
  p._msg({ spin: true, title: V.t('Finding the next episode…') });
  var none = function () { then(V.episodesOf(it.sk).length ? { sure: true } : { failed: true }); };
  setTimeout(none, 10000);
  V.loadEpisodes(V.showOf(it), true).then(function (eps) { if (eps && eps.length) then({ sure: true }); else none(); }, none);
};

// ---------------------------------------------------------------- side panels (episodes, channels, party)
V.closeSide = function () {
  var s = V.$('.vp-side', V.player.host);
  var had = s.contains(document.activeElement), b = V.watch.side && V.$('.vz [data-a="' + V.watch.side + '"]', V.player.host);
  s.hidden = true; s.innerHTML = ''; V.watch.side = null;
  if (V.watch.sideOff) { var off = V.watch.sideOff; V.watch.sideOff = null; off(); }
  // Closed from inside (a remote's Back, its ×): back to the button that opened it, as the settings menu does.
  if (had && b && !b.hidden) { V.player._wake(); b.focus(); if (V.player._ptr) V.player._keysBack(); }
};
V.openSide = function (kind) {
  var side = V.$('.vp-side', V.player.host);
  if (V.watch.side === kind) return V.closeSide();
  V.watch.side = kind;
  if (!V.watch.sideOff) V.watch.sideOff = V.overBack(function () { V.closeSide(); });
  side.hidden = false;
  var it = V.watch.it;
  var head = function (t) { return '<header><h3>' + V.esc(t) + '</h3><button class="pbtn" data-side-x aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></header>'; };
  side.onclick = function (e) { if (e.target.closest('[data-side-x]')) { e.stopPropagation(); V.closeSide(); } };
  // A remote's Left and Right: another season, another group of channels. (Up the list to the groups at its top was
  // hundreds of presses, from a channel in the middle of it.)
  var turnAt = 0;
  side.onkeydown = function (e) {
    var dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!dir || !V.tvMode || !e.target.closest('.side-ep, .side-ch, .side-grp') || !V._sideTurn) return;
    e.preventDefault(); e.stopPropagation();
    if (Date.now() - turnAt < 180) return; // (held down)
    turnAt = Date.now();
    V._sideTurn(dir, e.target);
  };
  V._sideTurn = null;
  if (kind === 'episodes') {
    var show = V.showOf(it);
    side.innerHTML = head(show ? show.n : V.t('Episodes')) + (V.tvMode ? '<p class="side-hint" hidden>◀ ▶ ' + V.t('Other seasons') + '</p>' : '') + '<div class="side-list"><div class="spinner"></div></div>';
    V.loadEpisodes(show).then(function (eps) {
      var list = V.$('.side-list', side);
      if (!list) return;
      var seasons = eps.some(function (e) { return e.s !== eps[0].s; });
      list.innerHTML = eps.map(function (e, i) { var sea = seasons && (!i || eps[i - 1].s !== e.s) ? '<div class="side-sea">' + (e.s ? V.t('Season {s}', { s: e.s }) : V.t('Specials')) + '</div>' : ''; var pct = V.pctOf(e.k); return sea + '<button class="side-ep' + (e.k === it.k ? ' on' : '') + '" data-k="' + V.esc(e.k) + '" data-s="' + e.s + '"><span class="num">' + V.esc(V.epLabel(e)) + '</span><span class="truncate">' + V.esc(e.et || e.n) + '</span>' + (pct ? '<i class="bar"><b style="width:' + pct * 100 + '%"></b></i>' : '') + '</button>'; }).join('');
      list.onclick = function (ev) { var b = ev.target.closest('[data-k]'); if (b) { ev.stopPropagation(); V.play(V.entry(b.dataset.k)); } };
      var on = V.$('.on', list); if (on) on.scrollIntoView({ block: 'center' });
      var f = on || V.$('button', list); if (f) f.focus();
      // (Right: the next season's first; Left: this one's first, and from there the one before.)
      var hint = V.$('.side-hint', side); if (hint) hint.hidden = !seasons;
      if (seasons) V._sideTurn = function (dir, at) {
        var all = V.$$('.side-ep', list), firsts = all.filter(function (x, i) { return !i || all[i - 1].dataset.s !== x.dataset.s; }), i = all.indexOf(at), to = null;
        firsts.forEach(function (x) { var n = all.indexOf(x); if (dir > 0 ? n > i && !to : n < i) to = x; });
        if (to) { to.focus({ preventScroll: true }); (to.previousSibling || to).scrollIntoView({ block: 'start' }); }
      };
    }).catch(function (e) {
      V.fail(e);
      // (The panel went on "loading" for good. 3.0.10)
      var l = V.watch.side === 'episodes' && V.watch.it === it && V.$('.side-list', side);
      if (!l) return;
      l.innerHTML = '<p class="dim">' + V.esc(V.tm((e && e.message) || '')) + '</p><button class="btn sm">' + V.t('Try again') + '</button>';
      V.$('button', l).onclick = function (ev) { ev.stopPropagation(); V.watch.side = null; V.openSide('episodes'); };
    });
  } else if (kind === 'channels') {
    var list = V.zapList();
    var cur = it.t === 'catchup' ? V.entry(it.catchupOf) : it;
    var ctype = cur && cur.t === 'radio' ? 'radio' : 'live';
    // Which channels: the list it was started from, or any of your groups (favourites, your lists, categories).
    var sideGroups = V.channelGroups ? V.channelGroups(ctype) : [];
    side.innerHTML = head(V.t('Channels')) + (sideGroups.length ? '<select class="input side-grp" aria-label="' + V.t('Channel group') + '"><option value="__now">' + (!V.zapAll() ? V.t('The list you were watching') : V.t('All channels')) + '</option>' + V.groupOptions(sideGroups.slice(1).map(function (x) { return x.head ? x : { v: x.v, l: x.l, kind: x.kind }; }), null) + '</select>' : '') + '<input class="input side-filter" placeholder="' + V.t('Filter channels') + '" aria-label="' + V.t('Filter channels') + '">' + (V.tvMode && sideGroups.length ? '<p class="side-hint">◀ ▶ ' + V.t('Other groups') + '</p>' : '') + '<div class="side-list"></div>';
    var sg = V.$('.side-grp', side);
    if (sg) sg.onchange = function () { list = sg.value === '__now' ? V.zapList() : V.channelsShown(sg.value, ctype); render(V.$('.side-filter', side).value); var f = !V.$('.side-list .on', side) && V.$('.side-list button', side); if (f) f.scrollIntoView({ block: 'nearest' }); };
    if (sg) V._sideTurn = function (dir) {
      for (var i = sg.selectedIndex + dir; i >= 0 && i < sg.options.length; i += dir) {
        var v = sg.options[i].value;
        if (v !== '__now' && !V.channelsFor(v, ctype).length) continue; // (no favourites yet: the one after)
        sg.selectedIndex = i; sg.onchange();
        var f = V.$('.side-list .on', side) || V.$('.side-list button', side) || sg;
        f.focus();
        return;
      }
    };
    // Drawn in parts, from around the channel that's on, more as it's scrolled either way. (3.0.10: only the first 400 of
    // the list were ever there: from channel 5,000 of 30,000 it opened on number 1, and most channels couldn't be reached.)
    var box = V.$('.side-list', side), rows = [], from = 0, to = 0;
    var part = function (a, b) {
      return rows.slice(a, b).map(function (c) { var nn = V.epg.nowNext(c); return '<button class="side-ch' + (cur && c.k === cur.k ? ' on' : '') + '" data-k="' + V.esc(c.k) + '"><span class="num">' + (c.no || '') + '</span>' + V.art(c.i, c.n, 'art sm') + '<span class="sc-t"><span class="truncate">' + V.esc(c.n) + '</span><small class="truncate dim">' + V.esc(nn.now ? nn.now.t : c.g) + '</small></span></button>'; }).join('');
    };
    var render = function (q) {
      var nq = V.norm(q), nn = nq ? V.normNames(list) : null;
      rows = nq ? list.filter(function (c, i) { return nn[i].indexOf(nq) >= 0 || String(c.no) === q; }) : list;
      for (from = rows.length; from-- && !(cur && rows[from].k === cur.k););
      from = Math.max(0, from - 100); to = Math.min(rows.length, from + 300);
      box.innerHTML = part(from, to) || '<p class="dim">' + V.t('No channels match.') + '</p>';
      box.scrollTop = 0;
      var on = V.$('.on', box); if (on) on.scrollIntoView({ block: 'center' });
    };
    box.onscroll = function () { // (what's on screen kept in place by hand: overflow-anchor is off for it, player.css)
      if (V.watch.side !== 'channels') return;
      var top = box.scrollTop, n;
      if (to < rows.length && top + box.clientHeight > box.scrollHeight - 800) { n = Math.min(rows.length, to + 200); box.insertAdjacentHTML('beforeend', part(to, n)); to = n; }
      if (from > 0 && top < 800) { var h = box.scrollHeight; n = Math.max(0, from - 200); box.insertAdjacentHTML('afterbegin', part(n, from)); from = n; box.scrollTop = top + box.scrollHeight - h; }
    };
    render('');
    V.$('.side-filter', side).addEventListener('input', function (e) { render(e.target.value); });
    V.$('.side-list', side).onclick = function (ev) { var b = ev.target.closest('[data-k]'); if (b) { ev.stopPropagation(); V.play(V.entry(b.dataset.k), { list: list }); } };
    var on = V.$('.side-list .on', side) || (V.tvMode && (V.$('.side-list button', side) || V.$('[data-side-x]', side))); if (on) on.focus(); // (it isn't in this list: its first)
  } else if (kind === 'party') {
    if (V.party) V.party.renderSide(side, head);
  }
};

// ---------------------------------------------------------------- buttons, keys and gestures
V.initWatch = function () {
  var p = V.player = new V.Player(V.$('#player-host'));
  p.onEnded = V.onEnded;
  p.onTick = V.watchTick;
  /** Next, by a remote's or a keyboard's key and on the lock screen: the next episode or what's queued; on a channel, the next channel. */
  p.onNext = function () {
    if (V.watch.mych && V.mychNext) return V.mychNext({ press: true });
    var cur = V.watch.it, nx = V.upNext(cur);
    if (cur && /^(live|radio|catchup)$/.test(cur.t)) return V.zap(1); // (3.4.0: it said "This is the last episode")
    if (nx) return V.playUpNext(nx);
    // (A film alone: its next chapter, where its file has them. It said "This is the last episode". 3.4.0)
    if (cur && cur.t !== 'episode') { var c = p.chapterBy(1); if (!c) p.osd(V.t('Nothing comes after this'), 1500); return; }
    // (Pressed before the series' episodes have arrived: once they're here.)
    var show = cur && cur.t === 'episode' ? V.showOf(cur) : null;
    if (!show || show._eps) return p.osd(V.t('This is the last episode'), 1500);
    p.osd(V.t('Finding the next episode…'), 0);
    V.loadEpisodes(show).then(function () {
      if (V.watch.it !== cur) { p.osd(''); return; } // (something else plays now: "Finding…" — shown until cleared — goes)
      p.osd('');
      var n2 = V.upNext(cur);
      if (n2) V.playUpNext(n2); else { p.osd(V.t('This is the last episode'), 1500); var b = V.$('[data-a=next]', p.host); if (b) b.hidden = true; }
    }, function () { if (V.watch.it === cur) p.osd(V.t('Couldn’t get the episodes just now'), 2000); else p.osd(''); });
  };
  /** Previous: back to the beginning; from its first seconds, the episode before. On a channel, the channel before in the list. (3.4.0) */
  p.onPrev = function () {
    var cur = V.watch.it;
    if (cur && /^(live|radio|catchup)$/.test(cur.t)) return V.zap(-1);
    if (cur && cur.t === 'movie' && p.chapterBy(-1)) return;
    if (p.vod && p.started && (p.position > 10 || !(cur && cur.t === 'episode' && V.prevEpisode(cur)))) { p.seek(0); return p.osd(V.t('From the start'), 1200); }
    if (cur && cur.t === 'episode') V.playPrevEpisode();
  };
  /** Is there anything for "next"? (A film with nothing queued: a phone's lock screen had a button for it that did nothing.) */
  p.hasNext = function () {
    var cur = V.watch.it, sh = cur && cur.t === 'episode' ? V.showOf(cur) : null;
    return !!cur && (/^(live|radio|catchup)$/.test(cur.t) || !!V.upNext(cur) || !!(sh && !sh._eps));
  };
  p.onTap = function () { V.showLiveCard(); };
  p.onSwipe = function (dir) { var it = V.watch.it; if (it && (it.t === 'live' || it.t === 'radio')) V.zap(dir === 'up' ? 1 : -1); };
  p.onCatchupSeek = function (ce, t) {
    // (Skipping ahead of what has loaded, in an archive that goes by the minute: the next minute when this one began
    // before where we are — 30 seconds ahead in a programme's first minute went back to its start.)
    var by = ce.cu && /^(xc|xtream)$/.test(ce.cu.type), m = by ? t - Math.floor(ce.prog.s / 1000 + t) % 60 : t;
    if (by && t > p.position && m <= p.position) t = Math.ceil(m) + 60;
    V.playCatchup(V.entry(ce.catchupOf), ce.prog, t, p.started && p.video.paused && !p.video.ended);
  };
  p.onBackToLive = function (ce) { V.play(V.entry(ce.catchupOf)); };
  p.onPlaying = function () { V.drawLiveCard(); V.castButton(); };
  p.onButton = function (a, b) {
    var it = V.watch.it;
    // (On top of its page: Back makes it the small player, as YouTube's arrow does. Closed from there.)
    if (a === 'back' && V.watch.dock) V.setMini(true);
    else if (a === 'back') { if (V.watch.mini) V.closePlayer(); else if (V.party && V.party.current) V.party.leaveConfirm(); else V.closePlayer(); }
    else if (a === 'mini') V.setMini(!V.watch.mini);
    else if (a === 'next') p.onNext();
    else if (a === 'episodes') V.openSide('episodes');
    else if (a === 'channels') V.openSide('channels');
    else if (a === 'lastch') V.previousChannel();
    else if (a === 'rec') V.dvr.press();
    else if (a === 'party') { if (V.party && V.party.current) V.openSide('party'); else V.party.startDialog(it); }
    else if (a === 'bookmark') V.bookmarkNow();
    else if (a === 'cast') V.cast(b);
    else if (a === 'restart' && p.vod && it.t !== 'catchup') p.seek(0);
    else if (a === 'restart') { var nn = V.epg.nowNext(it); if (nn.now) V.playCatchup(it, nn.now, 0); }
    else if (a === 'mini-open') V.setMini(false);
    else if (a === 'mini-close') V.closePlayer();
  };
  V.$('#player-layer').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mini]');
    if (b) {
      e.stopPropagation();
      var m = b.dataset.mini, own = function (a) { var x = V.$('.vz [data-a=' + a + ']', p.host); if (x) x.click(); };
      if (m === 'open') V.setMini(false); else if (m === 'close') V.closePlayer();
      else if (m === 'mute') own('mute'); else if (m === 'next') own('next');
      else if (m === 'rw') p.skip(-V.skipLen('back')); else if (m === 'ff') p.skip(V.skipLen('fwd'));
      else p.togglePlay();
      V.drawMiniBar();
      return;
    }
    if (V.watch.mini && !e.target.closest('.vp-ctrl, .vp-top, .vp-center, .vp-menu')) V.setMini(false);
  });

  var numBuf = '', numT = null;
  var numBox = null;
  // (With the name of the channel that has it, as on any TV. 3.4.0)
  var numShow = function (z, k) {
    // (Up to 6 digits: with several providers the channel numbers go past 9999, and "12345" went to channel 2345.)
    numBuf = (numBuf + k).slice(-6);
    var c = V.chanNo(+numBuf);
    z.hidden = false; z.innerHTML = numBuf + (c ? '<small>' + V.esc(c.n) + '</small>' : '');
  };
  var onChan = function (it) { return !!it && (it.t === 'live' || it.t === 'radio' || it.t === 'catchup' || !!V.watch.mych); };
  var tuneNum = function () {
    clearTimeout(numT);
    V.$('.vp-zap', p.host).hidden = true; var n = +numBuf; numBuf = '';
    // (Closed, made small or no longer live TV in the 1.3 s since the digits: they're dropped — this used to open
    // the channel full screen again just after Back had closed the player.)
    var it2 = V.watch.it;
    if (V.$('#player-layer').hidden || V.watch.mini || !onChan(it2)) return;
    V.zapTo(n);
  };
  // (3.4.0: typed on Live TV, a channel's page or the guide, too: that channel. It did nothing until a channel was on. A
  // number key that was given something else to do does that, and never gets here: keymap.js.)
  var onNumPage = function () { return /^(live|radio|guide|channel)$/.test(document.body.dataset.page || '') && (V.$('#player-layer').hidden || V.watch.mini || V.watch.dock); };
  var endNum = function () { clearTimeout(numT); var n = +numBuf; numBuf = ''; numBox.hidden = true; return n; };
  document.addEventListener('keydown', function (e) {
    var t = e.target, k = e.key, on = !!numBox && !numBox.hidden;
    if (!t || !t.closest || !onNumPage() || V.$('#player-layer').contains(t) && !V.watch.mini || e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable]') || V.$('dialog[open]') || V.$('.popmenu')) return;
    if (/^\d$/.test(k)) {
      if (!numBox) { numBox = document.createElement('div'); numBox.className = 'vp-zap num on-page'; numBox.setAttribute('role', 'status'); document.body.appendChild(numBox); }
      if (!on) numBuf = '';
      if (!e.repeat) numShow(numBox, k);
      clearTimeout(numT);
      numT = setTimeout(function () { var n = endNum(); if (onNumPage() && !V.$('dialog[open]')) V.zapTo(n); }, 1500);
    } else if (on && k === 'Enter') V.zapTo(endNum());
    else if (on && (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461)) endNum();
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  document.addEventListener('keydown', function (e) {
    var layer = V.$('#player-layer');
    if (layer.hidden || V.watch.mini) return;
    if (V.watch.dock && !layer.contains(e.target)) return; // (on top of its page: keys typed on the page are the page's)
    if (!e.target || typeof e.target.closest !== 'function') return; // (a key sent to the document itself)
    if (e.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var it = V.watch.it;
    var live = it && (it.t === 'live' || it.t === 'radio' || it.t === 'catchup');
    var k = e.key;
    if (/^[A-Z]$/.test(k) && !e.shiftKey) k = k.toLowerCase(); // (Caps Lock on: no letter did anything. 3.0.10)
    // On a TV, Up/Down on the seek bar move to the buttons above/below it (not the volume): below, to Play.
    if (V.tvMode && (k === 'ArrowUp' || k === 'ArrowDown') && e.target.closest('.vp-seek')) { if (k === 'ArrowDown') { var pb0 = V.$('.vz [data-a=play]', p.host); if (pb0) pb0.focus(); } return; }
    // (On a note over the picture: its buttons are tv.js's; Back is off it.)
    if (V.tvMode && e.target.closest('#toasts')) {
      if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461) { e.preventDefault(); if (!V.leaveNote()) p.el.focus(); }
      if (!/^(Media|Channel)/.test(k)) return;
    }
    // Held down, these count once: Back closed the menu, the buttons and the player in one go, Play/Pause (OK on the
    // picture) flickered between the two, and "1" typed 111. (3.0.10. Skipping, volume and channels do repeat.)
    if (e.repeat && (/^([\dkfmcaipbnsxuU? ]|Escape|Backspace|BrowserBack|GoBack|MediaPlayPause|MediaStop|MediaTrackNext|MediaTrackPrevious|ContextMenu|Info)$/.test(k) || e.keyCode === 10009 || e.keyCode === 461 || (k === 'Enter' && (e.target === p.el || e.target.closest('.vp-seek'))))) { e.preventDefault(); return; }
    var inMenu = e.target.closest('.vp-menu, .vp-side, .vp-msg, .vp-upnext, .vp-end, .vp-ad button, .vp-ctrl button, .vp-top button, .vp-center button, .vp-live button, .vp-skip');
    var handled = true;
    // OK or Enter after a channel number: that channel now, as on any TV. (It paused the one playing, or brought the
    // buttons up, and the channel changed 1.3 seconds later all the same.)
    if (numBuf && k === 'Enter') { e.preventDefault(); tuneNum(); return; }
    // TV remotes: from the picture, OK (while the buttons are hidden) or Down (films) brings up the buttons with Play
    // focused, so the subtitle and settings menus can be reached with the arrows; Menu opens the settings menu;
    // Back from the buttons hides them again (a second Back leaves the player as before).
    if (V.tvMode) {
      var onPic = !e.target.closest('.vp-ctrl, .vp-top, .vp-center, .vp-live, .vp-skip, .vp-upnext, .vp-msg, .vp-menu, .vp-side, .vp-end, .vp-ad');
      var focusPlay = function () { p._wake(true); var cb = live && !p.vod && V.$('.vz:not(.vz-off) [data-a=channels]', p.host), pb = cb && !cb.hidden ? cb : V.$('.vz [data-a=play]', p.host); if (pb) pb.focus(); };
      var back = k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461;
      // An arrow held down, on its way along the bar: OK is there, Back is where it was.
      if (p._alongEnd && (k === 'Enter' || back) && p._alongEnd(k === 'Enter')) { e.preventDefault(); return; }
      // (OK on a film pauses it and brings up the buttons: one press, as in every other TV app. It took two: the first
      // only showed them. On a channel, which nobody pauses, it's the list of channels that OK is on.)
      if (onPic && k === 'Enter' && (p.el.classList.contains('idle') || (live && !p.vod))) { e.preventDefault(); if (p.vod && p.started && !p.video.paused) p.togglePlay(); focusPlay(); return; }
      // (From "Skip intro" and "Up next" too, which take the remote by themselves: Down went to whichever button lay nearest.)
      if ((onPic || e.target.closest('.vp-skip, .vp-upnext')) && k === 'ArrowDown' && !live) { e.preventDefault(); focusPlay(); return; }
      if (onPic && k === 'ArrowUp' && !live && !V.$('.vp-seek', p.host).hidden) { e.preventDefault(); p._wake(true); V.$('.vp-seek', p.host).focus(); return; } // (the volume is the TV's own)
      // (During a commercial the remote is on that screen's two buttons: Left and Right between them, Up and Down still change the channel. adbreak.js)
      if (e.target.closest('.vp-ad') && k.indexOf('Arrow') === 0) { e.preventDefault(); if (k === 'ArrowLeft' || k === 'ArrowRight') V.adStep(k === 'ArrowLeft' ? -1 : 1); else if (!e.repeat) V.zap(k === 'ArrowUp' ? -1 : 1); return; }
      // (On "Skip intro", which takes the remote by itself: Left and Right are the picture's. 3.2.0: only while nothing else showed, so a second Right went to "Watch together".)
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && e.target.closest('.vp-skip')) { e.preventDefault(); p.arrow(k === 'ArrowLeft' ? -1 : 1, e); p._wake(); return; }
      if (k === 'ContextMenu' || e.keyCode === 93) { e.preventDefault(); var g = V.$('[data-a=gear]', p.host); if (g) { p._wake(true); g.click(); var first = V.$('.vp-menu .mi', p.host); if (first) first.focus(); } return; }
      if (back && e.target.closest('.vp-ctrl, .vp-top, .vp-center, .vp-live') && V.$('.vp-menu', p.host).hidden && !V.watch.side) { e.preventDefault(); var vp = V.$('.vp', p.host) || p.el; try { vp.focus(); } catch (x) {} p.el.classList.add('idle'); return; }
    }
    if (k === 'Info' || e.keyCode === 457) k = 'i';
    if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || k === 'GoBack' || e.keyCode === 10009 || e.keyCode === 461) {
      if (!V.$('.vp-menu', p.host).hidden) p._menuBack(); // (in a setting's choices: back to the settings first)
      else if (V.watch.side) V.closeSide();
      else if (document.fullscreenElement || document.webkitFullscreenElement) V.leaveFullscreen();
      // (A TV, and it's over, with what's next on the screen: closed. It went small, its last picture under that card's buttons,
      // and took another Back at Home to be gone. 3.2.0)
      else if (V.tvMode && V.$('.vp-end:not([hidden])', p.host)) V.closePlayer();
      else V.setMini(true);
    } else if (/^\d$/.test(k) && onChan(it)) {
      numShow(V.$('.vp-zap', p.host), k);
      clearTimeout(numT);
      numT = setTimeout(tuneNum, 1300);
    } else if (inMenu && (k === 'Enter' || k === ' ' || k.indexOf('Arrow') === 0)) handled = false;
    // (OK on the seek bar: play from there, or pause. It did nothing: paused, gone along the bar, and OK left it standing. 3.4.0)
    else if (k === ' ' || k === 'k' || k === 'MediaPlayPause' || k === 'Enter' && (e.target === p.el || e.target.closest('.vp-seek'))) p.togglePlay();
    else if (k === 'MediaPlay') p.hold(false);
    else if (k === 'MediaPause') p.hold(true);
    // (A remote's or a keyboard's own Stop, Next and Previous: they did nothing at all. 3.4.0)
    else if (k === 'MediaStop') V.closePlayer();
    else if (k === 'MediaTrackNext') p.onNext();
    else if (k === 'MediaTrackPrevious') p.onPrev();
    else if (k === 'f') p.toggleFullscreen();
    else if (k === 'm') p.toggleMute();
    else if (k === 'c') p.toggleSubs();
    else if (k === 'a') p.cycleAudio();
    else if (k === 'i') { if (live) V.showLiveCard(); else p.toggleStats(); }
    else if (k === 'p') p.togglePip();
    else if (k === 'b' && it && p.vod) V.bookmarkNow();
    else if (k === 'n' && it && V.upNext(it)) p.onNext();
    else if (k === 's') { var sb = V.$('.vp-skip', p.host); if (!sb.hidden) sb.click(); }
    else if (k === 'j' || k === 'MediaRewind') p.arrow(-1, e);
    else if (k === 'l' || k === 'MediaFastForward') p.arrow(1, e);
    else if (k === ',') p.step(-1);
    else if (k === '.') p.step(1);
    else if (k === '<' && p.vod) p.setRate(Math.max(0.25, Math.round((p.video.playbackRate - 0.25) * 4) / 4));
    else if (k === '>' && p.vod) p.setRate(Math.min(3, Math.round((p.video.playbackRate + 0.25) * 4) / 4));
    else if (k === 'ArrowLeft') p.arrow(-1, e);
    else if (k === 'ArrowRight') p.arrow(1, e);
    else if ((k === 'ArrowUp' || k === 'ChannelUp' || k === 'PageUp') && (live || (V.watch.mych && k !== 'ArrowUp'))) V.zap(-1);
    else if ((k === 'ArrowDown' || k === 'ChannelDown' || k === 'PageDown') && (live || (V.watch.mych && k !== 'ArrowDown'))) V.zap(1);
    else if (k === 'ArrowUp' || k === 'ArrowDown') { p.setVolume(p.video.volume + (k === 'ArrowUp' ? 0.05 : -0.05)); p.osd(V.t('Volume {n}%', { n: Math.round(p.video.volume * 100) }), 900); }
    else if (k === 'u' || k === 'U') p.hideControls();
    else if (k === 'Tab') { handled = false; p._wake(); }
    else if (k === 'x' && (live || V.watch.mych)) V.previousChannel();
    // Subtitle timing, as in VLC (on live TV G opens the guide, so Shift+G there).
    else if ((k === 'g' && !live) || k === 'G') p.nudgeSubs(-0.1);
    else if (k === 'h' || k === 'H') p.nudgeSubs(0.1);
    else if (k === 'g' && live) V.router.go('#/guide');
    else if (k === '?') V.keyHelp(true, live);
    else handled = false;
    if (handled) { e.preventDefault(); p._wake(); }
  });

  // (Let go: there, without the wait for another step. A moment later, for the remotes that let go between two repeats.)
  document.addEventListener('keyup', function () {
    var h = p._arrowHeld;
    if (h) setTimeout(function () { if (p._arrowHeld === h && Date.now() - h.last >= 240) { p._arrowHeld = null; p._alongEnd(true); } }, 250);
  });

  // Another of your devices says "play this here".
  V.on('command', function (d) {
    var it0 = V.watch.it;
    var live = it0 && (it0.t === 'live' || it0.t === 'radio' || it0.t === 'catchup');
    if (d.cmd !== 'watch' && d.cmd !== 'unwatch' && d.cmd !== 'takeover') V.stillHere();
    if (d.cmd === 'play' && d.k) {
      V.entryOf(d.k, d.sk).then(function (it) {
        if (!it) return V.toast(V.t('That isn’t available on this profile'), { error: true });
        V.toast(V.t('Playing from {from}', { from: d.from }));
        // (0 is the beginning, asked for: "From the start" sent to a TV went on from where it was left. 3.0.9)
        V.play(it, { startAt: typeof d.pos === 'number' ? d.pos : undefined });
      });
    } else if (d.cmd === 'pause') p.hold(true); // (as the button does: a watch party hears of it)
    else if (d.cmd === 'resume') p.hold(false);
    else if (d.cmd === 'toggle') p.togglePlay();
    else if (d.cmd === 'stop') V.closePlayer();
    else if (d.cmd === 'seek') p.seek(d.pos || 0); // (not marked as the party's own move: a watch party follows it, as it does Skip)
    else if (d.cmd === 'skip') p.skip(d.d || V.skipLen('fwd'));
    else if (d.cmd === 'volume') { p.setVolume(V.clamp(d.v, 0, 1)); p.osd(V.t('Volume {n}%', { n: Math.round(p.video.volume * 100) }), 900); }
    else if (d.cmd === 'mute') p.toggleMute(typeof d.on === 'boolean' ? d.on : undefined);
    else if (d.cmd === 'subs') { var sb = p._tracks().subs; if (sb && sb.items[d.i]) { sb.items[d.i].fn(); p._menuRefresh(); } else p.toggleSubs(); }
    else if (d.cmd === 'audio') { var au = p._tracks().audio; if (au && au.items[d.i]) au.items[d.i].fn(); else p.cycleAudio(); }
    else if (d.cmd === 'next') p.onNext();
    else if (d.cmd === 'prev' && V.playPrevEpisode) V.playPrevEpisode();
    else if (d.cmd === 'key') V.remoteKey(d.key);
    else if (d.cmd === 'text') V.remoteText(d.text || '', d.enter);
    else if (d.cmd === 'say') { if (V.party) V.party.say(d); }
    else if (d.cmd === 'act') { var mb = V.$$('.vp-msg:not([hidden]) .btn', p.host)[d.i || 0]; if (mb) mb.click(); }
    else if (d.cmd === 'skipnow') { var sk0 = V.$('.vp-skip', p.host); if (sk0 && !sk0.hidden) sk0.click(); }
    else if (d.cmd === 'nav') { V.router.go('#/' + d.to + (d.q ? '?q=' + encodeURIComponent(d.q) : '')); if (d.to === 'search' && !d.q) setTimeout(function () { var i = V.$('#view input[type=search]'); if (i) i.focus(); }, 300); }
    else if (d.cmd === 'zap' && (live || V.watch.mych)) V.zap(d.dir || 1);
    else if (d.cmd === 'channel') V.zapTo(d.n);
    else if (d.cmd === 'live') p.goLive();
    else if (d.cmd === 'restart' && it0) { var nn = V.epg.nowNext(it0); if (live && nn.now && V.catchup.available(it0)) V.playCatchup(it0, nn.now, 0); else p.seek(0); }
    else if (d.cmd === 'sleep') V.setSleep(d.min || 0);
    else if (d.cmd === 'watch') V.remoteWatch(d.conn, true);
    else if (d.cmd === 'unwatch') V.remoteWatch(d.conn, false);
    else if (d.cmd === 'takeover') {
      if (V.multiview && V.multiview.takeover(d)) return;
      if (!V.watch.it) return;
      V.closePlayer();
      V.toast((d.from || V.t('Someone')) + (d.priority ? ' ' + V.t('has priority and') : '') + ' ' + V.t('needed the connection to watch on {x}.', { x: (d.device || V.t('another device')) }), { ms: 10000 });
    }
    V.remotePush();
  });
  // Any key, click or touch on the player means someone's still there.
  // (Anywhere on the page: somebody browsing beside the small player is there too. 3.1.1)
  ['keydown', 'pointerdown'].forEach(function (ev) { document.addEventListener(ev, function () { V.stillHere(); }, true); });
  // Handoff: progress made on another device for what's open here.
  V.on('remote-progress', function (d) {
    if (!V.watch.it || V.watch.it.k !== d.k || !d.rec || p.video.paused === false) return;
    if (Math.abs((d.rec.p || 0) - p.position) > 30) V.toast(V.t('You watched further on another device'), { action: { label: V.t('Jump to {p}', { p: V.fmtDur(d.rec.p) }), fn: function () { p.seek(d.rec.p); } } });
  });
};

/** A key pressed on the phone's remote: as if the TV's own remote pressed it (arrows move, OK picks, Back goes back). */
V.remoteKey = function (key) {
  var t = document.activeElement;
  var inView = t && t !== document.body && t !== document.documentElement;
  if (key === 'Enter') {
    // (A drop-down list: the app's own menu of its choices, as the TV's OK opens — tv.js. A click does nothing on one.)
    if (inView && t.tagName === 'SELECT' && !t.multiple && V.selectMenu && V.selectMenu(t)) return;
    if (inView) { if (t.tagName === 'INPUT' && (t.type === 'checkbox' || t.type === 'radio')) t.click(); else if (typeof t.click === 'function') t.click(); return; }
    key = 'ArrowDown'; // (nothing picked yet: the first press of OK just starts moving)
  }
  var codes = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, GoBack: 10009, ContextMenu: 93 };
  var ev;
  try { ev = new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }); } catch (e) { ev = document.createEvent('Event'); ev.initEvent('keydown', true, true); ev.key = key; }
  try { Object.defineProperty(ev, 'keyCode', { get: function () { return codes[key] || 0; } }); } catch (e) {}
  (inView ? t : document.body).dispatchEvent(ev); // (an element: key handlers look at e.target.closest — the document has none)
  // Nothing had the focus: put it on the first thing on the page.
  // (Not when the key already moved it somewhere — inside the full-screen player, say — nor to a page behind it.)
  var pl = V.$('#player-layer'), behind = pl && !pl.hidden && !pl.classList.contains('mini');
  var moved = document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement;
  if (!inView && !moved && key.indexOf('Arrow') === 0) { var f = behind ? V.$('.vz [data-a=play]', pl) : V.$('#view .card, #view button, #view a[href]'); if (f) { if (behind && V.player) V.player._wake(true); f.focus(); } }
};

/** The box typed in on this screen, for a phone that types for it: what's focused, if it takes words. */
V.typeBox = function () {
  var t = document.activeElement;
  return t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|search|password|email|url|tel|number|)$/.test(t.getAttribute('type') || ''))) && !t.disabled && !t.readOnly ? t : null;
};
// (What's found for it has the remote: OK on the phone plays the best match.)
var typedBest = V.debounce(function () {
  if (document.body.dataset.page !== 'search' || (V.watch.it && !V.watch.mini)) return;
  var b = V.$('.sr-best .btn.primary'), a = document.activeElement;
  if (b && b.offsetParent && !(a && a.closest && a.closest('dialog, .popmenu'))) b.focus({ preventScroll: true });
}, 1200);
/** What was typed on the phone's remote: in the box that has the focus here, or else on the Search page. */
V.remoteText = function (text, enter) {
  var t = V.typeBox();
  if (!t || t.type === 'search') typedBest();
  if (!t && document.body.dataset.page === 'search') t = V.$('#view input[type=search]');
  if (!t) {
    if (!text) return;
    if (enter && V._typedFor === text) return; // (already on its way there)
    V._typedFor = text;
    V.router.go('#/search?q=' + encodeURIComponent(text));
    return;
  }
  // (As typed: pages that draw their boxes themselves hear of a change only through the box's own setter.)
  if (t.value !== text) {
    t.value = text;
    var ev; try { ev = new Event('input', { bubbles: true }); } catch (e) { ev = document.createEvent('Event'); ev.initEvent('input', true, true); }
    t.dispatchEvent(ev);
  }
  if (enter) { var k; try { k = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); } catch (e2) { k = document.createEvent('Event'); k.initEvent('keydown', true, true); k.key = 'Enter'; } if (t.dispatchEvent(k) && t.form && t.form.requestSubmit) try { t.form.requestSubmit(); } catch (e3) {} }
};
/** That box, as the phone is told of it (never what's in a password's). q: it's the search. */
V.typeField = function () {
  var t = V.typeBox();
  if (!t) return null;
  var pw = t.type === 'password', q = t.type === 'search' || document.body.dataset.page === 'search';
  var l = t.getAttribute('aria-label') || t.placeholder || '';
  if (!l && t.closest && t.closest('label')) l = (V.$('span', t.closest('label')) || {}).textContent || '';
  return { l: l.slice(0, 60), v: pw ? '' : String(t.value || '').slice(0, 200), pw: pw, q: q };
};

V.playCatchup = function (it, prog, offset, hold) {
  var ce = V.catchup.entryFor(it, prog, offset || 0);
  if (!ce) return V.toast(V.t('This channel’s archive address couldn’t be worked out.'), { error: true });
  V.play(ce, { startAt: ce.from || 0, hold: hold });
};

V.bookmarkNow = function () {
  var p = V.player, it = V.watch.it;
  if (!it || !p.vod) return;
  var t = p._seekFrom(); // (not 0:00 while a jump is loading)
  V.addBookmark(it, t, '').then(function (b) {
    V.toast(V.t('Bookmarked at {t}', { t: V.fmtDur(t) }), { action: { label: V.t('Add a note'), fn: function () { V.prompt(V.t('Note for {t}', { t: V.fmtDur(t) }), { max: 500 }).then(function (n) { if (n) V.editBookmark(b.id, n); }); } } });
  }).catch(V.fail);
};

V.markersDialog = function (p) {
  var it = p.it, pos = p.position;
  var m = p.markers || {};
  // (What's been pressed so far is kept while this title plays: closing this to find the intro's end, and opening it
  // again there, had forgotten where it starts. 3.0.10)
  var tmp = p._marking && p._marking.k === it.k ? p._marking : (p._marking = { k: it.k });
  ['intro', 'credits'].forEach(function (k) { var x = tmp[k]; if (!x || (x.start !== undefined && x.end !== undefined)) tmp[k] = m[k] ? Object.assign({}, m[k]) : {}; });
  var fmt = function (x) { return x && (x.start !== undefined || x.end !== undefined) ? (x.start !== undefined ? V.fmtDur(x.start) : '?') + ' – ' + (x.end !== undefined ? V.fmtDur(x.end) : '?') : V.t('not set'); };
  var clear = function (season) { return Promise.all(['intro', 'credits'].map(function (k) { return V.api('/api/markers/' + encodeURIComponent(it.k), { body: { kind: k, start: null, season: season } }); })); };
  V.dialog({
    title: V.t('Mark the intro or credits'),
    body: '<p class="dim">' + V.t('Play to the start or end of the intro (or end credits) and press the buttons. Everyone in the household gets the skip button.') + '</p>' +
      '<p>' + V.t('Intro:') + ' <b data-v="intro">' + fmt(tmp.intro) + '</b><br>' + V.t('Credits:') + ' <b data-v="credits">' + fmt(tmp.credits) + '</b></p>' +
      '<div class="btn-row"><button class="btn" data-m="intro-s">' + V.t('Intro starts here ({pos})', { pos: V.fmtDur(pos) }) + '</button><button class="btn" data-m="intro-e">' + V.t('Intro ends here') + '</button></div>' +
      '<div class="btn-row"><button class="btn" data-m="credits-s">' + V.t('Credits start here') + '</button><button class="btn" data-m="credits-e">' + V.t('Credits end here') + '</button></div>' +
      (it.t === 'episode' ? '<label class="check"><input type="checkbox" data-season checked> <span>' + V.t('Use the same times for the rest of this season') + '</span></label>' : ''),
    actions: [{ label: V.t('Clear'), fn: function (d) { return clear(false).then(function () {
      p.markers = { intro: null, credits: null }; p._marking = null; p._drawMarks();
      // (Found wrong by the server in every episode, they had to be taken off one by one.)
      if (it.t === 'episode') V.toast(V.t('Cleared'), { action: { label: V.t('Clear the whole season'), fn: function () { clear(true).then(function () { V.toast(V.t('Cleared')); }).catch(V.fail); } } });
    }); } }, { label: V.t('Done'), primary: true }],
    onOpen: function (d) {
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-m]');
        if (!b) return;
        var parts = b.dataset.m.split('-'), kind = parts[0];
        tmp[kind][parts[1] === 's' ? 'start' : 'end'] = p.position;
        if (kind === 'credits' && parts[1] === 's' && !tmp.credits.end) tmp.credits.end = p.duration;
        if (kind === 'intro' && parts[1] === 'e' && tmp.intro.start === undefined) tmp.intro.start = 0;
        var x = tmp[kind];
        // (Putting a wrong one right: the start of the real one after the end of the one that was there. That end is no use.)
        if (x.end <= x.start) delete x[parts[1] === 's' ? 'end' : 'start'];
        if (x.start !== undefined && x.end !== undefined && x.end > x.start) {
          var season = V.$('[data-season]', d);
          V.api('/api/markers/' + encodeURIComponent(it.k), { body: { kind: kind, start: x.start, end: x.end, dur: p.duration || 0, alt: p.alt, season: !!(season && season.checked) } }).then(function (res) { p.markers = res; p._drawMarks(); V.$('[data-v=' + kind + ']', d).textContent = fmt(res[kind]); V.toast(V.t('Saved')); }).catch(V.fail);
        } else V.$('[data-v=' + kind + ']', d).textContent = fmt(x);
      });
    },
  });
};

/** How subtitles can look: what there is to choose, [value, name], for each part of it (here, and Settings → Subtitles and sound). */
V.subChoices = function () {
  return {
    size: [[75, V.t('Small')], [100, V.t('Normal')], [130, V.t('Large')], [165, V.t('Extra large')], [200, V.t('Huge')]],
    color: [['#ffffff', V.t('White')], ['#ffeb3b', V.t('Yellow')], ['#00e5ff', V.t('Cyan')], ['#69f0ae', V.t('Green')], ['#000000', V.t('Black')]],
    bg: [['rgba(0,0,0,0)', V.t('None')], ['rgba(0,0,0,0.4)', V.t('Light')], ['rgba(0,0,0,0.6)', V.t('Medium')], ['rgba(0,0,0,0.9)', V.t('Solid black')], ['rgba(255,255,255,0.85)', V.t('White')]],
    edge: [['shadow', V.t('Drop shadow')], ['outline', V.t('Outline')], ['raised', V.t('Raised')], ['none', V.t('None')]],
    font: [['sans', 'Sans-serif'], ['serif', V.t('Serif')], ['mono', V.t('Monospace')], ['casual', V.t('Casual')]],
  };
};
/** An example in that look, as the CSS of the text. */
V.subCss = function (st) {
  var edge = { shadow: '0 2px 4px rgba(0,0,0,.9)', outline: '-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000', raised: '1px 1px 0 #000,2px 2px 0 #000', none: 'none' }[st.edge];
  return 'font-size:' + (st.size / 100 * 1.3) + 'em;color:' + st.color + ';background:' + st.bg + ';text-shadow:' + edge + ';font-family:' + ({ sans: 'system-ui', serif: 'Georgia,serif', mono: 'monospace', casual: '"Comic Sans MS",cursive' }[st.font]);
};
V.subtitleStyleDialog = function () {
  var st = Object.assign({}, V.pref('subStyle')), C = V.subChoices();
  var row = function (k, name) { return '<label class="field"><span>' + name + '</span><select class="input" data-k="' + k + '">' + C[k].map(function (o) { return '<option value="' + o[0] + '"' + (String(st[k]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>'; };
  V.dialog({
    title: V.t('Subtitle style'),
    body: '<div class="sub-preview"><span>' + V.t('This is how subtitles will look.') + '</span></div><div class="grid2">' + row('size', V.t('Size')) + row('color', V.t('Text colour')) + row('bg', V.t('Background')) + row('edge', V.t('Edge')) + row('font', V.t('Font')) + '</div>',
    actions: [{ label: V.t('Reset'), fn: function () { V.setPref('subStyle', { size: 100, color: '#ffffff', bg: 'rgba(0,0,0,0.6)', edge: 'shadow', font: 'sans', pos: 0 }); } }, { label: V.t('Done'), primary: true }],
    onOpen: function (d) {
      var prev = V.$('.sub-preview span', d);
      var paint = function () { prev.style.cssText = V.subCss(st); };
      paint();
      d.addEventListener('change', function (e) { var k = e.target.dataset.k; if (!k) return; st[k] = k === 'size' ? +e.target.value : e.target.value; paint(); V.setPref('subStyle', Object.assign({}, st)); });
    },
  });
};

// ---------------------------------------------------------------- casting & playing on another device
V.castButton = function () {
  var b = V.$('[data-a=cast]', V.player.host);
  var v = V.player.video;
  var can = !!(window.cast && window.cast.framework) || !!(v.remote && v.remote.watchAvailability) || !!window.WebKitPlaybackTargetAvailabilityEvent;
  b.hidden = !can && !(V.screens && V.screens().length);
  // (Google's Cast script only on an https address: casting needs one, and a Chromecast can't reach "localhost" — on
  // http://localhost, which browsers count as secure, it only failed to load its other half.)
  if (!V._castInit && window.isSecureContext && location.protocol === 'https:' && /Chrome/.test(navigator.userAgent) && !/Edg|OPR|SamsungBrowser/.test(navigator.userAgent) && !V.device.tv) {
    V._castInit = true;
    window.__onGCastApiAvailable = function (ok) {
      if (!ok) return;
      try { cast.framework.CastContext.getInstance().setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED }); b.hidden = false; V.castRemote(); } catch (e) {}
    };
    V.loadScript('https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1').catch(function () {});
  }
  if (window.WebKitPlaybackTargetAvailabilityEvent && !V._airplay) { V._airplay = true; v.addEventListener('webkitplaybacktargetavailabilitychanged', function (e) { if (e.availability === 'available') b.hidden = false; }); }
};

V.cast = function (btn) {
  var p = V.player, v = p.video, it = V.watch.it;
  var items = [];
  if (window.cast && window.cast.framework) {
    items.push({ label: 'Chromecast', icon: 'cast', fn: V.chromecast });
    if (cast.framework.CastContext.getInstance().getCurrentSession()) items.push({ label: V.t('Stop casting'), icon: 'x', fn: V.castStop });
  }
  if (v.webkitShowPlaybackTargetPicker) items.push({ label: 'AirPlay', icon: 'cast', fn: function () { p.airplay(); } });
  else if (v.remote && v.remote.prompt) items.push({ label: V.t('Cast this video'), icon: 'cast', fn: function () { v.remote.prompt().catch(function (e) {
    // (3.0.12: Chrome's own words for "none found" were shown: "Failed to execute 'prompt' on 'RemotePlayback'…". And closing its list isn't an error.)
    if (e && e.name === 'NotAllowedError') return;
    V.toast(e && e.name === 'NotFoundError' ? V.t('No devices found') : V.tm((e && e.message) || '') || V.t('No devices found'), { error: true });
  }); } });
  V.api('/api/devices').then(function (devs) {
    var others = devs.filter(function (d) { return d.conn !== S.conn && d.ok !== false; });
    // (Your own screens first: what's wanted here most, and the one place that carries on by itself.)
    var more = items; items = [];
    if (others.length) items.push({ header: V.t('Play on another device') });
    // (Closed here first, not only paused — a paused one can still hold the provider's connection — and the phone becomes
    // the remote for it: easy.js.)
    others.sort(function (a, b) { return (b.tv ? 1 : 0) - (a.tv ? 1 : 0); }).forEach(function (d) { items.push({ label: d.name + (d.profile ? ' · ' + d.profile : ''), icon: d.tv ? 'tv' : 'devices', hint: d.playing ? V.t('Playing {n}', { n: d.playing.n }) : '', fn: function () { V.playOn(d, it, p.vod && it.t !== 'catchup' ? p._seekFrom() : undefined); } }); });
    if (others.length && more.length) items.push({ sep: true });
    items = items.concat(more);
    if (!items.length) items.push({ label: location.protocol === 'https:' ? V.t('No cast devices found') : V.t('Casting needs the https address'), fn: function () {} });
    V.menu(btn, items);
  }).catch(function () { V.menu(btn, items.length ? items : [{ label: V.t('No cast devices found') }]); });
};

V.chromecast = function () {
  var p = V.player, it = V.watch.it;
  var ctx = cast.framework.CastContext.getInstance(), freed = 0;
  var send = function (full, type, from) {
    var info = new chrome.cast.media.MediaInfo(full, type);
    info.metadata = new chrome.cast.media.GenericMediaMetadata();
    info.metadata.title = it.n;
    // (A picture this page shows through the server — /api/img, on an https page — goes to the Chromecast as its own
    // address: the Chromecast isn't signed in here, and an http picture is fine there.)
    if (it.i) info.metadata.images = [new chrome.cast.Image(it.i.lastIndexOf('/api/img?u=', 0) === 0 ? decodeURIComponent(it.i.slice(11)) : it.i)];
    info.streamType = p.vod ? chrome.cast.media.StreamType.BUFFERED : chrome.cast.media.StreamType.LIVE;
    var req = new chrome.cast.media.LoadRequest(info);
    // (from: where a conversion made just for the Chromecast begins — it starts at the point asked for, not where
    // this device's own copy began: the Chromecast used to jump that far again, past the end of a film.)
    req.currentTime = p.vod ? Math.max(0, p.position - (from === undefined ? p.base : from)) : 0;
    return ctx.getCurrentSession().loadMedia(req).then(function () {
      if (V.castRemote) V.castRemote();
      if (freed && freed === p.token) p._msg({ title: V.t('Casting {n}', { n: it.n }), actions: [{ label: V.t('Play here instead'), primary: true, fn: function () {
        // (A moment for the provider to see the Chromecast gone.)
        V.castStop(); p._msg({ spin: true });
        setTimeout(function () { if (freed === p.token) p.load(it, { quiet: true, alt: p.alt }); }, 800);
      } }] });
      else { if (V.watch.it === it) p.video.pause(); V.toast(V.t('Casting {n}', { n: it.n })); }
    });
  };
  var go = function (pq, type, from) { return V.api('/api/cast/link', { body: { path: pq, cast: true } }).then(function (r) { return send(location.origin + r.url, type, from); }); };
  var viaServer = function () {
    // (The conversion that's running is passed on when it's one any Chromecast plays: H.264 in MPEG-TS pieces. A copy
    // of an HEVC, AV1 or VP9 picture made for this device isn't — the Chromecast gets a conversion of its own.)
    var si = p.sessionInfo || {};
    var plain = si.seg !== 'fmp4' && (si.mode === 'transcode' || !si.vcodec || si.vcodec === 'h264');
    // (The Chromecast's from then on: closing the player here, or playing something else, ended the conversion and the
    // film stopped on the TV. The server ends it itself once nobody fetches it any more. 3.0.9)
    var sid = p.sessionId;
    if (sid && plain) return go('/api/session/' + sid + '/index.m3u8', 'application/x-mpegURL').then(function (r) { p._castSid = sid; return r; });
    // (A programme from the archive: its archive address goes along, as for the relay below and the player's own
    // conversions — without it the server converted the live channel.)
    var convert = function () { return V.api('/api/play/session', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: p.alt, url: it.t === 'catchup' ? it.u : undefined, mode: 'remux', seek: p.vod ? p._inFile(p.position) : 0, live: !p.vod, codecs: ['h264'] } }).then(function (s) { return go(s.url, 'application/x-mpegURL', (s.offset || 0) + (it.startOffset || 0)); }); };
    // A media-folder or recorded file: the Chromecast opens it from this server, or a converted copy if it can't
    // (the server doesn't relay its own files).
    var la = p.attempt;
    if (la && la.via === 'local' && /^\/api\/(local|file)\//.test(la.url || '')) return go(la.url, 'video/mp4').catch(convert);
    // Not converting right now: ask the server to relay it (receivers can't send headers or get past CORS).
    return V.api('/api/play/relay', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: p.alt, url: it.t === 'catchup' ? it.u : undefined, sniff: true } }).then(function (r) {
      if (r.kind === 'ffmpeg' || r.kind === 'ts') return convert();
      return go(r.url, r.kind === 'hls' ? 'application/x-mpegURL' : r.kind === 'dash' ? 'application/dash+xml' : 'video/mp4');
    });
  };
  // (3.0.10: a channel being played here is let go first: the Chromecast's own stream is another one from the provider,
  // and with an account of one connection it was refused while the paused one here still had it. Not a conversion that's
  // passed on: that is the one stream for both.)
  var letGo = function () {
    var si = p.sessionInfo || {};
    if (p.vod || V.watch.it !== it || (p.sessionId && si.seg !== 'fmp4' && (si.mode === 'transcode' || !si.vcodec || si.vcodec === 'h264'))) return null;
    freed = ++p.token;
    if (p._failNow) p._failNow(new Error('Stopped.')); // (still starting)
    p.started = false;
    p._teardownMedia();
    var pb = V.$('[data-a=play]', p.host); if (pb) pb.innerHTML = V.icon('play');
    p._msg({ spin: true, title: V.t('Casting {n}', { n: it.n }) });
    return new Promise(function (ok) { setTimeout(ok, 500); });
  };
  // (Casting already: this one there instead. Asked for a session again, Chrome only shows its "Stop casting" window.)
  (ctx.getCurrentSession() ? Promise.resolve() : ctx.requestSession()).then(letGo).then(function () {
    // Straight from the provider when the Chromecast can take it: a plain video file needs no permission, and
    // HLS/DASH do when the provider allows web players. If the Chromecast can't load it, the server relays it.
    var a = p.attempt, hdrs = p.headers || {};
    var type = !a || a.via !== 'direct' || !a.url || !/^https?:/i.test(a.url) || Object.keys(hdrs).length ? '' :
      a.kind === 'native' && !a.mkv ? 'video/mp4' :
      a.kind === 'hls' && (!a.native || (p.reachInfo && p.reachInfo.mse)) ? 'application/x-mpegURL' :
      a.kind === 'dash' && !it.dr ? 'application/dash+xml' : '';
    if (type && !p.sessionId) return send(a.url, type).catch(function () { return viaServer(); });
    return viaServer();
  }).catch(function (e) {
    if (freed && freed === p.token) p.load(it, { quiet: true, alt: p.alt }); // (back to how it was)
    if (e && e !== 'cancel' && e.code !== 'cancel') V.toast(V.t('Casting failed:') + ' ' + (e.description || e.code || e), { error: true });
  });
};
/** Ends what a Chromecast is showing for this page. */
V.castStop = function () { try { cast.framework.CastContext.getInstance().endCurrentSession(true); } catch (e) {} };
/**
 * What a Chromecast is playing, worked from here: the bar that "Play on the TV" has (remote.js), with back and forward,
 * pause, how loud, and stop. (3.0.10: once it was casting, only the TV's own remote or the Google Home app could.)
 */
V.castRemote = function () {
  if (V._castRp || !cast.framework.RemotePlayer) return;
  var rp = V._castRp = new cast.framework.RemotePlayer(), ctl = new cast.framework.RemotePlayerController(rp), was = '';
  V.castBar = function (bar) {
    if (!rp.isConnected || !rp.isMediaLoaded) return '';
    var b = function (a, icon, label) { return '<button class="icon-btn" data-cast="' + a + '" aria-label="' + label + '">' + icon + '</button>'; };
    var skip = rp.canSeek && rp.duration > 0;
    if (bar) {
      bar.innerHTML = V.icon('cast') + '<span class="truncate">' + V.esc((rp.mediaInfo && rp.mediaInfo.metadata && rp.mediaInfo.metadata.title) || rp.title || 'Chromecast') + '</span>' +
        (skip ? b('back', V.skipIcon('back'), V.t('Back {skipLen} seconds', { skipLen: V.skipLen('back') })) : '') + (rp.canPause ? b('play', V.icon(rp.isPaused ? 'play' : 'pause'), V.t('Play or pause')) : '') + (skip ? b('fwd', V.skipIcon('fwd'), V.t('Forward {skipLen} seconds', { skipLen: V.skipLen('fwd') })) : '') +
        (rp.canControlVolume ? '<input type="range" min="0" max="100" value="' + Math.round((rp.isMuted ? 0 : rp.volumeLevel) * 100) + '" data-cast="vol" aria-label="' + V.t('Volume') + '">' : '') + b('stop', V.icon('x'), V.t('Stop casting'));
      bar.onclick = function (e) {
        var x = e.target.closest('[data-cast]'), a = x && x.getAttribute('data-cast');
        if (a === 'play') ctl.playOrPause();
        else if (a === 'stop') V.castStop();
        else if (a === 'back' || a === 'fwd') { rp.currentTime = V.clamp(rp.currentTime + (a === 'back' ? -1 : 1) * V.skipLen(a), 0, rp.duration); ctl.seek(); }
      };
      var vol = V.$('[data-cast=vol]', bar);
      if (vol) vol.oninput = function () { rp.volumeLevel = vol.value / 100; ctl.setVolumeLevel(); if (rp.isMuted && +vol.value) ctl.muteOrUnmute(); };
    }
    return [rp.isPaused, skip, rp.canPause, rp.canControlVolume, rp.title].join('|');
  };
  // (It says something every second, where it is: drawn again only when something else changed, or the button under a
  // finger, and the focus, went with every one.)
  ctl.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, function () {
    var is = V.castBar(), vol = V.$('#remote-bar [data-cast=vol]');
    if (vol && vol !== document.activeElement) vol.value = Math.round((rp.isMuted ? 0 : rp.volumeLevel) * 100);
    if (is === was) return;
    was = is;
    var ae = document.activeElement, on = ae && ae.getAttribute && ae.getAttribute('data-cast');
    V.drawRemoteBar();
    var f = on && V.$('#remote-bar [data-cast=' + on + ']');
    if (f) f.focus();
  });
  V.drawRemoteBar();
};

// ---------------------------------------------------------------- are you still watching?
V.watch.auto = 0; // episodes started on their own since anyone touched anything
V.watch.lastTouch = Date.now();
V.stillHere = function () { V.watch.auto = 0; V.watch.lastTouch = Date.now(); };
/** Would "Are you still watching?" come before another one that starts by itself (n: on top of those so far)? See autoNext. */
V.asksNext = function (n) { return V.watch.auto + n >= 3 && (document.hidden || Date.now() - V.watch.lastTouch > 90 * 60e3) && V.pref('stillWatching') !== false && !V.ls.session('noStillWatching'); };
/**
 * Start the next episode on its own — unless that's been happening for a while with nobody around: three episodes and an
 * hour and a half. (3.1.1: three were enough, so a series of seven minutes an episode stopped every twenty minutes. Three
 * still are while the page isn't on the screen.)
 */
V.autoNext = function (nx) {
  V.watch.auto++;
  if (V.asksNext(0)) return V.askStillWatching(function () { V.playUpNext(nx); });
  V.playUpNext(nx);
};
V.askStillWatching = function (go) {
  var p = V.player, it = V.watch.it;
  var had = p.el.contains(document.activeElement);
  p.video.pause();
  if (V.hideEndCard) V.hideEndCard(); // (it lies over the question)
  var name = it ? ((V.showOf(it) || {}).n || it.n) : '';
  p._msg({
    title: V.t('Are you still watching{x}?', { x: (name ? ' “' + name + '”' : '') }),
    actions: [
      { label: V.t('Continue watching'), primary: true, fn: function () { V.stillHere(); p._msg(null); go(); } },
      { label: V.t('Don’t ask again this session'), fn: function () { V.ls.session('noStillWatching', 1); V.stillHere(); p._msg(null); go(); } },
      { label: V.t('Stop'), fn: function () { V.closePlayer(); } },
    ],
  });
  var f = V.$('.vp-msg .btn', p.host);
  if (f && (had || V.tvMode || V.device.tv)) f.focus(); // (a remote needs somewhere to start)
  V.remotePush();
};
// Live TV for 4 hours with nobody touching anything: ask too (so a forgotten TV doesn't hold the connection all night).
// (3.4.0: in a watch party it's left first: the host's next word played it again under the question. And several channels at
// once are asked about too: a layout left on held every connection it had until the morning.)
V.longOn = function () {
  var it = V.watch.it, p = V.player;
  if (V.pref('stillWatching') === false || V.ls.session('noStillWatching') || Date.now() - V.watch.lastTouch <= 4 * 3600e3) return;
  if (!it && V.multiview && V.multiview.playing()) return V.multiview.rest(true);
  if (!it || !p || !p.started || p.video.paused || p.vod) return;
  var again = V.party && V.party.rest ? V.party.rest() : null;
  var on = function () { p.video.play().catch(function () {}); };
  V.askStillWatching(function () { if (again) again(on); else on(); });
};
setInterval(V.longOn, 60e3);

/**
 * A channel or a radio station on the lock screen, in a notification, on a keyboard's display or a car's (3.4.0): what's on
 * and where, and the buttons for the next and the last one change channel. (It said the channel and "Superstation"; "next"
 * did nothing, and two buttons were for skipping in something that can't be.)
 */
V.channelSession = function (p, again) {
  var ms = navigator.mediaSession, it = p && p.it;
  if (!ms || !it || p.vod || typeof MediaMetadata === 'undefined') return;
  var now = (V.epg.nowNext(it) || {}).now, t = now && !now.ph ? now.t : '', sig = it.k + '|' + t;
  if (again && p._msOf === sig) return;
  p._msOf = sig;
  try { ms.metadata = new MediaMetadata({ title: t || it.n, artist: t ? it.n : (S.settings.brand || {}).name || '', artwork: it.i ? [{ src: it.i, sizes: '512x512' }] : [] }); } catch (e) {}
  [['nexttrack', function () { V.zap(1); }], ['previoustrack', function () { V.zap(-1); }], ['seekbackward', null], ['seekforward', null]].forEach(function (a) { try { ms.setActionHandler(a[0], a[1]); } catch (e) {} });
};
var sessionNow = function () { var p = V.player; if (p && p.started && p.it && !p.vod && navigator.mediaSession) V.channelSession(p, true); };
setInterval(sessionNow, 30000); V.on('epg', sessionNow);

// ---------------------------------------------------------------- phone remote: tell the phones controlling this device what's on
V.remote = { watchers: {} }; // conn → expiry
V.remoteWatch = function (conn, on) {
  if (!conn) return;
  if (on) V.remote.watchers[conn] = Date.now() + 30e3; else delete V.remote.watchers[conn];
  V.remotePush(true);
};
V.remoteState = function () {
  var p = V.player, it = V.watch.it;
  if (!it || !p) return { idle: true, profile: S.profile && S.profile.name, page: document.body.dataset.page || '', field: V.typeField() };
  var tr = p.started ? p._tracks() : {};
  var label = function (x) { return x ? { value: x.value, items: x.items.map(function (i) { return i.label; }), on: x.items.findIndex(function (i) { return i.on; }) } : null; };
  var show = it.t === 'episode' ? V.showOf(it) : null;
  var nn = it.t === 'live' || it.t === 'radio' ? V.epg.nowNext(it) : {};
  return {
    k: it.t === 'catchup' ? it.catchupOf : it.k, t: it.t, n: show ? show.n : it.n, sub: it.t === 'episode' ? V.epLabel(it) + (it.et ? ' · ' + it.et : '') : nn.now ? nn.now.t : it.ev || '',
    i: it.i || (show && show.i) || '', no: it.no || 0, pos: p.started ? Math.round(p.position) : 0, dur: Math.round(p.duration || 0), vod: !!p.vod, paused: p.video.paused, started: !!p.started,
    vol: Math.round(p.video.volume * 100) / 100, muted: p.video.muted, subs: label(tr.subs), audio: label(tr.audio), next: it.t === 'episode' && !!V.nextEpisode(it), prev: it.t === 'episode' && !!(V.prevEpisode && V.prevEpisode(it)),
    msg: V.$('.vp-msg', p.host).hidden ? '' : (V.$('.vp-msg .t', p.host) || {}).textContent || '',
    // (3.2.0: what the screen offers, to be pressed on the phone: the message's buttons, Skip intro, and a box to type in.)
    acts: V.$('.vp-msg', p.host).hidden ? [] : V.$$('.vp-msg .btn', p.host).slice(0, 4).map(function (b) { return (b.textContent || '').trim().slice(0, 40); }),
    party: V.party && V.party.others ? V.party.others() || undefined : undefined,
    skip: (function (b) { return b && !b.hidden ? (b.textContent || '').trim().slice(0, 40) : ''; })(V.$('.vp-skip', p.host)), field: V.typeField(), sk: it.sk || undefined, rate: p.video.playbackRate || 1, small: !!V.watch.mini,
    sleep: V.sleepLeft ? Math.ceil(V.sleepLeft() / 60000) : 0, profile: S.profile && S.profile.name,
  };
};
V.remotePush = V.throttle(function () {
  var now = Date.now(), to = [];
  Object.keys(V.remote.watchers).forEach(function (c) { if (V.remote.watchers[c] > now) to.push(c); else delete V.remote.watchers[c]; });
  if (!to.length || !S.conn) return;
  V.api('/api/devices/state', { body: { conn: S.conn, to: to, state: V.remoteState() } }).catch(function () {});
}, 700);
setInterval(function () { if (Object.keys(V.remote.watchers).length) V.remotePush(); }, 2000);
V.on('playing', function () { V.remotePush(); });
V.on('stopped', function () { V.remotePush(); });
// (Into a box to type in, or out of it: the phone's keyboard is offered for it.)
document.addEventListener('focusin', function (e) { if (Object.keys(V.remote.watchers).length && (V.typeBox() || V.remote.boxed)) { V.remote.boxed = !!V.typeBox(); V.remotePush(); } });

/** "?": the keyboard shortcuts (the player's while watching). */
V.keyHelp = function (inPlayer, live) { // inPlayer: true, false or 'all'
  if (V.$('dialog.keys-dlg')) return;
  var row = function (keys, what) { return '<tr><td>' + keys.map(function (x) { return '<kbd>' + V.esc(x) + '</kbd>'; }).join(' ') + '</td><td>' + V.esc(what) + '</td></tr>'; };
  var player = [
    row([V.t('Space'), 'K'], V.t('Play / pause')),
    row(['←', '→'], V.t('Back {skipLen} s / forward {skipLen2} s (held down: faster; with Shift: 60 s)', { skipLen: V.skipLen('back'), skipLen2: V.skipLen('fwd') })),
    row([V.t('Drag')], V.t('On the timeline: move away from the bar while dragging for finer steps (½, ¼, ⅒)')),
    row([V.t('Wheel')], V.t('Over the timeline: 5 s a notch (with Shift: 1 s)')),
    row(['J', 'L'], V.t('Back {skipLen} s / forward {skipLen2} s', { skipLen: V.skipLen('back'), skipLen2: V.skipLen('fwd') })),
    row(['↑', '↓'], live ? V.t('Change channel') : V.t('Volume')),
    row(['F', V.t('Double click')], V.t('Full screen')), row(['M'], V.t('Mute')), row(['P'], V.t('Picture-in-picture')), row(['U'], V.t('Hide the controls')),
    row(['C'], V.t('Subtitles on / off')), row(['A'], V.t('Next audio track')),
    row(live ? ['Shift+G', 'H'] : ['G', 'H'], V.t('Subtitles 0.1 s earlier / later')),
  ];
  var liveRows = [row(['0–9'], V.t('Go to channel number')), row(['X'], V.t('Previous channel')), row(['G'], V.t('TV guide')), row(['I'], V.t('What’s on'))];
  var vodRows = [row(['S'], V.t('Skip intro or credits')), row(['N'], V.t('Next episode')), row(['B'], V.t('Bookmark this moment')), row([',', '.'], V.t('Frame by frame (paused)')), row(['<', '>'], V.t('Slower / faster')), row(['I'], live === undefined ? V.t('Playback details (live TV: what’s on)') : V.t('Playback details'))];
  var all = inPlayer === 'all';
  if (all) { player[5] = row(['↑', '↓'], V.t('Volume (live TV: change channel)')); player[player.length - 1] = row(['G', 'H'], V.t('Subtitles 0.1 s earlier / later (live TV: Shift+G, H)')); player = player.concat(vodRows, liveRows.slice(0, 3)); }
  else player = player.concat(live ? liveRows : vodRows);
  player.push(row(['Esc'], V.t('Small player / close')));
  var app = [row(['/'], V.t('Search')), row([/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl', 'K'], V.t('Quick launcher: pages, settings, channels, actions')), row(['←', '↑', '→', '↓'], V.t('Move around (remote or keyboard)')), row([V.t('Enter')], V.t('Open / play')), row([V.t('Menu')], V.t('Options for the highlighted poster or channel')), row(['Esc', V.t('Back')], V.t('Go back / close')), row(['?'], V.t('This list'))];
  // (On a TV the remote comes first: the keyboard's keys were all there was, and the remote a line under them.)
  var remote = V.tvMode ? '<h3>' + V.t('With the remote') + '</h3><table class="kb-table">' + [
    row(['←', '↑', '→', '↓'], V.t('Move around; while watching, ← and → go back and forward (held down: faster)')),
    row([V.t('OK')], V.t('Open; while watching, pause')), row([V.t('Back')], V.t('Go back / close')),
    row([V.t('Channel') + ' +/−', '0–9'], V.t('Change channel on live TV')), row([V.t('OK, held'), V.t('Menu')], V.t('Options for the highlighted poster or channel')),
    row([V.t('OK, held on Search')], V.t('Quick launcher: pages, settings, channels, actions')), row([V.t('Coloured buttons')], V.t('What you choose in Settings → TV and remote')),
  ].join('') + '</table><h3>' + V.t('With a keyboard') + '</h3>' : '';
  V.dialog({
    title: V.tvMode ? V.t('Buttons and keys') : V.t('Keyboard shortcuts'), cls: 'keys-dlg',
    body: remote + (inPlayer ? '<h3>' + V.t('While watching') + '</h3><table class="kb-table">' + player.join('') + '</table><h3>' + V.t('Everywhere') + '</h3>' : '') + '<table class="kb-table">' + app.join('') + '</table>' +
      (inPlayer ? '' : '<p class="dim">' + V.t('Press ? while something is playing to see the player’s keys.') + '</p>') +
      (all && !V.tvMode ? '<p class="dim small">' + V.t('On a TV remote, the arrow keys move around, OK selects and Back goes back. Hold OK on a title, an episode or a channel for its options, and on Search for the quick launcher. Channel up/down and the number keys work while watching live TV. Choose what the coloured buttons do in Settings → TV and remote.') + '</p>' : ''),
    actions: [{ label: V.t('Close'), primary: true }],
  });
};
document.addEventListener('keydown', function (e) {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || !S.profile) return;
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  var layer = V.$('#player-layer');
  if (layer && !layer.hidden && !(V.watch && V.watch.mini)) return; // (the player's own handler shows its keys)
  e.preventDefault();
  V.keyHelp(false);
});
