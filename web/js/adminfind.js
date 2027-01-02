/* Admin: a search over all of it by everyday words (3.2.0) — "expired", "too slow", "wrong guide", "bedtime" — over the
   list of sections on a computer and a TV, and beside the section's name on a phone. It finds sections, single settings
   (and opens the page at that very one), a few things to do at once, the lists and the profiles by name, and leads on to
   the channels for anything else. INDEX: [section, the setting's own words on the page (its heading or name, in
   English: V.t finds it there in the app's language), other words for it]. test/d29-admin.test.js checks each against
   the pages' code, so an entry can't outlive its setting. */
'use strict';
(function () {
  var INDEX = [
    ['overview', 'Watching now', V.t('who is watching now using online viewer stream kick remove stop somebody ban banned blocked address')],
    ['overview', 'Providers', V.t('account expires expiry ends subscription renew connections in use status')],
    ['overview', 'Test the connection', V.t('speed test slow buffering stutter internet fast stuttering freezes picture stops')],
    ['overview', 'Server', V.t('version memory uptime ffmpeg node address running')],
    ['stats', 'Watching at once', V.t('too many streams limit busiest connections turned away full all in use connection')],
    ['stats', 'How streams reached viewers', V.t('direct converted through server statistics plays hours')],
    ['stats', 'Time to start', V.t('slow start loading long wait how long starts slowly slower faster quicker forever spinner')],
    ['stats', 'Data sent by this server', V.t('bandwidth upload traffic gigabytes')],
    ['errors', 'Error reports', V.t('did not play failed why problem crash broken bug complaint reported froze film movie episode last night went wrong error freezes frozen no sound black screen')],
    ['health', 'Failing', V.t('channel does not work down dead black screen failing')],
    ['health', 'Providers', V.t('check channels scan again test every channel provider down')],
    ['health', 'Background checks and settings', V.t('scan night check automatically may be down mark skip')],
    ['lists', 'Lists', V.t('playlist m3u xtream provider portal account sign-in password username address refresh fetch order delete remove first again login which')],
    ['lists', 'Add a list', V.t('new playlist provider m3u xtream portal jellyfin plex folder')],
    ['channels', 'Channels', V.t('missing channel rename number logo hide move order merge wrong name find')],
    ['channels', 'Parental lock', V.t('lock channel pin category adults children block forgot change')],
    ['guides', 'TV guides', V.t('epg xmltv listings programme schedule wrong empty guide')],
    ['guides', 'Add a guide', V.t('new epg address listings xmltv schedules direct')],
    ['findguides', 'Find guides and logos', V.t('missing guide no listings logo picture channel')],
    ['guides', 'Days of listings to keep ahead', V.t('epg days future week')],
    ['guides', 'Refresh every (hours)', V.t('guide update how often')],
    ['guides', 'Channels with no guide', V.t('blank empty guide')],
    ['guides', 'Event channels', V.t('pay per view ppv sport events empty hide')],
    ['categories', 'Use smarter categories', V.t('group genre netflix sort tidy')],
    ['categories', 'Keep the providers’ categories too', V.t('original groups')],
    ['categories', 'Your rules', V.t('rename merge hide category group combine')],
    ['categories', 'Tidy category names', V.t('clean capitals category names ugly')],
    ['categories', 'Holidays', V.t('christmas halloween season')],
    ['mychannels', 'Your own 24/7 channels', V.t('make a channel marathon own station loop')],
    ['playback', 'How streams reach the viewer', V.t('direct through server vpn address route')],
    ['playback', 'Switch to a working copy quickly', V.t('slow start other copy backup fails faster')],
    ['playback', 'Get ready when a title’s page opens', V.t('start faster slow wait ahead prepare')],
    ['playback', 'Phones held upright: the video on top, its page below', V.t('phone portrait upright')],
    ['playback', 'Movies and Series by list, for everyone', V.t('filter source provider')],
    ['playback', 'Conversion (ffmpeg)', V.t('transcode convert mkv hevc processor cpu')],
    ['playback', 'Hardware encoder', V.t('gpu graphics card nvidia intel quick sync transcode')],
    ['playback', 'Start conversions quickly', V.t('start faster slow wait convert console tv')],
    ['playback', 'Software speed', V.t('convert faster processor picture quality')],
    ['playback', 'Highest resolution when converting', V.t('quality 1080p 720p 4k transcode')],
    ['playback', 'Most conversions at once (0 = no limit)', V.t('transcode limit busy processor')],
    ['playback', 'What’s switched on', V.t('turn off feature hide menu simple switch')],
    ['playback', 'Messages', V.t('chat turn off')],
    ['playback', 'Watch parties', V.t('watch together turn off')],
    ['playback', 'Downloads', V.t('offline save turn off')],
    ['playback', 'Trailers', V.t('turn off')],
    ['playback', 'Multiview', V.t('several channels at once turn off')],
    ['playback', 'Find intros and end credits by themselves (from the episodes’ sound, mostly while they’re watched)', V.t('skip intro credits')],
    ['player', 'Player layout', V.t('buttons player controls arrange move tap to pause')],
    ['dvr', 'Who can record', V.t('recording record dvr allow')],
    ['dvr', 'Storage', V.t('recordings disk space folder full')],
    ['dvr', 'Keep recordings for', V.t('delete old recordings')],
    ['server-downloads', 'Server downloads', V.t('save film to disk library folder download')],
    ['content', 'Default languages', V.t('wrong language english french foreign titles missing spanish german italian portuguese dutch arabic only')],
    ['content', 'Adult content', V.t('porn 18+ adult hide block')],
    ['content', 'Hidden categories', V.t('hide group category missing show again')],
    ['content', 'Copies that play something else', V.t('wrong film plays another copy hidden show again')],
    ['recs', 'TMDB key', V.t('posters plots api key movie database')],
    ['recs', 'Use TMDB’s titles', V.t('names of films rename')],
    ['recs', 'Language of titles and plots', V.t('translate description language')],
    ['recs', 'MDBList key', V.t('imdb rotten tomatoes ratings score')],
    ['recs', 'Corrected matches', V.t('wrong film poster wrong details match')],
    ['recs', 'Episode details', V.t('episode titles plot missing')],
    ['recs', 'Page extras', V.t('cast photos reviews fetch ahead')],
    ['profiles', 'Profiles', V.t('person family add remove who child kids pin limits age forgot change block')],
    ['profiles', 'Add a profile', V.t('new person family child')],
    ['profiles', 'Guest', V.t('visitor friend')],
    ['profiles', 'Only the admin can add profiles', V.t('children make profile')],
    ['security', 'Site password', V.t('change password sign in login')],
    ['security', 'Wrong site passwords', V.t('guess guessing hack break in attempts tried failed sign in block address')],
    ['security', 'Signed-in devices', V.t('sign out phone tv lost device log out')],
    ['security', 'Addresses this server answers to', V.t('domain host name not allowed')],
    ['security', 'Time zone', V.t('clock wrong time hour guide')],
    ['security', 'Setting up', V.t('setup guide again start wizard')],
    ['network', 'Proxies', V.t('vpn proxy socks address')],
    ['network', 'Stream relay', V.t('relay server vps')],
    ['network', 'Direct playback from an https address', V.t('https certificate secure away from home')],
    ['outputs', 'A login for IPTV apps (Xtream Codes)', V.t('tivimate smarters other app login')],
    ['outputs', 'A TV tuner for Plex, Jellyfin and Emby (HDHomeRun)', V.t('tuner plex jellyfin emby')],
    ['integrations', 'Subtitles found online', V.t('subdl subtitles key captions')],
    ['integrations', 'Backup: OpenSubtitles.com', V.t('opensubtitles subtitles key')],
    ['integrations', 'Subtitles made from the sound', V.t('whisper captions speech')],
    ['api', 'API keys', V.t('home assistant automation key')],
    ['api', 'Webhooks', V.t('home assistant automation notify notification notifications email message')],
    ['brand', 'Brand', V.t('name logo colour title icon app called')],
    ['apps', 'Backups', V.t('back up restore save everything copy download put back undo export import move moving another new computer folder disk nas usb external')],
    ['apps', 'Updates', V.t('update version upgrade restart server new')],
    ['apps', 'Use the combined list in other apps', V.t('vlc kodi m3u playlist address export')]
  ];
  V.adminIndex = INDEX;

  // ---------------------------------------------------------------- what matches
  var SMALL = {};
  ('the a an so this that very too me we any there takes take want si trop très tout my is are how do does did i to for of what why in on it not and or can cant t s le la les l un une des de du d mon ma mes est comment pourquoi je pas ne et ou au aux en sur dans ce cette il elle').split(' ').forEach(function (w) { SMALL[w] = 1; });
  /** A letter wrong, missing, too many or two swapped, in the start of a word. */
  var near = function (w, q) {
    if (q.length < 4 || w.charAt(0) !== q.charAt(0)) return false;
    for (var n = q.length - 1; n <= q.length + 1; n++) {
      var a = w.slice(0, n), i = 0, j = 0;
      while (i < a.length && a.charAt(i) === q.charAt(i)) i++;
      while (j < a.length - i && j < q.length - i && a.charAt(a.length - 1 - j) === q.charAt(q.length - 1 - j)) j++;
      if (a.length - i - j <= 1 && q.length - i - j <= 1) return true;
      if (a.length === q.length && a.length - i - j === 2 && a.charAt(i) === q.charAt(i + 1) && a.charAt(i + 1) === q.charAt(i)) return true;
    }
    return false;
  };
  /** How well an entry answers what's typed: name counts most, then the other words for it; every word typed must count somewhere. */
  V.adminMatch = function (name, words, q) {
    var all = V.norm(q).split(' ').filter(Boolean), qs = all.filter(function (w, i) { return !SMALL[w] || (all.length === 1 && i === 0); });
    if (!qs.length) return 0;
    var N = V.norm(name).split(' '), W = V.norm(words).split(' '), sum = 0;
    var hit = 0;
    qs.forEach(function (w) {
      var best = 0;
      N.forEach(function (x, i) { if (x === w) best = Math.max(best, 10); else if (x.indexOf(w) === 0) best = Math.max(best, 8); else if (w.length > 4 && w.indexOf(x) === 0 && x.length > 3) best = Math.max(best, 6); else if (near(x, w)) best = Math.max(best, 4); if (best && !i) best += 0.5; });
      W.forEach(function (x) { if (x === w) best = Math.max(best, 7); else if (x.indexOf(w) === 0) best = Math.max(best, 5); else if (w.length > 4 && w.indexOf(x) === 0 && x.length > 3) best = Math.max(best, 4.5); else if (near(x, w)) best = Math.max(best, 2.5); });
      if (best) hit++;
      sum += best;
    });
    // (Nearly all of a longer question is enough: "why did the football not play last night".)
    return hit === qs.length ? sum / qs.length + 10 : qs.length > 2 && hit >= qs.length / 2 ? sum / qs.length : 0;
  };

  var go = function (tab, at) { return function () { V.adminGo(tab, at); }; };
  var sections = function () {
    var out = {};
    V.$$('#view .adm-nav .adm-l').forEach(function (a) { out[a.getAttribute('href').replace(/^#\/admin\//, '')] = a.textContent; });
    if (out.guides) out.findguides = out.guides;
    return out;
  };
  /** What's found for q: [{ n: name, s: where or what, ic, go }], the best first. */
  V.adminSearch = function (q) {
    var secs = sections(), A = S.admin || {}, out = [];
    var add = function (n, words, s, ic, run, plus) { var sc = V.adminMatch(n, words, q); if (sc) out.push({ n: n, s: s, ic: ic, go: run, sc: sc + (plus || 0) }); };
    Object.keys(secs).forEach(function (id) { if (id !== 'findguides') add(secs[id], '', V.t('Section'), 'menu', go(id), 1); });
    INDEX.forEach(function (x) {
      if (!secs[x[0]]) return;
      var n = V.t(x[1]);
      if (n === secs[x[0]]) { out.forEach(function (o) { if (o.n === n) o.had = 1; }); if (out.some(function (o) { return o.n === n && o.had; })) return; add(n, x[2], V.t('Section'), 'menu', go(x[0]), 0.5); return; }
      add(n.replace(/\s*\((?:compar|0 =).*$/, ''), x[2] + ' ' + secs[x[0]], secs[x[0]], 'gear', go(x[0], x[1]));
    });
    if (S.profile && S.profile.admin) {
      (A.lists || []).forEach(function (l) { add(l.name, V.t('list provider'), V.t('List') + ' · ' + V.adminListState(l).label, 'list', go('lists', '@' + l.id), 2); });
      (A.profiles || []).forEach(function (p) { add(p.name, V.t('profile person'), V.t('Profile'), 'user', go('profiles', '@' + p.id), 2); });
      if (V.routes.viewing) add(V.t('Who watched how much'), V.t('who watched what watch time hours history statistics how long viewing household'), V.t('The household, by week, month or year'), 'chart', function () { V.router.go('#/viewing/week?who=house'); });
      if (V.routes.children && (A.profiles || []).some(function (p) { return p.kids; })) add(V.t('Children'), V.t('screen time bedtime limit how long watched block child kids'), V.t('What they watch, how long, and what to block'), 'smile', function () { V.router.go('#/children'); });
    }
    out.sort(function (a, b) { return b.sc - a.sc; });
    var top = out.length ? out[0].sc : 0;
    return out.filter(function (x) { return x.sc > top * 0.45; }).slice(0, 8);
  };

  // ---------------------------------------------------------------- going there
  var want = null;
  /** Opens a section, at a setting: its words on the page in English, or '@id' for a list's or a profile's row. */
  V.adminGo = function (tab, at) {
    want = at ? { tab: tab, at: at, t: Date.now() } : null;
    var h = '#/admin/' + tab;
    if (location.hash.split('?')[0] === h) { if (want) V.adminArrive(tab, V.$('#view .admin-body')); return; }
    V.router.go(h);
  };
  var text = function (el) { return (el.getAttribute('data-fold') || (el.firstChild && el.firstChild.nodeType === 3 && el.firstChild.nodeValue.trim()) || el.textContent).trim(); };
  V.adminArrive = function (tab, body) {
    if (!want || want.tab !== tab || Date.now() - want.t > 15000 || !body) return;
    var w = want, n = 0;
    want = null;
    var find = function () {
      var el;
      if (w.at.charAt(0) === '@') el = V.$$('[data-id]', body).filter(function (x) { return x.getAttribute('data-id') === w.at.slice(1); })[0];
      else { var t = V.t(w.at); el = V.$$('h2, h3, h4, b, label > span, .switch > span, .field > span, summary, button, .btn', body).filter(function (x) { return text(x) === t || x.textContent.trim() === t; })[0]; }
      if (!el) return false;
      if (V.adminUnfold) V.adminUnfold(el);
      var row = w.at.charAt(0) === '@' ? el : el.closest('label, .field') || (/^H[234]$/.test(el.tagName) || el.closest('h2') ? el.closest('section, details') : 0) || el;
      if (row.tagName === 'LI') { var dt = V.$('details', row); if (dt) dt.open = true; }
      row.scrollIntoView({ block: row.offsetHeight > window.innerHeight * 0.7 ? 'start' : 'center' });
      if (row.offsetHeight > window.innerHeight * 0.7) window.scrollBy(0, -((V.$('#topbar') || {}).offsetHeight || 60) - 12);
      row.classList.add('pal-flash');
      setTimeout(function () { row.classList.remove('pal-flash'); }, 1800);
      // (Not into a box to type in on a phone: its keyboard would cover what was looked for.)
      var c = el.matches('button, summary, .btn') ? el : V.$('.fold-b, input, select, button, summary, a[href]', row);
      if (c && !(V.device.touch && !V.tvMode && c.matches('input:not([type=checkbox]):not([type=radio]), textarea'))) try { c.focus({ preventScroll: true }); } catch (e) {}
      return true;
    };
    (function again() { if (!body.isConnected || find() || ++n > 50) return; setTimeout(again, 120); })();
  };

  // ---------------------------------------------------------------- the box
  /** The search over a list of sections (nav). done: called when something was chosen (the phone's sheet closes). */
  V.adminFindBox = function (nav, done) {
    if (V.$('.af', nav)) return;
    var box = document.createElement('div');
    box.className = 'af';
    box.innerHTML = '<div class="af-box">' + V.icon('search') + '<input type="search" class="af-q" placeholder="' + V.t('Find a setting') + '" aria-label="' + V.t('Find a setting') + '" autocomplete="off" spellcheck="false" enterkeyhint="go"></div><div class="af-list" aria-live="polite"></div>';
    nav.insertBefore(box, nav.firstChild);
    var q = V.$('.af-q', box), list = V.$('.af-list', box), found = [];
    var draw = function () {
      var t = q.value.trim();
      nav.classList.toggle('af-on', !!t);
      if (!t) { list.innerHTML = ''; found = []; return; }
      found = V.adminSearch(t);
      var chan = V.t('Look for “{q}” in the channels', { q: t });
      list.innerHTML = found.map(function (x, i) { return '<button type="button" class="af-r" data-i="' + i + '">' + V.icon(x.ic) + '<span><b>' + V.esc(x.n) + '</b><small>' + V.esc(x.s) + '</small></span></button>'; }).join('') +
        '<button type="button" class="af-r af-ch" data-i="-1">' + V.icon('tv') + '<span><b>' + V.esc(chan) + '</b></span></button>';
    };
    var pick = function (i) {
      var x = found[i], t = q.value.trim();
      if (V.crumb) V.crumb('admin', 'find ' + t);
      if (done) done();
      q.value = ''; draw();
      if (x) x.go(); else V.router.go('#/admin/channels?q=' + encodeURIComponent(t));
    };
    q.addEventListener('input', draw);
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && q.value.trim()) { e.preventDefault(); pick(found.length ? 0 : -1); }
      else if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); q.value = ''; draw(); }
      else if (e.key === 'ArrowDown' && !V.tvMode) { var f = V.$('.af-r', list); if (f) { e.preventDefault(); e.stopPropagation(); f.focus(); } }
    });
    list.addEventListener('keydown', function (e) {
      if (V.tvMode || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      var all = V.$$('.af-r', list), i = all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      e.preventDefault(); e.stopPropagation(); // (the app's own arrow keys would move on by one more)
      if (i < 0) q.focus(); else if (all[i]) all[i].focus();
    });
    list.addEventListener('click', function (e) { var b = e.target.closest('.af-r'); if (b) pick(+b.dataset.i); });
  };
})();
