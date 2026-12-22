'use strict';
/** 3.0.10, playing: what was found by running the same scenes against 3.0.9 and this one side by side. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Media } = require('../lib/media');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'n310-playback-'));
const until = async (fn, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await fn()) return true; await new Promise((ok) => setTimeout(ok, 20)); } return false; };

test('an ffmpeg slow to answer as the server starts (a busy computer) isn’t a missing one: conversions stay on, and it’s asked again', { skip: process.platform === 'win32' && 'a shell script' }, async () => {
  const dir = tmp(), busy = path.join(dir, 'busy'), bin = path.join(dir, 'ffmpeg');
  fs.writeFileSync(busy, '');
  fs.writeFileSync(bin, `#!/bin/sh\n[ -e "${busy}" ] && exec sleep 5\ncase "$*" in *encoders*) echo " V..... libx264 x";; *filters*) echo " T.. yadif V->V x";; *) echo "ffmpeg version 7.1";; esac\n`, { mode: 0o755 });
  const m = new Media({ ffmpeg: bin, ffprobe: bin }, dir, () => ({}));
  m.detectWait = 300;
  let told = 0; m.onDetected = () => { told++; };
  await m.detect();
  assert.ok(m.available && m.probeAvailable, 'it’s there: it only hasn’t answered yet');
  assert.doesNotThrow(() => m.requireFfmpeg());
  fs.unlinkSync(busy);
  assert.ok(await until(() => told));
  assert.strictEqual(m.version, '7.1');
  assert.ok(m.encoders.has('libx264') && m.filters.has('yadif'), 'and what it can do is known after all');
});

test('no ffmpeg at all is still said to be none, at once', async () => {
  const m = new Media({ ffmpeg: '/nowhere/ffmpeg', ffprobe: '/nowhere/ffprobe' }, tmp(), () => ({}));
  const r = await m.detect();
  assert.strictEqual(r.ffmpeg, false);
  assert.strictEqual(r.slow, false);
  assert.throws(() => m.requireFfmpeg(), /needs ffmpeg/);
});

/** Some of the player's own functions, as they are, on a pretend player. */
const vm = require('vm');
const player = fs.readFileSync(path.join(__dirname, '../web/js/player.js'), 'utf8').replace(/\r\n/g, '\n');
const part = (name) => { const i = player.indexOf(name + ' = function'); return i < 0 ? '' : player.slice(i, player.indexOf('\n};', i) + 3); };
function pretend(names) {
  const S = { settings: { ffmpeg: true } }, PP = {};
  vm.runInContext(names.map((n) => part('PP.' + n)).join('\n'), vm.createContext({ PP, S, V: { clamp: (x, a, b) => Math.max(a, Math.min(b, x)) }, Math, Date }));
  return Object.assign(PP, { S });
}

test('a .ts film: a jump to what isn’t fetched yet goes through the server’s copy (mpegts.js can’t move in one: it stood still for good)', () => {
  const p = pretend(['seek', '_has']), jumps = [];
  Object.assign(p, { started: true, vod: true, mts: {}, it: { t: 'movie' }, base: 0, duration: 600, _jumpTo: (t, a) => jumps.push([t, a.via, a.mode]),
    video: { currentTime: 10, seekable: { length: 1, end: () => 600 }, buffered: { length: 1, start: () => 0, end: () => 60 } } });
  p.seek(40);
  assert.strictEqual(p.video.currentTime, 40, 'within what’s there: just moved');
  assert.strictEqual(jumps.length, 0);
  p.seek(300);
  assert.deepStrictEqual(jumps, [[300, 'session', 'remux']]);
  p.mts = null; p.seek(300);
  assert.strictEqual(p.video.currentTime, 300, 'any other film as before');
});

test('a .ts film resumed part-way starts by the server’s copy; everything else keeps its order', () => {
  const p = pretend(['_notFromStart']), ses = [{ via: 'session', mode: 'remux' }, { via: 'session', mode: 'transcode' }];
  assert.strictEqual(typeof p._notFromStart, 'function');
  const ways = (plan) => p._notFromStart(plan).map((x) => x.via + '/' + (x.kind || x.mode) + (x.native ? '!' : '')).join(' ');
  Object.assign(p, { vod: true, it: { t: 'movie' }, reachInfo: { kind: 'ts' } });
  assert.strictEqual(ways([{ via: 'direct', kind: 'ts' }, { via: 'relay', kind: '?' }, ...ses]), 'session/remux session/transcode');
  assert.strictEqual(ways([{ via: 'direct', kind: 'ts' }]), 'session/remux session/transcode', 'picked up again after a drop too');
  assert.strictEqual(ways([{ via: 'direct', kind: 'native', native: true }, ...ses]), 'direct/native! session/remux session/transcode', 'a browser that plays .ts itself');
  p.reachInfo = { kind: 'native' };
  assert.strictEqual(ways([{ via: 'direct', kind: 'native' }, { via: 'relay', kind: '?' }, ...ses]), 'direct/native relay/? session/remux session/transcode');
  p.vod = false; p.it.t = 'live';
  assert.strictEqual(ways([{ via: 'direct', kind: 'ts' }, ...ses]), 'direct/ts session/remux session/transcode', 'a channel');
  p.vod = true; p.it.t = 'movie'; p.S.settings.ffmpeg = false;
  assert.strictEqual(ways([{ via: 'direct', kind: 'ts' }]), 'direct/ts', 'nothing to convert with');
});

test('a film converted in the browser starts with its first seconds, not once 16 MB of it have been converted', async () => {
  const vm = require('vm'), { pathToFileURL } = require('url'), read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  let sink = null, how = null;
  const track = { codec: 'avc', getCodecParameterString: async () => 'avc1.42c01e', canDecode: async () => true };
  const M = {
    ALL_FORMATS: [], UrlSource: function () {}, Mp4OutputFormat: function () {}, Output: function () {}, getFirstEncodableAudioCodec: async () => 'aac',
    Input: function () { return { computeDuration: async () => 6000, getPrimaryVideoTrack: async () => track, getPrimaryAudioTrack: async () => null, getAudioTracks: async () => [], dispose() {} }; },
    StreamTarget: function (w, o) { sink = w; how = o; }, Conversion: { init: async () => { throw new Error('enough'); } },
  };
  const MS = function () { this.addEventListener = (n, f) => f(); };
  MS.isTypeSupported = () => true;
  const w = { Mediabunny: M, MediaSource: MS, addEventListener: (n, f) => { w.ready = f; } };
  const ctx = vm.createContext({ V: { en: (x) => x }, window: w, document: { createElement: () => ({}), head: { appendChild() {} } }, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, WritableStream, setTimeout: () => 0, Promise });
  vm.runInContext(read('web/js/inbrowser.js'), ctx);
  const go = ctx.V.mbStart({}, 'http://x/a.mkv', 0, {}).catch((e) => e);
  w.ready();
  assert.strictEqual((await go).message, 'enough');
  assert.ok(sink && how);
  // (What the real library does with it: half a megabyte is some 1 s of an ordinary film.)
  const real = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'vendor', 'mediabunny.module.js')).href);
  let got = 0;
  const t = new real.StreamTarget(new WritableStream({ write(c) { got += c.data.length; } }), how);
  t._start(); t._write(new Uint8Array(600e3), 0); await t._flush();
  await new Promise((ok) => setTimeout(ok, 20));
  assert.ok(got >= 500e3 && got <= 600e3, 'reached the video: ' + got + ' of 600000 bytes');
});
