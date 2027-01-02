/* The settings a person makes for themselves: the list of them all (V.settingsList), what each one does when it's
   changed, and the dialogs for a PIN and the like. The page that draws the list, its parts and its search is
   settingsnav.js; the quick launcher (palette.js) and the Search page find the same list. */
'use strict';
(function () {
  var pf = function () { return (S.data && S.data.prefs) || {}; };
  var boot = function () { return S.boot || {}; }; // (none when the app opened without a connection, on its downloads)
  var SCALES = [[0.9, V.t('Small')], [1, V.t('Normal')], [1.15, V.t('Large')], [1.3, V.t('Extra large')], [1.5, V.t('Huge')]];

  // ------------------------------------------------------------ languages to choose from
  /** "No preference", then the ones used here (the household's, this person's, this device's), then all the others. */
  var langOpts = function () {
    var all = (boot().languages || []).map(function (l) { return [l.code, l.name]; }), p = pf(), pr = S.profile || {};
    var near = (S.settings.defaultLangs || []).concat(Array.isArray(pr.langs) ? pr.langs : [], [p.audioLang, p.subLang, V.langChosen() || 'en', String(navigator.language || '').slice(0, 2).toLowerCase()]);
    var first = all.filter(function (l) { return near.indexOf(l[0]) >= 0; });
    var out = [['', V.t('No preference')]].concat(first);
    return first.length && all.length > 12 ? out.concat([[null, V.t('All languages')]], all.filter(function (l) { return near.indexOf(l[0]) < 0; })) : out.concat(all.filter(function (l) { return near.indexOf(l[0]) < 0; }));
  };
  var langsNow = function () {
    var pr = S.profile || {}, l = Array.isArray(pr.langs) ? pr.langs : null;
    return (l || S.settings.defaultLangs || []).map(V.langShown).join(', ') || V.t('All languages');
  };

  // ------------------------------------------------------------ the list
  /**
   * Everything that can be set, in the order it's shown: { cat (its part of Settings: settingsnav.js), id, kind, l (its
   * name), d (a few words, only where the name doesn't say it), w (everyday words it's found by; those before "|" are
   * its own names: the Search page finds it by them too), v (what it's set to now, when the control doesn't show it),
   * more (under "More"), … }. What doesn't apply — to this device, a guest, a child, or switched off by the admin — is
   * left out. kind: 'sw' (on/off) · 'pick' (opts: [value, name]) · 'step' (smaller/bigger) · 'go' (a page: href) · 'act'
   * (does something: a) · 'fold' (opens under it: open()) · 'text' · 'html'.
   */
  V.settingsList = function () {
    var p = pf(), pr = S.profile || {}, guest = !!pr.guest, tv = !!V.tvMode, R = [];
    var off = function (a) { return !!(V.areaOff && V.areaOff(a)); };
    var add = function (cat, id, kind, l, o) { o.cat = cat; o.id = id; o.kind = kind; o.l = l; if (!o.off) R.push(o); };
    var sw = function (cat, k, l, o) { o.attr = o.attr || 'data-pref="' + k + '"'; if (o.on === undefined) o.on = !!p[k]; add(cat, k, 'sw', l, o); };
    var pick = function (cat, k, l, opts, cur, o) { o.attr = o.attr || 'data-pref-sel="' + k + '"'; o.opts = opts; o.cur = cur; add(cat, k, 'pick', l, o); };
    var slowNote = V.lite() ? V.t('Off here unless you turn it on: it can slow this device down') : '';

    // ---- You
    add('you', 'profile', 'html', V.t('Name and picture'), { off: guest, w: V.t('rename avatar photo | change my name picture profile face icon'), html: profileHtml, foc: '[data-name]' });
    add('you', 'pin', 'act', V.t('PIN'), { off: guest, a: 'pin', v: pr.hasPin ? V.t('On') : V.tc('a PIN', 'None'), d: V.t('Asked for before this profile opens'), w: V.t('pin password | lock code protect security forgot remove change') });
    add('you', 'langs', 'fold', V.t('Languages you watch in'), { off: guest, open: langsHtml, v: langsNow(), w: V.t('language languages | movies channels in english french spanish foreign hide other not in my') });
    add('you', 'likes', 'fold', V.t('What you like'), { off: guest, open: likesHtml, v: (pr.interests || []).map(function (g) { return V.t(g); }).join(', ') || V.t('Nothing chosen'), w: V.t('| genres kinds taste interests suggestions recommendations comedy action') });
    add('you', 'follow', 'go', V.t('Teams you follow'), { off: guest || off('follow') || !(V.routes && V.routes.follow), href: '#/follow', d: V.t('Their games on Home, with reminders'), w: V.t('teams | sport sports football game match league competition') });
    sw('you', 'presence', V.t('Let others here see what I’m watching'), { off: guest, w: V.t('privacy | hide what i watch who can see private secret others family household') });
    add('you', 'history', 'go', V.t('Watch history'), { off: guest, href: '#/mine/history', v: p.historyPaused ? V.t('Paused') : '', w: V.t('history | clear delete forget pause what i watched seen privacy') });
    add('you', 'viewing', 'go', V.t('Your viewing'), { off: guest || off('viewing'), href: '#/viewing', d: V.t('Time watched, favourites, your year'), w: V.t('| statistics hours how much time watched week month year') });
    add('you', 'children', 'go', V.t('Children'), { off: !(pr.admin && (boot().profiles || []).some(function (x) { return x.kids; })), href: '#/children', d: V.t('How long, and what they can watch'), w: V.t('parental kids | child limit bedtime screen time block age lock control') });
    add('you', 'profiles', 'go', V.t('Everyone’s profiles'), { off: !pr.admin, href: '#/admin/profiles', d: V.t('Names, PINs, ages, a new profile'), w: V.t('profiles | edit someone else add new child profile forgot their pin reset rename') });
    add('you', 'remove', 'act', V.t('Remove my profile'), { off: guest || pr.admin || pr.kids, a: 'delete', more: true, danger: true, last: true, d: V.t('Deletes your history, lists and settings'), w: V.t('| delete my profile account close') });

    // ---- Look
    add('look', 'theme', 'html', V.t('Colours'), { html: themesHtml, foc: '.theme.on', v: themeName(), w: V.t('theme look colours | dark light white black mode background bright day night') });
    add('look', 'uiScale', 'step', V.t('Text size'), { of: SCALES, cur: +p.uiScale || 1, w: V.t('text size font | bigger larger smaller letters writing zoom read see glasses big tiny') });
    sw('look', 'kidSimple', V.t('Simple pages for children'), { off: !pr.kids, on: !!(V.kidMode && V.kidMode()), d: V.t('Big pictures, and nothing to set'), w: V.t('| kids child easy') });
    pick('look', 'tvMode', V.t('TV mode'), [['auto', V.t('Automatic')], ['on', V.t('On')], ['off', V.t('Off')]], p.tvMode || 'auto', { d: V.t('Bigger, and made for a remote'), w: V.t('tv mode | big screen television remote layout') });
    sw('look', 'movingBg', V.t('Moving background'), { more: true, on: V.movingBg(), d: slowNote, w: V.t('| animated colours drifting slow') });
    sw('look', 'bannerTrailer', V.t('Trailer in Home’s banner'), { more: true, off: off('trailers') || !V.bannerTrailerOn, on: !!(V.bannerTrailerOn && V.bannerTrailerOn()), d: V.t('Without sound, a few seconds after Home opens'), w: V.t('| video plays by itself top autoplay preview') });
    pick('look', 'idleScreen', V.t('Idle screen'), [['', V.t('Automatic')], ['off', V.t('Never')]].concat([5, 10, 20, 30].map(function (n) { return [String(n), V.t('After {n} minutes', { n: n })]; })), p.idleScreen || '', { more: true, d: V.t('Big pictures and the time when nothing has been pressed for a while. Automatic: after 10 minutes, on a TV.'), w: V.t('screensaver | pictures clock burn in standby') });
    sw('look', 'reduceMotion', V.t('Reduce motion'), { more: true, d: V.t('Fewer animations'), w: V.t('animations | movement dizzy sick slow') });

    // ---- Subtitles and sound
    var st = p.subStyle || {}, C = V.subChoices();
    pick('subs', 'subsMode', V.t('Subtitles'), [['off', V.t('Off')], ['foreign', V.t('When it’s in another language')], ['always', V.t('Always on')]], p.subsMode || (p.subsDefault ? 'always' : 'off'), { w: V.t('subtitles captions cc | closed always text words bottom deaf hearing') });
    pick('subs', 'subLang', V.t('Subtitle language'), langOpts(), p.subLang || '', { w: V.t('subtitle language | captions english french spanish') });
    add('subs', 'subSize', 'step', V.t('Subtitle size'), { pre: subPreview, of: C.size, cur: +st.size || 100, w: V.t('subtitle size subtitle style | captions bigger larger smaller letters read see huge') });
    pick('subs', 'audioLang', V.t('Spoken language'), langOpts(), p.audioLang || '', { d: V.t('Used when there’s a choice'), w: V.t('audio language dub | dubbed sound voice voices speak spoken english french spanish original wrong') });
    sw('subs', 'clearDialogue', V.t('Clear dialogue'), { off: !(V.soundFx && V.soundFx.supported), d: V.t('Voices louder than the rest'), w: V.t('| hear voices speech quiet loud mumble volume sound') });
    sw('subs', 'nightMode', V.t('Night mode'), { off: !(V.soundFx && V.soundFx.supported), d: V.t('Loud parts quieter'), w: V.t('| explosions loud quiet volume sound sleeping neighbours') });
    sw('subs', 'autoFetchSubs', V.t('Fetch subtitles automatically'), { off: !(S.settings.subtitles || S.settings.opensubtitles), d: V.t('When a movie or episode has none in your language'), w: V.t('| find missing download online no subtitles') });
    [['color', V.t('Subtitle colour'), V.t('| white yellow text')], ['bg', V.t('Subtitle background'), V.t('| black box behind')], ['edge', V.t('Subtitle edge'), V.t('| outline shadow')], ['font', V.t('Subtitle letters'), V.t('| font typeface')]].forEach(function (x) {
      pick('subs', 'sub-' + x[0], x[1], C[x[0]], st[x[0]], { more: true, attr: 'data-substyle="' + x[0] + '"', w: x[2] });
    });
    add('subs', 'subReset', 'act', V.t('Back to the usual look'), { more: true, last: true, a: 'subreset', w: V.t('| reset default undo') });

    // ---- Playing
    sw('play', 'autoplayNext', V.t('Play the next episode automatically'), { w: V.t('autoplay | auto play by itself continue keeps playing stop following episode') });
    sw('play', 'autoSkipIntro', V.t('Skip intros automatically'), { w: V.t('skip intro | opening titles theme song beginning') });
    sw('play', 'autoSkipCredits', V.t('Skip end credits automatically'), { w: V.t('skip credits | ending titles end') });
    var adsLeft = Object.keys(p.adsOff || {}).length;
    sw('play', 'adBreaks', V.t('Mute commercials on live TV'), { off: off('adbreaks'), d: V.t('With a countdown, and the channel small in a corner. Works once a channel’s logo is known, and not on every channel.'), w: V.t('commercials ads | adverts advertising breaks sound off mute countdown skip') });
    add('play', 'adsOff', 'act', V.t('Channels whose commercials are left as they are'), { off: off('adbreaks') || !adsLeft || p.adBreaks === false, a: 'adsoff', v: V.num(adsLeft), d: V.t('Press to have them muted there again'), w: V.t('| commercials ads channel turned off again') });
    sw('play', 'phoneDock', V.t('Held upright: video on top'), { off: !(V.device.touch && !tv), on: !!(V.dockWanted && V.dockWanted()), w: V.t('| portrait full screen small phone rotate turn') });
    pick('play', 'quality', V.t('Quality'), [['auto', V.t('Automatic')]].concat(['1080', '720', '480', '360'].map(function (q) { return [q, V.t('Up to {size}', { size: q + 'p' })]; })), String(p.quality || 'auto'), { d: V.t('Automatic: the best your connection can take'), w: V.t('quality resolution | hd 4k 1080p 720p blurry picture bad fuzzy sharp') });
    var saver = p.dataSaver === true || p.dataSaver === 'on' ? 'on' : p.dataSaver === 'away' ? 'away' : 'off';
    pick('play', 'dataSaver', V.t('Data saver'), [['off', V.t('Off')], ['on', V.t('Always on')], ['away', V.t('Away from home')]], saver, { d: V.t('A smaller picture, less loaded ahead') + (saver === 'away' ? ' · ' + (V.dataSaver() ? V.t('saving now') : V.t('at home now, not saving')) : ''), w: V.t('data saver | mobile phone plan gigabytes use less internet outside roaming') });
    var secs = (V.SKIP_CHOICES || []).map(function (n) { return [n, V.t('{n} seconds', { n: n })]; });
    pick('play', 'skipBack', V.t('Skip back'), secs, V.skipLen('back'), { more: true, attr: 'data-pref-num="skipBack"', w: V.t('| rewind seconds jump 10 30 button') });
    pick('play', 'skipFwd', V.t('Skip forward'), secs, V.skipLen('fwd'), { more: true, attr: 'data-pref-num="skipFwd"', w: V.t('| fast forward seconds jump 10 30 button') });
    sw('play', 'stillWatching', V.t('Ask “Are you still watching?”'), { more: true, d: V.t('After an hour and a half of episodes, or 4 hours of live TV, with nobody touching anything'), w: V.t('still watching | asking stop stops by itself pauses asleep') });
    pick('play', 'bufferSize', V.t('Buffer'), [['normal', V.tc('buffer', 'Normal')], ['large', V.t('Large')], ['xlarge', V.t('Extra large')]], V.tune.bufKind(), { more: true, attr: 'data-ls-sel="bufferSize"', d: V.t('More: fewer pauses, a few seconds more behind live. On this device.'), w: V.t('buffer buffering | stutter stops loading pauses freezing lag spinning slow') });
    pick('play', 'rewindMin', V.t('Rewind live TV'), [[0, V.t('Off')], [5, V.t('Up to 5 minutes')], [15, V.t('Up to 15 minutes')], [30, V.t('Up to 30 minutes')]], V.ls.get('rewindMin', 15), { more: true, attr: 'data-ls-sel="rewindMin"', d: V.t('Uses this device’s memory'), w: V.t('| pause live go back timeshift') });

    // ---- Notifications
    sw('notifications', 'newEpisodeAlerts', V.t('New episodes'), { off: guest, d: V.t('Of series you watch, in My List, or with the bell on'), w: V.t('notifications alerts | bell tell me new episode') });
    sw('notifications', 'wishlistAlerts', V.t('Wishlist arrivals'), { off: guest || off('wishlist'), w: V.t('| wishlist arrives added wanted alert') });
    pick('notifications', 'reminderAction', V.t('When a reminder starts'), [['note', V.t('Show a note')], ['switch', V.t('Switch to the channel')]], p.reminderAction || 'note', { off: guest, w: V.t('reminder | remind programme starts change channel') });
    // (3.4.0: it said "Also when the app isn't open", and none comes then: it's the open app that shows them, from behind. And on a
    // plain-http address the browser was blamed, which has no such switch there.)
    var noNotes = !window.isSecureContext && !!window.Notification && Notification.permission !== 'granted';
    add('notifications', 'notif', 'act', V.t('While another app or tab is in front'), { off: guest || !window.Notification, a: 'notif', d: noNotes ? V.t('Needs a secure (https) address') : V.t('On this device, as long as the app is open behind it'), v: !window.Notification ? '' : noNotes ? V.t('Not here') : Notification.permission === 'granted' ? V.t('On') : Notification.permission === 'denied' ? V.t('Blocked by the browser') : V.t('Off'), w: V.t('| push phone browser allow popup') });
    var due = ((S.data && S.data.reminders) || []).filter(function (x) { return x.s > Date.now(); }).length;
    add('notifications', 'reminders', 'go', V.t('Your reminders'), { off: guest || !(V.routes && V.routes.onlater), href: '#/onlater', v: due ? V.num(due) : V.tc('reminders', 'None'), w: V.t('reminders | remind me set programme match later') });
    add('notifications', 'alerts', 'go', V.t('New for you'), { off: guest, href: '#/messages/alerts', d: V.t('What has come in so far'), w: V.t('| messages updates seen list') });

    // ---- TV and remote
    add('remote', 'phoneremote', tv ? 'act' : 'go', tv ? V.t('Use your phone as a remote') : V.t('Use this as a remote'), { off: tv && !V.phoneRemoteDialog, a: 'phoneremote', href: '#/remote', d: tv ? V.t('Play, pause, channels and volume, from the phone') : V.t('For a TV or computer that has the app open'), w: V.t('remote phone remote | control tv lost batteries typing') });
    add('remote', 'pair', 'act', tv ? V.t('Sign in another TV') : V.t('Sign in a TV'), { off: guest, a: 'pair', d: V.t('Type the code the TV shows, no password'), w: V.t('sign in tv pair | new television log in code connect add device login') });
    add('remote', 'remotekeys', 'fold', V.t('What the buttons do'), { open: function () { return V.remoteKeysHtml ? V.remoteKeysHtml() : ''; }, off: !V.remoteKeysHtml, v: V.remoteKeysNow ? V.remoteKeysNow() : '', d: tv ? V.t('Coloured, number and media buttons of the remote') : V.t('Of the remote and the keyboard'), w: V.t('remote buttons keys | coloured red green yellow blue mapping number shortcut') });
    add('remote', 'keys', 'act', V.t('Keyboard & remote shortcuts'), { a: 'keys', w: V.t('keyboard shortcuts | keys help list') });

    // ---- This device
    add('device', 'onOpen', 'pick', V.t('When the app opens'), { attr: 'data-ls-sel="onOpen"', opts: V.openChoices(), cur: V.openChosen(), w: V.t('start page | first open launch begin channel home startup straight to live tv guide') });
    sw('device', 'askProfile', V.t('Ask who’s watching each time'), { attr: 'data-askprofile', on: !!V.ls.get('askProfile', false), w: V.t('who’s watching | who is watching profile choose start every time pick person') });
    var ui = boot().uiLangs || [];
    pick('device', 'uilang', V.t('Language of the app'), [['', V.t('Automatic')]].concat(ui.map(function (l) { return [l.code, l.name]; })), V.langChosen(), { off: ui.length < 2, attr: 'data-uilang', d: V.t('The app opens again in it'), w: V.t('app language | french english menus buttons words translate français') });
    add('device', 'devname', 'text', V.t('Name of this device'), { attr: 'data-devname', cur: V.device.name, max: 40, d: V.t('Shown when you use “Play on…”'), w: V.t('device name | rename tv phone computer') });
    // (An iPhone or iPad has no button for it a page could press: how it's done there. 3.4.0)
    var byHand = V.device.ios && !navigator.standalone;
    add('device', 'install', 'act', V.t('Install as an app'), { off: !V.installPrompt && !byHand, a: 'install', d: byHand ? V.t('An icon on the home screen, and the whole screen for the app') : '', w: V.t('install app | home screen icon download desktop') });
    add('device', 'tvserver', 'act', V.t('The server this app opens'), { off: !(window.TvApp && window.TvApp.changeServer), a: 'tvserver', v: location.host, d: V.t('Another address: here, or by holding Back on the remote'), w: V.t('| change server address tv app') });
    add('device', 'litecat', 'sw', V.t('Load the light catalogue'), { more: true, attr: 'data-litecat', on: V.liteCatalog(), d: V.t('Loads quicker and uses less memory. On by itself on TVs and games consoles.'), w: V.t('| slow memory crash faster old tv console') });
    add('device', 'devices', 'go', V.t('Devices signed in'), { off: !pr.admin, href: '#/admin/security', d: V.t('See them all, and sign one out'), w: V.t('devices | lost phone old tv log out sign out others who is signed in') });
    add('device', 'signout', 'act', V.t('Sign out of this device'), { last: true, a: 'signout', d: V.t('You’ll need the site password to come back'), w: V.t('sign out log out | logout leave') });

    // ---- Help
    // (3.2.0: filled in once it's on the page — V.failedFill, problem.js —, and away when everything played.)
    add('help', 'failed', 'html', V.t('Didn’t play lately'), { plain: true, html: function () { return '<div class="st-failed" data-failed></div>'; }, w: V.t('| why did this not play wouldn’t start failed error message what happened again') });
    add('help', 'speedtest', 'act', V.t('Test my connection'), { off: !V.speedTest, a: 'speedtest', d: V.t('Stops, stutters or looks blurry? See what this device can take.'), w: V.t('connection | speed test slow buffering stutter lag freezing stops wifi internet why not play loading') });
    add('help', 'report', 'act', V.t('Report a problem'), { a: 'report', d: V.t('Won’t play, no sound, wrong movie: tell whoever looks after this'), w: V.t('report problem help | broken not working error wrong bug complain admin won’t play movie channel episode') });
    add('help', 'health', 'go', V.t('Channels that don’t work'), { off: !(V.canManage && V.canManage()), href: '#/admin/health', d: V.t('What failed when it was last tried'), w: V.t('| broken failing dead offline check') });
    add('help', 'direct', 'fold', V.t('Play straight from the provider'), { off: !V.directHelperBody || !V.directHelperBody(), open: V.directHelperBody, v: V.directHelper && V.directHelper() ? V.t('On') : '', d: V.t('A small browser helper for the few providers that block web players'), w: V.t('direct streaming | helper extension blocked') });
    add('help', 'mixed', 'fold', V.t('http streams'), { off: !V.mixedBody || !V.mixedBody(), open: V.mixedBody, w: V.t('| insecure content https blocked') });
    add('help', 'about', 'html', V.t('About'), { html: aboutHtml, plain: true, w: V.t('version | tmdb') });
    return R;
  };
  var themeName = function () { var on = themeOn(); if (on === 'auto') return V.t('Match my device'); var t = V.themeList().filter(function (x) { return x.id === on; })[0]; return t ? V.t(t.name) : ''; };
  // (The look that's applied: with "a choice of looks" off, a theme no longer offered is drawn as Midnight — mark that.)
  var themeOn = function () { var t = pf().theme; return t !== 'auto' && V.areaOff && V.areaOff('themes') && V.BASIC_THEMES.indexOf(t) < 0 ? 'midnight' : t; };

  // ------------------------------------------------------------ the ones that are more than one control
  function profileHtml() {
    var pr = S.profile;
    return '<div class="st-me"><button class="pf-av-btn" data-a="avatar" aria-label="' + V.t('Change picture') + '">' + V.avatar(pr.avatar, 'xl') + '<span class="pf-av-edit">' + V.icon('edit') + '</span></button>' +
      '<label class="field grow"><span>' + V.t('Name') + '</span><input class="input" data-name value="' + V.esc(pr.name) + '" maxlength="24" autocomplete="off"></label></div>' +
      (pr.kids ? '<p class="note">' + V.icon('shield') + ' ' + V.t('This is a kids profile. The admin decides what it can watch.') + '</p>' : '');
  }
  function langsHtml() {
    var pr = S.profile, langs = Array.isArray(pr.langs) ? pr.langs : null, unknown = typeof pr.unknownLang === 'boolean' ? pr.unknownLang : S.settings.showUnknownLang;
    var def = (S.settings.defaultLangs || []).map(V.langShown).join(', ') || V.t('all languages');
    return '<p class="dim">' + V.t('Only movies, series and channels in these languages are shown.') + '</p>' +
      '<label class="check"><input type="radio" name="lmode" value="default"' + (!langs ? ' checked' : '') + '><span>' + V.t('The same as everyone here: {languages}', { languages: V.esc(def) }) + '</span></label><label class="check"><input type="radio" name="lmode" value="own"' + (langs ? ' checked' : '') + '><span>' + V.t('Choose my own') + '</span></label>' +
      '<div class="lang-pick lp-short"' + (langs ? '' : ' hidden') + '>' + V.langChecks(langs || S.settings.defaultLangs) + '</div>' +
      '<div class="lang-find"><button type="button" class="btn sm" data-lp-add>' + V.icon('plus') + ' ' + V.t('Add a language') + '</button><input type="search" class="input" data-lp-q placeholder="' + V.t('Find a language') + '" aria-label="' + V.t('Find a language') + '" hidden></div>' +
      '<label class="check"><input type="checkbox" data-unknown' + (unknown ? ' checked' : '') + '><span>' + V.t('Also show things whose language isn’t known') + '</span></label>' +
      '<div class="btn-row"><button class="btn primary" data-a="langs">' + V.t('Save languages') + '</button></div>';
  }
  function likesHtml() {
    var has = S.profile.interests || [];
    return '<div class="chips">' + V.interestsFor(S.profile.kids, has).map(function (g) { return '<label class="chip-check"><input type="checkbox" data-interest value="' + g + '"' + (has.indexOf(g) >= 0 ? ' checked' : '') + '><span>' + V.t(g) + '</span></label>'; }).join('') + '</div>';
  }
  // (The main few looks, then all of them.)
  var MAIN = ['midnight', 'classic', 'cinema', 'oled', 'light', 'contrast', 'auto'];
  function themesHtml() {
    var on = themeOn(), all = V.themeList(), cut = 0;
    var one = function (id, name, pic) { var more = MAIN.indexOf(id) < 0 && id !== on; if (more) cut++; return '<button class="theme' + (id === on ? ' on' : '') + (more ? ' th-more' : '') + '" data-theme="' + id + '" aria-pressed="' + (id === on) + '">' + pic + '<span>' + V.esc(V.t(name)) + '</span></button>'; };
    var h = all.map(function (t) { return one(t.id, t.name, V.themePreview(t)); }).join('') + one('auto', 'Match my device', '<div class="tp auto-tp"></div>');
    return '<div class="themes">' + h + '</div>' + (cut ? '<button type="button" class="btn th-all">' + V.icon('palette') + ' ' + V.t('All {n} looks', { n: all.length + 1 }) + '</button>' : '');
  }
  function subPreview() { return '<div class="sub-preview st-pre" aria-hidden="true"><span style="' + V.esc(V.subCss(pf().subStyle || {})) + '">' + V.t('This is how subtitles will look.') + '</span></div>'; }
  function aboutHtml() {
    return (!window.isSecureContext ? '<p class="note">' + V.icon('info') + ' ' + V.t('This address isn’t https, so installing as an app, in-app downloads and Chromecast aren’t available here. See the README for https.') + '</p>' : '') +
      '<p class="dim small">' + V.esc((S.settings.brand || {}).name) + ' · ' + V.t('version {version}', { version: V.esc(S.settings.version) }) + '</p>' +
      (S.settings.tmdb ? '<p class="dim small tmdb-credit">' + V.t('Data and images from {tmdb}.', { tmdb: V.TMDB_LOGO }) + ' ' + V.t('This product uses the TMDB API but is not endorsed or certified by TMDB.') + '</p>' : '');
  }

  // ------------------------------------------------------------ found by everyday words
  // (What's around the words that count: "how do I make the subtitles bigger" is "subtitles bigger".)
  var FILL = /^(how|do|does|did|can|could|i|we|the|a|an|my|me|to|of|in|on|for|is|it|its|be|at|and|or|please|want|make|makes|change|set|setting|settings|choose|turn|put|get|with|this|that|when|cant|dont|doesnt|wont|t|s|too|so|very|off|up|down|who|what|comment|trop|pas|plus|je|le|la|les|un|une|des|de|du|mon|ma|mes|est|et|ou|en|au|aux|sur|pour|mettre|changer|veux|peux|faire)$/;
  /** The settings that go with what's typed, the best first: every word has to be found; if none has them all, those with the most (with `every`: at most one missing, of three or more). */
  V.settingsFind = function (raw, list, every) {
    list = list || V.settingsList();
    var all = V.norm(raw).split(' ').filter(Boolean), q = all.filter(function (w) { return !FILL.test(w); });
    if (!q.length) q = all;
    if (!q.length) return [];
    list.forEach(function (e) {
      if (e._n) return;
      var w = String(e.w || '').split('|');
      e._n = [e.l, w[0], w[1] || '', (e.d || '') + ' ' + (V.settingsPart ? V.settingsPart(e.cat) : '')].map(function (x) { return ' ' + V.norm(x) + ' '; });
      e._w = V.norm(w.join(' ')).split(' ');
      if (V.palette) e._p = V.palette.prep(e.l);
    });
    // (Only a word nothing here has is taken for one spelled wrong.)
    var odd = q.filter(function (w) { return w.length > 3 && V.palette && !list.some(function (e) { return e._n.some(function (t) { return t.indexOf(' ' + w) >= 0; }); }); });
    var hit = function (e) {
      var n = 0, s = 0;
      q.forEach(function (w) {
        var best = 0;
        for (var i = 0; i < 4 && !best; i++) {
          var t = e._n[i];
          if (t.indexOf(' ' + w + ' ') >= 0) best = [10, 9, 6, 3][i];
          else if (t.indexOf(' ' + w) >= 0) best = [8, 7, 5, 2][i];
        }
        // (A typo: near a word of its name, or of what it's called.)
        if (!best && odd.indexOf(w) >= 0) best = V.palette.scoreOf(e._p, w) >= 40 || e._w.some(function (x) { return x.charAt(0) === w.charAt(0) && V.palette.dist(x, w, w.length > 6 ? 2 : 1) <= (w.length > 6 ? 2 : 1); }) ? 2 : 0;
        if (best) { n++; s += best; }
      });
      // ("screen time" as it stands, before "screen" here and "time" there.)
      if (n > 1 && e._n.some(function (t) { return t.indexOf(' ' + q.join(' ') + ' ') >= 0 || t.indexOf(' ' + all.join(' ') + ' ') >= 0; })) s += 8;
      return n ? { e: e, n: n, s: s + (e.more ? 0 : 1) } : null;
    };
    var got = list.map(hit).filter(Boolean), most = every && !(q.length > 2 && !got.some(function (x) { return x.n === q.length; })) ? q.length : every ? q.length - 1 : got.reduce(function (m, x) { return Math.max(m, x.n); }, 0);
    return got.filter(function (x) { return x.n === most; }).map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return b.s - a.s || a.i - b.i; }).map(function (x) { return x.e; });
  };

  // ------------------------------------------------------------ what each one does
  /** The changes and presses of the page (view). page: { redraw(id): that one drawn again, all(): all of it }. */
  V.settingsBind = function (view, page) {
    // A Save button is off while its change is on the way (so it isn't sent twice).
    var busy = function (b, p) { b.disabled = true; return p.catch(V.fail).then(function () { b.disabled = false; }); };
    var interestSeq = 0; // (the latest interests save)
    var rowOf = function (t) { var r = t.closest('[data-row]'); return r ? r.getAttribute('data-row') : ''; };
    var saveName = function (t) {
      var nm = t.value.trim();
      if (!nm) { t.value = S.profile.name || ''; return; } // (an emptied box isn't saved: the name it still has)
      if (nm === S.profile.name) return;
      V.put('/api/me', { name: nm }).then(function (p) { S.profile = p; V.renderShell(); t.value = p.name; V.toast(V.t('Name saved')); }).catch(V.fail);
    };
    var saveDevice = function (t) {
      var n = t.value.trim();
      if (!n) { t.value = V.device.name; return; }
      if (n === V.device.name) return;
      V.ls.set('deviceName', n); V.device.name = n; V.rt.connect(); V.toast(V.t('Device name saved'));
    };
    // Enter in a name box saves it, like leaving it.
    view.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches('[data-name], [data-devname]')) { e.preventDefault(); if (e.target.hasAttribute('data-name')) saveName(e.target); else saveDevice(e.target); }
    });
    view.addEventListener('change', function (e) {
      var t = e.target, id = rowOf(t), k, v;
      if (t.hasAttribute('data-name')) return saveName(t);
      if (t.hasAttribute('data-devname')) return saveDevice(t);
      if (t.hasAttribute('data-uilang')) {
        // (The page is loaded again in that language. A way back, in the words it had, for who can't read the new ones.)
        V.ls.session('langWas', { c: V.langChosen(), undo: V.t('Undo') });
        V.setLang(t.value); return;
      }
      if (t.hasAttribute('data-askprofile')) { V.ls.set('askProfile', t.checked); return; }
      // (The light catalogue: this device only. Loaded again straight away the new way.)
      if (t.hasAttribute('data-litecat')) { try { V.ls.set('catLite', t.checked ? '1' : '0'); V.ls.set('catLoads', '0'); } catch (x) {} V.toast(t.checked ? V.t('Light catalogue on — loading it now.') : V.t('Full catalogue — loading it now.')); V.loadCatalog(true).then(function () { V.renderShell(); }).catch(V.fail); return; }
      if (t.hasAttribute('data-substyle')) { subStyle(t.getAttribute('data-substyle'), t.value); return; }
      if ((k = t.getAttribute('data-pref'))) {
        // (Playing in its corner: the sound changes there too.)
        if ((k === 'clearDialogue' || k === 'nightMode') && V.player && V.player.it && V.player.setSoundFx) V.player.setSoundFx(k, t.checked); else V.setPref(k, t.checked);
        if (k === 'kidSimple') V.renderShell();
        if (k === 'reduceMotion' || k === 'movingBg') V.applyLook();
        if (k === 'presence' && V.rt && V.rt.connect && !t.checked) { /* (told with the next thing played) */ }
        return;
      }
      if ((k = t.getAttribute('data-pref-num'))) { V.setPref(k, +t.value); return; }
      if ((k = t.getAttribute('data-pref-sel'))) {
        v = t.value;
        if (k === 'dataSaver') v = v === 'on' ? true : v === 'away' ? 'away' : false;
        V.setPref(k, v);
        if (k === 'tvMode') { V.applyLook(); V.settingsGo(id); } // (another page for a remote: drawn again)
        if (k === 'dataSaver') page.redraw(id);
        return;
      }
      if (t.name === 'lmode') { V.$('.lang-pick', view).hidden = t.value !== 'own'; return; }
      if (t.hasAttribute('data-interest')) {
        var iq = ++interestSeq;
        V.put('/api/me', { interests: V.$$('[data-interest]:checked', view).map(function (x) { return x.value; }) }).then(function (p) { if (iq === interestSeq && p && p.id) { S.profile = p; page.value('likes'); } }).catch(V.fail); // (only the latest answer: they can come back out of order)
      }
    });
    var subStyle = function (k, v) {
      var st = Object.assign({}, pf().subStyle); st[k] = v; V.setPref('subStyle', st);
      V.$$('.st-pre span', view).forEach(function (x) { x.style.cssText = V.subCss(st); });
    };
    /** Smaller (-1) or bigger (1): text, subtitles. What it's now is in the middle; the page or the example shows it. */
    var step = function (b) {
      var id = rowOf(b), by = +b.getAttribute('data-by'), of = id === 'uiScale' ? SCALES : V.subChoices().size, cur = id === 'uiScale' ? +pf().uiScale || 1 : +(pf().subStyle || {}).size || 100, at = 0;
      of.forEach(function (o, i) { if (Math.abs(o[0] - cur) < Math.abs(of[at][0] - cur)) at = i; });
      var to = of[Math.max(0, Math.min(of.length - 1, at + by))];
      if (id === 'uiScale') { V.setPref('uiScale', to[0]); V.applyLook(); } else subStyle('size', to[0]);
      var row = b.closest('[data-row]');
      V.$('.st-v', row).textContent = to[1];
      V.$$('[data-by]', row).forEach(function (x) { var end = +x.getAttribute('data-by') < 0 ? to === of[0] : to === of[of.length - 1]; if (end) x.setAttribute('aria-disabled', 'true'); else x.removeAttribute('aria-disabled'); });
      if (id === 'uiScale' && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); // (everything on the page has moved)
    };
    view.addEventListener('click', function (e) {
      var th = e.target.closest('button[data-theme]'); // (the page itself carries data-theme too)
      if (th) {
        var to = th.getAttribute('data-theme');
        V.setPref('theme', to); V.ls.set('theme', to); V.applyTheme(to);
        V.$$('button[data-theme]', view).forEach(function (x) { x.classList.toggle('on', x === th); x.setAttribute('aria-pressed', x === th); });
        return;
      }
      var all = e.target.closest('.th-all');
      if (all) { var box = all.previousSibling; box.classList.add('show-all'); all.parentNode.removeChild(all); var f = V.$('.th-more', box); if (f) f.focus(); return; }
      var add = e.target.closest('[data-lp-add]');
      if (add) {
        var lp = V.$('.lang-pick', view), lq = V.$('[data-lp-q]', view);
        lp.classList.remove('lp-short'); V.$$('details', lp).forEach(function (d) { d.open = true; }); add.hidden = true; lq.hidden = false; lq.focus();
        return;
      }
      var sb = e.target.closest('[data-by]');
      if (sb) return step(sb);
      var b = e.target.closest('[data-a]');
      if (!b) return;
      var a = b.getAttribute('data-a');
      if (a === 'avatar') V.avatarPicker(S.profile.avatar, { upload: true }).then(function (i) {
        if (i === null || i === undefined) return;
        var req = typeof i === 'object' && i.upload ? V.put('/api/me/avatar', { image: i.upload }) : V.put('/api/me', { avatar: i });
        req.then(function (p) { S.profile = p; V.renderShell(); page.redraw('profile'); V.toast(V.t('Picture updated')); }).catch(V.fail);
      });
      else if (a === 'pin') {
        var after = function (ok) { if (ok) page.redraw('pin'); };
        if (S.profile.hasPin && !S.profile.admin && !S.profile.manager) V.menu(b, [{ label: V.t('Change PIN'), icon: 'lock', fn: function () { V.changePin().then(after); } }, { label: V.t('Remove PIN'), icon: 'unlock', fn: function () { V.removePin().then(after); } }]);
        else V.changePin().then(after);
      }
      else if (a === 'langs') {
        var own = V.$('[name=lmode]:checked', view).value === 'own';
        var picked = V.$$('.lang-pick input:checked', view).map(function (x) { return x.value; });
        if (own && !picked.length) { V.toast(V.t('Pick at least one language, or use the default'), { error: true }); return; }
        busy(b, V.put('/api/me', { langs: own ? picked : null, unknownLang: V.$('[data-unknown]', view).checked }).then(function (p) { S.profile = p; page.value('langs'); V.toast(V.t('Languages saved — reloading the catalogue. A language nobody here had before takes a few minutes to appear.'), { ms: 7000 }); return V.loadCatalog(); }).then(function () { V.renderShell(); }));
      }
      else if (a === 'adsoff') { V.setPref('adsOff', {}); V.toast(V.t('Commercials are muted on every channel again')); V.router.refresh(); }
      else if (a === 'subreset') {
        var was = Object.assign({}, pf().subStyle), look = function (s) { V.setPref('subStyle', s); page.all('subReset'); };
        look({ size: 100, color: '#ffffff', bg: 'rgba(0,0,0,0.6)', edge: 'shadow', font: 'sans', pos: 0 });
        V.toast(V.t('Subtitles look as they did at first'), { action: { label: V.t('Undo'), fn: function () { look(was); } } });
      }
      else if (a === 'notif' && !window.isSecureContext && Notification.permission !== 'granted') V.toast(V.t('Needs a secure (https) address'), { error: true });
      else if (a === 'notif') { var asked = false, done = function () { if (asked) return; asked = true; page.redraw('notif'); if (Notification.permission === 'denied') V.toast(V.t('Notifications are blocked in this browser'), { error: true }); }; /* (a browser can answer both ways: drawn once) */ try { var rp = Notification.requestPermission(done); if (rp && rp.then) rp.then(done, done); } catch (e1) { done(); } }
      else if (a === 'tvserver') { try { window.TvApp.changeServer(); } catch (e2) {} }
      else if (a === 'install' && !V.installPrompt) V.dialog({ title: V.t('Install as an app'), body: '<ol class="steps"><li>' + V.t('Press <b>Share</b> in the browser’s bar (in newer versions it’s behind <b>…</b>).') + '</li><li>' + V.t('Choose <b>Add to Home Screen</b>.') + '</li><li>' + V.t('Open it from there: the site password may be asked for once more.') + '</li></ol>', actions: [{ label: V.t('Close'), primary: true }] });
      else if (a === 'install' && V.installPrompt) { V.installPrompt.prompt(); V.installPrompt = null; page.all('devname'); } // (its prompt can be used only once: the button went on doing nothing)
      else if (a === 'keys') V.shortcutsHelp();
      else if (a === 'pair') V.pairDialog();
      else if (a === 'phoneremote' && V.phoneRemoteDialog) V.phoneRemoteDialog();
      else if (a === 'speedtest') V.speedTest();
      else if (a === 'report') V.reportProblem();
      else if (a === 'signout') V.signOut();
      else if (a === 'mixedhelp') V.mixedHelp();
      else if (a === 'delete') {
        // (3.4.0: the PIN on the number pad, as everywhere: a TV's remote can't type in a box.)
        var gone = function (pin) { return V.del('/api/me', { pin: pin }).then(function () { V.leaveProfile(); }); };
        var sure = function (error) { return V.pinPad(S.profile, error, { title: V.t('Your PIN, to remove your profile') }).then(function (pin) { return pin ? gone(pin).catch(function (e) { if (e.status === 403 || e.status === 429) return sure(e.message); V.fail(e); }) : null; }); };
        if (S.profile.hasPin) sure(); else V.confirm(V.t('Remove your profile? Your history, lists and settings are deleted.'), { ok: V.t('Remove'), danger: true }).then(function (ok) { if (ok) gone('').catch(V.fail); });
      }
    });
    view.addEventListener('input', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-lp-q')) return;
      var t = e.target.value.trim().toLowerCase();
      V.$$('.lang-pick label', view).forEach(function (l) { l.hidden = !!t && l.textContent.toLowerCase().indexOf(t) < 0; });
    });
  };
  /** Whether this browser lets the providers' plain-http streams through (Help → http streams, once it's opened). */
  V.mixedCheck = function (view) {
    var ms = V.$('.mixed-state', view), hit = null;
    if (!ms) return;
    // (Addresses on this machine are always allowed, so they say nothing: use a provider's.)
    for (var mi = 0; mi < S.items.length && !hit; mi++) if (/^http:/i.test(S.items[mi].u || '') && !/^http:\/\/(localhost|127\.|\[::1\])/i.test(S.items[mi].u)) hit = S.items[mi].u;
    if (!hit) ms.textContent = V.t('None of the streams here use plain http.');
    else V.mixedOk(hit).then(function (ok) { ms.innerHTML = ok ? V.icon('check', 'tiny ok') + ' ' + V.t('Allowed in this browser — http streams play straight from the provider.') : V.icon('info', 'tiny') + ' ' + V.t('Not allowed in this browser yet, so http streams play through the server.'); });
  };
  // The app has been opened again in another language: a way back, in the words it had.
  var off = V.on('route', function () {
    var was = V.ls.session('langWas');
    if (off) off();
    if (!was || typeof was !== 'object') return;
    V.ls.session('langWas', 0);
    V.toast(V.t('The app is in this language now'), { ms: 15000, action: { label: was.undo, fn: function () { V.setLang(was.c); } } });
  });
})();

