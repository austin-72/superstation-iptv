/* Commercials on a live channel: when a break begins and when it's over, from the picture alone or with what's known of its sound.
   Used in two places: in the browser (web/js/adbreak.js, looking at the picture being played) and on the server
   (lib/adwatch.js, looking at a conversion's pieces before they're shown). So: no page, no player, no Node in here.

   What it goes by, in this order:
   1. The channel's own logo. Nearly every channel has it in a corner during a programme and takes it away for the ads. It's
      learned by itself: edges that stay where they are in a corner while the rest of the picture changes. What was learned is kept
      for the channel (lib/adwatch.js), so the next one to watch it has it from the start.
   2. A black or silent moment as it goes, as between a programme and the ads, makes it sure sooner.
   3. Ads have many cuts. The logo gone with hardly any isn't a break: a film's credits, a picture a channel leaves alone.
   A break ends when the logo is back. Or another: a station has one for its news, one for its films, one beside a sponsor's. A
   corner where the same thing stays for longer than an ad lasts, while the rest changes, is a programme's; that logo is then
   known too. Or when no ad has ended for a long time: each does with a silent or black moment, every half minute or so.
   And it's given up when it goes on for longer than breaks do: better an ad with sound than a programme without. And on a channel whose logo hasn't yet gone and come back as for a break, one is only said to have
   begun when a black or silent moment agrees; otherwise it's watched without a word, and the next one counts. */
