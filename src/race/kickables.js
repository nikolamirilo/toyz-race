// Kickable props: the light things standing on the road (balls, oranges, snowballs, cones, presents, toy blocks,
// shells, the wet floor sign). The track builds each one as its own small group (track.kickables, see
// KICK_KINDS in src/tracks/builder.js); this knocks them about. A car that runs into one punts it away: it
// flies up, bounces off the road and the barriers, rolls or tumbles, ricochets off the other props and comes
// to rest. After lying still for a while away from home (or when it gets lost) it pops back to its spot.
//
// Cosmetic physics: every machine simulates its own copy (multiplayer included), and the car that hits a
// prop only feels a light thump (CAR_SHARE of the real recoil), so copies drifting apart changes nothing.
import * as THREE from 'three';

const G = 28;              // a touch floatier than the cars (30)
const CAR_TOP = 0.95;      // height of a car body above its ground point, for the vertical overlap test
const CAR_SHARE = 0.3;     // share of the physical recoil the car actually gets
const CAR_RESTITUTION = 0.55;
const WALL_RESTITUTION = 0.55;
const POP_MIN = 2.5, POP_GAIN = 0.3, POP_MAX = 15;   // upward kick: POP_MIN + POP_GAIN x impact speed
const REST_TIME = 3.5;     // a displaced prop lying still this long goes home
const MAX_AWAY = 16;       // ...and after this long whatever it is doing
const SHRINK_TIME = 0.25, GROW_TIME = 0.4;

const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qUp = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _rc = {};
const _pr = {};
const _sp = { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3(), halfWidth: 0 };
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
    for (const it of this.items) { it.phase = 0; this._home(it); }
  }

  update(dt, cars) {
    if (!this.items.length || !(dt > 0)) return;
    this.time += dt;
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.phase) this._animatePhase(it, dt);
      if (it.phase !== 1) for (let c = 0; c < cars.length; c++) this._hitCar(it, cars[c]);
    }
    for (let i = 0; i < items.length; i++) if (items[i].awake) this._step(items[i], dt);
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
    const mp = k.mass, mc = (car.def && car.def.mass) || 1;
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
      const dv = ((j / mc) * CAR_SHARE);
      cv.x -= nx * dv; cv.z -= nz * dv;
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

    const pr = track.project(p, Number.isFinite(it.t) ? it.t : undefined, _pr);
    if (!pr || !Number.isFinite(pr.y)) { this._home(it); return; }
    it.t = pr.t;
    let ground = pr.y;

    // barriers: bounce back into the road
    const lim = Math.max(0.3, pr.halfWidth - k.radius * 0.9);
    if (pr.lateral > lim || pr.lateral < -lim) {
      const side = pr.lateral > 0 ? 1 : -1;
      const sp = track.sample(pr.t, _sp);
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