/** A PIN for this profile, or another one: the one it has, the new one, and that again, each on the number pad. → true once it's saved. */
V.changePin = function () {
  var pr = S.profile, cur = '';
  var ask = function (title, error) { return V.pinPad(pr, error, { title: title }); };
  var fresh = function (error) {
    return ask(V.t('New PIN (4–8 digits)'), error).then(function (n) {
      if (n === null) return false;
      return ask(V.t('The new PIN again')).then(function (r) {
        if (r === null) return false;
        if (r !== n) return fresh(V.t('The two PINs don’t match'));
        return V.put('/api/me', { pin: n, currentPin: cur }).then(function (p) { S.profile = p; V.toast(V.t('PIN saved')); return true; });
      });
    });
  };
  // (The PIN it has is asked for first, but only checked with the new one: a wrong one starts again.)
  var start = function (error) {
    return (pr.hasPin ? ask(V.t('Current PIN'), error) : Promise.resolve('')).then(function (c) {
      if (c === null) return false;
      cur = c;
      return fresh().catch(function (e) { if (pr.hasPin && e && (e.status === 403 || e.status === 401)) return start(e.message); V.fail(e); return false; });
    });
  };
  return start();
};
/** Taking it away: with the PIN it has. → true once it's gone. */
V.removePin = function (error) {
  return V.pinPad(S.profile, error, { title: V.t('Enter your current PIN to remove it') }).then(function (cur) {
    if (cur === null) return false;
    return V.put('/api/me', { pin: '', currentPin: cur }).then(function (p) { S.profile = p; V.toast(V.t('PIN removed')); return true; }, function (e) { if (e && (e.status === 403 || e.status === 401)) return V.removePin(e.message); V.fail(e); return false; });
  });
};

