// Toyz Race — arcade car physics ("2.5D": XZ motion, ground height from the track, lateral walls).
import * as THREE from 'three';
import { getCarDef } from './defs.js';
import { cleanBuild, tunedDef } from './tuning.js';
import { createCarMesh, animateCarParts, TAIL_IDLE, TAIL_BRAKE } from './mesh.js';

export const GRAVITY = 30;
export const BOOST_TOP = 1.35;      // top speed multiplier while boosting
export const BOOST_ACCEL = 1.8;     // acceleration multiplier while boosting
export const BOOST_PAD_TIME = 1.2;
// nitro levels: a nitro (turbo item, arrow pad, ultimate boost) that lands while a nitro is running goes up a level.
// NITRO_POWER[level] scales the boost's extra speed and acceleration (level 0 = a drift / start boost: as level 1);
// the scale times a power's own boostMul stays under NITRO_CAP.
export const NITRO_MAX = 3;
export const NITRO_POWER = [1, 1, 1.45, 1.9];
export const NITRO_CAP = 2.2;
/** flame colours per nitro level (level 0 and 1: the car's own flame) */
export const NITRO_COLORS = [0, 0x3fa8ff, 0xb050ff, 0xfff0b0];
const MAX_DT = 1 / 30;
const WALL_RESTITUTION = 0.3;
const OBSTACLE_RESTITUTION = 0.4;
const TAKEOFF_KEEP = 0.8;
const TWO_PI = Math.PI * 2;
// jump ramps (track.rampContact): a car can step onto a ramp where it is at most RAMP_STEP below the surface,
// elsewhere the sides and the back are solid. Leaving the lip launches it at RAMP_LIFT x the slope's climb + RAMP_POP.
const RAMP_STEP = 0.45;
const RAMP_LIFT = 1.05;
const RAMP_POP = 2.0;
const _rc = {};

// ---- earned boosts / stunts (CONTRACT-FEEL.md 1.3, 1.4) ------------------------------------------------------
/** seconds of drift charge needed for tier 1, 2, 3 */
export const DRIFT_TIERS = [0.6, 1.3, 2.2];
/** boost time (s) paid out when a slide of tier 1, 2, 3 ends */
export const DRIFT_BOOST = [0.5, 0.9, 1.4];
/** one air trick rotation takes this long (s) */
export const TRICK_TIME = 0.5;
const DRIFT_SLIP = 0.14;            // |side speed| / speed that counts as "a real slip angle" (8 deg)
const DRIFT_MIN_SPEED = 0.45;       // of def.topSpeed
const DRIFT_GRACE = 0.15;           // s the slide may pause before it counts as over
const DRIFT_LOSE_HIT = 6;           // wall / car impact that loses the charge
const TRICK_MIN_AIR = 0.12, TRICK_MIN_HEIGHT = 0.7, TRICK_SNAP = 0.7; // a rotation >= 70 % done at touchdown counts
const TRICK_PIVOT = 0.4;            // tricks rotate the mesh about this height above the ground point
const CLEAN_AIR = 0.45, CLEAN_ANGLE = (14 * Math.PI) / 180;
const WOBBLE_TIME = 0.45;
const AIR_STEER = 0.5;              // steering authority in the air
const GLIDE_GRAVITY = 0.22, GLIDE_SINK = 2.5;
// Handbrake under power = a held, steerable slide (the drift that charges the boost): softer but still strong
// lateral hold, most of the scrubbed speed kept, hardly any brake drag. Without throttle the handbrake is the old
// handbrake turn (very little grip, lots of drag). `lim` is the slip (side speed / speed) where the drift assist
// starts to stop the nose from over-rotating.
const SLIDE = { grip: 0.26, lat: 0.8, retain: 0.6, drag: 5, lim: 0.5 };
const HBRAKE = { grip: 0.16, lat: 0.32, retain: 0.3, drag: 9, lim: 0.62 };
const _qB = new THREE.Quaternion(), _qT = new THREE.Quaternion(), _eu = new THREE.Euler(), _tv = new THREE.Vector3();
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);

// ---- step-size independence -------------------------------------------------------------------------------
// update(dt) is called with steps anywhere between 1/240 s and 1/30 s. 60 Hz is the reference feel: every
// first-order smoothing `x += (target - x) * k * dt` of the original 60 Hz model is applied as
// `x += (target - x) * ease(k, dt)`, which is exactly `k / 60` at dt = 1/60 and the matching exponential at any
// other step. Per-contact kicks (wall nose-steer, obstacle scrub) are scaled by the time since the previous
// contact, and the flight integrator is exact (CAL_VY reproduces the 60 Hz semi-implicit trajectory).
const REF_DT = 1 / 60;
const REF_HZ = 60;
/** blend factor of a 60 Hz-calibrated first-order smoothing with rate k (1/s) over a step dt */
export function ease(k, dt) {
  const p = k * REF_DT;
  return p >= 1 ? 1 : 1 - Math.pow(1 - p, dt * REF_HZ);
}
/**
 * A 60 Hz smoothing that is fed every step (`x = (x + input) * (1 - k / 60)`: lateral slip fed by the yaw, the yaw
 * rate chasing a moving target) has a steady state that depends on the order of "feed" and "decay" inside a
 * step. lagStep() returns the decay `q` and the input gain `c` for a step dt so that both the time constant and
 * that steady state are the 60 Hz ones: `x = q * (x + c * input)`. At dt = 1/60: q = 1 - k / 60, c = 1.
 */
