/* The DVR: Record wherever a programme is seen (the guide, Live TV, On later, a channel's page, the player: a button, the
   remote's Record or red key, R on a keyboard), "Record every episode", and the Recordings page: what's being recorded
   and what's next in one line, what was recorded as pictures (a programme's episodes together), the series, and the ones
   that didn't work. The server does the recording (lib/dvr.js); Admin → DVR says who may. Recordings play like the
   server's own files, also while they're still being recorded. */
'use strict';
(function () {
  var D = V.dvr = { state: null };
  var MIN = 60e3;
  var index = { of: null, by: {}, n: 0 }; // 'channel|minute it starts' → the recording, of this profile's own (asked of every tile the guide draws)
  var byTime = function () {
    if (index.of !== D.state) {
      index = { of: D.state, by: {}, n: 0 };
      ((D.state && D.state.recs) || []).forEach(function (r) { if (!r.who && r.state !== 'failed') { index.by[r.k + '|' + Math.round(r.s / MIN)] = r; index.n++; } });
    }
    return index.by;
  };

  D.load = function () {
    if (!S.profile) return Promise.resolve(null);
    // (Which profile it's for, kept on every load: the 'me' handler below loads again only when the profile changed.
    // Set only there, it was lost on each other load, and every refresh of the profile then fetched it again.)
    var pid = S.profile.id;
    return V.api('/api/dvr').then(function (s) {
      if (s) { s.pid = pid; s.at = Date.now(); }
      D.at = Date.now();
      D.state = s;
      V.emit('dvr-state', s);
      return s;
    }).catch(function () { return null; });
  };
  /** May this profile record right now (and can the server)? */
  D.can = function (c) { return !!(D.state && D.state.can && D.state.ffmpeg) && !/^mych:/.test((c && c.u) || ''); }; // (c: this channel — one of one's own has no stream to record. 3.4.0)
  /** Show "Recordings" in menus: allowed to record, or has recordings. */
  D.visible = function () { return !!(D.state && (D.can() || (D.state.recs || []).length)); };
  var live = function (r) { return r.state === 'scheduled' || r.state === 'waiting' || r.state === 'recording' || r.state === 'saving'; };
  /** The recording of this programme (scheduled, running or made), if any. */
  D.find = function (c, p) {
    var m = Math.round(p.s / MIN), by = byTime();
    if (!index.n) return null;
    for (var i = -1; i <= 1; i++) { var r = by[c.k + '|' + (m + i)]; if (r && Math.abs(r.s - p.s) < MIN) return r; }
    return null;
  };
  // (Not one in its end padding: that programme is over, and "Record this" is for the one on now — lib/routes-p12.js.)
  D.recordingNow = function (c) {
    var recs = (D.state && D.state.recs) || [], now = Date.now();
    for (var i = 0; i < recs.length; i++) { var r = recs[i]; if (r.k === c.k && !r.who && (r.state === 'recording' || r.state === 'waiting') && r.s <= now && r.e + (r.more || 0) * MIN > now) return r; }
    return null;
  };
  var when = function (r) { return V.fmtDay(r.s) + ' ' + V.fmtClock(r.s) + '–' + V.fmtClock(r.e); };
  // (Under way, also while it waits to go on — the stream dropped, the disk is full: what's been recorded can be kept.
  // Only "Don’t record" was offered then, which deleted it without a word. 3.0.10)
  var begun = function (r) { return r.state === 'recording' || (r.state === 'waiting' && r.started > 0); };

  /** Two at once on a provider that allows one (3.2.0: found out the next day, on a page nobody had open): '' when all is well. */
  D.clashText = function (r) {
    var x = r.clash;
    if (!x) return '';
    var lim = x.limit === 1 ? V.t('one connection at a time') : V.t('{n} connections at a time', { n: x.limit });
    var by = x.with ? '“' + x.with + '”' : V.t('another programme');
    return x.from ? V.t('Only from {time}, after {other} ({limit})', { time: V.fmtClock(x.from), other: by, limit: lim }) : V.t('Can’t be recorded: {other} is recorded then ({limit})', { other: by, limit: lim });
  };
  var asProg = function (r) { return { k: r.k, s: r.s, e: r.e, t: r.t, st: r.st, ep: r.ep, d: r.d, m: r.m }; };
  /** Says what happens with it now, with Undo. */
  var lastTold = { at: 0 }; // (what the server says of it at that moment isn't said a second time)
  var told = function (r, on) {
    lastTold.at = Date.now();
    var undo = { label: V.t('Undo'), fn: function () { V.del('/api/dvr/' + r.id).then(D.load).catch(V.fail); } }; // (also what there is of it by now)
    var bad = D.clashText(r), w = V.watch && V.watch.it;
    // (Watched with the only connection there is: the recording can't have it as well. But the recording can be watched
    // while it's made, so one is enough for both. 3.2.0)
    if (on && r.state === 'waiting' && !r.started && !r.full && w && w.k === r.k) {
      V.dialog({ title: V.t('Record “{t}”', { t: r.t }), body: '<p>' + V.t('You’re watching it with the last free connection to this provider, so it can’t be recorded at the same time.') + '</p><p>' + V.t('Record it and watch the recording: it goes on in about half a minute.') + '</p>',
        actions: [{ label: V.t('Don’t record'), value: 'no' }, { label: V.t('Record and watch that'), primary: true, value: 'yes' }] }).then(function (v) {
        if (v === 'yes') D.swap(r); else V.del('/api/dvr/' + r.id).then(D.load).catch(V.fail);
      });
      return;
    }
    if (bad) return V.toast(r.t + ' — ' + bad, { error: true, ms: 12000, action: undo });
    V.toast(on && r.state === 'waiting' ? V.t('No connection is free: “{t}” is recorded as soon as there is one', { t: r.t }) : on ? V.t('Recording “{t}” until {e}', { t: r.t, e: V.fmtClock(r.e) }) : V.t('I’ll record “{t}” ·', { t: r.t }) + ' ' + when(r), { action: undo });
  };
  /** Lets go of the channel, and goes on with its recording as soon as there's something of it. */
  D.swap = function (r) {
    V.closePlayer();
    var said = V.toast(V.t('Starting the recording…'), { ms: 40000 }), n = 0;
    (function look() {
      D.load().then(function (s) {
        var x = ((s && s.recs) || []).filter(function (y) { return y.id === r.id; })[0], busy = V.watch && V.watch.it;
        if (x && x.grow >= 8 && !busy) { if (typeof said === 'function') said(); D.play(x, { startAt: Math.max(0, x.grow - 8) }); return; }
        if (x && !busy && ++n < 25) setTimeout(look, 2000);
      });
    })();
  };
  D.record = function (c, p) {
    lastTold.at = Date.now();
    return V.api('/api/dvr/record', { body: { k: c.k, s: p.s, e: p.e, t: p.t, st: p.st, ep: p.ep, d: p.d, m: p.m } }).then(function (r) {
      return D.load().then(function () { r = D.find(c, p) || r; told(r, p.s <= Date.now()); return r; });
    }).catch(V.fail);
  };
  D.recordNow = function (c) {
    lastTold.at = Date.now();
    return V.api('/api/dvr/now', { body: { k: c.k } }).then(function (r) {
      return D.load().then(function () { told(D.recordingNow(c) || r, true); });
    }).catch(V.fail);
  };
  /** Not recorded after all: at once, with Undo. (One under way is stopped, and what there is of it kept.) */
  function unrecord(r, quiet) {
    if (begun(r)) return D.stop(r);
    return V.del('/api/dvr/' + r.id).then(D.load).then(function () {
      if (!quiet) V.toast(V.t('“{t}” won’t be recorded', { t: r.t }), { action: { label: V.t('Undo'), fn: function () { V.api('/api/dvr/record', { body: asProg(r) }).then(D.load).catch(V.fail); } } });
    }).catch(V.fail);
  }
  /** Record, or not after all: one press, wherever the programme is. */
  D.toggle = function (c, p) { var r = D.find(c, p); return r && r.state !== 'done' ? unrecord(r) : D.record(c, p); };
  D.series = function (c, p) {
    return V.api('/api/dvr/series', { body: { k: c.k, t: p.t } }).then(function (r) {
      V.toast(V.t('I’ll record every “{t}” on', { t: r.t }) + ' ' + r.ch + (r.recs ? ' ' + V.t('({recs} coming up)', { recs: r.recs }) : ''), { action: { label: V.t('Undo'), fn: function () { V.del('/api/dvr/rules/' + r.id).then(D.load).catch(V.fail); } } });
      return D.load();
    }).catch(V.fail);
  };
  var ruleOf = function (k, t) { return ((D.state && D.state.rules) || []).filter(function (x) { return x.k === k && !x.who && x.t.toLowerCase() === String(t).toLowerCase(); })[0]; };
  D.endSeries = function (x) {
    return V.del('/api/dvr/rules/' + encodeURIComponent(x.id)).then(D.load).then(function () {
      V.toast(V.t('No more “{t}” will be recorded', { t: x.t }), { action: { label: V.t('Undo'), fn: function () { V.api('/api/dvr/rules/' + encodeURIComponent(x.id) + '/restore', { method: 'POST' }).then(D.load).catch(V.fail); } } });
    }).catch(V.fail);
  };
  /** Recordings taken away with one press, and back with another. */
  D.remove = function (rs) {
    var ids = rs.map(function (r) { return r.id; });
    return V.api('/api/dvr/trash', { body: { ids: ids } }).then(function (x) {
      return D.load().then(function () {
        var one = rs.every(function (r) { return tidy(r.t) === tidy(rs[0].t); }); // (a programme's, all of them)
        V.toast(one ? V.t('Removed “{n}”', { n: tidy(rs[0].t) }) + (rs.length > 1 ? ' (' + rs.length + ')' : '') : V.t('{n} removed', { n: rs.length }), x.back && x.back.length ? { action: { label: V.t('Undo'), fn: function () { V.api('/api/dvr/restore', { body: { ids: x.back } }).then(D.load).catch(V.fail); } } } : {});
      });
    }).catch(V.fail);
  };
  D.cancel = function (r) {
    if (r.state === 'done') return D.remove([r]);
    if (!begun(r) && r.state !== 'saving') return r.state === 'failed' ? V.del('/api/dvr/' + r.id).then(D.load).catch(V.fail) : unrecord(r);
    return V.confirm(V.t('Stop recording “{t}” and delete what’s been recorded?', { t: r.t }), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) return V.del('/api/dvr/' + r.id).then(D.load).catch(V.fail); });
  };
  D.stop = function (r) { return V.api('/api/dvr/' + r.id + '/stop', { method: 'POST' }).then(function () { V.toast(V.t('Stopped. The recording is being saved.')); return D.load(); }).catch(V.fail); };
  D.keep = function (r) { return V.put('/api/dvr/' + encodeURIComponent(r.id), { keep: !r.keep }).then(function (x) { V.toast(x.keep ? V.t('Kept: it won’t be deleted automatically') : V.t('It can be deleted automatically again')); return D.load(); }).catch(V.fail); };

  /** A match that runs late: on for longer than the guide says (3.4.0). */
  D.longer = function (el, r) {
    var set = function (n) { return V.put('/api/dvr/' + encodeURIComponent(r.id), { more: n }).then(function (x) { V.toast(n ? V.t('Recording “{t}” until {e}', { t: r.t, e: V.fmtClock(x.e + n * MIN) }) : V.t('It ends when the programme does')); return D.load(); }).catch(V.fail); };
    V.menu(el, [{ header: V.t('Record longer than the guide says') }].concat([0, 15, 30, 60, 120].map(function (n) { return { label: n ? V.t('{n} minutes longer', { n: n }) : V.t('Until it ends'), checked: (r.more || 0) === n, fn: function () { set(n); } }; })), { align: 'left' });
  };
  var picOf = function (r) { return r.pic ? '/api/dvr/' + r.id + '/pic' : ''; };
  /** A recording, played like the server's own files. One that's still being recorded: from its beginning, going on as it does. */
  D.itemOf = function (r) {
    var it = { k: 'rec:' + r.id, t: 'movie', n: r.t, u: 'local:dvr:' + r.id, g: V.t('Recordings'), i: picOf(r) || (V.entry(r.m) || V.entry(r.k) || {}).i || '' };
    if (r.grow) { it.growAt = D.state.at - r.grow * 1000; it.full = Math.max(r.grow, (r.e - r.started) / 1000); it.d = r.grow; } // (by this device's own clock)
    return it;
  };
  D.play = function (r, o) { V.play(D.itemOf(r), o); };
  // (Saved while it's watched: from here on it's as long as it is.)
  V.on('dvr-state', function (s) {
    var it = V.watch && V.watch.it;
    if (!it || !it.growAt || !s) return;
    var r = s.recs.filter(function (x) { return 'rec:' + x.id === it.k; })[0];
    if (r && r.state === 'done') { it.d = Math.max(1, (r.ended && r.started ? Math.min(r.ended, r.e + 10 * MIN) - r.started : r.e - r.s) / 1000); it.growAt = 0; if (V.player && V.player.it === it && V.player.sessionDuration) V.player.sessionDuration = it.d; }
  });

  // ------------------------------------------------------------ on programmes
  /** Buttons for the programme dialog (guide.js): Record is the first, where the remote starts. */
  D.progActions = function (c, p, acts) {
    if (!D.can(c) || p.e <= Date.now() || (c.t !== 'live' && c.t !== 'radio')) return;
    var on = p.s <= Date.now(), r = D.find(c, p);
    if (r && r.state === 'done') r = null;
    var b = r ? { label: begun(r) ? V.t('Stop recording') : V.t('Don’t record'), fn: function () { unrecord(r); } } : { label: on ? V.t('Record the rest') : V.t('Record'), icon: 'rec', fn: function () { D.record(c, p); } };
    if (!on && acts[0]) { acts[0].primary = false; b.primary = true; acts.unshift(b); } else acts.splice(1, 0, b);
    if (r && r.state !== 'saving') acts.splice(2, 0, { label: V.t('Record longer'), fn: function () { setTimeout(function () { var at = document.activeElement; D.longer(at && at !== document.body ? at : V.$('#view') || document.body, r); }, 60); } }); // (once the dialog has closed: beside what it was opened from)
    if (!ruleOf(c.k, p.t)) acts.splice(2, 0, { label: V.t('Record every episode'), fn: function () { D.series(c, p); } });
  };
  /** The little record button beside a programme (a channel's schedule: browse.js; On later: onlater.js). */
  D.progButton = function (c, p) {
    if (!D.can(c) || p.e <= Date.now()) return '';
    var on = D.gridMark(c, p), n = (on ? V.t('Don’t record') : V.t('Record')) + ' ' + p.t;
    return '<button class="icon-btn dvr-pb' + (on ? ' on' : '') + '" data-p="dvr" data-rk="' + V.esc(c.k) + '" data-s="' + p.s + '" data-t="' + V.esc(p.t) + '" data-on="' + (on ? 1 : 0) + '" aria-pressed="' + on + '" aria-label="' + V.esc(n) + '" title="' + (on ? V.t('Recording') : V.t('Record')) + '">' + V.icon(on ? 'rec' : 'recoff') + '</button>';
  };
  /** Buttons and the guide's tiles as they are now: which of them are recorded. */
  D.marks = function (root) {
    V.$$('.dvr-pb[data-rk]', root || document).forEach(function (b) {
      var r = D.find({ k: b.dataset.rk }, { s: +b.dataset.s }), on = !!r && r.state !== 'done', sig = on ? '1' : '0';
      if (b.getAttribute('data-on') === sig) return;
      b.setAttribute('data-on', sig);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', (on ? V.t('Don’t record') : V.t('Record')) + ' ' + b.dataset.t);
      b.title = on ? V.t('Recording') : V.t('Record');
      b.innerHTML = V.icon(on ? 'rec' : 'recoff');
    });
    V.$$('.gp[data-s]', root || document).forEach(function (g) { g.classList.toggle('rec', !!D.gridMark({ k: g.dataset.k }, { s: +g.dataset.s })); });
    var info = V.$('.g-info .g-rec'), at = document.activeElement; // (what's told of the one the remote is on)
    if (info && at && at.classList && at.classList.contains('gp')) info.outerHTML = D.gridNote({ k: at.dataset.k }, { s: +at.dataset.s });
  };
  /** Is this one recorded, or going to be? (the guide's tiles: guide.js) */
  D.gridMark = function (c, p) { var r = D.find(c, p); return !!r && r.state !== 'done'; };
  D.gridNote = function (c, p) { var on = D.gridMark(c, p); return '<span class="g-rec' + (on ? ' on' : '') + '"><i></i>' + (on ? p.s <= Date.now() ? V.t('Recording') : V.t('Will be recorded') : V.t('Red button: record')) + '</span>'; };
  D.progClick = function (c, p) { D.toggle(c, p); };
  V.on('dvr-state', function () { D.marks(); });

  /** What the remote or the mouse is on: { c, p }: a programme in the guide or a list, else what's on that channel, else what's playing. */
  var pointed = function (guide) { // (guide: only a programme in the guide, On later or Live TV — a letter is easily hit)
    var watching = V.watch && V.watch.it && !V.watch.mini && V.player && !V.player.el.hidden && V.$('#player-layer') && !V.$('#player-layer').hidden, el = document.activeElement;
    if (!watching && el && el.closest) {
      var x = el.closest(guide ? '.gp, .ol-b, .lh-c' : '.gp, .ol-b, .lh-c, [data-k]'), c = x && V.entry(x.getAttribute('data-k'));
      if (c && (c.t === 'live' || c.t === 'radio')) {
        var s = +x.getAttribute('data-s') || 0, e = +x.getAttribute('data-e') || 0, nn = V.epg.nowNext(c).now;
        var l = V.epg.listed ? V.epg.listed(c) : null, p = s && l && l.filter(function (y) { return y.s === s; })[0];
        return { c: c, p: p || (nn && (!s || nn.s === s) ? nn : null), s: s, e: e, t: x.classList.contains('gp') && V.$('b', x) ? V.$('b', x).textContent : '' };
      }
    }
    var it = V.watch && V.watch.it;
    return watching && (it.t === 'live' || it.t === 'radio') ? { c: it, now: true } : null;
  };
  /** The Record key, the red one (unless it's been given something else: Settings → Remote), R on a keyboard. */
  D.key = function (guide) {
    if (!D.can()) return false;
    var x = pointed(guide);
    if (!x || !D.can(x.c)) return false;
    var on = x.p ? x.p.s <= Date.now() : !x.s;
    if (x.now || !x.p && !x.s) { var r = D.recordingNow(x.c); if (r) D.stop(r); else D.recordNow(x.c); return true; }
    var go = function (p) { if (!p) return; if (p.e <= Date.now()) return V.toast(V.t('That’s over already')); D.toggle(x.c, p); };
    if (x.p && (on || x.p.d)) go(x.p);
    else V.epg.range([x.c.k], x.s - 60000, (x.e || x.s + 60000)).then(function (res) { go((res[x.c.k] || []).filter(function (p) { return p.s === x.s; })[0] || x.p); }, function () { go(x.p); });
    return true;
  };
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    var c = e.keyCode || e.which, k = e.key, rec = k === 'MediaRecord' || c === 416, red = k === 'ColorF0Red' || c === 403 || (typeof window.VK_RED === 'number' && c === window.VK_RED);
    if (!rec && !red && !((k === 'r' || k === 'R') && !V.typing())) return;
    var m = (V.remoteMapping && V.remoteMapping()) || {};
    if ((red && m.red) || (rec && m.rec) || document.querySelector('dialog[open], .popmenu')) return;
    if (D.key(!rec && !red)) { e.preventDefault(); e.stopPropagation(); }
  });

  // A channel's menu (long press, Menu): what's on it now, recorded.
  V.itemMenuExtras = (function (prev) {
    return function (items, it, isCh) {
      if (prev) prev(items, it, isCh);
      if (!isCh || !D.can(it)) return;
      var r = D.recordingNow(it), n = V.epg.nowNext(it).now;
      items.splice(2, 0, { label: r ? V.t('Stop recording') : n && !n.ph ? V.t('Record “{t}”', { t: n.t }) : V.t('Record this'), icon: r ? 'rec' : 'recoff', fn: function () { if (r) D.stop(r); else D.recordNow(it); } });
    };
  })(V.itemMenuExtras);

  // ------------------------------------------------------------ the player, on a channel
  /** Its Record button (player.js; where it stands: playerlayout.js), red while it records. */
  var button = function () {
    var p = V.player, it = V.watch && V.watch.it, b = p && p.host && V.$('.vz [data-a=rec]', p.host);
    if (!b) return;
    b.hidden = !(it && (it.t === 'live' || it.t === 'radio') && D.can(it));
    if (b.hidden) return;
    var on = !!D.recordingNow(it), n = on ? V.t('Stop recording') : V.t('Record this');
    if (b.getAttribute('data-on') === String(on)) return;
    b.setAttribute('data-on', on);
    b.innerHTML = V.icon(on ? 'rec' : 'recoff');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', n); b.title = n; b.setAttribute('data-n', n);
  };
  D.press = function () { var it = V.watch && V.watch.it; if (!it) return; var r = D.recordingNow(it); if (r) D.stop(r); else D.recordNow(it); };
  V.on('playing', button);
  V.on('dvr-state', button);
  V.on('epg', button);
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      var it = p.it;
      if (!it || (it.t !== 'live' && it.t !== 'radio') || !D.can(it)) return;
      var r = D.recordingNow(it);
      main.push({ icon: 'rec', label: r ? V.t('Stop recording') : V.t('Record this'), value: r ? '● ' + (r.state === 'waiting' ? V.t('Waiting') : V.t('On')) : '', fn: function () { if (r) D.stop(r); else D.recordNow(it); } });
    };
  })(V.playerMenuExtras);

  // ------------------------------------------------------------ the Recordings page
  var seen = function (r) { var p = V.progressOf('rec:' + r.id); return !!(p && p.w); };
  var partOf = function (r) { var p = V.progressOf('rec:' + r.id); return V.midway(p) && p.d ? V.clamp(p.p / p.d, 0, 1) : 0; };
  var lenOf = function (r) { return (r.cut && r.ended && r.started ? r.ended - r.started : r.e - r.s) / 1000; };
  var tidy = function (t) { return String(t || '').replace(/^\s*(live|new)\s*:\s*/i, ''); };
  /** Made in the last three days and not looked at yet, this profile's own (Home's "Right now": rightnow.js). */
  D.fresh = function () { return ((D.state && D.state.recs) || []).filter(function (r) { return r.state === 'done' && !r.who && (r.ended || r.e) > Date.now() - 3 * 86400e3 && !seen(r) && !partOf(r); }).sort(function (a, b) { return b.s - a.s; }); };
  /** What was recorded, a programme's together: [{ id, t, items (newest first), at }], the last recorded first. */
  D.groups = function (recs) {
    var by = {}, out = [];
    recs.filter(function (r) { return r.state === 'done'; }).sort(function (a, b) { return b.s - a.s; }).forEach(function (r) {
      var id = V.norm(tidy(r.t)) + (r.who ? '|' + r.who : ''), g = by['$' + id];
      if (!g) { g = by['$' + id] = { id: id, t: tidy(r.t), who: r.who, items: [], at: r.s }; out.push(g); }
      g.items.push(r);
    });
    return out;
  };
  /** The one to watch next of a programme's recordings: half watched, else the oldest not seen, else the newest. */
  D.nextOf = function (g) {
    var part = g.items.filter(function (r) { return partOf(r); })[0], fresh = g.items.filter(function (r) { return !seen(r); });
    return part || fresh[fresh.length - 1] || g.items[0];
  };
  /** The picture of the title it is, when that's one of ours: the film the guide's was found to be, or a series (a film, when it's as long as one) of that very name. */
  var known = { stamp: '', asked: {}, by: {} };
  var low = function (t) { return tidy(t).toLowerCase(); };
  D.artwork = function (r) {
    var film = r.m && V.entry(r.m);
    if (film) return film.i || '';
    var stamp = S.catalogStamp + '|' + (S.items || []).length, n = low(r.t);
    // (All that's listed at once, in one look through the catalogue — a hundred thousand titles, and a TV.)
    if (known.stamp !== stamp || !known.asked['$' + n]) {
      known = { stamp: stamp, asked: {}, by: {} };
      known.asked['$' + n] = 1;
      ((D.state && D.state.recs) || []).forEach(function (x) { known.asked['$' + low(x.t)] = 1; });
      for (var i = 0, l = S.items || []; i < l.length; i++) {
        var it = l[i];
        if ((it.t !== 'show' && it.t !== 'movie') || !it.i || !it.n) continue;
        var k = it.n.toLowerCase();
        if (known.asked['$' + k] !== 1) continue;
        k = (it.t === 'show' ? '$' : '#') + k;
        if (!known.by[k] || (it.fm || 0) > (known.by[k].fm || 0)) known.by[k] = it;
      }
    }
    var hit = known.by['$' + n] || (r.e - r.s >= 75 * MIN && !r.ep ? known.by['#' + n] : null);
    return hit ? hit.i : '';
  };
  // (own: out of the recording itself — which episode it was; else the title's picture, that anybody knows; else the channel's logo.)
  var artOf = function (r, cls, own) {
    var pic = picOf(r), art = own && pic ? '' : D.artwork(r), c = V.entry(r.k);
    return art ? V.art(art, r.t, cls + ' sv-up') : pic ? V.art(pic, r.t, cls) : V.art(c && c.i, (c && c.n) || r.ch || r.t, cls + ' sv-logo');
  };
  var chan = function (r) { return r.ch || (V.entry(r.k) || {}).n || ''; };
  var stateLine = function (r) { var x = partOf(r); return seen(r) ? V.t('Watched') : x ? V.fmtLeft(lenOf(r) * (1 - x)) : ''; };
  var pct = function (r) { return Math.round(V.clamp((Date.now() - r.s) / (r.e - r.s), 0, 1) * 1000) / 10; };
  var X = function (d, id, label, icon) { return '<button class="icon-btn sm" data-d="' + d + '" data-id="' + V.esc(id) + '" aria-label="' + V.esc(label) + '" title="' + V.esc(label) + '">' + V.icon(icon) + '</button>'; };

  /** Being recorded, or coming up: a tile; a press plays it (or tells about it), Stop or the cross beside it. */
  var tile = function (r) {
    var on = r.state !== 'scheduled' && !(r.state === 'waiting' && r.s > Date.now()), bad = D.clashText(r), t = tidy(r.t);
    var sub = !on ? '<b class="num sv-w">' + V.esc((V.fmtDay(r.s) === V.t('Today') ? '' : V.fmtDay(r.s) + ' ') + V.fmtClock(r.s)) + '</b> ' + V.esc(chan(r)) + (r.rule ? ' ' + V.icon('refresh', 'tiny') : '')
      : r.state === 'saving' ? V.t('Saving…') : r.state === 'waiting' ? '' : '<span class="dvr-dot"></span> ' + V.esc(chan(r)) + ' · ' + V.esc(r.e + (r.more || 0) * MIN > Date.now() ? V.fmtLeft((r.e + (r.more || 0) * MIN - Date.now()) / 1000) : V.t('Nearly done'));
    var err = r.full ? V.tm(r.err) : r.state === 'waiting' ? (r.err && !/^Waiting/.test(r.err) ? V.t('Trying again: {why}', { why: V.tm(r.err) }) : V.t('Waiting for a free connection')) : bad;
    return '<li class="sv-t s-' + r.state + (bad && r.again ? ' sv-two' : '') + '" data-more="' + (r.more || 0) + '"><button class="sv-tb" data-d="' + (on ? 'watch' : 'about') + '" data-id="' + V.esc(r.id) + '">' + (on && r.grow ? '<span class="sv-ti">' + artOf(r, 'art') + V.icon('play') + '</span>' : '<span class="sv-ti">' + artOf(r, 'art') + '</span>') +
      '<span class="sv-m"><b class="truncate">' + V.esc(t) + (r.st ? ' <span class="dim">' + V.esc(r.st) + '</span>' : '') + '</b><span class="truncate dim">' + (r.who ? V.esc(r.who) + ' · ' : '') + sub + '</span>' + (err ? '<span class="sv-err">' + V.esc(err) + '</span>' : '') +
      (r.state === 'recording' ? '<span class="bar"><i style="width:' + pct(r) + '%"></i></span>' : '') + '</span></button>' +
      (r.state === 'recording' ? '<button class="icon-btn sm" data-d="longer" data-id="' + V.esc(r.id) + '" aria-haspopup="menu" aria-label="' + V.esc(V.t('Record longer') + ' ' + t) + '" title="' + V.t('Record longer') + '">' + V.icon('clock') + '</button>' : '') +
      (r.state === 'recording' || (r.state === 'waiting' && r.started) ? '<button class="btn sm" data-d="stop" data-id="' + V.esc(r.id) + '">' + V.t('Stop') + '</button>' : r.state === 'saving' || V.tvMode ? '' : X('del', r.id, V.t('Don’t record') + ' ' + t, 'x')) +
      (bad && r.again ? '<button class="btn sm sv-again" data-d="again" data-id="' + V.esc(r.id) + '">' + V.icon('swap') + ' ' + V.t('{when} instead', { when: V.esc(V.fmtDay(r.again.s) + ' ' + V.fmtClock(r.again.s)) }) + '</button>' : '') + '</li>';
  };
  /** Recorded: a programme as one picture. */
  var card = function (g, edit) {
    var r = D.nextOf(g), n = g.items.length, fresh = g.items.filter(function (x) { return !seen(x); }).length, x = n === 1 ? partOf(r) : 0;
    var sub = n > 1 ? V.tn(n, '{n} recording', '{n} recordings') + (fresh && fresh < n ? ' · ' + V.t('{n} not seen', { n: fresh }) : !fresh ? ' · ' + V.t('Watched') : '') : [stateLine(r), r.miss ? V.t('{n} min missing', { n: r.miss }) : '', V.fmtDay(r.s), chan(r)].filter(Boolean).join(' · ');
    return '<li class="sv-c' + (n > 1 ? ' many' : '') + (fresh ? '' : ' seen') + '"><button class="sv-cb" data-d="' + (edit ? 'rm' : n > 1 ? 'open' : 'play') + '" data-g="' + V.esc(g.id) + '" data-id="' + V.esc(r.id) + '" aria-label="' + V.esc((edit ? V.t('Remove') + ' ' : n > 1 ? '' : V.t('Play') + ' ') + g.t + ', ' + sub) + '">' +
      '<span class="sv-pic">' + artOf(r, 'art') + (n > 1 ? '<span class="sv-n num">' + n + '</span>' : '<span class="sv-len num">' + V.esc(V.fmtLen(lenOf(r))) + '</span>') + (g.items.some(function (y) { return y.keep; }) ? '<span class="sv-k">' + V.icon('bookmark') + '</span>' : '') +
      (edit ? '<span class="sv-rm">' + V.icon('trash') + '</span>' : n > 1 ? '' : '<span class="sv-go">' + V.icon('play') + '</span>') + (x ? '<span class="bar"><i style="width:' + Math.round(x * 100) + '%"></i></span>' : '') + '</span>' +
      '<b class="truncate">' + V.esc(g.t) + '</b><small class="truncate dim">' + (g.who ? V.esc(g.who) + ' · ' : '') + V.esc(sub) + '</small></button></li>';
  };
  /** One of a programme's recordings, on that programme's own page. */
  var rowOf = function (r) {
    var name = r.st || r.ep || V.fmtDay(r.s) + ' ' + V.fmtClock(r.s), x = partOf(r), st = stateLine(r);
    var meta = [r.st && r.ep ? r.ep : '', r.st || r.ep ? V.fmtDay(r.s) + ' ' + V.fmtClock(r.s) : '', chan(r), V.fmtLen(lenOf(r)), r.size ? V.fmtSize(r.size) : '', r.drops ? V.t('the stream dropped {count}', { count: V.plural(r.drops, 'time') }) : ''].filter(Boolean).join(' · '), miss = r.miss ? V.t('{n} min missing', { n: r.miss }) : '';
    return '<li class="sv-e' + (seen(r) ? ' seen' : '') + '"><button class="sv-eb" data-d="play" data-id="' + V.esc(r.id) + '" aria-label="' + V.t('Play') + ' ' + V.esc(name) + '"><span class="sv-pic">' + artOf(r, 'art', true) + '<span class="sv-go">' + V.icon('play') + '</span>' + (x ? '<span class="bar"><i style="width:' + Math.round(x * 100) + '%"></i></span>' : '') + '</span>' +
      '<span class="sv-m"><b>' + V.esc(name) + '</b><span class="dim">' + (st ? '<b class="sv-st">' + V.esc(st) + '</b> · ' : '') + V.esc(meta) + '</span>' + (miss ? '<span class="sv-err">' + V.esc(miss) + '</span>' : '') + (r.d ? '<span class="dim clamp2 sv-d">' + V.esc(r.d) + '</span>' : '') + '</span></button>' +
      '<span class="sv-ea"><button class="icon-btn sm' + (r.keep ? ' on' : '') + '" data-d="keep" data-id="' + V.esc(r.id) + '" aria-pressed="' + !!r.keep + '" aria-label="' + V.t('Keep (never delete automatically)') + '" title="' + (r.keep ? V.t('Kept') : V.t('Keep')) + '">' + V.icon('bookmark') + '</button>' + X('del', r.id, V.t('Delete') + ' ' + name, 'trash') + '</span></li>';
  };
  var ruleTile = function (x) {
    var nx = ((D.state && D.state.recs) || []).filter(function (r) { return r.rule === x.id && r.state === 'scheduled'; }).sort(function (a, b) { return a.s - b.s; })[0], c = V.entry(x.k);
    return '<li class="sv-t"><button class="sv-tb" data-d="rule" data-id="' + V.esc(x.id) + '" aria-haspopup="menu"><span class="sv-ti">' + V.art(c && c.i, (c && c.n) || x.ch, 'art sv-logo') + '</span><span class="sv-m"><b class="truncate">' + V.esc(x.t) + '</b><span class="truncate dim">' + V.esc([x.who, x.ch, x.keepN ? (x.keepN === 1 ? V.t('the latest one') : V.t('the latest {n}', { n: x.keepN })) : ''].filter(Boolean).join(' · ')) + '</span>' +
      '<span class="truncate dim">' + (nx ? V.t('Next: {when}', { when: V.fmtDay(nx.s) + ' ' + V.fmtClock(nx.s) }) : V.t('Nothing in the guide yet')) + '</span></span>' + V.icon('dots') + '</button></li>';
  };
  var badTile = function (r) {
    return '<li class="sv-t s-failed"><span class="sv-tb"><span class="sv-ti">' + artOf(r, 'art') + '</span><span class="sv-m"><b class="truncate">' + V.esc(tidy(r.t)) + '</b><span class="truncate dim">' + V.esc([r.who, V.fmtDay(r.s) + ' ' + V.fmtClock(r.s), chan(r)].filter(Boolean).join(' · ')) + '</span><span class="sv-err">' + V.esc(V.tm(r.err) || V.t('Didn’t work')) + '</span>' +
      (r.again ? '<button class="btn sm sv-again" data-d="again" data-id="' + V.esc(r.id) + '">' + V.icon('recoff') + ' ' + V.t('Record it {when}', { when: V.esc(V.fmtDay(r.again.s) + ' ' + V.fmtClock(r.again.s)) }) + '</button>' : '') + '</span></span>' + X('del', r.id, V.t('Remove') + ' ' + r.t, 'x') + '</li>';
  };
  /** Bytes and hours left, in words. */
  var roomText = function (s) {
    var x = s.space, n = s.recs.filter(function (r) { return r.state === 'done'; }).length, out = [];
    if (n) out.push(V.plural(n, 'recording'));
    if (x && x.used) out.push(V.fmtSize(x.used));
    if (x && x.hours >= 0) out.push(x.limited ? V.t('the oldest go when it’s full: room for about {n} h more', { n: Math.floor(x.hours) }) : x.hours > 500 ? V.t('plenty of room') : V.t('room for about {n} h more', { n: Math.floor(x.hours) }));
    var t = out.join(' · ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  /** Its choices: on a computer the right button, a long press, a remote's Menu key; and Edit takes away. */
  var menuOf = function (el, r) {
    V.menu(el, [
      { header: r.t },
      { label: partOf(r) ? V.t('Resume') : V.t('Play'), icon: 'play', fn: function () { D.play(r); } },
      partOf(r) ? { label: V.t('From the start'), icon: 'restart', fn: function () { D.play(r, { startAt: 0 }); } } : null,
      { label: r.keep ? V.t('Can be deleted automatically') : V.t('Keep (never delete automatically)'), icon: 'bookmark', fn: function () { D.keep(r); } },
      D.can() && !ruleOf(r.k, r.t) && !r.m && !r.who ? { label: V.t('Record every episode'), icon: 'refresh', fn: function () { D.series({ k: r.k }, r); } } : null,
      V.entry(r.k) ? { label: V.t('Channel page'), icon: 'tv', fn: function () { V.router.go('#/channel/' + encodeURIComponent(r.k)); } } : null,
      { sep: true },
      { label: V.t('Delete'), icon: 'trash', danger: true, fn: function () { D.remove([r]); } },
    ], { align: 'left' });
  };
  var KEEPS = [0, 1, 3, 5, 10, 20];
  var ruleMenu = function (el, x) {
    // "Keep the latest N": older episodes of that series go as new ones are recorded (ones marked "keep" stay).
    var set = function (n) {
      var have = (D.state.recs || []).filter(function (r) { return r.rule === x.id && r.state === 'done' && !r.keep; }).length;
      var go = function () { return V.put('/api/dvr/rules/' + encodeURIComponent(x.id), { keepN: n }).then(D.load).then(function () { V.toast(n === 1 ? V.t('Only the latest one will be kept') : n ? V.t('Only the latest {n} will be kept', { n: n }) : V.t('Every episode will be kept')); }).catch(V.fail); };
      // (It deletes recordings straight away when there are already more than that: ask first.)
      if (n && have > n) V.confirm((n === 1 ? V.t('Keep only the latest one of “{x}”?', { x: x.t }) : V.t('Keep only the latest {n} of “{x}”?', { n: n, x: x.t })) + ' ' + // (3.0.10: "the latest 1 of")
        V.tn(have - n, '{count} will be deleted now.', '{count} will be deleted now.', { count: V.plural(have - n, 'older recording') }) + ' ' + V.t('Ones marked “keep” stay.'), { ok: V.t('Delete the older ones'), danger: true }).then(function (ok) { if (ok) go(); });
      else go();
    };
    V.menu(el, [{ header: x.t }].concat(KEEPS.map(function (n) { return { label: n ? n === 1 ? V.t('Keep the latest one') : V.t('Keep the latest {n}', { n: n }) : V.t('Keep every episode'), checked: (+x.keepN || 0) === n, fn: function () { set(n); } }; }), [
      { sep: true },
      { label: V.t('Stop recording every episode'), icon: 'x', danger: true, fn: function () { D.endSeries(x); } },
    ]), { align: 'left' });
  };

  V.route('recordings', function (view, rt) {
    var of = rt.q.get('of'), body, edit = false, all = {}, last = '', first = true, t0 = Date.now(), again = {};
    view.innerHTML = '<div class="sv"><div class="spinner"></div></div>';
    body = V.$('.sv', view);
    var find = function (id) { return ((D.state && D.state.recs) || []).filter(function (x) { return x.id === id; })[0]; };
    var sec = function (cls, title, n, inner, more) { return '<section class="sv-s ' + cls + '"><div class="sv-sh"><h2>' + title + (n ? ' <span class="dim num">' + n + '</span>' : '') + '</h2>' + (more || '') + '</div>' + inner + '</section>'; };
    /** One that didn't work, or won't, and is on again soon: offered there. (Looked for once each.) */
    var lookAgain = function (bad) {
      var ks = [];
      bad.forEach(function (r) { if (again[r.id] === undefined && !r.who && V.entry(r.k)) { again[r.id] = null; if (ks.indexOf(r.k) < 0) ks.push(r.k); } });
      if (!ks.length || !D.can()) return;
      V.epg.range(ks.slice(0, 20), Date.now(), Date.now() + 3 * 86400e3).then(function (res) {
        var any = false;
        bad.forEach(function (r) { var p = (res[r.k] || []).filter(function (x) { return x.s > Math.max(Date.now(), r.state === 'failed' ? 0 : r.e) && V.norm(x.t) === V.norm(r.t) && (!r.st || x.st === r.st) && !D.find({ k: r.k }, x); })[0]; if (p && again[r.id] === null) { again[r.id] = p; any = true; } });
        if (any && document.documentElement.contains(view)) draw();
      }, function () {});
    };
    var main = function (s) {
      var recs = s.recs, now = Date.now(), MANY = window.innerWidth > 1180 ? 3 : 2;
      var on = recs.filter(function (r) { return r.state === 'recording' || r.state === 'saving' || (r.state === 'waiting' && r.s <= now); }).sort(function (a, b) { return a.s - b.s; });
      var next = recs.filter(function (r) { return (r.state === 'scheduled' || r.state === 'waiting') && on.indexOf(r) < 0; }).sort(function (a, b) { return a.s - b.s; });
      var bad = recs.filter(function (r) { return r.state === 'failed'; }).sort(function (a, b) { return b.s - a.s; }), gs = D.groups(recs), seenOnes = recs.filter(function (r) { return r.state === 'done' && seen(r) && !r.keep && !r.who; });
      var lost = bad.concat(next.filter(function (r) { return r.clash; }));
      lost.forEach(function (r) { r.again = again[r.id] || null; });
      if (lost.length) setTimeout(function () { lookAgain(lost); }, 0);
      var note = !s.can ? '<p class="note">' + V.icon('info') + ' <span>' + (s.access === 'off' ? V.t('Recording is turned off') : V.t('Only priority profiles can record')) + (S.profile.admin ? ' ' + V.t('(<a href="#/admin/dvr">Admin → DVR</a>).') : V.t('. Your recordings stay here to watch.')) + '</span></p>'
        : !s.ffmpeg ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('Recording needs ffmpeg on the server.') + '</span></p>'
        : s.space && s.space.short ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('There isn’t room for all that’s coming up: about {n} h too much. Delete some you’ve seen.', { n: s.space.short }) + '</span></p>' : '';
      // (Those that won't be whole are shown, however far ahead: they can still be put right.)
      // (And a programme that comes every half hour once, until all are asked for.)
      var had = {}, once1 = next.filter(function (r) { var n = '$' + r.k + V.norm(r.t); return had[n] ? false : (had[n] = 1); });
      // (What's being recorded and what's next stand in one row, so that what there is to watch isn't pushed off the screen.)
      var fill = Math.max(1, MANY * Math.ceil((on.length + 1) / MANY) - on.length), shown = all.next ? next : once1.slice(0, fill).concat(once1.slice(fill).filter(function (r) { return r.clash; }).slice(0, MANY === 2 ? 1 : 3)), hidden = next.length - shown.length;
      var unseen = next.filter(function (r) { return r.clash && shown.indexOf(r) < 0; }).length;
      var more = hidden > 0 || all.next && next.length > fill ? '<button class="btn sm ghost" data-d="more">' + (all.next ? V.t('Fewer') : V.t('Show all')) + '</button>' + (unseen ? '<span class="sv-err">' + V.tn(unseen, '{n} more won’t be whole', '{n} more won’t be whole') + '</span>' : '') : '';
      var tools = (gs.length ? (edit && seenOnes.length ? '<button class="btn" data-d="seen">' + V.icon('trash') + ' ' + V.deleteSeen(seenOnes.length) + '</button>' : '') + '<button class="btn' + (edit ? ' primary' : '') + '" data-d="edit" aria-pressed="' + edit + '">' + V.icon(edit ? 'check' : 'edit') + ' ' + (edit ? V.t('Done') : V.t('Edit')) + '</button>' : '') +
        (s.can ? '<a class="btn sv-big" href="#/onlater">' + V.icon('bell') + ' ' + V.t('On later') + '</a><a class="btn" href="#/guide">' + V.icon('clock') + ' ' + V.t('TV guide') + '</a>' : '');
      var nothing = !gs.length && !on.length && !next.length;
      return '<header class="page-h sv-h"><div><h1>' + V.t('Recordings') + '</h1><p class="dim sv-room">' + V.esc(roomText(s)) + '</p></div><div class="page-tools">' + (nothing ? '' : tools) + '</div></header>' + note +
        (on.length || next.length ? sec('sv-next', !next.length ? V.t('Recording now') : on.length ? V.t('Now and next') : V.t('Coming up'), next.length > shown.length ? on.length + next.length : 0, '<ul class="sv-g">' + on.concat(shown).map(tile).join('') + '</ul>', more) : '') +
        (gs.length ? sec('sv-made', V.t('Recorded'), 0, '<ul class="sv-grid' + (edit ? ' edit' : '') + '">' + gs.map(function (g) { return card(g, edit); }).join('') + '</ul>') : '') +
        (nothing ? V.empty(V.t('No recordings yet'), s.can ? V.t('Press {icon} on a programme in the guide, in On later or while you watch a channel. It’s kept here to watch when you like.', { icon: V.icon('recoff', 'tiny') }) : '', s.can ? '<div class="btn-row empty-acts"><a class="btn primary" href="#/guide">' + V.t('TV guide') + '</a><a class="btn" href="#/onlater">' + V.t('On later: films and sport') + '</a></div>' : '', 'rec') : '') +
        (s.rules.length ? sec('sv-rules', V.t('Every episode of'), 0, '<ul class="sv-g">' + s.rules.map(ruleTile).join('') + '</ul>') : '') +
        (bad.length ? sec('sv-bad', V.t('Didn’t work'), 0, '<ul class="sv-g">' + bad.map(badTile).join('') + '</ul>') : '');
    };
    /** A programme's recordings: the next one to watch on top, all of them under it. */
    var group = function (s) {
      var g = D.groups(s.recs).filter(function (x) { return x.id === of; })[0];
      if (!g) return null;
      var nx = D.nextOf(g), k = g.items[0].k, rule = !g.who && ruleOf(k, g.items[0].t), seenOnes = g.items.filter(function (r) { return seen(r) && !r.keep; }), nn = nx.st || nx.ep || '';
      return '<header class="page-h sv-h"><div>' + V.savedBack('#/recordings', V.t('Recordings')) + '<h1>' + V.esc(g.t) + '</h1><p class="dim sv-room">' + V.esc([V.plural(g.items.length, 'recording'), V.fmtSize(g.items.reduce(function (a, r) { return a + (r.size || 0); }, 0)), chan(g.items[0])].join(' · ')) + '</p></div>' +
        '<div class="page-tools"><button class="btn primary" data-d="play" data-id="' + V.esc(nx.id) + '">' + V.icon('play') + ' <span class="truncate">' + (partOf(nx) ? V.t('Resume') : V.t('Play')) + (nn ? ' ' + V.esc(nn) : '') + '</span></button>' +
        (seenOnes.length ? '<button class="btn" data-d="seen">' + V.icon('trash') + ' ' + V.deleteSeen(seenOnes.length) + '</button>' : '') +
        (rule ? '<button class="btn" data-d="rule" data-id="' + V.esc(rule.id) + '" aria-haspopup="menu">' + V.icon('check') + ' ' + V.t('Every episode') + '</button>' : D.can() && !g.who && !g.items[0].m && V.entry(k) ? '<button class="btn" data-d="every" data-id="' + V.esc(g.items[0].id) + '">' + V.icon('refresh') + ' ' + V.t('Record every episode') + '</button>' : '') + '</div></header>' +
        '<ul class="sv-list">' + g.items.map(rowOf).join('') + '</ul>';
    };
    var draw = function () {
      var s = D.state;
      if (!s) { body.innerHTML = V.failed({ message: V.t('Couldn’t load your recordings. Check the connection.') }); last = ''; return; }
      var html = of ? group(s) : main(s);
      if (html === null) { V.router.go('#/recordings', true); return; } // (its last one was taken away)
      // (Drawn again only when something is different: how far along they are moves on by itself.)
      var sig = html.replace(/<i style="width:[\d.]+%">/g, '').replace(/(\d+ h )?\d+ min left/g, '');
      if (sig === last) { V.$$('.s-recording .bar i', body).forEach(function (i) { var r = find(i.parentNode.parentNode.parentNode.dataset.id); if (r) i.style.width = pct(r) + '%'; }); return; }
      last = sig;
      // (The focus stays on the same button, or on the one that took its place, so a remote isn't thrown back to the top.)
      var ae = document.activeElement, keep = ae && body.contains(ae) ? { d: ae.dataset.d, id: ae.dataset.id, g: ae.dataset.g, li: ae.closest('li') } : null;
      if (keep && keep.li) { keep.cls = keep.li.className.split(' ')[0]; keep.i = V.$$('.' + keep.cls, body).indexOf(keep.li); } else if (keep) keep.i = V.$$('a[href], button', body).indexOf(ae);
      var y = window.pageYOffset;
      body.innerHTML = html;
      if (keep) {
        var bs = V.$$('a[href], button', body), same = bs.filter(function (b) { return b.dataset.d === keep.d && (keep.g ? b.dataset.g === keep.g : b.dataset.id === keep.id); })[0], lis = keep.cls ? V.$$('.' + keep.cls, body) : [];
        var li = lis[Math.min(keep.i, lis.length - 1)], f = same || (li && (V.$('[data-d="' + keep.d + '"]', li) || V.$('button', li))) || (!keep.cls && bs[Math.min(keep.i, bs.length - 1)]) || V.$('.sv-cb', body) || bs[0];
        if (f) { f.focus({ preventScroll: true }); window.scrollTo(0, y); if (!same && f.scrollIntoView && li) { var q = f.getBoundingClientRect(); if (q.top < 90 || q.bottom > window.innerHeight) f.scrollIntoView({ block: 'center' }); } }
      } else if (first && V.tvMode && !((V.pressedAt || 0) > t0)) { var ff = V.$('.sv-cb', body) || V.$('.sv-eb', body) || V.$('.sv-tb, .empty-acts .btn', body); if (ff) setTimeout(function () { if (!((V.pressedAt || 0) > t0)) ff.focus({ preventScroll: true }); }, 30); }
      first = false;
    };
    var busy = false; // (one change at a time: a double click doesn't send it twice)
    var done = function () { busy = false; draw(); };
    var once = function (pr) { busy = true; Promise.resolve(pr).then(done, done); };
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-d]');
      if (!b || !D.state || busy) return;
      var a = b.dataset.d, id = b.dataset.id, r = find(id), g = b.dataset.g !== undefined ? D.groups(D.state.recs).filter(function (x) { return x.id === b.dataset.g; })[0] : null;
      if (a === 'edit') { edit = !edit; draw(); return; }
      if (a === 'more') { all.next = !all.next; draw(); return; }
      if (a === 'open') { V.router.go('#/recordings?of=' + encodeURIComponent(b.dataset.g)); return; }
      if (a === 'rm' && g) { var free = g.items.filter(function (x) { return !x.keep; }); once(D.remove(free.length ? free : g.items)); return; }
      if (a === 'seen') { once(D.remove((of ? D.groups(D.state.recs).filter(function (x) { return x.id === of; })[0].items : D.state.recs).filter(function (x) { return x.state === 'done' && seen(x) && !x.keep && (of || !x.who); }))); return; }
      if (a === 'rule') { var x = D.state.rules.filter(function (y) { return y.id === id; })[0]; if (x) ruleMenu(b, x); return; }
      if (!r) return;
      if (a === 'play') D.play(r);
      else if (a === 'watch') { if (r.grow) D.play(r); else if (r.state === 'saving') V.toast(V.t('It’s being saved. Try again in a moment.')); else if (V.entry(r.k)) V.play(V.entry(r.k)); }
      else if (a === 'about') { var c = V.entry(r.k); if (c) { if (V.openLater) V.openLater(c, asProg(r)); else V.programmeDialog(c, r); } else once(unrecord(r)); }
      else if (a === 'longer') D.longer(b, r);
      else if (a === 'stop') once(D.stop(r));
      else if (a === 'del') once(D.cancel(r));
      else if (a === 'keep') once(D.keep(r));
      else if (a === 'every') once(D.series({ k: r.k }, r));
      else if (a === 'again' && again[id]) { var p = again[id]; again[id] = undefined; once(V.del('/api/dvr/' + id).then(function () { return D.record({ k: r.k }, p); })); }
    });
    var opts = function (el) { var r = el && find(el.dataset.id); if (r && r.state === 'done') { menuOf(el, r); return true; } return false; };
    body.addEventListener('contextmenu', function (e) { var el = e.target.closest('.sv-cb, .sv-eb'); if (el && !edit && opts(el)) e.preventDefault(); });
    body.addEventListener('keydown', function (e) {
      if (e.key === 'ContextMenu' || e.key === 'Info' || e.keyCode === 93 || e.keyCode === 457) { var el = e.target.closest('.sv-cb, .sv-eb'); if (el && !edit && opts(el)) { e.preventDefault(); e.stopPropagation(); } return; }
      // (Back on a remote, or Escape: Edit closes, and not the page.)
      if (edit && (e.key === 'Escape' || e.key === 'Esc' || e.key === 'GoBack' || e.key === 'BrowserBack' || e.keyCode === 10009 || e.keyCode === 461)) { edit = false; draw(); e.preventDefault(); e.stopPropagation(); }
    });
    if (D.state && D.state.pid === S.profile.id) draw(); // (what's known already, at once)
    D.load().then(draw);
    // While something records or is saved, keep it current; and redraw whenever the recordings change (a recording
    // finished or failed while the page is open).
    var there = function () { return document.documentElement.contains(view); };
    var offs = [V.on('dvr-state', function () { if (there() && !busy) draw(); }), V.on('progress', function (k) { if (there() && String(k).indexOf('rec:') === 0 && !(V.watch && V.watch.it && !V.watch.mini)) draw(); })];
    var t = setInterval(function () { if (!there()) { stop(); return; } if (!document.hidden && D.state && D.state.recs.some(live)) D.load(); }, 15000);
    var stop = function () { clearInterval(t); offs.forEach(function (f) { if (typeof f === 'function') f(); }); };
    V.pageCleanup = stop;
  });

  // ------------------------------------------------------------ Admin → DVR
  (V.adminExtraTabs = V.adminExtraTabs || []).push(['dvr', 'DVR', 'playback']);
  V.adminTabs.dvr = function (body) {
    body.innerHTML = '<div class="spinner"></div>';
    var last = null; // (what the server has now)
    var draw = function (a) {
      last = a;
      var c = a.config, u = a.usage;
      var opt = function (v, label, hint) { return '<label class="check"><input type="radio" name="dvr-access" value="' + v + '"' + (c.access === v ? ' checked' : '') + '><span><b>' + label + '</b> — ' + hint + '</span></label>'; };
      body.innerHTML = '<section class="card-sec"><h2>' + V.t('Who can record') + '</h2>' + (!a.ffmpeg ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('Recording needs ffmpeg on the server (the Docker image includes it).') + '</span></p>' : '') +
        opt('everyone', V.t('Everyone'), V.t('Every profile can record from the guide and the player.')) + opt('priority', V.t('Priority profiles only'), V.t('Priority profiles and admins can record; others can still watch what they recorded before.')) + opt('off', V.t('Nobody'), V.t('Recording is off. Recordings already made can still be watched.')) +
        '<p class="dim small">' + V.t('A recording uses one connection to the channel’s provider while it runs, like someone watching. Nobody can take it over; when no connection is free it waits.') + '</p></section>' +
        '<section class="card-sec"><h2>' + V.t('Storage') + '</h2><dl class="kv"><dt>' + V.t('Recordings') + '</dt><dd>' + V.plural(u.count, 'recording') + ' · ' + V.fmtSize(u.bytes) + '</dd><dt>' + V.t('Free space') + '</dt><dd>' + V.fmtSize(u.free) + '</dd><dt>' + V.t('Now') + '</dt><dd>' + (a.running ? V.t('{count} running', { count: V.plural(a.running, 'recording') }) : V.t('Nothing recording')) + (a.scheduled ? ' ' + V.t('· {scheduled} coming up', { scheduled: a.scheduled }) : '') + '</dd></dl>' +
        '<label class="field"><span>' + V.t('Folder on the server') + '</span><input class="input" data-dvr="dir" value="' + V.esc(c.dir) + '" placeholder="' + V.esc(a.defaultDir) + '"><small class="dim">' + V.t('Empty: in the data folder. With Docker, a folder you mounted (for example /media/recordings).') + '</small></label><div class="grid2">' +
        '<label class="field"><span>' + V.t('Keep recordings for') + '</span><select class="input" data-dvr="keepDays">' + [[0, V.t('Until deleted')], [7, V.t('1 week')], [14, V.t('2 weeks')], [30, V.t('1 month')], [90, V.t('3 months')], [365, V.t('1 year')]].map(function (o) { return '<option value="' + o[0] + '"' + (+c.keepDays === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>' + V.t('Once watched to the end') + '</span><select class="input" data-dvr="watchedDays">' + [[0, V.t('Keep it')], [1, V.t('Delete it a day later')], [3, V.t('Delete it 3 days later')], [7, V.t('Delete it a week later')], [30, V.t('Delete it a month later')]].map(function (o) { return '<option value="' + o[0] + '"' + (+c.watchedDays === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select><small class="dim">' + V.t('Watched by the profile that recorded it. Ones marked “keep” stay.') + '</small></label>' +
        '<label class="field"><span>' + V.t('Most space they may use (GB)') + '</span><input class="input" type="number" min="0" data-dvr="maxGB" value="' + (c.maxGB || '') + '" placeholder="' + V.t('No limit') + '"><small class="dim">' + V.t('The oldest go first. Ones marked “keep” stay.') + '</small></label>' +
        '<label class="field"><span>' + V.t('Start early (minutes)') + '</span><input class="input" type="number" min="0" max="30" data-dvr="pre" value="' + c.pre + '"></label>' +
        '<label class="field"><span>' + V.t('End late (minutes)') + '</span><input class="input" type="number" min="0" max="120" data-dvr="post" value="' + c.post + '"></label></div>' +
        '<div class="btn-row"><button class="btn primary" data-dvr-save>' + V.t('Save') + '</button><a class="btn" href="#/recordings">' + V.t('All recordings') + '</a></div></section>';
    };
    var load = function () { return V.api('/api/admin/dvr').then(draw).catch(function (e) { body.innerHTML = V.failed(e); }); };
    body.onchange = function (e) {
      if (e.target.name === 'dvr-access') V.put('/api/admin/dvr', { access: e.target.value }).then(function (a) { V.toast({ everyone: V.t('Everyone can record'), priority: V.t('Only priority profiles can record'), off: V.t('Recording is off') }[a.config.access]); last = a; D.load(); }) // (not drawn again: what's typed below and not saved yet would go)
        .catch(function (err) { var r = last && V.$('[name="dvr-access"][value="' + last.config.access + '"]', body); if (r) r.checked = true; V.fail(err); });
    };
    body.onclick = function (e) {
      var sb = e.target.closest('[data-dvr-save]');
      if (!sb || sb.disabled) return;
      var patch = {};
      V.$$('[data-dvr]', body).forEach(function (x) { patch[x.dataset.dvr] = x.dataset.dvr === 'dir' ? x.value.trim() : Number(x.value) || 0; });
      // (Limits below what's there now delete recordings within the minute: asked first, as for "keep only the latest".)
      var c = last.config, less = function (k) { return patch[k] && (!+c[k] || patch[k] < +c[k]); };
      var loses = last.usage.count && ((less('maxGB') && patch.maxGB * 1e9 < last.usage.bytes) || less('keepDays') || less('watchedDays'));
      (loses ? V.confirm(V.t('Recordings already made that are past these limits will be deleted now. Ones marked “keep” stay.'), { ok: V.t('Save'), danger: true }) : Promise.resolve(true)).then(function (ok) {
      if (!ok) return;
      sb.disabled = true;
      V.put('/api/admin/dvr', patch).then(function (a) { V.toast(V.t('Saved')); draw(a); var nb = V.$('[data-dvr-save]', body); if (nb) nb.focus(); }).catch(function (err) { sb.disabled = false; V.fail(err); });
      });
    };
    load();
  };

  // ------------------------------------------------------------ staying current
  V.on('me', function () { if (!D.state || D.state.pid !== (S.profile && S.profile.id)) D.load(); });
  V.on('rt:connected', function () { if (!(D.state && D.state.pid === (S.profile && S.profile.id) && Date.now() - D.at < 10e3)) D.load(); }); // (just loaded, as the app started: not again)
  V.on('dvr', function (d) {
    D.load();
    if (d.what === 'done') V.toast(V.t('Recorded “{t}”', { t: d.t }), { action: { label: V.t('Play'), fn: function () { var r = ((D.state && D.state.recs) || []).filter(function (x) { return x.id === d.id; })[0]; if (r) D.play(r); } } });
    else if (d.what === 'waiting') { if (Date.now() - lastTold.at > 20000) V.toast(V.t('“{t}” can’t be recorded yet: every connection is in use. It begins as soon as one is free.', { t: d.t }), { error: true, ms: 15000, action: { label: V.t('Recordings'), fn: function () { V.router.go('#/recordings'); } } }); }
    else if (d.what === 'full' || d.what === 'failed') V.toast(V.t('Couldn’t record “{t}”', { t: d.t }) + (d.err ? ': ' + V.tm(d.err) : ''), { error: true, ms: 9000 });
  });
})();
