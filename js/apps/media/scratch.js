/*
 * apps/media/scratch.js — the DJ scratch deck's audio side. An AudioWorklet
 * (scratchCore.js, shipped to the worklet as a Blob so it also loads when the
 * site is opened without a server) listens to the source bus, keeps the last
 * few seconds, and on begin() takes the "record" in hand: the live signal is
 * muted and the worklet plays the grabbed audio at whatever speed the platter
 * is turned, forward or backward. end() lets go and the live signal fades back.
 *
 *   source bus ─┬→ live gain ─────────→ master      (muted while the record is held)
 *               └→ scratch worklet ───→ master
 *
 * The worklet only exists while the DJ panel is open (enable / disable).
 */

import { ScratchCore } from './scratchCore.js';

export const WINDOW_S = 4;              // seconds of audio kept, ready to scratch
const MIN_S = 0.4;                      // less than this and there's nothing worth scratching
const LOOKBACK_S = 1;                   // a grab starts this far behind the live position, so there is room to go forward
const STATUS_BLOCKS = 16;               // the worklet reports its state about every 40 ms

const WORKLET_SOURCE = `
${ScratchCore}
class ScratchProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.core = new ScratchCore(Math.floor(sampleRate * ${WINDOW_S}));
    this.blocks = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'begin') this.core.begin(Math.floor(sampleRate * data.lookback));
      else if (data.type === 'rate') this.core.setRate(data.value);
      else if (data.type === 'end') this.core.end();
      else if (data.type === 'clear') this.core.clear();
    };
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0];
    this.core.process(input[0] || null, input[1] || null, out[0], out[1] || out[0], out[0].length);
    if (++this.blocks % ${STATUS_BLOCKS} === 0) {
      const core = this.core;
      this.port.postMessage({ filled: core.filled / core.capacity, age: core.active ? core.age / core.capacity : -1, active: core.active });
    }
    return true;
  }
}
registerProcessor('dj-scratch', ScratchProcessor);
`;

export class Scratch {
  #out;
  #node = null;
  #loading = null;
  #filled = 0;                          // 0..1 of the window recorded
  #held = false;
  #epoch = 0;                           // bumped by disable(), so a worklet that finishes loading after the panel closed is dropped

  /** Called with { filled, age, active } (fractions of the window; age is -1 when not scratching) a few times a second. */
  onState = () => {};

  constructor(output) {
    this.#out = output;
  }

  static get supported() {
    return typeof AudioWorkletNode !== 'undefined' && typeof Blob !== 'undefined';
  }

  /** Seconds of audio ready to scratch. */
  get seconds() { return this.#filled * WINDOW_S; }
  get ready() { return !!this.#node && this.seconds >= MIN_S; }
  get held() { return this.#held; }

  /** Loads the worklet (once) and starts recording. Resolves false when the browser can't do it. */
  async enable() {
    if (this.#node) return true;
    if (!Scratch.supported) return false;
    this.#loading ??= this.#load(this.#epoch);
    return this.#loading;
  }

  async #load(epoch) {
    const ctx = this.#out.ctx;
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } catch (e) {
      this.#loading = null;
      return false;
    } finally {
      URL.revokeObjectURL(url);
    }
    if (epoch !== this.#epoch) return false;
    const node = new AudioWorkletNode(ctx, 'dj-scratch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = ({ data }) => { this.#filled = data.filled; this.onState(data); };
    this.#out.source.connect(node);
    node.connect(this.#out.master);
    this.#node = node;
    return true;
  }

  /** Stops recording and drops the worklet (the panel closed). */
  disable() {
    this.end();
    this.#epoch++;
    this.#loading = null;
    if (!this.#node) return;
    this.#node.port.onmessage = null;
    this.#node.disconnect();
    try { this.#out.source.disconnect(this.#node); } catch (e) { /* already disconnected */ }
    this.#node = null;
    this.#filled = 0;
  }

  /** Forget the recording (another track started). */
  clear() {
    this.#filled = 0;
    this.#node?.port.postMessage({ type: 'clear' });
  }

  /** Takes the record in hand. False when there is not enough recorded yet. */
  begin() {
    if (this.#held || !this.ready) return false;
    this.#held = true;
    this.#node.port.postMessage({ type: 'begin', lookback: Math.min(LOOKBACK_S, this.seconds * 0.5) });
    this.#out.setLive(false);
    return true;
  }

  /** Platter speed: 1 = normal, negative = backward, 0 = held still. */
  setRate(rate) {
    if (this.#held) this.#node.port.postMessage({ type: 'rate', value: rate });
  }

  /** Lets go of the record: the live music fades back in. Safe to call when nothing is held. */
  end() {
    if (!this.#held) return;
    this.#held = false;
    this.#node?.port.postMessage({ type: 'end' });
    this.#out.setLive(true);
  }
}
