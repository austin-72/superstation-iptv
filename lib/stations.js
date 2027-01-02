'use strict';
/**
 * American (and some Canadian-carried) stations by their call letters. There are two hundred NBCs, each with its own news,
 * talk shows and time zone, and every list and guide writes them another way: "ABC 6 KNOXVILLE (WATE)" in a list,
 * "US| ABC 06 (WATE) KNOXVILLE" or abcwate.us in a guide. The letters are what they have in common, and they're never two
 * stations'. (3.4.0: some 700 stations in one household's lists had no listings with theirs in the guide, and others those
 * of a station in another state, by a likeness of their names.)
 *
 * What's sent beside the main programme on one transmitter is another channel: KALB is NBC, KALB-DT2 is CBS.
 */
const NETS = { abc: 'abc', nbc: 'nbc', cbs: 'cbs', fox: 'fox', pbs: 'pbs', cw: 'cw', my: 'my', mytv: 'my', mnt: 'my', ion: 'ion', telemundo: 'telemundo', tel: 'telemundo', univision: 'univision', uni: 'univision', unimas: 'unimas', metv: 'metv' };
const NET = /(?<![A-Z&])(ABC|NBC|CBS|FOX|PBS|CW|MY ?TV|MNT|MY|ION|TELEMUNDO|UNIVISION|UNI|UNIM[AÁ]S|ME ?TV)(?![A-Z&])/i;
// (Words and other channels written like call letters.)
const NOT = new Set('WEST KIDS WILD WARS WNBA WWE WWF KSA WEB WAR WIN WOW WII KEY KIT KFC WALL WEEK WORD WORK WINE WOLF WIDE WISE KICK KNOW KILL KISS KNOX KENT WARD WELL WHAT WHEN WITH WHO WHY WACO KONG KUNG KEYS WOR'.split(' '));
const NOT_BARE = new Set('KING WAVE WISH WOOD WAKE WING WASH WAGS KITE KIRO'.split(' ')); // (stations too, but words first: only in brackets)
const TAIL = '(?:[- ]?(?:TV|DT|LD|CD|LP|HD|CA|D(?=\\d)))?[- ]?(\\d)?';
const PAREN = new RegExp(`[([]\\s*([WK][A-Z]{2,3}?)${TAIL}\\s*[)\\]]`);
const BARE = new RegExp(`(?<![A-Z0-9-])([WK][A-Z]{3})(?:-?(?:TV|DT|LD|CD)(\\d)?)?(?![A-Z0-9-])`, 'g');
const ALONE = new RegExp(`^(?:\\d+(?:[.-]\\d+)?\\s+)?([WK][A-Z]{2,3}?)-?(?:TV|DT|LD|CD|HD)(\\d)?$`);
const ID = /^(abc|nbc|cbs|fox|pbs|cw|my|ion|telemundo|univision|unimas)(\d{0,2})([wk][a-z]{2,3}?)(?:tv|dt|ld|cd|hd|d(?=\d))?(\d)?\.(?:us|ca)$/;
const PLAIN_ID = /^(?:([WK][A-Z]{3})(?:[-.]?(?:TV|DT))?(\d)?|([wk][a-z]{3})(?:[-.]?(?:tv|dt))?(\d)?)\.(?:us|ca)$/;

const netOf = (s) => { const m = NET.exec(s); return m ? NETS[m[1].toLowerCase().replace(/ /g, '').replace('á', 'a')] || '' : ''; };
const made = (s, sub, net, sure) => (NOT.has(s) ? null : { s, sub: +sub > 1 ? +sub : 0, net, sure });

/**
 * Another channel of the station's, not the station: its news around the clock ("ABC DENVER NEWS (KMGH)"), PBS Kids, Create…
 */
const BESIDE = /\b(?:NEWS(?: ?NOW)?|KIDS|KIDZ|CREATE|WORLD|ENCORE|CLASSICS?|WEATHER|SPORTS?|X-?TRA|PLUS|ALT|ALTERNATE|EVENTS?|REPLAY|24\/7|DEPORTES|NOTICIAS|STREAM|RADIO|WEST FEED)\b|[A-Z0-9]\s*\+/i;
/** The station a channel's name says it is: { s: its letters, sub: 2, 3… for what's beside the main programme (else 0), net, sure: they stand in brackets }, or null. */
function stationOf(name) {
  name = String(name || '');
  if (!/[WK][A-Z]{2}/.test(name) || name.length > 200 || BESIDE.test(name)) return null;
  let m = PAREN.exec(name);
  if (m) { const r = made(m[1], m[2], netOf(name.replace(m[0], ' ')), true); if (r) return r; }
  m = ALONE.exec(name.trim());
  if (m) return made(m[1], m[2], '', true);
  const net = netOf(name);
  if (!net && !/\bTV\b/.test(name)) return null;
  for (const x of name.matchAll(BARE)) { if (NOT_BARE.has(x[1])) continue; const r = made(x[1], x[2], net, false); if (r) return r; }
  return null;
}
const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
/**
 * Where a network's station is, by a name without its letters: "NBC 4 [RENO NV]" → { net, no: 4, city: 'reno', state: 'NV' }.
 * (With anything else in the name it isn't a place anybody lists, and finds nothing.) letters: the name may have them too.
 */
