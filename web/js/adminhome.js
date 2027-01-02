/* Admin → Overview (3.2.0): in one look what's fine and what needs somebody. First what needs somebody, the most pressing
   first, each with the buttons that put it right there and then; who's watching; then one tile for each thing that can go
   wrong — the lists, the guide, the channels, the reports, the backups, the disk — green when it's fine, with its number;
   the providers (integrations.js draws those and who's watching, live); and what's in the catalogue and the server's
   details, folded away. V.adminNeeds(A) works out what needs somebody, for tests as well. */
'use strict';
(function () {
  var DAY = 86400e3;
  var esc = V.esc;
  var day = function (t) { return new Date(t).toLocaleDateString(V.locale, Math.abs(t - Date.now()) > 300 * DAY ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }); };
  /** A message as a sentence, for another to follow. */
  var dot = function (s) { s = String(s || '').trim(); return s && !/[.!?…”]$/.test(s) ? s + '.' : s; };
  var bold = function (s) { return '<b>' + esc(s) + '</b>'; };

  /** How a list is doing, in a word or two: { cls: 'ok' | 'warn' | 'bad' | 'off', label, days } (the lists' own page has the same). */
  V.adminListState = function (l) {
    var a = l.account || {}, s = l.status || {}, now = Date.now();
    var days = a.expires ? Math.floor((a.expires - now) / DAY) : null, st = String(a.status || '');
    if (l.enabled === false) return { cls: 'off', label: V.t('Off'), days: days };
    if ((days !== null && days < 0) || /expired/i.test(st)) return { cls: 'bad', label: V.t('Ran out'), days: days, over: true };
    if (st && !/^active$/i.test(st)) return { cls: 'bad', label: V.tm(st), days: days, odd: true };
    // (One refresh that didn't work is tried again within the hour, by itself: that needs nobody. Three in a row do.)
    if (s.ok === false && s.error && (!s.at || (s.fails || 0) >= 3 || now - s.at > 2 * DAY)) return { cls: 'bad', label: V.t('Can’t be fetched'), days: days, stuck: true };
    if (days !== null && days <= 14) return { cls: 'warn', label: days === 0 ? V.t('Runs out today') : V.tn(days, 'Runs out in {n} day', 'Runs out in {n} days'), days: days, soon: true };
    if (s.ok === false && s.error) return { cls: 'warn', label: V.t('Trying again'), days: days };
    return { cls: 'ok', label: s.at || s.ok ? V.t('Works') : V.t('Not fetched yet'), days: days };
  };

  /**
   * What needs somebody, the most pressing first: [{ sev: 0 (now) | 1 (soon) | 2 (when there's time), icon, t (html), d
   * (html), acts: [[what it does, its name, an address or nothing]], id }].
   */
  V.adminNeeds = function (A) {
    var st = A.status || {}, now = Date.now(), out = [];
    var add = function (sev, icon, t, d, acts, id) { out.push({ sev: sev, icon: icon, t: t, d: d || '', acts: acts || [], id: id || '' }); };
    if ((st.unsaved || []).length) add(0, 'folder', V.t('Changes can’t be saved'), V.t('The latest changes can’t be written to the data folder ({why}): {files}. The server keeps trying, but what isn’t written is lost if it stops. Check that the disk has room.', { why: esc(V.saveWhy(st.unsaved[0].why)), files: st.unsaved.map(function (x) { return bold(x.file); }).join(', ') }));
    if (st.disk && st.disk.free >= 0 && st.disk.free < 2e9) add(0, 'server', V.t('The server’s disk is nearly full: {size} left', { size: V.fmtSize(st.disk.free) }), V.t('Recordings stop below 500 MB, and changes can’t be saved once it’s full.'), [['go', V.t('Recordings'), '#/admin/dvr'], ['go', V.t('Backups'), '#/admin/apps']]);
    (A.lists || []).forEach(function (l) {
      var x = V.adminListState(l), a = l.account || {}, s = l.status || {};
      if (x.over) add(0, 'list', a.expires ? V.t('{name} ran out on {day}', { name: bold(l.name), day: day(a.expires) }) : V.t('{name} has run out', { name: bold(l.name) }), V.t('What’s only in this list doesn’t play. Renewed it? Check it again, or put in the new sign-in details.'), [['acct', V.t('Check again')], ['edit', V.t('Sign-in details')], ['off', V.t('Switch it off')]], l.id);
      else if (x.odd) add(0, 'list', V.t('{name}: the provider says the account is “{status}”', { name: bold(l.name), status: esc(V.tm(a.status)) }), '', [['acct', V.t('Check again')], ['edit', V.t('Sign-in details')], ['off', V.t('Switch it off')]], l.id);
      else if (x.stuck) add(s.count ? 1 : 0, 'list', V.t('{name} can’t be fetched', { name: bold(l.name) }), esc(dot(V.listTrouble(s))) + ' ' + (s.count && s.at ? V.t('It’s tried again by itself; until then what it held {ago} is used.', { ago: esc(V.fmtAgo(s.at)) }) : V.t('It’s tried again by itself.')), [['fetch', V.t('Try now')], ['edit', V.t('Sign-in details')], ['off', V.t('Switch it off')]], l.id);
      if (x.soon) add(1, 'clock', x.days === 0 ? V.t('{name} runs out today', { name: bold(l.name) }) : V.tn(x.days, '{name} runs out in {n} day', '{name} runs out in {n} days', { name: bold(l.name) }), V.t('On {day}. Renew it with the provider, then check it again.', { day: day(a.expires) }), [['acct', V.t('Check again')]], l.id);
    });
    // (3.4.0: the day it ran out, every device said "Your connection is not private", with nothing said before.)
    if (st.cert && st.cert < now + 14 * 86400e3) add(st.cert < now + 3 * 86400e3 ? 0 : 1, 'lock', st.cert < now ? V.t('The https certificate has run out') : V.t('The https certificate runs out on {day}', { day: day(st.cert) }), V.t('Browsers refuse this address without a valid one. Put a new one in its place (HTTPS_CERT, HTTPS_KEY): it’s taken into use by itself.'));
    if (st.defaultPassword) add(0, 'shield', V.t('The site password is still the default'), V.t('Anyone who finds this address can come in.'), [['go', V.t('Change it'), '#/admin/security']]);
    // (A slip is one or two: a day with this many is somebody trying.)
    var guess = (A.tried || []).filter(function (x) { return !x.out && x.n >= 15 && now - x.last < 2 * DAY; }).reduce(function (n, x) { return n + x.n; }, 0);
    if (guess) add(1, 'shield', V.t('Somebody may be guessing the site password'), V.tn(guess, '{n} wrong one was typed.', '{n} wrong ones were typed.') + ' ' + V.t('The longer it goes on, the longer they have to wait. A long password is what keeps them out.'), [['go', V.t('From where'), '#/admin/security']]);
    if (st.backupFailed) add(1, 'archive', V.t('The last backup couldn’t be made'), V.fmtAgo(st.backupFailed.at) + ': ' + esc(V.tm(st.backupFailed.error)), [['backup', V.t('Back up now')]]);
    // (The other folder's computer may be off at night: only what's gone on for more than a day.)
    var bc = st.backupCopy;
    if (bc && bc.failed && now - bc.failed.since > 1.1 * DAY) add(1, 'archive', V.t('The backups aren’t copied to the other folder any more'), esc(bc.dir) + ': ' + esc(V.tm(bc.failed.error)), [['bcopy', V.t('Try now')], ['go', V.t('Backups'), '#/admin/apps']]);
    (st.damaged || []).forEach(function (d) {
      add(1, 'info', V.t('A file of the data folder was damaged'), d.from === 'busy' ? V.t('<b>{file}</b> in the data folder couldn’t be read ({ago}). It’s left as it is: what it holds is missing now, and changes to it aren’t kept, until the server is restarted.', { file: esc(d.file), ago: V.fmtAgo(d.at) }) : d.from === 'backup' ? V.t('<b>{file}</b> was damaged when the server read it ({ago}), and so was the copy of it. What the backup of {day} has is used: what changed in it since then is missing.', { file: esc(d.file), ago: V.fmtAgo(d.at), day: esc(day(d.of)) }) : d.from ? V.t('<b>{file}</b> in the data folder was damaged when the server read it ({ago}). The save before it is used instead: only the last changes in it are lost.', { file: esc(d.file), ago: V.fmtAgo(d.at) }) : V.t('<b>{file}</b> was damaged when the server read it ({ago}), and so was the copy of it: it started empty. A backup may still have it.', { file: esc(d.file), ago: V.fmtAgo(d.at) }), d.from ? [] : [['go', V.t('Backups'), '#/admin/apps']]);
    });
    var gd = (A.guides || []).filter(function (g) { var s = g.status || {}; return g.enabled !== false && s.ok === false && s.error && (s.fails || 0) >= 3; });
    gd.forEach(function (g) { add(1, 'clock', V.t('The TV guide {name} can’t be fetched', { name: bold(g.name) }), esc(dot(V.tm(g.status.error))) + ' ' + (g.status.at ? V.t('It’s tried again by itself; until then what it held {ago} is used.', { ago: esc(V.fmtAgo(g.status.at)) }) : V.t('It’s tried again by itself.')), [['gfetch', V.t('Try now')], ['go', V.t('TV guides'), '#/admin/guides']], g.id); });
    if (!gd.length && st.epg && st.epg.programmes && st.epg.until && st.epg.until < now + 3 * 3600e3) add(1, 'clock', st.epg.until < now ? V.t('The TV guide has run out for most channels') : V.t('The TV guide ends at {time} for most channels', { time: V.fmtClock(st.epg.until) }), V.t('Its source may have stopped updating.'), [['go', V.t('TV guides'), '#/admin/guides']]);
    if (st.ffmpeg === false) add(1, 'info', V.t('ffmpeg isn’t installed'), V.t('Films a device can’t play as they are (MKV, AVI, HEVC…) can’t be converted for it. The Docker image includes it.'));
    var c = st.channels;
    if (c && c.down) add(1, 'tv', V.tn(c.down, '{n} channel doesn’t play from anywhere', '{n} channels don’t play from anywhere'), V.t('Every copy failed the last few times someone tried.'), [['go', V.t('See them'), '#/admin/health']]);
    if (st.errors && st.errors.fresh) add(1, 'bell', V.tn(st.errors.fresh, '{n} new problem was reported', '{n} new problems were reported'), V.t('The latest {ago}.', { ago: V.fmtAgo(st.errors.last) }), [['go', V.t('See what happened'), '#/admin/errors']]);
    if (st.proxy) add(2, 'shield', V.t('This server hasn’t been told of the proxy in front of it'), V.t('Every device that comes through it looks like the same one: wrong passwords and removals count for all of them. Start the server with TRUST_PROXY=1.'));
    if (st.needsRestart) add(2, 'refresh', V.t('An update is waiting for a restart'), '', [['go', V.t('Updates'), '#/admin/apps']]);
    if (!(A.settings || {}).setupDone && V.setupProgress) add(2, 'sparkle', V.t('Finish setting up'), V.t('{setupProgress} steps done.', { setupProgress: V.setupProgress(A) }), [['go', V.t('Carry on'), '#/setup'], ['setup', V.t('Put it away')]]);
    else if (!(A.lists || []).length) add(0, 'plus', V.t('No lists yet'), V.t('Add your first one: everyone sees it right away.'), [['go', V.t('Add a list'), '#/admin/lists?add=1']]);
    return out.sort(function (x, y) { return x.sev - y.sev; }); // (the same as pressing: as they come above)
  };

  /**
   * Who's watching, then one tile for each thing that can go wrong: [icon, name, what's to say of it, a smaller line,
   * 'ok' | 'warn' | 'bad' | '', address, the setting there to go to]. w: what /api/admin/watching said, if it has.
   */
  var checks = function (A, w) {
    var st = A.status, now = Date.now(), out = [];
    var seen = {}, who = ((w && w.rows) || []).map(function (r) { return r.profile || V.t('Someone'); }).filter(function (n) { return seen[n] ? false : (seen[n] = true); });
    out.push(['play', V.t('Watching now'), who.length ? who.slice(0, 2).join(', ') + (who.length > 2 ? ' +' + (who.length - 2) : '') : V.t('Nobody'), who.length === 1 && !w.rows[0].hidden ? w.rows[0].n : who.length ? V.tn(w.rows.length, '{n} stream', '{n} streams') : '', '', '', 'watching']);
    var on = A.lists.filter(function (l) { return l.enabled !== false; });
    var bad = on.filter(function (l) { return /bad/.test(V.adminListState(l).cls); }).length, soon = on.filter(function (l) { return V.adminListState(l).soon; }).length;
    var last = on.reduce(function (m, l) { return Math.max(m, (l.status || {}).at || 0); }, 0);
    out.push(['list', V.t('Lists'), !on.length ? V.t('None yet') : bad ? V.t('{x} of {n} work', { x: on.length - bad, n: on.length }) : on.length === 1 ? V.t('Works') : V.t('All {n} work', { n: on.length }), soon && !bad ? V.tn(soon, '{n} runs out soon', '{n} run out soon') : last ? V.t('fetched {at}', { at: V.fmtAgo(last) }) : '', bad ? 'bad' : soon ? 'warn' : on.length ? 'ok' : '', '#/admin/lists']);
    var u = st.epg && st.epg.until;
    out.push(['clock', V.t('TV guide'), !st.epg || !st.epg.programmes ? V.t('Empty') : u < now ? V.t('Ran out') : V.t('Until {when}', { when: (u < new Date().setHours(24, 0, 0, 0) ? '' : new Date(u).toLocaleDateString(V.locale, { weekday: 'short' }) + ' ') + V.fmtClock(u) }), st.epg && st.epg.programmes ? V.tn(st.epg.programmes, '{n} programme', '{n} programmes') : '', !st.epg || !st.epg.programmes || u < now + 3 * 3600e3 ? 'warn' : 'ok', '#/admin/guides']);
    var c = st.channels;
    if (c) out.push(['tv', V.t('Channels'), c.failing ? V.tn(c.failing, '{n} failing', '{n} failing') : V.t('None failing'), c.failing ? (c.backup ? V.tn(c.backup, '{n} has a backup that works', '{n} have a backup that works') : '') : V.tn(st.catalog.counts.live || 0, '{n} channel', '{n} channels'), c.down ? 'bad' : c.failing ? 'warn' : 'ok', '#/admin/health']);
    var e = st.errors || {};
    out.push(['bell', V.t('Error reports'), e.on === false ? V.t('Off') : e.fresh ? V.t('{n} new', { n: e.fresh }) : V.t('Nothing new'), e.open ? V.tc('reports', '{n} open', { n: e.open }) : '', e.on === false ? '' : e.fresh ? 'warn' : 'ok', '#/admin/errors']);
    var b = st.backup;
    if (b) out.push(['archive', V.t('Backups'), !b.days ? V.t('Off') : b.at ? V.fmtAgo(b.at) : V.t('None yet'), b.days ? V.t('every night, {n} kept', { n: b.days }) + (st.backupCopy ? ' ' + V.t('· copied') : '') : '', st.backupFailed ? 'bad' : !b.days ? '' : b.at && now - b.at > 2.5 * DAY ? 'warn' : b.at ? 'ok' : '', '#/admin/apps', 'Backups']);
    var free = st.disk && st.disk.free >= 0 ? st.disk.free : -1;
    out.push(['server', V.t('Server'), V.t('Up for {len}', { len: V.fmtLen(st.uptime) }), free >= 0 ? V.t('{size} free on its disk', { size: V.fmtSize(free) }) : V.t('Version') + ' ' + st.version, free >= 0 && free < 2e9 ? 'bad' : st.needsRestart || (free >= 0 && free < 10e9) ? 'warn' : 'ok', '#/admin/apps', 'Updates']);
    out.push(['devices', V.t('Devices'), V.num(A.devices.length), st.defaultPassword ? V.t('default password') : V.tn(A.profiles.length, '{n} profile', '{n} profiles'), st.defaultPassword ? 'bad' : 'ok', '#/admin/security', st.defaultPassword ? 'Site password' : 'Signed-in devices']);
    return out;
  };

  var MANY = 3, all = false; // (more than four: the first three, and the rest at a press)
  var needHtml = function (x, i, l) {
    return '<li class="nd nd-' + x.sev + '"' + (i >= MANY && l.length > MANY + 1 && !all ? ' hidden' : '') + ' data-id="' + esc(x.id) + '"><span class="nd-i">' + V.icon(x.icon) + '</span><div class="nd-b"><div class="nd-t">' + x.t + '</div>' + (x.d ? '<div class="nd-d">' + x.d + '</div>' : '') + '</div>' +
      (x.acts.length ? '<div class="nd-a">' + x.acts.map(function (a, n) { var cls = 'btn sm' + (n || i ? '' : ' primary'); return a[0] === 'go' ? '<a class="' + cls + '" href="' + a[2] + '">' + a[1] + '</a>' : '<button class="' + cls + '" data-fix="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' : '') + '</li>';
  };

  var topHtml = function (A) {
    var needs = V.adminNeeds(A), n = needs.filter(function (x) { return x.sev < 2; }).length;
    return '<section class="ov-top ' + (n ? 'needs' : 'fine') + '">' +
      '<h2 class="ov-h">' + V.icon(n ? 'info' : 'check') + '<span>' + (n ? V.tn(n, '{n} thing needs you', '{n} things need you') : V.t('Everything is working')) + '</span></h2>' +
      (needs.length ? '<ul class="nds">' + needs.map(needHtml).join('') + '</ul>' + (needs.length > MANY + 1 && !all ? '<button class="btn sm ghost nd-more" data-nd-all>' + V.t('Show {n} more', { n: needs.length - MANY }) + '</button>' : '') : '') + '</section>';
  };
  var cap = function (s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
  var tilesHtml = function (A, w) {
    return checks(A, w).map(function (c) {
      return '<a class="ov-c ' + c[4] + '" href="' + (c[5] || '#/admin/overview') + '"' + (c[6] ? ' data-at="' + c[6] + '"' : '') + '>' + V.icon(c[0]) + '<span class="ov-l">' + c[1] + '</span><b>' + esc(cap(c[2])) + '</b><small>' + esc(cap(c[3])) + '</small><span class="sr-only">' + ({ ok: V.t('Fine'), warn: V.t('Worth a look'), bad: V.t('Needs you') }[c[4]] || '') + '</span></a>';
    }).join('');
  };

  // (Who's watching is asked for together with the rest, not after it: one wait instead of two.)
  var ahead = null;
  V.on('route', function (r) {
    ahead = null;
    if (!r || r.name !== 'admin' || !S.profile || !S.profile.admin || (r.args[0] && r.args[0] !== 'overview')) return;
    ahead = V.api('/api/admin/watching');
    ahead.catch(function () {}); // (said by the page itself, below)
  });

  V.adminTabs.overview = function (body, A) {
    var st = A.status;
    all = false;
    var pname = function (id) { var p = A.profiles.filter(function (x) { return x.id === id; })[0]; return p ? p.name : '?'; };
    var last = null; // (who's watching, as it was last heard)
    var draw = function (w) {
      last = w;
      var cnt = st.catalog.counts;
      body.innerHTML = '<div data-ov-top>' + topHtml(A) + '</div>' +
        '<nav class="ov-checks" aria-label="' + V.t('How each part is doing') + '">' + tilesHtml(A, w) + '</nav>' +
        '<section class="card-sec pv-sec" data-watching></section>' +
        (st.sessions.length ? '<section class="card-sec"><h2>' + V.t('Server conversions') + '</h2><ul class="simple">' + st.sessions.map(function (s) { return '<li>' + esc(s.label) + ' <span class="dim">· ' + (s.transcode ? V.t('transcoding') + (s.hw ? ' (' + s.hw + ')' : '') + (s.height ? ' ' + s.height + 'p' : '') : V.t('remuxing')) + ' · ' + esc(pname(s.owner)) + ' · ' + (s.early ? V.t('got ready ahead') : V.fmtAgo(s.startedAt)) + '</span> <button class="btn sm" data-stop="' + s.id + '">' + V.t('Stop') + '</button></li>'; }).join('') + '</ul></section>' : '') +
        '<section class="card-sec ov-cat"><h2>' + V.t('In the catalogue') + '</h2><div class="stats stat-strip">' + [[V.t('Channels'), cnt.live, '#/admin/channels'], [V.t('Movies'), cnt.movie, '#/movies?all=1'], [V.t('Series'), cnt.show, '#/series?all=1'], [V.t('Episodes'), cnt.episode, '#/series?all=1'], [V.t('Radio'), cnt.radio, '#/radio']].filter(function (x) { return x[1]; }).map(function (x) { return '<a class="stat" href="' + x[2] + '"><b class="num">' + V.num(x[1]) + '</b><span>' + x[0] + '</span></a>'; }).join('') + '</div></section>' +
        '<details class="card-sec ov-server"><summary><b>' + V.t('Server') + '</b> <span class="dim">' + esc(st.version) + ' · ' + esc(st.platform.split(' ')[0]) + (st.mem ? ' · ' + V.fmtSize(st.mem) : '') + '</span></summary>' +
        (!window.isSecureContext ? '<div class="note">' + V.icon('shield') + ' <span>' + V.t('This address is plain http. Installing the app on a phone, casting to a Chromecast, copy-protected channels and saving downloads need a secure (https) address — and so does using it away from home. <a href="https://github.com/austin-72/superstation-iptv#away-from-home" target="_blank" rel="noopener noreferrer">How to add https</a>') + '</span></div>' : '') +
        '<dl class="kv"><dt>' + V.t('Version') + '</dt><dd>' + esc(st.version) + '</dd><dt>' + V.t('ffmpeg') + '</dt><dd>' + (st.ffmpeg ? esc(st.ffmpegVersion) + (st.hw ? ' ' + V.t('· hardware: {hw}', { hw: st.hw }) : '') : V.t('not found')) + '</dd><dt>' + V.t('Intro detection') + '</dt><dd>' + (st.intro ? V.t('available') : V.t('unavailable')) + '</dd><dt>TMDB</dt><dd>' + (st.tmdb.enabled ? V.t('on · {matched} titles matched', { matched: st.tmdb.matched }) + (st.tmdb.error ? ' · ' + esc(V.tm(st.tmdb.error)) : '') : V.t('off')) + '</dd><dt>' + V.t('Data folder') + '</dt><dd><code>' + esc(st.dataDir) + '</code></dd><dt>' + V.t('Listening on') + '</dt><dd>' + esc(st.listen) + '</dd><dt>' + V.t('System') + '</dt><dd>' + esc(st.platform + ' ' + V.t('· Node {node}', { node: st.node })) + '</dd><dt>' + V.t('Up for') + '</dt><dd>' + V.fmtLen(st.uptime) + '</dd>' + (st.mem ? '<dt>' + V.t('Memory') + '</dt><dd>' + V.fmtSize(st.mem) + (st.items ? ' · ' + V.plural(st.items, 'catalogue entry', 'catalogue entries') : '') + '</dd>' : '') + '</dl></details>';
      // (The tile says who's watching as well, as it changes.)
      var tiles = V.$('.ov-checks', body);
      if (V.adminWatching) V.adminWatching(V.$('[data-watching]', body), w, function (x) { last = x; var h = tilesHtml(A, x); if (h !== tiles._html) { var at = V.$$('.ov-c', tiles).indexOf(document.activeElement); tiles._html = h; tiles.innerHTML = h; if (at >= 0) V.$$('.ov-c', tiles)[at].focus({ preventScroll: true }); } });
    };
    // (Who's watching is asked for before the page is drawn: it came a moment later and pushed what was being read down.)
    var late = setTimeout(function () { late = 0; draw(null); }, 1500);
    (ahead || V.api('/api/admin/watching')).then(function (w) { if (!late) return; clearTimeout(late); late = 0; if (body.isConnected) draw(w); }, function () { if (!late) return; clearTimeout(late); late = 0; if (body.isConnected) draw(null); });

    ahead = null;
    // After something was put right: what needs somebody and the tiles again, in place — the rest of the page stays as it is.
    var again = function () {
      return V.api('/api/admin').then(function (a) {
        A = S.admin = a; st = A.status;
        var top = V.$('[data-ov-top]', body), tiles = V.$('.ov-checks', body);
        if (!top || !tiles) return;
        var had = top.contains(document.activeElement);
        tiles._html = '';
        top.innerHTML = topHtml(A); tiles.innerHTML = tilesHtml(A, last);
        if (had) { var f = V.$('.nd-a .btn', top) || V.$('.ov-c', tiles); if (f) f.focus({ preventScroll: true }); }
      }).catch(V.fail);
    };
    var FIX = {
      acct: function (l) {
        return V.api('/api/admin/accounts/check', { method: 'POST' }).then(function (r) {
          var x = (r || []).filter(function (y) { return y.id === l.id; })[0], a = x && x.account;
          V.toast(!a || (a.error && !a.status) ? V.t('{name} didn’t answer. Try again in a minute.', { name: l.name }) : V.t('{name}: {state}', { name: l.name, state: V.adminListState({ account: a, status: l.status }).label }), { error: !a });
        });
      },
      fetch: function (l) { return V.api('/api/admin/lists/' + l.id + '/refresh', { method: 'POST' }).then(function (r) { V.listFetched(r, l); }); },
      gfetch: function (g) { return V.api('/api/admin/guides/' + g.id + '/refresh', { method: 'POST' }).then(function (r) { var bad = r && !r.running && r.status && r.status.ok === false; V.toast(r && r.running ? V.t('Still fetching — it carries on by itself.') : bad ? V.tm(r.status.error) : V.t('Fetched again'), { error: !!bad }); }); },
      edit: function (l) { return V.editListDialog(l); },
      off: function (l) {
        return V.put('/api/admin/lists/' + l.id, { enabled: false }).then(function () { V.toast(V.t('{name} is switched off', { name: l.name }), { action: { label: V.t('Undo'), fn: function () { V.put('/api/admin/lists/' + l.id, { enabled: true }).then(again).catch(V.fail); } } }); });
      },
      backup: function () { return V.api('/api/admin/backups', { method: 'POST' }).then(function (r) { V.toast(r && r.making ? V.t('The backup is being made: it takes a few minutes.') : V.t('Backup made')); }); },
      bcopy: function () { return V.api('/api/admin/backups/copy', { method: 'POST' }).then(function (r) { if (r.copy && r.copy.failed) V.toast(V.tm(r.copy.failed.error), { error: true }); else V.toast(r.copy && r.copy.busy ? V.t('Copying…') : V.t('Copied')); }); },
      setup: function () { return V.adminSave({ setupDone: true }, V.t('Put away — the setup guide is in Admin → Security whenever you want it')); }
    };
    body.onclick = function (e) {
      // (A tile leads to the very place: Backups opened, not the page it's folded away on.)
      var tl = e.target.closest('.ov-c[data-at]');
      if (tl && !(e.ctrlKey || e.metaKey || e.shiftKey)) {
        e.preventDefault();
        if (tl.dataset.at === 'watching') { var sec = V.$('[data-watching]', body); if (sec.scrollIntoView) sec.scrollIntoView({ block: 'start' }); window.scrollBy(0, -((V.$('#topbar') || {}).offsetHeight || 60) - 12); }
        else V.adminGo(tl.getAttribute('href').replace(/^#\/admin\//, ''), tl.dataset.at);
        return;
      }
      var b = e.target.closest('[data-stop]');
      if (b) { b.disabled = true; V.del('/api/admin/sessions/' + b.dataset.stop).then(function () { V.router.refresh(); }).catch(function (x) { b.disabled = false; V.fail(x); }); return; }
      if (e.target.closest('[data-nd-all]')) { all = true; var hid = V.$$('.nd[hidden]', body); hid.forEach(function (x) { x.hidden = false; }); e.target.closest('[data-nd-all]').remove(); var f1 = hid[0] && V.$('.btn', hid[0]); if (f1) f1.focus({ preventScroll: true }); return; }
      var f = e.target.closest('[data-fix]');
      if (!f || f.disabled) return;
      var id = f.closest('.nd').dataset.id, x = A.lists.concat(A.guides).filter(function (y) { return y.id === id; })[0];
      f.disabled = true;
      if (f.dataset.fix !== 'edit') f.innerHTML = '<span class="spinner sm"></span> ' + f.textContent;
      FIX[f.dataset.fix](x).then(again, function (er) { V.fail(er); return again(); });
    };
  };
})();
