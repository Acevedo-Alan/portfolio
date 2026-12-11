/*
 * render/Highlights.js — the marks drawn on the squares. Two looks:
 *
 *   glow  soft additive halos for what you are doing now: the selected piece, where it can go
 *         (green dots, red when it captures) and a checkmated king (it breathes).
 *   tint  a flat translucent wash over the whole square, normally blended so it colors the marble
 *         without washing it out to white: the last move (origin and destination, amber) and a
 *         king in check (red). The square's edges and texture stay readable.
 *
 * A small pool of flat planes per look is reused; nothing is created while playing.
 */

import * as THREE from './three.js';
import { squareToWorld } from './BoardMesh.js';

const LOOK = {
  selected: { style: 'glow', color: 0xffd54a, scale: 1, opacity: 0.9 },
  target: { style: 'glow', color: 0x4cff7a, scale: 0.5, opacity: 0.95 },
  capture: { style: 'glow', color: 0xff4a3a, scale: 1, opacity: 0.85 },
  mate: { style: 'glow', color: 0xff1208, scale: 1.7, opacity: 1 },
  lastFrom: { style: 'tint', color: 0xf2b84b, scale: 0.96, opacity: 0.26 },
  lastTo: { style: 'tint', color: 0xf2b84b, scale: 0.96, opacity: 0.4 },
  check: { style: 'tint', color: 0xe0302a, scale: 0.96, opacity: 0.5 },
};

function canvasTexture(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  draw(canvas.getContext('2d'));
  return new THREE.CanvasTexture(canvas);
}

/** A radial halo, brightest in the middle. */
const glowTexture = () => canvasTexture((g) => {
  const gradient = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,.55)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
});

/** An even wash with a slightly stronger rim, so the square reads as marked even on a light tile. */
const tintTexture = () => canvasTexture((g) => {
  g.fillStyle = 'rgba(255,255,255,.75)';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);
});

export class Highlights {
  group = new THREE.Group();
  #textures = { glow: glowTexture(), tint: tintTexture() };
  #geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  #pools = { glow: [], tint: [] };
  #used = { glow: 0, tint: 0 };
  #clock = 0;

  #take(kind, square) {
    const look = LOOK[kind];
    const pool = this.#pools[look.style];
    let mesh = pool[this.#used[look.style]];
    if (!mesh) {
      const glow = look.style === 'glow';
      mesh = new THREE.Mesh(this.#geometry, new THREE.MeshBasicMaterial({
        map: this.#textures[look.style], transparent: true, depthWrite: false, toneMapped: false,
        blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      }));
      mesh.renderOrder = glow ? 3 : 2;                       // halos over the washes
      pool.push(mesh);
      this.group.add(mesh);
    }
    this.#used[look.style]++;
    mesh.visible = true;
    mesh.material.color.setHex(look.color);
    mesh.material.opacity = look.opacity;
    mesh.userData.pulse = kind === 'mate';
    mesh.scale.setScalar(look.scale);
    mesh.position.copy(squareToWorld(square)).setY(look.style === 'tint' ? 0.006 : 0.012);
  }

  /**
   * @param {{ selected?: string, targets?: {square:string, capture:boolean}[], last?: string[], check?: string, mate?: string }} marks
   *   last: [from, to] of the latest move
   */
  set({ selected, targets = [], last = [], check, mate } = {}) {
    this.#used = { glow: 0, tint: 0 };
    if (last[0]) this.#take('lastFrom', last[0]);
    if (last[1]) this.#take('lastTo', last[1]);
    if (check) this.#take('check', check);
    if (selected) this.#take('selected', selected);
    targets.forEach(({ square, capture }) => this.#take(capture ? 'capture' : 'target', square));
    if (mate) this.#take('mate', mate);
    Object.entries(this.#pools).forEach(([style, pool]) => {
      for (let i = this.#used[style]; i < pool.length; i++) pool[i].visible = false;
    });
  }

  /** Makes the checkmate mark breathe. */
  update(dt) {
    this.#clock += dt;
    const level = 0.7 + 0.3 * Math.sin(this.#clock * 4);
    for (let i = 0; i < this.#used.glow; i++) {
      const mesh = this.#pools.glow[i];
      if (mesh.userData.pulse) mesh.material.opacity = level;
    }
  }

  dispose() {
    Object.values(this.#textures).forEach((texture) => texture.dispose());
    this.#geometry.dispose();
    Object.values(this.#pools).flat().forEach((mesh) => mesh.material.dispose());
    this.#pools = { glow: [], tint: [] };
    this.group.clear();
  }
}
