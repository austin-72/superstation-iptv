/* Messages between profiles (with shared titles and party invites) and watch parties with synced playback. */
'use strict';
V.REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🍿', '👀'];
V.profileById = function (id) { var s = S.socialCache; return s ? s.profiles.filter(function (p) { return p.id === id; })[0] || null : null; };

/** Is the page in front of someone: this tab the one shown, and no film over it? */
V.pageSeen = function () { return !document.hidden && !(V.watch && V.watch.it && !V.watch.mini && !V.watch.dock); };
/** What a message says (the invites the server sends with a party are English: said in this viewer's language). */
V.msgText = function (m) { return m.party && m.item && /^Join my watch party: /.test(m.text) ? V.t('Join my watch party: {n}', { n: m.item.n }) : m.text; };

/** Plays what someone else is watching, or sent. */
function playNamed(k, sk, at) { V.entryOf(k, sk).then(function (it) { if (it) V.play(it, { startAt: at }); else V.toast(V.t('That isn’t available on your profile'), { error: true }); }); }

V.route('messages', function (view, r) {
  var conv = r.args[0] || '';
  // Messages switched off (Admin → Playback): this page is the alerts only — new episodes, wishlist arrivals.
  var msgOff = V.areaOff('messages');
  if (msgOff) conv = 'alerts';
  var wide = window.innerWidth >= 860;
  // 2.9: Chats and Updates (new episodes, wishlist arrivals) as two tabs; "New message" by the heading.
  var upd = conv === 'alerts';
  view.innerHTML = '<div class="msg-page' + (conv ? ' has-conv' : '') + (msgOff ? ' alerts-only' : '') + '"><aside class="convs"><div class="convs-h"><h1>' + (msgOff ? V.t('New for you') : V.t('Messages')) + '</h1>' + (msgOff ? '' : '<button class="btn sm" data-newmsg>' + V.icon('plus') + ' ' + V.t('New message') + '</button>') + '</div>' +
    (!msgOff && V.alertsThread ? '<div class="tabs msg-tabs" role="tablist"><a role="tab" class="tab' + (upd ? '' : ' on') + '" aria-selected="' + !upd + '" href="#/messages">' + V.t('Chats') + '</a><a role="tab" class="tab' + (upd ? ' on' : '') + '" aria-selected="' + upd + '" href="#/messages/alerts">' + V.tc('messages', 'Updates') + ' <span class="msg-upd-n"></span></a></div>' : '') +
    '<div class="presence"></div><div class="conv-list"><div class="spinner"></div></div></aside><section class="thread" aria-live="polite"></section></div>';
  var listBox = V.$('.conv-list', view), thread = V.$('.thread', view);
  V.loadSharedLists().then(function (soc) {
    if (!document.contains(view)) return; // (another page by now: nothing to draw, and its clean-up isn't ours)
    var drawList = function () {
      var convs = soc.conversations;
      var byId = {};
      convs.forEach(function (c) { byId[c.id] = c; });
      var entries = msgOff ? [] : [{ id: 'all', name: V.t('Everyone'), all: true }].concat(soc.profiles.filter(function (p) { return p.id !== S.profile.id; }));
      entries.sort(function (a, b) { var x = byId[a.id], y = byId[b.id]; return (y ? y.last.at : 0) - (x ? x.last.at : 0); });
      // Alerts (new episodes, wishlist arrivals) sit at the top: homelists.js.
      var alertsRow = V.alertsThread ? '<a class="conv' + (conv === 'alerts' ? ' on' : '') + '" href="#/messages/alerts"><span class="avatar sm all">' + V.icon('bell') + '</span><span class="conv-b"><b class="truncate">' + V.t('New for you') + '</b><span class="truncate dim">' + V.esc(V.alertsPreview()) + '</span></span>' + (S.alertsUnread ? '<span class="badge-n">' + S.alertsUnread + '</span>' : '') + '</a>' : '';
      // The order (2.9): the household chat first, then the ones you've talked in, newest first; everyone you haven't
      // talked to yet is one row of faces at the end ("Start a chat"), not a row each saying "Say hi".
      var everyone = entries.filter(function (p) { return p.all; }), talked = entries.filter(function (p) { return !p.all && byId[p.id] && byId[p.id].last; }), fresh = entries.filter(function (p) { return !p.all && !(byId[p.id] && byId[p.id].last); });
      var un = V.$('.msg-upd-n', view); if (un) un.textContent = S.alertsUnread ? '(' + S.alertsUnread + ')' : '';
      listBox.innerHTML = (V.$('.msg-tabs', view) ? '' : alertsRow) + everyone.concat(talked).map(function (p) {
        var c = byId[p.id];
        var last = c ? c.last : null;
        var preview = last ? (last.from === S.profile.id ? V.t('You:') + ' ' : '') + (last.party ? V.t('Watch party invite') : last.item ? V.t('Sent “{n}”', { n: last.item.n }) : last.text) : p.all ? V.t('The household chat') : V.t('Say hi');
        return '<a class="conv' + (p.id === conv ? ' on' : '') + '" href="#/messages/' + p.id + '">' + (p.all ? '<span class="avatar sm all">' + V.icon('users') + '</span>' : V.avatar(p.avatar, 'sm') + (p.online ? '<i class="online" title="' + V.t('Online') + '"></i>' : '')) +
          '<span class="conv-b"><span class="conv-top"><b class="truncate">' + V.esc(p.name) + '</b>' + (last ? '<small class="dim conv-at">' + V.fmtAgo(last.at) + '</small>' : '') + '</span><span class="truncate dim">' + V.esc(preview) + '</span></span>' + (c && c.unread ? '<span class="badge-n">' + c.unread + '</span>' : '') + '</a>';
      }).join('') + (fresh.length ? '<div class="conv-new"><h2 class="small dim">' + V.t('Start a chat') + '</h2><div class="conv-faces">' + fresh.map(function (p) { return '<a class="conv-face' + (p.id === conv ? ' on' : '') + '" href="#/messages/' + p.id + '" title="' + V.t('Message {name}', { name: V.esc(p.name) }) + '">' + V.avatar(p.avatar, 'sm') + (p.online ? '<i class="online" title="' + V.t('Online') + '"></i>' : '') + '<span class="truncate">' + V.esc(p.name) + '</span></a>'; }).join('') + '</div></div>' : '');
      var pres = msgOff ? [] : soc.presence || [];
      V.$('.presence', view).innerHTML = pres.length ? '<h2 class="small dim">' + V.t('Watching now') + '</h2>' + pres.map(function (x) { var p = V.profileById(x.pid); return '<button class="pres" data-k="' + V.esc(x.k) + '" data-sk="' + V.esc(x.sk || '') + '">' + V.avatar(p ? p.avatar : 0, 'xs') + '<span class="truncate"><b>' + V.esc(p ? p.name : '') + '</b> ' + V.esc(x.n) + '</span></button>'; }).join('') : '';
    };
    drawList();
    V.$('.presence', view).onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) playNamed(b.dataset.k, b.dataset.sk); };
    if (conv === 'alerts' && V.alertsThread) V.alertsThread(thread, drawList);
    else if (msgOff) thread.innerHTML = V.empty(V.t('Nothing new'), '', '', 'bell');
    else if (conv) openThread(conv, soc, drawList);
    else if (wide) {
      // (Nothing open: what's going on and what you can start — not an empty page. Nothing is opened for you, so
      // nothing is marked read before you've looked.)
      var pres2 = soc.presence || [], unread = soc.conversations.filter(function (c) { return c.unread > 0; });
      thread.innerHTML = '<div class="msg-idle"><h2>' + (unread.length ? V.plural(unread.reduce(function (a, c) { return a + c.unread; }, 0), 'new message') : V.t('Messages')) + '</h2>' +
        (pres2.length ? '<h3 class="small dim">' + V.t('Watching now') + '</h3><div class="msg-watching">' + pres2.slice(0, 4).map(function (x) { var pp = V.profileById(x.pid); return '<button class="msg-w" data-k="' + V.esc(x.k) + '" data-sk="' + V.esc(x.sk || '') + '">' + V.avatar(pp ? pp.avatar : 0, 'sm') + '<span><b>' + V.esc(pp ? pp.name : '') + '</b><small class="dim truncate">' + V.esc(x.n) + '</small></span>' + V.icon('play') + '</button>'; }).join('') + '</div>' : '') +
        '<p class="dim">' + V.t('Send a message, share what you’re watching, or start a watch party.') + '</p><div class="btn-row"><button class="btn primary" data-newmsg>' + V.icon('plus') + ' ' + V.t('New message') + '</button>' + (S.settings.allowParties ? '<a class="btn" href="#/together">' + V.icon('party') + ' ' + V.t('Pick something together') + '</a>' : '') + '</div></div>';
      thread.onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) playNamed(b.dataset.k, b.dataset.sk); };
    }
    // New message: who to.
    V.$$('[data-newmsg]', view).forEach(function (b) {
      b.onclick = function () {
        var ppl = [{ id: 'all', name: V.t('Everyone') }].concat(soc.profiles.filter(function (p) { return p.id !== S.profile.id; }));
        V.menu(b, [{ header: V.t('Message…') }].concat(ppl.map(function (p) { return { label: p.name, icon: p.id === 'all' ? 'users' : 'chat', fn: function () { V.router.go('#/messages/' + p.id); } }; })));
      };
    });
    var offs = [
      V.on('message', function (m) { var c = m.to === 'all' ? 'all' : m.from === S.profile.id ? m.to : m.from; var cv = soc.conversations.filter(function (x) { return x.id === c; })[0]; if (!cv) soc.conversations.push(cv = { id: c, unread: 0, count: 0 }); if (cv.last && (cv.last.id === m.id || cv.last.at > m.at)) return; cv.last = m; if (c !== conv && m.from !== S.profile.id) cv.unread++; drawList(); }),
    ];
    // (Added to the conversation's own clean-up, which openThread has just set.)
    var prev = V.pageCleanup;
    V.pageCleanup = function () { offs.forEach(function (f) { f(); }); if (prev) prev(); };
  }).catch(function (e) { listBox.innerHTML = V.failed(e); });

  function openThread(id, soc, drawList) {
    var other = id === 'all' ? { name: V.t('Everyone'), all: true } : V.profileById(id);
    if (!other) { thread.innerHTML = V.empty(V.t('Not found'), '', '<div class="btn-row empty-acts"><a class="btn" href="#/messages">' + V.t('Messages') + '</a></div>', 'chat'); return; }
    thread.innerHTML = '<header class="th-h"><a class="icon-btn back-btn" href="#/messages" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</a>' + (other.all ? '<span class="avatar sm all">' + V.icon('users') + '</span>' : V.avatar(other.avatar, 'sm')) + '<h2>' + V.esc(other.name) + '</h2></header>' +
      '<div class="msgs" role="log"></div><form class="composer"><button type="button" class="icon-btn" data-attach aria-label="' + V.t('Share a title') + '">' + V.icon('plus') + '</button><textarea class="input" rows="1" placeholder="' + V.t('Message') + '" aria-label="' + V.t('Message') + '" maxlength="2000"></textarea><button class="icon-btn primary" aria-label="' + V.t('Send') + '">' + V.icon('send') + '</button></form>';
    var box = V.$('.msgs', thread), ta = V.$('textarea', thread);
    var msgs = [];
    var draw = function () {
      var lastDay = '';
      box.innerHTML = msgs.map(function (m) {
        var mine = m.from === S.profile.id;
        var p = V.profileById(m.from);
        var day = V.fmtDay(m.at);
        var sep = day !== lastDay ? '<div class="day-sep">' + V.esc(day) + '</div>' : '';
        lastDay = day;
        var item = '';
        if (m.item) {
          var it = V.entry(m.item.k) || (m.item.sk && V.entry(m.item.sk)); // (an episode of a series not opened here yet: its series)
          item = '<div class="msg-item">' + V.art(m.item.i, m.item.n, 'art') + '<div><b>' + V.esc(m.item.n) + '</b>' + (m.item.pos ? '<span class="dim"> ' + V.t('· from {pos}', { pos: V.fmtDur(m.item.pos) }) + '</span>' : '') +
            '<div class="mi-acts">' + (m.party ? '<button class="btn sm primary" data-join="' + V.esc(m.party) + '">' + V.icon('party') + ' ' + V.t('Join the party') + '</button>' : it ? '<button class="btn sm primary" data-play="' + V.esc(m.item.k) + '" data-sk="' + V.esc(m.item.sk || '') + '" data-pos="' + (m.item.pos || 0) + '">' + V.icon('play') + ' ' + V.t('Play') + '</button><a class="btn sm" href="' + V.hrefOf(it) + '">' + V.t('Details') + '</a>' : '<span class="dim">' + V.t('Not available on your profile') + '</span>') + '</div></div></div>';
        }
        var reacts = Object.keys(m.reacts || {}).map(function (e) { var who = m.reacts[e]; return '<button class="react' + (who.indexOf(S.profile.id) >= 0 ? ' on' : '') + '" data-react="' + e + '" data-id="' + m.id + '">' + e + ' ' + who.length + '</button>'; }).join('');
        return sep + '<div class="msg' + (mine ? ' mine' : '') + '" data-id="' + m.id + '">' + (!mine && other.all ? V.avatar(p ? p.avatar : 0, 'xs') : '') + '<div class="bubble">' + (!mine && other.all ? '<div class="who">' + V.esc(p ? p.name : '') + '</div>' : '') + item + (m.text ? '<div class="txt">' + V.esc(V.msgText(m)).replace(/\n/g, '<br>') + '</div>' : '') +
          '<div class="msg-meta"><time>' + V.fmtClock(m.at) + '</time><button class="icon-btn xs" data-more="' + m.id + '" aria-label="' + V.t('React or delete') + '">' + V.icon('smile') + '</button></div>' + (reacts ? '<div class="reacts">' + reacts + '</div>' : '') + '</div></div>';
      }).join('') || '<p class="dim center">' + V.t('No messages yet.') + '</p>';
      box.scrollTop = box.scrollHeight;
    };
    var here = function () { return document.documentElement.contains(box); };
    // (again: back after a break in the connection — what was sent, taken back or reacted to meanwhile never came.)
    var load = function (again) {
      return V.api('/api/messages/' + id).then(function (list) {
        if (!here()) return;
        if (!again || JSON.stringify(list) !== JSON.stringify(msgs)) { msgs = list; draw(); }
        V.api('/api/messages/' + id + '/read', { method: 'POST' }).then(function () { return V.loadSharedLists(); }).then(function (s) { soc.conversations = s.conversations; if (here()) drawList(); }).catch(function () {});
      }).catch(function (e) {
        if (again || !here()) return;
        box.innerHTML = '<p class="err center">' + V.esc(V.tm(e.message)) + '</p><p class="center"><button class="btn sm" data-again>' + V.t('Try again') + '</button></p>';
        V.$('[data-again]', box).onclick = function () { box.innerHTML = '<div class="spinner"></div>'; load(); };
      });
    };
    load();
    var send = function (body) { return V.api('/api/messages', { body: Object.assign({ to: id }, body) }).catch(V.fail); };
    V.$('form', thread).onsubmit = function (e) { e.preventDefault(); var t = ta.value.trim(); if (!t) return; ta.value = ''; ta.style.height = '';
      V.api('/api/messages', { body: { to: id, text: t } }).catch(function (x) {
        V.fail(x);
        // (Not sent: what was written goes back in the box — it was simply gone — unless it did get there and only
        // the answer was lost.)
        if (!msgs.some(function (m) { return m.from === S.profile.id && m.text === t && Date.now() - m.at < 120000; })) ta.value = ta.value ? t + '\n' + ta.value : t;
      });
    };
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); V.$('form', thread).requestSubmit ? V.$('form', thread).requestSubmit() : V.$('form', thread).onsubmit(e); } });
    ta.addEventListener('input', function () { ta.style.height = ''; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
    V.$('[data-attach]', thread).onclick = function () { V.pickItem(V.t('Share a title or channel')).then(function (it) { if (it) send({ item: { k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || (V.showOf(it) || {}).i || '' } }); }); };
    box.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-play]'))) playNamed(b.dataset.play, b.dataset.sk, +b.dataset.pos || undefined);
      else if ((b = e.target.closest('[data-join]'))) V.party.join(b.dataset.join);
      else if ((b = e.target.closest('[data-react]'))) V.api('/api/messages-react', { body: { id: b.dataset.id, emoji: b.dataset.react } }).catch(V.fail);
      else if ((b = e.target.closest('[data-more]'))) {
        var m = msgs.filter(function (x) { return x.id === b.dataset.more; })[0];
        V.menu(b, V.REACTIONS.map(function (em) { return { label: em, fn: function () { V.api('/api/messages-react', { body: { id: m.id, emoji: em } }).catch(V.fail); } }; }).concat(m.from === S.profile.id || S.profile.admin ? [{ sep: true }, { label: V.t('Delete message'), icon: 'trash', danger: true, fn: function () { V.del('/api/messages/' + m.id).catch(V.fail); } }] : []));
      }
    });
    // (Read once it's seen: behind a film, or in a tab nobody is looking at, it was marked read as it came — on every
    // other device too. Closing the film draws this page again.)
    var unseen = false;
    var read = function () { unseen = !V.pageSeen(); if (!unseen) V.api('/api/messages/' + id + '/read', { method: 'POST' }).catch(function () {}); };
    var back = function () { if (unseen) read(); };
    document.addEventListener('visibilitychange', back);
    var offs = [
      function () { document.removeEventListener('visibilitychange', back); },
      V.on('message', function (m) { var c = m.to === 'all' ? 'all' : m.from === S.profile.id ? m.to : m.from; if (c !== id) return; if (msgs.some(function (x) { return x.id === m.id; })) return; msgs.push(m); draw(); if (m.from !== S.profile.id) read(); }),
      V.on('react', function (d) { var m = msgs.filter(function (x) { return x.id === d.id; })[0]; if (m) { m.reacts = d.reacts; draw(); } }),
      V.on('unsend', function (d) { msgs = msgs.filter(function (x) { return x.id !== d.id; }); draw(); }),
      V.on('caught-up', function () { load(true); }),
    ];
    var prev = V.pageCleanup;
    V.pageCleanup = function () { offs.forEach(function (f) { f(); }); if (prev) prev(); };
    if (!V.device.touch && !V.tvMode) ta.focus(); // (on a TV this opened the on-screen keyboard on entering a conversation)
  }
});

