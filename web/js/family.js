/* Parents and children (3.2.0).
   - On a kids profile with the simple pages (kidshome.js): a short menu, for the profile and for a title, with
     "For grown-ups" for all the rest, behind a sum a small child can't do.
   - "Children" for the admin (profile menu, #/children): each child's day — watched, time left, more or no more — what
     they watched lately, with "Block" on each, what was chosen by hand, and what to look out for.
   - "On children's profiles" in every title's and channel's menu, for the admin.
   The server decides who may see what: lib/routes-p16.js, lib/forkids.js, lib/screentime.js. */
'use strict';
(function () {
  // ------------------------------------------------------------ the menu, and what's for grown-ups
  var asked = 0;
  /** A sum a small child can't do: so settings aren't changed by accident. (Not a lock: nothing a child mustn't get at is behind it.) */
  V.grownUps = function () {
    if (Date.now() - asked < 5 * 60e3) return Promise.resolve(true);
    var a = 6 + Math.floor(Math.random() * 4), b = 6 + Math.floor(Math.random() * 4), right = a * b, c = [right];
    [right + 10, right - 6, right + 7, right - 11, right + 3].forEach(function (x) { if (c.length < 4 && c.indexOf(x) < 0) c.push(x); });
    c.sort(function (x, y) { return x - y; });
    return V.dialog({
      title: V.t('For grown-ups'), cls: 'kid-sum',
      body: '<p class="kid-q">' + a + ' × ' + b + '</p><div class="kid-as">' + c.map(function (n) { return '<button type="button" class="btn lg" data-n="' + n + '">' + n + '</button>'; }).join('') + '</div>',
      onOpen: function (d, finish) { d.addEventListener('click', function (e) { var x = e.target.closest('[data-n]'); if (x) finish(+x.getAttribute('data-n') === right); }); },
    }).then(function (ok) { if (ok === true) { asked = Date.now(); return true; } return false; });
  };
  var myPicture = function () {
    V.avatarPicker(S.profile.avatar).then(function (i) {
      if (typeof i !== 'number') return;
      return V.put('/api/me', { avatar: i }).then(function () { return V.refreshMe(); }).then(function () { V.renderShell(); });
    }).catch(V.fail);
  };
  var menu = V.profileMenu;
  V.profileMenu = function (btn) {
    if (!V.kidMode()) return menu.apply(this, arguments);
    var self = this, args = arguments;
    V.menu(btn, [
      { header: S.profile.name },
      { label: V.t('My List & history'), icon: 'bookmark', fn: function () { V.router.go('#/mine'); } },
      S.settings.allowDownloads && !V.device.tv ? { label: V.t('Downloads'), icon: 'download', fn: function () { V.router.go('#/downloads'); } } : null,
      S.profile.guest ? null : { label: V.t('My picture'), icon: 'smile', fn: myPicture },
      { sep: true },
      { label: V.t('Switch profile'), icon: 'users', fn: function () { V.leaveProfile(); } },
      { label: V.t('For grown-ups'), icon: 'gear', hint: V.t('Settings and the rest'), fn: function () { V.grownUps().then(function (ok) { if (ok) setTimeout(function () { menu.apply(self, args); }, 60); }); } },
    ]);
  };
  // A card's menu (held down, right click, the remote's menu key): what a child has a use for.
  var itemMenu = V.itemMenu;
  V.itemMenu = function (anchor, it) {
    if (!V.kidMode()) return itemMenu.apply(this, arguments);
    var u = V.unit(it), live = it.t === 'live' || it.t === 'radio', list = live ? 'favs' : 'list', self = this, args = arguments, isIn = V.inList(list, u.k);
    V.menu(anchor, [
      { header: it.n },
      { label: V.t('Play'), icon: 'play', fn: function () { V.play(it); } },
      { label: isIn ? V.t('Remove from My List') : V.t('Add to My List'), icon: isIn ? 'check' : 'plus', fn: function () { V.toggle(list, u.k).then(function () { V.router.refresh(); }); } },
      { sep: true },
      { label: V.t('For grown-ups'), icon: 'gear', fn: function () { V.grownUps().then(function (ok) { if (ok) setTimeout(function () { itemMenu.apply(self, args); }, 60); }); } },
    ], { align: 'left' });
  };
  var shell = V.renderShell;
  V.renderShell = function () {
    shell.apply(this, arguments);
    var on = V.kidMode();
    document.body.classList.toggle('kid', on);
    if (!on) asked = 0;
    // (The sections with a picture each, for who can't read them yet.)
    var pics = { home: 'home', live: 'tv', movies: 'film', series: 'stack', mine: 'heart' };
    V.$$('#topbar .mainnav a[data-nav]').forEach(function (a) {
      var i = V.$('.kn-i', a), n = pics[a.getAttribute('data-nav')];
      if (on && n && !i) a.insertAdjacentHTML('afterbegin', V.icon(n, 'kn-i')); else if (!on && i) a.removeChild(i);
    });
  };

  // ------------------------------------------------------------ the admin: a title on children's profiles
  var hasKids = function () { return !!(S.boot && S.boot.profiles && S.boot.profiles.some(function (p) { return p.kids; })); };
  /** always ('yes'), never ('no'), or as the app works it out (''). Resolves to what it is now, or null. */
  var pick = function (k, want) {
    return V.api('/api/admin/children/pick', { body: { k: k, pick: want } }).then(function (r) {
      V.toast(want === 'yes' ? V.t('On children’s profiles from now on') : want === 'no' ? V.t('Not on children’s profiles any more') : r.on === 'none' ? V.t('As before: not on children’s profiles') : V.t('As before: on children’s profiles'));
      return r;
    }).catch(function (e) { V.fail(e); return null; });
  };
  V.kidsPick = function (it) {
    var u = V.unit(it);
    return V.api('/api/admin/children/title?k=' + encodeURIComponent(u.k)).then(function (r) {
      var say = r.on === 'none' ? V.t('It isn’t on children’s profiles now.') : r.on === 'all' ? V.t('It’s on children’s profiles now.') : V.t('It’s on some of the children’s profiles now.');
      return V.dialog({
        title: V.t('On children’s profiles'), cls: 'kid-pick',
        body: '<p><b>' + V.esc(u.n) + '</b></p><p class="dim">' + say + '</p><div class="kp-l" role="radiogroup" aria-label="' + V.t('On children’s profiles') + '">' +
          [['', V.t('Automatic'), V.t('By its age rating, and what’s known of it')], ['yes', V.t('Always'), V.t('Whatever its rating says')], ['no', V.t('Never'), '']].map(function (o) {
            return '<button type="button" class="kp-b" role="radio" aria-checked="' + (o[0] === r.pick) + '" data-p="' + o[0] + '"><span class="kp-o" aria-hidden="true"></span><span><b>' + o[1] + '</b>' + (o[2] ? '<small>' + o[2] + '</small>' : '') + '</span></button>';
          }).join('') + '</div>',
        onOpen: function (d, finish) { d.addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b) finish({ p: b.getAttribute('data-p') }); }); },
      }).then(function (x) { return x && x.p !== r.pick ? pick(u.k, x.p) : null; });
    }).catch(V.fail);
  };
  var extras = V.itemMenuExtras;
  V.itemMenuExtras = function (items, it, isCh) {
    if (extras) extras.apply(this, arguments);
    if (S.profile && S.profile.admin && hasKids() && /^(movie|show|episode|live)$/.test(it.t)) items.push({ label: V.t('On children’s profiles…'), icon: 'smile', fn: function () { V.kidsPick(it); } });
    // (3.4.0: the parental lock on a film, a series or a channel from its menu. The server kept to one on a film, but no page could set it.)
    var u = V.unit(it);
    if (S.profile && S.profile.admin && /^(movie|show|live)$/.test(u.t)) items.push({ label: u.lk ? V.t('Take the parental lock off') : V.t('Lock with the parental PIN'), icon: u.lk ? 'unlock' : 'lock', fn: function () { lockIt(u); } });
  };
  var lockIt = function (u) {
    if (!u.lk && !S.settings.parentalPin) return V.toast(V.t('Set a parental PIN first: Admin → Channels → Parental lock.'), { action: { label: V.t('Open'), fn: function () { V.router.go('#/admin/channels'); } } });
    return V.api('/api/admin/locks/toggle', { body: { kind: 'key', value: u.k, on: !u.lk } }).then(function (r) {
      if (u.lk && (r.groups || []).some(function (g) { return g.toLowerCase() === String(u.g).toLowerCase(); })) return V.toast(V.t('All of “{g}” is locked: Admin → Channels.', { g: u.g }), { ms: 7000 });
      V.toast(u.lk ? V.t('“{n}” isn’t locked any more.', { n: u.n }) : V.t('“{n}” asks for the parental PIN from now on.', { n: u.n }), { ms: 6000 });
    }).catch(V.fail);
  };
  // The admin's own menu: "Children" above Admin.
  var realMenu = V.profileMenu;
  V.profileMenu = function (btn) {
    if (!S.profile || !S.profile.admin || !hasKids()) return realMenu.apply(this, arguments);
    var m = V.menu;
    V.menu = function (b, items, o) {
      V.menu = m;
      var at = items.map(function (x) { return x && x.label; }).indexOf(V.t('Admin'));
      if (at >= 0) items = items.slice(0, at).concat([{ label: V.t('Children'), icon: 'smile', hint: V.t('What they watch, and how long'), fn: function () { V.router.go('#/children'); } }], items.slice(at));
      return m.call(V, b, items, o);
    };
    try { return realMenu.apply(this, arguments); } finally { V.menu = m; }
  };

  // Admin → Profiles: the way there too, where the limits are.
  if (V.onAdmin) V.onAdmin(function () { var tab = V.adminTabs.profiles; V.adminTabs.profiles = function (body) {
    tab.apply(this, arguments);
    if (S.profile && S.profile.admin && hasKids()) body.insertAdjacentHTML('afterbegin', '<p class="ch-link"><a class="btn" href="#/children">' + V.icon('smile') + ' ' + V.t('Children') + '</a> <span class="dim small">' + V.t('What they watch, how long, and what to block') + '</span></p>');
  }; });


  // Something a child was watching isn't there for them any more (a rating found out, a better idea of who it's for): the
  // admin is told once, with the way to allow it. Not one they blocked themselves.
  var looked = '';
  V.on('rt:connected', function () {
    if (!S.profile || !S.profile.admin || !hasKids() || looked === S.profile.id) return;
    looked = S.profile.id;
    setTimeout(function () {
      if (!S.profile || !S.profile.admin) return;
      V.api('/api/admin/children').then(function (x) {
        var told = V.ls.get('kidsOff') || [], off = [], who = {};
        x.children.forEach(function (c) { c.list.forEach(function (t) { if (!t.on && !t.pick && t.s > 300 && told.indexOf(t.k) < 0 && off.indexOf(t.k) < 0) { off.push(t.k); who[c.name] = 1; } }); });
        if (!off.length) return;
        V.ls.set('kidsOff', told.concat(off).slice(-300));
        V.toast(V.tn(off.length, '{name} watched {n} title that isn’t on children’s profiles any more.', '{name} watched {n} titles that aren’t on children’s profiles any more.', { name: Object.keys(who).join(', ') }), { ms: 15000, action: { label: V.t('See'), fn: function () { V.router.go('#/children'); } } });
      }).catch(function () {});
    }, 8000);
  });

  // ------------------------------------------------------------ the "Children" page
  var LIM = [[null, V.t('No limit')], [30, '30 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h']];
  var dur = function (s) { return V.screenTime.fmt(Math.max(1, s / 60)); };
  var when = function (at) {
    var a = new Date(at), b = new Date(), days = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
    return days <= 0 ? V.t('today') : days === 1 ? V.t('yesterday') : V.t('{n} days ago', { n: days });
  };
  var pic = function (x) { return '<span class="ch-pic">' + (x.i ? '<img src="' + V.esc(x.i) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : V.icon(x.t === 'live' ? 'tv' : 'film')) + '</span>'; };
  var mark = function (x) {
    if (x.gone) return '<button class="btn sm" data-pick="" data-k="' + V.esc(x.k) + '">' + V.t('Remove') + '</button>';
    return x.on ? '<button class="btn sm" data-pick="no" data-k="' + V.esc(x.k) + '" aria-label="' + V.esc(V.t('Block {name}', { name: x.n })) + '">' + V.t('Block') + '</button>' : '<button class="btn sm" data-pick="yes" data-k="' + V.esc(x.k) + '" aria-label="' + V.esc(V.t('Allow {name}', { name: x.n })) + '">' + V.t('Allow') + '</button>';
  };
  /** The day's limit, when it's the same every day (or there's none): one press. Otherwise what's set, in words. */
  var limits = function (c, x) {
    var r = x && x.rule, on = r && r.on, same = !on || r.mode === 'same', cur = on && same ? r.days[1].limit : null;
    if (!same) return '<p class="dim small">' + V.t('Different on school days and weekends') + '</p>';
    return '<div class="chips ch-lim" role="group" aria-label="' + V.t('TV a day') + '">' + LIM.map(function (l) { return '<button type="button" class="chip' + (l[0] === cur ? ' on' : '') + '" aria-pressed="' + (l[0] === cur) + '" data-lim="' + (l[0] === null ? '' : l[0]) + '" data-f="l' + l[0] + c.id + '">' + l[1] + '</button>'; }).join('') + '</div>';
  };
  var AGES = [[0, V.t('Little kids (G, TV-Y)')], [1, V.t('Kids (PG, TV-PG)')], [2, V.t('Teens (PG-13, TV-14)')]];
  var ages = function (c) {
    var cur = c.restrictions.maxCert === '' || c.restrictions.maxCert === undefined || c.restrictions.maxCert === null ? 3 : Number(c.restrictions.maxCert);
    return '<div class="chips ch-age" role="group" aria-label="' + V.t('Age limit') + '">' + AGES.map(function (a) { return '<button type="button" class="chip' + (a[0] === cur ? ' on' : '') + '" aria-pressed="' + (a[0] === cur) + '" data-age="' + a[0] + '" data-f="a' + a[0] + c.id + '">' + a[1] + '</button>'; }).join('') + '</div>';
  };
  V.route('children', function (view) {
    if (!S.profile.admin) { V.router.go('#/home', true); return; }
    view.innerHTML = V.pageHead(V.t('Children')) + '<div class="children"><div class="spinner"></div></div>';
    var box = V.$('.children', view), X = null, T = null, all = {};
    var load = function () {
      return Promise.all([V.api('/api/admin/children'), V.api('/api/admin/screentime').catch(function () { return { profiles: {} }; })]).then(function (r) { if (!box.isConnected) return; X = r[0]; T = r[1]; draw(); });
    };
    var draw = function () {
      X.kept = X.kept || [];
      var had = document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-f') : null;
      var html = '';
      if (!X.children.length) html = V.empty(V.t('No children’s profiles yet'), V.t('Add one under “Who’s watching?”, with “Kids profile” ticked.'), '<button class="btn primary" data-addkid>' + V.icon('plus') + ' ' + V.t('Add a profile') + '</button>');
      // (3.4.0: a child whose time is up goes on as a brother or sister who has some left, or no limit.)
      var timed = X.children.filter(function (c) { var t = T.profiles[c.id]; return t && t.state && t.state.limited; }), free = X.children.filter(function (c) { return !c.pin && timed.some(function (x) { return x !== c; }); });
      if (X.open.length || X.guest || free.length || X.kept.length || (X.children.length && X.anyoneAdds)) {
        html += '<div class="card-sec ch-note">' + V.icon('shield') + '<div>' + (X.open.length ? '<p>' + V.t('{names}: no PIN, so a child can open it from “Who’s watching?”.', { names: '<b>' + V.esc(X.open.join(', ')) + '</b>' }) + '</p>' : '') +
          X.kept.map(function (d) { return '<p>' + V.t('{device}, which {child} uses: the PIN of {names} is remembered there, so that profile opens without it.', { device: '<b>' + V.esc(d.name) + '</b>', child: V.esc(d.on), names: '<b>' + V.esc(d.who.join(', ')) + '</b>' }) + ' <button class="btn sm" data-askpin="' + V.esc(d.id) + '">' + V.t('Ask for it there') + '</button></p>'; }).join('') +
          (free.length ? '<p>' + V.t('{names}: no PIN, so another child can go on there once their own time is up.', { names: '<b>' + V.esc(free.map(function (c) { return c.name; }).join(', ')) + '</b>' }) + '</p>' : '') +
          (X.guest ? '<p>' + V.t('The Guest on “Who’s watching?” has no PIN, and isn’t limited to children’s titles.') + ' <button class="btn sm" data-gkids>' + V.t('Children’s titles only') + '</button></p>' : '') +
          (X.anyoneAdds ? '<p>' + V.t('Anyone here can add a profile that isn’t for children.') + ' <button class="btn sm" data-only>' + V.t('Only me') + '</button></p>' : '') + '</div></div>';
      }
      html += X.children.map(function (c) {
        var x = T.profiles[c.id], s = x && x.state, asks = (x && x.requests) || [];
        var used = Math.max(c.today, s && s.limited ? s.used * 60 : 0);
        return '<section class="card-sec ch-kid" data-id="' + V.esc(c.id) + '"><header>' + V.avatar(c.avatar, 'lg') + '<div class="grow"><h2>' + V.esc(c.name) + '</h2><p class="ch-now">' + (used ? V.t('{len} today', { len: dur(used) }) : V.t('Nothing watched today')) + (s && s.limited ? ' · ' + (s.blocked ? V.t('time’s up') : s.left !== null ? V.t('{len} left', { len: V.screenTime.fmt(s.left) }) : '') : '') + '</p>' +
          (c.now || []).map(function (n) { return '<p class="ch-live">' + V.icon('play') + ' ' + (n.n ? V.t('Now: <b>{title}</b> on {device}', { title: V.esc(n.n), device: V.esc(n.on) }) : V.t('Watching on {device}', { device: V.esc(n.on) })) + '</p>'; }).join('') + '</div></header>' +
          asks.map(function (q) { return '<div class="ch-ask" data-req="' + V.esc(q.id) + '">' + V.icon('bell') + '<span>' + V.t('Asked for <b>{fmtMin}</b> more', { fmtMin: V.screenTime.fmt(q.minutes) }) + (q.note ? ' — “' + V.esc(q.note) + '”' : '') + '</span><button class="btn sm primary" data-yes="' + q.minutes + '">' + V.t('Give') + '</button><button class="btn sm" data-nope>' + V.t('Not today') + '</button></div>'; }).join('') +
          '<h3>' + V.t('Age limit') + '</h3>' + ages(c) + '<h3>' + V.t('TV a day') + '</h3>' + limits(c, x) +
          '<div class="btn-row">' + (s && s.limited ? '<button class="btn sm" data-f="g15' + c.id + '" data-grant="15">+15 min</button><button class="btn sm" data-f="g30' + c.id + '" data-grant="30">+30 min</button>' : '') + (s && s.stopAt ? '<button class="btn sm" data-f="n' + c.id + '" data-normal>' + V.t('Back to normal') + '</button>' : '') + (s && s.stopped ? '<button class="btn sm" data-f="s' + c.id + '" data-normal>' + V.t('Back to normal') + '</button>' : '<button class="btn sm" data-f="s' + c.id + '" data-stop>' + V.icon('moon') + ' ' + V.t('No more today') + '</button>') + '<a class="btn sm ghost" href="#/admin/profiles">' + V.t('Bedtime, school days and more') + ' ' + V.icon('next') + '</a></div>' +
          '<h3>' + V.t('Watched lately') + '</h3>' + (c.list.length ? '<ul class="ch-list" role="list">' + rows(c.list.slice(0, all[c.id] ? 40 : 6)) + '</ul>' + (c.list.length > 6 && !all[c.id] ? '<button class="btn sm ghost" data-all>' + V.t('Show all') + ' (' + c.list.length + ')</button>' : '') : '<p class="dim">' + V.t('Nothing in the last two weeks.') + '</p>') + '</section>';
      }).join('');
      if (X.children.length) html += '<section class="card-sec"><h2>' + V.t('Chosen by hand') + '</h2><p class="dim">' + V.t('The menu of any film, series or channel has “On children’s profiles…”.') + '</p>' +
        (X.yes.length ? '<h3>' + V.t('Always') + '</h3><ul class="ch-list" role="list">' + hand(X.yes) + '</ul>' : '') + (X.no.length ? '<h3>' + V.t('Never') + '</h3><ul class="ch-list" role="list">' + hand(X.no) + '</ul>' : '') + '</section>';
      box.innerHTML = html;
      if (had) { var f = V.$('[data-f="' + had + '"]', box); if (f) f.focus({ preventScroll: true }); }
    };
    var line = function (x, sub, btn) { return '<li>' + (x.gone ? '<span class="ch-a">' : '<a class="ch-a" href="' + (x.t === 'live' ? '#/channel/' : '#/title/') + encodeURIComponent(x.k) + '">') + pic(x) + '<span class="ch-t"><b>' + V.esc(x.n) + '</b><small>' + sub + '</small></span>' + (x.gone ? '</span>' : '</a>') + btn + '</li>'; };
    var rows = function (l) { return l.map(function (x) { return line(x, [when(x.at), dur(x.s), x.ep ? 'S' + x.ep.s + ':E' + x.ep.e : '', x.on ? '' : '<em>' + V.t('not shown any more') + '</em>'].filter(Boolean).join(' · '), mark(x)); }).join(''); };
    var hand = function (l) { return l.map(function (x) { return line(x, V.esc(x.gone ? V.t('Not in the lists now') : [x.t === 'show' ? V.t('Series') : x.t === 'movie' ? V.t('Movie') : V.t('Channel'), x.y].filter(Boolean).join(' · ')), '<button class="btn sm" data-pick="" data-k="' + V.esc(x.k) + '">' + V.t('Undo') + '</button>'); }).join(''); };
    var busy = false;
    var go = function (p) { if (busy) return; busy = true; p().then(load, V.fail).then(function () { busy = false; }, function (e) { busy = false; V.fail(e); }); };
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'), sec = e.target.closest('[data-id]'), id = sec && sec.getAttribute('data-id');
      if (!b) return;
      if (b.hasAttribute('data-pick')) { go(function () { return pick(b.getAttribute('data-k'), b.getAttribute('data-pick')); }); }
      else if (b.hasAttribute('data-lim')) {
        var v = b.getAttribute('data-lim'), r = (T.profiles[id] || {}).rule, d = r && r.on && r.days[1] || {};
        // (The hours stay as they are: only how long.)
        go(function () { return V.put('/api/admin/screentime/' + encodeURIComponent(id), { rule: { on: v !== '' || !!(d.from || d.to), mode: 'same', tz: (r && r.tz) || '', finish: (r && r.finish) || 0, same: { limit: v === '' ? null : +v, from: d.from || '', to: d.to || '' } } }).then(function () { V.toast(V.t('Saved')); }); });
      }
      else if (b.hasAttribute('data-age')) {
        var ch = X.children.filter(function (c) { return c.id === id; })[0];
        go(function () { return V.put('/api/admin/profiles/' + encodeURIComponent(id), { restrictions: Object.assign({}, ch.restrictions, { maxCert: +b.getAttribute('data-age') }) }).then(function () { V.toast(V.t('Saved')); }); });
      }
      else if (b.hasAttribute('data-grant')) { var m = +b.getAttribute('data-grant'); go(function () { return V.api('/api/admin/screentime/' + encodeURIComponent(id) + '/grant', { body: { minutes: m } }).then(function () { V.toast(V.t('Gave {fmtMin} more today', { fmtMin: V.screenTime.fmt(m) })); }); }); }
      else if (b.hasAttribute('data-stop') || b.hasAttribute('data-normal')) { var no = b.hasAttribute('data-stop'); go(function () { return V.api('/api/admin/screentime/' + encodeURIComponent(id) + (no ? '/stop' : '/reset'), { body: {} }).then(function () { V.toast(no ? V.t('No more TV today') : V.t('Back to the normal limits for today')); }); }); }
      else if (b.hasAttribute('data-yes') || b.hasAttribute('data-nope')) { var q = b.closest('[data-req]').getAttribute('data-req'), ok = b.hasAttribute('data-yes'); go(function () { return V.stAnswer(q, ok, ok ? +b.getAttribute('data-yes') : 0); }); }
      else if (b.hasAttribute('data-all')) { all[id] = 1; draw(); }
      else if (b.hasAttribute('data-only')) go(function () { return V.put('/api/admin/settings', { adminOnlyProfiles: true }).then(function () { V.toast(V.t('Only you can add profiles now')); }); });
      else if (b.hasAttribute('data-askpin')) go(function () { return V.api('/api/admin/children/askpin', { body: { id: b.getAttribute('data-askpin') } }).then(function () { V.toast(V.t('The PIN is asked for there from now on')); }); });
      else if (b.hasAttribute('data-gkids')) go(function () { return V.put('/api/admin/settings', { guestKids: true }).then(function () { V.toast(V.t('Saved')); }); });
      else if (b.hasAttribute('data-addkid')) V.addProfileDialog(function () { load().catch(V.fail); }, true);
    });
    load().catch(function (e) { box.innerHTML = V.failed(e); });
    var again = function () { if (box.isConnected && !busy) load().catch(function () {}); };
    V.on('screentime', again); V.on('who', again);
    V.pageCleanup = function () { if (V.off) { V.off('screentime', again); V.off('who', again); } };
  });
})();
