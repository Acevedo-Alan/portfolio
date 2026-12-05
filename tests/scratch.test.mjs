import test from 'node:test';
import assert from 'node:assert/strict';
import { ScratchCore } from '../js/apps/media/scratchCore.js';

const BLOCK = 128;

// Feeds a ramp (sample i has value i / total) so the output value says exactly which part of the record is playing.
function record(core, frames) {
  for (let done = 0; done < frames; done += BLOCK) {
    const input = new Float32Array(BLOCK).map((_, i) => (done + i) / frames);
    core.process(input, input, new Float32Array(BLOCK), new Float32Array(BLOCK), BLOCK);
  }
}

function play(core, blocks) {
  const out = [];
  for (let b = 0; b < blocks; b++) {
    const l = new Float32Array(BLOCK);
    core.process(null, null, l, new Float32Array(BLOCK), BLOCK);
    out.push(...l);
  }
  return out;
}

test('refuses to grab before anything is recorded', () => {
  const core = new ScratchCore(48000);
  assert.equal(core.begin(1000), false);
  assert.equal(core.active, false);
});

test('is silent when nothing is being scratched', () => {
  const core = new ScratchCore(48000);
  record(core, 4800);
  assert.ok(play(core, 4).every((v) => v === 0));
});

test('forward plays the recording in order, backward plays it reversed', () => {
  const core = new ScratchCore(48000);
  record(core, 24000);
  assert.ok(core.begin(12000));
  core.rate = core.target = 1;                   // already at speed: skip the smoothing ramp
  core.gain = 1;
  const fwd = play(core, 40).filter((v) => v > 0);
  for (let i = 1; i < fwd.length; i++) assert.ok(fwd[i] >= fwd[i - 1] - 1e-6, 'forward is non-decreasing');

  core.rate = core.target = -1;
  const back = play(core, 40).filter((v) => v > 0);
  for (let i = 1; i < back.length; i++) assert.ok(back[i] <= back[i - 1] + 1e-6, 'backward is non-increasing');
});

test('a held record makes no sound', () => {
  const core = new ScratchCore(48000);
  record(core, 24000);
  core.begin(12000);
  core.gain = 1;
  core.setRate(0);
  const out = play(core, 200);
  assert.ok(Math.abs(out[out.length - 1]) < 1e-3);
});

test('never reads past the present or before the recording', () => {
  const core = new ScratchCore(48000);
  record(core, 9600);
  core.begin(4800);
  core.gain = 1;
  core.setRate(8);
  play(core, 200);
  assert.ok(core.age >= 1);
  core.setRate(-8);
  play(core, 400);
  assert.ok(core.age <= core.frames - 1);
  assert.ok(play(core, 4).every(Number.isFinite));
});

test('letting go fades out, then the deck goes idle and records again', () => {
  const core = new ScratchCore(48000);
  record(core, 24000);
  core.begin(12000);
  core.rate = core.target = 1;
  core.gain = 1;
  core.end();
  play(core, 400);
  assert.equal(core.active, false);
  const before = core.filled;
  record(core, 1280);
  assert.ok(core.filled >= before);
});

test('clear forgets the recording', () => {
  const core = new ScratchCore(48000);
  record(core, 4800);
  core.clear();
  assert.equal(core.begin(100), false);
});

test('the class source is self-contained, so it can be shipped to an AudioWorklet', () => {
  const source = ScratchCore.toString();
  const rebuilt = new Function(`${source}; return ScratchCore;`)();
  const core = new rebuilt(1000);
  assert.equal(typeof core.process, 'function');
});