/** A search dialog to pick a title or channel. */
V.pickItem = function (title) {
  return V.dialog({
    title: title, wide: true,
    body: '<input class="input" type="search" data-q placeholder="' + V.t('Search') + '" autofocus><div class="pick-results"></div>',
    onOpen: function (d, finish) {
      var out = V.$('.pick-results', d);
      var run = function (q) {
        var list = q ? V.search.find(q, { limit: 40, episodes: true }) : (S.recs && S.recs.top || []).map(V.entry).filter(Boolean).slice(0, 20);
        out.innerHTML = list.map(function (it) { return '<button class="pick" data-k="' + V.esc(it.k) + '">' + V.art(it.i || (V.showOf(it) || {}).i, it.n, 'art sm') + '<span class="truncate">' + V.esc(it.n) + '</span><small class="dim">' + V.esc(V.TYPE_NAMES[it.t] || '') + '</small></button>'; }).join('');
      };
      run('');
      V.$('[data-q]', d).addEventListener('input', V.debounce(function (e) { run(e.target.value); }, 150));
      out.addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) finish(V.entry(b.dataset.k)); });
    },
  });
};

// Incoming messages while elsewhere in the app.
V.on('message', function (m) {
  if (m.from === S.profile.id) return;
  if (V.areaOff('messages') && !m.party) return; // (switched off: only a watch-party invite still gets through)
  if (m.item) { S.recentShares = [m].concat(S.recentShares || []).slice(0, 30); }
  // (On the messages page it appears by itself — unless a film started from there is over it, or the phone shows
  // something else: a party's invite, or a message, went by unsaid.)
  if (document.body.dataset.page === 'messages' && V.pageSeen()) return;
  S.unread = (S.unread || 0) + 1;
  V.updateUnread();
  var p = V.profileById(m.from);
  var conv = m.to === 'all' ? 'all' : m.from;
  var text = (p ? p.name : V.t('Someone')) + ': ' + (m.party ? V.t('invited you to a watch party') : m.item ? V.t('sent you “{n}”', { n: m.item.n }) : m.text);
  V.toast(text, { action: m.party ? { label: V.t('Join'), fn: function () { V.party.join(m.party); } } : { label: V.t('Open'), fn: function () { V.router.go('#/messages/' + conv); } }, ms: 9000 });
  V.systemNote(text, { tag: 'message:' + conv }, '#/messages/' + conv);
});
V.on('read', function () { V.api('/api/social').then(function (s) { S.socialCache = s; S.unread = s.unread; V.updateUnread(); }).catch(function () {}); });

