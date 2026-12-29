/* Channel health: the small "may be down" mark on channels that keep failing (Live TV, the guide, a channel's page),
   and Admin → Channel health — per provider up/down and 7-day success rate, channels failing now with what went
   wrong and which backups work, the background checker's settings and "Check now". See lib/health.js. */
'use strict';
(function () {
  (V.adminExtraTabs = V.adminExtraTabs || []).push(['health', V.t('Channel health'), 'channels']);

  // ------------------------------------------------------------ the "may be down" mark
  S.down = {};
  var downV = 0, downAt = 0, loading = false;
  var MARK_TITLE = V.t('This channel hasn’t played the last few times anyone tried');
  V.isDown = function (k) { return !!(S.down && S.down[k]); };
  /** A small "May be down" badge to go after a channel's name, or ''. */
  V.downMark = function (c) {
    return c && V.isDown(c.k) ? '<span class="dn-badge" title="' + MARK_TITLE + '">' + V.icon('pulse', 'tiny') + '<span class="dn-t">' + V.t('May be down') + '</span></span>' : '';
  };
  // Pages already drawn: add or take away the badge where the list changed (Live TV rows, the guide's channels).
  var refreshMarks = function () {
    V.$$('.chr[data-k] .dn-row, .g-ch[data-k] .dn-row').forEach(function (el) {
      var row = el.closest('[data-k]'), k = row.dataset.k, has = V.$('.dn-badge', el);
      if (V.isDown(k) && !has) el.insertAdjacentHTML('beforeend', V.downMark({ k: k }));
      else if (!V.isDown(k) && has) has.parentNode.removeChild(has);
      // (The words in the app's language: an English-only check added them again on every refresh in other languages.)
      var lab = row.getAttribute('aria-label') || '', mayBe = V.t('(may be down)');
      if (V.isDown(k) && lab.indexOf(mayBe) < 0) row.setAttribute('aria-label', lab + ' ' + mayBe);
      else if (!V.isDown(k)) row.setAttribute('aria-label', lab.replace(' ' + mayBe, ''));
    });
  };
  var load = function () {
    if (loading || !S.profile) return;
    loading = true;
    V.api('/api/health/down').then(function (r) {
      var m = {}, before = Object.keys(S.down || {}).sort().join();
      (r.keys || []).forEach(function (k) { m[k] = 1; });
      S.down = m; downV = r.v; downAt = Date.now();
      if (Object.keys(m).sort().join() !== before) { refreshMarks(); V.emit('health-down'); }
    }).catch(function () {}).then(function () { loading = false; });
  };
  V.on('catalog', function () { if (Date.now() - downAt > 5 * 60e3) load(); });
  V.on('health-v', function (d) { if (d && d.v !== downV) load(); });
  setInterval(function () { if (!document.hidden && Date.now() - downAt > 15 * 60e3) load(); }, 60e3);

  // ------------------------------------------------------------ Admin → Channel health
  var esc = V.esc;
  var mem = { list: '', show: '', q: '' };
  var STATE = { up: [V.tc('state', 'Up'), 'ok'], down: [V.t('Down'), 'bad'], problems: [V.t('Problems'), 'warn'], unknown: [V.t('Not enough plays yet'), ''] };
  var hh = function (h) { return (h < 10 ? '0' : '') + h + ':00'; };
  var dur = function (s) { return s < 90 ? V.t('{s} seconds', { s: Math.round(s) }) : s < 5400 ? V.t('{n} minutes', { n: Math.round(s / 60) }) : V.t('{n} hours', { n: V.num(Math.round(s / 360) / 10) }); };

  var bars = function (p) {
    var max = 1;
    p.days.forEach(function (d) { max = Math.max(max, d.ok + d.fail); });
    var label = p.days.map(function (d, i) { return (6 - i === 0 ? V.t('today') : V.t('{n} days ago', { n: (6 - i) })) + V.t(': {ok} worked, {fail} failed', { ok: d.ok, fail: d.fail }); }).join('; ');
    return '<span class="hl-bars" role="img" aria-label="' + V.t('Last 7 days —') + ' ' + esc(label) + '">' + p.days.map(function (d) {
      var t = d.ok + d.fail, h = t ? Math.max(12, Math.round(t / max * 100)) : 0;
      return '<span class="hl-bar" title="' + V.t('{ok} worked, {fail} failed', { ok: d.ok, fail: d.fail }) + '"><i style="height:' + h + '%"><b style="height:' + (t ? Math.round(d.fail / t * 100) : 0) + '%"></b></i></span>';
    }).join('') + '</span>';
  };

  var provHtml = function (p, A) {
    var s = STATE[p.state] || STATE.unknown;
    var job = p.job, running = job && !job.done;
    var est = p.estimate || {};
    var line = p.rate === null ? '<span class="dim">' + V.t('No plays or checks in the last 7 days.') + '</span>' : V.t('<b>{rate}%</b> of {count} worked in the last 7 days', { rate: p.rate, count: V.plural(p.ok + p.fail, 'attempt') });
    var now = p.current ? V.t('Checking “{n}”…', { n: esc(p.current.n) }) : running ? (p.waiting ? V.t('Waiting: {waiting}', { waiting: esc(V.tm(p.waiting)) }) : V.t('Checking…')) : p.waiting && A.opts.on && A.inWindow ? V.t('Waiting: {waiting}', { waiting: esc(V.tm(p.waiting)) }) : '';
    // (Nothing has been played from it lately, and it isn't being checked: one line says so.)
    var quiet = p.rate === null && !running && !now && !p.lastOk && !p.lastFail && !(job && job.done);
    return '<li class="hl-prov" data-id="' + esc(p.id) + '"><div class="hl-ph"><b>' + esc(p.name) + '</b><span class="chip sm hl-st ' + s[1] + '">' + s[0] + '</span>' + (p.enabled ? '' : '<span class="chip sm">' + V.t('Off') + '</span>') + '<span class="sp"></span>' +
      (p.checkable ? (running ? '<button class="btn sm" data-stop>' + V.icon('x') + ' ' + V.t('Stop checking') + '</button>' : '<button class="btn sm" data-check>' + V.icon('pulse') + ' ' + V.t('Check now') + '</button>') : '') + '</div>' +
      (quiet ? '' : '<div class="hl-pb">' + bars(p) + '<div class="hl-pt small"><div>' + line + '</div>' +
      (p.failingNow ? '<div>' + V.t('{count} failing now', { count: V.plural(p.failingNow, 'channel') }) + (p.state !== 'down' && p.lastOk ? ' <span class="dim">' + V.t('— the provider itself works') + '</span>' : '') + '</div>' : '') +
      '<div class="dim">' + (p.lastOk ? V.t('Last worked {lastOk}', { lastOk: V.fmtAgo(p.lastOk) }) : V.t('No success recorded')) + (p.lastFail ? ' ' + V.t('· last failure') + ' ' + V.fmtAgo(p.lastFail) + (p.lastErr ? ': ' + esc(shortErr(p.lastErr)) : '') : '') + '</div></div></div>') +
      (p.checkable ? '<div class="small dim">' + V.plural(p.channels, 'live channel') + ' ' + V.t('· {checked} checked in the last day', { checked: p.checked }) + (est.copies ? ' ' + V.t('· a full check takes about') + ' ' + dur(est.seconds) + (A.opts.on && est.nights > 1 ? ' ' + V.t('({nights} nights)', { nights: est.nights }) : '') : '') + (p.limit === 1 ? ' ' + V.t('· one stream at a time') : p.limit === null ? ' ' + V.t('· stream limit unknown') : '') + '</div>' : '<div class="small dim">' + V.t('This kind of list isn’t checked in the background; plays still count.') + '</div>') +
      (running && job ? '<div class="small hl-run">' + (p.current ? '<span class="spinner sm"></span> ' : '') + now + ' <span class="dim">' + V.t('· {n} of {total} done, {fail} failed', { n: job.n, total: job.total, fail: job.fail }) + '</span></div>' : now ? '<div class="small hl-run">' + now + '</div>' : job && job.done ? '<div class="small dim">' + V.t('Last “Check now” {x} {done}: {n} checked, {fail} failed.', { x: (job.stopped ? V.t('stopped') : V.t('finished')), done: V.fmtAgo(job.done), n: job.n, fail: job.fail }) + '</div>' : '') +
      (p.checkable ? '<label class="check small adm-only hl-gentle"><input type="checkbox" data-gentle' + (p.gentle ? ' checked' : '') + '><span>' + V.t('Check gently') + ' <span class="dim">' + V.t('(one every 45 seconds, at most 120 a night)') + '</span></span></label>' : '') + '</li>';
  };

  /** What a copy that didn't play said, in a few words: the whole sentence, twice a channel, was a page for four channels. */
  var shortErr = function (e) {
    e = String(e || '');
    var m = /\((\d{3})\)|HTTP (\d{3})/.exec(e), code = m ? ' (' + (m[1] || m[2]) + ')' : '';
    if (/doesn’t exist|Not found/.test(e)) return V.t('Not there any more') + code;
    if (/refused/i.test(e) && !/refused to connect/.test(e)) return V.t('Refused') + code;
    if (/server had a problem/.test(e)) return V.t('The provider had a problem') + code;
    return V.tm(e);
  };
  var copyHtml = function (c, f, A) {
    var where = esc(A.names[c.list] || V.t('Removed list')) + (c.alt < 0 ? '' : ' <span class="dim">' + V.t('(backup {x})', { x: (c.alt + 1) }) + '</span>');
    if (!c.failing) return '<li class="hl-copy">' + where + ' · ' + (c.works ? '<span class="ok-t">' + V.icon('check', 'tiny') + ' ' + V.t('works') + '</span> <span class="dim">' + V.fmtAgo(c.lastOk) + '</span>' : '<span class="dim">' + V.t('not tried lately') + '</span>') + (f.prefer === c.id ? ' ' + V.t('· <b>plays first</b>') : '') + '</li>';
    return '<li class="hl-copy bad">' + where + ' · <span class="err" title="' + esc(V.tm(c.err)) + '">' + esc(shortErr(c.err) || V.t('Didn’t play')) + '</span> <span class="dim">' + V.t('· {count} in a row', { count: V.plural(c.n, 'time') }) + (c.since ? V.t(', since {since}', { since: V.fmtAgo(c.since) }) : '') + (c.by === 'c' ? ' ' + V.t('· last seen by a check') : '') + '</span>' + (f.prefer === c.id ? ' ' + V.t('· <b>plays first</b>') : '') + '</li>';
  };

  var rowHtml = function (f, A) {
    var work = f.copies.filter(function (c) { return c.works && c.id !== f.prefer; })[0];
    var main = f.copies[0];
    var idle = function (c) { return !c.failing && !c.works && f.prefer !== c.id; }, rest = f.copies.filter(idle).length;
    return '<li class="hl-row" data-k="' + esc(f.k) + '">' + V.art(f.logo, f.n, 'art sm') +
      '<div class="hl-main"><div><b>' + esc(f.n) + '</b> <span class="dim small">' + (f.num ? f.num + ' · ' : '') + esc(f.g) + '</span>' + (f.down ? ' <span class="chip sm bad">' + V.t('Marked “may be down”') + '</span>' : f.allDown ? ' <span class="chip sm warn">' + V.t('No copy works') + '</span>' : f.backup ? ' <span class="chip sm">' + V.t('A backup works') + '</span>' : '') + '</div>' +
      '<ul class="hl-copies">' + f.copies.filter(function (c) { return !idle(c); }).map(function (c) { return copyHtml(c, f, A); }).join('') + (rest ? '<li class="hl-copy dim">' + V.tn(rest, '{n} other copy not tried lately', '{n} other copies not tried lately') + '</li>' : '') + '</ul></div>' +
      '<div class="hl-acts">' + (f.prefer ? '<button class="btn sm" data-prefer="">' + V.t('Back to the usual order') + '</button>' : work && main.failing && work.id !== main.id ? '<button class="btn sm" data-prefer="' + esc(work.id) + '">' + V.t('Use the backup first') + '</button>' : '') +
      '<button class="btn sm" data-hide>' + V.t('Hide') + '</button><button class="btn sm ghost" data-forget>' + V.t('Forget') + '</button></div></li>';
  };

  V.adminTabs.health = function (body) {
    var A = null, timer = null;
    var qs = function () { return 'list=' + encodeURIComponent(mem.list) + '&show=' + encodeURIComponent(mem.show) + '&q=' + encodeURIComponent(mem.q) + '&n=200'; };
    var seq = 0;
    var load = function () {
      var mine = ++seq;
      return V.api('/api/admin/health?' + qs()).then(function (r) {
        // (An older answer arriving after a newer one — typing in the search — mustn't draw over it.)
        if (!body.isConnected || mine !== seq) return;
        // (A provider picked before that's been removed since: its option is gone, so the filter showed "Every provider"
        // while still asking for that one — "Nothing matches", and picking "Every provider" again changed nothing.)
        if (mem.list && !r.providers.some(function (p) { return p.id === mem.list; })) { mem.list = ''; return load(); }
        A = r; draw();
        clearTimeout(timer);
        if (r.providers.some(function (p) { return (p.job && !p.job.done) || p.current; })) timer = setTimeout(load, 3000);
      }).catch(function (e) { if (body.isConnected && mine === seq) body.innerHTML = V.failed(e); });
    };
    var draw = function () {
      var o = A.opts, sm = A.summary;
      var keep = focusKey();
      var hours = function (cur) { var h = ''; for (var i = 0; i < 24; i++) h += '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + hh(i) + '</option>'; return h; };
      // (Every channel of a provider tried now: at the top as well as on the provider's own card, further down.)
      var can = A.providers.filter(function (p) { return p.checkable && p.enabled && !(p.job && !p.job.done); });
      var checkBtn = can.length ? '<button class="btn sm" data-checkany>' + V.icon('pulse') + ' ' + V.t('Check now') + '</button>' : '';
      var tabs = [['', V.t('Failing'), sm.failing], ['down', V.t('No copy works'), sm.down], ['backup', V.t('A backup works'), sm.backup]];
      body.innerHTML =
        (sm.failing ? '<div class="hl-top"><div class="chips" role="group" aria-label="' + V.t('Show') + '">' + tabs.map(function (x) { return '<button class="chip' + (x[0] === mem.show ? ' on' : '') + '" data-show="' + x[0] + '" aria-pressed="' + (x[0] === mem.show) + '">' + x[1] + ' <small>' + x[2] + '</small></button>'; }).join('') + '</div>' + checkBtn + '</div>' +
          (sm.failing > 5 || mem.q || mem.list ? '<div class="page-tools hl-tools"><input class="input" type="search" data-f="q" value="' + esc(mem.q) + '" placeholder="' + V.t('Find a channel') + '" aria-label="' + V.t('Find a channel') + '">' +
          (A.providers.length > 1 ? '<select class="input" data-f="list" aria-label="' + V.t('Provider') + '"><option value="">' + V.t('Every provider') + '</option>' + A.providers.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === mem.list ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' : '') + '</div>' : '') +
          (A.failing.items.length ? '<ul class="hl-list">' + A.failing.items.map(function (f) { return rowHtml(f, A); }).join('') + '</ul>' + (A.failing.total > A.failing.items.length ? '<p class="dim small">' + V.t('Showing {count} of {total}. Narrow it down with the search or filters.', { count: A.failing.items.length, total: A.failing.total }) + '</p>' : '') : '<p class="dim">' + V.t('Nothing matches.') + '</p>') +
          '<div class="btn-row"><button class="btn sm ghost" data-forgetall>' + V.t('Forget all failures') + '</button></div>'
          : '<div class="hl-top"><p class="attn-ok">' + V.icon('check', 'ok') + ' ' + V.t('No channel is failing right now.') + '</p>' + checkBtn + '</div>') +
        '<section class="card-sec"><h2>' + V.t('Providers') + '</h2>' + (A.providers.length ? '<ul class="hl-provs">' + A.providers.map(function (p) { return provHtml(p, A); }).join('') + '</ul>' : '<p class="dim">' + V.t('No lists yet.') + '</p>') + '</section>' +
        '<details class="card-sec hl-set adm-only"' + (mem.setOpen ? ' open' : '') + '><summary><b>' + V.icon('sliders') + ' ' + V.t('Background checks and settings') + '</b> <span class="dim">' + (o.on ? V.t('checking {hh}–', { hh: hh(o.from) }) + hh(o.to) : V.t('background checks off')) + '</span></summary>' +
        '<label class="switch"><input type="checkbox" data-o="on"' + (o.on ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Check live channels in the background') + '</b><small>' + V.t('One channel at a time, a few seconds apart, in the hours below. A check asks for a moment of the stream (an HLS playlist and its newest segment, or the first few KB) and closes it.') + '</small></span></label>' +
        '<div class="grid2 small-grid"><label class="field"><span>' + V.t('From') + '</span><select class="input" data-o="from">' + hours(o.from) + '</select></label><label class="field"><span>' + V.t('Until') + '</span><select class="input" data-o="to">' + hours(o.to) + '</select></label>' +
        '<label class="field"><span>' + V.t('Time between checks') + '</span><select class="input" data-o="gap">' + [5, 10, 20, 30, 60].map(function (s) { return '<option value="' + s + '"' + (s === o.gap ? ' selected' : '') + '>' + V.t('{s} seconds', { s: s }) + '</option>'; }).join('') + (([5, 10, 20, 30, 60].indexOf(o.gap) < 0) ? '<option value="' + o.gap + '" selected>' + V.t('{gap} seconds', { gap: o.gap }) + '</option>' : '') + '</select></label>' +
        '<label class="field"><span>' + V.t('Skip copies that failed their last…') + '</span><select class="input" data-o="skipAfter">' + [[0, V.t('Don’t skip')], [2, V.t('2 tries')], [3, V.t('3 tries')], [5, V.t('5 tries')]].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === o.skipAfter ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label></div>' +
        '<p class="small dim">' + V.t('Skipped copies are tried last instead of first when a channel plays; they’re never removed.') + '</p>' +
        '<label class="switch"><input type="checkbox" data-o="marks"' + (o.marks !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Show “may be down” on channels that keep failing') + '</b><small>' + V.t('Only when every copy failed several times in a row in the last 2 days, with no success since.') + (sm.marked ? ' ' + V.tn(sm.marked, '{n} has the mark now.', '{n} have the mark now.') : '') + '</small></span></label>' +
        '<p class="small dim">' + V.t('A check never runs while anyone is watching from that provider (or stopped a few minutes ago), during a connection test, or while another app or a conversion uses it — and it stops the moment someone presses Play. On a provider that allows one stream at a time (or whose limit isn’t known yet), checks wait until nobody else has the app open. Some providers count every check as a sign-in: tick “Check gently” for those.') + '</p></details>' +
        '<details class="card-sec hl-set hl-how"><summary><b>' + V.icon('help') + ' ' + V.t('How this is counted') + '</b></summary><p class="dim">' + V.t('Each time someone plays a channel, their device already tells the server whether it worked, from which provider and what went wrong. That’s counted here per channel and per provider, without opening anything extra. Channels whose every copy keeps failing get a “May be down” badge in Live TV, the guide and the channel’s page, so nobody keeps trying them.') + '</p></details>';
      if (keep) {
        var el = null;
        try { el = V.$(keep.sel, body) || (keep.alt && V.$(keep.alt, body)); } catch (e) {}
        if (el) { el.focus(); if (el.type === 'search') try { el.setSelectionRange(el.value.length, el.value.length); } catch (e2) {} }
      }
    };
    // (The page is drawn again after each change: keep the focus where it was, for keyboards and TV remotes.)
    var ATTRS = ['data-show', 'data-checkany', 'data-check', 'data-stop', 'data-gentle', 'data-o', 'data-f', 'data-prefer', 'data-hide', 'data-forget', 'data-forgetall'];
    var focusKey = function () {
      var a = document.activeElement;
      if (!a || !body.contains(a)) return null;
      var attr = ATTRS.filter(function (n) { return a.hasAttribute(n); })[0];
      if (!attr) return null;
      var box = a.closest('[data-id],[data-k]');
      var pre = box ? (box.hasAttribute('data-id') ? '[data-id="' + box.dataset.id + '"] ' : '[data-k="' + box.dataset.k + '"] ') : '';
      var v = a.getAttribute(attr);
      var other = attr === 'data-check' ? 'data-stop' : attr === 'data-stop' ? 'data-check' : '';
      return { sel: pre + '[' + attr + (v ? '="' + v + '"' : '') + ']', alt: other ? pre + '[' + other + ']' : '' };
    };
    body.onclick = function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var pv = b.closest('[data-id]'), row = b.closest('[data-k]');
      if (b.hasAttribute('data-checkany')) {
        var start = function (p) { V.api('/api/admin/health/lists/' + encodeURIComponent(p.id) + '/check', { method: 'POST' }).then(function () { V.toast(V.t('Checking the channels of {name}', { name: p.name })); load(); }).catch(function (x) { V.fail(x); load(); }); };
        var can = A.providers.filter(function (p) { return p.checkable && p.enabled && !(p.job && !p.job.done); });
        if (can.length === 1) start(can[0]); else V.menu(b, can.map(function (p) { return { label: p.name, hint: V.plural(p.channels, 'channel'), icon: 'pulse', fn: function () { start(p); } }; }));
      }
      else if (b.hasAttribute('data-show')) { mem.show = b.dataset.show; load(); }
      else if (b.hasAttribute('data-check')) { b.disabled = true; V.api('/api/admin/health/lists/' + encodeURIComponent(pv.dataset.id) + '/check', { method: 'POST' }).then(load).catch(function (x) { V.fail(x); load(); }); }
      else if (b.hasAttribute('data-stop')) V.del('/api/admin/health/lists/' + encodeURIComponent(pv.dataset.id) + '/check').then(load).catch(V.fail);
      else if (b.hasAttribute('data-prefer')) V.api('/api/admin/health/prefer', { body: { k: row.dataset.k, id: b.dataset.prefer } }).then(function () { V.toast(b.dataset.prefer ? V.t('That backup plays first from now on') : V.t('Back to the usual order')); load(); }).catch(V.fail);
      else if (b.hasAttribute('data-forget')) V.api('/api/admin/health/forget', { body: { k: row.dataset.k } }).then(load).catch(V.fail);
      else if (b.hasAttribute('data-forgetall')) V.confirm(V.t('Forget every failure recorded so far? The providers’ 7-day history goes too.'), { ok: V.t('Forget') }).then(function (ok) { if (ok) V.api('/api/admin/health/forget', { body: {} }).then(load).catch(V.fail); });
      else if (b.hasAttribute('data-hide')) {
        var f = A.failing.items.filter(function (x) { return x.k === row.dataset.k; })[0];
        // (Undo instead of a question: it's as easily shown again.)
        var hk = row.dataset.k, hide = function (on) { return V.put('/api/admin/channels/' + encodeURIComponent(hk), { hide: on }).then(load).catch(V.fail); };
        b.disabled = true;
        hide(true).then(function () { V.toast(V.t('“{x}” is hidden for everyone', { x: f ? f.n : V.t('this channel') }), { action: { label: V.t('Undo'), fn: function () { hide(null); } } }); });
      }
    };
    var notSaved = function (x) { V.fail(x); if (A && body.isConnected) draw(); }; // (the switches as they are saved)
    body.onchange = function (e) {
      var t = e.target;
      if (t.dataset.o) { var p = {}; p[t.dataset.o] = t.type === 'checkbox' ? t.checked : +t.value; V.put('/api/admin/health', p).then(function () { V.toast(V.t('Saved')); load(); }).catch(notSaved); }
      else if (t.hasAttribute('data-gentle')) { var g = {}; g[t.closest('[data-id]').dataset.id] = t.checked; V.put('/api/admin/health', { gentle: g }).then(function () { V.toast(t.checked ? V.t('This provider is checked gently') : V.t('Saved')); load(); }).catch(notSaved); }
      else if (t.dataset.f === 'list') { mem.list = t.value; load(); }
    };
    body.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('hl-set')) { if (!e.target.classList.contains('hl-how')) mem.setOpen = e.target.open; } }, true);
    body.oninput = V.debounce(function (e) { if (e.target.dataset.f === 'q') { mem.q = e.target.value.trim(); load(); } }, 300);
    var prevCleanup = V.pageCleanup;
    V.pageCleanup = function () { clearTimeout(timer); if (prevCleanup) prevCleanup(); };
    load();
  };
})();
