/* Messages between profiles (with shared titles and party invites) and watch parties with synced playback. */
'use strict';
V.REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🍿', '👀'];
// (Until who's here has been asked for, the names known since the app opened: an invitation came from "Someone".)
V.profileById = function (id) { var s = S.socialCache || S.boot; return (s && s.profiles || []).filter(function (p) { return p.id === id; })[0] || null; };

/** Is the page in front of someone: this tab the one shown, and no film over it? */
V.pageSeen = function () { return !document.hidden && !(V.watch && V.watch.it && !V.watch.mini && !V.watch.dock); };
/** What a message says (the invites the server sends with a party are English: said in this viewer's language). */
V.msgText = function (m) { return m.party && m.item && /^Join my watch party: /.test(m.text) ? V.t('Join my watch party: {n}', { n: m.item.n }) : m.text; };

/** Plays what someone else is watching, or sent. */
function playNamed(k, sk, at) { V.entryOf(k, sk).then(function (it) { if (it) V.play(it, { startAt: at }); else V.toast(V.t('That isn’t available on your profile'), { error: true }); }); }

// (An invitation pressed in the device's own notifications.)
V.route('party', function (view, r) { var id = r.args[0]; V.router.go('#/home', true); if (id) setTimeout(function () { V.party.join(id); }, 60); });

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
  var parties = {}; // (the ones still going, by id)
  V.loadSharedLists().then(function (soc) {
    (soc.parties || []).forEach(function (p) { parties[p.id] = p; });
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
      V.$('.presence', view).innerHTML = pres.length ? '<h2 class="small dim">' + V.t('Watching now') + '</h2>' + pres.map(function (x) { var p = V.profileById(x.pid); return '<button class="pres" aria-haspopup="menu" data-pid="' + V.esc(x.pid) + '" data-k="' + V.esc(x.k) + '" data-sk="' + V.esc(x.sk || '') + '"' + (x.tv ? ' data-tv="1"' : '') + '>' + V.avatar(p ? p.avatar : 0, 'xs') + '<span class="truncate"><b>' + V.esc(p ? p.name : '') + '</b> ' + V.esc(x.n) + '</span></button>'; }).join('') : '';
    };
    drawList();
    var whoIs = function (e) { var b = e.target.closest('[data-pid]'); if (b) V.whoMenu(b, { pid: b.dataset.pid, k: b.dataset.k, sk: b.dataset.sk, tv: !!b.dataset.tv }); };
    V.$('.presence', view).onclick = whoIs;
    if (conv === 'alerts' && V.alertsThread) V.alertsThread(thread, drawList);
    else if (msgOff) thread.innerHTML = V.empty(V.t('Nothing new'), '', '', 'bell');
    else if (conv) openThread(conv, soc, drawList);
    else if (wide) {
      // (Nothing open: what's going on and what you can start — not an empty page. Nothing is opened for you, so
      // nothing is marked read before you've looked.)
      var pres2 = soc.presence || [], unread = soc.conversations.filter(function (c) { return c.unread > 0; });
      thread.innerHTML = '<div class="msg-idle"><h2>' + (unread.length ? V.plural(unread.reduce(function (a, c) { return a + c.unread; }, 0), 'new message') : V.t('Messages')) + '</h2>' +
        (pres2.length ? '<h3 class="small dim">' + V.t('Watching now') + '</h3><div class="msg-watching">' + pres2.slice(0, 4).map(function (x) { var pp = V.profileById(x.pid); return '<button class="msg-w" aria-haspopup="menu" data-pid="' + V.esc(x.pid) + '" data-k="' + V.esc(x.k) + '" data-sk="' + V.esc(x.sk || '') + '"' + (x.tv ? ' data-tv="1"' : '') + '>' + V.avatar(pp ? pp.avatar : 0, 'sm') + '<span><b>' + V.esc(pp ? pp.name : '') + '</b><small class="dim truncate">' + V.esc(x.n) + '</small></span>' + V.icon('play') + '</button>'; }).join('') + '</div>' : '') +
        '<p class="dim">' + V.t('Send a message, share what you’re watching, or start a watch party.') + '</p><div class="btn-row"><button class="btn primary" data-newmsg>' + V.icon('plus') + ' ' + V.t('New message') + '</button>' + (S.settings.allowParties ? '<a class="btn" href="#/together">' + V.icon('party') + ' ' + V.t('Pick something together') + '</a>' : '') + '</div></div>';
      thread.onclick = whoIs;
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

  /** A title in a message: its picture, name and what it is, with Play — or Join, while that party lasts. */
  function itemCard(m) {
    var it = V.entry(m.item.k) || (m.item.sk && V.entry(m.item.sk)); // (an episode of a series not opened here yet: its series)
    var show = it && it.t === 'episode' ? V.showOf(it) : null, href = it ? V.hrefOf(it) : '', live = it && (it.t === 'live' || it.t === 'radio');
    var party = m.party && parties[m.party], p = it && V.progressOf(it.k), half = !m.item.pos && V.midway(p), seen = it && p && p.w;
    var sub = !it ? V.t('Not available on your profile') : it.t === 'episode' ? V.epLabel(it) + (it.et ? ' · ' + it.et : '') : [it.y, it.t === 'show' ? V.t('Series') : live ? V.t('Channel') : it.d ? V.fmtLen(it.d) : V.t('Movie'), it.r ? '★ ' + it.r : ''].filter(Boolean).join(' · ');
    if (seen) sub += ' · ' + V.t('Watched');
    var tag = href ? 'a' : 'span';
    return '<div class="mcard"><' + tag + (href ? ' href="' + href + '"' : '') + ' class="mc-a">' + V.art((it && it.i) || m.item.i, m.item.n, 'art') + '<span class="mc-t"><b>' + V.esc(show ? show.n : m.item.n) + '</b><small>' + V.esc(sub) + (m.item.pos ? ' ' + V.t('· from {pos}', { pos: V.fmtDur(m.item.pos) }) : '') + '</small></span></' + tag + '>' +
      (party || it ? '<div class="mc-x">' + (party ? '<button class="btn sm primary" data-join="' + V.esc(m.party) + '">' + V.icon('party') + ' ' + V.t('Join') + '</button>' :
        '<button class="btn sm primary" data-play="' + V.esc(m.item.k) + '" data-sk="' + V.esc(m.item.sk || '') + '" data-pos="' + (m.item.pos || 0) + '">' + V.icon('play') + ' ' + (m.item.pos ? V.t('Play from {pos}', { pos: V.fmtDur(m.item.pos) }) : half ? V.t('Resume') : V.t('Play')) + '</button>' +
        (live ? '' : '<button class="btn sm" data-list="' + V.esc(V.unit(it).k) + '" aria-pressed="' + V.inList('list', V.unit(it).k) + '">' + V.icon(V.inList('list', V.unit(it).k) ? 'check' : 'plus') + ' ' + V.t('My List') + '</button>')) + '</div>' : '') +
      (m.party && !party ? '<small class="mc-o dim">' + V.t('That watch party is over') + '</small>' : '') + '</div>';
  }
  var PAGE = 80; // (as many as the server gives at a time: lib/social.js thread)
  function openThread(id, soc, drawList) {
    var other = id === 'all' ? { name: V.t('Everyone'), all: true } : V.profileById(id);
    if (!other) { thread.innerHTML = V.empty(V.t('Not found'), '', '<div class="btn-row empty-acts"><a class="btn" href="#/messages">' + V.t('Messages') + '</a></div>', 'chat'); return; }
    thread.innerHTML = '<header class="th-h"><a class="icon-btn back-btn" href="#/messages" aria-label="' + V.t('Back') + '">' + V.icon('back') + '</a>' + (other.all ? '<span class="avatar sm all">' + V.icon('users') + '</span>' : V.avatar(other.avatar, 'sm')) + '<h2>' + V.esc(other.name) + '</h2></header>' +
      '<div class="msgs" role="log"></div><form class="composer"><button type="button" class="icon-btn" data-attach aria-label="' + V.t('Share a title') + '">' + V.icon('plus') + '</button><textarea class="input" rows="1" placeholder="' + V.t('Message') + '" aria-label="' + V.t('Message') + '" maxlength="2000"></textarea><button class="icon-btn primary" aria-label="' + V.t('Send') + '">' + V.icon('send') + '</button></form>';
    var box = V.$('.msgs', thread), ta = V.$('textarea', thread);
    var msgs = [], more = false; // (more: there are earlier ones than these)
    var draw = function (stay) {
      var lastDay = '', y = box.scrollTop;
      box.innerHTML = (more ? '<p class="center"><button type="button" class="btn sm" data-earlier>' + V.t('Earlier messages') + '</button></p>' : '') + msgs.map(function (m) {
        var mine = m.from === S.profile.id;
        var p = V.profileById(m.from);
        var day = V.fmtDay(m.at);
        var sep = day !== lastDay ? '<div class="day-sep">' + V.esc(day) + '</div>' : '';
        lastDay = day;
        var item = '';
        if (m.item) {
          item = itemCard(m);
        }
        var reacts = Object.keys(m.reacts || {}).map(function (e) { var who = m.reacts[e]; return '<button class="react' + (who.indexOf(S.profile.id) >= 0 ? ' on' : '') + '" data-react="' + e + '" data-id="' + m.id + '">' + e + ' ' + who.length + '</button>'; }).join('');
        return sep + '<div class="msg' + (mine ? ' mine' : '') + '" data-id="' + m.id + '">' + (!mine && other.all ? V.avatar(p ? p.avatar : 0, 'xs') : '') + '<div class="bubble">' + (!mine && other.all ? '<div class="who">' + V.esc(p ? p.name : '') + '</div>' : '') + item + (m.text && !(m.party && m.item && /^Join my watch party: /.test(m.text)) ? '<div class="txt">' + V.esc(V.msgText(m)).replace(/\n/g, '<br>') + '</div>' : '') +
          '<div class="msg-meta"><time>' + V.fmtClock(m.at) + '</time><button class="icon-btn xs" data-more="' + m.id + '" aria-label="' + V.t('React or delete') + '">' + V.icon('smile') + '</button></div>' + (reacts ? '<div class="reacts">' + reacts + '</div>' : '') + '</div></div>';
      }).join('') || '<p class="dim center">' + V.t('No messages yet.') + '</p>';
      box.scrollTop = stay === true ? y : box.scrollHeight;
    };
    var here = function () { return document.documentElement.contains(box); };
    // (again: back after a break in the connection — what was sent, taken back or reacted to meanwhile never came.)
    var load = function (again) {
      return V.api('/api/messages/' + id).then(function (list) {
        if (!here()) return;
        // (Those asked for with "Earlier messages" stay.)
        var old = again && list.length ? msgs.filter(function (m) { return m.at < list[0].at; }) : [];
        if (!old.length) more = list.length >= PAGE;
        list = old.concat(list);
        if (!again || JSON.stringify(list) !== JSON.stringify(msgs)) { msgs = list; draw(); }
        V.api('/api/messages/' + id + '/read', { method: 'POST' }).then(function () { return V.loadSharedLists(); }).then(function (s) { soc.conversations = s.conversations; if (here()) drawList(); }).catch(function () {});
      }).catch(function (e) {
        if (again || !here()) return;
        box.innerHTML = '<p class="err center">' + V.esc(V.tm(e.message)) + '</p><p class="center"><button class="btn sm" data-again>' + V.t('Try again') + '</button></p>';
        V.$('[data-again]', box).onclick = function () { box.innerHTML = '<div class="spinner"></div>'; load(); };
      });
    };
    load();
    // (3.4.0: the last eighty were all there ever was to see, however long the two had been talking.)
    var earlier = function (b) {
      if (b.disabled || !msgs.length) return;
      b.disabled = true;
      V.api('/api/messages/' + id + '?before=' + msgs[0].at).then(function (list) {
        if (!here()) return;
        var h = box.scrollHeight, y = box.scrollTop;
        more = list.length >= PAGE; msgs = list.concat(msgs); draw(true);
        box.scrollTop = y + box.scrollHeight - h; // (what was being read stays where it was)
        var f = V.$('[data-earlier]', box) || V.$('.msg button', box);
        if (f) f.focus({ preventScroll: true });
      }, function (e) { b.disabled = false; V.fail(e); });
    };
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
      if ((b = e.target.closest('[data-earlier]'))) earlier(b);
      else if ((b = e.target.closest('[data-list]'))) V.toggle('list', b.dataset.list).then(function () { draw(true); });
      else if ((b = e.target.closest('[data-play]'))) playNamed(b.dataset.play, b.dataset.sk, +b.dataset.pos || undefined);
      else if ((b = e.target.closest('[data-join]'))) V.party.join(b.dataset.join);
      else if ((b = e.target.closest('[data-react]'))) V.api('/api/messages-react', { body: { id: b.dataset.id, emoji: b.dataset.react } }).catch(V.fail);
      else if ((b = e.target.closest('[data-more]'))) {
        var m = msgs.filter(function (x) { return x.id === b.dataset.more; })[0];
        V.menu(b, V.REACTIONS.map(function (em) { return { label: em, fn: function () { V.api('/api/messages-react', { body: { id: m.id, emoji: em } }).catch(V.fail); } }; }).concat(m.from === S.profile.id || S.profile.admin ? [{ sep: true }, { label: V.t('Delete message'), icon: 'trash', danger: true, fn: function () { V.del('/api/messages/' + m.id).catch(V.fail); } }] : []), { cls: 'pm-react' });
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
      V.on('message', function (m) { var c = m.to === 'all' ? 'all' : m.from === S.profile.id ? m.to : m.from; if (c !== id) return; if (msgs.some(function (x) { return x.id === m.id; })) return; if (m.party) parties[m.party] = { id: m.party }; var up = m.from !== S.profile.id && box.scrollHeight - box.scrollTop - box.clientHeight > 250; msgs.push(m); draw(up); if (m.from !== S.profile.id) read(); }), // (up: somebody is reading further up)
      V.on('react', function (d) { var m = msgs.filter(function (x) { return x.id === d.id; })[0]; if (m) { m.reacts = d.reacts; draw(true); } }),
      V.on('party', function (d) { if (d.kind === 'over' && parties[d.party]) { delete parties[d.party]; draw(true); } }),
      V.on('unsend', function (d) { msgs = msgs.filter(function (x) { return x.id !== d.id; }); draw(true); }),
      V.on('caught-up', function () { load(true); }),
    ];
    var prev = V.pageCleanup;
    V.pageCleanup = function () { offs.forEach(function (f) { f(); }); if (prev) prev(); };
    if (!V.device.touch && !V.tvMode) ta.focus(); // (on a TV this opened the on-screen keyboard on entering a conversation)
  }
});

