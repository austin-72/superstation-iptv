'use strict';
/**
 * Event / pay-per-view channels: providers put the event and its start time in the channel's name, and give no guide.
 *
 *   "USA | PPV 03: UFC 310: Pantoja vs Asakura (Sat 7 Dec 22:00 ET)"  → PPV 03 (USA), "UFC 310: Pantoja vs Asakura", Sat 7 Dec 22:00 New York time
 *   "NFL 05 | Bills vs Chiefs @ 8:20 PM ET"                           → NFL 05, "Bills vs Chiefs", the next 20:20 New York time
 *   "EVENT 12 - 2026-11-02 19:45 Arsenal v Chelsea"                   → EVENT 12, "Arsenal v Chelsea", 2 Nov 2026 19:45 (the list's time zone)
 *   "ESPN+ 14: NCAAF | Texas vs Michigan 11/02 3:30PM EST"            → ESPN+ 14, "Texas vs Michigan" (NCAAF), 2 Nov 15:30 New York time
 *   "DAZN 4 - NO EVENT STREAMING"                                    → DAZN 4, no event right now
 *
 * parseEventName() reads one name; EventGuide turns the parsed channels into guide listings (3 hours long, or until
 * the next event on that channel), linked to the channel like any guide (see lib/epg.js `setVirtual`).
 * Times without a zone use the list's own time zone (Xtream Codes `server_info.timezone`), then the server's.
 */

const DEFAULT_LEN = 3 * 3600e3;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const WEEKDAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
// Zones as providers write them. US and central-European abbreviations mean "the time on the clocks there" (providers
// write EST all year), so they follow daylight saving; GMT, UTC and BST are fixed; UK means London time.
const ZONES = {
  ET: 'America/New_York', EST: 'America/New_York', EDT: 'America/New_York', EASTERN: 'America/New_York',
  CT: 'America/Chicago', CST: 'America/Chicago', CDT: 'America/Chicago', CENTRAL: 'America/Chicago',
  MT: 'America/Denver', MST: 'America/Denver', MDT: 'America/Denver',
  PT: 'America/Los_Angeles', PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles', PACIFIC: 'America/Los_Angeles',
  UK: 'Europe/London', CET: 'Europe/Paris', CEST: 'Europe/Paris', WET: 'Europe/Lisbon', WEST: 'Europe/Lisbon', EET: 'Europe/Athens', EEST: 'Europe/Athens',
  AEST: 'Australia/Sydney', AEDT: 'Australia/Sydney',
  GMT: 0, UTC: 0, Z: 0, BST: 60,
};
const ZONE_WORDS = Object.keys(ZONES).filter((z) => z !== 'Z').sort((a, b) => b.length - a.length).join('|');

// Words that make a numbered channel an event channel even with nothing else in its name.
const EVENTISH = /\b(?:ppv|pay[- ]?per[- ]?view|events?|live ?events?|match ?(?:day|centre|center)?|game ?(?:day|pass)?|fight ?(?:night|pass)?|extra|pass|box ?office|ticket|sunday ticket|league ?pass|center ?ice|extra ?innings|espn\+|dazn|flo ?\w*|peacock|paramount\+?|prime|fubo|nfl|nba|nhl|mlb|mls|wnba|ncaa[fb]?|ufc|wwe|aew|pfl|bkfc|boxing|f1|motogp|nascar|indycar|epl|efl|ucl|uel|uecl|liga|serie a|bundesliga|ligue|tsn\+?|sn ?now|b1g\+?|sec\+?|acc ?(?:n|network)?x?|big ?ten|stan|optus|kayo|viaplay|ziggo|sky ?go|now ?tv|bein|setanta|canal\+|movistar|eleven|arena|sport ?tv|sports?|soccer|football|hockey|baseball|basketball|tennis|golf|cricket|rugby|darts|snooker|racing|motorsport)\b/i;
const NO_EVENT = /\b(?:events? only|only (?:on|for|during) events?|no (?:live )?(?:events?|games?|matche?s?|fights?|streams?)(?: (?:on|now|right now|today|tonight|streaming|scheduled|currently|at the moment|available|live))*|nothing (?:on|scheduled|streaming)|off[ -]?air|(?:stream |channel )?offline|stand ?by|waiting for (?:the )?(?:next )?event|currently empty|no programming)\b/i;
const ENDED = /^(?:end(?:ed)?|finished|over|full ?time|ft|replay)$/i;
const LIVE_WORD = /^(?:live(?: now)?|on air|now|in progress|🔴)$/i;
const NEXT_WORD = /^(?:next|soon|upcoming|coming up|later)$/i;
const FILLER = /^(?:hd|fhd|uhd|sd|4k|8k|[\u1d2c-\u1d6a\u2070-\u209f]+|\d+k exclusive|exclusive|all|vip|backup|bk ?\d?|multi|raw|60fps|50fps|eng|english|en|us|usa|uk|ca|tba|tbd|tbc|starts?|start time|kick[- ]?off|ko|from|at|on|time)$/i;
const SPORTY = /\b(?:vs?\.?|versus|@|at)\b|\b(?:ppv|ufc|wwe|aew|pfl|boxing|fight|bout|nfl|nba|nhl|mlb|mls|wnba|ncaa[fb]?|college|football|soccer|hockey|baseball|basketball|tennis|golf|cricket|rugby|darts|snooker|racing|grand prix|f1|formula|motogp|nascar|indycar|premier league|champions league|europa|la ?liga|serie a|bundesliga|ligue 1|cup|derby|final|playoffs?|match|game ?\d|round|qualifying|race|tour|open|championship|olympic)\b/i;

// A service's own name beside its channel's ("Setanta | Event 11", "HBO Max UK | Event 1"): nothing's on. (3.4.0: 1,500 empty
// channels — these, and a thousand called "FLO SPORTS 704 [EVENT ONLY]" — were listed as if something was.)
const BRAND = /^(?:(?:setanta|clubber|tnt|triller|national league|hbo max|max|dazn|espn\+?|peacock|paramount\+?|prime(?: video)?|amazon(?: prime)?(?: video)?|apple|viaplay|fubo|flo|bein|sky|eurosport|discovery\+?|netflix|stan|optus|kayo|premier|virgin|vix\+?|tsn\+?|sportsnet|now|ufc|wwe|aew)(?: (?:tv|sports?|plus|\+))*|(?!(?:.* )?(?:vs?|at) )[a-z][\w&]*(?: [a-z][\w&]*){0,2} ?(?:tv|plus|max|\+|races)|monomax)(?: (?:uk|us|usa|ie|ca|au|nz))?$/i;
const NUMBERED = /^(?:live )?(?:events?|ppv|match|game|fight)\s*[#-]?\s*\d{1,3}$/i; // no name of its own
// American and Canadian leagues: a time without a zone in the name of one of their channels is New York's, whatever the
// provider's clock says. (3.4.0: "NFL Game Pass 1 : Harbour City @ Millbrook 8:20 PM" was five hours early, and so was its reminder.)
const LEAGUE = /^(?:NFL|NBA|WNBA|NHL|MLB|MILB|MLS|NWSL|NCAA\w*|AHL|ECHL|OHL|WHL|QMJHL|USHL|PWHL|CFL|UFL|XFL|NLL|PLL|CBB|CFB|B1G\+?|BIG ?(?:TEN|10)|SEC\+?|ACC\w{0,2}|ESPN\+?)(?![\w&])/;

/** The local clock (year, month, day, hours, minutes, weekday) somewhere at time t. zone: IANA name or fixed minutes. */
const fmtCache = new Map();
function partsAt(t, zone) {
  const d = new Date(t + offsetAt(t, zone) * 60e3);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() };
}
function zoneParts(t, zone) {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    fmtCache.set(zone, f);
  }
  const o = {};
  for (const p of f.formatToParts(new Date(t))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
}
/**
 * Minutes a zone is ahead of UTC at time t. (Remembered by the quarter hour — clocks change on one — as asking the
 * system for a zone's time is slow: three times for each event channel, every 15 minutes and after each build, held
 * the server up for a third of a second.)
 */
