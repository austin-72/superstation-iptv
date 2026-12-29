'use strict';
/**
 * What films and series are made of, side by side: how alike two of them are, how well known and how good each is.
 * For recommendations (lib/recs.js) and "More like this" (lib/alike.js). 3.2.0.
 *
 * Each title is a short row of numbers — its genres, themes and studios (lib/smartcats.js), what TMDB says it's about,
 * who made it, the words of its story and name — each worth more the fewer titles have it: "Drama" says next to nothing,
 * "heist" a lot. How alike two titles are is what they have in common, kind by kind (KINDS: how much each counts).
 *
 * The rows are in three long arrays, not an object for each title: 75,000 titles are about 20 MB instead of 100, and
 * comparing all of them with one takes a few thousandths of a second. Made in slices, again when the catalogue changes,
 * and let go of when nobody has needed them for ten minutes.
 *
 *   new Taste({ catalog }).ready()  → the Table (made now if need be):
 *     row(key)             → a title's row number, or -1
 *     like(rows, weights)  → what's in those titles, to compare the others with
 *     alike(like, row)     → 0–1; fits(row, row): what keeps two titles apart all the same
 *     by row: film (copies of one film have one number), group (films of one series), type, year, fame (0–50), good
 *     (0–10), worth (how much it's worth offering at all: known and liked, 0–1), flags (FLAG)
 */
const { Catalog, certLevel } = require('./catalog');
const turns = require('./turns');

const SIZE = 1 << 21, MASK = SIZE - 1; // (features are numbered by their hash: a few share one, which is harmless)
const FNV = 0x811c9dc5;
// How much each kind counts between two titles that have it.
const KINDS = { genre: 0.95, theme: 0.5, about: 0.8, maker: 0.55, cast: 1.5, plot: 0.9, name: 0.27, net: 0.17, topic: 0.42 };
const KIND = Object.keys(KINDS), KW = KIND.map((k) => KINDS[k]);
const [GENRE, THEME, ABOUT, MAKER, CAST, PLOT, NAME, NET, TOPIC] = KIND.map((_, i) => i);
const P = { base: 0.17, fw: 0.63, gw: 0.21, f0: 14, f1: 28, g0: 4.8, g1: 5, anim: 0.6, kids: 0.95, horror: 0.85, era: 0.35, fam: 0.15, age: 0.1 };
const OF_SERIES = { 'g:romance': 'romance', 'g:horror': 'horror', 'g:thriller': 'thriller', 'g:history': 'history' };
const OWN_GENRE = new Set(['g:anime', 'g:sports', 'g:faith', 'g:classic', 'g:lifestyle', 'g:reality']);
// (TMDB's keywords that say how it was made, not what it's about.)
const NOTHING = /stinger|^woman director|^based on|sequel|^remake|^reboot|^spin.?off|^independent film|^short film|^miniseries|^3d$|^imax/i;
// Themes that say less than their number suggests — books and true stories are about anything — or more.
const LITTLE = { 't:truestory': 0.35, 't:book': 0.3, 't:musical': 1.4, 't:animals': 0.6, 'g:classic': 0.6, 't:revenge': 0.6, 't:survival': 0.7, 't:highschool': 0.8 };
const PLOT_WORDS = 14; // (the most telling words of a story)
const FLAG = { anim: 1, doc: 2, kids: 4, foreign: 8, xmas: 16, halloween: 32, other: 64, cam: 128, talk: 256, adult: 512, picture: 1024, anime: 2048, horror: 4096, family: 8192, short: 16384, little: 32768, unrated: 65536 };

/** A number for a word (kind: so a genre and a word of the same letters are two things). */
function hash(s, kind) {
  let h = (FNV ^ (kind + 1)) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) & MASK;
}
// Words that say nothing about a story. (Common ones count little by themselves; these are in the way.)
const STOP = new Set(('the and for with from that this his her him she they them their who whom whose when where what while which will would can could into onto upon over under after before about against between through during ' +
  'has have had was were are been being its not but you your our out off one two three first second new old get gets got take takes make makes find finds must may might also only just more most many much some any all each every other another ' +
  'than then there here how why own very even still soon begin begins become becomes life lives world time times year years day days story film movie series season episode episodes based true follow follows following set way ways back down up ' +
  'things thing people man woman men women boy girl young live living lived named called including together himself herself themselves around across along until without within don doesn isn').split(' ').map((w) => hash(w, PLOT)));

