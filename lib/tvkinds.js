'use strict';
/**
 * What a programme in the guide is — sport, a film, news, for kids… — for guides that don't say (3.2.0). Many don't:
 * a title, a time and a line about it is all there is, so the guide had no colours, "Films" in On later nothing in it,
 * and Home no films on TV. Worked out from the channel (its categories, lib/smartcats.js) and the title, and a film by
 * its name and length being one of the catalogue's.
 *
 *   const kinds = new Kinds(); await kinds.films(items, version, fameOf)   the catalogue's films by name, a little at a time
 *   kinds.of(programme, channel) → { kn: 'sport'|'film'|'news'|'kids'|'doc'|'music'|'', m: the film's item or null }
 */
const { teamsOf, longAgo } = require('./follow');
const turns = require('./turns');

const NOTHING = /^\s*(?:live:\s*)?(?:(?:paid|sponsored) program|infomercial|tele-?shopping|sign[\s-]*(?:off|on)\b|off[\s-]*air|close[\s-]*down|channel no longer|no (?:programme|program|broadcast|signal|event|information)|programming (?:will )?resumes?|to be announced|tba\b|station (?:is )?closed|sendepause|sendeschluss|\.?programmes? start at|fin des programmes|ready for a safer shower)|paid programming/i;
const LIVE = /^\s*(?:live|new|premiere)\s*:\s*/i;
// Sport on a channel for everything: the competition or the game has to be in the title.
const SPORT = new RegExp('\\b(?:nfl|nba|nhl|mlb|wnba|mls|ncaa|ufc|wwe|aew|nascar|indycar|motogp|formula (?:1|one) |f1\\b|pga|lpga|liv golf|atp|wta|premier league|la ?liga|bundesliga|serie a|ligue 1|(?:champions|europa|conference) league|fa cup|carabao|copa|world cup|super bowl|stanley cup|world series|(?:college|high school) (?:football|basketball|baseball|hockey|softball|volleyball|wrestling|soccer)|(?:football|basketball|baseball|hockey) night|(?:thursday|sunday|monday) night football|figure skating|bowl game|sportscenter|match of the day)\\b', 'i');
const MIN = 60e3;

/** A title as it's compared: "Live: The Lost Boat (1998)" → "the lost boat"; and the year in it. */
function plainTitle(t) {
  let y = 0;
  const s = String(t || '').replace(LIVE, '').replace(/\s*[([]((?:19|20)\d\d)[)\]]\s*$/, (m, a) => { y = +a; return ''; });
  return { n: s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’.!]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), y };
}

class Kinds {
  constructor() { this.byName = new Map(); this.shows = new Map(); this.version = null; this.making = null; this.chan = new WeakMap(); this.hit = new Map(); }

  /** The catalogue's films by name (those some people know: fameOf from 8). A few milliseconds at a time; once for each version. */
  films(items, version, fameOf) {
    if (this.version === version) return Promise.resolve();
    if (this.making && this.making.version === version) { if (turns.forPage()) this.making.page = true; return this.making; }
    // (3.2.0: behind everything else while it's got ready ahead; before the server's other work once a page waits for it.)
    const forPage = turns.forPage(), tick = () => (me ? me.page : forPage) ? turns.page() : turns.back();
    let me = null;
    me = this.making = (async () => {
      const m = new Map(), shows = new Map();
      let end = Date.now() + 15, n = 0;
      for (const it of items) {
        if ((++n & 255) === 0 && Date.now() > end) { await tick(); end = Date.now() + 15; }
        if (it.t === 'show' && !it.adult) { const f = fameOf(it), k = f >= 15 && plainTitle(it.n).n, had = k && shows.get(k); if (k && !(had && had.f >= f)) shows.set(k, { it, f }); continue; }
        if (it.t !== 'movie' || it.adult) continue;
        const f = fameOf(it);
        if (f < 8) continue;
        const k = plainTitle(it.n).n, had = m.get(k);
        if (!k) continue;
        const e = { it, f, y: it.y || 0, d: it.d || 0, c: String(it.cast || '').split(',').slice(0, 3).map((x) => x.trim()).filter((x) => x.length > 4) };
        if (had) had.push(e); else m.set(k, [e]);
      }
      this.byName = m; this.shows = shows; this.version = version; this.hit = new Map();
    })().finally(() => { if (this.making === me) this.making = null; });
    me.version = version; me.page = forPage;
    return me;
  }

