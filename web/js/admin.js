/* Admin: lists, guides, profiles, languages, playback, recommendations, brand, security, backup. */
'use strict';
V.route('admin', function (view, r) {
  // A manager (a role the admin gives a profile: Profiles) gets four sections of this and no more.
  var mgr = !S.profile.admin && V.canManage();
  var MGR_TABS = ['manage', 'channels', 'health', 'errors'];
  if (!S.profile.admin && !mgr) { view.innerHTML = V.empty(V.t('Admin only'), V.t('Only the admin profile can open this.')); return; }
  var tab = r.args[0] || (mgr ? 'manage' : 'overview');
  if (mgr && MGR_TABS.indexOf(tab) < 0) tab = 'manage';
  var names = { overview: V.t('Overview'), stats: V.t('Statistics'), lists: V.t('Lists'), guides: V.t('TV guides'), profiles: V.t('Profiles'), content: V.t('Languages & content'), categories: V.t('Categories'), playback: V.t('Playback'), network: V.t('Network & proxies'), recs: V.t('Recommendations'), brand: V.t('Brand'), security: V.t('Security'), mychannels: V.t('My channels'), outputs: V.t('Other apps'), integrations: V.t('Integrations'), api: V.t('API & automations'), apps: V.t('Backups & updates') };
  // The sections, in groups (a sidebar on big screens; group chips and sub-tabs on phones).
  var groups = [
    ['status', V.t('Status'), ['overview', 'stats', 'errors', 'health']],
    ['sources', V.t('Lists & channels'), ['lists', 'channels', 'guides', 'categories', 'mychannels']],
    ['viewing', V.t('Viewing'), ['playback', 'dvr', 'content', 'recs']],
    ['people', V.t('People & security'), ['profiles', 'security']],
    ['connect', V.t('Connections'), ['network', 'outputs', 'integrations', 'api']],
    ['system', V.t('System'), ['brand', 'apps']],
  ];
  // Sections added by other parts of the app: [id, label, after which section].
  (V.adminExtraTabs || []).forEach(function (t) {
    names[t[0]] = names[t[0]] || t[1];
    if (groups.some(function (g) { return g[2].indexOf(t[0]) >= 0; })) return;
    var g = groups.filter(function (x) { return x[2].indexOf(t[2]) >= 0; })[0] || groups[groups.length - 1];
    var i = g[2].indexOf(t[2]);
    g[2].splice(i < 0 ? g[2].length : i + 1, 0, t[0]);
  });
  if (mgr) { names.manage = V.t('Requests and lists'); groups = [['manage', V.t('Managing'), MGR_TABS.slice()]]; }
  groups.forEach(function (g) { g[2] = g[2].filter(function (id) { return names[id] && (V.adminTabs[id] || id === 'overview'); }); });
  // (Pages reached from inside another, like "Find guides": shown under that one's group.)
  var within = { findguides: 'guides' };
  var cur = within[tab] || tab;
  var group = groups.filter(function (g) { return g[2].indexOf(cur) >= 0; })[0] || groups[0];
  var link = function (id, cls) { return '<a class="' + cls + (id === cur ? ' on' : '') + '"' + (id === cur ? ' aria-current="page"' : '') + ' href="#/admin/' + id + '">' + V.esc(names[id]) + '</a>'; };
  view.innerHTML = V.pageHead(mgr ? V.t('Manage') : V.t('Admin')) + '<div class="adm' + (mgr ? ' is-mgr' : '') + '">' +
    '<nav class="adm-nav" aria-label="' + V.t('Admin sections') + '">' + groups.map(function (g) { return '<div class="adm-g"><div class="adm-gh">' + V.esc(g[1]) + '</div>' + g[2].map(function (id) { return link(id, 'adm-l'); }).join('') + '</div>'; }).join('') + '</nav>' +
    '<div class="adm-main">' +
    '<div class="adm-groups" role="tablist" aria-label="' + V.t('Admin groups') + '">' + groups.map(function (g) { return '<a role="tab" class="chip' + (g === group ? ' on' : '') + '" aria-selected="' + (g === group) + '" href="#/admin/' + g[2][0] + '">' + V.esc(g[1]) + '</a>'; }).join('') + '</div>' +
    (group[2].length > 1 ? '<div class="tabs adm-sub" role="tablist">' + group[2].map(function (id) { return '<a role="tab" class="tab' + (id === cur ? ' on' : '') + '" aria-selected="' + (id === cur) + '" href="#/admin/' + id + '">' + V.esc(names[id]) + '</a>'; }).join('') + '</div>' : '') +
    '<h2 class="adm-title">' + V.esc(names[cur] || V.t('Admin')) + '</h2>' +
    '<div class="admin-body"><div class="spinner"></div></div></div></div>';
  var on = V.$('.adm-groups .on', view);
  if (on && on.scrollIntoView) try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {}
  var body = V.$('.admin-body', view);
  V.api('/api/admin').then(function (A) {
    S.admin = A;
    // Left the page before this came back: don't draw (or start timers) into it — its clean-up has already run.
    if (!document.documentElement.contains(body)) return;
    (V.adminTabs[tab] || (mgr ? V.adminTabs.manage : V.adminTabs.overview))(body, A);
    if (V.adminFold) V.adminFold(tab, body); // (long pages: one line for each section, with what it's set to — adminnav.js)
    if (V.adminGuard) V.adminGuard(tab, body); // (what's changed there and has to be saved: adminnav.js)
    if (V.adminFocus) V.adminFocus(body);
    if (V.adminArrive) V.adminArrive(tab, body); // (from a search: at the setting itself — adminfind.js)
    // "Add a list" from an empty home page: straight to the form.
    if (tab === 'lists' && r.q.get('add') && /^#\/admin\/lists/.test(location.hash)) {
      try { history.replaceState(null, '', '#/admin/lists'); } catch (e) {}
      V.addListDialog().then(function (ok) { if (ok) V.router.refresh(); });
    }
  }).catch(function (e) { body.innerHTML = V.failed(e); });
});

V.adminSave = function (patch, msg) {
  return V.put('/api/admin/settings', patch).then(function (s) { S.admin.settings = s; V.toast(msg || V.t('Saved')); return s; }).catch(function (e) { V.fail(e); throw e; });
};

V.adminTabs = V.adminTabs || {}; // (web/js/later.js)

/** "Test" tries what is saved: with something else typed in these fields, that's said instead (true: go on and test). */
V.testsSaved = function (els) {
  var changed = els.filter(function (x) { return x && x.value.trim() !== x.defaultValue; })[0];
  if (changed) { V.toast(V.t('Save it first — the test uses what’s saved.'), { error: true }); changed.focus(); }
  return !changed;
};

/** A number field's value, or null when it's empty (put the saved value back then, rather than saving 0). */
V.adminNum = function (el, saved) {
  var v = String(el.value).trim();
  if (v === '' || isNaN(+v)) { el.value = saved === undefined || saved === null ? '' : saved; V.toast(V.t('Enter a number'), { error: true }); return null; }
  return +v;
};

/* A manager's first page: requests for more time, and fetching a list or guide again. (What a manager may ask the
   server for: MANAGER_API in server.js.) */