// ---------------------------------------------------------------- watch parties
V.party = (function () {
  var cur = null; // party view
  var hb = null;
  var page = Math.random().toString(36).slice(2, 12); // (this page, in what it sends: the same person may be in the party on two screens)
  var sent = 0, asked = 0, waiting = 0; // what this page last did, and since when it hasn't come back from the server yet
  var pace = null, lead = 4, openedAt = 0; // catching up (see follow), and how many seconds a start takes here
  var me = function () { return S.profile.id; };
  // (st.at is the server's clock: a device whose clock is off by a minute — common on TVs — joined a minute out and
  // jumped back by that much at every heartbeat. skew = server clock minus this one, from the party's "now".)
  var skew = 0;
  var target = function (st) { return st.pos + (st.playing ? Math.max(0, Date.now() + skew - st.at) / 1000 * (st.rate || 1) : 0); };

  function startDialog(it) {
    if (!it) return;
    // (Whether the provider limits connections decides if the party shares one by default.)
    var lim = V.api('/api/play/sources', { body: { k: it.k, origin: location.origin } }).then(function (r) { return ((r.sources || [])[0] || {}).limit || 0; }, function () { return 0; });
    Promise.all([V.api('/api/social'), lim]).then(function (rs) {
      var soc = rs[0], limit = rs[1];
      S.socialCache = soc;
      var others = soc.profiles.filter(function (p) { return p.id !== me(); });
      V.dialog({
        title: V.t('Watch “{n}” together', { n: it.n }),
        body: '<p class="dim">' + V.t('Everyone in the party sees the same thing at the same moment — play, pause and skipping stay in sync, with chat and reactions.') + '</p>' +
          (others.length ? '<div class="pick-people">' + others.map(function (p) { return '<label class="person"><input type="checkbox" value="' + p.id + '"' + (p.online ? ' checked' : '') + '>' + V.avatar(p.avatar, 'sm') + '<span>' + V.esc(p.name) + (p.online ? ' <small class="ok">' + V.t('online') + '</small>' : '') + '</span></label>'; }).join('') + '</div>' : '<p>' + V.t('There’s nobody else to invite yet.') + '</p>') +
          '<label class="check"><input type="checkbox" data-host-only><span>' + V.t('Only I can pause and skip') + '</span></label>' +
          '<label class="check"><input type="checkbox" data-share' + (limit > 0 ? ' checked' : '') + '><span>' + V.t('Share one connection') + ' <small class="dim">' + V.t('— the server fetches it once for everyone') + (limit > 0 ? ' ' + V.t('(your provider allows {x} at a time)', { x: (limit === 1 ? V.t('one stream') : V.t('{limit} streams', { limit: limit })) }) : '') + '</small></span></label>',
        actions: [{ label: V.t('Cancel') }, { label: V.t('Start the party'), primary: true, fn: function (d) {
          var invite = V.$$('.person input:checked', d).map(function (x) { return x.value; });
          var hostOnly = V.$('[data-host-only]', d).checked;
          var share = V.$('[data-share]', d).checked;
          var pos = V.watch.it && V.watch.it.k === it.k && V.player.vod ? V.player.position : 0;
          return V.api('/api/party', { body: { k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || (V.showOf(it) || {}).i || '', pos: pos, invite: invite, share: share } }).then(function (p) {
            if (hostOnly) V.api('/api/party/' + p.id + '/settings', { body: { hostOnly: true } }).catch(function () {});
            enter(p, true);
            V.toast(invite.length ? V.t('Invites sent') : V.t('Party started'));
          });
        } }],
      });
    }).catch(V.fail);
  }

  function join(id) {
    V.api('/api/party/' + id + '/join', { method: 'POST' }).then(function (p) {
      var t0 = Date.now();
      return V.entryOf(p.k, p.sk).then(function () { if (p.now) p.now += Date.now() - t0; enter(p, false); });
    }).catch(V.fail);
  }

  function enter(p, host) {
    // Already in another party: leave it first (the server would go on counting you in it).
    if (cur && cur.id !== p.id) leave();
    cur = p;
    if (typeof p.now === 'number') skew = p.now - Date.now();
    var it = V.entry(p.k);
    if (!it) { V.toast(V.t('That isn’t available on your profile'), { error: true }); return leave(); }
    var st = p.state;
    sent = waiting = 0; setPace(1); lead = 4;
    joined = host ? null : p.state;
    V.play(it, { startAt: it.t === 'live' || it.t === 'radio' ? 0 : target(st), party: true, fromParty: true });
    openedAt = Date.now();
    document.body.classList.add('in-party');
    V.$('[data-a=party]', V.player.host).classList.add('on');
    clearInterval(hb);
    hb = setInterval(function () { if (cur && cur.host === me() && V.player.started && !V.player.video.paused) send(true); }, 12000);
    setTimeout(function () { V.openSide('party'); }, 400);
  }
  /**
   * Started here (joined, another title, or a jump a conversion had to be started again for): the host says where it is;
   * everyone else goes by what the party is doing now. (A pause that came while this one was still loading was lost, and
   * it played on alone; and it was behind the others by the time it took to start, until the host's next word, up to 12
   * seconds later.)
   */
  var joined = null;
  function started() {
    if (openedAt) { lead = V.clamp((Date.now() - openedAt) / 1000, 1, 12); openedAt = 0; }
    var first = joined;
    if (!cur || !V.player.started || !V.watch.it || V.watch.it.k !== cur.k || waiting) return;
    joined = null;
    if (cur.host === me()) { if (!V.player.video.paused) send(true); return; }
    // (As it was made, before the host has said anything: nobody has paused it.)
    if (first && cur.state === first && !first.playing && !first.pos) return;
    // (Someone has just jumped, and the host may be starting too: how far on the others really are, it says itself.)
    follow(cur.state, true, !first && !cur.state.quiet);
  }

  // quiet: only where this one is — the host's word every 12 seconds — not something its viewer did.
  function send(quiet) {
    if (!cur) return;
    var p = V.player, it = V.watch.it;
    if (!it) return;
    quiet = quiet === true;
    var id = cur.id, n = ++sent, base = cur.state && cur.state.at;
    if (!quiet) { asked = n; waiting = Date.now(); }
    // (Still loading — a jump in a converted film starts the conversion again, a resumed one has just been opened: the
    // video itself says "paused, at 0:00" then, and everyone else in the party was paused and sent to the beginning.)
    V.api('/api/party/' + cur.id + '/state', { body: { playing: p.started ? !p.video.paused : !p._failedWith, pos: p.vod ? p._seekFrom() : 0, rate: pace && pace.set === p.video.playbackRate ? pace.rate : p.video.playbackRate, k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || '', from: page, seq: n, after: quiet ? base : undefined } }).catch(function (e) {
      if (asked === n) waiting = 0;
      if (over(e) || quiet) return;
      V.fail(e);
      // ("Only the host can…": what was done here is undone, or this one stayed paused while the others watched on.)
      if (e && e.status === 403 && cur && cur.id === id && V.watch.it && V.watch.it.k === cur.k) follow(cur.state);
    });
  }

  /** Is this moment loaded already, so that going there takes no time? */
  function loaded(p, t) {
    var b = p.video.buffered || [], rel = t - p.base;
    for (var i = 0; i < b.length; i++) if (rel >= b.start(i) && rel <= b.end(i) - 0.5) return true;
    return false;
  }
  /** The party's speed; a little faster or slower (x) for a while (ms) to catch up. */
  function setPace(rate, x, ms) {
    if (pace) { clearTimeout(pace.T); pace = null; }
    var v = V.player && V.player.video;
    if (!v) return;
    var to = rate * (x || 1);
    if (v.playbackRate !== to) v.playbackRate = to;
    if (x) pace = { rate: rate, set: v.playbackRate, T: setTimeout(function () { var pc = pace; pace = null; if (pc && v.playbackRate === pc.set) v.playbackRate = pc.rate; }, ms) };
  }
  /**
   * Does what the party does. soft: nobody jumped, this one is only behind or ahead of the host. A film being converted
   * can't jump past what is ready without starting again — several seconds of nothing, and as far behind as before when
   * it's back: it did that every 12 seconds, for as long as the film lasted. A few seconds off is made up by playing a
   * little faster or slower for about 20 seconds; further off, it starts again as far ahead as starting takes. (3.0.10)
   */
  function follow(st, soft, near) {
    var p = V.player;
    if (!p.started) { if (p.vod && !soft) p.seek(target(st), true); return; } // (the rest once it has started: see started)
    var rate = st.rate || 1, x = 0, ms = 0;
    if (p.vod) {
      var t = target(st), off = t - p._seekFrom(), again = !!(p.sessionId || p.mb);
      if (Math.abs(off) > 1.5) {
        if (loaded(p, t)) p.seek(t, true);
        else if (near && st.playing && Math.abs(off) > 8) off = 0;
        else if (soft && st.playing && Math.abs(off) <= 8) { x = Math.round(V.clamp(1 + off / 20, 0.8, 1.25) * 100) / 100; ms = Math.abs(off / rate / (x - 1)) * 1000; }
        else { if (again) openedAt = Date.now(); p.seek(t + (soft && st.playing && again ? lead * rate : 0), true); if (!p.started) return; }
      }
      setPace(rate, x, ms);
    }
    if (st.playing && p.video.paused) { var pl = p.video.play(); if (pl && pl.catch) pl.catch(function () {}); }
    if (!st.playing && !p.video.paused) p.video.pause();
  }

  /** The party isn't on the server any more (it restarted: parties aren't kept): out of it, said once — every pause and
   *  every play went on failing with "That watch party has ended." for as long as the film was open. */
  function over(e) {
    if (!cur || !e || e.status !== 404) return false;
    leave(true);
    V.toast(V.t('That watch party has ended.'));
    if (V.watch.side === 'party') V.closeSide();
    return true;
  }
  /** Back after a break in the connection: the party as it is now. A pause, or another title, that came meanwhile was
   *  missed — and while it's paused nothing more is sent, so this one played on by itself. */
  function resync() {
    if (!cur) return;
    var id = cur.id;
    V.api('/api/party/' + id).then(function (p) {
      // (Taken out while away for more than five minutes: back in.)
      return p.members.indexOf(me()) >= 0 ? p : V.api('/api/party/' + id + '/join', { method: 'POST' });
    }).then(function (p) {
      if (!cur || cur.id !== id) return;
      if (typeof p.now === 'number') skew = p.now - Date.now();
      cur.members = p.members; cur.host = p.host; cur.hostOnly = p.hostOnly; cur.chat = p.chat;
      drawMembers(); drawChat();
      waiting = 0;
      if (typeof p.share === 'boolean' && p.share !== !!cur.share) apply({ party: id, kind: 'settings', hostOnly: p.hostOnly, share: p.share });
      if (V.player.started) apply({ party: id, kind: 'state', state: p.state, k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i });
    }).catch(function (e) { over(e); });
  }

  function changeItem(it) { if (cur && it) setTimeout(send, 800); }

  function apply(d) {
    if (!cur || d.party !== cur.id) return;
    var p = V.player;
    if (d.kind === 'state') {
      var was = cur.state, own = d.state.from ? d.state.from === page : d.state.by === me();
      cur.state = d.state;
      // (It's said as it happens: later here than now means the clocks differ by more than was thought. Worked out from
      // one answer that took two seconds to come, this one stayed two seconds behind.)
      if (d.state.at - Date.now() > skew) skew = d.state.at - Date.now();
      // (Kept up to date for our own changes too: else after the host moved to another title, going back to the first
      // one didn't move the party — watch.js compares with cur.k — and invites named the old title.)
      if (d.k) { cur.k = d.k; cur.sk = d.sk; cur.n = d.n; cur.t = d.t; cur.i = d.i; }
      if (own) { if (d.state.seq >= asked) waiting = 0; return; }
      // (Something done here is on its way, and the server puts it after this: everyone will do that. Two people pressing
      // at the same moment each did what the other had, and stayed apart; someone's Skip was undone by the host's place
      // from a moment before.)
      if (waiting && Date.now() - waiting < 8000) return;
      if (d.k !== (V.watch.it && V.watch.it.k)) { var nit = V.entry(d.k); if (nit) { V.play(nit, { startAt: nit.t === 'live' || nit.t === 'radio' ? 0 : target(d.state), fromParty: true }); openedAt = Date.now(); }
        else if (d.sk) V.entryOf(d.k, d.sk).then(function (e) { if (e && cur && cur.id === d.party && cur.k === d.k) apply({ party: d.party, kind: 'state', state: cur.state, k: cur.k, sk: cur.sk, n: cur.n, t: cur.t, i: cur.i }); });
        return; } // (live: from the edge, as on joining)
      // (What to say on the screen: only a play or a pause — the host's place comes again every 12 seconds, and each
      // time everyone else read "Alex pressed play". Nor one that's still loading: its video says "paused".)
      var pressed = p.started && p.video.paused === !!d.state.playing && !(was && !!was.playing === !!d.state.playing);
      follow(d.state, !!d.state.quiet);
      var who = V.profileById(d.state.by);
      if (who && pressed) p.osd(who.name + (d.state.playing ? ' ' + V.t('pressed play') : ' ' + V.t('paused')), 1500);
    } else if (d.kind === 'chat') { if (d.id && cur.chat.some(function (x) { return x.id === d.id; })) return; cur.chat.push(d); drawChat(); if (V.watch.side !== 'party') { var w = V.profileById(d.who); p.osd((w ? w.name + ': ' : '') + d.text, 4000); } }
    else if (d.kind === 'emoji') floatEmoji(d.emoji);
    else if (d.kind === 'join') { if (cur.members.indexOf(d.who) < 0) cur.members.push(d.who); var j = V.profileById(d.who); if (j && d.who !== me()) V.toast(V.t('{name} joined the party', { name: j.name })); drawMembers(); if (cur.host === me()) setTimeout(send, 500); }
    // (Left on another of this person's screens; this one stays.)
    else if (d.kind === 'leave' && d.who === me()) resync();
    else if (d.kind === 'leave') { cur.members = cur.members.filter(function (x) { return x !== d.who; }); cur.host = d.host; var l = V.profileById(d.who); if (l) V.toast(V.t('{name} left the party', { name: l.name })); drawMembers(); drawShare(); }
    else if (d.kind === 'settings') {
      cur.hostOnly = d.hostOnly;
      if (typeof d.share === 'boolean' && d.share !== !!cur.share) {
        cur.share = d.share;
        drawShare();
        V.toast(d.share ? V.t('The party now shares one connection') : V.t('Everyone now plays it from the provider themselves'));
        // Start again the new way, at the same moment.
        var nowIt = V.watch.it, wasOpen = V.watch.side === 'party';
        if (nowIt) V.play(nowIt, { startAt: p.vod ? p._seekFrom() : 0, fromParty: true });
        if (nowIt && wasOpen) setTimeout(function () { if (V.watch.side !== 'party') V.openSide('party'); }, 400);
      }
    }
  }

  function floatEmoji(e) {
    var box = V.$('.vp-react', V.player.host);
    var s = document.createElement('span');
    s.textContent = e;
    s.style.left = (10 + Math.random() * 80) + '%';
    box.appendChild(s);
    setTimeout(function () { s.remove(); }, 3000);
  }

  function renderSide(side, head) {
    if (!cur) { side.innerHTML = head(V.t('Watch party')) + '<p class="dim">' + V.t('Not in a party.') + '</p>'; return; }
    side.innerHTML = head(V.t('Watch party')) + '<div class="party-members"></div><div class="party-chat" role="log"></div>' +
      '<div class="party-react">' + V.REACTIONS.map(function (e) { return '<button class="react-btn" data-emoji="' + e + '" aria-label="' + V.t('React {e}', { e: e }) + '">' + e + '</button>'; }).join('') + '</div>' +
      '<form class="party-form"><input class="input" placeholder="' + V.t('Say something') + '" maxlength="500" aria-label="' + V.t('Chat message') + '"><button class="icon-btn" aria-label="' + V.t('Send') + '">' + V.icon('send') + '</button></form>' +
      '<div class="party-share"></div>' +
      '<button class="btn block ghost" data-invite>' + V.icon('plus') + ' ' + V.t('Invite more') + '</button><button class="btn block danger" data-leave>' + V.t('Leave the party') + '</button>';
    drawMembers(); drawChat(); drawShare();
    V.$('.party-form', side).onsubmit = function (e) { e.preventDefault(); var inp = V.$('input', side); var t = inp.value.trim(); if (!t) return; inp.value = ''; V.api('/api/party/' + cur.id + '/chat', { body: { text: t } }).catch(function (x) { if (over(x)) return; V.fail(x); if (!inp.value) inp.value = t; }); };
    // The side panel element is reused, so replace (not add) our listener each time it's drawn.
    if (side._partyClick) side.removeEventListener('click', side._partyClick);
    side._partyClick = function (e) {
      var b;
      if ((b = e.target.closest('[data-emoji]'))) { e.stopPropagation(); V.api('/api/party/' + cur.id + '/chat', { body: { emoji: b.dataset.emoji } }).catch(V.fail); }
      else if (e.target.closest('[data-leave]')) { e.stopPropagation(); leave(); V.closeSide(); }
      else if (e.target.closest('[data-invite]')) { e.stopPropagation(); invite(); }
    };
    side.addEventListener('click', side._partyClick);
  }
  function drawMembers() {
    var box = V.$('.party-members', V.player.host);
    if (!box || !cur) return;
    box.innerHTML = cur.members.map(function (id) { var p = V.profileById(id); return p ? '<span class="pm" title="' + V.esc(p.name) + '">' + V.avatar(p.avatar, 'xs') + V.esc(p.name) + (id === cur.host ? ' <small class="dim">' + V.t('host') + '</small>' : '') + '</span>' : ''; }).join('');
  }
  /** "Share one connection": the host can switch it; everyone sees whether it's on. */
  function drawShare() {
    var box = V.$('.party-share', V.player.host);
    if (!box || !cur) return;
    var host = cur.host === me();
    box.innerHTML = '<label class="check"><input type="checkbox" data-share' + (cur.share ? ' checked' : '') + (host ? '' : ' disabled') + '><span>' + V.t('Share one connection') + ' <small class="dim">' +
      (cur.share ? V.t('— the server fetches it once and everyone watches from there') : V.t('— everyone plays it from the provider')) + '</small></span></label>';
    var cb = V.$('[data-share]', box);
    cb.onchange = function () { V.api('/api/party/' + cur.id + '/settings', { body: { share: cb.checked } }).catch(function (e) { cb.checked = !cb.checked; V.fail(e); }); };
  }
  function drawChat() {
    var box = V.$('.party-chat', V.player.host);
    if (!box || !cur) return;
    box.innerHTML = cur.chat.map(function (m) { var p = V.profileById(m.who); return '<div class="pc' + (m.who === me() ? ' mine' : '') + '"><b>' + V.esc(p ? p.name : '') + '</b> ' + V.esc(m.text) + '</div>'; }).join('') || '<p class="dim small">' + V.t('Chat with everyone in the party here.') + '</p>';
    box.scrollTop = box.scrollHeight;
  }
  function invite() {
    var soc = S.socialCache;
    var others = soc ? soc.profiles.filter(function (p) { return cur.members.indexOf(p.id) < 0; }) : [];
    V.dialog({ title: V.t('Invite to the party'), body: others.length ? '<div class="pick-people">' + others.map(function (p) { return '<label class="person"><input type="checkbox" value="' + p.id + '">' + V.avatar(p.avatar, 'sm') + '<span>' + V.esc(p.name) + '</span></label>'; }).join('') + '</div>' : '<p>' + V.t('Everyone’s already here.') + '</p>',
      actions: [{ label: V.t('Cancel') }, { label: V.t('Invite'), primary: true, fn: function (d) { return Promise.all(V.$$('input:checked', d).map(function (x) { return V.api('/api/messages', { body: { to: x.value, text: V.t('Join my watch party: {n}', { n: cur.n }), party: cur.id, item: { k: cur.k, sk: cur.sk, n: cur.n, t: cur.t, i: cur.i } } }); })).then(function () { V.toast(V.t('Invited')); }); } }] });
  }
  function leave(gone) {
    if (!cur) return;
    var id = cur.id;
    cur = null;
    clearInterval(hb); setPace(pace ? pace.rate : (V.player && V.player.video ? V.player.video.playbackRate : 1));
    document.body.classList.remove('in-party');
    var b = V.$('[data-a=party]', V.player.host); if (b) b.classList.remove('on');
    if (gone !== true) V.api('/api/party/' + id + '/leave', { method: 'POST' }).catch(function () {});
  }
  function leaveConfirm() { V.confirm(V.t('Leave the watch party?'), { ok: V.t('Leave') }).then(function (ok) { if (ok) { leave(); V.closePlayer(); } }); }

  V.on('party', apply);
  V.on('caught-up', resync);
  V.on('player-started', function () { setTimeout(started, 0); }); // (after the player has set its viewer's own speed)
  return {
    startDialog: startDialog, join: join, leave: leave, leaveConfirm: leaveConfirm, renderSide: renderSide, changeItem: changeItem, send: send,
    get current() { return cur; },
    onUserAction: function () { if (cur) send(); },
  };
})();