// ---------------------------------------------------------------- somebody to send it to, or to watch it with
/** Everyone else here, for a title: who's here now first, then who talks most; .can false: not on their profile; .seen. */
V.peopleFor = function (it) {
  return V.api('/api/social?for=' + encodeURIComponent(it.k) + (it.sk ? '&sk=' + encodeURIComponent(it.sk) : '')).then(function (soc) {
    S.socialCache = Object.assign({}, S.socialCache, soc);
    var last = {};
    (soc.conversations || []).forEach(function (c) { last[c.id] = c.last ? c.last.at : 0; });
    return (soc.profiles || []).filter(function (p) { return p.id !== S.profile.id && !p.guest; }).sort(function (a, b) { return (b.can === false ? 0 : 1) - (a.can === false ? 0 : 1) || (b.online ? 1 : 0) - (a.online ? 1 : 0) || (last[b.id] || 0) - (last[a.id] || 0); });
  });
};
/** One of them: a picture to press. */
V.face = function (p, on) {
  var no = p.can === false;
  return '<button type="button" class="face" data-p="' + p.id + '" aria-pressed="' + !!on + '"' + (no ? ' disabled' : '') + '><span class="face-a">' + (p.all ? '<span class="avatar lg all">' + V.icon('users') + '</span>' : V.avatar(p.avatar, 'lg')) + (p.online ? '<i class="online" title="' + V.t('Online') + '"></i>' : '') + '<span class="face-ok">' + V.icon('check') + '</span></span><b class="truncate">' + V.esc(p.name) + '</b><small class="truncate">' + (no ? V.t('Can’t watch it') : p.seen ? V.t('Has seen it') : p.online ? V.t('Here now') : '') + '</small></button>';
};
/** On a title's page, what the household has to say of it: who sent it and with what words, who has seen it, who liked it. */
V.titleSocial = function (el, d) {
  if (!el) return;
  var who = function (id, liked) { var p = V.profileById(id); return p ? '<span class="ts-p">' + V.avatar(p.avatar, 'xs') + V.esc(p.name) + (liked ? V.icon('thumbupf', 'ts-l') : '') + '</span>' : ''; };
  var liked = d.likedBy || [], seen = d.watchedBy || [], from = d.sent && V.profileById(d.sent.by);
  var likedOnly = liked.filter(function (id) { return seen.indexOf(id) < 0; });
  var a = seen.map(function (id) { return who(id, liked.indexOf(id) >= 0); }).join(''), b = likedOnly.map(function (id) { return who(id, true); }).join('');
  el.innerHTML = (from ? '<a class="ts-from" href="#/messages/' + V.esc(d.sent.by) + '">' + V.avatar(from.avatar, 'xs') + '<span>' + (d.sent.text ? '<b>' + V.esc(from.name) + '</b> “' + V.esc(d.sent.text) + '”' : V.t('{name} sent you this', { name: '<b>' + V.esc(from.name) + '</b>' })) + '</span></a>' : '') +
    (a ? '<span class="dim">' + V.t('Also watched by') + '</span> ' + a : '') + (b ? '<span class="dim">' + V.t('Liked by') + '</span> ' + b : '');
};
/**
 * Send a title to somebody (3.2.0): one press on their picture and it's sent — pressed again, it's taken back. (It was a
 * tick and then Send.) What's written goes along; written afterwards, with the next one.
 */
