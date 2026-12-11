/*
 * render/CameraRig.js — a small orbit camera around the board: drag to turn, wheel to zoom.
 * The angles are limited so you can't dive under the board or lose it. Movement eases toward
 * the target values, so it feels smooth. It reports whether the last pointer press was a drag,
 * so picking can tell a click from a turn of the camera.
 *
 * The distance fits the board to the canvas: a narrow window moves the camera back so the whole
 * board shows. In a portrait canvas (phone) the 3D camera stands about 9% further back than an
 * edge-to-edge fit, so turning it a little cuts no corner or coordinate, and the wheel can't zoom
 * in past that fit (in 2D the frame already takes ~88% of the width). The wheel scales that fitted distance. setTopView(true) eases to a view from
 * straight above (2D-like, nothing hides what stands behind it); there, dragging only turns
 * the board.
 */

import * as THREE from './three.js';

const { degToRad, clamp } = THREE.MathUtils;
const MIN_POLAR = degToRad(20);
const MAX_POLAR = degToRad(72);
const HOME_POLAR = degToRad(52);
const FOCUS_POLAR = degToRad(46);
const TOP_POLAR = 0.012;        // not 0: lookAt needs a direction that isn't parallel to "up"
const BOARD_HALF = 4.9;         // half the board with its frame, in world units
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 1.4;
const PORTRAIT_FILL = 0.9;      // 3D portrait: about 9% more distance than an edge-to-edge fit, so turning the camera a little cuts no corner
const DRAG_PIXELS = 5;          // moving less than this is a click, not a drag

export class CameraRig {
  /** @type {THREE.PerspectiveCamera} */
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  /** True when the last press moved far enough to count as a camera drag. */
  dragged = false;
  /** While true the camera drifts around its target (until the player drags). */
  autoOrbit = false;

  #canvas;
  #aspect = 1;
  #top = false;               // view from straight above
  #focus = false;             // closing in on a square (the end-of-game orbit)
  #zoom = 1;                  // the wheel: a factor on the fitted distance
  #userPolar = HOME_POLAR;    // the tilt the player chose by dragging
  #azimuth = 0;  #polar = HOME_POLAR;  #distance = 13;
  #goalAzimuth = 0;
  #pointer = null;            // { id, x, y, startX, startY } while a button is held
  #target = new THREE.Vector3();
  #goalTarget = new THREE.Vector3();
  #off = [];                  // functions that remove each listener