// What a story is about, from its words: "surgeon", "ward" and "hospital" are one thing (the words alone have nothing in
// common). Words are as words() leaves them, without "s", "ed" or "ing".
const TOPICS = `hospital: hospital doctor surgeon surgery surgical medical physician nurse patient paramedic medicine clinic
court: lawyer attorney courtroom trial law legal judge jury prosecutor lawsuit verdict defense
police: police detective cop precinct homicide investigator sheriff inspector sergeant forensic lapd nypd patrol unsolv
bureau: fbi cia agent agency undercover intelligence spy espionage assassin operative interpol mi6 secret mole kgb
crimefamily: mafia mob mobster gangster gang kingpin crime underworld cartel dealer trafficker drug yakuza godfather racketeer bootlegger
heist: heist robbery rob robber thief thieve steal stolen casino vault diamond loot con conman swindle burglar bank
killer: killer murder serial psychopath victim slaughter stalker kidnap kidnapp abduct
whodunit: mystery murder suspect sleuth detective whodunit clue inheritance mansion poirot holme
prison: prison prisoner inmate jail convict warden incarcerat death row parole imprison
school: school student teen teenage teenager classmate prom teacher cheerleader popular graduation principal freshman senior high clique
college: college university campus fraternity sorority professor dorm student
romance: love romance romantic wed wedd marry marriage bride groom fiance fiancee boyfriend girlfriend affair kiss heartbreak engag lover date dat single
family: father mother dad mom daughter son sister brother parent sibl grandmother grandfather uncle aunt nanny adopt
kidsplay: puppy pup preschool preschooler friendship learn adventure rescue playful animate fairy princess magical toy
animals: dog cat horse animal puppy zoo wolf bear lion pet elephant penguin
nature: wildlife nature species ocean planet habitat natural attenborough predator ecosystem forest jungle animal earth mammal
space: space spaceship astronaut galaxy planet mar moon alien starship interstellar nasa spacecraft orbit cosmic universe crew mission expedition wormhole gravity
aliens: alien extraterrestrial invasion invader ufo creature
machines: robot artificial android cyborg machine computer virtual hacker simulation technology ai cyber program
time: past future timeline paradox travel loop
doom: apocalypse apocalyptic apocalyps survivor zombie outbreak virus pandemic infect undead plague wasteland
ghosts: ghost haunt spirit demon demonic possess paranormal supernatural exorcism evil curse occult satanic priest entity poltergeist ritual
vampires: vampire werewolf blood immortal bloodthirsty dracula witch
magic: wizard magic magical witch witchcraft spell sorcerer sorcery prophecy enchant dragon elf dwarf quest ring kingdom hobbit mythical throne
throne: king queen throne kingdom realm crown emperor empire royal prince dynasty warrior viking conquest knight medieval
period: aristocratic aristocrat aristocracy estate servant manor victorian edwardian regency century 1910 1912 1920 lord lady countess duke duchess gentry georgian household heiress butler upstair genteel
war: war soldier army platoon battle troop nazi german wwii regiment military lieutenant marine vietnam battlefield allied captain combat
air: pilot fighter aircraft flight airplane plane naval navy aviation jet fly flying squadron
sea: ship boat sea ocean submarine sail captain sailor island pirate treasure crew shark
west: outlaw gunslinger gunfighter cowboy sheriff ranch bounty frontier texas saddle rancher marshal posse
superhero: superhero superpower hero villain mutant powers vigilante gotham avenger marvel superhuman masked
martial: kung fu martial samurai ninja karate fighter tournament sword master shinobi
boxing: box boxer boxing ring heavyweight champion fighter bout trainer contender wrestler ufc
sport: team coach football basketball baseball soccer hockey league championship player season athlete quarterback tournament olympic
race: race racer racing driver car street speedway formula
music: band music musician singer rock song album concert pianist jazz composer rapper sing
dance: dance dancer dancing ballet choreographer ballroom
stage: actor actress hollywood theater theatre film showbiz director audition fame celebrity
kitchen: chef restaurant cook cooking kitchen bake baker culinary food
work: office boss company coworker workplace employee corporate manager colleague job branch
money: wall street stock broker financial investor billionaire millionaire fortune entrepreneur business banker
politics: president politician senator election white house political politics government minister congress campaign
press: journalist reporter newspaper news editor magazine anchor
road: road trip travel journey cross country drive vacation holiday
party: party drunk hangover vegas bachelor weed stoner booze weekend virgin slacker
illness: cancer terminal illness ill disease dying diagnos disabled paraly coma
island: strand stranded crash wilderness survive survival mountain desert remote jungle cannibal
contest: contestant compete competition challenge reality prize win eliminat castaway tribe judge
christmas: christma santa holiday reindeer elf snow
treasure: treasure archaeologist ancient artifact tomb relic lost temple legendary explorer expedition
dinosaurs: dinosaur prehistoric jurassic raptor creature park clon
friends: friend roommate friendship bestfriend apartment pal bar buddy neighbor
faith: god faith church priest pastor jesus bible christian pope
crimeinside: chemistry meth cook dealer drug addict addiction`.split('\n').map((l) => l.split(': '));
const topicOf = new Map(); // word → [topics]
TOPICS.forEach(([, ws], i) => { for (const w of ws.split(' ')) { const h = hash(w, PLOT), l = topicOf.get(h); if (l) l.push(i); else topicOf.set(h, [i]); } });
const MARK = new Uint8Array(SIZE); // (which words are either of those: asked of every word of every story)
for (const h of STOP) MARK[h] |= 1;
for (const h of topicOf.keys()) MARK[h] |= 2;
const TOPIC_H = TOPICS.map(([n]) => hash(n, TOPIC));