V.shortcutsHelp = function () { V.keyHelp('all'); };

/**
 * A device that's slow to draw: TVs and games consoles (a PlayStation's browser above all), and the smallest phones
 * and computers (2 processor cores or 2 GB or less). They get no poster animations and no moving background unless
 * it's turned on (web/js/motion.js, web/css/p27.css).
 */
V.lite = function () {
  var n = navigator.hardwareConcurrency || 0, m = navigator.deviceMemory || 0;
  return !!V.device.tv || (n > 0 && n <= 2) || (m > 0 && m <= 2);
};
/** The moving background: on unless turned off — and on a slow device, off unless turned on. */
V.movingBg = function () { var pf = (S.data && S.data.prefs) || {}; return pf.movingBg === true || (pf.movingBg !== false && !V.lite()); };

/** The size this browser writes at (its own setting: 16, or up to twice that for someone who asked for big text), which the
 *  app's Text size goes on from. It was always 16 here, whatever the browser had been told. */
V.browserFont = function () {
  var r = document.documentElement, was = r.style.fontSize, n = 16;
  r.style.fontSize = '';
  try { n = parseFloat(getComputedStyle(r).fontSize) || 16; } catch (e) {}
  r.style.fontSize = was;
  return Math.max(16, Math.min(32, n));
};

