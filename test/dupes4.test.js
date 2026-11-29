// One film or series however each provider writes it (2.9.6): a series number or collection name in front, a name
// given two ways, words in another script or about the copy after it, "Part II" / "2" / "II", letters accents can't be
// taken off, two copies of one piece of an event — and a copy whose own facts say it's the film. Never two pieces of
// an event, two parts of a film, or a film whose number differs.
const test = require('node:test');
const assert = require('node:assert');
const { Catalog } = require('../lib/catalog');
const T = require('../lib/titles');

test('TMDB’s title is clearly the title: more of the ways providers write a film’s name', () => {
  const same = [
    ['JAMES BOND 05 You Only Live Twice', 1967, 'You Only Live Twice', 1967],
    ['The Matrix 2 Reloaded', 2003, 'The Matrix Reloaded', 2003],
    ['Rambo 1 First Blood', 1982, 'First Blood', 1982],
    ['The Hobbit 2 The Desolation Of Smaug', 2013, 'The Hobbit: The Desolation of Smaug', 2013],
    ['The Hangover 2', 2011, 'The Hangover Part II', 2011],
    ['John Wick: Chapter 1', 2014, 'John Wick', 2014],
    ['Gabriel’s Inferno - 3', 2020, 'Gabriel’s Inferno: Part III', 2020],
    ['Vampire Carnival, Crave', 2026, 'Vampire Carnival', 2026],
    ['Ice Age 3, Ice Age Dawn Of The Dinosaurs', 2009, 'Ice Age: Dawn of the Dinosaurs', 2009],
    ['River Of Ghosts رودخانه ارواح', 2024, 'River of Ghosts', 2024],
    ['The Nun 2 راهبه', 2023, 'The Nun II', 2023],
    ['Kiskanmak', 2025, 'Kıskanmak', 2025],
    ['City of Dreams - With English Subtitles', 2024, 'City of Dreams', 2024],
    ['The Roundup: Punishment - Korean Movie with English Subtitles', 2024, 'The Roundup: Punishment', 2024],
    ['Scary Movie Subs)', 2026, 'Scary Movie', 2026],
    ['Predator: Badlands -PREHD', 2025, 'Predator: Badlands', 2025],
    ['Scary Movie - 2026 HDRIP', 2026, 'Scary Movie', 2026],
    ['Batman The Long Halloween Part 1', 2021, 'Batman: The Long Halloween, Part One', 2021],
  ];
  for (const [a, y, b, ty] of same) assert.ok(T.sameTitle(a, y, b, ty), a);
  const apart = [
    ['Justice League: Crisis on Infinite Earths Part Two', 2024, 'Justice League: Crisis on Infinite Earths Part One', 2024],
    ['Gabriel’s Rapture: Part 3', 2021, 'Gabriel’s Rapture: Part I', 2021],
    ['The Hangover', 2009, 'The Hangover Part II', 2009],
    ['Men', 1957, '12 Angry Men', 1957],
    ['The Order', 2007, 'Harry Potter and the Order of the Phoenix', 2007],
    ['Escape', 2013, 'Escape Plan', 2013],
    ['Rogue', 2016, 'Rogue One', 2016],
    ['Lego Bionicle The Journey', 2016, 'LEGO Bionicle: The Journey to One', 2016],
    ['Harry Potter 7 PART 1&2 Harry Potter And The Deathly Hallows Extended', 2010, 'Harry Potter and the Deathly Hallows: Part 1', 2010],
    ['JAMES BOND 05 You Only Live Twice', 0, 'You Only Live Twice', 1967], // (the looser ways want both years)
    ['Rocky 2', 1979, 'Rocky', 1979],
  ];
  for (const [a, y, b, ty] of apart) assert.ok(!T.sameTitle(a, y, b, ty), a);
});

let n = 0;
const mv = (name, group) => ({ name, type: 'movie', url: `http://p/movie/u/p/${++n}.mp4`, group });
function catalogOf(lists, hooks = {}) {
  const parsed = new Map(lists.map((l) => [l.id, { items: l.items, epgUrls: [] }]));
  const c = new Catalog({ lists: { all: () => lists.map((l) => ({ id: l.id, name: l.id, enabled: true, type: 'xtream' })), parsed }, epg: { has: () => false, resolve: () => null }, getSettings: () => ({ tidyGroups: true, groupRules: [], hiddenGroups: [], hiddenKeys: [] }) });
  c.keepLangs = () => ({ langs: new Set(['en']), unknown: true });
  Object.assign(c, hooks);
  c.build();
  return c;
}
const films = (c) => c.items.filter((i) => i.t === 'movie').map((i) => i.n).sort();

