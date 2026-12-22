'use strict';
// What the app reads from ffmpeg about itself, in the shapes ffmpeg 6 and ffmpeg 8 print it (3.0.11).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Media } = require('../lib/media');

const LEGEND = '  T.. = Timeline support\n  .S. = Slice threading\n';
const OLD = `Filters:\n${LEGEND}  ..C = Command support\n  A = Audio input/output\n  | = Source or sink filter\n ... abench            A->A       Benchmark part of a filtergraph.\n T.C setparams         V->V       Force field, or color property.\n .S. tonemap           V->V       Conversion to/from different dynamic ranges.\n TS. yadif             V->V       Deinterlace the input image.\n .SC zscale            V->V       Apply resizing, colorspace and bit depth conversion.\n`;
const NEW = `Filters:\n${LEGEND}  A = Audio input/output\n  | = Source or sink filter\n  ------\n .. abench            A->A       Benchmark part of a filtergraph.\n .. setparams         V->V       Force field, or color property.\n .S tonemap           V->V       Conversion to/from different dynamic ranges.\n TS yadif             V->V       Deinterlace the input image.\n .S zscale            V->V       Apply resizing, colorspace and bit depth conversion.\n`;

for (const [v, list] of [['6.1.1', OLD], ['8.1.3', NEW]]) {
  test(`ffmpeg ${v}: its filters are found, so interlaced pictures are cleaned up and HDR gets ordinary colours`, { skip: process.platform === 'win32' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')), bin = path.join(dir, 'ffmpeg');
    fs.writeFileSync(path.join(dir, 'list'), list);
    fs.writeFileSync(bin, `#!/bin/sh\ncase "$*" in *-version*) echo "ffmpeg version ${v} Copyright";; *-filters*) cat "${path.join(dir, 'list')}";; esac\n`, { mode: 0o755 });
    const m = new Media({ ffmpeg: bin, ffprobe: bin }, dir, () => ({}));
    try {
      await m.detect();
      assert.deepStrictEqual([...m.filters].sort(), ['abench', 'setparams', 'tonemap', 'yadif', 'zscale']);
      assert.ok(m.canTonemap);
      const p = m._picture(1080, 'smpte2084', true);
      assert.match(p.deint, /^yadif=/);
      assert.match(p.tone, /tonemap/);
    } finally { m.stopAll(); clearInterval(m._reaper); clearInterval(m._roomer); }
  });
}
