'use strict';
/**
 * Which channels people know (3.2.0), so Live TV, the guide and On later start with those and not with number 1 of a
 * provider's list. Providers number by country and package, a household knows perhaps fifty of its thousands of
 * channels, and nothing in a list says which: "CNN" is there twenty times, "CNBC World" in as many lists as "CNN".
 *
 *   fame(it, region) → { fm: 1–50, fk: the station } or null when it isn't one of them
 *
 * fk is the same for every copy of a station (its HD and SD ones, another country's list's) so that a page can show it
 * once. region: the household's country (Admin → Categories). Another country's stations count for less than half.
 */

// In the order most people there would name them. | separates names of the same station; spaces and capitals don't count.
const STATIONS = {
  US: `abc, cbs, nbc, fox, espn|espn 1, cnn, fox news, ms now|msnbc, tnt, tbs, usa|usa network, espn 2, nfl network, fs1|fox sports 1, hallmark, hgtv, fx, a and e|a e, amc,
    history, discovery, hbo, food network|food, tlc, bravo, nbc news now|nbc news, comedy central, disney, nickelodeon|nick, cartoon network, paramount network|paramount, syfy, lifetime, cnbc, fox business, the weather|weather,
    nba tv, mlb network|mlb, nhl network|nhl, nfl redzone|redzone, golf, mtv, pbs, cw, national geographic|nat geo, freeform, investigation discovery|id, animal planet, tcm|turner classic movies, tru tv, e|e entertainment, fxx, bet, vh 1, cmt, travel, own|oprah winfrey network, we tv, ion,
    hallmark mystery|hallmark movies and mysteries|hallmark movies mysteries, lmn|lifetime movies|lifetime movie network, showtime, starz, cinemax, hbo 2, mgm plus|epix|mgm, fxm|fx movie, ifc, sundance tv|sundance, bbc america, hln, newsnation, newsmax, abc news live|abc news, cbs news|cbs news 24 7, bloomberg, c span 1|c span,
    fs2|fox sports 2, espn u, espn news, sec network|sec, acc network|acc, big ten network|btn|big ten, cbs sports network|cbs sports, nbc sports, tennis, marquee sports network, yes network|yes, nesn, msg, universo, telemundo, univision, unimas, espn deportes, fox deportes, tudn,
    disney junior|disney jr, disney xd, nick jr|nick junior, nicktoons, teennick, boomerang, pbs kids, adult swim, baby tv, universal kids,
    me tv, tv land, gsn|game show network, oxygen, science, smithsonian, motor trend, cooking, magnolia network|magnolia, destination america, american heroes|ahc, nat geo wild|national geographic wild, history 2|h 2, fyi, viceland|vice tv|vice, crime and investigation, court tv, reelz, insp, up tv|up, hallmark family|hallmark drama, great american family,
    ion mystery, laff, grit, cozi tv|cozi, antenna tv, bounce tv|bounce, start tv, heroes and icons|h and i, comet, charge, buzzr, get tv, movies, ion plus, hbo comedy, hbo family, hbo signature, hbo zone, hbo drama, hbo hits, hbo movies, showtime 2, showtime extreme, starz encore|encore, starz edge, starz cinema, starz comedy, starz kids and family, more max|moremax, action max|actionmax,
    fox weather, accu weather|accuweather, cnn international, bbc world news|bbc news, sky news, al jazeera english|al jazeera, france 24 english|france 24, i24 news, cnbc world, c span 2, c span 3, tv one, bet her, aspire, axs tv|axs, fuse, logo, mtv 2, mtv live, mtv classic, bet jams, revolt, ovation, outdoor, sportsman, pursuit, rfd tv|rfd, cowboy, tastemade, dog tv, qvc, hsn`,
  UK: `bbc one|bbc 1|bbc one london, itv 1|itv|itv 1 london, bbc two|bbc 2, channel 4|channel 4 london, channel 5|5, sky news, bbc news, sky sports main event, sky sports premier league, sky sports football, tnt sports 1, e 4, dave, film 4, itv 2, bbc three|bbc 3, bbc four|bbc 4, sky atlantic, sky max, sky one|sky showcase, sky sports f1, sky sports cricket, sky sports golf, sky sports action, sky sports arena|sky sports plus|sky sports mix, sky sports news, sky sports tennis, tnt sports 2, tnt sports 3, tnt sports 4,
    more 4, itv 3, itv 4, itv be, gold|u and gold, alibi|u and alibi, w|u and w, sky witness, sky crime, sky comedy, sky arts, sky documentaries, sky nature, sky history, sky cinema premiere, sky cinema hits, sky cinema action, sky cinema comedy, sky cinema family, sky cinema thriller, sky cinema drama, sky cinema greats, cbbc, cbeebies, gb news, talk tv, quest, quest red, yesterday|u and yesterday, drama|u and drama, really, 5 usa, 5 star, 5 action, channel 4 seven|4 seven, comedy central, mtv, discovery, animal planet, tlc, dmax, national geographic|nat geo, nat geo wild, syfy, cartoon network, nickelodeon|nick, nick jr, disney, boomerang, premier sports 1, premier sports 2, eurosport 1, eurosport 2, mutv, lfctv|lfc tv, racing tv, sky sports racing, s 4 c, bbc scotland, bbc alba, stv, utv, cnn, bloomberg, film 4 plus 1, talking pictures tv, challenge, pick, sky mix, cbs reality, hgtv, food network, investigation discovery|id`,
  CA: `cbc, ctv, global, city tv|city, tsn 1|tsn, tsn 2, sportsnet|sportsnet ontario|sportsnet east, sportsnet one, cp 24, cbc news network|cbc news, ctv news channel|ctv news, tsn 3, tsn 4, tsn 5, sportsnet pacific, sportsnet west, sportsnet 360, crave 1|crave, crave 2, crave 3, hbo 1|hbo, ctv 2, ctv drama, ctv comedy, ctv sci fi, ctv life, much, showcase, w network|w, history, hgtv, food network, slice, discovery, national geographic, the weather network|weather network, ytv, treehouse, teletoon|cartoon network, family, omni 1, omni 2, noovo, tva, ici rdi|rdi, rds, rds 2, tva sports, tvo, chch, aptn, ici radio canada tele|radio canada, lcn, starz, super channel, adult swim, disney, bnn bloomberg|bnn, cottage life, e, much music`,
  AU: `abc, abc tv, seven|7|channel 7, nine|9|channel 9, ten|10|channel 10, sbs, fox league|fox sports 502, fox footy|fox sports 504, fox cricket|fox sports 501, fox sports 503, fox sports 505, fox sports 506, fox sports news, espn, espn 2, sky news|sky news australia, abc news, 7 mate, 7 two, 9 go, 9 gem, 9 life, 10 bold, 10 peach|10 peach comedy, sbs viceland, sbs world movies, sbs food, nitv, abc kids, abc me, fox 8, fox showcase, fox one, fox crime, fox comedy, fox classics, lifestyle, discovery, bein sports 1, bein sports 2, bein sports 3, sky racing 1`,
  NZ: `tvnz 1, tvnz 2, three, sky sport 1, sky sport 2, sky sport 3, sky sport 4, sky open|prime, duke|tvnz duke, bravo, maori television|whakaata maori, eden, rush, sky sport premier league, sky sport news`,
  IE: `rte one|rte 1, rte 2|rte two, virgin media one, virgin media two, virgin media three, tg 4, rte news, rte jr|rte junior, sky news, premier sports 1, tnt sports 1`,
  FR: `tf 1, france 2, france 3, m 6, canal plus, france 5, arte, c 8, w 9, tmc, tfx, bfm tv, cnews, lci, france info|franceinfo, l equipe, cstar, gulli, 6 ter, rmc story, rmc decouverte, rmc sport 1, bein sports 1, canal plus sport, canal plus foot, canal plus cinema, eurosport 1, eurosport 2, paris premiere, teva, cherie 25, tv 5 monde`,
  DE: `das erste|ard, zdf, rtl, sat 1, pro 7|prosieben, vox, kabel eins, rtl 2|rtl zwei, sky sport news, sky sport bundesliga 1|sky sport bundesliga, sky sport premier league, sport 1, eurosport 1, dazn 1, dazn 2, ntv|n tv, welt, arte, 3 sat, zdf neo, zdf info, super rtl, kika, nitro, sixx, tele 5, dmax, phoenix, wdr, ndr, br, mdr, swr, hr`,
  ES: `la 1, antena 3, telecinco, cuatro, la sexta, la 2, movistar laliga, m laliga, dazn laliga, dazn 1, dazn f1, teledeporte, movistar plus, neox, nova, fdf, energy, divinity, boing, clan, 24 h, gol play, eurosport 1`,
  IT: `rai 1, rai 2, rai 3, canale 5, italia 1, rete 4, la 7, tv 8, nove, sky sport 24, sky sport uno, sky sport calcio, sky sport serie a, dazn 1, rai news 24, sky tg 24, rai 4, rai sport, rai movie, rai premium, iris, cielo, real time, dmax`,
  NL: `npo 1, npo 2, npo 3, rtl 4, rtl 5, rtl 7, rtl 8, sbs 6, net 5, veronica, espn 1, espn 2, espn 3, espn 4, ziggo sport, ziggo sport select, eurosport 1, discovery, national geographic`,
  MX: `las estrellas, azteca uno, azteca 7, canal 5, canal once, imagen, foro tv, tudn, espn, fox sports, milenio`,
  BR: `globo, sbt, record, band, sportv, sportv 2, sportv 3, premiere, espn, globonews|globo news, cnn brasil, multishow, gnt, telecine premium`,
  IN: `star plus, zee tv, sony|sony tv, colors, star sports 1, star sports 1 hindi, sony sports ten 1, aaj tak, ndtv, ndtv 24x7, republic tv, star gold, zee cinema, times now, sab|sony sab`,
};
// Where most people live: a network's own station there stands for the network when it has no feed of its own with a guide.
const MARKETS = ['new york', 'los angeles', 'chicago', 'philadelphia', 'dallas', 'houston', 'atlanta', 'washington', 'boston', 'san francisco', 'phoenix', 'seattle', 'tampa', 'detroit', 'minneapolis',
  'miami', 'denver', 'orlando', 'cleveland', 'sacramento', 'charlotte', 'portland', 'st louis', 'pittsburgh', 'indianapolis', 'baltimore', 'nashville', 'san diego', 'raleigh', 'kansas city', 'las vegas', 'milwaukee', 'cincinnati', 'columbus', 'san antonio', 'austin'];
