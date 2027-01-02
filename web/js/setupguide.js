/* The setup guide (#/setup): after the setup page (web/setup.html) has made the admin, the rest of getting going, a
   step at a time — the playlists, the TV guide, languages, TMDB, the time zone, how much of the app, everybody's profiles (3.4.0), and
   opening it on the household's other devices. Every step can be skipped; Admin's overview offers it again until it's finished. */
'use strict';
(function () {
  var STEPS = [
    { id: 'lists', t: V.t('Your playlists') },
    { id: 'guide', t: V.t('TV guide') },
    { id: 'langs', t: V.t('Languages') },
    { id: 'tmdb', t: V.t('Posters and details') },
    { id: 'tz', t: V.t('Time zone') },
    { id: 'extras', t: V.t('How much of the app') },
    { id: 'people', t: V.t('Who’s watching') },
    { id: 'devices', t: V.t('Your other devices') },
  ];
  var browserTz = V.browserTz = function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };
  /** The key TMDB turned down (3.0.10: "TMDB is on", with a tick, stood under one typed wrong). */
  var badKey = function (A) { return /rejected/.test(A.status.tmdb.error || '') ? A.status.tmdb.error : ''; };
  /** Is a step done? (Steps with nothing to do count as done.) */
  var done = function (id, A) {
    var c = (A.status.catalog && A.status.catalog.counts) || {};
    if (id === 'lists') return A.lists.length > 0;
    if (id === 'guide') return (!c.live && !A.status.catalog.building) || !!(A.status.epg && A.status.epg.channels);
    if (id === 'langs') return !!(A.settings.defaultLangs && A.settings.defaultLangs.length);
    if (id === 'tmdb') return !!A.status.tmdb.enabled && !badKey(A);
    return true;
  };
  V.setupProgress = function (A) { return V.t('{count} of {count2}', { count: STEPS.filter(function (s) { return done(s.id, A); }).length, count2: STEPS.length }); };

  V.route('setup', function (view, r) {
    if (!S.profile || !S.profile.admin) { V.router.go('#/home', true); return; }
    var cur = r.q.get('s') || '';
    view.innerHTML = '<div class="sg"><div class="spinner"></div></div>';
    V.api('/api/admin').then(function (A) {
      S.admin = A;
      if (!document.documentElement.contains(view)) return;
      var i = Math.max(0, STEPS.map(function (s) { return s.id; }).indexOf(cur));
      if (!cur) { var firstOpen = STEPS.filter(function (s) { return !done(s.id, A); })[0]; i = firstOpen ? STEPS.indexOf(firstOpen) : 0; }
      draw(view, A, i);
    }).catch(function (e) { view.innerHTML = V.failed(e); });
  });

  function go(i) { V.router.go('#/setup?s=' + STEPS[i].id, true); }

  function draw(view, A, i) {
    var step = STEPS[i], last = i === STEPS.length - 1;
    view.innerHTML = '<div class="sg">' + V.pageHead(V.t('Set up')) +
      '<p class="dim sg-lead">' + V.t('A few minutes, a step at a time. Skip anything and come back to it from Admin.') + '</p>' +
      '<div class="sg-wrap"><ol class="sg-steps">' + STEPS.map(function (s, j) {
        var ok = done(s.id, A);
        return '<li><a href="#/setup?s=' + s.id + '"' + (j === i ? ' aria-current="step"' : '') + ' class="' + (j === i ? 'on' : '') + '"><span class="sg-n' + (ok ? ' ok' : '') + '">' + (ok ? V.icon('check') : j + 1) + '</span><span>' + V.esc(s.t) + '</span>' + (ok && j !== i ? '<span class="sr-only"> ' + V.t('(done)') + '</span>' : '') + '</a></li>';
      }).join('') + '</ol>' +
      '<section class="card-sec sg-body" aria-labelledby="sg-h"><h2 id="sg-h">' + V.esc(step.t) + '</h2><div class="sg-step"></div>' +
      '<div class="btn-row sg-nav">' + (i ? '<button class="btn" data-sg-back>' + V.icon('back') + ' ' + V.t('Back') + '</button>' : '') + '<span class="sp"></span>' +
      (last ? '<button class="btn primary" data-sg-finish>' + V.t('Finish') + '</button>' : '<button class="btn' + (done(step.id, A) ? ' primary' : '') + '" data-sg-next>' + (done(step.id, A) ? V.tc('step', 'Next') : V.t('Skip for now')) + ' ' + V.icon('next') + '</button>') + '</div></section></div></div>';
    // (A phone: the steps are a row that scrolls, and the one it's at was past its edge.)
    var ol = V.$('.sg-steps', view), at = V.$('a.on', ol);
    if (at && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = at.offsetLeft - ol.offsetLeft - (ol.clientWidth - at.offsetWidth) / 2;
    var body = V.$('.sg-step', view);
    var redraw = function () { return V.api('/api/admin').then(function (A2) { S.admin = A2; if (document.documentElement.contains(body)) draw(view, A2, i); }); };
    (RENDER[step.id] || function () {})(body, A, redraw);
    V.$('.sg-nav', view).onclick = function (e) {
      if (e.target.closest('[data-sg-back]')) go(i - 1);
      else if (e.target.closest('[data-sg-next]')) go(i + 1);
      else if (e.target.closest('[data-sg-finish]')) V.adminSave({ setupDone: true }, V.t('All set — enjoy!')).then(function () { V.router.go('#/home'); });
    };
  }

  var RENDER = {
    lists: function (body, A, redraw) {
      body.innerHTML = '<p>' + V.t('Add what your provider gave you: a <b>playlist address</b> (an M3U link) or an <b>Xtream Codes</b> login (a server, a username and a password). It’s read straight away, and everyone in the household sees it.') + '</p>' +
        (A.lists.length ? '<ul class="sg-lists">' + A.lists.map(function (l) {
          var st = l.status || {};
          return '<li>' + (l.refreshing ? '<span class="spinner sm"></span>' : V.icon(st.error ? 'info' : 'check', st.error ? '' : 'ok')) + ' <b>' + V.esc(l.name) + '</b> <span class="dim">' + (l.refreshing ? V.t('Refreshing…') : st.error ? '<span class="err">' + V.esc(V.tm(st.error)) + '</span>' : V.plural(st.count || 0, 'item')) + '</span></li>';
        }).join('') + '</ul>' : '') +
        '<div class="btn-row"><button class="btn ' + (A.lists.length ? '' : 'primary') + '" data-add>' + V.icon('plus') + ' ' + (A.lists.length ? V.t('Add another') : V.t('Add a list')) + '</button>' + (A.lists.length ? '<a class="btn" href="#/admin/lists">' + V.t('All the lists') + '</a>' : '') + '</div>' +
        '<p class="dim small">' + V.t('Also possible: a MAC portal, your own video folders, Jellyfin, Plex or Emby (in the same window).') + '</p>' +
        // (3.4.0: moving to another computer begins here, and nothing said so.)
        (A.lists.length ? '' : '<p class="dim small">' + V.t('Moving from another computer? Put a backup from there back instead: everything comes with it.') + ' <button class="linkish" data-sg-bk>' + V.t('Put a backup back') + '</button></p>');
      var bk = V.$('[data-sg-bk]', body); if (bk) bk.onclick = function () { V.adminGo('apps', 'Backups'); };
      V.$('[data-add]', body).onclick = function () { V.addListDialog().then(function (ok) { if (ok) redraw(); }); };
      // (A big list still on its way — the answer to adding it doesn't wait for more than 45 s: shown when it's in.)
      var look = function () { if (!document.documentElement.contains(body)) return; if (V.$('dialog[open]')) setTimeout(look, 4000); else redraw().catch(function () { setTimeout(look, 4000); }); };
      if (A.lists.some(function (l) { return l.refreshing; })) setTimeout(look, 4000);
    },
    guide: function (body, A, redraw) {
      var c = A.status.catalog.counts || {}, ep = A.status.epg || {};
      // (3.0.10: the list is in and its channels aren't in the catalogue yet: it said there were none.)
      if (A.status.catalog.building) {
        body.innerHTML = '<div class="spinner"></div><p>' + V.t('Getting the channels and films ready…') + '</p>';
        setTimeout(function () { if (document.documentElement.contains(body)) redraw().catch(function () {}); }, 3000);
        return;
      }
      if (!c.live) { body.innerHTML = '<p>' + (A.lists.length ? V.t('No live channels in your lists, so there’s no TV guide to add.') : V.t('No live channels in your lists yet, so there’s no TV guide to add.')) + '</p>'; return; }
      body.innerHTML = ep.channels ? '<p>' + V.icon('check', 'ok') + ' ' + V.t('The TV guide is in: listings for {count}.', { count: V.plural(ep.channels, 'channel') }) + '</p><p class="dim">' + V.t('Channels still without listings can be matched to a guide in Admin → TV guides.') + '</p>' :
        '<p>' + V.t('Most Xtream Codes accounts bring their own guide; after adding one it can take a few minutes to arrive. Otherwise, add an XMLTV guide address from your provider, or let the app look for free ones that match your channels.') + '</p>';
      body.innerHTML += '<div class="btn-row"><a class="btn" href="#/admin/guides">' + V.icon('clock') + ' ' + V.t('TV guides') + '</a><a class="btn" href="#/admin/findguides">' + V.icon('search') + ' ' + V.t('Find guides for my channels') + '</a></div>';
    },
    langs: function (body, A, redraw) {
      body.innerHTML = '<p>' + V.t('Which languages should everyone see? Lists often carry channels and films in many; ticking yours hides the rest. Each profile can choose its own later. Leave them all unticked to show everything.') + '</p><div class="lang-pick">' + V.langChecks(A.settings.defaultLangs) + '</div>' +
        '<label class="check"><input type="checkbox" data-unknown' + (A.settings.showUnknownLang ? ' checked' : '') + '><span>' + V.t('Also show things whose language can’t be worked out') + '</span></label>' +
        '<div class="btn-row"><button class="btn primary" data-save>' + V.t('Save languages') + '</button></div>';
      V.$('[data-save]', body).onclick = function () {
        V.adminSave({ defaultLangs: V.$$('.lang-pick input:checked', body).map(function (x) { return x.value; }), showUnknownLang: V.$('[data-unknown]', body).checked }, V.t('Saved')).then(redraw);
      };
    },
    tmdb: function (body, A, redraw) {
      var on = A.status.tmdb.enabled && !badKey(A);
      body.innerHTML = '<p>' + V.t('A free key from The Movie Database (TMDB) adds posters, descriptions, cast and ratings, better recommendations, which streaming service a title is on, and age ratings for parental limits. Optional, and well worth the two minutes.') + '</p>' +
        (on ? '<p>' + V.icon('check', 'ok') + ' ' + V.t('TMDB is on.') + '</p>' : '<ol class="small"><li>' + V.t('Make a free account at <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener noreferrer">themoviedb.org</a>.') + '</li><li>' + V.t('In its Settings → API, ask for an API key (“Developer”, any app name).') + '</li><li>' + V.t('Paste the “API Key” or the “API Read Access Token” here.') + '</li></ol>') +
        (badKey(A) ? '<p class="err">' + V.esc(V.tm(badKey(A))) + '</p>' : '') +
        '<label class="field"><span>' + V.t('TMDB key') + '</span><div class="inline"><input class="input" data-key value="' + V.esc(A.settings.tmdbKey || '') + '" placeholder="' + V.t('Paste the key') + '" autocomplete="off"><button class="btn primary" data-save>' + V.t('Save and test') + '</button></div></label>' +
        '<p class="dim small">' + V.t('Data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.') + '</p>';
      V.$('[data-save]', body).onclick = function () {
        V.adminSave({ tmdbKey: V.$('[data-key]', body).value }, V.t('Saved')).then(function () { return V.api('/api/admin/tmdb/test', { method: 'POST' }); }).then(function (j) { V.toast(j.ok ? V.t('TMDB works') : V.tm(j.error), { error: !j.ok }); redraw(); }).catch(V.fail);
      };
    },
    tz: function (body, A, redraw) {
      var tz = A.status.tz || {}, mine = browserTz();
      body.innerHTML = '<p>' + V.t('The TV guide’s days, recordings and screen-time limits follow the server’s time zone.') + '</p><p>' + V.t('It’s <b>{esc}</b>{x}.', { esc: V.esc(tz.now || V.t('not known')), x: (tz.env ? ' ' + V.t('(set by TZ where the server is started)') : '') }) + '</p>' +
        (mine && mine !== tz.now ? (tz.env ? '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('This device is on {mine}. To change the server’s, change TZ in its docker-compose.yml (or remove it) and restart it.', { mine: V.esc(mine) }) + '</span></p>' :
          '<p class="note warn">' + V.icon('info') + ' <span>' + V.t('This device is on {mine}.', { mine: V.esc(mine) }) + '</span></p><div class="btn-row"><button class="btn primary" data-use>' + V.t('Use {mine}', { mine: V.esc(mine) }) + '</button></div>') : '<p>' + V.icon('check', 'ok') + ' ' + V.t('The same as this device.') + '</p>');
      var u = V.$('[data-use]', body);
      if (u) u.onclick = function () { V.adminSave({ timeZone: mine }, V.t('Time zone saved')).then(redraw); };
    },
    extras: function (body, A, redraw) {
      var off = A.settings.off || {}, simple = Object.keys(off).length > 0;
      body.innerHTML = '<p>' + V.t('Everything is on to start with. If your household just wants to watch, the extras can go from every menu (messages, watch parties, multiview, trailers, the play queue, statistics and more). Switch any of them back on in Admin → Playback whenever you like.') + '</p>' +
        '<div class="sg-choices"><button class="sg-choice" data-areas="all" aria-pressed="' + !simple + '"><b>' + V.t('Everything') + '</b><span>' + V.t('All of it, for households that like to explore.') + '</span></button><button class="sg-choice" data-areas="simple" aria-pressed="' + simple + '"><b>' + V.t('Simple: just watching') + '</b><span>' + V.t('Live TV, films, series, the guide and recordings.') + '</span></button></div>';
      body.onclick = function (e) {
        var b = e.target.closest('[data-areas]');
        if (!b) return;
        var simpleNow = b.dataset.areas === 'simple';
        // (The same as Admin → Playback's two buttons: every part there is, V.AREAS. 3.4.0: a list of its own here had none of those
        // added since 2.8, so Admin said "12 of 16 switched off" after "Simple" and what the button there did was something else.)
        var off2 = {};
        if (simpleNow) Object.keys(V.AREAS).forEach(function (k) { off2[k] = true; });
        V.adminSave({ off: off2, allowDownloads: !simpleNow, allowParties: !simpleNow }, simpleNow ? V.t('Simple: the extras are off') : V.t('Everything is on')).then(function () { if (V.applyAreas) V.applyAreas(); redraw(); });
      };
    },
    people: function (body, A, redraw) {
      var kids = A.profiles.some(function (p) { return p.kids; });
      body.innerHTML = '<p>' + V.t('Each person has a profile: their list, where they stopped and what’s suggested to them stay their own. Grown-ups can make theirs on their own device. <b>A child’s is best made here</b>: only children’s titles and channels, with an age limit, a bedtime and how long a day if you like.') + '</p>' +
        '<ul class="sg-lists">' + A.profiles.map(function (p) { return '<li class="sg-who">' + V.avatar(p.avatar, 'sm') + ' <b>' + V.esc(p.name) + '</b>' + (p.kids ? ' <span class="chip sm">' + V.t('Kids') + '</span>' : p.admin ? ' <span class="chip sm">' + V.t('Admin') + '</span>' : '') + '</li>'; }).join('') + '</ul>' +
        '<div class="btn-row"><button class="btn' + (kids ? '' : ' primary') + '" data-who="kid">' + V.icon('plus') + ' ' + V.t('A child’s profile') + '</button><button class="btn" data-who="all">' + V.icon('plus') + ' ' + V.t('Another grown-up’s') + '</button>' + (kids ? '<a class="btn" href="#/children">' + V.icon('smile') + ' ' + V.t('Age limit and time for the children') + '</a>' : '') + '</div>' +
        (kids ? '<label class="check"><input type="checkbox" data-aop' + (A.settings.adminOnlyProfiles ? ' checked' : '') + '><span>' + V.t('Only the admin can add profiles') + ' <small class="dim">' + V.t('— otherwise a child can make one without limits') + '</small></span></label>' : '');
      body.onclick = function (e) { var b = e.target.closest('[data-who]'); if (b) V.addProfileDialog(redraw, b.getAttribute('data-who') === 'kid'); };
      body.onchange = function (e) { if (e.target.hasAttribute('data-aop')) V.adminSave({ adminOnlyProfiles: e.target.checked }, V.t('Saved')).catch(redraw); };
    },
    devices: function (body, A) {
      var local = /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);
      var urls = local ? (A.status.lanUrls || []) : [location.origin];
      var https = location.protocol === 'https:';
      body.innerHTML = '<p>' + V.t('Everyone else opens the same address in their browser — on a phone, a tablet, a computer or a smart TV — types the site password once, and makes their own profile.') + '</p>' +
        (urls.length ? '<div class="sg-addr"><div class="sg-qr" aria-hidden="true"></div><div><p class="dim small">' + V.t('The address') + '</p><p class="sg-url">' + urls.map(function (u) { return '<a href="' + V.esc(u) + '">' + V.esc(u) + '</a>'; }).join('<br>') + '</p><p class="dim small">' + V.t('Scan it with a phone’s camera.') + '</p></div></div>' :
          '<p class="note">' + V.icon('info') + ' <span>' + V.t('On other devices, open <b>{esc}<i>this computer’s address</i>:{esc2}</b>. The address is the one your router gave this computer: on Windows <code>ipconfig</code> shows it (“IPv4 Address”), on a Mac System Settings → Network, on Linux <code>hostname -I</code>. It usually starts with 192.168. or 10.', { esc: V.esc(location.protocol + '//'), esc2: V.esc(location.port || (https ? '443' : '80')) }) + '</span></p>') +
        '<ul class="sg-tips"><li>' + V.t('<b>A smart TV:</b> open the address in its web browser. It shows a code: scan it with a phone that’s signed in, and the TV is in, no typing.') + '</li>' +
        '<li>' + V.t('<b>A phone:</b> the browser can add it to the home screen, like an app (that needs https).') + '</li>' +
        '<li>' + V.t('<b>Away from home</b>, installing it as an app, casting to a Chromecast, copy-protected channels and saving downloads all need a secure (https) address. The simplest way is <a href="https://github.com/austin-72/superstation-iptv#away-from-home" target="_blank" rel="noopener noreferrer">Tailscale</a>') + (https ? ' ' + V.t('— and this address already is https.') : V.t(': free, and five minutes.')) + '</li></ul>';
      var qr = V.$('.sg-qr', body);
      if (qr && urls[0]) V.api('/api/admin/qr?text=' + encodeURIComponent(urls[0])).then(function (j) { qr.innerHTML = j.svg; }).catch(function () { qr.remove(); });
    },
  };
})();
