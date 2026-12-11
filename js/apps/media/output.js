/*
 * apps/media/output.js — the player's shared audio output: one AudioContext
 * and the signal chain every playback engine (the chiptune synth and the
 * audio-file player) feeds, so volume, effects and the visualizers work the
 * same no matter what is playing:
 *
 *   source bus → live → fade ─┐
 *   scratch worklet ──────────┴→ master (volume) → 10-band EQ → low-pass filter → lo-fi (bit crusher)
 *     → chorus / flanger (LFO-swept delays, mixed in) → balance / 8D (stereo panner)
 *     ─┬─ dry ──────────────┐
 *      ├─ echo (delay) ─────┼→ leveler (optional "normalize") → limiter → analyser → speakers
 *      └─ reverb (convolver)┘
 *
 * The limiter is always on: boosting the EQ or stacking echo and reverb can't clip the speakers.
 * The leveler evens loud and quiet tracks out; it can be turned off.
 * `fade` is the crossfade stage: the UI dips it between tracks and for the sleep timer.
 *
 * Two volume layers multiply into the master gain:
 *   volume  the player's own slider
 *   scale   the global master volume from the tray (audio/volume.js)
 */

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  rock: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  pop: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2],
  bass: [8, 7, 5, 2, 0, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 1, 3, 5, 7, 8],
  vocal: [-3, -2, -1, 2, 4, 4, 3, 1, 0, -1],
};
const FILTER_OPEN = 22000;

/** A staircase transfer curve: `bits` of resolution, the classic lo-fi / bit-crusher sound. */
function crushCurve(bits) {
  const n = 4096;
  const steps = 2 ** (bits - 1);
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.round(x * steps) / steps;
  }
  return curve;
}

export class AudioOutput {
  #ctx = null;
  #master = null;
  #bus = null;
  #live = null;
  #analyser = null;
  #eq = [];
  #filter = null;
  #echo = null;           // { send, feedback }
  #reverb = null;         // { send }
  #fade = null;           // crossfade / sleep-timer gain
  #crush = null;          // { dry, wet, shaper }
  #chorus = null;         // { wet }
  #flanger = null;        // { wet }
  #panner = null;
  #autoPan = null;        // the 8D sweep's depth
  #level = null;          // { dry, wet }: the leveler in or out
  #volume = 0.7;
  #scale = 1;
  #pending = { eq: EQ_PRESETS.flat.slice(), reverb: 0, echo: 0, filter: FILTER_OPEN, crush: 0, chorus: 0, flanger: 0, balance: 0, autoPan: false, normalize: true };

