/* My channels: 24/7 channels made from the catalogue's films and series. Tuning in plays what's on now, from the
   right point, with the normal player, and moves on to the next item when it ends. Plus the Admin → My channels tab. */
'use strict';

/**
 * Plays a 24/7 channel (its catalogue entry has the address "mych:<id>"). opts.at: what's on then, from its beginning, in
 * place of what's on now; opts.auto: it goes on by itself (nobody pressed anything); opts.fails: so many of its titles in a
 * row wouldn't play.
 */
V.mychPlay = function (ch, opts) {
  opts = opts || {};
  var id = String(ch.u).slice(5), seq = V._playSeq;
  return V.api('/api/mychannels/' + encodeURIComponent(id) + '/now' + (opts.at ? '?t=' + Math.round(opts.at) : '')).then(function (r) {
    if (seq !== V._playSeq) return; // (another channel meanwhile, or the player closed. 3.4.0: this one came back over it)
    if (!r.item) throw new Error(V.en('This channel has nothing to play right now.'));
    var entry = V.entry(r.item.k) || r.item;
    var info = { id: id, ch: ch, name: r.channel.name, end: r.end, next: r.next, fails: opts.fails || 0 };
    // (Channel up and down, and "Last channel", go by the channel, not the film on it: 3.4.0.)
    if (V.watch.channel !== ch) { V.watch.lastChannel = V.watch.channel || V.watch.lastChannel; V.watch.channel = ch; }
    V.play(entry, { startAt: opts.at ? 0 : r.offset, mych: info, resume: false, list: opts.list || (V.watch.list && V.watch.list.indexOf(ch) >= 0 ? V.watch.list : S.live), mini: opts.auto && V.watch.mini ? true : opts.mini });
    // Say which channel this is, under the title (the player shows the film or episode's own name).
    var mark = function () { var sub = V.player && V.$('.vp-sub', V.player.host); if (sub && V.watch.mych === info && sub.textContent.indexOf(info.name) !== 0) sub.textContent = info.name + (sub.textContent ? ' · ' + sub.textContent : ''); };
    setTimeout(mark, 300); setTimeout(mark, 2500);
    var left = Math.max(0, Math.round((r.end - Date.now()) / 60000));
    if (V.player && V.player.osd) V.player.osd(r.channel.name + ' · ' + (entry.n || '') + (r.next ? ' ' + V.t('· next: {n}', { n: (r.next.n || '') }) + (left ? ' ' + V.t('in {left} min', { left: left }) : '') : ''), 5000);
  }).catch(function (e) { if (seq === V._playSeq) V.fail(e); });
};

/**
 * The item on a channel ended: on to the next one (even if it ended before its slot did), from its beginning. (3.4.0: one
 * that ran over its slot — its length wasn't known, or has adverts in it — was followed by the next from the middle.)
 * Hours later (paused, a device asleep): what's on then. o: { press (somebody asked for it), fails }
 */
V.mychNext = function (o) {
  var m = V.watch.mych, over = m && Date.now() - m.end;
  if (!m) return;
  o = o || {};
  var go = function () { V.mychPlay(m.ch, { at: over < 45 * 60000 ? m.end + 1000 : 0, auto: !o.press, fails: o.fails }); };
  // (As with any channel: nobody near it for four hours, and it asks. It went on through the night, with a connection.)
  if (!o.press && Date.now() - (V.watch.lastTouch || 0) > 4 * 3600e3 && V.pref('stillWatching') !== false && !V.ls.session('noStillWatching') && V.askStillWatching) return V.askStillWatching(go);
  go();
};
// One of its titles doesn't play (its file is gone, say): the next one, after a moment. It stopped there, a channel that's on
// all day. (Not when none of the last three did: that's the provider, or the connection.)
V.on('play-failed', function (pl) {
  var m = V.watch.mych;
  if (!m || !pl || pl.own !== m || m.fails >= 2) return;
  var seq = V._playSeq, sub = V.$('.vp-msg .s, .vp-msg .sub', pl.host), say = V.t('On with what’s next on {name} in a moment…', { name: m.name });
  if (sub) sub.textContent = say; else pl.osd(say, 6000);
  setTimeout(function () { if (seq === V._playSeq && V.watch.mych === m && pl._failedWith) V.mychNext({ fails: m.fails + 1 }); }, 7000);
});

