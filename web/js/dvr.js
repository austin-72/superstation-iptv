/* The DVR: "Record" on programmes (TV guide, a channel's schedule, the player's menu), "Record every episode", and
   the Recordings page (recording now, coming up, series, recorded, and ones that didn't work). The server does the
   recording (lib/dvr.js); Admin → DVR says who may record. Recordings play like the server's own files. */
'use strict';
(function () {
  var D = V.dvr = { state: null };
  var MIN = 60e3;

  D.load = function () {
    if (!S.profile) return Promise.resolve(null);
    // (Which profile it's for, kept on every load: the 'me' handler below loads again only when the profile changed.
    // Set only there, it was lost on each other load, and every refresh of the profile then fetched it again.)
    var pid = S.profile.id;
    return V.api('/api/dvr').then(function (s) { if (s) s.pid = pid; D.state = s; V.emit('dvr-state', s); return s; }).catch(function () { return null; });
  };
  /** May this profile record right now (and can the server)? */
  D.can = function () { return !!(D.state && D.state.can && D.state.ffmpeg); };
  /** Show "Recordings" in menus: allowed to record, or has recordings. */
  D.visible = function () { return !!(D.state && (D.can() || (D.state.recs || []).length)); };
  var live = function (r) { return r.state === 'scheduled' || r.state === 'waiting' || r.state === 'recording' || r.state === 'saving'; };
  /** The recording of this programme (scheduled, running or made), if any. */
  D.find = function (c, p) {
    var recs = (D.state && D.state.recs) || [];
    for (var i = 0; i < recs.length; i++) { var r = recs[i]; if (r.k === c.k && !r.who && Math.abs(r.s - p.s) < MIN && r.state !== 'failed') return r; }
    return null;
  };
  // (Not one in its end padding: that programme is over, and "Record this" is for the one on now — lib/routes-p12.js.)
  D.recordingNow = function (c) {
    var recs = (D.state && D.state.recs) || [], now = Date.now();
    for (var i = 0; i < recs.length; i++) { var r = recs[i]; if (r.k === c.k && !r.who && (r.state === 'recording' || r.state === 'waiting') && r.s <= now && r.e > now) return r; }
    return null;
  };
  var when = function (r) { return V.fmtDay(r.s) + ' ' + V.fmtClock(r.s) + '–' + V.fmtClock(r.e); };

  D.record = function (c, p) {
    return V.api('/api/dvr/record', { body: { k: c.k, s: p.s, e: p.e, t: p.t, st: p.st, ep: p.ep, d: p.d } }).then(function (r) {
      V.toast(r.state === 'recording' || p.s <= Date.now() ? V.t('Recording “{t}”', { t: r.t }) : V.t('I’ll record “{t}” ·', { t: r.t }) + ' ' + when(r), { action: { label: V.t('Recordings'), fn: function () { V.router.go('#/recordings'); } } });
      return D.load();
    }).catch(V.fail);
  };
  D.recordNow = function (c) {
    return V.api('/api/dvr/now', { body: { k: c.k } }).then(function (r) {
      V.toast(V.t('Recording “{t}” until {e}', { t: r.t, e: V.fmtClock(r.e) }), { action: { label: V.t('Recordings'), fn: function () { V.router.go('#/recordings'); } } });
      return D.load();
    }).catch(V.fail);
  };
  D.series = function (c, p) {
    return V.api('/api/dvr/series', { body: { k: c.k, t: p.t } }).then(function (r) {
      V.toast(V.t('I’ll record every “{t}” on', { t: r.t }) + ' ' + r.ch + (r.recs ? ' ' + V.t('({recs} coming up)', { recs: r.recs }) : ''));
      return D.load();
    }).catch(V.fail);
  };
  // (Under way, also while it waits to go on — the stream dropped, the disk is full: what's been recorded can be kept.
  // Only "Don’t record" was offered then, which deleted it without a word. 3.0.10)
  var begun = function (r) { return r.state === 'recording' || (r.state === 'waiting' && r.started > 0); };
  D.cancel = function (r) {
    var running = begun(r) || r.state === 'saving';
    var failed = r.state === 'failed';
    return V.confirm(running ? V.t('Stop recording “{t}” and delete what’s been recorded?', { t: r.t }) : r.state === 'done' ? V.t('Delete the recording of “{t}”?', { t: r.t }) : failed ? V.t('Remove “{t}” from the list?', { t: r.t }) : V.t('Don’t record “{t}”?', { t: r.t }), { ok: running || r.state === 'done' ? V.t('Delete') : failed ? V.t('Remove') : V.t('Don’t record'), danger: running || r.state === 'done' }).then(function (ok) {
      if (!ok) return;
      return V.del('/api/dvr/' + r.id).then(D.load).catch(V.fail);
    });
  };
  D.stop = function (r) { return V.api('/api/dvr/' + r.id + '/stop', { method: 'POST' }).then(function () { V.toast(V.t('Stopped. The recording is being saved.')); return D.load(); }).catch(V.fail); };
  /** A finished recording, played like the server's own files. */
  D.itemOf = function (r) { return { k: 'rec:' + r.id, t: 'movie', n: r.t, u: 'local:dvr:' + r.id, g: V.t('Recordings'), i: (V.entry(r.k) || {}).i || '' }; };
  D.play = function (r) { V.play(D.itemOf(r)); };

  // ------------------------------------------------------------ on programmes
  /** Buttons for the programme dialog (guide.js). */
  D.progActions = function (c, p, acts) {
    if (!D.can() || p.e <= Date.now() || (c.t !== 'live' && c.t !== 'radio')) return;
    var r = D.find(c, p);
    if (r) acts.splice(1, 0, { label: begun(r) ? V.t('Stop recording') : V.t('Don’t record'), fn: function () { if (begun(r)) D.stop(r); else D.cancel(r); } });
    else acts.splice(1, 0, { label: p.s <= Date.now() ? V.t('Record the rest') : V.t('Record'), fn: function () { D.record(c, p); } });
    var hasRule = D.state.rules.some(function (x) { return x.k === c.k && !x.who && x.t.toLowerCase() === String(p.t).toLowerCase(); });
    if (!hasRule) acts.splice(2, 0, { label: V.t('Record every episode'), fn: function () { D.series(c, p); } });
  };
  /** The little record button on a channel's schedule (browse.js). */
  D.progButton = function (c, p) {
    if (!D.can() || p.e <= Date.now()) return '';
    var r = D.find(c, p);
    return '<button class="icon-btn dvr-pb' + (r ? ' on' : '') + '" data-p="dvr" data-s="' + p.s + '" aria-pressed="' + !!r + '" aria-label="' + (r ? V.t('Don’t record') : V.t('Record')) + ' ' + V.esc(p.t) + '" title="' + (r ? V.t('Recording') : V.t('Record')) + '">' + V.icon(r ? 'rec' : 'recoff') + '</button>';
  };
  D.progClick = function (c, p, b) {
    var r = D.find(c, p);
    var done = function () { var r2 = D.find(c, p); b.classList.toggle('on', !!r2); b.setAttribute('aria-pressed', !!r2); b.innerHTML = V.icon(r2 ? 'rec' : 'recoff'); };
    (r ? (r.state === 'recording' ? D.stop(r) : D.cancel(r)) : D.record(c, p)).then(done);
  };

  // ------------------------------------------------------------ the player's menu, on a channel
  V.playerMenuExtras = (function (prev) {
    return function (p, main, pages) {
      if (prev) prev(p, main, pages);
      var it = p.it;
      if (!it || (it.t !== 'live' && it.t !== 'radio') || !D.can()) return;
      var r = D.recordingNow(it);
      main.push({ icon: 'rec', label: r ? V.t('Stop recording') : V.t('Record this'), value: r ? '● ' + (r.state === 'waiting' ? V.t('Waiting') : V.t('On')) : '', fn: function () { if (r) D.stop(r); else D.recordNow(it); } });
    };
  })(V.playerMenuExtras);

  // ------------------------------------------------------------ the Recordings page
  // (3.0.10: nothing for the ones that are simply scheduled: they stand under the heading "Coming up", which each said again.)
  var stateText = { scheduled: '', waiting: V.t('Waiting for a free connection'), recording: V.t('Recording'), saving: V.t('Saving…'), done: '', failed: V.t('Didn’t work') };
  function row(r) {
    var c = V.entry(r.k);
    var logo = c && c.i ? '<img class="dvr-logo" src="' + V.esc(V.imgSrc ? V.imgSrc(c.i) : c.i) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="dvr-logo dvr-ph">' + V.icon('tv') + '</span>';
    var meta = [r.ch || (c && c.n) || '', when(r)];
    if (r.state === 'done') { if (r.size) meta.push(V.fmtSize(r.size)); if (r.drops) meta.push(V.t('the stream dropped {count}', { count: V.plural(r.drops, 'time') })); }
    if (r.who) meta.unshift(r.who);
    var acts = '';
    if (r.state === 'done') acts = '<button class="btn sm primary" data-d="play" data-id="' + V.esc(r.id) + '">' + V.icon('play') + ' ' + V.t('Play') + '</button><button class="icon-btn sm' + (r.keep ? ' on' : '') + '" data-d="keep" data-id="' + V.esc(r.id) + '" aria-pressed="' + !!r.keep + '" aria-label="' + V.t('Keep (never delete automatically)') + '" title="' + (r.keep ? V.t('Kept') : V.t('Keep')) + '">' + V.icon('bookmark') + '</button>';
    else if (begun(r)) acts = '<button class="btn sm" data-d="stop" data-id="' + V.esc(r.id) + '">' + V.t('Stop') + '</button>';
    acts += '<button class="icon-btn sm" data-d="del" data-id="' + V.esc(r.id) + '" aria-label="' + (r.state === 'done' ? V.t('Delete') : r.state === 'failed' ? V.t('Remove') : V.t('Cancel')) + ' ' + V.esc(r.t) + '" title="' + (r.state === 'done' ? V.t('Delete') : r.state === 'failed' ? V.t('Remove') : V.t('Don’t record')) + '">' + V.icon(r.state === 'done' || r.state === 'failed' ? 'trash' : 'x') + '</button>';
    return '<li class="dvr-row s-' + r.state + '">' + logo + '<div class="grow"><b>' + V.esc(r.t) + '</b>' + (r.st ? ' <span class="dim">· ' + V.esc(r.st) + '</span>' : '') +
      '<div class="dim small">' + meta.filter(Boolean).map(V.esc).join(' · ') + '</div>' +
      (r.full ? '<div class="small dvr-st">' + V.esc(V.tm(r.err)) + '</div>' : stateText[r.state] ? '<div class="small dvr-st">' + (r.state === 'recording' ? '<span class="dvr-dot"></span>' : '') + V.esc(stateText[r.state]) + (r.state === 'failed' && r.err ? ': ' + V.esc(V.tm(r.err)) : r.state === 'waiting' && r.err && !/^Waiting/.test(r.err) ? ' (' + V.esc(V.tm(r.err)) + ')' : '') + '</div>' : '') +
      '</div><div class="dvr-acts">' + acts + '</div></li>';
  }
  V.route('recordings', function (view) {
    view.innerHTML = V.pageHead(V.t('Recordings'), '<div class="page-tools"><a class="btn" href="#/guide">' + V.icon('clock') + ' ' + V.t('TV guide') + '</a></div>') + '<div class="dvr-body"><div class="spinner"></div></div>';
    var body = V.$('.dvr-body', view);
    var draw = function () {
      var s = D.state;
      if (!s) { body.innerHTML = V.failed({ message: V.t('Couldn’t load your recordings. Check the connection.') }); return; }
      // (It's drawn again every 15 seconds while something records: the focus stays on the same button, or the one
      // in the same place, so a remote isn't thrown back to the top.)
      var ae = document.activeElement, keep = null;
      if (ae && body.contains(ae)) keep = { d: ae.dataset.d, id: ae.dataset.id, i: V.$$('a[href], button', body).indexOf(ae) };
      var recs = s.recs.slice();
      var now = recs.filter(function (r) { return r.state === 'recording' || r.state === 'saving' || (r.state === 'waiting' && r.s <= Date.now()); });
      var next = recs.filter(function (r) { return (r.state === 'scheduled' || r.state === 'waiting') && now.indexOf(r) < 0; }).sort(function (a, b) { return a.s - b.s; });
      var made = recs.filter(function (r) { return r.state === 'done'; }).sort(function (a, b) { return b.s - a.s; });
      var bad = recs.filter(function (r) { return r.state === 'failed'; }).sort(function (a, b) { return b.s - a.s; });
      var sec = function (title, list, empty) { return list.length || empty ? '<section class="dvr-sec"><h2>' + title + (list.length ? ' <span class="dim">' + list.length + '</span>' : '') + '</h2>' + (list.length ? '<ul class="dvr-list">' + list.map(row).join('') + '</ul>' : '<p class="dim">' + empty + '</p>') + '</section>' : ''; };
      var note = !s.can ? '<p class="note">' + V.icon('info') + ' <span>' + (s.access === 'off' ? V.t('Recording is turned off') : V.t('Only priority profiles can record')) + (S.profile.admin ? ' ' + V.t('(<a href="#/admin/dvr">Admin → DVR</a>).') : V.t('. Your recordings stay here to watch.')) + '</span></p>'
        : !s.ffmpeg ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('Recording needs ffmpeg on the server.') + '</span></p>'
        : '<p class="dim">' + V.t('Record from the <a href="#/guide">TV guide</a> or a channel’s schedule ({icon}), or with “Record this” in the player’s {icon2} menu while you watch a channel.', { icon: V.icon('recoff', 'tiny'), icon2: V.icon('gear', 'tiny') }) + '</p>';
      body.innerHTML = note + sec(V.t('Recording now'), now) + sec(V.t('Coming up'), next, s.can ? V.t('Nothing scheduled.') : '') +
        (s.rules.length ? '<section class="dvr-sec"><h2>' + V.t('Every episode of') + '</h2><ul class="dvr-list">' + s.rules.map(function (x) { return '<li class="dvr-row"><span class="dvr-logo dvr-ph">' + V.icon('refresh') + '</span><div class="grow"><b>' + V.esc(x.t) + '</b><div class="dim small">' + V.esc([x.who, x.ch].filter(Boolean).join(' · ')) + '</div></div><div class="dvr-acts"><label class="dvr-keepn"><span class="sr-only">' + V.t('How many episodes of {t} to keep', { t: V.esc(x.t) }) + '</span><select class="input sm" data-keepn="' + V.esc(x.id) + '">' + [[0, V.t('Keep every episode')], [1, V.t('Keep the latest 1')], [3, V.t('Keep the latest 3')], [5, V.t('Keep the latest 5')], [10, V.t('Keep the latest 10')], [20, V.t('Keep the latest 20')]].map(function (o) { return '<option value="' + o[0] + '"' + (+x.keepN === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><button class="icon-btn sm" data-d="rule" data-id="' + V.esc(x.id) + '" aria-label="' + V.t('Stop recording every {t}', { t: V.esc(x.t) }) + '">' + V.icon('x') + '</button></div></li>'; }).join('') + '</ul></section>' : '') +
        sec(V.t('Recorded'), made, s.can ? V.t('No recordings yet. Pick a programme in the TV guide and choose Record.') : V.t('No recordings yet.')) + sec(V.t('Didn’t work'), bad);
      if (keep) {
        var all = V.$$('a[href], button', body);
        var f = (keep.id && (all.filter(function (b) { return b.dataset.d === keep.d && b.dataset.id === keep.id; })[0] || all.filter(function (b) { return b.dataset.id === keep.id; })[0])) || all[Math.max(0, Math.min(keep.i, all.length - 1))];
        if (f) f.focus({ preventScroll: true });
      }
    };
    var busy = false; // (one change at a time: a double click doesn't send it twice)
    var done = function () { busy = false; draw(); };
    body.onclick = function (e) {
      var b = e.target.closest('[data-d]');
      if (!b || !D.state) return;
      var id = b.dataset.id, a = b.dataset.d;
      if (a !== 'play' && busy) return;
      if (a === 'rule') { busy = true; V.del('/api/dvr/rules/' + encodeURIComponent(id)).then(D.load).then(function () { V.toast(V.t('Stopped recording every episode')); }).catch(V.fail).then(done); return; }
      var r = (D.state.recs || []).filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      if (a === 'play') { D.play(r); return; }
      busy = true;
      if (a === 'stop') D.stop(r).then(done);
      else if (a === 'del') D.cancel(r).then(done);
      else if (a === 'keep') V.put('/api/dvr/' + encodeURIComponent(id), { keep: !r.keep }).then(function (x) { V.toast(x.keep ? V.t('Kept: it won’t be deleted automatically') : V.t('It can be deleted automatically again')); return D.load(); }).catch(V.fail).then(done);
      else busy = false;
    };
    // "Keep the latest N": older episodes of that series go as new ones are recorded (ones marked "keep" stay).
    body.onchange = function (e) {
      var sel = e.target.closest('[data-keepn]');
      if (!sel) return;
      var n = +sel.value, id = sel.dataset.keepn;
      var rule = (D.state.rules || []).filter(function (x) { return x.id === id; })[0];
      var have = (D.state.recs || []).filter(function (x) { return x.rule === id && x.state === 'done' && !x.keep; }).length;
      var go = function () { return V.put('/api/dvr/rules/' + encodeURIComponent(id), { keepN: n }).then(D.load).then(function () { V.toast(n === 1 ? V.t('Only the latest one will be kept') : n ? V.t('Only the latest {n} will be kept', { n: n }) : V.t('Every episode will be kept')); draw(); var s2 = V.$('[data-keepn="' + id + '"]', body); if (s2) s2.focus(); }).catch(V.fail); };
      // (It deletes recordings straight away when there are already more than that: ask first.)
      if (n && have > n) V.confirm((n === 1 ? V.t('Keep only the latest one of “{x}”?', { x: rule ? rule.t : V.t('this series') }) : V.t('Keep only the latest {n} of “{x}”?', { n: n, x: rule ? rule.t : V.t('this series') })) + ' ' + // (3.0.10: "the latest 1 of")
        V.tn(have - n, '{count} will be deleted now.', '{count} will be deleted now.', { count: V.plural(have - n, 'older recording') }) + ' ' + V.t('Ones marked “keep” stay.'), { ok: V.t('Delete the older ones'), danger: true }).then(function (ok) { if (ok) go(); else sel.value = String((rule && rule.keepN) || 0); });
      else go();
    };
    D.load().then(draw);
    // While something records or is saved, keep it current; and redraw whenever the recordings change (a recording
    // finished or failed while the page is open).
    var off = V.on('dvr-state', function () { if (document.documentElement.contains(view)) draw(); });
    var t = setInterval(function () { if (!document.documentElement.contains(view)) { clearInterval(t); off(); return; } if (D.state && D.state.recs.some(live)) D.load(); }, 15000);
    V.pageCleanup = function () { clearInterval(t); off(); };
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
  V.on('rt:connected', function () { D.load(); });
  V.on('dvr', function (d) {
    D.load();
    if (d.what === 'done') V.toast(V.t('Recorded “{t}”', { t: d.t }), { action: { label: V.t('Play'), fn: function () { var r = ((D.state && D.state.recs) || []).filter(function (x) { return x.id === d.id; })[0]; if (r) D.play(r); } } });
    else if (d.what === 'full' || d.what === 'failed') V.toast(V.t('Couldn’t record “{t}”', { t: d.t }) + (d.err ? ': ' + V.tm(d.err) : ''), { error: true, ms: 9000 });
  });
})();
