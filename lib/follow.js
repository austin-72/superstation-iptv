'use strict';
/**
 * Following teams and competitions: what's in the guide (and on event channels) is indexed once per guide update,
 * so a profile's "Events" are a few Set lookups.
 *
 *   teamsOf("Live: Arsenal v Chelsea")           → ["Arsenal", "Chelsea"]
 *   teamsOf("Chiefs @ Bills")                     → ["Chiefs", "Bills"]
 *   teamsOf("UFC 310: Pantoja vs Asakura")        → ["Pantoja", "Asakura"]
 *   compOf({ t: "Live: Formula 1 Grand Prix" })   → "Formula 1"
 *
 * Names are compared loosely: accents, "FC", "&"/"and" and punctuation don't matter, short forms come from
 * lib/sports-names.json ("Man Utd" = "Manchester United"), a nickname matches the full name ("Chiefs" = "Kansas City
 * Chiefs") and small typos are forgiven ("Arsnal").
 */
const NAMES = require('./sports-names.json');

const DROP = new Set(['fc', 'afc', 'cf', 'sc', 'fk', 'sk', 'the', 'hd', 'club', 'ud', 'cd']);
const NKTR = { '\u00df': 'ss', '\u00f8': 'o', '\u00e6': 'ae', '\u0153': 'oe', '\u0142': 'l', '\u0111': 'd', '\u00fe': 'th', '\u0131': 'i', '\u00f0': 'd' };
/** "Brighton & Hove Albion F.C." → "brighton and hove albion" */
function nk(s) {
  // (Letters with no accent to take off — "Bodø", "Straße", "Łódź" — spelt out first, or they were dropped: "Bodo" ≠ "Bodø".)
  return String(s || '').toLowerCase().replace(/[\u00df\u00f8\u00e6\u0153\u0142\u0111\u00fe\u0131\u00f0]/g, (c) => NKTR[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’.]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ').split(' ').filter((w) => w && !DROP.has(w)).join(' ');
}

// Short forms → the name shown (both as keys).
const TEAM_CANON = new Map();
const TEAM_SHOW = new Map();
for (const g of NAMES.teams) { const c = nk(g[0]); TEAM_SHOW.set(c, g[0]); for (const n of g) TEAM_CANON.set(nk(n), c); }
const COMP_CANON = new Map();
const COMP_SHOW = new Map();
const COMP_RE = [];
for (const g of NAMES.competitions) {
  const c = nk(g[0]);
  COMP_SHOW.set(c, g[0]);
  for (const n of g) COMP_CANON.set(nk(n), c);
  const alt = g.map((n) => nk(n).replace(/[+]/g, '\\+').replace(/ /g, '\\s+')).sort((a, b) => b.length - a.length).join('|');
  COMP_RE.push([c, new RegExp(`(?:^|\\s)(?:${alt})(?:\\s|$)`)]);
}
// A league's teams as its listings write them (3.4.0): "Charlotte vs Miami - NBA Season", "NBA 26/27: DAL v MIA", "The
// Celtics host the Cavaliers in NBA regular-season play". League → { by: short name → full, code: "DAL" → full, at: where it plays → full }.
const LEAGUE_TEAMS = {};
for (const [lg, text] of Object.entries(NAMES.leagues)) {
  const by = new Map(), code = new Map(), at = new Map(), nick = new Map();
  for (const x of text.split(', ')) {
    const i = x.indexOf(' '), [city, nk0] = x.slice(i + 1).split('|'), full = `${city} ${nk0}`;
    code.set(x.slice(0, i), full);
    nick.set(nk0, full);
    by.set(nk(full), full); by.set(nk(nk0), full);
    by.set(nk(city), by.has(nk(city)) ? '' : full); // (two teams in one city: neither by the city alone)
  }
  for (const [c, f] of by) if (f) at.set(c, f);
  for (const x of NAMES.grounds[lg].split(', ')) { const n = [...nick.keys()].find((y) => x.endsWith(' ' + y)); at.set(nk(x.slice(0, -n.length - 1)), nick.get(n)); }
  LEAGUE_TEAMS[lg] = { by, code, at };
}
/** A name as that league's listings write it, in full, or ''. */
const inLeague = (lg, name) => { const T = LEAGUE_TEAMS[lg]; return T ? T.by.get(nk(name)) || (/^[A-Z]{2,3}$/.test(name) && T.code.get(name)) || '' : ''; };
const teamCanon = (k) => TEAM_CANON.get(k) || k;
const compCanon = (k) => COMP_CANON.get(k) || k;

// Words that don't pick out a team on their own ("United" is half of England).
const GENERIC = new Set(['united', 'city', 'town', 'county', 'rovers', 'athletic', 'wanderers', 'albion', 'real', 'sporting', 'fc', 'club', 'state', 'university', 'college', 'saint', 'st', 'new', 'north', 'south', 'east', 'west', 'women', 'men', 'u21', 'u23', 'u19', 'u18', 'b', 'ii', 'reserves', 'academy', 'olympic', 'olympique', 'dynamo', 'inter', 'racing', 'sport', 'sports']);

/** Small typos: Damerau-Levenshtein distance, giving up past `max`. */
function dist(a, b, max) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
// Names one letter apart that are two teams, not a typo.
const APART = new Set(['bills bulls', 'pacers packers', 'bucks ducks', 'iceland ireland']);
/** The same name with a letter or two wrong. (3.0.10: the wrong letters in words of five or more: over the whole name,
 *  "New York Mets" was "New York Jets" mistyped, and following one gave reminders for the other's games.) */
const typoOk = (a, b) => {
  const n = Math.min(a.length, b.length); const max = n >= 9 ? 2 : n >= 5 ? 1 : 0;
  if (!max || dist(a, b, max) > max) return false;
  const x = a.split(' '), y = b.split(' ');
  if (x.length !== y.length) return true;
  return x.every((w, i) => { const m = Math.min(w.length, y[i].length); return w === y[i] || (m >= 5 && dist(w, y[i], 2) <= (m >= 7 ? 2 : 1) && !APART.has([w, y[i]].sort().join(' '))); });
};

/** A word that makes it another team's (or country's) name: "Ireland" isn't "Northern Ireland", nor "Michigan" "Western Michigan". */
const ANOTHER = /^(?:(?:north|south|east|west|northern|southern|eastern|western|central|new|equatorial|papua) ?)+$/;
// Nicknames several American teams have, by sport. (3.0.10: "Rangers at Astros", baseball, was a game of the New York
// Rangers for whoever follows those, with a reminder; and "Spurs at Lakers" one of Tottenham's.)
const SHARED = {
  rangers: { hockey: 'New York Rangers', baseball: 'Texas Rangers', soccer: 'Glasgow Rangers' },
  kings: { hockey: 'Los Angeles Kings', basketball: 'Sacramento Kings' },
  panthers: { nfl: 'Carolina Panthers', hockey: 'Florida Panthers' },
  giants: { nfl: 'New York Giants', baseball: 'San Francisco Giants' },
  cardinals: { nfl: 'Arizona Cardinals', baseball: 'St. Louis Cardinals' },
  jets: { nfl: 'New York Jets', hockey: 'Winnipeg Jets' },
  spurs: { basketball: 'San Antonio Spurs' },
  newcastle: { rugby: 'Newcastle Falcons' }, leicester: { rugby: 'Leicester Tigers' }, leeds: { rugby: 'Leeds Rhinos' }, hull: { rugby: 'Hull Rugby' },
  wolves: { basketball: 'Minnesota Timberwolves' },
};
const SPORT_OF = [['nfl', /\b(?:nfl|mnf|tnf|snf|national football league|american football)\b/], ['hockey', /\b(?:nhl|hockey)\b/], ['basketball', /\b(?:nba|basketball)\b/], ['baseball', /\b(?:mlb|baseball)\b/],
  ['rugby', /\b(?:rugby|super league|nrl)\b/], ['soccer', /\b(?:soccer|premier league|premiership|champions league|europa league|scottish)\b/]];
/** A team's name in a listing, in full when it's a nickname several have and the listing says which sport. hay(): the listing in plain letters. */
function fullTeam(name, hay) {
  const by = SHARED[nk(name)];
  if (!by) return name;
  const sp = SPORT_OF.find(([, re]) => re.test(hay()));
  return (sp && by[sp[0]]) || name;
}

/** Does a followed team (key) mean this team in a listing (key)? */
function sameTeam(f, t) {
  if (!f || !t) return false;
  const cf = teamCanon(f), ct = teamCanon(t);
  if (cf === ct || f === t) return true;
  // A nickname is the end of the full name: "chiefs" / "kansas city chiefs", "lakers" / "los angeles lakers".
  const tail = (long, short) => long.length > short.length && long.endsWith(' ' + short) && !GENERIC.has(short) && short.length >= 4 && !ANOTHER.test(long.slice(0, -short.length - 1));
  for (const [x, y] of [[cf, ct], [ct, cf], [f, t], [t, f]]) if (tail(x, y)) return true;
  return typoOk(cf, ct);
}

/**
 * Competitions that have another's name in theirs: who follows the Champions League had Africa's and Asia's too, and the
 * World Darts Championship and junior ice hockey were "Championship", England's second division. (3.4.0)
 */
const NOT_THAT = {
  'champions league': /\b(?:afc|caf|ofc|concacaf|women'?s?|femenina|f[eé]minine|frauen|youth|hockey|handball|ehf|basketball|volleyball|cev|arab|saff)\b/i,
  'premier league': /\b(?!english\b)(?:\w+(?:ian|ish|ese|nean)|ghana|lanka|kuwait|iraq|hong kong|singapore|malta|wales|welsh|south africa|women'?s|under.?\d\d|u.?\d\d)\s+premier league\b|premier league (?:2|darts|snooker|cup)\b/i,
  championship: /^(?!.*(?:\befl\b|sky ?bet|english football|(?:^|\|)\s*(?:live:?\s*)?championship\b)).*$/is,
  'world cup': /\b(?:ski|skiing|alpine|nordic|biathlon|cross|cyclo-?cross|uci|fis|rugby|cricket|t20|darts|snooker|luge|bobsleigh|skeleton|swimming|shooting|archery|climbing|gymnastics|speed skating|snowboard|volleyball|club|women'?s|u.?\d\d)\b.*\bworld cup\b|\bworld cup\b.*\b(?:ski|slalom|downhill|super.g|biathlon|cyclo-?cross)\b/i,
  'serie a': /\b(?:bras|ecuador|women|femminil|basket|lega basket)/i,
  'la liga': /\b(?:futures|femenina|hypermotion|liga f|la ?liga 2)\b/i,
  bundesliga: /\b(?:2\.?|zweite|3\.|handball|frauen|women'?s?|austrian|österreich\w*|basketball|tischtennis)[\s-]*(?:\w+[\s-])?bundesliga/i,
  nba: /\b(?:summer league|g.?league|2k)\b/i,
};
// (Three letters can be a side's: "Hobart v MLS", a cricket team's, was Major League Soccer.)
const sidesOff = (t) => { let s = String(t); for (const x of teamsOf(s)) s = s.replace(x, ' | '); return s; };
const notThat = (c, raw) => !!(NOT_THAT[c] && NOT_THAT[c].test(raw));

/** Does a followed competition (key) mean this game? */
function sameComp(f, game) {
  if (!f) return false;
  const cf = compCanon(f);
  if (game.not && game.not.includes(cf)) return false;
  if (game.lg && (compCanon(game.lg) === cf || typoOk(cf, compCanon(game.lg)))) return true;
  // "Six Nations" in "Rugby: Six Nations - England v France"
  return cf.length >= 3 && (' ' + game.hay + ' ').includes(' ' + cf + ' ');
}

const LIVE_PREFIX = /^\s*(?:live|en vivo|en directo|direct|ao vivo)\s*[:\-–|]?\s+/i;
const NOT_A_GAME = /\b(?:highlights?|review|preview|reaction|replay|rewind|classics?|magazine|analysis|build[- ]?up|countdown|pre[- ]?(?:game|match|race|show)|post[- ]?(?:game|match|race)|talk|news|debate|daily|weekly|recap|best of|goals of|extra time|the pundits|phone[- ]?in|studio|documentary|story of|hls?|destaques|res[uú]men(?:es)?|mini[- ]?match(?:es)?|interviews?|fantasy|insiders?|total access|game ?day|(?:mnf|nfl) playbook|(?:nfl|nba|nhl|premier league) (?:live|today|tonight)|after the fight|(?:ufc|wwe) main event|goal rush|goal zone|encore|re-?air(?:ed)?)\b/i;
/** A season that's over, in a title: "Serie A 21/22: …", "LaLiga 2018/19", "2012 Djokovic v Federer", and last year's Grand Prix. (3.4.0) */
function longAgo(t, now = Date.now()) {
  if (!/\d\d/.test(t)) return false;
  const d = new Date(now), y = d.getFullYear(), from = d.getMonth() >= 6 ? y : y - 1; // (the season on now began in this year)
  const m = /(?<![\d/.-])(?:((?:19|20)\d\d)[/–-](?:20)?(\d\d)|(\d\d)\/(\d\d)(?=\s*(?::|$|\s-\s)))(?![\d/])/.exec(t);
  if (m) {
    const a = m[1] ? +m[1] : 2000 + +m[3] - (+m[3] > 60 ? 100 : 0), b = +(m[2] || m[4]);
    if ((a + 1) % 100 === b && a <= y) return a < from;
  }
  const n = /(?<![\d/.:'-])((?:19[3-9]|20\d)\d)(?![\d/:-])/.exec(t);
  if (!n || +n[1] >= y) return false;
  return +n[1] < y - 1 || /\b(?:grand prix|gp|f1|formula (?:1|one)|motogp|nascar|indycar|wimbledon|roland.garros|(?:us|u\.s\.|french|australian) open|tour de france|olympics?|ryder cup)\b/i.test(t);
}
/** Is a listing marked as live: in its title ("Live: …"), or in what's told of it ("Live. From …", "EN DIRECTO. …")? Not "Live and exclusive on…". */
const LIVE_SAID = /^\s*(?:live|en vivo|en directo|en direct|ao vivo|em direto)\s*[.:!]/i;
const liveMark = (p) => (/^\s*(?:[Ll]ive|LIVE)\b\s*(?:[:\-–|]|[A-Z0-9])/.test(p.t || '') ? 1 : LIVE_SAID.test(p.d || '') ? 2 : 0);

// "Live: NFL Football", "NBA Basketball", "Live PL": the game itself, its two sides only in what's told of it. (3.4.0: a
// follower of a team in it wasn't told of the game on ABC, and was of each time an old one was shown again.)
const LG = '(?:nfl|nba|wnba|nhl|pwhl|ahl|mlb|mls|nwsl|ufl|cfl|xfl|nbl|ncaa|efl|pl|epl|fa cup|carabao cup|(?:english )?premier league|(?:uefa )?(?:champions|europa|conference) league|la ?liga|serie a|bundesliga|ligue 1)';
const SP = '(?:football|basketball|(?:ice )?hockey|baseball|softball|volleyball|soccer|rugby|cricket|lacrosse)';
const GAME_TITLE = new RegExp(`^(?:live\\s*:?\\s*)*(?:20\\d\\d(?:[-/]\\d\\d)?\\s+)?(?:(?:women's|men's|college|high school|thursday|sunday|monday|saturday|friday)\\s+(?:night\\s+)?)*(?:${LG}|${SP}|hockey night in canada)(?:\\s+(?:${SP}|on \\w+|games?|match(?:es)?|playoffs?))*\\s*$`, 'i');
const NAME = "((?:St\\. )?[A-Z0-9][\\w.'’&-]*(?: (?:of |de )?[A-Z0-9&][\\w.'’&-]*){0,4})";
const HOSTS = new RegExp(`^(?:The )?(?:\\d+-\\d+(?:-\\d+)? )?${NAME}(?:, [^.]{3,110},)? (hosts?|welcomes?|plays? host to|entertains?|visits?|travels? to (?:face|play|meet)|faces?(?: off against)?|takes? on|meets?|battles?|(?:is|are) (?:at home to|away to)) (?:the )?(?:\\d+-\\d+(?:-\\d+)? )?${NAME}`);
const KICKOFF = /^([^.()]{2,40}? v [^.()]{2,40}?) \((?:kick|face|tip|throw|puck|first)\b/i;
/** The two sides in what a guide tells of a game: [the home one, the other], or []. lg: its league, when one of those known team by team. */
function sidesTold(d, lg) {
  const s = String(d || '').replace(/^\s*(?:live|new|re-?air)\s*[.:\-–]\s*/i, '');
  let m = KICKOFF.exec(s), a = '', b = '';
  if (m) { const t = teamsOf(m[1]); if (t.length === 2) [a, b] = t; }
  if (!a && (m = HOSTS.exec(s))) { [a, b] = [m[1], m[3]]; if (/^(?:visit|travel|is away|are away)/i.test(m[2])) [a, b] = [b, a]; }
  if (!a) return [];
  a = a.replace(/[.,]$/, ''); b = b.replace(/[.,]$/, '');
  if (lg) { a = inLeague(lg, a); b = inLeague(lg, b); } // (known team by team: both of them, or it's something else)
  else if (!/\b(?:league|cup|championship|season|match|division|liga|serie|stadium|arena|kick)/i.test(s)) return [];
  return a && b && a !== b ? [a, b] : [];
}
/** "From Ford Field in Detroit.": the league's team that plays there, or ''. */
function homeTold(d, lg) {
  const m = lg && /^\s*(?:live\.\s*(?:live\s+)?)?from (?:the )?([^.]{3,60}?) in ([A-Z][^,.]*(?:\. [A-Z][^,.]*)?)/i.exec(String(d || ''));
  return m ? LEAGUE_TEAMS[lg].at.get(nk(m[1])) || LEAGUE_TEAMS[lg].at.get(nk(m[2])) || '' : '';
}
const LG4 = [['NFL', /\b(?:nfl|mnf|tnf|snf)\b/i], ['NBA', /\bnba\b(?! (?:summer|g.?league|2k))/i], ['NHL', /\bnhl\b/i], ['MLB', /\bmlb\b/i]];
const leagueIn = (text) => { const x = LG4.find(([, re]) => re.test(text)); return x ? x[0] : ''; };

const GAMEY = /\b(?:live|grand prix|race|qualifying|sprint|fight night|ufc \d+|main card|prelims|main event|final|semi[- ]?finals?|quarter[- ]?finals?|round \d+|stage \d+|day \d+|game \d+|practice|derby|test match|playoffs?|bowl)\b/i;

/** The two sides of a match in a programme title, or []. */
function teamsOf(title) {
  let t = String(title || '').replace(LIVE_PREFIX, '').replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // "Premier League: Arsenal v Chelsea", "UFC 310: Pantoja vs Asakura", "NFL - Chiefs @ Bills"
  const pre = /^([^:|]{2,40}?)\s*(?::|\||\s[-–]\s)\s*(.+\s(?:vs?\.?|versus|@|at|x)\s.+)$/i.exec(t);
  if (pre) t = pre[2];
  let parts = t.split(/\s+(?:vs\.?|v\.?|versus|@)\s+/i);
  if (parts.length !== 2) parts = t.split(/\s+(?:at|x)\s+/i);
  if (parts.length !== 2) return [];
  // (3.4.0: what comes after the second side without a dash: "Harbour v Ridge Premier League Matchweek 19 2026/27" had
  // seven words for a name, so it was nobody's game.)
  const side = (x) => x.replace(/\s+[-–|,:].*$/, '').replace(/(\S)\s+(?:(?:english )?premier league|prem rugby|wsl|la ?liga|serie a|bundesliga|ligue 1|(?:champions|europa|conference) league|fa cup|united cup|group [a-h]|round \d+|match ?(?:week|day) \d+|week \d+|opening week|(?:australian|french|us) open|20\d\d[/-]\d\d)\b.*$/i, '$1').replace(/^(?:mnf|tnf|snf)\s+/i, '').replace(/\s+\d+\s*$/, '').replace(/^\d+\s+/, '').trim();
  // ("Six Nations - England v France": the first side is what's nearest the "v".)
  const [a, b] = [side(parts[0].replace(/^.*\S\s+[-–|]\s+(?=\S)/, '')), side(parts[1])];
  const ok = (x) => x && x.length <= 40 && x.split(/\s+/).length <= 5 && /[a-z]/i.test(x) && !/^(?:the|a|tba|tbd|tbc)$/i.test(x);
  return ok(a) && ok(b) ? [a, b] : [];
}

/** The competition (shown name) for a programme: from the short-forms list, a specific category, or a title prefix. */
function compOf(p) {
  const raw = [p.t, p.st || '', ...[].concat(p.c || [])].join(' | '), hay = nk([sidesOff(p.t), p.st || '', ...[].concat(p.c || [])].join(' | '));
  for (const [c, re] of COMP_RE) if (re.test(hay) && !notThat(c, raw)) return COMP_SHOW.get(c);
  const cl = /\b((?:AFC|CAF|OFC|CONCACAF|(?:UEFA )?Women[’']s|Champions Hockey|Basketball) (?:Champions (?:League|Cup)|League))\b/.exec(raw);
  if (cl) return cl[1];
  const ch = /\b((?:[A-Z][\w'’]*\s+){1,4}Championship)s?\b/.exec(String(p.t || '').replace(LIVE_PREFIX, ''));
  if (ch) return ch[1];
  const SPORTWORD = /sport|football|soccer|basketball|baseball|hockey|tennis|golf|racing|motor|boxing|mma|wrestling|cricket|rugby|cycling|darts|snooker|league|cup|championship/i;
  const GENERICCAT = /^(?:sports?|sport event|sports event|live|live sport|football|soccer|other|event|events|sports? - .{0,3})$/i;
  const cat = [].concat(p.c || []).find((c) => SPORTWORD.test(c) && !GENERICCAT.test(c.trim()) && !/^(?:sports?|football|soccer|basketball|baseball|hockey|tennis|golf|cricket|rugby|boxing)$/i.test(c.trim()));
  if (cat) return cat.trim().replace(/^sports?\s*[-:]\s*/i, '');
  if (p.st && p.st.length <= 40 && !/\s(?:vs?\.?|@)\s/i.test(p.st)) return p.st;
  const m = /^([A-Z][\w .'&+]{1,30}?)\s*:\s/.exec(String(p.t || '').replace(LIVE_PREFIX, ''));
  if (m && !/^(?:live|(?:grand |semi[- ]?|quarter[- ]?)?finals?|round|game|match)$/i.test(m[1]) && !/\d/.test(m[1])) return m[1].trim();
  return '';
}

const SPORT_CAT = /sport|football|soccer|basketball|baseball|hockey|tennis|golf|racing|motor|boxing|mma|ufc|wrestling|cricket|rugby|athletic|nfl|nba|nhl|mlb|ncaa|f1\b|formula|cycling|darts|snooker|olympic/i;
const SPORT_GRP = /sport|espn|ppv|dazn|nfl|nba|nhl|mlb|tsn|bein|fox sports|sky sports|tnt sports|golf|racing|ufc|wwe|goal|event/i;
// (Remembered by the categories' text: a few hundred of them on hundreds of thousands of programmes.)
const SPORT_CATS = new Map();
function sportCats(cats) {
  let r = SPORT_CATS.get(cats);
  if (r === undefined) {
    if (/^(?:event)$/i.test(cats)) r = false;
    else if (SPORT_CAT.test(cats) || /\b(?:league|cup|championship|grand prix|liga|serie a|ligue)\b/i.test(cats)) r = true;
    else { const h = nk(cats); r = COMP_RE.some(([, re]) => re.test(h)); }
    if (SPORT_CATS.size > 20000) SPORT_CATS.clear();
    SPORT_CATS.set(cats, r);
  }
  return r;
}
/** Does a channel's guide say which of its programmes are live? (Three of them at least: one alone may be anybody's.) */
const marksLive = (progs) => { let n = 0; for (const p of progs) if ((/^\s*live\s*:/i.test(p.t || '') || LIVE_SAID.test(p.d || '')) && ++n >= 3) return true; return false; };
/** Is this programme sport? (Categories first; with none, a sports channel and a match-like title.) */
function isSport(p, it) {
  const cats = [].concat(p.c || []).join(' | ');
  if (cats) return sportCats(cats);
  return SPORT_GRP.test(`${it.g || ''} ${it.n || ''}`) && (/\s(?:vs?\.?|@|at)\s/i.test(` ${p.t} `) || GAMEY.test(p.t));
}

// The same game on several channels: the same two teams starting within half an hour of each other (listings and
// event channels' names rarely agree to the minute), or the same title at the same quarter hour.
const gameId = (keys, t, s) => (keys ? keys.slice().sort().join('~') + '|' + Math.round(s / 3600e3) : nk(t) + '|' + Math.round(s / 900e3));
function findGame(map, id, s) {
  const g = map.get(id);
  if (g || id.indexOf('~') < 0) return g;
  // (A game at 19:45 and one at 20:10 round to different hours: look at the hour either side too.)
  const [pair, h] = id.split('|');
  for (const d of [-1, 1]) { const o = map.get(pair + '|' + (+h + d)); if (o && Math.abs(o.s - s) <= 60 * 60e3) return o; } // (an hour: one channel begins with the talk before it)
  return null;
}
const HD = /\b(?:HD|FHD|UHD|4K|1080p?|720p)\b/i;

/**
 * The index: games (matches, fights, races…) in the next few days, each with every channel that shows it, plus the
 * teams and competitions seen (for suggestions). Built in slices.
 */
class SportsIndex {
  constructor() {
    this.games = [];
    this.teams = new Map(); // key → { n, c }
    this.comps = new Map();
    this.version = 0;
    this.builtAt = 0;
    this._match = new Map(); // follow key → Set of team keys (for this version)
    this.first = new Map(); // two sides, the home one first → when they were first seen to play (kept by routes-p8.js)
    this.real = new Map(); // two sides → when they really play, as far as is known
    this.of = null;
    this.summary = new WeakSet(); // programmes that are about a game, or an old one: not it
  }

  /**
   * What a listing is, as a game: { tm (its two sides, as written), home (only the one it's at is known), lg, hay, not,
   * live (1 marked so, 0 nobody says), t (a name made from its sides, when its title hasn't them) }, or null.
   * sports: the channel's name or category says sport. (3.4.0: apart from build, worked out once for each programme.)
   */
  _about(p, it, sports, now) {
    const t = p.t, cats = [].concat(p.c || []).join(' | '), game = GAME_TITLE.test(t);
    const sport = cats ? sportCats(cats) : sports && (/\s(?:vs?\.?|@|at)\s/i.test(` ${t} `) || GAMEY.test(t));
    if (!sport && !game && !(it.rn && /event/i.test(cats))) return null;
    if (NOT_A_GAME.test(t) || (!it.rn && longAgo(t, now))) { this.summary.add(p.o || p); return null; }
    const mark = it.rn ? 1 : liveMark(p), said = mark === 2;
    let tm = teamsOf(t), name = '', home = '';
    const lw = leagueIn(`${t} ${p.st || ''} ${cats} ${it.rn ? `${it.n} ${it.g || ''}` : ''}`);
    // (The two sides in forty minutes, or an evening of fights or a football game in one hour: that's a summary of it.)
    if (!mark && p.e - p.s < (lw === 'NFL' ? 110 : lw ? 100 : /\bufc\b/i.test(t) ? 110 : /premier league|la ?liga|serie a|bundesliga|ligue 1|champions league/i.test(t) ? 80 : 45) * 60e3) { this.summary.add(p.o || p); return null; }
    if (tm.length !== 2 && p.st && (game || sport)) { tm = teamsOf(p.st); if (tm.length === 2) name = p.st; }
    if (tm.length !== 2 && game && p.d) {
      const lt = lw || ((/\b(NBA|NFL|NHL|MLB)\b/.exec(p.d) || [])[1] || '');
      tm = sidesTold(p.d, lt);
      if (tm.length === 2) { if (lt) tm.reverse(); name = tm.join(lt ? ' @ ' : ' vs '); } else home = homeTold(p.d, lt); // (the sides in the order of the name, whoever's at home)
    }
    if (tm.length !== 2 && !home) {
      // (Neither two sides nor a word like "race" or "final", on an ordinary channel: not a game, whatever its competition.)
      if (!it.rn && (!sport || !GAMEY.test(t)) && !mark) return null;
      if (!it.rn && !sport && !game) return null;
    }
    const first = game && p.d ? ' ' + String(p.d).split(/(?:[.!?])\s+(?=[A-Z])/)[0].slice(0, 200) : '';
    const about = { t: t + (first ? ' |' + first : ''), st: p.st, c: p.c };
    let lg = compOf(game ? about : p) || (it.rn ? compOf({ t: `${it.n}` }) : '');
    if (lg && it.rn && lg === it.n) lg = '';
    if (!lg && lw) lg = lw;
    if (tm.length !== 2 && !home && !lg) return null;
    const hay = nk([t, p.st || '', cats, first, it.rn && lw ? lw : ''].join(' '));
    const plain = () => hay;
    if (tm.length === 2) tm = tm.map((x) => (lw && inLeague(lw, x)) || fullTeam(x, plain));
    // ("NBA 26/27: DAL v MIA": in full.)
    if (!name && tm.length === 2 && teamsOf(t).every((x) => /^[A-Z]{2,3}$/.test(x))) { const w = teamsOf(t); if (w.every((x, i) => x !== tm[i])) name = `${tm[0]} vs ${tm[1]}`; }
    const raw = about.t + ' | ' + (p.st || '') + ' | ' + cats, not = Object.keys(NOT_THAT).filter((c) => (' ' + hay + ' ').includes(' ' + c + ' ') && notThat(c, raw));
    const keys = tm.length === 2 ? tm.map((x) => teamCanon(nk(x))).filter(Boolean) : [];
    const wk = /\b(?:match ?(?:week|day)|week|md ?|gw ?)\s*(\d{1,2})\b/i.exec(`${t} ${p.st || ''}`), no = /\bufc (\d{3})\b/i.exec(t);
    return { tm, keys, home, lg, hay, not, live: mark ? 1 : 0, said, t: name, two: keys.length === 2, wk: wk ? +wk[1] : 0, no: no ? +no[1] : 0 };
  }

  /** A generator: yields now and then so the server keeps answering. channels: [{ it, list(from, to) }] */
  *build(channels, now = Date.now(), hours = 72) {
    const games = new Map();
    const teams = new Map(), comps = new Map();
    const shown = new Map(); // team key → { written form → count }
    const abouts = [new Map(), new Map()]; // a programme → what it is as a game (on a sports channel; on another)
    const found = [], fam = new Map(); // (fam: the first word of channels' names → on how many a guide says "Live." of what is)
    const word = (it) => (/^[a-z]{5,}/.exec(nk(it.n)) || [''])[0];
    let n = 0;
    for (const { it, list } of channels) {
      if ((++n & 15) === 0) yield;
      // (From a day and a half back: what was on then is on again today, as an old one. 3.4.0)
      const progs = list(now - 36 * 3600e3, now + hours * 3600e3);
      // (3.2.0: a guide that marks its live games — "Live: College Football" — shows an old one again where it doesn't.)
      const marks = !it.rn && marksLive(progs), sports = SPORT_GRP.test(`${it.g || ''} ${it.n || ''}`), memo = abouts[sports ? 1 : 0];
      let said = false;
      for (const p of progs) {
        if (!p.t) continue;
        const p0 = p.o || p; // (o: the guide's own, of one on a channel shown some hours shifted)
        let a = it.rn ? this._about(p, it, sports, now) : memo.get(p0);
        if (a === undefined) memo.set(p0, (a = this._about(p, it, sports, now)));
        if (!a || (p.e <= now && !a.two)) continue;
        if (a.said) said = true;
        found.push({ it, p, a, live: it.late ? 0 : a.live || (marks ? -1 : 0) }); // (late: a western feed or a "+1" says "Live" hours after)
      }
      if (said) { const w = word(it), f = fam.get(w) || new Set(); fam.set(w, f.add(it.epg || it.k)); }
    }
    // A game's place among those found: put with the same one on another channel, or a new one.
    const addTo = (f, keys, id) => {
      const { it, p, a } = f;
      let g = findGame(games, id, p.s);
      if (!g) {
        g = { id, s: p.s, e: p.e, t: a.t || p.t, full: !!a.t, lg: a.lg || '', tm: keys, ks: [], hay: a.hay, lv: 0, own: new Set(), at: null };
        if (p.st && p.st !== a.t) g.st = p.st;
        if (a.not.length) g.not = a.not;
        games.set(id, g);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i], w = a.tm[i] || a.home;
          const tt = teams.get(k) || { n: '', c: 0 };
          tt.c++;
          teams.set(k, tt);
          const f2 = shown.get(k) || new Map();
          f2.set(w, (f2.get(w) || 0) + 1);
          shown.set(k, f2);
        }
        if (a.lg) { const ck = compCanon(nk(a.lg)); const cc = comps.get(ck) || { n: COMP_SHOW.get(ck) || a.lg, c: 0 }; cc.c++; comps.set(ck, cc); }
      }
      // (When each channel has it, where that's another time than the game's: what's said of it goes by the channel. 3.4.0)
      if (g.ks.length < 40 && !g.ks.includes(it.k)) { g.ks.push(it.k); if (p.s !== g.s || p.e !== g.e) (g.at = g.at || {})[it.k] = [p.s, p.e]; }
      g.own.add(word(it) || it.k);
      if (a.t && !g.full) { g.t = a.t; g.full = true; } // ("MNF Giants at Lions": as the guide has them in full)
      // (2, sure: marked as live in a guide, or a name that gives the day and the time's zone.)
      if (f.live > 0) g.lv = Math.max(g.lv, p.uz || p.ud ? 1 : 2);
      if (p.e > g.e) g.e = p.e;
      return g;
    };
    const olds = [];
    // (The round being played, by what's sure of a competition; of the UFC, its last number: what's before that is old. 3.4.0)
    const week = new Map(), top = new Map(); // (top: the last round of it there is in the guide)
    let ufc = 0;
    for (const f of found) {
      if (f.a.wk && f.a.lg && f.a.wk > (top.get(f.a.lg) || 0)) top.set(f.a.lg, f.a.wk);
      if (f.a.wk && f.live > 0 && !f.p.uz && f.a.lg) { const w = week.get(f.a.lg); if (!w || f.a.wk < w) week.set(f.a.lg, f.a.wk); }
      if (f.a.no > ufc) ufc = f.a.no;
    }
    const plays = new Map(); // (one without two sides, by its name: "Harbour Grand Prix" at ten, at eleven and at five is on once)
    n = 0;
    for (const f of found) {
      if ((++n & 255) === 0) yield;
      const { it, p, a } = f;
      if (!f.live && !it.rn && p.d && (fam.get(word(it)) || '').size >= 2) f.live = -1; // ("Live. From …" is said on the channels beside it, not here)
      if (f.live === 0 && ((a.wk && (a.wk < (week.get(a.lg) || 0) || a.wk < top.get(a.lg) - 2)) || (a.no && a.no < ufc - 1))) f.live = -1;
      if (!a.two && a.home) continue; // (below, when the games with both sides are there)
      if (f.live < 0) { if (a.two) olds.push(f); continue; }
      if (!a.two && !f.live) { const k = nk(p.t), l = plays.get(k); if (l === undefined || p.s < l) plays.set(k, p.s); }
      f.g = addTo(f, a.keys, gameId(a.two ? a.keys : null, p.t, p.s));
    }
    // (One with only its home side known: the game of that team at that time, when another channel says who's playing.)
    const at = new Map();
    for (const g of games.values()) if (g.tm.length === 2) for (const k of g.tm) { const l = at.get(k); if (l) l.push(g); else at.set(k, [g]); }
    for (const f of found) {
      if (f.a.two || !f.a.home || f.live < 0) continue;
      const k = nk(f.a.home), g = (at.get(k) || []).find((x) => Math.abs(x.s - f.p.s) <= 3600e3 && (!/\s(?:@|at)\s/i.test(x.t) || x.tm[1] === k)); // (not one they're away at, by a name from another day)
      if (g) { if (g.ks.length < 40 && !g.ks.includes(f.it.k)) { g.ks.push(f.it.k); (g.at = g.at || {})[f.it.k] = [f.p.s, f.p.e]; } if (f.live > 0) g.lv = 2; f.home = g; continue; }
      f.a.t = f.a.t || `${f.a.lg || f.p.t.replace(LIVE_PREFIX, '')}: ${f.a.home}`;
      f.home = addTo(f, [k], k + '~|' + Math.round(f.p.s / 3600e3));
    }
    // "Bills" and "Buffalo Bills" in the same guide: one team (when the nickname points at only one full name), and
    // the same game on two channels written both ways becomes one game.
    const full = new Map();
    for (const k of teams.keys()) {
      const w = k.split(' ');
      if (w.length < 2) continue;
      const nick = w[w.length - 1];
      if (nick.length < 4 || GENERIC.has(nick) || !teams.has(nick)) continue;
      full.set(nick, full.has(nick) && full.get(nick) !== k ? null : k);
    }
    for (const [nick, k] of full) {
      if (!k) continue;
      const a = teams.get(nick), b = teams.get(k);
      b.c += a.c;
      teams.delete(nick);
      for (const [w, c] of shown.get(nick) || []) { const f = shown.get(k); f.set(w, c * 0.5 + (f.get(w) || 0)); } // (the full name wins)
    }
    if (full.size) {
      const merged = new Map();
      for (const g of games.values()) {
        if (g.tm.length === 2) {
          g.tm = g.tm.map((k) => full.get(k) || k);
          g.id = gameId(g.tm, g.t, g.s);
        }
        const m = findGame(merged, g.id, g.s);
        if (!m) { merged.set(g.id, g); continue; }
        for (const k of g.ks) if (!m.ks.includes(k) && m.ks.length < 40) { m.ks.push(k); if (g.s !== m.s || (g.at && g.at[k])) (m.at = m.at || {})[k] = (g.at && g.at[k]) || [g.s, g.e]; }
        m.lv = Math.max(m.lv, g.lv); for (const w of g.own) m.own.add(w);
        if (g.not) m.not = [...new Set([...(m.not || []), ...g.not])];
        if (g.e > m.e) m.e = g.e;
        if (!m.lg && g.lg) m.lg = g.lg;
        if (g.full === m.full ? g.t.length > m.t.length : g.full) { m.t = g.t; m.full = g.full; }
        m.hay += ' ' + g.hay;
      }
      games.clear();
      for (const [id, g] of merged) games.set(id, g);
    }
    // Each team's name as shown: the short-forms list's, or the way it's written most often.
    for (const [k, tt] of teams) {
      if (TEAM_SHOW.has(k)) { tt.n = TEAM_SHOW.get(k); continue; }
      let best = '', bn = -1;
      for (const [w, c] of shown.get(k) || []) if (c > bn || (c === bn && w.length > best.length)) { best = w; bn = c; }
      tt.n = best;
    }
    // Of one pair of sides, which is the game, and which an old one shown again? (3.4.0: a follower of a club had its game
    // of last week eight times a day, each with a reminder.)
    const pairOf = (ks) => ks.map((k) => full.get(k) || k).sort().join('~');
    const pairs = new Map(), real = new Map(), out = [];
    for (const g of games.values()) { if (g.tm.length !== 2) { const l = g.lv ? undefined : plays.get(nk(g.t)); if (g.e > now && (l === undefined || g.s - l < 3600e3)) out.push(g); continue; } const k = pairOf(g.tm), l = pairs.get(k); if (l) l.push(g); else pairs.set(k, [g]); }
    for (const f of olds) { const k = pairOf(f.a.keys); if (!pairs.has(k)) pairs.set(k, []); }
    for (const [k, l] of pairs) {
      const keep = this._real(l.sort((a, b) => a.s - b.s), now);
      real.set(k, [...new Set(keep.flatMap((g) => [g.s, ...Object.values(g.at || {}).map((x) => x[0])]))]); // (on each of its channels)
      for (const g of keep) if (g.e > now) out.push(g);
    }
    for (const [k, t] of this.first) if (now - t > 14 * 864e5 || t - now > 14 * 864e5) this.first.delete(k);
    // (For whoever has a programme in hand: is it an old one, and what is it called in full. See repeat().)
    const of = new WeakMap();
    for (const f of found) {
      if (f.a.two) of.set(f.p.o || f.p, { k: pairOf(f.a.keys), t: f.a.t });
      else if (f.home) of.set(f.p.o || f.p, { k: f.home.tm.length === 2 ? pairOf(f.home.tm) : '', t: f.home.t });
    }
    for (const g of out) { delete g.own; delete g.full; if (!g.at) delete g.at; }
    this.real = real;
    this.of = of;
    this.games = out.sort((a, b) => a.s - b.s);
    this.teams = teams;
    this.comps = comps;
    this.version++;
    this.builtAt = now;
    this._match = new Map();
    return this;
  }

  /** The games of one pair of sides, in order: the ones that are it, not the same shown again. */
  _real(l, now) {
    if (!l.length) return l;
    const text = l.map((g) => g.hay).join(' '), H = 3600e3;
    let keep = l.filter((g) => g.lv === 2), by = 2;
    // (A name with a time of its own but no zone is that time somewhere: with one that's sure, its channel has that one.)
    for (const g of l) { const to = g.lv === 1 && keep.find((x) => Math.abs(x.s - g.s) <= 14 * H); if (to) for (const c of g.ks) if (!to.ks.includes(c) && to.ks.length < 40) { to.ks.push(c); (to.at = to.at || {})[c] = [to.s, to.e]; } }
    if (!keep.length) { keep = l.filter((g) => g.lv === 1); by = 1; }
    // (When they last played, as far as is known, and only if that has been: one put back wasn't played before it. By who's at
    // home: the second leg isn't the first one again.)
    const key = (g) => (/\s(?:@|at)\s/i.test(g.t) ? [g.tm[1], g.tm[0]] : g.tm).join('~');
    const past = (g) => { const t = this.first.get(key(g)); return t !== undefined && t < now ? t : undefined; };
    // ("8:15 PM Harbour @ Ridge" with no day, and they played yesterday: the name is yesterday's.)
    if (by === 1 && !/\b(?:mlb|baseball|cricket)\b/.test(text)) { const on = keep.filter((g) => { const was = past(g); return was === undefined || g.s - was < 6 * H || g.s - was > 3 * 24 * H; }); if (keep.length && !on.length) return on; keep = on; }
    if (!keep.length) {
      by = 0;
      // Nobody says: the one on most stations at once, else the first there was. Another within days is it again, but
      // for teams that do play each other every other day (and in baseball and cricket, day after day).
      const daily = /\b(?:mlb|baseball|softball|cricket|test|day \d)\b/.test(text), often = /\b(?:nba|basketball|nhl|hockey|game \d)\b/.test(text) || l.some((g) => /\s(?:@|at)\s/.test(g.t));
      const gap = daily ? 17 * H : often ? 40 * H : 12 * 24 * H;
      const top = l.slice().sort((a, b) => b.own.size - a.own.size || a.s - b.s)[0];
      let last = null;
      for (const g of daily ? l : [top.own.size > 1 ? top : l[0]]) {
        const was = past(g);
        if (was !== undefined && was < g.s - 1.5 * H && g.s - was <= gap) continue;
        if (last === null || g.s - last > gap) { keep.push(g); last = g.s; }
      }
    }
    // (One channel from the talk an hour and more before it, another from its start: one game.)
    for (let i = keep.length - 1; i > 0; i--) {
      const a = keep[i - 1], b = keep[i];
      if (b.s - a.s > 2.5 * H || b.s > a.e - 0.5 * H) continue;
      for (const c of b.ks) if (!a.ks.includes(c) && a.ks.length < 40) { a.ks.push(c); (a.at = a.at || {})[c] = SportsIndex.on(b, c); }
      if (b.full && !a.full) { a.t = b.t; a.full = true; }
      a.e = Math.max(a.e, b.e); a.lg = a.lg || b.lg;
      keep.splice(i, 1);
    }
    for (const g of keep) { const k1 = key(g), t = this.first.get(k1); if (t !== g.s && (by || t === undefined || t > now || g.s - t > 12 * 24 * H || g.s < t)) { this.firstNew = true; this.first.set(k1, g.s); } }
    return keep;
  }
  /** Is this programme, starting at s, a game that was on before (an old one shown again)? */
  repeat(p, s) {
    const o = this.of && this.of.get(p), l = o && this.real.get(o.k);
    if (this.summary.has(p)) return true;
    return !!l && !l.some((x) => Math.abs(x - s) <= 3600e3);
  }
  /** Has the index looked at this programme as a game? */
  knows(p) { return !!(this.of && this.of.has(p)) || this.summary.has(p); }
  /** The two sides of a programme's game, as one key, or ''. */
  pairOf(p) { const o = this.of && this.of.get(p); return (o && o.k) || ''; }
  /** "New York Giants @ Detroit Lions" for a programme called "Live: NFL Football", or ''. */
  nameOf(p) { const o = this.of && this.of.get(p); return (o && o.t) || ''; }
  /** When a channel has a game: [start, end]. */
  static on(g, k) { return (g.at && g.at[k]) || [g.s, g.e]; }

  /** The team keys in the index a followed team means (worked out once per index version). */
  teamKeys(name) {
    const f = nk(name);
    let set = this._match.get(f);
    if (!set) {
      set = new Set();
      for (const k of this.teams.keys()) if (sameTeam(f, k)) set.add(k);
      if (this._match.size >= 5000) this._match.clear(); // (any title can be asked about: don't keep them all)
      this._match.set(f, set);
    }
    return set;
  }

  /**
   * Games involving what a profile follows: [{ g, why }] (live and future, soonest first).
   * follows: { teams: [names], comps: [names] }; teamsOnly: leave out games matched only by competition.
   */
  matching(follows, { now = Date.now(), teamsOnly = false, until = Infinity } = {}) {
    const teamSets = (follows.teams || []).map((n) => [n, this.teamKeys(n)]);
    const compKeys = teamsOnly ? [] : (follows.comps || []).map((n) => [n, nk(n)]);
    const out = [];
    for (const g of this.games) {
      if (g.e <= now || g.s > until) continue;
      let why = '';
      // (Said as they follow it, unless that was a typo or a short form: "Arsnal" shows as the guide's "Arsenal".)
      for (const [n, set] of teamSets) {
        const k = g.tm.find((x) => set.has(x));
        if (!k) continue;
        const f = ' ' + nk(n) + ' ', t = ' ' + k + ' ';
        why = f.includes(t) || t.includes(f) ? n : (this.teams.get(k) || {}).n || n;
        break;
      }
      const byTeam = !!why;
      if (!why) for (const [n, k] of compKeys) if (sameComp(k, g)) { why = n; break; }
      if (why) out.push({ g, why, team: byTeam });
    }
    return out;
  }

  /**
   * The team or competition a search names, as something to follow: { teams, comps, sure }, or null. Its name or short
   * form exactly (sure), or a word of it: "giants" is the New York Giants; not the start of a word, or "giant" would be too.
   */
  named(q) {
    const nq = nk(q);
    if (nq.length < 3) return null;
    const tc = teamCanon(nq), cc = compCanon(nq), has = ` ${nq} `;
    let team = null, comp = null, sure = false;
    for (const [k, c] of this.comps) if (k === cc || nk(c.n) === nq) { comp = c.n; sure = true; break; }
    if (!comp) for (const [k, t] of this.teams) {
      const exact = k === tc || nk(t.n) === nq;
      if (!exact && !(nq.length >= 4 && (` ${k} `.includes(has) || ` ${nk(t.n)} `.includes(has)))) continue;
      if (!team || (exact && !sure) || (exact === sure && t.c > team.c)) { team = t; sure = exact; }
      if (exact && k === tc) break;
    }
    return comp || team ? { teams: team ? [team.n] : [], comps: comp ? [comp] : [], sure } : null;
  }

  /** Suggestions as someone types: teams and competitions from the guide. [{ n, kind, c }] */
  suggest(q, limit = 12) {
    const nq = nk(q);
    const out = [];
    // (Nothing typed: competitions and teams most people have heard of first, 3.2.0. By games alone it was "Germany U20".)
    const heard = (key, name) => (TEAM_SHOW.has(key) || COMP_SHOW.has(key) ? 3 : /\bu-?\d\d\b|\bwomen\b|\bw$/i.test(name) ? 1 : 2);
    const score = (key, name) => {
      if (!nq) return heard(key, name);
      const nn = nk(name);
      if (nn === nq || key === teamCanon(nq) || key === compCanon(nq)) return 5;
      if (nn.startsWith(nq) || nn.split(' ').some((w) => w.startsWith(nq))) return 4;
      if (nq.length >= 3 && nn.includes(nq)) return 3;
      if (nq.length >= 4 && (sameTeam(nq, key) || nn.split(' ').some((w) => w.length >= 4 && typoOk(w, nq)) || typoOk(nn, nq))) return 2;
      return 0;
    };
    for (const [k, t] of this.teams) { const s = score(k, t.n); if (s) out.push({ n: t.n, kind: 'team', c: t.c, s }); }
    for (const [k, c] of this.comps) { const s = score(k, c.n); if (s) out.push({ n: c.n, kind: 'comp', c: c.c, s }); }
    // Typed a known short form whose team isn't on right now: still offer the full name.
    if (nq && TEAM_CANON.has(nq) && !out.some((x) => x.s === 5 && x.kind === 'team')) out.push({ n: TEAM_SHOW.get(TEAM_CANON.get(nq)), kind: 'team', c: 0, s: 5 });
    if (nq && COMP_CANON.has(nq) && !out.some((x) => x.s === 5 && x.kind === 'comp')) out.push({ n: COMP_SHOW.get(COMP_CANON.get(nq)), kind: 'comp', c: 0, s: 5 });
    out.sort((a, b) => b.s - a.s || b.c - a.c || a.n.localeCompare(b.n));
    return out.slice(0, limit).map(({ n, kind, c }) => ({ n, kind, c }));
  }
}

/** A programme's teams and competition, as names to follow (the shown forms). */
function aboutProgramme(p) {
  const hay = () => nk([p.t, p.st || '', ...[].concat(p.c || [])].join(' '));
  const teams = teamsOf(p.t).map((x) => { x = fullTeam(x, hay); const k = teamCanon(nk(x)); return TEAM_SHOW.get(k) || x; });
  const lg = compOf(p);
  return { teams, comp: lg ? COMP_SHOW.get(compCanon(nk(lg))) || lg : '' };
}

module.exports = { longAgo, sidesTold, homeTold, liveMark, marksLive, nk, teamsOf, compOf, isSport, sameTeam, sameComp, dist, SportsIndex, aboutProgramme, HD, teamCanon, compCanon };