  constructor(canvas) {
    this.#canvas = canvas;
    const on = (type, fn, options) => {
      canvas.addEventListener(type, fn, options);
      this.#off.push(() => canvas.removeEventListener(type, fn, options));
    };
    on('pointerdown', (e) => this.#down(e));
    on('pointermove', (e) => this.#move(e));
    on('pointerup', (e) => this.#up(e));
    on('pointercancel', (e) => this.#up(e));
    on('wheel', (e) => this.#wheel(e), { passive: false });
    this.#distance = this.#fitDistance();
    this.update(1);
  }

  setAspect(aspect) {
    this.#aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.#zoom = clamp(this.#zoom, this.#minZoom(), MAX_ZOOM);       // a turn to portrait may forbid the current zoom
  }

  /** In portrait the fitted distance is already the closest the whole board allows: no zooming in past it. */
  #minZoom() { return this.#aspect < 1 ? 1 : MIN_ZOOM; }

  /** Eases to the view from straight above (true) or back to the 3D perspective (false), centred on the board. */
  setTopView(on) {
    this.#top = Boolean(on);
    this.focusOn(null);
    this.#zoom = clamp(this.#zoom, this.#minZoom(), MAX_ZOOM);
  }
  get topView() { return this.#top; }

  /** How far back the camera must be for the whole board to fit, at the current tilt and window shape. */
  #fitDistance() {
    const tanV = Math.tan(degToRad(this.camera.fov / 2));
    const tanH = tanV * this.#aspect;
    // From above the frame already takes ~88% of the narrow side (BOARD_HALF includes the coordinates)
    if (this.#top) return BOARD_HALF / Math.min(tanV, tanH) + 1.2;          // + room for the height of the pieces
    const half = this.#aspect < 1 ? BOARD_HALF / PORTRAIT_FILL : BOARD_HALF;
    // In perspective the near edge is closer to the camera than the center (by about BOARD_HALF * sin(tilt)),
    // so it is the widest thing on screen: keep it inside the horizontal field of view.
    return Math.max(13, BOARD_HALF * Math.sin(HOME_POLAR) + half / tanH);
  }

  /** Keeps the angles within one turn, so going back to a side never spins several times. */
  #unwind() {
    const turns = Math.round(this.#azimuth / (Math.PI * 2)) * Math.PI * 2;
    this.#azimuth -= turns;
    this.#goalAzimuth -= turns;
  }

  /** Swings around to look from black's side, or back to white's. */
  turnTo(white) { this.#unwind(); this.#goalAzimuth = white ? 0 : Math.PI; }

  /** Eases toward a point on the board and a little closer to it; null goes back to the whole board. */
  focusOn(point) {
    this.#focus = Boolean(point);
    if (point) this.#goalTarget.copy(point).multiplyScalar(0.5);
    else this.#goalTarget.set(0, 0, 0);
  }

  /** Stops the orbit and returns to the default view (a new game starts). The top view, if on, stays. */
  release() {
    this.autoOrbit = false;
    this.focusOn(null);
    this.#userPolar = HOME_POLAR;
    this.#zoom = 1;
    this.#unwind();
  }

  #down(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.dragged = false;
    this.autoOrbit = false;                              // the player takes over
    this.#pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
    this.#canvas.setPointerCapture(e.pointerId);
  }

  #move(e) {
    const p = this.#pointer;
    if (!p || e.pointerId !== p.id) return;
    if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > DRAG_PIXELS) this.dragged = true;
    if (!this.dragged) return;
    this.#goalAzimuth -= (e.clientX - p.x) * 0.006;
    if (!this.#top) this.#userPolar = clamp(this.#userPolar - (e.clientY - p.y) * 0.004, MIN_POLAR, MAX_POLAR);
    p.x = e.clientX;
    p.y = e.clientY;
  }

  #up(e) {
    if (this.#pointer && e.pointerId === this.#pointer.id) {
      if (this.#canvas.hasPointerCapture(e.pointerId)) this.#canvas.releasePointerCapture(e.pointerId);
      this.#pointer = null;
    }
  }

  #wheel(e) {
    e.preventDefault();
    this.#zoom = clamp(this.#zoom * (1 + Math.sign(e.deltaY) * 0.08), this.#minZoom(), MAX_ZOOM);
  }

  /** @param {number} k how much of the remaining distance to cover this frame (0..1) */
  update(k, dt = 0) {
    if (this.autoOrbit && !this.#pointer) this.#goalAzimuth += dt * 0.4;
    const goalPolar = this.#top ? TOP_POLAR : this.#focus ? FOCUS_POLAR : this.#userPolar;
    const goalDistance = this.#focus && !this.#top ? 9.5 : this.#fitDistance() * this.#zoom;
    this.#target.lerp(this.#goalTarget, k);
    this.#azimuth += (this.#goalAzimuth - this.#azimuth) * k;
    this.#polar += (goalPolar - this.#polar) * k;
    this.#distance += (goalDistance - this.#distance) * k;
    const flat = Math.sin(this.#polar) * this.#distance;
    this.camera.position.set(this.#target.x + Math.sin(this.#azimuth) * flat, this.#target.y + Math.cos(this.#polar) * this.#distance, this.#target.z + Math.cos(this.#azimuth) * flat);
    this.camera.lookAt(this.#target);
  }

  dispose() {
    this.#off.forEach((remove) => remove());
    this.#off = [];
    this.#pointer = null;
  }
}
