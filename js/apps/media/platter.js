/*
 * apps/media/platter.js — the turntable platter of the DJ scratch deck: the XP
 * "Audio CD" disc you grab and turn. Turning it clockwise plays the music
 * forward, counter-clockwise plays it backward, holding it still silences it;
 * the speed follows how fast the disc turns (200°/s is normal speed, like a
 * 33⅓ rpm record). The arrow keys do the same at ±2× while held.
 *
 * The controller owns the pointer, the angle and the speed; the audio lives in
 * scratch.js. The UI calls tick() from its animation frame.
 */

const NORMAL_DEG_PER_S = 200;           // 33⅓ rpm
const MAX_RATE = 8;
const KEY_RATE = 2;
const SMOOTH = 0.5;                     // weight of the newest speed sample

const wrap = (deg) => ((deg + 540) % 360) - 180;      // into -180..180, so crossing the ±180° seam isn't a jump

export function createPlatter(el, { scratch, canScratch, onDenied, onRate, calm }) {
  let angle = 0;
  let lastPointer = 0;
  let pending = 0;                      // degrees turned since the last tick
  let rate = 0;
  let dragging = false;
  let keyRate = 0;
  let scratching = false;

  const paint = () => el.style.setProperty('--angle', angle.toFixed(1) + 'deg');
  const pointerAngle = (e) => {
    const box = el.getBoundingClientRect();
    return Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2)) * 180 / Math.PI;
  };

  function grab() {
    if (scratching) return;
    scratching = canScratch() && scratch.begin();
    if (!scratching) onDenied();
    el.classList.toggle('scratching', scratching);
    rate = 0;
    pending = 0;
  }

  function release() {
    if (!scratching && !dragging && !keyRate) return;
    dragging = false;
    keyRate = 0;
    scratching = false;
    rate = 0;
    pending = 0;
    scratch.end();
    el.classList.remove('scratching');
    onRate(null);
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.focus({ preventScroll: true });
    dragging = true;
    lastPointer = pointerAngle(e);
    grab();
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const now = pointerAngle(e);
    const delta = wrap(now - lastPointer);
    lastPointer = now;
    angle += delta;
    pending += delta;
    paint();
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('dragstart', (e) => e.preventDefault());

  el.addEventListener('keydown', (e) => {
    const direction = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!direction) return;
    e.preventDefault();
    e.stopPropagation();                // the window's own arrows (previous / next track) stay out of it
    if (e.repeat) return;
    keyRate = direction * KEY_RATE;
    grab();
  });
  el.addEventListener('keyup', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') release(); });
  el.addEventListener('blur', release);

  return {
    get scratching() { return scratching; },

    /** Advances the platter by `dt` seconds; `playing` and `speed` (the player's speed setting) drive the idle spin. */
    tick(dt, playing, speed) {
      if (scratching) {
        let sample;
        if (keyRate) {
          sample = keyRate;
          angle += keyRate * NORMAL_DEG_PER_S * dt;
          paint();
        } else {
          sample = pending / dt / NORMAL_DEG_PER_S;
          pending = 0;
        }
        rate = rate * (1 - SMOOTH) + Math.max(-MAX_RATE, Math.min(MAX_RATE, sample)) * SMOOTH;
        scratch.setRate(rate);
        onRate(rate);
      } else if (playing && !calm.matches) {
        angle += NORMAL_DEG_PER_S * speed * dt;
        paint();
      }
    },

    /** Lets go of everything (the panel closed, playback stopped). */
    release,
  };
}
