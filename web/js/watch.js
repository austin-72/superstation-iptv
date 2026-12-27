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
V.warmPlay = function (it, next) {
  // (Without ffmpeg there's nothing to look inside ahead; what plays next can still be fetched ahead by the relay.)
  if (!it || (it.t !== 'movie' && it.t !== 'episode') || warmed[it.k] || !S.settings || !(S.settings.ffmpeg || (next && V.relayOn && V.relayOn()))) return;
  clearTimeout(next ? warmNextT : warmT);
  var tm = setTimeout(function () {
    if (!next && V.watch && V.watch.it) return;
    if (!V.entry(it.k)) return;
    warmed[it.k] = 1;
    V.api('/api/play/sources', { body: { k: it.k } }).then(function (r) {
      var first = r && r.sources && r.sources[0];
      if (!first || (!next && V.watch && V.watch.it)) return;
      return V.api('/api/play/warm', { body: { k: it.k, alt: first.alt, next: next ? true : undefined } }).then(function (w) {
        if (w && !w.ok && (w.why === 'soon' || w.why === 'busy')) delete warmed[it.k]; // (not this time: it may be asked again)
      });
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
  // (Episodes fetched on demand live only in the server's memory; after a server restart it reads the series again
  // itself when the player asks for one — the series goes along with the player's calls: core.js, server.js itemAsync.
  // This used to be a separate check before every first episode of a series.)
  var p = V.progressOf(it.k);
  var startAt = opts.startAt;
  if (startAt === undefined) startAt = p && !p.w && p.p > 20 && (it.t === 'movie' || it.t === 'episode') ? Math.max(0, p.p - 5) : 0;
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
  V.player.load(it, { startAt: startAt, alt: Number.isInteger(opts.alt) ? opts.alt : undefined, share: pc && pc.share && it.t !== 'catchup' ? pc.id : undefined });
  V.watch.upnextDismissed = false;
  V.watch.skipped = {};
  // (An episode whose series' episodes are still on their way: the button's there already — see p.onNext.)
  var shw = it.t === 'episode' ? V.showOf(it) : null;
  V.$('[data-a=next]', V.player.host).hidden = !V.upNext(it) && !(shw && !shw._eps);
  V.$('[data-a=episodes]', V.player.host).hidden = it.t !== 'episode';
  V.$('[data-a=channels]', V.player.host).hidden = !(it.t === 'live' || it.t === 'radio' || it.t === 'catchup');
  V.$('[data-a=bookmark]', V.player.host).hidden = !(it.t === 'movie' || it.t === 'episode');
  V.$('[data-a=party]', V.player.host).hidden = !S.settings.allowParties || it.t === 'catchup';
  V.relayout(); // (where each control sits, for this kind of title on this screen: playerlayout.js)
  V.closeSide();
  if (it.t === 'live' || it.t === 'radio') V.showLiveCard(true);
  V.rt.presence({ k: it.t === 'catchup' ? it.catchupOf : it.k, n: it.n, pos: startAt });
  if (!opts.party && V.party && V.party.current && V.party.current.k !== it.k && !opts.fromParty) V.party.changeItem(it);
  if (!opts.mini) setTimeout(function () { V.player.el.focus(); }, 50);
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
  V._playSeq = (V._playSeq || 0) + 1; // (a Play still waiting for its address is off)
  if (V.party && V.party.current) V.party.leave();
  V.player.stop();
  V.$('#player-layer').hidden = true;
  document.body.classList.remove('watching', 'mini-playing', 'docked');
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

V.setMini = function (on) {
  V.watch.mini = !!on;
  var layer = V.$('#player-layer');
  // (Not small, on a phone held upright: the video at the top and its page below it, as on YouTube — see V.dockable.)
  var dock = !on && !layer.hidden && V.dockable(V.watch.it);
  var was = !!V.watch.dock;
  V.watch.dock = dock;
  layer.classList.toggle('mini', !!on);
  layer.classList.toggle('dock', dock);
  document.body.classList.toggle('mini-playing', !!on && !layer.hidden);
  document.body.classList.toggle('docked', dock);
  document.body.classList.toggle('watching', !on && !dock && !layer.hidden);
  if (on) V.leaveFullscreen();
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
/** The page that goes below the video: the film's or series' page, or the channel's. */
V.dockPageOf = function (it) {
  if (it.t === 'live' || it.t === 'radio') return '#/channel/' + encodeURIComponent(it.k);
  var sh = it.t === 'episode' ? V.showOf(it) : null;
  return '#/title/' + encodeURIComponent(sh ? sh.k : it.k);
};
/** Is r (a route) the page of what's playing? (A series' page for any of its episodes.) */
V.onDockPage = function (r) {
  var it = V.watch.it;
  if (!it || !r) return false;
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
V.showLiveCard = function (auto) {
  var it = V.watch.it;
  var box = V.$('.vp-live', V.player.host);
  if (!it || (it.t !== 'live' && it.t !== 'radio')) { box.hidden = true; return; }
  var nn = V.epg.nowNext(it);
  var pct = nn.now ? V.clamp((Date.now() - nn.now.s) / (nn.now.e - nn.now.s), 0, 1) : 0;
  box.innerHTML = '<div class="lc-logo">' + V.art(it.i, it.n, 'art') + '</div><div class="lc-body"><div class="lc-ch"><b class="num">' + (it.no || '') + '</b> ' + V.esc(it.n) + '</div>' +
    (nn.now ? '<div class="lc-now">' + V.esc(nn.now.t) + '</div><div class="lc-time">' + V.fmtClock(nn.now.s) + ' – ' + V.fmtClock(nn.now.e) + ' · ' + V.fmtLeft((nn.now.e - Date.now()) / 1000) + '</div><div class="bar"><i style="width:' + pct * 100 + '%"></i></div>' : '<div class="lc-now dim">' + V.t('No guide information') + '</div>') +
    (nn.next ? '<div class="lc-next">' + V.t('Next {s} ·', { s: V.fmtClock(nn.next.s) }) + ' ' + V.esc(nn.next.t) + '</div>' : '') + '</div>' +
    (V.catchup.available(it) && nn.now ? '<button class="btn sm" data-a="restart">' + V.icon('restart') + ' ' + V.t('Start over') + '</button>' : '');
  box.hidden = false;
  clearTimeout(V.watch.liveT);
  V.watch.liveT = setTimeout(function () { box.hidden = true; }, auto ? 6000 : 8000);
};

V.zap = function (dir) {
  var it = V.watch.it;
  var list = V.watch.list || S.live;
  if (!it || !list.length) return;
  var cur = it.t === 'catchup' ? V.entry(it.catchupOf) : it;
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
V.zapTo = function (num) {
  var list = V.watch.list && V.watch.list[0] && V.watch.list[0].t === 'radio' ? V.watch.list : S.live;
  var hit = list.filter(function (c) { return c.no === num; })[0] || S.live.filter(function (c) { return c.no === num; })[0];
  if (hit) V.play(hit); else V.player.osd(V.t('No channel {num}', { num: num }), 1500);
};
V.previousChannel = function () { if (V.watch.lastChannel) V.play(V.watch.lastChannel); };

// ---------------------------------------------------------------- skip intro / credits & up next
V.watchTick = function (pos, tot) {
  var p = V.player, it = V.watch.it;
  if (!it || !p.vod) return;
  var skip = V.$('.vp-skip', p.host);
  var m = p.markers;
  var showSkip = null;
  if (m && m.intro && pos >= m.intro.start - 0.5 && pos < m.intro.end - 1.5) showSkip = { kind: 'intro', to: m.intro.end, label: V.t('Skip intro') };
  if (m && m.credits && pos >= m.credits.start && pos < m.credits.end - 2) {
    var nx = V.upNext(it);
    showSkip = { kind: 'credits', to: m.credits.end, label: nx ? (nx.queued ? V.t('Play next') : V.t('Next episode')) : V.t('Skip credits'), next: nx };
  }
  if (showSkip && !V.watch.skipped[showSkip.kind]) {
    var auto = showSkip.kind === 'intro' ? V.pref('autoSkipIntro') : V.pref('autoSkipCredits');
    if (auto) { V.watch.skipped[showSkip.kind] = true; doSkip(showSkip); return; }
    if (skip.hidden || skip.dataset.kind !== showSkip.kind) {
      skip.hidden = false; skip.dataset.kind = showSkip.kind;
      skip.innerHTML = V.icon(showSkip.next ? 'skipnext' : 'ff') + '<span>' + showSkip.label + '</span>';
      skip.onclick = function (e) { e.stopPropagation(); V.watch.skipped[showSkip.kind] = true; V.watch.skipped.byUser = true; V.stillHere(); skip.hidden = true; doSkip(showSkip); };
      if (V.device.tv) skip.focus();
    }
  } else if (!skip.hidden) skip.hidden = true;

  // Up next: in the last 25 s of an episode (or when credits start) — or of a film when something is queued.
  if ((it.t === 'episode' || (it.t === 'movie' && V.upNext(it))) && tot > 60 && !V.watch.upnextDismissed && !V.watch.mych && V.pref('autoplayNext') !== false) {
    var startAt = m && m.credits ? m.credits.start : tot - 25;
    // (The next one starts when this one ends: with credits marked, "Play in 15 s" stood still for a minute or more. 3.0.10)
    if (pos >= startAt && pos < tot) V.showUpNext(Math.ceil((tot - pos) / (p.video.playbackRate || 1)));
    else { var un = V.$('.vp-upnext', p.host); if (un && !un.hidden && pos < startAt) un.hidden = true; } // (sought back)
  }
  function doSkip(s) {
    if (s.next) { if (V.watch.skipped.byUser) V.playUpNext(s.next); else V.autoNext(s.next); return; }
    p.seek(s.to);
  }
};

/** What plays after this: the next thing in the viewer's queue (playqueue.js), else the next episode. */
V.upNext = function (it) {
  if (!it || (it.t !== 'episode' && it.t !== 'movie')) return null;
  return (V.queue && V.queue.after(it)) || (it.t === 'episode' ? V.nextEpisode(it) : null);
};
V.playUpNext = function (nx) { if (nx && nx.queued && V.queue) V.queue.play(nx); else if (nx) V.play(nx, { startAt: 0 }); };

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
      if (b.dataset.un === 'play') V.playUpNext(nx); else { V.watch.upnextDismissed = true; box.hidden = true; }
    };
    if (V.device.tv) V.$('[data-un=play]', box).focus();
  }
  var c = V.$('.un-c', box);
  if (c) c.textContent = secs > 60 ? V.t('Play now') : V.t('Play in {max} s', { max: Math.max(0, secs) });
};

/** o.sure: whether there's a next episode has been looked up (V.lastOne). o.failed: it couldn't be. */
V.onEnded = function (o) {
  var it = V.watch.it;
  o = o && (o.sure || o.failed) ? o : {}; // (the player calls it with itself)
  if (V._sleepAt === -1) { V._sleepAt = 0; V.toast(V.t('Sleep timer: stopped')); return; }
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
  // Closed from inside (a remote's Back, its ×): back to the button that opened it, as the settings menu does.
  if (had && b && !b.hidden) { V.player._wake(); b.focus(); if (V.player._ptr) V.player._keysBack(); }
};
V.openSide = function (kind) {
  var side = V.$('.vp-side', V.player.host);
  if (V.watch.side === kind) return V.closeSide();
  V.watch.side = kind;
  side.hidden = false;
  var it = V.watch.it;
  var head = function (t) { return '<header><h3>' + V.esc(t) + '</h3><button class="pbtn" data-side-x aria-label="' + V.t('Close') + '">' + V.icon('x') + '</button></header>'; };
  side.onclick = function (e) { if (e.target.closest('[data-side-x]')) { e.stopPropagation(); V.closeSide(); } };
  if (kind === 'episodes') {
    var show = V.showOf(it);
    side.innerHTML = head(show ? show.n : V.t('Episodes')) + '<div class="side-list"><div class="spinner"></div></div>';
    V.loadEpisodes(show).then(function (eps) {
      var list = V.$('.side-list', side);
      if (!list) return;
      list.innerHTML = eps.map(function (e) { var pct = V.pctOf(e.k); return '<button class="side-ep' + (e.k === it.k ? ' on' : '') + '" data-k="' + V.esc(e.k) + '"><span class="num">' + V.esc(V.epLabel(e)) + '</span><span class="truncate">' + V.esc(e.et || e.n) + '</span>' + (pct ? '<i class="bar"><b style="width:' + pct * 100 + '%"></b></i>' : '') + '</button>'; }).join('');
      list.onclick = function (ev) { var b = ev.target.closest('[data-k]'); if (b) { ev.stopPropagation(); V.play(V.entry(b.dataset.k)); } };
      var on = V.$('.on', list); if (on) on.scrollIntoView({ block: 'center' });
      var f = on || V.$('button', list); if (f) f.focus();
    }).catch(function (e) {
      V.fail(e);
      // (The panel went on "loading" for good. 3.0.10)
      var l = V.watch.side === 'episodes' && V.watch.it === it && V.$('.side-list', side);
      if (!l) return;
      l.innerHTML = '<p class="dim">' + V.esc(V.tm((e && e.message) || '')) + '</p><button class="btn sm">' + V.t('Try again') + '</button>';
      V.$('button', l).onclick = function (ev) { ev.stopPropagation(); V.watch.side = null; V.openSide('episodes'); };
    });
  } else if (kind === 'channels') {
    var list = V.watch.list || S.live;
    var cur = it.t === 'catchup' ? V.entry(it.catchupOf) : it;
    var ctype = cur && cur.t === 'radio' ? 'radio' : 'live';
    // Which channels: the list it was started from, or any of your groups (favourites, your lists, categories).
    var sideGroups = V.channelGroups ? V.channelGroups(ctype) : [];
    side.innerHTML = head(V.t('Channels')) + (sideGroups.length ? '<select class="input side-grp" aria-label="' + V.t('Channel group') + '"><option value="__now">' + (V.watch.list && V.watch.list !== S.live && V.watch.list !== S.radio ? V.t('The list you were watching') : V.t('All channels')) + '</option>' + V.groupOptions(sideGroups.slice(1).map(function (x) { return x.head ? x : { v: x.v, l: x.l, kind: x.kind }; }), null) + '</select>' : '') + '<input class="input side-filter" placeholder="' + V.t('Filter channels') + '" aria-label="' + V.t('Filter channels') + '"><div class="side-list"></div>';
    var sg = V.$('.side-grp', side);
    if (sg) sg.onchange = function () { list = sg.value === '__now' ? (V.watch.list || S.live) : V.channelsFor(sg.value, ctype); render(V.$('.side-filter', side).value); var f = !V.$('.side-list .on', side) && V.$('.side-list button', side); if (f) f.scrollIntoView({ block: 'nearest' }); };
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
    var on = V.$('.side-list .on', side); if (on) on.focus();
  } else if (kind === 'party') {
    if (V.party) V.party.renderSide(side, head);
  }
};

// ---------------------------------------------------------------- buttons, keys and gestures
V.initWatch = function () {
  var p = V.player = new V.Player(V.$('#player-host'));
  p.onEnded = V.onEnded;
  p.onTick = V.watchTick;
  p.onNext = function () {
    var cur = V.watch.it, nx = V.upNext(cur);
    if (nx) return V.playUpNext(nx);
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
  p.onTap = function () { V.showLiveCard(); };
  p.onSwipe = function (dir) { var it = V.watch.it; if (it && (it.t === 'live' || it.t === 'radio')) V.zap(dir === 'up' ? 1 : -1); };
  p.onCatchupSeek = function (ce, t) {
    // (Skipping ahead of what has loaded, in an archive that goes by the minute: the next minute when this one began
    // before where we are — 30 seconds ahead in a programme's first minute went back to its start.)
    var by = ce.cu && /^(xc|xtream)$/.test(ce.cu.type), m = by ? t - Math.floor(ce.prog.s / 1000 + t) % 60 : t;
    if (by && t > p.position && m <= p.position) t = Math.ceil(m) + 60;
    V.playCatchup(V.entry(ce.catchupOf), ce.prog, t);
  };
  p.onBackToLive = function (ce) { V.play(V.entry(ce.catchupOf)); };
  p.onPlaying = function () { if (V.watch.it && V.watch.it.t !== 'live') V.$('.vp-live', p.host).hidden = true; V.castButton(); };
  p.onButton = function (a, b) {
    var it = V.watch.it;
    // (On top of its page: Back makes it the small player, as YouTube's arrow does. Closed from there.)
    if (a === 'back' && V.watch.dock) V.setMini(true);
    else if (a === 'back') { if (V.watch.mini) V.closePlayer(); else if (V.party && V.party.current) V.party.leaveConfirm(); else V.closePlayer(); }
    else if (a === 'mini') V.setMini(!V.watch.mini);
    else if (a === 'next') p.onNext();
    else if (a === 'episodes') V.openSide('episodes');
    else if (a === 'channels') V.openSide('channels');
    else if (a === 'party') { if (V.party && V.party.current) V.openSide('party'); else V.party.startDialog(it); }
    else if (a === 'bookmark') V.bookmarkNow();
    else if (a === 'cast') V.cast(b);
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
  var tuneNum = function () {
    clearTimeout(numT);
    V.$('.vp-zap', p.host).hidden = true; var n = +numBuf; numBuf = '';
    // (Closed, made small or no longer live TV in the 1.3 s since the digits: they're dropped — this used to open
    // the channel full screen again just after Back had closed the player.)
    var it2 = V.watch.it;
    if (V.$('#player-layer').hidden || V.watch.mini || !it2 || !(it2.t === 'live' || it2.t === 'radio' || it2.t === 'catchup')) return;
    V.zapTo(n);
  };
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
    // On a TV, Up/Down on the seek bar move to the buttons above/below it (not the volume).
    if (V.tvMode && (k === 'ArrowUp' || k === 'ArrowDown') && e.target.closest('.vp-seek')) return;
    // Held down, these count once: Back closed the menu, the buttons and the player in one go, Play/Pause (OK on the
    // picture) flickered between the two, and "1" typed 111. (3.0.10. Skipping, volume and channels do repeat.)
    if (e.repeat && (/^([\dkfmcaipbnsxuU? ]|Escape|Backspace|BrowserBack|GoBack|MediaPlayPause|ContextMenu|Info)$/.test(k) || e.keyCode === 10009 || e.keyCode === 461 || (k === 'Enter' && e.target === p.el))) { e.preventDefault(); return; }
    var inMenu = e.target.closest('.vp-menu, .vp-side, .vp-msg, .vp-upnext, .vp-end, .vp-ctrl button, .vp-top button, .vp-center button, .vp-live button, .vp-skip');
    var handled = true;
    // OK or Enter after a channel number: that channel now, as on any TV. (It paused the one playing, or brought the
    // buttons up, and the channel changed 1.3 seconds later all the same.)
    if (numBuf && k === 'Enter') { e.preventDefault(); tuneNum(); return; }
    // TV remotes: from the picture, OK (while the buttons are hidden) or Down (films) brings up the buttons with Play
    // focused, so the subtitle and settings menus can be reached with the arrows; Menu opens the settings menu;
    // Back from the buttons hides them again (a second Back leaves the player as before).
    if (V.tvMode) {
      var onPic = !e.target.closest('.vp-ctrl, .vp-top, .vp-center, .vp-live, .vp-skip, .vp-upnext, .vp-msg, .vp-menu, .vp-side, .vp-end');
      var focusPlay = function () { p._wake(true); var pb = V.$('.vz [data-a=play]', p.host); if (pb) pb.focus(); };
      var back = k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461;
      if (onPic && k === 'Enter' && p.el.classList.contains('idle')) { e.preventDefault(); focusPlay(); return; }
      if (onPic && k === 'ArrowDown' && !live) { e.preventDefault(); focusPlay(); return; }
      if (k === 'ContextMenu' || e.keyCode === 93) { e.preventDefault(); var g = V.$('[data-a=gear]', p.host); if (g) { p._wake(true); g.click(); var first = V.$('.vp-menu .mi', p.host); if (first) first.focus(); } return; }
      if (back && e.target.closest('.vp-ctrl, .vp-top, .vp-center, .vp-live') && V.$('.vp-menu', p.host).hidden && !V.watch.side) { e.preventDefault(); var vp = V.$('.vp', p.host) || p.el; try { vp.focus(); } catch (x) {} p.el.classList.add('idle'); return; }
    }
    if (k === 'Info' || e.keyCode === 457) k = 'i';
    if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461) {
      if (!V.$('.vp-menu', p.host).hidden) p._menuBack(); // (in a setting's choices: back to the settings first)
      else if (V.watch.side) V.closeSide();
      else if (document.fullscreenElement || document.webkitFullscreenElement) V.leaveFullscreen();
      else V.setMini(true);
    } else if (/^\d$/.test(k) && live) {
      // (Up to 6 digits: with several providers the channel numbers go past 9999, and "12345" went to channel 2345.)
      numBuf = (numBuf + k).slice(-6);
      var z = V.$('.vp-zap', p.host); z.hidden = false; z.textContent = numBuf;
      clearTimeout(numT);
      numT = setTimeout(tuneNum, 1300);
    } else if (inMenu && (k === 'Enter' || k === ' ' || k.indexOf('Arrow') === 0)) handled = false;
    else if (k === ' ' || k === 'k' || k === 'MediaPlayPause' || k === 'Enter' && e.target === p.el) p.togglePlay();
    else if (k === 'MediaPlay') { if (p.video.paused) p.togglePlay(); }
    else if (k === 'MediaPause') { if (!p.video.paused) p.togglePlay(); }
    else if (k === 'f') p.toggleFullscreen();
    else if (k === 'm') p.toggleMute();
    else if (k === 'c') p.toggleSubs();
    else if (k === 'a') p.cycleAudio();
    else if (k === 'i') { if (live) V.showLiveCard(); else p.toggleStats(); }
    else if (k === 'p') p.togglePip();
    else if (k === 'b' && it && p.vod) V.bookmarkNow();
    else if (k === 'n' && it && V.upNext(it)) p.onNext();
    else if (k === 's') { var sb = V.$('.vp-skip', p.host); if (!sb.hidden) sb.click(); }
    else if (k === 'j' || k === 'MediaRewind') p.skip(-V.skipLen('back'));
    else if (k === 'l' || k === 'MediaFastForward') p.skip(V.skipLen('fwd'));
    else if (k === ',') p.step(-1);
    else if (k === '.') p.step(1);
    else if (k === '<' && p.vod) p.setRate(Math.max(0.25, Math.round((p.video.playbackRate - 0.25) * 4) / 4));
    else if (k === '>' && p.vod) p.setRate(Math.min(3, Math.round((p.video.playbackRate + 0.25) * 4) / 4));
    else if (k === 'ArrowLeft') p.skip(e.shiftKey ? -60 : -V.skipLen('back'));
    else if (k === 'ArrowRight') p.skip(e.shiftKey ? 60 : V.skipLen('fwd'));
    else if ((k === 'ArrowUp' || k === 'ChannelUp' || k === 'PageUp') && live) V.zap(-1);
    else if ((k === 'ArrowDown' || k === 'ChannelDown' || k === 'PageDown') && live) V.zap(1);
    else if (k === 'ArrowUp' || k === 'ArrowDown') { p.setVolume(p.video.volume + (k === 'ArrowUp' ? 0.05 : -0.05)); p.osd(V.t('Volume {n}%', { n: Math.round(p.video.volume * 100) }), 900); }
    else if (k === 'u' || k === 'U') p.hideControls();
    else if (k === 'Tab') { handled = false; p._wake(); }
    else if (k === 'x' && live) V.previousChannel();
    // Subtitle timing, as in VLC (on live TV G opens the guide, so Shift+G there).
    else if ((k === 'g' && !live) || k === 'G') p.nudgeSubs(-0.1);
    else if (k === 'h' || k === 'H') p.nudgeSubs(0.1);
    else if (k === 'g' && live) V.router.go('#/guide');
    else if (k === '?') V.keyHelp(true, live);
    else handled = false;
    if (handled) { e.preventDefault(); p._wake(); }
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
    } else if (d.cmd === 'pause') { if (!p.video.paused) p.togglePlay(); } // (as the button does: a watch party hears of it)
    else if (d.cmd === 'resume') { if (p.video.paused) p.togglePlay(); }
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
    else if (d.cmd === 'nav') { V.router.go('#/' + d.to + (d.q ? '?q=' + encodeURIComponent(d.q) : '')); if (d.to === 'search' && !d.q) setTimeout(function () { var i = V.$('#view input[type=search]'); if (i) i.focus(); }, 300); }
    else if (d.cmd === 'zap' && live) V.zap(d.dir || 1);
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

V.playCatchup = function (it, prog, offset) {
  var ce = V.catchup.entryFor(it, prog, offset || 0);
  if (!ce) return V.toast(V.t('This channel’s archive address couldn’t be worked out.'), { error: true });
  V.play(ce, { startAt: ce.from || 0 });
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
          V.api('/api/markers/' + encodeURIComponent(it.k), { body: { kind: kind, start: x.start, end: x.end, dur: p.duration || 0, season: !!(season && season.checked) } }).then(function (res) { p.markers = res; p._drawMarks(); V.$('[data-v=' + kind + ']', d).textContent = fmt(res[kind]); V.toast(V.t('Saved')); }).catch(V.fail);
        } else V.$('[data-v=' + kind + ']', d).textContent = fmt(x);
      });
    },
  });
};