const CALLS = { wabc: 0, wcbs: 0, wnbc: 0, wnyw: 0, wnet: 0, wpix: 0, kabc: 1, kcbs: 1, knbc: 1, kttv: 1, kcet: 1, ktla: 1, wls: 2, wbbm: 2, wmaq: 2, wfld: 2, wttw: 2, wgn: 2, wpvi: 3, kyw: 3, wcau: 3, wtxf: 3, wfaa: 4, ktvt: 4, kxas: 4, kdfw: 4, ktrk: 5, khou: 5, kprc: 5, kriv: 5,
  wsb: 6, wxia: 6, waga: 6, wjla: 7, wusa: 7, wrc: 7, wttg: 7, wcvb: 8, wbz: 8, wbts: 8, wfxt: 8, wgbh: 8, kgo: 9, kpix: 9, kntv: 9, ktvu: 9, knxv: 10, kpho: 10, kpnx: 10, ksaz: 10, komo: 11, kiro: 11, king: 11, kcpq: 11 };

/** Letters and digits only, the way names are looked up: "ESPN 2" and "ESPN2" are one. */
const plain = (n) => String(n || '').replace(/[\u00b2\u00b3\u00b9\u1d2c-\u1d6a\u2070-\u209f]/g, '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/['’.!]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const joined = (n) => n.replace(/ /g, '');
const TABLE = {};
for (const [cc, text] of Object.entries(STATIONS)) {
  const list = text.split(',').map((x) => x.trim()).filter(Boolean), m = TABLE[cc] = new Map();
  // (From 50 for the first down to 18: quickly at first — everybody knows ten — then slowly.)
  list.forEach((names, i) => { const fm = Math.round(18 + 32 * Math.pow(1 - i / list.length, 1.6)); const all = names.split('|'); for (const n of all) if (!m.has(joined(n))) m.set(joined(n), { fm, fk: (cc === 'US' ? '' : cc.toLowerCase() + ':') + joined(all[0]) }); });
}
const QUALITY = /\b(?:hd|fhd|uhd|sd|4k|8k|hevc|h265|h264|raw|backup|bk\d?|1080p?|720p?|2160p?|60 ?fps|50 ?fps|hdr|vip|lq|hq|dolby|alt|feed|live)\b/g;
const COUNTRY = { us: 'US', usa: 'US', uk: 'UK', gb: 'UK', ca: 'CA', au: 'AU', nz: 'NZ', ie: 'IE', fr: 'FR', de: 'DE', es: 'ES', it: 'IT', nl: 'NL', mx: 'MX', br: 'BR', in: 'IN' };
const NET = /^(abc|cbs|nbc|fox|pbs|cw|the cw)\b/;

