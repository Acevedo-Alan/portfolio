/*
 * apps/media/scratchCore.js — the DSP behind the DJ scratch deck, as a plain
 * class with no Web Audio dependency, so it can be unit-tested in Node and also
 * run inside an AudioWorklet (scratch.js ships this class's source to the
 * worklet via toString(), which is why it must stay fully self-contained: no
 * imports, no references to anything outside the class body).
 *
 * It does two things:
 *   - always records the last `capacity` frames of whatever is playing into a
 *     ring buffer (the "record" the DJ is about to touch);
 *   - on begin(), snapshots that ring and lets the platter move a read head
 *     through the snapshot at any speed, forward or backward, like a real
 *     scratch. Speed 1 is the record's normal speed.
 *
 * Positions are measured as "age": how many frames before the moment of the grab.
 * Age 1 is the newest frame. Dragging forward lowers the age; backward raises it.
 */

export class ScratchCore {
  constructor(capacity) {
    this.capacity = capacity;
    this.ringL = new Float32Array(capacity);
    this.ringR = new Float32Array(capacity);
    this.snapL = new Float32Array(capacity);
    this.snapR = new Float32Array(capacity);
    this.write = 0;                 // next ring slot to write
    this.filled = 0;                // frames recorded so far (up to capacity)
    this.frames = 0;                // frames in the snapshot
    this.active = false;            // true from begin() until the fade-out after end() completes
    this.held = false;              // true between begin() and end()
    this.age = 1;                   // read head, in frames before the grab (fractional)
    this.rate = 0;                  // smoothed speed
    this.target = 0;                // speed the platter asks for
    this.gain = 0;                  // smoothed output level
  }

  /** Forget everything recorded (a different track started). */
  clear() {
    this.write = 0;
    this.filled = 0;
  }

  /** Grabs the record `lookback` frames behind the live position. Returns false when too little is recorded. */
  begin(lookback) {
    if (this.filled < 64) return false;
    const n = this.filled;
    const start = this.write - n + this.capacity;
    for (let k = 0; k < n; k++) {
      const slot = (start + k) % this.capacity;
      this.snapL[k] = this.ringL[slot];
      this.snapR[k] = this.ringR[slot];
    }
    this.frames = n;
    this.age = Math.min(Math.max(lookback, 1), n - 1);
    this.rate = 0;
    this.target = 0;
    this.active = true;
    this.held = true;
    return true;
  }

  /** The platter's speed: 1 = normal, negative = backward. */
  setRate(rate) {
    this.target = rate;
  }

  /** Lets go: the scratch fades out, after which the ring is the only thing running. */
  end() {
    this.held = false;
  }

  /**
   * Renders `n` frames. `inL`/`inR` (may be null for silence) are recorded; the scratch, if any, is written to `outL`/`outR`.
   * The outputs are always fully written (silence when not scratching).
   */
  process(inL, inR, outL, outR, n) {
    const cap = this.capacity;
    for (let i = 0; i < n; i++) {
      this.ringL[this.write] = inL ? inL[i] : 0;
      this.ringR[this.write] = inR ? inR[i] : (inL ? inL[i] : 0);
      this.write = this.write + 1 === cap ? 0 : this.write + 1;
      if (this.filled < cap) this.filled++;

      if (!this.active) {
        outL[i] = 0;
        outR[i] = 0;
        continue;
      }

      this.rate += (this.target - this.rate) * 0.004;
      this.gain += ((this.held ? 1 : 0) - this.gain) * 0.004;
      const top = this.frames - 1;
      let age = this.age - this.rate;               // forward (positive rate) moves toward the present
      if (age < 1) { age = 1; this.rate *= 0.97; }  // can't play past the grab (that audio doesn't exist yet) or before the recording: slow to a stop
      else if (age > top) { age = top; this.rate *= 0.97; }
      this.age = age;

      const whole = Math.floor(age);
      const frac = age - whole;
      const a = this.frames - whole;                // snapshot index of that age
      const sl = this.snapL[a] * (1 - frac) + this.snapL[a - 1] * frac;
      const sr = this.snapR[a] * (1 - frac) + this.snapR[a - 1] * frac;
      // A held record makes no sound: fade with speed so a stopped read head doesn't hold a DC level.
      const speed = Math.abs(this.rate) * 6;
      const level = this.gain * (speed > 1 ? 1 : speed);
      outL[i] = sl * level;
      outR[i] = sr * level;

      if (!this.held && this.gain < 0.0005) {
        this.active = false;
        this.gain = 0;
        this.rate = 0;
      }
    }
  }
}