V.adminTabs.manage = function (body, A) {
  var when = function (s) { return s && s.at ? V.t('fetched {at}', { at: V.fmtAgo(s.at) }) : V.t('not fetched yet'); };
  var row = function (kind, x) {
    var s = x.status || {};
    return '<li class="mg-row" data-kind="' + kind + '" data-id="' + V.esc(x.id) + '"><div class="grow"><b>' + V.esc(x.name || V.t('Unnamed')) + '</b>' + (x.enabled === false ? ' <span class="chip sm">' + V.t('Off') + '</span>' : '') +
      '<div class="dim small">' + (s.error ? '<span class="err">' + V.esc(V.listTrouble(s)) + '</span> · ' : '') + (kind === 'lists' && s.count ? V.t('{count} entries ·', { count: s.count.toLocaleString(V.locale) }) + ' ' : '') + when(s) + '</div></div>' +
      '<button class="btn sm" data-refresh' + (x.enabled === false ? ' disabled' : '') + '>' + V.icon('refresh') + ' ' + V.t('Fetch again') + '</button></li>';
  };
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('Asking for more time') + '</h2><div data-mg-reqs><div class="spinner"></div></div></section>' +
    '<section class="card-sec"><h2>' + V.t('Lists') + '</h2><p class="dim">' + V.t('Channels missing, or a film that should be there by now? Fetch the list again.') + '</p>' + ((A.lists || []).length ? '<ul class="mg-list">' + A.lists.map(function (l) { return row('lists', l); }).join('') + '</ul>' : '<p class="dim">' + V.t('No lists yet.') + '</p>') + '</section>' +
    ((A.guides || []).length ? '<section class="card-sec"><h2>' + V.t('TV guides') + '</h2><ul class="mg-list">' + A.guides.map(function (g) { return row('guides', g); }).join('') + '</ul></section>' : '') +
    '<p class="dim small">' + V.icon('info', 'tiny') + ' ' + V.t('As a manager you can also fix channels, look at which channels are failing and deal with error reports — the other sections here. Settings, the lists’ own details, profiles, PINs and locks, backups and updates are the admin’s.') + '</p>';
  var box = V.$('[data-mg-reqs]', body);
  var fmt = function (m) { return m >= 60 ? (m % 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m / 60 + (m === 60 ? ' ' + V.t('hour') : ' ' + V.t('hours'))) : m + ' min'; };
  var draw = function () {
    return V.api('/api/admin/screentime').then(function (r) {
      if (!document.documentElement.contains(body)) return;
      var pend = (r.pending || []).filter(function (x) { return x.pid !== S.profile.id; });
      var lim = Object.keys(r.profiles || {}).filter(function (id) { var x = r.profiles[id]; return id !== S.profile.id && x.rule && x.rule.on; });
      var nameOf = function (id) { var p = (A.profiles || []).filter(function (y) { return y.id === id; })[0]; return p ? p.name : V.t('Someone'); };
      box.innerHTML = (pend.length ? '<ul class="mg-list">' + pend.map(function (q) {
        return '<li class="mg-row" data-req="' + V.esc(q.id) + '" data-min="' + (+q.minutes || 0) + '"><div class="grow">' + V.t('<b>{name}</b> asks for {fmt} more', { name: V.esc(q.name), fmt: V.esc(fmt(+q.minutes || 0)) }) + (q.note ? '<div class="dim small">“' + V.esc(q.note) + '”</div>' : '') + '</div>' +
          '<button class="btn sm primary" data-give>' + V.t('Give {fmt}', { fmt: V.esc(fmt(+q.minutes || 0)) }) + '</button><button class="btn sm" data-no>' + V.t('Not today') + '</button></li>';
      }).join('') + '</ul>' : '<p class="dim">' + V.t('Nobody is asking right now. A request also pops up here the moment it’s made.') + '</p>') +
        (lim.length ? '<h3 class="mg-h">' + V.t('Give extra time today') + '</h3><ul class="mg-list">' + lim.map(function (id) {
          return '<li class="mg-row" data-pid="' + V.esc(id) + '"><div class="grow"><b>' + V.esc(nameOf(id)) + '</b></div>' + [15, 30, 60].map(function (m) { return '<button class="btn sm" data-grant="' + m + '">+' + fmt(m) + '</button>'; }).join('') + '</li>';
        }).join('') + '</ul>' : '');
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  draw();
  body.onclick = function (e) {
    var b = e.target.closest('button'), li = b && b.closest('.mg-row');
    if (!b || !li || b.disabled) return;
    if (b.hasAttribute('data-refresh')) {
      b.disabled = true;
      V.api('/api/admin/' + li.dataset.kind + '/' + encodeURIComponent(li.dataset.id) + '/refresh', { method: 'POST' }).then(function (x) {
        // (3.4.0: one that couldn't be was "Fetched again" too.)
        var no = x && x.ok === false;
        V.toast(x && x.running ? V.t('Still fetching — it carries on by itself.') : no ? V.t('Couldn’t refresh: {x} — the saved copy is still used.', { x: V.tm(x.error) || V.t('unknown error') }) : V.t('Fetched again'), no ? { error: true, ms: 9000 } : {});
        if (!(x && x.running)) V.router.refresh(); else b.disabled = false;
      }).catch(function (er) { b.disabled = false; V.fail(er); });
    } else if (b.hasAttribute('data-give') || b.hasAttribute('data-no')) {
      b.disabled = true;
      var ok = b.hasAttribute('data-give');
      (V.stAnswer ? V.stAnswer(li.dataset.req, ok, ok ? +li.dataset.min : 0) : Promise.reject(new Error(V.en('Screen time isn’t available.')))).then(null, function (er) { b.disabled = false; V.fail(er); });
    } else if (b.hasAttribute('data-grant')) {
      b.disabled = true;
      V.api('/api/admin/screentime/' + encodeURIComponent(li.dataset.pid) + '/grant', { body: { minutes: +b.dataset.grant } }).then(function () { b.disabled = false; V.toast(V.t('Done — {fmt} more today.', { fmt: fmt(+b.dataset.grant) })); }, function (er) { b.disabled = false; V.fail(er); });
    }
  };
};

/** "My TV · active · expires 30 Oct 2027 (364 days) · 1 connection · in use by Mom (Living Room TV)" */
V.adminAccountLine = function (l) {
  var a = l.account || {};
  var days = a.expires ? Math.floor((a.expires - Date.now()) / 86400e3) : null;
  var use = l.inUse || [];
  return '<b>' + V.esc(l.name) + '</b> <span class="dim">· ' + V.esc(a.status || '?') + (a.expires ? ' ' + V.t('· expires {x} (', { x: new Date(a.expires).toLocaleDateString(V.locale) }) + '<span class="' + (days <= 14 ? 'err' : '') + '">' + (days < 0 ? V.t('expired') : V.plural(days, 'day')) + '</span>)' : '') +
    (a.maxConnections ? ' ' + V.tn(+a.maxConnections, '· {count} allowed', '· {count} allowed', { count: V.plural(+a.maxConnections, 'connection') }) : '') + (a.activeConnections !== undefined && a.activeConnections !== '' ? ' ' + V.t('· provider says {activeConnections} in use', { activeConnections: V.esc(a.activeConnections) }) : '') + '</span>' +
    (use.length ? '<div class="small">' + V.t('In use by {map}', { map: use.map(function (u) { return V.esc(u.name) + ' (' + V.esc(V.tm(u.device)) + ': ' + V.esc(u.n) + ')'; }).join(', ') }) + '</div>' : '') + (a.checkedAt ? '<div class="dim small">' + V.t('Checked {checkedAt}', { checkedAt: V.fmtAgo(a.checkedAt) }) + '</div>' : '');
};

/** A list's live channels, series and films with duplicates combined, and how many only this list has. */
V.listUniqLine = function (u) {
  if (!u) return '';
  var parts = [['live', 'live channel'], ['show', 'series', 'series'], ['movie', 'film']].filter(function (x) { return u[x[0]] && u[x[0]][0]; });
  if (!parts.length) return '';
  return '<div class="al-s small dim al-uniq">' + parts.map(function (x) { var c = u[x[0]]; return V.plural(c[0], x[1], x[2]) + ' <span title="' + V.t('Not in any other list') + '">' + V.t('({c} only here)', { c: Number(c[1]).toLocaleString(V.locale) }) + '</span>'; }).join(' · ') + '</div>';
};

/** Why a file can't be saved, in words (3.0.10: "(EACCES)" says nothing to whoever has to put it right). */
V.saveWhy = function (code) {
  return /^(ENOSPC|EDQUOT)$/.test(code) ? V.t('the disk is full') : /^(EACCES|EPERM)$/.test(code) ? V.t('the server may not write there ({code})', { code: code }) : code === 'EROFS' ? V.t('the disk is read-only') : code === 'EBUSY' ? V.t('another program is using the file') : code;
};
/** What went wrong with a list's last refresh, in the app's language: each thing on its own (3.0.10: two of them in one text were left in English). */
V.listTrouble = function (s) { return s.partial && s.problems && s.problems.length ? s.problems.map(V.tm).join(' ') : V.tm(s.error); };
/** Said after a list was fetched again: it came, it's still coming, or why it didn't. (It used to say "Refreshed" for one that failed.) */
V.listFetched = function (r, l) {
  var bad = r && !r.running && r.status && r.status.ok === false;
  V.toast(r && r.running ? V.t('Still refreshing in the background — this list shows the result when it’s done') : bad ? V.t('Couldn’t refresh: {x} — the saved copy is still used.', { x: V.listTrouble(r.status) || V.t('unknown error') }) : l ? V.t('{name} was fetched again', { name: l.name }) : V.t('Refreshed'), { ms: r && r.running ? 6000 : bad ? 9000 : 3000, error: !!bad });
};
/** A list or a guide switched on or off: said, with a way back. (3.4.0: a thumb scrolling past on a phone took a whole provider away without a word.) */
function onOff(path, on, name, gone, after) {
  return V.put(path, { enabled: on }).then(function () {
    V.toast(on ? V.t('{name} is on', { name: name }) : V.t('{name} is off.', { name: name }) + ' ' + gone, on ? {} : { action: { label: V.t('Undo'), fn: function () { onOff(path, true, name, gone, after); } }, ms: 9000 });
    return after();
  }).catch(function (x) { V.fail(x); return after(); });
}
V.adminTabs.lists = function (body, A) {
  var TYPE = function (l) { return { url: V.t('Playlist'), file: V.t('File'), xtream: 'Xtream', folder: V.t('Folder'), stalker: V.t('Portal'), mediaserver: ({ jellyfin: 'Jellyfin', emby: 'Emby', plex: 'Plex' })[l.kind] || V.t('Library') }[l.type]; };
  var fact = function (name, val, more) { return val ? '<div class="ls-f"><dt>' + name + '</dt><dd>' + val + (more ? ' <span class="dim">' + more + '</span>' : '') + '</dd></div>' : ''; };
  /** One list (3.2.0): how it's doing in a word, when it runs out, its connections, what it holds and when it was fetched; then its buttons, with words on them. */
  var card = function (l, i) {
    var s = l.status || {}, a = l.account || {}, st = V.adminListState(l), max = +a.maxConnections || 0, use = l.inUse || [];
    var px = l.proxy === 'none' ? V.t('no proxy') : l.proxy ? ((A.settings.proxies || []).filter(function (x) { return x.id === l.proxy; })[0] || {}).name : '';
    var said = a.activeConnections !== undefined && a.activeConnections !== '' ? V.t('the provider says {n}', { n: V.esc(a.activeConnections) }) : '';
    var dots = max && max <= 12 ? '<span class="pv-dots" aria-hidden="true">' + Array.apply(null, Array(max)).map(function (_, n) { return '<i class="' + (n < use.length ? 'on' : '') + '"></i>'; }).join('') + '</span> ' : '';
    var where = V.listInfo && V.listInfo(l) ? V.listInfo(l) : l.type === 'folder' ? V.esc((l.folders || []).join(', ')) : l.type === 'url' ? V.esc(l.url.replace(/(password=)[^&]+/i, '$1•••')) : l.type === 'file' ? V.t('Uploaded file') : '';
    var u = l.uniq, holds = u ? [['live', 'channel'], ['movie', 'movie'], ['show', 'series', 'series']].filter(function (x) { return u[x[0]] && u[x[0]][0]; }).map(function (x) { return V.plural(u[x[0]][0], x[1], x[2]); }).join(' · ') : '';
    var only = u ? ['live', 'movie', 'show'].reduce(function (n, k) { return n + ((u[k] && u[k][1]) || 0); }, 0) : 0;
    return '<li class="ls' + (l.enabled ? '' : ' off') + '" data-id="' + l.id + '"><div class="ls-h"><b class="ls-n">' + V.esc(l.name) + '</b><span class="pv-st ' + (st.cls === 'off' ? '' : st.cls) + '">' + (l.refreshing ? '<span class="spinner sm"></span> ' + V.t('Fetching…') : V.esc(st.label)) + '</span><span class="sp"></span>' +
      '<label class="switch sm"><input type="checkbox" data-en' + (l.enabled ? ' checked' : '') + '><span class="sw"></span><span class="sr-only">' + V.t('Use {name}', { name: V.esc(l.name) }) + '</span></label></div>' +
      (s.ok === false && s.error ? '<p class="ls-e">' + V.icon('info', 'tiny') + ' ' + V.esc(V.listTrouble(s)) + (s.count ? ' <span class="dim">' + V.t('(using the saved copy)') + '</span>' : '') + '</p>' : '') +
      '<dl class="ls-fs">' +
        fact(a.expires && a.expires < Date.now() ? V.t('Ran out') : V.t('Runs out'), a.expires ? new Date(a.expires).toLocaleDateString(V.locale, { day: 'numeric', month: 'short', year: 'numeric' }) : a.status ? V.t('No end date') : '', a.expires && st.days > 0 ? V.tn(st.days, 'in {n} day', 'in {n} days') : a.trial ? V.t('trial') : '') +
        fact(V.t('In use'), max ? dots + V.t('{x} of {n}', { x: use.length, n: max }) : use.length ? String(use.length) : '', said) +
        fact(V.t('Holds'), holds || (s.count ? V.plural(s.count, 'item') : ''), only && A.lists.length > 1 ? V.t('{n} only here', { n: V.num(only) }) : '') +
        fact(V.t('Fetched'), s.at ? V.fmtAgo(s.at) : V.t('Not yet'), l.refreshHours ? V.t('every {refreshHours} h', { refreshHours: l.refreshHours }) : V.t('not by itself')) +
      '</dl>' +
      (use.length ? '<p class="ls-u small">' + V.t('In use by {map}', { map: use.map(function (x) { return V.esc(x.name) + ' (' + V.esc(V.tm(x.device)) + ': ' + V.esc(x.n) + ')'; }).join(', ') }) + '</p>' : '') +
      (function (w) { return w === TYPE(l) ? '' : '<p class="ls-w dim small">' + w + '</p>'; })(TYPE(l) + (s.format && l.type !== 'xtream' ? ' · ' + V.esc(V.tm(s.format)) : '') + (where ? ' · ' + where : '') + (px ? ' · ' + V.t('Proxy: {px}', { px: V.esc(px) }) : '') + (l.lang ? ' ' + V.t('· language forced: {lang}', { lang: V.esc(V.langName(l.lang)) }) : '') +
        (l.testing ? ' · ' + V.t('Testing how many streams play at once…') : l.connTest ? ' · ' + V.connTestLine(l.connTest) + ' ' + V.t('· tested {at}', { at: V.fmtAgo(l.connTest.at) }) : '')) +
      '<div class="btn-row"><button class="btn sm" data-ref' + (l.refreshing ? ' disabled' : '') + '>' + V.icon('refresh') + ' ' + V.t('Fetch again') + '</button><button class="btn sm" data-edit>' + V.icon('edit') + ' ' + V.t('Edit') + '</button>' +
        '<button class="icon-btn" data-more aria-label="' + V.t('More for {name}', { name: V.esc(l.name) }) + '">' + V.icon('dots') + '</button></div></li>';
  };
  var draw = function () {
    // Keep the focus on the same button through a redraw (a TV remote would lose its place every 4 s while refreshing).
    var fa = document.activeElement, fli = fa && body.contains(fa) && fa.closest('[data-id]');
    var fk = fli ? ['data-en', 'data-ref', 'data-edit', 'data-more'].filter(function (k) { return fa.hasAttribute(k); })[0] : null;
    var fid = fli ? fli.dataset.id : null;
    body.innerHTML = '<div class="page-tools"><button class="btn primary" data-add>' + V.icon('plus') + ' ' + V.t('Add a list') + '</button>' + (A.lists.length > 1 ? '<button class="btn" data-refall>' + V.icon('refresh') + ' ' + V.t('Fetch all again') + '</button>' : '') + '</div>' +
      (A.lists.length ? '<ul class="adm-list lss">' + A.lists.map(card).join('') + '</ul><p class="dim small">' + V.t('Lists are merged into one catalogue for everyone, with duplicates combined (other copies become backup streams). Order matters: the first list wins when the same channel is in several.') + '</p>'
        : V.empty(V.t('No lists yet'), V.t('Add an M3U/M3U8 playlist (any format: PLS, XSPF, JSON…), an Xtream Codes account, an uploaded file, or a folder of your own videos on the server.')));
    if (fk) {
      var row = V.$$('[data-id]', body).filter(function (x) { return x.dataset.id === fid; })[0];
      var nf = row && (V.$('[' + fk + ']:not([disabled])', row) || V.$('[data-edit]', row));
      if (nf) nf.focus({ preventScroll: true });
    }
  };
  draw();
  var reload = function () { return V.api('/api/admin').then(function (a) { A = S.admin = a; draw(); }); };
  var fetchOne = function (l) { return V.api('/api/admin/lists/' + l.id + '/refresh', { method: 'POST' }).then(function (r) { V.listFetched(r, l); }, V.fail); };
  var move = function (id, by) {
    var ids = A.lists.map(function (x) { return x.id; }), i = ids.indexOf(id);
    ids.splice(i + by, 0, ids.splice(i, 1)[0]);
    V.api('/api/admin/lists-order', { body: { ids: ids } }).then(reload).catch(function (x) { V.fail(x); reload(); });
  };
  body.onclick = function (e) {
    if (e.target.closest('[data-add]')) return V.addListDialog().then(function (ok) { if (ok) reload(); });
    var all = e.target.closest('[data-refall]');
    if (all) {
      all.disabled = true;
      // (One after the other, as the server does by itself: a provider with two lists isn't asked for both at once.)
      A.lists.filter(function (l) { return l.enabled && l.type !== 'file'; }).reduce(function (p, l) { return p.then(function () { l.refreshing = true; draw(); return fetchOne(l).then(reload); }); }, Promise.resolve()).then(null, V.fail);
      return;
    }
    var li = e.target.closest('[data-id]'), b = e.target.closest('button');
    if (!li || !b) return;
    var id = li.dataset.id, i = A.lists.map(function (x) { return x.id; }).indexOf(id), l = A.lists[i];
    if (b.hasAttribute('data-ref')) { b.disabled = true; l.refreshing = true; draw(); fetchOne(l).then(reload).catch(V.fail); }
    else if (b.hasAttribute('data-edit')) V.editListDialog(l).then(function (ok) { if (ok) reload(); });
    else if (b.hasAttribute('data-more')) V.menu(b, [
      l.type === 'folder' ? null : { label: V.t('Its channels'), icon: 'tv', fn: function () { V.router.go('#/admin/channels?list=' + encodeURIComponent(id)); } },
      l.account ? { label: V.t('Check the account'), icon: 'shield', fn: function () { V.api('/api/admin/accounts/check', { method: 'POST' }).then(function () { return reload(); }).then(function () { var x = A.lists.filter(function (y) { return y.id === id; })[0]; if (x) V.toast(V.t('{name}: {state}', { name: x.name, state: V.adminListState(x).label })); }).catch(V.fail); } } : null,
      l.type === 'folder' ? null : { label: V.t('Test how many streams play at once'), icon: 'pulse', fn: function () { V.connTestDialog(l).then(reload); } },
      i ? { label: V.t('Move up'), icon: 'sort', fn: function () { move(id, -1); } } : null,
      i < A.lists.length - 1 ? { label: V.t('Move down'), icon: 'sort', fn: function () { move(id, 1); } } : null,
      { sep: true },
      { label: V.t('Remove'), icon: 'trash', danger: true, fn: function () { V.confirm(V.t('Remove “{name}”? Its channels and videos disappear for everyone.', { name: l.name }), { ok: V.t('Remove'), danger: true }).then(function (ok) { if (ok) V.del('/api/admin/lists/' + id).then(reload).catch(V.fail); }); } }
    ]);
  };
  // (A failed switch is put back: reload draws what the server has.)
  body.onchange = function (e) {
    if (!e.target.hasAttribute('data-en')) return;
    var id = e.target.closest('[data-id]').dataset.id, l = A.lists.filter(function (x) { return x.id === id; })[0] || {};
    onOff('/api/admin/lists/' + id, e.target.checked, l.name, V.t('What only this list has is gone for everyone.'), reload);
  };
  var t = setInterval(function () {
    if (!document.documentElement.contains(body)) { clearInterval(t); return; } // (the page is gone)
    if (A.lists.some(function (l) { return l.refreshing || l.testing; }) && !V.$('dialog[open]')) reload().catch(function () {});
  }, 4000);
  V.pageCleanup = function () { clearInterval(t); };
};

var CT_KINDS = [['live', V.t('Live TV')], ['show', V.t('TV shows')], ['movie', V.t('Movies')]];
/** How many at once, in words: "3 at once", "6 or more", plus streams that were already playing. */
V.connTestCount = function (r, already) {
  if (!r || !(r.max >= 1)) return '—';
  if (!r.limited) return V.t('{max} or more', { max: r.max });
  if (r.already != null) already = r.already; // (saved per kind: a later test of other kinds may have had another number playing)
  return already ? V.t('{max} more ({x} in all)', { max: r.max, x: (r.max + already) }) : String(r.max);
};
/** "Plays at once: Live TV 2 · TV shows 2 · Movies 6 or more" */
V.connTestLine = function (ct) {
  var parts = CT_KINDS.filter(function (k) { return ct[k[0]]; }).map(function (k) { return k[1] + ' <b>' + V.esc(V.connTestCount(ct[k[0]], ct.already)) + '</b>'; });
  return parts.length ? V.t('Streams at once: {parts}', { parts: parts.join(' · ') }) : V.t('Connection test didn’t finish');
};

/** Admin → Lists → (pulse): how many streams of each kind this list plays at once, tested live. */
V.connTestDialog = function (l) {
  var dots = function (n) { var h = ''; for (var i = 1; i <= 6; i++) h += '<span class="ct-dot" data-n="' + i + '"><span class="sr-only">' + i + '</span></span>'; return h; };
  var timer = null, running = false;
  return V.dialog({
    title: V.t('How many at once? ·') + ' ' + l.name, wide: true, cls: 'ct-dlg',
    body: '<p class="dim">' + V.t('Opens streams from this list one after another without closing the earlier ones — live TV first, then TV shows, then movies, up to 6 of each — and finds where the provider refuses another or cuts one off. It takes a minute or three and uses about as much internet as 6 streams.') + '</p>' +
      ((l.inUse || []).length ? '<div class="note warn">' + V.icon('info') + ' <span>' + V.tn(l.inUse.length, '{names} is watching from this list now. The test can interrupt them, and what they’re playing counts toward the limit.', '{names} are watching from this list now. The test can interrupt them, and what they’re playing counts toward the limit.', { names: V.esc(l.inUse.map(function (u) { return u.name + ' (' + u.device + ')'; }).join(', ')) }) + '</span></div>' : '') +
      '<div class="ct-rows">' + CT_KINDS.map(function (k) { return '<div class="ct-row" data-k="' + k[0] + '"><b>' + k[1] + '</b><span class="ct-dots" aria-hidden="true">' + dots() + '</span><span class="ct-res dim">' + V.t('Not tested') + '</span></div>'; }).join('') + '</div>' +
      '<p class="ct-foot dim small" aria-live="polite"></p>' +
      '<details class="ct-log"><summary>' + V.t('What happened') + '</summary><ol class="small"></ol></details>' +
      '<p class="dim small">' + V.t('The test runs from the server{x}. Once it’s done, the result is used to tell people who else is watching when every stream is in use — instead of what the provider says. Some providers also limit how many different places (internet connections) can watch at once; this can’t test that.', { x: (l.proxy !== 'none' && (l.proxy || (S.admin && S.admin.settings.proxy)) ? V.t(', through this list’s proxy') : '') }) + '</p>',
    actions: [{ label: V.t('Close'), value: true }, { label: V.t('Start test'), primary: true, fn: function (d) {
      var btn = V.$('.dlg-f .primary', d);
      if (running) { V.del('/api/admin/lists/' + l.id + '/conntest').then(d._poll).catch(V.fail); return false; }
      btn.disabled = true;
      V.api('/api/admin/lists/' + l.id + '/conntest', { body: {} }).then(function () { d._poll(); }).catch(function (e) { btn.disabled = false; V.fail(e); });
      return false;
    } }],
    onOpen: function (d) {
      var draw = function (r) {
        var job = r.job, saved = r.saved;
        var btn = V.$('.dlg-f .primary', d);
        running = !!(job && job.running);
        if (btn) { btn.disabled = false; btn.textContent = running ? V.t('Stop') : (job || saved) ? V.t('Test again') : V.t('Start test'); btn.classList.toggle('danger', running); btn.classList.toggle('primary', true); }
        var already = job ? job.already : saved ? saved.already : 0;
        CT_KINDS.forEach(function (k) {
          var row = V.$('.ct-row[data-k="' + k[0] + '"]', d);
          var K = job && job.kinds.filter(function (x) { return x.k === k[0]; })[0];
          var res = K ? (K.state === 'done' ? { max: K.max, limited: K.limited, why: K.why } : null) : saved && saved[k[0]];
          var last = {}, top = 0;
          (K ? K.steps : []).forEach(function (x) { last[x.n] = x; });
          for (var i = 1; i <= 6; i++) if (last[i] && last[i].ok) top = i;
          var next = Math.min(6, top + 1);
          V.$$('.ct-dot', row).forEach(function (dot) {
            var n = +dot.dataset.n, st = '';
            if (res) st = n <= res.max ? 'ok' : res.limited && n === res.max + 1 ? 'fail' : '';
            else if (K) st = last[n] && last[n].ok ? 'ok' : last[n] && (K.state === 'error' || K.limited) ? 'fail' : K.state === 'running' && n === next ? 'run' : '';
            dot.className = 'ct-dot' + (st ? ' ' + st : '');
          });
          var txt, cls = 'dim';
          if (K && K.state !== 'done') {
            txt = { waiting: V.t('Waiting'), pausing: V.t('Letting the provider close the last streams…'), finding: V.t('Finding something to play…'), running: V.t('Stream {next}…', { next: next }), skipped: V.tm(K.note) || V.t('Nothing to test'), error: V.tm(K.why) || V.t('Couldn’t test'), stopped: V.t('Stopped') }[K.state] || K.state;
            if (K.state === 'error') cls = 'err';
          } else if (res) {
            txt = V.t('<b>{connTestCount}</b> at once', { connTestCount: V.esc(V.connTestCount(res, already)) }) + (res.why ? ' · <span class="dim">' + V.esc(V.tm(res.why)) + '</span>' : res.limited ? '' : ' · <span class="dim">' + V.t('no limit up to 6') + '</span>');
            cls = '';
          } else txt = V.t('Not tested');
          var el = V.$('.ct-res', row);
          el.className = 'ct-res ' + cls;
          el.innerHTML = K && K.state !== 'done' ? V.esc(txt) : txt;
          row.classList.toggle('busy', !!(K && ['running', 'finding', 'pausing'].indexOf(K.state) >= 0));
        });
        V.$('.ct-foot', d).textContent = running ? V.t('Testing… you can close this; the test keeps going.') : job && job.endedAt ? V.t('Finished {endedAt}.', { endedAt: V.fmtAgo(job.endedAt) }) + (job.error ? ' ' + V.tm(job.error) : '') : saved ? V.t('Last tested {at}.', { at: V.fmtAgo(saved.at) }) : '';
        var log = job ? job.log : [];
        var ol = V.$('.ct-log ol', d);
        if (ol.children.length !== log.length) ol.innerHTML = log.map(function (x) { return '<li><span class="dim">' + V.fmtClock(x.at) + '</span> ' + V.esc(V.tm(x.text)) + '</li>'; }).join('');
        V.$('.ct-log', d).hidden = !log.length;
      };
      var poll = function () {
        if (timer === -1) return;
        clearTimeout(timer);
        return V.api('/api/admin/lists/' + l.id + '/conntest').then(function (r) { if (timer === -1) return; draw(r); if (r.job && r.job.running) timer = setTimeout(poll, 1000); }).catch(function () { if (timer !== -1) timer = setTimeout(poll, 3000); });
      };
      d._poll = poll;
      poll();
    },
    onClose: function () { clearTimeout(timer); timer = -1; },
  });
};

V.langSelect = function (cur) { return '<select class="input" name="lang"><option value="">' + V.t('Detect automatically') + '</option>' + (S.boot.languages || []).map(function (l) { return '<option value="' + l.code + '"' + (l.code === cur ? ' selected' : '') + '>' + V.esc(l.name) + '</option>'; }).join('') + '</select>'; };

/** Admin → TV guides → Add Schedules Direct: sign in, pick one of the account's lineups (lib/schedulesdirect.js). */
V.addSdDialog = function () {
  var lineups = [];
  var cred = function (d) { var f = V.$('form', d); return { username: f.username.value.trim(), password: f.password.value }; };
  return V.dialog({
    title: V.t('Add Schedules Direct'),
    body: '<form class="sd-form"><p class="dim">' + V.t('A paid listings service for the US, Canada and more (schedulesdirect.org). Add the lineup for your area to your account on their site first, then sign in here to pick it.') + '</p>' +
      '<label class="field"><span>' + V.t('User name') + '</span><input class="input" name="username" autocomplete="off" spellcheck="false"></label>' +
      '<label class="field"><span>' + V.t('Password') + '</span><input class="input" type="password" name="password" autocomplete="new-password"></label>' +
      '<div class="btn-row"><button type="button" class="btn" data-sd-find>' + V.t('Find my lineups') + '</button></div>' +
      '<label class="field" data-sd-pick hidden><span>' + V.t('Lineup') + '</span><select class="input" name="lineup"></select></label>' +
      '<p class="dim small">' + V.t('The password itself isn’t kept: only its hash, which is what the service takes. Listings are fetched when guides refresh, and only what changed since last time. The first fetch of a big lineup can take a few minutes.') + '</p>' +
      '<div class="err" role="alert"></div></form>',
    actions: [{ label: V.t('Cancel'), value: false }, { label: V.t('Add guide'), primary: true, fn: function (d) {
      var f = V.$('form', d), err = V.$('.err', d), c = cred(d);
      if (!lineups.length) { err.textContent = V.t('Press “Find my lineups” first.'); return false; }
      var l = lineups.filter(function (x) { return x.id === f.lineup.value; })[0];
      if (!l) { err.textContent = V.t('Choose a lineup.'); return false; }
      err.textContent = V.t('Fetching the listings… a big lineup can take a few minutes.');
      return V.api('/api/admin/guides', { body: { name: V.t('Schedules Direct: {name}', { name: l.name }), sd: { username: c.username, password: c.password, lineup: l.id } } }).then(function (g) {
        if (g.running) { V.toast(V.t('Still fetching — it carries on by itself.'), { ms: 8000 }); return true; }
        V.toast(g.status && g.status.ok ? V.t('Guide added · {x} stations', { x: (g.status.channels || 0) }) : V.t('Guide added, but:') + ' ' + V.tm((g.status && g.status.error) || V.t('it didn’t load')), { error: !(g.status && g.status.ok), ms: 8000 });
        return true;
      }, function (e) { err.textContent = V.tm(e.message); return false; });
    } }],
    onOpen: function (d) {
      V.$('form', d).onsubmit = function (e) { e.preventDefault(); };
      V.$('[data-sd-find]', d).onclick = function () {
        var b = this, err = V.$('.err', d), c = cred(d);
        if (!c.username || !c.password) { err.textContent = V.t('Enter the user name and password.'); return; }
        b.disabled = true; err.textContent = V.t('Signing in…');
        V.api('/api/admin/schedulesdirect/lineups', { body: c }).then(function (r) {
          lineups = r.lineups || [];
          err.textContent = lineups.length ? '' : V.t('The account has no lineups yet. Add one at schedulesdirect.org (your account → Lineups), then try again.');
          var sel = V.$('select[name=lineup]', d);
          sel.innerHTML = lineups.map(function (l) { return '<option value="' + V.esc(l.id) + '">' + V.esc(l.name + (l.location ? ' · ' + l.location : '') + (l.transport ? ' (' + l.transport + ')' : '')) + '</option>'; }).join('');
          V.$('[data-sd-pick]', d).hidden = !lineups.length;
          if (lineups.length) sel.focus();
        }).catch(function (e) { err.textContent = V.tm(e.message); }).then(function () { b.disabled = false; });
      };
    },
  });
};

/** Enter in one of a dialog's boxes presses its main button. (A form with several boxes and no button of its own does nothing.) */
function enterDoes(d) {
  d.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input:not([type=checkbox]):not([type=file])')) return;
    e.preventDefault();
    var b = V.$('.dlg-f .primary', d);
    if (b && !b.disabled) b.click();
  });
}
/** What was asked was answered with "are you sure": the dialog's main button says so, until something in it is changed. */
function anyway(d, label, was) {
  var b = V.$('.dlg-f .primary', d);
  d._anyway = true; b.textContent = label;
  if (d._anywayOn) return;
  d._anywayOn = true;
  d.addEventListener('input', function () { if (d._anyway) { d._anyway = false; b.textContent = was; } });
}
/** What went wrong, in a form's own line for it: on a phone that's below what shows of a long form. */
function wrong(el, text) { el.className = 'err'; el.textContent = text; if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }
V.addListDialog = function () {
  return V.dialog({
    title: V.t('Add a list'), wide: true,
    body: '<div class="tabs" role="tablist">' + [['url', V.t('Web address')], ['xtream', 'Xtream Codes'], ['stalker', V.t('MAC portal')], ['mediaserver', V.t('Media server')], ['file', V.t('Upload a file')], ['folder', V.t('Folder on the server')]].map(function (t, i) { return '<button class="tab' + (i ? '' : ' on') + '" data-m="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<form class="list-form">' +
      '<div data-pane="url"><label class="field"><span>' + V.t('Playlist address') + '</span><input class="input" name="url" placeholder="https://provider.example/playlist.m3u" autocomplete="off"></label><p class="dim small">' + V.t('M3U/M3U8 (extended or plain), PLS, XSPF, ASX, JSON or a plain list of addresses — the format is detected automatically. Guides named in the playlist (url-tvg) are added too.') + '</p></div>' +
      '<div data-pane="xtream" hidden><label class="field"><span>' + V.t('Server') + '</span><input class="input" name="server" placeholder="http://provider.example:8080" autocomplete="off"><small class="dim">' + V.t('You can paste a full get.php or player_api.php link; the username and password are read from it.') + '</small></label><div class="grid2"><label class="field"><span>' + V.t('Username') + '</span><input class="input" name="username" autocomplete="off"></label><label class="field"><span>' + V.t('Password') + '</span><input class="input" name="password" type="password" autocomplete="off"></label></div></div>' +
      '<div data-pane="file" hidden><label class="field"><span>' + V.t('Playlist file') + '</span><input class="input" type="file" name="file" accept=".m3u,.m3u8,.txt,.pls,.xspf,.asx,.wpl,.json,.gz"></label></div>' +
      '<div data-pane="folder" hidden><label class="field"><span>' + V.t('Folder (on the server)') + '</span><div class="inline"><input class="input" name="folder" placeholder="' + '/media/movies' + '"><button type="button" class="btn" data-browse>' + V.t('Browse…') + '</button></div><small class="dim">' + V.t('Movies, shows (Show/Season 1/Show S01E02.mkv) and music. Files are played in place; anything a browser can’t play is converted. In Docker, mount the folder into the container first.') + '</small></label></div>' +
      (V.addListPanes ? V.addListPanes() : '') +
      '<div class="grid2"><label class="field"><span>' + V.t('Name (optional)') + '</span><input class="input" name="name" maxlength="60"></label><label class="field"><span>' + V.t('Language of everything in it') + '</span>' + V.langSelect('') + '</label></div>' +
      '<details><summary>' + V.t('More') + '</summary><div class="grid2"><label class="field"><span>' + V.t('Refresh every (hours, 0 = never)') + '</span><input class="input" name="refreshHours" type="number" min="0" max="168" value="12"></label><label class="field"><span>' + V.t('User-Agent to send (optional)') + '</span><input class="input" name="ua" placeholder="' + V.t('Default') + '"></label></div><label class="check"><input type="checkbox" name="useGuide" checked><span>' + V.t('Use the TV guide this list points to') + '</span></label></details>' +
      '<div class="err" role="alert"></div></form>',
    actions: [{ label: V.t('Cancel'), value: false }, { label: V.t('Add list'), primary: true, fn: function (d) {
      var mode = V.$('.tab.on', d).dataset.m;
      var f = V.$('form', d);
      var fd = new FormData(f);
      var common = { name: fd.get('name'), lang: fd.get('lang'), refreshHours: String(fd.get('refreshHours') || '').trim() === '' ? '' : +fd.get('refreshHours'), ua: fd.get('ua'), useGuide: !!fd.get('useGuide') };
      var said = V.$('.err', d);
      said.className = 'err busy'; // (being read isn't something wrong: it stood there in red, with nothing moving)
      said.innerHTML = '<span class="spinner sm"></span> ' + V.t('Loading the list… big lists can take a minute.');
      var p;
      if (mode === 'file') {
        var file = fd.get('file');
        if (!file || !file.size) { said.className = 'err'; said.textContent = V.t('Choose a file.'); return false; }
        // (Through V.api, like the other uploads here: a proxy's error page — too big for it, the server restarting — was
        // read as an answer from the app, and shown as "Unexpected token '<'".)
        p = V.api('/api/admin/lists/upload?' + new URLSearchParams({ name: common.name || '', fileName: file.name, lang: common.lang || '' }), { body: file });
      } else {
        var b = Object.assign({ type: mode }, common);
        if (mode === 'url') b.url = fd.get('url');
        if (mode === 'xtream') { b.server = fd.get('server'); b.username = fd.get('username'); b.password = fd.get('password'); }
        if (mode === 'folder') b.folders = [fd.get('folder')];
        if (V.addListBody) V.addListBody(mode, fd, b, d);
        if (!d._anyway) b.check = true; // (already here: said, and added all the same when that's wanted)
        p = V.api('/api/admin/lists', { body: b });
      }
      return p.then(function (l) { V.toast(l.running ? V.t('Still fetching — it carries on by itself.') : V.t('Added “{name}” ·', { name: l.name }) + ' ' + V.plural((l.status && l.status.count) || 0, 'item') + (l.status && l.status.partial ? ' · ' + V.listTrouble(l.status) : ''), l.status && l.status.partial ? { ms: 12000 } : {}); return true; }, function (e) { wrong(said, V.tm(e.message)); if (e.status === 409) anyway(d, V.t('Add it anyway'), V.t('Add list')); return false; });
    } }],
    onOpen: function (d) {
      enterDoes(d);
      d.addEventListener('click', function (e) {
        var t = e.target.closest('[data-m]');
        if (t) { V.$$('[data-m]', d).forEach(function (x) { x.classList.toggle('on', x === t); }); V.$$('[data-pane]', d).forEach(function (p) { p.hidden = p.dataset.pane !== t.dataset.m; }); }
        if (e.target.closest('[data-browse]')) V.folderPicker().then(function (p) { if (p) V.$('[name=folder]', d).value = p; });
      });
      var srv = V.$('[name=server]', d);
      srv.addEventListener('change', function () { try { var u = new URL(/^https?:/.test(srv.value) ? srv.value : 'http://' + srv.value); var us = u.searchParams.get('username'), pw = u.searchParams.get('password'); if (us) V.$('[name=username]', d).value = us; if (pw) V.$('[name=password]', d).value = pw; } catch (e) {} });
    },
  });
};

V.editListDialog = function (l) {
  return V.dialog({
    title: V.t('Edit “{name}”', { name: l.name }), wide: true,
    body: '<form class="list-form"><label class="field"><span>' + V.t('Name') + '</span><input class="input" name="name" value="' + V.esc(l.name) + '"></label>' +
      (l.type === 'url' ? '<label class="field"><span>' + V.t('Address') + '</span><input class="input" name="url" value="' + V.esc(l.url) + '"></label>' : '') +
      (l.type === 'xtream' ? '<label class="field"><span>' + V.t('Server') + '</span><input class="input" name="server" value="' + V.esc(l.server) + '"></label><div class="grid2"><label class="field"><span>' + V.t('Username') + '</span><input class="input" name="username" value="' + V.esc(l.username) + '"></label><label class="field"><span>' + V.t('Password') + '</span><input class="input" type="password" name="password" value="' + V.esc(l.password) + '"></label></div>' : '') +
      (l.type === 'file' ? '<label class="field"><span>' + V.t('Replace the file') + '</span><input class="input" type="file" name="file"></label>' : '') +
      (V.editListFields ? V.editListFields(l) : '') +
      '<div class="grid2"><label class="field"><span>' + V.t('Language of everything in it') + '</span>' + V.langSelect(l.lang) + '</label><label class="field"><span>' + V.t('Refresh every (hours, 0 = never)') + '</span><input class="input" name="refreshHours" type="number" min="0" max="168" value="' + l.refreshHours + '"></label></div>' +
      (l.type !== 'folder' ? '<label class="field"><span>' + V.t('User-Agent (optional)') + '</span><input class="input" name="ua" value="' + V.esc(l.ua || '') + '"></label><label class="check"><input type="checkbox" name="useGuide"' + (l.useGuide !== false ? ' checked' : '') + '><span>' + V.t('Use the TV guide this list points to') + '</span></label>' + (V.evTzField ? V.evTzField(l) : '') +
        '<label class="field"><span>' + V.t('Proxy for this list') + '</span><select class="input" name="proxy"><option value="">' + V.t('The default ({name})', { name: V.esc(((S.admin.settings.proxies || []).filter(function (x) { return x.id === S.admin.settings.proxy; })[0] || { name: 'none' }).name) }) + '</option><option value="none"' + (l.proxy === 'none' ? ' selected' : '') + '>' + V.t('No proxy') + '</option>' + (S.admin.settings.proxies || []).map(function (x) { return '<option value="' + x.id + '"' + (l.proxy === x.id ? ' selected' : '') + '>' + V.esc(x.name) + '</option>'; }).join('') + '</select><small class="dim">' + V.t('Set up proxies in Admin → Network & proxies.') + '</small></label>' : '') +
        (S.admin.settings.relay && S.admin.settings.relay.url ? '<label class="field"><span>' + V.t('Viewers’ direct streams') + '</span><select class="input" name="relay"><option value="">' + V.t('The default ({x})', { x: (S.admin.settings.relay.all ? V.t('through the stream relay') : V.t('straight from the provider')) }) + '</option><option value="on"' + (l.relay === 'on' ? ' selected' : '') + '>' + V.t('Through the stream relay') + '</option><option value="off"' + (l.relay === 'off' ? ' selected' : '') + '>' + V.t('Straight from the provider') + '</option></select><small class="dim">' + V.t('The stream relay is set up in Admin → Network &amp; proxies.') + '</small></label>' : '') + '<div class="err" role="alert"></div></form>',
    actions: [{ label: V.t('Cancel'), value: false }, { label: V.t('Save'), primary: true, fn: function (d) {
      var fd = new FormData(V.$('form', d));
      var patch = {};
      ['name', 'url', 'server', 'username', 'password', 'ua', 'lang', 'refreshHours', 'proxy', 'portal', 'mac', 'serial', 'deviceId', 'deviceId2', 'signature', 'token', 'kind', 'evTz', 'relay'].forEach(function (k) { if (fd.has(k)) patch[k] = fd.get(k); });
      V.$$('[data-bool]', d).forEach(function (x) { patch[x.name] = x.checked; });
      // An emptied name or refresh field keeps what was saved (the server would store a blank name, or 0 = never refresh).
      if (patch.name !== undefined && !String(patch.name).trim()) delete patch.name;
      if (patch.refreshHours !== undefined) { if (String(patch.refreshHours).trim() === '' || isNaN(+patch.refreshHours)) delete patch.refreshHours; else patch.refreshHours = +patch.refreshHours; }
      if (patch.proxy === (l.proxy || '')) delete patch.proxy;
      if (patch.relay === (l.relay || '')) delete patch.relay;
      if (V.$('[name=useGuide]', d)) patch.useGuide = !!fd.get('useGuide');
      var file = fd.get('file'), said = V.$('.err', d);
      if (!d._anyway) patch.check = true; // (a new sign-in is tried before it takes the place of the one there)
      said.className = 'err busy'; said.innerHTML = '<span class="spinner sm"></span> ' + V.t('Saving…');
      return V.put('/api/admin/lists/' + l.id, patch).then(function (r) {
        if (file && file.size) return V.api('/api/admin/lists/' + l.id + '/file', { method: 'PUT', body: file });
        return r;
      }).then(function (r) { V.toast(r && r.refreshing ? V.t('Saved. It’s fetched again with that.') : V.t('Saved')); return true; }, function (e) {
        wrong(said, V.tm(e.message) + (e.status === 409 ? ' ' + V.t('Nothing was changed.') : ''));
        if (e.status === 409) anyway(d, V.t('Save it anyway'), V.t('Save'));
        return false;
      });
    } }],
    onOpen: enterDoes,
  });
};

V.folderPicker = function () {
  return V.dialog({
    title: V.t('Choose a folder on the server'), wide: true,
    body: '<div class="fp-path dim"></div><ul class="fp-list"></ul>',
    actions: [{ label: V.t('Cancel'), value: null }, { label: V.t('Use this folder'), primary: true, fn: function (d) { return d._path || null; } }],
    onOpen: function (d) {
      var open = function (p) {
        V.api('/api/admin/fs' + (p ? '?path=' + encodeURIComponent(p) : '')).then(function (r) {
          d._path = r.path;
          V.$('.fp-path', d).textContent = r.path ? r.path + (r.files ? ' ' + V.t('· {files} files', { files: r.files }) : '') : V.t('Choose a starting place');
          V.$('.fp-list', d).innerHTML = (r.parent !== null && r.path ? '<li><button class="btn ghost block" data-p="' + V.esc(r.parent) + '">' + V.icon('up') + ' ' + V.t('Up') + '</button></li>' : '') + r.dirs.map(function (x) { return '<li><button class="btn ghost block" data-p="' + V.esc(x.path) + '">' + V.icon('folder') + ' ' + V.esc(x.name) + '</button></li>'; }).join('');
        }).catch(V.fail);
      };
      d.addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b) open(b.dataset.p); });
      open('');
    },
  });
};

