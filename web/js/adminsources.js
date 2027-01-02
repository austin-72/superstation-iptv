/* Admin: more kinds of lists (Stalker/Ministra MAC portals; Jellyfin, Emby and Plex libraries) and the
   "Other apps" tab (an Xtream Codes login per profile, and an HDHomeRun tuner for Plex, Jellyfin and Emby). */
'use strict';

/** Extra panes in "Add a list". */
V.addListPanes = function () {
  return '<div data-pane="stalker" hidden><label class="field"><span>' + V.t('Portal address') + '</span><input class="input" name="portal" placeholder="http://portal.example:8080/c/" autocomplete="off"><small class="dim">' + V.t('The address you’d type into a MAG box or the app the provider recommends (often ending in /c/).') + '</small></label>' +
    '<label class="field"><span>' + V.t('MAC address') + '</span><input class="input" name="mac" placeholder="00:1A:79:12:34:56" autocomplete="off"></label>' +
    '<details><summary>' + V.t('Serial number, device ids, signature (only if the provider asks for them)') + '</summary><div class="grid2"><label class="field"><span>' + V.t('Serial number') + '</span><input class="input" name="serial" autocomplete="off"></label><label class="field"><span>' + V.t('Device id') + '</span><input class="input" name="deviceId" autocomplete="off"></label>' +
    '<label class="field"><span>' + V.t('Device id 2') + '</span><input class="input" name="deviceId2" autocomplete="off"></label><label class="field"><span>' + V.t('Signature') + '</span><input class="input" name="signature" autocomplete="off"></label></div></details>' +
    '<label class="check"><input type="checkbox" name="stalkerVod" checked><span>' + V.t('Also add the portal’s films and series (big portals take a few minutes)') + '</span></label></div>' +
    '<div data-pane="mediaserver" hidden><div class="grid2"><label class="field"><span>' + V.t('Kind') + '</span><select class="input" name="kind"><option value="jellyfin">Jellyfin</option><option value="emby">Emby</option><option value="plex">Plex</option></select></label>' +
    '<label class="field"><span>' + V.t('Server address') + '</span><input class="input" name="msServer" placeholder="http://192.168.1.20:8096" autocomplete="off"></label></div>' +
    '<div data-ms="emby"><div class="grid2"><label class="field"><span>' + V.t('Username') + '</span><input class="input" name="msUser" autocomplete="off"></label><label class="field"><span>' + V.t('Password') + '</span><input class="input" type="password" name="msPass" autocomplete="off"></label></div>' +
    '<label class="field"><span>' + V.t('…or an API key') + '</span><input class="input" name="msKey" autocomplete="off"></label><label class="check"><input type="checkbox" name="includeLive"><span>' + V.t('Also add its Live TV channels') + '</span></label></div>' +
    '<div data-ms="plex" hidden><label class="field"><span>' + V.t('Plex token') + '</span><input class="input" name="plexToken" autocomplete="off"><small class="dim">' + V.t('In Plex: open any film → ⋯ → Get Info → View XML; the address ends in X-Plex-Token=….') + '</small></label></div>' +
    '<p class="dim small">' + V.t('Films and series play straight from your media server. Its address must be reachable from the devices that watch, and the login is visible to them — use an account made for this, not an administrator.') + '</p></div>';
};

/** Reads the extra panes into the new list's body. */
V.addListBody = function (mode, fd, b) {
  if (mode === 'stalker') {
    b.portal = fd.get('portal'); b.mac = fd.get('mac'); b.serial = fd.get('serial'); b.deviceId = fd.get('deviceId'); b.deviceId2 = fd.get('deviceId2'); b.signature = fd.get('signature');
    b.vod = !!fd.get('stalkerVod');
  }
  if (mode === 'mediaserver') {
    b.kind = fd.get('kind'); b.server = fd.get('msServer');
    if (b.kind === 'plex') b.token = fd.get('plexToken');
    else { b.username = fd.get('msUser'); b.password = fd.get('msPass'); b.token = fd.get('msKey'); b.includeLive = !!fd.get('includeLive'); }
  }
};

