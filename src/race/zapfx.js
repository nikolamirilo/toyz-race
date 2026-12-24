// Toyz Race — the Zap Ring's look: an electric shock wave. A white-blue flash at the car, lightning bolts that fork out
// along the road to the front of the wave, the front itself a crackling band of lightning on the ground with a short
// wall of it standing up (so a chase camera sees it coming), a faint dome over it, and sparks thrown off the front.
//
// Visual only: weapons.js grows the wave and decides who it hits; this draws it. The randomness here is Math.random,
// never the race's own (seeded) random, so a network race and a replay stay the same.
import * as THREE from 'three';
import { canvasTexture } from './particles.js';

const BOLTS = 12;       // bolts per wave
const SEG = 8;          // segments per bolt
const PTS = SEG + 1;
const ROWS = 4;         // lightning patterns in the band texture (switched for the flicker)
const FLICKER = 0.045;  // seconds between new bolts

/** the band: ROWS rows, each a jagged bolt across the whole width with a glow (wraps around end to end) */
function bandTexture() {
  const tex = canvasTexture(512, (g, S) => {
    const rowH = S / ROWS;
    g.clearRect(0, 0, S, S);
    for (let r = 0; r < ROWS; r++) {
      const mid = rowH * (r + 0.5);
      // a soft glow along the row
      const gr = g.createLinearGradient(0, mid - rowH / 2, 0, mid + rowH / 2);
      gr.addColorStop(0, 'rgba(90,170,255,0)');
      gr.addColorStop(0.5, 'rgba(90,170,255,0.45)');
      gr.addColorStop(1, 'rgba(90,170,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, mid - rowH / 2, S, rowH);
      // two bolts, the same at both ends so the band wraps
      for (let b = 0; b < 2; b++) {
        const n = 22, ys = [];
        for (let i = 0; i <= n; i++) ys.push(i === 0 || i === n ? 0 : (Math.random() - 0.5) * rowH * (b ? 0.55 : 0.75));
        g.beginPath();
        for (let i = 0; i <= n; i++) g.lineTo((i / n) * S, mid + ys[i]);
        g.lineJoin = 'miter';
        g.shadowColor = 'rgba(140,200,255,1)';
        g.shadowBlur = 14;
        g.strokeStyle = b ? 'rgba(200,230,255,0.8)' : 'rgba(255,255,255,1)';
        g.lineWidth = b ? 3 : 6;
        g.stroke();
      }
      g.shadowBlur = 0;
    }
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(1, 1 / ROWS);
  }
  return tex;
}

/** a flat ring of unit outer radius whose u runs around it `rep` times (the band texture lies along it) */
function bandRing(inner, rep, seg = 96) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(c * inner, 0, s * inner, c, 0, s);
    uv.push((i / seg) * rep, 0, (i / seg) * rep, 1);
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** an open band standing up: unit radius, from y = 0 to 1, u around it `rep` times */
function bandWall(rep, seg = 96) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(c, 0, s, c, 1, s);
    uv.push((i / seg) * rep, 0, (i / seg) * rep, 1);
    if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export class ZapFx {
  /** @param {any} W the race's weapons (its glow texture, its race) */
  constructor(W) {
    this.W = W;
    this.race = W.race;
    this.band = bandTexture();
    this.floorGeo = bandRing(0.72, 7);
    this.wallGeo = bandWall(9);
    this.domeGeo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    this._free = [];
    this._all = [];
    this._row = 0;
    this._rowT = 0;
  }

  _make() {
    const add = (o) => ({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...o });
    const floorMat = new THREE.MeshBasicMaterial(add({ color: 0xbfe2ff, map: this.band || null }));
    const wallMat = new THREE.MeshBasicMaterial(add({ color: 0x9fd4ff, map: this.band || null }));
    const domeMat = new THREE.MeshBasicMaterial(add({ color: 0x4f9dff, side: THREE.FrontSide }));
    const boltMat = new THREE.MeshBasicMaterial(add({ vertexColors: true }));
    const flashMat = new THREE.SpriteMaterial({ map: this.W.glowTex || null, color: 0xcfe8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const g = new THREE.Group();
    const floor = new THREE.Mesh(this.floorGeo, floorMat);
    floor.position.y = 0.06;
    const wall = new THREE.Mesh(this.wallGeo, wallMat);
    const dome = new THREE.Mesh(this.domeGeo, domeMat);
    // the bolts: per point a cross of two ribbons (flat and upright), so they read from the chase camera and above
    const n = BOLTS * PTS * 4;
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    boltGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const idx = [];
    for (let b = 0; b < BOLTS; b++) {
      for (let i = 0; i < SEG; i++) {
        const a = (b * PTS + i) * 4, c = a + 4;
        idx.push(a, a + 1, c, a + 1, c + 1, c); // flat
        idx.push(a + 2, a + 3, c + 2, a + 3, c + 3, c + 2); // upright
      }
    }
    boltGeo.setIndex(idx);
    const bolts = new THREE.Mesh(boltGeo, boltMat);
    bolts.frustumCulled = false;
    const flash = new THREE.Sprite(flashMat);
    /** @type {[THREE.Object3D, number][]} */
    const order = [[floor, 9], [wall, 9], [dome, 8], [bolts, 10], [flash, 11]];
    for (const [o, r] of order) { o.renderOrder = r; g.add(o); }
    const fx = { g, floor, wall, dome, bolts, flash, floorMat, wallMat, domeMat, boltMat, flashMat, boltGeo, t: 0, angles: new Float32Array(BOLTS) };
    this._all.push(fx);
    return fx;
  }

  /** a wave starts at a car: returns the handle that update() and end() take */
  start(pos) {
    const fx = this._free.pop() || this._make();
    fx.t = 0;
    fx.g.position.set(pos.x, pos.y, pos.z);
    this.race.root.add(fx.g);
    this._newBolts(fx, 1);
    // the bang at the car: sparks every way
    const fxp = this.race.fx;
    if (fxp) {
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2, sp = 9 + Math.random() * 14;
        fxp.emit(pos.x, pos.y + 0.5, pos.z, Math.cos(a) * sp, 1.5 + Math.random() * 5, Math.sin(a) * sp, 0.35 + Math.random() * 0.25, 0.32, 0.04, 0.7, 0.88, 1, 1, 6, 2.2);
      }
    }
    return fx;
  }

  /** new random bolts out to `rad` (the front of the wave) */
  _newBolts(fx, rad) {
    const pos = fx.boltGeo.attributes.position.array, col = fx.boltGeo.attributes.color.array;
    const r0 = 0.7;
    for (let b = 0; b < BOLTS; b++) {
      // spread round the car, a little apart from each other
      const a = ((b + Math.random() * 0.7) / BOLTS) * Math.PI * 2;
      fx.angles[b] = a;
      const ca = Math.cos(a), sa = Math.sin(a);
      const len = Math.max(0.5, rad - r0) * (0.8 + Math.random() * 0.2);
      const jag = Math.min(1.6, 0.35 + len * 0.09);
      const w = 0.09 + Math.min(0.12, len * 0.01);
      for (let i = 0; i < PTS; i++) {
        const k = i / SEG, end = i === 0 || i === SEG;
        const r = r0 + len * k;
        const side = end ? 0 : (Math.random() - 0.5) * jag;
        const x = ca * r - sa * side, z = sa * r + ca * side;
        // a low arc over the road, down to the ground at the front
        const y = 0.35 + Math.sin(k * Math.PI) * (0.25 + len * 0.03) + (end ? 0 : (Math.random() - 0.5) * 0.25);
        const ww = w * (1 - k * 0.6);
        const v = (b * PTS + i) * 4 * 3;
        // flat ribbon: across the bolt, on the road plane
        pos[v] = x - sa * ww; pos[v + 1] = y; pos[v + 2] = z + ca * ww;
        pos[v + 3] = x + sa * ww; pos[v + 4] = y; pos[v + 5] = z - ca * ww;
        // upright ribbon
        pos[v + 6] = x; pos[v + 7] = y - ww; pos[v + 8] = z;
        pos[v + 9] = x; pos[v + 10] = y + ww; pos[v + 11] = z;
        // white at the car, blue towards the tip (additive: darker is fainter)
        const br = 1 - k * 0.55;
        for (let q = 0; q < 4; q++) { col[v + q * 3] = 0.75 * br; col[v + q * 3 + 1] = 0.9 * br; col[v + q * 3 + 2] = 1 * br; }
      }
    }
    fx.boltGeo.attributes.position.needsUpdate = true;
    fx.boltGeo.attributes.color.needsUpdate = true;
  }

  /**
   * every frame of a wave
   * @param {any} fx the handle from start()
   * @param {any} pos where the car is now (the wave travels with it)
   * @param {number} rad the front's radius now
   * @param {number} k 0 → 1 over the wave's life
   * @param {number} dt
   */
  update(fx, pos, rad, k, dt) {
    fx.t += dt;
    fx.g.position.set(pos.x, pos.y, pos.z);
    const fade = 1 - k * k;
    // the front: a band of lightning on the road and a short wall of it, both crackling
    fx.floor.scale.set(rad, 1, rad);
    fx.floorMat.opacity = 0.95 * fade;
    fx.wall.scale.set(rad, 0.6 + 1.2 * (1 - k), rad);
    fx.wallMat.opacity = 0.85 * fade;
    fx.dome.scale.set(rad * 0.98, rad * 0.32, rad * 0.98);
    fx.domeMat.opacity = 0.06 * fade * (1 - k);
    // the flash at the car: big at once, gone in a moment
    const fl = Math.max(0, 1 - fx.t / 0.22);
    fx.flash.visible = fl > 0;
    fx.flash.position.set(0, 0.7, 0);
    fx.flash.scale.setScalar(3 + 7 * (1 - fl));
    fx.flashMat.opacity = fl;
    // the bolts: new ones every few hundredths of a second, out to the front; they thin out as the wave fades
    fx.flick = (fx.flick || 0) - dt;
    if (fx.flick <= 0) { fx.flick = FLICKER; this._newBolts(fx, rad); }
    fx.boltMat.opacity = Math.max(0, 1 - k * 1.15);
    // sparks thrown off the front
    const fxp = this.race.fx;
    if (fxp && k < 0.9) {
      const n = 5;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        fxp.emit(pos.x + c * rad, pos.y + 0.2 + Math.random() * 0.8, pos.z + s * rad, c * 4, 2 + Math.random() * 3, s * 4,
          0.25 + Math.random() * 0.2, 0.26, 0.03, 0.75, 0.9, 1, 1, 5, 1.5);
      }
    }
  }

  /** once a frame, before the waves: the band's pattern flickers (all waves share the texture) */
  tick(dt) {
    if (!this.band) return;
    this._rowT -= dt;
    if (this._rowT <= 0) {
      this._rowT = 0.05;
      this._row = (this._row + 1 + ((Math.random() * (ROWS - 1)) | 0)) % ROWS;
      this.band.offset.y = this._row / ROWS;
      this.band.offset.x = Math.random();
    }
  }

  end(fx) {
    if (!fx) return;
    this.race.root.remove(fx.g);
    this._free.push(fx);
  }

  dispose() {
    for (const fx of this._all) {
      this.race.root.remove(fx.g);
      fx.floorMat.dispose(); fx.wallMat.dispose(); fx.domeMat.dispose(); fx.boltMat.dispose(); fx.flashMat.dispose(); fx.boltGeo.dispose();
    }
    this._all.length = this._free.length = 0;
    this.floorGeo.dispose(); this.wallGeo.dispose(); this.domeGeo.dispose();
    if (this.band) this.band.dispose();
  }
}
