'use strict';
// 3.4.0: American stations are matched with the guide by their call letters (lib/stations.js): "ABC 6 KNOXVILLE (WATE)" in a list is
// abcwate.us in a guide, and never the station of another city whose name looks more like it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../lib/stations');
const { Epg } = require('../lib/epg');
const say = (x) => (x ? x.s + (x.sub ? '-' + x.sub : '') + '/' + x.net + (x.sure ? '' : '?') : null);

test('the letters in a channel’s name', () => {
  for (const [n, want] of [['ABC 6 KNOXVILLE (WATE)', 'WATE/abc'], ['CW (KFMBTV2) CHULA VISTA', 'KFMB-2/cw'], ['CW 05 (KESQ-DT8) PALM SPRINGS', 'KESQ-8/cw'], ['CBS 21 (WHP-DT) HARRISBURG', 'WHP/cbs'], ['ABC (KOLO-TV)', 'KOLO/abc'], ['NBC 4 (WRC)', 'WRC/nbc'], ['CBS 9 (KCAL) LOS ANGELES', 'KCAL/cbs'], ['FOX 13 [KSTU]', 'KSTU/fox'],
    ['NEW YORK 02 WCBS CBS NEW YORK', 'WCBS/cbs?'], ['MY 33 (KVCW-DT) LAS VEGAS', 'KVCW/my'], ['UNIVISION 34 (WUVG)', 'WUVG/univision'], ['WCBSDT', 'WCBS/'], ['2.1 WTTV-DT2', 'WTTV-2/']]) assert.strictEqual(say(S.stationOf(n)), want, n);
  for (const n of ['NBC KIDS', 'FOX WEST', 'CBS WILD', 'KUNG FU PANDA', 'WILL SMITH MOVIES', 'FOX 44 WACO TX', 'KIDS TV (KSA)', 'WWE NETWORK', 'NBC 5 [LOUISIANA]', 'MSG WESTERN', 'TLC WORLD', 'KTLA', '', null, 'x'.repeat(5000)]) assert.strictEqual(S.stationOf(n), null, String(n).slice(0, 40));
});
test('…and in a guide’s ids', () => {
  for (const [i, want] of [['abcwate.us', 'WATE/abc'], ['abc16wnep.us', 'WNEP/abc'], ['pbskued.us', 'KUED/pbs'], ['cbs57wymtdt.us', 'WYMT/cbs'], ['cbs5kalbdt2.us', 'KALB-2/cbs'], ['abc7wlstv.us', 'WLS/abc'], ['abc13ktrktv.us', 'KTRK/abc'], ['cbs35wohlcd2.us', 'WOHL-2/cbs'], ['loc.NBC (WGBC-DT2) Meridian, MS', 'WGBC-2/nbc'], ['la.UNI (WGBO) Chicago, IL', 'WGBO/univision'], ['WPIX.us', 'WPIX/?']]) assert.strictEqual(say(S.stationOfId(i)), want, i);
  for (const i of ['pbskids.us', 'foxwest.us', 'foxweather.us', 'WeTV.us', 'wwe.us', 'pbsworld.us', 'NatGeoWild.us', 'kika.de', 'BBCOne.uk', '', undefined]) assert.strictEqual(S.stationOfId(i), null, String(i));
});