/** The words of a text, as numbers, to add(): plain letters, without "s", "ed" or "ing" at the end. Makes no strings. */
function words(s, kind, add) {
  let h = FNV ^ (kind + 1), n = 0, h1 = 0, h2 = 0, h3 = 0, c1 = 0, c2 = 0, c3 = 0;
  for (let i = 0; i <= s.length; i++) {
    let c = i < s.length ? s.charCodeAt(i) : 32;
    if (c >= 65 && c <= 90) c |= 32;
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c > 191) { h3 = h2; h2 = h1; h1 = h; c3 = c2; c2 = c1; c1 = c; h = Math.imul(h ^ c, 0x01000193); n++; continue; }
    if (n > 2) {
      let w = h;
      if (n > 5 && c1 === 103 && c2 === 110 && c3 === 105) w = h3; else if (n > 4 && c1 === 100 && c2 === 101) w = h2; else if (n > 3 && c1 === 115 && c2 !== 115) w = h1;
      w = (w >>> 0); add((w ^ (w >>> 15)) & MASK);
    }
    if (c === 39 && n) { while (i + 1 < s.length && /[a-z]/i.test(s[i + 1])) i++; } // ("Tony's")
    h = FNV ^ (kind + 1); n = 0; c1 = c2 = c3 = 0;
  }
}