V.shareDialog = function (it, opts) {
  opts = opts || {};
  if (V.areaOff('messages')) { V.toast(V.t('Messages are switched off on this server.')); return Promise.resolve(); }
  var pos = opts.pos || 0, sent = {};
  return V.dialog({
    title: V.t('Send “{n}”', { n: it.n }), cls: 'people-dlg',
    body: '<div class="faces" tabindex="-1" autofocus><div class="spinner" role="progressbar" aria-label="' + V.t('Loading') + '"></div></div>' +
      '<input class="input" data-msg maxlength="2000" aria-label="' + V.t('Message (optional)') + '" placeholder="' + V.t('A few words to go with it (optional)') + '">' +
      (pos ? '<label class="check"><input type="checkbox" data-pos checked><span>' + V.t('Start at {pos}', { pos: V.fmtDur(pos) }) + '</span></label>' : ''),
    actions: [{ label: V.t('Done'), primary: true }],
    // (3.0.10: opened at once, the people in it once they're known: with a busy server nothing at all happened for seconds,
    // and a second press opened a second one.)
    onOpen: function (d, finish) {
      var box = V.$('.faces', d), msg = V.$('[data-msg]', d);
      V.peopleFor(it).then(function (ppl) {
        if (!ppl.length) { finish(); V.toast(V.t('There’s nobody else to send it to yet. Add more profiles first.')); return; }
        if (ppl.length > 1) ppl = ppl.concat([{ id: 'all', name: V.t('Everyone'), all: true }]);
        box.innerHTML = ppl.map(function (p) { return V.face(p, false); }).join('');
        // (A remote goes on from the first name; a message begun meanwhile isn't interrupted.)
        var f0 = V.$('.face:not([disabled])', box);
        if (!msg.value && f0) f0.focus({ preventScroll: true });
      }).catch(function (e) { finish(); V.fail(e); });
      box.addEventListener('click', function (e) {
        var f = e.target.closest('.face');
        if (!f || f.disabled || f._busy) return;
        var id = f.dataset.p, note = V.$('small', f), was = f._note === undefined ? (f._note = note.textContent) : f._note;
        f._busy = true;
        if (sent[id]) {
          f.setAttribute('aria-pressed', 'false'); note.textContent = was;
          V.del('/api/messages/' + sent[id]).catch(V.fail).then(function () { delete sent[id]; f._busy = false; });
          return;
        }
        f.setAttribute('aria-pressed', 'true'); note.textContent = V.t('Sent');
        var usePos = V.$('[data-pos]', d) && V.$('[data-pos]', d).checked;
        V.api('/api/messages', { body: { to: id, text: msg.value, item: { k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || (V.showOf(it) || {}).i || '', pos: usePos ? pos : 0 } } }).then(function (m) { sent[id] = m.id; f._busy = false; V.announce(V.t('Sent')); }, function (x) { f._busy = false; f.setAttribute('aria-pressed', 'false'); note.textContent = was; V.fail(x); });
      });
    },
  });
};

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

// Titles others have sent: Home's row of them. (Kept on the device from one visit to the next, so that the row is there as
// Home is first drawn.)
V.sentList = function () { return S.profile ? V.ls.get('sent.' + S.profile.id, []) || [] : []; };
V.noteSent = function (list, quiet) {
  if (!list || !S.profile || !V.ls) return;
  var had = {}, k = 'sent.' + S.profile.id;
  list = list.filter(function (x) { var key = x.item.sk || x.item.k; return !had[key] && (had[key] = 1); }).slice(0, 20);
  var sig = function (l) { return l.map(function (x) { return x.from + x.item.k; }).join(); };
  if (sig(list) === sig(V.sentList())) return;
  V.ls.set(k, list);
  if (!quiet && document.body.dataset.page === 'home' && V.redraw) V.redraw();
};
/** Those still to be seen, as cards: { it, opts }. */
V.sentToMe = function () {
  return V.sentList().map(function (x) {
    var it = V.entry(x.item.sk || x.item.k) || V.entry(x.item.k), p = it && V.progressOf(it.k), who = V.profileById(x.from);
    return !it || (p && p.w) || it.t === 'live' || it.t === 'radio' ? null : { it: it, opts: who ? { sub: V.t('From {name}', { name: who.name }) } : {} };
  }).filter(Boolean);
};

