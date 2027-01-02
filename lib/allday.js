'use strict';
/**
 * Providers' channels that show one series all day, "24/7 THE HARBOUR", and the series of the catalogue each is (3.4.0):
 * they have no guide and mostly no logo, so two thousand of them were a name and two letters. A device shows that series'
 * poster and what it's about, with the way to the series itself, where one can start at the beginning.
 *
 *   for (const _ of link(items)) …   → it.sr (the series' key) and it.sp (its poster, where the channel has no picture of its own)
 *
 * Only where the name says so beyond doubt: the same words as one series' title, or as one that's far better known than any
 * other of that name; and among channels that show films too, not where a film of that name is the better known.
 */
/** A name as it's compared: "24/7 The Harbour's End HD" → "harboursend"; '' when there's nothing to go by. */
const key = (n) => {
  const k = String(n || '').replace(/^\s*(?:24\s*[/-]?\s*7\s*[:|-]?\s*)+/i, '').replace(/\s*\b24\s*\/?\s*7\s*$/i, '').replace(/\s+(?:hd|fhd|uhd|4k|sd)\s*$/i, '')
    .toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’.!]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the (?=.)/, '').replace(/ /g, '');
  return k.length > 2 ? k : '';
};
// "24/7 SOME ACTOR" in the actors' shelf, "24/7 HARBOUR MOVIES", "24/7 KIDS 5": nobody's series.
const NOT = /\b(?:movies?|films?|box ?office|on.?demand|collection|channel|stand.?up)\b|^\s*(?:24\s*\/?\s*7\s*)?(?:kids|comedy|drama|action|crime|horror|cartoons?|reality|classics?|series|shows?|netflix|disney|hbo|prime|apple|hulu|peacock|paramount|discovery)\W*(?:\d+|24\s*\/?\s*7)?\s*$/i;
const ACTORS = /actors?|actress|artists?|stars\b/i;
// Shelves that are of series, not of films as well.
const SERIES_SHELF = /shows?|series|drama|comedy|crime|reality|cartoon|sci-?fi|sitcom|soaps?|anime|documentar|prime|disney|adventure/i;
const MIXED = /movies?|films?|cinema|box ?office/i;

const PLAIN = /^[A-Za-z0-9 ,:.!'’-]*$/;
/** A generator (a breath now and then): links the channels of these items. → how many */
function* link(items) {
  const chans = [], want = new Set(), logos = new Map();
  let n = 0;
  for (const it of items) {
    if ((++n & 2047) === 0) yield;
    if (it.t !== 'live') continue;
    if (it.sr) { delete it.sr; delete it.sp; }
    const g = `${it.rg || ''} ${it.g || ''}`;
    if (it.rn || !(it.sc ? it.sc.includes('g:247') : /\b24\s*\/?\s*7\b/.test(it.n + ' ' + g))) continue;
    if (it.logo) logos.set(it.logo, (logos.get(it.logo) || new Set()).add(key(it.n)));
    if (ACTORS.test(g) || NOT.test(it.n)) continue;
    const k = key(it.n), less = key(String(it.n).replace(/\s+\d{1,2}\s*$/, '')); // ("24/7 THE HARBOUR 2": its second channel, unless a series is called that)
    if (!k) continue;
    want.add(k); if (less) want.add(less);
    chans.push({ it, k, less, mixed: MIXED.test(g) || !SERIES_SHELF.test(g) });
  }
  if (!chans.length) return 0;
  const firsts = new Set(); for (const k of want) firsts.add(k.slice(0, 4));
  const shows = new Map(), films = new Map(), votes = (x) => x.vo || 0;
  for (const it of items) {
    if ((++n & 1023) === 0) yield;
    if ((it.t !== 'show' && it.t !== 'movie') || it.adult) continue;
    // (By the first four letters, the rest of 90,000 names aren't worked out; with an accent or a sign among them, one is.)
    const a = it.n.slice(0, 18);
    if (PLAIN.test(a)) { const f = a.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '').slice(0, 4); if (f.length === 4 && !firsts.has(f)) continue; }
    const k = key(it.n);
    if (!want.has(k)) continue;
    if (it.t === 'movie') { if (!(films.get(k) >= votes(it))) films.set(k, votes(it)); continue; }
    const l = shows.get(k);
    if (l) l.push(it); else shows.set(k, [it]);
  }
  const which = new Map();
  /** The one series of that name, or null. */
  const one = (k) => {
    if (which.has(k)) return which.get(k);
    const l = (shows.get(k) || []).sort((a, b) => votes(b) - votes(a));
    let it = l[0] || null;
    if (it && l[1] && votes(it) < votes(l[1]) * 4 + 20) it = null;
    // (One word, and hardly anybody knows the series: it can be anything.)
    if (it && votes(it) < 20 && !/\s/.test(it.n.replace(/^the\s+/i, '').trim())) it = null;
    which.set(k, it);
    return it;
  };
  let linked = 0;
  for (const { it, k, less, mixed } of chans) {
    const by = shows.has(k) ? k : less, show = by && one(by);
    const film = films.get(by) || 0;
    if (!show || film > votes(show) * (mixed ? 1 : 50)) continue;
    it.sr = show.k;
    // (A picture that five of these share is the shelf's, not the channel's.)
    const pic = show.poster || show.logo;
    if (pic && (!it.logo || logos.get(it.logo).size >= 5)) it.sp = pic;
    linked++;
  }
  return linked;
}

module.exports = { link, key };