let _lagQ = 0, _lagC = 1;
function lagStep(k, dt) {
  let p = k * REF_DT;
  if (p > 0.95) p = 0.95;
  if (dt === REF_DT || p <= 0) { _lagQ = 1 - p; _lagC = 1; return; }
  const q = Math.pow(1 - p, dt * REF_HZ);
  _lagQ = q;
  _lagC = ((REF_DT * (1 - p)) / p) * ((1 - q) / (dt * q));
}
const CAL_VY = GRAVITY * REF_DT * 0.5;         // constant sink that makes the exact parabola match the 60 Hz one
const G_HIST = 24;                              // ground height history (take-off test over 2 x 1/60 s)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function wrapAngle(a) {
  a = (a + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

// ---- handling model helpers (shared with the AI so it knows what the car can do) ---------------------
/** max yaw rate (rad/s) available at forward speed v for a car definition */
export function maxYawRate(def, v, top = def.topSpeed) {
  const av = Math.abs(v);
  const low = av < 4.5 ? av / 4.5 : 1;                 // little authority at standstill
  let x = (av / top - 0.3) / 0.7;                      // reduced authority at high speed
  x = x < 0 ? 0 : x > 1 ? 1 : x;
  const hi = 1 - 0.4 * x * x * (3 - 2 * x);
  return def.turnRate * low * hi;
}
/** max lateral (cornering) acceleration the tyres give before the car starts to slide */
export function maxLateralAccel(def) { return 60 * def.gripFactor; }
/** braking deceleration (units/s^2) */
export function brakeDecel(def) { return 36 + 8 * def.gripFactor; }

export class Car {
  /**
   * @param {string} carId
   * @param {{ name?: string, isPlayer?: boolean, color?: string, accent?: string, build?: any }} [opts]
   *   build: parts fitted in the garage (src/cars/tuning.js). The car runs on the tuned numbers, wears the parts, and
   *   a custom paint in the build wins over `color` / `accent`.
   */
  constructor(carId, opts = {}) {
    const build = opts.build ? cleanBuild(opts.build) : null;
    this.def = build ? tunedDef(getCarDef(carId), build) : getCarDef(carId);
    this.build = build;
    this.name = opts.name || this.def.name;
    this.isPlayer = !!opts.isPlayer;
    const paint = build && build.paint;
    this.color = (paint && paint.color) || opts.color || this.def.color;
    this.accent = (paint && paint.accent) || opts.accent || this.def.accent;
    this.mesh = createCarMesh(this.def.id, paint ? paint.color : opts.color, paint ? paint.accent : opts.accent, build ? { finish: paint ? paint.finish : undefined, parts: build } : undefined);

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;              // signed forward speed
    this._baseRadius = this.def.radius || 1.0;
    this.radius = this._baseRadius;
    this.onGround = true;
    this.trackT = 0;
    this.lateral = 0;
    this.branch = -1;            // road under the car: -1 the main loop, else the index of an alternate route
    this.halfWidth = 8;          // (extra) half-width of the road at the car
    this.controls = { throttle: 0, steer: 0, handbrake: false };
    this.boostTime = 0;
    this.spinTime = 0;
    this.frozen = false;
    this.puppet = false;         // (multiplayer) true: update() runs no physics, see _updatePuppet()
    this.wallHit = 0;
    this.drifting = false;

    // ---- inputs set by the race / items before update() (CONTRACT-FEEL.md 1.2) ----
    this.draft = 0;              // 0..1 slipstream: top speed x (1 + 0.09 draft), acceleration x (1 + 0.3 draft)
    this.boostMul = 1;           // strength of the running boost; back to 1 when boostTime reaches 0
    this.boostLevel = 0;         // nitro level 1..NITRO_MAX of the running boost (0: none, or a drift / start boost)
    this.steerFlip = 0;          // s; steering inverted while > 0
    this.iceTime = 0;            // s; frozen over (Snow Globe): little grip and a slow, weak turn-in while > 0
    this.glideTime = 0;          // s; airborne: low gravity, capped sink, full steering. Zeroed on landing
    this.massMul = 1;            // x def.mass in resolveCarCollisions
    this.sizeMul = 1;            // radius = def.radius x sizeMul
    this.gripMul = 1;            // x lateral grip (+ a turn rate bonus)
    this.perf = 1;               // x top speed and acceleration (the race tunes opponents with it on the top difficulties)
    this.noCollide = false;      // skipped by resolveCarCollisions
    this.passThrough = false;    // a power: no car collisions (still racing, still hittable)
    this.noTricks = false;       // a power holds the car in the air: no trick starts

    // ---- drift charge (1.3) ----
    this.driftCharge = 0;        // s of charge in the running slide (0: none)
    this.driftTier = 0;          // 0..3, see DRIFT_TIERS
    this.driftBoost = 0;         // per step: tier paid out as a boost on this step (else 0)
    // ---- air tricks and landings (1.4) ----
    this._trick = { name: '', progress: 0 };
    this.trick = null;           // null | { name, progress 0..1 } (the same object is reused)
    this.airTricks = 0;          // rotations completed in this flight
    this.trickDone = '';         // per step: name of the trick completed on this step
    this.trickLanded = 0;        // per step: number of tricks landed
    this.trickFailed = false;    // per step: touched down in the middle of a rotation
    this.cleanLanding = false;   // per step: long flight landed nose first
    this.lastAir = 0;            // air time of the flight that just ended (valid on the landing step)
    // ---- shortcuts and surfaces (1.5) ----
    this.freeFlight = false;     // launched off a shortcut ramp: no walls, global track search until it lands
    this.shortcutLanded = false; // per step: a free flight came down on the road
    this.offTrack = false;       // per step: a free flight came down outside the road (the race rescues the car)
    this.surface = null;         // track.surfaceAt(t, lateral) under the car: { kind, grip, drag, bump, color } | null

    // extras (beyond the contract; handy for audio / camera / particles)
    this.carHit = 0;             // strongest car-vs-car impact since the last update()
    this.landed = 0;             // landing impact strength this frame (0 if none)
    this.boostPadHit = false;    // true on the frame a boost pad was triggered
    this.rampJump = 0;           // launch speed along the ramp on the frame the car left a ramp lip (0 if none)
    this.slip = 0;               // lateral slide speed (units/s, signed, + = sliding to the car's left)
    this.yawRate = 0;
    this._yawT = 0;              // yaw rate target of the previous step
    this.steerAngle = 0;         // smoothed steering -1..1 (what the front wheels show)
    this.airTime = 0;
    this.sideSpeed = 0;

    this._vy = 0;
    this._gY = new Float64Array(G_HIST); this._gT = new Float64Array(G_HIST); this._gN = 0; this._gHead = 0; this._gClock = 0;
    this._gReset(0, 0);
    this._driftGrace = 0; this._hbPrev = false;
    this._trickAxis = 0; this._trickDir = 1; this._wobble = 0; this._bumpPhase = 0; this._bumpY = 0;
    this._lipT = -1;             // >= 0 on the step a ramp lip launched the car: flight time already integrated
    this._wallGap = 1; this._obsGap = 1;   // time since the last wall / obstacle contact
    this._pitch = 0;             // chassis pitch following slope / flight path
    this._bodyRoll = 0; this._bodyPitch = 0;
    this._squash = 0; this._squashVel = 0;
    this._antX = 0; this._antXv = 0; this._antZ = 0; this._antZv = 0;
    this._wheelSpin = 0; this._rearSpin = 0;
    this._spinVis = 0; this._spinDir = 1;
    this._padIndex = -1;
    this._rampIndex = -1;        // ramp the car is riding (-1: none)
    this._rampU = 0;             // how far up that ramp (0 = low edge, len = lip)
    this._hasTrack = false;
    this._groundY = 0;
    const ud = this.mesh.userData;
    this._body = ud.body; this._wheels = ud.wheels; this._pivots = ud.steerPivots;
    this._antenna = ud.antenna; this._radii = ud.wheelRadii;
    this._antBaseX = this._antenna ? this._antenna.rotation.x : 0;
    this._tail = ud.tailMat || null; this._brake = 0;
    this._blob = ud.blob || null;
    this._parts = ud.parts && ud.parts.length ? ud.parts : null;
    /** set by the powers while this car's ultimate runs: its moving parts (doors, lid, turbine...) come out */
    this.ultiOn = false;
    this._ulti = 0;
    this._rollGain = this.def.type === 'monster' ? 1.7 : this.def.type === 'formula' || this.def.type === 'kart' ? 0.55 : 1;
    this._syncMesh();
  }

  /** current top speed including boost (extra) */
  get topSpeedNow() { return this._top(this.boostTime > 0); }

  /** height above the ground (road or ramp surface) under the car */
  get height() { return this.pos.y - this._groundY; }

  /** the running boost's strength: the power's multiplier times the nitro level's (capped) */
  get boostScale() {
    const k = (this.boostMul > 0 ? this.boostMul : 1) * NITRO_POWER[this.boostLevel > NITRO_MAX ? NITRO_MAX : this.boostLevel | 0];
    return k > NITRO_CAP ? NITRO_CAP : k;
  }

  /**
   * A nitro: `time` s of boost (topped up, never cut short). On top of a running nitro it goes up a level
   * (NITRO_MAX at most); on top of nothing, or of a drift / start boost, it is level 1.
   */
  addBoost(time) {
    const on = this.boostTime > 0.05 && this.boostLevel >= 1;
    this.boostLevel = on ? Math.min(NITRO_MAX, this.boostLevel + 1) : 1;
    if (!(this.boostTime >= time)) this.boostTime = time;
    return this.boostLevel;
  }

  _top(boosting) {
    let top = this.def.topSpeed * (this.perf > 0 ? this.perf : 1) * (1 + 0.09 * clamp(+this.draft || 0, 0, 1));
    if (boosting) top *= 1 + (BOOST_TOP - 1) * this.boostScale * (this.def.boostPower || 1);
    const sf = this.surface;
    if (sf && sf.drag > 0 && this.onGround) top *= 1 - Math.min(0.9, sf.drag) * (boosting ? 0.5 : 1);
    return top;
  }

  placeAt(pos, heading, track) {
    this.pos.copy(pos);
    this.heading = heading;
    this.vel.set(0, 0, 0);
    this.speed = 0; this.sideSpeed = 0; this.slip = 0; this.yawRate = 0; this._yawT = 0; this.steerAngle = 0;
    this._vy = 0; this.onGround = true; this.airTime = 0; this._lipT = -1;
    this._wallGap = 1; this._obsGap = 1;
    this.boostTime = 0; this.boostLevel = 0; this.spinTime = 0; this._spinVis = 0;
    this.wallHit = 0; this.drifting = false; this.carHit = 0; this.landed = 0;
    this._pitch = 0; this._bodyRoll = 0; this._bodyPitch = 0; this._squash = 0; this._squashVel = 0;
    this._padIndex = -1; this._rampIndex = -1; this.rampJump = 0;
    this._clearStunts();
    this.freeFlight = false; this.shortcutLanded = false; this.offTrack = false; this.surface = null;
    this.glideTime = 0; this.steerFlip = 0; this.iceTime = 0; this._wobble = 0; this._hbPrev = false;
    if (track) {
      const p = track.project(this.pos); // global search
      this.trackT = p.t; this.lateral = p.lateral; this.halfWidth = p.halfWidth; this.branch = p.branch ?? -1;
      this.pos.y = p.y;
      this._hasTrack = true;
      // dropped onto a ramp (reset to track): stand on it
      const rc = track.rampContact ? track.rampContact(this.pos.x, this.pos.z, 0, _rc) : null;
      if (rc && rc.inside) { this.pos.y += rc.h; this._rampIndex = rc.index; this._rampU = rc.u; }
    }
    this._groundY = this.pos.y;
    this._gReset(this.pos.y, 0);
    this._syncMesh();
  }

  _clearStunts() {
    this.driftCharge = 0; this.driftTier = 0; this.driftBoost = 0; this._driftGrace = 0;
    this.trick = null; this.airTricks = 0;
    this.trickDone = ''; this.trickLanded = 0; this.trickFailed = false; this.cleanLanding = false;
  }

  applyImpulse(v) {
    this.vel.x += v.x; this.vel.z += v.z;
    if (v.y > 0.01) this.launch(v.y);
  }

  launch(vy) {
    this.onGround = false;
    this._vy = Math.max(this._vy, 0) + vy;
    this.airTime = 0;
  }

  update(dt, track) {
    // per-step flags: valid from the end of this update() until the next one
    this.wallHit = 0; this.landed = 0; this.boostPadHit = false; this.rampJump = 0;
    this.driftBoost = 0; this.trickDone = ''; this.trickLanded = 0; this.trickFailed = false;
    this.cleanLanding = false; this.shortcutLanded = false; this.offTrack = false;
    this.radius = this._baseRadius * (this.sizeMul > 0 ? this.sizeMul : 1);
    if (this.frozen || !(dt > 0)) {
      this.drifting = false; this.carHit = 0;
      this._syncMesh();
      return;
    }
    if (dt > MAX_DT) dt = MAX_DT;
    if (this.puppet) { this._updatePuppet(dt, track); return; }
    const carHitIn = this.carHit;                 // strongest car-vs-car impact since the last update
    this.carHit = 0;
    const def = this.def;
    const c = this.controls;

    // ---- timers -------------------------------------------------------------------------------------
    const spinning = this.spinTime > 0;
    if (spinning) {
      if (this._spinVis === 0) this._spinDir = this.yawRate < 0 ? -1 : 1;
      this.spinTime = Math.max(0, this.spinTime - dt);
      this._spinVis += this._spinDir * 11 * dt;
    } else if (this._spinVis !== 0) {
      // finish the pirouette at the nearest full turn so the car ends up facing where it was going
      const target = Math.round(this._spinVis / TWO_PI + this._spinDir * 0.35) * TWO_PI;
      const step = 11 * dt;
      if (Math.abs(target - this._spinVis) <= step) this._spinVis = 0;
      else this._spinVis += Math.sign(target - this._spinVis) * step;
    }
    const boosting = this.boostTime > 0;
    const bm = boosting ? this.boostScale : 0;
    if (boosting) this.boostTime = Math.max(0, this.boostTime - dt);
    if (!(this.boostTime > 0)) { this.boostMul = 1; this.boostLevel = 0; }
    if (this.glideTime > 0) this.glideTime = Math.max(0, this.glideTime - dt);
    const gliding = !this.onGround && this.glideTime > 0;
    if (this._wobble > 0) this._wobble = Math.max(0, this._wobble - dt);

    let throttle = spinning ? 0 : clamp(+c.throttle || 0, -1, 1);
    let steerIn = spinning ? 0 : clamp(+c.steer || 0, -1, 1);
    const steerRaw = steerIn;                       // what the driver asks for (picks the trick)
    if (this.steerFlip > 0) { steerIn = -steerIn; this.steerFlip = Math.max(0, this.steerFlip - dt); }
    const icy = this.iceTime > 0;
    if (icy) this.iceTime = Math.max(0, this.iceTime - dt);
    const handbrake = !spinning && !!c.handbrake;
    const throttleRaw = throttle;
    if (boosting && throttle > -0.1) throttle = 1;

    // ---- car-frame velocity -------------------------------------------------------------------------
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    // forward F = (sh, 0, ch); left L = (ch, 0, -sh)
    let vf = this.vel.x * sh + this.vel.z * ch;
    let vl = this.vel.x * ch - this.vel.z * sh;
    const vfPrev = vf;

    const draft = clamp(+this.draft || 0, 0, 1);
    const top = this._top(boosting);
    const acc = def.acceleration * (this.perf > 0 ? this.perf : 1) * (1 + (BOOST_ACCEL - 1) * bm * (def.boostPower || 1)) * (1 + 0.3 * draft);
    const grounded = this.onGround || this.airTime < 0.07;
    const surf = this.onGround ? this.surface : null;
    const gripMul = (this.gripMul > 0 ? this.gripMul : 1);
    // handbrake: 0 = handbrake turn / stop, 1 = power slide (see SLIDE)
    const slide = handbrake && vf > 4 ? clamp((throttle - 0.2) / 0.3, 0, 1) : 0;

    // ---- steering -----------------------------------------------------------------------------------
    const sRate = (Math.abs(steerIn) > Math.abs(this.steerAngle) || steerIn * this.steerAngle < 0) ? 9 : 12;
    this.steerAngle += clamp(steerIn - this.steerAngle, -sRate * dt, sRate * dt);
    let yawTarget = this.steerAngle * maxYawRate(def, vf, def.topSpeed) * (vf >= 0 ? 1 : -1);
    if (handbrake && grounded) yawTarget *= 1.3;
    if (gripMul !== 1) yawTarget *= clamp(1 + 0.3 * (gripMul - 1), 0.6, 1.6);   // grip power-ups also turn in harder
    if (icy) yawTarget *= 0.38;                                                  // on ice: the wheels barely bite
    if (!grounded) { if (!gliding) yawTarget *= AIR_STEER; }
    else if (this.drifting && yawTarget * this.sideSpeed < 0) {
      // drift assist: stop the nose from over-rotating into a spin once the slide angle is big
      const sp = Math.hypot(vf, vl);
      const ratio = sp > 1 ? Math.abs(vl) / sp : 0;
      const lim = handbrake ? HBRAKE.lim + (SLIDE.lim - HBRAKE.lim) * slide : 0.42;
      if (ratio > lim) yawTarget *= clamp(1 - (ratio - lim) / 0.25, 0.1, 1);
    }
    if (this._wobble > 0 && grounded) yawTarget += Math.sin(this._wobble * 30) * 0.8 * (this._wobble / WOBBLE_TIME);
    lagStep(14, dt);
    this.yawRate = yawTarget + _lagQ * (this.yawRate - this._yawT - _lagC * (yawTarget - this._yawT));
    this._yawT = yawTarget;
    const dYaw = this.yawRate * dt;
    this.heading += dYaw;
    const vlPre = vl;
    // rotating the frame under a fixed world velocity shifts velocity between the car axes
    if (dYaw !== 0) {
      const cs = Math.cos(dYaw), sn = Math.sin(dYaw);
      const f2 = vf * cs + vl * sn;
      vl = vl * cs - vf * sn;
      vf = f2;
    }

    if (grounded) {
      // ---- longitudinal --------------------------------------------------------------------------
      if (throttle > 0) {
        if (vf < -0.5) vf += brakeDecel(def) * throttle * dt;           // braking out of reverse
        else {
          const x = vf / top;
          if (x < 0.55) vf += acc * throttle * dt;                       // full shove
          else {
            // falloff toward top speed: f = (1 - x) / 0.45, i.e. a first-order approach to `top`
            const f = (1 - x) / 0.45;
            if (f < -1.2) vf -= 1.2 * acc * dt;
            else vf += (top - vf) * ease((acc * (f > 0 ? throttle : 1)) / (0.45 * top), dt);
          }
        }
      } else if (throttle < 0) {
        if (vf > 0.8) vf = Math.max(0, vf + brakeDecel(def) * throttle * dt);
        else {
          const rTop = def.topSpeed * 0.42;
          if (vf >= 0) vf += acc * 0.75 * throttle * dt;
          else if (vf > -rTop) vf -= (vf + rTop) * ease((acc * 0.75 * -throttle) / rTop, dt);  // approach reverse top
        }
      }
      // rolling resistance + drag (only when not on the power, so topSpeed is exact)
      const coast = 1 - Math.abs(throttle);
      let dv = 1.5 * coast * dt + Math.abs(vf) * ease(0.22 * coast, dt);
      if (vf > top) dv += (vf - top) * ease(1.6, dt);                     // bleed off boost overspeed
      if (handbrake) dv += (HBRAKE.drag + (SLIDE.drag - HBRAKE.drag) * slide) * dt;
      if (spinning) dv += 7 * dt;
      if (dv > 0) vf = Math.abs(vf) <= dv ? 0 : vf - Math.sign(vf) * dv;

      // ---- lateral grip ---------------------------------------------------------------------------
      const spd = Math.hypot(vf, vl);
      let gripRate = 15 * def.gripFactor * gripMul;
      let maxLat = maxLateralAccel(def) * gripMul;
      if (icy) { gripRate *= 0.22; maxLat *= 0.3; } // frozen over: it slides
      if (surf) { gripRate *= surf.grip; maxLat *= surf.grip; }
      if (handbrake) { gripRate *= HBRAKE.grip + (SLIDE.grip - HBRAKE.grip) * slide; maxLat *= HBRAKE.lat + (SLIDE.lat - HBRAKE.lat) * slide; }
      else if (spinning) { gripRate *= 0.12; maxLat *= 0.25; }
      else if (this.drifting) { gripRate *= 0.6; maxLat *= 0.85; }       // a slide, once started, lingers
      // first-order pull to zero slip (fed by the yaw of this step, see lagStep), capped by what the tyres can give
      lagStep(gripRate, dt);
      let dvl = vl - _lagQ * (_lagC === 1 ? vl : vlPre + _lagC * (vl - vlPre));
      const cap = maxLat * dt;
      if (dvl > cap) dvl = cap; else if (dvl < -cap) dvl = -cap;
      const before2 = vf * vf + vl * vl;
      vl -= dvl;
      // arcade grip: most of the scrubbed sideways speed is redirected along the car instead of lost
      const retain = handbrake ? HBRAKE.retain + (SLIDE.retain - HBRAKE.retain) * slide : spinning ? 0 : 0.7;
      if (retain > 0 && Math.abs(vf) > 1) {
        const after2 = vf * vf + vl * vl;
        const want2 = after2 + (before2 - after2) * retain;
        vf = Math.sign(vf) * Math.sqrt(Math.max(0, want2 - vl * vl));
      }

      const slipRatio = spd > 1 ? Math.abs(vl) / spd : 0;
      if (this.drifting) this.drifting = spd > 5 && (slipRatio > 0.16 || (handbrake && spd > 7));
      else this.drifting = spd > 7 && (slipRatio > 0.3 || (handbrake && Math.abs(vf) > 7) || spinning);
    } else {
      // airborne: tiny air drag, no grip, no drive
      const k = Math.pow(1 - 0.15 * REF_DT, dt * REF_HZ);
      vf *= k; vl *= k;
      if (gliding) {
        // paper wings: the glider follows its nose and is pulled toward its top speed
        const before2 = vf * vf + vl * vl;
        vl -= vl * ease(4, dt);
        vf = Math.sign(vf || 1) * Math.sqrt(Math.max(0, before2 - vl * vl));
        vf += (top - vf) * ease(1.5, dt);
      }
      this.drifting = false;
    }

    // ---- back to world, integrate XZ --------------------------------------------------------------------
    const sh2 = Math.sin(this.heading), ch2 = Math.cos(this.heading);
    this.vel.x = sh2 * vf + ch2 * vl;
    this.vel.z = ch2 * vf - sh2 * vl;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    let groundY = this._groundY;
    if (track) {
      // ---- track projection (once per update) ---------------------------------------------------------
      // (free flight off a shortcut ramp: global search, so t and the ground follow the nearest piece of road)
      const p = track.project(this.pos, this._hasTrack && !this.freeFlight ? this.trackT : undefined);
      this._hasTrack = true;
      this.trackT = p.t; this.lateral = p.lateral; this.halfWidth = p.halfWidth; this.branch = p.branch ?? -1;
      groundY = this._groundY = p.y;
      this.surface = track.surfaceAt ? track.surfaceAt(p.t, p.lateral, this.branch) || null : null;

      // ---- walls (none while flying a shortcut) ----------------------------------------------------------
      const lim = Math.max(0.2, p.halfWidth - this.radius);
      this._wallGap += dt;
      if (!this.freeFlight && (this.lateral > lim || this.lateral < -lim)) {
        const side = this.lateral > 0 ? 1 : -1;
        // outward wall normal: the right vector of the road the car is on (a branch has its own)
        let nx, nz;
        if (p.rx !== undefined) { nx = p.rx * side; nz = p.rz * side; }
        else { const s = track.sample(this.trackT, undefined, this.branch); nx = s.right.x * side; nz = s.right.z * side; }
        const over = Math.abs(this.lateral) - lim;
        this.pos.x -= nx * over; this.pos.z -= nz * over;
        this.lateral = side * lim;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn > 0) {
          // remove outward velocity with a small bounce, keep most of the tangential speed
          const keep = 1 - 0.1 * Math.min(1, vn / 8);
          let tx = this.vel.x - nx * vn, tz = this.vel.z - nz * vn;
          tx *= keep; tz *= keep;
          const bounce = vn * WALL_RESTITUTION + Math.min(vn, 1.0);
          this.vel.x = tx - nx * bounce; this.vel.z = tz - nz * bounce;
          if (vn > 1.2) this.wallHit = vn;
          // steer the nose along the wall so the car slides instead of grinding into it
          const fDotN = sh2 * nx + ch2 * nz;
          if (fDotN > 0.05 && vf > 2) {
            const tl = Math.hypot(tx, tz);
            if (tl > 1) {
              const want = Math.atan2(tx, tz);
              const d = wrapAngle(want - this.heading);
              // a kick per contact: scaled by the time since the last one, so both a rattling slide and a
              // continuous scrape turn the nose at the same rate whatever the step
              if (Math.abs(d) < 1.6) this.heading += d * ease(3 + vn * 0.6, clamp(this._wallGap, dt, REF_DT));
            }
          }
          this._wallGap = 0;
        }
      }

      // ---- jump ramps ----------------------------------------------------------------------------------
      if (track.rampContact) groundY = this._groundY = this._ramps(track, groundY, dt);

      // ---- circular obstacles -------------------------------------------------------------------------
      const obs = track.obstacles;
      this._obsGap += dt;
      if (obs) {
        for (let i = 0; i < obs.length; i++) {
          const o = obs[i];
          const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
          const minD = o.radius + this.radius * 0.8;
          const d2 = dx * dx + dz * dz;
          if (d2 < minD * minD && this.pos.y - groundY < 1.2) {
            let d = Math.sqrt(d2), nx, nz;
            if (d < 1e-4) { nx = -sh2; nz = -ch2; d = 0; } else { nx = dx / d; nz = dz / d; }
            this.pos.x += nx * (minD - d); this.pos.z += nz * (minD - d);
            const vn = this.vel.x * nx + this.vel.z * nz;
            // per-contact effects count once per 1/60 s of touching, whatever the step
            const cs = clamp(this._obsGap, dt, REF_DT) * REF_HZ;
            this._obsGap = 0;
            if (vn < 0) {
              const j = -vn * (1 + OBSTACLE_RESTITUTION) + 0.8;
              this.vel.x += nx * j; this.vel.z += nz * j;
              const sc = cs === 1 ? 0.94 : Math.pow(0.94, cs);
              this.vel.x *= sc; this.vel.z *= sc;
              if (-vn > 1.2 && -vn > this.wallHit) this.wallHit = -vn;
            }
            // Deflect around the obstacle so a head-on hit never pins the car in place.
            const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
            if (fx * nx + fz * nz < -0.2) {
              const side = (fx * nz - fz * nx) >= 0 ? 1 : -1;
              this.vel.x += nz * side * 1.6 * cs; this.vel.z += -nx * side * 1.6 * cs;
            }
          }
        }
      }

      // ---- boost pads (trigger once on entry) ---------------------------------------------------------
      const pads = track.boostPads;
      if (pads) {
        let inside = -1;
        if (this.pos.y - groundY < 0.6) {
          for (let i = 0; i < pads.length; i++) {
            const o = pads[i];
            const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
            const r = o.radius + 0.4;
            if (dx * dx + dz * dz < r * r) { inside = i; break; }
          }
        }
        if (inside >= 0 && inside !== this._padIndex) {
          this.addBoost(BOOST_PAD_TIME);
          this.boostPadHit = true;
        }
        this._padIndex = inside;
      }
    }

    // ---- vertical ---------------------------------------------------------------------------------------
    if (this.onGround) {
      const vyG = (groundY - this.pos.y) / dt;                 // vertical speed needed to follow the road
      // the road drops away faster than the car can fall (its vertical speed fell by more than g / 60 within
      // 1/60 s): take off with the speed it had back then
      // The test looks at the road height now, 1/60 s ago and 2/60 s ago (whatever the step): the car leaves the
      // ground when the road's climb rate fell by more than g / 60 between those two windows.
      const now = this._gClock + dt;
      const y1 = this._gAt(now - REF_DT), y2 = this._gAt(now - 2 * REF_DT);
      const vyWas = clamp((y1 - y2) * REF_HZ, -25, 25);
      if (vyWas - (groundY - y1) * REF_HZ > GRAVITY * REF_DT && this._vy > vyG) {
        this.onGround = false; this.airTime = REF_DT - dt;
        const vy0 = vyWas * TAKEOFF_KEEP;                      // toy-sized hops, not moon jumps
        this.pos.y = Math.max(groundY, y1 + vy0 * REF_DT);
        this._vy = vy0 - GRAVITY * REF_DT;
      } else {
        this.pos.y = groundY;
        this._vy = clamp(vyG, -25, 25);
        this.airTime = 0;
        this._gPush(groundY, now);
      }
    } else {
      if (this._lipT >= 0) { this.airTime = this._lipT; this._lipT = -1; }   // launched this step, see _ramps()
      else {
        this.airTime += dt;
        // exact parabola (CAL_VY: the constant that makes it land where the 60 Hz steps always did)
        const g = this.glideTime > 0 ? GRAVITY * GLIDE_GRAVITY : GRAVITY;
        this.pos.y += (this._vy - CAL_VY) * dt - 0.5 * g * dt * dt;
        this._vy -= g * dt;
        if (this.glideTime > 0 && this._vy < -GLIDE_SINK) this._vy = -GLIDE_SINK;
      }
      if (this.pos.y <= groundY) {
        this.pos.y = groundY;
        this.onGround = true;
        const impact = -this._vy;
        if (impact > 3 && this.airTime > 0.08) {
          this.landed = impact;
          this._squashVel -= Math.min(impact, 18) * 0.11;
        }
        if (this._vy > 0) this._vy = 0;
        this._gReset(groundY, this._vy);
        this._touchdown();
      } else this._airTricks(dt, handbrake, steerRaw, throttleRaw, groundY);
    }
    this.vel.y = this.onGround ? 0 : this._vy;

    // ---- derived state ------------------------------------------------------------------------------------
    const sh3 = Math.sin(this.heading), ch3 = Math.cos(this.heading);
    this.speed = this.vel.x * sh3 + this.vel.z * ch3;
    this.sideSpeed = this.vel.x * ch3 - this.vel.z * sh3;
    this.slip = this.sideSpeed;

    this._driftCharge(dt, handbrake, throttle, spinning, carHitIn);

    this._animate(dt, (vf - vfPrev) / dt, handbrake);
    this._syncMesh();
  }

  // ---- drift charge (CONTRACT-FEEL.md 1.3) --------------------------------------------------------------------
  /**
   * A slide on the ground under power charges `driftCharge` (s) through the tiers of DRIFT_TIERS. When the slide
   * is over (the car has straightened up for DRIFT_GRACE, or the driver lets go of the handbrake) a tier >= 1
   * pays out DRIFT_BOOST and sets `driftBoost` for this step. Hits, a spin-out, a failed trick or falling
   * below the speed threshold lose the charge.
   */
  _driftCharge(dt, handbrake, throttle, spinning, carHit) {
    const sp = Math.hypot(this.speed, this.sideSpeed);
    const sliding = this.onGround && this.drifting && sp > 1 && Math.abs(this.sideSpeed) > DRIFT_SLIP * sp;
    const fast = sp > DRIFT_MIN_SPEED * this.def.topSpeed;
    const released = this._hbPrev && !handbrake;
    this._hbPrev = handbrake;
    if (spinning || this.trickFailed || this.wallHit > DRIFT_LOSE_HIT || carHit > DRIFT_LOSE_HIT) {
      this.driftCharge = 0; this.driftTier = 0; this._driftGrace = 0;
      return;
    }
    if (sliding && fast && !released) {
      if (throttle > 0.2) this.driftCharge += dt;
      this._driftGrace = 0;
      const ch = this.driftCharge;
      this.driftTier = ch >= DRIFT_TIERS[2] ? 3 : ch >= DRIFT_TIERS[1] ? 2 : ch >= DRIFT_TIERS[0] ? 1 : 0;
      return;
    }
    if (!(this.driftCharge > 0)) return;
    if (this.onGround && !fast) {                       // too slow: the charge fizzles
      this.driftCharge = 0; this.driftTier = 0; this._driftGrace = 0;
      return;
    }
    this._driftGrace += dt;
    if (released || this._driftGrace > DRIFT_GRACE) {
      const tier = this.driftTier;
      if (tier >= 1) {
        const b = DRIFT_BOOST[tier - 1];
        if (this.boostTime < b) this.boostTime = b;
        this.driftBoost = tier;
      }
      this.driftCharge = 0; this.driftTier = 0; this._driftGrace = 0;
    }
  }

  // ---- air tricks (CONTRACT-FEEL.md 1.4) ---------------------------------------------------------------------
  /** airborne step: run the current rotation, start / chain one while the handbrake is held */
  _airTricks(dt, handbrake, steer, throttle, groundY) {
    if (this.spinTime > 0) { this.trick = null; return; }
    const canStart = handbrake && this.airTime > TRICK_MIN_AIR && this.pos.y - groundY > TRICK_MIN_HEIGHT && !(this.glideTime > 0) && !this.noTricks;
    const tr = this._trick;
    let carry = 0;
    if (this.trick) {
      tr.progress += dt / TRICK_TIME;
      if (tr.progress < 1) return;
      carry = tr.progress - 1;
      this.trickDone = tr.name;
      this.airTricks++;
      this.trick = null;
    }
    if (!canStart) return;
    // picked by the other inputs at this moment
    if (steer > 0.5) { tr.name = 'roll-left'; this._trickAxis = 2; this._trickDir = -1; }
    else if (steer < -0.5) { tr.name = 'roll-right'; this._trickAxis = 2; this._trickDir = 1; }
    else if (throttle > 0.5) { tr.name = 'frontflip'; this._trickAxis = 0; this._trickDir = 1; }
    else if (throttle < -0.5) { tr.name = 'backflip'; this._trickAxis = 0; this._trickDir = -1; }
    else { tr.name = 'spin'; this._trickAxis = 1; this._trickDir = steer < 0 ? -1 : 1; }
    tr.progress = carry;
    this.trick = tr;
  }

  /** the step the car comes down: tricks landed / failed, clean landing, landing boost, shortcut result */
  _touchdown() {
    const air = this.airTime;
    this.lastAir = air;
    this.glideTime = 0;
    let failed = false;
    if (this.trick) {
      if (this._trick.progress >= TRICK_SNAP) { this.trickDone = this._trick.name; this.airTricks++; }  // close enough: snaps to done
      else failed = true;
      this.trick = null;
    }
    const n = this.airTricks;
    this.airTricks = 0;
    if (failed) {
      this.trickFailed = true;
      this._wobble = WOBBLE_TIME;
      this.vel.x *= 0.8; this.vel.z *= 0.8;
    } else {
      const sp = Math.hypot(this.vel.x, this.vel.z);
      const off = sp > 3 ? Math.abs(wrapAngle(Math.atan2(this.vel.x, this.vel.z) - this.heading)) : 0;
      const clean = air >= CLEAN_AIR && off < CLEAN_ANGLE;
      this.cleanLanding = clean;
      let b = 0;
      if (n > 0) { this.trickLanded = n; b = Math.min(1.5, 0.45 + 0.3 * n); }
      else if (clean) b = 0.3;
      if (b > this.boostTime) this.boostTime = b;
    }
    if (this.freeFlight) {
      this.freeFlight = false;
      if (Math.abs(this.lateral) <= this.halfWidth - this.radius + 0.5) this.shortcutLanded = true;
      else this.offTrack = true;
    }
  }

  // ---- road height under the car over the last 2/60 s (ring buffer, time stamped) ----
  _gReset(y, vy) {
    this._gN = 0; this._gHead = 0; this._gClock = 0;
    this._gPush(y - 2 * vy * REF_DT, -2 * REF_DT);
    this._gPush(y - vy * REF_DT, -REF_DT);
    this._gPush(y, 0);
  }
  _gPush(y, t) {
    const h = this._gHead;
    this._gY[h] = y; this._gT[h] = t;
    this._gHead = (h + 1) % G_HIST;
    if (this._gN < G_HIST) this._gN++;
    this._gClock = t;
  }
  /** road height the car stood on at time t of its ground clock (interpolated; clamped to the history) */
  _gAt(t) {
    const Y = this._gY, T = this._gT, n = this._gN;
    let i = (this._gHead + G_HIST - 1) % G_HIST;      // newest
    if (t >= T[i] - 1e-9) return Y[i];
    for (let k = 1; k < n; k++) {
      const j = (i + G_HIST - 1) % G_HIST;             // one older
      if (Math.abs(T[j] - t) < 1e-9) return Y[j];
      if (T[j] < t) return Y[j] + ((Y[i] - Y[j]) * (t - T[j])) / (T[i] - T[j]);
      i = j;
    }
    return Y[i];
  }

  /**
   * Ramp contact for this frame (after the XZ move, before the vertical step). Returns the ground height under
   * the car: the ramp surface while riding one. Pushes the car out of a ramp's solid side / back, and launches it
   * when it rolls off the lip.
   */
  _ramps(track, groundY, dt) {
    const pad = this.radius * 0.6;
    const rc = track.rampContact(this.pos.x, this.pos.z, pad, _rc);
    let riding = -1;
    if (rc) {
      const above = this.pos.y - groundY;   // height above the road
      if (rc.inside && (this._rampIndex === rc.index || above >= rc.h - RAMP_STEP)) {
        riding = rc.index;
        this._rampU = rc.u;
        groundY += rc.h;
      } else if (above < rc.h - RAMP_STEP) {
        // solid: out through the nearest of the side / back faces (the low front edge is never in the way)
        const r = rc.ramp;
        const dl = r.hw + pad - rc.v, dr = rc.v + r.hw + pad, db = r.len + pad - rc.u;
        let nx, nz, over;
        if (db < dl && db < dr) { nx = r.fx; nz = r.fz; over = db; }
        else if (dl < dr) { nx = r.lx; nz = r.lz; over = dl; }
        else { nx = -r.lx; nz = -r.lz; over = dr; }
        this.pos.x += nx * over; this.pos.z += nz * over;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          const j = -vn * (1 + WALL_RESTITUTION);
          this.vel.x += nx * j; this.vel.z += nz * j;
          if (-vn > 1.2 && -vn > this.wallHit) this.wallHit = -vn;
        }
      }
    }
    if (riding < 0 && this._rampIndex >= 0 && this.onGround) {
      // just rolled off the lip: fly
      const r = track.ramps[this._rampIndex];
      const along = r ? this.vel.x * r.fx + this.vel.z * r.fz : 0;
      const hEnd = r && r.hEnd !== undefined ? r.hEnd : r ? r.h : 0;
      if (r && hEnd > 0.3 && this._rampU > r.len - 2.5 && along > 4) {
        // A lip: launch. The step that notices it is somewhere past the lip, so the flight is started where the
        // 60 Hz model starts it on average (half a 60 Hz step before the lip) and integrated up to now: the
        // jump is the same whatever the step size and phase.
        const slope = r.exitSlope !== undefined ? r.exitSlope : r.h / r.len;
        const vy0 = along * slope * RAMP_LIFT + RAMP_POP;
        const uNow = (this.pos.x - r.x) * r.fx + (this.pos.z - r.z) * r.fz;
        const uL = r.len - along * REF_DT * 0.5;
        const T = clamp((uNow - uL) / along, 0, dt + REF_DT);
        this.onGround = false;
        this.pos.y += slope * (uL - this._rampU) + (vy0 - CAL_VY) * T - 0.5 * GRAVITY * T * T;
        this._vy = vy0 - GRAVITY * T;
        this._lipT = T;
        this.airTime = T;
        this.rampJump = along;
        if (r.shortcut === true) this.freeFlight = true;
      }
      // (a ramp whose far end comes back down to the road, `hEnd` ~ 0, is simply driven off)
    }
    this._rampIndex = riding;
    return groundY;
  }

  // ---- multiplayer puppet ---------------------------------------------------------------------------------
  /**
   * Externally driven car (`car.puppet = true`): the race writes pos / heading / vel / yawRate / onGround /
   * drifting / controls.steer / controls.handbrake / spinTime / boostTime from network state before calling
   * update(). No physics here: only timers, track projection, derived values and the visuals (wheel spin,
   * steering, spin-out pirouette, body roll, chassis pitch). Setting `puppet = false` hands the car back to
   * the normal physics seamlessly.
   */
  _updatePuppet(dt, track) {
    this.carHit = 0;
    if (this.spinTime > 0) {
      if (this._spinVis === 0) this._spinDir = this.yawRate < 0 ? -1 : 1;
      this.spinTime = Math.max(0, this.spinTime - dt);
      this._spinVis += this._spinDir * 11 * dt;
    } else if (this._spinVis !== 0) {
      const target = Math.round(this._spinVis / TWO_PI + this._spinDir * 0.35) * TWO_PI;
      const step = 11 * dt;
      if (Math.abs(target - this._spinVis) <= step) this._spinVis = 0;
      else this._spinVis += Math.sign(target - this._spinVis) * step;
    }
    if (this.boostTime > 0) this.boostTime = Math.max(0, this.boostTime - dt);
    if (!(this.boostTime > 0)) this.boostLevel = 0;
    const c = this.controls;
    const steerIn = this.spinTime > 0 ? 0 : clamp(+c.steer || 0, -1, 1);
    this.steerAngle += clamp(steerIn - this.steerAngle, -12 * dt, 12 * dt);

    if (track) {
      const p = track.project(this.pos, this._hasTrack ? this.trackT : undefined);
      this._hasTrack = true;
      this.trackT = p.t; this.lateral = p.lateral; this.halfWidth = p.halfWidth; this.branch = p.branch ?? -1;
      let gy = p.y;
      const rc = track.rampContact ? track.rampContact(this.pos.x, this.pos.z, 0, _rc) : null;
      if (rc && rc.inside && this.pos.y > p.y + rc.h - 0.9) gy += rc.h;   // on a ramp
      this._groundY = gy;
      if (this.onGround || this.pos.y < gy) this.pos.y = gy;     // stay glued to the local road surface
    }
    const y = this.pos.y;
    const vy = this._pupY === undefined ? 0 : clamp((y - this._pupY) / dt, -25, 25);
    this._pupY = y;
    if (this.onGround) { this._vy += (vy - this._vy) * ease(12, dt); this.airTime = 0; }
    else { this._vy = Number.isFinite(this.vel.y) ? this.vel.y : vy; this.airTime += dt; }

    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const prev = this.speed;
    this.speed = this.vel.x * sh + this.vel.z * ch;
    this.sideSpeed = this.vel.x * ch - this.vel.z * sh;
    this.slip = this.sideSpeed;
    this._animate(dt, clamp((this.speed - prev) / dt, -80, 80), !!c.handbrake);
    this._syncMesh();
  }

  /** (multiplayer) call after teleporting a puppet so the next update does a global track search */
  puppetSnap() { this._hasTrack = false; this._pupY = undefined; }

  // ---- visuals ------------------------------------------------------------------------------------------
  _animate(dt, ax, handbrake) {
    const vf = this.speed;
    // chassis pitch: follow the slope on the ground, the flight path in the air
    let pitchT = this._pitch;
    if (this.onGround) {
      if (Math.abs(vf) > 2) pitchT = Math.atan2(this._vy, Math.abs(vf)) * (vf > 0 ? 1 : -1);
    } else {
      pitchT = clamp(Math.atan2(this._vy, Math.max(6, Math.abs(vf))) * 0.55, -0.45, 0.45);
    }
    pitchT = clamp(pitchT, -0.5, 0.5);
    this._pitch += (pitchT - this._pitch) * ease(this.onGround ? 10 : 5, dt);

    // body roll (lean out of the corner) and pitch (squat / dive)
    const latAcc = this.onGround ? this.yawRate * vf - this.slip * 2.0 : 0;
    const rollT = clamp(latAcc * 0.0035 * this._rollGain, -0.2, 0.2);
    const pitchB = clamp(-ax * 0.0025 * this._rollGain, -0.1, 0.12);
    const k = ease(9, dt);
    this._bodyRoll += (rollT - this._bodyRoll) * k;
    this._bodyPitch += (pitchB - this._bodyPitch) * k;

    // rough surfaces shake the body (visual only)
    const sf = this.onGround ? this.surface : null;
    if (sf && sf.bump > 0 && Math.abs(vf) > 2) {
      this._bumpPhase += Math.abs(vf) * dt * 2.3;
      const a = sf.bump * Math.min(1, Math.abs(vf) / 15);
      this._bumpY = a * 0.035 * (Math.sin(this._bumpPhase * 1.7) + Math.sin(this._bumpPhase * 2.9 + 1));
      this._bodyRoll += a * 0.02 * Math.sin(this._bumpPhase * 2.3 + 2);
    } else this._bumpY = 0;

    // landing squash spring
    this._squashVel += (-260 * this._squash - 16 * this._squashVel) * dt;
    this._squash = clamp(this._squash + this._squashVel * dt, -0.14, 0.07);

    // whippy antenna
    const axc = clamp(ax, -60, 60);
    this._antXv += (-140 * this._antX - 7 * this._antXv - axc * 0.9) * dt;
    this._antX = clamp(this._antX + this._antXv * dt, -0.7, 0.7);
    this._antZv += (-140 * this._antZ - 7 * this._antZv + clamp(latAcc, -70, 70) * 0.6) * dt;
    this._antZ = clamp(this._antZ + this._antZv * dt, -0.7, 0.7);

    // brake lights flare on the brakes (or the handbrake), then fade back
    const c = this.controls;
    const braking = this.onGround && ((c.throttle < -0.05 && vf > 0.8) || (handbrake && Math.abs(vf) > 1));
    this._brake += ((braking ? 1 : 0) - this._brake) * ease(braking ? 30 : 8, dt);

    // moving parts (see createCarMesh): ease toward the ultimate's state, then pose them
    if (this._parts) {
      this._ulti += ((this.ultiOn ? 1 : 0) - this._ulti) * ease(this.ultiOn ? 7 : 3, dt);
      animateCarParts(this._parts, this._ulti, dt, vf);
    }

    // wheels
    this._wheelSpin += vf * dt;
    if (!(handbrake && this.onGround)) this._rearSpin += vf * dt;
  }

  _syncMesh() {
    const m = this.mesh;
    m.position.copy(this.pos);
    const tr = this.trick;
    if (tr) {
      // air trick: a visual rotation about the car's centre (heading and velocity are untouched)
      const ang = this._trickDir * TWO_PI * tr.progress;
      _qB.setFromEuler(_eu.set(-this._pitch, this.heading + this._spinVis, 0, 'YXZ'));
      _qT.setFromAxisAngle(this._trickAxis === 0 ? AXIS_X : this._trickAxis === 1 ? AXIS_Y : AXIS_Z, ang);
      m.quaternion.copy(_qB).multiply(_qT);
      const ph = TRICK_PIVOT * (this.sizeMul > 0 ? this.sizeMul : 1);
      _tv.set(0, ph, 0).applyQuaternion(_qT);
      _tv.set(-_tv.x, ph - _tv.y, -_tv.z).applyQuaternion(_qB);
      m.position.add(_tv);
    } else {
      const wob = this._wobble > 0 ? Math.sin(this._wobble * 34) * 0.16 * (this._wobble / WOBBLE_TIME) : 0;
      m.rotation.set(-this._pitch, this.heading + this._spinVis, wob, 'YXZ');
    }
    const body = this._body;
    if (body) {
      body.rotation.set(this._bodyPitch, 0, this._bodyRoll);
      body.position.y = this._squash + this._bumpY;
    }
    const w = this._wheels;
    if (w) {
      const r = this._radii;
      w[0].rotation.x = this._wheelSpin / r[0];
      w[1].rotation.x = this._wheelSpin / r[1];
      w[2].rotation.x = this._rearSpin / r[2];
      w[3].rotation.x = this._rearSpin / r[3];
      const sa = this.steerAngle * 0.5;
      this._pivots[0].rotation.y = sa;
      this._pivots[1].rotation.y = sa;
    }
    if (this._antenna) {
      this._antenna.rotation.x = this._antBaseX + this._antX;
      this._antenna.rotation.z = this._antZ;
    }
    if (this._tail) this._tail.emissiveIntensity = TAIL_IDLE + (TAIL_BRAKE - TAIL_IDLE) * this._brake;
    const blob = this._blob;
    if (blob) {
      // stay on the ground under the car, shrink and fade out with height; hidden during air tricks
      const sy = m.scale.y > 0.01 ? m.scale.y : 1;
      const h = Math.max(0, this.pos.y - this._groundY);
      blob.visible = !tr && h < 3;
      if (blob.visible) {
        blob.position.y = 0.015 - h / sy;
        const k = 1 - Math.min(0.7, h * 0.3);
        blob.scale.x = blob.userData.sx * k;
        blob.scale.z = blob.userData.sz * k;
      }
    }
  }
}
