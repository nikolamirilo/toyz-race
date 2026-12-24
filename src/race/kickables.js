// Kickable props: the light things standing on the road (balls, oranges, snowballs, cones, presents, toy blocks,
// shells, the wet floor sign). The track builds each one as its own small group (track.kickables, see
// KICK_KINDS in src/tracks/builder.js); this knocks them about. A car that runs into one punts it away: it
// flies up, bounces off the road and the barriers, rolls or tumbles, ricochets off the other props and comes
// to rest. After lying still for a while away from home (or when it gets lost) it pops back to its spot.
//
// Cosmetic physics: every machine simulates its own copy (multiplayer included), and the car that hits a
// prop only feels a light thump (CAR_SHARE of the real recoil), so copies drifting apart changes nothing.
//
// Temporary props (`spawn()`, e.g. the Block Party item): same physics, no home. They pop in, live for `life`
// seconds, shrink away and are removed; heavier ones (`mass`, `share`) really cost the car speed. The default
// mesh is a pooled toy block (one geometry, four paints) under race.root.
import * as THREE from 'three';
import { canvasTexture } from './particles.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const G = 28;              // a touch floatier than the cars (30)
const CAR_TOP = 0.95;      // height of a car body above its ground point, for the vertical overlap test
const CAR_SHARE = 0.3;     // share of the physical recoil the car actually gets
const CAR_RESTITUTION = 0.55;
const WALL_RESTITUTION = 0.55;
const POP_MIN = 2.5, POP_GAIN = 0.3, POP_MAX = 15;   // upward kick: POP_MIN + POP_GAIN x impact speed
const REST_TIME = 3.5;     // a displaced prop lying still this long goes home
const MAX_AWAY = 16;       // ...and after this long whatever it is doing
const SHRINK_TIME = 0.25, GROW_TIME = 0.4;
const MAX_TEMPS = 24;      // temporary props alive at once (the oldest makes room)
const BLOCK_COLORS = [0xff4d4d, 0x3d8bff, 0xffd23f, 0x41d67a];
// ABC toy blocks: a face colour, the letter's colour, and the six letters of each paint (+x, -x, +y, -y, +z, -z)
const BLOCK_PAINTS = [
  { face: '#ff5a5f', edge: '#c93339', ink: '#ffffff', letters: 'ATZ1KO' },
  { face: '#3d8bff', edge: '#2361c7', ink: '#ffe14d', letters: 'BRY2MU' },
  { face: '#ffd23f', edge: '#d9a514', ink: '#e8413c', letters: 'CSX3NE' },
  { face: '#41d67a', edge: '#23a457', ink: '#ffffff', letters: 'DPW4GI' },
];
/** a rounded cube whose six faces each show one cell of a 3 x 2 texture atlas */
function blockGeometry() {
  const g = new RoundedBoxGeometry(1, 1, 1, 2, 0.13);
  const pos = g.attributes.position, uv = g.attributes.uv, n = pos.count;
  for (let i = 0; i + 2 < n; i += 3) {
    const cx = pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2);
    const cy = pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2);
    const cz = pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2);
    const ax = Math.abs(cx), ay = Math.abs(cy), az = Math.abs(cz);
    const face = ax >= ay && ax >= az ? (cx > 0 ? 0 : 1) : ay >= az ? (cy > 0 ? 2 : 3) : (cz > 0 ? 4 : 5);
    const col = face % 3, row = (face / 3) | 0;
    for (let j = i; j < i + 3; j++) uv.setXY(j, (col + uv.getX(j)) / 3, (row + uv.getY(j)) / 2);
  }
  uv.needsUpdate = true;
  return g;
}
/** the atlas of one paint: six faces, each a raised panel with a big letter */
function blockAtlas(paint) {
  if (typeof document === 'undefined') return null;
  const C = 128, c = document.createElement('canvas');
  c.width = C * 3; c.height = C * 2;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const round = (x, y, w, h, r) => {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  };
  for (let f = 0; f < 6; f++) {
    // (canvas rows run top-down, texture rows bottom-up)
    const x = (f % 3) * C, y = (1 - ((f / 3) | 0)) * C;
    ctx.fillStyle = paint.edge; ctx.fillRect(x, y, C, C);
    const g = ctx.createLinearGradient(x, y, x + C, y + C);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.12, paint.face); g.addColorStop(1, paint.face);
    ctx.fillStyle = g; round(x + 9, y + 9, C - 18, C - 18, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 3; round(x + 18, y + 18, C - 36, C - 36, 10); ctx.stroke();
    ctx.font = '900 76px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const L = paint.letters[f], tx = x + C / 2, ty = y + C / 2 + 4;
    ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.strokeText(L, tx + 2, ty + 3);
    ctx.fillStyle = paint.ink; ctx.fillText(L, tx, ty);
  }
  const tex = new THREE.CanvasTexture(c);
  if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qUp = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _rc = {};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Kickables {
  /** @param race RaceCore (track, fx, random, _emit) */
  constructor(race) {
    this.race = race;
    const list = (race.track && race.track.kickables) || [];
    this.items = list.filter((k) => k && k.mesh).map((k) => ({
      k, mesh: k.mesh,
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(),
      t: NaN, ground: 0, onGround: true,
      awake: false,   // simulated this frame (false: standing at home, nothing to do)
      still: 0, away: 0,
      phase: 0,       // 0 normal, 1 shrinking away, 2 growing back at home
      phaseT: 0,
      lastHit: null, lastHitAt: -1,
    }));
    this.time = 0;
    for (const it of this.items) this._home(it);
    this.temps = [];           // temporary props (spawn())
    this._all = this.items.slice(); // items + temps: what update() walks
    this._free = [];           // pooled block groups
    this._blockGeo = null; this._blockMats = null; this._blockTex = null;
    this._blockN = 0;
  }

  // ---- temporary props ----------------------------------------------------------------------------------
  _blockRes() {
    if (this._blockGeo) return;
    this._blockGeo = blockGeometry();
    this._blockTex = BLOCK_PAINTS.map(blockAtlas);
    this._blockMats = BLOCK_COLORS.map((c, i) => {
      const map = this._blockTex[i];
      return new THREE.MeshStandardMaterial({ color: map ? 0xffffff : c, map, roughness: 0.42, metalness: 0.02 });
    });
  }

  _blockMesh(size, paint) {
    this._blockRes();
    let g = this._free.pop();
    if (!g) {
      g = new THREE.Group();
      g.name = 'kickable-temp';
      const m = new THREE.Mesh(this._blockGeo, this._blockMats[0]);
      m.castShadow = true;
      g.add(m);
    }
    const m = g.children[0];
    m.material = this._blockMats[((paint % 4) + 4) % 4];
    m.scale.setScalar(size);
    return g;
  }

  /**
   * A temporary prop: `spawn({ kind, x, y, z, radius, life })` (y = road surface under it). Optional: `mesh` (your
   * own Object3D pivoted at the prop's centre, already in the scene; default: a pooled toy block), `heading`, `paint`
   * (0..3), `mass`, `bounce`, `roll`, `rest`, `height` (defaults: a block of that radius), `share` (how much of the
   * recoil the car feels, default 0.3), `vy` (initial pop), `onEnd(prop)`. Returns the prop, or null.
   */
  spawn(o) {
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
    while (this.temps.length >= MAX_TEMPS) this._drop(this.temps[0]);
    const radius = o.radius > 0 ? o.radius : 0.8;
    const own = !o.mesh;
    const mesh = o.mesh || this._blockMesh(radius * 1.5, o.paint != null ? o.paint | 0 : this._blockN++);
    const rest = o.rest > 0 ? o.rest : 0.75 * radius;
    const k = {
      kind: o.kind || 'block', mesh, x: o.x, y: +o.y || 0, z: o.z, radius,
      rest, height: o.height > 0 ? o.height : rest * 2,
      mass: o.mass > 0 ? o.mass : 0.24, bounce: o.bounce >= 0 ? o.bounce : 0.4, roll: !!o.roll,
      share: o.share > 0 ? o.share : CAR_SHARE,
    };
    const lift = o.lift > 0 ? o.lift : 0;
    const it = {
      k, mesh,
      pos: new THREE.Vector3(k.x, k.y + rest + lift, k.z), vel: new THREE.Vector3(0, o.vy > 0 ? o.vy : 0, 0), spin: new THREE.Vector3(),
      t: NaN, ground: k.y, onGround: !(o.vy > 0) && !lift,
      awake: true, still: 0, away: 0,
      phase: 2, phaseT: 0,
      lastHit: null, lastHitAt: -1,
      temp: true, own, life: o.life > 0 ? o.life : 10, dead: false, onEnd: typeof o.onEnd === 'function' ? o.onEnd : null,
    };
    mesh.position.copy(it.pos);
    mesh.quaternion.identity();
    if (o.heading) mesh.rotation.y = o.heading;
    if (o.spin) it.spin.set(+o.spin.x || 0, +o.spin.y || 0, +o.spin.z || 0);
    mesh.scale.setScalar(0.001);
    if (own && this.race.root) this.race.root.add(mesh);
    this.temps.push(it);
    this._all.push(it);
    return it;
  }

  /** remove a temporary prop right now */
  _drop(it) {
    if (!it || !it.temp) return;
    let i = this.temps.indexOf(it);
    if (i >= 0) this.temps.splice(i, 1);
    i = this._all.indexOf(it);
    if (i >= 0) this._all.splice(i, 1);
    it.dead = true;
    const m = it.mesh;
    if (m && m.parent) m.parent.remove(m);
    if (it.own && m) this._free.push(m);
    if (it.onEnd) { const f = it.onEnd; it.onEnd = null; f(it); }
  }

  /** a shock at (x, z): every prop within `radius` (and not far above / below `y`) jumps away from it */
  blast(x, y, z, radius, speed = 9, up = 7) {
    const all = this._all;
    for (let i = 0; i < all.length; i++) {
      const it = all[i];
      if (it.phase === 1) continue;
      const dx = it.pos.x - x, dz = it.pos.z - z, d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(it.pos.y - y) > 4) continue;
      const f = 1 - 0.6 * (d / radius), inv = d > 1e-3 ? 1 / d : 0;
      if (!it.awake) this._wake(it);
      it.vel.x += dx * inv * speed * f; it.vel.z += dz * inv * speed * f;
      it.vel.y = Math.max(it.vel.y, up * f);
      it.onGround = false;
      it.spin.set(dz * inv * 6, 0, -dx * inv * 6);
      it.still = 0; it.away = 0;
    }
  }

  /** one instance of everything a temporary block shows, for the shader warm-up (see Weapons.warmGroup) */
  warm(group) {
    this._blockRes();
    for (let i = 0; i < this._blockMats.length; i++) {
      const m = new THREE.Mesh(this._blockGeo, this._blockMats[i]);
      m.castShadow = true;
      m.frustumCulled = false;
      group.add(m);
    }
    return group;
  }

  _home(it) {
    const k = it.k;
    it.pos.set(k.x, k.y + k.rest, k.z);
    it.vel.set(0, 0, 0);
    it.spin.set(0, 0, 0);
    it.t = NaN;
    it.ground = k.y;
    it.onGround = true;
    it.awake = false;
    it.still = 0; it.away = 0;
    it.mesh.position.copy(it.pos);
    it.mesh.quaternion.identity();
    it.mesh.scale.setScalar(1);
  }

  /** put everything back where it started (race over / disposed) */
  reset() {
    while (this.temps.length) this._drop(this.temps[this.temps.length - 1]);
    this._free.length = 0;
    if (this._blockGeo) {
      this._blockGeo.dispose();
      for (const m of this._blockMats) m.dispose();
      for (const t of this._blockTex || []) if (t) t.dispose();
      this._blockGeo = this._blockMats = this._blockTex = null;
    }
    for (const it of this.items) { it.phase = 0; this._home(it); }
  }

  dispose() { this.reset(); }

  update(dt, cars) {
    if (!this._all.length || !(dt > 0)) return;
    this.time += dt;
    const items = this._all;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.temp && !it.dead && it.phase !== 1 && (it.life -= dt) <= 0) { it.phase = 1; it.phaseT = 0; }
      if (it.phase) this._animatePhase(it, dt);
      if (it.dead) continue; // (a temporary prop that just shrank away: already off the list)
      if (it.phase !== 1) for (let c = 0; c < cars.length; c++) this._hitCar(it, cars[c]);
    }
    for (let i = items.length - 1; i >= 0; i--) if (items[i].awake) this._step(items[i], dt); // (backwards: a step can drop a temp)
    // props bump into each other
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        if ((a.awake || b.awake) && !a.phase && !b.phase) this._pair(a, b);
      }
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.awake) it.mesh.position.copy(it.pos);
    }
  }

  // ---- car contact --------------------------------------------------------------------------------------
  _hitCar(it, car) {
    const k = it.k, p = it.pos, cp = car.pos;
    const bottom = p.y - k.rest;
    if (cp.y + CAR_TOP < bottom || cp.y > bottom + k.height) return;   // flying over it / it flying over
    let nx = p.x - cp.x, nz = p.z - cp.z;
    const rr = (car.radius || 1) * 0.85 + k.radius;
    const d2 = nx * nx + nz * nz;
    if (d2 >= rr * rr) return;
    let d = Math.sqrt(d2);
    if (d < 1e-4) { nx = Math.sin(car.heading || 0); nz = Math.cos(car.heading || 0); d = 0; } else { nx /= d; nz /= d; }
    // the prop is the light one: it gets pushed clear
    p.x = cp.x + nx * rr; p.z = cp.z + nz * rr;
    const cv = car.vel;
    const vrel = (it.vel.x - cv.x) * nx + (it.vel.z - cv.z) * nz;
    if (!it.awake) this._wake(it);
    if (vrel >= 0) return;
    const mp = k.mass, mc = ((car.def && car.def.mass) || 1) * (car.massMul > 0 ? car.massMul : 1);
    const j = (-(1 + CAR_RESTITUTION) * vrel) / (1 / mp + 1 / mc);
    it.vel.x += (nx * j) / mp;
    it.vel.z += (nz * j) / mp;
    const s = -vrel;
    it.vel.y = Math.max(it.vel.y, Math.min(POP_MAX, POP_MIN + s * POP_GAIN) * (k.roll ? 1 : 0.85));
    it.onGround = false;
    // spin: roll over the contact normal, plus a random wobble for the tumblers
    const rnd = this.race.random || Math.random;
    const w = s / Math.max(0.3, k.rest);
    it.spin.set(nz * w, (rnd() - 0.5) * (k.roll ? 2 : 8), -nx * w);
    if (!k.roll) { it.spin.x += (rnd() - 0.5) * 6; it.spin.z += (rnd() - 0.5) * 6; }
    // the car feels a little thump (remote cars belong to their owners: leave them alone)
    if (!car.puppet && !car.frozen) {
      const dv = ((j / mc) * (k.share || CAR_SHARE));
      cv.x -= nx * dv; cv.z -= nz * dv;
      if (k.share > CAR_SHARE && Number.isFinite(car.speed)) car.speed -= dv * (nx * Math.sin(car.heading || 0) + nz * Math.cos(car.heading || 0));
    }
    it.still = 0; it.away = 0;
    if (s > 3 && (it.lastHit !== car || this.time - it.lastHitAt > 0.3)) {
      const fx = this.race.fx;
      if (fx) fx.burst(p.x - nx * k.radius, p.y, p.z - nz * k.radius, Math.min(16, 4 + (s | 0) / 3), 4 + s * 0.15, 0.3, 0.3, 0.05, 1, 0.95, 0.75, 1, 10, 0.6, 0.5, rnd);
      this.race._emit('kick', car, k.kind, s);
    }
    it.lastHit = car; it.lastHitAt = this.time;
  }

  _wake(it) {
    it.awake = true;
    it.still = 0;
    it.away = 0;
  }

  // ---- motion -------------------------------------------------------------------------------------------
  _step(it, dt) {
    const k = it.k, p = it.pos, v = it.vel, track = this.race.track;
    v.y -= G * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;

    const pr = track.project(p, Number.isFinite(it.t) ? it.t : undefined);
    if (!pr || !Number.isFinite(pr.y)) { if (it.temp) this._drop(it); else this._home(it); return; }
    it.t = pr.t;
    let ground = pr.y;

    // barriers: bounce back into the road
    const lim = Math.max(0.3, pr.halfWidth - k.radius * 0.9);
    if (pr.lateral > lim || pr.lateral < -lim) {
      const side = pr.lateral > 0 ? 1 : -1;
      const sp = track.sample(pr.t, undefined, pr.branch);   // (the road it is on: a branch has its own frame)
      const nx = sp.right.x * side, nz = sp.right.z * side;   // outward
      const over = Math.abs(pr.lateral) - lim;
      p.x -= nx * over; p.z -= nz * over;
      const vn = v.x * nx + v.z * nz;
      if (vn > 0) {
        v.x -= nx * vn * (1 + WALL_RESTITUTION); v.z -= nz * vn * (1 + WALL_RESTITUTION);
        v.x *= 0.9; v.z *= 0.9;
        it.spin.multiplyScalar(0.7);
        if (vn > 6) this.race._emit('bounce', p, k.kind);
      }
    }

    // ramps: ride the surface, bounce off the solid sides / back
    if (track.rampContact) {
      const rc = track.rampContact(p.x, p.z, k.radius * 0.7, _rc);
      if (rc) {
        const bottom = p.y - k.rest;
        if (rc.inside && bottom > ground + rc.h - 0.5) ground += rc.h;
        else if (bottom < ground + rc.h - 0.5) {
          const r = rc.ramp, pad = k.radius * 0.7;
          const dl = r.hw + pad - rc.v, dr = rc.v + r.hw + pad, db = r.len + pad - rc.u;
          let nx, nz, over;
          if (db < dl && db < dr) { nx = r.fx; nz = r.fz; over = db; }
          else if (dl < dr) { nx = r.lx; nz = r.lz; over = dl; }
          else { nx = -r.lx; nz = -r.lz; over = dr; }
          p.x += nx * over; p.z += nz * over;
          const vn = v.x * nx + v.z * nz;
          if (vn < 0) { v.x -= nx * vn * (1 + WALL_RESTITUTION); v.z -= nz * vn * (1 + WALL_RESTITUTION); }
        }
      }
    }

    // static obstacles (pots, shakers, the pebble)
    const obs = track.obstacles;
    if (obs) {
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        let nx = p.x - o.x, nz = p.z - o.z;
        const rr = o.radius + k.radius, d2 = nx * nx + nz * nz;
        if (d2 >= rr * rr || p.y - k.rest > ground + 2.4) continue;
        const d = Math.sqrt(d2) || 1e-4;
        nx /= d; nz /= d;
        p.x = o.x + nx * rr; p.z = o.z + nz * rr;
        const vn = v.x * nx + v.z * nz;
        if (vn < 0) { v.x -= nx * vn * (1 + WALL_RESTITUTION); v.z -= nz * vn * (1 + WALL_RESTITUTION); }
      }
    }

    // the road
    const bottom = p.y - k.rest;
    if (bottom <= ground) {
      p.y = ground + k.rest;
      if (v.y < -3) {
        // bounce (tumblers lose more and pick up a wobble)
        v.y = -v.y * k.bounce;
        if (v.y < 1.2) v.y = 0;
        const rnd = this.race.random || Math.random;
        if (!k.roll) { it.spin.x += (rnd() - 0.5) * 5; it.spin.z += (rnd() - 0.5) * 5; }
        const f = 1 - (k.roll ? 0.06 : 0.22);
        v.x *= f; v.z *= f;
        it.onGround = v.y === 0;
      } else {
        // following the road up a slope (or a ramp: rolling off the lip throws it)
        v.y = clamp((ground - it.ground) / dt, 0, 25);
        it.onGround = true;
      }
    } else {
      it.onGround = bottom - ground < 0.12;
    }
    it.ground = ground;

    // friction / drag
    const hs = Math.hypot(v.x, v.z);
    if (it.onGround) {
      const dec = (k.roll ? 2.2 + 0.18 * hs : 9 + 0.35 * hs) * dt;
      const f = hs > dec ? (hs - dec) / hs : 0;
      v.x *= f; v.z *= f;
    } else {
      const f = 1 - 0.12 * dt;
      v.x *= f; v.z *= f;
    }

    // orientation
    const q = it.mesh.quaternion;
    if (k.roll && it.onGround) {
      // roll without slipping
      if (hs > 0.05) {
        _axis.set(v.z / hs, 0, -v.x / hs);
        _q.setFromAxisAngle(_axis, (hs * dt) / Math.max(0.2, k.rest));
        q.premultiply(_q);
      }
      it.spin.set(v.z, 0, -v.x).multiplyScalar(1 / Math.max(0.2, k.rest));
    } else {
      const w = it.spin.length();
      if (w > 1e-3) {
        _axis.copy(it.spin).multiplyScalar(1 / w);
        _q.setFromAxisAngle(_axis, w * dt);
        q.premultiply(_q);
      }
      if (it.onGround && !k.roll) {
        // tumbling along the road: keep turning over while it slides fast, then settle back upright
        it.spin.multiplyScalar(Math.exp(-5 * dt));
        if (hs > 7) {
          _axis.set(v.z / hs, 0, -v.x / hs).multiplyScalar(hs / (k.height * 1.4));
          it.spin.lerp(_axis, Math.min(1, 4 * dt));
        } else {
          _e.setFromQuaternion(q, 'YXZ');
          _qUp.setFromEuler(_e.set(0, _e.y, 0, 'YXZ'));
          q.slerp(_qUp, Math.min(1, 6 * dt));
        }
      } else {
        it.spin.multiplyScalar(Math.exp(-0.4 * dt));
      }
    }

    // resting / going home
    it.away += dt;
    const sp = Math.hypot(hs, v.y);
    if (it.onGround && sp < 0.5) it.still += dt; else it.still = 0;
    if (it.temp) {
      // no home: it sleeps where it stopped until something hits it, and its life runs out in update()
      if (p.y < -40) this._drop(it);
      else if (it.still > 0.8) { it.awake = false; v.set(0, 0, 0); it.spin.set(0, 0, 0); it.mesh.position.copy(p); }
      return;
    }
    const atHome = Math.hypot(p.x - k.x, p.z - k.z) < 0.4;
    if (atHome && it.still > 0.6 && !it.phase) {
      // knocked over and stopped right where it lives: just stand it back up
      it.awake = false;
      this._home(it);
    } else if (!it.phase && (it.still > REST_TIME || it.away > MAX_AWAY || p.y < -40) && this._homeClear(it)) {
      it.phase = 1; it.phaseT = 0;
    }
  }

  _homeClear(it) {
    const cars = this.race.cars || [];
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i].pos;
      if (Math.hypot(c.x - it.k.x, c.z - it.k.z) < 9 || Math.hypot(c.x - it.pos.x, c.z - it.pos.z) < 5) return false;
    }
    return true;
  }

  _animatePhase(it, dt) {
    it.phaseT += dt;
    if (it.phase === 1) {
      const a = Math.min(1, it.phaseT / SHRINK_TIME);
      it.mesh.scale.setScalar(Math.max(0.001, 1 - a));
      if (a >= 1 && it.temp) { this._drop(it); return; }
      if (a >= 1) { this._home(it); it.phase = 2; it.phaseT = 0; it.mesh.scale.setScalar(0.001); }
    } else if (it.phase === 2) {
      const a = Math.min(1, it.phaseT / GROW_TIME);
      // ease-out with a little overshoot
      const s = 1 + 1.7 * Math.pow(a - 1, 3) + 0.7 * Math.pow(a - 1, 2);
      it.mesh.scale.setScalar(Math.max(0.001, a >= 1 ? 1 : s));
      if (a >= 1) { it.phase = 0; it.mesh.scale.setScalar(1); }
    }
  }

  // ---- prop vs prop -------------------------------------------------------------------------------------
  _pair(a, b) {
    const ka = a.k, kb = b.k;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const rr = ka.radius + kb.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) return;
    const ab = a.pos.y - ka.rest, bb = b.pos.y - kb.rest;
    if (ab > bb + kb.height || bb > ab + ka.height) return;
    const d = Math.sqrt(d2) || 1e-4;
    const nx = dx / d, nz = dz / d;
    const ia = 1 / ka.mass, ib = 1 / kb.mass, is = ia + ib;
    const pen = rr - d;
    a.pos.x -= nx * pen * (ia / is); a.pos.z -= nz * pen * (ia / is);
    b.pos.x += nx * pen * (ib / is); b.pos.z += nz * pen * (ib / is);
    const vrel = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
    if (vrel < 0) {
      const j = (-(1 + 0.6) * vrel) / is;
      a.vel.x -= nx * j * ia; a.vel.z -= nz * j * ia;
      b.vel.x += nx * j * ib; b.vel.z += nz * j * ib;
      if (!a.awake) this._wake(a);
      if (!b.awake) this._wake(b);
    }
    if (!a.awake) a.mesh.position.copy(a.pos);
    if (!b.awake) b.mesh.position.copy(b.pos);
  }
}
