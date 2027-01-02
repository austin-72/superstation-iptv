/* Admin → Statistics: how streams reached viewers — straight from the provider or through this server. */
'use strict';
(function () {
  // Three groups for the chart (fixed order = fixed colour), eight routes for the table: all there are (ROUTES in lib/stats.js).
  // (3.4.0: "browser" was in no group: films repackaged in the browser counted in the totals and in nothing that adds up to them.)
  var GROUPS = [
    { id: 'direct', name: V.t('Straight from the provider'), routes: ['direct', 'native', 'helper', 'browser'] },
    { id: 'split', name: V.t('Video direct, playlist via server'), routes: ['split'] },
    { id: 'server', name: V.t('Through this server'), routes: ['relay', 'convert', 'local'] },
  ];
  var ROUTES = [
    ['direct', V.t('Direct'), V.t('The browser played it straight from the provider'), 'direct'],
    ['native', V.t('Direct · built-in player'), V.t('The browser’s own player, straight from the provider (no permission needed)'), 'direct'],
    ['helper', V.t('Direct · browser helper'), V.t('Straight from the provider thanks to the direct-streams helper'), 'direct'],
    ['browser', V.t('Direct · put right in the browser'), V.t('Straight from the provider; the browser itself repackaged it so that it could play it'), 'direct'],
    ['split', V.t('Video direct · playlist via server'), V.t('Only the small playlist text came through this server'), 'split'],
    ['relay', V.t('Relayed through the server'), V.t('The whole stream passed through this server'), 'server'],
    ['convert', V.t('Converted on the server'), V.t('ffmpeg repackaged or transcoded it'), 'server'],
    ['local', V.t('Your own files'), V.t('Videos from the server’s media folders'), 'server'],
  ];
  var REASONS = {
    headers: V.t('The channel needs special headers (User-Agent, Referer, cookies) that browsers can’t send'),
    https: V.t('A plain-http stream opened from an https address (browsers block that)'),
    blocked: V.t('The provider blocks web players completely'),
    'direct-failed': V.t('A direct route was tried but didn’t load'),
    setting: V.t('Admin setting: always through this server'),
    format: V.t('A format the browser can’t play, so it was converted'),
    picture: V.t('No picture showed the direct way (a video format the device can’t show), so it was converted'),
    chosen: V.t('The viewer chose conversion or a lower quality'),
    library: V.t('Your own files (always served by this server)'),
    unknown: V.t('The server couldn’t check the provider'),
  };
  var BYTES = [['relay', V.t('Relayed streams')], ['convert', V.t('Converted streams')], ['download', V.t('Downloads')], ['local', V.t('Your own files')], ['split', V.t('Playlists for “video direct”')]];
  var GROUP_OF = {}; ROUTES.forEach(function (r) { GROUP_OF[r[0]] = r[3]; });

  var sum = function (o, keys) { return keys.reduce(function (a, k) { return a + ((o && o[k]) || 0); }, 0); };
  var pct = function (a, b) { return b ? Math.round(a / b * 100) + '%' : '–'; };
  var dur = function (s) {
    s = Math.round(s || 0);
    if (s < 60) return s ? s + ' s' : '0';
    // (Whole minutes first: 7190 s read "1 h 60 min", and 3590 s "60 min".)
    var m = Math.round(s / 60), h = Math.floor(m / 60); m %= 60;
    return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
  };
  var hours = function (s) { var h = Math.round(s / 360) / 10; // (to the tenth first: 3590 s read "60 min", 35990 s "10.0 h")
   return h >= 10 ? Math.round(h) + ' h' : h >= 1 ? V.num(h, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' h' : Math.round(s / 60) + ' min'; };
  var size = function (b) {
    if (!b) return '0';
    var u = V.sizeUnits(), i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (b >= 100 || i === 0 ? V.num(Math.round(b)) : V.num(b, { minimumFractionDigits: 1, maximumFractionDigits: 1 })) + ' ' + u[i];
  };
  var dayName = function (k, long) {
    var p = k.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(V.locale, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
  };

  // ---------------------------------------------------------------- how long a start takes, and what would make it shorter
  var sec1 = function (ms) { return V.num(Math.round(ms / 100) / 10) + ' s'; };
  // (A provider's own waits count those given up on before anything came: without them the slowest looked quick.)
  var hostAvg = function (h) { return ((h.startMs || 0) + (h.leftMs || 0)) / ((h.starts || 0) + (h.left || 0)); };
  var hostName = function (h) { return h.lists && h.lists.length ? h.lists.join(' + ') : V.tm(h.name); };
  var STEPS = [['pre', V.t('Finding a copy that answers, and trying to play it directly')], ['look', V.t('The server looks inside the file')], ['conv', V.t('The conversion gets going')], ['net', V.t('The answer travels back')], ['play', V.t('The device loads it and shows the first picture')]];
  /**
   * What stands out in these starts, and what can be done: [{ t: a sentence, go: [section, setting], b: the button's words }]. d: /api/admin/stats;
   * s: the settings; st: the server's state (S.admin.status).
   */
  V.startAdvice = function (d, s, st) {
    var out = [], stt = d.start || {}, add = function (t, go, b) { out.push({ t: t, go: go, b: b }); };
    var hs = (d.hosts || []).filter(function (h) { return (h.starts || 0) + (h.left || 0) >= 6; }).sort(function (a, b) { return hostAvg(b) - hostAvg(a); }), slow = hs[0], best = hs[hs.length - 1];
    if (slow && hostAvg(slow) > 8000 && slow !== best && hostAvg(slow) > hostAvg(best) * 1.8) {
      add(V.t('{slow} takes {x} to begin, {best} {y}. Films and episodes that both have start from the quicker one by themselves; channels start from the list that comes first.', { slow: hostName(slow), best: hostName(best), x: sec1(hostAvg(slow)), y: sec1(hostAvg(best)) }), ['lists'], V.t('Change the order'));
    } else if (slow && slow === best && hostAvg(slow) > 8000) add(V.t('{slow} takes {x} to begin.', { slow: hostName(slow), x: sec1(hostAvg(slow)) }), ['overview', 'Test the connection'], V.t('Test the connection'));
    if (s.smartFailover === false) add(V.t('When a copy is slow, the others are tried one after another. Tried all at once, the quickest one plays.'), ['playback', 'Switch to a working copy quickly'], V.t('Go to the setting'));
    if (stt.cn >= 5) {
      var big = STEPS.map(function (x) { return [x[0], (stt['c_' + x[0]] || 0) / stt.cn]; }).sort(function (a, b) { return b[1] - a[1]; })[0], x = sec1(big[1]);
      if (big[1] >= 1500) {
        if (big[0] === 'look') {
          if (s.warmStart === false) add(V.t('Before converting, the server looks inside the file: {x} each time. It can do that as soon as the title’s page opens.', { x: x }), ['playback', 'Get ready when a title’s page opens'], V.t('Go to the setting'));
          else if (s.quickStart === false) add(V.t('Before converting, the server looks inside the file: {x} each time. It can begin converting meanwhile.', { x: x }), ['playback', 'Start conversions quickly'], V.t('Go to the setting'));
          else add(V.t('Most of a converted start is the server waiting for the provider to let it look inside the file: {x} each time. A quicker copy helps, no setting does.', { x: x }));
        } else if (big[0] === 'conv') {
          if (!s.hwaccel && st && st.encoders && st.encoders.length) add(V.t('Getting a conversion going takes {x}. A graphics chip is quicker, if that computer has one: the setting finds out.', { x: x }), ['playback', 'Hardware encoder'], V.t('Go to the setting'));
          else if (!s.hwaccel && !/^(ultra|super)fast$/.test(s.transcodePreset || '')) add(V.t('Getting a conversion going takes {x}. A faster setting makes it shorter, with a slightly softer picture.', { x: x }), ['playback', 'Software speed'], V.t('Go to the setting'));
          else add(V.t('Most of a converted start is the conversion getting going: {x} each time.', { x: x }));
        } else if (big[0] === 'play') add(V.t('Most of a converted start is the device itself, loading it and showing the first picture: {x}. That’s an older device, or its Wi-Fi.', { x: x }));
        else if (big[0] === 'pre') add(V.t('Most of a converted start passes before the server is asked: {x}, trying to play it directly first and finding a copy that answers.', { x: x }));
      }
    }
    var dv = (d.devices || []).filter(function (v) { return v.starts >= 6; }).sort(function (a, b) { return b.startMs / b.starts - a.startMs / a.starts; })[0];
    if (dv && dv.startMs / dv.starts > stt.ms / stt.n * 1.4 && (dv.conv || 0) / dv.starts >= 0.6) add(V.t('Nearly everything on {device} has to be converted first: that’s why it’s slower there ({x}).', { device: dv.name, x: sec1(dv.startMs / dv.starts) }));
    return out;
  };
  var startHtml = function (d) {
    var stt = d.start || {}, b = d.before, A = S.admin || {};
    if (!stt.n) return '';
    var avg = stt.ms / stt.n, was = b ? b.ms / b.n : 0, diff = was - avg;
    // (Something to stop at on the way down for a remote: between two of them there's more than a screen.)
    var rows = function (list, max, name) {
      return '<div class="st-rowsw" tabindex="0" role="group" aria-label="' + name + '"><ul class="st-rows">' + list.map(function (r) { return '<li><div class="vw-li"><span><b>' + V.esc(r.n) + '</b></span><span class="num">' + r.v + '</span></div><div class="vw-meter" aria-hidden="true"><i style="width:' + Math.max(2, Math.min(100, Math.round(r.ms / max * 100))) + '%"></i></div>' + (r.s ? '<div class="dim small">' + r.s + '</div>' : '') + '</li>'; }).join('') + '</ul></div>';
    };
    var late = function (n) { return n ? V.t('{n} over 15 s', { n: V.num(n) }) : ''; };
    var hs = (d.hosts || []).filter(function (h) { return (h.starts || 0) + (h.left || 0) >= 3; }).map(function (h) { return { n: hostName(h), ms: hostAvg(h), v: sec1(hostAvg(h)), s: [V.tn(h.starts || 0, '{n} start', '{n} starts'), late(h.slow), h.left ? V.tn(h.left, 'given up on {n} time', 'given up on {n} times') : '', h.lists ? V.esc(h.name) : ''].filter(Boolean).join(' · ') }; }).sort(function (x, y) { return y.ms - x.ms; }).slice(0, 12);
    var ds = (d.devices || []).filter(function (v) { return v.starts >= 3; }).map(function (v) { var ms = v.startMs / v.starts; return { n: v.name, ms: ms, v: sec1(ms), s: [V.tn(v.starts, '{n} start', '{n} starts'), late(v.slow), v.conv ? V.t('{pct} converted', { pct: pct(v.conv, v.starts) }) : ''].filter(Boolean).join(' · ') }; }).sort(function (x, y) { return y.ms - x.ms; }).slice(0, 12);
    var top = Math.max.apply(null, hs.concat(ds).map(function (x) { return x.ms; }).concat([1]));
    var steps = stt.cn ? STEPS.map(function (x) { var ms = (stt['c_' + x[0]] || 0) / stt.cn; return { n: x[1], ms: ms, v: sec1(ms) }; }) : [];
    var tips = V.startAdvice(d, A.settings || {}, A.status || {});
    return '<section class="card-sec st-start"><h2>' + V.t('Time to start') + '</h2><p class="dim">' + V.t('From pressing Play to the picture.') + '</p>' +
      '<div class="stats st-tiles">' + (stt.usual ? '<div class="stat"><b class="num">' + V.num(stt.usual) + ' s</b><span>' + V.t('usually: half of them are quicker') + '</span></div>' : '') +
      '<div class="stat"><b class="num">' + sec1(avg) + '</b><span>' + V.t('on average, over {n} plays', { n: V.num(stt.n) }) + '</span></div>' +
      '<div class="stat"><b class="num">' + pct(stt.n - (stt.s5 || 0), stt.n) + '</b><span>' + V.t('within 5 seconds') + '</span></div>' +
      '<div class="stat"><b class="num">' + V.num(stt.s15 || 0) + '</b><span>' + V.t('over 15 seconds') + (stt.s30 ? V.t(', {s30} over 30', { s30: V.num(stt.s30) }) : '') + '</span></div></div>' +
      (b ? '<p>' + (Math.abs(diff) < 250 ? V.t('As quick as the {n} days before ({was}).', { n: d.days, was: sec1(was) }) : '<span class="' + (diff > 0 ? 'vw-down' : 'vw-up') + '">' + V.icon(diff > 0 ? 'down' : 'up', 'tiny') + ' ' + (diff > 0 ? V.t('{x} shorter', { x: sec1(diff) }) : V.t('{x} longer', { x: sec1(-diff) })) + '</span> ' + V.t('than in the {n} days before ({was}).', { n: d.days, was: sec1(was) })) + '</p>' : '') +
      (function (by) { var l = [['live', V.t('Channels')], ['movie', V.t('Movies')], ['episode', V.t('Episodes')]].filter(function (x) { return by[x[0]] && by[x[0]][0] >= 3; }); return l.length ? '<p>' + l.map(function (x) { return x[1] + ' <b>' + sec1(by[x[0]][1] / by[x[0]][0]) + '</b>'; }).join(' · ') + '</p>' : ''; })(stt.by || {}) +
      '<h3>' + V.t('What stands out') + '</h3>' + (tips.length ? '<ul class="st-tips">' + tips.map(function (t, i) { return '<li><span>' + V.esc(t.t) + '</span>' + (t.go ? ' <button class="btn sm" data-tip="' + i + '">' + t.b + '</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="dim">' + V.t('Nothing: no provider, device or setting holds it up.') + '</p>') +
      (ds.length ? '<h3>' + V.t('By device') + '</h3>' + rows(ds, top, V.t('By device')) + (d.devFrom && d.series[0] && d.devFrom > d.series[0].day ? '<p class="dim small">' + V.t('Counted by device since {day}.', { day: V.esc(dayName(d.devFrom, true)) }) + '</p>' : '') : '') +
      (hs.length ? '<h3>' + V.t('By provider') + '</h3>' + rows(hs, top, V.t('By provider')) : '') +
      (steps.length ? '<h3>' + V.t('Where a converted start’s time goes') + '</h3>' + rows(steps, Math.max.apply(null, steps.map(function (x) { return x.ms; }).concat([1])), V.t('Where a converted start’s time goes')) + '<p class="dim small">' + V.tn(stt.cn, 'The average of {n} start.', 'The average of {n} starts.') + '</p>' : '') +
      '<p class="dim small">' + V.t('Slow starts are also in Admin → Error reports (as “Slow to start”), with what each step took.') + '</p></section>';
  };

  V.adminTabs.stats = function (body) {
    var days = +(V.ls.get('statsDays', 30)) || 30;
    var data = null, showTable = false, seq = 0, busy = false;
    var refocus = ''; // (after a redraw: the button that had focus, so a TV remote doesn't lose its place)
    var draw = function () {
      var d = data;
      var secs = d.secs, plays = d.plays;
      var allSecs = sum(secs, Object.keys(secs)), allPlays = sum(plays, Object.keys(plays));
      var gSecs = GROUPS.map(function (g) { return sum(secs, g.routes); });
      var gPlays = GROUPS.map(function (g) { return sum(plays, g.routes); });
      var directShare = allSecs ? (gSecs[0] + gSecs[1]) / allSecs : allPlays ? (gPlays[0] + gPlays[1]) / allPlays : 0;
      var served = sum(d.bytes, Object.keys(d.bytes));
      var empty = !allPlays && !d.fails;

      // (3.4.0: the period on top, as it's the whole page's: it stood in the second section, below the first one it also set.)
      var html = '<div class="chips st-period" role="group" aria-label="' + V.t('Period') + '">' +
        [[7, V.t('7 days')], [30, V.t('30 days')], [90, V.t('90 days')]].map(function (o) { return '<button class="chip' + (o[0] === days ? ' on' : '') + '" aria-pressed="' + (o[0] === days) + '" data-days="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div><section class="card-sec"><h2>' + V.t('How streams reached viewers') + '</h2>';
      if (empty) {
        html += '<p class="dim">' + V.t('Nothing has been watched in this period yet. Statistics start counting from the moment this version is running{x}. Try a longer period, or come back once people have watched something.', { x: (d.since ? ' (' + V.esc(new Date(d.since).toLocaleDateString(V.locale)) + ')' : '') }) + '</p></section><div class="st-conc"></div>';
        body.innerHTML = html; focusBack(); if (V.statsConc) V.statsConc(V.$('.st-conc', body), days); return;
      }
      html += '<div class="stats st-tiles">' +
        '<div class="stat st-hero"><b class="num">' + Math.round(directShare * 100) + '%</b><span>' + V.t('watched straight from the provider') + '</span></div>' +
        '<div class="stat"><b class="num">' + hours(allSecs) + '</b><span>' + V.t('watched, {hours} through this server', { hours: hours(gSecs[2]) }) + '</span></div>' +
        '<div class="stat"><b class="num">' + size(served) + '</b><span>' + V.t('sent by this server') + '</span></div>' +
        '<div class="stat"><b class="num">' + allPlays.toLocaleString(V.locale) + '</b><span>' + V.t('plays') + (d.fails ? V.t(', {fails} couldn’t play', { fails: d.fails }) : '') + '</span></div></div>';
      html += '<div class="st-legend" aria-hidden="true">' + GROUPS.map(function (g, i) { return '<span><i class="sw s' + (i + 1) + '"></i>' + V.esc(g.name) + '</span>'; }).join('') + '</div>' +
        '<div class="st-chart" role="img" aria-label="' + V.t('Hours watched per day, by how the stream reached the viewer. The same numbers are in the table view.') + '"></div>' +
        '<div class="st-tip" hidden></div>' +
        '<button class="btn sm st-tbl-btn" aria-expanded="' + showTable + '">' + (showTable ? V.t('Hide') : V.t('Show')) + ' ' + V.t('the numbers per day') + '</button>' +
        (showTable ? dayTable(d) : '') + '</section>';

      // Time to start, then watching at once, per provider: adminconc.js fills that in.
      html += startHtml(d) + '<div class="st-conc"></div>';

      // Routes
      html += '<section class="card-sec"><h2>' + V.t('Routes') + '</h2><div class="tbl-wrap" tabindex="0" role="group" aria-label="' + V.t('Table (scrolls sideways when it doesn’t fit)') + '"><table class="st-table"><thead><tr><th>' + V.t('Route') + '</th><th class="r">' + V.t('Plays') + '</th><th class="r">' + V.t('Watch time') + '</th><th class="r">' + V.t('Share') + '</th></tr></thead><tbody>' +
        ROUTES.filter(function (r) { return plays[r[0]] || secs[r[0]]; }).map(function (r) {
          var gi = GROUPS.map(function (g) { return g.id; }).indexOf(r[3]) + 1;
          return '<tr><td><i class="sw s' + gi + '"></i><b>' + V.esc(r[1]) + '</b><br><small class="dim">' + V.esc(r[2]) + '</small></td><td class="r num">' + (plays[r[0]] || 0).toLocaleString(V.locale) + '</td><td class="r num">' + dur(secs[r[0]]) + '</td><td class="r num">' + pct(secs[r[0]] || 0, allSecs) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';

      // Why through the server
      var reasons = Object.keys(d.reasons).sort(function (a, b) { return d.reasons[b] - d.reasons[a]; });
      if (reasons.length) {
        html += '<section class="card-sec"><h2>' + V.t('Why streams went through this server') + '</h2><div class="tbl-wrap" tabindex="0" role="group" aria-label="' + V.t('Table (scrolls sideways when it doesn’t fit)') + '"><table class="st-table"><thead><tr><th>' + V.t('Reason') + '</th><th class="r">' + V.t('Plays') + '</th></tr></thead><tbody>' +
          reasons.map(function (k) { return '<tr><td>' + V.esc(REASONS[k] || k) + '</td><td class="r num">' + d.reasons[k].toLocaleString(V.locale) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
          (d.reasons.blocked || d.reasons['direct-failed'] ? '<p class="dim small">' + V.t('Viewers on a computer can make these direct with the direct-streams helper (Settings → Help).') + '</p>' : '') +
          (d.reasons.https ? '<p class="dim small">' + V.t('Opening the site by its home address (<code>http://</code> + this computer’s IP) at home lets these go direct.') + '</p>' : '') + '</section>';
      }

      // Data
      html += '<section class="card-sec"><h2>' + V.t('Data sent by this server') + '</h2><div class="tbl-wrap" tabindex="0" role="group" aria-label="' + V.t('Table (scrolls sideways when it doesn’t fit)') + '"><table class="st-table"><thead><tr><th>' + V.t('What') + '</th><th class="r">' + V.t('Data') + '</th><th class="r">' + V.t('Share') + '</th></tr></thead><tbody>' +
        BYTES.filter(function (b) { return d.bytes[b[0]]; }).map(function (b) { return '<tr><td>' + V.esc(b[1]) + '</td><td class="r num">' + size(d.bytes[b[0]]) + '</td><td class="r num">' + pct(d.bytes[b[0]], served) + '</td></tr>'; }).join('') +
        '<tr class="tot"><td>' + V.t('Total') + '</td><td class="r num">' + size(served) + '</td><td></td></tr></tbody></table></div><p class="dim small">' + V.t('Video that went straight from the provider never touches this server, so it isn’t counted here.') + '</p></section>';

      // Breakdowns
      var breakdown = function (title, rows, first, note) {
        if (!rows || !rows.length) return '';
        return '<section class="card-sec"><h2>' + title + '</h2><div class="tbl-wrap" tabindex="0" role="group" aria-label="' + V.t('Table (scrolls sideways when it doesn’t fit)') + '"><table class="st-table"><thead><tr><th>' + first + '</th><th class="r hide-sm">' + V.t('Plays') + '</th><th class="r">' + V.t('Watch time') + '</th><th class="r">' + V.t('Direct') + '</th></tr></thead><tbody>' +
          rows.map(function (r) {
            var share = r.secs ? r.dsecs / r.secs : r.plays ? r.direct / r.plays : 0;
            return '<tr><td class="truncate">' + V.esc(hostName(r)) + (r.lists ? '<br><small class="dim">' + V.esc(r.name) + '</small>' : '') + '</td><td class="r num hide-sm">' + r.plays.toLocaleString(V.locale) + '</td><td class="r num">' + dur(r.secs) + '</td><td class="r num"><span class="st-bar" aria-hidden="true"><i style="width:' + Math.round(share * 100) + '%"></i></span>' + Math.round(share * 100) + '%</td></tr>';
          }).join('') + '</tbody></table></div>' + (note ? '<p class="dim small">' + note + '</p>' : '') + '</section>';
      };
      html += breakdown(V.t('By address people used'), d.places, V.t('Address'), V.t('“Direct” counts “video direct” too. People using an https address can’t get plain-http streams directly.'));
      html += breakdown(V.t('By provider'), d.hosts, V.t('Provider'));
      html += breakdown(V.t('By profile'), d.profiles, V.t('Profile'));
      html += breakdown(V.t('By device'), d.devices, V.t('Device'), d.devFrom && d.series[0] && d.devFrom > d.series[0].day ? V.t('Counted by device since {day}.', { day: V.esc(dayName(d.devFrom, true)) }) : '');
      html += '<section class="card-sec"><h2>' + V.t('Reset') + '</h2><p class="dim">' + V.t('Counting since {esc}. Statistics are kept for 120 days.', { esc: V.esc(new Date(d.since).toLocaleString(V.locale)) }) + '</p><button class="btn danger" data-reset>' + V.t('Reset statistics') + '</button></section>';
      body.innerHTML = html;
      chart(V.$('.st-chart', body), V.$('.st-tip', body), d.series);
      focusBack();
      if (V.statsConc) V.statsConc(V.$('.st-conc', body), days);
    };
    var focusBack = function () {
      if (!refocus) return;
      var el = V.$(refocus, body);
      refocus = '';
      if (el) try { el.focus({ preventScroll: true }); } catch (e) {}
    };

    var dayTable = function (d) {
      return '<div class="tbl-wrap st-days"><table class="st-table"><thead><tr><th>' + V.t('Day') + '</th>' + GROUPS.map(function (g) { return '<th class="r">' + V.esc(g.name) + '</th>'; }).join('') + '<th class="r">' + V.t('Plays') + '</th><th class="r">' + V.t('Server data') + '</th></tr></thead><tbody>' +
        d.series.slice().reverse().map(function (s) {
          return '<tr><td>' + V.esc(dayName(s.day, true)) + '</td>' + GROUPS.map(function (g) { return '<td class="r num">' + dur(sum(s.secs, g.routes)) + '</td>'; }).join('') + '<td class="r num">' + sum(s.plays, Object.keys(s.plays)) + '</td><td class="r num">' + size(s.bytes) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    };

    var load = function () {
      var my = ++seq;
      // (Switching period: keep the page where it is, dimmed, rather than blanking it.)
      if (data) body.classList.add('st-loading'); else body.innerHTML = '<div class="center pad"><span class="spinner"></span></div>';
      body.setAttribute('aria-busy', 'true');
      V.api('/api/admin/stats?days=' + days).then(function (d) {
        if (my !== seq) return; // (an older period answered late)
        data = d; draw();
      }).catch(function (e) { if (my === seq) body.innerHTML = V.failed(e); }).then(function () {
        if (my !== seq) return;
        body.classList.remove('st-loading'); body.removeAttribute('aria-busy');
      });
    };

    body.onclick = function (e) {
      var b = e.target.closest('[data-days]');
      if (b) {
        if (+b.dataset.days === days && data) return;
        days = +b.dataset.days; V.ls.set('statsDays', days);
        refocus = '[data-days="' + days + '"]';
        V.$$('[data-days]', body).forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
        load(); return;
      }
      var tip = e.target.closest('[data-tip]');
      if (tip) { var to = V.startAdvice(data, S.admin.settings || {}, S.admin.status || {})[+tip.getAttribute('data-tip')]; if (to && to.go) V.adminGo(to.go[0], to.go[1]); return; }
      if (e.target.closest('.st-tbl-btn')) { showTable = !showTable; refocus = '.st-tbl-btn'; draw(); return; }
      if (e.target.closest('[data-reset]') && !busy) {
        V.confirm(V.t('Reset all playback statistics? This can’t be undone.'), { ok: V.t('Reset'), danger: true }).then(function (ok) {
          if (!ok) return;
          busy = true;
          V.del('/api/admin/stats').then(function () { V.toast(V.t('Statistics reset')); load(); }).catch(V.fail).then(function () { busy = false; });
        });
      }
    };
    var rt;
    var onResize = function () { if (!body.isConnected) { window.removeEventListener('resize', onResize); return; } clearTimeout(rt); rt = setTimeout(function () { if (data) chart(V.$('.st-chart', body), V.$('.st-tip', body), data.series); }, 150); };
    if (V._stResize) window.removeEventListener('resize', V._stResize); // (the last visit's, with all of its page)
    window.addEventListener('resize', V._stResize = onResize);
    load();
  };

  /** Stacked bars: hours per day in the three groups. Hover (or tap) a day for its numbers. */
  function chart(el, tip, series) {
    if (!el) return;
    var W = Math.max(280, el.clientWidth), H = 200, padL = 36, padR = 8, padT = 10, padB = 24;
    var vals = series.map(function (s) { return GROUPS.map(function (g) { return sum(s.secs, g.routes) / 3600; }); });
    var max = Math.max.apply(null, vals.map(function (v) { return v[0] + v[1] + v[2]; }).concat([0]));
    // A tidy top for the axis: four steps of a round number of minutes or hours (so the labels read 15m, 30m, 2h…).
    var STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 1200, 3000, 6000, 12000, 30000, 60000];
    var top = 1;
    for (var si = 0; si < STEPS.length; si++) { top = STEPS[si] * 4 / 60; if (top >= max) break; }
    var n = series.length, iw = W - padL - padR, ih = H - padT - padB;
    var slot = iw / n, gap = Math.min(4, Math.max(1, slot * 0.25)), bw = Math.max(1, slot - gap);
    var y = function (v) { return padT + ih - v / top * ih; };
    var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">';
    // Gridlines and y labels (hours)
    for (var gi = 0; gi <= 4; gi++) {
      var gv = top * gi / 4, gy = y(gv);
      svg += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + gy + '" y2="' + gy + '" class="st-grid' + (gi === 0 ? ' base' : '') + '"/>';
      svg += '<text x="' + (padL - 6) + '" y="' + (gy + 4) + '" text-anchor="end" class="st-ax">' + (gv === 0 ? '0' : (gv < 1 ? Math.round(gv * 60) + 'm' : (Math.round(gv * 10) / 10) + 'h')) + '</text>';
    }
    // Bars: segments bottom→top in group order, 2px surface gap between segments, rounded top end.
    vals.forEach(function (v, i) {
      var x = padL + i * slot + gap / 2, base = 0, segs = [];
      v.forEach(function (h, k) { if (h > 0) segs.push({ k: k, a: base, b: base + h }); base += h; });
      segs.forEach(function (s, j) {
        var y1 = y(s.b), y0 = y(s.a), hgt = y0 - y1 - (j > 0 ? (bw >= 6 ? 2 : 1) : 0);
        if (hgt <= 0.3) hgt = 0.6;
        var last = j === segs.length - 1, r = last ? Math.min(4, bw / 2, hgt) : 0;
        if (r > 0) svg += '<path class="s' + (s.k + 1) + '" d="M' + x + ',' + (y1 + hgt) + 'V' + (y1 + r) + 'Q' + x + ',' + y1 + ' ' + (x + r) + ',' + y1 + 'H' + (x + bw - r) + 'Q' + (x + bw) + ',' + y1 + ' ' + (x + bw) + ',' + (y1 + r) + 'V' + (y1 + hgt) + 'Z"/>';
        else svg += '<rect class="s' + (s.k + 1) + '" x="' + x + '" y="' + y1 + '" width="' + bw + '" height="' + hgt + '"/>';
      });
      svg += '<rect class="st-hit" data-i="' + i + '" x="' + (padL + i * slot) + '" y="' + padT + '" width="' + slot + '" height="' + ih + '"/>';
    });
    // A few date labels.
    var every = Math.ceil(n / Math.max(2, Math.floor(iw / 70)));
    series.forEach(function (s, i) {
      if (i % every && i !== n - 1) return;
      if (i !== n - 1 && n - 1 - i < every * 0.8) return;
      var lastOne = i === n - 1, firstOne = i === 0;
      svg += '<text x="' + (lastOne ? W - padR : firstOne ? padL : padL + i * slot + slot / 2) + '" y="' + (H - 6) + '" text-anchor="' + (lastOne ? 'end' : firstOne ? 'start' : 'middle') + '" class="st-ax">' + V.esc(dayName(s.day)) + '</text>';
    });
    svg += '<line class="st-cross" x1="0" x2="0" y1="' + padT + '" y2="' + (padT + ih) + '" visibility="hidden"/></svg>';
    el.innerHTML = svg;
    var cross = el.querySelector('.st-cross');
    var show = function (i, evX) {
      var s = series[i], v = vals[i];
      var tot = v[0] + v[1] + v[2];
      tip.innerHTML = '<b>' + V.esc(dayName(s.day, true)) + '</b>' + GROUPS.map(function (g, k) { return '<div><i class="sw s' + (k + 1) + '"></i><span>' + V.esc(g.name) + '</span><b class="num">' + dur(v[k] * 3600) + '</b></div>'; }).join('') +
        '<div class="tot"><span>' + V.t('Total') + '</span><b class="num">' + dur(tot * 3600) + '</b></div>' + (s.bytes ? '<div class="tot"><span>' + V.t('Sent by this server') + '</span><b class="num">' + size(s.bytes) + '</b></div>' : '');
      tip.hidden = false;
      var cx = padL + i * slot + slot / 2;
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
      var box = el.getBoundingClientRect(), host = el.parentNode.getBoundingClientRect();
      var tw = tip.offsetWidth, left = box.left - host.left + cx + 12;
      if (left + tw > host.width - 4) left = box.left - host.left + cx - tw - 12;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = (box.top - host.top + 8) + 'px';
    };
    var hide = function () { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    el.onmousemove = function (e) { var t = e.target.closest('.st-hit'); if (t) show(+t.dataset.i); else hide(); };
    el.onmouseleave = hide;
    el.onclick = function (e) { var t = e.target.closest('.st-hit'); if (t) show(+t.dataset.i); };
  }
})();
