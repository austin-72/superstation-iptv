'use strict';
// The log's line for "the relay couldn't keep up" (3.0.12): who was slow, and by how much.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const strainLine = new Function(/function strainLine\([\s\S]*?\n\}\n/.exec(src)[0] + 'return strainLine;')();

test('a provider that sends a film slower than it plays is named, with both speeds', () => {
  assert.strictEqual(strainLine('My TV', { viewers: 1, runs: 1, budget: 3, stalled: 0, need: 833099, rate: 604156 }), 'Stream relay: My TV sent 4.8 Mbit/s, what’s being watched needs 6.7 (1 watching, 1 of 3 connections in use).');
  assert.match(strainLine('', { viewers: 1, runs: 1, budget: 0, stalled: 0, need: 833099, rate: 0 }), /a provider sent 0\.0 Mbit\/s/);
});

test('someone waiting for a free connection is told apart; an old relay’s numbers still make a line', () => {
  assert.match(strainLine('My TV', { viewers: 4, runs: 3, budget: 3, stalled: 1, need: 5e6, rate: 6e6 }), /1 waiting to start from My TV, every connection was busy \(4 watching, 3 of 3/);
  assert.strictEqual(strainLine('', { viewers: 2, runs: 1, budget: 1, stalled: 0, need: 0, rate: -1 }), 'The stream relay couldn’t keep up: 2 watching, 1 of 1 connection in use.');
});