  /** The catalogue's film this is, or null: its name, about its length (adverts and all), and the people named with it. */
  filmOf(x) {
    const mins = (x.e - x.s) / MIN;
    if (mins < 62 || mins > 300) return null;
    const key = x.t + '|' + Math.round(mins / 5) + '|' + (x.d ? x.d.length : 0);
    let hit = this.hit.get(key);
    if (hit !== undefined) return hit;
    const { n, y } = plainTitle(x.t);
    let best = null, bs = -Infinity;
    for (const e of this.byName.get(n) || []) {
      const run = e.d / 60;
      if (y && e.y && Math.abs(y - e.y) > 1) continue;
      if (run ? mins < run - 9 || mins > run * 1.75 + 12 : mins < 75) continue;
      const named = x.d && e.c.some((c) => x.d.includes(c)) ? 1 : 0;
      // (One word can be anything: an unknown film of that name only when somebody in it is named, or the year is.)
      if (e.f < (n.includes(' ') ? 10 : 20) && !named && !y) continue;
      const s = e.f + named * 40 + (y && e.y === y ? 40 : 0);
      if (s > bs) { bs = s; best = e; }
    }
    hit = best ? best.it : null;
    if (this.hit.size > 50000) this.hit.clear();
    this.hit.set(key, hit);
    return hit;
  }

  /** The film or series of the catalogue a programme is by its name (a child's profile isn't told of one it couldn't open), or null. */
  titleOf(x) { const m = this.filmOf(x), s = m ? null : this.shows.get(plainTitle(x.t).n); return m || (s && s.it) || null; }

  /** What a channel mostly shows, from its categories. */
  channel(it) {
    let c = this.chan.get(it);
    if (c && c.sc === it.sc) return c;
    const has = (id) => !!(it.sc && it.sc.includes('g:' + id)), name = ' ' + String(it.n || '').toLowerCase() + ' ';
    c = { sc: it.sc, sport: has('sports') || !!it.rn, movies: has('movies'), news: has('news') || has('weather'), kids: has('kids') || !!it.kids, doc: has('documentary') || has('history'), music: has('music') };
    // (AMC, TCM and the like are "entertainment" to a list; BBC America is in the news of one.)
    if (/ (?:hbo|cinemax|starz|showtime|tcm|mgm|epix|lmn|hallmark|sky cinema|film4|movies?|cinema) /.test(name)) c.movies = true;
    if (/ (?:bbc america|bbc one|bbc 1|abc|cbs|nbc|fox) /.test(name) && !/ news /.test(name)) c.news = false;
    this.chan.set(it, c);
    return c;
  }

  of(x, it) {
    const cats = x.c && x.c.length;
    if (NOTHING.test(x.t || '')) return { kn: '', m: null };
    const c = this.channel(it);
    const m = c.sport && !c.movies ? null : c.news ? null : this.filmOf(x);
    if (cats) return { kn: '', m }; // (the guide says it itself: V.progKind)
    if (m) return { kn: 'film', m };
    if (c.sport || SPORT.test(x.t)) return { kn: 'sport', m: null };
    if (c.news || /\bnews\b/i.test(x.t)) return { kn: 'news', m: null };
    const mins = (x.e - x.s) / MIN;
    if (c.kids) return { kn: 'kids', m: null };
    if (c.movies && mins >= 75 && mins <= 240 && teamsOf(x.t).length !== 2) return { kn: 'film', m: null };
    return { kn: c.doc ? 'doc' : c.music ? 'music' : '', m: null };
  }
}