function placeOf(name, letters) {
  let s = String(name || '').slice(0, 200);
  if (letters) s = s.replace(PAREN, ' ').replace(BARE, (m, x) => (NOT.has(x) || NOT_BARE.has(x) ? m : ' ')); else if (PAREN.test(s)) return null;
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[^A-Za-z]*(?:USA?|CA)\s*[|:-]+\s*/i, '').replace(/[ᴀ-ᵿʰ-˿⁰-₟]+/g, ' ');
  const net = netOf(s);
  if (!net) return null;
  const no = /(?<!\d)0*(\d{1,2})(?!\d)/.exec(s);
  const words = s.replace(NET, ' ').replace(/(?<!\d)\d{1,2}(?!\d)/, ' ').replace(/\b(?:F?HD|UHD|SD|4K|LOCAL|TV|DT)\b/gi, ' ').split(/[^A-Za-z']+/).filter(Boolean);
  let state = '';
  if (words.length > 1 && STATES.has(words[words.length - 1])) state = words.pop();
  const city = words.join('').toLowerCase().replace(/^(?:ft|fort)(?=[a-z]{4})/, 'fort').replace(/^(?:st|saint)(?=[a-z]{4})/, 'saint');
  return city.length >= 3 && words.length <= 4 && /^[a-z']+$/.test(city) ? { net, no: no ? +no[1] : 0, city, state } : null;
}
/** The station a guide's channel id says it is ("abc16wnep.us", "loc.CBS (WFMY) Greensboro, NC", "WPIX.us"), or null. */
function stationOfId(id) {
  id = String(id || '');
  let m = ID.exec(id);
  if (m) return made(m[3].toUpperCase(), m[4], NETS[m[1]], true);
  m = PLAIN_ID.exec(id);
  if (m) return made((m[1] || m[3]).toUpperCase(), m[2] || m[4], '', false);
  m = /^(?:loc|la|ca)\.(.+)$/.exec(id);
  return m ? stationOf(m[1]) : null;
}
/**
 * A guide's channel: the stations it can be meant by, its id's first. (Its names say others now and then: a provider's id
 * put on a second station.) → [{ s, sub, net, id: it's the id's }]
 */
function stationsOf(cid, names) {
  const own = stationOfId(cid), out = own ? [{ s: own.s, sub: own.sub, net: own.net, id: true }] : [];
  for (const n of names || []) {
    const x = stationOf(n);
    if (!x) continue;
    const had = out.find((y) => y.s === x.s);
    if (had) { if (!had.net) had.net = x.net; if (!had.sub && !had.id) had.sub = x.sub; } else if (out.length < 6) out.push({ s: x.s, sub: x.sub, net: x.net, id: false });
  }
  return out;
}
/**
 * The guide's channel for a station: among those with its letters, its own network's ("CBS 5 (KALB)" is beside the NBC
 * station of those letters). list: [{ cid, sub, net, id }], all with listings; own: the id its list gives it. → cid or ''
 */
function pick(st, list, own) {
  let best = '', at = -1;
  for (const c of list || []) {
    if (st.net && c.net && st.net !== c.net) continue;
    if (c.sub && c.sub !== st.sub && !(st.net && c.net)) continue;
    const r = (c.cid === own ? 16 : 0) + (st.net && c.net ? 8 : 0) + (c.id ? 4 : 0) + (c.sub === st.sub ? 2 : 0);
    if (r > at) { at = r; best = c.cid; }
  }
  return best;
}
/**
 * What makes two lists' channels the same station, or '': its letters in brackets and its network ("CBS 2 NEW YORK NY (WCBS)", "CBS 02
 * (WCBS) NEW YORK", "CBS (WCBS)"). Without a network it may be any of a transmitter's channels. (lib/catalog.js)
 */
function sameAs(name) {
  const s = stationOf(name);
  return s && s.sure && s.net ? '@' + s.s.toLowerCase() + '.' + s.net : '';
}
/** The places a guide's channel says it's in, for its own letters only. → [{ net, no, city, state }] */
function placesOf(cid, names, own) {
  const out = [];
  for (const n of [cid.replace(/^(?:loc|la|ca)\.|\.(?:us|ca)$/g, ''), ...(names || [])]) {
    const s = stationOf(n);
    if (!s || s.s !== own) continue; // (its name for another station, or none of its own)
    const p = placeOf(n, true);
    if (p && out.length < 8 && !out.some((x) => x.net === p.net && x.no === p.no && x.city === p.city && x.state === p.state)) out.push(p);
  }
  return out;
}
/** The one station a place can mean, among those of that network there ([{ s, no, state }]), or ''. */
function theOne(p, list) {
  const by = new Map();
  for (const x of list || []) { const e = by.get(x.s) || by.set(x.s, { no: new Set(), state: new Set() }).get(x.s); if (x.no) e.no.add(x.no); if (x.state) e.state.add(x.state); }
  // (A number or state both give has to be the same one: "NBC 38 COLUMBUS" is in Georgia, "NBC 4 COLUMBUS" in Ohio.)
  const fits = [...by].filter(([, e]) => !(p.no && e.no.size && !e.no.has(p.no)) && !(p.state && e.state.size && !e.state.has(p.state)));
  return fits.length === 1 ? fits[0][0] : '';
}
module.exports = { stationOf, stationOfId, stationsOf, sameAs, placeOf, placesOf, theOne, pick };