// Incoming messages while elsewhere in the app.
var notes = {}; // (conversation → what closes its note)
V.on('route', function (r) { if (r && r.name === 'messages') { Object.keys(notes).forEach(function (c) { if (notes[c]) notes[c](); }); notes = {}; } }); // (they lay over the box to write in)
V.on('message', function (m) {
  if (m.from === S.profile.id) return;
  if (V.areaOff('messages') && !m.party) return; // (switched off: only a watch-party invite still gets through)
  if (m.item && !m.party) V.noteSent([{ from: m.from, at: m.at, item: m.item }].concat(V.sentList()), true);
  // (On the messages page it appears by itself — unless a film started from there is over it, or the phone shows
  // something else: a party's invite, or a message, went by unsaid.)
  if (document.body.dataset.page === 'messages' && V.pageSeen() && !m.party) return;
  S.unread = (S.unread || 0) + 1;
  V.updateUnread();
  var p = V.profileById(m.from);
  var conv = m.to === 'all' ? 'all' : m.from;
  var text = (p ? p.name : V.t('Someone')) + ': ' + (m.party ? V.t('invited you to a watch party') : m.item ? V.t('sent you “{n}”', { n: m.item.n }) + (m.text ? ' — ' + m.text : '') : m.text);
  V.systemNote(text, { tag: 'message:' + conv }, m.party ? '#/party/' + m.party : '#/messages/' + conv);
  if (m.party) return; // (a card of its own, that waits for an answer: V.party.asked)
  // (3.2.0: over a film that fills the screen, only who it's from, small and gone in a moment — on a children's profile
  // nothing at all: it's in Messages, and the number at the top says so, once the film is over.)
  if (V.watch && V.watch.it && !V.watch.mini && !V.watch.dock) { if (!S.profile.kids && V.player && V.player.osd) V.player.osd((p ? p.name : V.t('Someone')) + ': ' + (m.item ? V.t('sent you “{n}”', { n: m.item.n }) : V.t('New message')), 2500); return; }
  // (One note for a conversation, the latest: three messages from somebody were three notes, one above the other.)
  if (notes[conv]) notes[conv]();
  notes[conv] = V.toast(text, { action: { label: m.item && !m.text ? V.t('Look') : V.t('Open'), fn: function () { V.router.go('#/messages/' + conv); } }, ms: 9000 });
});
// (What somebody makes of what you've sent: it was only to be seen in the conversation, when that happened to be open. 3.4.0)
V.on('react', function (d) {
  if (!d.who || !S.profile || d.from !== S.profile.id || V.areaOff('messages') || !V.pageSeen() || document.body.dataset.page === 'messages') return;
  var p = V.profileById(d.who), conv = d.to === 'all' ? 'all' : d.who;
  V.toast((d.n ? V.t('{name} {emoji} “{what}”', { name: p ? p.name : V.t('Someone'), emoji: d.emoji, what: d.n }) : (p ? p.name : V.t('Someone')) + ' ' + d.emoji), { action: { label: V.t('Open'), fn: function () { V.router.go('#/messages/' + conv); } }, ms: 6000 });
});
// (Taken back before it was read: the number at the top goes too. 3.4.0)
['read', 'unsend'].forEach(function (n) { V.on(n, V.debounce(function () { V.api('/api/social').then(function (s) { S.socialCache = s; S.unread = s.unread; V.updateUnread(); }).catch(function () {}); }, 300)); });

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

  /**
   * Watch it with somebody: who, and it starts. Nobody is asked by themselves, except the only grown-up who's here just now.
   * (The two choices — only I can pause, one connection for everyone — were in between; they're folded away.)
   */
  function startDialog(it) {
    if (!it) return;
    // (A series: the episode Play would start. The party was for the series itself, and went on to the episode a moment later.)
    var ep = it.t === 'show' && V.loadEpisodes ? V.loadEpisodes(it).then(function (eps) { var r = V.resumePoint(it, eps); if (!r.ep) throw new Error(V.t('No episodes found')); return r; }) : null;
    if (ep) ep.catch(function () {});
    var live = it.t === 'live' || it.t === 'radio';
    // (Whether the provider limits connections decides if the party shares one by default.)
    var lim = V.api('/api/play/sources', { body: { k: it.k, origin: location.origin } }).then(function (r) { return ((r.sources || [])[0] || {}).limit || 0; }, function () { return 0; });
    var sh = V.showOf ? V.showOf(it) : null, online = {};
    var dlg = null;
    if (ep) ep.then(function (r) { var h = dlg && V.$('.faces-w', dlg); if (h) h.textContent = V.epLabel(r.ep) + (r.ep.et ? ' · ' + r.ep.et : ''); }).catch(function () {});
    V.dialog({
      title: V.t('Watch “{n}” together', { n: it.t === 'episode' && sh ? sh.n + ' · ' + V.epLabel(it) : it.n }), cls: 'people-dlg',
      body: '<div class="faces" tabindex="-1" autofocus><div class="spinner" role="progressbar" aria-label="' + V.t('Loading') + '"></div></div>' +
        '<p class="faces-w"></p><p class="dim small faces-h">' + V.t('Everyone sees the same moment. Pause and skip go for all of you.') + '</p>' +
        '<details class="party-more"><summary>' + V.t('More choices') + '</summary>' +
        '<label class="check"><input type="checkbox" data-host-only><span>' + V.t('Only I can pause and skip') + '</span></label>' +
        '<label class="check"><input type="checkbox" data-share><span>' + V.t('Share one connection') + ' <small class="dim">' + V.t('— the server fetches it once for everyone') + '<span data-lim></span></small></span></label></details>',
      actions: [{ label: V.t('Cancel') }, { label: V.t('Start'), primary: true, fn: function (d) {
        var invite = V.$$('.face[aria-pressed=true]', d).map(function (x) { return x.dataset.p; });
        if (!invite.length) { V.toast(V.t('Pick who to watch with')); return false; }
        var hostOnly = V.$('[data-host-only]', d).checked, share = V.$('[data-share]', d);
        return Promise.all([lim, ep]).then(function (rs) {
          var limit = rs[0];
          if (rs[1]) it = rs[1].ep;
          var pos = V.watch.it && V.watch.it.k === it.k && V.player.vod ? V.player._seekFrom() : undefined, pr = V.progressOf ? V.progressOf(it.k) : null;
          // (Half watched: from there, as Play would. It started everybody at the beginning.)
          if (pos === undefined && rs[1]) pos = rs[1].pos || 0;
          if (pos === undefined) pos = !live && V.midway(pr) ? Math.max(0, pr.p - 5) : 0;
          return V.api('/api/party', { body: { k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || (sh || {}).i || '', pos: pos, invite: invite, share: share._set ? share.checked : limit > 0 } });
        }).then(function (p) {
          if (hostOnly) V.api('/api/party/' + p.id + '/settings', { body: { hostOnly: true } }).catch(function () {});
          // (Those who are here now are waited for; somebody who isn't may be hours.)
          enter(p, true, live ? [] : invite.filter(function (x) { return online[x]; }));
          if (live || !hold) V.toast(V.t('Invites sent'));
        });
      } }],
      onOpen: function (d, finish) {
        dlg = d;
        var go = V.$('.dlg-f .primary', d), share = V.$('[data-share]', d);
        if (go) go.disabled = true;
        share.onchange = function () { share._set = true; };
        lim.then(function (limit) { if (!(limit > 0)) return; if (!share._set) share.checked = true; V.$('[data-lim]', d).textContent = ' ' + V.t('(your provider allows {x} at a time)', { x: (limit === 1 ? V.t('one stream') : V.t('{limit} streams', { limit: limit })) }); });
        V.peopleFor(it).then(function (ppl) {
          if (!ppl.length) { finish(); V.toast(V.t('There’s nobody else to invite yet.')); return; }
          var here = ppl.filter(function (p) { return p.online && p.can !== false && !p.kids; });
          ppl.forEach(function (p) { online[p.id] = p.online; });
          V.$('.faces', d).innerHTML = ppl.map(function (p) { return V.face(p, here.length === 1 && here[0] === p); }).join('');
          var set = function () { if (go) go.disabled = !V.$('.face[aria-pressed=true]', d); };
          set();
          V.$('.faces', d).onclick = function (e) { var f = e.target.closest('.face'); if (!f || f.disabled) return; f.setAttribute('aria-pressed', String(f.getAttribute('aria-pressed') !== 'true')); set(); };
          var f0 = here.length === 1 && go ? go : V.$('.face:not([disabled])', d); if (f0) f0.focus({ preventScroll: true });
        }).catch(function (e) { finish(); V.fail(e); });
      },
    });
  }

  // ---------------------------------------------------------------- with somebody who's watching already
  var hoped = {}; // (who was asked → until when their yes is waited for)
  /** Asks them; their yes makes the party, and this page joins it by itself. */
  function withThem(pid) {
    var p = V.profileById(pid), name = p ? p.name : V.t('Someone');
    return V.api('/api/party/ask', { body: { to: pid } }).then(function () {
      var until = hoped[pid] = Date.now() + 120000;
      setTimeout(function () { if (hoped[pid] === until && !cur) { delete hoped[pid]; V.toast(V.t('{name} hasn’t answered.', { name: name })); } }, 120500); // (a yes that comes later is an invitation like any other)
      V.toast(V.t('Asked {name}. It starts here when they say yes.', { name: name }), { ms: 7000 }); }).catch(V.fail);
  }
  /** Here, somebody wants to watch along: what's on goes on, with them. */
  function letIn(pid) {
    var it = V.watch.it;
    if (cur) { V.api('/api/messages', { body: { to: pid, text: 'Join my watch party: ' + cur.n, party: cur.id, item: { k: cur.k, sk: cur.sk, n: cur.n, t: cur.t, i: cur.i } } }).catch(V.fail); return; }
    if (!it) return;
    var live = it.t === 'live' || it.t === 'radio';
    V.api('/api/play/sources', { body: { k: it.k, origin: location.origin } }).then(function (r) { return ((r.sources || [])[0] || {}).limit || 0; }, function () { return 0; }).then(function (limit) {
      return V.api('/api/party', { body: { k: it.k, sk: it.sk || undefined, n: it.n, t: it.t, i: it.i || (V.showOf(it) || {}).i || '', pos: V.player.vod ? V.player._seekFrom() : 0, invite: [pid], share: limit > 0 } });
    }).then(function (p) { enter(p, true, live ? [] : [pid]); }).catch(V.fail);
  }

  function join(id, orElse) {
    V.api('/api/party/' + id + '/join', { method: 'POST' }).then(function (p) {
      var t0 = Date.now();
      return V.entryOf(p.k, p.sk).then(function () { if (p.now) p.now += Date.now() - t0; enter(p, false); });
    }).catch(orElse || V.fail);
  }

  function enter(p, host, waitFor) {
    // Already in another party: leave it first (the server would go on counting you in it).
    if (cur && cur.id !== p.id) leave();
    cur = p;
    drop(p.id);
    if (typeof p.now === 'number') skew = p.now - Date.now();
    var it = V.entry(p.k);
    if (!it) { V.toast(V.t('That isn’t available on your profile'), { error: true }); return leave(); }
    var st = p.state;
    sent = waiting = 0; setPace(1); lead = 4;
    joined = host ? null : p.state;
    if (host) holdFor(waitFor || []);
    // (It's on here already, and goes on as it is: it was started again, from the provider, to watch the same thing.)
    var on = host && !p.share && V.watch.it && V.watch.it.k === it.k && V.player.started;
    if (!on) { V.play(it, { startAt: it.t === 'live' || it.t === 'radio' ? 0 : target(st), party: true, fromParty: true }); openedAt = Date.now(); }
    else { if (V.watch.mini && V.setMini) V.setMini(false); setTimeout(function () { if (hold) held(); else send(); }, 0); }
    document.body.classList.add('in-party');
    V.$('[data-a=party]', V.player.host).classList.add('on');
    clearInterval(hb);
    // (3.4.0: not while the host's own stream has run dry: it stood at one place, and each time it said so everyone else went
    // back to it, the same twelve seconds over and over.)
    hb = setInterval(function () { if (cur && cur.host === me() && V.player.started && !V.player.video.paused && !(V.player.video.readyState < 3)) send(true); }, 12000);
    count();
    // (The chat beside the picture where there's room for both. On a phone or a TV it lay over the film: it's a button there.)
    if (!V.tvMode && window.innerWidth >= 1100 && !(V.device && V.device.touch)) setTimeout(function () { if (cur && V.watch.side !== 'party') V.openSide('party'); }, 400);
  }

  // ---------------------------------------------------------------- waiting for who's been asked
  // (3.2.0: it started at once, and whoever was asked had missed the first minute by the time they'd said yes. Now it
  // stands still at its first picture until they're here — or can't, or whoever asked starts it.)
  var hold = null; // { ids, here: { pid: 1 }, T }
  function holdFor(ids) { endHold(); goOn = false; if (ids.length) { hold = { ids: ids, here: {} }; drawHold(); } }
  function held() {
    var p = V.player;
    if (!p.video.paused) p.video.pause();
    send();
    drawHold();
  }
  function endHold() { if (hold) clearTimeout(hold.T); hold = null; var b = V.player && V.$('.party-wait', V.player.host); if (b && b.parentNode) b.parentNode.removeChild(b); }
  function release() {
    if (!hold) return;
    endHold();
    var v = V.player.video;
    if (V.player.started && v.paused) { var pl = v.play(); if (pl && pl.catch) pl.catch(function () {}); }
    // (Just then on its way to another copy of the film, which starts as this one stood: paused. It plays once it's there.)
    else if (!V.player.started) goOn = true;
    // (Nobody who was asked can come: a film like any other.)
    if (cur.members.length < 2 && !(cur.invited || []).some(function (x) { return x.s === 'asked'; })) { leave(); if (V.watch.side === 'party') V.closeSide(); return; }
    setTimeout(send, 0);
  }
  var goOn = false;
  function lookHold() {
    if (!hold || !cur) return;
    var st = function (id) { return cur.members.indexOf(id) >= 0 ? 'here' : (cur.invited || []).some(function (x) { return x.id === id && x.s === 'no'; }) ? 'no' : ''; };
    var here = hold.ids.filter(function (id) { return st(id) === 'here'; }), out = hold.ids.filter(function (id) { return !st(id); });
    drawHold();
    clearTimeout(hold.T);
    // (A moment for it to be ready on their screen too.)
    if (!out.length && here.length) hold.T = setTimeout(release, 2500);
  }
  function drawHold() {
    var host = V.player && V.player.host;
    if (!hold || !cur || !host || !V.player.started) return; // (still loading: that has the middle of the screen)
    var b = V.$('.party-wait', host);
    if (!b || !b.parentNode) {
      b = document.createElement('div');
      b.className = 'party-wait';
      b.setAttribute('role', 'status');
      (V.$('.vp', host) || host).appendChild(b);
      b.onclick = function (e) { e.stopPropagation(); if (e.target.closest('[data-now]')) release(); };
    }
    var name = function (id) { return (V.profileById(id) || {}).name || ''; }, no = (cur.invited || []).filter(function (x) { return x.s === 'no'; }).map(function (x) { return x.id; });
    var out = hold.ids.filter(function (id) { return cur.members.indexOf(id) < 0 && no.indexOf(id) < 0; }), here = hold.ids.filter(function (id) { return cur.members.indexOf(id) >= 0; });
    var said = out.length ? V.t('Waiting for {names}…', { names: out.map(name).join(', ') }) : here.length ? V.t('Everyone’s here') : V.t('{names} can’t just now', { names: hold.ids.map(name).join(', ') });
    b.innerHTML = '<div class="pw-f">' + hold.ids.map(function (id) { return '<span class="pw-a' + (here.indexOf(id) >= 0 ? ' here' : '') + '">' + V.avatar((V.profileById(id) || {}).avatar || 0, 'sm') + (here.indexOf(id) >= 0 ? '<i>' + V.icon('check') + '</i>' : '') + '</span>'; }).join('') + '</div><b>' + V.esc(said) + '</b>' + (here.length && !out.length ? '' : '<button type="button" class="btn sm primary" data-now>' + (out.length || here.length ? V.t('Start now') : V.t('Watch anyway')) + '</button>');
    if (V.tvMode) { var n = V.$('[data-now]', b); if (n) n.focus(); }
  }

  // ---------------------------------------------------------------- being asked
  // An invitation waits for an answer: a card at the top of a phone or a computer, on a TV a question that has the remote.
  // Over a film that fills the screen it's small and goes again; it's back when that's paused, made small or over. It goes
  // by itself when it's answered on another of this person's screens, or the party is over.
  var asks = {}, box = null, boxOf = '';
  var full = function () { return !!(V.watch && V.watch.it && !V.watch.mini && !V.watch.dock); };
  function askedTo(a) {
    if (!a || !a.id || (cur && cur.id === a.id) || (S.settings && S.settings.allowParties === false) || (S.profile && S.profile.guest)) return;
    // (Asked for from here: that's the yes.)
    if (hoped[a.by] > Date.now()) { delete hoped[a.by]; join(a.id); return; }
    asks[a.id] = a;
    showAsk(a);
  }
  function drop(id) { delete asks[id]; if (boxOf === id) shut(); }
  function shut() { var b = box; box = null; boxOf = ''; if (!b) return; clearTimeout(b._T); if (b._finish) b._finish(null); else if (b.parentNode) b.parentNode.removeChild(b); }
  function answer(id, yes) {
    var a = asks[id];
    drop(id);
    if (a && a.back && !yes) { V.api('/api/party/' + id + '/leave', { method: 'POST' }).catch(function () {}); return; }
    if (a && a.wants) { if (yes) letIn(a.by); else V.api('/api/party/ask', { body: { to: a.by, no: true } }).catch(function () {}); return; }
    if (yes) join(id); else V.api('/api/party/' + id + '/decline', { method: 'POST' }).catch(function () {});
  }
  function showAsk(a, again) {
    if (box && boxOf === a.id && !again) return;
    shut();
    var who = V.profileById(a.by), name = who ? who.name : V.t('Someone'), quiet = full() && !(V.player.started && V.player.video.paused), it = V.entry(a.k), sh = it && V.showOf ? V.showOf(it) : a.sk && V.entry(a.sk);
    var what = V.esc(sh && a.t === 'episode' ? sh.n + (it ? ' · ' + V.epLabel(it) : '') : a.n || '');
    // (wants: this one is watching, and somebody would like to watch along.)
    // (back: it was on here with them, until this screen's browser gave up. 3.4.0)
    var title = a.wants ? V.t('{name} would like to watch along', { name: name }) : a.back ? V.t('Carry on watching with {name}?', { name: name }) : V.t('{name} wants to watch with you', { name: name }), yes = a.wants ? V.t('Together') : V.t('Join'), said = V.esc(title);
    boxOf = a.id;
    if (V.tvMode && !quiet) {
      var at = Date.now();
      V.dialog({ title: title, cls: 'ask-dlg', body: '<div class="ask-b">' + V.art(a.i, a.n, 'art') + '<div>' + V.avatar(who ? who.avatar : 0, 'sm') + '<b>' + what + '</b></div></div>',
        actions: [{ label: V.t('Not now'), value: 'no' }, { label: yes, primary: true, fn: function () { return Date.now() - at < 700 ? false : 'yes'; } }], // (an OK meant for what was on the screen a moment ago isn't an answer)
        onOpen: function (d) { box = d; },
        onClose: function (v) { if (box && boxOf === a.id) { box = null; boxOf = ''; answer(a.id, v === 'yes'); } } });
      return;
    }
    var b = box = document.createElement('div');
    b.className = 'ask' + (quiet ? ' quiet' : '');
    b.setAttribute('role', 'alertdialog'); b.setAttribute('aria-label', title);
    b.innerHTML = '<span class="ask-a">' + V.avatar(who ? who.avatar : 0, 'sm') + '</span><span class="ask-t"><b>' + said + '</b><small class="truncate">' + what + '</small></span>' +
      (quiet && V.tvMode ? '<small class="ask-h">' + V.t('Pause to answer') + '</small>' : '<span class="ask-x"><button type="button" class="btn sm" data-no>' + V.t('Not now') + '</button><button type="button" class="btn sm primary" data-yes>' + yes + '</button></span>');
    b.onclick = function (e) { e.stopPropagation(); if (e.target.closest('[data-yes]')) answer(a.id, true); else if (e.target.closest('[data-no]')) answer(a.id, false); };
    // (In the player when that fills the screen: with the browser's own full screen nothing else is seen.)
    (full() ? V.$('.vp', V.player.host) || document.body : document.body).appendChild(b);
    if (quiet) b._T = setTimeout(function () { if (box === b) { box = null; boxOf = ''; if (b.parentNode) b.parentNode.removeChild(b); } }, 15000);
    else if (navigator.vibrate) try { navigator.vibrate([60, 60, 60]); } catch (e) {}
  }
  /** What's still to be answered, once there's no film in the way (any more). */
  function askAgain() { var id = Object.keys(asks).pop(); if (id && (!box || (box.classList && box.classList.contains('quiet')))) showAsk(asks[id], true); }
  // (Asked while this device was off, or the app closed: found when it connects.)
  var look = V.debounce(function () {
    if (!S.profile || S.profile.guest || (S.settings && S.settings.allowParties === false)) return;
    V.api('/api/parties').then(function (list) {
      if (!Array.isArray(list)) return;
      Object.keys(asks).forEach(function (id) { if (!asks[id].wants && !list.some(function (p) { return p.id === id; })) drop(id); });
      list.forEach(function (p) { if (p.members.indexOf(me()) < 0 && (p.invited || []).some(function (x) { return x.id === me() && x.s === 'asked'; }) && !asks[p.id]) askedTo({ id: p.id, by: p.host, k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i });
        // (In it from this very screen, whose page isn't: the browser gave up in the middle, and here's its front page. The
        // others saw somebody who wasn't there, and there was no way back in. 3.4.0)
        else if (p.out && !cur && !asks[p.id] && V.entry(p.k)) { var w = p.host !== me() ? p.host : p.members.filter(function (x) { return x !== me(); })[0]; if (w) askedTo({ id: p.id, by: w, back: true, k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i }); } });
    }).catch(function () {});
  }, 2500);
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
    if (hold) { held(); return; }
    if (goOn) { goOn = false; if (V.player.video.paused) { var pg = V.player.video.play(); if (pg && pg.catch) pg.catch(function () {}); } send(); return; }
    if (cur.host === me() && !(first && first.from)) { if (!V.player.video.paused) send(true); return; } // (first: back in it after its browser gave up. It goes by what the others are at)
    // (As it was made, before the host has said anything: nobody has paused it.)
    if (first && cur.state === first && !first.playing && !first.pos && !first.from) return;
    // (Someone has just jumped, and the host may be starting too: how far on the others really are, it says itself.)
    follow(cur.state, true, !first && !cur.state.quiet, true);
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
  function follow(st, soft, near, fresh) {
    var p = V.player;
    if (!p.started) { if (p.vod && !soft) p.seek(target(st), true); return; } // (the rest once it has started: see started)
    var rate = st.rate || 1, x = 0, ms = 0;
    if (p.vod) {
      var t = target(st), off = t - p._seekFrom(), again = !!(p.sessionId || p.mb);
      // (3.2.0: a second apart was let be, and two phones in one room were an echo of each other. Paused: on the same picture.
      // Playing: made up for in the next seconds, too little faster or slower to be heard.)
      if (Math.abs(off) <= 1.5 && Math.abs(off) > (st.playing ? 0.25 : 0.12)) {
        if (!st.playing || (fresh && loaded(p, t))) { if (loaded(p, t)) p.seek(t, true); } // (fresh: only just started here, nobody minds a small jump)
        else { x = off > 0 ? 1.05 : 0.95; ms = Math.abs(off / rate / 0.05) * 1000; }
      }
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
      cur.members = p.members; cur.host = p.host; cur.hostOnly = p.hostOnly; cur.chat = p.chat; cur.invited = p.invited; cur.away = p.away;
      drawMembers(); drawChat(); drawShare(); lookHold();
      waiting = 0;
      if (typeof p.share === 'boolean' && p.share !== !!cur.share) apply({ party: id, kind: 'settings', hostOnly: p.hostOnly, share: p.share });
      if (V.player.started) apply({ party: id, kind: 'state', state: p.state, k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i });
    }).catch(function (e) { over(e); });
  }

  function changeItem(it) { if (cur && it) setTimeout(send, 800); }

  var leaving = {}; // (who → the timer after which they count as gone)
  function hasLeft(id, led) {
    cur.members = cur.members.filter(function (x) { return x !== id; }); cur.away = (cur.away || []).filter(function (x) { return x !== id; });
    var l = V.profileById(id), gone = V.t('{name} left.', { name: l ? l.name : V.t('Someone') });
    if (alone(gone)) return;
    V.toast(gone + (led && cur.hostOnly ? ' ' + V.t('You’re in charge now.') : ''));
    drawMembers(); drawShare();
    if (hold) lookHold();
  }
  /** Nobody else is in it any more, nor still to come: this one is a film like any other again. */
  function alone(why) {
    if (!cur || cur.members.length > 1 || (cur.invited || []).some(function (x) { return x.s === 'asked'; })) return false;
    endHold();
    leave();
    if (V.watch.side === 'party') V.closeSide();
    V.toast(why + ' ' + V.t('You’re watching on your own now.'), { ms: 6000 });
    return true;
  }

  function apply(d) {
    if (d.kind === 'ask') { if (V.watch.it) askedTo({ id: 'w:' + d.who, by: d.who, wants: true, k: V.watch.it.k, sk: V.watch.it.sk, n: V.watch.it.n, t: V.watch.it.t, i: V.watch.it.i }); return; }
    if (d.kind === 'wont') { var wp = V.profileById(d.who); if (hoped[d.who]) { delete hoped[d.who]; V.toast(V.t('{names} can’t just now', { names: wp ? wp.name : V.t('Someone') })); } return; }
    if ((d.kind === 'over' || ((d.kind === 'join' || d.kind === 'no') && d.who === me())) && (!cur || cur.id !== d.party)) drop(d.party);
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
      // (Somebody who's here already has pressed play: no more waiting for the rest.)
      if (hold && d.state.playing) endHold();
      if (d.k !== (V.watch.it && V.watch.it.k)) { var nit = V.entry(d.k); if (nit) { V.play(nit, { startAt: nit.t === 'live' || nit.t === 'radio' ? 0 : target(d.state), fromParty: true }); openedAt = Date.now(); }
        else V.entryOf(d.k, d.sk).catch(function () { return null; }).then(function (e) {
          // (Not one this profile has: on with what's playing here, out of the party, and said — it was in a party that
          // watched something else.)
          if (!e && cur && cur.id === d.party && cur.k === d.k) { leave(); V.toast(V.t('They went on to something that isn’t on your profile. You’ve left the watch party.'), { ms: 8000 }); return; }
          if (e && cur && cur.id === d.party && cur.k === d.k) apply({ party: d.party, kind: 'state', state: cur.state, k: cur.k, sk: cur.sk, n: cur.n, t: cur.t, i: cur.i }); });
        return; } // (live: from the edge, as on joining)
      // (What to say on the screen: only a play or a pause — the host's place comes again every 12 seconds, and each
      // time everyone else read "Alex pressed play". Nor one that's still loading: its video says "paused".)
      var pressed = p.started && p.video.paused === !!d.state.playing && !(was && !!was.playing === !!d.state.playing);
      follow(d.state, !!d.state.quiet);
      var who = V.profileById(d.state.by);
      if (who && pressed) p.osd(who.name + (d.state.playing ? ' ' + V.t('pressed play') : ' ' + V.t('paused')), 1500);
    } else if (d.kind === 'chat') { if (d.id && cur.chat.some(function (x) { return x.id === d.id; })) return; cur.chat.push(d); drawChat(); if (V.watch.side !== 'party' && d.who !== me()) { unheard++; count(); said(d); } }
    else if (d.kind === 'emoji') floatEmoji(d.emoji);
    else if (d.kind === 'join') {
      clearTimeout(leaving[d.who]); delete leaving[d.who];
      var again = cur.members.indexOf(d.who) >= 0;
      if (!again) cur.members.push(d.who);
      cur.invited = (cur.invited || []).filter(function (x) { return x.id !== d.who; }); cur.away = (cur.away || []).filter(function (x) { return x !== d.who; });
      var j = V.profileById(d.who); if (j && d.who !== me() && !again) V.toast(V.t('{name} is here', { name: j.name }));
      drawMembers();
      if (hold) lookHold(); else if (cur.host === me()) setTimeout(send, 500);
    }
    else if (d.kind === 'asked') { cur.invited = (cur.invited || []).filter(function (x) { return x.id !== d.who; }).concat([{ id: d.who, s: 'asked' }]); drawMembers(); }
    else if (d.kind === 'no') {
      cur.invited = (cur.invited || []).filter(function (x) { return x.id !== d.who; }).concat([{ id: d.who, s: 'no' }]);
      var nn = V.profileById(d.who), can = V.t('{names} can’t just now', { names: nn ? nn.name : V.t('Someone') });
      drawMembers();
      if (hold) lookHold(); else if (!alone(can + '.')) V.toast(can);
    }
    // (Their devices are gone — a battery, the app closed: the others go on, and see it. They're back in as they come back.)
    else if (d.kind === 'away' || d.kind === 'back') {
      cur.away = (cur.away || []).filter(function (x) { return x !== d.who; }).concat(d.kind === 'away' ? [d.who] : []);
      var aw = V.profileById(d.who);
      if (aw && d.who !== me()) p.osd(d.kind === 'away' ? V.t('{name}’s screen has gone — carry on, or wait', { name: aw.name }) : V.t('{name} is back', { name: aw.name }), 3000);
      drawMembers();
    }
    else if (d.kind === 'over') { leave(true); if (V.watch.side === 'party') V.closeSide(); V.toast(V.t('That watch party has ended.')); }
    // (Left on another of this person's screens; this one stays.)
    else if (d.kind === 'leave' && d.who === me()) resync();
    else if (d.kind === 'leave') {
      var led = cur.host !== me() && d.host === me();
      cur.host = d.host;
      // (A moment first: someone in it on two screens, who leaves it on one, is back in it at once from the other.)
      clearTimeout(leaving[d.who]);
      leaving[d.who] = setTimeout(function () { delete leaving[d.who]; if (cur && cur.id === d.party) hasLeft(d.who, led); }, 1000);
    }
    else if (d.kind === 'settings') {
      if (!!cur.hostOnly !== !!d.hostOnly) {
        cur.hostOnly = d.hostOnly; drawShare();
        var hw = V.profileById(cur.host);
        if (cur.host !== me()) V.toast(d.hostOnly ? V.t('Only {name} can pause and skip', { name: hw ? hw.name : V.t('Someone') }) : V.t('Everyone can pause and skip'));
      }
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
    unheard = 0; count();
    side.innerHTML = head(V.t('Watch party')) + '<div class="party-members"></div><div class="party-chat" role="log"></div>' +
      '<div class="party-react">' + V.REACTIONS.map(function (e) { return '<button class="react-btn" data-emoji="' + e + '" aria-label="' + V.t('React {e}', { e: e }) + '">' + e + '</button>'; }).join('') + '</div>' +
      '<form class="party-form"><input class="input" placeholder="' + V.t('Say something') + '" maxlength="500" aria-label="' + V.t('Chat message') + '" enterkeyhint="send"><button class="icon-btn" aria-label="' + V.t('Send') + '">' + V.icon('send') + '</button></form>' +
      '<div class="party-acts"><button class="btn sm" data-invite>' + V.icon('plus') + ' ' + V.t('Ask someone') + '</button><button class="btn sm danger" data-leave>' + V.t('Leave') + '</button></div>' +
      '<details class="party-more"><summary>' + V.t('More choices') + '</summary><div class="party-share"></div></details>';
    drawMembers(); drawChat(); drawShare();
    V.$('.party-form', side).onsubmit = function (e) { e.preventDefault(); var inp = V.$('input', side); var t = inp.value.trim(); if (!t) return; inp.value = ''; V.api('/api/party/' + cur.id + '/chat', { body: { text: t } }).catch(function (x) { if (over(x)) return; V.fail(x); if (!inp.value) inp.value = t; }); };
    // The side panel element is reused, so replace (not add) our listener each time it's drawn.
    if (side._partyClick) side.removeEventListener('click', side._partyClick);
    side._partyClick = function (e) {
      var b;
      if ((b = e.target.closest('[data-emoji]'))) { e.stopPropagation(); V.api('/api/party/' + cur.id + '/chat', { body: { emoji: b.dataset.emoji } }).catch(V.fail); }
      else if (e.target.closest('[data-leave]')) { e.stopPropagation(); leave(); V.closeSide(); V.toast(V.t('You’ve left. The film goes on here.')); }
      else if (e.target.closest('[data-invite]')) { e.stopPropagation(); invite(); }
    };
    side.addEventListener('click', side._partyClick);
  }
  /** Who's in it: here, gone for a moment, still to come. */
  function drawMembers() {
    count();
    var box = V.$('.party-members', V.player.host);
    if (!box || !cur) return;
    var one = function (id, cls, note) { var p = V.profileById(id); return p ? '<span class="pm' + cls + '" title="' + V.esc(p.name) + (note ? ' — ' + note : '') + '">' + V.avatar(p.avatar, 'xs') + V.esc(p.name) + (note ? ' <small class="dim">' + note + '</small>' : '') + '</span>' : ''; };
    box.innerHTML = cur.members.map(function (id) { var gone = (cur.away || []).indexOf(id) >= 0; return one(id, gone ? ' away' : '', gone ? V.t('gone just now') : id === cur.host ? V.t('host') : ''); }).join('') +
      (cur.invited || []).map(function (x) { return one(x.id, ' away', x.s === 'no' ? V.t('can’t now') : V.t('asked')); }).join('');
  }
  // On the player's button: how many are watching, and a dot for words not read yet.
  var unheard = 0;
  function count() {
    var b = V.player && V.$('[data-a=party]', V.player.host);
    if (!b || !b.setAttribute) return;
    if (cur) b.setAttribute('data-pn', cur.members.length); else b.removeAttribute('data-pn');
    b.classList.toggle('unheard', !!(cur && unheard));
  }
  /** What somebody says, over a corner of the picture for a few seconds, when the chat isn't open. */
  function said(d) {
    var host = V.player.host, w = V.profileById(d.who), b = V.$('.party-say', host);
    if (!b || !b.parentNode) { b = document.createElement('div'); b.className = 'party-say'; b.setAttribute('role', 'status'); (V.$('.vp', host) || host).appendChild(b); b.onclick = function (e) { e.stopPropagation(); V.openSide('party'); }; }
    var x = document.createElement('div');
    x.innerHTML = V.avatar(w ? w.avatar : 0, 'xs') + '<span><b>' + V.esc(w ? w.name : '') + '</b> ' + V.esc(d.text) + '</span>';
    b.appendChild(x);
    if (b.children && b.children.length > 3) b.removeChild(b.children[0]);
    setTimeout(function () { if (x.parentNode) x.parentNode.removeChild(x); }, 7000);
  }
  /** "Only I can pause and skip" and "Share one connection": the host can switch them; everyone sees whether they're on. (The first could only
   *  be chosen before it began: a child at the buttons was a party to be started again. 3.4.0) */
  function drawShare() {
    var box = V.$('.party-share', V.player.host);
    if (!box || !cur) return;
    var host = cur.host === me();
    var lead = V.profileById(cur.host), led = lead ? lead.name : V.t('Someone');
    box.innerHTML = (host || cur.hostOnly ? '<label class="check"><input type="checkbox" data-host-only' + (cur.hostOnly ? ' checked' : '') + (host ? '' : ' disabled') + '><span>' + (host ? V.t('Only I can pause and skip') : V.esc(V.t('Only {name} can pause and skip', { name: led }))) + '</span></label>' : '') +
      '<label class="check"><input type="checkbox" data-share' + (cur.share ? ' checked' : '') + (host ? '' : ' disabled') + '><span>' + V.t('Share one connection') + ' <small class="dim">' +
      (cur.share ? V.t('— the server fetches it once and everyone watches from there') : V.t('— everyone plays it from the provider')) + '</small></span></label>';
    var cb = V.$('[data-share]', box);
    cb.onchange = function () { V.api('/api/party/' + cur.id + '/settings', { body: { share: cb.checked } }).catch(function (e) { cb.checked = !cb.checked; V.fail(e); }); };
    var ho = V.$('[data-host-only]', box);
    if (ho) ho.onchange = function () { V.api('/api/party/' + cur.id + '/settings', { body: { hostOnly: ho.checked } }).catch(function (e) { ho.checked = !ho.checked; V.fail(e); }); };
  }
  function drawChat() {
    var box = V.$('.party-chat', V.player.host);
    if (!box || !cur) return;
    box.innerHTML = cur.chat.map(function (m) { var p = V.profileById(m.who); return '<div class="pc' + (m.who === me() ? ' mine' : '') + '">' + (m.who === me() ? '' : '<b>' + V.esc(p ? p.name : '') + '</b> ') + V.esc(m.text) + '</div>'; }).join('') || '<p class="dim small">' + V.t('Chat with everyone in the party here.') + '</p>';
    box.scrollTop = box.scrollHeight;
  }
  function invite() {
    var it = { k: cur.k, sk: cur.sk, n: cur.n, t: cur.t, i: cur.i };
    V.dialog({ title: V.t('Ask someone'), cls: 'people-dlg', body: '<div class="faces" tabindex="-1" autofocus><div class="spinner"></div></div>', actions: [{ label: V.t('Done'), primary: true }],
      onOpen: function (d, finish) {
        V.peopleFor(it).then(function (ppl) {
          if (!cur) return finish();
          var left = ppl.filter(function (p) { return cur.members.indexOf(p.id) < 0; }), box = V.$('.faces', d);
          if (!left.length) { finish(); V.toast(V.t('Everyone’s already here.')); return; }
          box.innerHTML = left.map(function (p) { return V.face(p, false); }).join('');
          var f0 = V.$('.face:not([disabled])', box); if (f0) f0.focus({ preventScroll: true });
          box.onclick = function (e) {
            var f = e.target.closest('.face');
            if (!f || f.disabled || f.getAttribute('aria-pressed') === 'true' || !cur) return;
            f.setAttribute('aria-pressed', 'true'); V.$('small', f).textContent = V.t('Asked');
            V.api('/api/messages', { body: { to: f.dataset.p, text: 'Join my watch party: ' + cur.n, party: cur.id, item: it } }).catch(function (x) { f.setAttribute('aria-pressed', 'false'); V.fail(x); });
          };
        }).catch(function (e) { finish(); V.fail(e); });
      } });
  }
  function leave(gone) {
    if (!cur) return;
    var id = cur.id, bye = V.player && V.$('.party-say', V.player.host);
    cur = null; unheard = 0; goOn = false;
    endHold();
    if (bye && bye.parentNode) bye.parentNode.removeChild(bye);
    clearInterval(hb); setPace(pace ? pace.rate : (V.player && V.player.video ? V.player.video.playbackRate : 1));
    document.body.classList.remove('in-party');
    var b = V.$('[data-a=party]', V.player.host); if (b) { b.classList.remove('on'); if (b.removeAttribute) b.removeAttribute('data-pn'); }
    if (gone !== true) V.api('/api/party/' + id + '/leave', { method: 'POST' }).catch(function () {});
  }
  function leaveConfirm() { V.confirm(V.t('Leave the watch party?'), { ok: V.t('Leave') }).then(function (ok) { if (ok) { leave(); V.closePlayer(); } }); }

  // (The chat open on a wide screen: beside the picture, which makes room for it, not over it.)
  ['openSide', 'closeSide'].forEach(function (n) {
    var f = V[n];
    if (!f) return;
    V[n] = function () { var r = f.apply(this, arguments), h = V.player && V.player.host; if (h && h.classList) h.classList.toggle('beside', V.watch.side === 'party' && !V.tvMode); return r; };
  });
  V.on('party', apply);
  V.on('caught-up', function () { resync(); look(); });
  V.on('rt:connected', function () { look(); if (cur) resync(); }); // (and straight away: who's there goes by the pages that say so)
  V.on('message', function (m) { if (m.party && m.item && m.from !== me()) askedTo({ id: m.party, by: m.from, k: m.item.k, sk: m.item.sk, n: m.item.n, t: m.item.t, i: m.item.i }); });
  // (The film paused, made small or over: what was asked meanwhile.)
  V.on('stopped', function () { Object.keys(asks).forEach(function (id) { if (asks[id].wants) drop(id); }); });
  ['stopped', 'dock', 'route'].forEach(function (n) { V.on(n, function () { setTimeout(askAgain, 300); }); });
  V.on('player-started', function () {
    var v = V.player.video;
    if (!v || v._askHooked || !v.addEventListener) return;
    v._askHooked = true;
    v.addEventListener('play', function () { if (box && box._finish && full()) shut(); }); // (played on without an answer: out of the way again)
    v.addEventListener('pause', function () { if (V.player.started && !v.ended && !cur) setTimeout(function () { if (v.paused) askAgain(); }, 600); });
  });
  // (The app closed, the page loaded again: out of it now, and the others know, not after five minutes.)
  if (window.addEventListener) window.addEventListener('pagehide', function (e) { if (cur && !e.persisted) V.api('/api/party/' + cur.id + '/leave', { method: 'POST', keepalive: true }).catch(function () {}); });
  V.on('player-started', function () { setTimeout(started, 0); }); // (after the player has set its viewer's own speed)
  return {
    startDialog: startDialog, join: join, leave: leave, leaveConfirm: leaveConfirm, renderSide: renderSide, changeItem: changeItem, send: send,
    get current() { return cur; },
    onUserAction: function () { if (hold && V.player.started && !V.player.video.paused) endHold(); if (cur) send(); },
    asked: askedTo, withThem: withThem,
    /**
     * Nobody's at this screen any more (its sleep timer, "Are you still watching?"): out of the party before it's stopped, and the
     * others go on. → how to go back in (orElse: what to do when it's over by then), or null. (3.4.0: paused and still in it, it was played again by the host's next word,
     * up to twelve seconds later, and ran all night.)
     */
    rest: function () { if (!cur) return null; var id = cur.id; leave(); if (V.watch.side === 'party') V.closeSide(); return function (orElse) { join(id, orElse); }; },
    /** Said from the phone that is this screen's remote (watch.js). */
    say: function (d) { if (cur) V.api('/api/party/' + cur.id + '/chat', { body: d.emoji ? { emoji: d.emoji } : { text: d.text } }).catch(function (e) { if (!over(e)) V.fail(e); }); },
    others: function () { return cur ? cur.members.filter(function (x) { return x !== me(); }).map(function (x) { return (V.profileById(x) || {}).name || ''; }).filter(Boolean) : null; }, waiting: function () { return !!hold; },
  };
})();

