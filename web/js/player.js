/* The video player. Picks the right engine (hls.js, mpegts.js, Shaka for DASH, or the browser itself) and falls back
   automatically: direct to the provider → through the server → server conversion (ffmpeg) → backup streams. */
'use strict';

var PROTO = /^(rtmpt?e?s?|rtsps?|udp|rtp|srt|mmsh?|mmst|rtmfp):\/\//i;
V.guessKind = function (url, it) {
  if (/^local:/.test(url)) return 'local';
  if (/^file:/i.test(url)) return 'file';
  if (PROTO.test(url)) return 'proto';
  if (it && it.dash) return 'dash';
  var p = String(url).split(/[?#]/)[0].toLowerCase();
  var ext = (p.match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';
  if (ext === 'mpd') return 'dash';
  if (ext === 'm3u8' || ext === 'm3u') return 'hls';
  if (['ts', 'mts', 'm2ts'].indexOf(ext) >= 0) return 'ts';
  if (['mp4', 'm4v', 'webm', 'mov', 'ogv', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav'].indexOf(ext) >= 0) return 'native';
  if (['mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'divx', 'vob', '3gp', 'wma', 'asf', 'rm', 'rmvb', 'm2v', 'ogm'].indexOf(ext) >= 0) return 'ffmpeg';
  if (/\/hls\/|m3u8|\/playlist|manifest\(format=m3u8/.test(p)) return 'hls';
  if (/manifest\(format=mpd|\/dash\//.test(p)) return 'dash';
  return 'unknown';
};

/** How long the page has spent off screen so far (another app, the screen locked, a covered tab), in ms: a start that
    waited while nobody was looking is not a slow start. */
V.hiddenMs = (function () {
  var total = 0, since = document.hidden ? Date.now() : 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (!since) since = Date.now(); }
    else if (since) { total += Date.now() - since; since = 0; }
  });
  return function () {
    if (since && !document.hidden) { total += Date.now() - since; since = 0; } // (back without the browser saying so)
    return total + (since ? Date.now() - since : 0);
  };
})();

/** Video codecs this browser can decode, so the server only converts what it must. */
V.codecs = (function () {
  var c = null;
  var f = function () {
    if (c) return c;
    c = ['h264'];
    // (A PlayStation's browser says "probably" to HEVC and AV1 and then shows no picture: H.264 only there.)
    if (/PlayStation/i.test(navigator.userAgent)) return c;
    var MS = window.ManagedMediaSource || window.MediaSource;
    var v = document.createElement('video');
    var ok = function (t) { try { return (MS && MS.isTypeSupported(t)) || v.canPlayType(t) === 'probably'; } catch (e) { return false; } };
    // (Some browsers say they play HEVC and then show no picture: once that happened here, it's converted instead —
    // for two weeks, then tried again: a browser or graphics driver update often fixes it.)
    var noHevc = +V.ls.get('noHevc', 0);
    if (!(noHevc > 1e12 && Date.now() - noHevc < 14 * 86400e3) && (ok('video/mp4; codecs="hvc1.1.6.L93.B0"') || ok('video/mp4; codecs="hev1.1.6.L93.B0"'))) c.push('hevc');
    if (ok('video/mp4; codecs="av01.0.05M.08"')) c.push('av1');
    if (ok('video/webm; codecs="vp9"')) c.push('vp9');
    return c;
  };
  // (V._caps — what /api/play/sources is told — is made from this list: made again too, or the server went on being
  // told this device plays HEVC for the rest of the visit, and kept putting the HEVC copy that shows no picture first.)
  f.forget = function () { c = null; V._caps = null; };
  return f;
})();

/**
 * Pictures this device said it plays, and whose decoder then turned them down ("video decoder initialization failed": a
 * Windows PC with 4K HEVC). Each was tried three ways, the picture the same in all of them, before it was converted — 10 to
 * 20 seconds — and again with the next film. (3.1.2)
 * note: one that failed here (its format, size, 10-bit or not, and which title). rules: the kinds that failed with two titles
 * or more in the last two weeks — [{ c, s: from this size up, ten: 10-bit only }] — for the server, which has them converted, and
 * puts another copy first. (One film alone may be a broken file. A driver or browser update often mends it: asked again
 * after two weeks.)
 */
V.cantShow = (function () {
  var list = function () { var l = V.ls.get('cantShow', []); return (Array.isArray(l) ? l : []).filter(function (x) { return x && x.at > 1e12 && Date.now() - x.at < 14 * 86400e3; }); };
  return {
    note: function (c, w, h, pix, k) {
      c = { h265: 'hevc' }[c] || c;
      var s = Math.max(h || 0, Math.round((w || 0) * 9 / 16)), ten = /10/.test(pix || '');
      if (['h264', 'hevc', 'av1', 'vp9'].indexOf(c) < 0 || !s) return;
      var l = list().filter(function (x) { return !(x.k === k && x.c === c && x.s === s); });
      l.push({ c: c, s: s, ten: ten, k: k, at: Date.now() });
      V.ls.set('cantShow', l.slice(-12));
      V._caps = null; // (made again, with this in it)
      if (V.crumb) V.crumb('player', 'this device can’t show ' + c + ' ' + s + 'p' + (ten ? ' 10-bit' : '') + ', whatever it says');
    },
    rules: function () {
      var l = list(), out = [];
      l.forEach(function (f) {
        var ks = [];
        l.forEach(function (x) { if (x.c === f.c && f.s >= x.s * 0.9 && (!x.ten || f.ten) && ks.indexOf(x.k) < 0) ks.push(x.k); });
        if (ks.length > 1 && !out.some(function (o) { return o.c === f.c && o.s === f.s && o.ten === f.ten; })) out.push({ c: f.c, s: f.s, ten: f.ten });
      });
      return out.slice(0, 8);
    },
  };
})();
/**
 * Formats this device's own player was handed in a file of the provider's and couldn't play, and which the browser doesn't say
 * it plays either: a PlayStation and a film with Dolby sound. It takes the file, loads half a minute of it, and shows nothing.
 * Said to the server, which has the next one converted straight away instead of letting it try for 12 seconds. (Asked again
 * after a month.) note: what the server's conversion found inside the one that failed. (3.2.1)
 */
V.cantOwn = (function () {
  var list = function () { var l = V.ls.get('cantOwn', []); return (Array.isArray(l) ? l : []).filter(function (x) { return x && x.c && Date.now() - x.at < 30 * 86400e3; }); };
  return {
    note: function (vc, ac) {
      var caps = V._caps || (V._caps = V.playCaps()), l = list(), had = l.length;
      var no = function (c) { return c === 'ac3' || c === 'eac3' || c === 'hevc' || c === 'vp9' || c === 'av1' ? !caps[c] : ['dts', 'truehd', 'mp2', 'mpeg4', 'mpeg2video'].indexOf(c) >= 0; };
      [{ h265: 'hevc' }[vc] || vc, ac].forEach(function (c) {
        if (!c || !no(c)) return;
        l = l.filter(function (x) { return x.c !== c; });
        l.push({ c: c, at: Date.now() });
        if (V.crumb) V.crumb('player', 'this device’s own player can’t play ' + c + ': converted from now on');
      });
      if (l.length !== had) V._caps = null;
      V.ls.set('cantOwn', l);
    },
    list: function () { return list().map(function (x) { return x.c; }); },
  };
})();
/** Did this device's decoder turn the picture down? (Chrome's and Edge's words; another browser doesn't say.) */
var turnedDown = function (e) { return /video decoder initiali[sz]ation failed/i.test((e && e.detail && e.detail.msg) || ''); };

/**
 * The tallest picture this device decodes, per format ({ h264: 1080, … }; nothing for a format with no limit found):
 * asked of the browser once (MediaCapabilities) and kept for a week. A phone or stick whose decoder stops at 1080p
 * says so, and the server brings a 4K film down for it instead of sending something it can't show.
 */
V.decodeLimits = (function () {
  var memo = null, asked = false;
  var STEPS = [
    [2160, 3840, 20e6, { h264: 'avc1.640033', hevc: 'hvc1.1.6.L153.B0', av1: 'av01.0.12M.08', vp9: 'vp09.00.50.08' }],
    [1440, 2560, 12e6, { h264: 'avc1.640032', hevc: 'hvc1.1.6.L150.B0', av1: 'av01.0.12M.08', vp9: 'vp09.00.41.08' }],
    [1080, 1920, 8e6, { h264: 'avc1.640028', hevc: 'hvc1.1.6.L120.B0', av1: 'av01.0.08M.08', vp9: 'vp09.00.40.08' }],
    [720, 1280, 4e6, { h264: 'avc1.64001f', hevc: 'hvc1.1.6.L93.B0', av1: 'av01.0.05M.08', vp9: 'vp09.00.31.08' }],
  ];
  var f = function () {
    if (memo) return memo;
    var kept = V.ls.get('decLimits', null);
    if (kept && kept.ua === navigator.userAgent && Date.now() - kept.at < 7 * 86400e3 && kept.v) { memo = kept.v; return memo; }
    if (asked) return null;
    asked = true;
    var mc = navigator.mediaCapabilities;
    // (Not on TVs and consoles: their browsers' answers here aren't to be relied on, and they play as they always have.)
    if (!mc || !mc.decodingInfo || !window.Promise || (V.device && V.device.tv)) return null;
    var type = window.ManagedMediaSource || window.MediaSource ? 'media-source' : 'file';
    var ask = function (codec, i) {
      var st = STEPS[i];
      try {
        return mc.decodingInfo({ type: type, video: { contentType: 'video/mp4; codecs="' + st[3][codec] + '"', width: st[1], height: st[0], bitrate: st[2], framerate: 30 } })
          .then(function (r) { return r && r.supported === true ? 1 : r && r.supported === false ? 0 : -1; }, function () { return -1; });
      } catch (e) { return Promise.resolve(-1); }
    };
    // (Per format: the first height it says yes to, after a plain "no" to a taller one. Never a "can't tell".)
    var one = function (codec) {
      var step = function (i, sawNo) {
        if (i >= STEPS.length) return Promise.resolve(0);
        return ask(codec, i).then(function (r) {
          if (r < 0) return 0;
          if (r === 1) return sawNo ? STEPS[i][0] : 0;
          return step(i + 1, true);
        });
      };
      return step(0, false);
    };
    var cs = V.codecs().slice();
    Promise.all(cs.map(one)).then(function (hs) {
      var out = {};
      cs.forEach(function (c, i) { if (hs[i]) out[c] = hs[i]; });
      memo = out;
      V.ls.set('decLimits', { ua: navigator.userAgent, at: Date.now(), v: out });
    }, function () {});
    return null;
  };
  f.forget = function () { memo = null; asked = false; V.ls.set('decLimits', null); };
  return f;
})();
/**
 * What this device says about itself beyond its codecs, for the server's conversions (server.js convCaps) — so it
 * converts only what it must:
 *   fmp4 — the formats played from MP4 pieces (AV1 and VP9 can't travel in MPEG-TS; with this they're passed on as
 *     they are instead of being re-encoded);
 *   hevcMp4 — Apple's own player will play it (an iPhone or Mac without hls.js, an Apple TV by AirPlay), which only
 *     takes HEVC in MP4 pieces;
 *   hevc10 — false where HEVC is 8-bit only (older graphics chips): 10-bit films are converted, 8-bit ones still copied;
 *   keyed — a copy started part-way may keep the film's own clock (the server then says where its picture starts);
 *   maxH — the tallest picture it decodes (V.decodeLimits);
 *   no — what it couldn't show after all (V.cantShow).
 * `a`: the way of playing it's for (an AirPlay one goes to the Apple TV's player).
 */
V.convCaps = function (a) {
  var c = {};
  // (A PlayStation 4 decodes H.264 up to 1080p: a 4K film in H.264 was passed on to it as it is, and never started.
  // Brought down on the server instead. 3.0.9)
  if (/PlayStation 4/i.test(navigator.userAgent)) c.maxH = { h264: 1080 };
  if (/PlayStation/i.test(navigator.userAgent)) return c;
  var MS = window.ManagedMediaSource || window.MediaSource;
  var v = document.createElement('video');
  var mse = function (t) { try { return !!(MS && MS.isTypeSupported(t)); } catch (e) { return false; } };
  var own = function (t) { try { return v.canPlayType(t) === 'probably'; } catch (e) { return false; } };
  var airplay = !!(a && a.airplay);
  var hlsjs = !!(window.Hls && Hls.isSupported && Hls.isSupported());
  var nativeFirst = V.ls.get('hlsWay', '') === 'native' && V.nativePlays('hls') && !V.hlsjsSure();
  var apple = !!(V.device && V.device.ios) || (/Macintosh/.test(navigator.userAgent) && /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent));
  var viaHlsjs = hlsjs && !nativeFirst && !airplay;
  var off = function (k) { var t = +V.ls.get('noCopy.' + k, 0); return t > 1e12 && Date.now() - t < 14 * 86400e3; };
  // (keyed: a copy started part-way may keep the film's own clock, from which the server reads where its picture
  // really starts — for hls.js and Apple's player; a TV's or console's own player gets its copies as it always has.)
  if (viaHlsjs || apple || airplay) c.keyed = true;
  if (!viaHlsjs) c.own = true; // (an iPhone without Media Source, an Apple TV: the server's first list has three pieces — server.js)
  if (viaHlsjs) {
    c.fmp4 = [];
    if (!off('av1') && mse('video/mp4; codecs="av01.0.05M.08"')) c.fmp4.push('av1');
    if (!off('vp9') && mse('video/mp4; codecs="vp09.00.10.08"')) c.fmp4.push('vp9');
  } else if (apple || airplay) {
    c.hevcMp4 = true;
    c.fmp4 = !airplay && !off('av1') && own('video/mp4; codecs="av01.0.05M.08"') ? ['av1'] : [];
  }
  // (Only where MediaSource answers — a TV's "maybe" to a codec string says nothing either way.)
  if (MS && V.codecs().indexOf('hevc') >= 0 && (mse('video/mp4; codecs="hvc1.1.6.L93.B0"') || mse('video/mp4; codecs="hev1.1.6.L93.B0"')) &&
    !mse('video/mp4; codecs="hvc1.2.4.L120.B0"') && !mse('video/mp4; codecs="hev1.2.4.L120.B0"') && !own('video/mp4; codecs="hvc1.2.4.L120.B0"')) c.hevc10 = false;
  var lim = airplay ? null : V.decodeLimits();
  if (lim) { var any = false, k; for (k in lim) if (lim.hasOwnProperty(k)) any = true; if (any) c.maxH = lim; }
  var no = airplay ? [] : V.cantShow.rules();
  if (no.length) c.no = no;
  return c;
};

/**
 * Does this device's own video player fetch the stream without the page's sign-in? A PlayStation's does (its media
 * player runs apart from the page and sends no cookies), and so may other TVs': this server's own stream addresses
 * (conversions, the relay, media folders) then answer it with "sign in first" — "can't play this format", or a
 * conversion that never starts. For them those addresses are signed, like a cast link (valid for a day).
 */
V.signMedia = function () { return /PlayStation/i.test(navigator.userAgent) || !!(V.device && V.device.tv); };
/** A stream address this device's player can open: signed (see signMedia) when it's one of this server's. */
V.mediaUrl = function (url) {
  if (!V.signMedia() || !/^\/api\/(session|proxy|local|file)\b/.test(url || '')) return Promise.resolve(url);
  return V.api('/api/cast/link', { body: { path: url, hours: 24 } }).then(function (r) { return location.origin + r.url; }, function () { return url; });
};

/** Can the browser's own player (no JavaScript reading the bytes, so no CORS needed) play this kind? */
V.nativePlays = (function () {
  var v = null, c = {};
  return function (kind) {
    if (kind in c) return c[kind];
    v = v || document.createElement('video');
    var t = { hls: ['application/vnd.apple.mpegurl', 'application/x-mpegURL', 'audio/mpegurl'], ts: ['video/mp2t'] }[kind] || [];
    c[kind] = t.some(function (x) { try { return !!v.canPlayType(x); } catch (e) { return false; } });
    return c[kind];
  };
})();
/** What this browser has for playing streams (for error reports: which player could have worked). */
V.mediaSupport = function () {
  var MS = window.ManagedMediaSource ? 'ManagedMediaSource' : window.MediaSource ? 'MediaSource' : window.WebKitMediaSource ? 'WebKitMediaSource' : 'none';
  var v = document.createElement('video');
  var cp = function (t) { try { return v.canPlayType(t) || 'no'; } catch (e) { return 'error'; } };
  var mseH264 = false;
  try { var M = window.ManagedMediaSource || window.MediaSource; mseH264 = !!(M && M.isTypeSupported('video/mp4; codecs="avc1.64001f,mp4a.40.2"')); } catch (e) {}
  return { mse: MS, mseH264: mseH264, hlsjs: !!(window.Hls && Hls.isSupported && Hls.isSupported()), nativeHls: cp('application/vnd.apple.mpegurl'), nativeTs: cp('video/mp2t'), nativeMp4: cp('video/mp4; codecs="avc1.64001f,mp4a.40.2"'), way: V.ls.get('hlsWay', '') || '' };
};
/** The optional "direct streams" browser helper (see Settings) marks the page when it's active. */
V.directHelper = function () { return document.documentElement.hasAttribute('data-iptv-direct'); };

var MODE_LABEL = {
  'direct:hls': V.t('Direct · HLS'), 'direct:ts': V.t('Direct · MPEG-TS'), 'direct:native': V.t('Direct'), 'direct:dash': V.t('Direct · DASH'),
  'relay:hls': V.t('Through the server · HLS'), 'relay:ts': V.t('Through the server · MPEG-TS'), 'relay:native': V.t('Through the server'), 'relay:dash': V.t('Through the server · DASH'),
  'split:hls': V.t('Direct video · playlist via the server'), 'split:dash': V.t('Direct video · manifest via the server'),
  'native:hls': V.t('Direct · built-in player'), 'native:native': V.t('Direct · built-in player'), 'helper': V.t('Direct · via the browser helper'),
  'local:native': V.t('From the server'), 'session:remux': V.t('Server conversion (remux)'), 'session:transcode': V.t('Server conversion (transcode)'),
  'browser:mb': V.t('Direct · converted in this browser'),
};

V.Player = function (host) {
  this.host = host;
  this.token = 0;
  this.fit = V.ls.get('fit', 'contain');
  this.zoom = 1;
  this.adjust = V.ls.get('adjust', { b: 1, c: 1, s: 1 });
  this.boost = 1;
  this.markers = null;
  host.innerHTML =
    '<div class="vp" tabindex="-1">' +
    '<video playsinline webkit-playsinline preload="auto" x-webkit-airplay="allow"></video>' +
    '<div class="vp-art" hidden></div>' +
    '<div class="vp-msg" hidden></div>' +
    '<div class="vp-osd" aria-live="polite"></div>' +
    '<div class="vp-stats" hidden></div>' +
    '<div class="vp-react" aria-hidden="true"></div>' +
    // (Each control goes in a zone — .vz — as the player's layout for this screen says: playerlayout.js.)
    '<div class="vp-top">' +
    '  <div class="vz vz-l" data-z="top-left">' +
    '  <button class="pbtn" data-a="back" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</button>' +
    '  <div class="vp-titles"><div class="vp-title"></div><div class="vp-sub"></div><p class="vp-plot" hidden></p></div></div>' +
    '  <span class="sp"></span>' +
    '  <div class="vz" data-z="top-right">' +
    '  <button class="pbtn" data-a="mini" aria-label="' + V.t('Minimise') + '" title="' + V.t('Keep watching while you browse') + '">' + V.icon('mini') + '</button>' +
    '  <button class="pbtn" data-a="party" aria-label="' + V.t('Watch together') + '" title="' + V.t('Watch together') + '">' + V.icon('party') + '</button>' +
    '  <button class="pbtn" data-a="cast" aria-label="' + V.t('Cast') + '" title="' + V.t('Cast to a TV') + '" hidden>' + V.icon('cast') + '</button>' +
    '  <button class="pbtn" data-a="gear" aria-label="' + V.t('Playback settings') + '" title="' + V.t('Settings') + '">' + V.icon('gear') + '</button></div>' +
    '</div>' +
    '<div class="vp-center vz" data-z="center"></div>' +
    '<div class="vp-live" hidden></div>' +
    '<button class="vp-skip" hidden></button>' +
    '<div class="vp-upnext" hidden></div>' +
    '<div class="vp-ctrl">' +
    '  <div class="vp-seekrow"><div class="vz" data-z="seek-left"><span class="vp-t1 num"></span></div><div class="vp-seek" role="slider" tabindex="0" aria-label="' + V.t('Seek') + '"><div class="track"><div class="buf"></div><div class="fill"></div><div class="marks"></div></div><div class="knob"></div><div class="tip"><img alt="" hidden><span></span></div></div><div class="vz" data-z="seek-right"><button class="vp-t2 num" data-a="timeends" title="' + V.t('Time left, or when it ends') + '" aria-label="' + V.t('Time left, or when it ends') + '"></button></div></div>' +
    '  <div class="vp-row">' +
    '    <div class="vz" data-z="row-left">' +
    '    <button class="pbtn big" data-a="play" aria-label="' + V.t('Play') + '">' + V.icon('play') + '</button>' +
    '    <button class="pbtn" data-a="rw" aria-label="' + V.t('Back 10 seconds') + '">' + V.icon('rw') + '</button>' +
    '    <button class="pbtn" data-a="ff" aria-label="' + V.t('Forward 30 seconds') + '">' + V.icon('ff') + '</button>' +
    '    <span class="vol-wrap"><button class="pbtn" data-a="mute" aria-label="' + V.t('Mute') + '">' + V.icon('vol') + '</button><input class="vol" type="range" min="0" max="1" step="0.05" aria-label="' + V.t('Volume') + '"></span>' +
    '    <button class="live-badge" data-a="golive" hidden>' + V.t('Live') + '</button>' +
    '    <button class="pbtn" data-a="restart" aria-label="' + V.t('Start over') + '" title="' + V.t('Start over') + '" hidden>' + V.icon('restart') + '</button>' +
    '    <button class="pbtn" data-a="lastch" aria-label="' + V.t('Last channel') + '" title="' + V.t('Last channel') + '" hidden>' + V.icon('swap') + '</button>' +
    '    <button class="pbtn" data-a="rec" aria-label="' + V.t('Record this') + '" title="' + V.t('Record this') + '" hidden>' + V.icon('recoff') + '</button></div>' +
    '    <span class="vp-ttl truncate"></span>' +
    '    <span class="sp"></span>' +
    '    <div class="vz" data-z="row-right">' +
    '    <button class="pbtn" data-a="next" aria-label="' + V.t('Next episode') + '" title="' + V.t('Next episode') + '" hidden>' + V.icon('skipnext') + '</button>' +
    '    <button class="pbtn" data-a="episodes" aria-label="' + V.t('Episodes') + '" title="' + V.t('Episodes') + '" hidden>' + V.icon('stack') + '</button>' +
    '    <button class="pbtn" data-a="channels" aria-label="' + V.t('Channels') + '" title="' + V.t('Channels') + '" hidden>' + V.icon('list') + '</button>' +
    '    <button class="pbtn" data-a="cc" aria-label="' + V.t('Subtitles and audio') + '" title="' + V.t('Subtitles and audio') + '">' + V.icon('cc') + '</button>' +
    '    <button class="pbtn" data-a="bookmark" aria-label="' + V.t('Bookmark this moment') + '" title="' + V.t('Bookmark') + '">' + V.icon('bookmark') + '</button>' +
    '    <button class="pbtn" data-a="pip" aria-label="' + V.t('Picture in picture') + '" title="' + V.t('Picture in picture') + '">' + V.icon('pip') + '</button>' +
    '    <button class="pbtn" data-a="fs" aria-label="' + V.t('Full screen') + '" title="' + V.t('Full screen') + '">' + V.icon('fs') + '</button></div>' +
    '  </div>' +
    '</div>' +
    // (Controls this layout leaves out.)
    '<div class="vz vz-off" data-z="hidden" hidden>' +
    '  <button class="pbtn" data-a="audioonly" aria-label="' + V.t('Sound only') + '" title="' + V.t('Sound only (picture off, less data)') + '" hidden>' + V.icon('headphones') + '</button>' +
    '  <button class="pbtn" data-a="hidectl" aria-label="' + V.t('Hide the controls') + '" title="' + V.t('Hide the controls (U) · move the mouse to bring them back') + '">' + V.icon('eyeoff') + '</button>' +
    '</div>' +
    '<div class="vp-menu" role="menu" hidden></div>' +
    '<aside class="vp-side" hidden></aside>' +
    '<div class="vp-zap num" hidden></div>' +
    '</div>';
  this.el = V.$('.vp', host);
  this.video = V.$('video', host);
  this.video.volume = V.clamp(V.ls.get('volume', 1), 0, 1);
  this.video.muted = V.ls.get('muted', false);
  this._applyFit();
  if (!document.pictureInPictureEnabled && !(this.video.webkitSupportsPresentationMode)) V.$('[data-a=pip]', host).hidden = true;
  this._bind();
  this._bindVideo(this.video);
  this._volUi();
  this._applySubStyle();
  var me = this;
  V.on('prefs', function (k) { if (k === 'subStyle') me._applySubStyle(); });
  V.on('marks', function (d) { if (me.it && me.it.k === d.k && me.vod && me._askMarks) me._askMarks(3); }); // (its intro was found, while it plays)
  // Closing the tab or switching apps mid-video: keep progress, history and statistics.
  window.addEventListener('pagehide', function (e) {
    me._saveProgress(); me._accountWatched(true); me._statFlush();
    me._wakeLock(false); // (the Android TV app keeps the screen on until it's told otherwise)
    // (Closed or reloaded, not only put aside: the server's conversion ends now. It was kept 45 seconds, and the
    // provider's connection with it: on an account of one, the same page loaded again was refused. 3.0.10)
    if (!e.persisted && me.sessionId && me.sessionId !== me._castSid) V.api('/api/session/' + me.sessionId, { method: 'DELETE', keepalive: true }).catch(function () {});
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && me.started) { me._saveProgress(); me._accountWatched(true); me._statFlush(); } });
};

  // ------------------------------------------------------------ loading
  /** it: a catalogue item (or a catch-up stand-in). alts: backup streams still to try. */
var PP = V.Player.prototype;
PP.load = function (it, opts) {
  opts = opts || {};
  var self = this;
  var token = ++this.token;
  var picks = { a: this._audioPick, s: this._fileSub >= 0 ? this._subOn : null, off: this._subsOff };
  if (!opts.quiet) { this._extKeep = null; this.audioTrack = undefined; this._audioPick = null; this._langTried = ''; this._saveProgress(); this._accountWatched(); this._inHistory = false; this.reconnects = 0; this._watchStart = Date.now(); this._watched = 0; this._forced = !!opts.force; this._statFlush(); this._statSig = null; this._statId = null; this._fileTracks = null; this._fileSub = -1; this._subsOff = false; }
  var moved = !!opts.quiet && !opts.only && !opts.plan && opts.alt !== undefined && opts.alt !== this.alt; // (on to another copy of the same)
  this._triedDirect = false;
  if (!opts.quiet) this._autoUnmute();
  if (!opts.quiet) this._keepPicks(it, picks);
  if (!opts.quiet) { this._relayGone = false; this._droppedWays = null; this._againOnce = this._playedLong = false; }
  // (Paused, and started again where it is — a jump in a conversion, another copy, size or language, a line that broke —:
  // paused still once it's there. It went on by itself, sound and all. Not what's on its way because Play was pressed. 3.4.0)
  if (!opts.quiet || opts.play) this._holdPause = !!opts.hold; // (hold: a jump in the archive of a channel, paused)
  else if (this.started && this._held() && !this._blocked) this._holdPause = true;
  this._brokeOff = null;
  this._hiccup = false;
  this._failedWith = null;
  this._loadAt = opts.startAt || 0; // (where this load starts: a backup stream tried after it fails starts there too)
  if (!opts.quiet) { this._downWaits = 0; this._earlyEnds = 0; this._cut = null; this._attemptLog = []; this._leftCopies = []; this._everStarted = false; this._startedAlt = null; this._relayHoldSince = 0; this._clickAt = V._clickAt && Date.now() - V._clickAt < 120000 ? V._clickAt : Date.now(); V._clickAt = 0; this._hidAt = V.hiddenMs(); this._startTimed = false; }
  if (V.crumb) V.crumb('player', (opts.quiet ? 'reload ' : 'play ') + it.t + ' “' + it.n + '”' + (opts.force ? ' (force ' + opts.force + ')' : '') + (opts.alt !== undefined ? ' (backup ' + opts.alt + ')' : '') + (opts.startAt ? ' at ' + Math.round(opts.startAt) + ' s' : ''));
  // (And the count of "stopped" pictures (see _badPicture): it's for this playback's switches only. Kept for the page's
  // life, a real stopped picture in the morning and another on the same channel in the evening turned the check off
  // for two months.)
  if (!opts.quiet) { this._picRetried = this._picConverted = false; V._stillHits = null; }
  // (Another title, a copy of it picked on its page: its copies from scratch too, not the last title's.)
  var fresh = !opts.quiet && opts.alt !== undefined && (!this.it || this.it.k !== it.k);
  if ((opts.alt === undefined || fresh) && !opts.quiet) { this.alt = -1; this._altsLeft = S.settings && it.a ? it.a.map(function (x, i) { return i; }) : []; var okAlts = V.sourcesKnown ? V.sourcesKnown(it.k) : null; if (okAlts) this._altsLeft = this._altsLeft.filter(function (a) { return okAlts.indexOf(a) >= 0; }); this._triedAlts = []; this._raced = null; this._fmt = {}; this._raceDone = false; this._racing = null; this._connLimit = 0; this._copyAt = Date.now(); }
  else if (opts.alt !== undefined && opts.alt !== this.alt) {
    this._copyAt = Date.now(); // (another copy: its own time to start — see _statStart)
    // (The tracks read from the last copy's file aren't this one's: a copy played straight from its provider never
    // reads its own, and the Subtitles menu went on listing the old copy's — fetched by number from this copy's file.)
    this._fileTracks = null;
  }
  // A copy chosen in Source: it isn't one still to try any more, and the one that was playing until now is (first).
  // (Left as they were, a chosen copy that didn't start was tried a second time, and the copy that had been playing
  // fine never was.)
  if (!opts.quiet && opts.alt !== undefined && opts.alt !== this.alt && this._altsLeft) {
    var chosen = opts.alt, was = fresh ? (!okAlts || okAlts.indexOf(-1) >= 0 ? -1 : null) : this.started ? this.alt : null;
    this._altsLeft = this._altsLeft.filter(function (a) { return a !== chosen && a !== was; });
    if (was !== null) this._altsLeft.unshift(was);
    if (this._triedAlts) this._triedAlts = this._triedAlts.filter(function (a) { return a !== chosen && a !== was; });
  }
  // Smart failover: a copy that's slow to start (6 s) — the others are looked at meanwhile, so if it fails the next
  // one is a copy that works right now.
  clearTimeout(this._raceT); clearTimeout(this._stallT);
  this._raceArm = null;
  if (!opts.quiet || opts.alt !== undefined) this._dropWarm(); // (another title, or another copy: a head start for the old one isn't wanted)
  if (!opts.quiet && !opts.only && it.t !== 'catchup' && S.settings && S.settings.smartFailover !== false && it.a && it.a.length) {
    var rtok = token;
    var loadAt = Date.now();
    // (Kept, to start over after a wait for the connection: asked while there was none, nothing came of it, and a
    // copy that hangs was then sat out to its end. _untilThere)
    (this._raceArm = function () { loadAt = Date.now(); clearTimeout(self._raceT); self._raceT = setTimeout(function () {
      if (rtok !== self.token || self.started || !self._altsLeft || !self._altsLeft.length) return;
      self._race(true).then(function (r) {
        // This copy's provider isn't answering and another copy works: go there now, not after every way of playing
        // this one has timed out.
        if (rtok !== self.token || self.started || self._askedTok === rtok) return;
        if (self._raceSaysSwitch(r)) {
          if (V.crumb) V.crumb('player', 'copy ' + (self.alt + 2) + ' isn’t answering: switching now');
          self._leaving('silent', loadAt);
          return self._failed(new Error(V.en('The provider isn’t answering for this copy.')));
        }
        // Still nothing 9 seconds after Play, and another copy's provider answered far quicker than this one's (or this
        // one's didn't answer when asked): that one, rather than sitting out this one's timeouts (12 s to a minute
        // each — the 30–60 second starts). (Not when this copy's provider answers quickly: then it's converting or
        // loading, and another copy would only start over.)
        // (3.1.2: or this one's provider answered quickly enough and then sends the film itself too slowly to begin. Not
        // for a copy the viewer chose.)
        self._stallWatch(rtok, r, loadAt, opts.alt === undefined);
      });
    }, 2000); })();
  }
  // (The copy gone on to after another was given up on had no such limit: it was sat out to its end, 12 s one way, 20 s the
  // next, with three others known to answer. Not one that has been left once already: see _leaveFor. 3.4.0)
  if (!opts.quiet) this._again = null;
  else if (!this._everStarted && !opts.only && opts.alt !== undefined && !(this._again || {})[opts.alt] && this._altsLeft && this._altsLeft.length && this._raced && Date.now() - this._raced.at < 60000) {
    var r2 = { at: this._raced.at, order: this._raced.order, cur: opts.alt };
    (this._raceArm = function () { var at = Date.now(); self._stallWatch(token, r2, at, true); })();
  }
  // (A copy chosen — Source in the settings, a backup tried, a reload: that one. This was an "else" of the line above, so
  // with quick switching on — the default — choosing a backup in Source did nothing.)
  // (Another title, or another copy: how the last one could be reached says nothing about this one. When the server couldn't
  // say in time, a film after a raw channel was taken for one on a PlayStation, and the way through the server left out.)
  if (!this.it || this.it.k !== it.k || this.it.t !== it.t || (opts.alt !== undefined && opts.alt !== this.alt)) this.reachInfo = null;
  if (opts.alt !== undefined) this.alt = opts.alt;
  this._teardown();
  this.it = it;
  // (Its copies, as the Source menu says them: asked for now — only what's known, nothing asked of providers.)
  if (it && it.a && it.a.length && (it.t === 'movie' || it.t === 'episode') && V.sourcesOf && !(this._srcLook && this._srcLook.k === it.k)) {
    var selfL = this, kL = it.k;
    V.sourcesOf(it, false).then(function (r) { if (selfL.it && selfL.it.k === kL) selfL._srcLook = { k: kL, r: r }; }, function () {});
  }
  this.started = false;
  // (Another title, or this one started again: where it was last saved belongs to the one before. Left as it was, a
  // film that didn't start had "Try again" start it where the previous film had got to — 40 minutes into a new film.)
  if (!opts.quiet) this._lastPos = opts.startAt || 0;
  this.markers = null;
  // (A video file's chapters, read with its tracks — _loadExtras — for the Chapters menu and the seek bar's notches.)
  if (!this._chapters || this._chapters.k !== it.k) this._chapters = null;
  this.sessionInfo = null;
  this.extraSubs = [];
  this.vod = it.t !== 'live' && it.t !== 'radio';
  if (it.t === 'radio' && it.d > 0) this.vod = true;
  this.el.classList.add('has-media');
  this.el.classList.toggle('is-live', !this.vod);
  this.el.classList.toggle('is-radio', it.t === 'radio');
  this._titles();
  V.$('.vp-skip', this.host).hidden = true;
  V.$('.vp-upnext', this.host).hidden = true;
  V.$('[data-a=golive]', this.host).hidden = true;
  var art = V.$('.vp-art', this.host);
  art.hidden = it.t !== 'radio';
  art.innerHTML = it.t === 'radio' ? V.art(it.i, it.n, 'art-radio') + '<div class="radio-name">' + V.esc(it.n) + '</div>' : '';
  if (V.audioOnly) V.audioOnly.onLoad(this, it, opts);
  if (!opts.quiet) { this._stT0 = this._clickAt || Date.now(); this._srcNames = {}; }
  if (opts.quiet && !this._everStarted && this._stT0) this._step(this._stepTitle || V.t('Starting…'), V.t('Trying copy') + ' ' + (this.alt + 2) + (it.a ? ' ' + V.t('of {x}', { x: (it.a.length + 1) }) : ''));
  else if (opts.quiet) this._msg({ spin: true, title: opts.say !== undefined ? opts.say : V.t('Reconnecting…') }); // (say: what the viewer asked for, rather than as if something had gone wrong)
  else this._step(V.t('Starting “{x}”', { x: (it.t === 'episode' && it.et ? it.et : it.n) }), it.a && it.a.length ? V.t('Choosing the best of {x} copies', { x: (it.a.length + 1) }) : V.t('Asking the server for it'));
  this._wake(true);
  // Which copy to play: one whose provider has a free connection and that this page can play directly.
  var pickSource = !opts.quiet && opts.alt === undefined && !opts.only && !opts.force && !opts.share && !it.offlineUrl && it.t !== 'catchup' && S.conn !== undefined;
  // (Got ready while the one before it was ending: its copy and its way are chosen, and the server has it. ahead.js, 3.4.0)
  var ready = !opts.quiet && V.aheadTake ? V.aheadTake(pickSource ? it : null, opts.startAt || 0) : null;
  var plan, errs = [];
  // Each way of playing it in turn (direct → through the server → conversion), until one starts.
  var next = function (i) {
    if (token !== self.token) return;
    if (i >= plan.length) return giveUp();
    var a = plan[i];
    var t0 = Date.now();
    if (!self._everStarted || !opts.quiet) self._stepFor(a, i, plan.length);
    var later = a.via !== 'session' ? plan.slice(i + 1).filter(function (x) { return x.via === 'session'; })[0] : null;
    var warmUp = function () {
      clearTimeout(warmT);
      if (token !== self.token || self.started || self._trying !== a) return;
      self._warmSession(later, opts.startAt || 0);
      // (This browser's own conversion, with nothing to show yet when the server's is ready: the server's, now, not
      // after sitting out the 8 seconds. A stream that comes straight from the provider keeps its time. 3.0.10)
      var w = self._warmS;
      if (a.via === 'browser' && w) w.p.then(function () { if (token === self.token && self._warmS === w && self._trying === a && self._failNow && self.video.readyState < 2) self._failNow(new Error(V.en('It didn’t start in time.'))); }, function () {});
    }, warmT = later ? setTimeout(warmUp, 4000) : null;
    if (!a.at) a.at = t0; // (how old its address is: _fatal)
    self._trying = a;
    self._warmNow = later ? warmUp : null; // (sooner, once it looks as if this way won't do: _attempt)
    return self._attempt(a, token, opts.startAt || 0).then(function () {
      clearTimeout(warmT);
      if (token !== self.token) return;
      if (a.via !== 'session') self._dropWarm(); // (this way started: the head start isn't needed)
      if (a.via === 'browser') mbSlow(false);
      self.attempt = a;
      if (V.crumb) V.crumb('player', 'started via ' + a.via + (a.kind || a.mode ? ' (' + (a.kind || a.mode) + ')' : '') + ' in ' + (Date.now() - t0) + ' ms');
      // (What it was that couldn't be shown: said by the conversion.)
      var td = self._turnedDown, si = self.sessionInfo;
      if (td && td.k === it.k && td.alt === self.alt && a.via === 'session' && si && si.mode === 'transcode') { self._turnedDown = null; V.cantShow.note(si.vcodec, si.width, si.height, si.pix, it.k); }
      // (Its own player had it, or turned it down, and the conversion plays: what was in it, for the next one. V.cantOwn)
      var ob = self._ownBad, os = self._ownStuck;
      if (a.via === 'session' && si && ob && ob.k === it.k && ob.alt === self.alt) V.cantOwn.note(si.vcodec, ((si.audio || [])[0] || {}).codec);
      if (a.via === 'session' && os && os.k === it.k && os.alt === self.alt) V.noDirect(it, self.alt, true);
      self._ownBad = self._ownStuck = null;
      self._afterStart();
      self._lengthCheck(token);
      self._lengthReport(token);
    }, function bad(e) {
      clearTimeout(warmT);
      if (token !== self.token) return;
      if (a.via === 'browser') e = mbSaid(e);
      // The server can't be reached (restarting after an update, or the connection dropped): wait for it and try this
      // same way again — the other ways and copies all go through it too, and would only fail the same way.
      // (A proxy's error page while this page's live line to the server is up: the server is there, and it's this one
      // request that failed. Asked twice more, in case that line hasn't noticed a restart yet, then on to the next way
      // or copy — not half a dozen minutes of "Waiting for the server…" for a copy that doesn't work.)
      // (3.0.10: that's now asked of the server itself, in a word — /api/ping. It went by thirty tries of 3 seconds: a
      // tablet that had lost its connection for longer then went through every way of playing every copy, twelve of them
      // in half a second, and ended in an error, with two reports to the admin about nothing. As long as nothing gets
      // through, it waits: _untilThere.)
      if ((e.down || e.offline) && !e.counted) {
        if (V.crumb) V.crumb('player', 'server unreachable (' + e.message + '): waiting');
        self._teardownMedia();
        return self._there().then(function (there) {
          if (token !== self.token) return;
          if (!there) return self._untilThere(token).then(function (back) { if (back && token === self.token) return next(i); });
          self._downWaits = (self._downWaits || 0) + 1;
          if (self._downWaits > 2) { e.counted = true; return bad(e); }
          self._msg({ spin: true, title: V.t('Waiting for the server…'), sub: V.t('It’s restarting or can’t be reached just now. This carries on by itself.') });
          return new Promise(function (ok) { setTimeout(ok, 3000); }).then(function () { if (token === self.token) return next(i); });
        });
      }
      // (The profile was closed meanwhile: no other way or copy will play either — "Who's watching?" again, main.js.)
      if (e.noProfile) { self._teardownMedia(); return; }
      errs.push(e);
      // What each way of playing it said (for error reports).
      var log = self._attemptLog || (self._attemptLog = []);
      log.push({ via: a.via, kind: a.kind || a.mode || '', alt: self.alt, ms: Date.now() - t0, msg: e.message, detail: e.detail });
      if (log.length > 12) log.shift();
      if (V.crumb) V.crumb('player', 'attempt failed: ' + a.via + (a.kind || a.mode ? ' (' + (a.kind || a.mode) + ')' : '') + ' — ' + e.message);
      if (a.via === 'direct' || a.via === 'split') self._triedDirect = true;
      if (a.via === 'browser' && /didn’t start in time/.test(e.message)) mbSlow(true);
      if (a.via === 'direct' && (a.kind === 'native' || a.native) && (self._ownStuck && self._ownStuck.k === it.k && self._ownStuck.alt === self.alt || (e.detail && e.detail.mediaError === 4))) self._ownBad = { k: it.k, alt: self.alt };
      if ((a.via === 'direct' || a.via === 'relay') && /can’t decode this stream’s (audio|video)/.test(e.message)) V.noDirect(it, self.alt, true);
      console.warn('[player] attempt failed', a.via, a.kind || a.mode, e.message);
      self._teardownMedia();
      // The browser can't decode it: another route to the same bytes won't help — go straight to conversion.
      if (/decode|format|codec/i.test(e.message) && a.via !== 'session') { var rest = plan.slice(i + 1).filter(function (x) { return x.via === 'session' || (x.via === 'browser' && a.via !== 'browser'); }); plan = plan.slice(0, i + 1).concat(rest); }
      // (Its decoder turned the picture down: a conversion in this browser, and the server's that only repackages it, hand it
      // the very same one. Re-encoded, at once. 3.1.2)
      if (turnedDown(e)) {
        self._turnedDown = { k: it.k, alt: self.alt };
        V.noShow(it, self.alt, true);
        var conv = reencoded(plan.slice(i + 1));
        if (conv) plan = plan.slice(0, i + 1).concat(conv);
      }
      // The server said the provider allows this, but it didn't load: have it check again next time.
      if (a.via === 'direct' && !a.native && !a.helper && a.kind !== 'native' && !/decode|format|codec/i.test(e.message)) V.api('/api/play/reach', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: self.alt, url: it.t === 'catchup' ? it.u : undefined, origin: location.origin, forget: true } }).catch(function () {});
      // (Smart failover: the server found this copy's provider not answering and another copy working — the other
      // ways of playing this one would only time out too.)
      if (i < plan.length - 1 && !/decode|format|codec/i.test(e.message) && self._raceSaysSwitch(self._raced)) { if (opts.onFail) { self._teardownMedia(); return opts.onFail(e); } return self._failed(e); }
      // (Nobody answers, and it has been 25 seconds: this copy's other ways ask the same provider. Unless something has come for
      // the server's conversion, begun meanwhile: a provider that takes 12 seconds over each answer does begin.)
      if (i < plan.length - 1 && !opts.onFail && !opts.only && Date.now() - (self._stT0 || t0) > 25000 && self._nobody()) {
        var w1 = self._warmS;
        if (!w1) return self._failed(e);
        if (w1.stop) return V.api('/api/play/session', { body: { state: w1.stop } }).then(function (s) { return !!(s && s.got === false); }, function () { return false; }).then(function (none) { if (token === self.token) return none ? self._failed(e) : next(i + 1); });
      }
      // The server's conversion of this copy got nothing from its provider in half a minute: converting it another
      // way (a full conversion after a remux) needs the same bytes and only waits another half a minute — another copy
      // instead, when there is one. ("Lilo & Stitch": the remux, then the full conversion, each 30 s; copy 10 then
      // started in 5.)
      if (a.via === 'session' && /didn’t start in time/.test(e.message) && self._altsLeft && self._altsLeft.length && !opts.only && plan.slice(i + 1).every(function (x) { return x.via === 'session'; })) {
        if (V.crumb) V.crumb('player', 'the server’s conversion got nothing in time: another copy instead');
        if (opts.onFail) { self._teardownMedia(); return opts.onFail(e); }
        return self._failed(e);
      }
      // The provider refused the server, or didn't answer it: converting the same copy another way asks it again for the
      // same thing — on to the next copy instead. (TLC: the remux, then the full conversion, each refused with a 4xx.)
      if (a.via === 'session' && /^The provider (refused|says this stream doesn’t exist|is limiting)|^The provider’s server had a problem|^Couldn’t reach the provider/.test(e.message || '')) plan = plan.slice(0, i + 1).concat(plan.slice(i + 1).filter(function (x) { return x.via !== 'session'; }));
      // (The same when it refused the server or the stream relay passing it along: a conversion asks from the same place
      // for the same address, a second or more to hear it again, for every copy that's gone. Only with another copy to
      // go to: the last one gets every chance. Not "too many streams" either, which may be over by then. 3.0.10)
      var http = e.detail && e.detail.http;
      if ((a.via === 'relay' || a.via === 'direct' && self.reachInfo && self.reachInfo.relay) && (http === 401 || http === 403 || http === 404 || http === 410) && self._altsLeft && self._altsLeft.length && !opts.only) plan = plan.slice(0, i + 1);
      // (Re-encoding it already, and that didn't start here: not the same again from the beginning.)
      if (a.via === 'session' && a.mode === 'remux' && self.sessionInfo && self.sessionInfo.mode === 'transcode' && /didn’t start in time/.test(e.message)) plan = plan.slice(0, i + 1).concat(plan.slice(i + 1).filter(function (x) { return x.via !== 'session'; }));
      // The server doesn't have it (taken off the lists, or hidden for this profile): no other way or copy will either.
      if (e.status === 404 && /isn’t available/.test(e.message)) { self._altsLeft = []; plan = plan.slice(0, i + 1); }
      if (i < plan.length - 1) self._lastWhy = shortWhy(e);
      return next(i + 1);
    });
  };
  // The most useful failure: from the server's attempts (it can see the real problem), else the browser's.
  var giveUp = function () {
    var tagged = errs.map(function (e2, i2) { return { e: e2, via: plan[i2] ? plan[i2].via : '' }; });
    // (What the provider told the server's converter says it best: not the browser's "Failed to fetch".)
    var told = /^The provider|^Couldn’t reach the provider/;
    self._hiccup = errs.some(function (x) { return /^The provider’s server had a problem|^Couldn’t reach the provider/.test(x.message || ''); });
    var pick = tagged.filter(function (x) { return x.via === 'session' && told.test(x.e.message); })[0] || tagged.filter(function (x) { return x.via === 'relay' && !/decode|format/i.test(x.e.message); })[0] || tagged.filter(function (x) { return x.via !== 'direct' && !/decode|format/i.test(x.e.message); })[0] || tagged.filter(function (x) { return !/decode|format/i.test(x.e.message); })[0] || tagged[tagged.length - 1];
    var best = pick && pick.e;
    if (token !== self.token) return;
    // (The caller has its own way back, e.g. sound settings that tried the relay: soundfx.js.)
    if (opts.onFail) { self._teardownMedia(); return opts.onFail(best || new Error(V.en('This couldn’t be played.'))); }
    self._failed(best || new Error(V.en('This couldn’t be played.')));
  };
  var taken = function () { return self._useSources(ready.r, it, token, { busyOk: true, relayOk: true }); };
  return (ready && ready.soon ? ready.soon.then(function (x) {
    ready = x;
    if (token !== self.token) { if (x) V.aheadDrop(x); return false; }
    return x ? taken() : self._sources(it, token, opts);
  }) : ready ? Promise.resolve(taken()) : pickSource ? this._sources(it, token, opts) : Promise.resolve(true)).then(function (go) {
    if (token !== self.token) return;
    // (It asked the viewer something instead — "Take over?", "Play straight from the provider?", "Not available": the
    // quick-switch timers above mustn't go on to start another copy behind that question, 2 to 9 seconds later.)
    if (!go) { self._askedTok = token; clearTimeout(self._raceT); clearTimeout(self._stallT); return; }
    return (opts.only ? Promise.resolve([opts.only]) : opts.plan ? Promise.resolve(opts.plan.slice()) : ready ? Promise.resolve(self._useReady(ready)) : self._plan(it, opts.force).then(function (p0) { return opts.quiet || opts.alt !== undefined || token !== self.token ? p0 : self._directCopy(it, opts.force, p0); })).then(function (p) {
      // (Another title started while this one was being looked up: nothing more to do here.)
      if (token !== self.token) return;
      // A watch party sharing one connection: the party's stream through the server first (see lib/fanout.js).
      // (Every way once more, after the one it was playing by kept dropping: that one last. First, as it is in a usual
      // plan, it started again, dropped again a little later, and nothing else was ever tried.)
      if (opts.last) { var dropped = function (x) { return opts.last.indexOf([x.via, x.kind || x.mode || '', !!x.native].join()) >= 0; }; p = p.filter(function (x) { return !dropped(x); }).concat(p.filter(dropped)); }
      // (And again on another copy, when this one's stream failed: it wasn't, so each member then went to the provider
      // alone, on an account that has room for one. 3.0.9)
      var pc = moved && V.party && V.party.current, share = opts.share || (pc && pc.share && pc.k === it.k ? pc.id : '');
      plan = share && !opts.force && it.t !== 'catchup' ? [{ via: 'party', party: share, kind: '?' }].concat(p) : p;
      if (!opts.only && !opts.plan && !opts.force) plan = self._usualOrder(plan, it);
      if ((opts.startAt || 0) > 5) plan = self._notFromStart(plan);
      return next(0);
    }, function (e) { if (token === self.token) self._failed(e); });
  });
};

/** The plan, with what this device has shown it can't do last or left out. */
PP._usualOrder = function (plan, it) { return noDirectPlan(this._mbLater(plan), it, this.alt); };
/** What ahead.js got ready, taken over: the plan it was made for, and the conversion as a head start (see _attempt). */
PP._useReady = function (x) {
  this.reachInfo = x.info; this._mixedOk = x.mok; this.vod = true;
  this._warmS = { key: x.key, at: x.at, p: x.p, stop: x.s ? '' : x.stop, early: true };
  return x.plan.slice();
};
/**
 * A film in MPEG-TS (.ts) that's to start part-way: by the server's copy, which begins there. mpegts.js only plays such a
 * file from its beginning on: moved to a place it hasn't fetched, it stood still there for good — a film resumed, or
 * jumped in, waited until every try had run out. (3.0.10)
 */
PP._notFromStart = function (plan) {
  if (!this.vod || !S.settings.ffmpeg || this.it.t === 'catchup' || this.it.offlineUrl) return plan;
  var raw = function (x) { return (x.via === 'direct' || x.via === 'relay') && !x.native && (x.kind === 'ts' || x.kind === '?'); };
  if (!plan.some(raw) || !(plan.some(function (x) { return x.kind === 'ts'; }) || (this.reachInfo || {}).kind === 'ts')) return plan;
  var rest = plan.filter(function (x) { return !raw(x); });
  return rest.some(function (x) { return x.via === 'session'; }) ? rest : rest.concat([{ via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }]);
};

/* A stream whose sound (or picture) this browser can't decode as it is — AC-3 on a TV channel, in a browser without
   it: for two weeks this device goes straight to the conversion for that channel, not first to the provider (1.5–3.5 s
   each time to find out again: PBS). Per device, kept across pages (when the browser allows). */
var noDirectKey = function (it, alt) { return (it.t === 'catchup' ? it.catchupOf : it.k) + '|' + (alt === undefined ? -1 : alt); };
/* (V.noShow, the same for a picture this device's decoder turned down: that copy is re-encoded right away. 3.1.2) */
var perCopy = function (name) { return function (it, alt, set) {
  var m, k = noDirectKey(it, alt);
  try { m = JSON.parse(window.localStorage.getItem(name) || '{}') || {}; } catch (e) { m = {}; }
  if (set === undefined) return !!(m[k] && Date.now() - m[k] < 14 * 86400e3);
  if (set) m[k] = Date.now(); else delete m[k];
  var ks = Object.keys(m);
  if (ks.length > 300) ks.sort(function (a, b) { return m[a] - m[b]; }).slice(0, ks.length - 300).forEach(function (x) { delete m[x]; });
  try { window.localStorage.setItem(name, JSON.stringify(m)); } catch (e) {}
}; };
V.noDirect = perCopy('vp.noDirect');
V.noShow = perCopy('vp.noShow');
/** Only the ways that re-encode the picture, or null when there are none (no ffmpeg, "direct only"). */
var reencoded = function (plan) { var p = plan.filter(function (x) { return x.via === 'session' && x.mode === 'transcode'; }); return p.length ? p : null; };
var noDirectPlan = function (plan, it, alt) {
  if (V.noShow(it, alt) && reencoded(plan)) {
    if (V.crumb) V.crumb('player', 'this device couldn’t show this copy’s picture last time: straight to converting it');
    return plan.filter(function (x) { return x.via === 'party'; }).concat(reencoded(plan));
  }
  if (!V.noDirect(it, alt)) return plan;
  // (The stream as it is — from the provider, or passed along by the server — won't decode here either.)
  var rest = plan.filter(function (x) { return x.via !== 'direct' && x.via !== 'relay' && x.via !== 'split'; });
  if (!rest.length || rest.length === plan.length) return plan;
  if (V.crumb) V.crumb('player', 'this browser couldn’t decode it as it is last time: straight to converting it');
  return rest;
};

/* This browser's own conversion didn't start in time (8 seconds gone, every time, with a provider that sends each piece
   of a file slowly): for six hours the server's conversion goes first on this device and the browser's after it, as on
   iPhones — until one of the browser's starts. Kept across pages (when the browser allows). */
/** What this browser's own conversion says when the film can't be fetched is the library's English with the whole
    address in it — the account's name and password too — and where nothing else could be tried that was the message on
    the screen. In the app's own words instead. (3.0.10) */
var mbSaid = function (e) {
  var m = String((e && e.message) || e), h = /^Error fetching [\s\S]*?: (\d{3})\b/.exec(m);
  if (h) return V.techErr(V.httpStreamMsg(+h[1]), { http: +h[1] });
  if (/^Error fetching |^Failed to fetch|^Load failed|^NetworkError/i.test(m)) return V.techErr(V.en('Couldn’t load the stream.'), { said: m.replace(/https?:\/\/\S+/g, '…') });
  return e;
};
var mbSlowAt = null;
var mbSlow = function (set) {
  if (set === undefined) {
    if (mbSlowAt === null) { mbSlowAt = 0; try { mbSlowAt = +window.localStorage.getItem('vp.mbSlowAt') || 0; } catch (e) {} }
    return Date.now() - mbSlowAt < 6 * 3600e3;
  }
  if (!set && !mbSlow()) return false;
  mbSlowAt = set ? Date.now() : 0;
  try { if (set) window.localStorage.setItem('vp.mbSlowAt', String(mbSlowAt)); else window.localStorage.removeItem('vp.mbSlowAt'); } catch (e) {}
  return set;
};
PP._mbLater = function (plan) {
  if (!mbSlow()) return plan;
  var first = -1, i;
  for (i = 0; i < plan.length; i++) if (plan[i].via === 'session') { first = i; break; }
  var mbs = plan.filter(function (x, j) { return x.via === 'browser' && (first < 0 || j < first); });
  if (first < 0 || !mbs.length) return plan;
  var out = [];
  plan.forEach(function (x, j) { if (mbs.indexOf(x) < 0) out.push(x); if (j === first) out = out.concat(mbs); });
  return out;
};

  /** Picks the copy to play (see /api/play/sources). Returns false when it asked the viewer something instead. */
PP._sources = function (it, token, opts) {
  var self = this;
  return (location.protocol === 'https:' && /^http:/i.test(it.u || '') && !V.relayOn() ? V.mixedOk(it.u) : Promise.resolve(false)).then(function (mok) {
    self._preReach = null;
    return V.api('/api/play/sources', { body: { k: it.k, origin: location.origin, caps: V._caps || (V._caps = V.playCaps()), mixedOk: mok || undefined, reach: { ua: navigator.userAgent } } }).then(function (r) {
      // (How this device can reach the copy that goes first came in the same answer: _planNow uses it instead of asking.)
      // (info null: the provider didn't answer the server. Asking again took as long again, before anything was tried.)
      if (r && r.reach) self._preReach = { k: it.k, alt: r.reach.alt, info: r.reach.info, mok: !!mok, token: token };
      return r;
    });
  }).then(function (r) { return self._useSources(r, it, token, opts); }, function (e) {
    // (The admin hid every copy of this: what the provider has under its name plays something else.)
    if (e && e.status === 410 && token === self.token) {
      self._msg({ title: V.t('Not available'), sub: V.tm(e.message), actions: [{ label: 'OK', primary: true, fn: function () { V.closePlayer(); } }] });
      return false;
    }
    // (3.4.0: locked with the parental PIN since this page's list was loaded: asked for it, not "This has no stream address".)
    if (e && e.status === 423 && token === self.token && V.parental && V.parental.again) { V.closePlayer(); V.parental.again(it, { startAt: opts && opts.startAt }); return false; }
    // (Nothing gets through: which copy to play, and how, is asked again once it does. Going on without the answer only
    // led to the same wait further on, with whichever copy happened to be first. 3.0.10)
    if (token === self.token && self._cutOff(e)) return self._there().then(function (there) {
      if (token !== self.token) return false;
      return there ? true : self._untilThere(token).then(function (back) { return back && token === self.token ? self._sources(it, token, opts) : false; });
    });
    return true;
  });
};

/** Can nothing be played before the server is back? (A provider this device reaches by itself plays without it.) */
PP._cutOff = function (e) { return !!(e && (e.offline || e.down)) && (navigator.onLine === false || V.relayOn()); };
/** Does the server answer at all? (Any answer of its own, "starting up" too; not a proxy's error page.) */
PP._there = function () {
  return new Promise(function (ok) {
    // (Taken back when it's no use any more. A line that swallows everything leaves each question hanging, and a browser
    // has six connections to one address: after a minute they were all waiting for nothing, the next questions queued
    // up behind them, and the player went on "waiting" long after the server was back.)
    var ac = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { ok(false); if (ac) ac.abort(); }, 6000);
    var end = function (is) { clearTimeout(t); ok(is); };
    // (Asked even when the browser says it's offline: some TVs' always say that, and play all the same.)
    try {
      fetch('/api/ping?t=' + Date.now(), { cache: 'no-store', credentials: 'same-origin', signal: ac ? ac.signal : undefined }).then(function (r) {
        end(r.status < 500 || r.status === 503 && /json/i.test(r.headers.get('content-type') || ''));
      }, function () { end(false); });
    } catch (e) { end(false); }
  });
};
/**
 * Waits for the connection (this device's, or the server's) to be back, and says so: true once it is, false when
 * something else was started meanwhile. Looked at the moment the browser says it's online again or the live line to
 * the server is up, and every 3 to 10 seconds besides (it doesn't always say). Not for ever: a film starting by itself in the
 * middle of the night isn't wanted, so after 15 minutes there's a button instead. (3.0.10)
 */
PP._untilThere = function (token) {
  var self = this, t0 = Date.now(), hid0 = V.hiddenMs(), wait = 3000, shown = null;
  this._reconnFor = token; // (what the old stream still says while it waits starts nothing: _fatal)
  return new Promise(function (ok) {
    var timer = 0, over = false, asking = false;
    var end = function (back) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      window.removeEventListener('online', soon); window.removeEventListener('offline', show); V.off('rt:connected', look);
      if (token !== self.token) return ok(false);
      self._reconnFor = 0; self._sayWait = null;
      if (!back) { self._error(V.techErr(navigator.onLine === false ? V.en('You’re offline.') : V.en('Can’t reach the server.'), { waited: 1 }), true); return ok(false); }
      if (V.crumb) V.crumb('player', 'reachable again after ' + Math.round((Date.now() - t0) / 1000) + ' s');
      // (The wait isn't this title being slow to start: not counted in "Time to start", nor in what's shown.)
      var d = Date.now() - t0;
      ['_clickAt', '_copyAt', '_stT0'].forEach(function (x) { if (self[x]) self[x] += d; });
      self._hidAt = (self._hidAt || 0) + V.hiddenMs() - hid0;
      self._downWaits = 0;
      if (self._raceArm && !self._everStarted) self._raceArm();
      if (self._everStarted) self._msg({ spin: true, title: V.t('Reconnecting…') }); else self._step(self._stepTitle, self._stepDetail);
      ok(true);
    };
    var show = function () {
      if (over || token !== self.token) return end(false);
      var off = navigator.onLine === false;
      // (Still playing what it had fetched: nothing over the picture until that runs out — "waiting", _bindVideo.)
      if (self.started && !self.video.paused && self.video.readyState > 2 && !self._stallAt) return;
      if (off === shown) return;
      shown = off;
      self._msg({
        spin: true, title: off ? V.t('You’re offline') : V.t('Can’t reach the server'),
        sub: off ? V.t('This device is offline. It carries on by itself when the connection is back.') : V.t('Either this device’s connection is down, or the server is restarting. This carries on by itself.'),
        actions: [{ label: V.t('Try again'), primary: true, fn: function () { wait = 3000; look(); } }],
      });
    };
    var look = function () {
      if (over || asking) return;
      if (token !== self.token) return end(false);
      clearTimeout(timer); asking = true;
      self._there().then(function (there) {
        asking = false;
        if (over) return;
        if (there || token !== self.token) return end(there);
        if (Date.now() - t0 > 15 * 60e3) return end(false);
        show();
        clearTimeout(timer); timer = setTimeout(look, wait); wait = Math.min(10000, wait + 1000);
      });
    };
    // (A moment after "online": the first requests on a connection that has only just come up often fail.)
    var soon = function () { show(); wait = 3000; clearTimeout(timer); timer = setTimeout(look, 300); };
    window.addEventListener('online', soon); window.addEventListener('offline', show); V.on('rt:connected', look);
    self._sayWait = function () { if (token !== self.token) return false; shown = null; show(); return true; };
    show();
    timer = setTimeout(look, wait);
  });
};

/**
 * A film whose file is far longer or shorter than the film is (TMDB's running time) is most likely something else
 * under its name — a provider's mix-up (an older version, a cartoon, a trailer, a placeholder for a film still in
 * cinemas); how far off counts: V.lengthOff. Then: another copy plays instead, when there is one; and either way the admin hears about it (Admin →
 * Error reports), where that copy can be hidden for everyone. Once per film on this device. (Not for a title without
 * TMDB's details, nor a short one — a film's length is only known well enough from TMDB.)
 */
var lenChecked = {}, lenSent = {};
/**
 * Tells the server how long this copy of a film or an episode really runs, once it's playing (a server conversion's
 * length, or the browser's own for a file it plays): copies are put in order by how close they run to TMDB's length.
 */
PP._lengthReport = function (token) {
  var self = this, it = this.it;
  if (!it || (it.t !== 'movie' && it.t !== 'episode') || !this.vod) return;
  var key = it.k + '|' + this.alt;
  if (lenSent[key]) return;
  setTimeout(function () {
    if (token !== self.token || self.it !== it) return;
    var v = self.video, real = self.sessionDuration || (!self.mb && isFinite(v.duration) && v.duration > 0 ? v.duration : 0);
    if (!(real > 60)) return;
    lenSent[key] = 1;
    V.api('/api/play/length', { body: { k: it.k, sk: it.sk || undefined, alt: self.alt, d: Math.round(real) } }).catch(function () {});
  }, 8000);
};
/**
 * Is a film's file too far from its running time (TMDB's) to be that film? A real copy is within a few percent — a
 * European TV copy plays 4% fast, some drop the credits — so under 80% isn't it. Longer is allowed more: an extended or
 * director's cut runs up to about 40% longer (The Lord of the Rings, Kingdom of Heaven, Das Boot) and providers don't
 * always say so; 60% when the name says it's such a cut. (Checked on this household's watching: real films came within
 * 9% of TMDB's time.)
 */
V.lengthOff = function (real, expected, name) {
  if (!(real > 0) || !(expected > 0)) return false;
  var r = real / expected;
  var longCut = /\b(extended|director'?s|uncut|unrated|redux|final cut|ultimate|special edition|remastered|edici[oó]n extendida|version longue)\b/i.test(String(name || ''));
  return r < 0.8 || r > (longCut ? 1.6 : 1.45);
};
PP._lengthCheck = function (token) {
  var self = this, it = this.it;
  if (!it || it.t !== 'movie' || !(it.d >= 40 * 60) || !(it.pp != null || it.bd) || !this.vod) return;
  var key = it.k + '|' + this.alt;
  if (lenChecked[key]) return;
  setTimeout(function () {
    if (token !== self.token || self.it !== it) return;
    var v = self.video, real = self.sessionDuration || (!self.mb && isFinite(v.duration) && v.duration > 0 ? v.duration : 0);
    if (!(real > 60)) return;
    lenChecked[key] = 1;
    if (!V.lengthOff(real, it.d, it.n)) return;
    var said = V.t('{real} long — “{n}”{x} runs {d}', { real: V.fmtLen(real).trim(), n: it.n, x: (it.y ? ' (' + it.y + ')' : ''), d: V.fmtLen(it.d).trim() });
    if (V.crumb) V.crumb('player', 'copy ' + (self.alt + 2) + ' is ' + said + ': not the right film?');
    if (V.reportError) V.reportError('copy', { message: V.t('Doesn’t look like the right film:') + ' ' + it.n + (it.y ? ' (' + it.y + ')' : '') }, { item: { k: it.k, t: it.t, n: it.n, y: it.y, alt: self.alt, backups: (it.a || []).length }, real: Math.round(real), expected: it.d, said: V.t('This copy is {said}.', { said: said }) });
    var next = (self._altsLeft || []).filter(function (a) { return !lenChecked[it.k + '|' + a]; })[0];
    // (Another copy, from where this one started (or where the viewer has since gone) — unless it's been playing a
    // while already: then the viewer's happy with it, whatever its length. Counted in time, not by where it's got to:
    // a skip forward isn't watching — "The Odyssey", skipped to 8 minutes in its first seconds, stayed on a copy half
    // its length.)
    var from = Math.max(self._loadAt || 0, self.started ? self.position || 0 : 0);
    if (next !== undefined && Date.now() - (self._startWall || 0) < 150e3) {
      self._altsLeft = self._altsLeft.filter(function (a) { return a !== next; });
      V.toast(V.t('That copy didn’t look like the right film ({real} long, not {d}). Trying another…', { real: V.fmtLen(real).trim(), d: V.fmtLen(it.d).trim() }), { ms: 6000 });
      self.load(it, { alt: next, quiet: true, startAt: from || undefined });
    } else {
      V.toast(V.t('This might not be the right film: it’s {real} long, and “{n}” runs {d}. The admin has been told.', { real: V.fmtLen(real).trim(), n: it.n, d: V.fmtLen(it.d).trim() }), { ms: 8000 });
    }
  }, 5000);
};
PP._useSources = function (r, it, token, opts) {
  if (token !== this.token) return false;
  var srcs = V.aheadOrder ? V.aheadOrder(it.k, r.sources || []) : r.sources || [];
  if (!srcs.length) return true;
  var self = this;
  if (r.allBusy && !opts.busyOk) {
    var by = [];
    srcs.forEach(function (x) { (x.by || []).forEach(function (b) { if (!by.some(function (y) { return y.conn === b.conn; })) by.push(b); }); });
    if (by.length) {
      // Viewers on a priority profile keep their connection: a standard profile can't take it or squeeze in beside them.
      var locked = srcs.every(function (x) { return x.locked; });
      var free = by.filter(function (b) { return b.mine || !b.priority; });
      var who = locked ? by[0] : free[0] || by[0];
      var lim = srcs[0].limit;
      this._notWatching();
      var where = (srcs[0].name || V.t('The provider')) + ' ' + V.t('allows {x} at a time', { x: (lim === 1 ? V.t('one stream') : V.t('{n} streams', { n: lim })) }) + (srcs.length > 1 ? V.t(', and every copy of this is on a busy provider.') : '.');
      if (locked) {
        var pri = by.filter(function (b) { return b.priority && !b.mine; }).map(function (b) { return b.name; }).filter(function (n, i, a) { return n && a.indexOf(n) === i; });
        this._msg({
          title: V.tn(pri.length > 1 ? 2 : 1, '{names} has priority', '{names} have priority', { names: pri.length ? pri.join(' ' + V.t('and') + ' ') : who.name }),
          sub: pri.length > 1 ? V.t('They’re using the connections this needs, and a priority viewer’s stream can’t be taken over. {where} Try again when they’ve finished.', { where: where }) : V.t('{name} is using the connections this needs, and a priority viewer’s stream can’t be taken over. {where} Try again when they’ve finished.', { name: pri[0] || who.name || V.t('They'), where: where }),
          actions: [{ label: 'OK', primary: true, fn: function () { V.closePlayer(); } }],
        });
        return false;
      }
      this._msg({
        title: who.mine ? V.t('You’re already watching on {device}', { device: who.device }) : V.t('{name} is using the connection', { name: who.name }),
        sub: (who.mine ? V.t('“{n}” is playing there.', { n: who.n }) + ' ' : V.t('{name} is watching “{n}” on {device}.', { name: who.name, n: who.n, device: who.device }) + ' ') + where,
        actions: [
          { label: who.mine ? V.t('Move it here') : V.t('Take over'), primary: true, fn: function () {
            free.forEach(function (b) { V.api('/api/devices/' + b.conn + '/command', { body: { cmd: 'takeover', k: b.k } }).catch(function () {}); });
            V.rt.presence({ k: it.t === 'catchup' ? it.catchupOf : it.k, n: it.n });
            self._msg({ spin: true, title: V.t('Waiting for the connection…') });
            setTimeout(function () { if (token === self.token) self.load(it, Object.assign({}, opts, { busyOk: true })); }, 3500);
          } },
          // (Squeezing in anyway could cut off a priority viewer, so it's only offered when nobody watching has priority.)
          by.some(function (b) { return b.priority && !b.mine; }) ? null : { label: V.t('Try anyway'), fn: function () { self.load(it, Object.assign({}, opts, { busyOk: true })); } },
          { label: V.t('Cancel'), fn: function () { V.closePlayer(); } },
        ].filter(Boolean),
      });
      return false;
    }
  }
  // A priority viewer and no free connection: the server picked who to take it from (standard profiles, your own
  // other devices first). Their player stops and says who needed it; this one starts a moment later.
  if (srcs[0].bump && srcs[0].bump.length && !opts.busyOk) {
    var bump = srcs[0].bump;
    var names = bump.map(function (b) { return b.mine ? V.t('your {device}', { device: b.device }) : b.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
    bump.forEach(function (b) { V.api('/api/devices/' + b.conn + '/command', { body: { cmd: 'takeover', k: b.k } }).catch(function () {}); });
    this._msg({ spin: true, title: V.t('Taking the connection from {names}…', { names: names.join(' ' + V.t('and') + ' ') }), sub: V.t('You have priority.') });
    return new Promise(function (res) { setTimeout(res, 3500); }).then(function () {
      if (token !== self.token) return false;
      self._msg(null);
      srcs[0].bump = [];
      return self._useSources(r, it, token, Object.assign({}, opts, { busyOk: true }));
    });
  }
  var names = this._srcNames = {};
  srcs.forEach(function (x) { if (x.name) names[x.alt] = x.name; });
  var first = srcs[0];
  this.alt = first.alt;
  this._connLimit = first.limit || 0;
  this._busyAlts = srcs.filter(function (x, i) { return x.busy || (i && x.bump && x.bump.length); }).map(function (x) { return x.alt; });
  this._altsLeft = srcs.slice(1).map(function (x) { return x.alt; });
  // (How well this device can play each copy straight from its provider — 3: only through the server.)
  var fmt = this._fmt = {};
  srcs.forEach(function (x) { if (typeof x.fmt === 'number') fmt[x.alt] = x.fmt; });
  // An http-only provider on an https page: browsers block it, so the stream would have to go through the server.
  // With a direct (http) address set up, this device can switch to it and play straight from the provider.
  if (first.mixed && !first.proxy && r.directAddress && location.protocol === 'https:' && S.settings.directSwitch !== 'off' && !opts.relayOk) {
    var pref = V.ls.get('directSwitch', '');
    if (S.settings.directSwitch === 'auto' || pref === 'yes') { V.handoff(it, opts.startAt); return false; }
    if (pref !== 'no') {
      this._msg(null);
      V.dialog({
        title: V.t('Play straight from the provider?'),
        body: '<p>' + V.t('This provider only works over plain http, which browsers block on a secure (https) page — so it would have to play through the server.') + '</p><p>' + V.t('This device can switch to <b>{directAddress}</b> instead and play it directly. You stay signed in.', { directAddress: V.esc(r.directAddress) }) + '</p>' +
          '<label class="check"><input type="checkbox" data-remember checked><span>' + V.t('Remember on this device') + '</span></label>',
        actions: [
          { label: V.t('Through the server'), fn: function (d) { if (V.$('[data-remember]', d).checked) V.ls.set('directSwitch', 'no'); self.load(it, Object.assign({}, opts, { relayOk: true })); } },
          { label: V.t('Switch and play'), primary: true, fn: function (d) { if (V.$('[data-remember]', d).checked) V.ls.set('directSwitch', 'yes'); V.handoff(it, opts.startAt); } },
        ],
      }).then(function (v) { if (v === null && token === self.token) V.closePlayer(); });
      return false;
    }
  }
  return true;
};

Object.defineProperty(PP, 'url', { configurable: true, get: function () {
  var it = this.it;
  if (!it) return '';
  if (this.alt >= 0 && it.a && it.a[this.alt]) return it.a[this.alt].u;
  return it.u;
} });
Object.defineProperty(PP, 'headers', { configurable: true, get: function () {
  var it = this.it;
  if (this.alt >= 0 && it.a && it.a[this.alt]) return it.a[this.alt].h || {};
  return it.h || {};
} });

  /**
   * This copy can only play through the server (its provider blocks web players, needs special headers…): if another
   * copy of the same title can play straight from its provider, use that one instead (checks up to three).
   */
PP._directCopy = function (it, force, plan) {
  var self = this;
  var direct = function (p) { return p.some(function (a) { return a.via === 'direct' || a.via === 'split' || a.via === 'browser' || a.via === 'local'; }); };
  if (force || direct(plan) || (this.reachInfo && this.reachInfo.noPlay) || !this._altsLeft || !this._altsLeft.length || it.t === 'catchup') return Promise.resolve(plan);
  var orig = { alt: this.alt, info: this.reachInfo, mok: this._mixedOk, vod: this.vod };
  var busy = this._busyAlts || [];
  // (Not one someone here is already using, nor one the server already found this device can only play through it:
  // each look takes a second or two, which on a PlayStation — where most films can only play that way — added up.)
  var fmt = this._fmt || {};
  var cands = this._altsLeft.filter(function (x) { return busy.indexOf(x) < 0 && !(fmt[x] >= 3); }).slice(0, 3);
  var token = this.token;
  var at = function (i) {
    // (Another title started meanwhile: leave its alt, reach info and live/VOD state alone.)
    if (token !== self.token) return plan;
    if (i >= cands.length) { self.alt = orig.alt; self.reachInfo = orig.info; self._mixedOk = orig.mok; self.vod = orig.vod; return plan; }
    self.alt = cands[i];
    return self._plan(it, force).then(function (p) {
      if (!direct(p)) return at(i + 1);
      // Use this copy; the first one stays as a backup.
      self._altsLeft = [orig.alt].concat(self._altsLeft.filter(function (x) { return x !== cands[i]; }));
      return p;
    }, function () { return at(i + 1); });
  };
  return at(0);
};

  /** The ways to try, best first (a promise). */
PP._plan = function (it, force) {
  var self = this;
  return Promise.resolve().then(function () { return self._planNow(it, force); }).then(function (p) {
    // A raw MPEG-TS stream on a device that can't play one (a PlayStation, some TVs): only the ways that change it.
    // (The other two were tried first on every channel, each start — the second asking the provider for the stream only
    // to turn it down, one connection and a second or more gone — and "can't play MPEG-TS" is what it said in the end.)
    var ts = (self.reachInfo && self.reachInfo.kind) === 'ts' && !V.nativePlays('ts');
    if (!ts) return p;
    // (mpegts.js is only loaded when a raw channel is played: fetched now, to be asked. Not being there yet was taken for
    // "can't": every raw channel was converted by the server, on computers that play it straight from the provider —
    // and as none was ever tried, it was never loaded either.)
    var MS = window.ManagedMediaSource || window.MediaSource;
    return (window.mpegts || !MS ? Promise.resolve() : V.loadScript('/vendor/mpegts.js')).then(function () {
    try { ts = !(window.mpegts && mpegts.getFeatureList().mseLivePlayback); } catch (e) { ts = false; }
    if (!ts) return p;
    var can = p.filter(function (x) { return !(x.via === 'direct' && x.kind === 'ts') && !(x.via === 'relay' && x.kind === '?'); });
    return can.length ? can : p;
    }, function () { return p; });
  });
};
PP._planNow = function (it, force) {
  var self = this;
  if (it.offlineUrl) return [{ via: 'direct', kind: 'native', url: it.offlineUrl }];
  var url = this.url;
  if (!url) throw new Error(V.en('This has no stream address.'));
  var ff = S.settings.ffmpeg;
  var sessions = ff ? [{ via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }] : [];
  // The sound didn't play (AC-3…): convert in this browser, else on the server.
  if (force === 'browser') return [{ via: 'browser', kind: 'mb', url: (this.reachInfo && this.reachInfo.url) || url }].concat(ff ? [{ via: 'session', mode: 'remux' }] : []);
  if (force === 'remux' || force === 'transcode') {
    if (!ff) throw new Error(V.en('The server can’t convert videos (ffmpeg isn’t installed).'));
    return [{ via: 'session', mode: force }];
  }
  var routing = S.settings.routing || 'direct-first';
  var g = V.guessKind(url, it);
  var hasHeaders = Object.keys(this.headers).length > 0;
  if (it.dr && !navigator.requestMediaKeySystemAccess) throw new Error(V.en('This channel is copy-protected (DRM) and this browser can’t play protected streams.'));
  if (it.dr && !window.isSecureContext) throw new Error(V.en('Copy-protected (DRM) channels need a secure (https) address for this server.'));
  var q = this._quality();
  if (q && ff && it.t !== 'radio' && g !== 'hls' && g !== 'dash') sessions = [{ via: 'session', mode: 'transcode', height: q }];
  // A smaller picture the viewer chose (the player's menu → Quality, kept for what's played next): that first, and the
  // stream as it is only if the server can't. (It was the other way round: the next channel played full size after all —
  // or, on the slow connection it was chosen for, spent 16 to 24 seconds failing to before the small one was tried.)
  // (A stream that comes in several sizes is held to that size as it plays: _cap.)
  var small = q && q <= 720 && sessions.length === 1 && sessions[0].height;
  var inOrder = function (p, kind) { return small && kind !== 'hls' && kind !== 'dash' ? sessions.concat(p) : p.concat(sessions); };

  if (g === 'local') {
    var parts = url.split(':');
    if (it.growAt) { if (sessions.length) return sessions; throw new Error(V.en('It’s still being recorded.')); } // (a recording still going on: read as it grows, by the server — dvr.js)
    return [{ via: 'local', kind: 'native', url: '/api/local/' + parts[1] + '/' + parts[2] }].concat(sessions);
  }
  if (g === 'file') return [{ via: 'local', kind: 'native', url: '/api/file/' + encodeURIComponent(it.t === 'catchup' ? it.catchupOf : it.k) + '?alt=' + this.alt }].concat(sessions);
  if (g === 'proto') {
    if (ff) return sessions;
    throw new Error(V.en('Browsers can’t play {kind} streams, and the server can’t convert them (ffmpeg isn’t installed).', { kind: url.split(':')[0].toUpperCase() }));
  }
  var mixed = location.protocol === 'https:' && /^http:/i.test(url);
  var plan = [];
  var key = it.t === 'catchup' ? it.catchupOf : it.k;
  // Ask the server how this browser can reach the provider itself (it checks what the browser would be told).
  var fallback = function () { return self._planGuess(it, url, g, hasHeaders, mixed, routing, sessions, plan); };
  if (!(routing !== 'server' && /^https?:/i.test(url))) return fallback();
  // (A later title started while asking: its reach info and live/VOD state aren't this one's to set.)
  var tok = this.token;
  // An http stream on this https page: fine when this browser has been told to allow it for the site.
  return (mixed && !V.relayOn() ? V.mixedOk(url) : Promise.resolve(false)).then(function (mok) {
  if (tok !== self.token) return [];
  if (mok) mixed = false;
  self._mixedOk = mok;
  var pre = self._preReach;
  self._preReach = null; // (once: a reload or another copy asks again)
  var known = pre && pre.token === tok && pre.k === key && pre.alt === self.alt && pre.mok === !!mok && it.t !== 'catchup' ? Promise.resolve(pre.info) : null;
  var reach = function () { return V.api('/api/play/reach', { body: { k: key, alt: self.alt, url: it.t === 'catchup' ? url : undefined, origin: location.origin, ua: navigator.userAgent, mixedOk: mok || undefined, caps: V._caps || (V._caps = V.playCaps()) } }); };
  // (Nothing gets through: asked again once it does — see _sources.)
  return (known || reach().then(null, function (e) {
    if (tok !== self.token || !self._cutOff(e)) return null;
    return self._there().then(function (there) { return there || tok !== self.token ? null : self._untilThere(tok).then(function (back) { return back ? reach() : null; }); });
  })).then(null, function () { return null; }).then(function (info) {
    if (tok !== self.token) return [];
    if (!info) return fallback();
    // (A server from before it knew about this still says "blocked": go by what the browser said.)
    if (info.blocked === 'mixed' && mok) { self.reachInfo = info; return fallback(); }
    {
      self.reachInfo = info;
      if (info.finite) self.vod = it.t !== 'live';
      // (A kind of picture this device has shown it can't: converted right away. V.cantShow)
      if (info.noShow && routing !== 'direct-only' && reencoded(sessions)) return reencoded(sessions);
      // (A sound or picture its own player has shown it can't play: not handed it again. V.cantOwn)
      var asIs = !(info.noPlay && sessions.length && routing !== 'direct-only');
      if (!asIs && V.crumb) V.crumb('player', 'this device’s own player can’t play what’s in this file: converting it straight away');
      // A plain-http stream relay can't be used from an https page (the browser blocks it): through the server instead.
      if (info.relay && location.protocol === 'https:' && /^http:/i.test(info.url || '')) info.blocked = 'mixed';
      if (!info.blocked && info.kind !== 'ffmpeg' && asIs) plan = self._directRoutes(info, it);
      // MKV films whose codecs this browser decodes (Chrome, Edge): try the browser's own player first.
      if (info.kind === 'ffmpeg' && !info.blocked && V.mkvPlays(info.codecs)) plan = [{ via: 'direct', kind: 'native', url: info.url || url, mkv: true }];
      // Files the provider lets this page read: this browser can convert them itself (MKV, AC-3 sound…) before the
      // server has to.
      // (For files the server doesn't ask whether the page may read them — a <video> doesn't need it — so the
      // conversion finds out itself, at once.)
      if (!info.blocked && !q && V.mbSupported() && (it.t === 'movie' || it.t === 'episode' || (info.finite && it.t !== 'live' && it.t !== 'radio')) && (info.kind === 'ffmpeg' || info.kind === 'native' || (info.kind === 'ts' && info.mse))) plan.push({ via: 'browser', kind: 'mb', url: info.url || url });
      // (iPhones and iPads: the server's conversion before this browser's own — there it often hung, and the server's
      // started in a few seconds.)
      if (V.device.ios && sessions.length && routing !== 'direct-only') { var mbs = plan.filter(function (x) { return x.via === 'browser'; }); if (mbs.length) { plan = plan.filter(function (x) { return x.via !== 'browser'; }); sessions = sessions.slice(0, 1).concat(mbs, sessions.slice(1)); } }
      if (info.kind === 'ffmpeg') return routing === 'direct-only' ? plan : inOrder(plan, info.kind);
      if (routing === 'direct-only') {
        if (!plan.length) throw new Error(info.blocked === 'headers' ? V.en('This channel needs special headers that browsers can’t send. Ask the admin to allow playback through the server.') : info.blocked === 'mixed' ? V.en('This page is https but the stream is plain http, which browsers block. Ask the admin to allow playback through the server.') : V.en('The provider doesn’t let browsers play this directly. Ask the admin to allow playback through the server.'));
        return plan;
      }
      // Through the stream relay: this server doesn't pass the stream along as well (when the relay can't get it,
      // neither could the server — its own reading goes through the relay too). What the browser can't play as it is
      // is converted: in this browser first (above), else on the server.
      if ((!info.relay || info.blocked) && asIs) plan.push({ via: 'relay', kind: info.kind === 'dash' ? 'dash' : '?', url: url });
      return info.kind === 'dash' && it.dr ? plan : inOrder(plan, info.kind);
    }
  });
  });
};

/**
 * Does this browser let this https page load plain-http addresses from the stream's host? Browsers block it ("mixed
 * content") unless the viewer allows it for this site — Chrome/Edge: the icon left of the address → Site settings →
 * Insecure content → Allow. A tiny request to the host answers it; remembered for the visit.
 */
/** Some lists' streams go through the stream relay: then a device never contacts a provider by itself (no checks, no guesses). */
V.relayOn = function () { return !!(S.settings && S.settings.relayLists && S.settings.relayLists.length); };
V.mixedOk = (function () {
  var memo = {};
  return function (url) {
    if (location.protocol !== 'https:' || !/^http:/i.test(url || '')) return Promise.resolve(true);
    var m = /^http:\/\/([^/?#]+)/i.exec(url);
    if (!m || !window.fetch) return Promise.resolve(false);
    var host = m[1];
    if (memo[host]) return memo[host];
    memo[host] = new Promise(function (res) {
      var t = setTimeout(function () { res(false); }, 4000);
      fetch('http://' + host + '/favicon.ico', { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then(function () { clearTimeout(t); res(true); }, function () { clearTimeout(t); res(false); });
    }).then(function (ok) { (V._mixedHosts || (V._mixedHosts = {}))[host] = ok; return ok; });
    return memo[host];
  };
})();
/** Where this browser keeps the "Insecure content" switch for a site (null: it has none). */
V.mixedHowTo = function () {
  var ua = navigator.userAgent;
  if (/SamsungBrowser|Tizen|Web0S|webOS|SMART-TV|CrKey|Android|iPhone|iPad/i.test(ua)) return null;
  if (/Edg\//.test(ua)) return { browser: 'Edge', steps: [V.t('Click the lock (or “Not secure”) icon to the left of the address.'), V.t('Choose <b>Permissions for this site</b>.'), V.t('Set <b>Insecure content</b> to <b>Allow</b>.'), V.t('Reload this page.')] };
  if (/Chrome\//.test(ua)) return { browser: 'Chrome', steps: [V.t('Click the icon to the left of the address (the sliders or lock).'), V.t('Choose <b>Site settings</b>.'), V.t('Set <b>Insecure content</b> to <b>Allow</b>.'), V.t('Come back to this tab and reload it.')] };
  if (/Firefox\//.test(ua)) return { browser: 'Firefox', steps: [V.t('Click the lock icon to the left of the address.'), V.t('Click the arrow next to <b>Connection secure</b>.'), V.t('Click <b>Disable protection for now</b> (Firefox asks again in a new visit).')] };
  return null;
};
/** Once per device: playing an http stream through the server because of https — tell the viewer how to go direct. */
V.mixedTip = function () {
  var how = V.mixedHowTo();
  if (!how || V.ls.get('mixedTipShown', 0)) return;
  V.ls.set('mixedTipShown', Date.now());
  V.toast(V.t('This plays through the server because the stream is http and this page is https. You can let {browser} play it directly.', { browser: how.browser }), { ms: 15000, action: { label: V.t('How'), fn: V.mixedHelp } });
};
V.mixedHelp = function () {
  var how = V.mixedHowTo();
  V.dialog({
    title: V.t('Play http streams directly'),
    body: '<p>' + V.t('Most providers send their streams over plain <b>http</b>. This site is <b>https</b>, and browsers refuse to load http video into an https page unless you allow it for this site — so those streams go through the server instead.') + '</p>' +
      (how ? '<p>' + V.t('In {browser}:', { browser: how.browser }) + '</p><ol>' + how.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol><p class="dim small">' + V.t('This only affects this site. Nothing else on the page changes.') + '</p>' : '<p>' + V.t('This browser has no setting for it. Opening the site at its plain http address (on your home network) plays these streams directly.') + '</p>'),
    actions: [{ label: V.t('Close'), value: true }, { label: V.t('Check now'), primary: true, fn: function (d) {
      var it = V.player && V.player.it;
      var url = (it && (V.player.url || it.u)) || '';
      // (Not playing one: any provider address that's plain http — not this machine's, which is always allowed.)
      for (var mi = 0; mi < S.items.length && !/^http:/i.test(url); mi++) if (/^http:/i.test(S.items[mi].u || '') && !/^http:\/\/(localhost|127\.|\[::1\])/i.test(S.items[mi].u)) url = S.items[mi].u;
      if (!/^http:/i.test(url)) { V.toast(V.t('None of the streams here use plain http.')); return false; }
      return new Promise(function (res) { setTimeout(res, 50); }).then(function () {
        var m = /^http:\/\/([^/?#]+)/i.exec(url);
        return fetch('http://' + (m ? m[1] : '') + '/favicon.ico', { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).then(function () { return true; }, function () { return false; });
      }).then(function (ok) {
        V.toast(ok ? V.t('Allowed — http streams now play straight from the provider.') : V.t('Not allowed yet. Follow the steps, then reload the page.'));
        if (ok) setTimeout(function () { location.reload(); }, 1200);
        return ok;
      });
    } }],
  });
};
  /** The server couldn't check (or routing is server-only): the old way — guess, try direct, then the server. */
PP._planGuess = function (it, url, g, hasHeaders, mixed, routing, sessions, plan) {
  var self = this;
  // (With the stream relay in use, the server couldn't be asked: don't go to the provider directly.)
  var direct = routing !== 'server' && !hasHeaders && !mixed && (g !== 'ffmpeg') && !V.relayOn();
  if (g === 'dash') {
    if (direct) plan.push({ via: 'direct', kind: 'dash', url: url });
    if (routing !== 'direct-only') plan.push({ via: 'relay', kind: 'dash', url: url });
    if (!it.dr && routing !== 'direct-only') plan = plan.concat(sessions);
    // (Nothing this browser may try: say why, as below, not just "couldn't be played".)
    if (!plan.length && routing === 'direct-only') throw new Error(hasHeaders ? V.en('This channel needs special headers that browsers can’t send. Ask the admin to allow playback through the server.') : mixed ? V.en('This page is https but the stream is plain http, which browsers block. Ask the admin to allow playback through the server.') : V.en('Browsers can’t play this format directly. Ask the admin to allow playback through the server.'));
    return plan;
  }
  // No file extension: ask the server what it is (it reads only the first bytes), then connect directly.
  var tok = this.token;
  var sniff = direct && g === 'unknown' ? V.api('/api/play/relay', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: this.alt, url: it.t === 'catchup' ? url : undefined, sniff: true } }).then(function (sn) {
    if (sn.finite && tok === self.token) self.vod = it.t !== 'live'; // (not on a title started since)
    g = { hls: 'hls', ts: 'ts', native: 'native', dash: 'dash', ffmpeg: 'ffmpeg' }[sn.kind] || 'unknown';
    if (g === 'ffmpeg') direct = false;
  }, function () {}) : Promise.resolve();
  return sniff.then(function () {
  if (direct) {
    var order = { hls: ['hls'], ts: ['ts'], native: ['native'], dash: ['dash'], unknown: ['ts', 'hls', 'native'] }[g] || ['native'];
    order.forEach(function (k) { plan.push({ via: 'direct', kind: k, url: url }); });
  }
  if (routing !== 'server' && !hasHeaders && !mixed && !V.relayOn() && (g === 'ffmpeg' || g === 'native') && self.vod && !self._quality() && V.mbSupported()) plan.push({ via: 'browser', kind: 'mb', url: url });
  if (routing === 'direct-only') {
    if (!plan.length) throw new Error(hasHeaders ? V.en('This channel needs special headers that browsers can’t send. Ask the admin to allow playback through the server.') : mixed ? V.en('This page is https but the stream is plain http, which browsers block. Ask the admin to allow playback through the server.') : V.en('Browsers can’t play this format directly. Ask the admin to allow playback through the server.'));
    return plan;
  }
  plan.push({ via: 'relay', kind: '?', url: url });
  return plan.concat(sessions);
  });
};

  /**
   * Every way this browser can get the stream straight from the provider, best first.
   * Browsers only demand the provider's permission (CORS) when JavaScript reads the video (hls.js, mpegts.js,
   * Shaka). The browser's own player doesn't need it, and neither do video segments the provider allows even when
   * its playlists don't.
   */
PP._directRoutes = function (info, it) {
  var out = [];
  var helper = V.directHelper();
  var k = info.kind, u = info.url;
  var add = function (r) { if (!out.some(function (x) { return x.via === r.via && x.kind === r.kind && x.url === r.url && !!x.native === !!r.native; })) out.push(r); };
  // 1. The provider allows web players (or this computer has the direct-streams helper installed).
  if (info.mse || (helper && k !== 'native')) add({ via: 'direct', kind: k, url: u, helper: !info.mse });
  // 2. The browser's own player: no permission needed.
  if (k === 'native') add({ via: 'direct', kind: 'native', url: u });
  if (k === 'hls' && V.nativePlays('hls')) add({ via: 'direct', kind: 'hls', native: true, url: u });
  if (k === 'ts' && V.nativePlays('ts')) add({ via: 'direct', kind: 'native', url: u });
  // 3. A raw MPEG-TS channel that the provider also serves as HLS.
  var alt = info.alt;
  if (alt) {
    if (alt.mse) add({ via: 'direct', kind: 'hls', url: alt.url });
    if (V.nativePlays('hls')) add({ via: 'direct', kind: 'hls', native: true, url: alt.url });
    if (alt.split) add({ via: 'split', kind: 'hls', url: alt.splitUrl });
  }
  // 3b. The same, worked out here: Xtream Codes panels serve every raw TS channel as HLS too (…/123.ts →
  // …/live/user/pass/123.m3u8), and browsers with their own HLS player (Safari, phones, TVs, Chrome 142+) need no
  // permission for it. A wrong guess fails in a moment.
  if (k === 'ts' && !info.mse && !alt && V.nativePlays('hls') && it.t === 'live') {
    var xm = /^(https?:\/\/[^/]+)(?:\/live)?\/([^/]+)\/([^/]+)\/(\d+)(?:\.ts)?(\?.*)?$/.exec(u || '');
    if (xm && xm[2] !== 'movie' && xm[2] !== 'series') add({ via: 'direct', kind: 'hls', native: true, url: xm[1] + '/live/' + xm[2] + '/' + xm[3] + '/' + xm[4] + '.m3u8' + (xm[5] || '') });
  }
  // 4. Playlists through the server (a few KB), all the video straight from the provider.
  if (k === 'hls' && info.split) add({ via: 'split', kind: 'hls', url: info.splitUrl });
  if (k === 'dash' && !info.mse) add({ via: 'split', kind: 'dash', url: u });
  return out;
};

/** The size the viewer chose (Settings → Quality, or the player's menu): 0 for "as it comes". */
PP._quality = function () {
  var q = V.pref('quality') || 'auto';
  var n = parseInt(q, 10);
  return n > 0 ? n : 0;
};
/**
 * Data saver (Settings → Playing): on, or on only away from home — the server says whether this device reached it
 * from outside the home network; the browser, where it tells, whether it's on mobile data.
 * It never has anything converted that would play as it is: a stream that comes in several sizes is held to 480p,
 * less is buffered ahead, and what the server has to convert anyway is made smaller.
 */
V.dataSaver = function () {
  var p = V.pref('dataSaver');
  if (p === true || p === 'on') return true;
  if (p !== 'away') return false;
  var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return !!(S.away || (c && (c.saveData || c.type === 'cellular')));
};
/** The tallest picture to pick from a stream that comes in several sizes. */
PP._cap = function () { return this._quality() || (V.dataSaver() ? 480 : 0); };

PP._attempt = function (a, token, startAt) {
  var self = this;
  // The sound goes through Web Audio (volume boost, audio sync, clear dialogue, night mode) but this way of playing
  // can't be read by the page, so it would be silent: start it on a fresh element (before listening to it).
  if (this._audioSrc && !(V.audioReadable ? V.audioReadable(this, a) : !(a.via === 'direct' && (a.kind === 'native' || a.native)))) this._replaceVideo();
  return new Promise(function (resolve, reject) {
    var v = self.video;
    var done = false, dead = false;
    // (Only its own: an old attempt finishing late mustn't unhook the one that's running now.)
    var cleanup = function () { clearTimeout(timer); v.removeEventListener('playing', ok); v.removeEventListener('error', onErr); v.removeEventListener('canplay', onCanPlay); if (self._failNow === fail) self._failNow = null; };
    var ok = function () {
      if (done) return;
      var vid = self.it && (self.it.t === 'movie' || self.it.t === 'episode' || self.it.t === 'live' || self.it.t === 'catchup');
      if (vid && a.via !== 'session' && !v.videoWidth && !(v.audioTracks && v.audioTracks.length === 0 && false)) {
        // Give the decoder a moment, then decide.
        setTimeout(function () { if (done) return; if (!v.videoWidth && self._hasVideoTrack(a)) fail(new Error(V.en('This browser couldn’t decode the video.'))); else { done = true; cleanup(); resolve(); } }, 700);
        return;
      }
      done = true; cleanup(); resolve();
    };
    var fail = function (e) { if (!done) { done = dead = true; cleanup(); reject(e instanceof Error ? e : new Error(String(e))); } };
    var onErr = function () { fail(V.techErr(self._mediaErr(), self._mediaDetail())); };
    var onCanPlay = function () { if (self._blocked) ok(); };
    v.addEventListener('playing', ok);
    v.addEventListener('error', onErr);
    v.addEventListener('canplay', onCanPlay);
    // Direct attempts give up quickly so the server can take over.
    // (How long each way gets before the next is tried. Short, so a start that's stuck doesn't keep the viewer waiting:
    // the server's conversion — usually what comes next — has had a head start meanwhile, see _warmSession. The
    // conversion in this browser had 45 s: on iPhones it could hang that long before the server took over.)
    // (Off screen when the time runs out: an iPhone holds the start back until the app is looked at again, so the
    // attempt gets its time again from then rather than failing over to the next way.)
    var limit = a.via === 'session' ? 30000 : a.via === 'browser' ? 8000 : a.via === 'direct' || a.via === 'split' ? (V.signMedia() ? 12000 : 8000) : 12000; // (a TV's player is slower to get going)
    var hid0 = V.hiddenMs();
    var outOfTime = function (now) {
      if (done) return;
      // (Looked at every 2 s while off screen, not on the browser's word: an iPhone's home-screen app doesn't always
      // say it's back. Back on screen: the time it was away is given again.)
      if (now !== true && document.hidden) { timer = setTimeout(outOfTime, 2000); return; }
      var away = V.hiddenMs() - hid0;
      hid0 = V.hiddenMs();
      if (now !== true && away > 1000) { timer = setTimeout(outOfTime, Math.min(limit, away)); return; }
      // (What the video element had by then, for the report: nothing at all is the provider or the network, some of it
      // and still not playing is this device's player.)
      var bufd = 0; try { for (var bi = 0; bi < v.buffered.length; bi++) bufd += v.buffered.end(bi) - v.buffered.start(bi); } catch (e) {}
      var said = { ready: v.readyState, network: v.networkState, buffered: Math.round(bufd * 10) / 10, size: (v.videoWidth || 0) + '×' + (v.videoHeight || 0), paused: !!v.paused };
      // (A conversion that had answered: what was sent, how long this player had with it, and what it fetched of it —
      // filled in when the server says, before the conversion is ended. 3.0.9)
      if (a.via === 'session' && self.sessionId && answered) {
        var si = self.sessionInfo || {};
        said.answered = Date.now() - answered; said.video = [si.vcodec, si.height, si.mode, si.seg].filter(Boolean).join(' ');
        V.api('/api/session/' + self.sessionId + '/ping?start=1', { method: 'POST' }).then(function (r) { if (r && r.asked) said.served = r.asked; }, function () {});
      }
      fail(V.techErr(V.en('It didn’t start in time.'), said));
    };
    var timer = setTimeout(outOfTime, limit), began = Date.now(), answered = 0;
    // (3.2.1: a device's own player that has the file and can't do anything with it. A PlayStation given a film with Dolby
    // sound loads half a minute of it, says it knows nothing about it yet, and leaves it at that: the 12 seconds it's given,
    // because it can be slow to get going — 6 at most where it works —, were sat out every time, with the server's
    // conversion ready since the sixth. Three seconds of that and it's over. And 8 seconds are enough, as elsewhere, once
    // the conversion is there and this has shown nothing.)
    var own = (a.via === 'direct' || a.via === 'local') && (a.kind === 'native' || a.native) && self.it.t !== 'live' && self.it.t !== 'radio';
    var stuckAt = 0, watch = own ? setInterval(function () {
      if (done) return clearInterval(watch);
      if (document.hidden || v.paused && self._blocked) { stuckAt = 0; return; }
      var n = 0, i, now = Date.now(), w = self._warmS;
      try { for (i = 0; i < v.buffered.length; i++) n += v.buffered.end(i) - v.buffered.start(i); } catch (e) {}
      if (v.readyState > 0 || n < 5) stuckAt = 0; else if (!stuckAt) { stuckAt = now; if (self._warmNow) self._warmNow(); }
      var had = stuckAt && now - stuckAt >= 3000;
      if (had) self._ownStuck = { k: self.it.k, alt: self.alt };
      if (had || (limit > 8000 && w && w.ready && now - began - (V.hiddenMs() - hid1) >= 8000 && v.readyState < 2)) outOfTime(true);
    }, 500) : 0, hid1 = V.hiddenMs();
    // A server conversion that's still showing nothing after 25 s: the conversion is usually fine and it's this
    // browser's player that's stuck (some TV and console browsers claim hls.js support that doesn't work). Swap to
    // the other HLS player once; whichever starts is remembered for this device.
    var swap = function () {
      var h = self._hlsAttach;
      // (Only this attempt's own playlist: the server may still be starting the conversion after 25 s.)
      if (done || token !== self.token || !h || h.token !== token || h.a !== a || v.readyState > 0) return;
      var other = self._hlsWay === 'hlsjs' ? (V.nativePlays('hls') && !V.hlsjsSure() ? 'native' : '') : (window.Hls && Hls.isSupported() ? 'hlsjs' : '');
      if (!other) return;
      if (V.crumb) V.crumb('player', 'nothing after 25 s with ' + self._hlsWay + ': trying ' + other);
      if (self.hls) { try { self.hls.destroy(); } catch (e) {} self.hls = null; }
      v.removeAttribute('src'); try { v.load(); } catch (e) {}
      self._forceHls = other;
      try { self._attachHls(h.a, h.token, h.url, h.rel, h.bufGoal); } catch (e) { fail(e); }
      self._forceHls = null;
    };
    var swapT = a.via === 'session' ? setTimeout(swap, 25000) : null;
    // The server's answer can take most of the 30 seconds (a slow provider: looking inside, then the first piece), and
    // this device's player was then given what was left — nothing, near the end: "It didn't start in time" from a
    // console whose conversion had just answered fine, and another half a minute for the next way of converting it. From
    // the answer the player gets 20 seconds of its own (and 15 before the other HLS player is tried). (3.0.9)
    // (A "remux" the server found it has to re-encode: the next way, "transcode", is that very conversion begun again
    // from nothing. With no other copy to go to it's this one that gets that time.)
    // A PlayStation sometimes does nothing at all with the address it's given, when the video before it has just ended: the next
    // episode's conversion stood ready for half a minute, its list never asked for, and then another copy was tried (and
    // started in three seconds). Nothing asked for 6 seconds after the answer: it's given the address once more. (3.3.0)
    var nudgeT = 0, nudge = function () {
      var h = self._hlsAttach, sid = self.sessionId, still = function () { return !done && token === self.token && !!h && h.token === token && h.a === a && self._hlsWay === 'native' && v.readyState === 0 && !document.hidden; };
      if (!sid || !still()) return;
      V.api('/api/session/' + sid + '/ping?start=1', { method: 'POST' }).then(function (r) {
        if (!still() || self.sessionId !== sid || !r || !r.asked || r.asked.list) return;
        if (V.crumb) V.crumb('player', 'the conversion is ready and this device hasn’t asked for it: given to it again');
        v.removeAttribute('src'); try { v.load(); } catch (e) {}
        self._forceHls = 'native';
        try { self._attachHls(h.a, h.token, h.url, h.rel, h.bufGoal); } catch (e) { fail(e); }
        self._forceHls = null;
      }, function () {});
    };
    self._onSession = a.via === 'session' ? function (s) {
      answered = Date.now();
      clearTimeout(nudgeT); nudgeT = setTimeout(nudge, 6000);
      var same = !!s && s.mode === 'transcode' && a.mode === 'remux' && !(self._altsLeft && self._altsLeft.length);
      if (done || (!same && Date.now() - began < 10000)) return;
      clearTimeout(timer); timer = setTimeout(outOfTime, same ? 50000 : 20000);
      clearTimeout(swapT); swapT = setTimeout(swap, 15000);
    } : null;
    var cleanup0 = cleanup;
    cleanup = function () { clearTimeout(swapT); clearTimeout(nudgeT); clearInterval(watch); cleanup0(); };
    var ok0 = ok;
    ok = function () { if (!done && a.via === 'session' && !a.native && self._hlsWay) V.ls.set('hlsWay', self._hlsWay); ok0(); };
    v.addEventListener('playing', ok);
    v.removeEventListener('playing', ok0);
    self._failNow = fail;
    // (Answers that arrive after this attempt gave up — a slow server, a timed-out start — must not start anything.)
    self._attach(a, token, startAt, function () { return dead || token !== self.token; }).catch(fail);
  });
};

  /** Does the stream have a video track at all? (radio-style audio streams don't) */
PP._hasVideoTrack = function (a) {
  if (this.hls) return (this.hls.levels || []).some(function (l) { return l.videoCodec || l.width; }) || !(this.hls.levels || []).length;
  if (this.mts) { var mi = this.mts.mediaInfo || {}; return mi.hasVideo !== false; }
  if (this.shaka) return this.shaka.getVariantTracks().some(function (t) { return t.videoCodec; });
  var v = this.video;
  if (v.videoTracks) return v.videoTracks.length > 0;
  // (Chrome can't tell "no video track" from "video not decoded": an audio file address — .mp3, .aac… — has none.)
  if (typeof v.webkitVideoDecodedByteCount === 'number') return v.webkitVideoDecodedByteCount > 0 || (this.it.t !== 'radio' && !/\.(mp3|aac|m4a|oga|ogg|opus|flac|wav)(\?|#|$)/i.test((a && a.url) || v.currentSrc || ''));
  return this.it.t === 'movie' || this.it.t === 'episode';
};

  /** Starts one way of playing (a promise). Asks the server first for relays and conversions. */
PP._attach = function (a, token, startAt, over) {
  var self = this;
  // (Stale: another title started, or this attempt already gave up and the next way is being tried.)
  var gone = function () { return token !== self.token || !!(over && over()); };
  this.offset = 0;
  this.sessionDuration = 0;
  this.attemptVia = a.via;
  var it = this.it;
  var src = it.t === 'catchup' ? it.u : null;
  var go = { kind: a.kind, url: a.url };
  var prep = Promise.resolve(go);
  if (a.via === 'relay') {
    prep = V.api('/api/play/relay', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: this.alt, url: src || undefined, sniff: go.kind === '?', sign: V.signMedia() || undefined } }).then(function (r) {
      if (r.signed) { r.url = location.origin + r.signed; return r; }
      return V.mediaUrl(r.url).then(function (u) { r.url = u; return r; });
    }).then(function (r) {
      if (gone()) return null;
      go.url = r.url;
      if (go.kind === '?') {
        if (r.finite) self.vod = true;
        go.kind = { hls: 'hls', ts: 'ts', native: 'native', dash: 'dash' }[r.kind];
        if (!go.kind) throw new Error(V.en('This format needs converting.'));
      }
      if (go.kind === 'dash') go.url = self.url;
      return go;
    });
  } else if (a.via === 'party') {
    prep = V.api('/api/party/' + a.party + '/stream', { body: { k: it.k, alt: this.alt } }).then(function (r) {
      if (gone()) return null;
      go.url = r.url; go.kind = r.kind;
      return go;
    });
  } else if (a.via === 'session') {
    // (Started early — while the way before this one was still trying: _warmSession — and that's this one: used.)
    var w = this._warmS, body = this._sessionBody(a, startAt);
    this._warmS = null;
    var askedAt = w && w.key === JSON.stringify(body) && !w.early ? w.at || Date.now() : Date.now();
    // (Given up on before it's ready — zapped on, another way: the server is told, and stops at once: _stopAsk. It used
    // to get the conversion going to the end first, holding the provider connection the next channel needed.)
    var mine = w && w.key === JSON.stringify(body), stop = mine ? w.stop : this._askId();
    var anew = function () { return V.api('/api/play/session', { body: Object.assign({ start: stop }, body) }); };
    // (Got ready early: said to be in use, and asked for again if it's gone by now — the server was restarted.)
    var asked = !mine ? anew() : !w.early ? w.p : w.p.then(function (s0) {
      return V.api('/api/session/' + s0.sessionId + '/ping?use=1', { method: 'POST' }).then(function (r) { if (r && r.alive === false) { w.early = false; stop = self._asking = self._askId(); return anew(); } return s0; }, function () { return s0; });
    }, function (e0) {
      // (Not made ahead after all — no room beside what was on, or too much work for a page that's only open: that says nothing
      // about the copy. Now it's wanted: asked for as usual. Play said "Can’t play this right now: no room".)
      if (!e0 || !e0.why) throw e0;
      w.early = false; stop = self._asking = self._askId();
      return anew();
    });
    this._asking = stop;
    if (w && !mine) { w.p.then(function (s0) { V.api('/api/session/' + s0.sessionId, { method: 'DELETE' }).catch(function () {}); }, function () {}); this._stopAsk(w.stop); }
    var answered = function () { if (self._asking === stop) self._asking = null; };
    asked.then(answered, answered);
    prep = asked.then(function (s) {
      // (Too late: end it, or it keeps converting — and holding a provider connection — with nobody watching.)
      if (gone()) { V.api('/api/session/' + s.sessionId, { method: 'DELETE' }).catch(function () {}); return null; }
      self.sessionId = s.sessionId;
      self._sessGoneAt = 0;
      if (self._onSession) self._onSession(s);
      // (Where a converted start's time goes, for Admin → Statistics: see _statStart.)
      var tt = s.t || {}, round = Date.now() - askedAt;
      // (prep: the server's own time before it looked — it was counted as the network's. 3.0.12)
      self._ph = { at: Date.now(), pre: Math.max(0, askedAt - (self._clickAt || askedAt)), prep: tt.prep || 0, look: tt.look || 0, conv: tt.conv || 0, first: tt.first || 0, net: Math.max(0, round - (tt.prep || 0) - (tt.look || 0) - (tt.conv || 0)) };
      // (Made before it was asked for: what that took says how quick its provider is, not how long anybody waited.)
      self._earlyMs = mine && w.early ? Math.max(1, (tt.look || 0) + (tt.conv || 0)) : 0;
      if (self._earlyMs) { self._ph = null; if (V.crumb) V.crumb('player', 'it was ready: made in ' + self._earlyMs + ' ms, ahead of time'); }
      if (s.audioTrack !== undefined) self.audioTrack = s.audioTrack;
      self.sessionInfo = s;
      // (Sound in a format the server can't decode — AC-4 on some broadcast channels: the picture plays without.)
      if (s.noSound && self._noSoundSaid !== it.k) { self._noSoundSaid = it.k; V.toast(V.t('This one’s sound is in a format ({x}) that can’t be converted here, so it plays without sound.', { x: ({ ac4: 'AC-4', mpegh_3d_audio: 'MPEG-H', eac3: 'E-AC-3' }[s.noSound] || String(s.noSound).toUpperCase()) }), { ms: 9000 }); }
      self.offset = s.offset || 0;
      self.sessionDuration = s.duration || 0;
      if (s.duration) self.vod = true;
      go.kind = 'hls'; go.url = s.url;
      var sid = s.sessionId;
      if (a.airplay) {
        // (The Apple TV fetches it, without this browser's sign-in: an address signed for it.)
        var pinged = setInterval(function () { self._pingSession(sid, token); }, 15000);
        clearInterval(self._pinger); self._pinger = pinged;
        return V.api('/api/cast/link', { body: { path: s.url } }).then(function (r) { go.url = location.origin + r.url; return go; });
      }
      clearInterval(self._pinger); // (never two keep-alives at once)
      self._pinger = setInterval(function () { self._pingSession(sid, token); }, 15000);
      if (s.signed) { go.url = location.origin + s.signed; return go; }
      return V.mediaUrl(go.url).then(function (u) { go.url = u; return go; });
    });
  } else if (go.url && /^\/api\/(local|file)\//.test(go.url)) {
    prep = V.mediaUrl(go.url).then(function (u) { go.url = u; return go; });
  }
  return prep.then(function (g) { if (g && !gone()) return self._attachMedia(a, token, startAt, g.kind, g.url, gone); });
};
/**
 * The conversion's keep-alive (every 15 s). 3.0.4: the server says whether it's still there — one that ended (the
 * server restarted, or it was ended elsewhere) is picked up again now, where it was, instead of the player retrying
 * its gone pieces for minutes (each answered "410 Gone").
 */
PP._pingSession = function (sid, token) {
  var self = this;
  V.api('/api/session/' + sid + '/ping', { method: 'POST' }).then(function (r) {
    if (r && r.alive === false && token === self.token && self.sessionId === sid && !self._sessGoneAt) {
      self._sessGoneAt = Date.now();
      // (Paused — a phone call, the app left for a while, a laptop asleep: picked up when it's played again. Started
      // again now, the film played by itself, sound and all, as the app was opened. 3.0.9)
      if (self.started && self.video.paused) { self._gonePaused = token; return; }
      if (V.crumb) V.crumb('player', 'the conversion ended on the server: picking it up again');
      self._fatal(V.techErr(V.en('The conversion session ended.'), { session: 'gone' }));
    }
  }).catch(function () {});
};
/**
 * The sound track to ask for: the one the viewer chose — by its number on the copy it was chosen on, by its language
 * on any other (their files' tracks aren't in the same order) — else none, and the preferred language picks it.
 * (Which track the last way of playing had picked by itself was asked for as if it had been chosen: the next copy
 * played that number whatever language it was, and a conversion got ready ahead of time didn't match and was made again.)
 */
PP._wantAudio = function () {
  var p = this._audioPick, lang = V.pref('audioLang') || ((S.profile && S.profile.langs) || [])[0] || '';
  if (!p) return { i: undefined, lang: lang };
  return p.alt === this.alt ? { i: p.i, lang: lang } : { i: undefined, lang: p.lang || lang };
};
/**
 * A point in what's being watched, as seconds into its file. The same, except for the archive of a programme joined
 * part-way: its address starts there, not at the programme's beginning. (A conversion started again — it dropped, or
 * another sound track was picked — went on that far again, past the end as often as not.)
 */
PP._inFile = function (t) { return Math.max(0, (t || 0) - ((this.it && this.it.startOffset) || 0)); };
/**
 * The next episode of the same series: the sound track and subtitles chosen in the one before, by their language (its
 * file's tracks may be in another order), or subtitles off. They went back to the usual choice at every episode. (3.0.9)
 */
PP._keepPicks = function (it, p) {
  var was = this.it;
  if (!was || was.t !== 'episode' || it.t !== 'episode' || !it.sk || was.sk !== it.sk || was.k === it.k) return;
  if (p.a && p.a.lang) this._audioPick = { i: -1, alt: null, lang: p.a.lang };
  if (p.s && p.s.lang) { this._fileSub = 0; this._subOn = { alt: null, lang: p.s.lang, forced: p.s.forced, rank: p.s.rank, n: p.s.n }; }
  this._subsOff = !!p.off;
};
/** Played straight from the provider, so with the file's first sound track: the one kept from the last episode instead. */
PP._keptAudio = function () {
  var p = this._audioPick, au = (this._fileTracks || {}).audio || [];
  if (!p) return this._askedLang(au);
  // (By its number: the file doesn't say what language its tracks are in. trackmem.js)
  if (p.kept) { p.kept = false; if (this.sessionInfo || this.mb) return; if (au[p.i]) return this.fileAudio(p.i); this._audioPick = null; return; }
  if (p.alt !== null || this.sessionInfo || this.mb || au.length < 2) return;
  var on = au.filter(function (x) { return x.def; })[0] || au[0], hit = au[V.soundIn(au, function (x) { return sameLang(x.lang, p.lang); })];
  if (sameLang(on.lang, p.lang)) this._audioPick = { i: on.i, alt: this.alt, lang: on.lang };
  else if (hit) this.fileAudio(hit.i);
};
/**
 * Played straight from the provider, in a browser that can't change a file's sound itself (Chrome, Firefox): its first
 * track, whatever "Preferred audio language" says — the same film was in that language as soon as it had to be converted.
 * Only for who chose one in their settings, once for each title, and only when the file says that its first track is in
 * another language and has one in theirs: that one then, through a copy (the picture as it is). Everybody else, and every
 * other file, goes on as it plays; and so does this one if the copy can't be made. (3.0.10)
 */
PP._askedLang = function (au) {
  var a = this.attempt, v = this.video, want = V.pref('audioLang'), me = '' + (this.it && this.it.k);
  if (!want || !a || a.via !== 'direct' || a.kind !== 'native' || au.length < 2 || this._langTried === me || (v.audioTracks && v.audioTracks.length > 1)) return;
  var on = au.filter(function (x) { return x.def; })[0] || au[0], had = String(on.lang || '').toLowerCase();
  if (!had || /^(und|mul|mis|zxx|qaa)/.test(had) || sameLang(had, want)) return;
  var hit = au[V.soundIn(au, function (x) { return sameLang(x.lang, want); })];
  if (!hit) return;
  this._langTried = me;
  this._audioPick = { i: hit.i, alt: this.alt, lang: hit.lang };
  this.load(this.it, { startAt: this._seekFrom(), plan: [{ via: 'session', mode: 'remux' }, a], quiet: true, alt: this.alt });
};
/** What /api/play/session is asked for this way of playing. */
PP._sessionBody = function (a, startAt) {
  var it = this.it;
  var body = { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: this.alt, url: it.t === 'catchup' ? it.u : undefined, mode: a.mode, seek: this.vod ? this._inFile(startAt) : 0, live: !this.vod, codecs: V.codecs(), height: a.height || this._quality() || 0, audio: this._wantAudio().i, audioLang: this._wantAudio().lang };
  if (a.audioOnly) body.audioOnly = true;
  body.caps = V.convCaps(a);
  if (V.dataSaver()) body.saver = true; // (smaller, if it's converted anyway)
  if (V.signMedia()) body.sign = true; // (signed in the same answer: server.js)
  return body;
};
/**
 * A head start: the way being tried hasn't started after 4 seconds, and a server conversion comes next — the server
 * starts getting it ready now, so if this way fails it's (nearly) there, instead of only starting then. Only when the
 * provider allows a second connection, or the film comes from the stream relay's own copy (no second connection).
 * Not needed in the end (this way started): ended at once.
 */
PP._warmSession = function (a, startAt) {
  if (this._warmS || !(S.settings && S.settings.ffmpeg)) return;
  var ri = this.reachInfo || {};
  var shared = ri.relay && this.vod;
  if (!shared && this._connLimit && this._connLimit < 2) return;
  var body = this._sessionBody(a, startAt);
  if (V.crumb) V.crumb('player', 'getting the server’s conversion ready meanwhile (' + a.mode + ')');
  var stop = this._askId(), w = { key: JSON.stringify(body), at: Date.now(), stop: stop, p: V.api('/api/play/session', { body: Object.assign({ start: stop }, body) }) };
  this._warmS = w;
  var answered = function () { w.stop = ''; };
  w.p.then(function () { w.ready = true; answered(); }, answered);
  this._warmS.p.catch(function () {});
};
/** A name for one question for a conversion, to take it back by. */
PP._askId = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 12); };
/** Takes back a question for a conversion that hasn't been answered yet. (Answered just then: it's ended as any other, by its session.) */
PP._stopAsk = function (id) { if (id) V.api('/api/play/session', { body: { cancel: id }, keepalive: true }).catch(function () {}); };
PP._dropWarm = function () {
  var w = this._warmS;
  this._warmS = null;
  if (w) { w.p.then(function (s) { V.api('/api/session/' + s.sessionId, { method: 'DELETE' }).catch(function () {}); }, function () {}); this._stopAsk(w.stop); }
};
PP._attachMedia = function (a, token, startAt, kind, url, gone) {
  var self = this, v = this.video, it = this.it;
  if (!gone) gone = function () { return token !== self.token; };
  var rel = Math.max(0, (startAt || 0) - this.offset - (it.startOffset || 0));
  // (A server copy started part-way begins at the key frame before the point asked for, a few seconds early, and the
  // player moves up to the point. A TV's or console's own player is left to start at the copy's beginning, as it
  // always has: the position it shows is right either way.)
  if (a.via === 'session' && rel > 0 && rel < 15 && V.device && V.device.tv) rel = 0;
  var bufGoal = V.tune ? V.tune.bufGoal(this) : V.dataSaver() ? 15 : 30;
  if (kind === 'hls' && a.native) {
    v.src = url;
    if (rel > 0) this._seekOnMeta(rel);
  } else if (kind === 'hls') {
    return (window.Hls ? Promise.resolve() : V.loadScript('/vendor/hls.min.js').catch(function () {})).then(function () { if (!gone()) return self._attachHls(a, token, url, rel, bufGoal); });
  } else if (kind === 'ts') {
    return (window.mpegts ? Promise.resolve() : V.loadScript('/vendor/mpegts.js')).then(function () {
      if (gone()) return;
      var r = self._attachTs(url);
      // (mpegts.js has no start position: a film resumed, or reconnected part-way, would start from the beginning.)
      if (rel > 0 && self.vod) { self._seekOnMeta(rel); self._moveUp(rel); }
      return r;
    });
  } else if (kind === 'dash') {
    return this._attachDash(url, rel, bufGoal, a.via === 'relay' ? 'all' : a.via === 'split' ? 'manifest' : '', token, gone).then(function () { if (!gone()) self._play(); });
  } else if (kind === 'mb') {
    var lim = this._connLimit || 0;
    return V.mbStart(v, url, this.vod ? this._inFile(startAt) : 0, {
      parallel: lim && lim <= 2 ? 1 : 2,
      audioTrack: this._wantAudio().i === undefined ? -1 : this._wantAudio().i,
      lang: this._wantAudio().lang,
      onError: function (e) { if (token === self.token && !gone()) self._fatal(new Error(V.en('The conversion in this browser stopped ({why}).', { why: mbSaid(e).message || String(e) }))); },
      gone: gone,
      onCtl: function (c) { self._mbPending = c; },
    }).then(function (ctl) {
      if (self._mbPending === ctl) self._mbPending = null;
      if (gone()) { ctl.stop(); return; }
      self.mb = ctl;
      if (ctl.audioTrack >= 0) self.audioTrack = ctl.audioTrack;
      self.offset = ctl.offset;
      self.sessionDuration = ctl.duration || 0;
      self._play();
    });
  } else {
    v.src = url;
    if (rel > 0) this._seekOnMeta(rel);
  }
  this._play();
};
  /**
   * Moves to `rel` once the video knows its length. Only one is waiting at a time, and a teardown drops it: an
   * attempt that never loaded mustn't move the next way of playing (e.g. a server conversion that already starts there).
   */
PP._seekOnMeta = function (rel) {
  var self = this, v = this.video;
  this._dropSeekOnMeta();
  // (Taken off by hand: older TVs ignore "once", and every later video on this player then jumped to this position.)
  var f = function () { v.removeEventListener('loadedmetadata', f, false); self._metaSeek = null; v.currentTime = rel; };
  this._metaSeek = { v: v, f: f };
  v.addEventListener('loadedmetadata', f, false);
};
/**
 * mpegts.js goes back to the beginning when it's sent to a moment that hasn't come yet. An archive that goes by the minute
 * played from up to 59 seconds before the place asked for: on to it as soon as it's here (unless it's moved meanwhile). (3.4.0)
 */
PP._moveUp = function (rel) {
  var self = this, tok = this.token, v = this.video, asked = this._seekAt, t0 = Date.now();
  var T = setInterval(function () {
    if (tok !== self.token || self.video !== v || self._seekAt !== asked || Date.now() - t0 > 30000 || (self.started && v.currentTime > rel - 1)) return clearInterval(T);
    if (self.started && self._has(rel)) { clearInterval(T); v.currentTime = rel; }
  }, 250);
};
PP._dropSeekOnMeta = function () {
  var m = this._metaSeek;
  if (m) { m.v.removeEventListener('loadedmetadata', m.f, false); this._metaSeek = null; }
};
/**
 * A browser hls.js is sure to work in: Chrome, Edge, Firefox… on a computer or a phone. Nothing after 25 seconds is the
 * connection there, not hls.js — and Chrome's own HLS player, there since version 142, gives up on a film still being
 * converted every 8 seconds or so. (One slow evening moved a laptop over to it, for good.)
 */
V.hlsjsSure = function () {
  return !!(window.Hls && Hls.isSupported && Hls.isSupported()) && !(V.device && (V.device.tv || V.device.ios)) && /(Chrome|Chromium|Firefox|Edg)\/\d/.test(navigator.userAgent);
};
PP._attachHls = function (a, token, url, rel, bufGoal) {
  var v = this.video;
  this._hlsAttach = { a: a, token: token, url: url, rel: rel, bufGoal: bufGoal };
  // This device's own HLS player worked before when hls.js didn't (some TV and console browsers): use it first.
  var preferNative = V.ls.get('hlsWay', '') === 'native' && V.nativePlays('hls') && !V.hlsjsSure();
  if (this._forceHls === 'native' || (preferNative && this._forceHls !== 'hlsjs')) {
    this._hlsWay = 'native';
    v.src = url;
    if (rel > 0) this._seekOnMeta(rel);
    this._play();
    return;
  }
  {
    if (window.Hls && Hls.isSupported()) {
      this._hlsWay = 'hlsjs';
      var q = this._cap();
      var hcfg = {
        // (A film always starts where it was asked to — at its beginning too. Left to itself hls.js takes the server's
        // copy, whose playlist is still growing, for a live stream and starts near its end: a film began however far
        // the server had got by then, some seconds in — minutes for a file on the server's own disk.)
        enableWorker: true, maxBufferLength: bufGoal, backBufferLength: 60, startPosition: this.vod ? Math.max(0, rel || 0) : -1,
        manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 4, fragLoadingMaxRetry: 6, capLevelToPlayerSize: true,
        lowLatencyMode: false, abrEwmaDefaultEstimate: V.dataSaver() ? 800000 : 3000000,
      };
      // (Buffer size and how much live TV to keep for rewinding: see tune.js.)
      if (V.tune) V.tune.hls(hcfg, this);
      // (A TV's browser, with a film: 15 s kept behind, not a minute. At the 30–50 Mbit/s of a film converted on the
      // server that minute is 200–400 MB a TV hasn't the memory for, and clearing it out is the likely cause of
      // Samsung TVs freezing for 8–11 s mid-film. Going back further fetches it again from the server.)
      if (this.vod && V.device && V.device.tv) hcfg.backBufferLength = Math.min(hcfg.backBufferLength, 15);
      // (Closed captions by name: the first in the channel's own language, the third Spanish, as it is in the Americas.
      // They were "English" on French channels too, and "Unknown CC". 3.4.0)
      var capL = V.capLangs(this.it);
      hcfg.captionsTextTrack1Label = V.langName(capL[0]); hcfg.captionsTextTrack1LanguageCode = capL[0];
      hcfg.captionsTextTrack3Label = V.langName(capL[1]); hcfg.captionsTextTrack3LanguageCode = capL[1];
      var hls = new Hls(hcfg);
      this.hls = hls;
      var self = this;
      hls.on(Hls.Events.ERROR, function (_, d) { if (self.hls === hls) self._hlsError(d); }); // (not an old, replaced one)
      hls.on(Hls.Events.MANIFEST_PARSED, function () {
        if (q) { var cap = -1; hls.levels.forEach(function (l, i) { if (l.height && l.height <= q) cap = i; }); if (cap >= 0) hls.autoLevelCapping = cap; }
        self._menuRefresh();
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function () { self._pickLangs(); self._menuRefresh(); });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, function () { self._pickLangs(); self._menuRefresh(); });
      hls.on(Hls.Events.LEVEL_SWITCHED, function () { self._menuRefresh(); });
      if (!this.vod) hls.on(Hls.Events.FRAG_BUFFERED, function (_, d) { if (self.hls === hls) self._hlsClock(d.frag); });
      hls.loadSource(url);
      hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      this._hlsWay = 'native';
      v.src = url;
      if (rel > 0) this._seekOnMeta(rel);
    } else throw new Error(V.en('This browser can’t play HLS streams.'));
  }
  this._play();
};
/**
 * A channel's pieces whose times start again without its list saying so (the provider's own source broke off and came back): hls.js
 * puts the new ones where the channel had been minutes before. What's here plays out, and then the picture stood still for a quarter of
 * a minute before it was connected to again. Seen here as the first of them comes: connected to again as soon as the old ones
 * have been shown ("waiting", in _bindVideo). (3.4.0)
 */
PP._hlsClock = function (f) {
  var was = this._clock;
  if (!f || f.type !== 'main' || typeof f.sn !== 'number') return;
  if (was && f.cc === was.cc && f.level === was.level && f.sn > was.sn && f.start < was.start - 3) {
    if (!this._clockBack && V.crumb) V.crumb('player', 'the channel’s clock has started again');
    this._clockBack = this.token;
  }
  this._clock = { sn: f.sn, cc: f.cc, level: f.level, start: f.start };
};
/**
 * A raw channel of which nothing new has come for a while, and what was here has been shown: picked up at once. Paused for five minutes
 * the browser's room for video is full (150 MB in Chrome, a good deal less on a TV), and mpegts.js stops fetching for good: once
 * that had played, the picture stood still for seven seconds and more, and the provider was said to be slow. (3.4.0)
 */
PP._dried = function () {
  var b = this.video.buffered;
  return !!this.mts && !this.vod && b.length > 0 && b.end(b.length - 1) === this._bufEnd && Date.now() - this._bufAt > 25000; // (not a provider that sends in lots: tune.js rhythm)
};
/** Connected to again at once, the same way, for that. (Not twice in a quarter of a minute: then it's another trouble, and waits as others do.) */
PP._clockAgain = function () {
  var a = this.attempt, me = this;
  if (this._clockBack !== this.token || !a || this.vod || Date.now() - (this._clockAt || 0) < 15000) return false;
  this._clockBack = null;
  this._clockAt = Date.now();
  this.load(this.it, { quiet: true, only: a, alt: this.alt, onFail: function (e) { me._fatal(e, undefined, a); } });
  return true;
};
PP._attachTs = function (url) {
  var v = this.video;
  {
    if (!(window.mpegts && mpegts.getFeatureList().mseLivePlayback)) throw new Error(V.en('This browser can’t play MPEG-TS streams.'));
    var self2 = this;
    var mcfg = {
      enableWorker: true, lazyLoad: false, autoCleanupSourceBuffer: true,
      liveBufferLatencyChasing: !this.vod, liveBufferLatencyMaxLatency: 12, liveBufferLatencyMinRemain: 3,
    };
    if (V.tune) V.tune.mts(mcfg, this);
    var p = mpegts.createPlayer({ type: 'mpegts', isLive: !this.vod, url: new URL(url, location.href).href }, mcfg);
    this.mts = p; // (before load: the guards below compare against it)
    // (Only the current one: an old, replaced player's late events mustn't fail or end the playback after it.)
    p.on(mpegts.Events.ERROR, function (type, detail, info) { if (self2.mts !== p) return; if (V.crumb) V.crumb('player', 'mpegts ' + type + '/' + detail); self2._fatal(V.techErr(self2._mtsErr(type, detail, info), { mpegts: type + '/' + detail, http: info && info.code, msg: info && info.msg })); });
    p.on(mpegts.Events.LOADING_COMPLETE, function () { if (self2.mts !== p) return; if (!self2.vod && self2.started) self2._fatal(new Error(V.en('The stream ended.'))); });
    p.on(mpegts.Events.MEDIA_INFO, function (mi) {
      if (self2.mts !== p) return;
      self2._menuRefresh();
      var MS = window.ManagedMediaSource || window.MediaSource;
      var bad = [mi && mi.videoCodec ? 'video/mp4;codecs="' + mi.videoCodec + '"' : null, mi && mi.audioCodec ? 'audio/mp4;codecs="' + mi.audioCodec + '"' : null].filter(function (t) { try { return t && MS && !MS.isTypeSupported(t); } catch (e) { return false; } });
      if (bad.length) self2._fatal(new Error(/video/.test(bad[0]) ? V.en('This browser can’t decode this stream’s video format.') : V.en('This browser can’t decode this stream’s audio format.')));
    });
    p.attachMediaElement(v);
    p.load();
  }
  this._play();
};

PP._attachDash = function (url, rel, bufGoal, viaServer, token, gone) {
  var self = this;
  return (window.shaka ? Promise.resolve() : V.loadScript('/vendor/shaka-player.compiled.js')).then(function () {
    if (!self._shakaReady) { shaka.polyfill.installAll(); self._shakaReady = true; }
    if (!shaka.Player.isBrowserSupported()) throw new Error(V.en('This browser can’t play DASH streams.'));
    var gone = self._shakaGone || Promise.resolve();
    self._shakaGone = null;
    return gone;
  }).then(function () {
    if (token !== self.token || (gone && gone())) return;
    var sp = new shaka.Player();
    self.shaka = sp;
    return Promise.resolve(sp.attach(self.video)).then(function () { return self._shakaLoad(sp, url, rel, bufGoal, viaServer, token); });
  });
};
PP._shakaLoad = function (sp, url, rel, bufGoal, viaServer, token) {
  var it = this.it;
  var cfg = { streaming: { bufferingGoal: bufGoal, rebufferingGoal: 2, retryParameters: { maxAttempts: 4, timeout: 20000 } }, manifest: { retryParameters: { maxAttempts: 2, timeout: 20000 } } };
  if (V.tune) V.tune.shaka(cfg, this);
  var q = this._cap();
  if (q) cfg.abr = { restrictions: { maxHeight: q } };
  if (it.dr) {
    if (it.dr.type === 'clearkey' && it.dr.keys) cfg.drm = { clearKeys: it.dr.keys };
    else if (it.dr.url) { var srv = {}; srv[{ widevine: 'com.widevine.alpha', playready: 'com.microsoft.playready', clearkey: 'org.w3.clearkey' }[it.dr.type] || it.dr.type] = it.dr.url; cfg.drm = { servers: srv }; }
  }
  sp.configure(cfg);
  var net = sp.getNetworkingEngine();
  var RT = shaka.net.NetworkingEngine.RequestType;
  var headers = this.headers;
  var original = new Map();
  var key = it.t === 'catchup' ? it.catchupOf : it.k;
  var alt = this.alt;
  net.registerRequestFilter(function (type, req) {
    if (type === RT.LICENSE) { if (it.dr && it.dr.headers) Object.assign(req.headers, it.dr.headers); return; }
    if (!viaServer || (viaServer === 'manifest' && type !== RT.MANIFEST)) return;
    req.uris = req.uris.map(function (u) {
      if (u.indexOf(location.origin + '/api/proxy') === 0) return u;
      var r = location.origin + '/api/dash?k=' + encodeURIComponent(key) + '&alt=' + alt + '&u=' + encodeURIComponent(u);
      original.set(r, u);
      return r;
    });
    req.headers['X-App'] = '1';
  });
  if (viaServer) {
    net.registerResponseFilter(function (type, res) {
      var k = original.has(res.uri) ? res.uri : res.originalUri;
      var o = original.get(k);
      if (o) { res.uri = o; original.delete(k); }
    });
  }
  var self = this;
  // (Only the current player's, and only errors shaka gave up on: RECOVERABLE (severity 1) ones it retries itself.)
  sp.addEventListener('error', function (ev) { var d = ev.detail || {}; if (self.shaka !== sp || d.severity === 1) return; self._fatal(V.techErr(self._shakaErr(ev.detail), { shaka: d.code, category: d.category, severity: d.severity })); });
  sp.addEventListener('trackschanged', function () { self._pickLangs(); self._menuRefresh(); });
  sp.addEventListener('variantchanged', function () { self._menuRefresh(); });
  return sp.load(url, this.vod && rel > 0 ? rel : undefined).then(function () {
    if (token !== self.token) return;
    if (sp.isLive()) self.vod = false;
  }, function (e) { throw new Error(self._shakaErr(e)); });
};

PP._shakaErr = function (e) {
  var code = e && e.code;
  var d = (e && e.data) || [];
  if (code === 1001 || code === 1002) return V.en('The stream server answered HTTP {x}{x2}.', { x: (d[1] || ''), x2: (d[1] === 403 ? ' ' + V.en('(access denied)') : '') });
  if (code === 1003) return V.en('The stream server timed out.');
  if (code >= 6000 && code < 7000) {
    if (code === 6001) return V.t('This channel is copy-protected (DRM) and this browser doesn’t support its protection.');
    if (code === 6007 || code === 6008) return V.en('The DRM licence for this channel was refused.');
    return V.t('This channel’s copy protection (DRM) couldn’t be set up.');
  }
  if (code >= 4000 && code < 5000) return V.en('The DASH manifest couldn’t be read.');
  if (code >= 3000 && code < 4000) return V.t('This browser can’t decode this stream’s format.');
  if (code >= 1000 && code < 2000) return V.en('Couldn’t load the stream.');
  return V.en('Playback error{x}.', { x: (code ? ' (' + code + ')' : '') });
};

  /**
   * The next title: with sound again, when it was the browser that started the last one muted (nobody had touched the
   * page yet: playing on opening, a TV told to play from a phone). Left muted, everything after it played silently and
   * without a word — the note about it only comes when starting with sound is refused. (Refused again: muted again,
   * and said again.) 3.0.9
   */
PP._autoUnmute = function () {
  if (!this._autoMuted) return;
  this._autoMuted = false;
  this.video.muted = false;
  this._volUi();
};
  /** Starts the video; if the browser won't autoplay with sound, starts it muted (or shows a Play button). */
PP._play = function () {
  var v = this.video, self = this;
  this._blocked = false;
  var p = v.play();
  if (!p || !p.then) return; // older browsers: play() returns nothing
  p.catch(function (e) {
    if (e.name !== 'NotAllowedError') return;
    self._autoMuted = true; // (the browser's doing, not the viewer's choice: not remembered for next time)
    v.muted = true;
    self._volUi();
    var p2 = v.play();
    (p2 && p2.then ? p2 : Promise.resolve()).then(function () {
      V.toast(V.t('Started muted — tap the sound button to unmute.'), { action: { label: V.t('Unmute'), fn: function () { self.toggleMute(false); } } });
    }, function () {
      self._blocked = true;
      self._msg({ title: V.t('Ready'), actions: [{ label: V.t('Play'), primary: true, fn: function () { self._msg(null); var p3 = v.play(); if (p3 && p3.catch) p3.catch(function () {}); } }] });
    });
  });
};

/** What an HTTP error from the stream's server means, in plain words. */
V.httpStreamMsg = function (code) {
  if (code === 404) return V.en('The provider says this stream doesn’t exist (404). It may have been removed.');
  if (code === 401 || code === 403) return V.en('The provider refused this stream ({code}). The account may be in use on another device, or expired.', { code: code });
  if (code === 429) return V.en('The provider is limiting connections right now (429). Wait a moment and try again.');
  if (code === 509 || code === 458) return V.en('The provider says too many streams are playing on this account ({code}).', { code: code });
  if (code >= 500) return V.en('The provider’s server had a problem ({code}). Try again in a moment.', { code: code });
  return V.en('The stream server answered HTTP {code}.', { code: code });
};
/** An error with the technical details kept for error reports (errors.js): what the player library said. */
V.techErr = function (msg, detail) { var e = new Error(msg); e.detail = detail; return e; };
PP._mediaDetail = function () { var e = this.video && this.video.error; return e ? { mediaError: e.code, msg: e.message || '' } : {}; };
PP._hlsError = function (d) {
  if (V.crumb) V.crumb('player', 'hls ' + (d.fatal ? 'fatal ' : '') + d.type + '/' + d.details + (d.response && d.response.code ? ' http ' + d.response.code : ''));
  // (A conversion's piece answered "410 Gone": the conversion ended on the server. Retrying won't bring it back — hls.js
  // would go on asking for minutes — so it's treated as the end now, and picked up again where it was.)
  var gone410 = d.response && d.response.code === 410 && this.sessionId;
  if (!d.fatal && !gone410) return;
  if (gone410 && this._sessGoneAt) return;
  if (gone410) this._sessGoneAt = Date.now();
  // (Once, and once more when the last time is a minute ago: a channel on all evening had its second hiccup, hours after the
  // first, end in "Reconnecting…", with what could be gone back in lost. 3.4.0)
  var now = Date.now(), may = function (t) { return !t || now - t > 60000; };
  if (d.type === Hls.ErrorTypes.NETWORK_ERROR && this.started && may(this._netRetry) && !gone410) { this._netRetry = now; this.hls.startLoad(); return; }
  if (d.type === Hls.ErrorTypes.MEDIA_ERROR && may(this._mediaRetry)) { 
    // (Emptied and filled again, it stands paused, and nobody had paused it.)
    var held = this._held(), pl;
    this._mediaRetry = now;
    this.hls.recoverMediaError();
    if (!held && this.video.paused && (pl = this.video.play()) && pl.catch) pl.catch(function () {});
    return;
  }
  var code = d.response && d.response.code >= 100 ? d.response.code : 0;
  var msg;
  if (code === 410 && this.sessionId) msg = V.en('The conversion session ended.');
  else if (code === 502 && this.attemptVia === 'relay') msg = V.en('The server couldn’t reach the stream. It may be offline.');
  else if (code) msg = V.httpStreamMsg(code);
  else if (/Incompatible|codec/i.test(d.details)) { msg = V.t('This browser can’t decode this stream’s video or audio.'); if (this.attempt && this.attempt.via === 'session' && this.attempt.mode === 'remux' && this.sessionInfo && this.sessionInfo.seg === 'fmp4') this._copyFailed(); }
  else if (/manifestParsingError/i.test(d.details)) msg = V.en('That address doesn’t point to a playable stream.');
  else if (d.type === Hls.ErrorTypes.NETWORK_ERROR) msg = this._netMsg();
  else msg = V.en('Playback error ({details}).', { details: d.details });
  this._fatal(V.techErr(msg, { hls: d.type + '/' + d.details, http: code || undefined, reason: d.reason || (d.error && d.error.message) || undefined, frag: d.frag ? d.frag.sn : undefined }));
};
/**
 * A stream that couldn't be fetched, with no answer to go by. "Doesn't allow direct playback in a browser" (the
 * provider refusing other sites' pages) only when that can be so: not once it had been playing (it stopped and couldn't
 * be picked up again), nor through the stream relay, which always allows it (3.0.4: an event channel that ended said so).
 */
PP._netMsg = function () {
  if (this.attemptVia !== 'direct') return V.en('Couldn’t load the stream.');
  if (this.started) return V.en('The stream stopped and couldn’t be picked up again. It may have gone off the air.');
  if (this.reachInfo && this.reachInfo.relay) return V.en('The stream relay couldn’t get the stream. It may be offline.');
  // (Nor when the server has just seen that it does: a provider in trouble — a 503 — doesn't say so with its error. 3.0.10)
  if (this.reachInfo && this.reachInfo.mse) return V.en('Couldn’t load the stream.');
  return V.en('The provider doesn’t allow direct playback in a browser.');
};
PP._mtsErr = function (type, detail, info) {
  var code = info && info.code;
  if (type === 'NetworkError' && code >= 100) return V.httpStreamMsg(code);
  // (The browser said which part it won't take as it was handed over — "The type provided ('audio/mp4;codecs=ac-3') is
  // unsupported". Said without it, the channel wasn't remembered as one to convert (V.noDirect), and each start of a
  // Dolby channel went to the provider first, for a second or more, to find out again. 3.0.10)
  var part = /provided \('(audio|video)\/[^)]*\) is (?:unsupported|not supported)/i.exec((info && info.msg) || '');
  if (type === 'MediaError' && part) return part[1].toLowerCase() === 'video' ? V.en('This browser can’t decode this stream’s video format.') : V.en('This browser can’t decode this stream’s audio format.');
  if (type === 'MediaError') return V.t('This browser can’t decode this stream’s format.');
  if (/Unsupported|Codec|FormatError/i.test(detail + (info && info.msg))) return V.t('This browser can’t decode this stream’s format.');
  if (type === 'NetworkError') return this._netMsg();
  return V.en('Playback error ({x}).', { x: (detail || type) });
};
PP._mediaErr = function () {
  var e = this.video.error;
  if (!e) return V.en('Playback error.');
  if (e.code === 3 && this.it && this.it.dr) return V.en('This copy-protected channel couldn’t be decrypted.');
  return { 1: V.en('Playback was stopped.'), 2: V.en('A network error stopped playback.'), 3: V.en('This browser couldn’t decode the video.'), 4: V.en('This browser can’t play this format.') }[e.code] || V.en('Playback error.');
};

/** Is the stream relay there at all? _relayGone: it didn't answer, in 3 seconds or with its own words. */
PP._askRelay = function (url) {
  var self = this, m = /^(https?:\/\/.+?)\/e\//.exec(url || ''), n = (this._relayAsk = (this._relayAsk || 0) + 1);
  if (!m || !window.fetch) return;
  var is = function (gone) { if (n === self._relayAsk) self._relayGone = gone; };
  var t = setTimeout(function () { is(true); }, 3000);
  fetch(m[1] + '/health', { cache: 'no-store', credentials: 'omit' }).then(function (r) { clearTimeout(t); is(!r.ok); }, function () { clearTimeout(t); is(true); });
};
// (at, was: when this is a reconnect that failed — where the film was, and how it was playing: the failed try has cleared
// that by now, so without it there was nothing to try again, and every reconnect after the first ended in an error.)
PP._fatal = function (err, at, was) {
  if (this._failNow) { this._failNow(err); return; }
  if (!this.it) return;
  // (A reconnect is already on its way for this playback: the same broken stream often says so twice — mpegts.js's
  // "loading complete", then the video's "ended" as the last of it plays out. The second used up the reconnect count,
  // and with other copies it gave up on this one at once, cancelling the reconnect.)
  if (this._reconnFor === this.token) return;
  // (Paused, and what it comes from breaks off — a provider that hangs up on a channel nobody fetches, a line gone for a
  // moment in the night: started again there and then, the film or the channel played by itself in an empty room, and held
  // a connection. It's seen to when it's played again: _goOn. 3.4.0)
  // (By somebody, that is: _held. A file the browser plays itself, whose connection is gone for good, is paused by Chrome there and then.)
  if (at === undefined && this.started && this.video && this._held()) {
    var asks = this.el && this.el.classList && this.el.classList.contains('asks'); // ("Are you still watching?" paused it: the question stays)
    if (!this._brokeOff) {
      this._brokeOff = { err: err, go: false };
      if (V.crumb) V.crumb('player', 'broke off while paused (' + ((err && err.message) || '') + '): left until it’s played');
    }
    return asks ? undefined : this._msg(null);
  }
  // This device has no connection: reconnecting, or another copy, can only fail, and used up every try within seconds.
  // It waits for it (what's on the screen stays), and only then goes on as below. (3.0.10)
  if (this._off && !this.it.offlineUrl) {
    var meO = this, tokO = this.token;
    this._untilThere(tokO).then(function (back) {
      if (!back || tokO !== meO.token) return;
      meO._off = false; // (the server answered: whatever the browser says)
      // (It carried on by itself meanwhile — what was already fetched, or the stream picked up again.)
      if (meO.started && !meO.video.paused && meO.video.readyState > 2 && !meO._stallAt) return meO._msg(null);
      meO._fatal(err, at, was);
    });
    return;
  }
  // Through the stream relay, while the server can't be reached (restarting): the relay doesn't need it, so keep
  // reconnecting to the same relay address (good for 12 hours) instead of giving up or asking the server for another.
  // (Only when the server was reachable before and isn't now; at most 5 minutes; a retry that fails comes back here.)
  var a0 = this.attempt || was;
  // (The same while the relay itself doesn't answer — restarting after an update, its machine rebooted, or this device
  // off the internet: everything goes through it, so after 17 seconds of it being away the channel ended in an error, and
  // stayed there when the relay was back. Asked at each failure; the answer counts from the next one.)
  var relayed = !!(a0 && a0.via === 'direct' && this.reachInfo && this.reachInfo.relay);
  if (relayed) this._askRelay(a0.url);
  if (relayed && ((V._rtEver && !V.rt.open()) || this._relayGone) && this._relayHoldSince !== -1) {
    if (!this._relayHoldSince) this._relayHoldSince = Date.now();
    if (Date.now() - this._relayHoldSince < 5 * 60e3) {
      var it0 = this.it, tok0 = this.token, me0 = this, pos0 = this.vod ? (this.started ? this.position : at) || this._lastPos || 0 : 0;
      this._msg({ spin: true, title: V.t('Reconnecting…') });
      this._reconnFor = tok0;
      setTimeout(function () { if (tok0 === me0.token) me0.load(it0, { quiet: true, only: a0, alt: me0.alt, startAt: pos0 || undefined, onFail: function (e) { me0._fatal(e, me0.vod ? pos0 : undefined, a0); } }); }, 3000);
      return;
    }
    this._relayHoldSince = -1; // (given up holding for this title)
  }
  // (Smart failover with other copies to go to: one quick reconnect to this one, not four.)
  var smart = S.settings && S.settings.smartFailover !== false && this._altsLeft && this._altsLeft.length;
  var pos = !this.vod ? undefined : this.started ? this.position : at;
  // (The server says it isn't there any more: asking again won't bring it back.)
  var gone = err && err.status === 404 && /isn’t available/.test(err.message || '');
  // (A programme from the archive that broke off part-way: its address again, from where it was. The same one begins at
  // the beginning, and a raw stream can't be moved along in: 40 minutes in, it started over.)
  if (!gone && this.it.t === 'catchup' && this.started && this.onCatchupSeek && pos - (this.it.startOffset || 0) > 60) {
    var itC = this.it, tokC = this.token, meC = this;
    this._msg({ spin: true, title: V.t('Reconnecting…') });
    this._reconnFor = tokC;
    setTimeout(function () { if (tokC === meC.token) meC.onCatchupSeek(itC, pos); }, 1500);
    return;
  }
  if (!gone && (!this.vod || pos !== undefined)) {
    // A reconnect that fails comes back here for the next one. (It ended there and then, in an error on the screen: a
    // channel whose provider dropped it for a few seconds had one go, 1.5 s later, of the four it was meant to get.)
    if (!this.reconnects) this._reconnSince = Date.now();
    var it = this.it, tok = this.token, a = this.attempt || was, me = this;
    var back = function (e) { me._fatal(e, pos, a); };
    if (a && this.reconnects < (this.vod ? 3 : smart ? 1 : 4) && Date.now() - (this._reconnSince || 0) < 60e3) {
      this.reconnects++;
      this._msg({ spin: true, title: V.t('Reconnecting…') });
      this._reconnFor = tok;
      // (An address is good for so long — the stream relay's for 12 hours. A film paused one evening and gone on with the next was
      // asked for three times at the old one, and then converted though it plays as it is: a new one is asked for. 3.4.0)
      var old = !!a.url && Date.now() - (a.at || Date.now()) > 3 * 3600e3;
      setTimeout(function () { if (tok === me.token) me.load(it, old ? { quiet: true, alt: me.alt, startAt: pos } : { quiet: true, only: a, alt: me.alt, startAt: pos, onFail: back }); }, old ? 200 : 1500 * this.reconnects);
      return;
    }
    // Not the way it was playing, then, and no other copy to go to: every other way of playing this one, once, before
    // it's given up on (its HLS version, through the server, converted). (Each in turn: one that starts and drops too
    // makes way for the next. Only the first of them got its go.)
    var ways = this._droppedWays || (this._droppedWays = []);
    var way = a && [a.via, a.kind || a.mode || '', !!a.native].join(); // (not its address: that's a new one each time)
    if (a && ways.indexOf(way) < 0 && !(this._altsLeft && this._altsLeft.length)) {
      ways.push(way);
      this._msg({ spin: true, title: V.t('Reconnecting…') });
      this._reconnFor = tok;
      setTimeout(function () { if (tok === me.token) me.load(it, { quiet: true, alt: me.alt, startAt: pos, last: ways }); }, 1500);
      return;
    }
  }
  if (pos !== undefined && !this.started) this._loadAt = pos;
  this._failed(err);
};

/**
 * Played again after it broke off while it was paused (_fatal): what's still here of it first, and picked up as that runs
 * out ("waiting", or its end); at once when nothing is. (3.4.0)
 */
PP._goOn = function () {
  var b = this._brokeOff, v = this.video;
  if (!b || b.go) return;
  // (A conversion the server has ended: none of its pieces come any more. A film is begun again at once; a channel may
  // have minutes here still.)
  var gone = !!(this.sessionId && this._sessGoneAt);
  if (!v.error && !(gone && this.vod) && this._has(v.currentTime + 2)) {
    // (hls.js goes on fetching when it's told to, and says so again if it can't.)
    if (this.hls && !gone) { this._brokeOff = null; try { this.hls.startLoad(); } catch (e) {} } else b.go = true;
    return;
  }
  this._brokeOff = null;
  this._fatal(b.err, this.vod ? this.position : 0);
};

/**
 * Paused, and by the viewer: a browser that can't go on with a picture or a sound (video.error) says "paused" too, and that
 * was taken for their pause — a channel whose sound went from stereo to 5.1, or one broken piece, was picked up again and
 * stood there paused, without a word. _stopped: their last play (false) or pause (true). (3.4.0)
 */
PP._held = function () {
  var v = this.video;
  return !!v && v.paused && !v.ended && !(v.error && this._stopped === false);
};

  /**
   * Smart failover: which of the copies not tried yet work right now, all asked at once by the server (/api/play/race).
   * Resolves to its answer (also kept for 45 s), or null.
   */
PP._race = function (withCurrent) {
  var it = this.it, self = this;
  if (!it || !S.settings || S.settings.smartFailover === false) return Promise.resolve(null);
  if (this._raced && Date.now() - this._raced.at < 45000 && (!withCurrent || this._raced.cur === this.alt)) return Promise.resolve(this._raced);
  if (this._racing && this._racingFor === it.k) return this._racing;
  this._racingFor = it.k;
  var cur = this.alt;
  var ex = (this._triedAlts || []).concat(withCurrent ? [] : [cur]);
  this._racing = V.api('/api/play/race', { body: { k: it.k, exclude: ex, current: withCurrent ? cur : undefined } }).then(function (r) {
    self._racing = null;
    if (self.it !== it) return null;
    self._raced = { at: Date.now(), order: (r && r.order) || [], cur: withCurrent ? cur : null };
    if (V.crumb) V.crumb('player', 'copies tried at once: ' + self._raced.order.map(function (e) { return (e.alt + 2) + (e.ok ? ' ok ' + e.ms + 'ms' : e.busy ? ' ' + V.t('busy') : e.untested ? ' ?' : ' ' + V.t('failed')) ; }).join(', '));
    return self._raced;
  }, function () { self._racing = null; return null; });
  return this._racing;
};
  /** This copy is left for another before any way of playing it had failed: for the "Slow to start" report (_statStart). */
PP._leaving = function (why, since) { (this._leftCopies || (this._leftCopies = [])).push({ alt: this.alt, via: this.attemptVia || '', ms: Date.now() - since, why: why }); };
  /** The race found this copy failing and another one working (so trying more ways of playing this one won't help). */
PP._raceSaysSwitch = function (r) {
  if (!r || r.cur !== this.alt) return false;
  var me = r.order.filter(function (e) { return e.alt === r.cur; })[0];
  var left = this._altsLeft || [];
  return !!me && !me.ok && !me.busy && !me.untested && r.order.some(function (e) { return e.ok && left.indexOf(e.alt) >= 0; });
};
  /** A copy (still to try) whose provider answered far quicker than this one's, when this one hasn't started. */
PP._fasterCopy = function (r) {
  if (!r || r.cur !== this.alt) return null;
  var left = this._altsLeft || [], cur = this.alt;
  var me = r.order.filter(function (e) { return e.alt === cur; })[0];
  var best = r.order.filter(function (e) { return e.ok && left.indexOf(e.alt) >= 0; }).sort(function (a, b) { return a.ms - b.ms; })[0];
  if (!best) return null;
  if (me && me.ok) return me.ms > Math.max(2500, best.ms * 3) ? best : null; // (answers, but far slower)
  if (me && !me.busy && !me.untested) return best; // (didn't answer)
  // (Not looked at — its account had no room for another look: only when another copy answered quickly, and not while
  // the server is converting this one, which takes a while anyway.)
  // (The way being tried, attemptVia: `attempt` is only filled in once it has started, so this never held — a film
  // the server was converting over its account's one connection was given up after 9 s for another copy, which then
  // had to be converted from the start as well. 3.0.9)
  return this.attemptVia === 'session' ? null : best.ms < 2500 ? best : null;
};
  /** Coming straight from its provider, and hardly any of it here: too little to begin with. */
PP._trickles = function () {
  var v = this.video, n = 0;
  if (this.attemptVia !== 'direct' || !v || v.readyState > 2 || v.networkState !== 2) return false;
  try { for (var i = 0; i < v.buffered.length; i++) n += v.buffered.end(i) - v.buffered.start(i); } catch (e) {}
  return n < 2;
};
/**
 * Not started 9 seconds after it was begun, and another copy's provider answered far quicker, or this one's sends too little
 * to begin with (any: not a copy the viewer chose): to that other copy.
 * The server converting it (a console's only way, and a TV's): it was left alone until its 30 seconds were up, as
 * converting takes a while anyway. But a provider that sends nothing isn't converting — the server is asked, after 7
 * seconds, whether anything has come. The same silent copy, half a minute of it, began one episode after another. (3.4.0)
 */
PP._stallWatch = function (tk, r, loadAt, any) {
  var self = this, on = function () { return tk === self.token && !self.started; };
  clearTimeout(this._stallT);
  var look = function () {
    if (!on()) return;
    var since = Date.now() - loadAt;
    if (any && self.attemptVia === 'session') {
      var id = self._asking, quick = self._nextGood(r);
      if (!id || !quick || quick.ms > 2500) return; // (answered: it's this device that isn't ready yet)
      V.api('/api/play/session', { body: { state: id } }).then(function (s) {
        if (!on() || self._asking !== id || !s || s.got !== false) return;
        if (s.ms < 6000) { self._stallT = setTimeout(look, 6200 - s.ms); return; }
        self._leaveFor(quick, loadAt, 'nothing');
      }, function () {});
      return;
    }
    if (since < 9000) { self._stallT = setTimeout(look, 9000 - since); return; }
    var fast = self._fasterCopy(r) || (any && self._trickles() ? self._nextGood(r) : null);
    if (fast) self._leaveFor(fast, loadAt, 'slow');
    else if (any && since < 40000) self._stallT = setTimeout(look, 3000); // (its next way of being played may be the server's)
  };
  this._stallT = setTimeout(look, Math.max(0, 7000 - (Date.now() - loadAt)));
};
/** To that copy now. The one left comes back after all the others, and is then sat out: with every provider slow, it may be the one. */
PP._leaveFor = function (fast, loadAt, why) {
  if (V.crumb) V.crumb('player', 'copy ' + (this.alt + 2) + (why === 'nothing' ? ': nothing has come from its provider' : ' is slow to start') + ': copy ' + (fast.alt + 2) + ' answered in ' + fast.ms + ' ms — switching');
  this._leaving(why, loadAt);
  var again = this._again || (this._again = {}), me = this.alt;
  this._altsLeft = [fast.alt].concat(this._altsLeft.filter(function (x) { return x !== fast.alt && x !== me; }), again[me] ? [] : [me]);
  again[me] = 1;
  this._raceDone = true; // (the order's settled: straight to that copy)
  this._failed(new Error(V.en('This copy was slow to start.')));
};
  /** The next copy, in the order they're tried, that answered when it was looked at. */
PP._nextGood = function (r) {
  var ok = {};
  if (!r || r.cur !== this.alt) return null;
  r.order.forEach(function (e) { if (e.ok) ok[e.alt] = e; });
  return (this._altsLeft || []).map(function (a) { return ok[a]; }).filter(Boolean)[0] || null;
};
  /**
   * Nobody answers: no account this title's copies are on sent a word when the server asked, and this copy has been sat out
   * too. (Every way of playing every copy was, half a minute each: two minutes of "Trying copy 4" with a provider that was
   * simply down. 3.4.0)
   */
PP._nobody = function () {
  var r = this._raced, mute = {}, left = this._altsLeft || [];
  if (!r || this._everStarted || Date.now() - r.at > 150000) return false;
  r.order.forEach(function (e) { if (e.mute) mute[e.alt] = true; });
  return left.length > 0 && (!!mute[this.alt] || (this._triedAlts || []).length > 1) && left.every(function (a) { return mute[a]; });
};
  /** The copies still to try, in the order the race found them: working ones first (quickest first), failed ones last. */
PP._reorderAlts = function (raced) {
  if (!raced || !raced.order || !raced.order.length || !this._altsLeft) return;
  var left = this._altsLeft, pos = {};
  raced.order.forEach(function (e, i) { pos[e.alt] = { i: i, bad: e.mute || (!e.ok && !e.untested && !e.busy) }; });
  this._altsLeft = left.slice().sort(function (x, y) {
    var a = pos[x], b = pos[y];
    var ra = a ? (a.bad ? 2 : 0) : 1, rb = b ? (b.bad ? 2 : 0) : 1;
    return ra - rb || (a ? a.i : 0) - (b ? b.i : 0);
  });
};
  /** Everything failed for this stream: try a backup stream if the channel has one. */
PP._failed = function (err) {
  // The connection gone, not this copy: the others would "fail" the same way, one after the other in no time. Waited
  // for, then this same copy again. (A provider played straight from this device doesn't need the server: its other
  // copies are gone through first, whatever the server does.) 3.0.10
  if (err && !err.counted && this.it && !this.it.offlineUrl && (this._off || err.offline || (V._rtEver && V.rt && !V.rt.open() && (V.relayOn() || !(this._altsLeft && this._altsLeft.length))))) {
    var tkN = ++this.token, meN = this;
    err.counted = true;
    if (this.vod && this.started) { this._saveProgress(); this._loadAt = this.position; }
    this.started = false;
    this._teardownMedia();
    return this._there().then(function (there) {
      if (tkN !== meN.token) return;
      if (there) return meN._failed(err);
      return meN._untilThere(tkN).then(function (back) { if (back && tkN === meN.token) meN.load(meN.it, { quiet: true, alt: meN.alt, startAt: meN._loadAt || undefined }); });
    });
  }
  // (With just one other copy there's nothing to choose between: straight to it.)
  if (this._altsLeft && this._altsLeft.length > 1 && S.settings && S.settings.smartFailover !== false && !this._raceDone) {
    // (First the others are looked at, all at once: the next copy tried is one that works right now.)
    // (What was being tried is abandoned from here: its own time-out or error, arriving now, must not count as a
    // second failure — that dropped a copy untried, or started the next way of playing the copy just given up on.)
    this.token++;
    var tk = this.token, me0 = this, e0 = err;
    this._raceDone = true;
    if ((this._triedAlts || []).indexOf(this.alt) < 0) (this._triedAlts || (this._triedAlts = [])).push(this.alt);
    this._step(V.t('Finding a copy that works'), V.t('Checking all {x} copies at once', { x: ((this.it.a || []).length + 1) }));
    // (A film that was playing — "Try another copy", a black picture, reconnects run out: where it had got to is kept
    // now, before the video is emptied. Below, a started film's backup starts at this.position, which by then read 0, so
    // the next copy began at the start of the film.)
    if (this.vod && this.started) { this._saveProgress(); this._loadAt = this.position; }
    // (It isn't playing from here on, and emptied it's paused, which says nothing about the viewer: load took that for their pause, and a
    // channel that broke off and was moved to another copy stood there paused.)
    if (this.started && this._held() && !this._blocked) this._holdPause = true;
    this.started = false;
    this._teardownMedia();
    return this._race().then(function (r) {
      if (tk !== me0.token) return;
      me0._reorderAlts(r);
      me0._failed(e0);
    });
  }
  this._raceDone = false;
  if (this._nobody()) {
    if (V.crumb) V.crumb('player', 'no provider answers: the other copies left out');
    this._altsLeft = [];
    return this._error(V.techErr(V.en('Couldn’t reach the provider of any copy right now.'), err && err.detail));
  }
  if (this._altsLeft && this._altsLeft.length) {
    this._healthFail(err, true);
    if ((this._triedAlts || []).indexOf(this.alt) < 0) (this._triedAlts || (this._triedAlts = [])).push(this.alt);
    var next = this._altsLeft.shift();
    var total = (this.it.a || []).length + 1;
    var why = /slow to start|isn’t answering/i.test(err && err.message || '') ? V.t('answered too slowly') : shortWhy(err);
    this._step(V.t('Switching to copy {x} of {total}', { x: (next + 2), total: total }), V.t('Copy') + ' ' + (this.alt + 2) + V.t(': ') + why + ((this._srcNames && this._srcNames[next]) ? ' ' + V.t('· next: {n}', { n: this._srcNames[next] }) : ''));
    this.token++; // (as above: nothing still running for the old copy may act any more)
    var tok = this.token, it = this.it;
    var me = this;
    // (A moment for the provider to let go of the connection — not when the next copy is another provider's. 3.0.10)
    var nm = this._srcNames || {}, other = !!(nm[next] && nm[this.alt] && nm[next] !== nm[this.alt]);
    // (A film: the backup starts where this one was, or was meant to start — not at the beginning.)
    var at = !this.vod ? 0 : this.started ? this.position : this._loadAt || 0;
    setTimeout(function () { if (tok === me.token) me.load(it, { alt: next, quiet: true, startAt: at || undefined }); }, other ? 50 : 400);
    return;
  }
  // This title played well for a while (5 minutes), so the copies that failed before that failed a while ago: once more
  // round them before giving up. (A channel left on all evening: a copy that had refused at 8 was never tried again, and
  // when the one playing broke off at 11 it ended in an error, whatever the others were like by then.)
  if (this._playedLong && this._triedAlts && this._triedAlts.length && !(this._altsLeft && this._altsLeft.length)) {
    var nowAlt = this.alt;
    this._playedLong = false;
    this._altsLeft = this._triedAlts.filter(function (a) { return a !== nowAlt; });
    this._triedAlts = [];
    if (this._altsLeft.length) { this._raced = null; return this._failed(err); }
  }
  // The provider stumbling as it's asked (a 5xx, no answer for a moment) and no other copy to go to: once more by itself
  // after a moment, rather than an error whose advice is to try again in a moment.
  if (!this._againOnce && !this._everStarted && this.it && this._hiccup) {
    this._againOnce = true;
    if (V.crumb) V.crumb('player', 'the provider had a problem: once more in a moment');
    var tokA = ++this.token, itA = this.it, meA = this, atA = this._loadAt || 0;
    this._teardownMedia();
    this._step(V.t('Trying once more in a moment'), V.tm((err && err.message) || ''));
    setTimeout(function () { if (tokA === meA.token) meA.load(itA, { quiet: true, alt: meA.alt, startAt: atA || undefined }); }, 2500);
    return;
  }
  // (No other copy has the rest of a film that broke off: it's over there, as it was before they were asked.)
  if (this._cut && this._cut.k === this.it.k && !this._cut.over && this.onEnded) {
    this._cut.over = true;
    this.token++;
    this._teardownMedia();
    if (this._cut.sure) return this._brokenOff(this._cut.p, this._cut.d);
    this._msg(null);
    V.saveProgress(this.it, this._cut.d, this._cut.d, true);
    this.onEnded(this);
    return;
  }
  this._error(err);
};

/** The file breaks off here and no other copy has the rest: said, its place kept, and not taken for watched. (3.1.1) */
PP._brokenOff = function (at, of) {
  var it = this.it, self = this, nx = V.upNext && V.upNext(it);
  this._notWatching();
  this._wakeLock(false);
  V.saveProgress(it, at, of, false);
  this._msg({
    title: V.t('This video is cut off here'), sub: V.t('{at} of {of} — the provider’s file has no more.', { at: V.fmtDur(at), of: V.fmtDur(of) }),
    actions: (nx ? [{ label: nx.queued ? V.t('Play next') : V.t('Next episode'), primary: true, fn: function () { V.playUpNext(nx); } }] : [])
      .concat([{ label: V.t('Try again'), primary: !nx, fn: function () { self.load(it, { startAt: Math.max(0, at - 5) }); } }, { label: V.t('Close'), fn: function () { V.closePlayer(); } }]),
  });
};

PP._afterStart = function () {
  if (V.watch) V.watch.passed = 0;
  if (V.mostlyConverted && !this._everStarted && this.vod && this.attempt && this.it && this.it.t !== 'catchup') V.mostlyConverted(this.attempt.via === 'session');
  if (V.seemsMissing && this.it) V.seemsMissing(this.it, false);
  this.started = true;
  var first = !this._everStarted, on = this.video;
  // (The sound turned off some other evening stays off on this device, and a TV has no button that shows it: a film that
  // plays silently, for no reason anybody can see. Said once a visit, with the way out. 3.4.0)
  if (first && on.muted && !this._autoMuted && !this._adMuted && !V._mutedSaid && !this._holdPause && this.it.t !== 'radio' && !(V.watch && V.watch.mini)) {
    V._mutedSaid = true;
    var meM = this;
    V.toast(V.t('The sound is off on this device.'), { ms: 8000, action: { label: V.t('Unmute'), fn: function () { meM.toggleMute(false); } } });
  }
  this._stoppedAt = null;
  this._playedTo = this.vod ? { v: this.video, p: this._loadAt || 0, at: Date.now() } : null; // (_heard)
  this._relayGone = false;
  this._startWall = Date.now(); // (when this copy started playing: _lengthCheck)
  this._relayHoldSince = 0;
  // (Playing again for half a minute: the next drop gets its full set of reconnects again.)
  var tkR = this.token, meR = this;
  setTimeout(function () { if (meR.token === tkR && meR.started) { meR.reconnects = 0; meR._droppedWays = null; meR._earlyEnds = 0; if (meR.it) meR._aired = { k: meR.it.k, n: 0 }; } }, 30000); // (_aired: see _comeBack)
  setTimeout(function () { if (meR.token === tkR && meR.started) meR._playedLong = true; }, 300000); // (see _failed)
  // (_earlyEnds, how often it stopped before its end, too: counted over the whole film, a provider that cut it off every
  // twenty minutes had the fourth time taken for the end — marked watched, its place lost, the next episode on. 3.0.9)
  this._everStarted = true;
  this._downWaits = 0; // (playing again: a later server restart gets its full wait for the server too, not what's left)
  this._startedAlt = this.alt;
  this._msg(null);
  if (!this.el.classList.contains('idle')) this._idleArm(true); // (started: the controls go a few seconds from now)
  var vod = this.vod;
  var lb = V.$('[data-a=golive]', this.host);
  lb.hidden = vod && this.it.t !== 'catchup';
  if (this.it.t === 'catchup') { tkText(lb, V.t('Back to live')); lb.classList.add('behind'); }
  else tkText(lb, V.t('Live'));
  this.el.classList.toggle('is-live', !vod);
  this._menuRefresh();
  if (this.boost !== 1) this.setBoost(this.boost, true);
  V.emit('player-started', this);
  if (this.statsOn) this._statsTick();
  var sp = V.pref('speed');
  if (vod && sp && sp !== 1) { this.video.playbackRate = sp; if (first) this.osd(V.t('Speed') + ' ' + sp + '×', 2500); } // (the next film played fast too, and nothing said why)
  this._pickLangs();
  this._loadExtras();
  this._checkSound();
  this._watchPicture();
  if (this._routeReason(this._routeName(this.attempt)) === 'https' || (this.attempt && this.attempt.via === 'session' && location.protocol === 'https:' && /^http:/i.test(this.url) && !this._mixedOk)) V.mixedTip();
  if (this.onPlaying) this.onPlaying(this);
  this._watching();
  this._mediaSession();
  this._wakeLock(true);
  this._statStart();
  if (this._holdPause) { this._holdPause = false; this.video.pause(); }
};

  /**
   * A stream that plays but shows nothing: a black picture with the sound going (a channel whose provider is down
   * often keeps sending sound over black), no picture at all, or a picture that has stopped while the time moves on.
   * Checked every 2 s on a tiny copy of the picture; after 20 s of it (45 s for a film — dark scenes happen) the next
   * copy of the channel is tried, or, with none, this one is started again once and then the viewer is told.
   * (Not for radio, sound-only mode, or while paused, seeking or buffering.)
   */
PP._watchPicture = function () {
  var self = this, tok = this.token, v = this.video, it = this.it;
  clearInterval(this._picTimer);
  if (!it || it.t === 'radio' || (this.attempt && this.attempt.audioOnly)) return;
  var STEP = 2, c = null, g = null, readable = true;
  var black = 0, still = 0, none = 0, lastT = v.currentTime, lastFrames = null, lastPic = null;
  // The frame counter is only trusted where it has been seen counting in this playback, and not on a device where
  // it turned out not to (some older TVs report the same number while the picture plays fine). A picture the page
  // can look at that still changes isn't stopped either, whatever the counter says.
  var counted = 0, litSeen = false;
  var noStill = +V.ls.get('noStillCheck', 0);
  var stillOk = !(noStill && Date.now() - noStill < 60 * 86400e3);
  var limit = this.vod ? 45 : 20;
  try { c = document.createElement('canvas'); c.width = 32; c.height = 18; g = c.getContext('2d', { willReadFrequently: true }); } catch (e) { g = null; }
  this._picTimer = setInterval(function () {
    if (tok !== self.token || !self.started) { clearInterval(self._picTimer); return; }
    var moved = v.currentTime - lastT;
    lastT = v.currentTime;
    // (Only while it really plays: paused, seeking, buffering or in sound-only mode isn't the picture's fault.)
    // (Nor in a hidden tab: browsers stop drawing the picture there to save power.)
    if (v.paused || v.seeking || v.readyState < 3 || moved < 1 || self._aoActive || document.hidden || v.webkitCurrentPlaybackTargetIsWireless) { black = still = none = 0; lastFrames = null; return; }
    // (No picture counts against it only when there should be one: a station with sound only, in the channel list as a channel, was converted and restarted for nothing.)
    if (!v.videoWidth && !((self.hls || self.mts || self.shaka) && self._hasVideoTrack(self.attempt) === false)) none += STEP; else none = 0;
    var changed = false;
    if (v.videoWidth && g && readable) {
      try {
        g.drawImage(v, 0, 0, 32, 18);
        var d = g.getImageData(0, 0, 32, 18).data, sum = 0, lit = 0;
        for (var i = 0; i < d.length; i += 4) { var y = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; sum += y; if (y > 40) lit++; }
        // Black: dark on average and hardly anything lit (a small channel logo in a corner still counts as black).
        // (Only where the page has seen the picture lit, or the counter counting: on some TVs the picture is drawn
        // where the page can't see it, and every look comes back black.)
        // (Only once the page has seen the picture lit: a PlayStation's frame counter counts while every look at its
        // picture comes back black — it's drawn where the page can't see it — and that had films "converted" for nothing.)
        if (sum / 576 < 12 && lit < 15) { if (litSeen) black += STEP; } else { black = 0; litSeen = true; }
        // (A rough picture of the picture: four rows of brightness. Moving pictures change it.)
        var pic = [0, 0, 0, 0];
        for (var j = 0; j < d.length; j += 4) pic[Math.floor(j / 4 / 32 / 4.5)] += d[j] + d[j + 1] + d[j + 2];
        changed = !!lastPic && pic.some(function (x, n) { return Math.abs(x - lastPic[n]) > 600; });
        lastPic = pic;
        if (changed) still = 0;
      } catch (e) { readable = false; } // (a picture from another site the browser won't let the page look at)
    }
    // The picture stopped: no new frames while the time goes on (works whatever the picture's origin).
    var q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    var frames = q ? q.totalVideoFrames : v.webkitDecodedFrameCount;
    if (v.videoWidth && typeof frames === 'number') {
      if (lastFrames !== null && frames > lastFrames) counted++;
      if (lastFrames !== null && frames === lastFrames && stillOk && counted >= 3 && !changed) still += STEP; else still = 0;
      lastFrames = frames;
    }
    var why = none >= 12 ? V.t('no picture') : black >= limit ? V.t('a black picture') : still >= limit ? V.t('a picture that has stopped') : '';
    if (why) { clearInterval(self._picTimer); self._badPicture(why); }
  }, STEP * 1000);
};

/** What to do about a picture that isn't there (see _watchPicture). */
/**
 * A copy from the server (the picture as it is, repackaged) didn't show here: this device can't decode that format
 * after all, whatever it said. Remembered for two weeks — such pictures are converted meanwhile — then tried again:
 * a browser or graphics driver update often fixes it.
 */
PP._copyFailed = function () {
  var si = this.sessionInfo || {};
  var vc = { hevc: 'hevc', h265: 'hevc', av1: 'av1', vp9: 'vp9' }[si.vcodec] || '';
  if (si.mode && si.mode !== 'remux') return;
  if (vc === 'av1' || vc === 'vp9') { V.ls.set('noCopy.' + vc, Date.now()); if (V.crumb) V.crumb('player', vc + ' copies don’t show here: converted from now on'); return; }
  // (HEVC, or a server that didn't say: as before — it's HEVC more often than not.)
  if ((vc === 'hevc' || !si.vcodec) && V.codecs().indexOf('hevc') >= 0) { V.ls.set('noHevc', Date.now()); V.codecs.forget(); }
};
PP._badPicture = function (why) {
  var it = this.it, tok = this.token, self = this;
  if (!it) return;
  // "Stopped" again for the same title after already switching for it (another copy, or the server's conversion,
  // whose picture certainly moves): it's this device's frame counter that's wrong, not the picture. Not checked again
  // on this device (for two months), and nothing is switched.
  if (why === V.t('a picture that has stopped')) {
    var hits = V._stillHits || (V._stillHits = {});
    hits[it.k] = (hits[it.k] || 0) + 1;
    if (hits[it.k] > 1) { V.ls.set('noStillCheck', Date.now()); if (V.crumb) V.crumb('player', 'frame counter unreliable here: "stopped picture" check off'); this._watchPicture(); return; }
  }
  // (The error's message in English, as the others are — it goes into the play stats and error reports — and said in
  // the viewer's language where it's shown, V.tm: {WHY} is translated there too.)
  var whyEn = ['no picture', 'a black picture', 'a picture that has stopped'].filter(function (x) { return V.t(x) === why; })[0] || why;
  var err = new Error(V.en('The stream played with {WHY}.', { WHY: whyEn }));
  var a = this.attempt || {};
  var canConvert = S.settings.ffmpeg && !(a.via === 'session' && a.mode === 'transcode') && !this._picConverted;
  var at0 = this.vod ? this.position : 0;
  // No picture at all, with the sound going: almost always a picture this browser can't decode (HEVC, 10-bit…) —
  // the server's conversion fixes that for this same copy. (Tried first; a black picture tries other copies first.)
  if (why === V.t('no picture') && canConvert) {
    this._picConverted = true;
    // (A conversion that only repackaged the picture: this browser can't decode that picture — it's HEVC more often
    // than not. From now on this device has such pictures converted.)
    if (a.via === 'session' && a.mode === 'remux') this._copyFailed();
    this._healthFail(err, true);
    this.osd(V.t('No picture from this copy — converting it on the server…'), 3500);
    setTimeout(function () { if (tok === self.token) self.load(it, { force: 'transcode', quiet: true, alt: self.alt, startAt: at0 || undefined }); }, 400);
    return;
  }
  if (this._altsLeft && this._altsLeft.length) { this._picConverted = this._picRetried = false; this.osd(V.t('This copy shows {why} — trying another', { why: why }), 3500); this._failed(err); return; }
  if (canConvert) {
    this._picConverted = true;
    this._healthFail(err, true);
    this.osd(V.t('This copy shows {why} — converting it on the server…', { why: why }), 3500);
    setTimeout(function () { if (tok === self.token) self.load(it, { force: 'transcode', quiet: true, alt: self.alt, startAt: at0 || undefined }); }, 400);
    return;
  }
  this._healthFail(err, false);
  if (!this._picRetried) {
    // (Once: a decoder that got stuck, or a provider that hiccupped, often comes back on a fresh start.)
    this._picRetried = true;
    this.osd(V.t('The stream shows {why} — starting it again…', { why: why }), 3000);
    var at = this.vod ? this.position : 0, a = this.attempt;
    setTimeout(function () { if (tok === self.token) self.load(it, { quiet: true, only: a, alt: self.alt, startAt: at || undefined }); }, 800);
    return;
  }
  V.toast(V.t('“{n}” shows {why} and has no other copy to switch to. Its provider may be having trouble.', { n: it.n, why: why }), { error: true, ms: 9000 });
};

/**
 * AirPlay sends the address of what's playing and the Apple TV fetches it itself — but streams this page feeds to the
 * video itself (hls.js, mpegts.js, a conversion in the browser) have no such address, so only the sound went across.
 * When the video goes to an AirPlay device that way, it's started again from an address the TV can fetch: the
 * stream's own HLS or MP4 address (through the stream relay when it's on), else a conversion on the server, signed
 * so the TV needs no sign-in.
 */
PP._feedsItself = function () { var v = this.video; return !!(this.hls || this.mts || this.shaka || this.mb || v.srcObject || /^blob:/.test(v.currentSrc || '')); };
PP._airplayPlan = function () {
  var a = this.attempt || {}, info = this.reachInfo || {}, plan = [];
  var abs = function (u) { return /^https?:\/\//i.test(u || ''); };
  var plain = !this.headers || !Object.keys(this.headers).length;
  if (a.via === 'direct' && plain && abs(a.url)) {
    if (a.kind === 'hls') plan.push({ via: 'direct', kind: 'hls', url: a.url, native: true, airplay: true });
    else if (a.kind === 'native' && !a.mkv) plan.push({ via: 'direct', kind: 'native', url: a.url, airplay: true });
    else if (a.kind === 'ts' && info.alt && abs(info.alt.url)) plan.push({ via: 'direct', kind: 'hls', url: info.alt.url, native: true, airplay: true });
  }
  // (The TV plays H.264 and HEVC; the server repackages the stream as HLS for it, converting only what it must.)
  if (S.settings.ffmpeg) plan.push({ via: 'session', mode: a.via === 'session' && a.mode === 'transcode' ? 'transcode' : 'remux', native: true, airplay: true });
  return plan;
};
/**
 * The AirPlay button: playing in a way the TV can fetch first (on an iPhone or iPad the page's own player even turns
 * AirPlay off for the video while it feeds it), then the device list. (The list needs a tap to open: when the stream had
 * to be started again, a button says when it's ready.)
 */
PP.airplay = function () {
  var v = this.video, self = this, it = this.it;
  if (!v.webkitShowPlaybackTargetPicker) return;
  if (!it || !this._feedsItself()) { try { v.disableRemotePlayback = false; } catch (e) {} v.webkitShowPlaybackTargetPicker(); return; }
  var plan = this._airplayPlan();
  if (!plan.length) { V.toast(V.t('Only the sound can go to AirPlay for this stream: the server can’t convert it (ffmpeg isn’t installed).'), { error: true, ms: 8000 }); v.webkitShowPlaybackTargetPicker(); return; }
  var at = this.vod ? this.position : 0;
  this._apBusy = this.token;
  this._apPick = true;
  this.load(it, { quiet: true, plan: plan, alt: this.alt, startAt: at || undefined });
};
PP._apReady = function () {
  if (!this._apPick || this._feedsItself()) return;
  this._apPick = false;
  var v = this.video, self = this;
  this._msg({ title: V.t('Ready for AirPlay'), sub: V.t('The picture can go to your TV now.'), actions: [
    { label: V.t('Choose the AirPlay device'), primary: true, fn: function () { self._msg(null); try { v.disableRemotePlayback = false; } catch (e) {} v.webkitShowPlaybackTargetPicker(); } },
    { label: V.t('Not now'), fn: function () { self._msg(null); } },
  ] });
};
PP._toAirplay = function () {
  var it = this.it, self = this, tok = this.token;
  if (!it || this._apBusy === tok || !this._feedsItself()) return;
  var plan = this._airplayPlan();
  if (!plan.length) { V.toast(V.t('Only the sound can go to AirPlay for this stream: the server can’t convert it (ffmpeg isn’t installed).'), { error: true, ms: 8000 }); return; }
  this._apBusy = tok;
  var at = this.vod ? this.position : 0;
  this.osd(V.t('Sending the picture to AirPlay…'), 3000);
  setTimeout(function () { if (tok === self.token) self.load(it, { quiet: true, plan: plan, alt: self.alt, startAt: at || undefined }); }, 200);
};

  /**
   * Playing straight from the provider with the browser's own player: when the picture plays but no sound is decoded
   * (AC-3/DTS audio in an MKV or MP4), switch to the server's conversion at the same spot.
   */
PP._checkSound = function () {
  var a = this.attempt, v = this.video, tok = this.token, self = this;
  // (3.0.10: the server's own files too: a recording of a channel with Dolby sound played without any.)
  if (!a || (a.via !== 'direct' && a.via !== 'local') || a.kind !== 'native' || !this.vod || v.webkitAudioDecodedByteCount === undefined || v.webkitCurrentPlaybackTargetIsWireless) return;
  if (!S.settings.ffmpeg && !(this.reachInfo && this.reachInfo.mse && V.mbSupported())) return;
  var t0 = v.currentTime, was = !v.muted;
  // (Paused, or started without sound because nobody had touched the page yet: looked at again, not taken for checked. Such
  // a film played silently to its end once the sound was put on. 3.4.0)
  var look = function () {
    if (tok !== self.token) return;
    var on = !v.paused && !v.muted, heard = was && on && v.currentTime - t0 >= 1.5; // (on all along, as far as can be seen: put on a moment ago, nothing has been decoded yet)
    was = on;
    if (!heard) { t0 = v.currentTime; setTimeout(look, 4000); return; }
    if (v.webkitAudioDecodedByteCount === 0 && !(v.audioTracks && v.audioTracks.length === 0)) {
      if (a.mkv) { V.ls.set('mkvSoundFail', (V.ls.get('mkvSoundFail', 0) || 0) + 1); V._caps = null; } // (caps.mkv comes from the count)
      var here = self.reachInfo && self.reachInfo.mse && V.mbSupported();
      self.osd(here ? V.t('No sound from this file — converting it in this browser…') : V.t('No sound from this file — converting on the server…'), 2500);
      self.load(self.it, { force: here ? 'browser' : 'remux', startAt: self.position, quiet: true, alt: self.alt });
    }
  };
  setTimeout(look, 4000);
};

  // ------------------------------------------------------------ statistics (Admin → Statistics)
  /** Which way the stream reached us, in the words the statistics use. */
PP._routeName = function (a) {
  if (!a) return '';
  if (a.via === 'direct') return a.helper ? 'helper' : (a.native || a.kind === 'native') ? 'native' : 'direct';
  if (a.via === 'browser') return S.settings && (S.settings.features || []).indexOf('browserRoute') >= 0 ? 'browser' : 'direct';
  return { split: 'split', relay: 'relay', party: 'relay', session: 'convert', local: 'local' }[a.via] || '';
};
  /** Why a stream went through the server. */
PP._routeReason = function (route) {
  if (route === 'local') return 'library';
  // (Converting because the picture didn't show the direct way; because a direct way was tried and didn't start; or
  // because this browser can't play the format at all.)
  if (route === 'convert') return this._forced || this._quality() ? 'chosen' : this._picConverted ? 'picture' : this._triedDirect ? 'direct-failed' : 'format';
  if (route !== 'relay') return '';
  var info = this.reachInfo;
  if ((S.settings.routing || '') === 'server') return 'setting';
  if (info && info.blocked === 'headers') return 'headers';
  if (info && info.blocked === 'mixed') return 'https';
  if (this._triedDirect) return 'direct-failed';
  return info ? 'blocked' : 'unknown';
};
PP._statStart = function () {
  var it = this.it, a = this.attempt;
  if (!it || !a || it.offlineUrl) return;
  var route = this._routeName(a);
  if (!route) return;
  var k = it.t === 'catchup' ? it.catchupOf : it.k;
  var sig = k + '|' + this.alt + '|' + route;
  if (this._statSig === sig && this._statId) return; // a reconnect, not a new play
  this._statFlush();
  this._statSig = sig; this._statId = null; this._statSec = 0;
  var self = this;
  // Time to start: from pressing Play to this first picture (once per title — not a reconnect or a switch later on).
  var ms = !this._startTimed && this._clickAt ? Date.now() - this._clickAt : 0;
  // (Less the time the page spent off screen meanwhile: an iPhone switched to another app holds the start back until
  // it's looked at again. Hidden for most of it: the time says nothing about how fast it starts.)
  var hid = ms && this._hidAt !== undefined ? Math.max(0, V.hiddenMs() - this._hidAt) : 0;
  var away = hid > 5000 && hid > ms / 3;
  if (hid) ms = Math.max(1, ms - hid);
  this._startTimed = true;
  var ph = ms && route === 'convert' && a.via === 'session' && this._ph ? { pre: this._ph.pre + this._ph.prep, prep: this._ph.prep, look: this._ph.look, conv: this._ph.conv, first: this._ph.first, net: this._ph.net, play: Math.max(0, Date.now() - this._ph.at) } : undefined;
  this._ph = null;
  if (route !== 'convert') this._earlyMs = 0;
  V.api('/api/stats/play', { body: { ph: ph, k: k, alt: this.alt, route: route, reason: this._routeReason(route), host: location.host, cu: it.t === 'catchup' ? 1 : undefined, ms: ms && !away ? ms : undefined, cms: ms && !away && this._earlyMs ? this._earlyMs : ms && !away && this._copyAt && this._copyAt > this._clickAt ? Date.now() - this._copyAt : undefined } }).then(function (r) { if (self._statSig === sig) self._statId = r.id; }).catch(function () {});
  // Over 15 seconds: an error report ("Slow to start") with what each step took, to see where the time went.
  // (Every provider that was asked, two or more, let the time run out without a word: that's the Internet where the
  // server is, or the stream relay's, and nothing about this title or how this device plays it. Said so, by a name of its
  // own: it was filed as the way of playing it that happened to start once the line was back. 3.0.12)
  var asked = ((this._raced || {}).order || []).filter(function (x) { return !x.busy && !x.untested; });
  var silent = asked.length > 1 && asked.every(function (x) { return !x.ok && /in time|^No answer/.test(x.err || ''); });
  if (ms > 15000 && !away && V.reportError) {
    V.reportError('slow', { message: silent ? V.t('Slow to start: none of the providers answered in time') : V.t('Slow to start ({x})', { x: (MODE_LABEL[a.via + ':' + (a.kind === '?' ? 'native' : a.kind || a.mode)] || route) }) }, {
      seconds: Math.round(ms / 1000), hidden: hid ? Math.round(hid / 1000) : undefined, alt: this.alt, attempts: (this._attemptLog || []).slice(), raced: this._raced ? this._raced.order : undefined,
      // (Where a conversion's time went, step by step, and the copies left before they had said anything: from the clicks
      // and answers alone it couldn't be told whether the look inside, the provider or the pieces took it. 3.0.12)
      stages: ph, left: this._leftCopies && this._leftCopies.length ? this._leftCopies.slice() : undefined,
      item: { k: it.k, t: it.t, n: it.n, backups: (it.a || []).length }, caps: V._caps || undefined, media: V.mediaSupport ? V.mediaSupport() : undefined,
    });
  }
};
PP._statTick = function () {
  if (!this._statSig || !this.started || this.video.paused) return;
  this._statSec = (this._statSec || 0) + 1;
  if (this._statSec >= 60) this._statFlush();
};
PP._statFlush = function () {
  if (this._statId && this._statSec > 0) V.api('/api/stats/watch', { body: { id: this._statId, sec: this._statSec }, keepalive: true }).catch(function () {});
  this._statSec = 0;
};

/** cut: nothing got through for a quarter of an hour (_untilThere). Not this title's fault, nor anything the admin can
    act on, so it isn't counted against the copy or reported. */
/**
 * Nothing plays and nothing is on its way: an error, or "somebody is using the connection". Said to the server, which
 * counted this device among those watching from its provider for as long as the message stood there: on an account of
 * one, the person really watching was told the connection was in use when they changed the channel. (3.0.10; it says so
 * again once something plays.)
 */
PP._notWatching = function () { if (V.rt && V.rt.presence && V.watch && V.watch.it) V.rt.presence(null); };
PP._watching = function () { this._isIdle = false; V.rt.presence({ k: this.it.t === 'catchup' ? this.it.catchupOf : this.it.k, n: this.it.n, pos: this.vod ? this.position : 0, alt: this.alt, force: true }); };
/**
 * Paused for 15 minutes: it no longer counts as using its provider's connection (lib/usage.js), and does again as it plays on.
 * Looked at once a minute rather than with one long timer, which a tab out of sight doesn't get on time. (3.3.0)
 */
PP._idlePause = function (on) {
  var self = this, since = Date.now();
  clearInterval(this._idleT); this._idleT = 0;
  if (!on) { if (this._isIdle && this.started && this.it) this._watching(); return; }
  // (A channel that may be gone back in for longer than that is kept as long: a pause in it goes on from where it was.)
  var least = this.vod || !V.tune ? 0 : V.tune.rewindSecs() * 1000;
  this._idleT = setInterval(function () {
    if (!self.it || !self.started || !self.video.paused) { clearInterval(self._idleT); return; }
    if (Date.now() - since < Math.max(15 * 60e3, least)) return;
    clearInterval(self._idleT);
    if (!self.vod) self._letGo();
    self._isIdle = true;
    V.rt.presence({ k: self.it.t === 'catchup' ? self.it.catchupOf : self.it.k, n: self.it.n, pos: self.vod ? self.position : 0, alt: self.alt, idle: true, force: true });
  }, 60000);
};
/**
 * A channel paused that long isn't fetched any more. A film's provider lets go by itself, nothing being read; a channel
 * went on coming in, or being converted, all night, over the connection that was said to be free: the next person's
 * channel was refused, or cut this one off. What's here of it stays, and plays first once it's played again. (3.4.0)
 */
PP._letGo = function () {
  var sid = this.sessionId;
  try {
    if (this.mts) this.mts._player_engine._transmuxer.pause();
    else if (this.hls) this.hls.stopLoad();
    else return;
  } catch (e) { return; }
  if (sid && sid !== this._castSid) {
    clearInterval(this._pinger);
    this._sessGoneAt = Date.now();
    V.api('/api/session/' + sid, { method: 'DELETE' }).catch(function () {});
  }
  if (!this._brokeOff) this._brokeOff = { err: new Error(V.en('The stream ended.')), go: false };
  if (V.crumb) V.crumb('player', 'paused for long: the channel isn’t fetched any more');
};
PP._error = function (err, cut) {
  this._notWatching();
  this.started = false; // (nothing plays now: Play means try again, and the pause the teardown causes saves nothing)
  this._teardownMedia();
  if (!cut) this._healthFail(err, false);
  var me = this;
  var acts = [{ label: V.t('Try again'), primary: true, fn: function () { me.load(me.it, { startAt: me.vod ? me._lastPos || 0 : 0 }); } }];
  // (Converting doesn't help when the server can't reach the stream at all.)
  // (Nor when that was just tried — it starts with the first copy again: another half a minute for the same. 3.0.10)
  var tried = (this._attemptLog || []).some(function (x) { return x.via === 'session' && x.kind === 'transcode' && x.alt === -1; });
  if (!cut && S.settings.ffmpeg && !(this.attempt && this.attempt.via === 'session') && !tried && !/couldn.t reach|provider/i.test(err.message || '')) acts.push({ label: V.t('Try another way'), fn: function () { me.load(me.it, { force: 'transcode', startAt: me._lastPos || 0 }); } });
  // A channel that's down: one press to the next one.
  if (!cut && this.it && (this.it.t === 'live' || this.it.t === 'radio') && V.zap) acts.push({ label: V.t('Next channel'), fn: function () { V.zap(1); } });
  // (3.1.2: an episode that can't be had: on with the next one — first, when it's this one file that's missing at its
  // provider, where trying again is no use.)
  var nx = !cut && !this.own && this.it && this.it.t === 'episode' && V.nextInOrder ? V.nextInOrder(this.it) : null;
  // (gone: its provider lists it and hasn't got it. 3.4.0)
  var gone = !cut && !this.own && this.it && (this.it.t === 'episode' || this.it.t === 'movie') && /missing or broken there|stream doesn’t exist/.test(err.message || '') &&
    !(this._attemptLog || []).some(function (x) { return /is in use|Couldn’t reach|didn’t start in time|had a problem|is limiting/.test(x.msg || ''); }), goOn = false; // (not when another copy only couldn't be had just now)
  if (gone && V.seemsMissing) V.seemsMissing(this.it, true);
  if (nx) {
    var skip = { label: V.t('Next episode'), fn: function () { V.play(nx, { startAt: 0 }); } };
    if (gone) { skip.primary = true; acts[0].primary = false; acts.unshift(skip); } else acts.push(skip);
    // (It began by itself after the one before, and nobody may be there to press anything: on with the next, three in a row at most.)
    goOn = gone && V.watch && V.watch.auto > 0 && V.pref('autoplayNext') !== false && (V.watch.passed = (V.watch.passed || 0) + 1) <= 3;
    if (goOn) { var was = this.it; clearTimeout(this._goOnT); this._goOnT = setTimeout(function () { if (me.it === was && me._failedWith === err && !me.started && V.watch.it === was) V.play(nx, { startAt: 0 }); }, 8000); }
  } else if (gone && V.closePlayer) { acts[0].primary = false; acts.unshift({ label: V.t('Pick something else'), primary: true, fn: function () { V.closePlayer(); } }); }
  // Tell the admin about it, in the viewer's own words (problem.js).
  this._failedWith = err;
  if (!cut && V.reportProblem && this.it) acts.push({ label: V.t('Report a problem'), fn: function () { V.reportProblem(me, { failed: true }); } });
  var sub = V.tm(err.message), title = V.t('Can’t play this right now'), again = !cut && this._comeBack ? this._comeBack(err) : 0, later = again && this._aired.n > 1;
  // (In plain words for everybody but who looks after the server: "refused (403), but the account on … works" told a child nothing.)
  if (gone) {
    title = this.it.t === 'episode' && V.epLabel ? V.t('{ep} isn’t there right now', { ep: V.epLabel(this.it) }) : V.t('This film isn’t there right now');
    if (goOn) sub = V.t('Going on with {ep} in a moment.', { ep: V.epLabel(nx) });
    else if (!(S.profile && S.profile.admin)) sub = S.profile && S.profile.kids ? V.t('Pick something else. It may come back.') : V.t('The provider lists it, but its file is missing there. It may come back.');
  }
  // (Nothing is playing now: the play button says so, and the channel card doesn't sit on top of the message.)
  var pb = V.$('[data-a=play]', this.host);
  if (pb) { pb.innerHTML = V.icon('play'); pb.setAttribute('aria-label', V.t('Play')); }
  this.el.classList.add('paused');
  var lc = V.$('.vp-live', this.host);
  if (lc) lc.hidden = true;
  this._msg({ title: title, sub: sub, hint: again ? (again > 60 ? V.t('It tries again by itself every few minutes.') : V.t('It tries again by itself in a moment.')) : undefined, actions: acts });
  if (!cut && V.emit) V.emit('play-failed', this); // (a channel of one's own goes on with its next title: mychannels.js)
  // Every way of playing it failed: report it, with what each way said.
  if (!cut && !later && V.reportError && this.it) { // (not each time it's tried again)
    var it2 = this.it;
    V.reportError('playback', { message: err.message }, { // (no stack: what each way said is what matters)
      item: { k: it2.k, t: it2.t, n: it2.n, g: it2.g, backups: (it2.a || []).length, offline: !!it2.offlineUrl, drm: !!it2.dr, ext: (String(it2.u || '').split('?')[0].match(/\.(\w{2,5})$/) || [])[1] || '' },
      final: err.detail, attempts: (this._attemptLog || []).slice(), reconnects: this.reconnects, started: !!this._everStarted,
      caps: V._caps || undefined, media: V.mediaSupport(), hlsWay: this._hlsWay || undefined, reach: this.reachInfo ? Object.keys(this.reachInfo).filter(function (x) { return !/^(url|u|input|src)$/.test(x); }).reduce(function (o, x) { o[x] = this.reachInfo[x]; return o; }.bind(this), {}) : undefined,
    });
  }
  if (!later) V.announce(V.t('Playback failed: {sub}', { sub: sub }));
};
/**
 * A channel that was on and has gone: its provider away for some minutes, or the line. Every copy and way was gone through in less than a
 * minute, and then the error stood there for as long as nobody came by: a TV left on a channel for the evening was found
 * with it hours later, the channel long back. Tried again by itself, soon at first and then every five minutes, for two hours
 * at most; not in the place of somebody who has the connection by then (_useSources asks, as always). → in how many seconds, or 0. (3.4.0)
 */
PP._comeBack = function (err) {
  var a = this._aired, it = this.it, me = this, secs;
  if (!it || (it.t !== 'live' && it.t !== 'radio') || !a || a.k !== it.k || a.n >= 27 || this.own) return 0;
  secs = [15, 30, 60, 120][a.n++] || 300;
  clearTimeout(this._comeT);
  this._comeT = setTimeout(function go() {
    if (me.it !== it || me.started || me._failedWith !== err || (V.watch && V.watch.it !== it)) return;
    if (document.hidden) { me._comeT = setTimeout(go, 5000); return; } // (when it's looked at again)
    if (V.crumb) V.crumb('player', 'the channel that had gone: tried again');
    me.load(it);
  }, secs * 1000);
  return secs;
};

/** A copy that wouldn't play (statistics and channel health): which one, and what the player said. */
PP._healthFail = function (err, backup) {
  var it = this.it, d = err && err.detail;
  if (!it || it.offlineUrl) return;
  V.api('/api/stats/play', { body: { k: it.t === 'catchup' ? it.catchupOf : it.k, alt: this.alt, failed: true, backup: backup || undefined, waited: !this._everStarted && Math.max(this._copyAt || 0, this._clickAt || 0) ? Date.now() - Math.max(this._copyAt || 0, this._clickAt || 0) : undefined, msg: String((err && err.message) || '').slice(0, 200), code: d && d.http ? d.http : undefined, started: this._startedAlt === this.alt || undefined, cu: it.t === 'catchup' ? 1 : undefined, n: it.t === 'catchup' ? it.n : undefined } }).catch(function () {});
};

/* Starting to play, step by step: what's happening now (which provider, which way, which copy), how long it's been,
   and — when it's slow — what's being done about it, so a slow start doesn't look like it's stuck. */
var shortWhy = function (e) {
  var m = String((e && e.message) || '');
  // (3.0.10: what the provider said, when it said something. And the browser's own player calls anything it couldn't
  // open "can't play this format", an address the provider refused as well: that said "this device can't play its
  // format" of films it plays every day.)
  if (/^The provider refused/.test(m)) return V.t('the provider refused it');
  if (/doesn’t exist/.test(m)) return V.t('the provider doesn’t have it any more');
  if (/^The provider’s server had a problem/.test(m)) return V.t('the provider had a problem');
  if (/can’t play this format/.test(m)) return V.t('that didn’t work');
  if (/didn’t start in time|timed out/i.test(m)) return V.t('it didn’t answer in time');
  if (/decode|format|codec/i.test(m)) return V.t('this device can’t play its format');
  if (/busy|connection/i.test(m)) return V.t('the provider’s connections are busy');
  return V.t('that didn’t work');
};
PP._stepFor = function (a, i, n) {
  var name = (this._srcNames && this._srcNames[this.alt]) || V.t('the provider');
  var it = this.it || {};
  var copies = it.a && it.a.length ? V.t('Copy {x} of {x2} ·', { x: (this.alt + 2), x2: (it.a.length + 1) }) + ' ' : '';
  var way = n > 1 ? ' ' + V.t('(way {x} of {n})', { x: (i + 1), n: n }) : '';
  var title, detail;
  if (a.via === 'session') { title = a.mode === 'transcode' ? V.t('Converting the video for this device') : V.t('The server is getting the stream ready'); detail = V.t('{what}, from {name}', { what: a.mode === 'transcode' ? V.t('The server converts it as it plays') : V.t('Repackaging it so this device can play it'), name: name }); }
  else if (a.via === 'relay') { title = V.t('Connecting through the server'); detail = V.t('From {name}', { name: name }); }
  else if (a.via === 'browser') { title = V.t('Converting the sound in this browser'); detail = V.t('From {name}', { name: name }); }
  else if (a.via === 'local') { title = V.t('Opening the file'); detail = V.t('On the server'); }
  else if (a.via === 'party') { title = V.t('Joining the watch party'); detail = V.t('Through the server'); }
  else { title = V.t('Connecting to {name}', { name: name }); detail = V.t('Playing it straight from the provider'); }
  if (i > 0 && this._lastWhy) detail = V.t('The last way: {_lastWhy} ·', { _lastWhy: this._lastWhy }) + ' ' + detail;
  this._step(title, copies + detail + way);
};
PP._step = function (title, detail) {
  var self = this;
  this._stepTitle = title; this._stepDetail = detail || '';
  this._msg({ spin: true, title: title, sub: this._stepSub(), hint: this._stepHint() });
  V.$('.vp-msg', this.host).setAttribute('data-step', '');
  if (!this._stepT) this._stepT = setInterval(function () {
    var b = V.$('.vp-msg', self.host);
    if (!b || b.hidden || !b.hasAttribute('data-step') || self.started) { clearInterval(self._stepT); self._stepT = null; return; }
    var sEl = V.$('.s', b), hEl = V.$('.h', b), h = self._stepHint();
    if (sEl) sEl.textContent = self._stepSub();
    if (hEl) { hEl.textContent = h; hEl.hidden = !h; }
  }, 1000);
};
PP._stepSub = function () {
  var secs = Math.round((Date.now() - (this._stT0 || Date.now())) / 1000);
  return [this._stepDetail, secs >= 2 ? secs + ' s' : ''].filter(Boolean).join(' · ');
};
PP._stepHint = function () {
  var secs = (Date.now() - (this._stT0 || Date.now())) / 1000;
  if (this._racing && !this.started) return V.t('Taking a moment: checking the other copies at the same time…');
  if (this._warmS && !this.started) return V.t('Taking a moment: the server is getting its own version ready at the same time, in case this way doesn’t start.');
  if (secs < 10) return '';
  // (The provider answered quickly when asked: it's this way of playing it that's slow, not the provider.)
  var me = this._raced && this._raced.order ? this._raced.order.filter(function (e) { return e.alt === this.alt; }, this)[0] : null;
  if (me && me.ok && me.ms < 2500) return V.t('The provider is answering quickly; this way of playing it is what’s slow. The next way is tried shortly.');
  var more = this._altsLeft && this._altsLeft.length;
  if (more) return V.t('Slow to answer. If another copy answers faster, it switches to it by itself.');
  if (secs > 25) return V.t('This provider is very slow right now. It keeps trying, then moves on to another way of playing it.');
  return V.t('Some providers take a while to start a stream. It keeps trying.');
};
/**
 * It's buffering — and whose fault is it? A viewer can't tell the provider's server from their own Wi-Fi from the app,
 * and ends up restarting things that were fine. When it has waited 5 seconds, or keeps stopping (the third time in
 * three minutes), the player finds out — is this device online, how quickly does the server here answer — and says
 * which it is, with the way out when there is one (another copy). Jumping about in the video doesn't count.
 */
PP._stalled = function () {
  var self = this, v = this.video, tk = this.token, now = Date.now();
  clearTimeout(this._whyT);
  if (v.seeking || (this._seekAt && now - this._seekAt < 8000) || !this.it) return;
  // (Counted per video and copy, not per connection: the reconnect after 15 seconds of nothing is part of the same trouble.)
  var sf = this.it.k + '|' + this.alt;
  if (this._stallsFor !== sf) { this._stallsFor = sf; this._stalls = []; this._whyAt = 0; }
  this._stalls = this._stalls.filter(function (t) { return now - t < 180e3; });
  this._stalls.push(now);
  var often = this._stalls.length >= 3;
  this._whyT = setTimeout(function () {
    if (tk !== self.token || !self._stallAt || v.paused || v.seeking) return;
    self._why().then(function (w) {
      if (tk !== self.token || !self._stallAt || v.paused) return;
      self._whyAt = Date.now();
      if (V.crumb) V.crumb('player', 'buffering: ' + w.who + (often ? ' (keeps stopping)' : ''));
      var acts = [];
      if (w.who !== 'device' && w.who !== 'line' && self._altsLeft && self._altsLeft.length && self.it.t !== 'catchup') acts.push({ label: V.t('Try another copy'), primary: true, fn: function () { self._failed(new Error(V.en('This copy kept stopping.'))); } });
      // (More than this connection carries, as often as not: a picture as it comes at 3 Mbps on a 1.5 Mbps line stops every
      // few seconds for as long as it's watched. The size can be put back in the menu.)
      // (Measured to be so: offered the first time, also in place of a bigger converted one. 3.0.10)
      var at = self.attempt || {}, q = self._quality(), line = w.who === 'line';
      if ((line ? !q || q > 480 : often && w.who !== 'device' && !q && !(at.via === 'session' && at.mode === 'transcode')) && S.settings.ffmpeg && self.levels.length < 2 && self.it.t !== 'radio' && self.it.t !== 'catchup') acts.push({ label: V.t('{h}p (converted)', { h: 480 }), primary: !acts.length, fn: function () { self._pickSize(480); } });
      self._msg({ spin: true, title: often ? V.t('It keeps stopping') : V.t('Waiting for more of the video'), sub: w.text, actions: acts });
    });
  }, often ? 1500 : 5000);
};
/**
 * Where the hold-up is: { who: 'device' | 'line' | 'provider' | 'source', text }.
 * (3.0.10: "Your connection is fine" went by how quickly the server answers one small question, which a line of 1.5
 * Mbit/s does as quickly as any — and said it to people whose line was exactly the trouble. How much gets through is
 * measured now, against what this picture needs, and only then is anything said about either.)
 */
PP._why = function () {
  var self = this, a = this.attempt || {}, viaServer = a.via === 'session' || a.via === 'relay' || a.via === 'party';
  if (navigator.onLine === false) return Promise.resolve({ who: 'device', text: V.t('This device is offline. It carries on by itself when the connection is back.') });
  var t0 = Date.now(), done = false;
  return new Promise(function (resolve) {
    var end = function (ok) {
      if (done) return;
      done = true;
      var ms = Date.now() - t0;
      if (ok === 'server') return resolve({ who: 'source', text: V.t('The server is busy or restarting just now — not this device. It carries on by itself.') });
      if (!ok) return resolve({ who: 'device', text: V.t('Either this device’s connection is down, or the server is restarting. This carries on by itself.') });
      if (ms > 2500) return resolve({ who: 'device', text: V.t('The server took {x} s to answer: either the Wi‑Fi or internet here is very slow just now, or the server is busy.', { x: Math.round(ms / 1000) }) });
      self._lineSpeed().then(function (bps) {
        var need = self._needBits(), n = { x: mbit(bps), y: mbit(need) };
        // (The video's own download goes on beside the measuring and takes up to half of a line that's full: only well
        // under what's needed is the line for certain, only well over it certainly isn't.)
        if (bps && bps < need * 0.6) return resolve({ who: 'line', text: V.t('The connection here is too slow for this picture: {x} Mbit/s gets through from the server, and it needs about {y}. A smaller picture, or a better spot for the Wi‑Fi, helps.', n) });
        if (bps < need * 1.2) return resolve({ who: viaServer ? 'source' : 'provider', text: V.t('The server answers, but the video comes in too slowly: the provider is sending it slowly, or the connection here can’t carry it.') });
        resolve(viaServer
          ? { who: 'source', text: V.t('The connection here is fast enough ({x} Mbit/s from the server, and this needs about {y}). The provider is sending this slowly, or the server is busy.', n) }
          : { who: 'provider', text: V.t('The connection here is fast enough ({x} Mbit/s from the server, and this needs about {y}). The provider is sending this slowly — nothing on this device needs restarting.', n) });
      });
    };
    var ac = window.AbortController ? new AbortController() : null; // (as _there)
    setTimeout(function () { if (!done && ac) ac.abort(); end(false); }, 4000);
    try { fetch('/api/ping?t=' + t0, { cache: 'no-store', credentials: 'same-origin', signal: ac ? ac.signal : undefined }).then(function (r) { end(r.status >= 500 ? 'server' : true); }, function () { end(false); }); } catch (e) { end(false); }
  });
};
var mbit = function (b) { b = (b || 0) / 1e6; return String(b < 10 ? Math.round(b * 10) / 10 : Math.round(b)); };
/** How fast this device gets anything from the server now, in bits a second (0: couldn't be told). At most a megabyte
    or two seconds of it — the video wants the line too — and kept for two minutes. */
PP._lineSpeed = function () {
  var m = this._lineM;
  if (m && Date.now() - m.at < 120e3) return Promise.resolve(m.v);
  var self = this, ac = window.AbortController ? new AbortController() : null;
  if (!ac || !window.fetch) return Promise.resolve(0);
  return new Promise(function (ok) {
    var t0 = 0, n = 0, over = false;
    var end = function () {
      if (over) return;
      over = true;
      clearTimeout(limit);
      try { ac.abort(); } catch (e) {}
      // (From the first bytes on: the wait for them is the delay, not the speed. A handful of bytes says nothing — unless
      // that's all that came in the whole two seconds. Kept whatever it was: not known, it was asked for again at every
      // stop, on the slowest lines of all, where the video has the least to spare.)
      var ms = t0 ? Date.now() - t0 : 0, v = n > 30000 || ms > 1500 ? n * 8000 / Math.max(ms, 20) : 0;
      self._lineM = { at: Date.now(), v: v };
      ok(v);
    };
    var limit = setTimeout(end, 4000);
    V.api('/api/speedtest/down?mb=1', { raw: true, signal: ac.signal }).then(function (r) {
      if (!r.ok || !r.body || !r.body.getReader) return end();
      var rd = r.body.getReader();
      var next = function () {
        return rd.read().then(function (x) {
          if (over) return;
          if (!t0) { t0 = Date.now(); clearTimeout(limit); limit = setTimeout(end, 2000); } else if (x.value) n += x.value.length;
          if (x.done) return end();
          return next();
        });
      };
      return next();
    }).then(null, end);
  });
};
/** Once a second: how much has been decoded over how many seconds of it (where the browser counts). */
PP._decTick = function () {
  var v = this.video, b = (v.webkitVideoDecodedByteCount || 0) + (v.webkitAudioDecodedByteCount || 0), t = v.currentTime, d = this._dec;
  if (!d || d.tok !== this.token || b < d.last) d = this._dec = { tok: this.token, s: 0, b: 0, t: t, last: b };
  if (t > d.t && t - d.t < 3) { d.s += t - d.t; d.b += b - d.last; } // (not over a jump)
  d.t = t; d.last = b;
};
/** What the picture playing needs, in bits a second: as its list says, as measured from what it has decoded, or else
    what such a size usually takes. */
PP._needBits = function () {
  var v = this.video, l = this.hls && (this.hls.levels || [])[this.hls.currentLevel >= 0 ? this.hls.currentLevel : 0];
  if (l && l.bitrate > 100000) return l.bitrate;
  var d = this._dec;
  if (d && d.s > 10 && d.b > 200000) return d.b * 8 / d.s;
  var h = v.videoHeight || 720;
  return h > 1440 ? 15e6 : h > 800 ? 5e6 : h > 500 ? 3e6 : 1.5e6;
};

PP._msg = function (m) {
  var box = V.$('.vp-msg', this.host);
  box.removeAttribute('data-step');
  // (Something to answer, nothing playing: the bar and "Skip intro" lay on its buttons on a phone. playerui.css)
  if (this.el.classList) this.el.classList.toggle('asks', !!(m && m.actions && m.actions.length));
  if (!m) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = '<div>' + (m.spin ? '<div class="spinner" role="progressbar" aria-label="' + V.t('Loading') + '"></div>' : '') + (m.title ? '<div class="t">' + V.esc(m.title) + '</div>' : '') + (m.sub ? '<div class="s">' + V.esc(m.sub) + '</div>' : '') + (m.hint !== undefined ? '<div class="s h"' + (m.hint ? '' : ' hidden') + '>' + V.esc(m.hint) + '</div>' : '') + '<div class="acts"></div></div>';
  (m.actions || []).forEach(function (a) {
    var b = document.createElement('button');
    b.className = 'btn' + (a.primary ? ' primary' : '');
    b.textContent = a.label;
    b.onclick = function (e) { e.stopPropagation(); a.fn(); };
    V.$('.acts', box).appendChild(b);
  });
  var f = V.$('.acts .btn', box);
  if (f && document.activeElement && this.el.contains(document.activeElement)) f.focus();
};

/** mpegts.js keeps the address it made its worker from: 200 KB for every channel watched, an evening of zapping on a TV (3.4.0). Before it's ended; multiview's too. */
V.freeTs = function (m) { try { URL.revokeObjectURL(m._player_engine._transmuxer._worker.objectURL); } catch (e) {} };
PP._teardownMedia = function () {
  V.emit('player-teardown', this);
  if (this.hls) { try { this.hls.destroy(); } catch (e) {} this.hls = null; }
  this._hlsAttach = null;
  // Each step on its own: one throwing (pausing a stream that never loaded) mustn't leave the rest undone and the
  // provider connection open.
  if (this.mts) {
    var m = this.mts; this.mts = null;
    V.freeTs(m);
    ['pause', 'unload', 'detachMediaElement', 'destroy'].forEach(function (f) { try { m[f](); } catch (e) {} });
  }
  if (this.shaka) { var sp = this.shaka; this.shaka = null; try { this._shakaGone = sp.destroy().catch(function () {}); } catch (e) { this._shakaGone = null; } }
  clearInterval(this._pinger);
  clearInterval(this._picTimer);
  this._dropSeekOnMeta();
  if (this._asking) { this._stopAsk(this._asking); this._asking = null; } // (a conversion still being got ready: see _attach)
  if (this.sessionId) { if (this.sessionId !== this._castSid) V.api('/api/session/' + this.sessionId, { method: 'DELETE', keepalive: true }).catch(function () {}); this.sessionId = null; } // (_castSid: a Chromecast plays it — watch.js)
  if (this.mb) { this.mb.stop(); this.mb = null; }
  if (this._mbPending) { this._mbPending.stop(); this._mbPending = null; } // (one still getting ready: stopped too)
  var v = this.video;
  try { v.pause(); } catch (e) {}
  V.$$('track', v).forEach(function (t) { t.remove(); });
  try { if (v.srcObject) v.srcObject = null; } catch (e) {} // (a stream fed in another way: it would win over src)
  v.removeAttribute('src');
  try { v.load(); } catch (e) {}
  // (hls.js and mpegts.js turn AirPlay off on the element while they feed it on an iPhone or iPad; the next way of
  // playing may be one the TV can fetch.)
  try { if (v.disableRemotePlayback) v.disableRemotePlayback = false; } catch (e) {}
  this._netRetry = this._mediaRetry = 0;
  this._clock = this._clockBack = null;
};

PP._teardown = function () {
  // An attempt still starting (a new title, or closing): end it now. Left alone, its timer and listeners stay on the
  // video and later fail or unhook the next title's attempt. (Its token is already old, so nothing else follows.)
  if (this._failNow) this._failNow(new Error('Stopped.'));
  this._statFlush();
  this._saveProgress();
  this._accountWatched();
  this._teardownMedia();
  this.attempt = null; this.attemptVia = '';
  this._closeMenu();
};

PP.stop = function () {
  this.token++;
  // Closed while in picture-in-picture: the little window stayed open, empty, over everything.
  try {
    if (document.pictureInPictureElement && document.pictureInPictureElement === this.video) document.exitPictureInPicture().catch(function () {});
    else if (this.video.webkitPresentationMode === 'picture-in-picture' && this.video.webkitSetPresentationMode) this.video.webkitSetPresentationMode('inline');
  } catch (e) {}
  // The lock screen and media keys: not still showing (and working) what was closed.
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.metadata = null; } catch (e) {}
    ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'].forEach(function (a) { try { navigator.mediaSession.setActionHandler(a, null); } catch (e) {} });
    this._mediaPos();
  }
  this._dropWarm(); // (a conversion got ready on the side: not left running on the server)
  if (V.aheadDrop) V.aheadDrop();
  this._teardown();
  this.it = null;
  this.started = false;
  this.el.classList.remove('has-media');
  this._msg(null);
  this.osd('');
  this._wakeLock(false);
  V.$('.vp-art', this.host).hidden = true;
  V.$('.vp-side', this.host).hidden = true;
};

  // ------------------------------------------------------------ position
Object.defineProperty(PP, 'base', { configurable: true, get: function () { return (this.sessionId || this.mb ? this.offset : 0) + ((this.it && this.it.startOffset) || 0); } });
Object.defineProperty(PP, 'position', { configurable: true, get: function () { return this._stoppedAt ? this._stoppedAt : this.base + (this.video.currentTime || 0); } });
Object.defineProperty(PP, 'duration', { configurable: true, get: function () {
  if (this.it && this.it.t === 'catchup') return this.it.d;
  if (this.it && this.it.growAt) return Math.max(1, (Date.now() - this.it.growAt) / 1000); // (still being recorded: longer by the second — dvr.js)
  if (this.sessionDuration) return this.sessionDuration;
  var d = this.video.duration;
  if (isFinite(d) && d > 0) return d + this.base;
  return this.it && this.it.d ? this.it.d : 0;
} });
Object.defineProperty(PP, 'liveWindow', { configurable: true, get: function () {
  var s = this.video.seekable;
  if (!s.length) return null;
  var start = s.start(0), end = s.end(s.length - 1);
  // A raw MPEG-TS channel can only go back as far as this browser still holds it (the seekable range starts at 0).
  var b = this.video.buffered;
  if (this.mts && b.length) start = Math.max(start, b.start(0));
  // HLS: back to what the provider still lists, or what this browser still holds, whichever goes further.
  else if (this.hls && b.length) {
    var lv = this.hls.levels && this.hls.levels[this.hls.currentLevel >= 0 ? this.hls.currentLevel : 0];
    var fr = lv && lv.details && lv.details.fragments;
    start = Math.max(start, Math.min(fr && fr.length ? fr[0].start : start, b.start(0)));
  }
  return end - start >= (V.tune ? V.tune.minWindow : 60) ? { start: start, end: end } : null;
} });

/**
 * A film being converted, in the browser's own HLS player: some take a list that is still growing for a live channel,
 * and go to its end when they carry on after a pause — ten minutes on in a film, after a pause of a few seconds. Back to
 * where it was paused. (Not after a jump the viewer made: PP.seek.) 3.0.9
 */
PP._keepPlace = function () {
  var self = this, v = this.video, at = v.currentTime, sid = this.sessionId, to = null;
  if (this._unkeep) this._unkeep();
  if (!sid || !this.vod || this.hls || !this.started) return;
  var moved = function () {
    if (self.sessionId !== sid || self.video !== v) return off();
    if (v.paused) { if (v.currentTime < at) at = v.currentTime; return; }
    if (v.currentTime > at + 8 + (to ? (Date.now() - to) / 500 : 0)) { var p = at; off(); if (V.crumb) V.crumb('player', 'the player jumped ahead after a pause: back to where it was');
      // (Such a player says nothing can be jumped to, and doesn't: then the conversion starts again from there.)
      var r = v.seekable; if (r && r.length && r.end(r.length - 1) >= p) v.currentTime = p; else self._jumpTo(self.base + p, self.attempt); }
  };
  var on = function () { if (!to) { to = Date.now(); setTimeout(off, 4000); } };
  var off = function () { v.removeEventListener('play', on); v.removeEventListener('timeupdate', moved); v.removeEventListener('seeking', moved); if (self._unkeep === off) self._unkeep = null; };
  v.addEventListener('play', on); v.addEventListener('timeupdate', moved); v.addEventListener('seeking', moved);
  this._unkeep = off;
};
PP.seek = function (t, fromRemote) {
  if (this._unkeep) this._unkeep();
  this._seekAt = Date.now(); // (waiting after a jump isn't "it keeps stopping": _stalled)
  if (!this.started) return this._seekOn(t, fromRemote);
  var v = this.video;
  if (!this.vod) { var w = this.liveWindow; if (w) { v.currentTime = V.clamp(t, w.start, w.end - 2); this._userBehind = w.end - v.currentTime > 15; } return; }
  var tot = this.duration;
  t = Math.max(0, tot ? Math.min(t, tot - 1) : t);
  var rel = t - this.base;
  var s = v.seekable;
  var end = s.length ? s.end(s.length - 1) : 0;
  if (this.it.t === 'catchup') {
    if (rel >= 0 && rel <= end - 2) v.currentTime = rel;
    else if (this.onCatchupSeek) this.onCatchupSeek(this.it, t);
  } else if (this.mb) {
    // Converting in this browser: within what's ready, just move; elsewhere, start converting from there.
    var b = v.buffered, inside = false;
    for (var bi = 0; bi < b.length; bi++) if (rel >= b.start(bi) && rel <= b.end(bi) - 1) inside = true;
    if (inside) v.currentTime = rel;
    else this._jumpTo(t, this.attempt);
  } else if (this.mts && S.settings.ffmpeg && !this._has(rel)) this._jumpTo(t, { via: 'session', mode: 'remux' }); // (see _notFromStart)
  else if (!this.sessionId) v.currentTime = t;
  else if (rel >= 0 && rel <= end - 2) v.currentTime = rel;
  else this._jumpTo(t, this.attempt);
  if (!fromRemote && this.onUserAction) this.onUserAction('seek');
};
/** Is this moment of the video fetched already? */
PP._has = function (rel) {
  for (var b = this.video.buffered, i = 0; i < b.length; i++) if (rel >= b.start(i) && rel <= b.end(i) - 1) return true;
  return false;
};
/**
 * A jump the conversion has to be started again for takes a few seconds. Skip pressed again meanwhile did nothing at all
 * (while the screen said "+30 s" each time): now it goes on from where the jump was going, and once the presses stop
 * for 0.4 s the conversion is started there — once, not once a press. (3.0.9)
 */
PP._jumpTo = function (t, a, tot) {
  if (this._jump) clearTimeout(this._jump.T);
  tot = tot || this.duration; // (not known while it loads)
  this.load(this.it, { startAt: t, only: a, quiet: true, alt: this.alt, say: '' });
  this._jump = { tok: this.token, to: t, at: t, a: a, tot: tot, T: null };
};
/**
 * Where the video is, or — while it's loading, or after it failed, when the video itself says 0 — where it's going to
 * be, or had got to. What starts it again (another copy in Source, a quality, a sound track, Reload) goes by this:
 * a film resumed at 40 minutes that was slow to start began at 0:00 once another copy was picked, and its place was
 * lost. (3.0.9)
 */
PP._seekFrom = function () {
  var j = this._jump;
  if (this.started) return this.position;
  if (j && j.tok === this.token) return j.to;
  return (this._failedWith && this._lastPos) || this._loadAt || 0;
};
PP._seekOn = function (t, fromRemote) {
  var j = this._jump, self = this;
  if (!j || j.tok !== this.token || !this.vod || !this.it) return;
  j.to = Math.max(0, j.tot ? Math.min(t, j.tot - 1) : t);
  clearTimeout(j.T);
  j.T = setTimeout(function () {
    if (self._jump !== j || j.tok !== self.token || Math.abs(j.to - j.at) < 1) return;
    if (self.started) self.seek(j.to, true); else self._jumpTo(j.to, j.a, j.tot);
  }, 400);
  if (!fromRemote && this.onUserAction) this.onUserAction('seek');
};
PP.skip = function (d) {
  if (this.started && !this.vod && !this.liveWindow) return; // (a channel with nothing to go back in yet: it said "−10 s" and stayed where it was)
  if (!this.vod && this.liveWindow) { if (d < 0) this._userBehind = true; this.seek(this.video.currentTime + d); }
  else this.seek(this._seekFrom() + d);
  // (Pressed again within the second: what the presses come to, "+30 s", not "+10 s" three times.)
  var now = Date.now(), was = this._skipSum;
  var sum = this._skipSum = { d: was && now - was.at < 1000 && was.d > 0 === d > 0 ? was.d + d : d, at: now };
  this.osd((sum.d > 0 ? '+' : '−') + Math.abs(sum.d) + ' s', 900, 'skipfx ' + (d > 0 ? 'fwd' : 'back'));
};
/**
 * Left or Right (dir: -1, 1), the keys or a remote's. One press: the skip length. Held down: along the bar in steps that
 * grow with how long it's held and how long the video is, about ten a second whatever the remote sends, with the time it
 * has got to over the bar; the video goes there once, when it's let go. (It jumped with every repeat: up to thirty jumps
 * a second, each loading the video there, and 10 seconds at a time all the way through a film.)
 */
PP.arrow = function (dir, e) {
  var len = V.skipLen(dir < 0 ? 'back' : 'fwd'), h = this._arrowHeld, now = Date.now();
  if (!e || !e.repeat) { this._arrowHeld = null; if (this._alongEnd) this._alongEnd(true); this.skip(dir * (e && e.shiftKey ? 60 : len)); return; }
  if (!h || h.dir !== dir || now - h.last > 800) h = this._arrowHeld = { dir: dir, at: now, last: 0, step: 0 };
  h.last = now;
  if (now - h.step < 95) return;
  h.step = now;
  if (!this._along(dir * this._arrowStep((now - h.at) / 1000, len), 700)) this.skip(dir * len);
};
/** How far one step goes, held for so many seconds. */
PP._arrowStep = function (secs, len) {
  var w = this.vod ? null : this.liveWindow, tot = this.vod ? this.duration || 0 : w ? w.end - w.start : 0;
  if (secs < 0.7) return len;
  return Math.max(len, Math.round(tot / (secs < 2.2 ? 300 : 120) / 5) * 5);
};
/** How far before the end of what's here a raw channel is played when it's live (s): tune.js. 0 for any other. */
PP._tsRest = function () { var c = this.mts && V.tune && V.tune.mtsConfig && V.tune.mtsConfig(this.mts); return (c && c.liveBufferLatencyMinRemain) || 0; };
PP.goLive = function () {
  if (this.it && this.it.t === 'catchup') { if (this.onBackToLive) this.onBackToLive(this.it); return; }
  this._userBehind = false;
  var v = this.video;
  if (this.hls && this.hls.liveSyncPosition) v.currentTime = this.hls.liveSyncPosition;
  else if (this.shaka && this.shaka.isLive()) this.shaka.goToLive();
  else if (v.seekable.length) v.currentTime = Math.max(v.currentTime, v.seekable.end(v.seekable.length - 1) - (this._tsRest() || 2));
  var pl = v.play(); if (pl && pl.catch) pl.catch(function () {}); // (older TVs: play() gives no promise)
};
Object.defineProperty(PP, 'behindLive', { configurable: true, get: function () {
  if (this.vod) return 0;
  var v = this.video;
  var edge = this.hls && this.hls.liveSyncPosition ? this.hls.liveSyncPosition : (v.seekable.length ? v.seekable.end(v.seekable.length - 1) - this._tsRest() : 0);
  return Math.max(0, edge - v.currentTime);
} });

PP._saveProgress = function (final) {
  if (!this.it || !this.vod || !this.started || this.it.t === 'catchup' || this.it.t === 'radio' && !this.it.d) return;
  // (On a channel of one's own: not where they are in that film or series. Tuned in for five minutes, Continue watching had a
  // film they never chose, or a series went on from an episode of its fifth season. The channel is what's watched. 3.4.0)
  if (this.own) return;
  if (!final) this._heard(this.video, Date.now());
  var pos = final ? this.duration : this.position;
  var dur = this.it.growAt ? Math.max(this.it.full || 0, this.duration) : this.duration; // (watched up to now isn't watched to the end)
  this._lastPos = pos;
  if (!final && pos < 10) return;
  V.saveProgress(this.it, pos, dur, final);
};
  /**
   * Adds the time actually watched to history: the first time after 10 s (so it shows up right away), then about
   * once a minute while watching, and whatever's left when you stop.
   */
PP._accountWatched = function (leaving) {
  if (!this.it || !this._watchStart) return;
  var secs = Math.round(this._watched || 0);
  if (secs < (this._inHistory ? 1 : 10)) return;
  V.played(this.own ? this.own.ch : this.it, secs, leaving);
  this._inHistory = true;
  this._watched = 0;
};

  // ------------------------------------------------------------ controls
PP.togglePlay = function () {
  // (After "Can't play this right now": Play means try again.)
  if (!this.started && this._failedWith && this.it && !V.$('.vp-msg', this.host).hidden) { this.load(this.it, { startAt: this.vod ? this._lastPos || 0 : 0 }); return; }
  // (Pressed while it's still on its way — starting, or a jump in a conversion —: it did nothing, and the film came on in
  // the middle of the call it was paused for. Now it stands still at its first picture. Not where there's something to answer. 3.4.0)
  if (!this.started) {
    if (!this.it || this._failedWith || this.el.classList.contains('asks')) return;
    this._holdPause = !this._holdPause;
    return this.osd(this._holdPause ? V.t('Paused') : V.t('Starting…'), 1200);
  }
  var v = this.video;
  if (v.paused && v.error && this._brokeOff) { this.load(this.it, { quiet: true, play: true, alt: this.alt, startAt: this.vod ? this.position : undefined }); return; } // (one that failed doesn't play again by itself)
  if (v.paused) { var pl = v.play(); if (pl && pl.catch) pl.catch(function () {}); } else v.pause(); // (older TVs: play() gives no promise — the throw skipped onUserAction)
  if (this.onUserAction) this.onUserAction(v.paused ? 'pause' : 'play');
};
/** Paused (on) or not, whatever it's doing now: a remote's own Play and Pause keys, a phone, the lock screen. */
PP.hold = function (on) {
  if (!this.started && this._failedWith) { if (!on) this.togglePlay(); return; }
  if (on !== (this.started ? this.video.paused : !!this._holdPause)) this.togglePlay();
};
PP.toggleMute = function (force) {
  var v = this.video;
  this._autoMuted = false;
  v.muted = force === undefined ? !v.muted : force;
  if (!v.muted && v.volume === 0) v.volume = 0.5;
  this._volUi();
  this.osd(v.muted ? V.t('Muted') : V.t('Volume {n}%', { n: Math.round(v.volume * 100) }), 900);
};
PP.setVolume = function (x) { var v = this.video; v.volume = V.clamp(x, 0, 1); v.muted = v.volume === 0; this._volUi(); };
PP.toggleFullscreen = function () {
  var d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
  var el = this.el;
  if (el.requestFullscreen) { var fp = el.requestFullscreen(); if (fp && fp.then) fp.then(function () { try { if (screen.orientation && screen.orientation.lock && V.device.touch) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} }).catch(function () {}); } // (older browsers/TVs: no promise)
  else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  else if (this.video.webkitEnterFullscreen) {
    // iPhone: only the video itself goes full screen, and only once it has loaded enough to know its size.
    var me = this;
    if (this.video.readyState < 1) { this.osd(V.t('Full screen works once the video has started'), 1800); return; }
    try { this.video.webkitEnterFullscreen(); } catch (e) { me.osd(V.t('Full screen isn’t available right now'), 1800); }
  }
};
PP.togglePip = function () {
  var v = this.video;
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(function () {});
  else if (v.requestPictureInPicture) {
    var me = this;
    v.requestPictureInPicture().catch(function (e) {
      // Safari on iPhone says no for some streams (those played through Media Source, like server conversions):
      // its own way sometimes still works; when it doesn't, say so plainly (it isn't a fault in the app).
      if (v.webkitSetPresentationMode && v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture')) {
        try { v.webkitSetPresentationMode('picture-in-picture'); return; } catch (x) {}
      }
      me.osd(e && e.name === 'NotSupportedError' ? V.t('Picture-in-picture isn’t available for this stream on this device') : V.t('Picture-in-picture didn’t start'), 2500);
    });
  }
  else if (v.webkitSetPresentationMode) { try { v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'); } catch (e) { this.osd(V.t('Picture-in-picture isn’t available for this stream on this device'), 2500); } }
};
PP.setRate = function (r) { this.video.playbackRate = r; V.setPref('speed', r); this.osd(V.t('Speed') + ' ' + (r === 1 ? V.t('normal') : r + '×'), 1000); if (this.onUserAction) this.onUserAction('rate'); };
PP.step = function (dir) { var v = this.video; if (!this.vod) return; v.pause(); v.currentTime = Math.max(0, v.currentTime + dir / 25); };

/** Can this browser process sound at all (Web Audio)? */
V.canBoost = function () { return !!(window.AudioContext || window.webkitAudioContext); };
  /** Louder than 100% through Web Audio (only for streams the browser may process). */
PP.setBoost = function (x, quietly) {
  // (No Web Audio in this browser — PlayStation, some TVs: no way to make it louder here, whichever way it plays.)
  if (x !== 1 && !V.canBoost()) { if (!quietly) V.toast(V.t('Volume boost isn’t available on this device.'), { error: true }); return; }
  var a = this.attempt;
  var safe = !a || (V.audioReadable ? V.audioReadable(this, a, true) : a.via !== 'direct' || a.kind !== 'native');
  // (A stream the page can't read: played through the server's relay, then boosted — as Clear dialogue does: soundfx.js.)
  if (x !== 1 && !safe && !quietly && V.fxRelay) { this._fxBoostX = x; if (V.fxRelay(this, 'boost')) return; }
  if (x !== 1 && !safe) { if (!quietly) V.toast(V.t('Volume boost isn’t possible for this stream. Reload it through the server to use it.'), { error: true }); return; }
  this.boost = x;
  if (x === 1 && !this._audioSrc) return;
  try {
    if (V.audioGraph) V.audioGraph(this);
    else if (!this._audioSrc) {
      this._ac = this._ac || new (window.AudioContext || window.webkitAudioContext)();
      this._audioSrc = this._ac.createMediaElementSource(this.video);
      this._gain = this._ac.createGain();
      this._comp = this._ac.createDynamicsCompressor();
      this._audioSrc.connect(this._gain).connect(this._comp).connect(this._ac.destination);
    }
    if (this._ac.state === 'suspended') this._ac.resume();
    this._gain.gain.value = x;
    if (!quietly) this.osd(x === 1 ? V.t('Volume boost off') : V.t('Volume boost {n}%', { n: Math.round(x * 100) }), 1200);
  } catch (e) { V.fail(e); }
};

PP.setFit = function (f) { this.fit = f; V.ls.set('fit', f); this._applyFit(); };
PP.setZoom = function (z) { this.zoom = z; this._applyFit(); };
PP.setAdjust = function (k, val) { this.adjust = Object.assign({}, this.adjust); this.adjust[k] = val; V.ls.set('adjust', this.adjust); this._applyFit(); };
PP._filter = function () { var a = this.adjust, p = []; if (a.b !== 1) p.push('brightness(' + a.b + ')'); if (a.c !== 1) p.push('contrast(' + a.c + ')'); if (a.s !== 1) p.push('saturate(' + a.s + ')'); return p.join(' '); };
PP._applyFit = function () { this.video.style.objectFit = this.fit; this.video.style.transform = this.zoom !== 1 ? 'scale(' + this.zoom + ')' : ''; this.video.style.filter = this._filter(); };

PP._applySubStyle = function () {
  var st = V.pref('subStyle') || { size: 100, color: '#ffffff', bg: 'rgba(0,0,0,0.6)', edge: 'shadow', font: 'sans', pos: 0 };
  var el = V.$('#cue-style') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'cue-style' }));
  var edge = { shadow: '0 2px 4px rgba(0,0,0,.9)', outline: '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 4px #000', raised: '1px 1px 0 #000, 2px 2px 0 #000', none: 'none' }[st.edge] || 'none';
  var font = { sans: 'system-ui, sans-serif', serif: 'Georgia, serif', mono: 'ui-monospace, monospace', casual: '"Comic Sans MS", "Comic Neue", cursive', large: 'system-ui, sans-serif' }[st.font] || 'system-ui, sans-serif';
  // Size: from the height of the picture on screen — 4.5% of it at 100% (a TV's or a film's usual size), so it's the
  // same size against the picture in a small window, full screen, on a phone held upright or on a TV. (It was "3.2em":
  // over three times the page's text size, which each browser took differently, and nothing to do with the picture.)
  var px = this._cuePx(st.size || 100);
  this._cueAt = px;
  el.textContent = '.vp video::cue { font-size: ' + px + 'px; color: ' + st.color + '; background: ' + st.bg + '; text-shadow: ' + edge + '; font-family: ' + font + '; line-height: 1.25; white-space: pre-line; }' + // (pre-line: Chrome doesn't break a long line placed as _placeCues does, and its end went off the screen. 3.0.10)
    // (Closed captions — laid out on a 32-column grid — a little smaller: captions.js.)
    '.vp.cc-on video::cue { font-size: ' + Math.round(px * 0.7) + 'px; }' +
    '.vp { --cue-scale: ' + (st.size || 100) / 100 + '; --cue-px: ' + px + 'px; }';
  this._watchCueSize();
};
/** The video's box on screen: on an iPhone in full screen it is the screen, though the page still has it at its own size
    (upright, the picture is a band in the middle: turned on its side, its lines stood half-way up the film. 3.0.10). */
PP._cueBox = function () {
  var v = this.video;
  if (v && v.webkitDisplayingFullscreen && window.innerHeight) return { w: window.innerWidth, h: window.innerHeight, full: true };
  return { w: (v && v.clientWidth) || 0, h: (v && v.clientHeight) || 0 };
};
/** The subtitle size in pixels for this size setting (100 = normal), from the picture's height on screen. */
PP._cuePx = function (size) {
  var v = this.video, box = this._cueBox(), h = box.h;
  // (The picture itself, inside the box: a wide film in a tall box — a phone held upright — has bars above and below.)
  if (v && v.videoWidth && v.videoHeight && box.w && (!this.fit || this.fit === 'contain')) h = Math.min(h, box.w * v.videoHeight / v.videoWidth);
  if (!h) h = window.innerHeight || 720;
  var px = h * 0.045 * size / 100;
  return Math.round(Math.max(13 * size / 100, Math.min(80 * size / 100, px)));
};
/** The size follows the picture: a window resized, full screen, a phone turned, a new video's shape. */
PP._watchCueSize = function () {
  var self = this, v = this.video;
  if (!v || v._cueWatch) return;
  v._cueWatch = true;
  var again = function () {
    var st = V.pref('subStyle') || {};
    var px = self._cuePx(st.size || 100);
    if (Math.abs(px - (self._cueAt || 0)) >= 2) self._applySubStyle();
    self._placeCues();
  };
  if (window.ResizeObserver) { try { if (this._cueRO) this._cueRO.disconnect(); this._cueRO = new ResizeObserver(again); this._cueRO.observe(v); } catch (e) {} }
  ['loadedmetadata', 'webkitbeginfullscreen', 'webkitendfullscreen'].forEach(function (n) { v.addEventListener(n, again); });
  // (3.0.10: these two once, not again for each new video element — a channel after the volume was boosted gets one. An
  // evening of zapping left dozens, each keeping its old video and placing the lines again at every move of the mouse.)
  var first = !this._cueOnce;
  this._cueOnce = true;
  if (first) window.addEventListener('resize', again);
  if (first && window.MutationObserver && this.el) { var idle = null; try { new MutationObserver(function () { var i = self.el.classList.contains('idle'); if (i !== idle) { idle = i; self._placeCues(); } }).observe(this.el, { attributes: true, attributeFilter: ['class'] }); } catch (e) {} }
  // Where the lines go: just above the bottom of the picture — not the bottom of the video's box, which on a phone
  // held upright (a wide picture in a tall box) is far below it, in the black.
  var hook = function (t) { if (t && !t._placed) { t._placed = true; t.addEventListener('cuechange', function () { self._placeCues(); }); } };
  for (var i = 0; i < v.textTracks.length; i++) hook(v.textTracks[i]);
  if (v.textTracks.addEventListener) v.textTracks.addEventListener('addtrack', function (e) { hook(e.track); });
};
/** How tall a cue is on screen (px): its lines, and the ones too wide for the video, which go on to another. */
PP._cueTall = function (c, W) {
  var px = this._cueAt || 24, n = 0;
  var g = this._cueCtx || (this._cueCtx = document.createElement('canvas').getContext('2d'));
  if (g) g.font = px + 'px system-ui, sans-serif';
  String(c.text || '').replace(/<[^>]*>/g, '').split('\n').forEach(function (l) { n += Math.max(1, Math.ceil((g ? g.measureText(l).width : 0) / (W * 0.98))); });
  return n * px * 1.25 + px * 0.4;
};
/**
 * Puts a line's box at `a` px from the top of the video's (H px high); the box is `tall` px.
 * (3.4.0: its bottom edge was given, with lineAlign 'end' to say so, which Chrome, Edge, Android and TVs don't have:
 * they took it for the top edge. Every line stood its own height too low: two lines over the seek bar, or cut by the
 * edge of a TV, and two people talking at once on top of each other.) Browsers without lineAlign take the percentage for
 * the top edge; older ones — Chrome's before about 80, a PlayStation's — for the point as far down the box as that.
 */
PP._putCue = function (c, a, tall, H) {
  var C = window.VTTCue, top = !!c._top, pc = top ? a : a + tall, m;
  if (C && !('lineAlign' in C.prototype)) {
    m = /Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent);
    pc = m && +m[1] >= 80 ? a : H > tall ? a * H / (H - tall) : 0;
  } else c.lineAlign = top ? 'start' : 'end';
  c.snapToLines = false;
  c.line = Math.max(0, Math.min(100, Math.round(pc / H * 1000) / 10));
};
/** Puts the lines showing now just above the bottom of the picture (lines a subtitle file places itself, and closed
    captions, keep their own places; ones at its very top, "line:0", go to the top of the picture). */
PP._placeCues = function () {
  var v = this.video, self = this;
  if (!v || !v.clientHeight) return;
  var box = this._cueBox(), H = box.h, W = box.w, h = H;
  if (v.videoWidth && v.videoHeight && (!this.fit || this.fit === 'contain')) h = Math.min(H, W * v.videoHeight / v.videoWidth);
  var bottom = (H + h) / 2 - h * 0.05; // (5% of the picture up from its bottom edge)
  var high0 = (H - h) / 2 + h * 0.04;
  // (3.0.10: above the controls while they show — pausing to read a line put them over it: today's browsers no longer
  // take the style that moved the lines up. As picsubs.js does. And below the bar at the top.)
  if (this.el && !box.full && !this.el.classList.contains('idle')) {
    var tallOf = function (q) { var e = V.$(q, self.el); return e ? e.getBoundingClientRect().height * 0.8 : 0; };
    var lift = tallOf('.vp-ctrl'), drop = tallOf('.vp-top');
    if (lift < H / 2) bottom = Math.min(bottom, H - lift);
    if (drop < H / 3) high0 = Math.max(high0, drop);
  }
  var sig = Math.round(bottom) + '-' + Math.round(high0) + ':' + Math.round(H) + 'x' + Math.round(W) + ':' + Math.round(h) + ':' + this._cueAt;
  // (3.0.10: two people talking at once, a sign's words under someone's, a line starting before the last has gone:
  // browsers move lines out of each other's way only while they place them themselves, so these were drawn on top of
  // each other. Each one now takes the lowest free place — the highest, at the top — and keeps it while it shows.)
  var low = [], high = [], fresh = [], before = this._cueNow || [], now = this._cueNow = [];
  Array.prototype.slice.call(v.textTracks).forEach(function (t) {
    if (t.mode !== 'showing' || t.kind === 'captions' || !t.activeCues) return;
    for (var j = 0; j < t.activeCues.length; j++) {
      var c = t.activeCues[j];
      if (!('snapToLines' in c)) continue;
      if (c._own === undefined && !c._placedAt) { c._top = c.line === 0 && c.snapToLines; c._own = c.line !== 'auto' && c.line !== undefined && !c._top; }
      if (c._own) continue;
      now.push(c);
      // (Only one that was showing just now: after a jump another may have its old place.)
      if (c._placedAt === sig && before.indexOf(c) >= 0) (c._top ? high : low).push(c._stay); else fresh.push(c);
    }
  });
  fresh.forEach(function (c) {
    var tall = self._cueTall(c, W), taken = c._top ? high : low, a = c._top ? high0 : bottom - tall, hit, n = 0;
    do {
      hit = taken.filter(function (x) { return a < x[1] - 1 && a + tall > x[0] + 1; })[0];
      if (hit) a = c._top ? hit[1] : hit[0] - tall;
    } while (hit && ++n < 20);
    if (a < 0 || a + tall > H) a = c._top ? 0 : Math.max(0, bottom - tall); // (no room left)
    c._stay = [a, a + tall];
    taken.push(c._stay);
    try { self._putCue(c, a, tall, H); c._placedAt = sig; } catch (e) {}
  });
};

PP.screenshot = function () {
  var v = this.video;
  if (!v.videoWidth) return V.toast(V.t('Nothing to capture yet'), { error: true });
  var c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  try {
    var ctx = c.getContext('2d');
    ctx.filter = this._filter() || 'none';
    ctx.drawImage(v, 0, 0);
    var name = ((this.it ? this.it.n : 'screenshot').replace(/[\\/:*?"<>|]+/g, ' ').trim()) + ' ' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.png';
    c.toBlob(function (b) { if (!b) return V.toast(V.t('Screenshots aren’t possible for this stream'), { error: true }); V.download(name, b); }, 'image/png');
  } catch (e) {
    // A stream played straight from the provider: the browser won't let the page copy its picture, but the server can
    // take the same moment from the same copy (films and episodes).
    var it = this.it;
    if (!(S.settings.ffmpeg && this.vod && it && (it.t === 'movie' || it.t === 'episode'))) return V.toast(V.t('This stream doesn’t allow screenshots.'), { error: true });
    var at = this.position, nm = ((it.n || 'screenshot').replace(/[\\/:*?"<>|]+/g, ' ').trim()) + ' ' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.png';
    V.toast(V.t('Taking the screenshot…'), { ms: 2500 });
    fetch('/api/frame/' + encodeURIComponent(it.k) + '?shot=1&t=' + at.toFixed(1) + '&alt=' + this.alt, { credentials: 'same-origin', headers: { 'X-App': '1' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status === 409 ? 'one' : 'no'); return r.blob(); })
      .then(function (b) { V.download(nm, b); }, function (er) { V.toast(er.message === 'one' ? V.t('Screenshots of this stream need a second connection, and the provider allows only one.') : V.t('Couldn’t take a screenshot of this stream.'), { error: true }); });
  }
};

PP.osd = function (html, ms, cls) {
  var o = V.$('.vp-osd', this.host);
  clearTimeout(this._osdT);
  if (!html) { o.classList.remove('show'); return; }
  o.className = 'vp-osd show ' + (cls || '');
  o.innerHTML = V.esc(html);
  // (Notes over the picture stand where this does: under them, then. "Sam: New message" came and went behind a reminder. 3.4.0)
  o.style.top = '';
  var notes = V.$('#toasts'), a, b;
  if (notes && notes.firstChild && o.offsetParent) {
    a = o.getBoundingClientRect(); b = notes.getBoundingClientRect();
    if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) o.style.top = Math.round(b.bottom - o.offsetParent.getBoundingClientRect().top + 12) + 'px';
  }
  if (ms !== 0) this._osdT = setTimeout(function () { o.classList.remove('show'); }, ms || 2000);
};

  // ------------------------------------------------------------ tracks
Object.defineProperty(PP, 'levels', { configurable: true, get: function () {
  if (this.hls) return this.hls.levels || [];
  if (this.shaka) return this.shaka.getVariantTracks().filter(function (t, i, all) { return all.findIndex(function (x) { return x.height === t.height && x.bandwidth === t.bandwidth; }) === i; });
  return [];
} });
PP._levelLabel = function (l) { if (!l) return ''; var h = l.height ? l.height + 'p' : (l.name || V.t('Stream')); var br = l.bitrate || l.bandwidth; return h + (br ? ' · ' + V.fmtBits(br) : ''); };

  /**
   * Subtitles on? 'always', 'off', or 'foreign': only when what you hear isn't one of your languages.
   * (Older setting: "turn subtitles on automatically".)
   */
// (Two language codes for the same language: files mostly say "ger", "dut", "chi", "cze", "gre" — not starting with
// "de", "nl", "zh", "cs", "el" — so a German profile had German audio taken as foreign and never got German subtitles.)
var sameLang = function (a, b) {
  a = String(a || '').toLowerCase(); b = String(b || '').toLowerCase();
  if (!a || !b) return false;
  return a.slice(0, 2) === b.slice(0, 2) || V.langName(a) === V.langName(b);
};
/**
 * What a sound or subtitle track of a file is called: its language, and what the file says besides. '' when it says
 * nothing. (3.0.10: the file's words alone, often "SDH", "Forced", "Surround 5.1" — for each language again — or "UND".)
 */
V.trackName = function (t) {
  var c = String((t && t.lang) || '').toLowerCase(), title = String((t && t.title) || '').trim();
  var lang = /^(?:und|mis|mul|zxx|q[a-t][a-z])?$/.test(c) ? '' : V.langName(c);
  if (!title || !lang) return title || lang;
  // (Kept: asked for each track again at every look at the menu, and making one of these takes a TV a good part of a millisecond.)
  var own = V.trackName.own || (V.trackName.own = {}), says = ' ' + title.toLowerCase() + ' ';
  if (!own[c]) { own[c] = []; try { [c, 'en'].forEach(function (x) { own[c].push(new Intl.DisplayNames([x], { type: 'language' }).of(c)); }); } catch (e) {} }
  var names = [lang].concat(own[c]);
  if (names.some(function (n) { return n && says.indexOf(n.toLowerCase()) >= 0; }) || says.replace(/[^a-z0-9]+/g, ' ').indexOf(' ' + c + ' ') >= 0) return title;
  return lang + ' · ' + title;
};
/** The languages of a channel's closed captions: the first ones', the third ones'. */
V.capLangs = function (it) { var l = (it && it.lg) || [], own = l.indexOf('en') >= 0 ? 'en' : V.lang2(l[0]); if (!/^[a-z]{2}$/.test(own) || /^(mu|un)$/.test(own)) own = 'en'; return [own, own === 'es' ? 'en' : 'es']; };
// (Commentaries and audio descriptions are never what starts by itself: as lib/media.js sideSound. 3.0.10)
V.sideSound = function (t) { var d = (t && t.disposition) || {}; return !!t && (t.side === true || !!(d.commentary || d.visuallyImpaired) || /^(commentary|descriptions|main-desc)$/.test(t.kind || '') || /describes-video/i.test(t.characteristics || (t.attrs && t.attrs.CHARACTERISTICS) || '') || /comment|kommentar|comentari|descri|audiodes|h[öo]rfilm|visually impaired|\bAD\b|isolated score/i.test(t.title || t.name || t.label || '')); };
/** The number of the first of these tracks in this language, one that isn't a side one; -1. live: a side one if there's no other ("English commentary" is the match). */
V.soundIn = function (list, is, live) {
  var side = -1;
  for (var i = 0; i < list.length; i++) if (is(list[i])) { if (!V.sideSound(list[i])) return i; if (side < 0) side = i; }
  return live ? side : -1;
};
/** How far a subtitle track is from "everything that's said": 0, 1 for the deaf, 2 only signs and songs or foreign parts, 3 a commentary's. */
var subRank = V.subRank = function (x) { var n = x.title || x.name || x.label || ''; return /comment|kommentar|comentari/i.test(n) ? 3 : x.forced || (x.attrs && x.attrs.FORCED === 'YES') || /\b(?:signs?|songs?|forced|foreign|forc[ée]s?)\b/i.test(n) ? 2 : /\b(?:sdh|cc|hearing|malentendants?|sourds|sordos|non udenti)\b|geschädigte/i.test(n) ? 1 : 0; };
PP._subsWanted = function (audioLang) {
  var mode = V.pref('subsMode') || (V.pref('subsDefault') ? 'always' : 'off');
  if (mode === 'always') return true;
  if (mode !== 'foreign') return false;
  var mine = ((S.profile && S.profile.langs) || S.settings.defaultLangs || []).concat([V.pref('audioLang') || '']).filter(Boolean);
  var heard = String(audioLang || (this.it && this.it.lg && this.it.lg[0]) || '').toLowerCase();
  return !!heard && heard.slice(0, 2) !== 'mu' && heard.slice(0, 2) !== 'un' && !mine.some(function (x) { return sameLang(x, heard); });
};
/** The language subtitles are wanted in: as chosen for this title before (trackmem.js), else the profile's. */
PP._subLang = function () {
  var s = this._pick && this._pick.s;
  return String((s && s !== '-' && s !== '?' && s) || V.pref('subLang') || ((S.profile && S.profile.langs) || (S.settings && S.settings.defaultLangs) || ['en'])[0] || '').toLowerCase();
};
  /** Picks audio/subtitle tracks matching the profile's preferred languages. */
PP._pickLangs = function () {
  var al = String((this._pick && this._pick.a !== '?' && this._pick.a) || V.pref('audioLang') || '').toLowerCase(), sl = this._subLang();
  var heard = '';
  if (this.hls && this.hls.audioTracks && this.hls.audioTracks.length && al) { var at = this.hls.audioTracks[V.soundIn(this.hls.audioTracks, function (t) { return sameLang(t.lang, al); }, !this.vod)]; heard = at ? at.lang : ''; }
  if (this.hls && !heard && this.hls.audioTracks && this.hls.audioTracks[this.hls.audioTrack]) heard = this.hls.audioTracks[this.hls.audioTrack].lang || '';
  var on = this._subsWanted(heard);
  // Native video with several audio tracks (Safari, some TVs).
  var vt = this.video.audioTracks;
  if (al && vt && vt.length > 1) { var q = V.soundIn(Array.prototype.slice.call(vt), function (t) { return !!t.language && sameLang(t.language, al); }, !this.vod); if (q >= 0) for (var z = 0; z < vt.length; z++) vt[z].enabled = z === q; }
  var m = function (lang) { lang = String(lang || '').toLowerCase(); return function (x) { return x && (lang === x || lang.indexOf(x) === 0 || (V.langName(x) || '').toLowerCase() === lang || sameLang(lang, x)); }; }; // (sameLang: a track marked "ger" for a "de" preference — see above)
  if (this.hls) {
    if (al && this.hls.audioTracks.length > 1) { var ai = V.soundIn(this.hls.audioTracks, function (t) { return m(t.lang || t.name)(al); }, !this.vod); if (ai >= 0 && ai !== this.hls.audioTrack) this.hls.audioTrack = ai; }
    if (on && sl && this.hls.subtitleTracks.length && this.hls.subtitleTrack < 0) { var si = -1; this.hls.subtitleTracks.forEach(function (t, i, all) { if (m(t.lang || t.name)(sl) && (si < 0 || subRank(t) < subRank(all[si]))) si = i; }); if (si >= 0) { this.hls.subtitleTrack = si; this.hls.subtitleDisplay = true; } }
  }
  if (this.shaka) {
    try { if (al) this.shaka.selectAudioLanguage(al); if (on && sl) { this.shaka.selectTextLanguage(sl); this.shaka.setTextTrackVisibility(true); } } catch (e) {}
  }
};

  /** For videos: subtitle/audio tracks inside the file (read by the server) and skip-intro markers. */
PP._loadExtras = function () {
  var it = this.it;
  if (!it || !this.vod || it.t === 'catchup' || it.t === 'radio') return;
  var tok = this.token;
  if (this.sessionInfo) { this._fileTracks = { audio: this.sessionInfo.audio || [], subs: this.sessionInfo.subs || [] }; this._setChapters(it, this.sessionInfo.chapters); }
  else if (it.offlineUrl && it.keptSubs && it.keptSubs.length) this._keptSubs(it); // (kept with it on this device: downloads.js)
  else if (S.settings.ffmpeg && !this.hls && !this.shaka && !this.mts) {
    var me = this;
    // (Converting in this browser: it already knows the sound tracks; the server only looks for subtitles.)
    if (this.mb) this._fileTracks = { audio: this.mb.audioTracks || [], subs: [] };
    V.api('/api/probe/' + encodeURIComponent(it.k) + '?alt=' + this.alt).then(function (p) { if (tok === me.token) { me._setChapters(it, p.chapters); me._fileTracks = { audio: me.mb ? me.mb.audioTracks || [] : p.audio || [], subs: (p.subs || []).filter(function (s) { return s.text || (s.pic && V.picdec); }) }; me._menuRefresh(); if (!(me._extKeep && me._extKeep.k === it.k)) me._resumeSubs(); me._keptAudio(); } }).catch(function (e) { if (tok === me.token && e && e.status === 409 && me._notInside) me._notInside(); }); // (an account of one: trackmem.js) // (an online subtitle put back below: not replaced by a file track — fileSub removes every <track>)
  } else if (this.mb) this._fileTracks = { audio: this.mb.audioTracks || [], subs: [] };
  // (Subtitles fetched online that were on: on again — a reload takes every subtitle off the video, and a conversion
  // that started somewhere else needs their times moved by the new amount.)
  // (And the others of this title that were in the menu, not on: they went from it with the first jump. 3.0.9)
  var keep = this._extKeep, pl = this;
  if (V.addExtSub) (this._extSubs || []).filter(function (x) { return x.k === it.k && x.el && x.el.parentNode !== pl.video && !(keep && keep.k === it.k && keep.url === x.url); }).forEach(function (x) { V.addExtSub(pl, x.url, x.label, x.lang, true, true); });
  if (keep && keep.k === it.k && V.addExtSub) V.addExtSub(this, keep.url, keep.label, keep.lang, true);
  else if (this.sessionInfo) this._resumeSubs();
  if (it.t === 'episode' || it.t === 'movie') {
    if (this._askMarks) this._askMarks(0);
  }
};
  /** A download's own subtitles: all of them in the menu, and the one that's wanted on. */
PP._keptSubs = function (it) {
  var p = this, lang = this._subLang(), all = this._subsWanted(it.heard);
  it.keptSubs.forEach(function (x) { V.addExtSub(p, x.url, x.label, x.lang, true, true); });
  if (this._subsOff || (this._extKeep && this._extKeep.k === it.k)) return;
  var on = it.keptSubs.filter(function (x) { return sameLang(x.lang, lang) && (all ? V.subRank(x) < 2 : x.forced); })[0];
  if (on) V.addExtSub(this, on.url, on.label, on.lang, true);
};
  /** Its intro and credits. They may only be found while it plays (soon: lib/introsound.js): asked again for some minutes, and whenever the server says so ("marks", below). 3.4.0 */
PP._askMarks = function (n) {
  var me = this, it = this.it, tok = this.token, d = this.duration;
  clearTimeout(this._marksT);
  if (it.keptMarks && !this.markers) { this.markers = it.keptMarks; this._drawMarks(); } // (a download, and no connection perhaps)
  V.api('/api/markers/' + encodeURIComponent(it.k) + '?alt=' + this.alt + (d > 60 && isFinite(d) ? '&dur=' + Math.round(d * 10) / 10 + (this.sessionInfo ? '&said=1' : '') : '')).then(function (m) {
    if (tok !== me.token) return;
    if (it.keptMarks && !m.intro && !m.credits) m = Object.assign(m, it.keptMarks);
    me.markers = me._fitMarks(m); me._drawMarks();
    if (m.soon && n < 12) me._marksT = setTimeout(function () { if (tok === me.token) me._askMarks(n + 1); }, [4, 6, 10, 20, 40, 60][Math.min(n, 5)] * 1000);
  }).catch(function () {});
};
  /** Credits marked in another episode of the season: as far from the end of this one as they were from that one's. */
PP._fitMarks = function (m) {
  var c = m && m.credits, d = this.duration;
  if (!c || !c.dur || !(d > 60) || !isFinite(d) || Math.abs(d - c.dur) < 2) return m;
  var by = d - c.dur;
  return Object.assign({}, m, { credits: c.start + by > 0 ? { start: c.start + by, end: Math.min(d, c.end + by) } : null });
};
  /** After a reload (reconnecting, or the conversion restarting elsewhere): the track that was on, else the usual choice. */
PP._resumeSubs = function () {
  var on = this._fileSub, was = this._subOn;
  // (Another copy of the film: its tracks are in another order. By language, not by the last copy's number — English
  // subtitles came back as Spanish ones when a copy failed. As for the sound: _wantAudio. 3.0.9)
  if (on >= 0 && was && was.alt !== this.alt) {
    // (The same kind too: after an episode's whole subtitles the next one's "Signs & Songs", first in its file, or a
    // commentary's came on. 3.4.0)
    var unsaid = function (l) { return !l || /^(?:und|mis|mul|zxx)$/i.test(l); }, rank = was.rank || (was.forced ? 2 : 0);
    var here = ((this._fileTracks || {}).subs || []).filter(function (x) { return was.lang === '?' ? unsaid(x.lang) : sameLang(x.lang, was.lang); });
    var far = function (x) { var r = V.subRank(x); return r === rank ? -1 : r; };
    here.sort(function (a, b) { return far(a) - far(b) || a.i - b.i; });
    var hit = here.filter(function (x) { return far(x) < 0; })[was.n || 0] || here[0]; // (n: the second of two that read the same)
    on = this._fileSub = hit ? hit.i : -1;
  }
  if (on >= 0 && this._fileTracks && this._fileTracks.subs.some(function (x) { return x.i === on; })) this.fileSub(on);
  else this._autoSubs();
};
PP._autoSubs = function () {
  var sl = this._subLang();
  if (!this._fileTracks) return;
  // (The viewer picked Off for this title: a reconnect's _resumeSubs used to turn them back on.)
  if (this._subsOff) return;
  var cur = (this._fileTracks.audio || [])[this.audioTrack || 0];
  // (3.4.0: a film in one's own language with "When it's in another language" chosen: the few lines of it that are in
  // another one, when the file has them apart. Nobody was told what the Russians were saying.)
  var all = this._subsWanted(cur && cur.lang);
  if (!all && V.pref('subsMode') !== 'foreign') return;
  var subs = this._fileTracks.subs;
  var s = subs.filter(function (x) { return !x.bad && (!sl || sameLang(x.lang, sl)) && (all || subRank(x) === 2); }).sort(function (a, b) { return subRank(a) - subRank(b) || a.i - b.i; })[0]; // (3.0.10: "Signs & Songs", first in many cartoons' files, was taken for the subtitles)
  if (s && this._fileSub !== s.i) { this._subAuto = true; try { this.fileSub(s.i); } finally { this._subAuto = false; } }
};
  /** Which track is on, for a copy whose tracks are in another order (_resumeSubs). */
PP._noteSub = function (i) {
  var s = i >= 0 ? ((this._fileTracks || {}).subs || []).filter(function (x) { return x.i === i; })[0] : null;
  this._subOn = s ? { alt: this.alt, lang: s.lang || '', forced: !!s.forced, rank: V.subRank(s), n: this._fileTracks.subs.filter(function (x) { return x.i < i && sameLang(x.lang, s.lang) && V.subRank(x) === V.subRank(s); }).length } : null;
};
  /** Turns on a subtitle track read from the file by the server. */
PP.fileSub = function (i) {
  var v = this.video;
  V.$$('track', v).forEach(function (t) { t.remove(); });
  for (var j = 0; j < v.textTracks.length; j++) v.textTracks[j].mode = 'disabled';
  // (The last pick's 50 ms timer, still to run, turned its own track on as well as this one.)
  if (this._subT) { clearTimeout(this._subT); this._subT = null; }
  this._fileSub = i;
  this._noteSub(i);
  if (i < 0) return this._menuRefresh();
  var s = (this._fileTracks.subs || []).filter(function (x) { return x.i === i; })[0];
  var tr = document.createElement('track');
  tr.kind = 'subtitles';
  tr.label = V.trackName(s) || V.t('Subtitles');
  tr.srclang = (s && s.lang ? s.lang : 'und').slice(0, 3);
  // (s.side: a subtitle file next to the video — picsubs.js. Converting from part-way through: the times are moved back.)
  var off = (this.sessionId || this.mb) && this.offset ? this.offset : 0;
  tr.src = s && s.side ? s.side + (off ? '?offset=' + off : '') : '/api/subs/' + encodeURIComponent(this.it.k) + '/' + i + '?alt=' + this.alt + '&soon=1&at=' + Math.max(0, Math.floor(this.position || 0)) + (off ? '&offset=' + off : '');
  tr.default = true;
  if (!(s && s.side)) this._moreSubs(tr, i, this._subAuto);
  v.appendChild(tr);
  this._fileSubTrack = tr.track;
  this.osd(V.t('Loading subtitles…'), 1500);
  var me = this;
  this._subT = setTimeout(function () { me._subT = null; for (var j = 0; j < v.textTracks.length; j++) v.textTracks[j].mode = v.textTracks[j].label === tr.label ? 'showing' : 'disabled'; }, 50);
  this._menuRefresh();
};
  /**
   * A track inside the file is read by the server all through the film, so it comes in parts: what's there from where
   * the viewer is, then the rest while it plays (lib/textsubs.js). And one that can't be read says why, if it was picked
   * by hand; the menu went on saying it was on. (3.0.10)
   */
PP._moreSubs = function (tr, i, auto) {
  var me = this, v = this.video, url = tr.src, t0 = Date.now();
  var here = function () { return tr.parentNode === v && me._fileSub === i && tr.track && tr.track.mode !== 'disabled'; };
  var ask = function (got) {
    setTimeout(function () {
      if (!here()) return;
      // (Paused in a tab nobody looks at: not asked for. Its timers run once a minute there; the reading would stop, start
      // again and stop, for as long as the tab is left.)
      if (document.hidden && v.paused) return ask(got);
      V.api(url + '&got=' + encodeURIComponent(got)).then(function (r) {
        if (!here()) return;
        if (r.again || !window.VTTCue) { if (r.again || r.done || Date.now() - t0 > 20000) { t0 = Date.now(); tr.src = url + '&t=' + t0; } else ask(got); return; } // (from the start again; then the load below)
        (r.cues || []).forEach(function (x) { try { var c = new VTTCue(Math.max(0, x[0]), x[1], x[2]); if (/line:0/.test(x[3])) c.line = 0; tr.track.addCue(c); } catch (e) {} });
        if (!r.done) ask(r.n);
      }, function (e) { if (here() && (e.offline || e.status >= 500)) ask(got); });
    }, 3000);
  };
  tr.addEventListener('load', function () {
    var cs = tr.track && tr.track.cues, last = cs && cs.length ? cs[cs.length - 1] : null;
    if (!last || last.id !== 'more') return;
    var got = last.text;
    try { tr.track.removeCue(last); } catch (e) {}
    if (!cs.length && here() && !auto) me.osd(V.t('Loading subtitles…'), 4000);
    ask(got);
  });
  tr.addEventListener('error', function () {
    if (tr.parentNode !== v || me._fileSub !== i) return;
    tr.remove();
    me._fileSub = -1; me._noteSub(-1);
    (((me._fileTracks || {}).subs) || []).forEach(function (x) { if (x.i === i) x.bad = true; }); // (others may be fetched: integrations.js)
    me._menuRefresh();
    if (!auto) V.api(url).then(function () { return ''; }, function (e) { return e.message; }).then(function (m) { me.osd(m || V.t('Couldn’t read that subtitle track'), 4000); });
  });
};
  /** Switches to another audio track in the file (restarts the conversion at the same spot). */
PP.fileAudio = function (i) {
  this.audioTrack = i;
  this._audioPick = { i: i, alt: this.alt, lang: (((this._fileTracks || {}).audio || [])[i] || {}).lang || '' };
  var v = this.video, a = this.attempt;
  // The browser's own player can switch itself where it lists the tracks (Safari; Chrome with a flag).
  if (a && a.via === 'direct' && a.kind === 'native' && v.audioTracks && v.audioTracks.length > i) {
    for (var j = 0; j < v.audioTracks.length; j++) v.audioTracks[j].enabled = j === i;
    return this._menuRefresh();
  }
  // Converting in this browser: start again on that track, at the same spot.
  if (this.mb) return this.load(this.it, { startAt: this._seekFrom(), only: a, quiet: true, alt: this.alt, say: V.t('Changing the language…') });
  // A film or episode this browser can convert itself (through the stream relay, which lets the page read it): that
  // track here, the server's conversion only if that doesn't work.
  var ri = this.reachInfo, src = (ri && ri.url) || (a && a.via === 'direct' && a.url);
  if (this.vod && src && /^https?:/i.test(src) && V.mbSupported() && (!ri || ri.relay || ri.mse) && !this._quality()) {
    return this.load(this.it, { startAt: this._seekFrom(), plan: [{ via: 'browser', kind: 'mb', url: src }].concat(S.settings.ffmpeg ? [{ via: 'session', mode: 'remux' }] : []), quiet: true, alt: this.alt, say: V.t('Changing the language…') });
  }
  this.load(this.it, { force: 'remux', startAt: this._seekFrom(), quiet: true, alt: this.alt, say: V.t('Changing the language…') });
};

PP._tracks = function () {
  var out = {};
  var hls = this.hls, sp = this.shaka, v = this.video, self = this;
  if (hls && this.levels.length > 1) {
    var auto = hls.autoLevelEnabled, cur = hls.currentLevel;
    out.quality = {
      value: auto ? V.t('Auto') + (cur >= 0 && this.levels[cur] ? ' (' + this._levelLabel(this.levels[cur]).split(' ·')[0] + ')' : '') : this._levelLabel(this.levels[cur]),
      items: [{ label: V.t('Auto'), on: auto, fn: function () { hls.currentLevel = -1; } }].concat(this.levels.map(function (l, i) { return { label: self._levelLabel(l), on: !auto && cur === i, fn: function () { hls.currentLevel = i; } }; }).reverse()),
    };
  }
  if (sp) {
    var vars = this.levels.filter(function (t) { return t.height; }).sort(function (a, b) { return b.height - a.height || b.bandwidth - a.bandwidth; });
    var abr = sp.getConfiguration().abr.enabled;
    var active = sp.getVariantTracks().filter(function (t) { return t.active; })[0];
    if (vars.length > 1) out.quality = { value: abr ? V.t('Auto') + (active && active.height ? ' (' + active.height + 'p)' : '') : this._levelLabel(active), items: [{ label: V.t('Auto'), on: abr, fn: function () { sp.configure({ abr: { enabled: true } }); } }].concat(vars.map(function (t) { return { label: self._levelLabel(t), on: !abr && active && active.id === t.id, fn: function () { sp.configure({ abr: { enabled: false } }); sp.selectVariantTrack(t, true); } }; })) };
    var langs = sp.getAudioLanguagesAndRoles();
    if (langs.length > 1) out.audio = { value: active ? V.langName(active.language) : '', items: langs.map(function (l) { return { label: l.label || V.langName(l.language) || V.t('Audio'), on: active && active.language === l.language, lang: l.language, fn: function () { sp.selectAudioLanguage(l.language, l.role); } }; }) };
    var texts = sp.getTextTracks();
    if (texts.length) {
      var vis = sp.isTextTrackVisible();
      var act = texts.filter(function (t) { return t.active; })[0];
      out.subs = { value: vis && act ? act.label || V.langName(act.language) : V.t('Off'), items: [{ label: V.t('Off'), on: !vis, fn: function () { sp.setTextTrackVisibility(false); } }].concat(texts.map(function (t) { return { label: t.label || V.langName(t.language) || V.t('Subtitles'), on: vis && t.active, lang: t.language, fn: function () { sp.selectTextTrack(t); sp.setTextTrackVisibility(true); } }; })) };
    }
  }
  if (hls && hls.audioTracks && hls.audioTracks.length > 1) out.audio = { value: (hls.audioTracks[hls.audioTrack] || {}).name || '', items: hls.audioTracks.map(function (t, i) { return { label: t.name || V.langName(t.lang) || V.t('Track {x}', { x: (i + 1) }), on: hls.audioTrack === i, lang: t.lang, fn: function () { hls.audioTrack = i; } }; }) };
  var hs = hls && hls.subtitleTracks ? hls.subtitleTracks : [];
  if (hs.length) out.subs = { value: hls.subtitleTrack >= 0 ? hs[hls.subtitleTrack].name || hs[hls.subtitleTrack].lang : V.t('Off'), items: [{ label: V.t('Off'), on: hls.subtitleTrack < 0, fn: function () { hls.subtitleTrack = -1; } }].concat(hs.map(function (t, i) { return { label: t.name || V.langName(t.lang) || V.t('Track {x}', { x: (i + 1) }), on: hls.subtitleTrack === i, lang: t.lang, forced: !!(t.attrs && t.attrs.FORCED === 'YES'), fn: function () { hls.subtitleTrack = i; hls.subtitleDisplay = true; } }; })) };
  var ft = this._fileTracks;
  if (ft && ft.subs.length && !out.subs) {
    var names = ft.subs.map(function (x) { return (V.trackName(x) || V.t('Track {x}', { x: (x.i + 1) })) + (x.forced ? ' ' + V.t('(forced)') : ''); });
    out.subs = { value: this._fileSub >= 0 ? V.t('On') : V.t('Off'), items: [{ label: V.t('Off'), on: !(this._fileSub >= 0), fn: function () { self._subsOff = true; self.fileSub(-1); } }].concat(ft.subs.map(function (s, i) {
      // (Two that read the same — whole ones and ones for the deaf, the file not saying which — are numbered: 3.4.0.)
      var n = names.slice(0, i).filter(function (x) { return x === names[i]; }).length;
      return { label: names[i] + (n ? ' ' + (n + 1) : ''), on: self._fileSub === s.i, lang: s.lang, forced: s.forced, twin: n, fn: function () { self._subsOff = false; self.fileSub(s.i); } }; })) };
  } else if (!out.subs && Array.prototype.some.call(v.textTracks, function (t) { return !t._gone; })) {
    var tt = Array.prototype.filter.call(v.textTracks, function (t) { return !t._gone; }); // (not the last channel's captions: captions.js)
    out.subs = { value: (tt.filter(function (t) { return t.mode === 'showing'; })[0] || {}).label || V.t('Off'), items: [{ label: V.t('Off'), on: tt.every(function (t) { return t.mode !== 'showing'; }), fn: function () { tt.forEach(function (t) { t.mode = 'disabled'; }); } }].concat(tt.map(function (t, i) { return { label: t.label || V.langName(t.language) || V.t('Track {x}', { x: (i + 1) }), on: t.mode === 'showing', lang: t.language, fn: function () { tt.forEach(function (x) { x.mode = x === t ? 'showing' : 'disabled'; }); } }; })) };
  }
  if (!out.audio && !(ft && ft.audio.length > 1) && v.audioTracks && v.audioTracks.length > 1) {
    var at = Array.prototype.slice.call(v.audioTracks);
    out.audio = { value: (at.filter(function (t) { return t.enabled; })[0] || {}).label || '', items: at.map(function (t, i) { return { label: t.label || V.langName(t.language) || V.t('Track {x}', { x: (i + 1) }), on: t.enabled, lang: t.language, fn: function () { self.fileAudio(i); } }; }) };
  }
  if (ft && ft.audio.length > 1 && !out.audio && (S.settings.ffmpeg || this.mb)) {
    out.audio = { value: V.trackName(ft.audio[this.audioTrack || 0]) || V.t('Track') + ' ' + ((this.audioTrack || 0) + 1), items: ft.audio.map(function (a, i, all) {
      // (Its format only where two would read the same: "English · AAC" says nothing to who only wants English.)
      var name = function (b) { return [V.trackName(b) || V.t('Track {x}', { x: (b.i + 1) }), b.channels > 5 ? (b.channels - 1) + '.1' : ''].filter(Boolean).join(' · '); };
      var twin = all.some(function (b) { return b !== a && name(b) === name(a); });
      return { label: name(a) + (twin && a.codec ? ' · ' + a.codec.toUpperCase() : ''), on: (self.audioTrack || 0) === a.i, lang: a.lang, fn: function () { self.fileAudio(a.i); } }; }) };
  }
  if (V.extSubsInto) V.extSubsInto(this, out); // (subtitles found online)
  return out;
};

PP.cycleAudio = function () {
  var a = this._tracks().audio;
  if (!a) return this.osd(V.t('Only one audio track'), 1200);
  var i = a.items.findIndex(function (x) { return x.on; });
  var next = a.items[(i + 1) % a.items.length];
  next.fn();
  this.osd(V.t('Audio: {label}', { label: next.label }), 1500);
};
/** None in it: the ones that can be found online are offered, rather than only saying so. (3.4.0) */
PP._findOnline = function () {
  var it = this.it;
  if (it && (it.t === 'movie' || it.t === 'episode') && (S.settings.subtitles || S.settings.opensubtitles) && V.findSubtitles && !V.$('dialog[open]')) V.findSubtitles(this);
};
PP.toggleSubs = function () {
  var s = this._tracks().subs;
  if (!s && this.canLook && this.canLook()) return this.lookInside();
  if (!s) { this.osd(V.t('No subtitles for this'), 1200); return this._findOnline(); }
  var on = s.items.findIndex(function (x) { return x.on; });
  // (On again: the ones that were on, else the viewer's language. It was always the first in the file: Arabic, for a
  // film with twenty languages in it, and the way back to English was through the menu. 3.0.10)
  var next = s.items[0], k = this.it && this.it.k, last = this._subsLast;
  if (on > 0) this._subsLast = { k: k, label: s.items[on].label };
  else {
    var want = this._subLang(), all = s.items.slice(1).map(function (x, i) { return { x: x, i: i, r: V.subRank(x) }; });
    var mine = all.filter(function (e) { return sameLang(e.x.lang, want); }).sort(function (a, b) { return a.r - b.r || a.i - b.i; });
    next = (last && last.k === k && all.filter(function (e) { return e.x.label === last.label; })[0]) || mine[0] || all[0];
    next = next && next.x;
  }
  if (!next) return this.osd(V.t('No subtitles for this'), 1200);
  next.fn();
  this.osd(V.t('Subtitles: {label}', { label: next.label }), 1500);
  this._menuRefresh();
};

  // ------------------------------------------------------------ menus
PP._menuPages = function (kind) {
  var v = this.video, self = this;
  var pages = {};
  var main = [];
  var tr = this._tracks();
  if (kind === 'cc') {
    if (tr.subs) { main.push({ label: V.t('Subtitles'), value: tr.subs.value, page: 'subs' }); pages.subs = tr.subs.items; } else main.push({ label: V.t('Subtitles'), value: V.t('None'), inert: true, fn: function () {} });
    if (tr.audio) { main.push({ label: V.t('Audio'), value: tr.audio.value, page: 'audio' }); pages.audio = tr.audio.items; }
    main.push({ label: V.t('Subtitle style'), value: '', fn: function () { V.subtitleStyleDialog(); } });
    // Subtitles found online (SubDL, Addic7ed, OpenSubtitles): see integrations.js.
    if ((S.settings.subtitles || S.settings.opensubtitles || S.settings.subGen) && this.it && (this.it.t === 'movie' || this.it.t === 'episode')) main.push({ label: V.t('Find subtitles…'), value: '', fn: function () { V.findSubtitles(self); } });
    if (V.ccMenuExtras) V.ccMenuExtras(this, main, pages); // (subtitle timing: subtiming.js)
    pages.main = main;
    return pages;
  }
  if (tr.quality) { main.push({ label: V.t('Quality'), value: tr.quality.value, page: 'quality' }); pages.quality = tr.quality.items; }
  else if (S.settings.ffmpeg && this.it && (this.vod || this.it.t === 'live')) {
    // (Live channels too: a smaller size picked on a film is what they're played at as well, and there was nothing in
    // the player to see that by, or to go back. For them, what's playing now: a channel that comes as HLS isn't
    // converted for a size picked earlier.)
    var live = !this.vod, at0 = this.attempt || {};
    var cur = live && !(at0.via === 'session' && at0.mode === 'transcode') ? 0 : this._quality();
    main.push({ label: V.t('Quality'), value: cur ? cur + 'p' : V.t('Original'), page: 'squality' });
    pages.squality = [0, 1080, 720, 480, 360].map(function (h) { return { label: h ? V.t('{h}p (converted)', { h: h }) : V.t('Original'), on: cur === h, fn: function () { self._pickSize(h); } }; });
  }
  if (this.vod) {
    main.push({ label: V.t('Speed'), value: v.playbackRate === 1 ? V.t('Normal') : v.playbackRate + '×', page: 'speed' });
    pages.speed = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(function (r) { return { label: r === 1 ? V.t('Normal') : r + '×', on: v.playbackRate === r, fn: function () { self.setRate(r); } }; });
  }
  var fits = { contain: V.t('Fit'), cover: V.t('Fill (crop)'), fill: V.t('Stretch') };
  main.push({ label: V.t('Picture'), value: fits[this.fit], page: 'fit' });
  pages.fit = Object.keys(fits).map(function (k) { return { label: fits[k], on: self.fit === k, fn: function () { self.setFit(k); } }; });
  main.push({ label: V.t('Zoom'), value: Math.round(this.zoom * 100) + '%', page: 'zoom' });
  pages.zoom = [1, 1.1, 1.2, 1.33, 1.5, 2].map(function (z) { return { label: Math.round(z * 100) + '%', on: self.zoom === z, fn: function () { self.setZoom(z); } }; });
  var a = this.adjust;
  main.push({ label: V.t('Brightness & colour'), value: a.b !== 1 || a.c !== 1 || a.s !== 1 ? V.t('Custom') : V.t('Normal'), page: 'adjust' });
  var levels = [0.6, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
  pages.adjust = [
    { label: V.t('Brightness'), value: Math.round(a.b * 100) + '%', page: 'adj-b' },
    { label: V.t('Contrast'), value: Math.round(a.c * 100) + '%', page: 'adj-c' },
    { label: V.t('Colour'), value: Math.round(a.s * 100) + '%', page: 'adj-s' },
    { label: V.t('Reset'), fn: function () { self.adjust = { b: 1, c: 1, s: 1 }; V.ls.set('adjust', self.adjust); self._applyFit(); } },
  ];
  ['b', 'c', 's'].forEach(function (k) { pages['adj-' + k] = levels.map(function (x) { return { label: Math.round(x * 100) + '%', on: a[k] === x, fn: function () { self.setAdjust(k, x); }, back: 'adjust' }; }); });
  if (V.canBoost()) main.push({ label: V.t('Volume boost'), value: this.boost === 1 ? V.t('Off') : Math.round(this.boost * 100) + '%', page: 'boost' });
  pages.boost = [1, 1.5, 2, 3].map(function (x) { return { label: x === 1 ? V.t('Off') : Math.round(x * 100) + '%', on: self.boost === x, fn: function () { self.setBoost(x); } }; });
  var left = V.sleepLeft();
  // ("End of this video" isn't a time: V._sleepAt -1.)
  var atEnd = V._sleepAt === -1, prog = !this.vod && this.it && /^(live|radio)$/.test(this.it.t) ? V.epg.nowNext(this.it).now : null;
  if (prog && prog.ph) prog = null;
  main.push({ label: V.t('Sleep timer'), value: atEnd ? V.t('End of video') : left ? V.t('{n} min left', { n: Math.ceil(left / 60000) }) : V.t('Off'), page: 'sleep' });
  pages.sleep = [0, 15, 30, 45, 60, 90, 120].map(function (m) { return { label: m ? V.t('{m} minutes', { m: m }) : V.t('Off'), on: m === 0 ? !left : false, fn: function () { V.setSleep(m); } }; }).concat(this.vod || atEnd ? [{ label: V.t('End of this video'), on: atEnd, fn: function () { V.setSleep(-1); } }] : [])
    // (A channel: when what's on is over, by the guide. 3.2.0)
    .concat(prog && prog.e - Date.now() > 60000 && prog.e - Date.now() < 6 * 3600000 ? [{ label: V.t('When “{t}” ends', { t: prog.t }) + ' (' + V.fmtClock(prog.e) + ')', fn: function () { V.setSleep((prog.e - Date.now()) / 60000); } }] : []);
  if (this.it && this.it.a && this.it.a.length) {
    // Each copy as the source list says it (sources.js: its picture size, a rough copy, its provider), best first;
    // until that's in, by number. (It said "Backup 2 · " and the provider's address.)
    var look = this._srcLook && this._srcLook.k === this.it.k ? this._srcLook.r : null;
    var lab = function (alt) { var r = look && look.sources.filter(function (x) { return x.alt === alt; })[0]; return r && self.it.t === 'live' && !r.size ? (alt < 0 ? V.t('Main copy') : V.t('Copy {x}', { x: (alt + 2) })) + (r.name ? ' · ' + r.name : '') : r ? V.sourceShort(r) || (alt < 0 ? V.t('Main copy') : V.t('Copy {x}', { x: (alt + 2) })) : (alt < 0 ? V.t('Main copy') : V.t('Copy {x}', { x: (alt + 2) })); };
    var alts = look ? look.sources.map(function (x) { return x.alt; }) : [-1].concat(this.it.a.map(function (x, i) { return i; }));
    main.push({ label: V.t('Source'), value: lab(this.alt), page: 'alts' });
    pages.alts = alts.map(function (alt) {
      var r = look && look.sources.filter(function (x) { return x.alt === alt; })[0];
      return { label: lab(alt) + (r && V.sourceLine(r, look.d) ? ' — ' + V.sourceLine(r, look.d) : ''), on: self.alt === alt, fn: function () { self.load(self.it, { alt: alt, startAt: self.vod ? self._seekFrom() : 0 }); } };
    });
    if (!look && V.sourcesOf && !this._srcAsking) {
      var k0 = this.it.k, it0 = this.it;
      this._srcAsking = true;
      V.sourcesOf(it0, false).then(function (r) { self._srcAsking = false; if (self.it && self.it.k === k0) self._srcLook = { k: k0, r: r }; }, function () { self._srcAsking = false; });
    }
  }
  var chs = this._chapters && this.it && this._chapters.k === this.it.k && this.vod ? this._chapters.list : null;
  if (chs) {
    var chNow = this._chapterNow();
    main.push({ label: V.t('Chapters'), value: chNow >= 0 ? chs[chNow].title : V.t('{count} chapters', { count: chs.length }), page: 'chapters' });
    pages.chapters = chs.map(function (c, i) { return { label: c.title, value: V.fmtDur(c.start), on: i === chNow, fn: function () { self.seek(c.start); } }; });
  }
  if (this.it && this.vod && (this.it.t === 'episode' || this.it.t === 'movie')) main.push({ label: V.t('Mark intro / credits'), value: '', fn: function () { V.markersDialog(self); } });
  main.push({ label: V.t('Screenshot'), value: '', fn: function () { self.screenshot(); } });
  main.push({ label: V.t('Stream info'), value: this.statsOn ? V.t('On') : V.t('Off'), fn: function () { self.toggleStats(); } });
  if (this.it) main.push({ label: V.t('Reload'), value: '', fn: function () { self.load(self.it, { startAt: self.vod ? self._seekFrom() : 0, alt: self.alt }); } });
  // (Audio sync, sound only, open in another app: avsync.js, audioonly.js, extplayer.js.)
  if (V.playerMenuExtras) V.playerMenuExtras(this, main, pages);
  if (V.kidMenu) main = V.kidMenu(main);
  pages.main = main;
  return pages;
};

/** A converted size picked (0: the stream as it is), from where it is — kept for what's played next. */
PP._pickSize = function (h) {
  V.setPref('quality', h ? String(h) : 'auto');
  this.load(this.it, { startAt: this.vod ? this._seekFrom() : undefined, quiet: true, alt: this.alt, force: h ? 'transcode' : undefined, say: V.t('Changing the quality…') });
};
// (Both tables are written by the entries' English names; an entry's label is in the app's language.)
var menuKeys = function (m) { var o = {}; for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) o[V.t(k)] = m[k]; return o; };
var MENU_GROUP = { Quality: 0, Speed: 0, Source: 0, Chapters: 0, 'Sleep timer': 0, 'Sound only': 0, 'Start over': 0, Reload: 0, 'Autoplay next episode': 0, Picture: 1, Zoom: 1, 'Brightness & colour': 1, 'Mark intro / credits': 1, Screenshot: 1, 'Volume boost': 2, 'Clear dialogue': 2, 'Night mode': 2, 'Audio sync': 2, 'Commercials on this channel': 2 };
// A small picture for each setting, so it's quick to see what's what.
var MENU_ICON = {
  Quality: 'hd', Speed: 'gauge', Source: 'server', Chapters: 'stack', 'Sleep timer': 'timer', 'Sound only': 'headphones', Reload: 'refresh', 'Autoplay next episode': 'skipnext',
  Picture: 'aspect', Zoom: 'zoom', 'Brightness & colour': 'sun', Brightness: 'sun', Contrast: 'contrast', Colour: 'palette', Reset: 'restart',
  'Volume boost': 'vol', 'Clear dialogue': 'mic', 'Night mode': 'moon', 'Audio sync': 'sync',
  'Mark intro / credits': 'pin', Screenshot: 'camera', 'Stream info': 'info', 'Your queue': 'playlist', 'Report a problem': 'help', 'Open in another app': 'openapp',
  'Control from your phone': 'remote', 'Add to multiview': 'multi',
  Subtitles: 'cc', Audio: 'globe', 'Subtitle style': 'edit', 'Find subtitles…': 'search', 'Subtitle timing': 'sync',
};
MENU_GROUP = menuKeys(MENU_GROUP); MENU_ICON = menuKeys(MENU_ICON);
var menuIcon = function (it) { return it.icon || MENU_ICON[it.label] || (/record/i.test(it.label) ? 'rec' : /open/i.test(it.label) ? 'openapp' : 'sliders'); };
/* The settings: a big panel over the picture (above the buttons), its settings in four columns — Playback, Picture,
   Sound, More — each with a picture, its name and what it's set to, so it all fits without scrolling. A setting's
   choices open in the same panel. The gear (or the close button, Back, or a click outside) closes it again. On
   phones it's a sheet from the bottom (p12.css, p16.css). */
PP._openMenu = function (page, kind) {
  var m = V.$('.vp-menu', this.host);
  kind = kind || this._menuKind || 'gear';
  this._menuKind = kind;
  if (!this._menuOff) { var self0 = this; this._menuOff = V.overBack(function () { self0._menuOff = null; self0._menuBack(); }); } // (a phone's Back: out of a setting's choices first)
  var pages = this._menuPages(kind);
  var items = pages[page] || pages.main;
  // Subtitles and audio: every choice on the one page (it was a list of two settings, each with a page of its own).
  var cc = kind === 'cc' && items === pages.main ? this._ccPage(pages) : null;
  if (cc) items = cc.items;
  // The same page drawn again (a step in a setting, new tracks): keep the highlighted line where it was.
  var keep = (page || 'main') === this._menuPage && !m.hidden && document.activeElement && m.contains(document.activeElement) ? document.activeElement.getAttribute('data-i') : null;
  var scrollWas = keep !== null && V.$('.mb', m) ? V.$('.mb', m).scrollTop : 0;
  // (Back from a setting's choices, or one chosen: on that setting, not on the first of them all. 3.2.0)
  var came = !m.hidden && this._menuPage !== (page || 'main') ? this._menuPage : '', cameI = -1;
  this._menuPage = page || 'main';
  m.hidden = false;
  var parent = this._menuPage.indexOf('adj-') === 0 ? 'adjust' : 'main';
  var radio = this._menuPage !== 'main' && this._menuPage !== 'adjust';
  var from = (pages[parent] || pages.main || []).filter(function (x) { return x.page === page; })[0];
  var title = this._menuPage === 'main' ? (kind === 'cc' ? V.t('Subtitles & audio') : V.t('Settings')) : from ? from.label : V.t('Settings');
  var back = this._menuPage !== 'main' ? '<button class="mi back" data-back="' + parent + '" role="menuitem" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</button>' : '';
  var head = '<div class="mh">' + back + '<span class="mh-t">' + (from && radio ? '<span class="mh-ic">' + V.icon(menuIcon(from)) + '</span>' : '') + V.esc(title) + '</span>' +
    '<button class="mh-x" data-close role="menuitem" aria-label="' + V.t('Close') + '" title="' + V.t('Close') + '">' + V.icon('x') + '</button></div>';
  // A line that does nothing when pressed (Audio sync's "Sound in sync", say) just says how things are.
  var inert = function (it) { return (it.inert ? ' data-inert' : '') + (it.wide ? ' data-wide' : ''); }; // (wide: a line of its own among pairs)
  // (A track's language in the app's own: "English" and "French" stood in a French menu. 3.4.0)
  var named = function (it) { var n = V.lang !== 'en' && it.lang ? V.langName(it.lang) : ''; return n && it.label.indexOf(n) === 0 ? V.langShown(it.lang) + it.label.slice(n.length) : it.label; };
  var row = function (it, i, opt) {
    if (radio || opt === true) return '<button class="mi opt' + (it.on ? ' on' : '') + '" data-i="' + i + '"' + inert(it) + ' role="menuitemradio" aria-checked="' + !!it.on + '"><span class="dot">' + (it.on ? V.icon('check') : '') + '</span><span class="ml">' + V.esc(named(it)) + '</span>' + (it.value ? '<span class="mv">' + V.esc(it.value) + '</span>' : '') + '</button>';
    var val = it.value !== undefined && it.value !== '' ? '<span class="mv">' + V.esc(it.value) + '</span>' : '';
    return '<button class="mi tile" data-i="' + i + '"' + inert(it) + ' role="menuitem"><span class="mic">' + V.icon(menuIcon(it)) + '</span><span class="mtx"><span class="ml">' + V.esc(it.label) + '</span>' + val + '</span>' + (it.page ? V.icon('next', 'mnx') : '') + '</button>';
  };
  var body, wide = false;
  if (cc) {
    var at = 0;
    body = '<div class="mb cols" style="--cols:' + cc.groups.length + '">' + cc.groups.map(function (g) {
      var from0 = at; at += g.list.length;
      return '<div class="mcol' + (g.pick ? ' pick' : '') + '" role="group" aria-label="' + g.name + '"><div class="mg" role="presentation">' + g.name + '</div>' + g.list.map(function (it, i) { return row(it, from0 + i, !!g.pick); }).join('') + '</div>';
    }).join('') + '</div>';
  } else if (this._menuPage === 'main' && kind !== 'cc' && items.length > 7) {
    // In sections (Playback, Picture, Sound, More), side by side.
    var groups = [[V.t('Playback'), []], [V.t('Picture'), []], [V.t('Sound'), []], [V.t('More'), []]];
    items.forEach(function (it, i) {
      var g = MENU_GROUP[it.label] !== undefined ? MENU_GROUP[it.label] : it.icon === 'rec' || /record/i.test(it.label) ? 0 : 3;
      groups[g][1].push(row(it, i));
    });
    groups = groups.filter(function (g) { return g[1].length; });
    wide = true;
    body = '<div class="mb cols" style="--cols:' + groups.length + '">' + groups.map(function (g) { return '<div class="mcol" role="group" aria-label="' + g[0] + '"><div class="mg" role="presentation">' + g[0] + '</div>' + g[1].join('') + '</div>'; }).join('') + '</div>';
  } else body = '<div class="mb' + (radio ? ' opts' + (items.length > 6 ? ' many' : '') : ' list') + '">' + items.map(row).join('') + '</div>';
  m.className = 'vp-menu big' + (wide ? ' wide' : '') + (cc ? ' ccp n' + cc.groups.length : '') + (radio ? ' radio' : '') + (/^(subdelay|avsync)$/.test(this._menuPage) ? ' pairs' : ''); // (earlier beside later)
  // (The button that opened it shows it's open.)
  var host = this.host;
  ['gear', 'cc'].forEach(function (x) { var bt = V.$('[data-a=' + x + ']', host); if (bt) bt.setAttribute('aria-expanded', String(x === (kind === 'cc' ? 'cc' : 'gear'))); });
  m.setAttribute('aria-label', title);
  m.innerHTML = head + body;
  var self = this;
  m.onclick = function (e) {
    e.stopPropagation();
    if (e.target.closest('[data-close]')) return self._closeMenu();
    var bk = e.target.closest('[data-back]');
    if (bk) return self._openMenu(bk.dataset.back);
    var b = e.target.closest('[data-i]');
    if (!b) return;
    var it = items[+b.dataset.i];
    if (it.page) return self._openMenu(it.page);
    it.fn();
    if (self._menuPage === 'main') self._closeMenu(); else self._openMenu(it.back || parent);
  };
  // (The highlight starts on the first line that does something, so a remote's first press isn't wasted.)
  if (came) items.forEach(function (x, i) { if (x.page === came) cameI = i; });
  var first = (keep !== null && V.$('.mi[data-i="' + keep + '"]', m)) || (cameI >= 0 && V.$('.mi[data-i="' + cameI + '"]', m)) || V.$('.mi[aria-checked=true]', m) || V.$('.mb .mi:not([data-inert])', m) || V.$('.mb .mi', m);
  // (Not on touch screens: there the highlight just looks like a stuck tap. Remotes and keyboards still get it.)
  var touch = !V.tvMode && window.matchMedia && matchMedia('(hover: none)').matches;
  if (first && (!touch || keep !== null)) first.focus({ preventScroll: true });
  if (cc && keep === null) V.$$('.mi[aria-checked=true]', m).forEach(function (x) { var c = x.parentNode; if (c.scrollHeight > c.clientHeight) c.scrollTop = x.offsetTop - c.clientHeight / 2; }); // (a long list: at the one that's on)
  var mb = V.$('.mb', m);
  if (mb) mb.scrollTop = scrollWas;
  m.scrollTop = 0;
};
/** The "Subtitles & audio" page: { groups: [{ name, list, pick }], items: all of them in that order }. The viewer's own
    languages come first (a film with thirty subtitles had them by the file's order), then the rest as they are. */
PP._ccPage = function (pages) {
  var mine = [V.pref('subLang') || ''].concat((S.profile && S.profile.langs) || (S.settings && S.settings.defaultLangs) || []).filter(Boolean);
  var groups = [], subs = pages.subs;
  if (subs) {
    var rank = function (x, i) { if (!i) return -1; for (var j = 0; j < mine.length; j++) if (x.lang && sameLang(x.lang, mine[j])) return j; return x.on ? 0 : mine.length; };
    subs = subs.map(function (x, i) { return { x: x, i: i, r: rank(x, i) }; }).sort(function (a, b) { return a.r - b.r || a.i - b.i; }).map(function (y) { return y.x; });
  }
  groups.push({ name: V.t('Subtitles'), pick: !!subs, list: subs || [{ label: V.t('None'), inert: true, fn: function () {} }] });
  if (pages.audio) groups.push({ name: V.t('Audio'), pick: true, list: pages.audio });
  var rest = pages.main.filter(function (x) { return x.page !== 'subs' && x.page !== 'audio' && !x.inert; });
  if (rest.length) groups.push({ name: V.t('More'), list: rest });
  return { groups: groups, items: groups.reduce(function (a, g) { return a.concat(g.list); }, []) };
};
/** Back (Esc, a remote's Back): from a setting's choices to the settings; from the settings, closed. */
PP._menuBack = function () {
  var pg = this._menuPage || 'main';
  if (pg === 'main') return this._closeMenu();
  this._openMenu(pg.indexOf('adj-') === 0 ? 'adjust' : 'main');
};
PP._menuRefresh = function () { var m = V.$('.vp-menu', this.host); if (m && !m.hidden) this._openMenu(this._menuPage); this._ccButton(); };
PP._closeMenu = function () { var m = V.$('.vp-menu', this.host); var host = this.host; ['gear', 'cc'].forEach(function (x) { var bt = V.$('[data-a=' + x + ']', host); if (bt) bt.setAttribute('aria-expanded', 'false'); }); if (this._menuOff) { var off = this._menuOff; this._menuOff = null; off(); } if (m && !m.hidden) { m.hidden = true; var b = V.$('[data-a=' + (this._menuKind === 'cc' ? 'cc' : 'gear') + ']', this.host); if (b && this.el.contains(document.activeElement)) { b.focus(); if (this._ptr) this._keysBack(); } } };
/** A dialog opened from the menu has closed: to the menu's button, on a full-screen player. */
PP.toMenuButton = function () { var b = V.$('[data-a=' + (this._menuKind === 'cc' ? 'cc' : 'gear') + ']', this.host); if (!b || b.hidden || this.el.closest('.mini')) return; this._wake(true); b.focus(); };
PP._ccButton = function () { var t = this._tracks(); var b = V.$('[data-a=cc]', this.host); if (b) b.classList.toggle('dim', !t.subs && !t.audio); };

  // ------------------------------------------------------------ stats
PP.toggleStats = function (force) {
  this.statsOn = force === undefined ? !this.statsOn : force;
  V.$('.vp-stats', this.host).hidden = !this.statsOn;
  clearInterval(this._statsT);
  var me = this;
  if (this.statsOn) { this._statsTick(); this._statsT = setInterval(function () { me._statsTick(); }, 1000); }
};
PP._statsTick = function () {
  var v = this.video, rows = [], a = this.attempt;
  rows.push([V.t('Playback'), a ? (a.helper ? MODE_LABEL.helper : a.native ? MODE_LABEL['native:hls'] : MODE_LABEL[a.via + ':' + (a.kind === '?' ? 'native' : a.kind || a.mode)] || a.via) : '–']);
  rows.push([V.t('Resolution'), v.videoWidth ? v.videoWidth + '×' + v.videoHeight : (this.it && this.it.t === 'radio' ? V.t('Audio only') : '–')]);
  if (this.hls) {
    var l = this.levels[this.hls.currentLevel] || this.levels[this.hls.loadLevel] || {};
    rows.push([V.t('Codecs'), [l.videoCodec, l.audioCodec].filter(Boolean).join(', ') || '–']);
    rows.push([V.t('Bitrate'), V.fmtBits(l.bitrate)]);
    rows.push([V.t('Bandwidth'), V.fmtBits(this.hls.bandwidthEstimate)]);
  }
  if (this.mts) { var mi = this.mts.mediaInfo || {}, st = this.mts.statisticsInfo || {}; rows.push([V.t('Codecs'), [mi.videoCodec, mi.audioCodec].filter(Boolean).join(', ') || '–']); rows.push([V.t('Download'), st.speed ? V.fmtBits(st.speed * 8 * 1024) : '–']); }
  if (this.shaka) { var s2 = this.shaka.getStats(); var act = this.shaka.getVariantTracks().filter(function (t) { return t.active; })[0] || {}; rows.push([V.t('Codecs'), [act.videoCodec, act.audioCodec].filter(Boolean).join(', ') || '–']); rows.push([V.t('Bitrate'), V.fmtBits(s2.streamBandwidth)]); rows.push([V.t('Bandwidth'), V.fmtBits(s2.estimatedBandwidth)]); }
  if (this.sessionInfo) rows.push([V.t('Source'), [this.sessionInfo.vcodec, this.sessionInfo.height ? this.sessionInfo.height + 'p' : '', this.sessionInfo.mode === 'remux' ? (this.sessionInfo.seg === 'fmp4' ? V.t('passed on in MP4 pieces') : V.t('passed on')) : this.sessionInfo.mode === 'transcode' ? (this.sessionInfo.tone ? V.t('converted, HDR brought down') : V.t('converted')) : '', this.sessionInfo.noSound ? V.t('no sound ({noSound})', { noSound: this.sessionInfo.noSound }) : ''].filter(Boolean).join(' · ') || '–']);
  var b = v.buffered, ahead = 0;
  for (var i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime + 0.5 && b.end(i) > v.currentTime) ahead = b.end(i) - v.currentTime;
  rows.push([V.t('Buffer'), ahead.toFixed(1) + ' s']);
  if (v.getVideoPlaybackQuality) { var q = v.getVideoPlaybackQuality(); rows.push([V.t('Dropped frames'), V.t('{droppedVideoFrames} of {totalVideoFrames}', { droppedVideoFrames: q.droppedVideoFrames, totalVideoFrames: q.totalVideoFrames })]); }
  if (this.alt >= 0) rows.push([V.t('Stream'), V.t('Copy {x}', { x: (this.alt + 2) })]); // (as while starting, and in Source: the same one was "copy 2" there and "backup 1" here)
  try { rows.push([V.t('Server'), new URL(this.url).host]); } catch (e) {}
  V.$('.vp-stats', this.host).innerHTML = '<button class="pbtn sm" data-a="stats-x" aria-label="' + V.t('Hide stream info') + '">' + V.icon('x') + '</button><dl>' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + V.esc(r[1]) + '</dd>'; }).join('') + '</dl>';
};

  // ------------------------------------------------------------ UI updates
PP._titles = function () {
  var it = this.it;
  var t = V.$('.vp-title', this.host), s = V.$('.vp-sub', this.host);
  if (!it) { t.textContent = ''; s.textContent = ''; return; }
  var pp0 = V.$('.vp-pprog', this.host); if (pp0 && it.t !== 'live' && it.t !== 'radio') pp0.hidden = true;
  if (it.t === 'episode') { var show = V.showOf(it); t.textContent = show ? show.n : it.n; s.textContent = V.epLabel(it) + (it.et ? ' · ' + it.et : ''); }
  else if (it.t === 'catchup') { t.textContent = it.channelName; s.textContent = it.n + ' · ' + V.fmtDay(it.prog.s) + ' ' + V.fmtClock(it.prog.s); }
  else if (it.t === 'live' || it.t === 'radio') {
    // (2.9: what's on, its times, how far through it is, and what's next — kept current by _tick.)
    t.textContent = (it.no ? it.no + '  ' : '') + it.n;
    var nn = V.epg.nowNext(it), now = nn.now && !nn.now.ph ? nn.now : null, nx = nn.next && !nn.next.ph ? nn.next : null;
    s.innerHTML = now ? V.esc(now.t) + ' <span class="vp-ptime num">' + V.fmtClock(now.s) + '–' + V.fmtClock(now.e) + '</span>' + (nx ? '<span class="vp-pnext"> ' + V.t('· Next {s} {t}', { s: V.fmtClock(nx.s), t: V.esc(nx.t) }) + '</span>' : '') : '';
    var pb = V.$('.vp-pprog', this.host);
    if (!pb) { pb = document.createElement('div'); pb.className = 'vp-pprog'; pb.innerHTML = '<i></i>'; s.parentNode.appendChild(pb); }
    pb.hidden = !now;
    if (now) V.$('i', pb).style.width = V.clamp((Date.now() - now.s) / (now.e - now.s), 0, 1) * 100 + '%';
    this._ptAt = Date.now();
    if (this.started && this._metaSaid) this._mediaMeta();
    if (V.drawLiveCard) V.drawLiveCard();
  }
  else { t.textContent = it.n; s.textContent = [it.y, it.d ? V.fmtLen(it.d).trim() : ''].filter(Boolean).join(' · '); }
  V.$('.vp-ttl', this.host).textContent = '';
  document.title = it.n + ' · ' + ((S.settings && S.settings.brand && S.settings.brand.name) || '');
};

PP._volUi = function () {
  var v = this.video;
  var vol = V.$('.vol', this.host);
  if (vol) { vol.value = v.muted ? 0 : v.volume; vol.style.setProperty('--p', (v.muted ? 0 : v.volume) * 100 + '%'); }
  var mb = V.$('[data-a=mute]', this.host), off = v.muted || v.volume === 0;
  mb.innerHTML = V.icon(off ? 'mute' : 'vol');
  mb.setAttribute('aria-label', off ? V.t('Unmute') : V.t('Mute'));
  // (Not the sleep timer's fade: closed or reloaded part-way through it, the next video started nearly silent.)
  if (!V._sleepVol) V.ls.set('volume', v.volume);
  if (!this._autoMuted && !this._adMuted) V.ls.set('muted', v.muted); // (_adMuted: a commercial, adbreak.js)
};

PP._drawMarks = function () {
  var box = V.$('.marks', this.host);
  var m = this.markers, tot = this.duration;
  if (!box) return;
  box.innerHTML = '';
  if (!tot) return;
  if (m) ['intro', 'credits'].forEach(function (k) { var x = m[k]; if (x) box.insertAdjacentHTML('beforeend', '<i class="mk ' + k + '" style="left:' + (x.start / tot * 100) + '%;width:' + ((x.end - x.start) / tot * 100) + '%"></i>'); });
  // (A notch where each chapter starts, after the first.)
  var ch = this._chapters && this.it && this._chapters.k === this.it.k ? this._chapters.list : null;
  if (ch) ch.forEach(function (c, i) { if (i && c.start > 0 && c.start < tot) box.insertAdjacentHTML('beforeend', '<i class="mk ch" style="left:' + (c.start / tot * 100) + '%"></i>'); });
};
/**
 * 3.0.0: a video file's chapters (as the server read them with its tracks: lib/media.js probe), for the Chapters menu
 * and the seek bar. Only when there are two or more that make sense: a file's single "Chapter 1" isn't a list.
 */
PP._setChapters = function (it, list) {
  if (!it || !Array.isArray(list)) return;
  var out = [];
  list.forEach(function (c) { var st = +c.start || 0; if (st >= 0 && isFinite(st) && (!out.length || st - out[out.length - 1].start >= 1)) out.push({ start: st, title: String(c.title || '').replace(/^\s+|\s+$/g, '').slice(0, 80) }); });
  if (out.length < 2) return;
  out.forEach(function (c, i) { if (!c.title || /^(chapter|chapitre|kapitel|cap[ií]tulo)?\s*0*\d+$/i.test(c.title)) c.title = V.t('Chapter {x}', { x: (i + 1) }); });
  this._chapters = { k: it.k, list: out };
  this._drawMarks();
  this._menuRefresh();
};
/** The chapter playing now (index), or -1. */
PP._chapterNow = function () {
  var ch = this._chapters && this.it && this._chapters.k === this.it.k ? this._chapters.list : null;
  if (!ch) return -1;
  var pos = this.position + 0.5, at = -1;
  for (var i = 0; i < ch.length; i++) if (ch[i].start <= pos) at = i;
  return at;
};

/** To the next chapter (1), or back to where this one begins — from its first seconds, the one before (-1). null when there's none. */
PP.chapterBy = function (dir) {
  var ch = this._chapters && this.it && this._chapters.k === this.it.k && this.started ? this._chapters.list : null;
  if (!ch) return null;
  var i = this._chapterNow(), to = dir > 0 ? ch[i + 1] : i < 0 ? null : this.position - ch[i].start > 5 || !i ? ch[i] : ch[i - 1];
  if (to) { this.seek(to.start); this.osd(to.title, 1500); }
  return to || null;
};
// (Called on every "timeupdate" — four times a second — and once a second besides. On a slow TV each write to the
// page, even of the same text, costs a style and layout pass: only what changed is written, and the elements are
// looked up once. They're never replaced — playerlayout.js only moves them.)
var tkText = function (el, s) { if (el._tx !== s) { el._tx = s; el.textContent = s; } };
var tkCss = function (el, k, val) { var c = el._css || (el._css = {}); if (c[k] !== val) { c[k] = val; el.style[k] = val; } };
var tkAttr = function (el, k, val) { var c = el._at || (el._at = {}); val = String(val); if (c[k] !== val) { c[k] = val; el.setAttribute(k, val); } };
PP._tickEls = function () {
  if (this._tEls) return this._tEls;
  var h = this.host, seek = V.$('.vp-seek', h);
  return (this._tEls = { t1: V.$('.vp-t1', h), t2: V.$('.vp-t2', h), seek: seek, fill: V.$('.fill', seek), knob: V.$('.knob', seek), buf: V.$('.buf', seek), lb: V.$('[data-a=golive]', h) });
};
PP._tick = function () {
  var v = this.video;
  var E = this._tickEls(), t1 = E.t1, t2 = E.t2, seek = E.seek;
  if (!this.started) { tkText(t1, ''); tkText(t2, ''); return; }
  // (Live: the programme line and its bar moved on every quarter minute.)
  if (this.it && (this.it.t === 'live' || this.it.t === 'radio') && Date.now() - (this._ptAt || 0) > 15000) this._titles();
  if (this.vod) {
    var pos = this.position, tot = this.duration;
    tkText(t1, V.fmtDur(pos));
    // Time left, or (a tap on it switches, and it's remembered) the time it ends — at the speed it's playing.
    var left = Math.max(0, tot - pos);
    var ends = tot && (V.tvMode || V.pref('timeEnds')) ? V.t('Ends {clock}', { clock: V.fmtClock(Date.now() + left / (v.playbackRate || 1) * 1000) }) : '';
    tkText(t2, !tot ? '' : V.tvMode ? '−' + V.fmtDur(left) + ' · ' + ends : ends || '−' + V.fmtDur(left));
    if (t2.disabled !== !!V.tvMode) t2.disabled = !!V.tvMode; // (a TV has both, and Up goes to the bar, not to this)
    if (seek.hidden !== !tot) seek.hidden = !tot;
    if (tot) {
      var f = V.clamp(pos / tot, 0, 1);
      if (!seek.classList.contains('drag')) { // (being dragged: it shows where it will go, not where it is)
        tkCss(E.fill, 'width', f * 100 + '%');
        tkCss(E.knob, 'left', f * 100 + '%');
      }
      tkAttr(seek, 'aria-valuenow', Math.round(pos));
      tkAttr(seek, 'aria-valuemax', Math.round(tot));
      tkAttr(seek, 'aria-valuetext', V.t('{pos} of {total}', { pos: V.fmtDur(pos), total: V.fmtDur(tot) }));
      var b = v.buffered;
      if (b.length) tkCss(E.buf, 'width', Math.min(100, ((this.base + b.end(b.length - 1)) / tot) * 100) + '%');
      if (((this.markers && (this.markers.intro || this.markers.credits)) || (this._chapters && this.it && this._chapters.k === this.it.k)) && !V.$('.mk', seek)) this._drawMarks(); // (not for a title with no intro/credits marked: the server answers { intro: null, credits: null } — truthy — and the empty bar was rebuilt on every tick)
    }
    if (this.onTick) this.onTick(pos, tot);
    return;
  }
  var behind = this.behindLive;
  var lb = E.lb;
  if (lb.classList.contains('behind') !== behind > 12) lb.classList.toggle('behind', behind > 12);
  tkText(lb, behind > 12 ? V.t('Go live') : V.t('Live'));
  if (V.tvMode && lb.disabled !== behind <= 12) lb.disabled = behind <= 12; // (at live already: nothing for a remote to stop at)
  tkText(t1, behind > 12 ? '−' + V.fmtDur(behind) : '');
  tkText(t2, '');
  var w = this.liveWindow;
  if (seek.hidden !== !w) seek.hidden = !w;
  if (w) {
    var f2 = (v.currentTime - w.start) / (w.end - w.start);
    if (!seek.classList.contains('drag')) { // (being dragged: it shows where it will go)
      tkCss(E.fill, 'width', V.clamp(f2, 0, 1) * 100 + '%');
      tkCss(E.knob, 'left', V.clamp(f2, 0, 1) * 100 + '%');
    }
    tkCss(E.buf, 'width', '100%');
  }
  if (this.onTick) this.onTick(0, 0);
};

PP._replaceVideo = function () {
  var old = this.video;
  var nv = document.createElement('video');
  nv.playsInline = true; nv.preload = 'auto'; nv.volume = old.volume; nv.muted = old.muted;
  nv.setAttribute('x-webkit-airplay', 'allow');
  old.replaceWith(nv);
  this.video = nv;
  this._audioSrc = null; this._gain = null; this.boost = 1;
  this._applyFit();
  this._bindVideo(nv);
  this._watchCueSize();
};

/**
 * What's playing, for the lock screen, a notification or a keyboard's display. (3.4.0: on a channel the programme that's on,
 * with the channel under it, kept up with as it changes — it was the channel's name all evening —; and an episode without
 * a picture of its own has its series'.)
 */
PP._mediaMeta = function () {
  var it = this.it, ms = navigator.mediaSession;
  if (!ms || !it || !window.MediaMetadata) return;
  var show = it.t === 'episode' ? V.showOf(it) || {} : {}, now = it.t === 'live' || it.t === 'radio' ? V.epg.nowNext(it).now : null;
  if (now && now.ph) now = null;
  var t = it.t === 'episode' ? it.et || it.n : now ? now.t : it.n, pic = it.i || show.i || '';
  var by = it.t === 'episode' ? (show.n || '') + ' ' + V.epLabel(it) : it.t === 'catchup' ? it.channelName || '' : now ? it.n : (S.settings.brand || {}).name || '';
  if (ms.metadata && this._metaSaid === t + '|' + by + '|' + pic) return;
  this._metaSaid = t + '|' + by + '|' + pic;
  try { ms.metadata = new MediaMetadata({ title: t, artist: by, artwork: pic ? [{ src: pic, sizes: '512x512' }] : [] }); } catch (e) {}
};
PP._mediaSession = function () {
  if (!('mediaSession' in navigator) || !this.it) return;
  var self = this;
  this._mediaMeta();
  try {
    // (As the button does: a watch party hears of it, and a title that wouldn't play is tried again. 3.0.10)
    navigator.mediaSession.setActionHandler('play', function () { self.hold(false); });
    navigator.mediaSession.setActionHandler('pause', function () { self.hold(true); });
    navigator.mediaSession.setActionHandler('seekbackward', function (d) { self.skip(-((d && d.seekOffset) || V.skipLen('back'))); });
    navigator.mediaSession.setActionHandler('seekforward', function (d) { self.skip((d && d.seekOffset) || V.skipLen('fwd')); });
    // (Only where there is a next one: a phone shows these in place of its "10 seconds" buttons, and for a film they did nothing. 3.4.0)
    var on = !!self.onNext && (!self.hasNext || self.hasNext());
    navigator.mediaSession.setActionHandler('nexttrack', on ? function () { self.onNext(); } : null);
    navigator.mediaSession.setActionHandler('previoustrack', on && self.onPrev ? function () { self.onPrev(); } : null);
  } catch (e) {}
  if (!this.vod && V.channelSession) V.channelSession(this); // (a channel or a station: what's on, and the one before or after it. watch.js)
  // Scrubbing on the lock screen, a notification or a keyboard's display: films, episodes and the archive. (On its own:
  // a browser that doesn't know it throws, and the rest above stays.) fastSeek: still being dragged — the jump is made
  // where it stops, or a film being converted started again for every step of the way. (3.0.10)
  try {
    navigator.mediaSession.setActionHandler('seekto', this.vod ? function (d) {
      clearTimeout(self._msT);
      if (!d || typeof d.seekTime !== 'number') return;
      var tok = self.token, go = function () { if (tok === self.token) self.seek(d.seekTime); };
      if (d.fastSeek) self._msT = setTimeout(go, 400); else go();
    } : null);
  } catch (e) {}
  this._mediaPos();
};
/** Where it is, for the lock screen's bar: without it there is none, or — for a conversion — one that says how far the
    piece made so far goes. The device counts on from there by itself, so it's said when that changes. */
PP._mediaPos = function () {
  var ms = navigator.mediaSession;
  if (!ms || !ms.setPositionState) return;
  try {
    var d = this.it && this.vod && this.started ? this.duration : 0;
    if (!(d > 0 && isFinite(d))) return ms.setPositionState();
    ms.setPositionState({ duration: d, position: V.clamp(this.position, 0, d), playbackRate: this.video.playbackRate || 1 });
  } catch (e) {}
};
  /** Keeps the screen on while playing (where the browser allows it). */
PP._wakeLock = function (on) {
  var self = this;
  // (Nothing to look at: a phone with the radio on, or only the sound of a channel, may darken. 3.4.0)
  if (on && this.it && !V.tvMode && (this.it.t === 'radio' || (this.attempt && this.attempt.audioOnly))) on = false;
  this._lockOn = on;
  // (3.4.0: a browser only gives the lock on an https page. In the Android TV app, which mostly opens http://192.168.…, the app
  // itself keeps the screen on, and the TV's own screensaver off a film.)
  try { if (this._tvOn !== !!on && window.TvApp && window.TvApp.keepScreenOn) { this._tvOn = !!on; window.TvApp.keepScreenOn(!!on); } } catch (e) {}
  try {
    if (on && navigator.wakeLock && !this._lock && !this._locking) {
      this._locking = true;
      // (Paused or closed by the time it's given: let go of, or the screen stayed on over a paused film.)
      navigator.wakeLock.request('screen').then(function (l) { self._locking = false; self._lock = l; l.addEventListener('release', function () { if (self._lock === l) self._lock = null; }); if (!self._lockOn) self._wakeLock(false); }, function () { self._locking = false; });
    } else if (!on && this._lock) { this._lock.release(); this._lock = null; }
  } catch (e) {}
};

/**
 * How far the video has really played, from its own steps along the way: a step further than the time that went by isn't
 * playing. (With a few seconds to spare: a tab in the background hears of it once a second or less.) A file cut short,
 * played straight, does one: to the end of the length it says it has, and it's over. Where it had got to is then what
 * `position` says: the place that's kept, and gone on from. (3.1.1: half a film was marked watched, and the next started.)
 */
PP._heard = function (v, now) {
  if (v !== this.video || v.seeking || !this.started || !this.vod || this._stoppedAt) return;
  var p = this.position, w = this._playedTo;
  // (Further on, and not at the end: moved there some other way — a conversion begun again from another place.)
  if (w && w.v === v && (v.ended || this.duration - p < 1) && p - w.p > ((now - w.at) / 1000 + 5) * Math.max(1, v.playbackRate || 1)) {
    if (p - w.p > Math.max(30, p * 0.05)) this._stoppedAt = w.p;
    return;
  }
  this._playedTo = { v: v, p: p, at: now };
};

/** A film or episode is over. */
PP._over = function () {
  var self = this, v = this.video;
  // (Nothing is taken from the provider while "Finished", what's next or "Are you still watching?" stands there —
  // all night, on a TV. Gone back in the film: watching again. 3.0.10)
  this._notWatching();
  v.addEventListener('playing', function () { if (self.started && self.video === v && self.it && !S.nowPlaying) self._watching(); }, { once: true });
  this._saveProgress(true);
  this._wakeLock(false); // (the screen may sleep again)
  if (this.onEnded) this.onEnded(this);
};

PP._bindVideo = function (v) {
  var h = this.host, self = this;
  // AirPlay: the TV fetches the stream itself (see _toAirplay).
  v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', function () { if (v === self.video && v.webkitCurrentPlaybackTargetIsWireless) self._toAirplay(); });
  v.addEventListener('playing', function () { if (v !== self.video) return; if (v.webkitCurrentPlaybackTargetIsWireless) self._toAirplay(); else if (self._apPick) setTimeout(function () { self._apReady(); }, 300); });
  v.addEventListener('volumechange', function () { self._volUi(); });
  v.addEventListener('play', function () { if (v !== self.video) return; self._stopped = false; if (self.started && self._brokeOff) self._goOn(); });
  v.addEventListener('pause', function () { if (v === self.video && !v.error) self._stopped = true; });
  v.addEventListener('play', function () {
    if (v !== self.video || self._gonePaused !== self.token) return;
    self._gonePaused = 0;
    self._fatal(V.techErr(V.en('The conversion session ended.'), { session: 'gone' }));
  });
  v.addEventListener('play', function () { V.$('[data-a=play]', h).innerHTML = V.icon('pause'); V.$('[data-a=play]', h).setAttribute('aria-label', V.t('Pause')); self.el.classList.remove('paused'); self._wakeLock(true); self._idlePause(false); });
  v.addEventListener('pause', function () { V.$('[data-a=play]', h).innerHTML = V.icon('play'); V.$('[data-a=play]', h).setAttribute('aria-label', V.t('Play')); self.el.classList.add('paused'); self._saveProgress(); self._wake(true); self._wakeLock(false); self._keepPlace(); self._idlePause(true); });
  v.addEventListener('playing', function () {
    if (self.started) self._msg(null); self._stallAt = 0; clearTimeout(self._whyT);
    // (Playing again after a pause or a wait: the controls left showing go again in a few seconds.)
    if (v === self.video && self.started && !self.el.classList.contains('idle')) self._idleArm(true);
  });
  // (Waiting for the connection already, and saying so: that stays.)
  v.addEventListener('waiting', function () { if (self.started) { self._stallAt = Date.now(); var b = self._brokeOff; if (b && b.go && v === self.video && !v.seeking) { self._brokeOff = null; return self._fatal(b.err, self.vod ? self.position : 0); } if (v === self.video && !v.seeking && self._clockBack && self._clockAgain()) return; if (v === self.video && !v.seeking && self._dried()) { self._stallAt = 0; return self._fatal(new Error(V.en('The stream stopped.'))); } if (self._sayWait && self._sayWait()) return; self._msg({ spin: true }); self._stalled(); } });
  // (Starting: the first of the video has arrived — the last step before the picture.)
  v.addEventListener('loadedmetadata', function () { var b = V.$('.vp-msg', self.host); if (!self.started && self._stepTitle && b && b.hasAttribute('data-step')) self._step(self._stepTitle, V.t('The video is arriving, starting…')); });
  v.addEventListener('timeupdate', function () {
    var now = Date.now();
    if (self._lastTU && !v.paused && now - self._lastTU < 2000) self._watched = (self._watched || 0) + (now - self._lastTU) / 1000;
    self._lastTU = now;
    self._heard(v, now);
    self._tick();
  });
  v.addEventListener('seeking', function () { if (v !== self.video || !self.started) return; self._stoppedAt = null; self._playedTo = { v: v, p: self.position, at: Date.now() }; }); // (wherever it goes: from there)
  v.addEventListener('ratechange', function () { self._menuRefresh(); self._mediaPos(); });
  ['seeked', 'play', 'pause', 'durationchange'].forEach(function (n) { v.addEventListener(n, function () { if (self.started) self._mediaPos(); }); });
  v.addEventListener('ended', function () {
    if (!self.started) return;
    // (An end well before the end — the conversion or the provider dropped it part-way — isn't the film finishing:
    // it was marked watched, its place lost, and the next episode started. It's picked up where it stopped instead.)
    self._heard(v, Date.now());
    var dEnd = self.duration, pEnd = self.position, ce = self.it;
    var cutShort = !!self._stoppedAt; // (_heard)
    // (A programme still on air, from its beginning: the archive goes up to when it was asked for, and that's its end —
    // catchup.js then carries on from there, or live. Taken for a break, it was started over up to three times first.)
    if (ce && ce.t === 'catchup' && ce.cutAt && ce.prog) dEnd = Math.min(dEnd, (ce.cutAt - ce.prog.s) / 1000);
    var early = self.vod && dEnd && isFinite(dEnd) && dEnd - pEnd > Math.max(30, dEnd * 0.05), ea = self._earlyAt;
    var again = !!(ea && ea.k === ce.k && ea.alt === self.alt && Math.abs(pEnd - ea.p) < 5);
    // (Twice at one place in a file whose own length says there's more: that copy is cut off there. Another copy, from
    // there — once, as the length may be what's wrong after all. The film was over, and marked watched. 3.1.1)
    if (early && again && ce.t !== 'catchup' && !(self._cut && self._cut.k === ce.k) && self._altsLeft && self._altsLeft.length) {
      self._cut = { k: ce.k, p: pEnd, d: dEnd, sure: cutShort };
      if (V.crumb) V.crumb('player', 'copy ' + (self.alt + 2) + ' is cut off at ' + Math.round(pEnd) + ' of ' + Math.round(dEnd) + ' s: another');
      return self._failed(new Error(V.en('The video stopped before its end.')));
    }
    if (early && (self._earlyEnds = (self._earlyEnds || 0) + 1) <= 3 && !again) {
      // (Picked up there and stopped at the very same place: that is its end, and it's the length that's wrong — a
      // list's guess, a recording's estimate. Its last seconds were shown four times over before it was believed. 3.0.9)
      self._earlyAt = { k: self.it.k, alt: self.alt, p: pEnd };
      if (V.crumb) V.crumb('player', 'ended early at ' + Math.round(pEnd) + ' of ' + Math.round(dEnd) + ' s');
      return self._fatal(new Error(V.en('The video stopped before its end.')));
    }
    if (early && again && cutShort && ce.t !== 'catchup') return self._brokenOff(pEnd, dEnd);
    if (self.vod) self._over(); else self._fatal(new Error(V.en('The stream ended.')));
  });
  v.addEventListener('error', function () { if (self.started && !self._failNow && self.video === v) self._fatal(V.techErr(self._mediaErr(), self._mediaDetail())); });
  v.addEventListener('enterpictureinpicture', function () { self.el.classList.add('pip'); });
  v.addEventListener('leavepictureinpicture', function () { self.el.classList.remove('pip'); });
};

PP._bind = function () {
  var h = this.host, self = this;
  h.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    // The settings panel is open: a click anywhere else closes it (and does nothing else).
    var menu = V.$('.vp-menu', h);
    if (!menu.hidden && !(b && (b.dataset.a === 'gear' || b.dataset.a === 'cc'))) { self._closeMenu(); if (!b) return; }
    if (!b) {
      if ((e.target === self.video || e.target.closest('.vp-art') || e.target === self.el) && self.started && !self._swiped) {
        // Pausing is the pause button's job: a tap on the picture shows the controls, or hides them when they're
        // showing; a click shows them. Unless the admin wants the picture to pause (Admin → Player layout), and the
        // small player works as it did. (Live TV: the channel card, as before.)
        var tapPause = !!(S.settings && S.settings.tapToPause) || !!(V.watch && V.watch.mini);
        if (tapPause) {
          if (V.device.touch && !self._recentWake) { self._wake(); return; }
          if (self.vod) self.togglePlay(); else if (self.onTap) self.onTap();
        } else if (self._touchAt && Date.now() - self._touchAt < 800) {
          // (A channel too: a tap there brought up a card about it, again and again, and the controls never went.)
          if (self._idleAtTouch) self._wake();
          else if (!self.video.paused) self.hideControls();
          else self._wake(true);
        } else if (!self.vod && self.onTap) self.onTap();
        else self._wake(true);
      }
      self._swiped = false;
      return;
    }
    e.stopPropagation();
    var a = b.dataset.a;
    if (a === 'play') self.togglePlay();
    else if (a === 'rw') self.skip(-V.skipLen('back'));
    else if (a === 'ff') self.skip(V.skipLen('fwd'));
    else if (a === 'audioonly' && V.audioOnly) V.audioOnly.toggle(self);
    else if (a === 'mute') self.toggleMute();
    else if (a === 'fs') self.toggleFullscreen();
    else if (a === 'pip') self.togglePip();
    else if (a === 'golive') self.goLive();
    else if (a === 'stats-x') self.toggleStats(false);
    else if (a === 'timeends') { V.setPref('timeEnds', !V.pref('timeEnds')); self._tick(); }
    else if (a === 'hidectl') { self.hideControls(); return; }
    else if (a === 'gear' || a === 'cc') { var m = V.$('.vp-menu', h); if (m.hidden || self._menuKind !== a) { self._menuKind = a; self._openMenu('main', a); } else self._closeMenu(); }
    else if (self.onButton) self.onButton(a, b);
    // (Clicked with the mouse: the keys go back to the player. Left on the button, Space after a click on Full screen
    // left full screen instead of pausing, after a click on the sound button it muted again, and the arrows moved
    // from button to button instead of along the film. With a keyboard or a remote the button keeps its place.) 3.0.10
    if (e.detail) self._keysBack();
    self._wake();
  });
  // (Twice on the picture with the mouse: full screen, or out of it, as in every other player. It did nothing. 3.4.0)
  this.el.addEventListener('dblclick', function (e) {
    if (V.tvMode || (V.watch && V.watch.mini) || (self._touchAt && Date.now() - self._touchAt < 1000) || !self.it) return;
    if (e.target !== self.video && e.target !== self.el && !e.target.closest('.vp-art')) return;
    e.preventDefault();
    self.toggleFullscreen();
  });
  this.el.addEventListener('pointerdown', function () { self._ptr = true; }, true);
  this.el.addEventListener('keydown', function () { self._ptr = false; }, true);
  var vol = V.$('.vol', h);
  vol.addEventListener('input', function (e) { self.setVolume(+e.target.value); });
  // (Let go of: as above — and with the slider still holding the keys, the controls never went away by themselves.)
  vol.addEventListener('change', function () { if (self._ptr) self._keysBack(); });
  setInterval(function () {
    if (!self.started) return;
    self._tick();
    self._decTick();
    self._statTick();
    if ((self._watched || 0) >= (self._inHistory ? 60 : 10)) self._accountWatched();
    if (self.vod && !self.video.paused && Date.now() - (self._lastSave || 0) > 10000) { self._lastSave = Date.now(); self._saveProgress(); }
    // Stall watchdog: stuck buffering for 15 s → reconnect.
    // (A raw channel: its picture comes in as it's sent, so 7 seconds with nothing new at all is a provider that has
    // stopped sending without hanging up, not a slow connection. Asked again then, not after 15.)
    var bEnd = self.mts && !self.vod && self.video.buffered.length ? self.video.buffered.end(self.video.buffered.length - 1) : -1;
    // (Longer where it sends in lots: tune.js rhythm. 3.4.0)
    var quiet = Math.max(7000, (self.mts && self._lot || 0) * 1000 + 4000);
    if (bEnd < 0 || bEnd !== self._bufEnd) { self._bufEnd = bEnd; self._bufAt = Date.now(); }
    if (self._stallAt && !self.video.paused && Date.now() - self._stallAt > (bEnd >= 0 && Date.now() - self._bufAt > quiet ? 7000 : 15000)) { self._stallAt = 0; self._fatal(new Error(V.en('The stream stopped.'))); }
    // A live channel that froze without saying so (no "waiting" from the browser — some TVs, some streams): the
    // position hasn't moved for 20 seconds while it's meant to be playing → reconnect, as for a stall.
    // (3.4.0: a film too, after 25: it stood there, looking as if it played, until somebody closed it. In its last seconds,
    // where a player can miss the end, that is its end: or the next episode never came.)
    var vv = self.video;
    if (self.started && self.it && !(vv.remote && vv.remote.state && vv.remote.state !== 'disconnected') && !vv.paused && !vv.seeking && !vv.ended && !self._stallAt && !document.hidden && !vv.webkitCurrentPlaybackTargetIsWireless && !self._blocked) {
      if (self._progCT !== vv.currentTime || self._progTok !== self.token) { self._progCT = vv.currentTime; self._progTok = self.token; self._progAt = Date.now(); }
      else if (Date.now() - self._progAt > (self.vod ? 25000 : 20000)) {
        self._progAt = Date.now();
        var toGo = self.vod ? self.duration - self.position : 99;
        if (V.crumb) V.crumb('player', toGo < 5 ? 'standing still at its end: over' : 'frozen without a stall: reconnecting');
        if (toGo < 5) { vv.pause(); self._over(); } else self._fatal(new Error(V.en('The stream stopped.')));
      }
    } else self._progAt = Date.now();
  }, 1000);
  // (The browser lets go of the screen lock whenever the page is hidden — another tab, the phone's home screen. Back
  // while it's still playing: take it again, or the screen went to sleep in the middle of the film.)
  document.addEventListener('visibilitychange', function () { if (!document.hidden && self.started && self.it && !self.video.paused) self._wakeLock(true); });
  // (_off: this device says it has no connection — see _fatal and _failed.)
  this._off = navigator.onLine === false;
  window.addEventListener('offline', function () { self._off = true; });
  window.addEventListener('online', function () { self._off = false; if (self.it && self.started && (self.video.readyState < 3 || self._stallAt)) self._fatal(new Error(V.en('Network came back'))); });
  var fsChange = function () { var fs = (document.fullscreenElement || document.webkitFullscreenElement) === self.el; self.el.classList.toggle('fs', fs); var fb = V.$('[data-a=fs]', h), says = fs ? V.t('Leave full screen') : V.t('Full screen'); fb.innerHTML = V.icon(fs ? 'fsx' : 'fs'); fb.title = says; fb.setAttribute('aria-label', says); };
  document.addEventListener('fullscreenchange', fsChange);
  document.addEventListener('webkitfullscreenchange', fsChange);

  var seek = V.$('.vp-seek', h);
  var at = function (e) {
    var r = seek.getBoundingClientRect();
    var f = V.clamp((e.clientX - r.left) / r.width, 0, 1);
    if (self.vod) return f * self.duration;
    var w = self.liveWindow;
    return w ? w.start + f * (w.end - w.start) : 0;
  };
  var tip = V.$('.tip', seek), tipImg = V.$('img', tip), tipT = V.$('span', tip);
  var frameReq = V.debounce(function (t) {
    if (!self.vod || !self.it || !S.settings.ffmpeg || self.it.t === 'catchup' || self.it.t === 'radio') return;
    var nf = self._noFrames;
    if (nf && nf.k === self.it.k && nf.alt === self.alt && Date.now() - nf.at < 120e3) return; // the server said it can't for this one (e.g. a one-connection provider; asked again after two minutes: it may be able to by then)
    var g = self._frameStep || 10;
    var src = '/api/frame/' + encodeURIComponent(self.it.k) + '?t=' + Math.round(t / g) * g + '&w=240&alt=' + self.alt;
    var k0 = self.it.k, a0 = self.alt;
    tipImg.onload = function () {
      // (A 1×1 picture: the server was busy taking others — no preview here, and it's asked for again next time.)
      if (tipImg.naturalWidth < 2) { tipImg.hidden = true; tipImg.onerror = null; tipImg.removeAttribute('src'); return; }
      tipImg.hidden = false; self._frameFails = 0;
    };
    tipImg.onerror = function () { tipImg.hidden = true; self._frameFails = (self._frameFails || 0) + 1; if (self._frameFails >= 2) { self._frameFails = 0; self._noFrames = { k: k0, alt: a0, at: Date.now() }; } };
    if (tipImg.getAttribute('src') !== src) tipImg.src = src;
  }, 180);
  // Dragging the timeline. Where you press is where it goes; from there it follows your finger or the mouse — and the
  // further you move away from the bar (up or down), the finer it gets: half speed, a quarter, a tenth, so a few
  // seconds either way are easy to hit even on a phone and a three-hour film. The picture moves once, when you let go
  // (a conversion on the server starts again at each jump). The mouse wheel over the bar steps 5 seconds (1 with Shift).
  var drag = false, cur = 0, lastX = 0, fine = 1, wheelT = null;
  var span = function () { var w = self.liveWindow; return self.vod ? [0, self.duration || 0] : w ? [w.start, w.end] : [0, 0]; };
  var show = function (t, note, sp) {
    sp = sp || span();
    var r = seek.getBoundingClientRect();
    var f = sp[1] > sp[0] ? V.clamp((t - sp[0]) / (sp[1] - sp[0]), 0, 1) : 0;
    V.$('.fill', seek).style.width = f * 100 + '%'; V.$('.knob', seek).style.left = f * 100 + '%';
    V.$('.fill', seek)._css = V.$('.knob', seek)._css = seek._at = null; // (written here, not by _tick: it writes them again after)
    tip.style.left = V.clamp(f * r.width, 60, Math.max(60, r.width - 60)) + 'px';
    var d = t - (self.vod ? self._seekFrom() : self.video.currentTime), by = Math.abs(d) >= 1 ? ' (' + (d > 0 ? '+' : '−') + V.fmtDur(Math.abs(d)) + ')' : '';
    tipT.textContent = (self.vod ? V.fmtDur(t) + by : '−' + V.fmtDur(sp[1] - t)) + (note ? ' · ' + note : '');
    seek.setAttribute('aria-valuetext', self.vod ? V.t('{pos} of {total}', { pos: V.fmtDur(t), total: V.fmtDur(sp[1]) }) : V.t('{x} behind live', { x: V.fmtDur(sp[1] - t) }));
  };
  var frameAt = function (t) { self._frameStep = fine < 1 ? 2 : 10; frameReq(t); };
  seek.addEventListener('pointermove', function (e) {
    var r = seek.getBoundingClientRect();
    if (drag) {
      var sp = span(), away = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0);
      fine = away < 45 ? 1 : away < 110 ? 0.5 : away < 180 ? 0.25 : 0.1;
      cur = V.clamp(cur + (e.clientX - lastX) / r.width * (sp[1] - sp[0]) * fine, sp[0], sp[1]);
      lastX = e.clientX;
      seek.classList.toggle('fine', fine < 1);
      show(cur, fine === 1 ? '' : V.t('fine') + ' ' + (fine === 0.5 ? '½' : fine === 0.25 ? '¼' : '⅒'));
      frameAt(cur);
      return;
    }
    if (wheelT) return;
    var t = at(e);
    tipT.textContent = self.vod ? V.fmtDur(t) : (self.liveWindow ? '−' + V.fmtDur(self.liveWindow.end - t) : '');
    tip.style.left = V.clamp(e.clientX - r.left, 60, r.width - 60) + 'px';
    if (e.pointerType === 'mouse') { self._barAt = Date.now(); frameAt(t); }
  });
  seek.addEventListener('pointerleave', function () { self._barAt = 0; if (!drag) tipImg.hidden = true; });
  var endDrag = function () { drag = false; fine = 1; seek.classList.remove('drag'); seek.classList.remove('fine'); self.el.classList.remove('scrub'); tipImg.hidden = true; };
  seek.addEventListener('pointerdown', function (e) {
    if (e.button > 0) return;
    if (wheelT) { clearTimeout(wheelT); wheelT = null; }
    drag = true; fine = 1; cur = at(e); lastX = e.clientX;
    seek.classList.add('drag');
    self.el.classList.add('scrub'); // (what lay over the picture and the time it has got to: playerui.css)
    try { seek.setPointerCapture(e.pointerId); } catch (x) {}
    show(cur); frameAt(cur);
  });
  seek.addEventListener('pointerup', function () { if (drag) { endDrag(); self.seek(cur); } });
  // (The touch was taken away — a call coming in, the system's own swipe: nothing moves.)
  seek.addEventListener('pointercancel', function () { if (drag) { endDrag(); self._tick(); } });
  // Moved by steps (the wheel, an arrow held down: PP.arrow): the bar shows where it's going, and the video goes there
  // once, when the steps stop.
  this._along = function (d, ms) {
    // (Also while a jump made just before is still loading — the first press of a held key, in a film being converted:
    // every step of the way was a new jump then, and the conversion began again for several of them.)
    var loading = !self.started && self.vod && !!self._jump && self._jump.tok === self.token;
    if (drag || (!self.started && !loading) || (!self.vod && !self.liveWindow)) return false;
    var sp = span();
    if (loading && !sp[1]) sp[1] = self._jump.tot || 0;
    if (!wheelT) cur = self.vod ? self._seekFrom() : self.video.currentTime; // (a live window is in the video's own time)
    cur = V.clamp(cur + d, sp[0], sp[1]);
    seek.classList.add('drag');
    show(cur, '', sp);
    clearTimeout(wheelT);
    var tok = self.token;
    wheelT = setTimeout(function () { self._alongEnd(tok === self.token); }, ms);
    return true;
  };
  /** Stops moving along: there (go), or back where it was. False when nothing was moving. */
  this._alongEnd = function (go) {
    if (!wheelT) return false;
    clearTimeout(wheelT); wheelT = null;
    seek.classList.remove('drag');
    if (go) self.seek(cur); else self._tick();
    return true;
  };
  seek.addEventListener('wheel', function (e) {
    var d = e.deltaY || e.deltaX;
    if (d && self._along((d < 0 ? 1 : -1) * (e.shiftKey ? 1 : 5), 350)) e.preventDefault();
  }, { passive: false });
  seek.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); self.arrow(-1, e); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); self.arrow(1, e); }
    else if (e.key === 'Home') { e.preventDefault(); self.seek(0); }
    else if (e.key === 'End' && self.vod) { e.preventDefault(); self.seek(self.duration - 5); }
  });

  // Touch: double-tap sides to skip, swipe up/down on live TV to change channel.
  var sw = null, lastTap = 0, skipTap = { at: 0, side: 0 };
  this.el.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'touch' || e.target.closest('.vp-ctrl, .vp-menu, .vp-top, .vp-center, .vp-msg button, .vp-side, .vp-skip, .vp-upnext, .vp-end')) return;
    sw = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  this.el.addEventListener('pointerup', function (e) {
    if (!sw || e.pointerType !== 'touch') return;
    var dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = Date.now() - sw.t;
    sw = null;
    if (dt > 700) return;
    if (Math.abs(dy) > 60 && Math.abs(dx) < 50 && self.onSwipe) { self._swiped = true; self.onSwipe(dy < 0 ? 'up' : 'down'); return; }
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && (self.vod || self.liveWindow) && self.started) {
      var now = Date.now();
      var r = self.el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, side = x < 0.35 ? -1 : x > 0.65 ? 1 : 0;
      // (And every tap after the second, on the same side, another one: three taps are 20 seconds.)
      if (side && (now - lastTap < 320 || (now - skipTap.at < 700 && skipTap.side === side))) {
        self._swiped = true; self.skip(side * V.skipLen(side < 0 ? 'back' : 'fwd')); skipTap = { at: now, side: side }; lastTap = 0;
      } else lastTap = now;
    }
  });
  var wake = function () { self._wake(); };
  // Only a real move of the mouse brings the controls back: browsers also send "moves" when what's under a still
  // pointer changes (the controls fading out, the clock ticking), which kept them from ever hiding. Just after
  // "Hide the controls" it takes a bigger move, so the hand still on the mouse doesn't bring them straight back.
  var mx = -1, my = -1;
  this.el.addEventListener('mousemove', function (e) {
    var d = Math.abs(e.clientX - mx) + Math.abs(e.clientY - my);
    if (d < (self._hiddenAt && Date.now() - self._hiddenAt < 3000 ? 40 : 6)) return;
    mx = e.clientX; my = e.clientY;
    self._wake();
  });
  // (Whether the controls were hidden when the finger came down — before this wakes them: the tap's click decides.)
  this.el.addEventListener('touchstart', function () {
    self._touchAt = Date.now(); self._idleAtTouch = self.el.classList.contains('idle');
    // (Nor on what comes up under the finger: a tap in the middle of the picture paused it, and the second tap of a
    // double one, low on the right, went to the end of the episode.)
    if (self._idleAtTouch) { self.el.classList.add('fresh'); clearTimeout(self._freshT); self._freshT = setTimeout(function () { self.el.classList.remove('fresh'); }, 450); }
    // (A new touch after a tap hid them brings them back, however soon: the wait is for a mouse's stray moves.)
    if (self._hiddenAt && Date.now() - self._hiddenAt > 250) self._hiddenAt = 0;
  }, { passive: true, capture: true });
  this.el.addEventListener('touchstart', wake, { passive: true });
  // (Not when it's the picture itself that has the focus back with the window: a first tap on a player in a window that
  // wasn't the one in use found the buttons there already, and paused it. 3.4.0)
  this.el.addEventListener('focusin', function (e) { if (e.target !== self.el) self._wake(); });
  this.el.addEventListener('mouseleave', function () { if (!self.video.paused && V.$('.vp-menu', h).hidden && !V.$('.vp-seek.drag', h)) self.el.classList.add('idle'); });
};

/** A TV with the remote on one of the buttons. (They stay longer then: somebody is reading them.) */
PP._onButton = function () {
  var f = V.tvMode && document.activeElement;
  return !!(f && f.closest && this.el.contains(f) && f.closest('.vp-ctrl, .vp-top, .vp-center'));
};
/** A TV: from a button that is about to go, the remote goes back to the picture, where Left and Right skip. (It stayed on
    the button nobody could see: Left moved to the one beside it.) */
PP._toPicture = function () {
  if (!this._onButton()) return;
  try { this.el.focus({ preventScroll: true }); } catch (e) {}
  clearTimeout(this._idleT);
};
/** The keys to the player itself, from one of its buttons used with the mouse or a finger. (Not on a TV: there the
    highlight is where the remote is.) */
PP._keysBack = function () {
  var f = document.activeElement;
  if (V.tvMode || !f || !this.el.contains(f) || !f.closest || !f.closest('.vz')) return;
  try { this.el.focus({ preventScroll: true }); } catch (e) {}
};
/** "Hide the controls": everything goes until the mouse moves, the screen is touched or a key is pressed. */
PP.hideControls = function () {
  this._closeMenu();
  clearTimeout(this._idleT);
  this._hiddenAt = Date.now();
  this._recentWake = false;
  this.el.classList.add('idle');
  if (this.el.contains(document.activeElement) && document.activeElement !== this.el) { try { this.el.focus(); } catch (e) {} }
};
PP._wake = function (sticky) {
  var self = this;
  if (this._hiddenAt && Date.now() - this._hiddenAt < 900) return; // (the click or key that hid them)
  this._hiddenAt = 0;
  var wasIdle = this.el.classList.contains('idle');
  this.el.classList.remove('idle');
  this._recentWake = !wasIdle;
  this._idleArm(sticky);
};
// The countdown to hiding the controls. (3.0.6: it used to look once and give up — still starting, a menu open — so
// the controls shown while a film or episode was starting stayed until the mouse moved. Now anything that only
// holds them for a moment has them looked at again a little later; a pause keeps them, and playing again starts
// the countdown again: _afterStart and the "playing" event.)
PP._idleArm = function (sticky) {
  var self = this;
  clearTimeout(this._idleT);
  this._idleT = setTimeout(function () {
    // (Hidden already, or closed. The player stays in the page when closed, so "closed" is nothing loaded: otherwise
    // the "still starting" hold below looked again every few seconds for as long as the page was open.)
    if (self.el.classList.contains('idle') || !document.body.contains(self.el) || !self.it) return;
    if (self.video.paused && self.started) return; // (paused: they stay, until it plays again)
    var menu = V.$('.vp-menu', self.host), side = V.$('.vp-side', self.host);
    // (The mouse resting on the bar: somebody looks at the picture there, which takes a second or two to come. The bar went
    // before it had. 3.4.0)
    var hold = V.$('.vp-seek.drag', self.host) || (self._barAt && Date.now() - self._barAt < 8000) || (menu && !menu.hidden) || (side && !side.hidden) || !self.started ||
      (document.activeElement && document.activeElement.classList.contains('vol'));
    if (hold) return self._idleArm(sticky);
    self._toPicture();
    self.el.classList.add('idle'); self._recentWake = false;
  }, this._onButton() ? 7000 : sticky ? 4500 : 2500);
};

// ---------------------------------------------------------------- sleep timer
V._sleepAt = 0;
V.sleepLeft = function () { return V._sleepAt === -1 ? 1 : V._sleepAt ? Math.max(0, V._sleepAt - Date.now()) : 0; };
/** Paused, and nobody at it: closed in ten minutes, if it still is (the conversion and the provider's connection with it). */
V.restAt = function (p) { var it = V.watch.it; clearTimeout(V._sleepT); V._sleepT = setTimeout(function () { if (p.video.paused && V.watch.it && V.watch.it === it) V.closePlayer(); }, 10 * 60000); };
/** Nothing plays this moment, and something will in a few seconds by itself: the next episode counting down, or a stream being picked up again. */
V.goesOn = function (p) {
  if (!V.watch.it || p.el.classList.contains('asks')) return false;
  return p.started ? p.video.ended : !p._holdPause && !p._failedWith;
};
V.setSleep = function (min) {
  var looks = 0;
  clearTimeout(V._sleepT);
  // (Changed or turned off in the last 30 seconds, while the sound was fading: the sound back as it was, and the fade
  // stopped. It used to stay at whatever the fade had got down to — or, for "End of this video", the fade went on and
  // paused it anyway.)
  clearInterval(V._sleepFade);
  if (V._sleepVol) { if (V._sleepVol.p.video) V._sleepVol.p.video.volume = V._sleepVol.v; V._sleepVol = null; }
  if (V._sleepAwake) V._sleepAwake();
  if (min === -1) { V._sleepAt = -1; V.toast(V.t('Stopping at the end of this video')); return; }
  V._sleepAt = min ? Date.now() + min * 60000 : 0;
  if (min) {
    // The last 30 seconds fade out, then it pauses — and a while later stops, freeing the provider connection.
    V._sleepT = setTimeout(function fire() {
      var p = V.player; if (!p) return;
      // (3.4.0: several channels at once — multiview.js — have players of their own: they went on all night, each with its
      // connection to the provider, while the timer said it had paused. And with nothing playing there's nothing to say or to fade.)
      var many = V.multiview && V.multiview.playing() ? V.multiview : null;
      if (many) p = { video: many.heard() };
      // (Between two episodes, or while a stream was picked up again: that was taken for paused, and it went on all night.)
      else if (p.video.paused && V.goesOn(p) && ++looks < 25) { V._sleepAt = Date.now() + 35000; V._sleepT = setTimeout(fire, 5000); return; }
      else if (!V.watch.it || p.video.paused) { V._sleepAt = 0; if (V.watch.it) V.restAt(p); return; }
      var v0 = p.video.volume, steps = 30;
      V._sleepVol = { p: p, v: v0 };
      // (3.2.0: somebody still awake says so with any key, a click or a tap: half an hour more. It stopped in the middle of
      // things, and the way to it was the settings, in thirty seconds.)
      if (!p.video.paused) {
        var gone = V.toast(V.t('Stopping in 30 seconds. Press anything to go on.'), { ms: 30000 });
        var awake = function (e) { V._sleepAwake(); if (e && e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } V.setSleep(30); };
        V._sleepAwake = function () { document.removeEventListener('keydown', awake, true); document.removeEventListener('mousedown', awake, true); document.removeEventListener('touchstart', awake, true); V._sleepAwake = null; if (typeof gone === 'function') gone(); };
        ['keydown', 'mousedown', 'touchstart'].forEach(function (n) { document.addEventListener(n, awake, true); });
      }
      V._sleepFade = setInterval(function () {
        steps--;
        p.video.volume = Math.max(0, v0 * steps / 30);
        if (steps > 0) return;
        clearInterval(V._sleepFade);
        if (V._sleepAwake) V._sleepAwake();
        V._sleepVol = null;
        V._sleepAt = 0;
        if (many) { many.rest(); p.video.volume = v0; return; } // (it says so itself)
        if (V.party && V.party.rest) V.party.rest(); // (the others go on: social.js)
        // (The film ended as it faded, and the next one was counting down; or it's only just on its way: it came on, in full.)
        var on = p.video.paused && V.goesOn(p);
        if (on && p.started) { V.closePlayer(); p.video.volume = v0; V.toast(V.t('Sleep timer: stopped')); return; }
        if (on) p._holdPause = true;
        p.video.pause();
        p.video.volume = v0;
        V.toast(V.t('Sleep timer: paused'));
        V.restAt(p);
      }, 1000);
    }, Math.max(0, min * 60000 - 30000));
    V.toast(V.t('Sleep timer: it stops at {t}', { t: V.fmtClock(V._sleepAt) }), { action: { label: V.t('Turn it off'), fn: function () { V.setSleep(0); } } });
  } else V.toast(V.t('Sleep timer off'));
};

/** Can the browser's own player handle this MKV (from the provider's codec info)? Chrome and Edge usually can. */
/** What this browser plays by itself (sent to the server so it can pick the copy that needs no conversion). */
V.playCaps = function () {
  var c = V.codecs();
  var MS = window.ManagedMediaSource || window.MediaSource;
  var v = document.createElement('video');
  var ok = function (t) { try { return (MS && MS.isTypeSupported(t)) || v.canPlayType(t) === 'probably'; } catch (e) { return false; } };
  var no = V.cantShow.rules(), own = V.cantOwn.list();
  return {
    no: no.length ? no : undefined, own: own.length ? own : undefined, mkv: V.mkvBrowser(), hevc: c.indexOf('hevc') >= 0, vp9: c.indexOf('vp9') >= 0, av1: c.indexOf('av1') >= 0,
    ac3: ok('audio/mp4; codecs="ac-3"'), eac3: ok('audio/mp4; codecs="ec-3"'), mb: V.mbSupported(),
  };
};
/** Chrome and Edge (not the TV versions) play MKV files themselves. */
V.mkvBrowser = function () {
  if ((V.ls.get('mkvSoundFail', 0) || 0) >= 3) return false; // this device keeps failing: stop trying
  return /Chrome\//.test(navigator.userAgent) && !/SamsungBrowser|Tizen|Web0S|webOS|SMART-TV/i.test(navigator.userAgent);
};
V.mkvPlays = function (c) {
  if (!c || !c.v) return false;
  if (!V.mkvBrowser()) return false;
  var vOk = c.v === 'h264' ? !/10|12|422|444/.test(c.pix || '') : c.v === 'vp9' || c.v === 'av1' ? V.codecs().indexOf(c.v) >= 0 : (c.v === 'hevc' || c.v === 'h265') && V.codecs().indexOf('hevc') >= 0;
  var caps = V._caps || (V._caps = V.playCaps());
  var aOk = !c.a || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].indexOf(c.a) >= 0 || (c.a === 'ac3' && caps.ac3) || (c.a === 'eac3' && caps.eac3);
  return vOk && aOk;
};

/** Move this device to the direct (http) address and carry on playing there. */
V.handoff = function (it, startAt) {
  var k = it.t === 'catchup' ? it.catchupOf : it.k;
  V.player._msg({ spin: true, title: V.t('Switching to the direct address…') });
  V.api('/api/handoff', { body: { to: '#/play/' + encodeURIComponent(k) + '?t=' + Math.round(startAt || (V.progressOf(k) || {}).p || 0) } }).then(function (r) { location.href = r.url; }).catch(function (e) { V.player._msg({ title: V.t('Couldn’t switch'), sub: V.tm(e.message), actions: [{ label: V.t('Play through the server'), primary: true, fn: function () { V.player.load(it, { relayOk: true, startAt: startAt }); } }] }); });
};
