// Which guide channel a channel of the lists gets its listings from: its own, or none — never another's (3.0.12).
// (The full size, with its numbers: SIZE=33000 GUIDE=27000 SHOW=1 node --test test/d26-forkc.test.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Epg } = require('../lib/epg');
const { Catalog } = require('../lib/catalog');

/** guides: [{ id: [names] }, …]; every channel in them has something on, but those named in `empty`. */
function guide(guides, empty = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd26c-')), now = Date.now(), p = [{ s: now - 1e6, e: now + 1e7, t: 'X' }];
  const e = new Epg(dir);
  guides.forEach((g, i) => e.setSource('g' + i, { channels: Object.fromEntries(Object.entries(g).map(([k, names]) => [k, { names }])), programmes: Object.fromEntries(Object.keys(g).filter((k) => !empty.includes(k)).map((k) => [k, p])) }));
  e.setOrder(guides.map((g, i) => 'g' + i));
  fs.rmSync(dir, { recursive: true });
  return e;
}
/** The catalogue made of these names (or [name, more]), each in a list of its own so that none is another's backup. */
function linked(epg, names, group = 'General') {
  const items = names.map((x) => (Array.isArray(x) ? x : [x, {}])).map(([name, more], i) => ({ name, type: 'live', url: 'http://p/' + i + '.ts', group, tvgId: '', tvgName: name, ...more }));
  epg.useOnly = null; // (every programme stays in memory: nothing here is on the disk)
  const c = new Catalog({ lists: { all: () => [{ id: 'A', name: 'A', enabled: true, type: 'url' }], parsed: new Map([['A', { items, epgUrls: [] }]]) }, epg, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  const t0 = process.hrtime.bigint();
  c.build();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const by = new Map();
  for (const it of c.items) for (const u of [it.u, ...(it.alts || []).map((a) => a.u)]) by.set(u, it.epg || null);
  return { of: items.map((x) => by.get(x.url)), c, ms };
}

test('a channel of one country gets that country’s listings when several have a channel of its name', () => {
  const e = guide([{ 'Discovery.us': ['Discovery Channel'], 'CNN.us': ['CNN'] }, { 'Discovery.uk': ['Discovery Channel'], 'Discovery.de': ['Discovery Channel'] }]);
  assert.deepStrictEqual(linked(e, ['UK: Discovery Channel', 'DE: Discovery Channel HD', 'US: Discovery Channel', 'Discovery Channel', 'UK: CNN', 'AR: Discovery Channel']).of,
    ['Discovery.uk', 'Discovery.de', 'Discovery.us', 'Discovery.us', 'CNN.us', 'Discovery.us'], 'without a country, or with none of its own in a guide: as before');
  assert.strictEqual(e.resolve({ name: 'Discovery Channel', tvgId: 'dsc.de' }), 'Discovery.de', 'its id says the country too');
  // (One with nothing on it isn't worth more than another country's with listings.)
  assert.strictEqual(guide([{ 'A.us': ['Quest'], 'A.uk': ['Quest'] }], ['A.uk']).resolve({ name: 'Quest', co: 'UK' }), 'A.us');
});

test('a channel an hour behind doesn’t get the listings of the one that isn’t', () => {
  const e = guide([{ 'ITV1.uk': ['ITV1'], 'E4plus1.uk': ['E4 +1'], 'E4.uk': ['E4'], 'Canal1.fr': ['Canal+ 1'] }]);
  assert.deepStrictEqual(linked(e, ['UK: ITV +1', 'UK: ITV 1', 'UK: E4 +1 HD', 'UK: E4+1', 'UK: E4', 'FR: CANAL+ 1']).of, [null, 'ITV1.uk', 'E4plus1.uk', 'E4plus1.uk', 'E4.uk', 'Canal1.fr']);
  // (Guides write it apart as well.)
  assert.deepStrictEqual(linked(guide([{ 'five1.uk': ['UK| CHANNEL 5 + 1  HD'], 'star1.uk': ['UK| 5STAR + 1 HD'], 'five.uk': ['Channel 5'], 'ESPN2.us': ['ESPN 2'] }]), ['UK: CHANNEL 5 +1', 'UK: 5 STAR+1', 'UK: Channel 5', 'US: ESPN+ 2']).of, ['five1.uk', 'star1.uk', 'five.uk', null]);
});

test('one guide id given to unrelated channels only counts for the one it names', () => {
  const e = guide([{ 'Studio_Comedy.fr': ['Canal+ Foot'], 'Syfy.fr': ['Syfy'], 'France3.fr': ['France 3'], 'beINSports1.qa': ['beIN Sports 1'], 'ABC.us': ['ABC'], 'Events.Dummy.us': ['Live event'] }]);
  const id = (tvgId, ...names) => names.map((n) => [n, { tvgId }]);
  assert.deepStrictEqual(linked(e, id('Studio_Comedy.fr', 'FR: Planete+', 'FR: Planete CI', 'FR: Syfy', 'FR: Canal+ Foot', 'FR: Science & Vie')).of, [null, null, 'Syfy.fr', 'Studio_Comedy.fr', null]);
  // Names that only look different keep it: regional editions, other spellings, other letters, a US station's call sign.
  const same = (tvgId, ...names) => { const r = linked(e, id(tvgId, ...names)).of; assert.ok(r.every((x) => x === tvgId), tvgId + ' ' + JSON.stringify(r)); };
  same('France3.fr', 'FR: France 3 Alpes', 'FR: France 3 Corse', 'FR: F3 Alsace', 'FR: France3 Bretagne');
  same('beINSports1.qa', 'beIN Sport 1', 'BEIN SPORTS HD1', 'AR: beIN 1', 'بي ان سبورت 1');
  same('ABC.us', 'US: WABC New York', 'US: KABC Los Angeles', 'US: WLS Chicago', 'US: ABC 6 Philadelphia');
  // (On a household's real lists: these three lost the listings they had.)
  const c = guide([{ 'EEntertainment.ca': ['CA| E! ENTERTAINMENT HD'] }]);
  assert.deepStrictEqual(linked(c, [['E! CANADA', { tvgId: 'EEntertainment.ca' }], ['VIP E!', { tvgId: 'EEntertainment.ca' }], ['E! ENTERTAINMENT', { tvgId: 'EEntertainment.ca' }]]).of, ['EEntertainment.ca', 'EEntertainment.ca', 'EEntertainment.ca']);
  // Two names are no crowd: one may be short for the other.
  same('Syfy.fr', 'FR: Syfy', 'FR: Sci Fi');
  same('Events.Dummy.us', 'PPV 1', 'Boxing Night', 'Rugby 7', 'Cricket');
  // The admin's pick stands, whatever the crowd.
  assert.strictEqual(e.resolve({ epgOverride: 'Studio_Comedy.fr', tvgId: 'Studio_Comedy.fr', name: 'Planete+', shared: true }), 'Studio_Comedy.fr');
});

test('names written another way still find their guide channel, and only the one of their country', () => {
  const e = guide([{ 'PlanetePlus.fr': ['Planète+'], 'ScienceEtVieTV.fr': ['Science et Vie TV'], 'TF1.fr': ['TF1'], 'CanalPlusSport.fr': ['Canal Plus Sport'], 'beINSports1.fr': ['beIN SPORTS 1'], 'BBC1.uk': ['BBC One'], 'ESPN2.us': ['ESPN2'],
    'SkySportsF1.uk': ['Sky Sports F1'], 'Sport1.de': ['Sport 1'], 'History.us': ['History Channel'], 'TNTSports1.uk': ['TNT Sports 1'], 'NovaTV.uk': ['Nova TV'], 'NovaChannel.uk': ['Nova Channel'], 'KidsChannel.us': ['Kids Channel'], 'Movie.us': ['The Movie Channel'], 'TennisChannel.us': ['Tennis Channel'] }]);
  const want = { 'FR: Planete+ QHD': 'PlanetePlus.fr', 'FR: TF1 QHD': 'TF1.fr', 'FR: TF1 8K': 'TF1.fr', 'FR: Science & Vie': 'ScienceEtVieTV.fr', 'FR: Canal+ Sport': 'CanalPlusSport.fr', 'FR: beIN Sport 1': 'beINSports1.fr', 'UK: BBC 1': 'BBC1.uk',
    'UK: Sky Sport F1': 'SkySportsF1.uk', 'US: History': 'History.us', 'UK: TNT Sport 1': 'TNTSports1.uk',
    // Another's, or it can't be told whose:
    'UK: Sport One': null, 'IT: beIN Sport 1': null, 'beIN Sport 1': null, 'US: ESPN+ 2': null, 'US: ESPN 2': 'ESPN2.us', 'UK: Nova': null, 'US: Kids': null, 'US: Kids TV': null, 'US: Movies': null, 'US: Movies TV': null, 'US: Tennis': 'TennisChannel.us' };
  assert.deepStrictEqual(Object.fromEntries(Object.keys(want).map((n) => [n, linked(e, [n]).of[0]])), want);
});

test('“ESPN+ 2” isn’t a backup copy of “ESPN 2”; what was saved by its old key moves over', () => {
  const e = guide([{ 'ESPN2.us': ['ESPN2'], 'ESPNPlus.us': ['ESPN+'] }]);
  const { c } = linked(e, ['US: ESPN 2', 'US: ESPN2 HD', 'US: ESPN+ 2', 'US: ESPN+', 'US: ESPN+ HD', 'US: Discovery+']);
  assert.deepStrictEqual(c.items.map((x) => [x.n, (x.alts || []).length, x.epg || null]), [['ESPN 2', 1, 'ESPN2.us'], ['ESPN+ 2', 0, null], ['ESPN+', 1, 'ESPNPlus.us'], ['Discovery+', 0, null]]);
  // (With no other channel of its old name, that name's saved things are its own.)
  const alone = linked(e, ['US: Discovery+']).c, old = linked(e, ['US: Discovery']).c;
  assert.strictEqual(alone.renamed.get(old.items[0].k), alone.items[0].k);
});

/** Channels as lists name them, guides as guides do, and which belongs to which. */
function pretend(channels, guides) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (a) => a[Math.floor(rnd() * a.length)];
  const EU = 'uk fr de it es nl pt pl se us ca ro tr gr be'.split(' '), all = [...EU, 'ie', 'ch', 'at', 'dk', 'no'];
  const B = [];
  const add = (cs, list, inGuide) => { for (const c of cs.split(' ')) B.push({ c, list: list.split('|'), g: inGuide }); };
  add(EU.join(' '), 'Discovery Channel|Discovery|DISCOVERY CHANNEL', 'Discovery Channel'); add(EU.join(' '), 'History|History Channel|HISTORY', 'History');
  add(EU.join(' '), 'National Geographic|NATIONAL GEOGRAPHIC', 'National Geographic'); add(EU.join(' '), 'MTV', 'MTV'); add(EU.join(' '), 'Eurosport 1|EUROSPORT 1|Eurosport1', 'Eurosport 1');
  add(EU.join(' '), 'Disney Channel|DISNEY CHANNEL', 'Disney Channel'); add(EU.join(' '), 'TLC', 'TLC'); add('fr de it us', 'SYFY|Syfy', 'Syfy');
  add('uk', 'BBC One|BBC 1|BBC ONE', 'BBC One'); add('uk', 'BBC Two|BBC 2', 'BBC Two'); add('uk', 'ITV 1|ITV1', 'ITV1'); add('uk', 'ITV1 +1|ITV1+1', 'ITV1+1'); add('uk', 'ITV 2|ITV2', 'ITV2'); add('uk', 'Channel 4', 'Channel 4');
  add('uk', 'Channel 4 +1', 'Channel 4 +1'); add('uk', 'Sky Sports Main Event|Sky Sport Main Event', 'Sky Sports Main Event'); add('uk', 'Sky Sports F1', 'Sky Sports F1'); add('uk', 'Sky News', 'Sky News'); add('ie', 'RTE One|RTE 1', 'RTE One');
  add('fr', 'Planete+|Planète+', 'Planète+'); add('fr', 'Science & Vie TV|Science et Vie|Science & Vie', 'Science et Vie TV'); add('fr', 'TF1', 'TF1'); add('fr', 'Canal+ Foot|CANAL+ FOOT|Canal Plus Foot', 'Canal+ Foot');
  add('fr', 'Canal+ Sport|CANAL+ SPORT', 'Canal Plus Sport'); add('fr', 'France 2|France2', 'France 2'); add('fr', 'beIN Sports 1|beIN Sport 1|BEIN SPORTS 1', 'beIN SPORTS 1'); add('fr', 'beIN Sports 2|beIN Sport 2', 'beIN SPORTS 2');
  add('fr', 'Paris Première|Paris Premiere', 'Paris Première'); add('fr', 'Ciné+ Frisson|Cine+ Frisson', 'Ciné+ Frisson'); add('us', 'ESPN', 'ESPN'); add('us', 'ESPN 2|ESPN2', 'ESPN2'); add('us', 'CNN', 'CNN');
  add('us', 'Fox Sports 1|Fox Sport 1|FS1', 'Fox Sports 1'); add('us', 'TNT|TNT East', 'TNT'); add('us', 'HBO|HBO East', 'HBO'); add('us', 'HBO West', 'HBO West'); add('us', 'The Weather Channel|Weather Channel', 'The Weather Channel'); add('us', 'A&E|A & E', 'A&E');
  add('us', 'TV One', 'TV One'); add('nz de', 'Sky Sport 1', 'Sky Sport 1'); add('de', 'Sport 1|Sport1', 'SPORT1'); add('it', 'Rai 1|RAI 1', 'Rai 1'); add('nl', 'RTL 4|RTL4', 'RTL 4'); add('de', 'RTL', 'RTL'); add('pt', 'Sport TV 1|SportTV1', 'Sport TV1'); add('se', 'TV 4|TV4', 'TV4');
  // (In no guide: another channel's listings would be wrong.)
  const none = ['US: ESPN+ 2', 'US: ESPN+', 'US: Discovery+', 'UK: ITV +1', 'UK: ITV 3 +1', 'UK: SYFY 2', 'RO: TV 1', 'CH: TV 1', 'IT: beIN Sports 9', 'US: TBS West', 'FR: Canal+ Kids 9', 'UK: Discovery Turbo Xtra', 'UK: BBC One West'];
  const idOf = (n, c) => n.replace(/\+/g, 'Plus').normalize('NFD').replace(/[^a-z0-9]+/gi, '') + '.' + c;
  const W1 = 'Alto Nova Terra Luna Vega Orion Delta Metro Astra Polar Magna Vista Aurora Zenith Atlas Cosmo Prima Rondo Urban Coral'.split(' '), W2 = 'Cinema Kids News Music Sport Life Action Comedy Doc Series Gold Max Family Travel Food Nature Drama Classic World Crime'.split(' ');
  const G = [{}, {}, {}], at = (c) => G[all.indexOf(c) < 0 ? 0 : all.indexOf(c) % 3], fill = [];
  let size = 0;
  for (const b of B) { b.id = idOf(b.g, b.c); at(b.c)[b.id] = [b.g]; size++; }
  for (const n of ['', ' 2', ' 3', ' 4']) for (const a of W1) for (const b of W2) for (const c of all) if (size < guides) { const x = { c, list: [`${a} ${b}${n}`], id: idOf(`${a} ${b}${n}`, c) }; fill.push(x); at(c)[x.id] = x.list; size++; }
  const PRE = [(c) => c + ': ', (c) => c + '| ', (c) => '|' + c + '| ', (c) => c + ' - '], SUF = ['', ' HD', ' FHD', ' UHD', ' 4K', ' QHD', ' HD RAW', ' ᴴᴰ', ' HEVC', ' SD', ' 50FPS', ' [HD]', ' VIP', ' 8K'];
  const names = [], want = [];
  for (let i = 0; i < channels; i++) {
    if (i % 25 === 0) { names.push(pick(none) + pick(SUF.slice(0, 5))); want.push(null); continue; }
    const b = pick(i % 3 ? B : fill);
    names.push([pick(PRE)(b.c.toUpperCase()) + pick(b.list) + pick(SUF), { tvgId: i % 6 === 1 ? b.id : '' }]); want.push(b.id);
  }
  return { G, names, want, size };
}

test('a big set of names: none gets another channel’s listings, nearly all get their own', () => {
  const n = Number(process.env.SIZE) || 3000, { G, names, want, size } = pretend(n, Number(process.env.GUIDE) || 4000);
  const e = guide(G), t0 = process.hrtime.bigint();
  e.rebuild(true);
  const idx = Number(process.hrtime.bigint() - t0) / 1e6, { of, c, ms } = linked(e, names);
  const t1 = process.hrtime.bigint();
  c._mapEpg();
  const link = Number(process.hrtime.bigint() - t1) / 1e6;
  const wrong = [], missed = [];
  let right = 0;
  of.forEach((id, i) => { const s = [].concat(names[i])[0] + ' → ' + id + ', not ' + want[i]; if (id === want[i]) right += id ? 1 : 0; else (id ? wrong : missed).push(s); });
  if (process.env.SHOW) {
    const top = (l) => { const m = new Map(); for (const s of l) { const k = s.replace(/ (?:HD|FHD|UHD|4K|QHD|RAW|ᴴᴰ|HEVC|SD|50FPS|\[HD\]|VIP|8K)(?= )/g, ''); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, x]) => '\n   ' + x + '× ' + k).join(''); };
    console.log(`${n} channels, ${size} in the guides: ${right} right of ${want.filter(Boolean).length}, ${wrong.length} wrong, ${missed.length} without; index ${idx.toFixed(0)} ms, build ${ms.toFixed(0)} ms, linking again ${link.toFixed(0)} ms\n  WRONG${top(wrong)}\n  WITHOUT${top(missed)}`);
  }
  if (process.env.SHOW) {
    // (As many different channels, names never seen before, a third of them with a guide id a few share.)
    const ts = [], T = (what, f) => { const t = process.hrtime.bigint(), r = f(); ts.push(what + ' ' + (Number(process.hrtime.bigint() - t) / 1e6).toFixed(0) + ' ms'); return r; };
    const other = G.map((g) => Object.fromEntries(Object.entries(g).map(([k, x]) => ['z' + k, x.map((y) => y + ' z')]))), now = Date.now();
    const e2 = new Epg(fs.mkdtempSync(path.join(os.tmpdir(), 'd26c-')));
    other.forEach((g, i) => e2.sources.set('g' + i, e2._trim({ channels: Object.fromEntries(Object.entries(g).map(([k, x]) => [k, { names: x }])), programmes: Object.fromEntries(Object.keys(g).map((k) => [k, [{ s: now, e: now + 1e6, t: 'X' }]])) }, 'g' + i)));
    T('index of new guides', () => e2.rebuild(true)); T('again', () => e2.rebuild(true));
    fs.rmSync(e2.dir, { recursive: true });
    const items = Array.from({ length: n }, (_, i) => { const w = [].concat(names[i])[0].replace(/^\W*[A-Z]{2}\W+/, ''); return { t: 'live', k: 'k' + i, n: w + ' y' + i, co: ['UK', 'US', 'FR'][i % 3], tvgId: i % 3 ? '' : 'zMTV.' + ['uk', 'fr'][i % 2], tvgName: 'UK: ' + w + i }; });
    c.epg = e2; T('linking new names', () => c._mapEpg(items)); T('again', () => c._mapEpg(items));
    console.log(items.length + ' different channels: ' + ts.join(', '));
  }
  assert.deepStrictEqual(wrong.slice(0, 10), []);
  assert.ok(right / want.filter(Boolean).length > 0.95, right + ' of ' + want.filter(Boolean).length);
});

