// The bot driver of a Battery battle. A race bot follows the centre line of the road; an arena has none, so this
// one picks a goal (a loose battery, an item crate, a rival to chase, or somewhere to roam) and steers at it, round
// the island and the cover in the way. Same interface as the race driver (src/cars/ai.js): it writes car.controls.
import * as THREE from 'three';
import { BATTLE } from './battle.js';

const _v = new THREE.Vector3();
const _pr = {};
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class BattleDriver {
  /** @param {any} car  @param {{ skill?: number, race: any }} opts */
  constructor(car, opts) {
    this.car = car;
    this.race = opts.race;
    this.skill = Math.min(1, Math.max(0.05, opts.skill ?? 0.6));
    this.wantsToFire = false;
    this.wantsSpecial = false;
    this.playerProgressDelta = 0; // (the race driver's rubber band: unused here, kept so the race can write it)
    this._think = 0;
    this._gx = car.pos.x; this._gz = car.pos.z;   // where it is going
    this._kind = 'roam';
    this._prey = null;
    this._roamT = Math.random();
    this._stuck = 0;
    this._back = 0;
    this._backSteer = 1;
    this._side = Math.random() < 0.5 ? -1 : 1;
  }

  /** can a car drive from (x0, z0) straight to (x1, z1) without leaving the floor? */
  _clear(track, x0, z0, x1, z1) {
    for (let k = 1; k <= 4; k++) {
      const u = k / 5;
      const pr = track.project(_v.set(x0 + (x1 - x0) * u, 0, z0 + (z1 - z0) * u), undefined, _pr);
      if (pr && Math.abs(pr.lateral) > pr.halfWidth - 2.2) return false;
    }
    return true;
  }

  _pick(track) {
    const race = this.race, car = this.car, st = race._byCar.get(car), p = car.pos;
    if (!st) return;
    let best = Infinity, gx = NaN, gz = NaN, kind = 'roam', prey = null;
    const take = (x, z, cost, k, o) => { if (cost < best) { best = cost; gx = x; gz = z; kind = k; prey = o || null; } };
    const B = race.battle;
    // a battery on the floor is worth a detour, more so the fewer this car has left
    if (B && st.batteries < BATTLE.max) {
      for (const b of B.loose) {
        if (b.from === st && b.age < BATTLE.ownDelay - 0.6) continue;
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < 60) take(b.x, b.z, d * (st.batteries <= 1 ? 0.35 : 0.6), 'battery');
      }
    }
    // empty-handed: the nearest crate
    if (!st.item && race.pickups) {
      for (const s of race.pickups.spots) {
        if (s.off || s.timer > 0 || s.air) continue;
        take(s.x, s.z, Math.hypot(s.x - p.x, s.z - p.z) + 6, 'crate');
      }
    }
    // armed (or nothing else to do): go after a rival
    const S = race.states;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o.eliminated || o.mirageTime > 0) continue;
      const d = Math.hypot(o.car.pos.x - p.x, o.car.pos.z - p.z);
      // (the cars with the most batteries are worth the most: the leaders get chased, nobody is ganged up on)
      const cost = d + (st.item ? 0 : 55) + (BATTLE.max - o.batteries) * 7 + (o.hitImmune > 0.5 ? 40 : 0);
      take(o.car.pos.x, o.car.pos.z, cost, 'hunt', o);
    }
    if (gx !== gx) { // nobody about: roam round the floor
      this._roamT = (this._roamT + 0.11) % 1;
      const s = track.sample(this._roamT);
      gx = s.pos.x + s.right.x * this._side * s.halfWidth * 0.3;
      gz = s.pos.z + s.right.z * this._side * s.halfWidth * 0.3;
    }
    this._kind = kind;
    this._prey = prey;
    // the island (or a corner of the wall) in the way: go round the floor instead, the short way
    if (!this._clear(track, p.x, p.z, gx, gz)) {
      const here = track.project(p, undefined, _pr), t0 = here ? here.t : 0, lat0 = here ? here.lateral : 0, hw = here ? here.halfWidth : 10;
      const there = track.project(_v.set(gx, 0, gz), undefined, _pr);
      let d = (there ? there.t : t0) - t0;
      if (d > 0.5) d -= 1; else if (d < -0.5) d += 1;
      const step = Math.max(0.04, Math.min(0.09, 18 / (track.length || 200))) * (d < 0 ? -1 : 1);
      const s = track.sample((((t0 + step) % 1) + 1) % 1);
      // keep to the lane it is in, pulled a little toward the middle of the floor
      const lat = Math.max(-hw * 0.6, Math.min(hw * 0.6, lat0 * 0.7));
      gx = s.pos.x + s.right.x * lat;
      gz = s.pos.z + s.right.z * lat;
    }
    this._gx = gx; this._gz = gz;
  }

  update(dt, track) {
    const car = this.car, c = car.controls, race = this.race, p = car.pos;
    const st = race._byCar.get(car);
    this._think -= dt;
    if (this._think <= 0) {
      this._think = 0.22 + (1 - this.skill) * 0.3 + Math.random() * 0.08;
      this._pick(track);
    } else if (this._prey && !this._prey.eliminated && this._kind === 'hunt') {
      // follow the rival between thoughts (when the way is the straight one)
      const q = this._prey.car.pos, lead = Math.min(0.5, Math.hypot(q.x - p.x, q.z - p.z) / 60);
      const lx = q.x + (this._prey.car.vel ? this._prey.car.vel.x : 0) * lead, lz = q.z + (this._prey.car.vel ? this._prey.car.vel.z : 0) * lead;
      if (Math.hypot(this._gx - q.x, this._gz - q.z) < 14) { this._gx = lx; this._gz = lz; }
    }

    const speed = Math.abs(car.speed || 0);
    let want = Math.atan2(this._gx - p.x, this._gz - p.z);
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);

    // keep off the walls: look ahead, and when that spot is near an edge, lean back toward the floor
    const look = 5 + speed * 0.32;
    const pr = track.project(_v.set(p.x + fx * look, 0, p.z + fz * look), undefined, _pr);
    let edge = 0;
    if (pr && Number.isFinite(pr.lateral)) {
      const room = pr.halfWidth - Math.abs(pr.lateral);
      if (room < 5) {
        edge = Math.min(1, (5 - room) / 5);
        const sg = pr.lateral > 0 ? -1 : 1; // toward the middle of the floor
        const ix = pr.rx * sg, iz = pr.rz * sg;
        const gxn = Math.sin(want), gzn = Math.cos(want);
        want = Math.atan2(gxn * (1 - edge) + ix * edge * 1.4, gzn * (1 - edge) + iz * edge * 1.4);
      }
    }
    // and round the cover standing on the floor
    const obs = track.obstacles;
    if (obs) {
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        if (o.kick) continue; // light props just get knocked about
        const dx = o.x - p.x, dz = o.z - p.z;
        const along = dx * fx + dz * fz;
        if (along < 0 || along > look + o.radius + 2) continue;
        const side = dx * fz - dz * fx, gap = o.radius + 1.7;
        if (side > -gap && side < gap) { want += (side > 0 ? -1 : 1) * 0.9 * (1 - along / (look + o.radius + 2)); break; }
      }
    }

    let err = wrap(want - car.heading);
    // stuck against something: back out, turning the other way
    if (race.state === 'racing' && !car.frozen) {
      if (this._back > 0) {
        this._back -= dt;
        c.throttle = -1;
        c.steer = this._backSteer;
        c.handbrake = false;
        return;
      }
      if (speed < 2.5 && !(car.spinTime > 0)) this._stuck += dt; else this._stuck = Math.max(0, this._stuck - dt * 2);
      if (this._stuck > 1.1) {
        this._stuck = 0;
        this._back = 0.75 + Math.random() * 0.3;
        this._backSteer = err > 0 ? -1 : 1;
        this._think = 0;
        return;
      }
    }

    c.steer = Math.max(-1, Math.min(1, err * 2.2));
    const sharp = Math.abs(err);
    c.handbrake = sharp > 1.25 && speed > 15;
    c.throttle = sharp > 1.9 ? 0.45 : sharp > 1.0 || edge > 0.6 ? 0.7 : 1;
    // lined up on a rival with an item in hand: use it (the race decides if the moment is right)
    if (st && st.item && this._prey && this._kind === 'hunt' && sharp < 0.35 - (1 - this.skill) * 0.15) this.wantsToFire = true;
    if (st && st.meterReady && this._kind === 'hunt' && sharp < 0.5) this.wantsSpecial = true;
  }
}