V.subtitleStyleDialog = function () {
  var st = Object.assign({}, V.pref('subStyle'));
  var opt = function (k, list) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(st[k]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(''); };
  V.dialog({
    title: V.t('Subtitle style'),
    body: '<div class="sub-preview"><span>' + V.t('This is how subtitles will look.') + '</span></div><div class="grid2">' +
      '<label class="field"><span>' + V.t('Size') + '</span><select class="input" data-k="size">' + opt('size', [[75, V.t('Small')], [100, V.t('Normal')], [130, V.t('Large')], [165, V.t('Extra large')], [200, V.t('Huge')]]) + '</select></label>' +
      '<label class="field"><span>' + V.t('Text colour') + '</span><select class="input" data-k="color">' + opt('color', [['#ffffff', V.t('White')], ['#ffeb3b', V.t('Yellow')], ['#00e5ff', V.t('Cyan')], ['#69f0ae', V.t('Green')], ['#000000', V.t('Black')]]) + '</select></label>' +
      '<label class="field"><span>' + V.t('Background') + '</span><select class="input" data-k="bg">' + opt('bg', [['rgba(0,0,0,0)', V.t('None')], ['rgba(0,0,0,0.4)', V.t('Light')], ['rgba(0,0,0,0.6)', V.t('Medium')], ['rgba(0,0,0,0.9)', V.t('Solid black')], ['rgba(255,255,255,0.85)', V.t('White')]]) + '</select></label>' +
      '<label class="field"><span>' + V.t('Edge') + '</span><select class="input" data-k="edge">' + opt('edge', [['shadow', V.t('Drop shadow')], ['outline', V.t('Outline')], ['raised', V.t('Raised')], ['none', V.t('None')]]) + '</select></label>' +
      '<label class="field"><span>' + V.t('Font') + '</span><select class="input" data-k="font">' + opt('font', [['sans', 'Sans-serif'], ['serif', V.t('Serif')], ['mono', V.t('Monospace')], ['casual', V.t('Casual')]]) + '</select></label></div>',
    actions: [{ label: V.t('Reset'), fn: function () { V.setPref('subStyle', { size: 100, color: '#ffffff', bg: 'rgba(0,0,0,0.6)', edge: 'shadow', font: 'sans', pos: 0 }); } }, { label: V.t('Done'), primary: true }],
    onOpen: function (d) {
      var prev = V.$('.sub-preview span', d);
      var paint = function () { var edge = { shadow: '0 2px 4px rgba(0,0,0,.9)', outline: '-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000', raised: '1px 1px 0 #000,2px 2px 0 #000', none: 'none' }[st.edge]; prev.style.cssText = 'font-size:' + (st.size / 100 * 1.3) + 'em;color:' + st.color + ';background:' + st.bg + ';text-shadow:' + edge + ';font-family:' + ({ sans: 'system-ui', serif: 'Georgia,serif', mono: 'monospace', casual: '"Comic Sans MS",cursive' }[st.font]); };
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
  b.hidden = !can && !(S.devices && S.devices.length);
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
    if (others.length) { items.push({ sep: true }); items.push({ header: V.t('Play on another device') }); }
    others.forEach(function (d) { items.push({ label: d.name, icon: 'devices', hint: d.playing ? V.t('Playing {n}', { n: d.playing.n }) : V.t('Idle'), fn: function () { V.api('/api/devices/' + d.conn + '/command', { body: { cmd: 'play', k: it.t === 'catchup' ? it.catchupOf : it.k, sk: it.sk || undefined, pos: p.vod && it.t !== 'catchup' ? p._seekFrom() : 0 } }).then(function () { p.video.pause(); V.toast(V.t('Playing on {name}', { name: d.name })); }).catch(V.fail); } }); });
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
/**
 * Start the next episode on its own — unless that's been happening for a while with nobody around: three episodes and an
 * hour and a half. (3.1.1: three were enough, so a series of seven minutes an episode stopped every twenty minutes. Three
 * still are while the page isn't on the screen.)
 */
V.autoNext = function (nx) {
  V.watch.auto++;
  if (V.watch.auto >= 3 && (document.hidden || Date.now() - V.watch.lastTouch > 90 * 60e3) && V.pref('stillWatching') !== false && !V.ls.session('noStillWatching')) return V.askStillWatching(function () { V.playUpNext(nx); });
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
setInterval(function () {
  var it = V.watch.it, p = V.player;
  if (!it || !p || !p.started || p.video.paused || p.vod || V.pref('stillWatching') === false || V.ls.session('noStillWatching')) return;
  if (Date.now() - V.watch.lastTouch > 4 * 3600e3) V.askStillWatching(function () { p.video.play().catch(function () {}); });
}, 60e3);

// ---------------------------------------------------------------- phone remote: tell the phones controlling this device what's on
V.remote = { watchers: {} }; // conn → expiry
V.remoteWatch = function (conn, on) {
  if (!conn) return;
  if (on) V.remote.watchers[conn] = Date.now() + 30e3; else delete V.remote.watchers[conn];
  V.remotePush(true);
};
V.remoteState = function () {
  var p = V.player, it = V.watch.it;
  if (!it || !p) return { idle: true, profile: S.profile && S.profile.name };
  var tr = p.started ? p._tracks() : {};
  var label = function (x) { return x ? { value: x.value, items: x.items.map(function (i) { return i.label; }), on: x.items.findIndex(function (i) { return i.on; }) } : null; };
  var show = it.t === 'episode' ? V.showOf(it) : null;
  var nn = it.t === 'live' || it.t === 'radio' ? V.epg.nowNext(it) : {};
  return {
    k: it.t === 'catchup' ? it.catchupOf : it.k, t: it.t, n: show ? show.n : it.n, sub: it.t === 'episode' ? V.epLabel(it) + (it.et ? ' · ' + it.et : '') : nn.now ? nn.now.t : it.ev || '',
    i: it.i || (show && show.i) || '', no: it.no || 0, pos: p.started ? Math.round(p.position) : 0, dur: Math.round(p.duration || 0), vod: !!p.vod, paused: p.video.paused, started: !!p.started,
    vol: Math.round(p.video.volume * 100) / 100, muted: p.video.muted, subs: label(tr.subs), audio: label(tr.audio), next: it.t === 'episode' && !!V.nextEpisode(it), prev: it.t === 'episode' && !!(V.prevEpisode && V.prevEpisode(it)),
    msg: V.$('.vp-msg', p.host).hidden ? '' : (V.$('.vp-msg .t', p.host) || {}).textContent || '', sleep: V.sleepLeft ? Math.ceil(V.sleepLeft() / 60000) : 0, profile: S.profile && S.profile.name,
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

/** "?": the keyboard shortcuts (the player's while watching). */
V.keyHelp = function (inPlayer, live) { // inPlayer: true, false or 'all'
  if (V.$('dialog.keys-dlg')) return;
  var row = function (keys, what) { return '<tr><td>' + keys.map(function (x) { return '<kbd>' + V.esc(x) + '</kbd>'; }).join(' ') + '</td><td>' + V.esc(what) + '</td></tr>'; };
  var player = [
    row([V.t('Space'), 'K'], V.t('Play / pause')),
    row(['←', '→'], V.t('Back {skipLen} s / forward {skipLen2} s (with Shift: 60 s)', { skipLen: V.skipLen('back'), skipLen2: V.skipLen('fwd') })),
    row([V.t('Drag')], V.t('On the timeline: move away from the bar while dragging for finer steps (½, ¼, ⅒)')),
    row([V.t('Wheel')], V.t('Over the timeline: 5 s a notch (with Shift: 1 s)')),
    row(['J', 'L'], V.t('Back {skipLen} s / forward {skipLen2} s', { skipLen: V.skipLen('back'), skipLen2: V.skipLen('fwd') })),
    row(['↑', '↓'], live ? V.t('Change channel') : V.t('Volume')),
    row(['F'], V.t('Full screen')), row(['M'], V.t('Mute')), row(['P'], 'Picture-in-picture'), row(['U'], V.t('Hide the controls')),
    row(['C'], V.t('Subtitles on / off')), row(['A'], V.t('Next audio track')),
    row(live ? ['Shift+G', 'H'] : ['G', 'H'], 'Subtitles 0.1 s earlier / later'),
  ];
  var liveRows = [row(['0–9'], V.t('Go to channel number')), row(['X'], V.t('Previous channel')), row(['G'], V.t('TV guide')), row(['I'], V.t('What’s on'))];
  var vodRows = [row(['S'], V.t('Skip intro or credits')), row(['N'], V.t('Next episode')), row(['B'], V.t('Bookmark this moment')), row([',', '.'], V.t('Frame by frame (paused)')), row(['<', '>'], V.t('Slower / faster')), row(['I'], live === undefined ? V.t('Playback details (live TV: what’s on)') : V.t('Playback details'))];
  var all = inPlayer === 'all';
  if (all) { player[3] = row(['↑', '↓'], V.t('Volume (live TV: change channel)')); player[player.length - 1] = row(['G', 'H'], 'Subtitles 0.1 s earlier / later (live TV: Shift+G, H)'); player = player.concat(vodRows, liveRows.slice(0, 3)); }
  else player = player.concat(live ? liveRows : vodRows);
  player.push(row(['Esc'], V.t('Small player / close')));
  var app = [row(['/'], V.t('Search')), row([/Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl', 'K'], V.t('Quick launcher: pages, settings, channels, actions')), row(['←', '↑', '→', '↓'], V.t('Move around (remote or keyboard)')), row([V.t('Enter')], V.t('Open / play')), row([V.t('Menu')], V.t('Options for the highlighted poster or channel')), row(['Esc', V.t('Back')], V.t('Go back / close')), row(['?'], V.t('This list'))];
  V.dialog({
    title: V.t('Keyboard shortcuts'), cls: 'keys-dlg',
    body: (inPlayer ? '<h3>' + V.t('While watching') + '</h3><table class="kb-table">' + player.join('') + '</table><h3>' + V.t('Everywhere') + '</h3>' : '') + '<table class="kb-table">' + app.join('') + '</table>' +
      (inPlayer ? '' : '<p class="dim">' + V.t('Press ? while something is playing to see the player’s keys.') + '</p>') +
      (V.tvMode || all ? '<p class="dim small">' + V.t('On a TV remote, the arrow keys move around, OK selects and Back goes back. Channel up/down and the number keys work while watching live TV. Hold OK on Search for the quick launcher, and choose what the coloured buttons do in Settings → Remote and keyboard.') + '</p>' : ''),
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