const plainName = (n) => { let s = String(n || '').toLowerCase(); if (/[)\]]\s*$/.test(s)) s = s.replace(/\s*[([](19|20)\d\d[)\]]\s*$/, ''); if (/[^\x00-\x7f]/.test(s)) s = s.normalize('NFKD').replace(/[̀-ͯ]/g, ''); if (/[^a-z0-9 ]/.test(s)) s = s.replace(/&/g, ' and ').replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' '); return s.replace(/^\s*(the|a|an) /, '').trim(); };
/** What a series of films or series is called: "Star Trek: Picard" and "Star Trek" → "star trek"; "Rocky IV" → "rocky". */
function family(n) {
  let s = String(n || '').replace(/\s*[([].*$/, '');
  const m = /^(.{3,}?)(?:\s*:\s|\s+[-–]\s+)/.exec(s);
  if (m) s = m[1];
  s = plainName(s).replace(/( (part|vol|volume|chapter|episode|season))? ([ivx]+|\d{1,2}|one|two|three|four)$/, '');
  return s.length > 2 ? s : '';
}

/** The people named in "Ann Lee, Bo Park" (the first n), as numbers, to add(). */
function names(s, n, kind, add) {
  let h = FNV ^ (kind + 1), len = 0;
  for (let i = 0; i <= s.length && n > 0; i++) {
    let c = i < s.length ? s.charCodeAt(i) : 44;
    if (c === 44) { if (len) { h >>>= 0; add((h ^ (h >>> 15)) & MASK); n--; } h = FNV ^ (kind + 1); len = 0; continue; }
    if (c === 32 && !len) continue;
    if (c >= 65 && c <= 90) c |= 32;
    h = Math.imul(h ^ c, 0x01000193); len++;
  }
}

const part = (x, from, over) => Math.min(1, Math.max(0, (x - from) / over));
/** How far TMDB's word for a title is taken: less when it has nothing in common with what it's said to be like (0.4–1). */
const sure = (alike) => 0.4 + 0.6 * Math.min(1, Math.max(0, alike) / 0.3);
const breather = (ms = 15) => { let at = Date.now(); return () => { if (Date.now() - at < ms) return null; return turns.next().then(() => { at = Date.now(); }); }; };

class Taste {
  /** { catalog: Catalog, about: (it) → [TMDB's keywords] (optional) } */
  constructor({ catalog, about }) {
    this.catalog = catalog;
    this.about = about || null;
    this.table = null; this.at = 0; this.making = null;
  }

  /** (By the catalogue's content, not its every touch: a guide refresh changes the second half of its version. Posters, genres and cast coming in — a ".m…" second half — count.) */
  _version() { const v = String(this.catalog.version).split('.'); return v[0] + (v[1] && v[1][0] === 'm' ? '.' + v[1] : ''); }

  /** Let go when nobody has needed it for ten minutes. */
  drop(now = Date.now()) { if (this.table && !this.making && now - this.at > 10 * 60e3) this.table = null; }

  /** The rows, made now if need be. (Whoever has them keeps them: a catalogue that changes meanwhile gets others.) */
  async ready(o = {}) {
    this.at = Date.now();
    const ver = this._version();
    // (While TMDB's details come in — a ".m…" with every few — it's not made anew for each: ten minutes later at the soonest.)
    if (this.table && (this.table.made === ver || (this.table.made.split('.')[0] === ver.split('.')[0] && Date.now() - this.table.at < 10 * 60e3))) return this.table;
    if (!this.making) this.making = this._make().finally(() => { this.making = null; this.at = Date.now(); });
    // (o.now: somebody is waiting for a page. As it was before the catalogue changed, while the new one is made.)
    if (o.now && this.table) { this.making.catch(() => {}); return this.table; }
    return this.making;
  }

  async _make() {
    const ver = this._version(), cat = this.catalog, breath = breather();
    const its = [];
    for (const it of cat.items) if (it.t === 'movie' || it.t === 'show') its.push(it);
    const n = its.length;
    const start = new Uint32Array(n + 1), type = new Uint8Array(n), year = new Uint16Array(n), age = new Int8Array(n), fame = new Uint8Array(n), good = new Float32Array(n), flags = new Uint32Array(n), film = new Int32Array(n), group = new Int32Array(n);
    let feats = new Uint32Array(Math.max(1024, n * 40)), kinds = new Uint8Array(feats.length), used = 0;
    const df = new Uint16Array(SIZE);
    const rows = new Map(), keys = new Array(n), byName = new Map(), byId = new Map(), groups = new Map(), lower = new Map();
    let films = 0, kind = 0;
    const last = new Uint32Array(SIZE); let row = 0; // (last: the title a feature was last seen in, so each counts once)
    const add = (h) => {
      if (last[h] === row) return;
      last[h] = row;
      if (used === feats.length) { const a = new Uint32Array(used * 1.5 | 0), b = new Uint8Array(a.length); a.set(feats); b.set(kinds); feats = a; kinds = b; }
      feats[used] = h; kinds[used++] = kind; if (df[h] < 65535) df[h]++;
    };
    const low = (s) => { let l = lower.get(s); if (l === undefined) lower.set(s, (l = String(s).toLowerCase())); return l; };
    const told = new Uint8Array(TOPICS.length), said = new Map(); let tells = false; // (said: each of TMDB's keywords looked at once)
    const plotWord = (h) => { const m = MARK[h]; if (m) { if (m & 2) { tells = true; for (const i of topicOf.get(h)) told[i]++; } if (m & 1) return; } add(h); };
    // 1. What each title has.
    for (let r = 0; r < n; r++) {
      if (!(r & 63)) { const w = breath(); if (w) await w; }
      const it = its[r], show = it.t === 'show';
      rows.set((keys[r] = it.k), r);
      start[r] = used; row = r + 1;
      let fl = 0;
      kind = GENRE;
      const gn = it.gn || [];
      for (const g0 of gn) { const g = low(g0); add(hash(g, GENRE)); if (g === 'animation') fl |= FLAG.anim; else if (g === 'documentary') fl |= FLAG.doc; else if (g === 'horror') fl |= FLAG.horror; else if (g === 'family' || g === 'kids') fl |= FLAG.family; else if (g === 'reality' || g === 'talk' || g === 'news') fl |= FLAG.talk; }
      if (!gn.length && it.g) add(hash('in ' + low(it.g), GENRE)); // (nothing known of it but the category its list has it in)
      if (it.sc) {
        for (const c of it.sc) {
          const p = c.charCodeAt(0);
          if (p === 110) continue;
          if (p === 103) { // (genres: TMDB's own are above. Its series have no romance, horror, thriller or history, so these are from here; and what isn't a genre there.)
            if (c === 'g:anime') fl |= FLAG.anime | FLAG.anim; else if (c === 'g:standup' && !show) fl |= FLAG.other; else if (c === 'g:documentary') fl |= FLAG.doc;
            if (show && OF_SERIES[c]) { kind = GENRE; add(hash(OF_SERIES[c], GENRE)); if (c === 'g:horror') fl |= FLAG.horror; continue; }
            if (gn.length && !OWN_GENRE.has(c)) { if ((c === 'g:music' || c === 'g:sports') && fl & FLAG.doc) fl |= FLAG.other; continue; }
          }
          if (show && c === 't:musical') continue; // (a series with a song in it)
          if (c === 'h:christmas' || c === 'h:hanukkah') fl |= FLAG.xmas; else if (c === 'h:halloween') fl |= FLAG.halloween;
          kind = THEME; add(hash(c, THEME));
        }
        for (const c of it.sc) if (c.charCodeAt(0) === 110) { kind = NET; add(hash(c, NET)); }
      }
      if (this.about) {
        const l = this.about(it);
        if (l && l.length) for (const w of l) {
          let x = said.get(w);
          if (x === undefined) { const t = []; words(String(w), PLOT, (h) => { for (const i of topicOf.get(h) || []) if (!t.includes(i)) t.push(i); }); said.set(w, (x = NOTHING.test(w) ? null : { h: hash(String(w).toLowerCase(), ABOUT), t })); }
          if (x) { kind = ABOUT; add(x.h); for (const i of x.t) { told[i]++; tells = true; } }
        }
      }
      if (it.dir) { kind = MAKER; names(it.dir, 3, MAKER, add); }
      if (it.cast) { kind = CAST; names(it.cast, 7, CAST, add); }
      kind = NAME; words(it.n || '', NAME, add);
      kind = PLOT; if (it.plot) words(it.plot, PLOT, plotWord);
      if (tells) { kind = TOPIC; for (let i = 0; i < told.length; i++) if (told[i]) { add(TOPIC_H[i]); if (told[i] > 1) add(TOPIC_H[i] ^ 1); told[i] = 0; } tells = false; }
      // Which film it is: every copy of it — other lists', other languages' — has the same number.
      // (By TMDB's number, or by name and year. "The Office: Superfan" beside "The Office", with as many ratings to the last one: the same.)
      const fam = it.col ? 'c' + it.col : family(it.n);
      const nm = plainName(it.n), key = it.t + nm + '|' + (it.y || ''), votes = fam && it.vo > 300 && show ? it.t + '=' + fam + '|' + it.vo : '', id = it.tmdb && it.tmdb !== '0' ? it.t + '#' + it.tmdb : '';
      let f = id ? byId.get(id) : undefined;
      if (f === undefined) f = byName.get(key);
      if (f === undefined && votes) f = byName.get(votes);
      if (f === undefined) f = films++;
      if (id && !byId.has(id)) byId.set(id, f);
      if (!byName.has(key)) byName.set(key, f);
      if (votes && !byName.has(votes)) byName.set(votes, f);
      film[r] = f;
      let g = groups.get(it.t + fam); if (g === undefined || !fam) groups.set(it.t + (fam || '#' + r), (g = groups.size + 1));
      group[r] = g;
      type[r] = it.t === 'show' ? 1 : 0;
      year[r] = it.y > 1800 && it.y < 2200 ? it.y : 0;
      fame[r] = Catalog.fameOf(it);
      // How good, 0–10: its rating, pulled to the middle while few have rated it (a "10" from three people is no 10). IMDb's
      // when it's there (many more people rate there), and both. (by: how many — without TMDB nobody knows; a little then.)
      const vo = it.vo || 0, mid = it.t === 'show' ? 6.6 : 6.1, by = vo || (it.pop ? 0 : 40), tm = (Math.min(vo ? 10 : 8.5, it.r || mid) * by + mid * 120) / (by + 120) - (it.t === 'show' ? 0.6 : 0);
      good[r] = it.ri > 0 ? (tm * Math.max(vo, 60) + (it.ri / 10 - (it.t === 'show' ? 0.6 : 0)) * 400) / (Math.max(vo, 60) + 400) : tm;
      if (it.kids) fl |= FLAG.kids;
      if (!(vo >= 20) && !(it.ri > 0)) fl |= FLAG.unrated;
      if (it.cam) fl |= FLAG.cam;
      if (it.adult) fl |= FLAG.adult;
      if (it.bd || it.poster || it.logo) fl |= FLAG.picture;
      if (it.t === 'movie' && it.d && it.d < 2700) fl |= FLAG.short;
      const lg = it.lg; if (lg && lg.length && lg[0] !== 'en' && lg[0] !== 'mul') fl |= FLAG.foreign;
      age[r] = certLevel(it.c); // (0 for everyone … 4 for adults; -1: not known)
      if (it.c === 'TV-Y') { fl |= FLAG.little; kind = THEME; add(hash('c:tv-y', THEME)); } // (for the very small: they don't watch what a child of ten does)
      flags[r] = fl;
    }
    start[n] = used;
    byName.clear(); byId.clear(); groups.clear(); lower.clear();
    // 2. Only what more than one title has says anything: numbered again, from 0.
    let m = 0;
    for (let h = 0; h < SIZE; h++) if (df[h] > 1) m++;
    const buckets = new Uint32Array(m); m = 0;
    for (let h = 0; h < SIZE; h++) if (df[h] > 1) buckets[m++] = h;
    { const w = breath(); if (w) await w; }
    const to = new Uint32Array(SIZE);
    for (let i = 0; i < m; i++) to[buckets[i]] = i + 1;
    { const w = breath(); if (w) await w; }
    // 3. How much each counts: by how few have it, and each kind of thing by KINDS.
    let out = 0;
    const st2 = new Uint32Array(n + 1);
    const cap = Math.log(n / 6 + 2), idf = new Float32Array(m);
    for (let i = 0; i < m; i++) idf[i] = Math.min(cap, Math.log((n + 1) / df[buckets[i]]));
    const little = {}; for (const c in LITTLE) { const id = to[hash(c, THEME)]; if (id) little[id - 1] = LITTLE[c]; }
    const ids = new Uint32Array(used), ws = new Float32Array(used), sum = new Float64Array(KIND.length);
    const cw = new Float32Array(PLOT_WORDS), ci = new Uint32Array(PLOT_WORDS);
    for (let r = 0; r < n; r++) {
      if (!(r & 255)) { const w = breath(); if (w) await w; }
      st2[r] = out; sum.fill(0);
      const o0 = out; let pn = 0;
      for (let j = start[r]; j < start[r + 1]; j++) {
        const id = to[feats[j]]; if (!id) continue;
        const k = kinds[j]; let w = idf[id - 1];
        if (k === PLOT) { // the most telling ones
          if (w < 2.3) continue;
          if (pn === PLOT_WORDS) { let lo = 0; for (let i = 1; i < pn; i++) if (cw[i] < cw[lo]) lo = i; if (w > cw[lo]) { cw[lo] = w; ci[lo] = id - 1; } } else { cw[pn] = w; ci[pn++] = id - 1; }
          continue;
        }
        if (k === THEME) w *= little[id - 1] || 1;
        if (k === GENRE) w = 0.5 + w; // (a genre everything has still says something)
        if (k === MAKER || k === CAST) w = 1;
        ids[out] = id - 1; ws[out] = w; kinds[out] = k; sum[k] += w * w; out++; // (kinds is written behind where it's read)
      }
      for (let j = 0; j < pn; j++) { ids[out] = ci[j]; ws[out] = cw[j]; kinds[out] = PLOT; sum[PLOT] += cw[j] * cw[j]; out++; }
      for (let j = o0; j < out; j++) { const k = kinds[j]; ws[j] *= Math.sqrt(KW[k] / sum[k]); }
    }
    st2[n] = out;
    const worth = new Float32Array(n);
    // (Children's series: few of those who watch them rate anything.)
    const kid = FLAG.kids | FLAG.little;
    for (let r = 0; r < n; r++) worth[r] = (P.base + P.fw * part(fame[r] + (type[r] && flags[r] & kid && fame[r] > 14 ? (flags[r] & FLAG.little ? 7 : 3) : 0), P.f0, P.f1) + P.gw * part(good[r], P.g0, P.g1)) / (P.base + P.fw + P.gw);
    this.table = new Table({ made: ver, at: Date.now(), n, get: (k) => cat.get(k), keys, rows, start: st2, ids: ids.slice(0, out), ws: ws.slice(0, out), kinds: kinds.slice(0, out), type, year, age, fame, good, worth, flags, film, group, films, buckets, feats: m });
    return this.table;
  }
}

/** The titles, a row for each (see the top of this file). Doesn't change once made. */
class Table {
  constructor(o) { Object.assign(this, o); this.masks = new Map(); }

  row(k) { const r = this.rows.get(k); return r === undefined ? -1 : r; }
  /** The title itself, as it is now (null: gone from the lists since). */
  item(r) { return this.get(this.keys[r]); }

  /** Of two copies of one film, is a the one to show? In the person's languages; then the one with more copies behind it, then the newer. */
  better(a, b, langs) {
    const x = this.item(a), y = this.item(b);
    if (!x || !y) return !!x;
    const rank = (it) => { const l = it.lg || []; return langs && langs.length && l.some((c) => langs.includes(c)) ? (langs.includes(l[0]) ? 0 : 1) : l.includes('mul') || !l.length ? 2 : 3; };
    return (rank(x) - rank(y) || (x.cam ? 1 : 0) - (y.cam ? 1 : 0) || ((y.alts || []).length - (x.alts || []).length) || (y.poster ? 1 : 0) - (x.poster ? 1 : 0) || a - b) < 0;
  }

  /** What's in these titles (rows; each worth its weight), to compare others with. */
  like(rows, weights) {
    const d = new Float32Array(this.feats);
    const has = new Float64Array(KIND.length); let tw = 0;
    rows.forEach((r, i) => {
      const w = weights ? weights[i] : 1; tw += w;
      const s = new Set();
      for (let j = this.start[r]; j < this.start[r + 1]; j++) { d[this.ids[j]] += this.ws[j] * w; s.add(this.kinds[j]); }
      for (const k of s) has[k] += w;
    });
    // (As much as a title can be alike: what the kinds these titles have are worth. One without a story isn't unlike everything.)
    let full = 0; for (let k = 0; k < KIND.length; k++) full += KW[k] * has[k];
    if (rows.length > 1) for (let i = 0; i < d.length; i++) d[i] /= tw || 1;
    return { d, full: full / (tw || 1) || 1 };
  }

  /** What keeps two titles apart although they share a lot: a cartoon and a film with actors, a documentary about it… 0–1. */
  fits(a, b) {
    const x = this.flags[a] ^ this.flags[b], y = this.flags[b];
    let f = 1;
    if (x) {
      if (x & FLAG.anim) f *= P.anim;
      if (x & FLAG.anime) f *= 0.75;
      if (x & FLAG.doc) f *= 0.4;
      if (x & (FLAG.kids | FLAG.family)) f *= P.kids;
      if (x & FLAG.little && this.age[a] >= 0 && this.age[b] >= 0) f *= 0.65;
      if (x & FLAG.talk) f *= 0.6;
      if (x & FLAG.other) f *= 0.5;
      if (x & FLAG.horror) f *= P.horror;
      if (x & FLAG.xmas) f *= 0.75;
      if (y & FLAG.foreign && x & FLAG.foreign) f *= 0.75;
      if (y & FLAG.cam) f *= 0.6;
      if (y & FLAG.short && x & FLAG.short) f *= 0.6;
    }
    if (this.age[a] >= 0 && this.age[b] >= 0) f *= 1 - P.age * Math.abs(this.age[a] - this.age[b]);
    if (this.year[a] && this.year[b]) f *= 1 - P.era * Math.min(1, Math.abs(this.year[a] - this.year[b]) / 40);
    return f;
  }

  /** How alike each of these rows is to one title: into out (0–1, by their place in the list). */
  near(r, list, out) {
    const { ids, ws, start, kinds } = this, d = this._d || (this._d = new Float32Array(this.feats));
    let full = 0, had = 0;
    for (let j = start[r], e = start[r + 1]; j < e; j++) { d[ids[j]] = ws[j]; if (!(had & (1 << kinds[j]))) { had |= 1 << kinds[j]; full += KW[kinds[j]]; } }
    full = full || 1;
    for (let i = 0; i < list.length; i++) { let s = 0; for (let j = start[list[i]], e = start[list[i] + 1]; j < e; j++) s += d[ids[j]] * ws[j]; out[i] = s / full; }
    for (let j = start[r], e = start[r + 1]; j < e; j++) d[ids[j]] = 0; // (clean for the next one)
    return out;
  }

  /** What isn't a title but says what somebody likes (genres, themes: [[name, kind, weight]]), to compare titles with: like like(). Null: nothing here has any. */
  likeOf(list) {
    const d = new Float32Array(this.feats), has = new Set(); let q = 0;
    const got = list.map(([name, kind, w]) => [this.feature(name, kind), kind, w]).filter((x) => x[0] >= 0);
    for (const [, , w] of got) q += w * w;
    if (!got.length) return null;
    for (const [f, kind, w] of got) { d[f] += w * Math.sqrt(KW[kind] / q); has.add(kind); }
    let full = 0; for (const k of has) full += KW[k];
    return { d, full };
  }

  /** The number of a feature here ("heist", GENRE), or -1. */
  feature(name, kind) { return this._at(hash(name, kind)); }
  _at(h) {
    const b = this.buckets; let lo = 0, hi = b.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m] === h) return m; if (b[m] < h) lo = m + 1; else hi = m - 1; }
    return -1;
  }

  /** How much of what's worth offering here is of a genre (0–1): what somebody watches more than that of, they like. */
  shareOf(genre) {
    if (!this.shares) {
      this.shares = new Map(); let n = 0;
      for (let r = 0; r < this.n; r++) { if (this.worth[r] < 0.45) continue; n++; for (const g of (this.item(r) || {}).gn || []) { const l = g.toLowerCase(); this.shares.set(l, (this.shares.get(l) || 0) + 1); } }
      for (const [g, c] of this.shares) this.shares.set(g, c / n);
    }
    return this.shares.get(genre) || 0;
  }

  /** The rows somebody is named in (kind: MAKER, CAST), among the first few. */
  with(name, kind) { let h = -1; names(name, 1, kind, (x) => { h = x; }); return this.having(this._at(h)); }

  /** The rows that have a feature. */
  having(f) { const out = [], { ids, start } = this; if (f < 0) return out; for (let r = 0, j = 0; r < this.n; r++) for (const e = start[r + 1]; j < e; j++) if (ids[j] === f) { out.push(r); j = e; break; } return out; }

  /** How alike a title is to what like() made of others: 0–1. */
  alike(like, r) {
    let s = 0; const { d } = like, { ids, ws } = this;
    for (let j = this.start[r], e = this.start[r + 1]; j < e; j++) s += d[ids[j]] * ws[j];
    return s / like.full;
  }
}

module.exports = { Taste, P, FLAG, GENRE, THEME, MAKER, CAST, TOPIC, KINDS, words, family, plainName, breather, sure, hash };