  get ctx() { this.#ensure(); return this.#ctx; }
  /** Where the playback engines connect: the live music, which the scratch deck can mute while a record is held. */
  get source() { this.#ensure(); return this.#bus; }
  /** The volume stage; the scratch deck connects here so its sound gets the same volume, EQ and effects. */
  get master() { this.#ensure(); return this.#master; }
  get analyser() { this.#ensure(); return this.#analyser; }

  setVolume(volume) {
    this.#volume = volume;
    this.#apply();
  }

  /** Fades the live signal out (a record is held) or back in. */
  setLive(on) {
    this.#ensure();
    this.#live.gain.setTargetAtTime(on ? 1 : 0, this.#ctx.currentTime, on ? 0.012 : 0.004);
  }

  setMaster(scale) {
    this.#scale = scale;
    this.#apply();
  }

  // ---------- Effects (stored first, so they can be set before the context exists) ----------

  /** Sets one EQ band, in dB (-12..12). */
  setBand(i, db) {
    this.#pending.eq[i] = db;
    if (this.#eq[i]) this.#eq[i].gain.value = db;
  }

  setBands(list) { list.forEach((db, i) => this.setBand(i, db)); }
  get bands() { return this.#pending.eq.slice(); }

  /** Low-pass cutoff in Hz; null opens the filter completely. */
  setFilter(hz) {
    this.#pending.filter = hz === null ? FILTER_OPEN : hz;
    if (this.#filter) this.#filter.frequency.setTargetAtTime(this.#pending.filter, this.#ctx.currentTime, 0.03);
  }

  /** 0..1 amount of reverb. */
  setReverb(amount) {
    this.#pending.reverb = amount;
    if (this.#reverb) this.#reverb.send.gain.value = amount;
  }

  /** 0..1 amount of echo. */
  setEcho(amount) {
    this.#pending.echo = amount;
    if (this.#echo) this.#echo.send.gain.value = amount;
  }

  /** 0..1 lo-fi: 0 is clean, more drops bits (12 down to 3). */
  setCrush(amount) {
    this.#pending.crush = amount;
    if (!this.#crush) return;
    const on = amount > 0;
    this.#crush.dry.gain.value = on ? 0 : 1;
    this.#crush.wet.gain.value = on ? 1 : 0;
    if (on) this.#crush.shaper.curve = crushCurve(Math.round(12 - amount * 9));
  }

  /** 0..1 amount of chorus (a doubled, slowly detuned voice). */
  setChorus(amount) {
    this.#pending.chorus = amount;
    if (this.#chorus) this.#chorus.wet.gain.value = amount * 0.7;
  }

  /** 0..1 amount of flanger (the jet-plane sweep). */
  setFlanger(amount) {
    this.#pending.flanger = amount;
    if (this.#flanger) this.#flanger.wet.gain.value = amount * 0.8;
  }

  /** Left (-1) to right (1). */
  setBalance(pan) {
    this.#pending.balance = pan;
    if (this.#panner) this.#panner.pan.setTargetAtTime(pan, this.#ctx.currentTime, 0.02);
  }

  /** "8D": the sound circles slowly from one ear to the other. */
  setAutoPan(on) {
    this.#pending.autoPan = Boolean(on);
    if (this.#autoPan) this.#autoPan.gain.setTargetAtTime(on ? 0.9 : 0, this.#ctx.currentTime, 0.15);
  }

  /** Evens out loud and quiet passages (and tracks). The limiter after it stays on either way. */
  setNormalize(on) {
    this.#pending.normalize = Boolean(on);
    if (!this.#level) return;
    this.#level.dry.gain.value = on ? 0 : 1;
    this.#level.wet.gain.value = on ? 1 : 0;
  }

  /** Ramps the crossfade stage to `value` (0..1) over `seconds`. */
  fadeTo(value, seconds) {
    this.#ensure();
    const gain = this.#fade.gain;
    const now = this.#ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    if (seconds > 0) gain.linearRampToValueAtTime(value, now + seconds);
    else gain.setValueAtTime(value, now);
  }

  #apply() {
    if (this.#master) this.#master.gain.value = this.#volume * this.#scale;
  }

  #impulse(seconds) {
    const rate = this.#ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = this.#ctx.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.6;
    }
    return buffer;
  }

  #ensure() {
    if (this.#ctx) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const ctx = this.#ctx = new AudioContextClass();
    this.#master = ctx.createGain();
    this.#bus = ctx.createGain();
    this.#live = ctx.createGain();
    this.#fade = ctx.createGain();
    this.#bus.connect(this.#live).connect(this.#fade).connect(this.#master);

    this.#eq = EQ_FREQS.map((freq, i) => {
      const band = ctx.createBiquadFilter();
      band.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      band.frequency.value = freq;
      band.Q.value = 1.4;
      band.gain.value = this.#pending.eq[i];
      return band;
    });
    this.#filter = ctx.createBiquadFilter();
    this.#filter.type = 'lowpass';
    this.#filter.Q.value = 4;                    // a little resonance: the filter sweep is audible
    this.#filter.frequency.value = this.#pending.filter;
    this.#master.connect(this.#eq[0]);
    this.#eq.reduce((from, to) => { from.connect(to); return to; });
    this.#eq[this.#eq.length - 1].connect(this.#filter);

    // Lo-fi: either straight through, or through the staircase curve
    const crushed = ctx.createGain();
    const crushDry = ctx.createGain();
    const crushWet = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    this.#filter.connect(crushDry).connect(crushed);
    this.#filter.connect(shaper).connect(crushWet).connect(crushed);
    this.#crush = { dry: crushDry, wet: crushWet, shaper };
    this.setCrush(this.#pending.crush);

    // Chorus and flanger: short delays whose length an LFO sweeps, mixed in with the direct sound
    const stereo = ctx.createGain();
    crushed.connect(stereo);
    const sweep = (base, depth, hz, feedback) => {
      const line = ctx.createDelay(0.1);
      line.delayTime.value = base;
      const lfo = ctx.createOscillator();
      const amount = ctx.createGain();
      lfo.frequency.value = hz;
      amount.gain.value = depth;
      lfo.connect(amount).connect(line.delayTime);
      lfo.start();
      if (feedback) { const back = ctx.createGain(); back.gain.value = feedback; line.connect(back).connect(line); }
      const wet = ctx.createGain();
      wet.gain.value = 0;
      crushed.connect(line).connect(wet).connect(stereo);
      return { wet };
    };
    this.#chorus = sweep(0.025, 0.004, 1.4, 0);
    this.#flanger = sweep(0.004, 0.0028, 0.22, 0.55);
    this.setChorus(this.#pending.chorus);
    this.setFlanger(this.#pending.flanger);

    // Balance, and the 8D sweep added on top of it
    this.#panner = ctx.createStereoPanner();
    this.#panner.pan.value = this.#pending.balance;
    const circle = ctx.createOscillator();
    circle.frequency.value = 0.12;
    this.#autoPan = ctx.createGain();
    this.#autoPan.gain.value = this.#pending.autoPan ? 0.9 : 0;
    circle.connect(this.#autoPan).connect(this.#panner.pan);
    circle.start();
    stereo.connect(this.#panner);
    const pre = this.#panner;

    const mix = ctx.createGain();
    pre.connect(mix);                            // dry

    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.28;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.38;
    const echoSend = ctx.createGain();
    echoSend.gain.value = this.#pending.echo;
    pre.connect(echoSend).connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(mix);
    this.#echo = { send: echoSend, feedback };

    const convolver = ctx.createConvolver();
    convolver.buffer = this.#impulse(1.8);
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = this.#pending.reverb;
    pre.connect(reverbSend).connect(convolver).connect(mix);
    this.#reverb = { send: reverbSend };

    this.#analyser = ctx.createAnalyser();
    this.#analyser.fftSize = 512;               // 256 frequency bins + 512 time-domain samples: enough for smooth curves
    this.#analyser.smoothingTimeConstant = 0.82;
    // Leveler (optional) and limiter (always): nothing reaches the speakers above -1 dB
    const leveler = ctx.createDynamicsCompressor();
    leveler.threshold.value = -22; leveler.knee.value = 10; leveler.ratio.value = 3.5;
    leveler.attack.value = 0.01; leveler.release.value = 0.3;
    const makeup = ctx.createGain();
    makeup.gain.value = 1.6;                     // the leveler lowers the loud parts; this brings the whole back up
    const levelDry = ctx.createGain();
    const levelWet = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20;
    limiter.attack.value = 0.002; limiter.release.value = 0.12;
    mix.connect(levelDry).connect(limiter);
    mix.connect(leveler).connect(makeup).connect(levelWet).connect(limiter);
    this.#level = { dry: levelDry, wet: levelWet };
    this.setNormalize(this.#pending.normalize);

    limiter.connect(this.#analyser);
    this.#analyser.connect(ctx.destination);
    this.#apply();
  }
}