V.adminTabs.guides = function (body, A) {
  // (An address that isn't one: asked for again with what was typed still in it.)
  var addGuide = function (was) {
    return V.prompt(V.t('Guide address (XMLTV)'), { placeholder: 'https://…/guide.xml.gz', value: was }).then(function (u) {
      if (!u) return;
      V.toast(V.t('Loading the guide…'));
      V.api('/api/admin/guides', { body: { url: u } }).then(function (g) {
        V.toast(g.running ? V.t('Still fetching — it carries on by itself.') : g.status && g.status.ok ? V.t('Guide loaded') : V.t('Guide added, but:') + ' ' + V.tm((g.status && g.status.error) || V.t('not loaded')));
        V.router.refresh();
      }).catch(function (e) { V.fail(e); if (body.isConnected) addGuide(u); });
    });
  };
  // (3.2.0: the guides themselves first, as the lists are; how often and how far ahead below them, a line each.)
  var card = function (g) {
    var s = g.status || {}, bad = s.ok === false && s.error, st = g.enabled === false ? ['', V.t('Off')] : bad ? [(s.fails || 0) >= 3 ? 'bad' : 'warn', (s.fails || 0) >= 3 ? V.t('Can’t be fetched') : V.t('Trying again')] : s.ok && s.cut ? ['warn', V.t('Not all of it')] : s.ok ? ['ok', V.t('Works')] : ['', V.t('Not loaded yet')];
    return '<li class="ls' + (g.enabled ? '' : ' off') + '" data-id="' + g.id + '"><div class="ls-h"><b class="ls-n">' + V.esc(g.name) + '</b><span class="pv-st ' + st[0] + '">' + st[1] + '</span><span class="sp"></span>' +
      '<label class="switch sm"><input type="checkbox" data-en aria-label="' + V.t('Use {name}', { name: V.esc(g.name) }) + '"' + (g.enabled ? ' checked' : '') + '><span class="sw"></span></label></div>' +
      (bad ? '<p class="ls-e">' + V.icon('info', 'tiny') + ' ' + V.esc(V.tm(s.error)) + (s.programmes ? ' <span class="dim">' + V.t('(using the saved copy)') + '</span>' : '') + '</p>' : s.cut && g.enabled ? '<p class="ls-e">' + V.icon('info', 'tiny') + ' ' + (g.sd ? V.t('Some listings aren’t ready at Schedules Direct yet: they’re asked for again soon.') : V.t('The file stopped part way, after {n} programmes. The channels after that keep the listings they had, and it’s fetched again soon.', { n: V.num(s.came || 0) })) + '</p>' : '') +
      '<p class="ls-u">' + (s.channels ? V.plural(s.channels, 'channel') + ' · ' + V.tn(s.programmes || 0, '{n} programme', '{n} programmes') : V.t('Nothing from it yet')) + (s.at ? ' <span class="dim small">· ' + V.t('fetched {at}', { at: V.fmtAgo(s.at) }) + '</span>' : '') + '</p>' +
      '<p class="ls-w dim small">' + V.esc(g.sd ? V.t('Schedules Direct · lineup {url} · account {user}', { url: g.url.slice(3), user: g.sd.user }) : g.url.replace(/(password=)[^&]+/, '$1•••')) + (g.auto ? ' · ' + V.t('from a list') : '') + '</p>' +
      '<div class="btn-row"><button class="btn sm" data-ref>' + V.icon('refresh') + ' ' + V.t('Fetch again') + '</button>' + (g.auto ? '' : '<button class="btn sm" data-del>' + V.icon('trash') + ' ' + V.t('Remove') + '</button>') + '</div></li>';
  };
  var num = function (k, name, max, min) { return '<label class="field"><span>' + name + '</span><input class="input" type="number" min="' + min + '" max="' + max + '" data-s="' + k + '" value="' + A.settings[k] + '"></label>'; };
  body.innerHTML = '<div class="page-tools"><button class="btn primary" data-add>' + V.icon('plus') + ' ' + V.t('Add a guide') + '</button></div>' +
    (A.guides.length ? '<ul class="adm-list lss">' + A.guides.map(card).join('') + '</ul>' : V.empty(V.t('No guides'), V.t('Add an XMLTV address (.xml or .xml.gz).'))) +
    '<p class="dim small">' + V.t('Guides named by your lists are added automatically. Channels are matched by tvg-id, then by name.') + '</p>' +
    '<section class="card-sec" data-now="' + V.esc(V.t('every {h} h, {d} days ahead', { h: A.settings.epgRefreshHours, d: A.settings.epgDays })) + '"><h2>' + V.t('How often, and how many days') + '</h2><div class="grid2 small-grid">' + num('epgDays', V.t('Days of listings to keep ahead'), 21, 1) + num('epgPastDays', V.t('Days to keep in the past (for catch-up)'), 14, 0) + num('epgRefreshHours', V.t('Refresh every (hours)'), 168, 1) + '</div></section>';
  body.onchange = function (e) {
    if (e.target.dataset.s) { var k = e.target.dataset.s, n = V.adminNum(e.target, S.admin.settings[k]); if (n === null) return; var p = {}; p[k] = n; var inp = e.target; V.adminSave(p).then(function (s) { if (s && s[k] !== undefined) inp.value = s[k]; var sec = inp.closest('[data-now]'); if (sec && s) sec.setAttribute('data-now', V.t('every {h} h, {d} days ahead', { h: s.epgRefreshHours, d: s.epgDays })); }).catch(function () {}); } // (the value the server kept: it holds a number to its range, so 50 days ahead is saved as 21)
    if (e.target.hasAttribute('data-en')) { var gid = e.target.closest('[data-id]').dataset.id; onOff('/api/admin/guides/' + gid, e.target.checked, (A.guides.filter(function (x) { return x.id === gid; })[0] || {}).name, V.t('Its channels have no listings until another guide covers them.'), function () { V.router.refresh(); }); }
  };
  body.onclick = function (e) {
    var ad = e.target.closest('[data-add]');
    if (ad) return V.menu(ad, [
      { label: V.t('An address (XMLTV)'), icon: 'globe', fn: function () { addGuide(''); } },
      { label: V.t('Schedules Direct (North America)'), icon: 'clock', fn: function () { V.addSdDialog().then(function (ok) { if (ok) V.router.refresh(); }); } }
    ], { align: 'left' });
    var li = e.target.closest('[data-id]');
    if (!li) return;
    var rb = e.target.closest('[data-ref]');
    if (rb) { rb.disabled = true; V.toast(V.t('Refreshing…')); V.api('/api/admin/guides/' + li.dataset.id + '/refresh', { method: 'POST' }).then(function (g) {
      // (3.4.0: how it went is said, as for a list; it only said "Refreshing…", and the page was drawn again.)
      var gs = (g && g.status) || {}, bad = !g.running && gs.ok === false;
      V.toast(g.running ? V.t('Still fetching — it carries on by itself.') : bad ? V.t('{name} couldn’t be fetched: {why}', { name: g.name, why: V.tm(gs.error || '') }) : V.t('{name} was fetched again', { name: g.name }), { error: bad, ms: bad ? 9000 : 3000 });
      V.router.refresh();
    }).catch(function (x) { rb.disabled = false; V.fail(x); }); }
    if (e.target.closest('[data-del]')) V.confirm(V.t('Remove this TV guide? Channels that get their listings from it will show none until another guide covers them.'), { ok: V.t('Remove'), danger: true }).then(function (yes) { if (yes) V.del('/api/admin/guides/' + li.dataset.id).then(function () { V.router.refresh(); }).catch(V.fail); });
  };
};

// Admin → Profiles. Everyone on one screen as a short row (who they are, what they're limited to); a row opens
// to that profile's settings, in sections: what they can watch, screen time (web/js/screentime.js puts it in
// its slot), connections, then the PIN and the account. What goes for the whole household is below the list.
var PROF_CERTS = [['', V.t('No limit')], ['0', V.t('Little kids (G, TV-Y)')], ['1', V.t('Kids (PG, TV-PG)')], ['2', V.t('Teens (PG-13, TV-14)')], ['3', V.t('Mature (R, TV-MA)')]];
var PROF_TYPES = [['live', V.t('Live TV')], ['movie', V.t('Movies')], ['show', V.t('Series')], ['radio', V.t('Radio')]];
var profOpen = {}; // (the rows that are open: kept while the page is drawn again)
/** A profile's limits in a line, for its row. */
function profLimits(p, A) {
  if (p.admin) return (p.restrictions || {}).adultOff && !A.settings.noAdult ? V.t('No limits, except adult (18+) groups') : V.t('No limits (the admin sees everything)');
  var r = p.restrictions || {}, bits = [];
  if (p.kids) bits.push(V.t('Kids’ titles and channels only'));
  var c = PROF_CERTS.filter(function (x) { return x[0] !== '' && x[0] === String(r.maxCert); })[0];
  if (c) bits.push(V.t('Age limit:') + ' ' + c[1].replace(/\s*\(.*$/, ''));
  if (c && r.onlyRated && !p.kids && Number(r.maxCert) < 3) bits.push(V.t('Only titles with a rating'));
  if (r.types && r.types.length && r.types.length < PROF_TYPES.length) bits.push(V.t('Only {map}', { map: PROF_TYPES.filter(function (t) { return r.types.indexOf(t[0]) >= 0; }).map(function (t) { return t[1]; }).join(', ') }));
  if (r.adult && !p.kids && !A.settings.noAdult) bits.push(V.t('Adult (18+) allowed'));
  var nb = (r.blockedGroups || []).length;
  if (nb) bits.push(nb + (nb === 1 ? ' ' + V.t('blocked category') : ' ' + V.t('blocked categories')));
  return bits.join(' · ') || V.t('No limits');
}
function profChips(p) {
  return (p.admin ? ' <span class="chip sm">' + V.t('Admin') + '</span>' : '') + (p.kids ? ' <span class="chip sm">' + V.t('Kids') + '</span>' : '') + (p.manager && !p.kids && !p.admin ? ' <span class="chip sm">' + V.t('Manager') + '</span>' : '') + (p.priority ? ' <span class="chip sm pri">' + V.t('Priority') + '</span>' : '') + (p.online ? ' <span class="chip sm ok">' + V.t('online') + '</span>' : '');
}
V.adminTabs.profiles = function (body, A) {
  var s = A.settings;
  var hasKids = A.profiles.some(function (p) { return p.kids; });
  var opts = function (list, cur) { return list.map(function (c) { return '<option value="' + c[0] + '"' + (String(cur === undefined || cur === null ? '' : cur) === c[0] ? ' selected' : '') + '>' + c[1] + '</option>'; }).join(''); };
  var card = function (p) {
    var r = p.restrictions || {};
    return '<li data-id="' + p.id + '"><details class="ap"' + (profOpen[p.id] ? ' open' : '') + '>' +
      '<summary class="ap-h">' + V.avatar(p.avatar, 'lg') + '<div class="ap-who"><div class="ap-n"><b>' + V.esc(p.name) + '</b><span data-chips>' + profChips(p) + '</span><span class="chip sm warn" data-dirty hidden>' + V.t('Not saved') + '</span></div>' +
        '<div class="ap-lim small"><span data-lim>' + V.esc(profLimits(p, A)) + '</span><span data-st-sum></span></div>' +
        '<div class="dim small">' + (p.hasPin ? V.t('PIN set') : V.t('No PIN')) + ' ' + V.t('· languages: {x} · last used {lastUsedAt}', { x: (p.langs ? V.esc(p.langs.map(function (c) { return V.langName(c); }).join(', ')) || V.t('none') : V.t('default')), lastUsedAt: V.fmtAgo(p.lastUsedAt) }) + '</div></div>' +
        '<span class="ap-x" aria-hidden="true"></span></summary>' +
      '<div class="ap-body">' +
        (p.admin ? '' : '<section class="ap-sec ap-limits"><h4>' + V.t('What they can watch') + '</h4>' +
          '<label class="check"><input type="checkbox" data-r="kids"' + (p.kids ? ' checked' : '') + '><span>' + V.t('Kids profile') + ' <small class="dim">' + V.t('— only kids’ titles and channels') + '</small></span></label>' +
          '<div class="grid2"><label class="field"><span>' + V.t('Age limit') + '</span><select class="input" data-r="maxCert">' + opts(PROF_CERTS, r.maxCert) + '</select></label>' +
          '<div class="field"><span>' + V.t('Can watch') + '</span><div class="chips">' + PROF_TYPES.map(function (t) { var on = !r.types || !r.types.length || r.types.indexOf(t[0]) >= 0; return '<label class="chip-check"><input type="checkbox" data-type="' + t[0] + '"' + (on ? ' checked' : '') + '><span>' + t[1] + '</span></label>'; }).join('') + '</div></div></div>' +
          // (A child's profile goes by what's known of a title: lib/forkids.js.)
          '<label class="check" data-rated' + (p.kids || !/^[012]$/.test(String(r.maxCert)) ? ' hidden' : '') + '><input type="checkbox" data-r="onlyRated"' + (r.onlyRated ? ' checked' : '') + '><span>' + V.t('Leave out films and series with no age rating') + ' <small class="dim">' + V.t('— otherwise they’re shown, except what’s plainly not for that age, such as horror. Channels never have a rating.') + '</small></span></label>' +
          '<label class="check"><input type="checkbox" data-r="adult"' + (r.adult && !p.kids ? ' checked' : '') + (p.kids ? ' disabled' : '') + '><span>' + V.t('Allow adult (18+) groups') + (s.noAdult ? ' <small class="dim">' + V.t('— off for everyone (Languages & content → Adult content)') + '</small>' : ' <small class="dim">' + V.t('— not for a kids profile') + '</small>') + '</span></label>' +
          '<label class="field"><span>' + V.t('Blocked categories (one per line)') + '</span><textarea class="input" rows="2" data-r="blockedGroups">' + V.esc((r.blockedGroups || []).join('\n')) + '</textarea></label>' +
            '<button type="button" class="btn sm" data-pickg>' + V.icon('list') + ' ' + V.t('Choose from the list…') + '</button><p class="err small" data-nog role="status" hidden></p></section>') +
        // (The admin: no limits, but adult groups can be turned off for itself — saved straight away.)
        (p.admin ? '<section class="ap-sec"><h4>' + V.t('What you see') + '</h4><label class="check"><input type="checkbox" data-adm-adult' + (!r.adultOff && !s.noAdult ? ' checked' : '') + (s.noAdult ? ' disabled' : '') + '><span>' + V.t('Show adult (18+) groups') + (s.noAdult ? ' <small class="dim">' + V.t('— off for everyone (Admin → Languages & content)') + '</small>' : ' <small class="dim">' + V.t('— on your profile; other profiles have their own setting') + '</small>') + '</span></label></section>' : '') +
        '<div data-st-slot></div>' +
        '<section class="ap-sec"><h4>' + V.t('When every connection is in use') + '</h4><label class="check ap-pri"><input type="checkbox" data-pri' + (p.priority ? ' checked' : '') + '><span>' + V.t('Priority viewer') + ' <small class="dim">' + V.t('— takes a connection from someone on a standard profile; standard viewers can’t take one from them. Saved straight away.') + '</small></span></label></section>' +
        (p.admin ? '' : '<section class="ap-sec"><h4>' + V.t('Helping run things') + '</h4><label class="check ap-mgr"><input type="checkbox" data-mgr' + (p.manager && !p.kids ? ' checked' : '') + (p.kids ? ' disabled' : '') + '><span>' + V.t('Manager') + ' <small class="dim">' + V.t('— can fix channels, fetch lists and guides again, deal with error reports and answer requests for more screen time. Can’t see or change settings, lists’ sign-in details, profiles, PINs and locks, backups or updates.') + ' ' + (p.kids ? V.t('Not for a kids profile.') : p.hasPin ? V.t('Saved straight away.') : V.t('Needs a PIN on this profile first.')) + '</small></span></label></section>') +
        '<div class="ap-foot">' + (p.admin ? '<span></span>' : '<div class="btn-row"><button class="btn sm primary" data-save>' + V.t('Save changes') + '</button></div>') +
          '<div class="btn-row ap-acct"><button class="btn sm" data-pin>' + (p.hasPin ? V.t('Change PIN') : V.t('Set a PIN')) + '</button>' + (p.admin ? '' : '<button class="btn sm" data-make>' + V.t('Make admin') + '</button><button class="btn sm danger" data-del>' + V.t('Delete profile') + '</button>') + '</div></div>' +
      '</div></details></li>';
  };
  body.innerHTML = '<div class="page-tools ap-tools"><button class="btn primary" data-add>' + V.icon('plus') + ' ' + V.t('Add a profile') + '</button><span class="dim small">' + A.profiles.length + (A.profiles.length === 1 ? ' ' + V.t('profile') : ' ' + V.t('profiles')) + V.t('. Open one to change what it can watch, its screen time or its PIN.') + '</span></div>' +
    '<ul class="adm-profiles">' + A.profiles.map(card).join('') + '</ul>' +
    '<section class="card-sec adm-house"><h2>' + V.t('For the whole household') + '</h2>' +
    '<label class="check"><input type="checkbox" data-aop' + (s.adminOnlyProfiles ? ' checked' : '') + '><span>' + V.t('Only the admin can add profiles') + ' <small class="dim" data-aopnote' + (hasKids && !s.adminOnlyProfiles ? '' : ' hidden') + '>' + V.t('— off now: anyone here, a child on a kids profile too, can add a profile without limits') + '</small></span></label>' +
    // A Guest on "Who's watching?" (web/js/guest.js): nothing it watches is kept or shown to anyone else.
    '<h3>' + V.t('Guest') + '</h3><label class="check"><input type="checkbox" data-guest="guestProfile"' + (s.guestProfile ? ' checked' : '') + '><span>' + V.t('Offer a Guest on “Who’s watching?”') + ' <small class="dim">' + V.t('— for visitors: no PIN, nothing they watch, like or add to My List is saved (it’s forgotten when they leave), and none of it goes into anyone’s recommendations or “also watched”. Guests can’t record, message, start watch parties or change anything here.') + '</small></span></label>' +
    '<div class="adm-guest"' + (s.guestProfile ? '' : ' hidden') + '><div class="grid2"><div><label class="check"><input type="checkbox" data-guest="guestKids"' + (s.guestKids ? ' checked' : '') + '><span>' + V.t('Kids’ titles and channels only') + '</span></label>' +
    '<label class="check"><input type="checkbox" data-guest="guestAdult"' + (s.guestAdult ? ' checked' : '') + '><span>' + V.t('Allow adult (18+) groups') + ' <small class="dim">' + V.t('— not with kids’ titles only') + (s.noAdult ? V.t('; off for everyone now (Languages & content → Adult content)') : '') + '</small></span></label></div>' +
    '<label class="field"><span>' + V.t('Age limit for guests') + '</span><select class="input" data-guest="guestMaxCert">' + opts(PROF_CERTS, s.guestMaxCert || '') + '</select></label></div></div></section>';
  // (A name that's no category here blocks nothing, and nothing said so: a letter wrong was enough. 3.4.0)
  var noSuch = function (li, names) {
    var el = V.$('[data-nog]', li);
    if (!names.length) { el.hidden = true; return; }
    V.api('/api/admin/groups').then(function (g) {
      var has = {}; g.groups.forEach(function (x) { has[V.norm(x.name)] = 1; });
      var no = names.filter(function (n) { return !has[V.norm(n)]; });
      el.hidden = !no.length;
      el.textContent = no.length ? V.tn(no.length, 'No list has a category called {names} now: it blocks nothing.', 'No list has categories called {names} now: they block nothing.', { names: no.map(function (n) { return '“' + n + '”'; }).join(', ') }) : '';
    }).catch(function () {});
  };
  var byId = function (id) { return A.profiles.filter(function (x) { return x.id === id; })[0]; };
  // (With a kids profile in the house, the page says what leaving "Only the admin can add profiles" off means.)
  var aopNote = function () { V.$('[data-aopnote]', body).hidden = V.$('[data-aop]', body).checked || !A.profiles.some(function (x) { return x.kids; }); };
  var dirty = function (li, on) { var d = V.$('[data-dirty]', li); if (d) d.hidden = !on; li.classList.toggle('dirty', !!on); };
  // (Which rows are open, for when the page is drawn again after a PIN or a deletion.)
  body.addEventListener('toggle', function (e) { var li = e.target.classList && e.target.classList.contains('ap') && e.target.closest('[data-id]'); if (li) profOpen[li.dataset.id] = e.target.open; }, true);
  body.addEventListener('input', function (e) { var li = e.target.closest('.ap-limits, .st-box') && e.target.closest('[data-id]'); if (li) dirty(li, true); });
  body.onchange = function (e) {
    var t = e.target, li = t.closest('[data-id]');
    if (t.hasAttribute('data-aop')) V.adminSave({ adminOnlyProfiles: t.checked }).then(aopNote).catch(function () { t.checked = !t.checked; aopNote(); });
    else if (t.hasAttribute('data-guest')) {
      var gp = {};
      gp[t.dataset.guest] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.dataset.guest === 'guestProfile') V.$('.adm-guest', body).hidden = !t.checked;
      // (Not saved — adminSave has said so: the control goes back to what is saved, as the other switches here do.)
      V.adminSave(gp).then(function (ns) { if (ns) Object.assign(A.settings, gp); }).catch(function () {
        var was = A.settings[t.dataset.guest];
        if (t.type === 'checkbox') t.checked = !!was; else t.value = was || '';
        if (t.dataset.guest === 'guestProfile') V.$('.adm-guest', body).hidden = !was;
      });
    } else if (t.hasAttribute('data-mgr')) {
      var mOn = t.checked, mp = byId(li.dataset.id);
      V.put('/api/admin/profiles/' + li.dataset.id, { manager: mOn }).then(function () {
        if (mp) { mp.manager = mOn; V.$('[data-chips]', li).innerHTML = profChips(mp); }
        var mn = { name: mp ? mp.name : V.t('They') };
        V.toast(mOn ? V.t('{name} is now a manager', mn) : V.t('{name} is no longer a manager', mn));
      }).catch(function (err) { t.checked = !mOn; V.fail(err); });
    } else if (t.hasAttribute('data-pri')) {
      // Saved straight away (it isn't one of the limits).
      var on = t.checked, p = byId(li.dataset.id);
      V.put('/api/admin/profiles/' + li.dataset.id, { priority: on }).then(function () {
        if (p) { p.priority = on; V.$('[data-chips]', li).innerHTML = profChips(p); }
        var pn = { name: p ? p.name : V.t('They') };
        V.toast(on ? V.t('{name} now has priority', pn) : V.t('{name} is a standard viewer again', pn));
      }).catch(function (err) { t.checked = !on; V.fail(err); });
    } else if (t.hasAttribute('data-adm-adult')) {
      // The admin's own adult groups: saved straight away.
      var aOn = t.checked, ap = byId(li.dataset.id);
      var ar = { types: [], maxCert: '', adult: false, blockedGroups: [], adultOff: !aOn };
      V.put('/api/admin/profiles/' + li.dataset.id, { restrictions: ar }).then(function () {
        if (ap) { ap.restrictions = ar; V.$('[data-lim]', li).textContent = profLimits(ap, A); }
        V.toast(aOn ? V.t('Adult (18+) groups show on your profile') : V.t('Adult (18+) groups are hidden on your profile'));
      }).catch(function (err) { t.checked = !aOn; V.fail(err); });
    } else if (li && t.closest('.ap-limits, .st-box')) {
      // (A kids profile never gets the adult groups.)
      if (/^(kids|maxCert)$/.test(t.getAttribute('data-r'))) V.$('[data-rated]', li).hidden = V.$('[data-r=kids]', li).checked || !/^[012]$/.test(V.$('[data-r=maxCert]', li).value);
      if (t.getAttribute('data-r') === 'kids') { var ad = V.$('[data-r=adult]', li); ad.disabled = t.checked; if (t.checked) ad.checked = false; }
      dirty(li, true);
    }
  };
  body.onclick = function (e) {
    if (e.target.closest('[data-add]')) { S.boot.firstRun = false; return V.addProfileDialog(function (p) { profOpen[p.id] = true; V.toast(V.t('{name} has a profile now', { name: p.name })); V.router.refresh(); }); }
    var li = e.target.closest('[data-id]');
    if (!li) return;
    var id = li.dataset.id, p = byId(id);
    if (e.target.closest('[data-pickg]')) {
      var ta = V.$('[data-r=blockedGroups]', li);
      V.categoryPicker(V.t('What {name} doesn’t see', { name: p.name }), ta.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)).then(function (l) { if (l) { ta.value = l.join('\n'); ta.rows = Math.min(8, Math.max(2, l.length)); dirty(li, true); } });
      return;
    }
    if (e.target.closest('[data-save]')) {
      var types = V.$$('[data-type]', li).filter(function (x) { return x.checked; }).map(function (x) { return x.dataset.type; });
      if (!types.length) return V.toast(V.t('Tick at least one thing they can watch.'), { error: true }); // (3.4.0: none ticked was saved as all of them)
      var kids = V.$('[data-r=kids]', li).checked;
      var rs = { maxCert: V.$('[data-r=maxCert]', li).value, types: types.length === 4 ? [] : types, adult: V.$('[data-r=adult]', li).checked, blockedGroups: V.$('[data-r=blockedGroups]', li).value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), onlyRated: V.$('[data-r=onlyRated]', li).checked };
      V.put('/api/admin/profiles/' + id, { kids: kids, restrictions: rs }).then(function () {
        // (The row says what was saved.)
        p.kids = kids; p.restrictions = rs;
        aopNote();
        V.$('[data-chips]', li).innerHTML = profChips(p);
        V.$('[data-lim]', li).textContent = profLimits(p, A);
        dirty(li, false);
        noSuch(li, rs.blockedGroups);
        V.toast(V.t('Saved'));
      }).catch(V.fail);
    } else if (e.target.closest('[data-pin]')) {
      // (3.4.0: on the number pad, and twice: typed once, unseen, a slip shut everyone out — the admin too.)
      var pinFor = function (error) {
        return V.pinPad(p, error, { title: V.t('New PIN for {name} (4–8 digits)', { name: p.name }) }).then(function (n) {
          return n === null ? null : V.pinPad(p, '', { title: V.t('The new PIN again') }).then(function (r) { return r === null ? null : r !== n ? pinFor(V.t('The two PINs don’t match')) : savePin(n); });
        });
      };
      var savePin = function (n) { return V.put('/api/admin/profiles/' + id, { pin: n }).then(function () { V.toast(n ? V.t('PIN saved') : V.t('PIN removed')); V.router.refresh(); }).catch(V.fail); };
      if (p.hasPin && !p.admin && !p.manager) V.menu(e.target.closest('[data-pin]'), [{ label: V.t('Change PIN'), icon: 'lock', fn: function () { pinFor(); } }, { label: V.t('Remove PIN'), icon: 'unlock', fn: function () { savePin(''); } }]);
      else pinFor();
    }
    else if (e.target.closest('[data-make]')) V.confirm(V.t('Make {name} the admin? You’ll stop being the admin. (There’s only ever one.)', { name: p.name }), { ok: V.t('Make admin'), danger: true }).then(function (ok) { if (ok) V.api('/api/admin/profiles/' + id + '/make-admin', { method: 'POST' }).then(function () { location.reload(); }).catch(V.fail); });
    else if (e.target.closest('[data-del]')) V.confirm(V.t('Delete {name}? Their history, lists and messages are removed.', { name: p.name }), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) V.del('/api/admin/profiles/' + id).then(function () { delete profOpen[id]; V.router.refresh(); }).catch(V.fail); });
  };
};


