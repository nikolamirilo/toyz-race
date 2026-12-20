// Emerald Guard: the shield's look. A dome of hexagon cells that glows at its edges and stays clear in the middle,
// two thin rings orbiting at different angles, crystal shards circling at the base and a soft green light on the road.
//
// Moments: the cells snap on from the ground up; in the last second they go out one by one; a hit that breaks the
// shield lights every cell for a blink and the dome shatters into shards. Visual only: the shield's rules stay in
// weapons.js / race-core.js (st.shieldTime). Works the same on a multiplayer client, where shieldTime comes from
// the host's snapshots.
import * as THREE from 'three/webgpu';
import { texture, uv, vec2, vec3, float, uniform, normalView, positionViewDirection, positionLocal, smoothstep, step, mix, abs, dot, pow, clamp } from 'three/tsl';
import { canvasTexture } from './particles.js';

const R = 1.6;                 // dome radius
const SHARDS = 6;
const SNAP = 0.35;             // s for the cells to snap on
const FADE = 1.0;              // s at the end in which the cells go out
const BREAK_FLASH = 0.14;      // s every cell glows before the dome shatters
export const EMERALD = 0x19e68c;
export const EMERALD_DEEP = 0x0b8f5a;

/** hex grid: R = a random value per cell (for the cell-by-cell fade), G = the cell edges */
function hexTexture() {
  return canvasTexture(256, (ctx, S) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, S, S);
    const cols = 8, size = S / cols / Math.sqrt(3);       // flat-top hexes that tile across the square
    const w = Math.sqrt(3) * size, h = 1.5 * size;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const rows = Math.ceil(S / h) + 2;
    for (let pass = 0; pass < 2; pass++) {
      for (let r = -1; r < rows; r++) {
        for (let c = -1; c <= cols; c++) {
          const cx = c * w + (r & 1 ? w / 2 : 0), cy = r * h;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = Math.PI / 6 + (k * Math.PI) / 3;
            const x = cx + Math.cos(a) * size, y = cy + Math.sin(a) * size;
            if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.closePath();
          if (pass === 0) {
            const v = Math.floor(20 + rnd() * 235);
            ctx.fillStyle = `rgb(${v},0,0)`;
            ctx.fill();
          } else {
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = 'rgb(0,255,0)';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.globalCompositeOperation = 'source-over';
          }
        }
      }
    }
  });
}

function glowTexture() {
  return canvasTexture(64, (ctx, S) => {
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  });
}

