/* Admin → Error reports: problems sent automatically by viewers' devices (errors.js) and the server. The same problem again
   is one report (lib/errors.js), and the reports are put together by what they come down to (3.2.0: causeOf there) — "Main
   refused to play", "Slow to start", "The server was busy" — the latest first, each saying what the app did about it by
   itself, what can be done, what's new since this page was last opened, and what hasn't come back for so long that it looks over (3.4.0). Each report opens to the latest report in full: the error, where in the code (file, line and the line itself), the
   device, what was playing, and what happened just before. "Copy report" puts all of it on the clipboard as text. */
'use strict';
(function () {
  var state = { show: 'open', q: '', k: '' }; // (k: only a title's reports — "Why didn't this play?" in its menu, problem.js)
  var ICON = { playback: 'play', server: 'shield', startup: 'refresh', freeze: 'clock', resource: 'info', user: 'user' };
  /** What a viewer said in their own report (Report a problem): shown big, before everything else. */
  var said = function (choice, note) {
    return '<div class="er-note"><span class="er-choice">' + esc(choice || V.t('Something’s wrong')) + '</span>' + (note ? esc(note) : '<span class="dim">' + V.t('No note.') + '</span>') + '</div>';
  };
  var when = function (t) { return t ? V.fmtAgo(t) : ''; };
  var esc = V.esc;

  var kv = function (o, skip) {
    return '<p class="er-kv">' + Object.keys(o || {}).filter(function (k) { return o[k] !== undefined && o[k] !== '' && (!skip || skip.indexOf(k) < 0); }).map(function (k) {
      var v = o[k];
      return '<span><b>' + esc(k) + '</b> ' + esc(typeof v === 'object' ? JSON.stringify(v) : String(v)) + '</span>';
    }).join('') + '</p>';
  };

  var sampleHtml = function (s) {
    var c = s.ctx || {};
    var dev = [c.device || s.device, c.tv ? 'TV' : c.touch ? 'touch' : '', c.screen, c.viewport ? 'window ' + c.viewport : '', c.conn, c.online === false ? 'offline' : ''].filter(Boolean).join(' · ');
    var ex = s.extra || {};
    var attempts = ex.attempts || [];
    return '<div class="er-sample">' +
      '<p class="small"><b>' + esc(new Date(s.at).toLocaleString(V.locale)) + '</b> ' + V.t('· {esc}{x} · app {esc2} · server', { esc: esc(s.device || '?'), x: (s.profile ? ' · ' + esc(s.profile) : ''), esc2: esc(s.v || '?') }) + ' ' + esc(s.server || '?') + (s.count > 1 ? ' ' + V.t('· <b>{count}×</b> on that page', { count: s.count }) : '') + '</p>' +
      (s.page ? '<p class="small dim">' + V.t('Page: <code>{page}</code>', { page: esc(s.page) }) + '</p>' : '') +
      (s.kind === 'user' ? '<h4>' + V.t('The viewer said') + '</h4>' + said(ex.choiceLabel || ex.choice, ex.note) : '<p class="er-msg">' + esc((s.name && s.message.indexOf(s.name) !== 0 ? s.name + ': ' : '') + s.message) + '</p>') +
      (s.kind === 'user' && ex.final ? '<p class="er-msg">' + V.t('It couldn’t be played: {final}', { final: esc(ex.final) }) + '</p>' : '') +
      (s.stack ? '<pre class="er-pre">' + esc(s.stack) + '</pre>' : s.where ? '<pre class="er-pre">' + V.t('at') + ' ' + esc(s.where.file + ':' + s.where.line + ':' + s.where.col) + (s.where.code ? '\n    > ' + esc(s.where.code) : '') + '</pre>' : '') +
      (attempts.length ? '<h4>' + V.t('Ways it tried to play') + '</h4><ol class="er-att">' + attempts.map(function (a) { return '<li><b>' + esc(a.via) + (a.kind ? ' (' + esc(a.kind) + ')' : '') + '</b>' + (a.alt >= 0 ? ' ' + V.t('· backup {x}', { x: (a.alt + 1) }) : '') + ' · ' + esc(a.ms || 0) + ' ms — ' + esc(a.msg || '') + (a.detail ? ' <code>' + esc(JSON.stringify(a.detail)) + '</code>' : '') + '</li>'; }).join('') + '</ol>' : '') +
      (ex.item ? '<h4>' + V.t('Title') + '</h4>' + kv(ex.item) : '') +
      (Object.keys(ex).filter(function (k) { return ['attempts', 'item', 'note', 'choice', 'choiceLabel'].indexOf(k) < 0; }).length ? '<h4>' + V.t('Details') + '</h4>' + kv(ex, ['attempts', 'item', 'note', 'choice', 'choiceLabel']) : '') +
      (c.player ? '<h4>' + V.t('Player') + '</h4>' + kv(c.player) : '') +
      (dev || Object.keys(c).length ? '<h4>' + V.t('Device') + '</h4><p class="small">' + esc(dev) + '</p>' : '') + kv(c, ['player', 'device', 'screen', 'viewport', 'conn', 'online', 'tv', 'touch']) +
      ((s.crumbs || []).length ? '<h4>' + V.t('Before it happened') + '</h4><ol class="er-crumbs">' + s.crumbs.map(function (b) { return '<li><span class="dim">−' + V.num((b.t || 0) / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s</span> <b>' + esc(b.k) + '</b> ' + esc(b.m) + '</li>'; }).join('') + '</ol>' : '') +
      '</div>';
  };

  var detail = function (box, id) {
    box.innerHTML = '<div class="spinner sm"></div>';
    V.api('/api/admin/errors/' + id).then(function (is) {
      // (Come for one title: what was said of that one first, in a report that has several.)
      var its = function (s) { var i = (s.extra || {}).item || {}; return i.k === state.k || i.sk === state.k ? 0 : 1; };
      if (state.k && is.samples) is.samples = is.samples.filter(function (s) { return !its(s); }).concat(is.samples.filter(its));
      var others = (is.samples || []).slice(1);
      // A film or an episode said (or found) to play something else: open it, or hide that copy for everyone
      // (lib/badcopies.js) — another copy takes over, or it goes when there's none.
      var s0 = (is.samples || [])[0] || {}, ex0 = s0.extra || {}, pl0 = ((s0.ctx || {}).player || {}).item || {};
      var ti = ex0.item && ex0.item.k ? ex0.item : pl0.k ? pl0 : null;
      var pageKey = (/^#\/title\/([^?/]+)/.exec(s0.page || '') || [])[1];
      var copyable = ti && (ti.t === 'movie' || ti.t === 'episode') && (s0.kind === 'copy' || s0.kind === 'user');
      if (copyable && ti.t === 'episode' && !ti.sk && pageKey && pageKey !== ti.k) ti.sk = decodeURIComponent(pageKey);
      box.innerHTML = '<div class="btn-row er-acts">' +
        '<button class="btn sm primary" data-copy>' + V.icon('copy') + ' ' + V.t('Copy report') + '</button>' +
        (copyable ? '<a class="btn sm" href="#/title/' + encodeURIComponent(ti.t === 'episode' && ti.sk ? ti.sk : ti.k) + '">' + V.t('Open the title') + '</a><button class="btn sm adm-only" data-hidecopy>' + V.icon('eyeoff') + ' ' + V.t('Plays something else — hide this copy') + '</button>' : '') +
        (is.status === 'fixed' ? '<button class="btn sm" data-status="open">' + V.t('Reopen') + '</button>' : '<button class="btn sm" data-status="fixed">' + V.icon('check') + ' ' + V.t('Mark fixed') + '</button>') +
        '<button class="btn sm danger adm-only" data-del>' + V.t('Delete') + '</button></div>' +
        (Object.keys(is.devices || {}).length ? '<p class="small dim">' + V.t('Devices: {map}', { map: Object.keys(is.devices).map(function (d) { return esc(d) + ' (' + is.devices[d] + ')'; }).join(', ') }) + '</p>' : '') +
        (Object.keys(is.items || {}).length ? '<p class="small dim">' + V.t('Titles: {map}', { map: Object.keys(is.items).map(function (d) { return esc(d) + ' (' + is.items[d] + ')'; }).join(', ') }) + '</p>' : '') +
        (is.samples && is.samples[0] ? sampleHtml(is.samples[0]) : '') +
        (others.length ? '<details class="er-more"><summary>' + V.plural(others.length, 'earlier report') + '</summary>' + others.map(sampleHtml).join('') + '</details>' : '');
      // (Redrawn into this page's own list: by the time the server answers, another admin tab may be showing.)
      var page = box.closest('.admin-body');
      box.onclick = function (e) {
        if (e.target.closest('[data-copy]')) V.copy(is.text, V.t('Report copied'));
        if (e.target.closest('[data-hidecopy]')) {
          var nm = ti.t === 'episode' && ti.show && (ti.n || '').indexOf(ti.show) < 0 ? ti.show + ' ' + ti.n : ti.n;
          V.hideCopy({ k: ti.k, sk: ti.sk, alt: typeof ti.alt === 'number' ? ti.alt : -1, t: ti.t, name: nm, copies: 1 + (ti.backups || 0), why: ex0.choiceLabel || is.title || '' });
        }
        var st = e.target.closest('[data-status]');
        if (st) V.put('/api/admin/errors/' + id, { status: st.dataset.status }).then(function () { V.toast(st.dataset.status === 'fixed' ? V.t('Marked fixed — it reopens if it happens again on a newer version') : V.t('Reopened')); draw(page); }).catch(V.fail);
        if (e.target.closest('[data-del]')) V.confirm(V.t('Delete this report? Its details can’t be brought back.'), { ok: V.t('Delete'), danger: true }).then(function (yes) { if (yes) V.del('/api/admin/errors/' + id).then(function () { draw(page); }).catch(V.fail); });
      };
    }).catch(function (e) { box.innerHTML = '<p class="err">' + esc(V.tm(e.message)) + '</p>'; });
  };

  // ---------------------------------------------------------------- what it comes down to
  // [picture, its name (with a provider's name when it's one provider's), what the app did about it by itself, what helps:
  // 'acct' check the account · 'fetch' its list again · 'speed' test the connection · 'watching' who has the connections]
  var CAUSE = {
    said: ['user', V.t('Someone reported a problem'), ''],
    copy: ['film', V.t('May be the wrong film or episode'), V.t('The app noticed it doesn’t run as long as it should. Open one to hide that copy for everyone.')],
    refused: ['shield', V.t('{who} refused to play'), V.t('Other copies and other ways were tried first. Usually too many are watching at once, or the account has run out.'), 'acct'],
    busy: ['users', V.t('Every connection was in use'), V.t('The app offered to take one over, or to wait. More people watching at once needs a bigger account or another list.'), 'watching'],
    gone: ['trash', V.t('{who} doesn’t have it any more'), V.t('Other copies were tried first. It goes from here the next time the list is fetched.'), 'fetch'],
    down: ['server', V.t('{who} had a problem of its own'), V.t('Other copies were tried, and it’s asked again by itself. Nothing to do unless it goes on.'), 'health'],
    format: ['tv', V.t('The device couldn’t play it'), V.t('Every other way was tried, converting it on the server too when it can.')],
    slow: ['clock', V.t('Slow to start'), V.t('The app moves on to another copy by itself when one is slow, and remembers which are quick.'), 'speed'],
    play: ['play', V.t('Didn’t play'), V.t('Every way and every copy was tried first.')],
    start: ['refresh', V.t('The app froze or was slow to open'), V.t('It carried on or opened again by itself. Mostly older TVs and consoles.')],
    app: ['info', V.t('Faults in the app'), V.t('The app carried on. For whoever looks after it: the reports say where in the code.'), 'text'],
    server: ['server', V.t('Faults on the server'), V.t('The server carried on. For whoever looks after it: the reports say where in the code.'), 'text'],
    held: ['server', V.t('The server was busy for a moment'), V.t('It caught up by itself. When it comes back often, something else is keeping that computer or its disk busy.')]
  };
  // (What was going on when the server was busy, most often first, and what that means: lib/errors.js HELD_WHY.)
  var HELD = {
    outside: V.t('the computer or its disk was busy with something else, or asleep'), lists: V.t('fetching a list'), catalogue: V.t('putting the catalogue together'), guides: V.t('the TV guides'), backup: V.t('making a backup'),
    details: V.t('looking up details of films and series'), converting: V.t('converting what somebody was watching'), memory: V.t('tidying its memory'), none: V.t('nothing in particular')
  };
  /** The one report of the server being busy, in a sentence or two: how long, since when, what was going on, what helps. */
  V.heldSay = function (b, first) {
    var w = b && b.why ? Object.keys(b.why).filter(function (k) { return HELD[k] && b.why[k]; }).sort(function (x, y) { return b.why[y] - b.why[x]; }) : [];
    if (!w.length) return '';
    var n = b.n || 1, wk = 0, d = new Date();
    for (var i = 0; i < 7; i++) { wk += (b.days || {})[d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)] || 0; d.setDate(d.getDate() - 1); }
    return V.t('{n} times since {day}, {long} seconds at the longest.', { n: V.num(n), day: new Date(first).toLocaleDateString(V.locale, { day: 'numeric', month: 'short' }), long: V.num(Math.round(b.long || 0)) }) + (wk ? ' ' + V.tn(wk, '{n} time in the last 7 days.', '{n} times in the last 7 days.') : '') + ' ' +
      V.t('What was going on: {list}.', { list: w.slice(0, 3).map(function (k) { return HELD[k] + ' (' + V.num(b.why[k]) + ')'; }).join(', ') }) + ' ' +
      (b.why.outside >= n / 2 ? V.t('Most of it isn’t the app: look for a virus scan, a backup program or a sleep setting on that computer.') : V.t('It catches up by itself. Fetching the lists less often (Admin → Lists → Edit) makes it rarer.'));
  };
  // (These say nothing of what it was by their name alone: what was said, most often first. 3.4.0)
  var SAID = { play: 1, format: 1, app: 1, server: 1 };
  var saidMost = function (list) {
    var by = {};
    list.forEach(function (x) { var t = V.tm(String(x.title || '').replace(/\s*\((?:HTTP )?\d+\)(?=\.?$)/, '')); by[t] = (by[t] || 0) + x.count; });
    var l = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
    return l.slice(0, 2).map(function (t) { return '“' + esc(t.length > 110 ? t.slice(0, 108) + '…' : t) + '”' + (l.length > 1 ? ' (' + V.t('{n}×', { n: V.num(by[t]) }) + ')' : ''); }).join(' · ') + (l.length > 2 ? ' ' + V.t('and {n} more', { n: l.length - 2 }) : '');
  };
  var PLAYING = { said: 1, copy: 1, refused: 1, busy: 1, gone: 1, down: 1, format: 1, slow: 1, play: 1 };
  /** The reports put together: [{ id, cause, who, list, count, last, fresh, devices, titles, people }], the latest first. */
  V.errorGroups = function (issues, seen) {
    var by = {}, out = [];
    issues.forEach(function (x) {
      var c = CAUSE[x.cause] ? x.cause : 'app';
      // (One provider's refusals are its own: "Main refused to play".)
      var who = /^(refused|gone|down)$/.test(c) && x.where && x.where.indexOf('/') < 0 ? x.where : '', id = c + '|' + who, g = by[id];
      if (!g) { g = by[id] = { id: id, cause: c, who: who, list: [], count: 0, last: 0, fresh: 0, over: 0, devices: {}, titles: {}, people: {} }; out.push(g); }
      g.list.push(x); g.count += x.count; g.last = Math.max(g.last, x.last);
      if (x.status === 'open' && x.last > (seen || 0)) g.fresh++; else if (x.over) g.over++; // (new since the last look isn't over)
      Object.keys(x.devices || {}).forEach(function (d) { if (d !== 'unknown device' || x.kind !== 'server') g.devices[d] = 1; }); // (the server's own doing: no device's)
      Object.keys(x.items || {}).forEach(function (t) { g.titles[t] = (g.titles[t] || 0) + x.items[t]; });
      (x.who || []).forEach(function (n) { g.people[n] = 1; });
    });
    // (Those that look over come last, whatever day that was.)
    var done = function (g) { return g.over === g.list.length ? 1 : 0; };
    return out.sort(function (a, b) { return done(a) - done(b) || b.last - a.last; });
  };
  var some = function (l, n) { return l.slice(0, n).map(esc).join(', ') + (l.length > n ? ' ' + V.t('and {n} more', { n: l.length - n }) : ''); };

  var overSay = function (o) { return V.tn(o.days, 'not for {n} day', 'not for {n} days') + (o.v ? ' (' + (o.upd ? V.t('last on version {v}', { v: esc(o.v) }) : V.t('on this version')) + ')' : ''); };
  var issueHtml = function (x, R, seen) {
    var devs = Object.keys(x.devices || {}).filter(function (d) { return d !== 'unknown device' || x.kind !== 'server'; });
    return '<details class="er-issue' + (x.status === 'fixed' ? ' fixed' : '') + '" data-id="' + x.id + '"><summary>' +
      '<span class="er-kind-ic">' + V.icon(ICON[x.kind] || 'info') + '</span><span class="er-sum"><span class="er-title">' + esc(V.tm(x.title)) + (x.status === 'open' && x.last > seen ? ' <span class="er-new">' + V.t('New') + '</span>' : '') + '</span>' +
      (x.kind === 'user' && x.note ? '<span class="er-note">“' + esc(x.note) + '”</span>' : '') +
      (Object.keys(x.items || {}).length && x.kind !== 'user' ? '<span class="er-its">' + some(Object.keys(x.items), 3) + '</span>' : '') +
      '<span class="small dim">' + esc(V.tm(x.label)) + ' · ' + V.t('{n}×', { n: V.num(x.count) }) + (devs.length ? ' · ' + (devs.length === 1 ? esc(devs[0]) : V.plural(devs.length, 'device')) : '') + ' · ' + when(x.last) + (x.over && x.last <= seen ? ' · <span class="er-old">' + overSay(x.over) + '</span>' : '') +
      (x.tried ? ' · ' + (x.tried.copies > 1 ? V.t('{ways} tried, on {copies} copies', { ways: V.tn(x.tried.ways, '{n} way', '{n} ways'), copies: x.tried.copies }) : V.t('{ways} tried', { ways: V.tn(x.tried.ways, '{n} way', '{n} ways') })) : '') +
      (x.where && x.where.indexOf('/') >= 0 ? ' · <code>' + esc(x.where) + '</code>' : '') + (x.reopened ? ' · <span class="err">' + V.t('came back') + '</span>' : '') + (x.status === 'fixed' ? ' ' + V.t('· fixed') : '') +
      // (Only seen on versions of the app before the one devices load now: it may well be fixed already.)
      (x.status === 'open' && !x.over && x.kind !== 'server' && R.current && x.versions && x.versions.length && x.versions.indexOf(R.current) < 0 ? ' · <span class="er-old" title="' + V.t('Every report of this came from an older version of the app') + '">' + V.t('not seen since the last update') + '</span>' : '') + '</span></span></summary>' +
      '<div class="er-body"></div></details>';
  };
  /** To whoever reported something: a way to answer them. (3.4.0: what they wrote was read, and they never heard a thing.) */
  var answer = function (x) {
    var n = (x.who || [])[0], p = n && !(V.areaOff && V.areaOff('messages')) && ((S.socialCache || S.boot || {}).profiles || []).filter(function (y) { return y.name === n && y.id !== S.profile.id; })[0];
    return p ? '<br><a class="btn sm er-ans" href="#/messages/' + encodeURIComponent(p.id) + '">' + V.icon('chat') + ' ' + V.t('Answer {name}', { name: esc(n) }) + '</a>' : '';
  };
  var groupHtml = function (g, R, seen) {
    var c = CAUSE[g.cause], devs = Object.keys(g.devices), people = Object.keys(g.people), titles = Object.keys(g.titles).sort(function (a, b) { return g.titles[b] - g.titles[a]; });
    var name = c[1].replace('{who}', function () { return g.who || V.t('A provider'); }), open = g.list.some(function (x) { return x.status === 'open'; });
    var fix = { acct: V.t('Check the account'), fetch: V.t('Fetch the list again'), speed: V.t('Test the connection'), watching: V.t('Who’s watching'), health: V.t('Channel health'), text: V.t('Download (.txt)') }[c[3]];
    // (What the admin alone may do isn't offered to a manager: .adm-only.)
    var fixHtml = !fix ? '' : c[3] === 'text' ? '<a class="btn sm adm-only" href="/api/admin/errors-report.txt?cause=' + g.cause + '" download>' + V.icon('download') + ' ' + fix + '</a>' : '<button class="btn sm' + (c[3] === 'health' || c[3] === 'fetch' ? '' : ' adm-only') + '" data-gfix="' + c[3] + '">' + fix + '</button>';
    var over = g.over && g.over === g.list.length, last = over ? g.list.filter(function (x) { return x.last === g.last; })[0].over : null;
    var held = g.cause === 'held' && V.heldSay(g.list[0].busy, g.list[0].first);
    return '<article class="er-g' + (g.fresh ? ' new' : '') + (over ? ' over' : '') + '" data-g="' + esc(g.id) + '"><button class="er-gh" data-gopen aria-expanded="false"><span class="er-gi">' + V.icon(c[0]) + '</span><span class="er-gt"><b>' + esc(name) + (g.fresh ? ' <span class="er-new">' + (g.fresh === g.list.length ? V.t('New') : V.t('{n} new', { n: g.fresh })) + '</span>' : over ? ' <span class="er-overc">' + V.t('Looks over') + '</span>' : '') + '</b>' +
      '<span class="er-gm">' + V.t('{n}×', { n: V.num(g.count) }) + ' · ' + (over ? overSay(last) : V.t('last {ago}', { ago: when(g.last) })) + (people.length ? ' · ' + some(people, 3) : '') + (devs.length ? ' · ' + some(devs, 2) : '') + '</span></span>' + V.icon('next', 'er-chev') + '</button>' +
      // (What people said themselves: their words, not only that they said something.)
      (g.cause === 'said' ? g.list.slice(0, 3).map(function (x) { return '<div class="er-say"><b>' + esc((x.who || [])[0] || V.t('Someone')) + '</b> · ' + esc(Object.keys(x.items || {})[0] || '') + '<br>' + esc(x.choice || '') + (x.note ? ' — “' + esc(x.note) + '”' : '') + answer(x) + '</div>'; }).join('') + (g.list.length > 3 ? '<p class="er-did">' + V.t('and {n} more', { n: g.list.length - 3 }) + '</p>' : '')
        : (titles.length ? '<p class="er-its">' + some(titles, 4) + '</p>' : '') + (SAID[g.cause] ? '<p class="er-said">' + saidMost(g.list) + '</p>' : '') + '<p class="er-did">' + (held || c[2]) + '</p>') +
      '<p class="er-res small" hidden></p>' +
      '<div class="btn-row">' + fixHtml + (g.cause === 'slow' ? '<button class="btn sm adm-only" data-gfix="times">' + V.t('What takes the time') + '</button>' : '') + (open ? '<button class="btn sm" data-gdone>' + V.icon('check') + ' ' + V.t('Done') + '</button>' : '') + '</div>' +
      '<div class="er-list" hidden></div></article>';
  };

  var draw = function (body) {
    if (!body) return;
    V.api('/api/admin/errors' + (state.k ? '?k=' + encodeURIComponent(state.k) : '')).then(function (R) {
      if (!body.isConnected) return;
      // (What's new is by when this page was last opened: kept for as long as it stays open, whatever is pressed on it.)
      if (body._seen === undefined) { body._seen = R.seen || 0; if (!state.k) V.put('/api/admin/errors/seen', {}).catch(function () {}); }
      var seen = body._seen, all = R.issues;
      var open = all.filter(function (x) { return x.status === 'open'; }), fixed = all.filter(function (x) { return x.status === 'fixed'; });
      var list = state.show === 'open' ? open : state.show === 'fixed' ? fixed : all;
      var groups = [];
      // (3.2.0: by a title, a person or a device — "Dana says it didn't play" — in what's reported, as it's typed.)
      var has = function (x, q) { return V.norm([x.title, x.note, x.choice, x.where, (x.who || []).join(' '), Object.keys(x.items || {}).join(' '), Object.keys(x.devices || {}).join(' ')].join(' ')).indexOf(q) >= 0; };
      // (What looks over, put away in one go: whatever comes back is there again by itself.)
      var gone = open.filter(function (x) { return x.over && x.last <= seen; });
      var overHtml = function () {
        if (!gone.length || state.show !== 'open' || state.q) return '';
        return '<div class="er-over">' + V.icon('check', 'ok') + ' <span>' + V.tn(gone.length, '{n} report looks over: it hasn’t come back for much longer than it used to take.', '{n} reports look over: they haven’t come back for much longer than they used to take.') + '</span> <button class="btn sm" data-putaway>' + V.t('Put away') + '</button></div>';
      };
      var groupsHtml = function () {
        var q = V.norm(state.q || ''), l = q ? list.filter(function (x) { return has(x, q); }) : list;
        groups = V.errorGroups(l, seen);
        var play = groups.filter(function (g) { return PLAYING[g.cause]; }), rest = groups.filter(function (g) { return !PLAYING[g.cause]; });
        return overHtml() + (play.length ? '<h2 class="er-h2">' + V.t('Playing') + '</h2><div class="er-gs">' + play.map(function (g) { return groupHtml(g, R, seen); }).join('') + '</div>' : '') +
          (rest.length ? '<h2 class="er-h2">' + V.t('The app and the server') + '</h2><div class="er-gs">' + rest.map(function (g) { return groupHtml(g, R, seen); }).join('') + '</div>' : '') +
          (groups.length ? '' : '<p class="attn-ok">' + (q ? V.t('Nothing was reported about “{q}”.', { q: esc(state.q) }) : V.icon('check', 'ok') + ' ' + (all.length ? V.t('Nothing here.') : V.t('No problems reported yet.'))) + '</p>');
      };
      var were = V.$$('.er-g.open', body).map(function (x) { return x.getAttribute('data-g'); });
      if (all.length < 7) state.q = '';
      var name = R.about ? R.about.n || (V.entry(R.about.k) || {}).n || '' : '';
      body.innerHTML = (R.about ? '<p class="er-about"><span>' + (name ? V.t('About “{name}”', { name: esc(name) }) : V.t('About one title')) + '</span> <a class="btn sm" href="#/admin/errors">' + V.t('All the reports') + '</a></p>' : '') + '<div class="er-bar"><div class="chips" role="group" aria-label="' + V.t('Show') + '">' +
        [['open', V.tc('reports', 'Open'), open.length], ['fixed', V.t('Fixed'), fixed.length], ['all', V.t('All'), all.length]].map(function (c) { return '<button class="chip' + (state.show === c[0] ? ' on' : '') + '" data-show="' + c[0] + '" aria-pressed="' + (state.show === c[0]) + '">' + c[1] + ' <small>' + c[2] + '</small></button>'; }).join('') + '</div>' +
        '<button class="icon-btn" data-more aria-label="' + V.t('More') + '">' + V.icon('dots') + '</button></div>' +
        (R.on ? '' : '<div class="note warn">' + V.icon('info') + ' <span>' + V.t('Devices aren’t sending reports: only what somebody reports themselves comes in.') + '</span> <button class="btn sm adm-only" data-turnon>' + V.t('Turn on') + '</button></div>') +
        (all.length < 7 ? '' : '<input class="input er-q" type="search" value="' + esc(state.q || '') + '" placeholder="' + V.t('A title, a person or a device') + '" aria-label="' + V.t('A title, a person or a device') + '">') +
        '<div class="er-out">' + groupsHtml() + '</div>';
      var qi = V.$('.er-q', body);
      if (qi) qi.addEventListener('input', V.debounce(function () { state.q = qi.value.trim(); V.$('.er-out', body).innerHTML = groupsHtml(); }, 120));
      var groupOf = function (el) { var id = el.closest('.er-g').getAttribute('data-g'); return groups.filter(function (g) { return g.id === id; })[0]; };
      var openGroup = function (art, on) {
        var box = V.$('.er-list', art), g = groupOf(art), b = V.$('[data-gopen]', art);
        art.classList.toggle('open', on);
        b.setAttribute('aria-expanded', on ? 'true' : 'false');
        box.hidden = !on;
        if (!on || box.firstChild) return;
        box.innerHTML = g.list.map(function (x) { return issueHtml(x, R, seen); }).join('');
        V.$$('.er-issue', box).forEach(function (d) { d.addEventListener('toggle', function () { if (d.open && !d._loaded) { d._loaded = true; detail(V.$('.er-body', d), d.dataset.id); } }); });
        // (Only one: its details at once.)
        if (g.list.length === 1) V.$('.er-issue', box).open = true;
      };
      V.$$('.er-g', body).forEach(function (a) { if (were.indexOf(a.getAttribute('data-g')) >= 0) openGroup(a, true); });
      // (Come for one title, and it's one thing: open.)
      if (R.about && groups.length === 1 && !were.length) openGroup(V.$('.er-g', body), true);
      var mark = function (ids, status) { return V.put('/api/admin/errors/some', { ids: ids, status: status }); };
      // (A fault on the server is back at its next time, whatever the version: a full disk isn't the app's to mend.)
      var putAway = function (ids, any) {
        return mark(ids, 'fixed').then(function () {
          V.toast(any ? V.t('Put away — it’s back if it happens again') : V.t('Put away — it’s back if it happens again on a newer version'), { action: { label: V.t('Undo'), fn: function () { mark(ids, 'open').then(function () { draw(body); }).catch(V.fail); } } });
          draw(body);
        }).catch(V.fail);
      };
      var setOn = function (on) { return V.put('/api/admin/errors-settings', { on: on }).then(function (r) { V.toast(r.on ? V.t('Collecting error reports') : V.t('Error reports off')); draw(body); }).catch(V.fail); };
      var clear = function (what) { V.confirm(what === 'all' ? V.t('Delete every error report?') : V.t('Delete the ones marked fixed?'), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) V.del('/api/admin/errors/' + what).then(function () { draw(body); }).catch(V.fail); }); };
      var fixes = {
        speed: function () { V.speedTest({ admin: true, all: true }); },
        times: function () { V.adminGo('stats', 'Time to start'); },
        watching: function () { V.router.go('#/admin/overview'); },
        health: function () { V.router.go('#/admin/health'); },
        acct: function (g, res) {
          return V.api('/api/admin/accounts/check', { method: 'POST' }).then(function (r) {
            var ls = (S.admin.lists || []).filter(function (l) { return r.some(function (x) { return x.id === l.id && x.account; }) && (!g.who || l.name === g.who); });
            res.innerHTML = ls.length ? ls.map(function (l) { return V.adminAccountLine(Object.assign({}, l, { account: r.filter(function (x) { return x.id === l.id; })[0].account })); }).join('<br>') : V.t('The provider didn’t answer. Try again in a minute.');
            res.hidden = false;
          });
        },
        fetch: function (g) {
          var ls = (S.admin.lists || []).filter(function (l) { return g.who ? l.name === g.who : l.enabled !== false; });
          return ls.reduce(function (p, l) { return p.then(function () { return V.api('/api/admin/lists/' + l.id + '/refresh', { method: 'POST' }).then(function (r) { V.listFetched(r, l); }); }); }, Promise.resolve());
        }
      };
      body.onclick = function (e) {
        var c = e.target.closest('[data-show]');
        if (c) { state.show = c.dataset.show; draw(body); return; }
        var m = e.target.closest('[data-more]');
        if (m) {
          var adm = S.profile.admin;
          V.menu(m, [
            adm && open.length ? { label: V.t('Download open ones (.txt)'), icon: 'download', fn: function () { location.href = '/api/admin/errors-report.txt'; } } : null,
            adm ? { label: V.t('Collect error reports'), checked: !!R.on, fn: function () { setOn(!R.on); } } : null,
            { label: V.t('What’s in a report'), icon: 'help', fn: function () { V.dialog({ title: V.t('What’s in a report'), body: '<p>' + V.t('When something goes wrong on a device — a bug in the app, a title that won’t play, a page that freezes — the device tells the server, with what’s needed to fix it: the error and the line of code, the device and browser, what was playing and how, and what happened just before. Server errors are here too. Passwords, PINs and stream logins are never included. The same list is kept in <code>error-reports.txt</code> in the data folder.') + '</p>', actions: [{ label: V.t('Close'), primary: true }] }); } },
            adm && fixed.length ? { label: V.t('Clear fixed'), icon: 'trash', fn: function () { clear('fixed'); } } : null,
            adm && all.length ? { label: V.t('Clear all'), icon: 'trash', danger: true, fn: function () { clear('all'); } } : null
          ]);
          return;
        }
        if (e.target.closest('[data-turnon]')) return setOn(true);
        if (e.target.closest('[data-putaway]')) return putAway(gone.map(function (x) { return x.id; }));
        var art = e.target.closest('.er-g');
        if (!art) return;
        if (e.target.closest('[data-gopen]')) return openGroup(art, !art.classList.contains('open'));
        var f = e.target.closest('[data-gfix]');
        if (f && !f.disabled) {
          var p = fixes[f.dataset.gfix](groupOf(art), V.$('.er-res', art));
          if (p) { var was = f.innerHTML; f.disabled = true; f.innerHTML = '<span class="spinner sm"></span> ' + was; var back = function () { f.disabled = false; f.innerHTML = was; }; p.then(back, function (er) { back(); V.fail(er); }); }
          return;
        }
        if (e.target.closest('[data-gdone]')) {
          var g0 = groupOf(art);
          putAway(g0.list.filter(function (x) { return x.status === 'open'; }).map(function (x) { return x.id; }), g0.cause === 'server');
        }
      };
    }).catch(function (e) { body.innerHTML = V.failed(e); });
  };
  V.adminTabs.errors = function (body) {
    var k = /[?&]k=([^&]*)/.exec(location.hash);
    state.q = ''; state.k = '';
    if (k) { try { state.k = decodeURIComponent(k[1]); } catch (e) {} state.show = 'open'; }
    body.innerHTML = '<div class="spinner"></div>'; draw(body);
  };
})();
