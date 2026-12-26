'use strict';
// 3.0.4: where conversions write their pieces — not the data folder in Docker (often a computer's folder shared into
// the container, slow for many small files), unless chosen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { convTmpDir } = require('../lib/media');

test('conversions’ pieces: the data folder outside Docker, the container’s own disk in it, or CONVERT_TMP', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
  const was = process.env.CONVERT_TMP;
  try {
    delete process.env.CONVERT_TMP;
    const got = convTmpDir(data);
    if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) assert.strictEqual(got, path.join(os.tmpdir(), 'superstation-conv' + (process.getuid ? '-' + process.getuid() : ''))); // (3.0.12: one per user)
    else assert.strictEqual(got, path.join(data, 'tmp'));
    process.env.CONVERT_TMP = path.join(data, 'elsewhere');
    assert.strictEqual(convTmpDir(data), path.join(data, 'elsewhere'));
  } finally { if (was === undefined) delete process.env.CONVERT_TMP; else process.env.CONVERT_TMP = was; }
});
