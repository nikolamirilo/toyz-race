// The throwables: Spin Twins, Firecracker Fan, Boomerang, Tick Bomb and Water Balloon.
//
// Every thrown thing is a "shot" in one list, simulated by the host (or single player) and replicated to clients as
// [id, x, y, z, ang, speed, kind] in the snapshot's `y` field. A tick bomb stuck on a car is a per-car status
// (st.bombTime s left, st.bombBy = who threw it), sent to clients as the 'B' event and in the slow snapshot.
// Visual randomness uses Math.random: the race's own generator is kept for the simulation.
import * as THREE from 'three';
import { ITEM_TUNING as T } from './items.js';
import { canvasTexture } from './particles.js';

const TAU = Math.PI * 2;
const mr = Math.random;
const _v = new THREE.Vector3();

/** shot kinds (wire format: never renumber) */
export const SHOT = { firecracker: 1, spintwins: 2, boomerang: 3, tickbomb: 4, balloon: 5 };
const KIND_ID = ['', 'firecracker', 'spintwins', 'boomerang', 'tickbomb', 'balloon'];
const BALLOON_G = 30; // the lob's gravity (u/s²)

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

const gone = (o) => o.finished || o.eliminated === true || o.car.noCollide === true;
const fin = Number.isFinite;

export class Throwables {
  constructor(weapons) {
    this.W = weapons;
    this.race = weapons.race;
    this.replica = weapons.replica;
    this.shots = [];
    const keep = (x) => {
      if (x) weapons._res.push(x);
      return x;
    };

    // a soft round glow, tinted per use
    this.glowTex = keep(canvasTexture(64, (ctx, S) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }));
    const glow = (color, opacity = 0.9) => keep(new THREE.SpriteMaterial({
      map: this.glowTex, color, transparent: true, opacity: this.glowTex ? opacity : 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));

    // --- firecracker: a red paper tube with gold bands and a fizzing fuse (points +Z)
    const tube = new THREE.CylinderGeometry(0.16, 0.16, 0.8, 12);
    tube.rotateX(Math.PI / 2);
    const band = new THREE.CylinderGeometry(0.175, 0.175, 0.09, 12);
    band.rotateX(Math.PI / 2);
    const fuse = new THREE.CylinderGeometry(0.025, 0.025, 0.3, 5);
    fuse.rotateX(Math.PI / 2);
    fuse.translate(0, 0.05, -0.52);
    this.fcGeo = { tube: keep(tube), band: keep(band), fuse: keep(fuse) };
    this.fcMat = {
      tube: keep(new THREE.MeshStandardMaterial({ color: 0xe8282e, roughness: 0.45, emissive: 0x5a0608 })),
      band: keep(new THREE.MeshStandardMaterial({ color: 0xffc83a, roughness: 0.3, metalness: 0.6, emissive: 0x6a4200 })),
      fuse: keep(new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.9 })),
      spark: glow(0xffd36a, 1),
    };

    // --- spin twins: two charged orbs on a spinning frame with an arc between them
    this.orbGeo = keep(new THREE.SphereGeometry(0.34, 18, 12));
    this.orbMat = keep(new THREE.MeshStandardMaterial({ color: 0x7fe8ff, emissive: 0x1aa8ff, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.1 }));
    this.orbGlow = glow(0x48c8ff, 0.95);
    const arc = new THREE.CylinderGeometry(0.05, 0.05, 1, 5, 1, true);
    arc.rotateZ(Math.PI / 2);
    this.arcGeo = keep(arc);
    this.arcMat = keep(new THREE.MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));

    // --- boomerang: a bent wooden wing with painted tips
    const arm = new THREE.BoxGeometry(0.95, 0.09, 0.3);
    arm.translate(0.44, 0, 0);
    const tip = new THREE.BoxGeometry(0.26, 0.1, 0.31);
    tip.translate(0.82, 0, 0);
    this.boomGeo = { arm: keep(arm), tip: keep(tip) };
    this.boomMat = {
      arm: keep(new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.55, emissive: 0x3a2208 })),
      tip: keep(new THREE.MeshStandardMaterial({ color: 0x18d6c0, roughness: 0.35, emissive: 0x0a6a60, emissiveIntensity: 0.9 })),
      glow: glow(0x7ff5e6, 0.55),
    };

    // --- tick bomb: a round black bomb with a brass cap, a fuse and a blinking light
    this.bombGeo = {
      ball: keep(new THREE.SphereGeometry(0.42, 18, 14)),
      cap: keep(new THREE.CylinderGeometry(0.15, 0.17, 0.14, 12)),
      fuse: keep(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 5)),
      led: keep(new THREE.SphereGeometry(0.09, 10, 8)),
    };
    this.bombMat = {
      ball: keep(new THREE.MeshStandardMaterial({ color: 0x1c1d24, roughness: 0.35, metalness: 0.3 })),
      cap: keep(new THREE.MeshStandardMaterial({ color: 0xc9a14a, roughness: 0.3, metalness: 0.8 })),
      fuse: keep(new THREE.MeshStandardMaterial({ color: 0x6b5232, roughness: 0.9 })),
      spark: glow(0xffb347, 1),
    };

    // --- water balloon: a fat, shiny, half see-through blue balloon with a tied knot
    const knot = new THREE.ConeGeometry(0.13, 0.22, 8);
    knot.rotateX(Math.PI);
    knot.translate(0, -0.66, 0);
    this.balloonGeo = { body: keep(new THREE.SphereGeometry(0.62, 22, 16)), knot: keep(knot), core: keep(new THREE.SphereGeometry(0.42, 14, 10)) };
    this.balloonMat = {
      body: keep(new THREE.MeshStandardMaterial({ color: 0x3aa8ff, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.78, emissive: 0x0a3a7a, emissiveIntensity: 0.6 })),
      core: keep(new THREE.MeshBasicMaterial({ color: 0xbff0ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })),
      knot: keep(new THREE.MeshStandardMaterial({ color: 0x1f7fe0, roughness: 0.4 })),
      glow: glow(0x7fd8ff, 0.5),
    };
  }

  // ------------------------------------------------------------------ meshes
  _fcMesh() {
    const g = new THREE.Group(), G = this.fcGeo, M = this.fcMat;
    g.add(new THREE.Mesh(G.tube, M.tube));
    for (const z of [-0.26, 0.26]) { const b = new THREE.Mesh(G.band, M.band); b.position.z = z; g.add(b); }
    g.add(new THREE.Mesh(G.fuse, M.fuse));
    const s = new THREE.Sprite(M.spark);
    s.scale.setScalar(0.9);
    s.position.set(0, 0.1, -0.7);
    g.add(s);
    g.userData.spark = s;
    return g;
  }

  _twinsMesh() {
    const g = new THREE.Group(), spin = new THREE.Group();
    g.add(spin);
    for (const x of [-0.6, 0.6]) {
      const o = new THREE.Mesh(this.orbGeo, this.orbMat);
      o.position.x = x;
      const gl = new THREE.Sprite(this.orbGlow);
      gl.scale.setScalar(1.7);
      o.add(gl);
      spin.add(o);
    }
    const a = new THREE.Mesh(this.arcGeo, this.arcMat);
    a.scale.set(1.2, 1, 1);
    spin.add(a);
    g.userData.spin = spin;
    g.userData.arc = a;
    return g;
  }

  _boomMesh() {
    const g = new THREE.Group(), spin = new THREE.Group(), G = this.boomGeo, M = this.boomMat;
    g.add(spin);
    for (const a of [0.55, Math.PI - 0.55]) {
      const w = new THREE.Group();
      w.rotation.y = a;
      w.add(new THREE.Mesh(G.arm, M.arm), new THREE.Mesh(G.tip, M.tip));
      spin.add(w);
    }
    const gl = new THREE.Sprite(M.glow);
    gl.scale.setScalar(2.2);
    spin.add(gl);
    spin.position.y = 0.2;
    g.userData.spin = spin;
    return g;
  }

  _bombMesh() {
    const g = new THREE.Group(), G = this.bombGeo, M = this.bombMat;
    g.add(new THREE.Mesh(G.ball, M.ball));
    const cap = new THREE.Mesh(G.cap, M.cap);
    cap.position.y = 0.42;
    g.add(cap);
    const fuse = new THREE.Mesh(G.fuse, M.fuse);
    fuse.position.set(0.06, 0.6, 0);
    fuse.rotation.z = -0.4;
    g.add(fuse);
    const sp = new THREE.Sprite(M.spark);
    sp.scale.setScalar(0.8);
    sp.position.set(0.12, 0.76, 0);
    g.add(sp);
    // the light gets its own material: each bomb blinks to its own fuse
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    const led = new THREE.Mesh(G.led, ledMat);
    led.position.set(0, 0.14, 0.38);
    g.add(led);
    g.userData = { spark: sp, led: ledMat };
    return g;
  }

  _balloonMesh() {
    const g = new THREE.Group(), wob = new THREE.Group(), G = this.balloonGeo, M = this.balloonMat;
    g.add(wob);
    wob.add(new THREE.Mesh(G.body, M.body), new THREE.Mesh(G.core, M.core), new THREE.Mesh(G.knot, M.knot));
    const gl = new THREE.Sprite(M.glow);
    gl.scale.setScalar(2.2);
    wob.add(gl);
    g.userData.wob = wob;
    return g;
  }

  _meshFor(kind) {
    if (kind === SHOT.balloon) return this._balloonMesh();
    if (kind === SHOT.firecracker) return this._fcMesh();
    if (kind === SHOT.spintwins) return this._twinsMesh();
    if (kind === SHOT.boomerang) return this._boomMesh();
    return this._bombMesh();
  }

  _spawn(id, kind, x, y, z, ang, speed) {
    const mesh = this._meshFor(kind);
    const s = {
      id, kind, owner: null, target: null, mesh,
      pos: new THREE.Vector3(x, y, z), ang, speed,
      life: kind === SHOT.balloon ? T.balloon.air * 2.2 : kind === SHOT.firecracker ? T.firecracker.life : kind === SHOT.spintwins ? T.spintwins.life
        : kind === SHOT.boomerang ? T.boomerang.life : T.tickbomb.life,
      t: undefined, branch: undefined, age: 0, acc: 0, leg: 0, side: 1, level: 1, hits: null, vy: 0,
      net: null, nt: 0,
    };
    mesh.position.copy(s.pos);
    mesh.rotation.y = ang;
    this.race.root.add(mesh);
    this.shots.push(s);
    return s;
  }

  _kill(i) {
    const s = this.shots[i];
    this.race.root.remove(s.mesh);
    if (s.kind === SHOT.tickbomb && s.mesh.userData.led) s.mesh.userData.led.dispose();
    this.shots.splice(i, 1);
  }

  // ------------------------------------------------------------------ use
  use(st, id, level) {
    const race = this.race, car = st.car, h = car.heading;
    const fx_ = Math.sin(h), fz_ = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const p = car.pos, v = Math.max(0, car.speed || 0);
    const launch = (kind, ang, speed, side = 0, ahead = 1.9, up = 0.75) => {
      const s = this._spawn(++race._nextId, kind, p.x + Math.sin(ang) * ahead + rx * side, p.y + up, p.z + Math.cos(ang) * ahead + rz * side, ang, speed);
      s.owner = st;
      s.t = car.trackT;
      s.level = level;
      this._muzzle(s);
      return s;
    };
    switch (id) {
      case 'firecracker': {
        const F = T.firecracker, n = level >= 2 ? F.count2 : F.count, sp = Math.max(F.speed, v + 28);
        const t1 = race._targetAhead(st, 0.3);
        for (let k = 0; k < n; k++) {
          const off = k - (n - 1) / 2;
          const s = launch(SHOT.firecracker, h + off * F.fan, sp, off * 0.5);
          s.target = off === 0 ? t1 : null;
        }
        break;
      }
      case 'spintwins': {
        const S = T.spintwins;
        const s = launch(SHOT.spintwins, h, Math.max(S.speed, v + 24), 0, 2.2, 0.9);
        s.target = race._targetAhead(st, 0.35);
        break;
      }
      case 'boomerang': {
        const B = T.boomerang, sp = Math.max(B.speed, v + 22);
        const sides = level >= 2 ? [-1, 1] : [race.random() < 0.5 ? -1 : 1];
        for (const side of sides) {
          const s = launch(SHOT.boomerang, h + side * 0.12, sp, side * 0.6, 2.0, 0.9);
          s.side = side;
          s.hits = new Set();
          s.target = race._targetAhead(st, 0.12);
        }
        break;
      }
      case 'balloon': {
        // lobbed high over the cars in front, to land where the car ahead will be (or up the road)
        const B = T.balloon, len = race.track.length || 500;
        const tg = race._targetAhead(st, B.range / len);
        let lx, lz, ly;
        if (tg) {
          const tp = tg.car.pos, tv = tg.car.vel;
          lx = tp.x + tv.x * B.air; lz = tp.z + tv.z * B.air; ly = tp.y;
        } else {
          const sp = race.track.sample(((car.trackT || 0) + B.lob / len) % 1, undefined, car.branch);
          lx = sp && sp.pos ? sp.pos.x : p.x + fx_ * B.lob; lz = sp && sp.pos ? sp.pos.z : p.z + fz_ * B.lob; ly = sp && sp.pos ? sp.pos.y : p.y;
        }
        const ox = p.x + fx_ * 1.4, oz = p.z + fz_ * 1.4, oy = p.y + 1.4;
        const dist = Math.hypot(lx - ox, lz - oz);
        const s = launch(SHOT.balloon, Math.atan2(lx - ox, lz - oz), dist / B.air, 0, 1.4, 1.4);
        s.vy = (ly + 0.4 - oy + 0.5 * BALLOON_G * B.air * B.air) / B.air;
        s.target = tg;
        break;
      }
      case 'tickbomb': {
        const B = T.tickbomb;
        let tg = race._targetAhead(st, 0.4), back = false;
        if (!tg) { tg = this._nearestBehind(st); back = !!tg; }
        const a = back ? h + Math.PI : h;
        const s = launch(SHOT.tickbomb, a, Math.max(B.speed, back ? 50 : v + 30), 0, back ? 2.6 : 2.0, 1.0);
        s.target = tg;
        break;
      }
      default: return false;
    }
    return true;
  }

  _nearestBehind(st) {
    const S = this.race.states;
    let best = null, bd = 0.5;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || gone(o) || o.mirageTime > 0) continue;
      const d = this.race.gapBehind(st, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  /** the throw: a flash and a puff at the hand-off point */
  _muzzle(s) {
    const fx = this.race.fx, sm = this.race.smoke, p = s.pos;
    const col = s.kind === SHOT.spintwins || s.kind === SHOT.balloon ? [0.5, 0.85, 1] : s.kind === SHOT.boomerang ? [0.6, 1, 0.9] : [1, 0.8, 0.4];
    for (let k = 0; k < 10; k++) {
      fx.emit(p.x, p.y, p.z, Math.sin(s.ang) * 6 + (mr() - 0.5) * 5, 1 + mr() * 3, Math.cos(s.ang) * 6 + (mr() - 0.5) * 5,
        0.3, 0.5, 0.05, col[0], col[1], col[2], 1, 4, 1);
    }
    sm.emit(p.x, p.y, p.z, 0, 0.6, 0, 0.7, 0.6, 1.8, 0.85, 0.85, 0.85, 0.35, 0, 1);
  }

  // ------------------------------------------------------------------ update
  update(dt, time) {
    if (this.replica) this._replicaStep(dt, time);
    else this._step(dt, time);
    this._bombs(dt, time);
  }

  _step(dt, time) {
    const race = this.race, track = race.track, S = race.states;
    const len = track.length || 500;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], kind = s.kind;
      s.life -= dt;
      s.age += dt;
      if (kind === SHOT.balloon) { // a lob: over everything, bursts where it comes down
        s.pos.x += Math.sin(s.ang) * s.speed * dt;
        s.pos.z += Math.cos(s.ang) * s.speed * dt;
        s.pos.y += s.vy * dt;
        s.vy -= BALLOON_G * dt;
        const pb = track.project(s.pos, s.t);
        if (pb && fin(pb.t)) s.t = pb.t;
        const ground = pb && fin(pb.y) ? pb.y : -1e9;
        this._look(s, dt, time);
        if ((s.vy < 0 && s.pos.y <= ground + 0.45) || s.life <= 0) { this._splash(s); this._kill(i); }
        continue;
      }
      let pr = track.project(s.pos, s.t);
      if (pr && fin(pr.t)) { s.t = pr.t; s.branch = pr.branch; } else pr = null;

      // --- aim
      let ax = NaN, az = NaN, turn = kind === SHOT.firecracker ? T.firecracker.turn : kind === SHOT.spintwins ? T.spintwins.turn
        : kind === SHOT.tickbomb ? T.tickbomb.turn : T.boomerang.turn;
      if (kind === SHOT.boomerang && s.leg === 0 && s.age > T.boomerang.out) { s.leg = 1; s.hits.clear(); }
      if (kind === SHOT.boomerang && s.leg === 1) {
        if (!s.owner || gone(s.owner)) { this._fizzle(s); this._kill(i); continue; }
        ax = s.owner.car.pos.x; az = s.owner.car.pos.z;
        turn = T.boomerang.back;
      } else {
        if (s.target && (s.target.mirageTime > 0 || gone(s.target))) s.target = null;
        const tg = s.target;
        if (tg) {
          const tp = tg.car.pos, dx = tp.x - s.pos.x, dz = tp.z - s.pos.z;
          const range = kind === SHOT.tickbomb ? 60 : 34;
          if (race.battle || dx * dx + dz * dz < range * range) { ax = tp.x; az = tp.z; }
        }
        if (ax !== ax && kind !== SHOT.tickbomb && !race.battle) { // (an arena has no road to follow: straight on)
          let lt = (s.t + 16 / len) % 1;
          if (lt < 0) lt += 1;
          const sp = track.sample(lt, undefined, s.branch);
          if (sp && sp.pos) {
            ax = sp.pos.x; az = sp.pos.z;
            if (kind === SHOT.boomerang && sp.right) { // the outward swing
              const w = T.boomerang.swing * s.side * Math.sin(Math.min(1, s.age / T.boomerang.out) * Math.PI);
              ax += sp.right.x * w; az += sp.right.z * w;
            }
          }
        }
      }
      if (ax === ax) {
        const d = wrapAngle(Math.atan2(ax - s.pos.x, az - s.pos.z) - s.ang), mx = turn * dt;
        s.ang += d > mx ? mx : d < -mx ? -mx : d;
      }
      if (kind === SHOT.boomerang && s.leg === 1 && s.owner) {
        // the way back: a little faster than the thrower, so it always catches up
        const ov = Math.max(0, s.owner.car.speed || 0);
        if (s.speed < ov + 14) s.speed = ov + 14;
      }
      const dx = Math.sin(s.ang), dz = Math.cos(s.ang);
      s.pos.x += dx * s.speed * dt;
      s.pos.z += dz * s.speed * dt;
      const hover = kind === SHOT.tickbomb ? 1.0 + Math.max(0, Math.sin(Math.min(1, s.age / 0.7) * Math.PI)) * 1.4 : kind === SHOT.firecracker ? 0.75 : 0.95;
      if (pr && fin(pr.y)) s.pos.y += (pr.y + hover - s.pos.y) * Math.min(1, dt * 10);
      this._look(s, dt, time);

      // --- walls and obstacles (the boomerang flies over them)
      let dead = s.life <= 0;
      if (!dead && kind !== SHOT.boomerang) {
        if (pr && Math.abs(pr.lateral) > pr.halfWidth + 0.4) dead = true;
        const obs = track.obstacles;
        if (obs && !dead) {
          for (let k = 0; k < obs.length; k++) {
            const o = obs[k], ox = o.x - s.pos.x, oz = o.z - s.pos.z, rr = o.radius + 0.3;
            if (ox * ox + oz * oz < rr * rr) { dead = true; break; }
          }
        }
      }
      // --- cars
      if (!dead) {
        for (let k = 0; k < S.length; k++) {
          const st = S[k];
          if (gone(st)) continue;
          const cp = st.car.pos, cx = cp.x - s.pos.x, cz = cp.z - s.pos.z, dy = Math.abs(cp.y + 0.5 - s.pos.y);
          const d2 = cx * cx + cz * cz;
          if (st === s.owner) {
            if (kind === SHOT.boomerang && s.leg === 1 && d2 < T.boomerang.catch * T.boomerang.catch) { this._caught(s); this._kill(i); s.dead = true; break; }
            continue;
          }
          const rr = (st.car.radius || 1) + (kind === SHOT.spintwins ? T.spintwins.trigger - 1 : 0.8);
          if (d2 > rr * rr || dy > 3) continue;
          if (kind === SHOT.firecracker) {
            race._hit(st, 'firecracker', T.firecracker.spin, T.firecracker.launch, dx * T.firecracker.impulse, dz * T.firecracker.impulse, 0, s.owner);
            dead = true;
            break;
          }
          if (kind === SHOT.spintwins) { dead = true; break; }
          if (kind === SHOT.boomerang) {
            if (s.hits.has(st)) continue;
            s.hits.add(st);
            const B = T.boomerang;
            race._hit(st, 'boomerang', B.spin, B.launch, dx * B.impulse, dz * B.impulse, 0, s.owner);
            continue;
          }
          // tick bomb: stuck on (a shield pops instead, and takes the bomb with it)
          if (st.shieldTime > 0) {
            st.shieldTime = 0;
            st.hitImmune = 0.6;
            race._blockFx(st);
            race._emit('block', st.car, 'tickbomb');
          } else if (st.bombTime > 0) {
            st.bombTime = Math.max(st.bombTime, T.tickbomb.minLeft); // already carrying one: no second bomb
          } else this.bombOn(st, s.level >= 2 ? T.tickbomb.fuse2 : T.tickbomb.fuse, null, s.owner, s.level);
          s.stuck = true;
          dead = true;
          break;
        }
      }
      if (s.dead) continue;
      if (dead) {
        if (kind === SHOT.spintwins) this._burst(s);
        else if (kind === SHOT.boomerang) this._fizzle(s);
        else if (kind === SHOT.tickbomb && !s.stuck) this._bombBlast(s.pos.x, s.pos.y, s.pos.z, null, s.owner, 1, true);
        else if (kind === SHOT.firecracker) this._pop(s.pos.x, s.pos.y, s.pos.z);
        this._kill(i);
      }
    }
  }

  /** spin twins: everything near spins round and slows down */
  _burst(s) {
    const race = this.race, S = race.states, P = T.spintwins;
    const R = s.level >= 2 ? P.radius2 : P.radius;
    for (let k = 0; k < S.length; k++) {
      const st = S[k];
      if (st === s.owner || gone(st)) continue;
      const cp = st.car.pos, cx = cp.x - s.pos.x, cz = cp.z - s.pos.z, d = Math.hypot(cx, cz);
      if (d > R + (st.car.radius || 1) || Math.abs(cp.y - s.pos.y) > 4) continue;
      const inv = d > 1e-3 ? 1 / d : 0, v = st.car.vel;
      race._hit(st, 'spintwins', P.spin, P.hop, -v.x * P.slow + cx * inv * P.push, -v.z * P.slow + cz * inv * P.push, P.slow, s.owner);
    }
    this._burstFx(s.pos.x, s.pos.y, s.pos.z, R);
    race._emit('explode', s.pos.clone(), 'spintwins');
  }

  /** water balloon: a splash that spins out everyone it soaks */
  _splash(s) {
    const race = this.race, S = race.states, B = T.balloon;
    const R = s.level >= 2 ? B.splash2 : B.splash;
    for (let k = 0; k < S.length; k++) {
      const st = S[k];
      if (st === s.owner || gone(st)) continue;
      const cp = st.car.pos, cx = cp.x - s.pos.x, cz = cp.z - s.pos.z, d = Math.hypot(cx, cz);
      if (d > R + (st.car.radius || 1) || Math.abs(cp.y - s.pos.y) > 4) continue;
      const inv = d > 1e-3 ? 1 / d : 0, v = st.car.vel;
      race._hit(st, 'balloon', B.spin, B.hop, -v.x * B.slow + cx * inv * B.push, -v.z * B.slow + cz * inv * B.push, B.slow, s.owner);
    }
    this._splashFx(s.pos.x, s.pos.y, s.pos.z, R);
    race._emit('explode', s.pos.clone(), 'balloon');
  }

  _splashFx(x, y, z, R) {
    const W = this.W, fx = this.race.fx, sm = this.race.smoke;
    W.shockRing(x, y + 0.05, z, R, 0x48b8ff, 0.5);
    W.shockRing(x, y + 0.1, z, R * 0.6, 0xdff6ff, 0.35);
    for (let k = 0; k < 90; k++) { // a crown of water flung up and out, falling back
      const a = mr() * TAU, sp = 4 + mr() * (R * 1.3), up = 5 + mr() * 9, w = mr();
      fx.emit(x, y + 0.3, z, Math.cos(a) * sp, up, Math.sin(a) * sp, 0.7 + mr() * 0.4, 0.45 + mr() * 0.35, 0.1,
        0.55 + w * 0.45, 0.85 + w * 0.15, 1, 1, 22, 0.4);
    }
    fx.burst(x, y + 0.4, z, 14, 3, 0.35, 2.6, 0.5, 0.85, 0.97, 1, 0.9, 0, 3, 0.5, mr);
    sm.burst(x, y + 0.5, z, 10, 4, 0.9, 1.4, 3.4, 0.85, 0.93, 1, 0.45, -0.5, 1.5, 0.5, mr); // spray mist
  }

  _burstFx(x, y, z, R) {
    const W = this.W, fx = this.race.fx;
    W.shockRing(x, y - 0.6, z, R, 0x48c8ff, 0.5);
    W.shockRing(x, y - 0.5, z, R * 0.65, 0xbff4ff, 0.35);
    for (let k = 0; k < 70; k++) {
      const a = mr() * TAU, sp = 6 + mr() * 14, ca = Math.cos(a), sa = Math.sin(a);
      // a swirl: out and round
      fx.emit(x, y + mr() * 0.8, z, ca * sp - sa * sp * 0.6, 1 + mr() * 4, sa * sp + ca * sp * 0.6, 0.55, 0.6, 0.05, 0.45 + mr() * 0.3, 0.85, 1, 1, 6, 1.2);
    }
    fx.burst(x, y, z, 20, 4, 0.4, 2.2, 0.4, 0.75, 0.95, 1, 0.9, 0, 3, 0.5, mr);
  }

  _pop(x, y, z) {
    const fx = this.race.fx, sm = this.race.smoke;
    const cols = [[1, 0.25, 0.2], [1, 0.85, 0.2], [0.3, 1, 0.5], [1, 1, 1]];
    for (let k = 0; k < 40; k++) {
      const c = cols[k & 3], a = mr() * TAU, e = (mr() - 0.3) * 1.8, sp = 5 + mr() * 9;
      fx.emit(x, y, z, Math.cos(a) * sp, e * sp * 0.6 + 2, Math.sin(a) * sp, 0.45, 0.35, 0.05, c[0], c[1], c[2], 1, 10, 0.8);
    }
    fx.burst(x, y, z, 6, 3, 0.25, 1.8, 0.3, 1, 0.9, 0.7, 0.9, 0, 3, 0.5, mr);
    sm.burst(x, y + 0.2, z, 5, 3, 0.8, 0.8, 2.2, 0.6, 0.6, 0.6, 0.45, -1, 1.5, 0.6, mr);
    this.race._emit('explode', new THREE.Vector3(x, y, z), 'firecracker');
  }

  _fizzle(s) {
    this.race.fx.burst(s.pos.x, s.pos.y, s.pos.z, 12, 4, 0.35, 0.5, 0.05, 0.5, 1, 0.9, 1, 2, 1, 0.5, mr);
  }

  _caught(s) {
    const p = s.pos;
    this.race.fx.burst(p.x, p.y, p.z, 14, 5, 0.3, 0.45, 0.05, 0.5, 1, 0.9, 1, 0, 2, 0.5, mr);
    this.race._emit('caught', s.owner && s.owner.car);
  }

  /** per-frame look: spin, flicker, trails */
  _look(s, dt, time) {
    const m = s.mesh, fx = this.race.fx, sm = this.race.smoke, kind = s.kind;
    m.position.copy(s.pos);
    m.rotation.y = s.ang;
    const dx = Math.sin(s.ang), dz = Math.cos(s.ang);
    s.acc += dt * 60;
    if (s.acc > 6) s.acc = 6;
    if (kind === SHOT.firecracker) {
      m.rotation.z += dt * 14;
      m.userData.spark.scale.setScalar(0.6 + mr() * 0.6);
      while (s.acc >= 1) {
        s.acc -= 1;
        fx.emit(s.pos.x - dx * 0.75, s.pos.y + 0.05, s.pos.z - dz * 0.75, -dx * 4 + (mr() - 0.5) * 4, (mr() - 0.2) * 3, -dz * 4 + (mr() - 0.5) * 4,
          0.3, 0.22, 0.03, 1, 0.75 + mr() * 0.25, 0.3, 1, 8, 0);
        if (mr() < 0.3) sm.emit(s.pos.x - dx, s.pos.y, s.pos.z - dz, 0, 0.6, 0, 0.5, 0.3, 1, 0.75, 0.75, 0.75, 0.25, 0, 1);
      }
    } else if (kind === SHOT.spintwins) {
      const u = m.userData;
      u.spin.rotation.y += dt * 13;
      u.spin.position.y = Math.sin(time * 9) * 0.12;
      this.arcMat.opacity = 0.5 + mr() * 0.5;
      u.arc.scale.set(1.2, 0.6 + mr() * 1.2, 0.6 + mr() * 1.2);
      while (s.acc >= 1) {
        s.acc -= 1;
        const a = u.spin.rotation.y + s.ang, ox = Math.cos(a) * 0.6, oz = -Math.sin(a) * 0.6;
        for (const sg of [-1, 1]) {
          fx.emit(s.pos.x + ox * sg, s.pos.y + u.spin.position.y, s.pos.z + oz * sg, (mr() - 0.5) * 2, (mr() - 0.5) * 2, (mr() - 0.5) * 2,
            0.35, 0.4, 0.05, 0.4, 0.8, 1, 0.9, 0, 0);
        }
      }
    } else if (kind === SHOT.balloon) {
      const w = m.userData.wob, q = Math.sin(s.age * 17) * 0.09;
      w.scale.set(1 + q, 1.12 - q, 1 + q);           // sloshing
      w.rotation.x += dt * 5;
      while (s.acc >= 2) {
        s.acc -= 2;
        fx.emit(s.pos.x, s.pos.y - 0.3, s.pos.z, (mr() - 0.5) * 1.5, -1 - mr(), (mr() - 0.5) * 1.5, 0.45, 0.22, 0.06, 0.6, 0.9, 1, 0.9, 14, 0);
      }
    } else if (kind === SHOT.boomerang) {
      m.userData.spin.rotation.y += dt * 20;
      while (s.acc >= 2) {
        s.acc -= 2;
        fx.emit(s.pos.x, s.pos.y + 0.2, s.pos.z, 0, 0.3, 0, 0.25, 0.6, 0.1, 0.6, 1, 0.92, 0.7, 0, 0);
      }
    } else {
      m.rotation.x += dt * 8;
      m.userData.spark.scale.setScalar(0.5 + mr() * 0.6);
      m.userData.led.color.setHex(Math.sin(time * 18) > 0 ? 0xff2a2a : 0x330808);
      while (s.acc >= 2) {
        s.acc -= 2;
        sm.emit(s.pos.x, s.pos.y + 0.6, s.pos.z, 0, 0.5, 0, 0.5, 0.25, 0.8, 0.5, 0.5, 0.5, 0.3, 0, 1);
      }
    }
  }

  // ------------------------------------------------------------------ tick bomb on a car
  /** a bomb sticks on `st` with `time` s left (`from` = the car that passed it on, if any) */
  bombOn(st, time, from, by, level = 1) {
    if (!(time > 0) || !st) return;
    st.bombTime = time;
    st.bombPass = T.tickbomb.pass;
    if (by !== undefined) st.bombBy = by;
    st.bombLevel = level;
    st.bombTick = 0;
    st.bombFrom = from || null;
    if (from && from !== st) this.bombOff(from, false);
    if (!st.bombMesh) {
      st.bombMesh = this._bombMesh();
      st.bombMesh.scale.setScalar(1.3);
      this.race.root.add(st.bombMesh);
    }
    const p = st.car.pos;
    this.race.fx.burst(p.x, p.y + 1.4, p.z, 14, 5, 0.35, 0.5, 0.05, 1, 0.6, 0.2, 1, 6, 1, 0.6, mr);
    this.race._emit('bomb', st.car, time, from ? from.car : null);
  }

  bombOff(st, blast) {
    if (!st) return;
    const had = st.bombTime > 0 || st.bombMesh;
    st.bombTime = 0;
    if (st.bombMesh) {
      this.race.root.remove(st.bombMesh);
      st.bombMesh.userData.led.dispose();
      st.bombMesh = null;
    }
    if (blast && had) {
      const p = st.car.pos;
      this._bombFx(p.x, p.y + 0.8, p.z, st.bombLevel >= 2 ? T.tickbomb.splash2 : T.tickbomb.splash);
    }
  }

  _bombs(dt, time) {
    const race = this.race, S = race.states, B = T.tickbomb;
    for (let j = 0; j < S.length; j++) {
      const st = S[j], has = st.bombTime > 0;
      if (!has && !st.bombMesh) continue;
      if (!has && !this.replica) { this.bombOff(st, false); continue; }
      st.bombTime -= dt;
      // client: the host's blast arrives as a hit; a bomb left over long after its fuse ran out goes quietly
      if (this.replica && st.bombTime < -1.5) { this.bombOff(st, false); continue; }
      const car = st.car, m = st.bombMesh;
      if (m) m.visible = st.bombTime > 0;
      if (m && st.bombTime > 0) {
        const k = car.mesh ? car.mesh.scale.y : 1;
        m.position.set(car.pos.x, car.pos.y + 1.55 * k + Math.abs(Math.sin(time * 7)) * 0.12, car.pos.z);
        m.rotation.y += dt * 2;
        const rate = st.bombTime < 1 ? 26 : st.bombTime < 2 ? 14 : 8;
        m.userData.led.color.setHex(Math.sin(time * rate) > 0 ? 0xff2a2a : 0x330808);
        m.userData.spark.scale.setScalar(0.5 + mr() * 0.6);
        const swell = st.bombTime < 0.6 ? 1.3 + (0.6 - st.bombTime) * 0.8 : 1.3;
        m.scale.setScalar(swell);
      }
      // the tick, faster near the end (the race event drives the sound and the warning on screen)
      st.bombTick -= dt;
      if (st.bombTick <= 0 && st.bombTime > 0) {
        st.bombTick = st.bombTime < 1 ? 0.18 : st.bombTime < 2 ? 0.35 : 0.6;
        race._emit('bombTick', car, Math.max(0, st.bombTime));
      }
      if (this.replica) continue;
      if (st.bombTime <= 0) {
        this._bombBlast(car.pos.x, car.pos.y, car.pos.z, st, st.bombBy, st.bombLevel, false);
        continue;
      }
      // bump to pass it on
      st.bombPass -= dt;
      if (st.bombPass > 0 || gone(st)) continue;
      for (let k = 0; k < S.length; k++) {
        const o = S[k];
        if (o === st || o === st.bombFrom || gone(o) || o.bombTime > 0 || o.shieldTime > 0) continue;
        const dx = o.car.pos.x - car.pos.x, dz = o.car.pos.z - car.pos.z, rr = (o.car.radius || 1) + (car.radius || 1) + 0.5;
        if (dx * dx + dz * dz < rr * rr && Math.abs(o.car.pos.y - car.pos.y) < 2) {
          this.bombOn(o, Math.max(B.minLeft, st.bombTime), st, st.bombBy, st.bombLevel);
          break;
        }
      }
    }
  }

  /** a bomb goes off: on `carrier` (stuck on a car) or loose on the road */
  _bombBlast(x, y, z, carrier, by, level, loose) {
    const race = this.race, S = race.states, B = T.tickbomb;
    const R = loose ? B.splash * 0.7 : level >= 2 ? B.splash2 : B.splash;
    if (carrier) {
      carrier.hitImmune = 0; // the bomb is the whole point: a hit a moment ago does not save you
      race._hit(carrier, 'tickbomb', B.spin, B.launch, 0, 0, 0, by);
      this.bombOff(carrier, false);
    }
    for (let k = 0; k < S.length; k++) {
      const o = S[k];
      if (o === carrier || gone(o) || (loose && o === by)) continue;
      const cp = o.car.pos, cx = cp.x - x, cz = cp.z - z, d = Math.hypot(cx, cz);
      if (d > R + (o.car.radius || 1) * 0.5 || Math.abs(cp.y - y) > 3) continue;
      const inv = d > 1e-3 ? 1 / d : 0;
      race._hit(o, 'tickbomb', B.splashSpin, 3, cx * inv * B.splashPush, cz * inv * B.splashPush, 0, by);
    }
    this._bombFx(x, y + 0.8, z, R);
    race._emit('explode', new THREE.Vector3(x, y, z), 'tickbomb');
  }

  _bombFx(x, y, z, R) {
    const fx = this.race.fx;
    this.W._explode(x, y, z, true);
    this.W.shockRing(x, y - 0.7, z, R * 1.4, 0xff8a2a, 0.45);
    for (let k = 0; k < 30; k++) {
      const a = mr() * TAU, sp = 8 + mr() * 10;
      fx.emit(x, y, z, Math.cos(a) * sp, 3 + mr() * 6, Math.sin(a) * sp, 0.7, 0.3, 0.05, 0.25, 0.22, 0.25, 1, 14, 0.5); // dark shrapnel
    }
  }

  // ------------------------------------------------------------------ network
  snapshot() {
    if (!this.shots.length) return null;
    const r2 = (x) => Math.round(x * 100) / 100, r3 = (x) => Math.round(x * 1000) / 1000;
    return this.shots.map((s) => [s.id, r2(s.pos.x), r2(s.pos.y), r2(s.pos.z), r3(s.ang), Math.round(s.speed * 10) / 10, s.kind]);
  }

  sync(data, stamp) {
    if (!this.replica) return;
    if (!Array.isArray(data)) data = [];
    const list = this.shots;
    for (let i = 0; i < list.length; i++) list[i]._seen = false;
    for (let k = 0; k < data.length && k < 64; k++) {
      const a = data[k];
      if (!Array.isArray(a) || a.length < 7) continue;
      let good = true;
      for (let j = 0; j < 7; j++) if (!fin(a[j])) { good = false; break; }
      if (!good || !KIND_ID[a[6] | 0]) continue;
      let s = null;
      for (let i = 0; i < list.length; i++) if (list[i].id === a[0]) { s = list[i]; break; }
      if (!s) { s = this._spawn(a[0], a[6] | 0, a[1], a[2], a[3], a[4], a[5]); this._muzzle(s); }
      s._seen = true;
      s.net = a;
      s.nt = stamp;
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (s._seen) continue;
      // gone on the host: the matching end here (the host's hits arrive as their own events)
      if (s.kind === SHOT.spintwins) this._burstFx(s.pos.x, s.pos.y, s.pos.z, T.spintwins.radius);
      else if (s.kind === SHOT.balloon) this._splashFx(s.pos.x, s.pos.y, s.pos.z, T.balloon.splash);
      else if (s.kind === SHOT.firecracker) this._pop(s.pos.x, s.pos.y, s.pos.z);
      else this._fizzle(s);
      this._kill(i);
    }
  }

  _replicaStep(dt, time) {
    const now = this.race._net ? this.race._net.wallNow : 0;
    const k = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i], n = s.net;
      s.age += dt;
      if (n) {
        let e = now - s.nt;
        e = e < 0 ? 0 : e > 0.5 ? 0.5 : e;
        s.ang += wrapAngle(n[4] - s.ang) * k;
        s.speed = n[5];
        s.pos.x += Math.sin(s.ang) * s.speed * dt;
        s.pos.z += Math.cos(s.ang) * s.speed * dt;
        s.pos.x += (n[1] + Math.sin(n[4]) * n[5] * e - s.pos.x) * k;
        s.pos.z += (n[3] + Math.cos(n[4]) * n[5] * e - s.pos.z) * k;
        s.pos.y += (n[2] - s.pos.y) * k;
      }
      this._look(s, dt, time);
    }
  }

  // ------------------------------------------------------------------ AI
  aiWants(st, id, opt) {
    const due = !!(opt && opt.due), wants = !!(opt && opt.wants), race = this.race, held = st.itemHeld || 0;
    const len = race.track.length || 500;
    switch (id) {
      case 'firecracker': return (!!race._targetAhead(st, 60 / len) && (due || wants)) || held > 9;
      case 'spintwins': return (!!race._targetAhead(st, 55 / len) && (due || wants)) || held > 10;
      case 'boomerang': return (!!race._targetAhead(st, 35 / len) && (due || wants)) || held > 10;
      case 'tickbomb': return ((!!race._targetAhead(st, 45 / len) || st.position <= 1) && (due || wants)) || held > 10;
      case 'balloon': return (!!race._targetAhead(st, T.balloon.range / len) && (due || wants)) || held > 9;
      default: return due;
    }
  }

  // ------------------------------------------------------------------ warm-up / cleanup
  warm(g) {
    const add = (o) => { o.frustumCulled = false; g.add(o); o.traverse((c) => { c.frustumCulled = false; }); };
    add(this._fcMesh());
    add(this._twinsMesh());
    add(this._boomMesh());
    add(this._bombMesh());
    add(this._balloonMesh());
  }

  dispose() {
    for (let i = this.shots.length - 1; i >= 0; i--) this._kill(i);
    for (const st of this.race.states) this.bombOff(st, false);
  }
}