function look(cc, n) {
  const m = TABLE[cc];
  if (!m) return null;
  let hit = m.get(joined(n));
  // ("The Weather Channel", "Discovery Channel", "NBC East", "Fox News US": the words that say nothing taken off, one at a time.)
  for (let i = 0, was = ''; !hit && i < 5 && n !== was; i++) {
    was = n;
    n = n.replace(/ (?:east|eastern|us|usa|channel|network|tv|national|en|english|america|et)$/, '').replace(/^the (?=.)/, '');
    if (n !== was) hit = m.get(joined(n));
  }
  return hit || null;
}

/** it: a catalogue item (n, sc or co). → { fm, fk } or null. */
function fame(it, region = 'US') {
  let n = plain(it.n), cc = '';
  for (const x of it.sc || []) if (x.length === 4 && x.startsWith('c:')) { cc = x.slice(2); break; }
  if (!cc && it.co) cc = COUNTRY[String(it.co).toLowerCase()] || String(it.co).toUpperCase();
  const tag = /^(us|usa|uk|gb|ca|au|nz|ie) (?=.)/.exec(n);
  if (tag && !(tag[1] === 'usa' && /^usa network|^usa (?:east|west)?$/.test(n))) { if (!cc) cc = COUNTRY[tag[1]]; n = n.slice(tag[0].length); }
  n = n.replace(QUALITY, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return null;
  let west = false;
  const w = n.replace(/ (?:west|pacific|west coast)$/, '');
  if (w !== n && w) { west = true; n = w; }
  const later = / (?:plus )?1$/.test(n) && / plus 1$/.test(n); // (Film4 +1: an hour behind)
  if (later) n = n.replace(/ plus 1$/, '');
  const own = cc && cc !== region ? look(cc, n) : null, home = look(region, n);
  let hit = null;
  if (cc === region || !cc) hit = home && { fm: home.fm * (cc ? 1 : 0.8), fk: home.fk };
  // (The same name in another country's list: that country's own station when it has one — TLC in the UK — else ours, less.)
  else if (own) hit = { fm: own.fm * 0.45, fk: own.fk };
  else if (home) hit = { fm: home.fm * 0.6, fk: home.fk };
  if (!hit && !cc) for (const c in TABLE) { const o = c !== region && look(c, n); if (o) { hit = { fm: o.fm * 0.35, fk: o.fk }; break; } }
  if (!hit && (region === 'US' || cc === 'US') && (!cc || cc === 'US')) {
    // A network's local station: "ABC 7 CHICAGO IL (WLS)", "CBS WBBM", "NBC 04 KNBC LOS ANGELES".
    const net = NET.exec(n);
    if (net && !/\b(?:news|sports?|plus|deportes|soul|business|weather|nation|series|movies?|kids|dateline|golf|universo)\b/.test(n)) {
      const call = /(?:^| )([kw][a-z]{2,3})(?: (?:dt|cd|ld|tv)\d?)?(?= |$)/.exec(n.slice(net[0].length));
      let at = call && Object.prototype.hasOwnProperty.call(CALLS, call[1]) ? CALLS[call[1]] : -1;
      if (at < 0) at = MARKETS.findIndex((x) => (' ' + n + ' ').includes(' ' + x + ' '));
      const nk = net[1].replace('the ', '');
      if (at >= 0 || call || /\d/.test(n)) hit = { fm: (at >= 0 ? 17 - at * 0.25 : 5) * (region === 'US' ? 1 : 0.4), fk: 'l:' + nk + (call ? call[1] : joined(n)) };
    }
  }
  if (!hit) return null;
  return { fm: Math.max(1, Math.round(hit.fm * (later ? 0.4 : west ? 0.45 : 1))), fk: hit.fk + (west ? '-w' : later ? '-1' : '') };
}

// (Asked for every channel each time a device's catalogue is put together: kept with the channel until its name or country changes.)
const kept = new WeakMap();
let region = () => 'US';
/** The same, for the household's country, kept. */
function of(it) {
  const r = region(), had = kept.get(it);
  if (had && had.n === it.n && had.sc === it.sc && had.r === r) return had.v;
  const v = fame(it, r);
  kept.set(it, { n: it.n, sc: it.sc, r, v });
  return v;
}

module.exports = { fame, of, plain, STATIONS, setRegion: (fn) => { region = fn; }, region: () => region() };