V.applyLook = function () {
  var pf = (S.data && S.data.prefs) || {};
  var r = document.documentElement;
  var tv = pf.tvMode === 'on' || (pf.tvMode !== 'off' && V.device.tv);
  // On a TV everything is drawn to the screen's width (1/80 of it: 24 px at 1920, as big as it looks on a computer
  // from arm's length, seen from the sofa); elsewhere 16 px. Text size scales either.
  var base = tv ? Math.max(16, Math.min(40, (window.innerWidth || 1280) / 80)) : V.browserFont();
  var size = Math.round(base * (+pf.uiScale || 1) * 100) / 100;
  r.style.fontSize = size + 'px';
  // (Text half as big again and more: what stands side by side goes under each other — html.big in web/css/p29.css.)
  r.classList.toggle('big', !tv && size >= 22);
  r.classList.toggle('tv-large', tv && (+pf.uiScale || 1) > 1.2); // (3.4.0: the player's buttons: web/css/playerui.css)
  r.classList.toggle('reduce-motion', !!pf.reduceMotion);
  r.classList.toggle('bg-still', !V.movingBg()); // (Settings → Look → Moving background: web/css/p27.css)
  // Lite: a device that's slow to draw (V.lite) — no poster animations (web/js/motion.js).
  r.classList.toggle('lite', V.lite());
  r.classList.toggle('tv', tv);
  V.tvMode = tv;
};
// (A TV browser that changes its window size — rarely — is drawn to the new width.)
window.addEventListener('resize', V.debounce(function () { if (V.tvMode && S.data) V.applyLook(); }, 300));