// ---------------------------------------------------------------- Admin → My channels
V.adminTabs.mychannels = function (body) {
  body.innerHTML = '<div class="spinner"></div>';
  var data = null, busy = false, focusAfter = null;
  var focusOf = function (a) {
    var li = a && body.contains(a) ? a.closest('[data-id]') : null;
    return li ? { id: li.getAttribute('data-id'), attr: ['data-mc-edit', 'data-mc-shuffle', 'data-mc-onoff', 'data-mc-del'].filter(function (x) { return a.hasAttribute(x); })[0] } : null;
  };
  var draw = function () {
    var chans = data.channels;
    // (What had focus, to put it back after the redraw: a TV remote would otherwise be left nowhere.)
    var keep = focusAfter || focusOf(document.activeElement);
    focusAfter = null;
    body.innerHTML = '<section class="card-sec"><h2>' + V.t('Your own 24/7 channels') + '</h2><p class="dim">' + V.t('Make a channel from a category, a genre, a film series or titles you pick. It plays them one after another, all day, and shows in Live TV and the TV guide like any channel. Tuning in starts whatever is on at that moment. Nothing extra runs on the server.') + '</p>' +
      '<div class="btn-row"><button class="btn primary" data-mc-add>' + V.icon('plus') + ' ' + V.t('Make a channel') + '</button></div></section>' +
      (chans.length ? '<ul class="mc-list">' + chans.map(function (c) {
        var what = c.source.type === 'titles' ? V.t('{count} you picked', { count: V.plural(c.source.keys.length, 'title') }) : (c.source.type === 'category' ? V.t('Category') : c.source.type === 'genre' ? V.t('Genre') : V.t('Film series')) + ': ' + V.esc(c.source.type === 'collection' ? V.mcColName(c.source.value) : c.source.value);
        return '<li class="card-sec mc-item" data-id="' + V.esc(c.id) + '"><img class="mc-logo" alt="" src="' + V.esc(c.logo || '/api/mychannels/' + encodeURIComponent(c.id) + '/logo.svg?v=' + c.builtAt) + '"><div class="mc-b"><b>' + V.esc(c.num ? c.num + ' · ' : '') + V.esc(c.name) + '</b>' + (c.enabled ? '' : ' <span class="chip sm">' + V.t('Off') + '</span>') +
          '<div class="dim small">' + what + ' ' + V.t('· {x} · {count} · {hours} hours before it repeats', { x: (({ order: V.t('in order'), shuffle: V.t('shuffled'), year: V.t('oldest first') })[c.order] || V.t('shuffled')), count: V.plural(c.count, 'programme'), hours: c.hours }) + '</div>' +
          (c.now ? '<div class="small">' + V.icon('play', 'tiny') + ' ' + V.t('Now: {now}', { now: V.esc(c.now) }) + '</div>' : '') +
          '<div class="btn-row"><button class="btn sm" data-mc-edit>' + V.icon('edit') + ' ' + V.t('Edit') + '</button><button class="btn sm" data-mc-shuffle>' + V.icon('refresh') + ' ' + (c.order === 'shuffle' ? V.t('Shuffle again') : V.t('Update')) + '</button><button class="btn sm" data-mc-onoff>' + (c.enabled ? V.t('Turn off') : V.t('Turn on')) + '</button><button class="btn sm danger" data-mc-del>' + V.icon('trash') + ' ' + V.t('Delete') + '</button></div></div></li>';
      }).join('') + '</ul>' : '<p class="dim">' + V.t('No channels yet. Press “Make a channel” to start one — a favourite category or a film series makes a good first channel.') + '</p>') +
      '<p class="dim small">' + V.t('24/7 channels are played by this app (any device with it open). They aren’t in the playlist for other apps or the tuner, because those would need the server to stitch the programmes together.') + '</p>';
    if (keep) {
      var li = V.$$('[data-id]', body).filter(function (x) { return x.getAttribute('data-id') === keep.id; })[0];
      var el = li && keep.attr ? V.$('[' + keep.attr + ']', li) : null;
      if (!el) el = V.$('[data-mc-add]', body); // (it was deleted)
      if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
    }
  };
  V.mcColName = function (id) { var c = (data.options.collections || []).filter(function (x) { return String(x.id) === String(id); })[0]; return c ? c.name : V.t('Collection {id}', { id: id }); };
  var load = function () { return V.api('/api/admin/mychannels').then(function (r) { data = r; draw(); }).catch(function (e) { body.innerHTML = '<p class="err">' + V.esc(V.tm(e.message)) + '</p>'; }); };
  load();
  body.onclick = function (e) {
    if (e.target.closest('[data-mc-add]')) return V.mcDialog(null, data.options).then(function (ok) { if (ok) load(); });
    var li = e.target.closest('[data-id]');
    if (!li) return;
    var c = data.channels.filter(function (x) { return x.id === li.dataset.id; })[0];
    if (!c) return;
    var path = '/api/admin/mychannels/' + encodeURIComponent(c.id);
    // One change at a time: the buttons stay disabled until the list has been reloaded.
    var run = function (b, req) {
      if (busy) return;
      busy = true; focusAfter = focusOf(b); b.disabled = true;
      req().then(load).catch(function (err) { focusAfter = null; V.fail(err); }).then(function () { busy = false; if (b.isConnected) b.disabled = false; });
    };
    var b = e.target.closest('button');
    if (e.target.closest('[data-mc-edit]')) V.mcDialog(c, data.options).then(function (ok) { if (ok) load(); });
    else if (e.target.closest('[data-mc-shuffle]')) run(b, function () { V.toast(V.t('Updating “{name}”…', { name: c.name })); return V.put(path, c.order === 'shuffle' ? { reshuffle: true } : { rebuild: true }).then(function () { V.toast(V.t('“{name}” is up to date', { name: c.name })); }); });
    else if (e.target.closest('[data-mc-onoff]')) run(b, function () { return V.put(path, { enabled: !c.enabled }).then(function () { V.toast(c.enabled ? V.t('“{name}” is off', { name: c.name }) : V.t('“{name}” is on', { name: c.name })); }); });
    else if (e.target.closest('[data-mc-del]')) V.confirm(V.t('Delete the channel “{name}”?', { name: c.name }), { ok: V.t('Delete'), danger: true }).then(function (ok) { if (ok) run(b, function () { return V.del(path).then(function () { V.toast(V.t('Deleted “{name}”', { name: c.name })); }); }); });
  };
};