const offsets = new Map();
function offsetAt(t, zone) {
  if (typeof zone === 'number') return zone;
  const k = zone + Math.floor(t / 900e3);
  let o = offsets.get(k);
  if (o === undefined) { if (offsets.size > 20000) offsets.clear(); offsets.set(k, (o = offsetOf(t, zone))); }
  return o;
}
function offsetOf(t, zone) {
  const p = zoneParts(t, zone);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s || 0) - Math.floor(t / 1000) * 1000) / 60e3);
}
/** The moment a local clock time happens in a zone. */
function zonedTime(y, mo, d, h, mi, zone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const o1 = offsetAt(guess, zone);
  let t = guess - o1 * 60e3;
  const o2 = offsetAt(t, zone);
  if (o2 !== o1) t = guess - o2 * 60e3;
  return t;
}
/**
 * A usable zone: an IANA name the system knows, fixed minutes, or null. (3.0.12: remembered. Asking the system whether it
 * knows a zone is as slow as asking it the time there, and it was asked for every event channel, every 15 minutes.)
 */
const zonesKnown = new Map();
function checkZone(z) {
  if (typeof z !== 'string') return zoneChecked(z);
  let r = zonesKnown.get(z);
  if (r === undefined) { if (zonesKnown.size >= 2000) zonesKnown.clear(); zonesKnown.set(z, (r = zoneChecked(z))); }
  return r;
}
function zoneChecked(z) {
  if (typeof z === 'number' && Number.isFinite(z)) return z;
  if (!z || typeof z !== 'string') return null;
  if (/^utc$|^gmt$|^z$/i.test(z)) return 0;
  const m = /^(?:utc|gmt)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(z.trim());
  if (m) return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0));
  try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } catch { return null; }
}
// (3.0.9: as it is now, not as it was when this file was read: the admin's time zone (Admin → Settings) is put in place
// after that — in Docker the clock is UTC until then — so a playlist's "UFC 310 20:00" was hours out.)
let zoneIs = null, zoneTz;
const serverZone = () => {
  if (zoneIs === null || zoneTz !== process.env.TZ) { zoneTz = process.env.TZ; try { zoneIs = Intl.DateTimeFormat().resolvedOptions().timeZone || 0; } catch { zoneIs = 0; } }
  return zoneIs;
};
const american = (z) => typeof z === 'string' && /^America\//.test(z);

// ------------------------------------------------------------------ date and time pieces
// Each finder returns { i, len, ...fields } for the first match in s (or null). They're tried on what's left after
// earlier pieces are cut out, so "2026-11-02 19:45" doesn't also read as a time "02 19".
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?(?![a-z])';
const ZONE_AT = new RegExp(`^\\s*[(\\[]?\\s*(?:(GMT|UTC)\\s*([+-])\\s*(\\d{1,2})(?::?(\\d{2}))?|([+-])(\\d{2}):?(\\d{2})|(Z)|(${ZONE_WORDS})(?:\\s*time)?)(?![\\w])\\s*[)\\]]?`);
const RX = {
  // 2026-11-02, 2026/11/02, 2026.11.02, 20261102 (with T or a space before an optional time)
  iso: /(?<![\d:])(20\d{2})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)|(?<!\d)(20\d{2})(\d{2})(\d{2})(?=T\d|\s|$)/,
  // 02/11/2026, 11/02/26, 02.11.2026, 02-11-2026, 11/02, 02.11 (two-part dots only next to a time)
  dmy: /(?<![\d:.,])(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d:]|\.\d)/,
  // 7 Dec, 7th December 2026, 07-Dec-2026, Dec 7, December 7th, 2026, Dec. 7
  dMon: new RegExp(`(?<![\\w])(\\d{1,2})(?:st|nd|rd|th)?[\\s-]*${MON}(?:[\\s-]*(20\\d{2}|\\d{2}(?![\\d:])))?`, 'i'),
  monD: new RegExp(`(?<![\\w])${MON}\\s*(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s*(20\\d{2}))?`, 'i'),
  wday: /(?<![\w])(mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?:day|nesday|urday)?\.?(?![\w])/i,
  rel: /(?<![\w])(today|tonight|tomorrow|tmrw|tmw)(?![\w])/i,
  // 7:30pm, 8:20 PM, 7pm, 7 p.m., 19:45, 20h45, 19:45:00, T19:45 — and only then 19.45
  time: /(?<![\d.:/])T?(\d{1,2})(?:([:.h])(\d{2})(?::\d{2})?)?\s*([ap])\.?\s*m\.?(?![\w])|(?<![\d.:/])T?(\d{1,2})([:h])(\d{2})(?::\d{2})?(?!\d)/i,
  timeDot: /(?<![\d.:/\w])(\d{1,2})\.(\d{2})(?![\d.])/,
  // A zone on its own: "(UK)", "(ET)", "UK time", "ET" — capitals only, so "et" in a title stays.
  zone: new RegExp(`[(\\[]\\s*(${ZONE_WORDS})\\s*[)\\]]|(?<![\\w])(${ZONE_WORDS})(?:\\s+time)?(?![\\w])`),
};
const WDAY_DATE = new RegExp(`(?<![\\w])((?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?:day|nesday|urday)?)(\\.?,?\\s+)(?=\\d{1,2}(?:st|nd|rd|th)?[\\s-]*${MON}|${MON}\\s*\\d{1,2}(?![\\d:]))`, 'i');
function take(s, re) {
  const m = re.exec(s);
  if (!m) return null;
  return { m, s: s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length) };
}