'use strict';
(function (root) {
  var W = 320, H = 180;
  var CW = 104, CH = 56, M = 3; // (a corner: a third of the picture, from just inside its edge)
  var CORNERS = [[M, M], [W - M - CW, M], [M, H - M - CH], [W - M - CW, H - M - CH]];
  var N = CW * CH;
  var MOST = 8; // logos of one channel
  var FEW = 90; // places: a small one

  function zeros(n) { return new Float32Array(n); }

  /** The places that are on in a corner, as a logo: { c, i: [places], x: [], y: [] }; null when it isn't one. */
  function logoOf(c, on, X, Y) {
    var n = 0, i, r, k, l;
    for (i = 0; i < N; i++) n += on[i];
    // (The edge of a film's black bars, or of a picture with bars at its sides, stays too: whole lines of the corner.)
    for (r = 0; r < CH; r++) { k = 0; for (i = 0; i < CW; i++) k += on[r * CW + i]; if (k > CW * 0.7) for (i = 0; i < CW; i++) if (on[r * CW + i]) { on[r * CW + i] = 0; n--; } }
    for (i = 0; i < CW; i++) { l = 0; for (r = 0; r < CH; r++) l += on[r * CW + i]; if (l > CH * 0.7) for (r = 0; r < CH; r++) if (on[r * CW + i]) { on[r * CW + i] = 0; n--; } }
    if (n < 30 || n > N * 0.45) return null;
    var L = { c: c, i: [], x: [], y: [] };
    for (i = 0; i < N; i++) if (on[i]) { L.i.push(i); L.x.push(Math.round(X[i])); L.y.push(Math.round(Y[i])); }
    return L;
  }

  /** One set of edges that stay: learned from pictures that differ from each other. */
  function Learner() { this.n = 0; this.x = [0, 1, 2, 3].map(function () { return zeros(N); }); this.y = [0, 1, 2, 3].map(function () { return zeros(N); }); this.a = [0, 1, 2, 3].map(function () { return zeros(N); }); }
  Learner.prototype.add = function (g, keep) {
    var w = Math.max(1 / (this.n + 1), 1 / keep);
    for (var c = 0; c < 4; c++) {
      var X = this.x[c], Y = this.y[c], A = this.a[c], gx = g[c].x, gy = g[c].y;
      for (var i = 0; i < N; i++) { var p = gx[i], q = gy[i]; X[i] += (p - X[i]) * w; Y[i] += (q - Y[i]) * w; A[i] += ((p < 0 ? -p : p) + (q < 0 ? -q : q) - A[i]) * w; }
    }
    this.n++;
  };
  /** The edges that stayed, as a logo: { c, i: [places], x, y } per corner; null where there's none. */
  Learner.prototype.logos = function () {
    var out = [];
    for (var c = 0; c < 4; c++) {
      var X = this.x[c], Y = this.y[c], A = this.a[c], on = new Uint8Array(N), i;
      for (i = 0; i < N; i++) {
        var m = (X[i] < 0 ? -X[i] : X[i]) + (Y[i] < 0 ? -Y[i] : Y[i]);
        if (m > 7 && m > A[i] * 0.55) on[i] = 1;
      }
      var L = logoOf(c, on, X, Y);
      if (L) out.push(L);
    }
    return out;
  };

  /** What stays in the corners from one second to the next, and for how long: the second look at the same edges. */
  function Stay() { this.rx = [0, 1, 2, 3].map(function () { return zeros(N); }); this.ry = [0, 1, 2, 3].map(function () { return zeros(N); }); this.n = [0, 1, 2, 3].map(function () { return new Uint8Array(N); }); }
  Stay.prototype.add = function (g) {
    for (var c = 0; c < 4; c++) {
      var X = this.rx[c], Y = this.ry[c], C = this.n[c], gx = g[c].x, gy = g[c].y;
      for (var i = 0; i < N; i++) {
        var p = gx[i], q = gy[i], u = X[i], v = Y[i], m = (u < 0 ? -u : u) + (v < 0 ? -v : v), d = (p > u ? p - u : u - p) + (q > v ? q - v : v - q);
        if (m > 12 && d < m * 0.6 + 4) { X[i] = u + (p - u) * 0.2; Y[i] = v + (q - v) * 0.2; if (C[i] < 200) C[i]++; }
        else if (C[i] > 2) C[i] -= 2; // (something bright went by behind it)
        else { X[i] = p; Y[i] = q; C[i] = 0; }
      }
    }
  };
  /** The edges there for at least `secs`, as logos. */
  Stay.prototype.logos = function (secs) {
    var out = [];
    for (var c = 0; c < 4; c++) { var on = new Uint8Array(N), C = this.n[c]; for (var i = 0; i < N; i++) if (C[i] >= secs) on[i] = 1; var L = logoOf(c, on, this.rx[c], this.ry[c]); if (L) out.push(L); }
    return out;
  };

  /** How much of a logo is in the picture just now: about 1 there, about 0 not. */
  function there(L, g) {
    var gx = g[L.c].x, gy = g[L.c].y, d = 0, a = 0, b = 0;
    for (var k = 0; k < L.i.length; k++) { var i = L.i[k], p = gx[i], q = gy[i], u = L.x[k], v = L.y[k]; d += p * u + q * v; a += p * p + q * q; b += u * u + v * v; }
    // (A small one is found in other pictures sooner: more of it is asked. 0.42 is where "there" begins, for all of them.)
    var r = a && b ? d / Math.sqrt(a * b) : 0, ask = L.i.length > 200 ? 0.42 : L.i.length > 90 ? 0.5 : 0.62;
    return r * 0.42 / ask;
  }
  /** Two logos that are the same one. */
  function same(A, B) {
    if (A.c !== B.c) return false;
    var m = {}, k, d = 0, a = 0, b = 0;
    for (k = 0; k < A.i.length; k++) { m[A.i[k]] = k; a += A.x[k] * A.x[k] + A.y[k] * A.y[k]; }
    for (k = 0; k < B.i.length; k++) { b += B.x[k] * B.x[k] + B.y[k] * B.y[k]; var j = m[B.i[k]]; if (j !== undefined) d += A.x[j] * B.x[k] + A.y[j] * B.y[k]; }
    return d > 0.5 * Math.sqrt(a * b);
  }

  /**
   * o: { logos: what's known of the channel, lens: how long its last breaks were (s), sure: its logo is known to go for breaks, on: function (event) }
   * Events: { type: 'start', at, len } · { type: 'end', at, len } (len: how long it was) · { type: 'off', at } (not a break after
   * all) · { type: 'logo' } (learned something new). Times are those given to look().
   */
  function AdFinder(o) {
    o = o || {};
    this.on = o.on || function () {};
    this.logos = (o.logos || []).slice(0, MOST);
    this.logos.forEach(function (L) { L.share = 0.9; L.good = true; L.at = 0; });
    this.lens = (o.lens || []).slice(-12);
    this.sure = !!o.sure; this.misses = 0;
    this.seen = this.logos.length ? 600 : 0; // seconds the logo was there: how sure it is that it's the channel's
    this.long = new Learner(); this.stay = new Stay(); this.stayAt = -1e9; this.sound = false;
    this.g = [0, 1, 2, 3].map(function () { return { x: new Int16Array(N), y: new Int16Array(N) }; });
    this.last = null; this.t = null; this.lastLearn = -1e9; this.learned = new Uint8Array(40 * 23);
    this.cuts = []; this.marks = []; this.hist = [];
    this.there = true; this.lastSeen = null; this.brk = null; this.guess = null; this.over = 0; this.hold = false; this.score = 0;
  }
  var AP = AdFinder.prototype;

  /** What's expected of a break here: what the last ones were, the middle one of them. */
  AP.length = function () {
    var l = this.lens.slice().sort(function (a, b) { return a - b; });
    return l.length >= 2 ? Math.round(l[l.length >> 1]) : l.length ? Math.round((l[0] + 150) / 2) : 150;
  };
  /** A black or silent moment, seen from outside (the server's ffmpeg) or in look(). */
  AP.mark = function (t, kind) { if (kind === 'silent') this.sound = true; this.marks.push({ t: t, k: kind }); if (this.marks.length > 60) this.marks.shift(); };

  /** One picture: its brightness, W × H bytes, and its time in seconds. */
  AP.look = function (Y, t) {
    if (this.t !== null && (t < this.t - 0.5 || t > this.t + 20)) this._jump(t);
    var dt = this.t === null ? 0 : Math.max(0, t - this.t);
    this.t = t;
    // A small picture of the picture, for cuts: 40 × 22 points.
    var small = new Uint8Array(40 * 23), n = 0, sum = 0, max = 0, diff = 0, x, y;
    for (y = 4; y < H; y += 8) for (x = 4; x < W; x += 8) { var v = Y[y * W + x]; small[n++] = v; sum += v; if (v > max) max = v; }
    if (this.last) for (x = 0; x < n; x++) diff += Math.abs(small[x] - this.last[x]);
    var mean = sum / n; diff /= n;
    if (this.last && diff > 22) { this.cuts.push(t); if (this.cuts.length > 200) this.cuts.shift(); }
    this.last = small;
    if (mean < 20 && max < 60) { this.mark(t, 'black'); this.black = t; }
    // The edges in the four corners.
    for (var c = 0; c < 4; c++) {
      var ox = CORNERS[c][0], oy = CORNERS[c][1], gx = this.g[c].x, gy = this.g[c].y, i = 0;
      for (y = 0; y < CH; y++) { var p = (oy + y) * W + ox; for (x = 0; x < CW; x++, p++, i++) { gx[i] = Y[p + 1] - Y[p - 1]; gy[i] = Y[p + W] - Y[p - W]; } }
    }
    // (What's been there for most of a programme once is the channel's, whichever it has just now. Until then it has to be
    // there as much as any other: a sign on a stage, a studio's wall were learned too.)
    // (A few points — the corner of a film's black bars, a lamp — don't count beside a real one: they're found in an ad too.)
    var best = 0, top = 0, big = 0, s;
    for (c = 0; c < this.logos.length; c++) { top = Math.max(top, this.logos[c].share); if (this.logos[c].i.length >= FEW) big = Math.max(big, this.logos[c].share); }
    for (c = 0; c < this.logos.length; c++) {
      var L = this.logos[c], little = L.i.length < FEW && big > 0.5; s = there(L, this.g);
      if (!this.brk) { L.share += ((s > 0.42 ? 1 : 0) - L.share) * Math.min(1, dt / 45); if (L.share > 0.8 && (L.held = (L.held || 0) + dt) > 90 && !little) L.good = true; }
      if (s > 0.42) L.at = t;
      if (s > best && !little && (L.good || L.share > top * 0.75)) best = s;
    }
    this.score = best;
    if (t - this.stayAt >= 1) { this.stayAt = t; this.stay.add(this.g); }
    this._learn(small, n, t, mean);
    this._judge(best, t, dt, mean);
  };

  AP._learn = function (small, n, t, mean) {
    // (Every two seconds at the most, and only from a picture unlike the last one learned from: what stands still teaches nothing.)
    if (this.brk || t - this.lastLearn < 2 || mean < 20) return;
    var d = 0;
    for (var i = 0; i < n; i++) d += Math.abs(small[i] - this.learned[i]);
    if (d / n < 14) return;
    this.lastLearn = t; this.learned = small;
    this.long.add(this.g, 45);
    if (this.long.n < 30 || this.long.n % 10) return;
    var self = this, fresh = false;
    this.long.logos().forEach(function (L) { if (self._add(L, 0.5, t)) fresh = true; });
    if (fresh) this.on({ type: 'logo', at: t });
  };

  /** A logo found: one that's known already, as it is now, or a new one (the one not seen for the longest makes room). */
  AP._add = function (L, share, t) {
    for (var k = 0; k < this.logos.length; k++) if (same(this.logos[k], L)) { var o = this.logos[k]; L.share = o.share; L.good = o.good; L.held = o.held; L.at = o.at; this.logos[k] = L; return false; }
    if (this.logos.length >= MOST) { this.logos.sort(function (a, b) { return (b.good ? 1e9 : 0) + b.at - (a.good ? 1e9 : 0) - a.at; }); this.logos.pop(); }
    L.share = this.logos.length ? share : 0.8; L.at = t;
    this.logos.push(L);
    return true;
  };

  AP._judge = function (s, t, dt, mean) {
    // (The last second and a half together: one picture that's white just there isn't the logo gone.)
    this.hist.push({ t: t, s: s });
    while (this.hist.length && this.hist[0].t < t - 1.5) this.hist.shift();
    var yes = 0, i;
    for (i = 0; i < this.hist.length; i++) if (this.hist[i].s > 0.42) yes++;
    var part = yes / this.hist.length, full = this.hist.length >= 3 && t - this.hist[0].t > 0.9;
    if (part > 0.6 && full) {
      this.seen += dt; this.hold = false;
      if (this.brk) this._end(this.hist[0].t); else if (this.guess) this._guessed();
      this.lastSeen = t;
      return;
    }
    if (this.brk) return this._during(t);
    // (Two looks out of the last few, not one: an ad has something like it now and then.)
    if (s > 0.42 && yes >= 2) this.lastSeen = t;
    if (this.guess && this._goesOn(t)) return;
    if (this.hold) return;
    if (this.lastSeen === null) { i = this._among(); if (i !== null) { this._start(i, t, !this.sure); this.brk.part = true; } return; }
    if (this.seen < 60) return;
    var gone = t - this.lastSeen, from = this.lastSeen, cuts = 0, near = false;
    // (Right after one: a trailer of the channel's own has its logo, goes black, and then the programme begins.)
    if (gone < (this.over && t - this.over < 30 ? 8 : 3.5)) return;
    for (i = 0; i < this.cuts.length; i++) if (this.cuts[i] > from - 0.6) cuts++;
    for (i = 0; i < this.marks.length; i++) if (this.marks[i].t > from - 2 && this.marks[i].t < from + 3) near = true;
    var ok = near && cuts >= 1 && (this.sure || (gone > 6 && cuts >= 3));
    // (A title card without the logo first, then the black or silent moment: it's from there on.)
    if (!ok && this.sure && cuts >= 2) for (i = 0; i < this.marks.length; i++) { var m = this.marks[i].t; if (m >= from + 3 && m < from + 12 && t - m > 2) { ok = true; from = m; break; } }
    // (Without such a moment: only where it's known to go for breaks, later, and with the cuts ads have. Where the sound is
    // listened to — the server — later still: there nearly every break has one.)
    if (!ok && this.sure && cuts > gone / 6) ok = this.sound ? gone > 14 && cuts >= 5 : gone > 8 && cuts >= 3;
    if (ok) this._start(from, t); else if (!this.sure && gone > 12 && cuts >= 2) this._start(from, t, true);
  };
  /**
   * It was said to be over because no ad had ended for a while (_during). When the next such moment comes as long after the last
   * one as an ad takes, that was an ad: it goes on, and is longer than they were.
   */
  AP._goesOn = function (t) {
    var g = this.guess, n = { at: 0 };
    if (t - g.end > 75) { if (t - g.at > 600) this.guess = null; return false; }
    for (var i = 0; i < this.marks.length; i++) { var m = this.marks[i]; if (m.t > g.end + 12) { if (!n.at) n.at = m.t; if (m.t < n.at + 1.5) n[m.k] = true; } }
    if (!n.at || !(n.black && n.silent) || Math.abs(n.at - g.end - Math.round((n.at - g.end) / 15) * 15) > 1.3) return false;
    this.guess = null; this.hold = false;
    this._start(g.at, t, g.quiet); this.brk.part = g.half; this.brk.len = Math.max(this.brk.len, Math.round(t - g.at) + 45);
    return true;
  };
  /** The logo is back after such a guess: how long the break was after all — to the last ad's end there was. */
  AP._guessed = function () {
    var g = this.guess, end = g.end, t = this.hist[0].t, n = 0;
    for (var i = 0; i < this.marks.length; i++) if (this.marks[i].t > end && this.marks[i].t <= t + 1) end = this.marks[i].t;
    this.guess = null; n = Math.round((end - g.at) * 10) / 10;
    if (!g.half && n >= 25 && n < 480) this._lasted(n);
  };
  AP._lasted = function (len) { this.lens.push(len); if (this.lens.length > 12) this.lens.shift(); };
  /**
   * Turned on in the middle of a break, or a programme whose logo isn't known: is this ads? They end at a black or silent moment
   * and last 15, 30 or 60 seconds. Two of those one after the other, or one between two moments both black and silent. → since when.
   */
  AP._among = function () {
    var g = [], i, cuts = this.cuts, l = this.marks.slice().sort(function (a, b) { return a.t - b.t; });
    for (i = 0; i < l.length; i++) { var e = g[g.length - 1]; if (!e || l[i].t - e.to > 1.5) g.push(e = { at: l[i].t }); e.to = l[i].t; e[l[i].k] = true; }
    var ad = function (n) {
      if (n < 1) return false;
      var d = g[n].at - g[n - 1].at, r = Math.round(d / 15) * 15, c = 0;
      if (r < 15 || r > 60 || Math.abs(d - r) > 1.3) return false;
      for (var j = 0; j < cuts.length; j++) if (cuts[j] > g[n - 1].at && cuts[j] < g[n].at) c++;
      return c > d / 6;
    };
    var n = g.length - 1;
    if (!ad(n) || !(ad(n - 1) || (g[n].black && g[n].silent && g[n - 1].black && g[n - 1].silent))) return null;
    while (ad(n)) n--;
    return g[n].at;
  };
  AP._start = function (from, t, quiet) {
    this.guess = null;
    this.brk = { at: from, len: this.length(), quiet: !!quiet, seen: t };
    this.stay = new Stay(); // (from here on: what was there before isn't what stays now)
    if (!quiet) this.on({ type: 'start', at: from, seen: t, len: this.brk.len });
  };
  /** A break that was going on as the channel started over (at: when it began, in this one's time). */
  AP.resume = function (at, len) { this.brk = { at: at, len: len || this.length(), seen: this.t, went: this.t, part: true }; this.stay = new Stay(); this.on({ type: 'start', at: at, seen: this.t, len: this.brk.len }); };
  /** What's given to look() from here on has another clock: what was learned stays. */
  AP.reset = function () { this.t = null; this._jump(0); };
  /** The same, but it goes on where it was (the player started the channel again): every time known moves with it. */
  AP.shift = function (by) {
    var mv = function (l) { l.forEach(function (x) { x.t += by; }); };
    mv(this.hist); mv(this.marks); this.cuts = this.cuts.map(function (x) { return x + by; });
    if (this.guess) { this.guess.at += by; this.guess.end += by; }
    if (this.over) this.over += by;
    this.t += by; this.lastLearn += by; if (this.lastSeen !== null) this.lastSeen += by; if (this.brk) { this.brk.at += by; this.brk.seen += by; if (this.brk.went) this.brk.went += by; } this.stayAt += by;
  };
  AP._during = function (t) {
    var on = t - this.brk.at, i, cuts = 0, marks = 0, last = this.brk.at;
    // Another logo of this channel's? Something that stays in a corner for longer than an ad; the nearer the break is to its usual end, the less is asked.
    var need = on < 45 ? 38 : this.lens.length > 2 && on > this.brk.len * 0.9 ? 18 : 33, turned = 0;
    if (t - this.brk.seen > need + 1 && this.stayAt === t) {
      for (i = 0; i < this.cuts.length; i++) if (this.cuts[i] > t - need) turned++;
      // (Not one that was there just before the break too: it never went, so it says nothing — a watermark of the provider's own.)
      var me = this, l = turned >= 2 ? this.stay.logos(need).filter(function (L) { return !me.logos.some(function (K) { return K.share > 0.5 && same(K, L); }); }) : [];
      if (l.length) { for (i = 0; i < l.length; i++) this._add(l[i], 0.9, t); this.lastSeen = t; return this._end(t - need); }
    }
    // No ad has ended for more than a minute (a local station's own can take that long): the last one did when the programme
    // began. Half a minute is enough once it's longer than these breaks are: a new programme can begin with a minute without
    // any logo, and nobody wants to miss that.
    for (i = 0; i < this.marks.length; i++) if (this.marks[i].t > last) last = this.marks[i].t;
    // (Counted from when it was looked at: one that goes on after the channel started over hasn't been, before.)
    if (this.sound && t - Math.max(last, this.brk.went || 0) > (on > this.brk.len + 8 ? 33 : 75)) { if (last - this.brk.at > 12) { var b = this.brk, half = b.part; b.part = true; this._end(last); this.hold = true; this.guess = { at: b.at, end: last, half: half, quiet: b.quiet }; } else this._off(t); return; }
    // Not a break after all: half a minute with next to no cuts and nothing black or silent in it.
    if (on > 30 && t - (this.brk.went || 0) > 30) {
      for (i = 0; i < this.cuts.length; i++) if (this.cuts[i] > t - 30) cuts++;
      for (i = 0; i < this.marks.length; i++) if (this.marks[i].t > t - 45) marks++;
      if (cuts < 3 && !marks) return this._off(t);
    }
    var most = Math.min(480, Math.max(330, this.length() + 120));
    if (on > most) this._off(t);
  };
  AP._off = function (t) {
    var b = this.brk;
    this.hold = true; this.brk = null;
    if (++this.misses >= 2) this.sure = false; // (twice running: this channel's logo goes for other reasons too)
    this.on({ type: 'off', at: t, seen: this.t, from: b.at, quiet: b.quiet });
  };
  AP._end = function (t) {
    var b = this.brk, len = Math.round((t - b.at) * 10) / 10;
    this.brk = null; this.over = this.t;
    // (One it was turned on in the middle of, or whose end is a guess, says nothing about how long they are.)
    if (len >= 25) { if (!b.part) this._lasted(len); this.sure = true; this.misses = 0; }
    this.on({ type: 'end', at: t, seen: this.t, from: b.at, len: len, quiet: b.quiet });
  };
  /** The time jumped (another copy, a pause, the stream starting over): what was being judged is gone, what was learned isn't. */
  AP._jump = function (t) {
    this.hist = []; this.cuts = []; this.marks = []; this.last = null; this.lastLearn = -1e9; this.lastSeen = null; this.guess = null; this.over = 0;
    if (this.brk) { var b = this.brk; this.brk = null; this.on({ type: 'off', at: t, from: b.at, quiet: b.quiet }); }
  };

  AdFinder.W = W; AdFinder.H = H; AdFinder.N = N; AdFinder.same = same;
  if (typeof module === 'object' && module.exports) module.exports = AdFinder; else root.V.AdFinder = AdFinder;
})(typeof window === 'undefined' ? this : window);