// ---------------------------------------------------------------- games: which, and how many people would want to know
// Words that make a title a game ("College Basketball", "Premier League Soccer", "UFC 310"), and ones that make it a programme about them.
const GAME = /\b(?:football|basketball|soccer|baseball|hockey|golf|tennis|boxing|rugby|cricket|darts|snooker|volleyball|softball|lacrosse|racing|cycling|skiing|skating|gymnastics|swimming|cup series|xfinity series|championships?|ufc (?:\d+|fight night)|fight night|monday night raw|raw|smackdown|dynamite|collision|grand prix|qualifying|bowl|playoffs?|finals?)\b/i;
const ABOUT = /\b(?:highlights?|hls?|destaques|resumen|commentary|multiview|coverage begins|good morning|wake up|inside|review|preview|reaction|replay|rewind|classics?|magazine|analysis|countdown|(?:pre|post)[- ]?(?:game|match|race|show)|talk|news|debate|daily|weekly|recap|best of|goals?|podcast|show|(?<!carolina )central(?! (?:michigan|florida|arkansas|conn|missouri|oklahoma|washington|coast))|tonight|today|live$|center|insiders?|gameday|total access|always|in 60|in 30|extra|stories|story|documentary|the making|bunker|guide|lessons?|academy|awards|draft|press conference|legends|greatest|top \d+|zone|podium|betting|fantasy|encore|reair|mini[- ]?match(?:es)?|interviews?|playbook|goal rush|(?:ufc|wwe) main event)\b/i;
/** "Live: Harbour City x Millbrook - NFL : Harbour City x Millbrook" → "Harbour City vs Millbrook"; a title without two sides as it is. */
function tidyGame(t) {
  // (Written twice, or with the competition before or after: the part that is the two sides.)
  const part = String(t || '').replace(LIVE, '').split(/\s+[-–|:]\s+|:\s+/).map((x) => teamsOf(x)).find((x) => x.length === 2), two = part || teamsOf(t);
  if (two.length !== 2) return String(t || '').replace(LIVE, '');
  return two.map((x) => x.replace(/\s*[-–:|].*$/, '').trim() || x).join(/\s(?:@|at)\s/i.test(t) ? ' @ ' : ' vs ');
}
/** Is this programme a game itself (2: with its two sides; 1: "Live: College Football"; 0: not, or an old one shown again). */
function gameOf(t, cats) {
  const s = String(t || '');
  const two = teamsOf(s).length === 2;
  if (ABOUT.test(s.replace(LIVE, '')) || longAgo(s)) return 0; // (longAgo: of a season that's over. 3.4.0)
  if (two) return 2;
  return (/^\s*live\s*:/i.test(s) || /\blive\b/i.test(String(cats || ''))) && GAME.test(s) ? 1 : 0;
}
// [a pattern, how many would want to know in the US, elsewhere]: the first that fits.
const WANTED = [
  [/\b(?:women|girls|u-?\d\d|under \d\d|youth|junior|academy|high school|reserves?|whl|ohl|ahl|echl|chl|qmjhl|division (?:ii|iii|2|3)|g league|milb|esports?|e-?football)\b/i, 12, 12],
  [/super bowl|\bworld cup\b.*(?:fifa|soccer|football)|fifa world cup/i, 60, 60], [/\bnfl\b|(?:thursday|sunday|monday) night football/i, 52, 24],
  [/champions league|\bucl\b/i, 34, 52], [/premier league|\bepl\b/i, 34, 54], [/\bnba\b/i, 44, 24], [/stanley cup|\bnhl\b/i, 38, 18], [/world series|\bmlb\b/i, 40, 16],
  [/college football|ncaa.{0,8}football|\bncaaf\b|\bbowl\b/i, 38, 10], [/\bufc\b/i, 38, 36], [/formula (?:1|one)|\bf1\b/i, 36, 44], [/college basketball|ncaa.{0,8}basketball|\bncaab\b/i, 26, 6],
  [/nascar|indycar/i, 28, 8], [/\bwwe\b|\braw\b|smackdown|\baew\b/i, 28, 24], [/boxing/i, 26, 30], [/world darts|\bpdc\b/i, 16, 34], [/wimbledon|us open|australian open|french open|roland garros/i, 30, 38],
  [/fa cup|carabao|efl cup|europa league|la ?liga|serie a\b|bundesliga|ligue 1/i, 24, 38], [/\bmls\b|liga mx/i, 24, 8], [/pga|masters|ryder cup|liv golf/i, 24, 26], [/\bwnba\b/i, 24, 6],
  [/ashes|test match|\bipl\b|t20/i, 10, 30], [/six nations|rugby/i, 10, 28], [/motogp|\bwrc\b/i, 14, 24], [/championship|league (?:one|two)|scottish/i, 14, 26],
  [/football|soccer|basketball|baseball|hockey|golf|tennis|cricket/i, 16, 16],
];
/** How much people would want to know about a game: by its competition. region: the household's country. */
function gameWeight(text, region = 'US') {
  for (const [re, us, else_] of WANTED) if (re.test(text)) return region === 'US' || region === 'CA' ? us : else_;
  return 10;
}

module.exports = { Kinds, plainTitle, NOTHING, LIVE, gameOf, gameWeight, tidyGame };
