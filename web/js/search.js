/* Instant search over the catalogue: a word index built a little at a time in the background (so the page never
   stalls), prefix and substring matches first, then typo-tolerant matches. */
'use strict';
V.search = (function () {
  var TYPE_W = { show: 4, movie: 3, live: 3, radio: 1, episode: 0 };
  var idx = null; // see fresh()
  var ver = 0; // goes up whenever what a search can find changes (remembered answers are dropped)
  var pending = false, urgent = false;

  // Everything but episodes is indexed by word: episodes are found through their series (an episode is called
  // "<series> S01E02"), which keeps the index a quarter the size.
  function fresh(src) {
    return {
      src: src, pos: 0, done: false,
      items: [], names: [], // id -> item, id -> its name in plain letters
      other: new Map(), // id -> its name as people type it without the apostrophes and dots, when that's not the same
      words: new Map(), // word -> [ids]
      list: [], // every word once (typo and middle-of-word matches)
      pre: new Map(), // first 1, 2 and 3 letters -> [words]
      groups: new Map(), // category in plain letters -> [ids]
      byNo: new Map(), // channel number -> [ids]
      starts: new Map(), // the name's first 1, 2 and 3 letters -> [ids] (one or two letters typed: what starts with them)
      gnorm: new Map(), snames: new Map(), mark: [], qid: 0,
    };
  }

  /** A name as it's typed without its apostrophes and dots ("Ocean's Eleven": oceans eleven, "S.W.A.T.": swat,
   *  "9-1-1": 911, "L'Équipe": lequipe), or '' when that changes nothing. (3.0.10: in plain letters these are "ocean s
   *  eleven" and "s w a t", so "oceans 11", "greys anatmy" and "swat" found nothing.) */
  var APO = /[\u2019'\u2018\u0060\u00b4\u02bc]/, LETTERS = /(^| )([a-z0-9](?: [a-z0-9])+)(?= |$)/g;
  function plainer(raw, n) {
    var o = APO.test(raw) ? V.norm(String(raw).replace(/[\u2019'\u2018\u0060\u00b4\u02bc]/g, '')) : n;
    // (Letters and digits on their own, one after another.)
    if (/(^| )[a-z0-9] [a-z0-9]( |$)/.test(o)) o = o.replace(LETTERS, function (m, sp, run) { return sp + run.replace(/ /g, ''); });
    return o === n ? '' : o;
  }

  function addItem(x, it) {
    var id = x.items.length, n = V.norm(it.n), o = plainer(it.n, n);
    x.items.push(it); x.names.push(n);
    var ws = n.split(' ');
    if (o) { x.other.set(id, o); ws = ws.concat(o.split(' ')); }
    for (var j = 0; j < ws.length; j++) {
      var w = ws[j];
      if (!w) continue;
      var l = x.words.get(w);
      if (!l) {
        x.words.set(w, (l = []));
        x.list.push(w);
        for (var p = 1; p <= 3 && p <= w.length; p++) { var k = w.slice(0, p), b = x.pre.get(k); if (!b) x.pre.set(k, (b = [])); b.push(w); }
      }
      if (l[l.length - 1] !== id) l.push(id);
    }
    for (var q = 1; q <= 3 && q <= n.length; q++) { var sk = n.slice(0, q), sl = x.starts.get(sk); if (!sl) x.starts.set(sk, (sl = [])); sl.push(id); }
    if (o) for (var oq = 1; oq <= 3 && oq <= o.length; oq++) { var ok = o.slice(0, oq); if (ok === n.slice(0, oq)) continue; var ol = x.starts.get(ok); if (!ol) x.starts.set(ok, (ol = [])); ol.push(id); }
    if (it.no) { var nl = x.byNo.get(it.no); if (!nl) x.byNo.set(it.no, (nl = [])); nl.push(id); }
    if (it.g) {
      var g = x.gnorm.get(it.g);
      if (g === undefined) x.gnorm.set(it.g, (g = V.norm(it.g)));
      if (g) { var gl = x.groups.get(g); if (!gl) x.groups.set(g, (gl = [])); gl.push(id); }
    }
    // Smarter categories by name too: "christmas", "halloween", "netflix" find what's in them.
    if (it.sc && V.smart && V.smart.on()) for (var si = 0; si < it.sc.length; si++) {
      var sn = x.snames.get(it.sc[si]);
      if (sn === undefined) x.snames.set(it.sc[si], (sn = V.smart.searchNames(it.sc[si])));
      for (var sj = 0; sj < sn.length; sj++) { if (!sn[sj] || sn[sj] === g) continue; var sl2 = x.groups.get(sn[sj]); if (!sl2) x.groups.set(sn[sj], (sl2 = [])); if (sl2[sl2.length - 1] !== id) sl2.push(id); }
    }
  }

  /** Indexes for up to `ms` milliseconds; true once everything is in. */
  function step(ms) {
    var x = idx, src = x.src, end = V.now() + ms;
    while (x.pos < src.length) {
      var it = src[x.pos++];
      if (it && it.t !== 'episode') addItem(x, it);
      if ((x.pos & 127) === 0 && V.now() > end) break;
    }
    if (x.pos >= src.length && !x.done) {
      x.done = true; ver++; cache = {}; urgent = false;
      V.emit('search-ready');
    }
    return x.done;
  }

  function schedule() {
    if (pending || !idx || idx.done) return;
    // (3.0.10: a TV has enough to do while a big catalogue is coming in, page by page: the index waits until all of it
    // is — catalogComplete — or something is searched for.)
    if (S.catalogLoading && S.catLite && !urgent) return;
    pending = true;
    V.idle(function (dl) {
      pending = false;
      if (!idx || idx.done) return;
      // (Nor while someone moves about with the remote: a slice of this took two thirds as long again as the press.)
      if (S.catLite && !urgent && Date.now() - (V.pressedAt || 0) < 600) { pending = true; setTimeout(function () { pending = false; schedule(); }, 600); return; }
      step(Math.max(4, dl.timeRemaining()));
      schedule();
    }, { soon: urgent, max: 12 });
  }

  /** The catalogue changed. append: the new list is the old one with more on the end (more pages of a big catalogue). */
  function reset(append) {
    var src = S.items || [];
    if (append && idx && idx.src.length && src.length >= idx.src.length && src[0] === idx.src[0] && src[idx.src.length - 1] === idx.src[idx.src.length - 1]) {
      idx.src = src; idx.done = idx.pos >= src.length;
    } else { idx = fresh(src); urgent = false; }
    ver++; cache = {};
    schedule();
  }
  // (V.indexMore puts the longer list in S.items before it calls reset(true): a search in between found a list it
  // didn't know and started the whole index again, so most of the catalogue went missing from results until it was
  // rebuilt. reset(true) keeps what's indexed when the new list is the old one with more on the end, and starts again otherwise.)
  function sync() { if (!idx || (idx.src !== S.items && S.items)) reset(true); }

  /** Damerau–Levenshtein distance, giving up early past `max`. */
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null, prev = [], cur;
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      cur = [i];
      var best = i;
      for (var k = 1; k <= b.length; k++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(k - 1) ? 0 : 1;
        var v = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
        if (prev2 && i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) v = Math.min(v, prev2[k - 2] + 1);
        cur[k] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }

  /** How well a name (plain letters) matches: the whole query exactly, at the start, at a word, inside a word; or
   *  every word typed somewhere in it. 0: not at all. */
  // (3.0.10: French, Spanish… ones too — "haine" is La Haine as "matrix" is The Matrix.)
  var ART = /^(the|a|an|le|la|les|l|un|une|el|los|las|il|der|das) /;
  // Small words a name may leave out ("fast and furious" is Fast & Furious), and numbers written either way.
  var STOP = { and: 1, the: 1, of: 1, a: 1, an: 1, n: 1, to: 1, in: 1, le: 1, la: 1, les: 1, l: 1, de: 1, du: 1, des: 1, d: 1, et: 1, un: 1, une: 1, plus: 1 };
  // (3.0.10: each way of writing one stands for all the others: "rocky four" and "ocean's 11" found nothing, and nor did
  // "dr who" or "kill bill volume 2".)
  var ALT = {};
  ['1 i one', '2 ii two', '3 iii three', '4 iv four', '5 v five', '6 vi six', '7 vii seven', '8 viii eight', '9 ix nine', '10 x ten', '11 xi eleven', '12 xii twelve', '13 xiii thirteen',
    '14 xiv fourteen', '15 xv fifteen', '16 xvi sixteen', '17 xvii seventeen', '18 xviii eighteen', '19 xix nineteen', '20 xx twenty', '21 xxi',
    'dr doctor', 'mr mister', 'st saint', 'vol volume', 'pt part'].forEach(function (l) {
    var a = l.split(' ');
    a.forEach(function (w) { ALT[w] = a.filter(function (o) { return o !== w; }); });
  });
  /** One of a word's other ways of writing it, as a word of its own in a name. */
  function hasAlt(n, al) { var s = ' ' + n + ' '; for (var i = 0; i < al.length; i++) if (s.indexOf(' ' + al[i] + ' ') >= 0) return true; return false; }
  /** A title's score: its name's, or that of its name without apostrophes and dots when that's nearer what's typed. */
  function scoreOf(x, id, Q) {
    var s = scoreName(x.names[id], Q), o = s < 118 && x.other.size ? x.other.get(id) : '';
    return o ? Math.max(s, scoreName(o, Q) - 1) : s;
  }
  function scoreName(n, Q) {
    if (n === Q.nq) return 120;
    if (Q.na && n === Q.na) return 117; // ("a and e", "fast and furious": A&E, Fast & Furious)
    for (var v = 0; v < Q.ways.length; v++) if (n === Q.ways[v] || (!Q.art && ART.test(n) && n.replace(ART, '') === Q.ways[v])) return 116;
    // (3.0.10: a whole word before the start of a longer one: "wick" is in John Wick, which was after everything "Wicked…".)
    var p = n.indexOf(Q.nq), L = Q.nq.length;
    if (p === 0) return n.charAt(L) === ' ' ? 90 : 84;
    // ("The" left off: "dark knight" is The Dark Knight.)
    if (!Q.art && n.length > 3 && ART.test(n)) { var n2 = n.replace(ART, ''); if (n2 === Q.nq) return 118; if (n2.lastIndexOf(Q.nq, 0) === 0) return n2.charAt(L) === ' ' ? 89 : 83; }
    if (p > 0) { var ps = n.indexOf(Q.spq); return ps < 0 ? 50 : (n + ' ').indexOf(Q.spq + ' ') >= 0 ? 82 : 74; }
    var part = 0, miss = 0;
    for (var t = 0; t < Q.toks.length; t++) {
      var tk = Q.toks[t], al = Q.alt[t];
      if (n.lastIndexOf(tk, 0) === 0 || n.indexOf(Q.sp[t]) >= 0) part += 2;
      else if (al && hasAlt(n, al)) part += 2;
      else if (n.indexOf(tk) >= 0) part += 1;
      else if (Q.opt[t]) miss++;
      else return 0;
    }
    if (miss === Q.toks.length) return 0;
    return 30 + part * 4 - miss * 3;
  }

  /** A name against what's typed, a typo or two allowed: each word typed starts a word of the name, or is one with a
   *  letter or two wrong. 0: not that either. */
  function fuzzy(n, Q) {
    var ws = n.split(' '), part = 0, typos = 0, miss = 0;
    for (var t = 0; t < Q.toks.length; t++) {
      var tk = Q.toks[t], al = Q.alt[t];
      if (n.lastIndexOf(tk, 0) === 0 || n.indexOf(Q.sp[t]) >= 0) { part += 2; continue; }
      if (al && hasAlt(n, al)) { part += 2; continue; }
      var d = 9;
      // (Three letters: one wrong, beside other words — "jon wick".)
      if (tk.length >= 4 || (tk.length === 3 && !al && Q.toks.length > 1 && !Q.opt[t] && !/\d/.test(tk))) {
        var max = tk.length >= 8 ? 2 : 1;
        // (How far each word is from this one is worked out once: ten thousand channels called "… Sports …" were each
        // compared letter by letter with the word typed — a third of a second for one key press on a TV.)
        var far = (Q.far || (Q.far = []))[t] || (Q.far[t] = new Map());
        for (var w = 0; w < ws.length && d > 0; w++) {
          var wd = ws[w], wdD = far.get(wd);
          if (wdD === undefined) {
            wdD = 9;
            if (Math.abs(wd.length - tk.length) <= max) wdD = Math.min(wdD, dist(tk, wd, max));
            // (Still typing it: the start of a longer word.)
            if (wd.length > tk.length) wdD = Math.min(wdD, dist(tk, wd.slice(0, tk.length), max));
            far.set(wd, wdD);
          }
          if (wdD < d) d = wdD;
        }
        if (d > max) d = 9;
      }
      if (d < 9) { part += 1; typos += d; }
      else if (Q.opt[t]) miss++;
      else return 0;
    }
    if (miss === Q.toks.length) return 0;
    return 30 + part * 4 - typos * 5 - miss * 3 + (ws.length - (ART.test(n) ? 1 : 0) <= Q.toks.length ? 12 : 0);
  }

  /** The letters in a word, a bit each. */
  function letters(w) { var m = 0; for (var i = 0; i < w.length; i++) m |= 1 << (w.charCodeAt(i) & 31); return m; }
  /** Could two words be `max` typos apart, by the letters in them? (3.0.10: a letter one has and the other doesn't takes
   *  a typo each: nearly every word of the catalogue is ruled out by that, without going through it letter by letter.) */
  function near2(ma, mb, max) {
    var d = ma & ~mb, n = 0;
    while (d) { if (++n > max) return false; d &= d - 1; }
    d = mb & ~ma; n = 0;
    while (d) { if (++n > max) return false; d &= d - 1; }
    return true;
  }

  /** Words of the index starting with tk. */
  function wordsFrom(x, tk) {
    var b = x.pre.get(tk.length <= 3 ? tk : tk.slice(0, 3));
    if (!b) return [];
    if (tk.length <= 3) return b;
    var out = [];
    for (var i = 0; i < b.length; i++) if (b[i].lastIndexOf(tk, 0) === 0) out.push(b[i]);
    return out;
  }

  var EPCODE = /^(s\d{1,2}(e\d{1,4})?|e\d{1,4}|\d{1,2}x\d{1,3})$/;
  /** An episode code as episodes are named ("Show S01E02"): "s1e2" and "1x02" are s01e02, "s2" s02, "e5" e05. */
  function epPad(t) {
    var pad = function (d) { d = String(+d); return d.length < 2 ? '0' + d : d; };
    var m = /^s(\d{1,2})(?:e(\d{1,4}))?$/.exec(t);
    if (m) return 's' + pad(m[1]) + (m[2] ? 'e' + pad(m[2]) : '');
    if ((m = /^e(\d{1,4})$/.exec(t))) return 'e' + pad(m[1]);
    if ((m = /^(\d{1,2})x(\d{1,3})$/.exec(t))) return 's' + pad(m[1]) + 'e' + pad(m[2]);
    return t;
  }
  var epNames = new Map();
  function epName(e) { var n = epNames.get(e); if (n === undefined) { if (epNames.size > 30000) epNames = new Map(); n = V.norm(e.n); epNames.set(e, n); } return n; }

  var cache = {}, cacheN = 0;

  /**
   * opts: { types: ['movie','show',…], limit, episodes: bool, groups: false }
   * Returns items, best first.
   */
  function find(q, opts) {
    opts = opts || {};
    var nq = V.norm(q);
    if (!nq) return [];
    sync();
    var lim = opts.limit || 200;
    var key = nq + '|' + (opts.types ? opts.types.join(',') : '') + '|' + (opts.episodes ? 1 : 0) + (opts.groups === false ? 0 : 1) + '|' + lim;
    var hit = cache[key];
    if (hit && hit.ver === ver && Date.now() - hit.at < 20000) return hit.res.slice();
    var res = run(nq, opts, lim);
    if (res.partial) return res; // (not kept: there's more to find in a moment)
    if (++cacheN > 60) { cache = {}; cacheN = 0; }
    cache[key] = { ver: ver, at: Date.now(), res: res };
    return res.slice();
  }

  function run(nq, opts, lim) {
    var x = idx;
    var toks = nq.split(' ').filter(Boolean);
    // A year with other words ("dune 2021"): that year's first, and not a word the name must have.
    var yr = 0;
    var Q = { nq: nq, spq: ' ' + nq, toks: toks, sp: toks.map(function (t) { return ' ' + t; }), art: ART.test(nq),
      na: / and /.test(nq) ? nq.replace(/ and /g, ' ') : '',
      alt: toks.map(function (t) { return ALT.hasOwnProperty(t) ? ALT[t] : null; }),
      opt: toks.map(function (t) { if (toks.length > 1 && /^(19|20)\d\d$/.test(t)) { yr = +t; return 1; } return toks.length > 1 && STOP[t] ? 1 : 0; }) };
    // What's typed with a number or a short form written the other ways: "rocky 4" is Rocky IV, "dr strange" Doctor Strange.
    Q.ways = [];
    if (toks.length > 1) for (var tw1 = 0; tw1 < toks.length && Q.ways.length < 8; tw1++) (Q.alt[tw1] || []).forEach(function (o) { var c = toks.slice(); c[tw1] = o; Q.ways.push(c.join(' ')); });
    var types = opts.types ? new Set(opts.types) : null;
    var names = x.names, items = x.items, mark = x.mark, qid = ++x.qid;
    var sc = new Map();
    var tw = function (it) { return TYPE_W[it.t] || 0; };
    var consider = function (id) {
      if (mark[id] === qid) return;
      mark[id] = qid;
      var it = items[id];
      if (types && !types.has(it.t)) return;
      var n = names[id], s = scoreOf(x, id, Q);
      if (s) sc.set(id, s + tw(it) - Math.min(8, n.length / 12));
    };
    // One to three letters: what starts with them is plenty (and far quicker than every word starting with them).
    var enough = false;
    var A = toks.length === 1 && nq.length <= 3 ? x.starts.get(nq) : null;
    if (A) { for (var a = 0; a < A.length; a++) consider(A[a]); enough = sc.size >= lim; }
    // Candidates: everything with a word starting like the most telling word typed (the one with fewest titles).
    var best = null, bestCost = Infinity;
    for (var t = 0; t < toks.length && !enough; t++) {
      if ((Q.opt[t] || Q.alt[t]) && toks.length > 1 && toks.some(function (o, i) { return !Q.opt[i] && !Q.alt[i]; })) continue;
      var ws = wordsFrom(x, toks[t]), cost = 0;
      for (var w = 0; w < ws.length && cost < bestCost; w++) cost += x.words.get(ws[w]).length;
      if (cost < bestCost || (cost === bestCost && best && toks[t].length > best.tk.length)) { bestCost = cost; best = { tk: toks[t], ws: ws }; }
    }
    if (best) for (var b = 0; b < best.ws.length; b++) { var l = x.words.get(best.ws[b]); for (var j = 0; j < l.length; j++) consider(l[j]); }
    // Not many: also where it's in the middle of a word ("sports" in "nbcsports", "zz" in "jazz").
    if (best && sc.size < lim) {
      for (var m = 0; m < x.list.length; m++) {
        var wd = x.list[m];
        if (wd.length > best.tk.length && wd.indexOf(best.tk, 1) > 0) { var l2 = x.words.get(wd); for (var j2 = 0; j2 < l2.length; j2++) consider(l2[j2]); }
      }
    }
    // Spelled together or apart ("spiderman" is Spider-Man, "super man" Superman): names without their spaces.
    var sq = nq.replace(/ /g, '');
    // (Three or four letters: only how a name starts — "xmen", "911", "tsn3".)
    var sqs = sq.length < 5;
    if (sc.size < 20 && sq.length >= 3 && x.done) {
      // (3.0.10: looked for in the names as they are, a space allowed between any two letters: a copy of all 106,000 names
      // without theirs was made at the first word that needed it, a tenth of a second there and then, and kept.)
      var rs = new RegExp((sqs ? '^' : '') + sq.split('').join(' ?'));
      for (var u = 0; u < names.length; u++) {
        var un = names[u], ui = un.search(rs);
        if (ui < 0 || sc.has(u)) continue;
        var itu = items[u];
        if (types && !types.has(itu.t)) continue;
        sc.set(u, (ui > 0 ? 52 : un.replace(/ /g, '').length === sq.length ? 100 : 80) + tw(itu) - Math.min(8, un.length / 12));
      }
    }
    // A channel number.
    if (/^\d{1,5}$/.test(nq)) (x.byNo.get(+nq) || []).forEach(function (id) { var it = items[id]; if (types && !types.has(it.t)) return; sc.set(id, Math.max(sc.get(id) || 0, 119 + tw(it) - Math.min(8, names[id].length / 12))); });
    // A category's name.
    if (opts.groups !== false && !enough && sc.size < lim * 3) {
      x.groups.forEach(function (ids, g) {
        if (sc.size >= lim * 3 || (g !== nq && g.lastIndexOf(nq, 0) !== 0)) return;
        for (var i = 0; i < ids.length && sc.size < lim * 3; i++) {
          var id = ids[i];
          if (sc.has(id)) continue;
          var it = items[id];
          if (types && !types.has(it.t)) continue;
          sc.set(id, 18 + tw(it) - Math.min(8, names[id].length / 12));
        }
      });
    }
    var out = [], entry = new Map();
    sc.forEach(function (s, id) { var en = { s: s, n: names[id], it: items[id] }; entry.set(id, en); out.push(en); });
    // Still being indexed (just after the catalogue came): look through some of what isn't yet, the slow way.
    if (!x.done) {
      urgent = true; schedule();
      var src = x.src, stop = Math.min(src.length, x.pos + 4000);
      for (var r = x.pos; r < stop; r++) {
        var it3 = src[r];
        if (!it3 || it3.t === 'episode' || (types && !types.has(it3.t))) continue;
        var n3 = V.norm(it3.n), o3 = plainer(it3.n, n3), s3 = Math.max(scoreName(n3, Q), o3 ? scoreName(o3, Q) - 1 : 0);
        if (s3) out.push({ s: s3 + tw(it3) - Math.min(8, n3.length / 12), n: n3, it: it3 });
      }
    }
    // Episodes: those of the best-matching series (typed "s2", "s01e04"… too).
    if (opts.episodes && (!types || types.has('episode'))) {
      var core = toks.filter(function (tk) { return !EPCODE.test(tk); });
      var shows = [];
      if (core.length) {
        if (core.length === toks.length && (!types || types.has('show'))) { for (var o = 0; o < out.length; o++) if (out[o].it.t === 'show') shows.push(out[o]); }
        else shows = run(core.join(' '), { types: ['show'], groups: false }, 40).map(function (it, i) { return { s: 1000 - i, it: it }; });
        if (shows.length > 30) { shows.sort(function (a, b) { return b.s - a.s; }); shows.length = 30; }
        // (The codes typed as the names have them: "s1e2" found nothing in "… s01e02".)
        var etoks = toks.map(function (tk) { return EPCODE.test(tk) ? epPad(tk) : tk; }), enq = etoks.join(' ');
        var Qe = enq === nq ? Q : { nq: enq, spq: ' ' + enq, toks: etoks, sp: etoks.map(function (t) { return ' ' + t; }), art: Q.art, alt: Q.alt, opt: Q.opt, ways: [], na: '' };
        shows.forEach(function (sh) {
          var eps = sh.it._eps || (S.epsByShow && S.epsByShow.get(sh.it.k)) || [];
          for (var e = 0; e < eps.length; e++) {
            var ep = eps[e], en = epName(ep), es = scoreName(en, Qe);
            if (es) out.push({ s: es - Math.min(8, en.length / 12), n: en, it: ep });
          }
        });
      }
    }
    // Few good hits: allow typos — one per four letters of a word, at most two — every word typed still in the name
    // ("the last huose", "how to train your dargon"), scored on the whole name like the rest.
    var bestS = 0;
    for (var bs = 0; bs < out.length; bs++) if (out[bs].s > bestS) bestS = out[bs].s;
    if (nq.length >= 4 && (out.length < 12 || bestS < 70)) {
      var fz = toks.map(function (tk, ti) { return { tk: tk, ti: ti }; }).filter(function (o) { return o.tk.length >= 4 && !Q.opt[o.ti] && (!Q.alt[o.ti] || toks.length === 1); })
        .sort(function (a, b) { return b.tk.length - a.tk.length; }).slice(0, 2);
      var tried = {};
      fz.forEach(function (o) {
        var tk = o.tk, max = tk.length >= 8 ? 2 : 1;
        var pool = max < 2 ? x.pre.get(tk[0]) || [] : x.list;
        var lt = letters(tk);
        for (var i = 0; i < pool.length; i++) {
          var wd2 = pool[i];
          if (Math.abs(wd2.length - tk.length) > max || !near2(lt, letters(wd2), max) || dist(tk, wd2, max) > max) continue;
          var list = x.words.get(wd2);
          for (var k = 0; k < list.length; k++) {
            var id2 = list[k];
            if (tried[id2]) continue;
            tried[id2] = 1;
            var it2 = items[id2];
            if (types && !types.has(it2.t)) continue;
            var fs = fuzzy(names[id2], Q), on = x.other.get(id2);
            if (on) fs = Math.max(fs, fuzzy(on, Q));
            if (!fs) continue;
            var ts = fs + tw(it2) - Math.min(8, names[id2].length / 12), cur = entry.get(id2);
            if (!cur) { cur = { s: ts, n: names[id2], it: it2 }; entry.set(id2, cur); out.push(cur); } else if (ts > cur.s) cur.s = ts;
          }
        }
      });
    }
    // Things you've watched rank a little higher; things you've hidden lower.
    var prog = (S.data && S.data.progress) || {};
    var hidden = S.data && S.data.hidden && S.data.hidden.length ? new Set(S.data.hidden) : null;
    // Popular ones first among those that match as well (TMDB's popularity), and the year typed.
    for (var h = 0; h < out.length; h++) {
      var e2 = out[h], it4 = e2.it;
      if (hidden && hidden.has(it4.k)) e2.s -= 30;
      if (prog[it4.k]) e2.s += 3;
      if (it4.pp) e2.s += Math.min(12, 2 * Math.log(1 + it4.pp));
      if (yr && it4.y) e2.s += it4.y === yr ? 25 : -4;
    }
    // Lots of matches: only the best few hundred need sorting properly.
    if (out.length > lim * 3 && typeof Float64Array !== 'undefined' && Float64Array.prototype.sort) {
      var fa = new Float64Array(out.length);
      for (var q2 = 0; q2 < out.length; q2++) fa[q2] = -out[q2].s;
      fa.sort();
      var cut = -fa[lim - 1];
      out = out.filter(function (y) { return y.s >= cut; });
    }
    // Ties go alphabetically (by the plain-letters name, which is much quicker to compare than localeCompare).
    out.sort(function (a, b) { return b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    var res = new Array(Math.min(lim, out.length));
    for (var z = 0; z < res.length; z++) res[z] = out[z].it;
    if (!x.done) res.partial = true;
    return res;
  }

  /**
   * When find() has nothing: the titles nearest to what's typed, the nearest first — with most of its words, spelled
   * more wrongly than find() forgives ("shits creek"), or a word that's the first letters of a few ("law and order
   * svu", "lotr"). (3.0.10: "top gun 2" or "deadpool 3" was an empty page, for films that are here under other names.)
   */
  function near(q, opts) {
    opts = opts || {};
    var nq = V.norm(q), x = idx, lim = opts.limit || 24;
    if (!x || !nq || nq.length < 3) return [];
    var types = opts.types ? new Set(opts.types) : null;
    var toks = nq.split(' ').filter(function (t, i, a) { return a.indexOf(t) === i && !STOP[t]; }).slice(0, 8);
    if (!toks.length) return [];
    var total = 0, got = new Map(); // id -> [letters matched, typos]
    var put = function (id, len, typos) { var g = got.get(id); if (g) { g[0] += len; g[1] += typos; } else got.set(id, [len, typos]); };
    toks.forEach(function (tk) {
      total += tk.length;
      var al = ALT.hasOwnProperty(tk) ? ALT[tk] : null, num = /\d/.test(tk);
      var max = num || al || tk.length < 4 ? 0 : tk.length < 5 ? 1 : 2, lt = letters(tk), at = new Map(); // id -> typos, for this word
      if (!al && (tk.length > 2 || num) || toks.length > 1) for (var i = 0; i < x.list.length; i++) {
        var w = x.list[i], d = w === tk || (al && al.indexOf(w) >= 0) ? 0 : tk.length > 3 && w.lastIndexOf(tk, 0) === 0 ? 0.5 : 9;
        if (d > 0 && max && w.length > 3 && w[0] === tk[0] && Math.abs(w.length - tk.length) <= max && near2(lt, letters(w), max)) d = Math.min(d, dist(tk, w, max));
        if (d > max && d > 0.5) continue;
        var l = x.words.get(w);
        for (var j = 0; j < l.length; j++) { var c = at.get(l[j]); if (c === undefined || d < c) at.set(l[j], d); }
      }
      at.forEach(function (d, id) { put(id, tk.length, d); });
    });
    // The first letters of words following each other.
    var ini = toks.filter(function (t) { return t.length >= 3 && t.length <= 6 && /^[a-z]+$/.test(t) && !ALT.hasOwnProperty(t); });
    var initials = function (n) { var o = ''; for (var i = 0; i < n.length; i++) if (i === 0 || n[i - 1] === ' ') o += n[i]; return o; };
    if (toks.length === 1 && ini.length) {
      for (var e = 0; e < x.names.length; e++) {
        var io = initials(x.names[e]);
        if (ART.test(x.names[e]) && io[0] !== ini[0][0]) io = io.slice(1);
        // (Or the start of a long title: "lotr", The Lord of the Rings: The Two Towers.)
        if (io === ini[0]) got.set(e, [total, 0]); else if (ini[0].length > 3 && io.lastIndexOf(ini[0], 0) === 0) got.set(e, [total, 0.5]);
      }
    } else if (ini.length) got.forEach(function (g, id) {
      if (g[0] >= total) return;
      var io = initials(x.names[id]);
      ini.forEach(function (t) { if (io.indexOf(t) >= 0) g[0] += t.length; });
    });
    var out = [], prog = (S.data && S.data.progress) || {}, hidden = S.data && S.data.hidden && S.data.hidden.length ? new Set(S.data.hidden) : null;
    got.forEach(function (g, id) {
      var it = x.items[id];
      if (g[0] * 2 < total || (types && !types.has(it.t)) || (hidden && hidden.has(it.k))) return;
      out.push({ s: 60 * Math.min(1, g[0] / total) - 6 * g[1] + (TYPE_W[it.t] || 0) + (it.pp ? Math.min(12, 2 * Math.log(1 + it.pp)) : 0) + (prog[it.k] ? 3 : 0) - Math.min(12, x.names[id].length / 4), n: x.names[id], it: it });
    });
    out.sort(function (a, b) { return b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    return out.slice(0, lim).map(function (o) { return o.it; });
  }

  /** Up to n things to suggest while typing: titles and channels, one of each name (a channel in HD and SD once). */
  function suggest(q, n) {
    n = n || 8;
    var list = find(q, { limit: n * 5, types: ['movie', 'show', 'live', 'radio'], groups: false });
    var seen = {}, out = [];
    for (var i = 0; i < list.length && out.length < n; i++) {
      var it = list[i];
      if (V.inList && S.data && V.inList('hidden', it.k)) continue;
      var key = (it.t === 'live' || it.t === 'radio' ? 'ch' : it.t) + '|' + V.norm(it.n).replace(/\b(hd|fhd|uhd|sd|4k|hevc|h265|raw|backup)\b/g, '').replace(/\s+/g, ' ').trim() + '|' + (it.y || '');
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(it);
    }
    if (list.partial) out.partial = true;
    return out;
  }

  /** Finishes the index now (tests, and a page that can't wait). */
  function buildNow() { sync(); while (!idx.done) step(1000); }

  V.on('episodes-warm', function () { ver++; cache = {}; });
  return { find: find, near: near, suggest: suggest, reset: reset, changed: function () { ver++; cache = {}; }, ready: function () { return !!idx && idx.done; }, buildNow: buildNow, dist: dist };
})();