/** A guide with these channels: { id: [names] }; empty: ids with nothing on. */
async function guide(channels, empty = []) {
  const e = new Epg(fs.mkdtempSync(path.join(os.tmpdir(), 'd34-st-'))), s = Date.now() - 1800e3; if (e.ready) await e.ready;
  e.sources = new Map([['g', { channels: Object.fromEntries(Object.entries(channels).map(([id, n]) => [id, { names: n, icon: '' }])), programmes: Object.fromEntries(Object.keys(channels).filter((i) => !empty.includes(i)).map((i) => [i, [{ s, e: s + 72e5, t: i }]])), last: s + 72e5 }]]); e.order = ['g'];
  const g = e._indexSteps(e._inputs()); let r; while (!(r = g.next()).done); e._indexed(r.value, true); return e;
}
test('a station gets its own listings, whatever its name is like and whatever id its list gives it', async () => {
  const e = await guide({ 'abcwate.us': ['US| ABC 06 (WATE) KNOXVILLE'], 'cbs4wcbi.us': ['US| CBS 04 (WCBI) COLUMBUS'], 'cbs10wbns.us': ['US| CBS 10 (WBNS)'], 'loc.NBC (KALB) Alexandria, LA': ['NBC 5 ALEXANDRIA'], 'cbs5kalbdt2.us': ['CBS 05 (KALB-DT2)'], 'cbs2wcbs.us': ['CBS 2 WCBS (New York)'], 'BBCOne.uk': ['BBC One'], 'abc.us': ['ABC'] });
  const of = (name, tvgId, x = {}) => e.resolve({ name, tvgId, co: 'US', ...x });
  assert.strictEqual(of('ABC 6 KNOXVILLE (WATE)'), 'abcwate.us'); assert.strictEqual(of('CBS 10 COLUMBUS OH (WBNS)', 'cbs4wcbi.us'), 'cbs10wbns.us', 'its list says another state’s');
  assert.strictEqual(of('CBS 5 (KALB) ALEXANDRIA'), 'cbs5kalbdt2.us', 'the CBS beside the NBC station of those letters'); assert.strictEqual(of('NBC 5 (KALB) ALEXANDRIA'), 'loc.NBC (KALB) Alexandria, LA'); assert.strictEqual(of('NEW YORK 02 WCBS CBS NEW YORK'), 'cbs2wcbs.us');
  assert.strictEqual(of('FOX 5 (KALB)'), null, 'no Fox of those letters'); assert.strictEqual(of('BBC One', '', { co: 'UK' }), 'BBCOne.uk'); assert.strictEqual(of('ABC'), 'abc.us');
  assert.strictEqual(of('ABC 6 KNOXVILLE (WATE)', '', { epgOverride: 'abc.us' }), 'abc.us', 'what the admin picked stays');
});
test('a station the guide hasn’t got shows nothing rather than another city’s; its network’s feed is fine', async () => {
  const e = await guide({ 'cbs6wtvr.us': ['CBS 6'], 'cbs.us': ['CBS East'], 'cbs9wrgb.us': ['CBS 6 (WRGB) ALBANY'], 'fox45wkefdt2.us': ['US| FOX 45 (WRGT) DAYTON'] }, ['cbs9wrgb.us']);
  assert.strictEqual(e.resolve({ name: 'CBS 6 (WRGB) ALBANY', tvgId: 'cbs6wtvr.us' }), null); assert.strictEqual(e.resolve({ name: 'CBS 6 (WRGB) ALBANY', tvgId: 'cbs.us' }), 'cbs.us');
  assert.strictEqual(e.resolve({ name: 'FOX 45 (WRGT) DAYTON' }), 'fox45wkefdt2.us', 'its letters are in the guide’s name for it, if not in the id'); assert.strictEqual(e.resolve({ name: 'CBS 6', tvgId: '' }), 'cbs6wtvr.us', 'a name without letters goes on as it did');
});
test('without its letters: the network, the number and the city say which station it is', async () => {
  const e = await guide({ 'nbc12wicu.us': ['US| NBC 12 (WICU) ERIE'], 'loc.NBC (KRNV) Reno, NV': ['USA - NBC 4 RENO NV (KRNV)'], 'nbc4wcmh.us': ['US| NBC 04 (WCMH) COLUMBUS'], 'nbc38wltz.us': ['US| NBC 38 (WLTZ) COLUMBUS'], 'loc.FOX (WJKT) Jackson, TN': ['FOX'], 'fox16wjkt.us': ['US| FOX 16 (WJKT) JACKSON'], 'cbs2wcbs.us': ['|US| CBS 2 WCBS (New York)'], 'foxktvi.us': ['US| FOX 02 (KTVI) ST LOUIS'], 'nbckids.us': ['NBC KIDS'], 'abc9kezi.us': ['|US| ABC 9 [SYRACUSE]'] });
  const of = (name, tvgId) => e.resolve({ name, tvgId, co: 'US' });
  assert.strictEqual(of('NBC 12 [ERIE]'), 'nbc12wicu.us'); assert.strictEqual(of('NBC 4 [RENO NV]'), 'loc.NBC (KRNV) Reno, NV'); assert.strictEqual(of('NBC 4 COLUMBUS'), 'nbc4wcmh.us'); assert.strictEqual(of('NBC 38 [COLUMBUS]'), 'nbc38wltz.us'); assert.strictEqual(of('FOX 2 SAINT LOUIS'), 'foxktvi.us'); assert.strictEqual(of('CBS 2 NEW YORK HD'), 'cbs2wcbs.us');
  assert.strictEqual(of('NBC [COLUMBUS]'), null, 'two it can be'); assert.strictEqual(of('FOX 40 [JACKSON]'), null, 'another Jackson: the one there is on 16'); assert.strictEqual(of('NBC 4 RENO TX'), null, 'another state'); assert.strictEqual(of('NBC SPORTS ERIE'), null); assert.strictEqual(of('NBC KIDS'), 'nbckids.us');
  assert.strictEqual(of('NBC 12 [ERIE]', 'nbc4wcmh.us'), 'nbc12wicu.us', 'another station’s id'); assert.strictEqual(of('NBC 12 [ERIE]', 'nbckids.us'), 'nbckids.us', 'one that isn’t a station’s is its list’s own word'); assert.strictEqual(S.placeOf('NBC 12 ERIE (WICU)'), null); assert.strictEqual(S.placeOf('x'.repeat(9999)), null);
});
test('two thousand stations and forty thousand channels take no time', async () => {
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', sign = (i) => 'W' + L[i % 26] + L[(i / 26 | 0) % 26] + L[(i / 676 | 0) % 26], ch = {}; for (let i = 0; i < 2000; i++) ch[`nbc${i % 60}${sign(i).toLowerCase()}.us`] = [`US| NBC ${i % 60} (${sign(i)}) CITY ${i}`];
  const e = await guide(ch), t = process.cpuUsage(); let n = 0; for (let i = 0; i < 40000; i++) if (e.resolve({ name: `NBC ${i % 60} CITY (${sign(i % 2400)})`, co: 'US' })) n++;
  const ms = process.cpuUsage(t).user / 1000; assert.ok(n > 30000, String(n)); assert.ok(ms < 1500, ms + ' ms');
});

