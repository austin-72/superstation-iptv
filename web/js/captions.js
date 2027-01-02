/* Subtitles and captions on live channels.
   - Closed captions (CEA-608) inside HLS video: hls.js reads them into text tracks; they're listed in the Subtitles
     menu next to the stream's own subtitle tracks (and turned on by themselves when the profile wants subtitles).
     Browsers with their own HLS player (Safari, TVs) list theirs the same way.
   - Raw MPEG-TS channels played with mpegts.js: DVB subtitles (pictures, drawn by picsubs.js), teletext subtitles
     (text) and PGS — mpegts.js hands their packets over as they arrive, with the channel's own list of them.
   - Channels the server converts anyway: their DVB / teletext subtitle streams are copied aside by the same ffmpeg
     (no extra work, no extra connection) and fetched from /api/session/<id>/subs.
   - Closed captions (CEA-608) inside a raw MPEG-TS channel's picture (3.4.0): read from the pieces of video mpegts.js
     makes for the browser, with the decoder hls.js has for its own channels. Shown as teletext is, as they're typed. */
'use strict';
(function () {
  var PP = V.Player.prototype, D = V.picdec;
  if (!D) return;
  var isLive = function (p) { return p.it && (p.it.t === 'live' || p.it.t === 'catchup') && !p.vod; };
  var lname = function (l) { return V.langName(l) || (l ? String(l).toUpperCase() : ''); };

  // ---------------------------------------------------------------- live tracks (any source)
  /** The live subtitle tracks of the stream now playing: p._live = { tracks: [...], byPid: { pid: [tracks] } }. */
  function live(p) { return p._live || (p._live = { tracks: [], byPid: {}, seen: {} }); }
  /** A stream (pid) announced with its descriptors: adds a track per language / teletext page. */
  V.liveSubsAnnounce = function (p, pid, list, clock) {
    var L = live(p);
    if (L.seen[pid]) return;
    L.seen[pid] = true;
    list.forEach(function (x) {
      var tr;
      if (x.kind === 'cc') tr = { kind: 'ttx', dec: null, ents: [], label: (lname(x.lang) || V.t('Captions')) + ' ' + V.t('(captions)'), lang: x.lang };
      else if (x.kind === 'ttx') {
        tr = { kind: 'ttx', dec: new D.Ttx(x.page, x.lang), ents: [], label: lname(x.lang) + ' ' + V.t('· teletext') + ' ' + (x.page >> 8) + ('0' + (x.page & 255).toString(16)).slice(-2) + (x.hi ? ' ' + V.t('(hard of hearing)') : ''), lang: x.lang };
      } else {
        tr = new V.PicTrack({ kind: x.kind, label: (lname(x.lang) || V.t('Subtitles')) + (x.hi ?' ' + V.t('(hard of hearing)') : ''), lang: x.lang });
        if (x.kind === 'dvb' && (x.comp || x.anc)) tr.pages = { comp: x.comp, anc: x.anc };
      }
      tr.pid = pid; tr.clock = clock; tr.live = true;
      L.tracks.push(tr);
      (L.byPid[pid] || (L.byPid[pid] = [])).push(tr);
    });
    // Reconnected: the track that was on comes back on.
    var again = p._liveWant && L.tracks.filter(function (t) { return t.label === p._liveWant; })[0];
    if (again && !p._pic) p.picSub(again.kind === 'ttx' ? ttxTrack(again) : again);
    p._menuRefresh();
    autoPick(p);
  };
  /** A packet for a stream: t is in the video's own time (s). */
  V.liveSubsPacket = function (p, pid, t, data) {
    var trs = p._live && p._live.byPid[pid];
    if (!trs) return;
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      if (tr.kind === 'ttx') {
        // (Followed even while it isn't shown — only the few subtitle pages the channel lists, very little work — so
        // what's already buffered ahead is there the moment it's turned on.)
        var ev = tr.dec.feed(data);
        for (var k = 0; k < ev.length; k++) addText(tr, t, ev[k].text);
      } else {
        var f = tr.kind === 'pgs' ? flagsPgs(data) : flagsDvb(data);
        tr.add({ t: t, d: 0, f: f, data: data });
      }
    }
  };
  function addText(tr, t, text, top) {
    var n = tr.ents.length;
    if (n && tr.ents[n - 1].text === text) return;
    if (n && t < tr.ents[n - 1].t - 5) tr.ents = [];
    tr.ents.push({ t: t, text: text, top: !!top });
    if (tr.ents.length > 3000) tr.ents = tr.ents.slice(1000);
  }
  function flagsPgs(b) { var x = D.pgsInfo(b); return x ? ((x.state & 0xC0) ? 2 : 0) | (x.objects ? 0 : 4) : 0; }
  function flagsDvb(b) { var x = D.dvbInfo(b); return x ? (x.state ? 2 : 0) | (x.regions ? 0 : 4) : 0; }

  // ---------------------------------------------------------------- closed captions: a little smaller
  // CEA-608 captions are laid out on a 32-column grid, so at the full subtitle size they wrap a lot. While captions
  // show, they're drawn at 70% of the subtitle size (still following Subtitle style).
  // (The size itself is worked out with the subtitles' — from the picture's height: player.js _applySubStyle.)
  function capStyle() { if (V.player && V.player._applySubStyle) V.player._applySubStyle(); V.$('#cc-size-style') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'cc-size-style' })); }
  V.on('prefs', function (k) { if (k === 'subStyle') capStyle(); });
  PP._capsShowing = function () {
    var tt = this.video && this.video.textTracks, on = false;
    for (var i = 0; tt && i < tt.length; i++) if (tt[i].kind === 'captions' && tt[i].mode === 'showing') on = true;
    if (on && !V.$('#cc-size-style')) capStyle();
    if (on !== this.el.classList.contains('cc-on')) { if (on) this.el.classList.add('cc-on'); else this.el.classList.remove('cc-on'); }
  };
  var origCapTick = PP._tick;
  PP._tick = function () { origCapTick.apply(this, arguments); this._capsShowing(); };

  // ---------------------------------------------------------------- teletext on screen (text, in the subtitle style)
  function ttxBox(p) {
    var el = p._ttxEl;
    if (el && el.parentNode === p.el) return el;
    el = p._ttxEl = document.createElement('div');
    el.className = 'vp-ttx';
    el.setAttribute('aria-live', 'off');
    p.el.insertBefore(el, V.$('.vp-msg', p.el));
    styleTtx();
    return el;
  }
  function styleTtx() {
    var st = V.pref('subStyle') || {};
    var edge = { shadow: '0 2px 4px rgba(0,0,0,.9)', outline: '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 4px #000', raised: '1px 1px 0 #000, 2px 2px 0 #000', none: 'none' }[st.edge || 'shadow'] || 'none';
    var font = { sans: 'system-ui, sans-serif', serif: 'Georgia, serif', mono: 'ui-monospace, monospace', casual: '"Comic Sans MS", "Comic Neue", cursive' }[st.font] || 'system-ui, sans-serif';
    var el = V.$('#ttx-style') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'ttx-style' }));
    el.textContent = '.vp .vp-ttx span { color: ' + (st.color || '#fff') + '; background: ' + (st.bg || 'rgba(0,0,0,0.6)') + '; text-shadow: ' + edge + '; font-family: ' + font + '; }';
  }
  V.on('prefs', function (k) { if (k === 'subStyle') { styleTtx(); var p = V.player; if (p && p._ttxEl) p._ttxEl._sig = null; } });
  function showText(p, text, top) {
    // (As big as the other subtitles, and on the picture: from the picture's height, not its box's — on a phone held
    // upright the box is the whole screen, and three huge words stood in the black at its foot. 3.0.10)
    var el = ttxBox(p), H = p.el.getBoundingClientRect().height, W = p.el.getBoundingClientRect().width, v = p.video, size = (V.pref('subStyle') || {}).size || 100, h = H;
    if (v && v.videoWidth && v.videoHeight && (!p.fit || p.fit === 'contain')) h = Math.min(H, W * v.videoHeight / v.videoWidth);
    var sig = text + (top ? '|top|' : '|') + Math.round(H) + 'x' + Math.round(h) + '|' + size;
    if (el._sig === sig) return;
    el._sig = sig;
    el.style.fontSize = p._cuePx(size) + 'px';
    // (Captions put at the top, over a score or a name at the bottom, stay there.)
    el.classList.toggle('top', !!top);
    el.style.top = top ? Math.round((H - h) / 2 + h * 0.07) + 'px' : 'auto';
    el.style.bottom = top ? 'auto' : Math.round((H - h) / 2 + h * 0.09) + 'px';
    el.innerHTML = '';
    if (!text) return;
    text.split('\n').forEach(function (line) { var s = document.createElement('span'); s.textContent = line; el.appendChild(s); });
  }
  /** Teletext tracks are shown with the same switch as picture tracks (p.picSub), drawn as text instead. */
  function ttxTrack(tr) {
    tr.find = V.PicTrack.prototype.find;
    tr.start = function () {};
    tr.stop = function () {};
    tr.forget = function () {};
    tr.at = function (t) { var j = tr.find(t); if (j < 0) return null; var e = tr.ents[j]; return e.text && t - e.t < 30 ? { text: e.text, id: j, top: e.top } : null; };
    return tr;
  }
  var origDraw = V.picDraw;
  V.picDraw = function (p, pic) {
    if (pic && pic.text !== undefined) { origDraw(p, null); return showText(p, pic.text, pic.top); }
    if (p._ttxEl) showText(p, '');
    return origDraw(p, pic);
  };

  // ---------------------------------------------------------------- the Subtitles menu
  V.liveSubsInto = function (p, out) {
    var self = p, v = p.video, i;
    // Captions (CEA-608) that hls.js found in the video, next to the stream's subtitle tracks.
    var caps = [];
    for (i = 0; i < v.textTracks.length; i++) if (v.textTracks[i].kind === 'captions' && !v.textTracks[i]._gone) caps.push(v.textTracks[i]);
    var tracks = p._live ? p._live.tracks : [];
    if (!caps.length && !tracks.length) return;
    var generic = !(p.hls && p.hls.subtitleTracks && p.hls.subtitleTracks.length) && !(p._fileTracks && p._fileTracks.subs.length) && !p.shaka;
    var capLabel = function (t) { return (t.label || lname(t.language) || V.t('Captions')) + ' ' + V.t('(captions)'); };
    var capsOff = function () { caps.forEach(function (t) { t.mode = 'disabled'; }); };
    var items = out.subs ? out.subs.items.filter(function (x) { return !(generic && caps.some(function (t) { return (t.label || lname(t.language)) === x.label; })); }) : [{ label: V.t('Off'), on: true, fn: function () {} }];
    var capOn = caps.filter(function (t) { return t.mode === 'showing'; })[0];
    items = items.map(function (x, n) {
      var fn = x.fn;
      return Object.assign({}, x, { on: x.on && !capOn && !self._pic, fn: function () { self._liveWant = null; self._liveUser = true; capsOff(); if (n === 0 && self.hls) self.hls.subtitleTrack = -1; fn(); } });
    });
    caps.forEach(function (t) {
      items.push({ label: capLabel(t), on: t.mode === 'showing', lang: t.language, fn: function () {
        self._liveWant = null;
        if (self._pic) self.picSub(null);
        if (self.hls) self.hls.subtitleTrack = -1;
        for (var j = 0; j < v.textTracks.length; j++) if (v.textTracks[j].kind !== 'metadata') v.textTracks[j].mode = v.textTracks[j] === t ? 'showing' : 'disabled';
        self._capsShowing();
      } });
    });
    tracks.forEach(function (tr) {
      items.push({ label: tr.label, pic: true, on: self._pic === tr, lang: tr.lang, fn: function () {
        capsOff();
        if (self.hls) self.hls.subtitleTrack = -1;
        for (var j = 0; j < v.textTracks.length; j++) if (v.textTracks[j].mode === 'showing') v.textTracks[j].mode = 'disabled';
        self._liveWant = tr.label; self._liveUser = true; // (back on by itself after a reconnect)
        self.picSub(tr.kind === 'ttx' ? ttxTrack(tr) : tr);
      } });
    });
    if (items[0] && items[0].label === V.t('Off')) items[0].on = !items.slice(1).some(function (x) { return x.on; });
    var cur = items.filter(function (x) { return x.on && x.label !== V.t('Off'); })[0];
    out.subs = { value: cur ? cur.label : V.t('Off'), items: items };
  };

  /** Subtitles wanted (Settings → subtitles always / in other languages): turn on captions or a live track in the language. */
  function autoPick(p) {
    // (Not once the viewer has chosen in the menu — "Off" included — until the next title: a reconnect starts again.)
    if (p._liveAuto || p._liveUser || !p.started) return;
    var heard = p.hls && p.hls.audioTracks && p.hls.audioTracks[p.hls.audioTrack] ? p.hls.audioTracks[p.hls.audioTrack].lang : '';
    if (!p._subsWanted(heard)) return;
    var v = p.video, j;
    for (j = 0; j < v.textTracks.length; j++) if (v.textTracks[j].mode === 'showing' && !v.textTracks[j]._gone) return;
    if (p._pic || (p.hls && p.hls.subtitleTrack >= 0)) return;
    var sl = V.lang2(p._subLang());
    var same = function (l) { l = String(l || '').toLowerCase(); return !!sl && (l.indexOf(sl) === 0 || (V.langName(l) || '').toLowerCase() === (V.langName(sl) || '').toLowerCase()); };
    // (The ones for the hard of hearing when they're the only ones, as they are on most European channels: with "Always
    // on" there was nothing. Or when they were chosen here before. 3.4.0)
    var hard = function (x) { return x.label.indexOf(V.t('(hard of hearing)')) < 0 ? 0 : 1; }, like = p._pick && p._pick.r === 1 ? 1 : 0;
    var mine = (p._live ? p._live.tracks : []).filter(function (x) { return same(x.lang); });
    var tr = mine.filter(function (x) { return hard(x) === like; })[0] || mine[0];
    if (tr) { p._liveAuto = true; p._liveWant = tr.label; p.picSub(tr.kind === 'ttx' ? ttxTrack(tr) : tr); p._menuRefresh(); return; }
    for (j = 0; j < v.textTracks.length; j++) {
      var t = v.textTracks[j];
      if (t.kind === 'captions' && !t._gone && same(t.language || t.label)) { p._liveAuto = true; t.mode = 'showing'; p._menuRefresh(); return; }
    }
  }

  // Captions appear in the middle of playing (hls.js makes their track when the first caption arrives).
  V.on('player-started', function (p) {
    p._liveAuto = false;
    var tt = p.video.textTracks;
    if (tt && tt.addEventListener && p._capsFor !== p.video) {
      p._capsFor = p.video;
      var more = function (e) { if (e.track) e.track._gone = false; if (V.player === p) { p._menuRefresh(); autoPick(p); } };
      tt.addEventListener('addtrack', more);
      p.video.addEventListener('addtrack', more); // (hls.js says it there, for a track left from the last channel: a page can't take one away)
    }
    autoPick(p);
  });
  V.on('player-teardown', function (p) {
    p._live = null;
    clearTimeout(p._sessSubsT);
    p._sessSubsT = null;
    if (p._ttxEl) showText(p, '');
  });

  var origLoad = PP.load;
  PP.load = function (it, opts) { if (!(opts && opts.quiet)) {
      this._liveWant = null; this._liveUser = false;
      // (Another channel, or a film: the last one's captions aren't its own. They were listed there, and came on with its
      // first line though they'd been turned on for the other one only. 3.4.0)
      var tt = this.video && this.video.textTracks;
      for (var i = 0; tt && i < tt.length; i++) if (tt[i].kind === 'captions') { tt[i].mode = 'disabled'; tt[i]._gone = true; }
    }
    return origLoad.apply(this, arguments); };

  // ---------------------------------------------------------------- mpegts.js: subtitle packets as they arrive
  var origTs = PP._attachTs;
  PP._attachTs = function (url) {
    var r = origTs.apply(this, arguments), p = this, m = this.mts, E = window.mpegts && mpegts.Events;
    if (!m || !E) return r;
    var clock = function (pl) { return pl.video.currentTime; };
    try {
      if (E.PES_PRIVATE_DATA_DESCRIPTOR) m.on(E.PES_PRIVATE_DATA_DESCRIPTOR, function (d) {
        if (V.player !== p || p.mts !== m || !d || !d.descriptor) return;
        var list = D.esSubs(d.descriptor instanceof Uint8Array ? d.descriptor : new Uint8Array(d.descriptor));
        if (list.length) V.liveSubsAnnounce(p, d.pid, list, clock);
      });
      if (E.PES_PRIVATE_DATA_ARRIVED) m.on(E.PES_PRIVATE_DATA_ARRIVED, function (d) {
        if (V.player !== p || p.mts !== m || !d || !d.data) return;
        var t = d.pts !== undefined && d.pts !== null ? d.pts : d.nearest_pts;
        if (typeof t === 'number') V.liveSubsPacket(p, d.pid, t / 1000, d.data instanceof Uint8Array ? d.data : new Uint8Array(d.data));
      });
      if (E.PGS_SUBTITLE_ARRIVED) m.on(E.PGS_SUBTITLE_ARRIVED, function (d) {
        if (V.player !== p || p.mts !== m || !d || !d.data || typeof d.pts !== 'number') return;
        if (!(p._live && p._live.seen[d.pid])) V.liveSubsAnnounce(p, d.pid, [{ kind: 'pgs', lang: d.lang || '' }], clock);
        V.liveSubsPacket(p, d.pid, d.pts / 1000, d.data instanceof Uint8Array ? d.data : new Uint8Array(d.data));
      });
      // (The pieces of video, on their way to the browser. A newer mpegts.js without these names: no captions, as before.)
      var mc = m._player_engine && m._player_engine._mse_controller, caps = mc && mc.appendMediaSegment ? new TsCaptions(p, m, clock) : null;
      if (caps) {
        var append = mc.appendMediaSegment;
        mc.appendMediaSegment = function (seg) {
          if (!caps.bad && seg && seg.type === 'video' && seg.data && V.player === p && p.mts === m) try { caps.take(seg.data); } catch (e) { caps.bad = true; console.warn('[captions]', e); }
          return append.apply(this, arguments);
        };
      }
    } catch (e) { console.warn('[captions] mpegts', e); }
    return r;
  };

  // ---------------------------------------------------------------- closed captions inside a raw channel (CEA-608)
  /**
   * The caption packets in a piece of video (one moof + mdat, as mpegts.js makes them; times in ms) → { list: [{ t (s),
   * b: the cc_data, from its flags on }], end: the last picture's decoding time (s) }. They come before the picture in
   * each frame, so little of it is looked at.
   */
  V.tsCaptions = function (buf, hevc) {
    var b = new Uint8Array(buf), out = { list: [], end: 0 }, n = b.length, base = 0, run = -1, at = 0;
    var u32 = function (i) { return b[i] * 16777216 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); };
    for (var i = 0; i + 8 <= n;) {
      var size = u32(i), type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (type === 'moof' || type === 'traf') { i += 8; continue; }
      if (type === 'tfdt') base = b[i + 8] ? u32(i + 12) * 4294967296 + u32(i + 16) : u32(i + 12);
      else if (type === 'trun') run = i + 12;
      else if (type === 'mdat') { at = i + 8; break; }
      if (size < 8) break;
      i += size;
    }
    if (run < 0 || !at) return out;
    var count = u32(run), t = base;
    for (var k = 0, s = run + 8; k < count && s + 16 <= at; k++, s += 16) {
      var len = u32(s + 4), pts = (t + (u32(s + 12) | 0)) / 1000, stop = Math.min(n, at + len);
      out.end = t / 1000;
      for (var q = at; q + 6 < stop;) {
        var nal = u32(q), kind = hevc ? (b[q + 4] >> 1) & 63 : b[q + 4] & 31;
        if (hevc ? kind < 32 : kind > 0 && kind < 6) break; // (the picture itself)
        if (kind === (hevc ? 39 : 6)) sei(b.subarray(q + (hevc ? 6 : 5), Math.min(stop, q + 4 + nal)), pts, out.list);
        q += 4 + nal;
      }
      at += len; t += u32(s);
    }
    return out;
  };
  /** The captions in one message beside the picture: ATSC's "GA94" ones. */
  function sei(raw, pts, list) {
    var b = new Uint8Array(raw.length), n = 0, i, zero = 0;
    for (i = 0; i < raw.length; i++) { if (zero >= 2 && raw[i] === 3) { zero = 0; continue; } zero = raw[i] ? 0 : zero + 1; b[n++] = raw[i]; } // (the 3 put in after two zeros)
    for (i = 0; i + 2 < n;) {
      var type = 0, size = 0;
      while (b[i] === 255 && i < n) { type += 255; i++; }
      type += b[i++];
      while (b[i] === 255 && i < n) { size += 255; i++; }
      size += b[i++];
      if (type === 4 && i + 10 < n && b[i] === 0xb5 && b[i + 2] === 0x31 && b[i + 3] === 0x47 && b[i + 4] === 0x41 && b[i + 5] === 0x39 && b[i + 6] === 0x34 && b[i + 7] === 3) list.push({ t: pts, b: b.subarray(i + 8, Math.min(n, i + size)) });
      i += size;
    }
  }
  /** Is anything said in it? (Channels without captions send empty ones all day.) */
  function says(x) { for (var k = 2, e = 2 + (x.b[0] & 31) * 3; k + 2 < x.b.length && k < e; k += 3) if ((x.b[k] & 6) === 4 && ((x.b[k + 1] & 127) || (x.b[k + 2] & 127))) return true; return false; }
  function TsCaptions(p, m, clock) { this.p = p; this.m = m; this.clock = clock; this.wait = []; this.dec = null; this.on = {}; this.bad = false; }
  TsCaptions.prototype.take = function (buf) {
    var self = this, codec = (this.m.mediaInfo && this.m.mediaInfo.videoCodec) || '', got = V.tsCaptions(buf, /^h[ev][vc]1/.test(codec));
    if (got.list.length) this.wait = this.wait.concat(got.list);
    if (!this.wait.length) return;
    if (!this.dec) {
      if (!this.wait.some(says)) { this.wait = []; return; }
      if (!window.Hls) {
        if (!this.asked) { this.asked = true; V.loadScript('/vendor/hls.min.js').catch(function () { self.bad = true; }); }
        if (this.wait.length > 900) this.wait = this.wait.slice(-600);
        return;
      }
      this.dec = decoder();
    }
    // (Pictures come in the order they're decoded in, captions are written in the order they're shown in: each one once
    // no earlier picture can follow.)
    var due = this.wait.filter(function (x) { return x.t <= got.end; }).sort(function (a, b) { return a.t - b.t; });
    this.wait = this.wait.filter(function (x) { return x.t > got.end; });
    due.forEach(function (x) { self.write(x); });
  };
  /** hls.js's own, without a channel of its. */
  function decoder() {
    var none = function () {}, c = Hls.DefaultConfig, T = c.timelineController;
    var d = new T({ config: c, on: none, once: none, off: none, trigger: none, levels: [] });
    d.initCea608Parsers();
    // (It makes a cue of each caption when it goes: too late for a channel a second or two ahead. What's on its screen is read instead.)
    [d.cea608Parser1, d.cea608Parser2].forEach(function (x) { x.channels.forEach(function (c) { if (c) c.outputFilter = null; }); });
    return d;
  }
  TsCaptions.prototype.write = function (x) {
    var d = this.dec, pairs = d.extractCea608Data(x.b), self = this;
    [d.cea608Parser1, d.cea608Parser2].forEach(function (parser, f) {
      if (!pairs[f].length) return;
      parser.addData(x.t, pairs[f]);
      for (var c = 1; c <= 2; c++) {
        var mem = parser.channels[c].displayedMemory, text = mem.getDisplayText().replace(/ +/g, ' '), id = 'cc' + (f * 2 + c), up = -1;
        if (text && !self.on[id]) {
          self.on[id] = true;
          // (The first is in the channel's own language; the third is Spanish, in the Americas.)
          V.liveSubsAnnounce(self.p, id, [{ kind: 'cc', lang: { cc1: V.capLangs(self.p.it)[0], cc3: V.capLangs(self.p.it)[1] }[id] || '' }], self.clock);
        }
        if (!self.on[id]) continue;
        for (var r = 0; r < mem.rows.length; r++) if (!mem.rows[r].isEmpty()) up = r;
        var tr = self.p._live && self.p._live.byPid[id];
        if (tr) addText(tr[0], x.t, text, up >= 0 && up < 7);
      }
    });
  };

  // ---------------------------------------------------------------- server conversions: subtitles copied aside
  // hls.js says where the stream's clock starts; the subtitles copied aside have the same clock (MPEG-TS, 90 kHz).
  var origHls = PP._attachHls;
  PP._attachHls = function () {
    var r = origHls.apply(this, arguments), p = this, h = this.hls;
    p._initPts = null;
    if (h && window.Hls && Hls.Events.INIT_PTS_FOUND) {
      h.on(Hls.Events.INIT_PTS_FOUND, function (e, d) {
        if (p.hls !== h || p._initPts !== null || !d) return;
        var base = d.initPTS, scale = d.timescale;
        if (base && typeof base === 'object') { scale = base.timescale; base = base.baseTime; }
        if (typeof base === 'number' && isFinite(base)) p._initPts = base / (scale || 90000);
      });
    }
    return r;
  };
  V.on('player-started', function (p) {
    var s = p.sessionInfo;
    if (!s || !p.sessionId || p.vod || p._sessSubsT) return;
    var sid = p.sessionId, from = 0, tok = p.token;
    var clock = function (pl) { return pl.video.currentTime; };
    // (Each answer checks it's still for this session: one arriving after a channel change mustn't set a timer that
    // stops the next channel's subtitles from being fetched.)
    var poll = function () {
      if (p.token !== tok || p.sessionId !== sid) return;
      V.api('/api/sessionsubs/' + sid + '?from=' + from).then(function (r) {
        if (p.token !== tok || p.sessionId !== sid) return;
        if (r.none) { p._sessSubsT = null; return; } // (this conversion has no subtitles to copy)
        (r.streams || []).forEach(function (x) { V.liveSubsAnnounce(p, x.pid, x.subs, clock); });
        var base = p._initPts;
        if (base !== null && base !== undefined) (r.packets || []).forEach(function (x) { V.liveSubsPacket(p, x.pid, x.pts - base, b64(x.data)); });
        if ((base !== null && base !== undefined) || !r.packets || !r.packets.length) from = r.next;
        p._sessSubsT = setTimeout(poll, 2000);
      }, function () { if (p.token === tok && p.sessionId === sid) p._sessSubsT = setTimeout(poll, 10000); });
    };
    p._sessSubsT = setTimeout(poll, 1000);
  });
  function b64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
})();
