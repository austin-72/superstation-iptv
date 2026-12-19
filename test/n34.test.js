'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cssFallbacks } = require('../lib/cssfallbacks');

test('a custom property set with color-mix() gets a simple value for browsers without color-mix', () => {
  const out = cssFallbacks(':root { --bg: #111; --veil: color-mix(in srgb, var(--bg) 80%, transparent); } .a { background: var(--veil); }');
  assert.match(out, /@supports not \(color: color-mix\(in srgb, red 50%, blue\)\) \{ :root \{ --veil: #111; --veil: var\(--bg\); \} \}/);
  // (Not a useless --veil fallback in the rule itself, where the later color-mix value would always win.)
  assert.doesNotMatch(out, /^:root \{[^}]*--veil: #111;/);
});

test('color-mix() with an rgba() colour gets a simple fallback too', () => {
  const out = cssFallbacks('.p { background: color-mix(in srgb, #e50914 34%, rgba(12,14,20,.7)); }');
  assert.match(out, /\{ background: rgba\(12,14,20,\.7\); background: color-mix/);
});