// The Jellyfin/Emby and Plex fields switch with the kind.
document.addEventListener('change', function (e) {
  if (!e.target || e.target.name !== 'kind' || !e.target.closest('[data-pane=mediaserver]')) return;
  var pane = e.target.closest('[data-pane=mediaserver]');
  V.$('[data-ms=emby]', pane).hidden = e.target.value === 'plex';
  V.$('[data-ms=plex]', pane).hidden = e.target.value !== 'plex';
});

/** Extra fields in "Edit list". */
V.editListFields = function (l) {
  if (l.type === 'stalker') {
    return '<label class="field"><span>' + V.t('Portal address') + '</span><input class="input" name="portal" value="' + V.esc(l.portal) + '"></label><label class="field"><span>' + V.t('MAC address') + '</span><input class="input" name="mac" value="' + V.esc(l.mac) + '"></label>' +
      '<div class="grid2"><label class="field"><span>' + V.t('Serial number') + '</span><input class="input" name="serial" value="' + V.esc(l.serial || '') + '"></label><label class="field"><span>' + V.t('Device id') + '</span><input class="input" name="deviceId" value="' + V.esc(l.deviceId || '') + '"></label><label class="field"><span>' + V.t('Device id 2') + '</span><input class="input" name="deviceId2" value="' + V.esc(l.deviceId2 || '') + '"></label><label class="field"><span>' + V.t('Signature') + '</span><input class="input" name="signature" value="' + V.esc(l.signature || '') + '"></label></div>' +
      '<label class="check"><input type="checkbox" name="vod" data-bool' + (l.vod !== false ? ' checked' : '') + '><span>' + V.t('Include the portal’s films and series') + '</span></label>';
  }
  if (l.type === 'mediaserver') {
    return '<label class="field"><span>' + V.t('Server address') + '</span><input class="input" name="server" value="' + V.esc(l.server) + '"></label>' +
      (l.kind === 'plex' ? '<label class="field"><span>' + V.t('Plex token') + '</span><input class="input" name="token" value="' + V.esc(l.token || '') + '"></label>'
        : '<div class="grid2"><label class="field"><span>' + V.t('Username') + '</span><input class="input" name="username" value="' + V.esc(l.username || '') + '"></label><label class="field"><span>' + V.t('Password') + '</span><input class="input" type="password" name="password" value="' + V.esc(l.password || '') + '"></label></div><label class="field"><span>' + V.t('API key') + '</span><input class="input" name="token" value="' + V.esc(l.token || '') + '"></label>' +
          '<label class="check"><input type="checkbox" name="includeLive" data-bool' + (l.includeLive ? ' checked' : '') + '><span>' + V.t('Include its Live TV channels') + '</span></label>');
  }
  return '';
};

/** The line under a list's name in Admin → Lists. */
V.listInfo = function (l) {
  if (l.type === 'stalker') return V.t('Portal {portal} · MAC {mac}', { portal: V.esc(l.portal), mac: V.esc(l.mac) });
  if (l.type === 'mediaserver') return V.esc(({ jellyfin: 'Jellyfin', emby: 'Emby', plex: 'Plex' })[l.kind] || '') + ' · ' + V.esc(l.server) + (l.username ? ' ' + V.t('· signed in as {username}', { username: V.esc(l.username) }) : '');
  return '';
};