/** Categories to tick, in a window: those ticked first, the others by name, with a box to find one. → their names, or null. */
V.categoryPicker = function (title, now) {
  var on = new Set(now), all = null, norm = {};
  now.forEach(function (n) { norm[V.norm(n)] = n; });
  return V.dialog({
    title: title, wide: true, cls: 'gpick',
    body: '<input class="input" type="search" data-gq placeholder="' + V.t('Filter categories') + '" aria-label="' + V.t('Filter categories') + '"><div class="groups-adm" data-gl><div class="spinner"></div></div>',
    actions: [{ label: V.t('Cancel'), value: null }, { label: V.t('Done'), primary: true, fn: function () { return Array.from(on); } }],
    onOpen: function (d) {
      var box = V.$('[data-gl]', d), draw = function (q) {
        q = V.norm(q);
        box.innerHTML = all.filter(function (x) { return !q || V.norm(x.name).indexOf(q) >= 0; }).slice(0, 600).map(function (x) {
          return '<label class="check"><input type="checkbox" value="' + V.esc(x.name) + '"' + (on.has(x.name) ? ' checked' : '') + '><span>' + V.esc(x.name) + ' <small class="dim">' + V.esc(Object.keys(x.types).map(function (k) { return V.typeCount(k, x.types[k]); }).join(', ')) + '</small></span></label>';
        }).join('') || '<p class="dim">' + V.t('No category with that name.') + '</p>';
      };
      V.api('/api/admin/groups').then(function (g) {
        // (Typed by hand before, in other capitals: the same one.)
        g.groups.forEach(function (x) { var had = norm[V.norm(x.name)]; if (had && had !== x.name) { on.delete(had); on.add(x.name); } });
        all = g.groups.filter(function (x) { return on.has(x.name); }).concat(g.groups.filter(function (x) { return !on.has(x.name); }));
        draw(V.$('[data-gq]', d).value);
      }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
      V.$('[data-gq]', d).addEventListener('input', V.debounce(function (e) { if (all) draw(e.target.value); }, 150));
      box.addEventListener('change', function (e) { if (e.target.checked) on.add(e.target.value); else on.delete(e.target.value); });
    }
  });
};

V.adminTabs.content = function (body, A) {
  var s = A.settings;
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('Default languages') + '</h2><p class="dim">' + V.t('Profiles see only these languages unless they choose their own. Leave all unticked to show everything.') + '</p><div class="lang-pick">' + V.langChecks(s.defaultLangs) + '</div>' +
    '<label class="check"><input type="checkbox" data-unknown' + (s.showUnknownLang ? ' checked' : '') + '><span>' + V.t('Show things whose language can’t be worked out') + '</span></label>' +
    '<label class="check"><input type="checkbox" data-tmdblang' + (s.tmdbLangs !== false ? ' checked' : '') + '><span>' + V.t('Use TMDB’s original language when a film’s or series’ language is only guessed') + '</span></label>' +
    '<p class="dim small">' + V.t('When a provider only says “EN” for a whole category, or nothing at all, a Korean film in it counts as Korean, so profiles see the languages they chose. Not for cartoons and children’s titles (usually dubbed), multi-language copies, or a copy whose name says its language. Needs a TMDB key.') + '</p>' +
    '<button class="btn primary" data-save-l>' + V.t('Save languages') + '</button><div class="lang-stats dim small"></div></section>' +
    // Adult (18+) content left out for everyone (lib/catalog.js isAdult; the counts come with /api/admin/groups).
    '<section class="card-sec adm-adult"><h2>' + V.t('Adult content') + '</h2><label class="check"><input type="checkbox" data-noadult' + (s.noAdult ? ' checked' : '') + '><span>' + V.t('Leave out adult (18+) content for everyone') + ' <small class="dim">' + V.t('— porn channels and films are taken out of the catalogue altogether: no profile sees them (the admin neither), they can’t be searched for or played, and “Allow adult (18+) groups” on a profile no longer does anything.') + '</small></span></label><p class="dim small adult-stats"></p></section>' +
    '<section class="card-sec"><h2>' + V.t('Hidden categories') + '</h2><p class="dim">' + V.t('Hidden for everyone (the admin too). Tick to hide.') + '</p><input class="input" type="search" data-gf placeholder="' + V.t('Filter categories') + '"><div class="groups-adm"><div class="spinner"></div></div><button class="btn primary" data-save-g>' + V.t('Save hidden categories') + '</button></section>' +
    // Copies of films and episodes that play something else, hidden for everyone (lib/badcopies.js).
    '<section class="card-sec adm-badcopies"><h2>' + V.t('Copies that play something else') + '</h2><p class="dim">' + V.t('A provider’s file under a title that turned out to be another one (hidden from a viewer’s report, the player’s menu or Error reports). Another provider’s copy plays instead; a title with none is left out. Show one again if the provider has fixed it.') + '</p><div class="bc-list"><div class="spinner sm"></div></div></section>';
  // (Drawn, and redrawn when one is shown again.)
  var bcDraw = function () {
    var box = V.$('.bc-list', body);
    if (!box) return;
    V.api('/api/admin/badcopies').then(function (r) {
      var l = r.copies || [];
      box.innerHTML = l.length ? '<ul class="bc-ul">' + l.map(function (c) {
        return '<li><div><b>' + V.esc(c.n || c.k) + '</b> <span class="dim">' + (c.t === 'episode' ? V.t('episode') : V.t('film')) + (c.listName ? ' · ' + V.esc(c.listName) : '') + '</span>' +
          '<div class="dim small">' + V.t('Hidden') + ' ' + V.fmtAgo(c.at) + (c.by ? ' ' + V.t('by {by}', { by: V.esc(c.by) }) : '') + (c.why ? ' · ' + V.esc(V.tm(c.why)) : '') + '</div></div>' +
          '<button class="btn sm" data-bcshow="' + V.esc(c.id) + '">' + V.icon('eye') + ' ' + V.t('Show again') + '</button></li>';
      }).join('') + '</ul>' : '<p class="dim small">' + V.t('None hidden.') + '</p>';
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  bcDraw();
  body.addEventListener('click', function (e) {
    var b = e.target.closest('[data-bcshow]');
    if (!b || b.disabled) return;
    b.disabled = true;
    V.del('/api/admin/badcopies/' + encodeURIComponent(b.getAttribute('data-bcshow'))).then(function () { V.toast(V.t('Shown again')); bcDraw(); }).catch(function (x) { b.disabled = false; V.fail(x); });
  });
  // What the lists hold that counts as adult, by the providers' own categories (so a missed one can be spotted).
  var adultEl = V.$('.adult-stats', body), adultTries = 0;
  var adultNote = function (a) {
    if (!a) return;
    var on = !!S.admin.settings.noAdult;
    var gs = a.groups || [];
    var names = gs.slice(0, 8).map(function (x) { return V.esc(x[0]) + ' (' + Number(x[1]).toLocaleString(V.locale) + ')'; }).join(', ') + (gs.length > 8 ? ' ' + V.t('and {n} more', { n: (gs.length - 8) }) : '');
    var miss = ' ' + V.t('Something adult still showing? Tick its category under Hidden categories below.');
    if (!!a.off !== on) adultEl.innerHTML = V.t('The catalogue is being rebuilt — with big lists that takes a minute or two.');
    else if (!a.n) adultEl.innerHTML = V.t('Nothing in your lists counts as adult content right now.') + (on ? miss : '');
    else adultEl.innerHTML = (on ? V.t('Left out:') + ' ' : V.t('In your lists:') + ' ') + Number(a.n).toLocaleString(V.locale) + (a.n === 1 ? ' ' + V.t('adult entry') : ' ' + V.t('adult entries')) + (names ? ' — ' + names : '') + '.' + (on ? miss : ' ' + V.t('Only profiles allowed adult groups see them now.'));
  };
  // (After a change: look again until the rebuilt catalogue is the one in use, while this page is still open.)
  var adultWait = function () {
    if (!document.body.contains(adultEl) || ++adultTries > 120) return;
    V.api('/api/admin/groups').then(function (g) {
      if (!document.body.contains(adultEl)) return;
      adultNote(g.adult);
      if (g.adult && !!g.adult.off !== !!S.admin.settings.noAdult) setTimeout(adultWait, 5000);
    }).catch(function () { setTimeout(adultWait, 5000); });
  };
  V.$('[data-noadult]', body).onchange = function (e) {
    var box = e.target, on = box.checked;
    V.adminSave({ noAdult: on }, on ? V.t('Saved — adult content is being taken out') : V.t('Saved — the catalogue is being rebuilt')).then(function () { adultTries = 0; adultNote({ off: !on }); setTimeout(adultWait, 3000); }).catch(function () { box.checked = !on; });
  };
  V.api('/api/admin/groups').then(function (g) {
    adultNote(g.adult);
    var hidden = new Set(s.hiddenGroups || []);
    var langs = Object.keys(g.langs).sort(function (a, b) { return g.langs[b] - g.langs[a]; });
    V.$('.lang-stats', body).innerHTML = V.t('In your lists: {map}', { map: langs.slice(0, 20).map(function (l) { return (l === '?' ? V.t('unknown') : V.esc(V.langName(l))) + ' ' + g.langs[l].toLocaleString(V.locale); }).join(' · ') });
    // (3.4.0: those hidden first: to show one again it had to be found among hundreds.)
    var all = g.groups, was = new Set(hidden);
    all = all.filter(function (x) { return was.has(x.name); }).concat(all.filter(function (x) { return !was.has(x.name); }));
    var draw = function (q) {
      var nq = V.norm(q);
      V.$('.groups-adm', body).innerHTML = all.filter(function (x) { return !nq || V.norm(x.name).indexOf(nq) >= 0; }).slice(0, 800).map(function (x) {
        var t = Object.keys(x.types).map(function (k) { return V.typeCount(k, x.types[k]); }).join(', ');
        var l = Object.keys(x.langs).sort(function (a, b) { return x.langs[b] - x.langs[a]; }).slice(0, 2).map(function (c) { return c === '?' ? '?' : c.toUpperCase(); }).join('/');
        return '<label class="check"><input type="checkbox" value="' + V.esc(x.name) + '"' + (hidden.has(x.name) ? ' checked' : '') + '><span>' + V.esc(x.name) + ' <small class="dim">' + V.esc(t || V.t('hidden')) + (l ? ' · ' + l : '') + '</small></span></label>';
      }).join('');
    };
    draw('');
    V.$('[data-gf]', body).addEventListener('input', V.debounce(function (e) { draw(e.target.value); }, 150));
    body.addEventListener('change', function (e) { if (e.target.closest('.groups-adm')) { if (e.target.checked) hidden.add(e.target.value); else hidden.delete(e.target.value); } });
    V.$('[data-save-g]', body).onclick = function () { V.adminSave({ hiddenGroups: Array.from(hidden) }, V.t('Saved — the catalogue is being rebuilt')).catch(function () {}); };
  }).catch(function (e) { var gb = V.$('.groups-adm', body); if (gb) gb.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; V.$('[data-save-g]', body).disabled = true; }); // (not a spinner forever, nor a Save that does nothing)
  V.$('[data-save-l]', body).onclick = function () { V.adminSave({ defaultLangs: V.$$('.lang-pick input:checked', body).map(function (x) { return x.value; }), showUnknownLang: V.$('[data-unknown]', body).checked, tmdbLangs: V.$('[data-tmdblang]', body).checked }, V.t('Saved — everyone using the default sees the change (a language nobody had before takes a few minutes to appear)')).catch(function () {}); };
};

/**
 * The admin's PIN again, asked before what replaces the server's code or all its data (server.js requireAdminPin):
 * resolves with the PIN typed, or null when the box was closed.
 */
function adminPin(what) {
  return V.prompt(V.t('Enter the admin PIN to {what}', { what: what }), { type: 'password' }).then(function (pin) { return pin ? String(pin).trim() : null; });
}

/** "Wed 30 Dec 2026, 03:04" and how it came to be, from a backup's file name and its time. ("2026-12-30-manual-1504" says it to nobody.) */
V.backupName = function (b) {
  var m = /^backup-(\d{4})-(\d\d)-(\d\d)(?:-(manual|before)-(\d\d)(\d\d))?\.json\.gz$/.exec(b.name);
  if (!m) return { n: b.name.replace(/^backup-|\.json\.gz$/g, ''), how: '' };
  // (Made at night: its file's time, where that's of the same day — copied from another computer, it's the day it was copied.)
  var d = new Date(+m[1], m[2] - 1, +m[3], m[5] ? +m[5] : 0, m[6] ? +m[6] : 0), f = new Date(b.at || 0), day = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, time = !!m[4];
  if (!time && f.getFullYear() === d.getFullYear() && f.getMonth() === d.getMonth() && f.getDate() === d.getDate()) { d = f; time = true; }
  return { n: d.toLocaleDateString(V.locale, day) + (time ? ', ' + V.fmtClock(d.getTime()) : ''), how: m[4] === 'manual' ? V.t('made by hand') : m[4] ? V.t('made before another was put back') : V.t('made at night') };
};
/** The second folder the nights' backups are copied to (lib/backupcopy.js, 3.4.0): offered, or how it's going. c: what the server says of it, days: how many nights are kept, no: why the folder just chosen can't be it. */
V.backupCopySay = function (c, days, no) {
  var btn = function (a, t, cls) { return '<button class="btn sm' + (cls || '') + '" ' + a + '>' + t + '</button>'; };
  no = no ? '<p class="bk-bad" role="alert">' + V.icon('info', 'tiny') + ' ' + V.esc(no) + '</p>' : '';
  if (!c) return '<p>' + btn('data-bcopy', V.icon('folder') + ' ' + V.t('Keep them in another folder too')) + '</p>' + no + '<p class="dim small">' + V.t('They’re on the same disk as everything else: if it breaks, they’re gone with it. Choose a folder on another disk, or one of another computer that’s connected to this one, and each night’s backup is copied there as well. Or download one now and then.') + '</p>';
  var how = c.failed ? '<p class="bk-bad">' + V.icon('info', 'tiny') + ' ' + V.t('The last copy couldn’t be made ({ago}): {error}', { ago: V.fmtAgo(c.failed.at), error: V.esc(V.tm(c.failed.error)) }) + ' <span class="dim">' + V.t('It’s tried again every hour.') + '</span></p>' :
    '<p class="dim small">' + (c.busy ? V.t('Copying…') : c.n ? V.tn(c.n, '{n} night is there, the last one from {ago}.', '{n} nights are there, the last one from {ago}.', { ago: V.fmtAgo(c.at) }) : days === 0 ? V.t('No nightly backups are kept, so there’s nothing to copy.') : V.t('The first copy is made tonight.')) + ' ' + V.t('Keep that folder private: the sign-ins to your providers are in the backups.') + '</p>' +
    (c.same ? '<p class="bk-bad">' + V.icon('info', 'tiny') + ' ' + V.t('That folder is on the same disk as the app’s data: if it breaks, both are gone. One on another disk is safer.') + '</p>' : '');
  return '<p><b>' + V.t('Each night’s is also kept in') + '</b> <span class="bk-dir">' + V.esc(c.dir) + '</span></p>' + how + '<div class="btn-row">' + (c.failed ? btn('data-bcopy-now', V.t('Try now')) : '') + btn('data-bcopy', V.t('Another folder')) + btn('data-bcopy-off', V.t('Stop copying')) + '</div>' + no;
};
/**
 * Putting a backup back (3.4.0), in one window: what it replaces, a backup of how things are now first, the PIN, how far it is, and the
 * page again once the server is back — not after a few seconds, server or no server. what: its day in words, or the
 * file's name; send(pin): asks the server to put it back.
 */
V.restoreDialog = function (what, send) {
  var wait = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
  return V.dialog({
    title: V.t('Put this backup back?'), cls: 'bk-dlg',
    body: '<p><b>' + V.esc(what) + '</b></p><p>' + V.t('Everything goes back to how it was then: settings, lists, profiles, the site password and PINs, what everybody watched. What has changed since is gone. Recordings and films stay as they are.') + '</p>' +
      '<label class="check"><input type="checkbox" data-bk-first checked><span>' + V.t('Make a backup of how things are now first') + ' <small class="dim">' + V.t('— to come back to, should this be the wrong one. It can take a few minutes.') + '</small></span></label>' +
      '<label class="field"><span>' + V.t('Admin PIN') + '</span><input class="input" type="password" inputmode="numeric" autocomplete="off" data-bk-pin style="max-width:12rem"></label>' +
      '<p class="err" role="alert" aria-live="polite" data-bk-say></p>',
    actions: [{ label: V.t('Cancel'), value: false }, { label: V.t('Put it back'), primary: true, danger: true, fn: function (d) {
      var say = V.$('[data-bk-say]', d), pin = V.$('[data-bk-pin]', d).value.trim(), first = V.$('[data-bk-first]', d).checked, was = 0;
      var busy = function (t) { say.className = 'err busy'; say.innerHTML = '<span class="spinner sm"></span> ' + t; };
      var no = function (t) { say.className = 'err'; say.textContent = t; return false; };
      if (!pin) { no(V.t('Enter the admin PIN.')); V.$('[data-bk-pin]', d).focus(); return false; }
      var H = { 'X-Admin-Pin': pin }, began = Date.now();
      var made = function () {
        return V.api('/api/admin/backups').then(function (r) { return r.making ? wait(3000).then(made) : r.failed && r.failed.at > r.now - (Date.now() - began) - 1000 ? Promise.reject(new Error(r.failed.error)) : true; });
      };
      busy(first ? V.t('Making a backup of how things are now…') : V.t('Putting it back…'));
      var ready = first ? V.api('/api/admin/backups?before=1', { method: 'POST', headers: H }).then(function (r) { return r.making ? made() : true; }).then(null, function (e) {
        // (A wrong PIN says so itself; anything else is about that backup.)
        if (e && e.status === 403) throw e;
        throw new Error(V.t('How things are now couldn’t be backed up: {why} Untick the box to put this one back without that.', { why: V.tm(e.message) }));
      }) : Promise.resolve(true);
      return ready.then(function () { return V.api('/api/ping'); }).then(function (p) { was = p.up; busy(V.t('Putting it back…')); return send(H); }).then(function () {
        busy(V.t('Done. The server is starting again…'));
        // (Until it says it began later than it did; or turns this device away, signed out as of that day: back as well.)
        var until = Date.now() + 180e3, look = function () {
          return wait(1500).then(function () { return V.api('/api/ping', { noWait: true, allow401: true }); }).then(function (p) { return p.up !== was; }, function (e) { return e && (e.status === 401 || e.status === 403); }).then(function (up) {
            if (up) { location.reload(); return wait(60e3); }
            if (Date.now() > until) return no(V.t('It’s put back, but the server hasn’t started again. Start it on the computer it runs on, then load this page again.'));
            return look();
          });
        };
        return look();
      }).then(null, function (e) { return no(V.tm(e.message)); });
    } }],
    onOpen: function (d) { enterDoes(d); }
  });
};

/** Whether the chosen hardware encoder works (the server tries it when it starts and when the choice changes). */
function hwNote(s, st) {
  var c = st && st.hwCheck;
  // (3.4.0: chosen with HWACCEL where the server is started: the menu said "None", and the chip was used, or wasn't, without a word.)
  var env = !s.hwaccel && c && c.want ? V.t('HWACCEL, set where the server is started, asks for {name}.', { name: V.esc(c.want) }) + ' ' : '';
  if (!s.hwaccel && !env) return '<p class="note small" data-hwnote hidden></p>';
  if (!c || !env && c.want !== s.hwaccel) return '<p class="note small" data-hwnote>' + V.t('Checking whether it works…') + '</p>';
  return c.ok ? '<p class="note small" data-hwnote>' + env + V.t('Working: conversions use the graphics chip.') + '</p>'
    : '<p class="note warn small" data-hwnote>' + env + '<b>' + V.t('Not working, so conversions use software.') + '</b> ' + V.esc(V.tm(c.why)) + '</p>';
}

V.adminTabs.playback = function (body, A) {
  var s = A.settings, st = A.status;
  var opt = function (cur, list) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(cur) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(''); };
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('How streams reach the viewer') + '</h2>' +
    '<label class="check"><input type="radio" name="routing" value="direct-first"' + (s.routing === 'direct-first' ? ' checked' : '') + '><span>' + V.t('<b>Direct first</b> — each device connects straight to the provider. When a provider blocks web players (CORS), the browser’s built-in player or the provider’s own HLS copy is used, or only the playlist text comes through here while the video still goes direct. A stream goes fully through this server only when nothing else works (or it needs special headers or converting). Desktop browsers can add the <i>direct-streams helper</i> (Settings) to make every stream direct.') + '</span></label>' +
    '<label class="check"><input type="radio" name="routing" value="server"' + (s.routing === 'server' ? ' checked' : '') + '><span>' + V.t('<b>Always through this server</b> — most compatible; the provider sees one address.') + '</span></label>' +
    '<label class="check"><input type="radio" name="routing" value="direct-only"' + (s.routing === 'direct-only' ? ' checked' : '') + '><span>' + V.t('<b>Direct only</b> — never send video through this server. Streams that can’t be reached directly won’t play (unless the viewer has the direct-streams helper).') + '</span></label>' +
    '<label class="field"><span>' + V.t('User-Agent sent to providers') + '</span><input class="input" data-s="userAgent" value="' + V.esc(s.userAgent) + '"></label>' +
    '<label class="switch"><input type="checkbox" data-b="smartFailover"' + (s.smartFailover !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Switch to a working copy quickly') + '</b><small>' + V.t('When a channel or film has copies from several lists and the one playing fails (or is slow to start), the server tries the others all at once — through the stream relay when it’s on, one per provider account, never on an account with no free connection — and the player goes straight to the quickest one that works, instead of trying them one by one. Off: one after another, as before.') + '</small></span></label>' +
    '<label class="switch"><input type="checkbox" data-b="phoneDock"' + (s.phoneDock !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Phones held upright: the video on top, its page below') + '</b><small>' + V.t('As on YouTube: a film, episode or channel plays in a strip across the top of a phone or tablet held upright, with its page — episodes, details, more like this — scrolling below. Turned sideways, or with Full screen, it fills the screen. Off: the player always fills the screen. Each profile can change this for itself in Settings.') + '</small></span></label>' +
    '<label class="switch"><input type="checkbox" data-b="sourceFilter"' + (s.sourceFilter === true ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Movies and Series by list, for everyone') + '</b><small>' + V.t('The Source menu on the Movies and Series pages shows one list, or only your own files. Off: only admins have it, because it names your lists.') + '</small></span></label>' +
    '<label class="switch"><input type="checkbox" data-b="warmStart"' + (s.warmStart !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Get ready when a title’s page opens') + '</b><small>' + V.t('The server looks inside the film or episode the Play button would start as soon as its page is open — when the account has a connection to spare — so pressing Play doesn’t wait for that. One short extra connection to the provider per page opened. On a PlayStation, a TV, or any device where most things are converted, its first 20 seconds are made too. And what plays next is got ready in the last minute of what’s playing, where there’s room, so it starts at once.') + '</small></span></label>' +
    '<label class="switch"><input type="checkbox" data-b="quickStart"' + (s.quickStart !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Start conversions quickly') + '</b><small>' + V.t('When the provider has said what a film or episode is (or for a live channel), the server starts converting straight away and looks inside the stream at the same time, instead of one after the other — a few seconds sooner. This briefly uses two connections, so only when the account has room for two. If the look finds something else is needed, the conversion starts again that way.') + '</small></span></label></section>' +
    '<section class="card-sec"><h2>' + V.t('Conversion (ffmpeg)') + '</h2>' + (st.ffmpeg ? '' : '<p class="note warn">' + V.t('ffmpeg isn’t installed.') + '</p>') +
    // (What's converted and what's passed on: lib/media.js needsVideoTranscode; tonemap: whether this ffmpeg can.)
    (st.ffmpeg ? '<p class="dim small">' + V.t('Each device says what it can decode, and only what it can’t is converted. A picture it decodes (H.264 everywhere; HEVC, AV1 or VP9 where the device has them) is passed on as it is, with the sound made AAC; anything else — Xvid, MPEG-2, WMV, 10-bit H.264, a film taller than the device decodes — is re-encoded to H.264. Interlaced pictures are deinterlaced on the way, and an HDR film converted for a screen that can’t show it is brought down to ordinary colours') + (st.tonemap ? '.' : ' ' + V.t('— <b>not with this ffmpeg</b> (it lacks the <i>zscale</i> filter), so those come out grey.')) + '</p>' : '') +
    '<div class="grid2"><label class="field"><span>' + V.t('Hardware encoder') + '</span><select class="input" data-s="hwaccel">' + opt(s.hwaccel, [['', V.t('None (software)')], ['vaapi', V.t('Intel/AMD (VAAPI)')], ['qsv', V.t('Intel Quick Sync')], ['nvenc', V.t('NVIDIA (NVENC)')], ['videotoolbox', V.t('Apple (VideoToolbox)')]]) + '</select><small class="dim">' + V.t('A graphics chip converts quicker than software, where the computer has one that can. Software takes over when it can’t.') + '</small>' + hwNote(s, st) + '</label>' +
    (st.encoders.length ? '<div class="field"><span>' + V.t('Not sure?') + '</span><div class="btn-row" style="margin:0"><button type="button" class="btn" data-hwfind>' + V.icon('pulse') + ' ' + V.t('Find out which works here') + '</button></div><div class="small" data-hwfound aria-live="polite"></div></div>' : '') +
    '<label class="field"><span>' + V.t('Software speed') + '</span><select class="input" data-s="transcodePreset">' + opt(s.transcodePreset, [['ultrafast', V.t('Fastest (bigger)')], ['superfast', V.t('Very fast')], ['veryfast', V.t('Fast (recommended)')], ['faster', V.t('Balanced')], ['fast', V.t('Better quality')], ['medium', V.t('Best quality (slow)')]]) + '</select></label>' +
    '<label class="field"><span>' + V.t('Highest resolution when converting') + '</span><select class="input" data-s="transcodeMaxHeight">' + opt(s.transcodeMaxHeight, [[2160, '4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p']]) + '</select></label>' +
    '<label class="field"><span>' + V.t('Quality (CRF, lower = better)') + '</span><input class="input" type="number" min="16" max="35" data-s="transcodeCrf" value="' + s.transcodeCrf + '"></label>' +
    '<label class="field"><span>' + V.t('Most conversions at once (0 = no limit)') + '</span><input class="input" type="number" min="0" max="32" data-s="maxTranscodes" value="' + s.maxTranscodes + '"></label>' +
    '<label class="field"><span>' + V.t('Most server streams at once') + '</span><input class="input" type="number" min="1" max="64" data-s="maxSessions" value="' + s.maxSessions + '"></label></div></section>' +
    areasHtml(s) +
    '<section class="card-sec"><h2>' + V.t('Features') + '</h2>' + [['introDetection', V.t('Find intros and end credits by themselves (from the episodes’ sound, mostly while they’re watched)')]].map(function (x) { return '<label class="switch"><input type="checkbox" data-b="' + x[0] + '"' + (s[x[0]] ? ' checked' : '') + '><span class="sw"></span><span>' + x[1] + '</span></label>'; }).join('') + '</section>';
  // What's switched on: one press for "just watching", or each part by itself.
  var areasSave = function (off, extra, msg) {
    var p = Object.assign({ off: off }, extra || {});
    return V.adminSave(p, msg).then(function (saved) {
      S.settings = Object.assign(S.settings, { off: saved.off || {}, allowDownloads: saved.allowDownloads !== false, allowParties: saved.allowParties !== false });
      V.emit('settings');
      var sec = V.$('.adm-areas', body);
      if (sec) { var f = document.activeElement && document.activeElement.getAttribute && (document.activeElement.getAttribute('data-area-sw') || document.activeElement.getAttribute('data-areas')); sec.outerHTML = areasHtml(saved); var back = f && V.$('.adm-areas [data-area-sw="' + f + '"], .adm-areas [data-areas="' + f + '"]', body); if (back) back.focus(); }
    });
  };
  // (Each tried in turn on a half-second picture: what this ffmpeg was built with says nothing of the chip in the computer. 3.4.0)
  body.addEventListener('click', function (e) {
    var fb = e.target.closest('[data-hwfind]'), use = e.target.closest('[data-hwuse]'), sel = V.$('[data-s=hwaccel]', body), box = V.$('[data-hwfound]', body);
    if (use) { sel.value = use.getAttribute('data-hwuse'); sel.dispatchEvent(new Event('change', { bubbles: true })); box.innerHTML = ''; return; }
    if (!fb || fb.disabled) return;
    var nameOf = function (id) { var o = V.$$('option', sel).filter(function (x) { return x.value === id; })[0]; return o ? o.textContent : id; };
    fb.disabled = true;
    box.innerHTML = '<p class="dim"><span class="spinner sm"></span> ' + V.t('Trying each of them…') + '</p>';
    V.api('/api/admin/hwtest', { method: 'POST' }).then(function (r) {
      var ok = r.list.filter(function (x) { return x.ok; }), no = r.list.filter(function (x) { return !x.ok; });
      box.innerHTML = (ok.length ? ok.map(function (x) { return '<p>' + V.icon('check', 'tiny ok') + ' ' + V.t('{name} works here.', { name: '<b>' + V.esc(nameOf(x.id)) + '</b>' }) + (sel.value === x.id ? '' : ' <button type="button" class="btn sm" data-hwuse="' + V.esc(x.id) + '">' + V.t('Use it') + '</button>') + '</p>'; }).join('') : '<p>' + V.t('None of them works on this computer, so conversions stay in software.') + '</p>') +
        (no.length ? '<details><summary class="dim">' + V.t('Why not the others') + '</summary>' + no.map(function (x) { return '<p class="dim"><b>' + V.esc(nameOf(x.id)) + '</b>: ' + V.esc(V.tm(x.why)) + '</p>'; }).join('') + '</details>' : '');
    }).catch(function (er) { box.innerHTML = '<p class="err">' + V.esc(V.tm(er.message)) + '</p>'; }).then(function () { fb.disabled = false; });
  });
  body.addEventListener('click', function (e) {
    var pb = e.target.closest('[data-areas]');
    if (!pb) return;
    var off = {};
    if (pb.dataset.areas === 'simple') AREA_SW.forEach(function (x) { if (!x[3]) off[x[0]] = true; });
    areasSave(off, { allowDownloads: pb.dataset.areas !== 'simple', allowParties: pb.dataset.areas !== 'simple' }, pb.dataset.areas === 'simple' ? V.t('Simple: the extras are off for everyone') : V.t('Everything is switched on')).catch(function () {});
  });
  body.onchange = function (e) {
    var t = e.target, p = {};
    if (t.name === 'routing') p.routing = t.value;
    else if (t.dataset.s && t.type === 'number') { p[t.dataset.s] = V.adminNum(t, S.admin.settings[t.dataset.s]); if (p[t.dataset.s] === null) return; }
    else if (t.dataset.s) p[t.dataset.s] = t.dataset.s === 'transcodeMaxHeight' ? +t.value : t.value;
    else if (t.dataset.areaSw) {
      var cur = Object.assign({}, S.admin.settings.off || {}), sw = AREA_SW.filter(function (x) { return x[0] === t.dataset.areaSw; })[0];
      if (sw && sw[3]) { var ex = {}; ex[sw[0]] = t.checked; areasSave(cur, ex).catch(function () { t.checked = !t.checked; }); return; }
      if (t.checked) delete cur[t.dataset.areaSw]; else cur[t.dataset.areaSw] = true;
      areasSave(cur).catch(function () { t.checked = !t.checked; });
      return;
    }
    else if (t.dataset.b) p[t.dataset.b] = t.checked;
    else return;
    V.adminSave(p).then(function (saved) {
      if (t.dataset.s && t.type === 'number' && saved && saved[t.dataset.s] !== undefined) t.value = saved[t.dataset.s]; // (the number as kept: held to its range)
      if ('hwaccel' in p) { st.hwCheck = saved && saved._hwCheck; var n = V.$('[data-hwnote]', body); if (n) n.outerHTML = hwNote(S.admin.settings, st); }
      if (p.routing || t.dataset.b) S.settings = Object.assign(S.settings, { routing: p.routing || S.settings.routing }, 'smartFailover' in p ? { smartFailover: p.smartFailover } : {}, 'phoneDock' in p ? { phoneDock: p.phoneDock } : {}, 'sourceFilter' in p ? { sourceFilter: p.sourceFilter } : {}); })
      // (Not saved — already said: the control goes back to what is saved.)
      .catch(function () {
        var cur = S.admin.settings;
        if (t.dataset.b) t.checked = !t.checked;
        else if (t.name === 'routing') { var r = V.$('input[name="routing"][value="' + cur.routing + '"]', body); if (r) r.checked = true; }
        else if (t.dataset.s && t.type === 'text') t.focus(); // (what was typed stays, to be put right)
        else if (t.dataset.s && cur[t.dataset.s] !== undefined) t.value = cur[t.dataset.s];
      });
  };
};

/* Admin → Playback → What's switched on. [setting or area, name, what it is, true = its own older setting (on = true)]
   The areas are V.AREAS (core.js) and AREAS (server.js). */
var AREA_SW = [
  ['messages', V.t('Messages'), V.t('Chat between profiles and “Send to someone”. Alerts for new episodes stay.')],
  ['allowParties', V.t('Watch parties'), V.t('Watching the same thing together, in step.'), true],
  ['allowDownloads', V.t('Downloads'), V.t('Saving films and episodes on a device to watch offline.'), true],
  ['multiview', V.t('Multiview'), V.t('Several channels on the screen at once.')],
  ['adbreaks', V.t('Muting commercials'), V.t('On live channels: the sound off and a countdown until the programme is back. Each profile can turn it off for itself, or for one channel.')],
  ['trailers', V.t('Trailers'), V.t('The trailers page and “Watch the trailer”.')],
  ['moods', V.t('Pick something for me'), V.t('“Surprise me”, the moods and “Pick for several of us” on Home.')],
  ['queue', V.t('Play queue'), V.t('“Play next” and “Add to queue”.')],
  ['wishlist', V.t('Wishlist'), V.t('Asking to be told when a film or series arrives.')],
  ['follow', V.t('Teams and competitions'), V.t('Following teams to get their games on Home, with reminders.')],
  ['viewing', V.t('Viewing statistics'), V.t('Your viewing, Your week and Year in review.')],
  ['themes', V.t('A choice of looks'), V.t('All the colour themes. Off: Midnight, Daylight and High contrast only.')],
  ['rightnow', V.t('Right now on Home'), V.t('The panel in Home’s banner: who else is watching, new messages, your next reminder and what’s on.')],
  ['people', V.t('People'), V.t('Actors’ and directors’ pages, and the cast’s photos on a title’s page. Off: names only. Needs a TMDB key.')],
  ['logos', V.t('Title logos'), V.t('A film’s or series’ own lettering in place of its name in plain text, on its page and Home’s banner. Needs a TMDB key.')],
  ['reviews', V.t('Viewers’ reviews'), V.t('What people on TMDB wrote, on a title’s page. Never shown on kids profiles. Needs a TMDB key.')],
];
function areasHtml(s) {
  var off = s.off || {};
  var isOn = function (x) { return x[3] ? s[x[0]] !== false : off[x[0]] !== true; };
  var nOff = AREA_SW.filter(function (x) { return !isOn(x); }).length;
  return '<section class="card-sec adm-areas"><h2>' + V.t('What’s switched on') + '</h2>' +
    '<p class="dim">' + V.t('Switch off the parts this household doesn’t use. They go from every menu and page, for everyone, and the server stops answering for them. Nothing is deleted: switch a part back on and it’s as it was.') + '</p>' +
    '<div class="btn-row"><button class="btn sm" data-areas="simple"' + (nOff === AREA_SW.length ? ' disabled' : '') + '>' + V.t('Simple: just watching') + '</button><button class="btn sm" data-areas="all"' + (nOff ? '' : ' disabled') + '>' + V.t('Everything on') + '</button><span class="dim small">' + (nOff ? V.t('{nOff} of {count} switched off', { nOff: nOff, count: AREA_SW.length }) : V.t('Everything is on')) + '</span></div>' +
    '<div class="areas">' + AREA_SW.map(function (x) {
      return '<label class="switch"><input type="checkbox" data-area-sw="' + x[0] + '"' + (isOn(x) ? ' checked' : '') + '><span class="sw"></span><span><b>' + x[1] + '</b><small class="dim">' + x[2] + '</small></span></label>';
    }).join('') + '</div></section>';
}

V.adminTabs.recs = function (body, A) {
  var s = A.settings;
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('The Movie Database (TMDB)') + '</h2><p class="dim small">' + V.t('Data and images from {TMDB_LOGO}. This product uses the TMDB API but is not endorsed or certified by TMDB.', { TMDB_LOGO: V.TMDB_LOGO }) + '</p><p>' + V.t('With a free TMDB key, recommendations use TMDB’s “people who liked this also liked…” lists for everything each profile watches, blended with what they’ve watched here. TMDB also fills in posters, plots, cast, genres and age ratings for titles your lists don’t describe. (IMDb has no public API, so TMDB is used instead.)') + '</p>' +
    '<ol class="small dim"><li>' + V.t('Create a free account at themoviedb.org.') + '</li><li>' + V.t('Settings → API → request an API key (choose “Developer”, any app name).') + '</li><li>' + V.t('Paste the “API Key” or “API Read Access Token” below.') + '</li></ol>' +
    '<label class="field"><span>' + V.t('TMDB key') + '</span><div class="inline"><input class="input" data-key value="' + V.esc(s.tmdbKey || '') + '" placeholder="' + V.t('Paste the key') + '"><button class="btn" data-save>' + V.t('Save') + '</button><button class="btn" data-test>' + V.t('Test') + '</button></div></label>' +
    '<p class="dim small">' + V.t('Status:') + ' ' + (A.status.tmdb.enabled ? V.t('on') + (A.status.tmdb.error ? ' · <span class="err">' + V.esc(V.tm(A.status.tmdb.error)) + '</span>' : '') : V.t('off')) + '</p>' +
    '<div class="tmdb-fetch"></div></section>' +
    V.mdblistHtml(s, A) +
    (A.status.tmdb.enabled ? V.tmdbOptionsHtml(s) + '<section class="card-sec"><h2>' + V.t('Episode details') + '</h2><p class="dim">' + V.t('Each episode’s own title, plot, picture and first air date from TMDB, for series your lists describe only as “Episode 3” or with no plots and pictures. Shown on each series’ page; the provider’s own titles and plots stay where they’re good.') + '</p><div class="tmdb-eps"></div></section>' +
      '<section class="card-sec tfx-sec"><h2>' + V.t('Corrected matches') + '</h2><p class="dim">' + V.t('Every film and series is checked against what its providers say about it: the cast, how long each copy’s file runs, the year and the providers’ own TMDB numbers. When those clearly say the match is another title of the same name — “Whose Line Is It Anyway?” from 2013 matched to the 1988 one — it’s moved to the entry that fits. A match picked by hand is never changed, and each correction can be undone here.') + '</p><div class="tmdb-fixes"></div></section>' +
      '<section class="card-sec"><h2>' + V.t('Page extras') + '</h2><p class="dim">' + V.t('A title’s logo, cast with photos, facts, release dates and reviews are fetched from TMDB the first time its page is opened, then kept here: later opens are instant, and anything older than a day is updated behind the page. To have no page wait even the first time, fetch them all ahead — one request a title, about 7 a second, and a good deal of disk space (shown as it goes). It can be stopped and carries on later where it left off.') + '</p><div class="tmdb-extras"></div></section>' +
      '<section class="card-sec"><h2>' + V.t('People’s pages') + '</h2><p class="dim">' + V.t('An actor’s or director’s page opens at once with what’s in your lists of theirs: who is in every title here is read from the titles’ details already on disk. The pages of the people most likely to be opened — directors, creators, anyone top-billed in two titles here or in three — are also fetched ahead in the background, a few kilobytes each, so their photo, story and other work are there too. Anyone else’s page fills those in a moment after it opens.') + '</p><div class="tmdb-people"></div></section>' : '') +
    '<section class="card-sec"><h2>' + V.t('How recommendations work') + '</h2><p class="dim">' + V.t('Each profile’s picks are worked out on the server and saved on disk. They use what the profile watched (more weight for finished and recent things), thumbs up/down, My List and chosen interests; TMDB’s related titles; actors and directors you keep watching; titles several of your favourites point to; and what others in the household watch. Titles that keep being shown without being opened make way for new ones, and rows are re-ranked for variety.') + '</p></section>';
  var testTmdb = function () { V.api('/api/admin/tmdb/test', { method: 'POST' }).then(function (j) { V.toast(j.ok ? V.t('TMDB works') : V.tm(j.error), { error: !j.ok }); }).catch(V.fail); };
  body.onclick = function (e) {
    if (V.mdblistClick(e, body)) return;
    if (e.target.closest('[data-save]')) {
      // (And tried at once, as an MDBList key is: a mistyped one was "Saved", and nothing said it doesn't work.)
      V.adminSave({ tmdbKey: V.$('[data-key]', body).value }).then(function (s2) { if (s2 && s2.tmdbKey) testTmdb(); V.router.refresh(); }).catch(function () {});
    }
    if (e.target.closest('[data-test]') && V.testsSaved([V.$('[data-key]', body)])) testTmdb();
  };
  var mdbLib = V.$('[data-mdb-lib]', body);
  if (mdbLib) mdbLib.onchange = function () { V.adminSave({ mdblistLibrary: mdbLib.checked }, V.t('Saved')).catch(function () { mdbLib.checked = !mdbLib.checked; }); };
  if (A.status.tmdb.enabled) { V.tmdbFetchPanel(V.$('.tmdb-fetch', body)); V.tmdbEpisodesPanel(V.$('.tmdb-eps', body)); V.tmdbExtrasPanel(V.$('.tmdb-extras', body)); V.tmdbPeoplePanel(V.$('.tmdb-people', body)); V.tmdbFixesPanel(V.$('.tmdb-fixes', body), s); V.tmdbOptionsWire(body); }
};

/**
 * Admin → Recommendations → Ratings from more places (3.0.0): an MDBList key gives each title's page its IMDb, Rotten
 * Tomatoes, Metacritic and Letterboxd ratings, lets Movies and Series be sorted by IMDb and Rotten Tomatoes, and
 * lets MDBList lists be Home rows.
 */
V.mdblistHtml = function (s, A) {
  var st = (A.status && A.status.mdblist) || {}, f = st.fill || {};
  var sw = '<label class="switch"><input type="checkbox" data-mdb-lib' + (s.mdblistLibrary !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Ratings for the whole library') + '</b><small>' + V.t('So Movies and Series can be sorted by IMDb and Rotten Tomatoes: twice a day, the titles not asked about in three weeks, 200 a request — a few hundred requests the first day for a big library (the free key allows about 1000 a day; this server keeps to 950, and this part to 570 of them, so title pages and lists always have some left).') + '</small></span></label>';
  return '<section class="card-sec mdb-sec"><h2>' + V.t('Ratings from more places (MDBList)') + '</h2>' +
    '<p>' + V.t('With a free <a href="https://mdblist.com" target="_blank" rel="noopener noreferrer">MDBList</a> key, each film’s and series’ page shows what <b>IMDb, Rotten Tomatoes</b> (critics and audience), <b>Metacritic</b> and <b>Letterboxd</b> give it, Movies and Series can be sorted by IMDb and Rotten Tomatoes, and an MDBList list can be a Home row (thousands to choose from: what’s trending this week, award winners, lists that follow Trakt’s and IMDb’s). Titles are found by their TMDB match, so it needs TMDB too.') + '</p>' +
    '<ol class="small dim"><li>' + V.t('Sign in at mdblist.com (with Trakt, Google or others).') + '</li><li>' + V.t('Open Preferences → API access, and press Request API key.') + '</li><li>' + V.t('Paste the key below.') + '</li></ol>' +
    '<label class="field"><span>' + V.t('MDBList key') + '</span><div class="inline"><input class="input" data-mdb-key value="' + V.esc(s.mdblistKey || '') + '" placeholder="' + V.t('Paste the key') + '" autocomplete="off"><button class="btn" data-mdb-save>' + V.t('Save') + '</button><button class="btn" data-mdb-test>' + V.t('Test') + '</button></div></label>' +
    '<p class="dim small">' + V.t('Status:') + ' ' + (st.enabled ? V.t('on · {x} titles with library ratings · {x2} requests today', { x: (st.rated || 0), x2: (st.usedToday || 0) }) + (f.running ? ' ' + V.t('· <b>asking: {x} of {x2}</b>', { x: (f.done || 0), x2: (f.total || 0) }) : '') + (st.error ? ' · <span class="err">' + V.esc(V.tm(st.error)) + '</span>' : f.error ? ' · <span class="err">' + V.esc(V.tm(f.error)) + '</span>' : '') : V.t('off')) + '</p>' +
    (st.enabled ? sw + '<div class="btn-row"><button class="btn sm" data-mdb-fill' + (f.running ? ' disabled' : '') + '>' + V.icon('refresh') + ' ' + V.t('Ask for the library’s ratings now') + '</button></div>' : '') +
    '</section>';
};
V.mdblistClick = function (e, body) {
  if (e.target.closest('[data-mdb-save]')) { V.adminSave({ mdblistKey: V.$('[data-mdb-key]', body).value }).then(function (s) {
    if (!s || !s.mdblistKey) return V.router.refresh(); // (taken away: nothing to try)
    return V.api('/api/admin/mdblist/test', { method: 'POST' }).then(function (j) { V.toast(j.ok ? V.t('MDBList works') + (j.limit ? ' ' + V.t('· {limit} requests a day', { limit: j.limit }) : '') : V.t('MDBList: {error}', { error: j.error }), { error: !j.ok }); V.router.refresh(); }).catch(V.fail);
  }).catch(function () {}); return true; }
  if (e.target.closest('[data-mdb-test]')) { if (V.testsSaved([V.$('[data-mdb-key]', body)])) V.api('/api/admin/mdblist/test', { method: 'POST' }).then(function (j) { V.toast(j.ok ? V.t('MDBList works') + (j.limit ? ' ' + V.t('· {x} of {limit} requests used today', { x: (j.used || 0), limit: j.limit }) : '') : V.t('MDBList: {error}', { error: j.error }), { error: !j.ok }); }).catch(V.fail); return true; }
  if (e.target.closest('[data-mdb-fill]')) { V.api('/api/admin/mdblist/fill', { method: 'POST' }).then(function () { V.toast(V.t('Asking MDBList for the library’s ratings — Movies and Series can be sorted by them once it’s done')); setTimeout(function () { V.router.refresh(); }, 3000); }).catch(V.fail); return true; }
  return false;
};

/** Admin → Recommendations → Options: what TMDB fills in, and how. */
V.TMDB_LANGS = [['', V.t('English (TMDB’s default)')], ['en-GB', V.t('English (UK)')], ['es-ES', V.t('Spanish (Spain)')], ['es-MX', V.t('Spanish (Latin America)')], ['fr-FR', V.t('French')], ['fr-CA', V.t('French (Canada)')], ['de-DE', V.t('German')], ['it-IT', V.t('Italian')], ['pt-BR', V.t('Portuguese (Brazil)')], ['pt-PT', V.t('Portuguese (Portugal)')], ['nl-NL', V.t('Dutch')], ['sv-SE', V.t('Swedish')], ['da-DK', V.t('Danish')], ['nb-NO', V.t('Norwegian')], ['fi-FI', V.t('Finnish')], ['pl-PL', V.t('Polish')], ['tr-TR', V.t('Turkish')], ['ar-SA', V.t('Arabic')], ['hi-IN', V.t('Hindi')], ['ja-JP', V.t('Japanese')], ['ko-KR', V.t('Korean')], ['zh-CN', V.t('Chinese')]];
V.tmdbOptionsHtml = function (s) {
  var sw = function (k, on, title, hint) { return '<label class="switch"><input type="checkbox" data-opt="' + k + '"' + (on ? ' checked' : '') + '><span class="sw"></span><span><b>' + title + '</b><small>' + hint + '</small></span></label>'; };
  return '<section class="card-sec tmdb-opts"><h2>' + V.t('Options') + '</h2>' +
    sw('tmdbAuto', s.tmdbAuto !== false, V.t('Look up new titles by themselves'), V.t('A minute after the lists change, titles nobody has looked up yet get their posters, plots and genres. Off: only when you press a button above.')) +
    sw('tmdbTitles', s.tmdbTitles !== false, V.t('Use TMDB’s titles'), V.t('When the match is sure, every copy of a film or series is called what TMDB calls it (“Spider-Man: Into the Spider-Verse” instead of “Spider Man Into The Spiderverse”). Changing this puts the catalogue together again.')) +
    '<label class="field"><span>' + V.t('Episode details') + '</span><select class="input" data-opt-sel="tmdbEpisodes"><option value="open"' + (s.tmdbEpisodes !== 'off' ? ' selected' : '') + '>' + V.t('Fetched when someone opens a series (and with the buttons below)') + '</option><option value="off"' + (s.tmdbEpisodes === 'off' ? ' selected' : '') + '>' + V.t('Only with the buttons below') + '</option></select></label>' +
    '<label class="field"><span>' + V.t('Language of titles and plots') + '</span><select class="input" data-opt-sel="tmdbLang">' + V.TMDB_LANGS.map(function (o) { return '<option value="' + o[0] + '"' + ((s.tmdbLang || '') === o[0] ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>'; }).join('') + '</select><small class="dim">' + V.t('Where TMDB has them in that language (it falls back to English). Details already fetched change when they’re fetched again (“Update everything”).') + '</small></label>' +
    '</section>';
};
V.tmdbOptionsWire = function (body) {
  var box = V.$('.tmdb-opts', body);
  if (!box) return;
  box.addEventListener('change', function (e) {
    var t = e.target, patch = {};
    if (t.dataset.opt) patch[t.dataset.opt] = t.checked;
    else if (t.dataset.optSel) patch[t.dataset.optSel] = t.value;
    else return;
    V.adminSave(patch, t.dataset.opt === 'tmdbTitles' ? V.t('Saved — the catalogue is being put together again') : V.t('Saved')).catch(function () { if (t.dataset.opt) t.checked = !t.checked; });
  });
};

/** Admin → Recommendations → Corrected matches: TMDB matches the provider's details said were wrong (lib/tmdbfix.js). */
V.tmdbFixesPanel = function (box, s) {
  if (!box) return;
  var info = null, timer = null, more = false;
  var WHY = { cast: V.t('the cast is another one'), length: V.t('the film runs another length'), director: V.t('the director is another one'), list: V.t('the provider’s own TMDB number'), title: V.t('another name from another year') };
  var ty = function (x) { return x && x.title ? V.esc(x.title) + (x.y ? ' <span class="dim">(' + x.y + ')</span>' : '') : '?'; };
  var draw = function () {
    var j = info.job, last = info.last, list = info.list || [];
    var sv = info.survey || {}, sj = sv.job, sl = sv.last;
    var head = '<label class="switch"><input type="checkbox" data-tfx-on' + (info.on ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Correct wrong matches by themselves') + '</b><small>' + V.t('After new details come in, and every few hours. Off: only when you press Check now.') + '</small></span></label>' +
      '<label class="tfx-tol">' + V.t('A copy is the same film when it runs within') + ' <input class="input" type="number" min="1" max="10" step="1" data-tfx-tol value="' + (info.tol || 2) + '"> ' + V.t('minutes of TMDB’s time') + ' <small class="dim">' + V.t('Copies that don’t are played after those that do, and a title none of whose copies do says on its page that its details may be wrong.') + '</small></label>' +
      '<label class="switch"><input type="checkbox" data-tfx-survey' + (sv.on !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Look up how long every film’s copies run') + '</b><small>' + V.t('From each provider’s film info, one request every few seconds, films with several copies and the most popular first; each copy once a week. Off: only the films someone opens or plays.') + '</small></span></label>' +
      '<label class="switch"><input type="checkbox" data-tfx-sonce' + (sv.atOnce !== false ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Ask every provider at once') + '</b><small>' + V.t('Each provider at its own pace, one request every few seconds to each: done in about a day instead of several. Off: one provider after another. (Starts with the next look-up.)') + '</small></span></label>' +
      (sj ? '<div class="tf-job"><div class="tf-h"><b>' + V.t('Looking up copies') + '</b><span class="sp"></span><button class="btn sm" data-tfx-sstop>' + V.t('Stop') + '</button></div><div class="bar big"><i style="width:' + (sj.total ? sj.done / sj.total * 100 : 0).toFixed(1) + '%"></i></div><div class="dim small">' + V.t('{done} of {count} · {asked} copies looked up', { done: sj.done.toLocaleString(V.locale), count: V.plural(sj.total, 'film'), asked: sj.asked.toLocaleString(V.locale) }) + (sj.failed ? ' ' + V.t('· {failed} didn’t answer', { failed: sj.failed }) : '') + '</div></div>'
        : '<p class="dim small">' + (sl && sl.finished ? V.t('Copies last looked up {finished}: {asked} asked about.', { finished: V.fmtAgo(sl.finished), asked: sl.asked.toLocaleString(V.locale) }) + ' ' : '') + '<button class="linkish" data-tfx-srun>' + V.t('Look them up now') + '</button></p>');
    var job = j ? '<div class="tf-job"><div class="tf-h"><b>' + V.t('Checking matches') + '</b><span class="sp"></span><button class="btn sm" data-tfx-stop>' + V.t('Stop') + '</button></div><div class="bar big"><i style="width:' + (j.total ? j.checked / j.total * 100 : 0).toFixed(1) + '%"></i></div><div class="dim small">' + V.t('{checked} of {count} · {asked} looked up on TMDB · {fixed} corrected', { checked: j.checked.toLocaleString(V.locale), count: V.plural(j.total, 'title'), asked: j.asked, fixed: j.fixed }) + (j.current ? '<br>' + V.esc(j.current) : '') + '</div></div>'
      : last && last.finished ? '<p class="dim small">' + (last.error ? V.t('Stopped: {error}', { error: V.esc(V.tm(last.error)) }) : (last.stopped ? V.t('Stopped') : V.t('Last checked')) + ' ' + V.fmtAgo(last.finished)) + ' ' + V.t('— {count}, {asked} looked up on TMDB, {fixed} corrected{x}.', { count: V.plural(last.checked, 'title'), asked: last.asked, fixed: last.fixed, x: (last.putBack ? V.t(', {putBack} put back', { putBack: last.putBack }) : '') }) + '</p>' : '';
    // (The same film's copies moved together — one per provider, all running as long — are one row: "6 copies that run
    // 1 h 37 min are…", not six rows saying the same thing. Its Undo puts them all back.)
    var grouped = [];
    list.forEach(function (f) {
      var g = grouped[grouped.length - 1];
      if (g && f.why === 'copy' && g.why === 'copy' && g.k === f.k && g.len === f.len && !!g.undone === !!f.undone && (g.to && g.to.id) === (f.to && f.to.id) && Math.abs(g.at - f.at) < 60e3) { g.ids.push(f.id); return; }
      grouped.push(Object.assign({}, f, { ids: [f.id] }));
    });
    var shown = more ? grouped : grouped.slice(0, 12);
    var rows = shown.map(function (f) {
      var n = f.ids.length;
      return '<li class="tfx-row' + (f.undone ? ' undone' : '') + '"><div class="tfx-t"><b>' + V.esc(f.n) + '</b>' + (f.y ? ' <span class="dim">(' + f.y + ')</span>' : '') + ' <span class="dim small">· ' + (f.t === 'show' ? V.t('series') : V.t('film')) + ' · ' + V.fmtAgo(f.at) + '</span>' +
        (f.why === 'copy'
          ? '<div class="small">' + (n > 1 ? V.t('{n} copies', { n: n }) : V.t('A copy')) + (f.len ? ' ' + (n > 1 ? V.t('that run') : V.t('that runs')) + ' ' + V.esc(V.fmtLen(f.len)) : '') + (n > 1 ? ' ' + V.t('are') + ' ' : ' ' + V.t('is') + ' ') + ty(f.to) + V.t(', not') + ' ' + ty(f.from) + '</div><div class="dim small">' + V.t('Now a title of its own · Undo puts {x} back', { x: (n > 1 ? V.t('them') : V.t('it')) }) + '</div></div>'
          : '<div class="small">' + ty(f.from) + ' → ' + ty(f.to) + '</div><div class="dim small">' + V.t('Why:') + ' ' + (WHY[f.why] || V.esc(V.tm(f.why))) + '</div></div>') +
        (f.undone ? '<span class="dim small">' + (f.auto ? V.t('Put back by itself') : V.t('Undone')) + '</span>' : '<button class="btn sm" data-tfx-undo="' + V.esc(f.ids.join(',')) + '">' + V.t('Undo') + '</button>') + '</li>';
    }).join('');
    box.innerHTML = head + job + '<div class="btn-row"' + (j ? ' hidden' : '') + '><button class="btn" data-tfx-run>' + V.icon('refresh') + ' ' + V.t('Check now') + '</button></div>' +
      (list.length ? '<ul class="tfx-list">' + rows + '</ul>' + (grouped.length > 12 && !more ? '<button class="btn sm" data-tfx-more>' + V.t('Show all {count}', { count: grouped.length }) + '</button>' : '') : '<p class="dim small">' + V.t('No corrections yet.') + '</p>');
  };
  var load = function () {
    clearTimeout(timer);
    return V.api('/api/admin/tmdb/fixes').then(function (r) {
      info = r; draw();
      if ((r.job || (r.survey && r.survey.job)) && box.isConnected) timer = setTimeout(load, r.job ? 2000 : 5000);
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  box.addEventListener('click', function (e) {
    var u = e.target.closest('[data-tfx-undo]');
    if (u) {
      u.disabled = true;
      // (A row of several copies: each put back, one after another.)
      u.dataset.tfxUndo.split(',').reduce(function (pr, id) { return pr.then(function () { return V.api('/api/admin/tmdb/fixes/' + encodeURIComponent(id) + '/undo', { method: 'POST' }); }); }, Promise.resolve())
        .then(function () { V.toast(V.t('Back to the match it had — kept as picked by hand')); load(); }).catch(function (er) { u.disabled = false; V.fail(er); load(); });
    }
    if (e.target.closest('[data-tfx-run]')) V.api('/api/admin/tmdb/fixes', { method: 'POST' }).then(load).catch(V.fail);
    if (e.target.closest('[data-tfx-stop]')) V.del('/api/admin/tmdb/fixes').then(load).catch(V.fail);
    if (e.target.closest('[data-tfx-more]')) { more = true; draw(); }
    if (e.target.closest('[data-tfx-srun]')) V.api('/api/admin/tmdb/survey', { method: 'POST' }).then(load).catch(V.fail);
    if (e.target.closest('[data-tfx-sstop]')) V.del('/api/admin/tmdb/survey').then(load).catch(V.fail);
  });
  box.addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-tfx-tol')) {
      var n = Math.min(10, Math.max(1, Math.round(+t.value || 2)));
      t.value = n;
      return V.adminSave({ lengthTolerance: n }, V.t('Saved')).then(function () { info.tol = n; }).catch(function () { t.value = info.tol || 2; });
    }
    if (t.hasAttribute('data-tfx-sonce')) return V.adminSave({ copySurveyAtOnce: t.checked }, V.t('Saved')).then(function () { info.survey.atOnce = t.checked; }).catch(function () { t.checked = !t.checked; });
    if (t.hasAttribute('data-tfx-survey')) return V.adminSave({ copySurvey: t.checked }, V.t('Saved')).then(function () { info.survey.on = t.checked; }).catch(function () { t.checked = !t.checked; });
    if (!t.hasAttribute('data-tfx-on')) return;
    V.adminSave({ tmdbAutoFix: t.checked }, V.t('Saved')).then(function () { info.on = t.checked; }).catch(function () { t.checked = !t.checked; });
  });
  load();
  var prevCleanup = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(timer); if (prevCleanup) prevCleanup(); };
};

/** Admin → Recommendations → Page extras: every title's page fetched from TMDB ahead of anyone opening it (lib/routes-p14.js). */
V.tmdbExtrasPanel = function (box) {
  if (!box) return;
  var info = null, timer = null;
  var took = function (n) { var s = n / 7; return s < 90 ? V.t('about a minute') : s < 5400 ? V.t('about {n} minutes', { n: Math.round(s / 60) }) : V.t('about {n} hours', { n: V.num(Math.round(s / 360) / 10) }); };
  var sum = function (x) { return V.t('{fetched} fetched, {had} already here{x} · {bytes} on disk', { fetched: x.fetched.toLocaleString(V.locale), had: x.had.toLocaleString(V.locale), x: (x.failed ? V.t(', {failed} TMDB had nothing for', { failed: x.failed.toLocaleString(V.locale) }) : ''), bytes: V.fmtSize(x.bytes) }); };
  var draw = function () {
    var j = info.job, last = info.last;
    var pct = j && j.total ? j.done / j.total : 0;
    // (How much room all of it will take, from what has come so far.)
    var seen = j ? j.fetched + j.had : 0, whole = j && seen > 200 ? ' ' + V.t('· about {n} for all of them', { n: V.fmtSize(j.bytes / seen * j.total) }) : '';
    box.innerHTML = (j ? '<div class="tf-job"><div class="tf-h"><b>' + V.t('Fetching page extras') + '</b><span class="sp"></span><button class="btn sm" data-tx-stop>' + V.t('Stop') + '</button></div><div class="bar big"><i style="width:' + (pct * 100).toFixed(1) + '%"></i></div><div class="dim small">' + V.t('{done} of {count} ·', { done: j.done.toLocaleString(V.locale), count: V.plural(j.total, 'title') }) + ' ' + sum(j) + whole + (j.current ? '<br>' + V.esc(j.current) : '') + '</div></div>'
      : last && last.finished ? '<p class="dim small">' + (last.error ? V.t('Stopped: {error}', { error: V.esc(V.tm(last.error)) }) : (last.stopped ? V.t('Stopped') : V.t('Finished')) + ' ' + V.fmtAgo(last.finished)) + ' ' + V.t('— {done} of {total}: {sum}.', { done: last.done.toLocaleString(V.locale), total: last.total.toLocaleString(V.locale), sum: sum(last) }) + '</p>' : '') +
      '<div class="btn-row"' + (j ? ' hidden' : '') + '><button class="btn primary" data-tx="missing">' + V.icon('download') + ' ' + V.t('Fetch for all {titles} titles', { titles: Number(info.titles).toLocaleString(V.locale) }) + '</button><button class="btn" data-tx="all">' + V.icon('refresh') + ' ' + V.t('Fetch them all again') + '</button></div>';
  };
  var load = function () {
    clearTimeout(timer);
    return V.api('/api/admin/tmdb/extras').then(function (r) {
      info = r;
      var had = document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-tx') || (document.activeElement.hasAttribute('data-tx-stop') ? 'stop' : '') : '';
      draw();
      if (had) { var back = V.$(had === 'stop' ? '[data-tx-stop]' : '[data-tx="' + had + '"]', box) || V.$('button:not([hidden])', box); if (back && !back.closest('[hidden]')) back.focus(); }
      if (r.job && document.documentElement.contains(box)) timer = setTimeout(load, 2000);
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tx]');
    if (b && !b.disabled) {
      var mode = b.dataset.tx;
      V.confirm(mode === 'all'
        ? V.t('Fetch every title’s page from TMDB again, including the ones already here? {titles} requests, {took}. Everything keeps working meanwhile.', { titles: Number(info.titles).toLocaleString(V.locale), took: took(info.titles) })
        : V.t('Fetch the page extras for every title that doesn’t have them here yet? Up to {titles} requests, {took}, and possibly several gigabytes on disk — it says how much as it goes. Everything keeps working meanwhile, and you can stop it at any time.', { titles: Number(info.titles).toLocaleString(V.locale), took: took(info.titles) }), { ok: V.t('Fetch them') }).then(function (ok) {
        if (ok) V.api('/api/admin/tmdb/extras', { body: { mode: mode } }).then(function (r) { if (r.nothing) V.toast(V.t('No titles have details yet')); load(); }).catch(V.fail);
      });
    }
    if (e.target.closest('[data-tx-stop]')) V.del('/api/admin/tmdb/extras').then(load).catch(V.fail);
  });
  load();
  var prevCleanup = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(timer); if (prevCleanup) prevCleanup(); };
};

/** Admin → Recommendations → People's pages: the index of who is in the titles here, and the pages fetched ahead. */
V.tmdbPeoplePanel = function (box) {
  if (!box) return;
  var timer = null;
  var load = function () {
    clearTimeout(timer);
    V.api('/api/admin/people').then(function (r) {
      if (!box.isConnected || r.none) return;
      var a = r.ahead, la = r.lastAhead;
      box.innerHTML = '<label class="switch"><input type="checkbox" data-pp-on' + (r.on ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Fetch people’s pages ahead') + '</b><small>' + V.t('In the background, at the pace of everything else asked of TMDB.') + '</small></span></label>' +
        '<p class="dim small">' + (r.building ? '<span class="spinner sm"></span> ' + V.t('Reading who is in {titles} titles: {read} so far.', { titles: Number(r.titles).toLocaleString(V.locale), read: Number(r.read).toLocaleString(V.locale) }) : r.people ? V.t('{people} people in the titles here{x}.', { people: Number(r.people).toLocaleString(V.locale), x: (r.built ? V.t(', index built {built}', { built: V.fmtAgo(r.built) }) : '') }) : V.t('The index is built a few minutes after the server starts, then twice a day.')) + '</p>' +
        (a ? '<div class="tf-job"><div class="tf-h"><b>' + V.t('Fetching people’s pages') + '</b><span class="sp"></span><button class="btn sm" data-pp-stop>' + V.t('Stop') + '</button></div><div class="bar big"><i style="width:' + (a.total ? (a.done / a.total * 100).toFixed(1) : 0) + '%"></i></div><div class="dim small">' + V.t('{done} of {total} · {fetched} fetched, {had} already here', { done: Number(a.done).toLocaleString(V.locale), total: Number(a.total).toLocaleString(V.locale), fetched: Number(a.fetched).toLocaleString(V.locale), had: Number(a.had).toLocaleString(V.locale) }) + '</div></div>'
          : la && la.finished ? '<p class="dim small">' + (la.error ? V.t('Stopped: {error}', { error: V.esc(V.tm(la.error)) }) : (la.stopped ? V.t('Stopped') + ' ' : V.t('Finished') + ' ') + V.fmtAgo(la.finished)) + ' ' + V.t('— {fetched} fetched, {had} already here.', { fetched: Number(la.fetched).toLocaleString(V.locale), had: Number(la.had).toLocaleString(V.locale) }) + '</p>' : '') +
        '<div class="btn-row"' + (a || r.building ? ' hidden' : '') + '><button class="btn" data-pp-go>' + V.icon('refresh') + ' ' + V.t('Look for new people now') + '</button></div>';
      if (r.building || a) timer = setTimeout(load, 3000);
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  box.addEventListener('change', function (e) { var t = e.target.closest('[data-pp-on]'); if (t) V.adminSave({ peopleAhead: t.checked }, V.t('Saved')).then(function () { if (!t.checked) V.del('/api/admin/people').then(load).catch(V.fail); else load(); }, function () { t.checked = !t.checked; }); });
  box.addEventListener('click', function (e) {
    if (e.target.closest('[data-pp-go]')) V.api('/api/admin/people', { body: {} }).then(function () { setTimeout(load, 500); }).catch(V.fail);
    if (e.target.closest('[data-pp-stop]')) V.del('/api/admin/people').then(load).catch(V.fail);
  });
  load();
  var prev = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(timer); if (prev) prev(); };
};

/** Admin → Recommendations → Episode details: how many series have them, and fetching them for many at once. */
V.tmdbEpisodesPanel = function (box) {
  var info = null, timer = null, groups = null, picked = new Set(), groupF = '';
  var draw = function () {
    var j = info.job, c = info.counts, last = info.last;
    var pct = j && j.total ? j.done / j.total : 0;
    box.innerHTML = '<div class="stats small-stats">' + [[V.t('Series with details'), c.shows], [V.t('With episode details'), c.withEps], [V.t('Episodes described'), c.episodes]].map(function (x) { return '<div class="stat"><b class="num">' + Number(x[1]).toLocaleString(V.locale) + '</b><span>' + x[0] + '</span></div>'; }).join('') + '</div>' +
      (j ? '<div class="tf-job"><div class="tf-h"><b>' + V.t('Fetching episode details') + '</b><span class="sp"></span><button class="btn sm" data-te-stop>' + V.t('Stop') + '</button></div><div class="bar big"><i style="width:' + (pct * 100).toFixed(1) + '%"></i></div><div class="dim small">' + V.t('{done} of {count} · {x} episodes', { done: j.done.toLocaleString(V.locale), count: V.plural(j.total, 'series', 'series'), x: (j.episodes || 0).toLocaleString(V.locale) }) + (j.current ? '<br>' + V.t('Now: {current}', { current: V.esc(j.current) }) : '') + '</div></div>'
        : last && last.finished && Date.now() - last.finished < 3600e3 ? '<p class="dim small">' + (last.stopped ? V.t('Stopped') : V.t('Finished')) + ' ' + V.fmtAgo(last.finished) + V.t(': {count}, {x} episodes.', { count: V.plural(last.found || 0, 'series', 'series'), x: (last.episodes || 0).toLocaleString(V.locale) }) + '</p>' : '') +
      '<div class="btn-row"' + (j ? ' hidden' : '') + '><button class="btn primary" data-te="mine">' + V.icon('download') + ' ' + V.t('Series the household watches ({household})', { household: Number(c.household).toLocaleString(V.locale) }) + '</button><button class="btn" data-te="all">' + V.t('Every series with details') + '</button><button class="btn" data-te="fresh">' + V.icon('refresh') + ' ' + V.t('Fetch the household’s again') + '</button></div>' +
      '<details class="tf-groups" data-te-groups' + (picked.size ? ' open' : '') + '><summary>' + V.t('By category') + '</summary>' + (groups ? '<div class="inline"><input class="input" type="search" data-te-filter placeholder="' + V.t('Filter categories') + '" value="' + V.esc(groupF) + '"><button class="btn" data-te="groups"' + (j || !picked.size ? ' disabled' : '') + '>' + V.t('Fetch') + ' ' + (picked.size ? V.plural(picked.size, 'category', 'categories') : V.t('selected')) + '</button></div><div class="tf-glist">' + groups.filter(function (g) { return !groupF || V.norm(g.name).indexOf(V.norm(groupF)) >= 0; }).slice(0, 400).map(function (g) { return '<label class="check"><input type="checkbox" value="' + V.esc(g.id) + '"' + (picked.has(g.id) ? ' checked' : '') + '><span>' + V.esc(g.name) + ' <small class="dim">' + V.plural(g.total, 'series', 'series') + '</small></span></label>'; }).join('') + '</div>' : '<div class="spinner sm"></div>') + '</details>';
  };
  var load = function () {
    clearTimeout(timer);
    return V.api('/api/admin/tmdb/episodes').then(function (r) {
      info = r;
      var f = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-te-filter]');
      draw();
      if (f) { var inp = V.$('[data-te-filter]', box); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      if (r.job && box.isConnected) timer = setTimeout(load, 2000);
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  box.addEventListener('toggle', function (e) {
    if (!e.target.matches || !e.target.matches('[data-te-groups]') || !e.target.open || groups) return;
    V.api('/api/admin/tmdb/enrich').then(function (r) { groups = r.groups.filter(function (g) { return g.t === 'show'; }); draw(); V.$('[data-te-groups]', box).open = true; }).catch(V.fail);
  }, true);
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-te]');
    if (b && !b.disabled) {
      var m = b.dataset.te, req = { mode: m === 'fresh' ? 'mine' : m, fresh: m === 'fresh' };
      if (m === 'groups') req.groups = Array.from(picked);
      var go = function () { V.api('/api/admin/tmdb/episodes', { body: req }).then(function (j) { if (j.nothing) V.toast(V.t('They all have episode details already')); picked.clear(); load(); }).catch(V.fail); };
      if (m === 'all') V.confirm(V.t('Fetch episode details for all {shows} series with details? That’s one request per season — it takes a while, and everything keeps working meanwhile.', { shows: Number(info.counts.shows).toLocaleString(V.locale) }), { ok: V.t('Fetch them') }).then(function (ok) { if (ok) go(); });
      else go();
    }
    if (e.target.closest('[data-te-stop]')) V.del('/api/admin/tmdb/episodes').then(load).catch(V.fail);
  });
  box.addEventListener('change', function (e) { if (e.target.closest('.tf-glist')) { if (e.target.checked) picked.add(e.target.value); else picked.delete(e.target.value); var gb = V.$('[data-te=groups]', box); gb.disabled = !picked.size; gb.textContent = V.t('Fetch') + ' ' + (picked.size ? V.plural(picked.size, 'category', 'categories') : V.t('selected')); } });
  box.addEventListener('input', V.debounce(function (e) { if (e.target.matches('[data-te-filter]')) { groupF = e.target.value; draw(); var inp = V.$('[data-te-filter]', box); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }, 200));
  load();
  var prevCleanup = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(timer); if (prevCleanup) prevCleanup(); };
};

/** Admin → Recommendations: fetch TMDB details (what's missing, everything again, or chosen categories) with progress. */
V.tmdbFetchPanel = function (box) {
  var info = null, groupF = '', picked = new Set(), timer = null;
  var draw = function () {
    var j = info.job || null, c = info.counts, last = info.last;
    var pct = j && j.total ? j.done / j.total : 0;
    var eta = j && j.done > 5 ? (Date.now() - j.started) / j.done * (j.total - j.done) / 1000 : 0;
    box.innerHTML = '<div class="stats small-stats">' + [[V.t('Movies & series'), c.titles], [V.t('With details'), c.fetched], [V.t('Not looked up yet'), c.missing], [V.t('Not found on TMDB'), c.noMatch]].map(function (x) { return '<div class="stat"><b class="num">' + Number(x[1]).toLocaleString(V.locale) + '</b><span>' + x[0] + '</span></div>'; }).join('') + '</div>' +
      (j ? '<div class="tf-job"><div class="tf-h"><b>' + ({ visible: V.t('Filling in what the household can see'), missing: V.t('Fetching everything not fetched yet'), all: V.t('Updating everything'), groups: V.t('Fetching: {esc}', { esc: V.esc(j.label || V.t('chosen categories')) }) }[j.mode] || V.t('Fetching')) + '</b><span class="sp"></span><button class="btn sm" data-tf-stop>' + V.t('Stop') + '</button></div>' +
        '<div class="bar big"><i style="width:' + (pct * 100).toFixed(1) + '%"></i></div><div class="dim small">' + V.t('{done} of {total} ({n}%) · {x} found · {x2} not on TMDB', { done: j.done.toLocaleString(V.locale), total: j.total.toLocaleString(V.locale), n: Math.floor(pct * 100), x: (j.found || 0).toLocaleString(V.locale), x2: (j.missed || 0).toLocaleString(V.locale) }) + (eta ? ' ' + V.t('· about {eta} left', { eta: V.fmtLen(eta) }) : '') + (j.current ? '<br>' + V.t('Now: {current}', { current: V.esc(j.current) }) : '') + '</div></div>'
        : last && last.finished && Date.now() - last.finished < 3600e3 ? '<p class="dim small">' + (last.stopped ? V.t('Stopped') : V.t('Finished')) + ' ' + V.fmtAgo(last.finished) + V.t(': {x} found, {x2} not on TMDB.', { x: (last.found || 0).toLocaleString(V.locale), x2: (last.missed || 0).toLocaleString(V.locale) }) + '</p>' : '') +
      '<div class="btn-row tf-acts"' + (j ? ' hidden' : '') + '>' +
      '<button class="btn primary" data-tf="missing">' + V.icon('download') + ' ' + V.t('Fetch everything not fetched yet') + '</button>' +
      '<button class="btn" data-tf="visible">' + V.t('Only what profiles can see') + '</button>' +
      '<button class="btn" data-tf="all">' + V.icon('refresh') + ' ' + V.t('Update everything') + '</button>' +
      '<button class="btn" data-tf="retry">' + V.t('Try again for ones TMDB didn’t find') + '</button></div>' +
      '<details class="tf-groups"' + (picked.size ? ' open' : '') + '><summary>' + V.t('By category') + '</summary><div class="inline"><input class="input" type="search" data-tf-filter placeholder="' + V.t('Filter categories') + '" value="' + V.esc(groupF) + '"><button class="btn" data-tf="groups"' + (j || !picked.size ? ' disabled' : '') + '>' + V.t('Fetch') + ' ' + (picked.size ? V.plural(picked.size, 'category', 'categories') : V.t('selected')) + '</button></div>' +
      '<div class="tf-glist">' + info.groups.filter(function (g) { return !groupF || V.norm(g.name).indexOf(V.norm(groupF)) >= 0; }).slice(0, 400).map(function (g) {
        return '<label class="check"><input type="checkbox" value="' + V.esc(g.id) + '"' + (picked.has(g.id) ? ' checked' : '') + '><span>' + V.esc(g.name) + ' <small class="dim">' + (g.t === 'show' ? V.t('series') : V.t('movies')) + ' · ' + g.fetched + '/' + g.total + '</small><span class="fetch-bar"><i style="width:' + (g.total ? g.fetched / g.total * 100 : 0) + '%"></i></span></span></label>';
      }).join('') + '</div></details>';
  };
  var load = function () {
    clearTimeout(timer);
    return V.api('/api/admin/tmdb/enrich').then(function (r) {
      info = r;
      var f = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-tf-filter]');
      draw();
      if (f) { var inp = V.$('[data-tf-filter]', box); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      if (r.job && box.isConnected) timer = setTimeout(load, 2000);
    }).catch(function (e) { box.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; });
  };
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tf]');
    if (b) {
      var mode = b.dataset.tf, body = { mode: mode === 'retry' ? 'missing' : mode, retry: mode === 'retry' };
      if (mode === 'groups') body.groups = Array.from(picked);
      var go = function () { V.api('/api/admin/tmdb/enrich', { body: body }).then(function (j) { if (j.nothing) V.toast(V.t('Nothing to fetch there')); picked.clear(); load(); }).catch(V.fail); };
      if (mode === 'all') V.confirm(V.t('Fetch details again for all {titles} movies and series? At about 7 a second this takes a while; everything keeps working meanwhile.', { titles: info.counts.titles.toLocaleString(V.locale) }), { ok: V.t('Update everything') }).then(function (ok) { if (ok) go(); });
      else go();
    }
    if (e.target.closest('[data-tf-stop]')) V.del('/api/admin/tmdb/enrich').then(load).catch(V.fail);
  });
  box.addEventListener('change', function (e) { if (e.target.closest('.tf-glist')) { if (e.target.checked) picked.add(e.target.value); else picked.delete(e.target.value); var gb = V.$('[data-tf=groups]', box); gb.disabled = !picked.size; gb.textContent = V.t('Fetch') + ' ' + (picked.size ? V.plural(picked.size, 'category', 'categories') : V.t('selected')); } });
  box.addEventListener('input', V.debounce(function (e) { if (e.target.matches('[data-tf-filter]')) { groupF = e.target.value; draw(); var inp = V.$('[data-tf-filter]', box); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }, 200));
  load();
  var prevCleanup = V.pageCleanup;
  V.pageCleanup = function () { clearTimeout(timer); if (prevCleanup) prevCleanup(); };
};

V.adminTabs.network = function (body, A) {

  // How the relay handles films and episodes (sent to it by the server; relay 8 and later keeps them on its disk).
  var opt = function (list, v) { return list.map(function (o) { return '<option value="' + o[0] + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join(''); };
  var relayCfgHtml = function (c) {
    var disk = c.mode !== 'pass';
    return '<section class="card-sec rc-sec"><h2>' + V.t('Films and episodes on the relay') + '</h2>' +
      '<p class="dim">' + V.t('Live channels are always just passed on. Films and episodes can be too, or kept on the relay’s disk while they’re watched: then seeking is instant, a film is fetched from the provider once (at full speed) and its provider connection is free again once it’s all there — and films of one account share its connections.') + '</p>' +
      '<div class="rc-status dim small" aria-live="polite"></div>' +
      '<label class="field"><span>' + V.t('Films and episodes') + '</span><select class="input" data-rc="mode">' + opt([['disk', V.t('Keep them on the relay’s disk while they’re watched')], ['pass', V.t('Just pass them on — nothing on the relay’s disk')]], disk ? 'disk' : 'pass') + '</select></label>' +
      '<div class="rc-disk"' + (disk ? '' : ' hidden') + '>' +
        '<div class="rc-row"><label class="check"><input type="checkbox" data-rc="films"' + (c.films !== false ? ' checked' : '') + '><span>' + V.t('Films') + '</span></label><label class="check"><input type="checkbox" data-rc="episodes"' + (c.episodes !== false ? ' checked' : '') + '><span>' + V.t('Episodes') + '</span></label><span class="dim small">' + V.t('on the disk (the others are just passed on)') + '</span></div>' +
        '<div class="rc-grid">' +
          '<label class="field"><span>' + V.t('Fetch ahead') + '</span><select class="input" data-rc="ahead">' + opt([[0, V.t('All of it, as fast as the provider sends')], [5, V.t('5 minutes ahead')], [10, V.t('10 minutes ahead')], [20, V.t('20 minutes ahead')], [30, V.t('30 minutes ahead')], [60, V.t('1 hour ahead')]], c.ahead || 0) + '</select><small class="dim">' + V.t('Less ahead: less disk and fewer bytes from the provider, but a dip in the provider’s speed shows sooner.') + '</small></label>' +
          '<label class="field"><span>' + V.t('Keep what’s been watched') + '</span><select class="input" data-rc="back">' + opt([[1, V.t('The last minute')], [10, V.t('The last 10 minutes')], [30, V.t('The last 30 minutes')], [-1, V.t('All of it — going back is instant')]], c.back == null ? 10 : c.back) + '</select></label>' +
          '<label class="field"><span>' + V.t('Keep a film after it’s watched') + '</span><select class="input" data-rc="keepH">' + opt([[0, V.t('Not at all — gone once nobody’s watching')], [1, V.t('1 hour')], [6, V.t('6 hours')], [24, V.t('1 day')], [72, V.t('3 days')], [168, V.t('1 week')], [720, V.t('30 days')]], c.keepH == null ? 6 : c.keepH) + '</select><small class="dim">' + V.t('Watching it again, or carrying on later, then plays from the relay without asking the provider. Whole films kept are still there after the relay restarts. When the disk fills up, the longest-unwatched go first.') + '</small></label>' +
          '<label class="field"><span>' + V.t('When nobody’s watching any more') + '</span><select class="input" data-rc="idle">' + opt([[0.5, V.t('Stop downloading after 30 seconds')], [2, V.t('Stop downloading after 2 minutes')], [10, V.t('Stop downloading after 10 minutes')], [-1, V.t('Finish downloading it')]], c.idle == null ? 2 : c.idle) + '</select><small class="dim">' + V.t('Finishing it uses a provider connection until it’s all there.') + '</small></label>' +
          '<label class="field"><span>' + V.t('The most the disk may hold') + ' <small class="dim">(GB)</small></span><input class="input" type="number" min="0" step="1" inputmode="numeric" data-rc="cacheGB" value="' + (c.cacheGB || '') + '" placeholder="' + V.t('All the free space') + '"></label>' +
          '<label class="field"><span>' + V.t('Always leave free') + ' <small class="dim">(GB)</small></span><input class="input" type="number" min="0" step="1" inputmode="numeric" data-rc="freeGB" value="' + (c.freeGB == null ? 5 : c.freeGB) + '"></label>' +
          '<label class="field"><span>' + V.t('Speed limit per film') + ' <small class="dim">' + V.t('(Mbit/s)') + '</small></span><input class="input" type="number" min="0" step="1" inputmode="numeric" data-rc="speed" value="' + (c.speed || '') + '" placeholder="' + V.t('None') + '"><small class="dim">' + V.t('Some providers block accounts that download too fast. Keep it well above the films’ own rate: 25 or more for HD, 60 or more for 4K.') + '</small></label>' +
        '</div>' +
      '</div>' +
      '<div class="btn-row"><button class="btn primary" data-rc-save>' + V.t('Save') + '</button><button class="btn" data-rc-clear>' + V.t('Clear the relay’s disk') + '</button><span class="dim small" data-rc-res></span></div></section>';
  };
  var gb = function (b) { return (b / 1e9 >= 10 ? Math.round(b / 1e9) : V.num(Math.round(b / 1e8) / 10)) + ' ' + V.t('GB'); };
  var relayStatus = function (j) {
    var el = V.$('.rc-status', body);
    if (!el) return;
    if (!j || !j.ok) { el.innerHTML = j && j.error ? '<span class="err">' + V.esc(V.tm(j.error)) + '</span>' : ''; return; }
    if (Number(j.version) < 8) { el.innerHTML = '<span class="warn">' + V.t('The relay runs version {version}: these settings need version 8 or later.', { version: V.esc(String(j.version)) }) + '</span> <button class="btn sm primary" data-relay-update>' + V.t('Update the relay') + '</button>'; return; }
    var d = j.disk || {};
    el.innerHTML = (j.settingsOk === false ? '<span class="warn">' + V.t('The relay doesn’t have these settings yet — press Save.') + '</span> ' : V.icon('check', 'tiny ok') + ' ' + V.t('The relay has these settings.') + ' ') +
      (d.films != null ? V.t('On its disk: {x} · {gb} free', { x: (d.films ? V.plural(d.films, 'film') + (d.whole && d.whole < d.films ? ' ' + V.t('({whole} whole)', { whole: d.whole }) : '') + ', ' + gb(d.used || 0) : V.t('nothing')), gb: gb(d.free || 0) }) + (d.limit ? ' ' + V.t('· at most') + ' ' + gb(d.limit) : '') : '');
  };
  var relayStatusLoad = function () { if (!V.$('.rc-status', body)) return; V.api('/api/admin/relay/status').then(relayStatus).catch(function () {}); };
  var rcCollect = function () {
    var g = function (k) { return V.$('[data-rc="' + k + '"]', body); };
    var num = function (k) { var v = parseFloat(g(k).value); return isFinite(v) && v > 0 ? v : 0; };
    return { mode: g('mode').value, films: g('films').checked, episodes: g('episodes').checked, ahead: +g('ahead').value, back: +g('back').value, keepH: +g('keepH').value, idle: +g('idle').value, cacheGB: num('cacheGB'), freeGB: g('freeGB').value === '' ? 5 : Math.max(0, parseFloat(g('freeGB').value) || 0), speed: num('speed') };
  };  var st = A.settings;
  var proxies = (st.proxies || []).map(function (x) { return Object.assign({}, x); });
  var draw = function () {
    body.innerHTML = '<section class="card-sec"><h2>' + V.t('Proxies') + '</h2><p class="dim">' + V.t('Send the server’s own traffic to providers through a proxy (HTTP or SOCKS5): list downloads, account checks, TV guides, TMDB, and every stream that goes through the server (relays and conversions). Each list can use the default, another proxy, or none (Admin → Lists → edit).') + '</p>' +
      '<ul class="adm-list proxies">' + (proxies.length ? proxies.map(function (x, i) {
        return '<li data-i="' + i + '"><div class="grid2"><label class="field"><span>' + V.t('Name') + '</span><input class="input" data-k="name" value="' + V.esc(x.name) + '"></label><label class="field"><span>' + V.t('Address') + '</span><input class="input" data-k="url" value="' + V.esc(x.url) + '" placeholder="socks5://user:password@host:1080"></label></div>' +
          '<label class="check"><input type="checkbox" data-k="video"' + (x.video ? ' checked' : '') + '><span>' + V.t('Video too: viewers’ streams from lists using this proxy always go through the server (and so through the proxy) instead of straight from the provider. (With the stream relay, choose below whether the relay uses proxies instead.)') + '</span></label>' +
          '<div class="btn-row"><button class="btn sm" data-test>' + V.t('Test') + '</button><button class="btn sm danger" data-rm>' + V.t('Remove') + '</button><span class="dim small" data-res></span></div></li>';
      }).join('') : '<li class="dim">' + V.t('No proxies.') + '</li>') + '</ul>' +
      '<div class="btn-row"><button class="btn" data-add>' + V.icon('plus') + ' ' + V.t('Add a proxy') + '</button></div>' +
      '<label class="field"><span>' + V.t('Default for everything') + '</span><select class="input" data-def><option value="">' + V.t('No proxy') + '</option>' + proxies.filter(function (x) { return x.id; }).map(function (x) { return '<option value="' + x.id + '"' + (st.proxy === x.id ? ' selected' : '') + '>' + V.esc(x.name) + '</option>'; }).join('') + '</select></label>' +
      '<button class="btn primary" data-save-p>' + V.t('Save proxies') + '</button></section>' +
      (function () {
        var r = st.relay || {};
        var https = location.protocol === 'https:';
        return '<section class="card-sec"><h2>' + V.t('Stream relay') + '</h2><p class="dim">' + V.t('Send viewers’ <b>direct</b> streams through a small relay on an internet machine of yours (a VPS) instead of straight from the provider. The provider then only sees the relay’s address, never your home’s or your viewers’, and this server still carries none of the video. It also lets streams play that a provider normally only allows in apps. <a href="https://github.com/austin-72/superstation-iptv/blob/main/docs/stream-relay.md" target="_blank" rel="noopener">How to set one up</a> (about 10 minutes).') + '</p>' +
          '<label class="field"><span>' + V.t('The relay’s address') + '</span><input class="input" data-relay-url value="' + V.esc(r.url || '') + '" placeholder="https://relay.example.com"><small class="dim">' + (https ? V.t('This page is on https, so the relay needs an https address too.') : V.t('An https address is best; plain http works only while this app is opened on plain http.')) + '</small></label>' +
          '<label class="check"><input type="checkbox" data-relay-all' + (r.all !== false ? ' checked' : '') + '><span>' + V.t('Use it for every list (each list can still choose in its own settings)') + '</span></label>' +
          '<label class="field"><span>' + V.t('How the relay connects to providers') + '</span><select class="input" data-relay-proxy>' +
            [['', V.t('Directly (providers see the relay’s address)')], ['list', V.t('Through each list’s proxy (the same proxy this server uses)')]].concat(proxies.filter(function (x) { return x.id; }).map(function (x) { return [x.id, V.t('Through {name}', { name: x.name })]; })).map(function (o) { return '<option value="' + V.esc(o[0]) + '"' + ((r.proxy || '') === o[0] ? ' selected' : '') + '>' + V.esc(o[1]) + '</option>'; }).join('') +
          '</select><small class="dim">' + V.t('With a proxy, providers see the proxy’s address instead of the relay’s — handy when a provider only accepts one address, or blocks data-centre addresses like the relay’s. All the video then goes through the proxy too, so mind its data allowance. Proxies are set up above; press Test after saving to check them.') + '</small></label>' +
          (r.hasSecret ? '<p class="small">' + V.t('The relay needs this server’s secret:') + ' <button class="btn sm" data-relay-copy>' + V.icon('copy') + ' ' + V.t('Copy the secret') + '</button> <button class="btn sm" data-relay-new>' + V.t('Make a new secret') + '</button></p>' : '<p class="dim small">' + V.t('A secret is made when you save the address.') + '</p>') +
          '<div class="btn-row"><button class="btn primary" data-relay-save>' + V.t('Save') + '</button>' + (r.url ? '<button class="btn" data-relay-test>' + V.t('Test') + '</button><button class="btn" data-relay-off>' + V.t('Stop using it') + '</button>' : '') + '<span class="dim small" data-relay-res></span></div>' +
          (r.url && https && /^http:/i.test(r.url) ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('This relay is plain http, so browsers opening this app on https can’t use it; their streams go through the server instead.') + '</span></p>' : '') +
          '<p class="dim small">' + V.t('Everything this server reads from those lists goes through the relay too: conversions, downloads, recordings, other apps and channel checks. Streams a browser can’t play as they are (MKV films with AC-3 sound, for example) are converted in the browser when it can, else by this server — both reading from the relay. Lists, guides and account checks still go from this server: set the relay up as this server’s proxy too (see the guide) to hide your home’s address from those as well.') + '</p></section>' +
          (r.url ? relayCfgHtml(r.cfg || {}) : '');
      })() +
      '<section class="card-sec"><h2>' + V.t('Direct playback from an https address') + '</h2><p class="dim">' + V.t('Browsers won’t play a plain-http stream on a secure (https) page, so streams from http-only providers have to go through the server when people use your https address. Give this server’s plain-http address here (your home network address, e.g. <code>http://192.168.1.20:{x}</code>, or a public one) and those devices can switch to it and play straight from the provider. They stay signed in.', { x: (location.port || 8080) }) + '</p>' +
      '<p class="dim small">' + V.t('Note: on plain http, what the app sends isn’t encrypted. A home-network address keeps that inside your home (and then the switch only works at home).') + '</p>' +
      '<label class="field"><span>' + V.t('Direct (http) address') + '</span><div class="inline"><input class="input" data-direct value="' + V.esc(st.directAddress || '') + '" placeholder="http://192.168.1.20:' + (location.port || 8080) + '">' + (st.directAddress ? '<a class="btn" target="_blank" rel="noopener" href="' + V.esc(st.directAddress) + '">' + V.t('Test') + '</a>' : '') + '</div></label>' +
      '<label class="field"><span>' + V.t('When a stream needs it') + '</span><select class="input" data-dmode>' + [['ask', V.t('Ask the viewer (they can remember the choice per device)')], ['auto', V.t('Switch automatically')], ['off', V.t('Never switch (play through the server)')]].map(function (o) { return '<option value="' + o[0] + '"' + ((st.directSwitch || 'ask') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<button class="btn primary" data-save-d>' + V.t('Save') + '</button></section>';
  };
  draw();
  relayStatusLoad();
  // Redraw without losing what's typed but not saved yet in the other sections (keep: their fields' attributes).
  var redraw = function (keep) {
    var vals = keep.map(function (a) { var el = V.$('[' + a + ']', body); return el ? el.value : null; });
    draw();
    keep.forEach(function (a, i) { var el = V.$('[' + a + ']', body); if (el && vals[i] !== null) el.value = vals[i]; });
    relayStatusLoad();
  };
  body.onchange = function (e) {
    // (Just passing films on: the disk settings don't apply.)
    if (e.target.getAttribute('data-rc') === 'mode') { var dk = V.$('.rc-disk', body); if (dk) dk.hidden = e.target.value === 'pass'; }
  };
  var collect = function () { V.$$('.proxies [data-i]', body).forEach(function (li) { var x = proxies[+li.dataset.i]; x.name = V.$('[data-k=name]', li).value; x.url = V.$('[data-k=url]', li).value.trim(); x.video = V.$('[data-k=video]', li).checked; }); };
  body.onclick = function (e) {
    var li = e.target.closest('[data-i]');
    if (e.target.closest('[data-add]')) { collect(); proxies.push({ name: V.t('Proxy {x}', { x: (proxies.length + 1) }), url: '', video: false }); redraw(['data-relay-url', 'data-direct']); }
    else if (li && e.target.closest('[data-rm]')) { collect(); proxies.splice(+li.dataset.i, 1); redraw(['data-relay-url', 'data-direct']); }
    else if (li && e.target.closest('[data-test]')) {
      collect();
      var x = proxies[+li.dataset.i], res = V.$('[data-res]', li);
      res.textContent = V.t('Testing…');
      V.api('/api/admin/proxy/test', { body: { url: x.url, id: x.id } }).then(function (r) { res.innerHTML = r.ok ? V.icon('check', 'tiny ok') + ' ' + V.t('Works · {ms} ms', { ms: r.ms }) + (r.ip ? ' ' + V.t('· the internet sees {ip}', { ip: V.esc(r.ip) }) : '') : '<span class="err">' + V.esc(V.tm(r.error) || 'HTTP ' + r.status) + '</span>'; }).catch(function (er) { res.innerHTML = '<span class="err">' + V.esc(V.tm(er.message)) + '</span>'; });
    } else if (e.target.closest('[data-save-p]')) { collect(); V.adminSave({ proxies: proxies, proxy: V.$('[data-def]', body).value }, V.t('Saved — lists using a changed proxy refresh')).then(function (r) { proxies = (r.proxies || []).map(function (x) { return Object.assign({}, x); }); st = r; redraw(['data-relay-url', 'data-direct']); }).catch(function () {}); }
    else if (e.target.closest('[data-relay-save]')) V.adminSave({ relay: { url: V.$('[data-relay-url]', body).value.trim(), all: V.$('[data-relay-all]', body).checked, proxy: V.$('[data-relay-proxy]', body).value } }, V.t('Saved')).then(function (r) { st = r; redraw(['data-direct']); }).catch(function () {});
    else if (e.target.closest('[data-relay-off]')) V.confirm(V.t('Stop using the stream relay? Direct streams go straight to the providers again.'), { ok: V.t('Stop using it') }).then(function (ok) { if (ok) V.adminSave({ relay: { url: '' } }, V.t('The stream relay is off')).then(function (r) { st = r; redraw(['data-direct']); }).catch(function () {}); });
    else if (e.target.closest('[data-relay-new]')) V.confirm(V.t('Make a new secret? The relay stops working until you give it the new one.'), { ok: V.t('Make a new secret'), danger: true }).then(function (ok) { if (ok) V.adminSave({ relay: { newSecret: true } }, V.t('New secret made — copy it to the relay')).then(function (r) { st = r; redraw(['data-relay-url', 'data-direct']); }).catch(function () {}); });
    else if (e.target.closest('[data-relay-copy]')) V.api('/api/admin/relay/secret').then(function (r) { V.copy(r.secret, V.t('Secret copied — paste it into the relay’s RELAY_SECRET')); }).catch(V.fail);
    else if (e.target.closest('[data-relay-test]')) { if (!V.testsSaved([V.$('[data-relay-url]', body)])) return; var rr = V.$('[data-relay-res]', body); rr.textContent = V.t('Testing…'); V.api('/api/admin/relay/test', { method: 'POST' }).then(function (r) { rr.innerHTML = r.ok ? V.icon('check', 'tiny ok') + ' ' + V.t('The relay works ({ms} ms{x}{x2})', { ms: r.ms, x: (r.streams ? V.t(', {count} playing through it', { count: V.plural(r.streams, 'stream') }) : ''), x2: (r.films ? V.t(', {count} on its disk', { count: V.plural(r.films, 'film') }) : '') }) + (r.outdated ? ' <span class="warn">' + V.t('It runs version {version}; this server has {latest}.', { version: V.esc(String(r.version)), latest: V.esc(r.latest) }) + '</span> <button class="btn sm primary" data-relay-update>' + V.t('Update the relay') + '</button>' : '') +
        // Its proxies: what providers will see.
        (!r.proxies && r.ownIp ? '<br>' + V.icon('info', 'tiny') + ' ' + V.t('Providers see the relay’s address: {ownIp}', { ownIp: V.esc(r.ownIp) }) + ' <span class="dim">' + V.t('(through a VPN: the VPN’s)') + '</span>' : '') +
        (r.proxies ? '<span class="relay-px">' + (r.ownIp ? '<br>' + V.icon('info', 'tiny') + ' ' + V.t('The relay’s own address: {ownIp}', { ownIp: V.esc(r.ownIp) }) : '') + r.proxies.map(function (x) { return '<br>' + (x.ok ? V.icon('check', 'tiny ok') + ' ' + V.t('Through {name}: works · {ms} ms · providers see {esc}', { name: V.esc(x.name), ms: x.ms, esc: V.esc(x.ip || '?') }) : '<span class="err">' + V.t('Through {name}: {error}', { name: V.esc(x.name), error: V.esc(V.tm(x.error)) }) + '</span>'); }).join('') + '</span>' : '') +
        (r.proxyNote ? '<br><span class="dim">' + V.esc(V.tm(r.proxyNote)) + '</span>' : '') : '<span class="err">' + V.esc(V.tm(r.error)) + '</span>'; }).catch(V.fail); }
    else if (e.target.closest('[data-relay-update]')) { var ru = V.$('[data-relay-res]', body); ru.textContent = V.t('Updating the relay…'); V.api('/api/admin/relay/update', { method: 'POST' }).then(function (r) { if (!r.ok) { ru.innerHTML = '<span class="err">' + V.esc(V.tm(r.error)) + '</span>'; return; } ru.textContent = V.t('Updated to version {to} — it’s restarting…', { to: r.to }); setTimeout(function () { var t = V.$('[data-relay-test]', body); if (t && body.isConnected) t.click(); }, 6000); }).catch(function (er) { ru.textContent = ''; V.fail(er); }); }
    else if (e.target.closest('[data-rc-save]')) {
      var rres = V.$('[data-rc-res]', body);
      V.adminSave({ relay: { cfg: rcCollect() } }, V.t('Saved')).then(function (r) {
        st = r;
        var pr = r._relayPush;
        if (rres) rres.innerHTML = !pr ? '' : pr.ok ? V.icon('check', 'tiny ok') + ' ' + V.t('The relay has them now') : '<span class="' + (pr.old ? 'warn' : 'err') + '">' + V.esc(V.tm(pr.error) || V.t('The relay didn’t take them')) + '</span>';
        if (pr && pr.disk) relayStatus({ ok: true, version: 8, settingsOk: pr.ok, disk: pr.disk });
      }).catch(function () {});
    } else if (e.target.closest('[data-rc-clear]')) V.confirm(V.t('Clear the relay’s disk? Every film on it that nobody is watching right now is deleted; they’re fetched from the provider again when watched.'), { ok: V.t('Clear it'), danger: true }).then(function (ok) {
      if (!ok) return;
      var cres = V.$('[data-rc-res]', body);
      V.api('/api/admin/relay/clear', { method: 'POST' }).then(function (r) {
        if (!r.ok) { if (cres) cres.innerHTML = '<span class="err">' + V.esc(V.tm(r.error)) + '</span>'; return; }
        V.toast(r.removed ? V.t('Cleared — {count},', { count: V.plural(r.removed, 'film') }) + ' ' + gb(r.bytes || 0) : V.t('There was nothing to clear'));
        relayStatus({ ok: true, version: 8, settingsOk: true, disk: r.disk });
        relayStatusLoad();
      }).catch(V.fail);
    });
    else if (e.target.closest('[data-save-d]')) V.adminSave({ directAddress: V.$('[data-direct]', body).value.trim(), directSwitch: V.$('[data-dmode]', body).value }).then(function (r) { st = r; S.settings.directAddress = r.directAddress; S.settings.directSwitch = r.directSwitch; redraw(['data-relay-url']); }).catch(function () {});
  };
};

V.adminTabs.categories = function (body, A) {
  var st = A.settings;
  var rules = (st.groupRules || []).map(function (r) { return Object.assign({}, r); });
  var groups = [];
  var draw = function () {
    body.innerHTML = '<section class="card-sec"><h2>' + V.t('Tidy category names') + '</h2><label class="switch"><input type="checkbox" data-tidy' + (st.tidyGroups !== false ? ' checked' : '') + '><span class="sw"></span><span>' + V.t('Clean up providers’ category names: “|NA| USA ESPN+” → “ESPN+”, “VOD - NETFLIX” → “Netflix”, “TV ᴿᴬᵂ ⁶⁰ᶠᵖˢ” → “TV”, ALL CAPITALS → Title Case. Categories that end up with the same name are merged.') + '</span></label></section>' +
      '<section class="card-sec"><h2>' + V.t('Your rules') + '</h2><p class="dim">' + V.t('Rename, merge or hide categories. <code>*</code> matches anything (<code>Netflix*</code>, <code>*PPV*</code>). The first rule that matches wins. Rename several to the same name to merge them.') + '</p>' +
      '<table class="rules"' + (rules.length ? '' : ' hidden') + '><thead><tr><th>' + V.t('Category') + '</th><th>' + V.t('Becomes') + '</th><th>' + V.t('Hide') + '</th><th>' + V.t('Only for') + '</th><th><span class="sr-only">' + V.t('Remove') + '</span></th></tr></thead><tbody>' + rules.map(function (r, i) {
        return '<tr data-i="' + i + '"><td><input class="input" data-k="match" value="' + V.esc(r.match) + '" list="grp-names" placeholder="NETFLIX*"></td><td><input class="input" data-k="to" value="' + V.esc(r.to || '') + '" placeholder="' + V.t('Netflix') + '"' + (r.hide ? ' disabled' : '') + '></td><td><label class="rl-hide"><input type="checkbox" data-k="hide"' + (r.hide ? ' checked' : '') + '><span>' + V.t('Hide') + '</span></label></td>' +
          '<td><select class="input" data-k="types"><option value="">' + V.t('Everything') + '</option>' + [['live', V.t('Live TV')], ['movie', V.t('Movies')], ['show', V.t('Series')], ['radio', V.t('Radio')]].map(function (t) { return '<option value="' + t[0] + '"' + ((r.types || [])[0] === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></td><td><button class="icon-btn" data-rm aria-label="' + V.t('Remove rule') + '">' + V.icon('trash') + '</button></td></tr>';
      }).join('') + '</tbody></table><datalist id="grp-names">' + groups.slice(0, 2000).map(function (g) { return '<option value="' + V.esc(g.name) + '">'; }).join('') + '</datalist>' +
      '<div class="btn-row"><button class="btn" data-add>' + V.icon('plus') + ' ' + V.t('Add a rule') + '</button><button class="btn primary" data-save>' + V.t('Save and rebuild') + '</button></div></section>' +
      '<section class="card-sec"><h2>' + V.t('Categories now') + '</h2><input class="input" type="search" data-f placeholder="' + V.t('Filter') + '"><div class="cat-now dim small"></div></section>';
    listNow('');
  };
  var listNow = function (q) {
    var nq = V.norm(q);
    var box = V.$('.cat-now', body);
    if (box) box.innerHTML = groups.filter(function (g) { return !nq || V.norm(g.name).indexOf(nq) >= 0; }).slice(0, 600).map(function (g) { var t = Object.keys(g.types).map(function (k) { return V.typeCount(k, g.types[k]); }).join(', '); return '<button class="chip sm" data-use="' + V.esc(g.name) + '" title="' + V.t('Make a rule for this') + '">' + V.esc(g.name) + ' <small>' + V.esc(t) + '</small></button>'; }).join(' ');
  };
  var collect = function () { V.$$('.rules [data-i]', body).forEach(function (tr) { var r = rules[+tr.dataset.i]; r.match = V.$('[data-k=match]', tr).value.trim(); r.to = V.$('[data-k=to]', tr).value.trim(); r.hide = V.$('[data-k=hide]', tr).checked; var t = V.$('[data-k=types]', tr).value; r.types = t ? [t] : []; }); };
  // (collect first: rules typed while the category names were loading aren't lost.)
  V.api('/api/admin/groups').then(function (g) { groups = g.groups; collect(); draw(); }).catch(V.fail);
  draw();
  body.onclick = function (e) {
    var tr = e.target.closest('[data-i]');
    if (e.target.closest('[data-add]')) { collect(); rules.push({ match: '', to: '', hide: false, types: [] }); draw(); }
    else if (tr && e.target.closest('[data-rm]')) { collect(); rules.splice(+tr.dataset.i, 1); draw(); }
    else if (e.target.closest('[data-use]')) { collect(); rules.push({ match: e.target.closest('[data-use]').dataset.use, to: '', hide: false, types: [] }); draw(); var last = V.$$('.rules [data-k=to]', body).pop(); if (last) last.focus(); }
    else if (e.target.closest('[data-save]')) { collect(); V.adminSave({ groupRules: rules.filter(function (r) { return r.match; }), tidyGroups: V.$('[data-tidy]', body).checked }, V.t('Saved — the catalogue is being rebuilt')).then(function (r) {
      st = r; rules = (r.groupRules || []).map(function (x) { return Object.assign({}, x); });
      draw(); // (now the rows match the saved rules, so later edits are collected onto the right ones)
      setTimeout(function () { V.api('/api/admin/groups').then(function (g) { groups = g.groups; collect(); draw(); }).catch(function () {}); }, 4000);
    }).catch(function () {}); }
  };
  body.onchange = function (e) {
    if (e.target.dataset.k === 'hide') { var to = V.$('[data-k=to]', e.target.closest('tr')); to.disabled = e.target.checked; }
    // (Remembered here too: a redraw — adding a rule — would otherwise tick it again, and "Save and rebuild" turn it back on.)
    if (e.target.hasAttribute('data-tidy')) { var on = e.target.checked; V.adminSave({ tidyGroups: on }, V.t('Saved — the catalogue is being rebuilt')).then(function (r) { st = r; }).catch(function () { st.tidyGroups = !on; var c = V.$('[data-tidy]', body); if (c) c.checked = !on; }); st.tidyGroups = on; }
  };
  body.oninput = V.debounce(function (e) { if (e.target.hasAttribute('data-f')) listNow(e.target.value); }, 150);
};

V.adminTabs.brand = function (body, A) {
  var b = A.settings.brand || {};
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('Brand') + '</h2><p class="dim">' + V.t('The name and logo shown to signed-in profiles. The sign-in page never shows them.') + '</p>' +
    '<label class="field"><span>' + V.t('Name') + '</span><input class="input" data-name value="' + V.esc(b.name) + '" maxlength="60"></label>' +
    '<label class="field"><span>' + V.t('Logo: an emoji, or upload an image (SVG/PNG, square works best)') + '</span><div class="inline"><input class="input" data-logo value="' + V.esc(/^data:/.test(b.logo || '') ? '' : b.logo || '') + '" placeholder="📺" maxlength="8"><input type="file" accept="image/*" data-file><button class="btn" data-clear>' + V.t('No logo') + '</button></div></label>' +
    '<label class="field"><span>' + V.t('Accent colour (optional, overrides the theme’s)') + '</span><div class="inline"><input type="color" data-accent value="' + (b.accent || '#e50914') + '"><label class="check"><input type="checkbox" data-use-accent' + (b.accent ? ' checked' : '') + '><span>' + V.t('Use it') + '</span></label></div></label>' +
    '<div class="brand-preview"></div><button class="btn primary" data-save>' + V.t('Save brand') + '</button></section>';
  var logo = b.logo || '';
  var prev = function () { var name = V.$('[data-name]', body).value; V.$('.brand-preview', body).innerHTML = '<div class="brand-demo">' + (logo ? (/^data:/.test(logo) ? '<img src="' + V.esc(logo) + '" alt="">' : '<span class="brand-emoji">' + V.esc(logo) + '</span>') : '') + '<span class="brand-name">' + V.esc(name) + '</span></div>'; };
  prev();
  body.addEventListener('input', function (e) { if (e.target.dataset.logo !== undefined) logo = e.target.value; prev(); });
  body.addEventListener('change', function (e) {
    if (e.target.dataset.file === undefined) return;
    var f = e.target.files[0];
    if (!f) return;
    if (f.size > 400000) return V.toast(V.t('Please use an image under 400 KB'), { error: true });
    var r = new FileReader();
    r.onload = function () { logo = r.result; prev(); };
    r.readAsDataURL(f);
  });
  body.onclick = function (e) {
    if (e.target.closest('[data-clear]')) { logo = ''; V.$('[data-logo]', body).value = ''; prev(); }
    if (e.target.closest('[data-save]')) V.adminSave({ brand: { name: V.$('[data-name]', body).value, logo: logo, accent: V.$('[data-use-accent]', body).checked ? V.$('[data-accent]', body).value : '' } }).then(function (s) { S.settings.brand = s.brand; V.renderShell(); V.applyBrand(); if (body.isConnected) { V.$('[data-name]', body).value = s.brand.name; prev(); } }).catch(function () {});
  };
};

V.adminTabs.security = function (body, A) {
  var idle = A.devices.filter(function (d) { return d.id !== A.me && Date.now() - d.seen > 30 * 86400e3; }).length;
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('Site password') + '</h2><p class="dim">' + V.t('Everyone needs this before they see anything. Changing it signs out every other device.') + '</p>' +
    '<div class="grid2"><label class="field"><span>' + V.t('New password') + '</span><input class="input" type="password" data-pw autocomplete="new-password"></label><label class="field"><span>' + V.t('Repeat it') + '</span><input class="input" type="password" data-pw2 autocomplete="new-password"></label></div><button class="btn primary" data-a="pw">' + V.t('Change password') + '</button></section>' +
    '<section class="card-sec"><div class="sec-h"><h2>' + V.t('Signed-in devices') + ' <span class="dim num">(' + A.devices.length + ')</span></h2>' + (idle ? '<button class="btn sm" data-a="prune">' + V.icon('logout') + ' ' + V.tn(idle, 'Sign out {count} unused for 30+ days', 'Sign out {count} unused for 30+ days', { count: V.plural(idle, 'device') }) + '</button>' : '') + '</div><ul class="simple devs">' + A.devices.sort(function (a, b) { return (b.id === A.me) - (a.id === A.me) || b.seen - a.seen; }).map(function (d, i, all) { var p = A.profiles.filter(function (x) { return x.id === d.profile; })[0]; var me = d.id === A.me; return '<li><b>' + V.esc(d.name) + '</b>' + (me ? ' <span class="badge">' + V.t('This device') + '</span>' : '') + ' <span class="dim">· ' + V.esc(d.ip || '') + (me ? '' : ' ' + V.t('· last seen {seen}', { seen: V.fmtAgo(d.seen) })) + (p ? ' · ' + V.esc(p.name) : '') + '</span>' + (me ? '' : ' <button class="btn sm" data-end="' + d.id + '">' + V.t('Sign out') + '</button>') + '</li>' + (i === 19 && all.length > 20 ? '</ul><details class="more-devs"><summary>' + V.t('Show {n} more', { n: (all.length - 20) }) + '</summary><ul class="simple devs">' : ''); }).join('') + '</ul>' + (A.devices.length > 20 ? '</details>' : '') + '</section>' +
    // (3.4.0: where a wrong site password was typed lately: somebody guessing was slowed down, and nobody was told.)
    '<section class="card-sec" data-now="' + V.esc((A.tried || []).length ? V.num(A.tried.reduce(function (n, x) { return n + x.n; }, 0)) : V.t('None')) + '"><h2>' + V.t('Wrong site passwords') + '</h2><p class="dim">' + V.t('Typed in the last month, by address. One or two are a slip of somebody’s here; many are somebody guessing, who has to wait longer after each few.') + '</p>' + ((A.tried || []).length ? '<ul class="simple devs">' + A.tried.map(function (x) {
      return '<li><b>' + V.esc(x.ip) + '</b> <span class="dim">· ' + V.tn(x.n, '{n} wrong one', '{n} wrong ones') + (x.device ? ' · ' + V.esc(V.tm(x.device)) : '') + ' · ' + V.t('last {ago}', { ago: V.fmtAgo(x.last) }) + '</span>' + (x.out ? ' <span class="chip sm">' + V.t('Kept out') + '</span>' : ' <button class="btn sm" data-keepout="' + V.esc(x.ip) + '" data-dev="' + V.esc(x.device || '') + '">' + V.t('Keep out') + '</button>') + '</li>';
    }).join('') + '</ul>' : '<p class="dim">' + V.t('None.') + '</p>') + '</section>' +
    '<section class="card-sec"><h2>' + V.t('Addresses this server answers to') + '</h2><p class="dim">' + V.t('IP addresses, localhost and local names (.local/.lan) always work. While the site password is the default, other names (like a domain behind a reverse proxy) must be listed here or in the ALLOWED_HOSTS setting — this blocks “DNS rebinding” attacks.') + '</p><label class="field"><span>' + V.t('Extra host names (one per line)') + '</span><textarea class="input" rows="3" data-hosts>' + V.esc((A.settings.allowedHosts || []).join('\n')) + '</textarea></label><button class="btn" data-a="hosts">' + V.t('Save') + '</button></section>' +
    // The time zone (when TZ isn't set where the server starts), and the setup guide again.
    '<section class="card-sec"><h2>' + V.t('Time zone') + '</h2><p class="dim">' + V.t('The TV guide’s days, recordings and screen-time limits follow it. Now: <b>{esc}</b>.', { esc: V.esc((A.status.tz || {}).now || '?') }) + '</p>' +
    ((A.status.tz || {}).env ? '<p class="dim small">' + V.t('Set by TZ where the server is started (docker-compose.yml): change it there and restart the server.') + '</p>' :
      '<div class="inline"><input class="input" data-tz list="tz-list" value="' + V.esc(A.settings.timeZone || '') + '" placeholder="' + 'Europe/London' + '" aria-label="' + V.t('Time zone') + '" style="max-width:18rem"><button class="btn" data-a="tz">' + V.t('Save') + '</button>' + (V.browserTz && V.browserTz() !== (A.status.tz || {}).now ? '<button class="btn" data-a="tzmine">' + V.t('Use this device’s ({browserTz})', { browserTz: V.esc(V.browserTz()) }) + '</button>' : '') + '</div>' +
      '<datalist id="tz-list">' + (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone').map(function (z) { return '<option value="' + z + '">'; }).join('') : '') + '</datalist>') + '</section>' +
    '<section class="card-sec"><h2>' + V.t('Setting up') + '</h2><p class="dim">' + V.t('The steps for getting going — playlists, the TV guide, languages, TMDB, profiles, other devices — whenever you want to go through them again.') + '</p><a class="btn" href="#/setup">' + V.icon('sparkle') + ' ' + V.t('Open the setup guide') + '</a></section>';
  body.onclick = function (e) {
    var b = e.target.closest('[data-a]'), end = e.target.closest('[data-end]'), ko = e.target.closest('[data-keepout]');
    if (ko) {
      var keep = function (m) { return function () { V.api('/api/admin/bans', { body: { ip: ko.dataset.keepout, device: ko.dataset.dev, minutes: m } }).then(function () { V.toast(V.t('{ip} is kept out. Overview has a button to let it back in.', { ip: ko.dataset.keepout })); V.router.refresh(); }).catch(V.fail); }; };
      return V.menu(ko, [{ label: V.t('For a day'), icon: 'clock', fn: keep(1440) }, { label: V.t('For a month'), icon: 'clock', fn: keep(43200) }, { label: V.t('Until I let them back in'), icon: 'lock', fn: keep(0) }]);
    }
    if (end) { end.disabled = true; return V.del('/api/admin/devices/' + end.dataset.end).then(function () { V.router.refresh(); }).catch(function (x) { end.disabled = false; V.fail(x); }); }
    if (!b) return;
    if (b.dataset.a === 'prune') return V.api('/api/admin/devices/prune', { body: { days: 30 } }).then(function (r) { V.toast(V.tn(r.removed, 'Signed out {count}', 'Signed out {count}', { count: V.plural(r.removed, 'device') })); V.router.refresh(); }).catch(V.fail);
    if (b.dataset.a === 'pw') {
      var a = V.$('[data-pw]', body).value, c = V.$('[data-pw2]', body).value;
      if (a !== c) return V.toast(V.t('The passwords don’t match'), { error: true });
      V.api('/api/admin/password', { body: { next: a } }).then(function () { V.toast(V.t('Password changed. Other devices were signed out.')); V.router.refresh(); }).catch(V.fail);
    }
    if (b.dataset.a === 'hosts') V.adminSave({ allowedHosts: V.$('[data-hosts]', body).value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean) }).then(function (s) { if (s && s.allowedHosts) V.$('[data-hosts]', body).value = s.allowedHosts.join('\n'); }).catch(function () {});
    if (b.dataset.a === 'tz' || b.dataset.a === 'tzmine') V.adminSave({ timeZone: b.dataset.a === 'tzmine' ? V.browserTz() : V.$('[data-tz]', body).value.trim() }, V.t('Time zone saved')).then(function () { V.router.refresh(); }).catch(function () {});
  };
};

V.adminTabs.apps = function (body, A) {
  var base = location.origin + A.status.exportBase;
  body.innerHTML = '<section class="card-sec"><h2>' + V.t('Use the combined list in other apps') + '</h2><p class="dim">' + V.t('VLC, Kodi, TiviMate, Plex and others can use these addresses. They contain a secret key — anyone with them can watch, so keep them private.') + '</p>' +
    '<label class="field"><span>' + V.t('Playlist (M3U)') + '</span><div class="inline"><input class="input" readonly value="' + V.esc(base + '/playlist.m3u') + '"><button class="btn" data-copy="' + V.esc(base + '/playlist.m3u') + '">' + V.t('Copy') + '</button></div></label>' +
    '<label class="field"><span>' + V.t('TV guide (XMLTV)') + '</span><div class="inline"><input class="input" readonly value="' + V.esc(base + '/epg.xml') + '"><button class="btn" data-copy="' + V.esc(base + '/epg.xml') + '">' + V.t('Copy') + '</button></div></label>' +
    '<label class="switch"><input type="checkbox" data-nolocked' + (A.settings.exportNoLocked ? ' checked' : '') + '><span class="sw"></span><span><b>' + V.t('Leave out what’s behind the parental lock') + '</b><small>' + V.t('Other apps can’t ask for the PIN: as it is, locked channels and films (Admin → Channels) are in this playlist and play there without it. Adult (18+) ones are never in it.') + '</small></span></label>' +
    '<button class="btn" data-newkey>' + V.t('Make a new key (old addresses stop working)') + '</button></section>' +
    '<section class="card-sec"><h2>' + V.t('Backups') + '</h2><p class="dim">' + V.t('Settings, lists, profiles, history and messages: all that only this server has. Recordings and films aren’t in it; what the providers sent is fetched again. One is made every night, in the data folder’s <code>backups</code> folder.') + '</p>' +
    '<p class="dim">' + V.t('To move to another computer, download one here, set the app up there, and put it back on this page of that one.') + '</p>' +
    '<label class="field narrow"><span>' + V.t('Nightly backups to keep (0 = none)') + '</span><input class="input" type="number" min="0" max="60" data-bdays value="' + (A.settings.backupDays === undefined ? 7 : A.settings.backupDays) + '"></label>' +
    '<div class="bk-copy" data-bk-copy></div>' +
    '<ul class="simple backups"><li class="dim">' + V.t('Loading…') + '</li></ul>' +
    '<div class="btn-row"><button class="btn primary" data-bnow>' + V.icon('plus') + ' ' + V.t('Make a backup now') + '</button><a class="btn" href="/api/admin/backup">' + V.icon('download') + ' ' + V.t('Download a fresh backup') + '</a><label class="btn">' + V.icon('upload') + ' ' + V.t('Put one back from a file') + '<input type="file" accept=".gz,.json" data-restore hidden></label></div></section>' +
    '<section class="card-sec"><h2>' + V.t('Updates') + '</h2><div class="upd dim">' + V.t('Loading…') + '</div>' +
    '<div data-upd-zip><p class="dim small">' + V.t('Upload the app’s .zip (the GitHub copy) and it replaces the program files only — your settings (defaults.json, docker-compose.yml) and data are never touched.') + '</p><label class="btn">' + V.icon('upload') + ' ' + V.t('Update from a .zip') + '<input type="file" accept=".zip" data-update hidden></label></div></section>';
  var copying = 0;
  var copyNow = null, showCopy = function (r, no) {
    var el = V.$('[data-bk-copy]', body);
    if (!el || !document.body.contains(el)) return;
    copyNow = r.copy;
    el.innerHTML = V.backupCopySay(r.copy, r.days, no);
    // (Under way: looked at again until it's there.)
    clearTimeout(copying);
    if (r.copy && r.copy.busy) copying = setTimeout(function () { if (document.body.contains(el)) V.api('/api/admin/backups').then(function (x) { showCopy(x); }, function () {}); }, 3000);
  };
  var loadBackups = function () {
    V.api('/api/admin/backups').then(function (r) {
      showCopy(r);
      V.$('.backups', body).innerHTML = (r.making ? '<li class="dim">' + V.icon('archive', 'tiny') + ' <b>' + V.esc(V.backupName({ name: r.making }).n) + '</b> ' + V.t('· being made…') + '</li>' : '') + (r.list.length ? r.list.map(function (b) { var x = V.backupName(b); return '<li class="bk"><div><b>' + V.esc(x.n) + '</b><div class="dim small">' + (x.how ? x.how + ' · ' : '') + V.fmtSize(b.size) + '</div></div><span class="bk-b"><a class="btn sm" href="/api/admin/backups/' + encodeURIComponent(b.name) + '">' + V.t('Download') + '</a> <button class="btn sm" data-brestore="' + V.esc(b.name) + '" data-what="' + V.esc(x.n) + '">' + V.t('Put back') + '</button> <button class="icon-btn sm" data-bdel="' + V.esc(b.name) + '" data-what="' + V.esc(x.n) + '" aria-label="' + V.t('Delete') + ' — ' + V.esc(x.n) + '">' + V.icon('trash') + '</button></span></li>'; }).join('') : (r.making ? '' : '<li class="dim">' + V.t('No backups yet — the first nightly one is made after 3 am.') + '</li>'));
      // (Those made by hand are never deleted by themselves: how much they've come to is said, once there are a few.)
      var own = r.list.filter(function (b) { return !/^backup-\d{4}-\d\d-\d\d\.json\.gz$/.test(b.name); });
      if (own.length > 2) V.$('.backups', body).insertAdjacentHTML('beforeend', '<li class="dim small">' + V.t('{n} of them weren’t made at night ({size}): these stay until you delete them.', { n: own.length, size: V.fmtSize(own.reduce(function (n, b) { return n + b.size; }, 0)) }) + '</li>');
      if (r.failed && !r.making) V.$('.backups', body).insertAdjacentHTML('afterbegin', '<li class="err">' + V.t('The last backup couldn’t be made ({ago}): {error}', { ago: V.fmtAgo(r.failed.at), error: V.esc(V.tm(r.failed.error)) }) + '</li>');
    }).catch(function (e) { var ul = V.$('.backups', body); if (ul) ul.innerHTML = '<li class="err">' + V.esc(V.tm(e.message)) + '</li>'; }); // (not "Loading…" forever)
  };
  var loadUpdate = function () {
    V.api('/api/admin/update').then(function (u) {
      V.$('.upd', body).innerHTML = '<p>' + V.t('Running version <b>{version}</b>{x} · started {started}.', { version: V.esc(u.version), x: (u.onDisk && u.onDisk !== u.version ? ' ' + V.t('· version <b>{onDisk}</b> is on disk', { onDisk: V.esc(u.onDisk) }) : ''), started: V.fmtAgo(u.started) }) + '</p>' +
        (u.pending ? '<p class="note">' + V.icon('refresh') + ' ' + V.t('New code found — restarting as soon as nobody is watching through the server.') + '</p>' : u.needsRestart ? '<p class="note warn">' + V.icon('refresh') + ' ' + V.t('New server code is on disk. It takes effect when you restart the server{x}.', { x: (u.docker ? ' ' + V.t('(<code>docker compose restart</code>)') : '') }) + (u.canRestart ? ' <button class="btn sm" data-restart>' + V.t('Restart now') + '</button>' : '') + '</p>' : '') +
        '<p class="small">' + (u.autoRestart ? V.t('New program files dropped into the app folder are picked up automatically: the web app reloads on its own, and the server restarts itself when nobody is watching through it.') : V.t('New web-app files are picked up automatically. New server files wait until you restart the server — it never restarts on its own.')) + '</p>' +
        // (The server can't write its own program folder — the Docker image's belongs to root — so a zip would only fail.)
        (u.writable === false ? '<p class="note">' + V.icon('info') + ' ' + (u.docker ? V.t('In Docker, update by pulling the new image (<code>docker compose pull</code>, then <code>docker compose up -d</code>). Started with <code>docker run</code>? <a href="https://github.com/austin-72/superstation-iptv#with-docker-recommended" target="_blank" rel="noopener noreferrer">How to update that</a>.') : V.t('This server can’t write to its own program folder, so it can’t be updated from a .zip here.')) + '</p>' : '');
      var zip = V.$('[data-upd-zip]', body);
      if (zip) zip.hidden = u.writable === false;
    }).catch(function () {});
  };
  loadBackups(); loadUpdate();
  body.onclick = function (e) {
    var c = e.target.closest('[data-copy]'); if (c) V.copy(c.dataset.copy);
    var bn = e.target.closest('[data-bnow]');
    if (bn) {
      bn.disabled = true;
      V.api('/api/admin/backups', { method: 'POST' }).then(function (r) {
        if (!r || !r.making) { V.toast(V.t('Backup made')); loadBackups(); return; }
        // (Still being made: it takes a few minutes. The list shows it when it's there.)
        V.toast(V.t('The backup is being made — it takes a few minutes, and shows below when it’s done.'), { ms: 6000 });
        var tries = 0;
        var look = function () {
          if (!document.body.contains(body) || ++tries > 60) return;
          V.api('/api/admin/backups').then(function (x) { loadBackups(); if (x.making) setTimeout(look, 15000); else if (!x.failed) V.toast(V.t('Backup made')); }).catch(function () { setTimeout(look, 15000); });
        };
        setTimeout(look, 15000);
      }).catch(V.fail).then(function () { bn.disabled = false; });
    }
    if (e.target.closest('[data-bcopy]')) {
      V.folderPicker().then(function (p) {
        if (!p) return;
        return V.put('/api/admin/backups/copy', { dir: p }).then(function (r) { V.toast(V.t('Each night’s backup is copied there too')); showCopy({ copy: r.copy, days: S.admin.settings.backupDays }); });
      }).catch(function (x) { showCopy({ copy: copyNow, days: S.admin.settings.backupDays }, V.tm(x.message)); });
    }
    if (e.target.closest('[data-bcopy-off]')) V.put('/api/admin/backups/copy', { dir: '' }).then(function () { V.toast(V.t('No more copies are made. Those already there stay.')); loadBackups(); }).catch(V.fail);
    var ba = e.target.closest('[data-bcopy-now]');
    if (ba) {
      ba.disabled = true;
      V.api('/api/admin/backups/copy', { method: 'POST' }).then(function (r) { if (r.copy && !r.copy.busy && !r.copy.failed) V.toast(V.t('Copied')); loadBackups(); }).catch(function (x) { ba.disabled = false; V.fail(x); });
    }
    var rs = e.target.closest('[data-restart]');
    if (rs) V.confirm(V.t('Restart the server now? Anything playing or being recorded through it stops for a minute or two.'), { ok: V.t('Restart now') }).then(function (ok) { return ok ? adminPin(V.t('restart the server')) : null; }).then(function (pin) { if (pin) return V.api('/api/admin/update/restart', { method: 'POST', headers: { 'X-Admin-Pin': pin } }).then(function () { rs.disabled = true; setTimeout(loadUpdate, 4000); }); }).catch(V.fail);
    var br = e.target.closest('[data-brestore]');
    if (br) V.restoreDialog(br.dataset.what, function (H) { return V.api('/api/admin/backups/' + encodeURIComponent(br.dataset.brestore) + '/restore', { method: 'POST', headers: H }); });
    var bd = e.target.closest('[data-bdel]');
    if (bd) V.confirm(V.t('Delete the backup of {bdel}?', { bdel: bd.dataset.what }), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) V.del('/api/admin/backups/' + encodeURIComponent(bd.dataset.bdel)).then(loadBackups).catch(V.fail); });
    if (e.target.closest('[data-newkey]')) V.confirm(V.t('Make a new key? Apps using the old addresses stop working.'), { ok: V.t('New key'), danger: true }).then(function (ok) { if (ok) V.adminSave({ newExportKey: true }).then(function () { V.router.refresh(); }).catch(function () {}); });
  };
  body.onchange = function (e) {
    // (An emptied field would save 0 = no nightly backups at all.)
    if (e.target.hasAttribute('data-bdays')) { var bdays = V.adminNum(e.target, S.admin.settings.backupDays === undefined ? 7 : S.admin.settings.backupDays); if (bdays !== null) V.adminSave({ backupDays: bdays }).then(function (s) { if (s && s.backupDays !== undefined) e.target.value = s.backupDays; }).catch(function () { e.target.value = S.admin.settings.backupDays === undefined ? 7 : S.admin.settings.backupDays; }); return; } // (the number as kept: 60 at most)
    if (e.target.hasAttribute('data-nolocked')) { var nl = e.target; V.adminSave({ exportNoLocked: nl.checked }).catch(function () { nl.checked = !nl.checked; }); return; }
    if (e.target.dataset.update !== undefined) {
      var z = e.target.files[0];
      if (!z) return;
      e.target.value = '';
      adminPin(V.t('install this update')).then(function (pin) {
      if (!pin) return;
      V.toast(V.t('Uploading the update…'));
      V.api('/api/admin/update', { headers: { 'X-Admin-Pin': pin }, body: z }).then(function (j) { V.toast(V.t('Updated') + ' ' + V.plural(j.files, 'file') + (j.version ? ' ' + V.t('to version {version}', { version: j.version }) : '') + (j.restart ? ' ' + V.t('— the server restarts when nobody is watching.') : ' ' + V.t('— restart the server to finish.')), { ms: 10000 }); loadUpdate(); }).catch(V.fail);
      });
      return;
    }
    if (e.target.dataset.restore === undefined) return;
    var f = e.target.files[0];
    if (!f) return;
    e.target.value = ''; // (else picking the same file again, after saying no, does nothing)
    V.restoreDialog(f.name, function (H) { return V.api('/api/admin/restore', { headers: H, body: f }); });
  };
};