/** Make or edit a channel. Resolves true when saved. */
V.mcDialog = function (c, o) {
  var src = (c && c.source) || { type: 'category', kind: 'any' };
  var picked = (src.keys || []).map(function (k) { var it = V.entry(k); return { k: k, n: it ? it.n : k }; });
  var opt = function (v, l, cur) { return '<option value="' + V.esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + V.esc(l) + '</option>'; };
  var catSel = function (kind) {
    return o.categories.filter(function (x) { return kind === 'any' || x.type === kind; }).map(function (x) { return opt(x.name, x.name + ' (' + (x.type === 'show' ? V.t('series') : V.t('films')) + ', ' + x.n + ')', src.value); }).join('');
  };
  return V.dialog({
    title: c ? V.t('Edit “{name}”', { name: c.name }) : V.t('Make a channel'), wide: true,
    body: '<form class="mc-form"><div class="grid2"><label class="field"><span>' + V.t('Name') + '</span><input class="input" name="name" maxlength="60" value="' + V.esc(c ? c.name : '') + '" placeholder="' + V.t('Sitcoms 24/7') + '"></label>' +
      '<label class="field"><span>' + V.t('Channel number') + '</span><input class="input" name="num" type="number" min="1" max="99999" value="' + (c && c.num ? c.num : '') + '" placeholder="' + V.t('Automatic') + '"></label></div>' +
      '<div class="grid2"><label class="field"><span>' + V.t('Plays') + '</span><select class="input" name="type">' + opt('category', V.t('A category'), src.type) + opt('genre', V.t('A genre'), src.type) + (o.collections.length ? opt('collection', V.t('A film series (collection)'), src.type) : '') + opt('titles', V.t('Titles I pick'), src.type) + '</select></label>' +
      '<label class="field"><span>' + V.t('Films or series') + '</span><select class="input" name="kind">' + opt('any', V.t('Both'), src.kind) + opt('movie', V.t('Films only'), src.kind) + opt('show', V.t('Series only'), src.kind) + '</select></label></div>' +
      '<label class="field" data-for="category"><span>' + V.t('Category') + '</span><select class="input" name="category"></select></label>' +
      '<label class="field" data-for="genre"><span>' + V.t('Genre') + '</span><select class="input" name="genre">' + o.genres.map(function (g) { return opt(g.name, g.name + ' (' + g.n + ')', src.value); }).join('') + '</select>' + (o.genres.length ? '' : '<small class="dim">' + V.t('Genres come from TMDB or the provider; none are known yet.') + '</small>') + '</label>' +
      '<label class="field" data-for="collection"><span>' + V.t('Film series') + '</span><select class="input" name="collection">' + o.collections.map(function (x) { return opt(x.id, x.name + ' (' + x.n + ')', src.value); }).join('') + '</select></label>' +
      '<div class="field" data-for="titles"><span>' + V.t('Titles') + '</span><input class="input" name="q" placeholder="' + V.t('Search films and series to add') + '" autocomplete="off"><ul class="mc-results simple"></ul><div class="chips mc-picked"></div></div>' +
      '<div class="grid2"><label class="field"><span>' + V.t('Order') + '</span><select class="input" name="order">' + opt('shuffle', V.t('Shuffled'), (c && c.order) || 'shuffle') + opt('order', V.t('In order (A–Z, episodes in order)'), c && c.order) + opt('year', V.t('Oldest first'), c && c.order) + '</select></label>' +
      '<label class="field"><span>' + V.t('Group in Live TV') + '</span><input class="input" name="group" maxlength="40" value="' + V.esc(c && c.group ? c.group : '') + '" placeholder="' + V.t('My channels') + '"></label></div>' +
      '<label class="field"><span>' + V.t('Logo address (optional)') + '</span><input class="input" name="logo" value="' + V.esc(c && c.logo ? c.logo : '') + '" placeholder="' + V.t('Leave empty for a picture made from its posters') + '"></label>' +
      '<div class="err" role="alert"></div></form>',
    actions: [{ label: V.t('Cancel'), value: false }, { label: c ? V.t('Save') : V.t('Make channel'), primary: true, fn: function (d) {
      var f = V.$('form', d), fd = new FormData(f);
      var type = fd.get('type');
      var b = { name: fd.get('name'), num: fd.get('num'), order: fd.get('order'), group: fd.get('group'), logo: fd.get('logo'), source: { type: type, kind: fd.get('kind') } };
      if (type === 'titles') b.source.keys = picked.map(function (x) { return x.k; }); else b.source.value = fd.get(type);
      // (A progress note, not an error: shown plainly until the answer comes.)
      var msg = V.$('[role=alert]', d);
      msg.className = 'dim small'; msg.textContent = V.t('Working out the running order… (series’ episodes may have to be fetched)');
      return (c ? V.put('/api/admin/mychannels/' + encodeURIComponent(c.id), b) : V.api('/api/admin/mychannels', { body: b })).then(function (r) { V.toast((c ? V.t('Saved “{name}”', { name: r.name }) : V.t('Made “{name}”', { name: r.name })) + ' · ' + V.plural(r.count, 'programme')); return true; }, function (e) { msg.className = 'err'; msg.textContent = V.tm(e.message); return false; });
    } }],
    onOpen: function (d) {
      var f = V.$('form', d);
      var show = function () {
        var t = f.type.value;
        V.$$('[data-for]', f).forEach(function (x) { x.hidden = x.dataset.for !== t; });
        f.category.innerHTML = catSel(f.kind.value);
      };
      var drawPicked = function () {
        V.$('.mc-picked', f).innerHTML = picked.map(function (x, i) { return '<button type="button" class="chip" data-unpick="' + i + '">' + V.esc(x.n) + ' ' + V.icon('x', 'tiny') + '</button>'; }).join('');
      };
      f.type.onchange = show; f.kind.onchange = show;
      show(); drawPicked();
      var t = null, seq = 0;
      f.q.oninput = function () {
        clearTimeout(t);
        var q = f.q.value.trim(), my = ++seq, out = V.$('.mc-results', f);
        if (q.length < 2) { out.innerHTML = ''; return; } // (the server looks from 2 letters)
        t = setTimeout(function () {
          V.api('/api/admin/mychannels/titles?q=' + encodeURIComponent(q)).then(function (r) {
            if (my !== seq) return; // (typed more since: a newer search is coming)
            out.innerHTML = r.length ? r.map(function (x) { return '<li><button type="button" class="btn ghost block" data-pick="' + V.esc(x.k) + '" data-n="' + V.esc(x.n) + '">' + V.icon('plus', 'tiny') + ' ' + V.esc(x.n) + (x.y ? ' (' + V.esc(x.y) + ')' : '') + ' <span class="dim">· ' + (x.t === 'show' ? V.t('series') : V.t('film')) + '</span></button></li>'; }).join('')
              : '<li class="dim small">' + V.t('Nothing found for “{q}”.', { q: V.esc(q) }) + '</li>';
          }).catch(function () {});
        }, 250);
      };
      f.addEventListener('click', function (e) {
        var p = e.target.closest('[data-pick]');
        if (p) { if (!picked.some(function (x) { return x.k === p.dataset.pick; })) picked.push({ k: p.dataset.pick, n: p.dataset.n }); drawPicked(); }
        var u = e.target.closest('[data-unpick]');
        if (u) {
          var i = +u.dataset.unpick;
          picked.splice(i, 1); drawPicked();
          // (Focus to the chip that took its place, or back to the search box.)
          var next = V.$$('[data-unpick]', f)[Math.min(i, picked.length - 1)] || f.q;
          next.focus();
        }
      });
    },
  });
};
