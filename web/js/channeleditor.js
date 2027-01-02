/* Admin → Channels: rename, re-logo, renumber, move, hide, reorder and lock channels; pick their guide and time offset.
   Admin → TV guides also gets a time offset per guide and the placeholder-listings switch. */
'use strict';

(function () {
  var OFFS = []; for (var h = -12; h <= 12; h += 0.5) OFFS.push(h);
  var fmtOff = function (h) { return !h ? V.t('No offset') : (h > 0 ? '+' : '−') + Math.abs(h) + ' h'; };
  var offOpts = function (cur) { return OFFS.map(function (h) { return '<option value="' + h + '"' + (h === (+cur || 0) ? ' selected' : '') + '>' + fmtOff(h) + '</option>'; }).join(''); };
  var cssq = function (s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); };
  var peekHtml = function (list) { return list && list.length ? list.map(function (p) { return '<span class="ce-peek-i"><b>' + V.fmtClock(p.s) + '</b> ' + V.esc(p.t) + '</span>'; }).join('') : '<span class="dim">' + V.t('No programmes in the next few hours.') + '</span>'; };

  // Kept while the admin works here: the page is drawn again whenever the catalogue changes (each edit changes it).
  var mem = { st: { q: '', list: '', g: '', show: '', type: '', from: 0 }, sel: new Set(), focus: null, at: 0 };
  V.adminTabs.channels = function (body) {
    if (Date.now() - mem.at > 10 * 60e3) { mem.st = { q: '', list: '', g: '', show: '', type: '', from: 0 }; mem.sel = new Set(); }
    // (Led here by the search over Admin, or from a list's card: that word, or that list, and nothing else.)
    var ask = /^#\/admin\/channels\?(.*)$/.exec(location.hash);
    if (ask) {
      mem.st = { q: '', list: '', g: '', show: '', type: '', from: 0 }; mem.sel = new Set();
      ask[1].split('&').forEach(function (x) { var i = x.indexOf('='), k = x.slice(0, i); if (/^(q|list|show)$/.test(k)) mem.st[k] = decodeURIComponent(x.slice(i + 1)); });
      try { history.replaceState(null, '', '#/admin/channels'); } catch (e) {}
    }
    mem.at = Date.now();
    var st = mem.st;
    st.from = 0;
    var data = null, items = [], sel = mem.sel, last = -1;
    var groups = [];
    var load = function (more) {
      // (last: the row a shift-click selects from. Its index means nothing in the new list, and past its end the
      // shift-click threw on items[x].k after a filter that leaves fewer channels.)
      if (!more) { st.from = 0; items = []; last = -1; }
      var qs = ['q', 'list', 'g', 'show', 'type'].map(function (k) { return k + '=' + encodeURIComponent(st[k]); }).join('&') + '&from=' + st.from + '&n=' + (more ? 200 : 100); // (3.2.0: 200 at first was 3,000 elements before a letter was typed)
      return V.api('/api/admin/channels?' + qs).then(function (r) {
        if (!body.isConnected) return; // (the page was drawn again meanwhile)
        data = r; groups = r.groups;
        items = more ? items.concat(r.items) : r.items;
        st.from = items.length;
        draw();
      }).catch(V.fail);
    };
    var row = function (c, i) {
      var badges = (c.hidden ? '<span class="chip sm">' + V.t('Hidden') + '</span>' : '') + (c.locked ? '<span class="chip sm">' + V.icon('lock', 'tiny') + ' ' + V.t('Locked') + '</span>' : '') + (c.ov && !c.hidden ? '<span class="chip sm">' + V.t('Edited') + '</span>' : '') + (c.off ? '<span class="chip sm">' + V.t('Guide') + ' ' + fmtOff(c.off) + '</span>' : '');
      var guide = c.hidden ? '' : c.epg ? (c.eo ? V.t('Guide: {epg} (picked)', { epg: V.esc(c.epg) }) : V.t('Guide: {epg}', { epg: V.esc(c.epg) })) : '<span class="warn-t">' + V.t('No guide') + '</span>';
      return '<li class="ce-row' + (sel.has(c.k) ? ' sel' : '') + (c.hidden ? ' off' : '') + '" data-k="' + V.esc(c.k) + '" data-i="' + i + '"' + (st.g && !c.hidden ? ' draggable="true"' : '') + '>' +
        '<label class="ce-chk"><input type="checkbox" data-pick' + (sel.has(c.k) ? ' checked' : '') + ' aria-label="' + V.t('Select {n}', { n: V.esc(c.n) }) + '"></label>' +
        '<span class="num ce-num">' + (c.num || '') + '</span>' + V.art(c.logo, c.n, 'art sm') +
        '<span class="ce-main"><b class="truncate">' + V.esc(c.n) + '</b>' + (c.n0 && c.n0 !== c.n ? '<small class="dim truncate">' + V.t('was “{n0}”', { n0: V.esc(c.n0) }) + '</small>' : '') +
        '<small class="dim truncate">' + (c.num ? '<span class="ce-n2">' + c.num + ' · </span>' : '') + V.esc(c.g) + (c.srcName ? ' · ' + V.esc(c.srcName) : '') + (guide ? ' · ' + guide : '') + '</small>' + (badges ? '<span class="ce-badges">' + badges + '</span>' : '') + '</span>' +
        '<span class="ce-acts">' + (st.g && !c.hidden ? '<button class="icon-btn" data-mv="-1" aria-label="' + V.t('Move {n} up', { n: V.esc(c.n) }) + '">' + V.icon('back', 'chev-up') + '</button><button class="icon-btn" data-mv="1" aria-label="' + V.t('Move {n} down', { n: V.esc(c.n) }) + '">' + V.icon('back', 'chev-down') + '</button>' : '') +
        '<button class="btn sm" data-edit aria-label="' + V.t('Edit {n}', { n: V.esc(c.n) }) + '">' + V.icon('edit') + '<span class="ce-ew"> ' + V.t('Edit') + '</span></button></span></li>';
    };
    /** Nothing of that name (3.2.0): where it may have gone, with the way there — "a channel is missing" ended here, at an empty page. */
    var missing = function () {
      var A = S.admin || {}, q = V.norm(st.q), li = [], narrow = st.g || st.list || st.show || st.type;
      var it = function (ic, t, d, btn) { li.push('<li class="nd"><span class="nd-i">' + V.icon(ic) + '</span><div class="nd-b"><div class="nd-t">' + t + '</div>' + (d ? '<div class="nd-d">' + d + '</div>' : '') + '</div>' + (btn ? '<div class="nd-a">' + btn + '</div>' : '') + '</li>'); };
      if (narrow) it('search', V.t('Only part of the channels is looked through'), V.t('A category, a list or a kind is chosen above.'), '<button class="btn sm primary" data-wide>' + V.t('Look in all of them') + '</button>');
      var hid = ((A.settings || {}).hiddenGroups || []).filter(function (g) { return V.norm(g).indexOf(q) >= 0 || (q.length > 3 && q.indexOf(V.norm(g)) >= 0); });
      if (hid.length || ((A.settings || {}).hiddenGroups || []).length) it('eyeoff', hid.length ? V.t('The category “{g}” is hidden for everyone', { g: V.esc(hid[0]) }) : V.t('It may be in a category that’s hidden for everyone'), '', '<button class="btn sm" data-tohidden>' + V.t('Hidden categories') + '</button>');
      (A.lists || []).forEach(function (l) {
        var x = V.adminListState(l);
        if (x.cls === 'off') it('list', V.t('The list {name} is switched off', { name: '<b>' + V.esc(l.name) + '</b>' }), V.t('Nothing that’s only in it is here.'), S.profile.admin ? '<button class="btn sm" data-lon="' + V.esc(l.id) + '">' + V.t('Switch it on') + '</button>' : '');
        else if (x.over) it('list', '<b>' + V.esc(l.name) + '</b>: ' + V.esc(x.label), V.t('What’s only in this list doesn’t play.'), S.profile.admin ? '<a class="btn sm" href="#/admin/lists">' + V.t('Lists') + '</a>' : '');
        else if (x.cls === 'bad') it('list', '<b>' + V.esc(l.name) + '</b>: ' + V.esc(x.label), (l.status || {}).at ? V.t('Last fetched {at}: what came since isn’t here.', { at: V.fmtAgo(l.status.at) }) : '', '<button class="btn sm" data-lfetch="' + V.esc(l.id) + '">' + V.t('Fetch again') + '</button>');
      });
      it('refresh', V.t('It may be new at the provider'), V.t('Lists are fetched again by themselves, but not all the time.'), '<button class="btn sm" data-lfetch="">' + V.t('Fetch the lists now') + '</button>');
      return '<section class="card-sec ce-miss"><h2>' + V.t('No channel is called “{q}”', { q: V.esc(st.q) }) + '</h2><p class="dim">' + V.t('Try one word of its name. Or:') + '</p><ul class="nds">' + li.join('') + '</ul></section>';
    };
    var draw = function () {
      var ae = document.activeElement;
      var keep = ae && ae.closest && ae.closest('[data-k]') ? [ae.closest('[data-k]').dataset.k, ae.getAttribute('data-mv') || (ae.hasAttribute('data-edit') ? 'edit' : '')] : null;
      // The search box, the filters and the other buttons up top keep the focus too (and what's typed so far), so
      // typing carries on and a remote isn't thrown back to the list.
      var tool = null;
      if (ae && !keep && body.contains(ae)) ['data-f', 'data-glock', 'data-pin', 'data-nopin', 'data-more', 'data-bulk'].forEach(function (n) { if (!tool && ae.hasAttribute(n)) tool = { sel: '[' + n + (ae.getAttribute(n) ? '="' + ae.getAttribute(n) + '"' : '') + ']', v: n === 'data-f' && ae.type === 'search' ? ae.value : null, at: ae.selectionStart }; });
      var pinOpen = !!(V.$('.ce-pin', body) && V.$('.ce-pin', body).open);
      var gl = st.g ? groups.filter(function (x) { return x.name === st.g; })[0] : null;
      body.innerHTML =
        '<details class="card-sec ce-pin adm-only"' + (pinOpen ? ' open' : '') + '><summary><b>' + V.icon('lock') + ' ' + V.t('Parental lock') + '</b> <span class="dim">' + (data && data.hasPin ? V.t('PIN set') : V.t('No PIN yet')) + '</span></summary>' +
        '<p class="dim">' + V.t('Locked channels and categories ask for this PIN before they play, and what’s on them stays hidden until then. A device stays unlocked for 30 minutes. Kids profiles can’t unlock them.') + '</p>' +
        '<div class="btn-row"><button class="btn" data-pin>' + (data && data.hasPin ? V.t('Change the parental PIN') : V.t('Set a parental PIN')) + '</button>' + (data && data.hasPin ? '<button class="btn danger" data-nopin>' + V.t('Remove the PIN') + '</button>' : '') + '</div>' +
        '<p class="small">' + V.t('Lock a whole category: pick it below and use “Lock this category”. Lock single channels with Edit, or select several and use Lock.') + ' ' + V.t('A film or a series: “Lock with the parental PIN” in its menu.') + '</p><ul class="simple ce-lkt"></ul></details>' +
        '<div class="page-tools ce-tools"><input class="input" type="search" data-f="q" value="' + V.esc(st.q) + '" placeholder="' + V.t('Find a channel or number') + '" aria-label="' + V.t('Find a channel') + '">' +
        '<select class="input" data-f="g" aria-label="' + V.t('Category') + '"><option value="">' + V.t('All categories') + '</option>' + groups.map(function (x) { return '<option value="' + V.esc(x.name) + '"' + (x.name === st.g ? ' selected' : '') + '>' + V.esc(x.name) + ' (' + x.n + ')' + (x.locked ? ' 🔒' : '') + '</option>'; }).join('') + '</select>' +
        '<select class="input" data-f="list" aria-label="' + V.t('List') + '"><option value="">' + V.t('All lists') + '</option>' + (data ? data.lists : []).map(function (l) { return '<option value="' + V.esc(l.id) + '"' + (l.id === st.list ? ' selected' : '') + '>' + V.esc(l.name) + '</option>'; }).join('') + '</select>' +
        '<select class="input" data-f="show" aria-label="' + V.t('Show') + '"><option value="">' + V.t('Every channel') + '</option><option value="changed"' + (st.show === 'changed' ? ' selected' : '') + '>' + V.t('Ones you changed') + (data && data.changed ? ' (' + data.changed + ')' : '') + '</option><option value="hidden"' + (st.show === 'hidden' ? ' selected' : '') + '>' + V.t('Hidden ones') + '</option><option value="locked"' + (st.show === 'locked' ? ' selected' : '') + '>' + V.t('Locked ones') + '</option><option value="noguide"' + (st.show === 'noguide' ? ' selected' : '') + '>' + V.t('Without a guide') + '</option></select>' +
        '<select class="input" data-f="type" aria-label="' + V.t('Type') + '"><option value="">' + V.t('TV and radio') + '</option><option value="live"' + (st.type === 'live' ? ' selected' : '') + '>TV</option><option value="radio"' + (st.type === 'radio' ? ' selected' : '') + '>' + V.t('Radio') + '</option></select></div>' +
        (gl ? '<div class="ce-gbar"><b>' + V.esc(gl.name) + '</b><span class="dim">' + V.plural(gl.n, 'channel') + ' ' + V.t('· drag them, or use the arrows, to change their order') + '</span><span class="sp"></span><label class="switch sm adm-only"><input type="checkbox" data-glock' + (gl.locked ? ' checked' : '') + '><span class="sw"></span><span>' + V.t('Lock this category') + '</span></label></div>' : '') +
        '<div class="ce-bulk"' + (sel.size ? '' : ' hidden') + '><b>' + V.tn(sel.size, '{count} selected', '{count} selected', { count: V.plural(sel.size, 'channel') }) + '</b><button class="btn sm" data-bulk="hide">' + V.t('Hide') + '</button><button class="btn sm" data-bulk="unhide">' + V.t('Show again') + '</button><button class="btn sm" data-bulk="move">' + V.t('Move to…') + '</button><button class="btn sm" data-bulk="renumber">' + V.t('Number from…') + '</button><button class="btn sm adm-only" data-bulk="lock">' + V.icon('lock', 'tiny') + ' ' + V.t('Lock') + '</button><button class="btn sm" data-bulk="unlock">' + V.t('Unlock') + '</button><button class="btn sm danger" data-bulk="reset">' + V.t('Undo changes') + '</button><button class="btn sm ghost" data-bulk="none">' + V.t('Clear selection') + '</button></div>' +
        (data ? '<p class="dim small">' + (st.q || st.g || st.list || st.show || st.type ? V.tn(data.total, '{n} channel match', '{n} channels match') : V.plural(data.total, 'channel')) + V.t('. Changes show on every device straight away.') + '</p>' : '') +
        (items.length ? '<ul class="ce-list">' + items.map(row).join('') + '</ul>' : data ? (st.q ? missing() : V.empty(V.t('No channels here'), st.show === 'hidden' ? V.t('Nothing is hidden.') : V.t('Try a different search or category.'))) : '<div class="spinner"></div>') +
        (data && items.length < data.total ? '<div class="btn-row"><button class="btn" data-more>' + V.t('Show more') + '</button></div>' : '');
      var t = tool && (V.$(tool.sel, body) || (tool.sel === '[data-nopin]' && V.$('[data-pin]', body)));
      if (t && !t.closest('[hidden]')) {
        if (tool.v !== null) { t.value = tool.v; try { t.setSelectionRange(tool.at, tool.at); } catch (e) {} }
        t.focus({ preventScroll: true });
        keep = null;
      } else if (!keep && mem.focus && (!document.activeElement || document.activeElement === document.body)) keep = mem.focus;
      if (keep) { mem.focus = keep; var b = V.$('[data-k="' + cssq(keep[0]) + '"] ' + (keep[1] === 'edit' ? '[data-edit]' : keep[1] ? '[data-mv="' + keep[1] + '"]' : '[data-pick]'), body); if (b) b.focus({ preventScroll: false }); }
      mem.at = Date.now();
    };
    var byK = function (k) { return items.filter(function (x) { return x.k === k; })[0]; };
    var replace = function (c) { for (var i = 0; i < items.length; i++) if (items[i].k === c.k) { items[i] = Object.assign({ srcName: items[i].srcName }, c); } };
    var bulk = function (action, extra) {
      var keys = Array.from ? Array.from(sel) : (function () { var a = []; sel.forEach(function (k) { a.push(k); }); return a; })();
      return V.api('/api/admin/channels/bulk', { body: Object.assign({ keys: keys, action: action }, extra || {}) }).then(function (r) { V.toast(r.rebuild ? V.t('Saved — the channel list is being rebuilt') : V.t('Saved')); if (action !== 'lock' && action !== 'unlock') sel.clear(); setTimeout(load, r.rebuild ? 2500 : 0); }).catch(V.fail);
    };
    var order = function (k, d) {
      var list = items.filter(function (x) { return !x.hidden; });
      var i = list.map(function (x) { return x.k; }).indexOf(k), j = i + d;
      if (i < 0 || j < 0 || j >= list.length) return;
      list.splice(j, 0, list.splice(i, 1)[0]);
      return V.api('/api/admin/channels/bulk', { body: { action: 'order', keys: list.map(function (x) { return x.k; }) } }).then(function () { load(); }).catch(V.fail);
    };
    load();
    /** The films and series that are locked (the channels are in the list below). */
    var lockedTitles = function () {
      return V.api('/api/admin/locks').then(function (r) {
        var box = V.$('.ce-lkt', body), l = r.keys.filter(function (x) { return x.t !== 'live' && x.t !== 'radio'; });
        if (box) box.innerHTML = l.map(function (x) { return '<li><b>' + V.esc(x.n) + '</b> <span class="dim small">' + (x.t === 'show' ? V.t('Series') : x.t === 'movie' ? V.t('Movie') : V.t('Not in the lists now')) + '</span> <button class="btn sm" data-unlk="' + V.esc(x.k) + '">' + V.t('Unlock') + '</button></li>'; }).join('');
      }).catch(function () {});
    };
    body.addEventListener('toggle', function (e) { if (e.target.open && e.target.classList && e.target.classList.contains('ce-pin')) lockedTitles(); }, true);
    // (3.4.0: on the number pad, and twice, as a profile's.)
    var newPin = function (error) {
      var o = { title: V.t('New parental PIN'), icon: 'lock' };
      return V.pinPad(S.profile, error, o).then(function (a) { return a === null ? null : V.pinPad(S.profile, '', { title: V.t('The new PIN again'), icon: 'lock' }).then(function (b) { return b === null ? null : a !== b ? newPin(V.t('The two PINs don’t match')) : a; }); });
    };
    body.onchange = function (e) {
      var f = e.target.getAttribute('data-f');
      if (f && f !== 'q') { st[f] = e.target.value; sel.clear(); load(); return; }
      if (e.target.hasAttribute('data-glock')) { V.api('/api/admin/locks/toggle', { body: { kind: 'group', value: st.g, on: e.target.checked } }).then(function () { V.toast(e.target.checked ? V.t('Locked: {g}', { g: st.g }) : V.t('Unlocked: {g}', { g: st.g })); load(); }).catch(V.fail); return; }
    };
    body.oninput = V.debounce(function (e) { if (e.target.getAttribute('data-f') === 'q') { st.q = e.target.value.trim(); load(); } }, 250);
    body.onclick = function (e) {
      var t = e.target, li = t.closest('[data-k]');
      if (t.closest('[data-more]')) return load(true);
      if (t.closest('[data-pin]')) return newPin().then(function (pin) { if (pin === null) return; V.put('/api/admin/parental-pin', { pin: pin }).then(function () { S.settings.parentalPin = true; V.toast(V.t('Parental PIN saved')); load(); }).catch(V.fail); });
      if (t.closest('[data-nopin]')) return V.confirm(V.t('Remove the parental PIN? Locked channels then can’t be unlocked until you set one again.'), { ok: V.t('Remove'), danger: true }).then(function (ok) { if (ok) V.put('/api/admin/parental-pin', { pin: '' }).then(function () { S.settings.parentalPin = false; load(); }).catch(V.fail); });
      var ul = t.closest('[data-unlk]');
      if (ul) return V.api('/api/admin/locks/toggle', { body: { kind: 'key', value: ul.getAttribute('data-unlk'), on: false } }).then(lockedTitles, V.fail);
      var bb = t.closest('[data-bulk]');
      if (bb) {
        var a = bb.dataset.bulk;
        if (a === 'none') { sel.clear(); draw(); return; }
        if (a === 'move') return V.prompt(V.t('Move to which category?'), { placeholder: V.t('A category name (new or existing)'), ok: V.t('Move'), value: st.g }).then(function (g) { if (g !== null) bulk('move', { g: g }); });
        if (a === 'renumber') return V.prompt(V.t('Number them from'), { type: 'number', value: '1', ok: V.t('Number') }).then(function (n) { if (n) bulk('renumber', { from: +n }); });
        if (a === 'reset') return V.confirm(V.t('Undo your changes to {count}?', { count: V.plural(sel.size, 'channel') }), { ok: V.t('Undo changes'), danger: true }).then(function (ok) { if (ok) bulk('reset'); });
        return bulk(a);
      }
      if (t.closest('[data-wide]')) { st.g = st.list = st.show = st.type = ''; load(); return; }
      if (t.closest('[data-tohidden]')) { V.adminGo('content', 'Hidden categories'); return; }
      var lon = t.closest('[data-lon]'), lf = t.closest('[data-lfetch]');
      if (lon || lf) {
        var lb = lon || lf, lid = lb.getAttribute(lon ? 'data-lon' : 'data-lfetch'), all = ((S.admin || {}).lists || []).filter(function (l) { return lid ? l.id === lid : l.enabled !== false; });
        lb.disabled = true;
        lb.innerHTML = '<span class="spinner sm"></span> ' + lb.textContent;
        all.reduce(function (p, l) { return p.then(function () { return lon ? V.put('/api/admin/lists/' + l.id, { enabled: true }) : V.api('/api/admin/lists/' + l.id + '/refresh', { method: 'POST' }).then(function (r) { V.listFetched(r, l); }); }); }, Promise.resolve())
          .then(function () { return V.api('/api/admin').then(function (a) { S.admin = a; }); }).then(function () { return V.sleep(2500); }).then(function () { load(); }).catch(function (x) { lb.disabled = false; V.fail(x); });
        return;
      }
      if (!li) return;
      var c = byK(li.dataset.k);
      if (!c) return;
      var mv = t.closest('[data-mv]');
      if (mv) return order(c.k, +mv.dataset.mv);
      // (Anywhere on its row, not only the button: on a phone the button is a third of it.)
      if (!t.closest('label, input, [data-mv]')) return V.channelEditDialog(c, groups).then(function (r) {
        if (!r) return;
        // (The page may have been drawn again while the dialog was open: that copy loads the change itself.)
        if (!body.isConnected) { V.router.refresh(); return; }
        if (r === 'reload') setTimeout(function () { load(); }, 2500); else { replace(r); draw(); }
      });
    };
    // Selecting: click a box; shift-click selects everything in between.
    body.addEventListener('click', function (e) {
      var box = e.target.closest('[data-pick]');
      if (!box) return;
      var li = box.closest('[data-k]'), i = +li.dataset.i;
      var on = box.checked;
      if (e.shiftKey && last >= 0) { var a = Math.min(last, i), b = Math.max(last, i); for (var x = a; x <= b; x++) { if (on) sel.add(items[x].k); else sel.delete(items[x].k); } }
      else if (on) sel.add(li.dataset.k); else sel.delete(li.dataset.k);
      last = i;
      // Only the ticks, the rows' highlight and the selection bar change: redrawing the whole page (every row and
      // logo) for each click was slow with a few hundred channels on screen.
      V.$$('.ce-list > li', body).forEach(function (r) { var on2 = sel.has(r.dataset.k), cb = V.$('[data-pick]', r); r.classList.toggle('sel', on2); if (cb) cb.checked = on2; });
      var bar = V.$('.ce-bulk', body);
      if (bar) { bar.hidden = !sel.size; V.$('b', bar).innerHTML = V.tn(sel.size, '{count} selected', '{count} selected', { count: V.plural(sel.size, 'channel') }); }
      mem.at = Date.now();
    });
    body.addEventListener('focusin', function (e) { var r = e.target.closest && e.target.closest('[data-k]'); if (r) mem.focus = [r.dataset.k, e.target.getAttribute('data-mv') || (e.target.hasAttribute('data-edit') ? 'edit' : '')]; });
    // Desktop: drag a channel to a new place in its category.
    var dragK = null;
    body.addEventListener('dragstart', function (e) { var li = e.target.closest('.ce-row[draggable]'); if (!li) return; dragK = li.dataset.k; li.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', dragK); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
    body.addEventListener('dragover', function (e) { if (dragK && e.target.closest('.ce-row[draggable]')) e.preventDefault(); });
    body.addEventListener('drop', function (e) {
      var li = e.target.closest('.ce-row[draggable]');
      if (!dragK || !li) return;
      e.preventDefault();
      if (li.dataset.k === dragK) { dragK = null; return; } // (dropped on itself: indexOf -1 put it first or next to last)
      var list = items.filter(function (x) { return !x.hidden && x.k !== dragK; });
      var r = li.getBoundingClientRect();
      var at = list.map(function (x) { return x.k; }).indexOf(li.dataset.k) + (e.clientY > r.top + r.height / 2 ? 1 : 0);
      list.splice(at, 0, byK(dragK));
      dragK = null;
      V.api('/api/admin/channels/bulk', { body: { action: 'order', keys: list.map(function (x) { return x.k; }) } }).then(function () { load(); }).catch(V.fail);
    });
    body.addEventListener('dragend', function () { dragK = null; V.$$('.dragging', body).forEach(function (x) { x.classList.remove('dragging'); }); });
  };

  /** One channel's settings. Resolves to the updated channel, 'reload' (it will reappear after a rebuild) or null. */
  V.channelEditDialog = function (c, groups) {
    var st = { eo: c.eo || '', off: c.off || 0, logo: c.logo || '' };
    var body = '<div class="ce-dlg">' +
      '<div class="ce-dlg-top">' + V.art(st.logo, c.n, 'art ce-logo') + '<div><div class="dim small">' + V.esc(c.n0 && c.n0 !== c.n ? V.t('Provider’s name: {n0}', { n0: c.n0 }) : V.t('Channel') + ' ' + (c.num || '')) + '</div><b>' + V.esc(c.n) + '</b></div></div>' +
      '<div class="grid2"><label class="field"><span>' + V.t('Name') + '</span><input class="input" data-v="n" value="' + V.esc(c.n) + '" placeholder="' + V.esc(c.n0 || '') + '" maxlength="120"></label>' +
      '<label class="field"><span>' + V.t('Number') + '</span><input class="input" data-v="num" type="number" min="1" max="99999" value="' + (c.num || '') + '"></label>' +
      '<label class="field"><span>' + V.t('Category') + '</span><input class="input" data-v="g" list="ce-groups" value="' + V.esc(c.g) + '" placeholder="' + V.esc(c.g0 || '') + '"></label>' +
      '<label class="field"><span>' + V.t('Logo (web address)') + '</span><input class="input" data-v="logo" value="' + V.esc(st.logo.indexOf('data:') === 0 ? '' : st.logo) + '" placeholder="https://…/logo.png"></label></div>' +
      '<datalist id="ce-groups">' + (groups || []).slice(0, 3000).map(function (g) { return '<option value="' + V.esc(g.name) + '">'; }).join('') + '</datalist>' +
      '<div class="btn-row"><label class="btn sm"><input type="file" accept="image/*" data-upload hidden>' + V.icon('upload') + ' ' + V.t('Upload a logo') + '</label>' + (c.logo0 && c.logo0 !== st.logo ? '<button class="btn sm ghost" data-logo0>' + V.t('Use the provider’s logo') + '</button>' : '') + '</div>' +
      '<h3>' + V.t('TV guide') + '</h3><div class="ce-guide"><p class="small" data-gnow>' + (st.eo ? V.t('Using the guide channel <b>{eo}</b> (picked by hand).', { eo: V.esc(st.eo) }) : c.epg ? V.t('Matched automatically to <b>{epg}</b>.', { epg: V.esc(c.epg) }) : V.t('No guide matched automatically.')) + '</p>' +
      '<div class="btn-row"><button class="btn sm" data-gpick>' + V.icon('search') + ' ' + V.t('Pick a guide channel') + '</button><button class="btn sm ghost" data-gauto' + (st.eo ? '' : ' hidden') + '>' + V.t('Back to automatic') + '</button></div>' +
      '<label class="field"><span>' + V.t('Time offset for this channel') + '</span><select class="input" data-v="off">' + offOpts(st.off) + '</select></label><div class="ce-peek small" data-peek></div></div>' +
      '<h3>' + V.t('More') + '</h3><label class="check adm-only"><input type="checkbox" data-v="lock"' + (c.locked ? ' checked' : '') + '><span>' + V.t('Locked (asks for the parental PIN)') + '</span></label>' +
      '<label class="check"><input type="checkbox" data-v="hide"' + (c.hidden ? ' checked' : '') + '><span>' + V.t('Hidden from everyone') + '</span></label>' +
      (c.hidden || !S.profile.admin ? '' : '<h3>' + V.t('Who sees it') + '</h3><ul class="ce-who" data-who><li class="dim">' + V.t('Loading…') + '</li></ul>') + '</div>';
    var peekSeq = 0;
    var peek = function (d) {
      var id = st.eo || c.epg, my = ++peekSeq;
      var box = V.$('[data-peek]', d);
      if (!id) { box.innerHTML = ''; return; }
      // (Only the answer for the latest offset or guide channel: an older one arriving last showed the wrong times.)
      V.api('/api/admin/guide-peek?id=' + encodeURIComponent(id) + '&off=' + st.off).then(function (r) { if (my !== peekSeq) return; box.innerHTML = '<span class="dim">' + V.t('Now and next with this offset:') + '</span> ' + peekHtml(r.peek); }).catch(function () {});
    };
    return V.dialog({
      title: V.t('Edit channel'), wide: true, body: body,
      actions: [
        c.ov ? { label: V.t('Undo all changes'), danger: true, fn: function () { return V.del('/api/admin/channels/' + encodeURIComponent(c.k)).then(function (r) { V.toast(V.t('Back to the provider’s version')); return r.gone || c.hidden ? 'reload' : r; }); } } : null,
        { label: V.t('Cancel'), value: null },
        { label: V.t('Save'), primary: true, fn: function (d) {
          var v = function (k) { return V.$('[data-v="' + k + '"]', d); };
          // Only what changed: back to the provider's value clears it; the same as now leaves it alone.
          var patch = { eo: st.eo || null, off: +v('off').value || null, hide: v('hide').checked, lock: v('lock').checked };
          if (!S.profile.admin) delete patch.lock; // (locks are the admin's: a manager's edit leaves them alone)
          var field = function (f, val, orig, cur) { if (val === cur) return; patch[f] = !val || val === orig ? null : val; };
          field('n', v('n').value.trim(), c.n0 || c.n, c.n);
          field('g', v('g').value.trim(), c.g0 || c.g, c.g);
          field('num', +v('num').value || 0, -1, c.num || 0);
          var lg = v('logo').value.trim() || st.logo;
          field('logo', lg, c.logo0, c.logo);
          return V.put('/api/admin/channels/' + encodeURIComponent(c.k), patch).then(function (r) { V.toast(patch.hide && !c.hidden ? V.t('Hidden') : V.t('Saved')); return c.hidden && !patch.hide ? 'reload' : r; });
        } },
      ].filter(Boolean),
      onOpen: function (d) {
        peek(d);
        // (3.2.0: "it isn't in her Live TV" — which of her limits keeps it out.)
        var who = V.$('[data-who]', d);
        if (who) V.api('/api/admin/channels/' + encodeURIComponent(c.k) + '/who').then(function (r) {
          var lg = r.lg.map(function (l) { return V.langName(l) || l; }).join(', ');
          var WHY = { lang: lg ? V.t('it’s in {lang}, not one of their languages', { lang: V.esc(lg) }) : V.t('its language isn’t known'), type: V.t('Live TV is off for them'), blocked: V.t('its category is blocked for them'), adult: V.t('adult channels are off for them'), age: V.t('it’s above their age limit, or not for children') };
          who.innerHTML = r.who.map(function (p) { return '<li>' + V.avatar(p.avatar, 'sm') + '<b>' + V.esc(p.name) + '</b> <span class="' + (p.sees ? 'dim' : 'warn-t') + '">' + (p.sees ? V.icon('check', 'tiny ok') + ' ' + V.t('sees it') : V.t('doesn’t:') + ' ' + (p.why.map(function (w) { return WHY[w] || w; }).join('; ') || V.t('one of their limits'))) + '</span></li>'; }).join('') +
            '<li class="dim small">' + (r.copies > 1 ? V.tn(r.copies, '{n} copy', '{n} copies') + ' · ' : '') + V.esc(r.lists.join(', ')) + '</li>';
        }).catch(function () { who.innerHTML = ''; });
        V.$('[data-v="off"]', d).onchange = function (e) { st.off = +e.target.value; peek(d); };
        var up = V.$('[data-upload]', d);
        up.onchange = function () {
          var f = up.files && up.files[0];
          if (!f) return;
          var img = new Image(), url = URL.createObjectURL(f);
          img.onload = function () {
            var s = Math.min(1, 256 / Math.max(img.width, img.height));
            var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.width * s)); cv.height = Math.max(1, Math.round(img.height * s));
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            URL.revokeObjectURL(url);
            V.api('/api/admin/channels/logo', { body: { k: c.k, data: cv.toDataURL('image/png') } }).then(function (r) {
              st.logo = r.logo;
              V.$('[data-v="logo"]', d).value = '';
              var a = V.$('.ce-logo', d); a.outerHTML = V.art(r.logo, c.n, 'art ce-logo');
              V.toast(V.t('Logo uploaded — Save to use it'));
            }).catch(V.fail);
          };
          img.onerror = function () { V.toast(V.t('That picture couldn’t be read.'), { error: true }); };
          img.src = url;
        };
        V.$('[data-v="logo"]', d).addEventListener('change', function (e) { st.logo = e.target.value.trim() || (st.logo.indexOf('/api/channel-logo/') === 0 ? st.logo : c.logo0); });
        d.addEventListener('click', function (e) {
          if (e.target.closest('[data-logo0]')) { st.logo = c.logo0; V.$('[data-v="logo"]', d).value = c.logo0; var a = V.$('.ce-logo', d); a.outerHTML = V.art(c.logo0, c.n, 'art ce-logo'); }
          if (e.target.closest('[data-gauto]')) { st.eo = ''; V.$('[data-gnow]', d).innerHTML = V.t('Back to automatic matching (saved when you press Save).'); e.target.closest('[data-gauto]').hidden = true; peek(d); }
          if (e.target.closest('[data-gpick]')) V.guidePicker(c, st.off).then(function (id) { if (!id) return; st.eo = id; V.$('[data-gnow]', d).innerHTML = V.t('Using the guide channel <b>{id}</b> (saved when you press Save).', { id: V.esc(id) }); V.$('[data-gauto]', d).hidden = false; peek(d); });
        });
      },
    });
  };

  /** Search the guides' channels; shows what's on each so the right one is easy to spot. Resolves to its id. */
  V.guidePicker = function (c, off) {
    return V.dialog({
      title: V.t('Pick a guide channel'), wide: true,
      body: '<p class="dim">' + V.t('For “{n}”. Search by name or guide id; what’s on now is shown to help.', { n: V.esc(c.n) }) + '</p><input class="input" type="search" data-gq value="' + V.esc((c.n0 || c.n).replace(/\b(HD|FHD|UHD|4K|SD)\b/gi, '').trim()) + '" aria-label="' + V.t('Search guide channels') + '" autofocus><ul class="ce-gl"><li class="spinner"></li></ul>',
      actions: [{ label: V.t('Cancel'), value: null }],
      onOpen: function (d, finish) {
        var seq = 0;
        var run = function () {
          var q = V.$('[data-gq]', d).value.trim(), my = ++seq;
          V.api('/api/admin/guide-channels?q=' + encodeURIComponent(q) + '&off=' + (off || 0)).then(function (hits) {
            if (my !== seq) return; // (typed more since: an older, slower answer mustn't replace the newer one)
            V.$('.ce-gl', d).innerHTML = hits.length ? hits.map(function (h) { return '<li><button class="ce-gi" data-id="' + V.esc(h.id) + '">' + V.art(h.icon, h.name, 'art sm') + '<span class="ce-main"><b class="truncate">' + V.esc(h.name) + '</b><small class="dim truncate">' + V.esc(h.id) + '</small><small class="truncate">' + peekHtml(h.peek.slice(0, 2)) + '</small></span></button></li>'; }).join('') : '<li class="dim">' + V.t('No guide channels match.') + '</li>';
          }).catch(V.fail);
        };
        run();
        V.$('[data-gq]', d).addEventListener('input', V.debounce(run, 250));
        d.addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) finish(b.dataset.id); });
      },
    });
  };

  // ------------------------------------------------------------ Admin → TV guides: offsets and placeholders
  var guidesTab = V.adminTabs.guides;
  V.adminTabs.guides = function (body, A) {
    guidesTab(body, A);
    V.api('/api/admin/guide-offsets').then(function (r) {
      var sec = document.createElement('section');
      sec.className = 'card-sec ce-gset';
      sec.innerHTML = '<h2>' + V.t('Channels with no guide') + '</h2><label class="switch"><input type="checkbox" data-ph' + (r.placeholders ? ' checked' : '') + '><span class="sw"></span><span>' + V.t('Placeholder listings for channels with no guide') + ' <small class="dim">' + V.t('(hour-long blocks named after the channel, so the guide isn’t blank)') + '</small></span></label>';
      body.appendChild(sec); // (below the guides themselves: how one is set matters less than whether it works)
      V.$$('.adm-list [data-id]', body).forEach(function (li) {
        var id = li.dataset.id;
        var box = document.createElement('label');
        box.className = 'field ce-goff';
        box.innerHTML = '<span>' + V.t('Time offset') + '</span><select class="input" data-goff>' + offOpts(r.offsets[id] || 0) + '</select>';
        var acts = V.$('.btn-row', li);
        if (acts) li.insertBefore(box, acts); else li.appendChild(box);
      });
      sec.querySelector('[data-ph]').onchange = function (e) { V.put('/api/admin/epg-placeholders', { on: e.target.checked }).then(function () { S.settings.epgPlaceholders = e.target.checked; V.toast(V.t('Saved')); }).catch(V.fail); };
      body.addEventListener('change', function (e) {
        if (!e.target.hasAttribute('data-goff')) return;
        var li = e.target.closest('[data-id]');
        V.put('/api/admin/guides/' + encodeURIComponent(li.dataset.id) + '/offset', { hours: +e.target.value }).then(function (x) { V.toast(x.hours ? V.t('This guide’s times move') + ' ' + fmtOff(x.hours) : V.t('Offset removed')); V.epg.clear(); V.epg.load(); }).catch(V.fail);
      });
    }).catch(function () {});
  };
})();