// ---------------------------------------------------------------- Admin → Other apps
V.adminTabs.outputs = function (body, A) {
  body.innerHTML = '<div class="spinner"></div>';
  var O = null;
  var copyRow = function (label, value) { return '<label class="field"><span>' + label + '</span><div class="inline"><input class="input" readonly value="' + V.esc(value) + '"><button class="btn" data-copy="' + V.esc(value) + '">' + V.t('Copy') + '</button></div></label>'; };
  // (What had focus before a redraw, to put it back: a TV remote would otherwise be left nowhere.)
  var pending = null;
  var focusOf = function (a) {
    if (!a || !body.contains(a)) return null;
    var li = a.closest('[data-pid]');
    var attr = ['data-o', 'data-login', 'data-setpw', 'data-nologin', 'data-copy'].filter(function (x) { return a.hasAttribute(x); })[0];
    return attr ? { pid: li ? li.getAttribute('data-pid') : null, attr: attr, val: attr === 'data-o' ? a.getAttribute(attr) : '' } : null;
  };
  var refocus = function (f) {
    if (!f) return;
    var scope = f.pid ? V.$$('[data-pid]', body).filter(function (x) { return x.getAttribute('data-pid') === f.pid; })[0] : body;
    var el = scope ? V.$$('[' + f.attr + ']', scope).filter(function (x) { return !f.val || x.getAttribute(f.attr) === f.val; })[0] : null;
    if (!el && scope && f.pid) el = V.$('button', scope); // ("Make a login" became "New password", or the login went)
    if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
  };
  var draw = function () {
    var keep = pending || focusOf(document.activeElement);
    pending = null;
    var base = location.protocol + '//' + location.host;
    // (The tuner's: an address on the home network, whatever this page was opened at. '' = none is known.)
    var home = /^(localhost|\[.*\]|\d+\.\d+\.\d+\.\d+|[^.]+|.*\.(local|lan|home\.arpa|ts\.net))$/i.test(location.hostname) ? base : O.hdhr.local || '';
    var logins = {};
    O.logins.forEach(function (x) { logins[x.profile] = x; });
    body.innerHTML =
      '<section class="card-sec" data-now="' + V.esc(!O.xtream.enabled ? V.t('Off') : O.logins.length ? V.tn(O.logins.length, '{n} login', '{n} logins') : V.t('On')) + '"><h2>' + V.icon('tv') + ' ' + V.t('A login for IPTV apps (Xtream Codes)') + '</h2>' +
      '<p class="dim">' + V.t('TiviMate, IPTV Smarters, OTT Navigator and most other IPTV apps can sign in here as if this were a provider. Each profile gets its own login and sees what it sees here: its languages, age limit and categories, with duplicates already merged and names tidied. Streams go straight from your providers to the app where possible.') + '</p>' +
      '<label class="check"><input type="checkbox" data-o="xtream"' + (O.xtream.enabled ? ' checked' : '') + '><span>' + V.t('Turn on Xtream Codes logins') + '</span></label>' +
      (O.xtream.enabled ? copyRow(V.t('Server (in the app: “Xtream Codes” / “Xtream API”)'), base) +
        '<ul class="simple out-logins">' + O.profiles.map(function (p) {
          var l = logins[p.id];
          return '<li data-pid="' + V.esc(p.id) + '">' + V.avatar(p.avatar, 'sm') + ' <b>' + V.esc(p.name) + '</b>' + (p.kids ? ' <span class="chip sm">' + V.t('Kids') + '</span>' : '') + ' <span class="dim">· ' + (l ? V.t('username <code>{user}</code>', { user: V.esc(l.user) }) : V.t('no login')) + '</span>' +
            '<span class="sp"></span><button class="btn sm" data-login>' + (l ? V.t('New password') : V.t('Make a login')) + '</button>' + (l ? '<button class="btn sm" data-setpw>' + V.t('Choose password') + '</button><button class="icon-btn sm" data-nologin aria-label="' + V.t('Remove login') + '">' + V.icon('trash') + '</button>' : '') + '</li>';
        }).join('') + '</ul>' +
        '<label class="check"><input type="checkbox" data-o="wait"' + (O.xtream.wait ? ' checked' : '') + '><span>' + V.t('Never take a connection somebody here is using') + ' <small class="dim">' + V.t('An app gets the copy whose provider has a connection free. When none has, it’s told so. Off: it’s sent to the provider all the same, which may cut off whoever is watching.') + '</small></span></label>' +
        '<p class="dim small">' + V.t('The playlist and guide for the same login: <code>{base}/get.php?username=…&amp;password=…&amp;type=m3u_plus</code> and <code>/xmltv.php?username=…&amp;password=…</code>. The 24/7 channels from My channels aren’t included (only this app can play them).', { base: V.esc(base) }) + '</p>' : '') +
      '</section>' +
      '<section class="card-sec" data-now="' + V.esc(!O.hdhr.enabled ? V.t('Off') : O.hdhr.channels === undefined ? V.t('On') : V.plural(O.hdhr.channels, 'channel')) + '"><h2>' + V.icon('server') + ' ' + V.t('A TV tuner for Plex, Jellyfin and Emby (HDHomeRun)') + '</h2>' +
      '<p class="dim">' + V.t('Lets Plex, Jellyfin or Emby add your live channels as if this were an HDHomeRun tuner on the network — so they can show them, and record them with their own DVR. Only devices on your home network can use it, and there’s no password, so leave it off if you don’t need it.') + '</p>' +
      '<label class="check"><input type="checkbox" data-o="hdhr"' + (O.hdhr.enabled ? ' checked' : '') + '><span>' + V.t('Turn on the tuner') + '</span></label>' +
      (O.hdhr.enabled ? '<div class="grid2"><label class="field"><span>' + V.t('Tuners (streams at once)') + '</span><input class="input" type="number" min="1" max="8" data-o="tuners" value="' + O.hdhr.tuners + '"></label>' +
        '<label class="field"><span>' + V.t('Channels as seen by') + '</span><select class="input" data-o="profile">' + O.profiles.map(function (p) { return '<option value="' + V.esc(p.id) + '"' + ((O.hdhr.profile || '') === p.id || (!O.hdhr.profile && p.admin) ? ' selected' : '') + '>' + V.esc(p.name) + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="check"><input type="checkbox" data-o="limits"' + (O.hdhr.limits ? ' checked' : '') + '><span>' + V.t('The tuner keeps to that profile’s screen time') + ' <small class="dim">' + V.t('What’s watched through it counts, and it stops at bedtime or when the time is up. A media server’s recordings stop too.') + '</small></span></label>' +
        '<label class="check"><input type="checkbox" data-o="favs"' + (O.hdhr.favs ? ' checked' : '') + '><span>' + V.t('Only that profile’s favourite channels') + ' <small class="dim">' + (O.hdhr.channels === undefined ? '' : O.hdhr.channels ? V.tn(O.hdhr.channels, 'The tuner has {n} channel now.', 'The tuner has {n} channels now.') + ' ' : V.t('The tuner has no channels now.') + ' ') + V.t('Media servers are slow with thousands of them, and Plex takes only some hundreds.') + '</small></span></label>' +
        (home ? '' : '<p class="note">' + V.icon('info') + ' <span>' + V.t('This page is open at an address from outside your home. A media server needs this server’s address on the home network instead, such as http://192.168.1.20:8080.') + '</span></p>') +
        (home ? copyRow(V.t('Tuner address (Plex: Live TV &amp; DVR → Set up → enter it by hand; Jellyfin: Live TV → Tuner devices → HDHomeRun)'), home) +
        copyRow(V.t('TV guide for it (XMLTV)'), home + '/hdhr/epg.xml') : '') +
        '<p class="dim small">' + V.t('The tuner never uses more of a provider’s connections than it allows, counting everyone watching here.') + '</p>' : '') +
      '</section>' +
      (O.active.length ? '<section class="card-sec"><h2>' + V.t('Other apps, in the last few hours') + '</h2><ul class="simple">' + O.active.map(function (a) { var p = O.profiles.filter(function (x) { return x.id === a.profile; })[0]; return '<li>' + V.esc(a.kind === 'hdhr' ? V.t('Tuner') : V.t('Xtream login')) + ' · ' + V.esc(p ? p.name : '') + ' · ' + V.esc(a.n) + ' <span class="dim">' + V.t('· {ip} · since {since}', { ip: V.esc(a.ip), since: V.fmtAgo(a.since) }) + '</span></li>'; }).join('') + '</ul></section>' : '');
    refocus(keep);
  };
  var load = function () { return V.api('/api/admin/outputs').then(function (r) { O = r; draw(); }).catch(function (e) { body.innerHTML = V.failed(e); }); };
  // (A failed save redraws too, so the switch shows what's really saved.)
  var save = function (el, patch) {
    pending = focusOf(el); el.disabled = true;
    return V.put('/api/admin/outputs', patch).then(function () { V.toast(V.t('Saved')); }, V.fail).then(load);
  };
  var showPw = function (r) {
    return V.dialog({ title: V.t('Login for the app'), body: '<p>' + V.t('Server: <code>{esc}</code>', { esc: V.esc(location.protocol + '//' + location.host) }) + '</p><p>' + V.t('Username: <code>{user}</code>', { user: V.esc(r.user) }) + '</p><p>' + V.t('Password:') + ' <code class="big">' + V.esc(r.password) + '</code></p><p class="dim small">' + V.t('Write it down — it isn’t shown again (you can always make a new one).') + '</p>', actions: [{ label: V.t('Copy password'), fn: function () { V.copy(r.password); return false; } }, { label: V.t('Done'), primary: true, value: true }] });
  };
  load();
  body.onclick = function (e) {
    var c = e.target.closest('[data-copy]'); if (c) return V.copy(c.dataset.copy);
    var li = e.target.closest('[data-pid]');
    if (!li) return;
    var pid = li.dataset.pid, path = '/api/admin/outputs/logins/' + encodeURIComponent(pid);
    var b = e.target.closest('button');
    if (!b || b.disabled) return;
    // (The list is redrawn once the password dialog closes, with focus back on this row.)
    var made = function (r) { return showPw(r).then(function () { pending = focusOf(b) || { pid: pid, attr: 'data-login' }; return load(); }); };
    var send = function (req) { b.disabled = true; req().then(made).catch(function (err) { if (b.isConnected) b.disabled = false; V.fail(err); }); };
    // (A new password for a login that exists stops the apps using the old one: asked first.)
    if (b.hasAttribute('data-login')) { if (b.textContent.indexOf(V.t('New password')) >= 0) V.confirm(V.t('Make a new password for this login? Apps signed in with the current one stop working until they’re given the new one.'), { ok: V.t('New password') }).then(function (yes) { if (yes) send(function () { return V.api(path, { body: {} }); }); }); else send(function () { return V.api(path, { body: {} }); }); }
    else if (b.hasAttribute('data-setpw')) V.prompt(V.t('New password for this login (6 characters or more)'), { type: 'text' }).then(function (pw) { if (pw) send(function () { return V.api(path, { body: { password: pw } }); }); });
    else if (b.hasAttribute('data-nologin')) V.confirm(V.t('Remove this login? Apps signed in with it stop working.'), { ok: V.t('Remove'), danger: true }).then(function (ok) { if (ok) { pending = { pid: pid, attr: 'data-login' }; V.del(path).then(function () { V.toast(V.t('Login removed')); return load(); }).catch(function (err) { pending = null; V.fail(err); }); } });
  };
  body.onchange = function (e) {
    var k = e.target.dataset.o;
    if (k === 'xtream') save(e.target, { xtream: { enabled: e.target.checked } });
    else if (k === 'hdhr') save(e.target, { hdhr: { enabled: e.target.checked } });
    else if (k === 'tuners') { var n = V.adminNum(e.target, O.hdhr.tuners); if (n !== null) save(e.target, { hdhr: { tuners: n } }); }
    else if (k === 'profile') save(e.target, { hdhr: { profile: e.target.value } });
    else if (k === 'wait') save(e.target, { xtream: { wait: e.target.checked } });
    else if (k === 'favs') save(e.target, { hdhr: { favs: e.target.checked } });
    else if (k === 'limits') save(e.target, { hdhr: { limits: e.target.checked } });
  };
};