/**
 * Help → "Play straight from the provider". Desktop browsers only: phones, tablets and TVs have built-in players that
 * don't need the provider's permission, and extensions aren't available there anyway. ('' : not for this device.)
 */
V.directHelperBody = function () {
  var ua = navigator.userAgent;
  if (V.device.touch || V.device.tv || /Mobile|Android/i.test(ua) || S.settings.routing === 'server') return '';
  var chromium = /Chrome|Chromium|Edg\//.test(ua), firefox = /Firefox\//.test(ua);
  if (!chromium && !firefox) return '';
  if (V.directHelper()) return '<p>' + V.icon('check') + ' ' + V.t('The direct-streams helper is on. On this computer every channel plays straight from the provider.') + '</p>';
  var where = /Edg\//.test(ua) ? 'edge://extensions' : /OPR\//.test(ua) ? 'opera://extensions' : /Brave/.test(ua) ? 'brave://extensions' : 'chrome://extensions';
  return '<p class="dim">' + V.t('Most channels already play straight from the provider. A few providers block web players; on this computer those go through the server instead. A tiny browser helper makes those direct too. It only lets this site read the streams it asks for, and doesn’t touch any other website.') + '</p>' +
    (chromium ? '<ol class="steps"><li><a class="btn sm" href="/api/direct-helper.zip" download>' + V.icon('download') + ' ' + V.t('Download the helper') + '</a> ' + V.t('and unzip it.') + '</li><li>' + V.t('Open <code>{address}</code> and turn on <b>Developer mode</b>.', { address: where }) + '</li><li>' + V.t('Click <b>Load unpacked</b> and choose the unzipped folder.') + '</li><li>' + V.t('Reload this page.') + '</li></ol><p class="dim small">' + V.t('Leave the folder where it is and Developer mode on: the browser runs the helper from there, and switches it off without either.') + '</p>'
      : '<p class="dim small">' + V.t('Firefox can only load it until the next restart: <a href="/api/direct-helper.zip" download>download it</a>, unzip, then open <code>about:debugging</code> → This Firefox → Load Temporary Add-on → pick <code>manifest.json</code>. Chrome and Edge keep it permanently.') + '</p>');
};

/** On an https address: whether this browser plays the providers' plain-http streams directly, and how to let it. */
V.mixedBody = function () {
  if (location.protocol !== 'https:' || S.settings.routing === 'server') return '';
  var how = V.mixedHowTo();
  return '<p class="dim">' + V.t('This site is https. Streams sent over plain http only play straight from the provider when this browser allows “insecure content” for this site; otherwise they go through the server.') + '</p>' +
    '<p class="mixed-state dim">' + V.icon('clock', 'tiny') + ' ' + V.t('Checking…') + '</p>' +
    (how ? '<button class="btn" data-a="mixedhelp">' + V.t('How to allow it in {browser}', { browser: how.browser }) + '</button>' : '');
};

/** TMDB's required attribution notice, with a link to them, shown wherever TMDB data is in use. */
V.TMDB_LOGO = '<a href="https://www.themoviedb.org/" target="_blank" rel="noopener">The Movie Database (TMDB)</a>';
