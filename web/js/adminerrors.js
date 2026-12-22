/* Admin → Error reports: problems sent automatically by viewers' devices (errors.js) and the server, grouped into
   issues. Each opens to the latest report in full: the error, where in the code (file, line and the line itself), the
   device, what was playing, and what happened just before. "Copy report" puts all of it on the clipboard as text. */
'use strict';
(function () {
  (V.adminExtraTabs = V.adminExtraTabs || []).push(['errors', V.t('Error reports'), 'stats']);
  var state = { show: 'open', kind: '' };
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
      '<h4>' + V.t('Device') + '</h4><p class="small">' + esc(dev) + '</p>' + kv(c, ['player', 'device', 'screen', 'viewport', 'conn', 'online', 'tv', 'touch']) +
      ((s.crumbs || []).length ? '<h4>' + V.t('Before it happened') + '</h4><ol class="er-crumbs">' + s.crumbs.map(function (b) { return '<li><span class="dim">−' + V.num((b.t || 0) / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s</span> <b>' + esc(b.k) + '</b> ' + esc(b.m) + '</li>'; }).join('') + '</ol>' : '') +
      '</div>';
  };

  var detail = function (box, id) {
    box.innerHTML = '<div class="spinner sm"></div>';
    V.api('/api/admin/errors/' + id).then(function (is) {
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

  var draw = function (body) {
    if (!body) return;
    V.api('/api/admin/errors').then(function (R) {
      var all = R.issues;
      var open = all.filter(function (x) { return x.status === 'open'; }), fixed = all.filter(function (x) { return x.status === 'fixed'; });
      var kinds = {}; all.forEach(function (x) { kinds[x.kind] = (kinds[x.kind] || 0) + 1; });
      // (A kind chosen before that has no reports left — cleared, deleted: its picker can be gone, leaving "Nothing here" for good.)
      if (state.kind && !kinds[state.kind]) state.kind = '';
      var list = (state.show === 'open' ? open : state.show === 'fixed' ? fixed : all).filter(function (x) { return !state.kind || x.kind === state.kind; });
      body.innerHTML = '<section class="card-sec"><div class="sec-h"><h2>' + V.t('Error reports') + '</h2><a class="btn sm adm-only" href="/api/admin/errors-report.txt" download>' + V.icon('download') + ' ' + V.t('Download open ones (.txt)') + '</a></div>' +
        '<p class="dim">' + V.t('When something goes wrong on a device — a bug in the app, a title that won’t play, a page that freezes — the device tells the server, with what’s needed to fix it: the error and the line of code, the device and browser, what was playing and how, and what happened just before. Server errors are here too. Passwords, PINs and stream logins are never included. The same list is kept in <code>error-reports.txt</code> in the data folder.') + '</p>' +
        '<label class="switch adm-only"><input type="checkbox" data-on' + (R.on ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Collect error reports') + '</b><small>' + V.t('From every device, automatically') + '</small></span></label></section>' +
        '<div class="chips" role="group" aria-label="' + V.t('Show') + '">' +
        [['open', V.tc('reports', 'Open'), open.length], ['fixed', V.t('Fixed'), fixed.length], ['all', V.t('All'), all.length]].map(function (c) { return '<button class="chip' + (state.show === c[0] ? ' on' : '') + '" data-show="' + c[0] + '" aria-pressed="' + (state.show === c[0]) + '">' + c[1] + ' <small>' + c[2] + '</small></button>'; }).join('') +
        (Object.keys(kinds).length > 1 ? '<select class="input sm er-kind" aria-label="' + V.t('Kind') + '"><option value="">' + V.t('Every kind') + '</option>' + Object.keys(kinds).map(function (k) { return '<option value="' + k + '"' + (state.kind === k ? ' selected' : '') + '>' + esc(V.tm(R.kinds[k] || k)) + ' (' + kinds[k] + ')</option>'; }).join('') + '</select>' : '') +
        '</div>' +
        (list.length ? '<div class="er-list">' + list.map(function (x) {
          var devs = Object.keys(x.devices || {}).length;
          return '<details class="er-issue' + (x.status === 'fixed' ? ' fixed' : '') + '" data-id="' + x.id + '"><summary>' +
            '<span class="er-kind-ic">' + V.icon(ICON[x.kind] || 'info') + '</span><span class="er-sum"><span class="er-title">' + esc(x.title) + '</span>' +
            (x.kind === 'user' && x.note ? '<span class="er-note">“' + esc(x.note) + '”</span>' : '') +
            '<span class="small dim">' + esc(V.tm(x.label)) + ' ' + V.t('· <b>{count}×</b> · {count2} · last', { count: x.count, count2: V.plural(devs, 'device') }) + ' ' + when(x.last) + (x.where ? ' · <code>' + esc(x.where) + '</code>' : '') + (x.reopened ? ' · <span class="err">' + V.t('came back') + '</span>' : '') + (x.status === 'fixed' ? ' ' + V.t('· fixed') : '') +
            // (Only seen on versions of the app before the one devices load now: it may well be fixed already.)
            (x.status === 'open' && x.kind !== 'server' && R.current && x.versions && x.versions.length && x.versions.indexOf(R.current) < 0 ? ' · <span class="er-old" title="' + V.t('Every report of this came from an older version of the app') + '">' + V.t('not seen since the last update') + '</span>' : '') + '</span></span></summary>' +
            '<div class="er-body"></div></details>';
        }).join('') + '</div>' : '<p class="dim">' + (all.length ? V.t('Nothing here.') : V.t('No problems reported yet.')) + '</p>') +
        (all.length ? '<div class="btn-row adm-only">' + (fixed.length ? '<button class="btn sm" data-clear="fixed">' + V.t('Clear fixed') + '</button>' : '') + '<button class="btn sm danger" data-clear="all">' + V.t('Clear all') + '</button></div>' : '');
      V.$$('.er-issue', body).forEach(function (d) {
        d.addEventListener('toggle', function () { if (d.open && !d._loaded) { d._loaded = true; detail(V.$('.er-body', d), d.dataset.id); } });
      });
      var ks = V.$('.er-kind', body);
      if (ks) ks.onchange = function () { state.kind = ks.value; draw(body); };
      V.$('[data-on]', body).onchange = function (e) { V.put('/api/admin/errors-settings', { on: e.target.checked }).then(function (r) { V.toast(r.on ? V.t('Collecting error reports') : V.t('Error reports off')); }).catch(function (er) { e.target.checked = !e.target.checked; V.fail(er); }); }; // (put back when it didn't save)
      body.onclick = function (e) {
        var c = e.target.closest('[data-show]');
        if (c) { state.show = c.dataset.show; draw(body); return; }
        var cl = e.target.closest('[data-clear]');
        if (cl) V.confirm(cl.dataset.clear === 'all' ? V.t('Delete every error report?') : V.t('Delete the ones marked fixed?'), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) V.del('/api/admin/errors/' + cl.dataset.clear).then(function () { draw(body); }).catch(V.fail); });
      };
    }).catch(function (e) { body.innerHTML = V.failed(e); });
  };
  V.adminTabs.errors = function (body) { body.innerHTML = '<div class="spinner"></div>'; draw(body); };
})();