// When it ends, as many lists give it: "start:2026-12-27 13:00:00 stop:2026-12-27 16:30:00", "7:00 PM - 10:00 PM ET",
// "7-10 PM", "22:00 to 01:00". (3.0.10: "start:" straight before the date hid it: a game on the 27th was today's; and
// the end was left in the title, "Bills vs Chiefs · 10:00 PM", or read as the start.)
const ZW = `(\\s*(?:${ZONE_WORDS})(?![\\w]))?`;
const STOP_AT = new RegExp(`[\\s|(\\-–]*\\b(?:stop|ends?|until|till)\\s*(?:at\\b\\s*)?:?\\s*(?:(20\\d{2})-(\\d{2})-(\\d{2})[ T]+)?(\\d{1,2})(?::(\\d{2})(?::\\d{2})?)?(?:\\s*([ap])\\.?\\s*m\\.?(?![\\w]))?(?![\\d:])${ZW}`, 'i');
const RANGE = /(?<![\d.:/#-])(\d{1,2})(?:([:.h])(\d{2})(?::\d{2})?)?(?:\s*([ap])\.?\s*m\.?(?![\w]))?(\s*(?:-|–|—|\bto\b)\s*)(\d{1,2})(?:[:.h](\d{2})(?::\d{2})?)?(?:\s*([ap])\.?\s*m\.?(?![\w]))?(?![\d:.h/-])/i;
const ELSEWHERE = new RegExp(`[\\s/|,(]*(?<![\\d:])\\d{1,2}(?::\\d{2})?(?:\\s*[apAP]\\.?[mM]\\.?)?\\s*(?:${ZONE_WORDS})(?![\\w])\\)?`, 'g');
const clock = (h, mi, ap) => { h = +h; mi = +(mi || 0); if (ap) { if (h < 1 || h > 12) return null; h = (h % 12) + (/p/i.test(ap) ? 12 : 0); } return h <= 24 && mi <= 59 ? (h % 24) * 60 + mi : null; };
/** The end taken out of an event name: { s: the rest, end: minutes after midnight, on: [y, m, d] of a dated one }. */
function endPiece(s) {
  s = s.replace(/\bstarts?\s*:\s*(?=\d)/gi, ' ');
  let m = STOP_AT.exec(s);
  if (m && (m[1] || m[5] || m[6])) {
    const end = clock(m[4], m[5], m[6]);
    if (end !== null) {
      const rest = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
      return { s: m[7] && !RX.zone.test(rest) ? s.slice(0, m.index) + ' ' + m[7].trim().toUpperCase() + ' ' + s.slice(m.index + m[0].length) : rest, end, on: m[1] ? [+m[1], +m[2], +m[3]] : null };
    }
  }
  m = RANGE.exec(s);
  // (Not "Game 7 - 10 PM": a number on its own before it only when it's written "7-10 PM". Nor a score.)
  if (m && (m[3] ? m[7] || m[8] : m[8] && (m[4] || m[5] === '-')) && !new RegExp(MON + '\\s*$', 'i').test(s.slice(0, m.index))) {
    const end = clock(m[6], m[7], m[8]);
    // ("7:00 - 10:00 PM": in the evening both; "11:00 - 2:00 PM": in the morning, till the afternoon.)
    let ap = m[4] || '';
    if (!ap && m[8] && +m[1] <= 12) ap = +m[1] % 12 > +m[6] % 12 ? (/p/i.test(m[8]) ? 'a' : 'p') : m[8];
    if (end !== null && clock(m[1], m[3], ap) !== null) return { s: s.slice(0, m.index) + `${m[1]}:${m[3] || '00'}${ap ? ' ' + ap + 'm' : ''} ` + s.slice(m.index + m[0].length), end, on: null };
  }
  return { s, end: null, on: null };
}

/**
 * Pulls the date, time and time zone out of an event name. Returns { rest, y, mo, d, dmy: [a, b], wd, rel, h, mi, zone }.
 */
function datePieces(s) {
  const out = {};
  let r;
  const ep = endPiece(s);
  s = ep.s;
  // ("Harbour 4: MON @ RIM | Thu May 15th 7:00PM": the day is the one beside the date, not a team's letters. 3.4.0)
  const wd = WDAY_DATE.exec(s);
  if (wd) { out.wd = WEEKDAYS[wd[1].toLowerCase().slice(0, 3)]; s = s.slice(0, wd.index) + ' ' + s.slice(wd.index + wd[1].length + wd[2].length); }
  if ((r = take(s, RX.iso))) { const m = r.m; out.y = +(m[1] || m[5]); out.mo = +(m[3] || m[6]); out.d = +(m[4] || m[7]); s = r.s; }
  if (!out.mo && (r = take(s, RX.dMon))) { const m = r.m; out.d = +m[1]; out.mo = MONTHS[m[2].toLowerCase().slice(0, 3)]; if (m[3]) out.y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; s = r.s; }
  if (!out.mo && (r = take(s, RX.monD))) { const m = r.m; out.mo = MONTHS[m[1].toLowerCase().slice(0, 3)]; out.d = +m[2]; if (m[3]) out.y = +m[3]; s = r.s; }
  // The same day written twice ("Nov 28 1:00PM ET (2026-11-28 13:01:35)"): the other one isn't part of the title.
  else if (out.mo) for (const re of [RX.monD, RX.dMon]) { const m = re.exec(s); if (m && MONTHS[(m[2] && isNaN(+m[2]) ? m[2] : m[1]).toLowerCase().slice(0, 3)] === out.mo) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); }
  let tr = take(s, RX.time), dot = false;
  if (!tr) { tr = take(s, RX.timeDot); dot = true; }
  if (tr) {
    const m = tr.m;
    let h, mi;
    if (dot) { h = +m[1]; mi = +m[2]; } else if (m[4] !== undefined) { h = +m[1]; mi = +(m[3] || 0); const pm = /p/i.test(m[4]); if (h > 12) h = pm && m[3] && h < 24 ? h : 99; /* ("20:00 pm") */ else if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } else { h = +m[5]; mi = +m[7]; }
    if (h <= 23 && mi <= 59) {
      out.h = h; out.mi = mi;
      // A zone straight after the time: "8:20 PM ET", "19:45 (UK)", "20:00 GMT+1", "19:45+01:00", "T19:45Z".
      const after = s.slice(m.index + m[0].length);
      const z = ZONE_AT.exec(after);
      s = s.slice(0, m.index) + ' ' + (z ? after.slice(z[0].length) : after);
      if (z) {
        if (z[1]) out.zone = (z[2] === '-' ? -1 : 1) * (+z[3] * 60 + +(z[4] || 0));
        else if (z[5]) out.zone = (z[5] === '-' ? -1 : 1) * (+z[6] * 60 + +z[7]);
        else if (z[8]) out.zone = 0;
        else { out.zone = ZONES[z[9].toUpperCase()]; out.zoneWord = z[9]; }
      }
      // (The same moment again for another zone — "8PM ET / 5PM PT" — isn't part of the title.)
      if (out.zone !== undefined) s = s.replace(ELSEWHERE, ' ');
      if (ep.end !== null) {
        let len = ep.end - (h * 60 + mi);
        if (ep.on && out.mo) len += Math.round((Date.UTC(ep.on[0], ep.on[1] - 1, ep.on[2]) - Date.UTC(out.y || ep.on[0], out.mo - 1, out.d)) / 60e3);
        else if (len <= 0) len += 1440;
        if (len > 0 && len <= 2880) out.len = len * 60e3;
      }
    }
  }
  if (out.zone === undefined && (r = take(s, RX.zone))) { const w = r.m[1] || r.m[2]; out.zone = ZONES[w.toUpperCase()]; out.zoneWord = w; s = r.s; }
  // d/m or m/d (after the time is out of the way, so "19.45" stays a time)
  if (!out.mo && (r = take(s, RX.dmy))) {
    const m = r.m;
    const a = +m[1], b = +m[3];
    // "1.5" or "2-1" alone isn't a date: dots need a year or a time, dashes a year.
    const ok = m[2] === '/' || m[4] || (m[2] === '.' && out.h !== undefined);
    if (ok && a >= 1 && b >= 1 && a <= 31 && b <= 31 && (a <= 12 || b <= 12)) {
      out.dmy = [a, b];
      if (m[4]) out.y = m[4].length === 2 ? 2000 + +m[4] : +m[4];
      s = r.s;
    }
  }
  if (out.wd === undefined && (r = take(s, RX.wday))) { out.wd = WEEKDAYS[r.m[1].toLowerCase().slice(0, 3)]; s = r.s; }
  if ((r = take(s, RX.rel))) { out.rel = /^tom|^tm/i.test(r.m[1]) ? 1 : 0; s = r.s; }
  out.rest = s;
  return out;
}

/**
 * When the event starts, from the pieces: a full date, a date without a year (the nearest such date), a weekday (the
 * next one) or just a time (the next one). Something that started less than `len` ago counts as on now, not next week.
 */
function resolveStart(p, zone, now, len = DEFAULT_LEN) {
  if (p.h === undefined) return null;
  const z = p.zone !== undefined ? p.zone : zone;
  const loc = partsAt(now, z);
  let y = p.y, mo = p.mo, d = p.d;
  if (!mo && p.dmy) {
    const [a, b] = p.dmy;
    // Which is the month? The one that can't be a day decides; otherwise US zones write month first, others day first.
    const mFirst = b > 12 ? true : a > 12 ? false : (american(z) || (typeof p.zoneWord === 'string' && /^(E|C|M|P)(S|D)?T$/i.test(p.zoneWord)));
    mo = mFirst ? a : b; d = mFirst ? b : a;
  }
  if (mo) {
    if (!y) {
      // The year that puts the date nearest to today.
      let best = null, fits = null;
      for (let yy = loc.y - 6; yy <= loc.y + 1; yy++) {
        const t = zonedTime(yy, mo, d, p.h, p.mi, z);
        if (yy >= loc.y - 1 && (!best || Math.abs(t - now) < Math.abs(best - now))) best = t;
        // (3.4.0: with its weekday the day says which year: "Fri 02 Aug" was 2024. Names left from years ago were this
        // year's games, in the guide on that day.)
        if (p.wd !== undefined && new Date(Date.UTC(yy, mo - 1, d)).getUTCDay() === p.wd && (fits === null || Math.abs(t - now) < Math.abs(fits - now))) fits = t;
      }
      // (One that's on about now with its weekday a day out: a slip, or another zone's. Not years ago.)
      return fits !== null && Math.abs(best - now) > 3 * 86400e3 ? fits : best;
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return zonedTime(y, mo, d, p.h, p.mi, z);
  }
  // Today's date there, moved on by days until it fits.
  const at = (plus) => { const base = new Date(Date.UTC(loc.y, loc.mo - 1, loc.d + plus)); return zonedTime(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), p.h, p.mi, z); };
  if (p.wd !== undefined) {
    let plus = (p.wd - loc.wd + 7) % 7;
    if (plus === 0 && at(0) + len <= now) plus = 7;
    // "Sat 23:00" read just after midnight on Sunday: it started under `len` ago and is on now, not next Saturday.
    else if (plus > 0 && at(plus - 7) + len > now) plus -= 7;
    return at(plus);
  }
  if (p.rel === 1) return at(1);
  // (3.0.9: "23:00" and "Tonight 23:00" too, read just after midnight: on now since last night, not tonight's. It was
  // listed a second time for the next evening, with a reminder of its own for a followed team.)
  if (at(-1) + len > now) return at(-1);
  const t0 = at(0);
  if (p.rel === 0) return t0;
  return t0 + len > now ? t0 : at(1);
}

// ------------------------------------------------------------------ the channel part of the name
const TAG = /^\s*\|?\s*([A-Z]{2,4})\s*(?:\||:(?!\d))\s*(?=\S)/;
// "PPV 03", "NFL 05", "EVENT 12", "ESPN+ 14", "DAZN 4", "NBA LEAGUE PASS 07", "Sky Sports Box Office 2", "PPV-3", "PPV#3"
const CHAN = /^((?:[A-Za-z][\w+&!'’.]*\s+){0,4}?[A-Za-z][\w+&!'’.]*?\s*[#-]?\s*\d{1,3}[A-Za-z]?)(?:\s+(?:HD|FHD|UHD|4K|SD))?(?:\s*\|\s*|\s*:(?!\d{2})\s*|\s+[-–—~]+\s*|\s*$|\s+(?=[([]))/;
// …or at the end: "Chelsea vs. Man Utd | 20:00 (GMT) | US: SOCCER PPV 1", "Arsenal v Chelsea (EVENT 12)"
const CHAN_END = /(?:^|[|([]|\s[-–—]\s)\s*(?:([A-Z]{2,4}):\s*)?((?:[A-Za-z][\w+&!'’.]*\s+){0,3}?(?:ppv|events?|match|game|fight)\s*[#-]?\s*\d{1,3})\s*[)\]]?\s*$/i;
// Numbered channels that only ever carry events (a name like "PPV 03 | HD" with nothing else means nothing's on).
const STRONG = /\b(?:ppv|pay[- ]?per[- ]?view|events?|live ?events?|box ?office|match(?: ?(?:centre|center|day))?|game(?: ?(?:day|pass))?|fight(?: ?pass)?|extra|league ?pass|sunday ticket|ticket|espn\+|flo ?\w*|peacock|paramount\+|fubo|tsn\+|sn ?now|b1g\+|sec\+|acc ?n?x|kayo|nfl|nba|nhl|mlb|mls|wnba|ncaa[fb]?|ufc|wwe|aew|epl|f1 ?tv)\s*[#-]?\s*\d{1,3}[a-z]?$/i;
const VS = /\s(?:vs?\.?|versus|@)\s/i;
/** "(Monroe (NY) vs. Niagara)" after "Monroe (NY) vs. Niagara", "(Snowball Derby at Five Flags)" after "… Speedway": the
 * event again, shorter, in brackets at the end of a name. (Not "(Mat 1)" or "(Second Round)".) */
const shortAgain = (inner, before) => {
  if (VS.test(' ' + inner + ' ') && VS.test(' ' + before + ' ')) return true;
  const have = new Set(before.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const words = inner.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  return words.length >= 2 && words.every((w) => have.has(w));
};
const none = (chan, tag) => ({ none: true, chan, tag });

/**
 * Reads an event channel's name. Returns null for an ordinary channel, otherwise
 * { chan, tag, title, comp, start (ms or null), end (only when the name says), none, live, ended, timed (a time was given), zone }.
 * opts: { tz (the list's time zone), now }
 */
function parseEventName(raw, opts = {}) { return eventAt(readName(raw), opts); }
/** What readName() found in a name, with when that is, seen from now: parseEventName's answer. */
function eventAt(x, opts) {
  if (!x) return null;
  if (x.none) return { chan: x.chan, tag: x.tag, title: '', comp: '', start: null, none: true, live: false, ended: false, timed: false, zone: null };
  const w = when(x.p, opts), now = opts.now || Date.now();
  // (Over for half a day and more: it's said so, whatever the name leaves standing. 3.4.0)
  const over = !!w.start && (w.end || w.start + DEFAULT_LEN) < now - 12 * 3600e3;
  return { chan: x.chan, tag: x.tag, title: x.title, comp: x.comp, ...w, none: false, live: x.live && !over, ended: x.ended || over, timed: x.timed, zone: x.p.zone !== undefined ? x.p.zone : null };
}
/**
 * readName(), remembered: for the names that are read again and again. (3.0.12: 10,000 event channels' names were each
 * taken apart twice every 15 minutes, though hardly one had changed: 2 to 6 s with nobody answered. What a name says
 * stays the same; only what "Sat 20:00" means moves on with the clock, and that's worked out each time.)
 */
const namesRead = new Map();
function nameRead(raw) {
  const k = String(raw || '');
  let r = namesRead.get(k);
  if (r === undefined) { if (namesRead.size >= 60000) namesRead.clear(); namesRead.set(k, (r = readName(k))); }
  return r;
}
/**
 * Other ways lists write a numbered channel and what's on it (3.4.0: 700 channels of one catalogue were called by the game
 * on them that day — another channel tomorrow, no favourite of anyone's, no time in the guide):
 *   "Harbor vs Ridge @ Nov 19 4:00 PM :Sport+ USA 82", "… @ Dec 13 13:30 PM - Winter Cup :Tennis 01"
 *   "CBC 05 [World Cup: Men's Super_G (2026-12-29 05:30:00)]", "NBA LIVE [KM] 01 [Harbor vs Ridge @ Dec 28 7:30 PM]"
 *   "(Apple) (MLS) 012 | Harbor vs. Ridge (2026-12-18 19:25:00)", "UEFA | 16 - Harbor vs Ridge 8:00 PM"
 *   "US-DAZN 10 (D): WRC| Harbor Rally: Stage 1| Thu 01 Aug 13:00"
 * → { chan, tag, rest, zone }, or null. (A day long past or far off, "(2098-12-31 08:00:05)": nothing's on.)
 */
const DAY_AT = `(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{1,2}\\s+\\d{1,2}:\\d{2}(?:\\s*[ap]m)?`;
const CHAN_LAST = new RegExp(`^(.+?)\\s+@\\s+(${DAY_AT})(?:\\s+-\\s+([^:]{2,60}?))?\\s*:\\s*([A-Za-z][\\w+&.!-]*(?:\\s+[A-Za-z][\\w+&.!-]*){0,3}\\s+\\d{1,3})\\s*$`, 'i');
const IN_BRACKET = /^([A-Za-z][^()|[\]:]{0,30}?(?:\s*\[[A-Z]{1,3}\])?\s*\d{1,3})\s*\[\s*(\S.*?)\s*\]\s*$/;
const STAMPED = /\(\s*(20\d{2})-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?\s*\)\s*$/;
const TWO_TAGS = /^\(([A-Za-z][\w+]{1,12})\)\s*\(([A-Za-z][\w+]{1,12})\)\s*(\d{1,3})\s*\|\s*(\S.*)$/;
// (3.4.0: the hour alone as well, "NFL  | 05 - 1pm Harbor at Ridge", "NHL | 01 - 2pm Harbor @ Ridge": a dozen games were one channel, "NFL".)
// (A number, not a team's name: "NBA - 76ers vs Harbor 7:30 PM". "At" in front of the hour only for a league: "FOX | 11 News at 10pm".)
const CUP_NO = /^([A-Z]{3,6})\s*[|-]\s*(\d{1,2})(?![\dA-Za-z])\s*(?:-\s*)?((?!-)\S.*\s(?:[Vv][Ss]?\.?|-)\s.*(?:\d{1,2}:\d{2}|\d\s*[AaPp][Mm]\b).*|(?!-).*(?:\d{1,2}:\d{2}|\d\s*[AaPp][Mm]\b).*\s(?:[Vv][Ss]?\.?|[Aa][Tt]|@)\s.*|(?<=^(?:W?NBA|NFL|NHL|MLB|MLS|AHL|CF[BL]|NCAA[FBMW]?)\b.*)(?!-)\S.*\s(?:[Aa][Tt]|@)\s+(?!\d)\S.*(?:\d{1,2}:\d{2}|\d\s*[AaPp][Mm]\b).*)$/;
const LETTERED = /^((?:[A-Z]{2}-)?[A-Za-z][\w+&]*(?:\s+[A-Za-z][\w+&]*)?\s+\d{1,3})\s*\([A-Z]\)\s*:\s*(\S.*(?:\d{1,2}:\d{2}|\s(?:vs?\.?|@)\s).*)$/;
function otherWays(s0) {
  if (!/[@[(]|[A-Z]{3,6}\s*[|-]\s*\d/.test(s0) || !/\d:\d{2}|\([A-Z]\)\s*:|\d\s*[ap]m\b/i.test(s0)) return null;
  let m = CUP_NO.exec(s0);
  const cup = (tag) => ({ chan: `${m[1]} ${m[2]}`, tag, rest: m[3], zone: /^(?:NFL|NBA|NHL|MLB|MLS|NCAA[FBM]?|WNBA)$/.test(m[1]) ? 'America/New_York' : undefined });
  if (m) return cup('');
  const tm = TAG.exec(s0), tag = tm ? tm[1] : '', s = tm ? s0.slice(tm[0].length) : s0;
  m = tm && CUP_NO.exec(s);
  if (m) return cup(tag);
  m = CHAN_LAST.exec(s);
  // ("13:30 PM" is 13:30. And these are written in New York's time, the day after the month.)
  if (m) return { chan: m[4].trim(), tag, rest: `${m[3] ? m[3].trim() + ' | ' : ''}${m[1]} | ${m[2].replace(/\b(1[3-9]|2[0-3])(:\d{2})\s*[ap]m/i, '$1$2')}`, zone: 'America/New_York' };
  m = IN_BRACKET.exec(s);
  if (m) {
    const st = STAMPED.exec(m[2]);
    if (st && +st[1] >= 2090) return { chan: m[1].trim(), tag, rest: '' };
    if (st) return { chan: m[1].trim(), tag, rest: m[2] };
    const at = new RegExp(`^(.+?)\\s+@\\s+(${DAY_AT})$`, 'i').exec(m[2]);
    if (at) return { chan: m[1].trim(), tag, rest: `${at[1]} | ${at[2]}`, zone: 'America/New_York' };
    return null;
  }
  m = TWO_TAGS.exec(s);
  if (m) { const st = STAMPED.exec(m[4]); return st ? { chan: `${m[1]} ${m[2]} ${m[3]}`, tag, rest: +st[1] >= 2090 ? '' : m[4] } : null; }
  m = LETTERED.exec(s);
  return m ? { chan: m[1].trim(), tag, rest: m[2] } : null;
}
/** The part of parseEventName that goes by the name alone: its pieces, or null for an ordinary channel. */
function readName(raw) {
  let s = String(raw || '').normalize('NFC').replace(/([\p{L}\p{N})])\s+•\s+(?=[\p{L}\p{N}#(])/gu, '$1 | ').replace(/[ -​ ]/g, ' ').replace(/[★☆●◉•▶►⚽🏈🏀⚾🏒🥊🏎🔴🟢]+/gu, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!s || s.length > 300) return null;
  let tag = '';
  let chan = '', rest = '', alone = false, byTag = false;
  // "US (ESPN+ 407) | Pacific vs. Denver (2026-10-31 17:00:10)", "(FLSP 260) | hockey: A vs B": the channel in brackets.
  const bm = /^(?:([A-Z]{2,3})\s*)?\(\s*([A-Za-z][^()|]{0,30}?\s\d{1,4})\s*\)\s*\|\s*(\S.*)$/.exec(s), ow = bm ? null : otherWays(s);
  if (ow && !ow.rest) return none(ow.chan, ow.tag);
  if (bm) { tag = bm[1] || ''; chan = bm[2].trim(); rest = bm[3].trim(); } else if (ow) { tag = ow.tag; chan = ow.chan; rest = ow.rest; }
  // A country tag ("USA | ", "UK: "): letters only, straight before its bar or colon ("NFL 05 | …" isn't one).
  const tm = !chan && TAG.exec(s);
  if (tm) { tag = tm[1]; s = s.slice(tm[0].length); }
  const cm = !chan && CHAN.exec(s);
  if (cm && /[A-Za-z]/.test(cm[1]) && !VS.test(' ' + cm[1] + ' ') && !/\sat\s/i.test(' ' + cm[1] + ' ')
    // "Live 19:45" / "Sat 22:00" / "Dec 7": a time or a date, not a channel.
    && !/^(?:live|today|tonight|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)\s*\d/i.test(cm[1])) {
    chan = cm[1].trim(); rest = s.slice(cm[0].length).trim();
  }
  if (!chan) {
    const ce = CHAN_END.exec(s);
    if (ce) { 
      chan = ce[2].trim(); if (ce[1] && !tag) tag = ce[1]; rest = s.slice(0, ce.index).trim();
      // ("Event 5" of five services was one channel, and a search for the service found none of them.)
      if (BRAND.test(rest)) { if (NUMBERED.test(chan)) chan = `${rest} ${chan}`; rest = ''; }
    }
    else if (tag && STRONG.test(tag + ' 1')) { chan = tag; tag = ''; rest = s; byTag = true; } // "NBA | Lakers vs Celtics 7:30PM ET"
    // "Next | 2027-01-02 | 12:30 (GMT) | Harbor vs. Ridge | Cup": the event alone, no channel's name. (3.4.0: chan '')
    else if (/^(?:next|live|end(?:ed)?|soon|upcoming)\s*\|.*\d:\d{2}.*\|/i.test(s) && VS.test(s)) { rest = s; alone = true; }
    else return null;
  }
  chan = chan.replace(/\s*[#-]\s*(?=\d)/, ' ').replace(/\s{2,}/g, ' ');
  const strong = !!ow || alone || STRONG.test(chan);
  const eventish = strong || EVENTISH.test(chan) || (tag && EVENTISH.test(tag));
  // "DAZN 4 - NO EVENT STREAMING", "PPV 2 | Off air"
  if (NO_EVENT.test(rest)) {
    const left = rest.replace(NO_EVENT, ' ');
    // ("PPV| UFC [BG] 50 [EVENT ONLY]": what's left is the channel. Sixty of those were one channel, "PPV".)
    const own = byTag ? left.replace(/[[(]\s*[\])]/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s|:-]+|[\s|:-]+$/g, '') : '';
    // ("NBA | 05 NO EVENT" is "NBA 05", as it's called with a game on.)
    if (!VS.test(' ' + left + ' ')) return /^[#-]?\s*\d{1,3}$/.test(own) ? none(`${chan} ${own.replace(/^\D+/, '')}`, tag) : own ? none(own, chan) : none(chan, tag);
  }
  // (A day long past or far off, "(2098-12-31 08:00:38)": nothing's on.)
  if (!rest || /\(\s*209\d-\d{2}-\d{2}\b/.test(rest)) return strong ? none(chan, tag) : null;
  // ("6:30/8pm": the first of the two, in the evening too.)
  rest = rest.replace(/(?<![\d:.\/])(\d{1,2}(?::\d{2})?)\/\d{1,2}(?::\d{2})?\s*([ap]m)\b/i, '$1$2');
  const p = datePieces(rest.replace(/@\s*(?=\d{1,2}(?:[:.h]\d{2}|\s*[ap]\.?m))/gi, ' ').replace(/\b(?:starts?|start time|kick[- ]?off|ko|from|at)\s*:?\s*(?=\d{1,2}(?:[:.h]\d{2}|\s*[ap]\.?m))/gi, ' '));
  if (ow && ow.zone && p.zone === undefined) p.zone = ow.zone;
  else if (p.zone === undefined && !STAMP.test(rest) && !STAMP.test(s) && (LEAGUE.test(chan) || (tag && LEAGUE.test(tag)))) p.lz = 'America/New_York';
  let live = false, ended = false;
  // "Monroe (NY) vs. Niagara (Monroe (NY) vs. Niagara)", "A vs B (Home)", "hoops: Monroe_New Rochelle vs Mercy _ Men's
  // (MUNR vs Mercy)": the short form again in brackets at the end goes, a state or country in brackets stays with the
  // team, and the underscores some lists write become what they stand for.
  let ev = p.rest.replace(/\s*\/\/+\s*/g, ' | ').replace(/\s*\(\s*\)\s*/g, ' ').trim();
  // Rankings and records in brackets, "Sharks (3) vs Kings (2)", "Duke (10-1) vs Kansas": not a piece of their own
  // (the game was listed as "vs Kings", of the competition "Sharks").
  if (VS.test(ev)) ev = ev.replace(/\s*\(\s*#?\d{1,3}(?:\s*-\s*\d{1,3}){0,2}\s*\)\s*/g, ' ').trim();
  for (let i = 0; i < 2; i++) {
    const end = ev.match(/[\s\]]*$/);
    const body = ev.slice(0, end.index);
    if (!body.endsWith(')')) break;
    let depth = 0, at = -1;
    for (let j = body.length - 1; j >= 0; j--) { if (body[j] === ')') depth++; else if (body[j] === '(' && --depth === 0) { at = j; break; } }
    if (at <= 0) break;
    const inner = body.slice(at + 1, -1).trim(), before = body.slice(0, at).trim();
    if (shortAgain(inner, before) || /^(?:home|away|neutral|vipr|[^()]*\bin_arena)$/i.test(inner)) ev = before;
    else break;
  }
  ev = ev.replace(/(\w)`(?=\w)/g, '$1’').replace(/(\w)\s\(([A-Z]{2,3}|[WM](?=\)\s*(?:[:|]|$)))\)(?=\s|[:|]|$)/g, '$1 \u2768$2\u2769').replace(/(\w)_(?=\w)/g, '$1-').replace(/\s_\s/g, ' · ').replace(/(\w)_\s(?=[A-Z]{2}\b)/g, '$1, ').replace(/(\w)_\s/g, '$1: ');
  // What's left is the event (and maybe its competition), in segments.
  const segs = ev.split(/\s*\|\s*|\s+[-–—~]{1,2}\s+|\s*[()[\]{}]\s*/).map((x) => x.replace(/^[\s,:;.\-–—/]+|[\s,:;\-–—/@]+$/g, '').trim()).filter(Boolean);
  const keep = [];
  for (const x of segs) {
    if (LIVE_WORD.test(x)) { live = true; continue; }
    if (ENDED.test(x)) { ended = true; continue; }
    if (NEXT_WORD.test(x) || FILLER.test(x) || /^[\d\s:./-]+$/.test(x) || /^[A-Z]{2}$/.test(x)) continue; // (two capitals: "NZ - SPORT EVENT 6", a country's)
    // ("12:00 Harbour vs Ridge // 18:00 Harbour vs Ridge": shown twice, named once. 3.4.0)
    const again = x.replace(/^\d{1,2}[:.h]\d{2}\s*(?:[ap]m\s*)?/i, '');
    if (again !== x && keep.includes(again)) continue;
    let y = x.replace(/^(?:live|on now)\s*[:\-–]?\s+/i, () => { live = true; return ''; }).replace(/\s+(?:live|hd|fhd|uhd|4k)$/i, '').trim();
    y = y.replace(/\s+(?:on|at)$/i, '').trim();
    if (y && !FILLER.test(y)) keep.push(y);
  }
  const timed = p.h !== undefined;
  const dated = !!(p.mo || p.dmy);
  if (!keep.length) {
    // Only a time: still an event channel when it's named like one (the guide then shows the channel's name).
    if (timed && eventish) return { chan, tag, title: '', comp: '', p: timeOf(p), live, ended, timed };
    return strong ? none(chan, tag) : null;
  }
  // A short first segment in front of the match is its competition ("NCAAF | Texas vs Michigan").
  let comp = '';
  const vsAt = keep.findIndex((x) => VS.test(' ' + x + ' ') || /\s(?:at|x)\s/i.test(' ' + x + ' '));
  if (keep.length > 1 && vsAt > 0 && keep[0].split(/\s+/).length <= 4 && !VS.test(' ' + keep[0] + ' ')) comp = keep.shift();
  // ("World Cup · Day 18 · Evening: World Cup", "… · English": once is enough.)
  if (keep.length > 1) for (let i = 1; i < keep.length; i++) if (keep[i].length > keep[0].length + 2 && keep[i].endsWith(': ' + keep[0])) keep[i] = keep[i].slice(0, -keep[0].length - 2);
  let title = keep.join(' · ').replace(/\u2768/g, '(').replace(/\u2769/g, ')').replace(/\s{2,}/g, ' ').trim();
  if (comp) comp = comp.replace(/\u2768/g, '(').replace(/\u2769/g, ')');
  if (title.length > 160) title = title.slice(0, 160).trim() + '…';
  // A real event channel says so: its name, "A vs B", or a time on a sports-looking channel. ("Fox Sports 1 - East" isn't one.)
  if (!(strong || VS.test(' ' + title + ' ') || ((timed || dated) && eventish))) return null;
  return { chan, tag, title, comp, p: timeOf(p), live, ended, timed };
}
const timeOf = ({ rest, ...p }) => p; // (what's left of the name isn't needed any more, and these are kept)
/** { start, end } (end only when the name gives it). */
function when(p, opts) {
  const start = p.h === undefined ? null : resolveStart(p, zoneOf(p, opts), opts.now || Date.now(), p.len || DEFAULT_LEN);
  return start && p.len ? { start, end: start + p.len } : { start };
}
function zoneOf(p, opts) {
  if (p.zone !== undefined) return p.zone;
  // (opts.sure: the list's zone is the one its names show, or the admin chose; else a league's own says more.)
  if (p.lz && !opts.sure) return p.lz;
  const z = checkZone(opts.tz);
  return z !== null ? z : serverZone();
}

/**
 * The time zone a list writes its event channels' times in, learnt from its names that give both: "Marshall vs. UL
 * Monroe Nov 28 1:00PM ET (2026-11-28 13:01:35)". A provider's own time zone is its panel's (Amsterdam, Casablanca,
 * UTC…), while the "(2026-11-29 13:00:05)" stamps in these names are the event's own country's: US Eastern for "US
 * (ESPN+ 407) | …", Sydney for "AU (STAN 05) | …" — read in the panel's zone, they were hours out. Returns a Map:
 * country tag ('' for none, '*' for all of them) → offset ('-05:00'), for the tags whose names mostly agree.
 */
const STAMP = /\((20\d{2})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?\)\s*\]?\s*$/;
const TAG_OF = /^\s*\|?\s*([A-Z]{2,3})\s*(?:\(|\||:)/;
// (For a country whose names never say: where these stamps are written for it.)
const TAG_ZONES = { US: 'America/New_York', USA: 'America/New_York', CA: 'America/Toronto', AU: 'Australia/Sydney', NZ: 'Pacific/Auckland', UK: 'Europe/London', GB: 'Europe/London', IE: 'Europe/Dublin' };
function stampZones(names, now = Date.now()) {
  const g = stampZoneSteps(names, now);
  let r;
  while (!(r = g.next()).done);
  return r.value;
}
/** The same a few names at a time (3.0.12: a list whose names seldom say their zone had all of them read in one go). */
function* stampZoneSteps(names, now = Date.now()) {
  const count = new Map(); // tag → Map(offset → n)
  const add = (tag, off) => { let c = count.get(tag); if (!c) count.set(tag, (c = new Map())); c.set(off, (c.get(off) || 0) + 1); };
  let n = 0, i = 0;
  for (const raw of names) {
    if ((++i & 31) === 0) yield;
    const m = STAMP.exec(String(raw || ''));
    if (!m || !maybeEvent(raw)) continue;
    const r = eventAt(nameRead(raw), { tz: 'UTC', now });
    if (!r || !r.start || r.zone === null || r.zone === undefined) continue;
    const off = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - r.start) / 900e3) * 15;
    if (Math.abs(off) > 14 * 60) continue;
    const t = TAG_OF.exec(raw);
    add(t ? t[1] : '', off); add('*', off);
    if (++n >= 600) break;
  }
  const out = new Map();
  for (const [tag, c] of count) {
    let best = null, top = 0, all = 0;
    for (const [off, k] of c) { all += k; if (k > top) { best = off; top = k; } }
    if (top < 3 || top < all * 0.7) continue;
    const a = Math.abs(best);
    out.set(tag, (best < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'));
  }
  return out;
}
/** The zone for one name's stamp (stampZones' answer for its list): '' when it has none, or nothing is known. */
function stampZoneFor(raw, zones) {
  if (!STAMP.test(String(raw || ''))) return '';
  const t = TAG_OF.exec(raw);
  const tag = t ? t[1] : '';
  return (zones && zones.get(tag)) || TAG_ZONES[tag] || (zones && zones.get('*')) || '';
}

/** Is this a sport event (for guide categories)? */
const isSporty = (ev, chan) => SPORTY.test(`${ev.comp || ''} ${ev.title || ''}`) || EVENTISH.test(chan || '');

/** A quick test before the full parse: could this channel name carry an event? */
const MAYBE = /\d{1,2}[:.h]\d{2}|\d\s*[ap]\.?m\b|\b(?:ppv|events?|no event|vs?\.?|@)\b|\d{1,2}[/.-]\d{1,2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i;
const maybeEvent = (name) => MAYBE.test(String(name || ''));

// ------------------------------------------------------------------ guide listings for event channels
/**
 * Turns event channels into guide listings: each channel key gets programmes { s, e, t, c, d } under the guide id
 * "ev:<key>". Events seen earlier on the same channel are remembered (until they're over), so one runs until the
 * next one starts when that's sooner than the default length.
 */
class EventGuide {
  constructor({ len = DEFAULT_LEN } = {}) {
    this.len = len;
    this.past = new Map(); // channel key → [{ s, t, comp }] seen in earlier names
    this.map = new Map(); // "ev:<key>" → programmes
    this.info = new Map(); // channel key → parsed event
    this.version = 0;
    // An event with a time and no day — "RUGBY 6 : Harbour vs Ridge 5:30 pm" — is today's for as long as its name says so,
    // and some lists leave such a name for months: that game was in the guide every day, and a follower of a team in it
    // reminded of it each day. So when each such name was first seen, and what it meant then: { s (start), z (zone), at
    // (seen last) } by name; kept by routes-p8.js in data/event-names.json. (3.4.0)
    this.names = new Map();
    this.namesNew = false;
  }
  /** ev, as it is when its name has said the same for too long: over. */
  _again(ch, x, ev, now) {
    if (!ev.start || !x.p || x.p.mo || x.p.dmy) return ev;
    let had = this.names.get(ch.n);
    if (had && (had.z !== (ch.tz || '') || now - had.at > 36 * 3600e3)) had = null; // (gone for a while, and back: another)
    if (!had) { this.names.set(ch.n, { s: ev.start, z: ch.tz || '', at: now }); this.namesNew = true; return ev; }
    if (now - had.at > 6 * 3600e3 || now < had.at) { had.at = now; this.namesNew = true; }
    // (A game: that day, and the next, as lists put tomorrow's up too; baseball, three days running against the same team.
    // A show without a day of its own may be every evening's: a week. With a weekday: that one; a show's, every week.)
    const two = VS.test(' ' + ev.title + ' '), once = x.p.wd !== undefined || x.p.rel !== undefined;
    if (!two && x.p.wd !== undefined) return ev;
    const last = had.s + (once ? 0 : !two ? 7 : /\b(?:mlb|milb|npb|kbo|baseball|softball|cricket)\b/i.test(`${ev.tag} ${ev.chan} ${ev.comp}`) ? 3 : 1) * 864e5;
    return ev.start <= last + 3 * 3600e3 ? ev : { ...ev, start: last, end: ev.end ? last + (ev.end - ev.start) : undefined, live: false, ended: true };
  }

  /** channels: [{ k, n (the provider's name), tz }]. Returns true when the listings changed. */
  update(channels, now = Date.now()) {
    const g = this.steps(channels, now);
    let r;
    while (!(r = g.next()).done);
    return r.value;
  }
  /** The same a few channels at a time; the listings in use stay until all of them are read. */
  *steps(channels, now = Date.now()) {
    const map = new Map();
    const info = new Map();
    let n = 0, sig = '';
    for (const ch of channels) {
      if ((++n & 31) === 0) yield;
      const x = nameRead(ch.n);
      let ev = eventAt(x, { tz: ch.tz, sure: ch.sure, now });
      if (!ev) continue;
      ev = this._again(ch, x, ev, now);
      info.set(ch.k, ev);
      const seen = (this.past.get(ch.k) || []).filter((x) => (x.e || x.s + this.len) > now - 12 * 3600e3);
      const same = ev.start && ev.title && seen.find((x) => x.s === ev.start && x.t === ev.title);
      if (same) same.e = ev.end || 0;
      else if (ev.start && ev.title) seen.push({ s: ev.start, e: ev.end || 0, t: ev.title, comp: ev.comp, sport: isSporty(ev, ev.chan), uz: ev.zone === null && !ch.sure && !(x.p && x.p.lz), ud: !!x.p && !x.p.mo && !x.p.dmy });
      seen.sort((a, b) => a.s - b.s);
      // The same start, another name (a corrected title): the newest wins.
      const uniq = [];
      for (const x of seen) { if (uniq.length && uniq[uniq.length - 1].s === x.s) uniq[uniq.length - 1] = x; else uniq.push(x); }
      // Only events this name still points at, or ones before it: a name that moved on drops the old future ones.
      const cut = ev.start || (ev.none ? now : Infinity);
      const list = uniq.filter((x) => x.s <= cut || (ev.start && x.s === ev.start));
      if (list.length) this.past.set(ch.k, list.slice(-4)); else this.past.delete(ch.k);
      if (!list.length) continue;
      const progs = list.map((x, i) => {
        const next = list[i + 1];
        let e = x.e || x.s + this.len; // (its own end, when the name gives one)
        if (next && next.s < e) e = next.s;
        // The name says nothing's on any more: over when that was first seen. (3.0.9: not "until now" each time it's
        // looked at — the listing grew by a quarter of an hour every quarter of an hour, and each time every channel was
        // linked to the guide again and the sports index made again.)
        if (!ev.none) delete x.over;
        else if (x.s < now && e > now) e = Math.min(e, Math.max(x.s + 60e3, x.over || (x.over = now)));
        const o = { s: x.s, e, t: x.t, c: x.sport ? ['Sports', 'Event'] : ['Event'] };
        if (x.uz) o.uz = 1; // (its name doesn't say in which zone its time is, or which day it's on: lib/follow.js)
        if (x.ud) o.ud = 1;
        if (x.comp) { o.st = x.comp; o.c.splice(1, 0, x.comp); }
        return o;
      }).filter((x) => x.e > now - 6 * 3600e3);
      if (progs.length) { map.set('ev:' + ch.k, progs); sig += JSON.stringify([ch.k, progs]); }
    }
    for (const k of [...this.past.keys()]) if (!info.has(k)) this.past.delete(k);
    for (const [name, x] of this.names) if (now - x.at > 3 * 864e5) { this.names.delete(name); this.namesNew = true; }
    const changed = sig !== this._sig;
    this._sig = sig;
    this.map = map;
    this.info = info;
    if (changed) this.version++;
    return changed;
  }
}

module.exports = { parseEventName, stampZones, stampZoneSteps, stampZoneFor, shortAgain, resolveStart, datePieces, zonedTime, checkZone, maybeEvent, isSporty, EventGuide, DEFAULT_LEN };