/** A catalogue of these lists: { id: [[name, category], …] }; hide: names the admin has hidden (by their key in a first build). */
function catalogue(lists, hide = []) {
  const { Catalog } = require('../lib/catalog'), { Overrides } = require('../lib/overrides'); let n = 0;
  const parsed = new Map(Object.entries(lists).map(([id, l]) => [id, { items: l.map(([name, group]) => ({ name, type: 'live', url: `http://${id}/live/u/p/${++n}.ts`, group })), epgUrls: [] }]));
  const all = () => [...parsed.keys()].map((id) => ({ id, name: id, enabled: true, type: 'xtream' }));
  const c = new Catalog({ lists: { all, parsed }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
  c.overrides = new Overrides(fs.mkdtempSync(path.join(os.tmpdir(), 'd34-ov-'))); c.build();
  return { c, build: () => { c.build(); return c; }, by: (name) => c.items.find((i) => i.n === name), names: () => c.items.map((i) => i.n).sort() };
}
test('a station that every list writes another way is one channel, with each list’s copy behind it', () => {
  const x = catalogue({ A: [['US| CBS 2 NEW YORK NY (WCBS)', 'USA| CBS'], ['US| CBS 5 (KALB) ALEXANDRIA', 'USA| CBS'], ['US| ABC 6 KNOXVILLE (WATE)', 'USA| ABC']], B: [['US| CBS 02 (WCBS) NEW YORK', 'US| LOCAL - CBS'], ['US| NBC 5 (KALB) ALEXANDRIA', 'US| LOCAL - NBC'], ['US| ABC KNOXVILLE NEWS (WATE)', 'US| PRIME']], C: [['CBS (WCBS)', 'US LOCALS'], ['US| PBS KIDS (WTCI) CHATTANOOGA', 'PBS'], ['US| PBS (WTCI) CHATTANOOGA', 'PBS']] });
  const cbs = x.c.items.filter((i) => /WCBS/.test(i.n)); assert.strictEqual(cbs.length, 1, x.names().join(' | ')); assert.strictEqual(cbs[0].n, 'CBS 2 NEW YORK NY (WCBS)', 'the first list’s'); assert.deepStrictEqual([cbs[0].src, ...cbs[0].alts.map((a) => a.l)], ['A', 'B', 'C']);
  assert.strictEqual(x.c.items.filter((i) => /KALB/.test(i.n)).length, 2, 'two networks on one transmitter are two channels'); assert.strictEqual(x.c.items.filter((i) => /WATE/.test(i.n)).length, 2, 'its news around the clock is another channel'); assert.strictEqual(x.c.items.filter((i) => /WTCI/.test(i.n)).length, 2);
  // What was saved by another list's copy goes with it, and the channel's own key stays from one build to the next.
  const k = cbs[0].k; x.build(); assert.strictEqual(x.c.items.find((i) => /WCBS/.test(i.n)).k, k);
});
test('copies the admin has hidden stay hidden, and don’t hide the one that was kept', () => {
  const lists = { A: [['US| CBS 2 NEW YORK NY (WCBS)', 'USA| CBS']], B: [['US| CBS 02 (WCBS) NEW YORK', 'US| LOCAL - CBS']], C: [['US| CBS (WCBS)', 'US LOCALS']] };
  const key = (name, l) => { const y = catalogue({ [l]: lists[l] }); return y.c.items.find((i) => i.n === name).k; };
  const a = key('CBS 2 NEW YORK NY (WCBS)', 'A'), b = key('CBS 02 (WCBS) NEW YORK', 'B');
  for (const [hidden, want] of [[[b], ['A', 'C']], [[a], ['B', 'C']], [[a, b], ['C']]]) { const x = catalogue(lists); for (const k of hidden) x.c.overrides.d.ch[k] = { hide: 1 }; x.build(); const l = x.c.items; assert.strictEqual(l.length, 1, JSON.stringify(hidden)); assert.deepStrictEqual([l[0].src, ...(l[0].alts || []).map((y) => y.l)], want); }
});

test('another country’s channel of that name isn’t taken when it’s in another language', async () => {
  const e = await guide({ 'Lifetime.br': ['Lifetime'], 'HBO2.ro': ['HBO 2'], 'HBO2.us': ['HBO 2 East'], 'ESPNDeportes.mx': ['ESPN Deportes'], 'Euronews.fr': ['Euronews'], 'SkySportF1.it': ['Sky Sport F1'], 'RTE1.ie': ['RTE 1'], 'TF1.fr': ['TF1'] });
  const of = (name, co, x) => e.resolve({ name, co, ...x });
  assert.strictEqual(of('LIFETIME', 'US'), null); assert.strictEqual(of('LIFETIME', 'BR'), 'Lifetime.br'); assert.strictEqual(of('LIFETIME', ''), 'Lifetime.br', 'nobody says where it is: as before');
  assert.strictEqual(of('HBO 2', 'US', { tvgId: 'HBO2.ro', lg: ['en'] }), 'HBO2.us', 'its list gives it the Romanian one’s id'); assert.strictEqual(of('HBO Deluxe', 'US', { tvgId: 'HBO2.ro' }), 'HBO2.ro', 'nothing better: its list’s word');
  assert.strictEqual(of('ESPN DEPORTES', 'US', { lg: ['es'] }), 'ESPNDeportes.mx', 'a Spanish one in America'); assert.strictEqual(of('EURONEWS', 'US'), 'Euronews.fr', 'the same everywhere'); assert.strictEqual(of('RTE 1', 'UK'), 'RTE1.ie'); assert.strictEqual(of('TF1', 'CA'), 'TF1.fr');
});
test('a well-known channel is one in its country, however each list spells that and its name', () => {
  const x = catalogue({ A: [['UK| HISTORY', 'UK| DOCUMENTARY'], ['US| HISTORY', 'US| GENERAL'], ['US| TLC', 'US| GENERAL'], ['US| DISCOVERY', 'US| GENERAL'], ['US| HBO (EAST)', 'US| MOVIES'], ['US| HBO (WEST)', 'US| MOVIES'], ['US| NFL', 'US| SPORTS'], ['US| DOCUMENTARY', 'US| GENERAL'], ['US| THE OUTDOOR CHANNEL', 'US| SPORTS']], B: [['USA| HISTORY', 'USA| ENTERTAINMENT'], ['USA| TLC EAST', 'USA| ENTERTAINMENT'], ['USA| DISCOVERY CHANNEL EAST', 'USA| ENTERTAINMENT'], ['USA| HBO', 'USA| MOVIES'], ['USA| NFL NETWORK', 'USA| SPORTS'], ['USA| DOCUMENTARY+', 'USA| GENERAL'], ['USA| OUTDOOR NETWORK', 'USA| SPORTS']], C: [['CA| HISTORY', 'CA| GENERAL'], ['US| HISTORY CHANNEL', 'US| GENERAL']] });
  const l = (n, co) => { const i = x.c.items.find((y) => y.n === n && (!co || y.co === co)); return i && [i.src, ...(i.alts || []).map((a) => a.l)].join(''); };
  assert.strictEqual(l('HISTORY', 'US'), 'ABC'); assert.strictEqual(l('HISTORY', 'UK'), 'A'); assert.strictEqual(l('HISTORY', 'CA'), 'C'); assert.strictEqual(l('TLC'), 'AB'); assert.strictEqual(l('DISCOVERY'), 'AB'); assert.strictEqual(l('HBO (EAST)'), 'AB'); assert.strictEqual(l('HBO (WEST)'), 'A', 'hours behind');
  for (const n of ['NFL', 'NFL NETWORK', 'DOCUMENTARY', 'DOCUMENTARY+', 'THE OUTDOOR CHANNEL', 'OUTDOOR NETWORK']) assert.ok(l(n) && l(n).length === 1, n + ' ' + l(n));
});

test('"+1" and an American channel’s western feed have the main channel’s listings, one and three hours later', async () => {
  const { laterThan } = require('../lib/epg');
  for (const n of ['BBC ONE WEST', 'CANAL+ 1', 'ESPN+ 2', '+1']) assert.strictEqual(laterThan(n, 'UK'), null, n); for (const n of ['FOX WEST', 'FOX NEWS WEST', 'ESPN WEST', 'KEY WEST', 'GOLF CHANNEL WEST']) assert.strictEqual(laterThan(n, 'US'), null, n);
  const { Catalog } = require('../lib/catalog'), e = await guide({ 'ITV1.uk': ['ITV 1'], 'itv2plus1.uk': ['ITV 2 +1'], 'AMC.us': ['AMC'], 'hbowest.us': ['HBO West'], 'hbo.us': ['HBO'], 'DiscoveryID.za': ['Discovery ID'] });
  let n = 0; const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'xtream' }], parsed: new Map([['A', { items: [['UK| ITV 1', ''], ['UK| ITV 1 +1', ''], ['UK| ITV 2 +1', ''], ['US| AMC', 'AMC.us'], ['US| AMC WEST', 'AMC.us'], ['US| HBO WEST', ''], ['US| HBO', ''], ['US| DISCOVERY ID WEST', '']].map(([name, tvgId]) => ({ name, tvgId, type: 'live', url: `http://p/live/u/p/${++n}.ts`, group: name.slice(0, 2) + '| TV' })), epgUrls: [] }]]) }, epg: e, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.keepLangs = () => null; c.build();
  const of = (x) => { const i = c.items.find((y) => y.n === x); return [i.epg, i.late || 0, Catalog.compact(i).sh || 0]; };
  assert.deepStrictEqual(of('ITV 1 +1'), ['ITV1.uk', 1, 1]); assert.deepStrictEqual(of('ITV 1'), ['ITV1.uk', 0, 0]); assert.deepStrictEqual(of('ITV 2 +1'), ['itv2plus1.uk', 0, 0], 'its own'); assert.deepStrictEqual(of('AMC WEST'), ['AMC.us', 3, 3], 'its list gives it the eastern one’s id'); assert.deepStrictEqual(of('AMC'), ['AMC.us', 0, 0]); assert.deepStrictEqual(of('HBO WEST'), ['hbowest.us', 0, 0]); assert.deepStrictEqual(of('HBO'), ['hbo.us', 0, 0]);
  assert.strictEqual(of('DISCOVERY ID WEST')[0], undefined, 'South Africa’s has nothing to do with it');
  // The list, or the admin, says how far it's shifted: that.
  const w = c.items.find((y) => y.n === 'AMC WEST'); w.eoff = 2; c.epgChanged(); assert.deepStrictEqual(of('AMC WEST'), ['AMC.us', 0, 2]);
});
test('a guide’s own way of writing a channel (where it’s from, how it’s sent) is no reason to miss it, in its own country', async () => {
  const e = await guide({
    'DiscoveryChannel.us': ['USA - DISCOVERY HD'], 'discoverychannel.us': ['US| DISCOVERY CHANNEL HD'], 'discovery.no': ['Discovery'], 'tvlandeast.us': ['USA - TV LAND HD'], 'sundancetv.us': ['|US| Sundance ᴴᴰ'], 'sundance.es': ['Sundance'],
    'independentfilmchannel.us': ['US| IFC HD'], 'turnerclassicmovies.us': ['US| TCM HD'], 'tcm.es': ['TCM'], 'bbc2.uk': ['|UK| BBC 2 ᵁᴴᴰ'], 'bbctwo.nl': ['BBC Two'], 'skysportsf1.uk': ['NOW| SKY SPORTS F1'], 'theweathernetwork.ca': ['CA| THE WEATHER NETWORK'],
    // (What a provider calls another channel's id.)
    'setmax.us': ['|US| CINEMAX EAST ᴴᴰ'], 'nyclifewnye.us': ['|US| HISTORY'], 'historychannel.us': ['|US| H2'], 'foxabcwvii.us': ['|US| FOX ᴴᴰ'], 'NickTOONS.za': ['NickTOONS'], 'nicktoons.za': ['|DSTV| NickTOONS'], 'onegospel.za': ['|DSTV|  One Gospel'],
  }, ['DiscoveryChannel.us', 'NickTOONS.za']);
  const of = (name, co, tvgId) => e.resolve({ name, co, tvgId, lg: ['en'] });
  assert.strictEqual(of('DISCOVERY', 'US', 'DiscoveryChannel.us'), 'discoverychannel.us', 'the same id in another case, in a guide that has listings'); assert.strictEqual(of('DISCOVERY', 'US'), 'discoverychannel.us');
  assert.strictEqual(of('TV LAND', 'US'), 'tvlandeast.us'); assert.strictEqual(of('SUNDANCE', 'US'), 'sundancetv.us'); assert.strictEqual(of('IFC', 'US'), 'independentfilmchannel.us'); assert.strictEqual(of('TCM (EAST)', 'US'), 'turnerclassicmovies.us');
  assert.strictEqual(of('BBC TWO', 'UK'), 'bbc2.uk'); assert.strictEqual(of('SKY SPORT F1', 'UK'), 'skysportsf1.uk'); assert.strictEqual(of('THE WEATHER CHANNEL', 'CA'), null, 'another channel');
  assert.strictEqual(of('CINEMAX (EAST)', 'US'), null); assert.strictEqual(of('HISTORY', 'US'), 'historychannel.us'); assert.strictEqual(of('FOX', 'US'), null, 'one town’s station'); assert.strictEqual(of('ONE GOSPEL', 'SA', 'NickTOONS.za'), 'onegospel.za');
});

test('a channel’s “+” is another channel, also written “Plus”', () => {
  const { nearName } = require('../lib/catalog'), { SERVICE_PLUS } = require('../lib/util');
  const b = (n) => (nearName(n, 'US') || {}).b;
  assert.strictEqual(b('NESN+'), b('NESN Plus')); assert.notStrictEqual(b('NESN+'), b('NESN'));
  assert.strictEqual(b('AMC+'), b('AMC PLUS')); assert.strictEqual(b('MeTV'), b('MeTV Network East'));
  for (const n of ['NESN+', 'MeTV+', 'ME TV +', 'NBCS Chicago+', 'V Sport+']) assert.ok(SERVICE_PLUS.test(n), n);
  for (const n of ['NESN', 'ITV +1', 'QVC+', 'Surplus']) assert.ok(!SERVICE_PLUS.test(n), n);
  assert.strictEqual(nearName('ITV +1', 'UK'), null);
});