test('one TMDB entry: copies of one piece of an event or a film are one title, its other pieces stay apart', () => {
  const lists = [
    { id: 'A', items: [mv('EN - Live and Let Die (1973)', '|EN| ACTION'), mv('EN - UFC 322: Della Maddalena vs. Makhachev (2025)', '|EN| SPORT'), mv('EN - Mission: Impossible - Dead Reckoning Part One (2023)', '|EN| ACTION'), mv('EN - WWE NXT 2025.05.13 (2025)', '|EN| SPORT')] },
    { id: 'B', items: [mv('EN - JAMES BOND 08 Live And Let Die (1973)', '|EN| COLLECTIONS'), mv('EN - UFC 322: Della Maddalena vs. Makhachev (Prelims) (2025)', '|EN| SPORT'), mv('EN - Mission Impossible 7 Dead Reckoning Part One (2023)', '|EN| 4K'), mv('EN - Mission: Impossible - Dead Reckoning Part Two (2023)', '|EN| ACTION'), mv('EN - WWE NXT 2025.05.20 (2025)', '|EN| SPORT')] },
  ];
  const first = catalogOf(lists);
  const ids = {};
  for (const it of first.items) {
    if (it.t !== 'movie') continue;
    ids[it.k] = { id: /Live/.test(it.n) ? 253 : /UFC/.test(it.n) ? 1550517 : /Mission/.test(it.n) ? 575264 : 1444360, type: 'movie' };
  }
  const c = catalogOf(lists, { tmdbOf: (k) => ids[k] || null });
  const f = films(c);
  assert.strictEqual(f.filter((x) => /Live and Let Die/i.test(x)).length, 1, '"Live" isn’t an event: one film');
  assert.strictEqual(f.filter((x) => /UFC/.test(x)).length, 2, 'the prelims and the main card');
  assert.strictEqual(f.filter((x) => /Dead Reckoning/.test(x)).length, 2, 'Part One (two copies) and Part Two');
  assert.strictEqual(f.filter((x) => /NXT/.test(x)).length, 2, 'two weeks’ shows');
});

test('the same name written another way: one title without TMDB (same year, or one copy without one)', () => {
  const lists = [
    { id: 'A', items: [mv('EN - Rocky V (1990)', '|EN| ACTION'), mv('EN - Kiralık Aşk (2015)', '|EN| DRAMA'), mv('EN - A Quiet Place Part II (2021)', '|EN| HORROR'), mv('EN - WWE RAW 2024.08.12', '|EN| WWE'), mv('EN - WWE Raw', '|EN| WWE')] },
    { id: 'B', items: [mv('EN - Rocky 5 (1990)', '|EN| 4K'), mv('EN - Kiralik Ask (2015)', '|EN| TURKISH'), mv('EN - A Quiet Place Part 2', '|EN| HORROR'), mv('MULTI - WWE RAW 2024-08-12', '|MULTI| SPORT'), mv('MULTI - WWE Raw', '|MULTI| SPORT'), mv('EN - Rocky 4 (1985)', '|EN| ACTION')] },
  ];
  const f = films(catalogOf(lists));
  assert.strictEqual(f.filter((x) => /^Rocky/.test(x)).length, 2, 'Rocky V and Rocky 5 one; Rocky IV its own');
  assert.strictEqual(f.filter((x) => /^Kiral/.test(x)).length, 1);
  assert.strictEqual(f.filter((x) => /Quiet Place/.test(x)).length, 1);
  assert.strictEqual(f.filter((x) => /RAW 2024/i.test(x)).length, 1, 'one night’s show, however its date is written');
  assert.strictEqual(f.filter((x) => /^WWE Raw$/i.test(x)).length, 2, 'which night’s isn’t said: the multi-language copy is left apart');
});

test('a match not sure by the name: one with the sure title when its copy’s own facts say so — not another part', () => {
  const lists = [
    { id: 'A', items: [mv('EN - Black Box (2026)', '|EN| THRILLER'), mv('EN - Jack the Ripper: The Case Reopened 1 (2019)', '|EN| DOCS')] },
    { id: 'B', items: [mv('EN - Black Box (Flight 298) (2026)', '|EN| NEW'), mv('EN - Hard Matter (2026)', '|EN| NEW'), mv('EN - Jack the Ripper: The Case Reopened 2 (2019)', '|EN| DOCS')] },
  ];
  const first = catalogOf(lists);
  const byName = new Map(first.items.map((i) => [i.n, i.k]));
  const any = { [byName.get('Black Box')]: 1321008, [byName.get('Black Box (Flight 298)')]: 1321008, [byName.get('Hard Matter')]: 1321008, [byName.get('Jack the Ripper: The Case Reopened 1')]: 595593, [byName.get('Jack the Ripper: The Case Reopened 2')]: 595593 };
  const sure = new Set([byName.get('Black Box'), byName.get('Jack the Ripper: The Case Reopened 1')]);
  const asked = [];
  const hooks = {
    tmdbOf: (k) => (sure.has(k) ? { id: any[k] } : null),
    tmdbAny: (k) => (any[k] ? { id: any[k] } : null),
    copyVouch: (it, id) => { asked.push(it.n); return it.n !== 'Hard Matter'; }, // (Hard Matter: nothing known about its copy)
  };
  const f = films(catalogOf(lists, hooks));
  assert.ok(f.includes('Black Box') && !f.includes('Black Box (Flight 298)'), 'put in with the sure title, which leads');
  assert.ok(f.includes('Hard Matter'), 'not without its copy’s facts');
  assert.ok(f.includes('Jack the Ripper: The Case Reopened 2'), 'another part stays');
  assert.ok(asked.includes('Hard Matter') && !asked.includes('Black Box'), 'only the unsure are asked about');
  const c = catalogOf(lists, { ...hooks, tmdbOf: () => null });
  assert.strictEqual(films(c).filter((x) => /Black Box/.test(x)).length, 2, 'never with no sure title to join');
});