test('an episode whose own picture is gone from the provider shows TMDB’s, not an empty tile', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const fn = /function withEpisodeMeta\(show, list\) \{[\s\S]*?\n\}\n/.exec(read('server.js'))[0];
  const show = { k: 's', n: 'Show', logo: 'http://p/show.jpg' }, m = { s: { m: { 1: { s: { 1: { 1: ['One', '', 'https://t/1.jpg', '', 0, 0], 2: ['Two', '', 'https://t/2.jpg', '', 0, 0], 3: ['Three', '', '', '', 0, 0] } } } } } };
  const meta = new Function('tmdb', 'plainEpTitle', fn + 'return withEpisodeMeta;')({ eps: { data: { m: { s: m.s.m[1] } } } }, () => false);
  const out = meta(show, [{ s: 1, e: 1, i: 'http://p/1.jpg' }, { s: 1, e: 2, i: 'http://p/show.jpg' }, { s: 1, e: 3, i: 'http://p/3.jpg' }]);
  assert.deepStrictEqual(out.map((x) => [x.i, x.i2]), [['http://p/1.jpg', 'https://t/1.jpg'], ['https://t/2.jpg', undefined], ['http://p/3.jpg', undefined]]);
  // The page: the picture fails, the other one is tried; that fails too, it's hidden.
  assert.match(read('web/js/episodes.js'), /e\.i2 && e\.i2 !== img \? ' data-alt="/);
  const h = /document\.addEventListener\('error', (function \(e\) \{[\s\S]*?\n\}), true\);/.exec(read('web/js/core.js'))[1];
  const img = { tagName: 'IMG', dataset: { alt: 'https://t/1.jpg' }, style: {}, src: 'http://p/1.jpg', hasAttribute: () => false, setAttribute() {}, removeAttribute(a) { if (a === 'data-alt') delete this.dataset.alt; } };
  const onError = new Function('return ' + h)();
  onError({ target: img });
  assert.deepStrictEqual([img.src, img.style.visibility], ['https://t/1.jpg', undefined]);
  onError({ target: img });
  assert.strictEqual(img.style.visibility, 'hidden');
});
