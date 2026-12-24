import * as THREE from 'three';

// Three chase distances. 'far' is the original default view.
export const CAMERA_VIEWS = ['close', 'medium', 'far'];
const MODES = [
  { id: 'close', name: 'Close', dist: 3.0, height: 1.3, look: 3.2, lookY: 0.65, stiff: 7.0, fovAdd: 0 },
  { id: 'medium', name: 'Medium', dist: 4.7, height: 2.0, look: 3.1, lookY: 0.8, stiff: 6.2, fovAdd: 0 },
  { id: 'far', name: 'Far', dist: 6.2, height: 2.7, look: 3.0, lookY: 0.9, stiff: 5.5, fovAdd: 0 },
];

const TAU = Math.PI * 2;

function wrap(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

function angleLerp(a, b, k) {
  return a + wrap(b - a) * k;
}

/** frame-rate independent smoothing factor for a rate k (1/s) */
const ease = (k, dt) => 1 - Math.exp(-k * dt);

/** critically damped-ish spring: state {x, v} pulled to 0 */
function spring(s, stiffness, damping, dt) {
  // semi-implicit Euler in small steps so a long frame cannot blow it up
  let left = dt;
  while (left > 0) {
    const h = left > 1 / 120 ? 1 / 120 : left;
    s.v += (-stiffness * s.x - damping * s.v) * h;
    s.x += s.v * h;
    left -= h;
  }
}

export class GameCamera {
  constructor(camera) {
    this.camera = camera;
    this.mode = 2;
    this.yaw = 0;
    this.shake = 0;          // "trauma" 0..1, the offset goes with its square
    this.shakeEnabled = true;
    this.motion = true;      // look-ahead / roll / air cam (off = the plain chase camera)
    this.baseFov = 62;
    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._lookSm = new THREE.Vector3();
    this._sm = new THREE.Vector3();       // smoothed chase position (the view offsets are added on top)
    this._init = false;
    this._orbit = 0;
    this._t = 0;             // camera clock for the shake noise
    this._air = 0;           // 0..1 smoothed "in the air"
    this._boost = 0;         // 0..1 smoothed "boosting"
    this._drift = 0;         // 0..1 smoothed "sliding"
    this._roll = 0;
    this._lead = 0;          // smoothed corner look-ahead (rad)
    this._y = 0;             // smoothed height the camera rides at
    this._size = 1;          // smoothed size of the car (Jumbo Juice)
    this._dip = { x: 0, v: 0 };     // landing dip (units, + = down)
    this._kickX = { x: 0, v: 0 };   // directional impact offset (world x)
    this._kickZ = { x: 0, v: 0 };
    this._fovKick = { x: 0, v: 0 };
    this._sample = { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3(), halfWidth: 0 };
    this._proj = {};
  }

  get modeName() { return MODES[this.mode].name; }
  get modeId() { return MODES[this.mode].id; }
  setMode(id) {
    const i = MODES.findIndex((m) => m.id === id);
    if (i >= 0 && i !== this.mode) { this.mode = i; this._init = false; }
  }
  nextMode() { this.mode = (this.mode + 1) % MODES.length; this._init = false; return this.modeName; }
  snap() { this._init = false; }

  /** camera trauma: 0.2 a nudge, 0.5 a solid hit, 1 the limit */
  addShake(amount) { if (this.shakeEnabled) this.shake = Math.min(1, this.shake + amount); }

  /** a shove from an impact: the camera is knocked along (dx, dz) (world, any length) and springs back */
  addKick(dx, dz, amount) {
    if (!this.shakeEnabled) return;
    const l = Math.hypot(dx, dz);
    if (!(l > 1e-6)) return;
    const a = Math.min(1.2, amount) * 9;
    this._kickX.v += (dx / l) * a;
    this._kickZ.v += (dz / l) * a;
  }

  /** a hard landing: the camera sinks and bounces back (strength = vertical impact speed) */
  addDip(strength) {
    if (!this.shakeEnabled) return;
    this._dip.v += Math.min(1, strength / 22) * 5.5;
  }

  /** a short field-of-view punch (boosts) */
  punch(amount = 1) { this._fovKick.v += 60 * amount; }

  /** Follow a car during the race. `dt` is real time (not the slowed game clock). */
  follow(car, dt, track) {
    const m = MODES[this.mode];
    const cam = this.camera;
    const motion = this.motion;
    this._t += dt;

    const top = car.def && car.def.topSpeed ? car.def.topSpeed : 35;
    const sp = Math.hypot(car.vel.x, car.vel.z);
    const ratio = Math.min(1.4, Math.abs(car.speed) / top);
    const airborne = car.onGround === false && (car.airTime || 0) > 0.1;
    const spinning = car.spinTime > 0;
    const sky = car.skyFlight === true; // thrown off the Sky Ramp (race/skyramp.js): pull back, keep up with it

    // ---- smoothed states --------------------------------------------------------------------------
    if (!this._init) {
      this._air = airborne ? 1 : 0; this._boost = 0; this._drift = 0; this._roll = 0; this._lead = 0;
      this._y = car.pos.y; this._size = car.sizeMul || 1;
      this._dip.x = this._dip.v = 0; this._kickX.x = this._kickX.v = 0; this._kickZ.x = this._kickZ.v = 0;
      this._fovKick.x = this._fovKick.v = 0;
    }
    this._air += ((airborne ? 1 : 0) - this._air) * ease(airborne ? 5 : 3.5, dt);
    this._boost += ((car.boostTime > 0 ? 1 : 0) - this._boost) * ease(car.boostTime > 0 ? 7 : 2.5, dt);
    this._drift += ((car.drifting && !spinning ? 1 : 0) - this._drift) * ease(4, dt);
    this._size += ((car.sizeMul || 1) - this._size) * ease(4, dt);
    spring(this._dip, 150, 15, dt);
    spring(this._kickX, 120, 14, dt);
    spring(this._kickZ, 120, 14, dt);
    spring(this._fovKick, 90, 13, dt);

    // ---- where to aim -----------------------------------------------------------------------------
    // A blend of heading and travel direction, so a slide shows the car at an angle.
    let targetYaw = car.heading;
    if (sp > 6 && car.speed > 0) {
      const velYaw = Math.atan2(car.vel.x, car.vel.z);
      targetYaw = angleLerp(car.heading, velYaw, motion ? 0.35 + 0.2 * this._drift : 0.35);
    }
    // Peek into the corner ahead: lean the view toward where the road goes next.
    let lead = 0;
    if (motion && track && sp > 8 && car.speed > 0 && !spinning && Number.isFinite(car.trackT)) {
      const L = track.length || 600;
      const s = track.sample(car.trackT + (9 + sp * 0.55) / L, this._sample, car.branch);
      const roadYaw = Math.atan2(s.tangent.x, s.tangent.z);
      const d = wrap(roadYaw - targetYaw);
      if (Math.abs(d) < 1.3) lead = Math.max(-0.5, Math.min(0.5, d)) * 0.34 * Math.min(1, sp / 22);
    }
    this._lead += (lead - this._lead) * ease(3.2, dt);
    targetYaw += this._lead;

    if (!this._init) this.yaw = targetYaw;
    this.yaw = angleLerp(this.yaw, targetYaw, ease(spinning ? 1.2 : m.stiff, dt));

    // ---- where to sit -----------------------------------------------------------------------------
    const size = this._size;
    const k = motion ? 1 : 0;
    this._sky = (this._sky || 0) + ((sky ? 1 : 0) - (this._sky || 0)) * ease(sky ? 3 : 2, dt);
    const dist = m.dist * (1 + k * (0.1 * ratio * ratio + 0.26 * this._air + 0.07 * this._boost)) * (1 + (size - 1) * 0.85) * (1 + 0.8 * this._sky);
    const height = (m.height + k * 1.0 * this._air) * (1 + (size - 1) * 0.7) + 2.6 * this._sky;
    // ride height: glued to the car on the ground, lazier in the air so a jump reads as a jump
    this._y += (car.pos.y - this._y) * ease(airborne && motion ? 4.5 : 16, dt);
    if (!motion) this._y = car.pos.y;

    const sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    this._pos.set(car.pos.x - sx * dist, this._y + height, car.pos.z - cz * dist);
    // Keep the camera above the road surface behind the car (and under an indoor ceiling).
    if (track && dist > 0) {
      const p = track.project(this._pos, car.trackT, this._proj);
      if (this._pos.y < p.y + 1.2) this._pos.y = p.y + 1.2;
      if (track.ceilingHeight && this._pos.y > track.ceilingHeight - 3) this._pos.y = track.ceilingHeight - 3;
    }
    const lookY = m.lookY * (1 + (size - 1) * 0.6) - k * 0.25 * this._air;
    this._look.set(car.pos.x + sx * m.look, car.pos.y + lookY, car.pos.z + cz * m.look);

    if (!this._init) {
      this._sm.copy(this._pos);
      this._lookSm.copy(this._look);
      this._init = true;
    } else {
      this._sm.lerp(this._pos, ease(sky ? 22 : m.stiff * 1.6, dt));
      this._lookSm.lerp(this._look, ease(14, dt));
    }

    // ---- secondary motion: landing dip, impact kick, shake ---------------------------------------
    // (view offsets on top of the smoothed path in _sm; they never feed back into the smoothing)
    let ox = this._kickX.x, oy = -this._dip.x, oz = this._kickZ.x;
    let rollShake = 0;
    if (this.shake > 0.002) {
      const s2 = this.shake * this.shake, t = this._t;
      // smooth pseudo-noise: a few sines per axis, so the shake has no single-frame jitter
      ox += s2 * 0.42 * (Math.sin(t * 43.1) + 0.6 * Math.sin(t * 71.7 + 1.3));
      oy += s2 * 0.34 * (Math.sin(t * 51.3 + 0.7) + 0.6 * Math.sin(t * 83.9 + 2.1));
      oz += s2 * 0.42 * (Math.sin(t * 47.9 + 2.4) + 0.6 * Math.sin(t * 67.3 + 0.4));
      rollShake = s2 * 0.035 * Math.sin(t * 39.7 + 1.1);
      this.shake = Math.max(0, this.shake - (0.9 + 1.6 * this.shake) * dt);
    } else this.shake = 0;
    cam.position.set(this._sm.x + ox, this._sm.y + oy, this._sm.z + oz);
    cam.lookAt(this._lookSm);

    // ---- roll: lean into the turn ------------------------------------------------------------------
    let roll = 0;
    if (motion && car.onGround !== false && !spinning) {
      roll = Math.max(-0.055, Math.min(0.055, -(car.yawRate || 0) * Math.abs(car.speed) * 0.0011));
    }
    this._roll += (roll - this._roll) * ease(5, dt);
    if (this._roll !== 0 || rollShake !== 0) cam.rotateZ(this._roll + rollShake);

    // ---- field of view: speed, boost, air ---------------------------------------------------------
    const targetFov = this.baseFov + (m.fovAdd || 0) + ratio * 14 + this._boost * 8 + k * 3 * this._air + this._fovKick.x;
    cam.fov += (targetFov - cam.fov) * ease(4, dt);
    cam.updateProjectionMatrix();
  }

  /** Slow orbit around a point (turntable, results). */
  orbit(center, dt, { radius = 6, height = 2.2, speed = 0.5, lookY = 0.5 } = {}) {
    this._orbit += dt * speed;
    const cam = this.camera;
    cam.position.set(center.x + Math.sin(this._orbit) * radius, center.y + height, center.z + Math.cos(this._orbit) * radius);
    this._look.set(center.x, center.y + lookY, center.z);
    cam.lookAt(this._look);
    cam.fov += (45 - cam.fov) * ease(4, dt);
    cam.updateProjectionMatrix();
    this._init = false;
  }

  /** A still view from `angle` (radians round the point): the showroom, where the car turns instead of the camera. */
  showroom(center, dt, angle, { radius = 6, height = 1.8, lookY = 0.5 } = {}) {
    const cam = this.camera;
    cam.position.set(center.x + Math.sin(angle) * radius, center.y + height, center.z + Math.cos(angle) * radius);
    this._look.set(center.x, center.y + lookY, center.z);
    cam.lookAt(this._look);
    cam.fov += (45 - cam.fov) * ease(4, dt);
    cam.updateProjectionMatrix();
    this._init = false;
  }

  /** Fly along the track centreline (attract mode / track preview). */
  flyover(track, t, dt, { height = 7, back = 12, ahead = 0.03 } = {}) {
    const cam = this.camera;
    const a = track.sample(((t % 1) + 1) % 1);
    this._pos.set(a.pos.x - a.tangent.x * back, a.pos.y + height, a.pos.z - a.tangent.z * back);
    const b = track.sample((((t + ahead) % 1) + 1) % 1);
    this._look.copy(b.pos);
    if (!this._fly) { cam.position.copy(this._pos); this._lookSm.copy(this._look); this._fly = true; }
    cam.position.lerp(this._pos, ease(2.5, dt));
    this._lookSm.lerp(this._look, ease(2.5, dt));
    cam.lookAt(this._lookSm);
    cam.fov += (58 - cam.fov) * ease(4, dt);
    cam.updateProjectionMatrix();
    this._init = false;
  }

  resetFly() { this._fly = false; }
}