export class ShieldFx {
  /** @param weapons the race's Weapons (for root, fx, shockRing) */
  constructor(weapons) {
    this.w = weapons;
    this.race = weapons.race;
    this._res = [];
    const keep = (x) => { if (x) this._res.push(x); return x; };
    this.hexTex = keep(hexTexture());
    if (this.hexTex) {
      this.hexTex.wrapS = this.hexTex.wrapT = THREE.RepeatWrapping;
      this.hexTex.colorSpace = THREE.NoColorSpace;
    }
    this.glowTex = keep(glowTexture());
    this.domeGeo = keep(new THREE.SphereGeometry(R, 40, 24));
    this.ringGeo = keep(new THREE.TorusGeometry(R + 0.16, 0.022, 6, 72));
    const shard = new THREE.OctahedronGeometry(0.13, 0);
    shard.scale(1, 2.3, 1);
    this.shardGeo = keep(shard);
    const glow = new THREE.PlaneGeometry(4.4, 4.4);
    glow.rotateX(-Math.PI / 2);
    this.glowGeo = keep(glow);
    this.ringMat = keep(new THREE.MeshBasicMaterial({
      color: 0x5dffc0, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.shardMat = keep(new THREE.MeshStandardMaterial({
      color: EMERALD_DEEP, emissive: EMERALD, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.35, flatShading: true,
    }));
    this.glowMat = keep(new THREE.MeshBasicMaterial({
      color: EMERALD, map: this.glowTex, transparent: true, opacity: this.glowTex ? 0.55 : 0, blending: THREE.AdditiveBlending,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
  }

  /** a dome material with its own uniforms (reveal, fade, flash): one per car */
  _domeMat() {
    const u = { reveal: uniform(0), fade: uniform(1), flash: uniform(0) };
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const fres = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2.2);
    const h = positionLocal.y.div(R).add(1).mul(0.5);                       // 0 at the bottom, 1 at the top
    const revealMask = float(1).sub(smoothstep(u.reveal.sub(0.08), u.reveal, h));
    /** @type {any} */ let line = float(0);
    /** @type {any} */ let fadeMask = float(1);
    if (this.hexTex) {
      const t = texture(this.hexTex, uv().mul(vec2(6, 3)));
      line = t.g;
      fadeMask = step(float(1).sub(u.fade), t.r);
    }
    const a = fres.mul(0.85).add(line.mul(fres.mul(0.7).add(0.3))).add(0.05).add(line.mul(u.flash).mul(1.4));
    mat.colorNode = mix(vec3(0.0, 0.62, 0.3), vec3(0.35, 1.0, 0.62), clamp(line.mul(0.7).add(fres.mul(0.25)).add(u.flash.mul(0.5)), 0, 1));
    mat.opacityNode = clamp(a.mul(revealMask).mul(fadeMask), 0, 1);
    mat.side = THREE.FrontSide;
    return { mat, u };
  }

  _build(st) {
    const g = new THREE.Group();
    g.renderOrder = 8;
    const { mat, u } = this._domeMat();
    const dome = new THREE.Mesh(this.domeGeo, mat);
    dome.renderOrder = 8;
    dome.position.y = 0.55;
    dome.scale.set(1, 0.82, 1.08);
    g.add(dome);
    const rings = [];
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(this.ringGeo, this.ringMat);
      r.renderOrder = 9;
      r.position.y = 0.55;
      g.add(r);
      rings.push(r);
    }
    const shards = [];
    for (let i = 0; i < SHARDS; i++) {
      const s = new THREE.Mesh(this.shardGeo, this.shardMat);
      g.add(s);
      shards.push(s);
    }
    const glow = new THREE.Mesh(this.glowGeo, this.glowMat);
    glow.position.y = 0.06;
    glow.renderOrder = 7;
    g.add(glow);
    g.frustumCulled = false;
    for (const c of g.children) c.frustumCulled = false;
    return { group: g, dome, mat, u, rings, shards, glow, age: 0, prev: 0, breakT: -1 };
  }

  /** the shield went up on `st` (or was topped up) */
  attach(st) {
    let fx = st.shieldFx;
    if (!fx) {
      fx = st.shieldFx = this._build(st);
      st.shieldMesh = fx.group; // the old field name: weapons.dispose() and net code look for it
    }
    if (!fx.group.parent) this.race.root.add(fx.group);
    const fresh = !fx.group.visible || fx.breakT >= 0;
    fx.group.visible = true;
    fx.breakT = -1;
    if (fresh) { fx.age = 0; fx.u.reveal.value = 0; }
    fx.u.fade.value = 1;
    fx.u.flash.value = 0;
    fx.prev = st.shieldTime;
  }

  /** every frame, for every car */
  update(st, dt, time, j) {
    const fx = st.shieldFx;
    const t = st.shieldTime;
    if (!fx) {
      if (t > 0) { this.attach(st); return; } // a client: the host's snapshot raised the shield
      return;
    }
    if (t > 0 && !fx.group.visible) this.attach(st);
    const p = st.car.pos;
    fx.group.position.set(p.x, p.y, p.z);
    if (fx.breakT >= 0) {
      // broken: every cell glows for a blink, then the dome is gone (the shards were thrown in _shatter)
      fx.breakT += dt;
      fx.u.flash.value = 1 - fx.breakT / BREAK_FLASH;
      if (fx.breakT >= BREAK_FLASH) { fx.group.visible = false; fx.breakT = -1; }
      fx.prev = 0;
      return;
    }
    if (!(t > 0)) {
      // ran out on its own after the cell fade, or knocked off this frame
      if (fx.group.visible && fx.prev > 0.15) this._shatter(st, fx);
      else fx.group.visible = false;
      fx.prev = 0;
      return;
    }
    fx.prev = t;
    fx.age += dt;
    fx.u.reveal.value = Math.min(1.1, fx.age / SNAP * 1.1);
    fx.u.fade.value = t < FADE ? Math.max(0, t / FADE) : 1;
    fx.u.flash.value = Math.max(0, 1 - fx.age / SNAP) * 0.6;
    const pulse = 1 + 0.03 * Math.sin(time * 6 + j);
    fx.dome.scale.set(pulse, 0.82 * pulse, 1.08 * pulse);
    fx.dome.rotation.y = time * 0.4;
    const a = time * 1.6 + j;
    fx.rings[0].rotation.set(1.15 + 0.2 * Math.sin(a * 0.7), a, 0);
    fx.rings[1].rotation.set(-1.0 + 0.2 * Math.cos(a * 0.5), -a * 0.8, 0.6);
    const sh = Math.min(1, fx.age / SNAP);
    for (let i = 0; i < SHARDS; i++) {
      const s = fx.shards[i];
      const ang = time * 1.9 + (i / SHARDS) * Math.PI * 2;
      const rad = 1.55 * sh;
      s.position.set(Math.cos(ang) * rad, 0.25 + 0.12 * Math.sin(time * 4 + i * 1.7), Math.sin(ang) * rad);
      s.rotation.set(0, -ang, 0.25);
      s.visible = t > (i / SHARDS) * FADE || t >= FADE;
    }
    fx.glow.material.opacity = 0.55 * Math.min(1, fx.age / SNAP) * (t < FADE ? t / FADE : 1);
  }

  _shatter(st, fx) {
    fx.breakT = 0;
    fx.u.flash.value = 1;
    const p = st.car.pos, race = this.race;
    for (const s of fx.shards) s.visible = false;
    // emerald glass flying off, a bright ring on the road
    race.fx.burst(p.x, p.y + 0.8, p.z, 34, 9, 0.6, 0.35, 0.06, 0.15, 1.0, 0.6, 1, 12, 1.4, 0.45, Math.random);
    race.fx.burst(p.x, p.y + 0.8, p.z, 12, 5, 0.35, 0.6, 0.1, 0.7, 1.0, 0.9, 1, 0, 2, 0.5, Math.random);
    if (this.w.shockRing) this.w.shockRing(p.x, p.y + 0.15, p.z, 3.4, EMERALD, 0.3);
  }

  /** a parked copy of every material, so the shaders are compiled before the first shield goes up */
  warm(g) {
    const { mat } = this._domeMat();
    this._res.push(mat);
    for (const m of [new THREE.Mesh(this.domeGeo, mat), new THREE.Mesh(this.ringGeo, this.ringMat),
      new THREE.Mesh(this.shardGeo, this.shardMat), new THREE.Mesh(this.glowGeo, this.glowMat)]) {
      m.frustumCulled = false;
      g.add(m);
    }
  }

  /** drop the car's shield visuals (the car leaves, the race ends) */
  remove(st) {
    const fx = st.shieldFx;
    if (!fx) return;
    if (fx.group.parent) fx.group.parent.remove(fx.group);
    fx.mat.dispose();
    st.shieldFx = null;
    st.shieldMesh = null;
  }

  dispose() {
    for (const st of this.race.states) this.remove(st);
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
