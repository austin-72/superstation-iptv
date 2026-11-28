'use strict';
// An episode's own name, without what a provider's file name puts round it (lib/catalog.js cleanEpTitle, 2.9).
const test = require('node:test');
const assert = require('node:assert');
const { cleanEpTitle } = require('../lib/catalog');

test('episode names lose the language tag, the series name and the season and episode', () => {
  const cases = [
    ['FR - Detectorists - S01E01 - Épisode 1', 'Detectorists', ''],
    ['Detectorists - S01E02 - The Mole', 'Detectorists', 'The Mole'],
    ['|EN| Show S02E03 Pilot', 'Show', 'Pilot'],
    ['[DE] Dark (2017) - S01E01 - Geheimnisse', 'Dark', 'Geheimnisse'],
    ['EN - The Office - S03E01 - Gay Witch Hunt', 'The Office', 'Gay Witch Hunt'],
    ['1x05 - Storm', 'Anything', 'Storm'],
    ['S01E01', 'Anything', ''],
    ['Episode 12', 'Anything', ''],
    ['Folge 3', 'Anything', ''],
    ['Pilot', 'Anything', 'Pilot'],
    ['', 'Anything', ''],
  ];
  for (const [raw, show, want] of cases) assert.strictEqual(cleanEpTitle(raw, show), want, raw);
});

test('a name that only looks like it starts with a tag keeps it', () => {
  assert.strictEqual(cleanEpTitle('USA - Part 1', 'Anything'), 'USA - Part 1');
  assert.strictEqual(cleanEpTitle('UK Garage Night', 'Anything'), 'UK Garage Night');
  assert.strictEqual(cleanEpTitle('The Mole', 'The Mole Show'), 'The Mole');
});
