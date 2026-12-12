// Toyz Race — AI driver: pure-pursuit steering on the centreline (with lane offset), corner speed from a
// precomputed curvature profile, obstacle / traffic avoidance, stuck + wrong-way recovery, mild rubber band.
// "Game feel" additions (CONTRACT-FEEL.md 1.6): real handbrake drifts through long corners (the same drift charge
// and boost as the player), air tricks when the flight is long enough, mega / table ramps, never a shortcut ramp,
// moving hazards, slow surfaces, `wantsSpecial`.
import { Vector3 } from 'three';
import { maxYawRate, maxLateralAccel, brakeDecel, wrapAngle, GRAVITY, TRICK_TIME } from './car.js';

const _hz = new Vector3();

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---- per-track cached analysis ---------------------------------------------------------------------------
const trackCache = new WeakMap();

export function analyseTrack(track) {
  let info = trackCache.get(track);
  if (info) return info;
  const length = track.length || 600;
  const n = Math.max(64, Math.min(1024, Math.round(length / 2)));
  const ds = length / n;
  const head = new Float32Array(n);
  const curv = new Float32Array(n);
  const hw = new Float32Array(n);
  let rightSign = 0;
  for (let i = 0; i < n; i++) {
    const s = track.sample(i / n);
    head[i] = Math.atan2(s.tangent.x, s.tangent.z);
    hw[i] = s.halfWidth;
    // is the track's `right` really the right-hand side? (tangent x up)
    rightSign += s.right.x * -s.tangent.z + s.right.z * s.tangent.x;
  }
  rightSign = rightSign >= 0 ? 1 : -1;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    raw[i] = wrapAngle(head[(i + 1) % n] - head[(i + n - 1) % n]) / (2 * ds); // + = turning left
  }
  for (let i = 0; i < n; i++) { // light smoothing
    curv[i] = 0.25 * raw[(i + n - 1) % n] + 0.5 * raw[i] + 0.25 * raw[(i + 1) % n];
  }
  // obstacles / pads in track coordinates
  // (each tagged with the road it is on: -1 the main loop, else a branch index)
  const obstacles = (track.obstacles || []).map((o) => {
    const p = track.project(new Vector3(o.x, 0, o.z));
    return { t: p.t, lateral: p.lateral, radius: o.radius, branch: p.branch ?? -1 };
  });
  const pads = (track.boostPads || []).map((o) => {
    const p = track.project(new Vector3(o.x, 0, o.z));
    return { t: p.t, lateral: p.lateral, radius: o.radius, branch: o.branch ?? p.branch ?? -1 };
  });
  // jump ramps: t of the low front edge, lane, half width, length along the road, plus the lane interval the
  // whole footprint covers (a ramp can be yawed against the road) and whether it is a shortcut (never taken)
  const ramps = (track.ramps || []).map((r) => {
    const p = track.project(new Vector3(r.x, 0, r.z));
    const t = p.t, lateral = p.lateral;
    let lat0 = Infinity, lat1 = -Infinity, d1 = 0;
    for (const [u, v] of [[0, -r.hw], [0, r.hw], [r.len, -r.hw], [r.len, r.hw]]) {
      const q = track.project(new Vector3(r.x + r.fx * u + r.lx * v, 0, r.z + r.fz * u + r.lz * v), t);
      lat0 = Math.min(lat0, q.lateral); lat1 = Math.max(lat1, q.lateral);
      d1 = Math.max(d1, along(t, q.t, length));
    }
    const skew = Math.abs(r.yaw || 0) > 0.3;       // aims across the road: not something to line up for
    const lip = (r.hEnd !== undefined ? r.hEnd : r.h) > 0.3;
    const slope = lip ? (r.exitSlope !== undefined ? r.exitSlope : r.h / r.len) : 0;
    // (how steeply it throws a fast car up: a table-top has no lip, but its up-slope still sends one flying)
    const kick = lip ? slope : r.type === 'table' && r.h > 0 ? r.h / (r.len * 0.32) : 0;
    return { t, lateral, hw: r.hw, len: Math.max(r.len, d1), lat0, lat1, shortcut: r.shortcut === true || skew, lip, slope, kick, branch: p.branch ?? -1 };
  });
  // slow / slippery surface zones worth steering round
  const zones = (track.surfaces || []).filter((z) => z && (z.drag > 0.08 || z.grip < 0.65))
    .map((z) => {
      const t0 = z.t0 - Math.floor(z.t0), t1 = z.t1 - Math.floor(z.t1), grip = z.grip > 0 ? Math.min(1, z.grip) : 1;
      // corner grip the driver plans with on it: a short patch is skated over (the car runs a little wide), a
      // long one has to be driven at what the surface really holds
      const len = (t1 - t0 - Math.floor(t1 - t0)) * length;
      const keep = clamp(0.55 - ((len - 30) / 20) * 0.4, 0.15, 0.55);
      return { t0, t1, lat0: Math.min(z.lat0, z.lat1), lat1: Math.max(z.lat0, z.lat1), grip, drag: z.drag || 0, gripK: keep + (1 - keep) * grip, branch: z.branch ?? -1, len };
    });
  // crests: where a fast car leaves the ground (no braking in the air, so no drift boost into one)
  const crest = new Uint8Array(n);
  {
    const w = Math.max(1, Math.round(5 / ds));
    const yAt = (i) => track.sample((((i % n) + n) % n) / n).pos.y;
    for (let i = 0; i < n; i++) {
      const y2 = (yAt(i + w) - 2 * yAt(i) + yAt(i - w)) / (w * ds * w * ds);
      if (y2 < -0.012) crest[i] = 1;
    }
  }
  // corners long enough for a drift: runs of one-signed curvature (radius < 45)
  const corners = [];
  const cornerAt = new Int16Array(n).fill(-1);
  {
    const K = 0.022;
    let start = 0;
    while (start < n && Math.abs(curv[start]) > K) start++;      // begin the scan on a straight
    if (start < n) {
      let i = 0;
      while (i < n) {
        const a = (start + i) % n;
        if (Math.abs(curv[a]) <= K) { i++; continue; }
        const sign = curv[a] > 0 ? 1 : -1;
        let j = i, angle = 0, kMax = 0, gap = 0, last = i;
        while (j < n) {
          const b = (start + j) % n, k = curv[b] * sign;
          if (k > K) { angle += k * ds; kMax = Math.max(kMax, k); last = j; gap = 0; }
          else if (k < -K * 0.5 || ++gap > 2) break;
          j++;
        }
        const len = (last - i + 1) * ds;
        if (len >= 15 && angle >= 0.5 && kMax < 0.14) {
          const c = { i0: (start + i) % n, len, angle, sign, kMax, clear: true };
          const t0 = c.i0 / n;
          for (const o of obstacles) { const d = along(t0, o.t, length); if (o.branch < 0 && d > -8 && d < len + 8) c.clear = false; }
          for (const r of ramps) { const d = along(t0, r.t, length); if (r.branch < 0 && d > -r.len - 10 && d < len + 42) c.clear = false; }
          for (const z of zones) { if (z.branch < 0 && z.grip < 0.65 && (along(t0, z.t0, length) < len && along(t0, z.t1, length) > 0)) c.clear = false; }
          for (let q = 0, e = Math.round((len + 45) / ds); q <= e; q++) if (crest[(c.i0 + q) % n]) c.clear = false;
          if (c.clear) { for (let q = i; q <= last; q++) cornerAt[(start + q) % n] = corners.length; corners.push(c); }
        }
        i = last + 1;
      }
    }
  }
  // alternate routes: curvature along each (indexed like the main profile, by t) and a rough time for either way
  const branches = (track.branches || []).map((B) => analyseBranch(track, B, n, length, curv, zones, pads));
  info = { length, n, ds, curv, hw, rightSign, obstacles, pads, ramps, zones, corners, cornerAt, crest, branches };
  trackCache.set(track, info);
  return info;
}

/** one branch: curvature by main-profile index over [t0, t1], the clear stretch, and the time either way costs */
function analyseBranch(track, B, n, length, curv, zones, pads) {
  const bi = B.index, bcurv = new Float32Array(n), inside = new Uint8Array(n);
  const s = { pos: new Vector3(), tangent: new Vector3(), right: new Vector3(), halfWidth: 0 };
  const hAt = (t) => { track.sample(t, s, bi); return Math.atan2(s.tangent.x, s.tangent.z); };
  const raw = new Float32Array(n), arc = new Float32Array(n);
  const i0 = Math.ceil(B.t0 * n), i1 = Math.floor(B.t1 * n);
  for (let i = i0; i <= i1; i++) {
    const ta = Math.max(B.t0, (i - 1) / n), tb = Math.min(B.t1, (i + 1) / n);
    track.sample(ta, s, bi); const ax = s.pos.x, az = s.pos.z;
    track.sample(tb, s, bi); const d = Math.hypot(s.pos.x - ax, s.pos.z - az) || 1e-3;
    raw[i % n] = wrapAngle(hAt(tb) - hAt(ta)) / d;
    arc[i % n] = d / Math.max(1e-6, (tb - ta) * n);                 // branch units per main-profile step
    inside[i % n] = 1;
  }
  for (let i = i0; i <= i1; i++) {
    const a = raw[Math.max(i0, i - 1) % n], b = raw[i % n], c = raw[Math.min(i1, i + 1) % n];
    bcurv[i % n] = 0.25 * a + 0.5 * b + 0.25 * c;
  }
  // a rough lap-time model (nominal car): corners at the speed the grip allows, slow surfaces, boost pads
  const V = 30, A = 34, ds = length / n;   // (ds: one main-profile step)
  const cost = (k, d) => d / Math.min(V, Math.sqrt(A / Math.max(1e-4, Math.abs(k))));
  let tMain = 0, tBranch = 0;
  for (let i = i0; i <= i1; i++) { tMain += cost(curv[i % n], ds); tBranch += cost(bcurv[i % n], arc[i % n]); }
  for (const z of zones) {
    const mid = (z.t0 + ((z.t1 - z.t0 + 1) % 1) / 2) % 1;
    if (mid < B.t0 || mid > B.t1) continue;
    const pen = ((z.len || 20) / V) * (z.drag * 1.6 + (1 - z.grip) * 0.5) * 0.6;   // (a lane round it, often)
    if (z.branch === bi) tBranch += pen; else if (z.branch === -1) tMain += pen;
  }
  for (const p of pads) {
    if (p.t < B.t0 || p.t > B.t1) continue;
    if (p.branch === bi) tBranch -= 0.3; else if (p.branch === -1) tMain -= 0.3;
  }
  // crests along it, as for the main road (a branch has its own humps and its own way down a hill)
  const bcrest = new Uint8Array(n);
  {
    const w = Math.max(1, Math.round(5 / ds));
    const at = (i) => { track.sample(Math.min(B.t1, Math.max(B.t0, i / n)), s, bi); return s.pos; };
    for (let i = i0 + w; i <= i1 - w; i++) {
      const a = at(i - w).clone(), b = at(i).clone(), c = at(i + w);
      const d1 = Math.hypot(b.x - a.x, b.z - a.z) || 1e-3, d2 = Math.hypot(c.x - b.x, c.z - b.z) || 1e-3;
      const y2 = ((c.y - b.y) / d2 - (b.y - a.y) / d1) / (0.5 * (d1 + d2));
      if (y2 < -0.012) bcrest[i % n] = 1;
    }
  }
  return { index: bi, t0: B.t0, t1: B.t1, tSplit: B.tSplit, side: B.side, halfWidth: B.halfWidth, bcurv, bcrest, inside, tMain, tBranch, gain: (tMain - tBranch) / Math.max(1, tMain) };
}

/** signed distance along the track from t0 to t1 in units, wrapped to (-L/2, L/2] */
function along(t0, t1, length) {
  let d = t1 - t0;
  d -= Math.round(d);
  return d * length;
}

let aiSeed = 1;
const _rs = { pos: new Vector3(), tangent: new Vector3(), right: new Vector3(), halfWidth: 0 };

export class AIDriver {
  constructor(car, opts = {}) {
    this.car = car;
    this.skill = clamp(opts.skill === undefined ? 0.7 : +opts.skill, 0, 1);
    this.wantsToFire = false;
    /** good moment for the signature power: straight road, racing (the race reads + clears it, like wantsToFire) */
    this.wantsSpecial = false;
    /** set by the race: AI progress minus player progress in track lengths (+ = AI ahead) */
    this.playerProgressDelta = 0;
    /** rubber band: how much it may ease off when ahead of the player / push on when behind (fractions) */
    this.ease = clamp(opts.ease === undefined ? 0.08 : +opts.ease, 0, 0.2);
    this.push = clamp(opts.push === undefined ? 0.06 : +opts.push, 0, 0.2);

    const seed = opts.seed === undefined ? aiSeed++ : +opts.seed;   // opts.seed: repeatable driver (tests)
    this._phase = seed * 1.913;
    this._lanePref = (((seed * 0.61803) % 1) - 0.5) * 1.4;  // -0.7..0.7 of usable half width
    this._lane = 0;
    this._time = 0;
    this._stuckTime = 0;
    this._reverseTime = 0;
    this._reverseSteer = 0;
    this._wrongTime = 0;
    this._fireCooldown = 1.5 + (seed % 5) * 0.6;
    this._specialCooldown = 2 + (seed % 4) * 0.7;
    this._seed = seed;
    /** drift in progress: corner index (-1: none), cool-down before the next one, corners seen (for variety) */
    this._drift = -1; this._driftExit = 0; this._driftCool = 0; this._driftSeen = -1; this._driftCount = 0;
    this._trickCount = seed; this._trickHold = false;
    this._hzT = 0; this._hzN = 0; this._hz = []; this._hzSide = []; this._hzDir = [];   // predicted hazard spots { t, lateral, radius } (refreshed every 0.1 s)
    this._laneInit = false;
    /** jump ramp decision: { i: ramp index, take } for the ramp ahead */
    this._rampPlan = null;
    /** alternate routes: the one being driven (-1: the main road) and the choice made for each fork ahead */
    this.route = -1;
    this._forkChoice = []; this._forkVisits = [];
    /** (extra) debug: current target speed */
    this.targetSpeed = 0;
  }

  update(dt, track, allCars) {
    const car = this.car;
    const c = car.controls;
    if (car.frozen) {
      c.throttle = 0; c.steer = 0; c.handbrake = false;
      this._stuckTime = 0; this._reverseTime = 0;
      return;
    }
    if (dt > 0.05) dt = 0.05;
    this._time += dt;
    const info = analyseTrack(track);
    const def = car.def;
    const skill = this.skill;
    const L = info.length;
    const speed = car.speed;
    const aspeed = Math.abs(speed);
    const hwHere = car.halfWidth || 8;
    if (!this._laneInit) { this._lane = car.lateral; this._laneInit = true; }

    // ---- route: at each fork, the main road or the branch (decided once per visit, weighted by how much
    // time it should save and by skill; a car that ends up on the other road just carries on along it) ----
    const BRS = info.branches;
    let route = -1;
    for (let b = 0; b < BRS.length; b++) {
      const B = BRS[b];
      const dIn = along(car.trackT, B.t0, L), dOut = along(car.trackT, B.t1, L);
      if (dIn > 0 && dIn < 70 + aspeed) {
        if (this._forkChoice[b] === undefined) {
          const visit = (this._forkVisits[b] = (this._forkVisits[b] || 0) + 1);
          const p = clamp(0.5 + B.gain * (2 + 5 * skill), 0.2, 0.8);
          const roll = (((this._seed * 0.754877 + b * 0.31 + visit * 0.569840) % 1) + 1) % 1;
          this._forkChoice[b] = roll < p;
        }
        if (this._forkChoice[b]) route = b;
      } else if (dIn <= 0 && dOut >= -4) {
        // knocked onto the other road (clear of the chosen one, not just where the two overlap): follow it out
        const want = this._forkChoice[b] === true, onB = car.branch === b;
        if (onB !== want) {
          const q = track.sample(car.trackT, _rs, want ? b : -1);
          const ex = car.pos.x - q.pos.x, ez = car.pos.z - q.pos.z;
          if (ex * ex + ez * ez > (q.halfWidth + 1.5) ** 2) this._forkChoice[b] = onB;
        }
        if (this._forkChoice[b]) route = b;
      } else this._forkChoice[b] = undefined;
    }
    this.route = route;
    const FC = this._forkChoice;
    /** the road this driver will be on at t: the branch it chose for the fork there, else the main loop
     * (several forks can be in view at once: one being driven, the next one already decided) */
    const roadAt = (t) => {
      for (let b = 0; b < BRS.length; b++) if (FC[b] === true && t >= BRS[b].t0 && t <= BRS[b].t1) return b;
      return -1;
    };
    /** an object on road `b` at t is in this driver's way: on the road it is on now and on its route there
     * (laterals are measured across one road, so nothing on the other road of a fork is lined up with) */
    const myRoad = car.branch ?? -1;
    const onMyWay = (b, t) => b === myRoad && b === roadAt(t);
    const curvAt = (idx) => {
      for (let b = 0; b < BRS.length; b++) if (FC[b] === true && BRS[b].inside[idx]) return BRS[b].bcurv[idx];
      return info.curv[idx];
    };
    const crestAt = (idx) => {
      for (let b = 0; b < BRS.length; b++) if (FC[b] === true && BRS[b].inside[idx]) return BRS[b].bcrest[idx];
      return info.crest[idx];
    };
    /** a fork it is taking the branch of is close ahead, or it is on one */
    let branchNear = (car.branch ?? -1) >= 0;
    for (let b = 0; b < BRS.length && !branchNear; b++) {
      if (FC[b] === true && along(car.trackT, BRS[b].t0, L) < 40 + aspeed && along(car.trackT, BRS[b].t1, L) > 0) branchNear = true;
    }

    // ---- rubber band ---------------------------------------------------------------------------------
    const rb = 1 - clamp((this.playerProgressDelta || 0) * 0.3, -this.push, this.ease);

    // ---- skill dependent limits -------------------------------------------------------------------------
    const top = car.topSpeedNow * clamp((0.8 + 0.2 * skill) * rb, 0.5, 1.02);
    // grip of the surface the car is on / about to reach in its lane (ice!)
    let gripAhead = car.surface && car.surface.grip > 0 ? Math.min(1, car.surface.grip) : 1;
    let gripK = 0.55 + 0.45 * gripAhead;
    for (let i = 0; i < info.zones.length; i++) {
      const z = info.zones[i];
      if (z.gripK >= gripK || z.branch !== roadAt(z.t0)) continue;
      if ((this._lane < z.lat0 - 0.5 || this._lane > z.lat1 + 0.5) && (car.lateral < z.lat0 - 0.5 || car.lateral > z.lat1 + 0.5)) continue;
      const d0 = along(car.trackT, z.t0, L);
      if (d0 < 8 + aspeed * 0.9 && along(car.trackT, z.t1, L) > 0) { gripAhead = z.grip; gripK = z.gripK; }
    }
    const aLat = maxLateralAccel(def) * (0.55 + 0.33 * skill) * rb * gripK;
    const aBrake = brakeDecel(def) * (0.5 + 0.35 * skill);

    // ---- corner speed: scan the curvature profile ahead ---------------------------------------------------
    const n = info.n, ds = info.ds;
    const fi = car.trackT * n;
    const i0 = Math.floor(fi);
    const margin = 3 + aspeed * (0.2 - 0.1 * skill);
    const horizon = (aspeed * aspeed) / (2 * aBrake) + margin + 12;
    const steps = Math.min(n, Math.ceil(horizon / ds));
    // the corner being drifted (or the one a drift could start in): what comes after it decides when to let go
    const dCorner = this._drift >= 0 ? this._drift : info.cornerAt[(i0 + Math.round((aspeed * 0.12) / ds)) % n];
    let dLeft = -1, steps2 = steps;
    if (dCorner >= 0) {
      const c = info.corners[dCorner];
      dLeft = along(car.trackT, c.i0 / n, L) + c.len;
      if (dLeft > 0) steps2 = Math.min(n, Math.max(steps, Math.ceil((dLeft + 40) / ds)));
    }
    let vAfter = 1e9, vExit = 1e9;      // speed limit now / at the corner exit from everything behind that corner
    let vTarget = top;
    let cornerSign = 0, cornerDist = 1e9;
    let flight = 0;                     // no braking in the air: road lost to a crest between here and a corner
    let crestDist = 1e9;                // (and no signature power just before one)
    for (let k = 0; k <= steps2; k++) {
      const idx = (i0 + k) % n;
      if (crestAt(idx) && flight === 0) { flight = aspeed * 0.2; crestDist = k * ds; }
      const kap = curvAt(idx);
      const ak = Math.abs(kap);
      if (ak < 0.004) continue;
      let v = Math.sqrt(aLat / ak);
      if (v < top) {
        // also respect the steering authority at that speed
        for (let it = 0; it < 6 && ak * v > 0.85 * maxYawRate(def, v); it++) v *= 0.93;
        const d = Math.max(0, k * ds - margin - flight);
        const vNow = Math.sqrt(v * v + 2 * aBrake * d);
        if (dLeft > 0 && k * ds > dLeft + 1) {
          if (vNow < vAfter) vAfter = vNow;
          const vE = Math.sqrt(v * v + 2 * aBrake * Math.max(0, k * ds - dLeft - margin));
          if (vE < vExit) vExit = vE;
        }
        if (k > steps) continue;
        if (vNow < vTarget) vTarget = vNow;
      }
      if (k > steps) continue;
      if (ak > 0.03 && cornerDist > 1e8 && k * ds < 45) { cornerDist = k * ds; cornerSign = kap > 0 ? 1 : -1; }
    }

    // ---- lane choice ------------------------------------------------------------------------------------
    const usable = Math.max(0.5, hwHere - car.radius - 0.9);
    let laneT;
    if (cornerSign !== 0) {
      // inside of the upcoming corner; "left turn" (kap>0) inside = left = -right
      laneT = -cornerSign * info.rightSign * usable * (0.3 + 0.25 * skill);
    } else {
      laneT = this._lanePref * usable + Math.sin(this._time * 0.35 + this._phase) * (1 - skill) * 1.2;
    }
    // forks: from just before a fork until the two roads have parted, keep to the side the chosen way leaves by
    // (the inside of a branch's first corner - or of the main road's - can be the wall that splits them)
    for (let b = 0; b < BRS.length; b++) {
      const B = BRS[b];
      if (!(B.tSplit > B.t0)) continue;
      const dIn = along(car.trackT, B.t0, L), dS = along(car.trackT, B.tSplit, L);
      if (dIn > 16 + aspeed * 0.6 || dS < -4) continue;
      if (FC[b] === true) {
        const uB = Math.max(0.5, B.halfWidth - car.radius - 0.9);
        laneT = B.side * Math.max(laneT * B.side, uB * 0.45);
      } else laneT = B.side * Math.min(laneT * B.side, usable * 0.25);
    }

    // slow surfaces: take the clean side when that is a small detour
    for (let i = 0; i < info.zones.length; i++) {
      const z = info.zones[i];
      if ((z.drag <= 0.08 && z.grip >= 0.65) || !onMyWay(z.branch, z.t0)) continue;
      const d0 = along(car.trackT, z.t0, L);
      if (d0 > 12 + aspeed * 0.9 || along(car.trackT, z.t1, L) < -1) continue;
      if (laneT < z.lat0 - 0.9 || laneT > z.lat1 + 0.9) continue;
      const left = z.lat0 - 1.2, right = z.lat1 + 1.2;
      const okL = left > -usable, okR = right < usable;
      let cand = okL && okR ? (Math.abs(left - car.lateral) < Math.abs(right - car.lateral) ? left : right) : okL ? left : okR ? right : laneT;
      if (Math.abs(cand - car.lateral) < 3 + 3 * skill + (d0 > 0 ? d0 * 0.1 : 0)) laneT = cand;
    }

    // boost pads: line up for one if it is close to the plan
    if (skill > 0.25) {
      for (let i = 0; i < info.pads.length; i++) {
        const p = info.pads[i];
        if (!onMyWay(p.branch, p.t)) continue;
        const d = along(car.trackT, p.t, L);
        if (d > 2 && d < 45 && Math.abs(p.lateral - car.lateral) < 5) { laneT = p.lateral; break; }
      }
    }

    // other cars: overtake / don't rear-end
    let blockSpeed = -1;
    let fireTarget = false, tailgater = false;
    if (allCars) {
      const lookD = 5 + aspeed * 0.55;
      for (let i = 0; i < allCars.length; i++) {
        const o = allCars[i];
        if (o === car) continue;
        const d = along(car.trackT, o.trackT, L);
        // (the same t on the other road of a fork is somewhere else entirely)
        if ((o.branch ?? -1) !== (car.branch ?? -1)) { const ex = o.pos.x - car.pos.x, ez = o.pos.z - car.pos.z; if (ex * ex + ez * ez > (Math.abs(d) + 6) ** 2) continue; }
        const dl = o.lateral - car.lateral;
        if (d > 0.5 && d < lookD && o.speed < speed + 2) {
          if (Math.abs(o.lateral - laneT) < 2.4) {
            // pass on the side with more room (prefer the side we are already on)
            let side = dl > 0 ? -1 : 1;
            let cand = o.lateral + side * 2.7;
            if (Math.abs(cand) > usable) { side = -side; cand = o.lateral + side * 2.7; }
            if (Math.abs(cand) > usable) cand = clamp(cand, -usable, usable);
            laneT = cand;
          }
          if (d < 4.5 && Math.abs(dl) < 1.7) blockSpeed = blockSpeed < 0 ? o.speed : Math.min(blockSpeed, o.speed);
        } else if (Math.abs(d) <= 2.4 && Math.abs(dl) < 2.6) {
          laneT += dl > 0 ? -1.0 : 1.0; // side by side: give room
        }
        if (d > 5 && d < 34 && Math.abs(dl) < 2.2) fireTarget = true;
        if (d < -1.5 && d > -9 && Math.abs(dl) < 2.5) tailgater = true;
      }
    }

    // static obstacles (highest priority)
    {
      const lookD = 12 + aspeed * 0.95;
      for (let i = 0; i < info.obstacles.length; i++) {
        const o = info.obstacles[i];
        if (!onMyWay(o.branch, o.t)) continue;
        const d = along(car.trackT, o.t, L);
        if (d < -2.5 || d > lookD) continue;
        const clear = o.radius + car.radius + 0.9;
        if (Math.abs(o.lateral - laneT) < clear) {
          const left = o.lateral - clear, right = o.lateral + clear;
          const okL = left > -usable - 0.3, okR = right < usable + 0.3;
          if (okL && okR) laneT = Math.abs(left - car.lateral) < Math.abs(right - car.lateral) ? left : right;
          else if (okL) laneT = left;
          else if (okR) laneT = right;
          else laneT = o.lateral > 0 ? -usable : usable;
        }
      }
    }
    // moving hazards: go round where the hazard will be when the car gets there, behind it rather than across
    // its path; brake only when there is no way round in time
    let hazardBrake = -1;
    const hazards = track.hazards;
    if (hazards && hazards.length) {
      this._hzT -= dt;
      if (this._hzT <= 0) {
        // every 0.1 s: where each live hazard is on the road and how fast it moves across / along it
        this._hzT = 0.1; this._hzN = 0;
        for (let i = 0; i < hazards.length; i++) {
          const h = hazards[i];
          if (!h || (h.active === false && !h.warn)) continue;
          if (Math.hypot(h.x - car.pos.x, h.z - car.pos.z) > 25 + aspeed * 1.8) continue;
          const vx = h.vx || 0, vz = h.vz || 0;
          let p = track.project(_hz.set(h.x, 0, h.z));
          const t0 = p.t, l0 = p.lateral, b0 = p.branch ?? -1;
          p = track.project(_hz.set(h.x + vx * 0.25, 0, h.z + vz * 0.25), t0);
          let e = this._hz[this._hzN];
          if (!e) e = this._hz[this._hzN] = { id: 0, t: 0, lateral: 0, radius: 0, vl: 0, va: 0, branch: -1 };
          e.id = i; e.t = t0; e.lateral = l0; e.radius = (h.radius || 1) + 0.4; e.branch = b0;
          const same = (p.branch ?? -1) === b0;
          e.vl = same ? (p.lateral - l0) * 4 : 0; e.va = same ? along(t0, p.t, L) * 4 : 0;
          this._hzN++;
        }
      }
      for (let k = 0; k < this._hzN; k++) {
        const o = this._hz[k];
        const d = along(car.trackT, o.t, L);
        if (d < -2 || d > 12 + aspeed * 1.2 || !onMyWay(o.branch, o.t)) { this._hzSide[o.id] = 0; continue; }
        const ta = Math.min(2, Math.max(0, d) / Math.max(6, aspeed - o.va));       // time until the car is there
        const lp = clamp(o.lateral + o.vl * ta, -hwHere - 2, hwHere + 2);            // where it will be then
        const clear = o.radius + car.radius + 1.0;
        const behind = o.vl > 0.8 ? -1 : o.vl < -0.8 ? 1 : 0;                       // the side it is leaving
        const lead = Math.abs(o.vl) * 0.35;                                         // extra room when crossing its path
        // one decision per encounter (no dithering in front of it), taken again only when it turns round
        let side = this._hzSide[o.id] || 0;
        if (side !== 0 && this._hzDir[o.id] !== behind) side = 0;
        if (side !== 0 || Math.abs(lp - laneT) < clear + lead) {
          if (side === 0) {
            side = behind !== 0 ? behind : car.lateral < lp ? -1 : 1;
            // no room on that side at all (it hugs that wall): the other one
            if (Math.abs(lp + side * clear) > usable + 1.5 && Math.abs(lp - side * (clear + lead)) <= usable + 0.3) side = -side;
            this._hzSide[o.id] = side; this._hzDir[o.id] = behind;
          }
          laneT = clamp(lp + side * (clear + (side === behind ? 0 : lead)), -usable, usable);
        }
        // it will still be where the car is heading: slow down and let it move on. Not when crossing ahead of it
        // (slowing there is how to get caught), unless it is right in front
        const gap = Math.abs(lp - car.lateral);
        if (d > 0 && gap < clear - 0.3 && (side === 0 || side === behind || d < 9) && ta < (clear - gap) / (2.5 + 2.5 * skill) + 0.15) {
          const v = Math.sqrt(2 * aBrake * Math.max(0, d - 6)) + 4;
          hazardBrake = hazardBrake < 0 ? v : Math.min(hazardBrake, v);
        }
      }
    }
    // jump ramps: the sides are solid. Each ramp gets one decision when it comes into view: good drivers take
    // the jump when they can line up in time, everyone else steers clear of the wedge. Keeping the decision
    // stops a car swerving back and forth across the wedge's side; it only changes when a car is knocked off
    // its line at the last moment (steer clear on the side it is on) or is lined up anyway (go over).
    let rampNear = false, rampSoon = false;
    for (let i = 0; i < info.ramps.length; i++) {
      const r = info.ramps[i];
      if (r.branch !== roadAt(r.t)) continue;
      const d = along(car.trackT, r.t, L);
      if (d > -r.len - 1 && d < 8 + aspeed * 0.7) rampSoon = true;
      if (r.branch !== myRoad) continue;                                // (lined up with once on its road)
      if (d < -r.len - 1 || d > 14 + aspeed * 1.1) {
        if (this._rampPlan && this._rampPlan.i === i) this._rampPlan = null; // passed (or not reached yet)
        continue;
      }
      const off = Math.abs(car.lateral - r.lateral);
      let plan = this._rampPlan;
      if (!plan || plan.i !== i) {
        const reach = Math.min(r.hw + 3, r.hw - 0.4 + 0.16 * Math.max(0, d - 4));
        // (a shortcut ramp aims off the road: never lined up for; nor is a jump that comes down on ice / a spill)
        let slick = false;
        if (r.lip && info.zones.length) {
          const v = def.topSpeed * 1.1, land = r.len + (v * 2 * (v * r.slope * 1.05 + 2)) / GRAVITY;
          for (let q = 0; q < info.zones.length; q++) {
            const z = info.zones[q];
            if (z.grip < 0.65 && r.lateral > z.lat0 - 1 && r.lateral < z.lat1 + 1 && along(r.t, z.t0, L) < land + 0.45 * v && along(r.t, z.t1, L) > land - 6) slick = true;
          }
        }
        // (nor one that would carry it past the way in to a branch it means to take: it could not turn off in the
        // air. A branch runs on top of the main road for a few lengths after its fork, so landing on that is fine)
        let overFork = false;
        if (r.kick > 0) {
          const v = Math.max(def.topSpeed * 1.1, aspeed * 1.05), land = r.len + (v * 2 * (v * r.kick * 1.05 + 2)) / GRAVITY;
          for (let b = 0; b < BRS.length; b++) {
            if (FC[b] !== true || b === r.branch) continue;
            const a0 = along(r.t, BRS[b].t0, L);
            if (a0 > 0 && a0 < land + 4) overFork = true;
          }
        }
        plan = this._rampPlan = { i, take: !r.shortcut && !slick && !overFork && skill > 0.25 && d > 4 && off < reach, slick: slick || overFork };
      }
      if (!r.shortcut && !plan.slick) {
        if (plan.take && d < 2.5 && off > r.hw - 0.3) plan.take = false;
        else if (!plan.take && d < 1.5 && off < r.hw - 0.4) plan.take = true;
      }
      rampNear = true;
      if (plan.take) {
        laneT = r.lateral;
      } else {
        const m = car.radius + 0.8;
        const left = r.lat0 - m, right = r.lat1 + m;
        if (laneT > left && laneT < right) {
          const okL = left > -usable - 0.3, okR = right < usable + 0.3;
          if (okL && okR) laneT = car.lateral < (r.lat0 + r.lat1) / 2 ? left : right;
          else laneT = okL ? left : right;
        }
      }
      break;
    }
    laneT = clamp(laneT, -usable, usable);
    const laneRate = 5 + 4 * skill;
    this._lane += clamp(laneT - this._lane, -laneRate * dt, laneRate * dt);

    // ---- look-ahead target + pure pursuit ---------------------------------------------------------------
    const Ld = clamp(4.5 + aspeed * 0.32, 5, 17);
    let tl = car.trackT + Ld / L;
    tl -= Math.floor(tl);
    const s = track.sample(tl, undefined, roadAt(tl));
    const lane = clamp(this._lane, -(s.halfWidth - car.radius - 0.6), s.halfWidth - car.radius - 0.6);
    const dx = s.pos.x + s.right.x * lane - car.pos.x;
    const dz = s.pos.z + s.right.z * lane - car.pos.z;
    const err = wrapAngle(Math.atan2(dx, dz) - car.heading);
    const aerr = Math.abs(err);
    const dist = Math.hypot(dx, dz) || 1;

    // ---- drift: hold the handbrake through a long corner, let go at the exit (the boost is the car's) ----
    this._driftCool -= dt;
    const grounded = car.onGround !== false;
    const latRate = dt > 0 && this._latPrev !== undefined ? clamp((car.lateral - this._latPrev) / dt, -30, 30) : 0;
    this._latPrev = car.lateral;
    if (this._drift >= 0) {
      const c = info.corners[this._drift];
      const left = c ? along(car.trackT, c.i0 / n, L) + c.len : -1;      // corner still ahead of the car
      const sp = Math.hypot(car.speed, car.sideSpeed || 0);
      const outside = -c.sign * info.rightSign * car.lateral;            // + = toward the outside wall
      // (let go in time to brake in a straight line for whatever follows the corner)
      const atWall = Math.abs(car.lateral + latRate * 0.35) > usable;       // sliding toward a wall
      const done = left < aspeed * 0.1 + 1 || (car.driftTier >= 3 && left < aspeed * 0.5) || sp > vAfter - 2 || atWall;
      const abort = !grounded || car.spinTime > 0 || this._reverseTime > 0 || aerr > 1.1 || sp < def.topSpeed * 0.5 ||
        outside > usable - 0.2 || blockSpeed >= 0 || hazardBrake >= 0 || rampSoon || (car.surface && car.surface.grip < 0.65);
      if (abort) { this._drift = -1; this._driftExit = 0; this._driftCool = 1.2; }
      else if (this._driftExit > 0) {
        // straightening up: the handbrake stays on until the nose points down the road again, so the car does
        // not shoot off along its nose (which looks into the corner) when the tyres bite
        this._driftExit -= dt;
        if (this._driftExit <= 0 || aerr < 0.12) { this._drift = -1; this._driftExit = 0; this._driftCool = 0.4; }
      } else if (done) this._driftExit = 0.35;
    } else if (skill > 0.5 && this._driftCool <= 0 && grounded && this._reverseTime <= 0 && !(car.spinTime > 0) && !(car.boostTime > 0.15) &&
               !branchNear &&
               blockSpeed < 0 && hazardBrake < 0 && !rampSoon && aspeed > def.topSpeed * 0.6 && aerr < 0.5) {
      const ci = info.cornerAt[(i0 + Math.round((aspeed * 0.12) / ds)) % n];
      if (ci >= 0) {
        const c = info.corners[ci];
        const left = along(car.trackT, c.i0 / n, L) + c.len;
        if (ci !== this._driftSeen) { this._driftSeen = ci; this._driftCount++; }
        // not every corner at medium skill (repeatable per driver / corner / visit)
        const roll = ((this._seed * 7 + ci * 13 + this._driftCount * 5) % 10) / 10;
        if (roll < (skill - 0.5) / 0.3 && left > aspeed * 0.85 && speed < vTarget + 3 && vExit > Math.min(aspeed, def.topSpeed * 0.85) + 5 && Math.abs(car.lateral) < usable - 0.8) this._drift = ci;
      }
    }
    const drifting = this._drift >= 0;

    let steer;
    if (aerr > 1.35) steer = err > 0 ? 1 : -1;
    else if (drifting && !(this._driftExit > 0)) {
      // in a slide the nose points into the corner: chase the target with the direction of travel instead
      const vv = Math.max(aspeed, 4);
      const errC = wrapAngle(Math.atan2(dx, dz) - Math.atan2(car.vel.x, car.vel.z));
      const yawWanted = (2 * vv * Math.sin(errC)) / dist;
      steer = clamp((yawWanted / Math.max(0.3, maxYawRate(def, vv) * 1.3)) * 1.5, -1, 1);
    } else {
      const vv = Math.max(aspeed, 4);
      const yawWanted = (2 * vv * Math.sin(err)) / dist;
      steer = clamp((yawWanted / Math.max(0.3, maxYawRate(def, vv))) * 1.25, -1, 1);
    }
    steer += (1 - skill) * 0.14 * Math.sin(this._time * 2.3 + this._phase) * Math.min(1, aspeed / 10);
    if (!car.onGround && car.airTime >= 0.07) steer *= 0.6;   // gentle in the air (the car has more air authority now)

    // ---- speed control ----------------------------------------------------------------------------------
    if (aerr > 0.7) vTarget = Math.min(vTarget, 13 - 5 * Math.min(1, (aerr - 0.7) / 1.2));
    if (blockSpeed >= 0) vTarget = Math.min(vTarget, Math.max(6, blockSpeed + 1));
    if (hazardBrake >= 0) vTarget = Math.min(vTarget, hazardBrake);
    this.targetSpeed = vTarget;
    const dv = vTarget - speed;
    let throttle = clamp(0.45 + dv * 0.5, -1, 1);
    if (throttle < 0 && speed < 5) throttle = 0;
    let handbrake = false;
    if (drifting) {
      // the slide itself scrubs speed and turns tighter than the tyres would; too fast for even that (a boost
      // pad in the corner): brake against the handbrake
      handbrake = true;
      const sp = Math.hypot(speed, car.sideSpeed || 0);
      if (sp > vTarget * 1.2 + 3) throttle = -0.3;
      else if (throttle < 0.4) throttle = 0.4;
    }

    // ---- air tricks: hold the handbrake only while a whole rotation still fits into the flight ----
    if (!grounded && skill > 0.4 && car.airTime > 0.1 && !(car.spinTime > 0) && !(car.glideTime > 0) && !car.freeFlight) {
      const vy = car.vel.y;
      let h = car.height;
      // (ground where the car will come down, if the road climbs or falls away ahead)
      const t0 = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * Math.max(0, h)))) / GRAVITY;
      if (t0 > 0.3) {
        const tA = car.trackT + (aspeed * t0) / L;
        const sl = track.sample(tA, undefined, roadAt(tA - Math.floor(tA)));
        h = Math.max(0, h + (car.pos.y - h) - sl.pos.y);
      }
      const tRem = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * h))) / GRAVITY;
      const margin = 0.08 + 0.2 * (1 - skill);
      const busy = car.trick ? (1 - car.trick.progress) * TRICK_TIME : 0;
      const hold = tRem - busy > TRICK_TIME + margin;
      if (hold && !car.trick) {
        if (!this._trickHold) { this._trickHold = true; this._trickCount++; }
        const kind = this._trickCount % 4;                      // variety: flip, spin, back flip, roll
        if (kind === 0) throttle = 1;
        else if (kind === 1) { throttle = 0; steer = clamp(steer, -0.4, 0.4); }
        else if (kind === 2) throttle = -1;
        else if (h > 0.65) steer = this._trickCount % 8 < 4 ? 1 : -1;
      } else if (!hold) this._trickHold = false;
      handbrake = hold;
    } else this._trickHold = false;

    // ---- wrong-way + stuck recovery -----------------------------------------------------------------------
    if (car.spinTime > 0) { this._stuckTime = 0; this._wrongTime = 0; }
    else {
      if (aerr > 1.9) this._wrongTime += dt; else this._wrongTime = 0;
      if (aspeed < 1.3 && this._reverseTime <= 0) this._stuckTime += dt;
      else if (aspeed > 2.5) this._stuckTime = 0;

      if (this._reverseTime <= 0 && (this._stuckTime > 1.0 || (this._wrongTime > 0.35 && aspeed < 6))) {
        // back up, steering so the nose swings toward where we want to go
        this._reverseTime = this._wrongTime > 0.35 ? 1.5 : 1.1;
        if (aerr > 0.15) this._reverseSteer = err > 0 ? -1 : 1;
        else this._reverseSteer = car.lateral * info.rightSign > 0 ? -1 : 1;
        this._stuckTime = 0; this._wrongTime = 0;
      }
    }
    if (this._reverseTime > 0) {
      this._reverseTime -= dt;
      throttle = -1;
      steer = this._reverseSteer;
      if (this._reverseTime > 0.3 && aerr < 0.5 && speed < -3) this._reverseTime = 0; // pointing the right way again
    }

    c.throttle = throttle;
    c.steer = clamp(steer, -1, 1);
    c.handbrake = handbrake;

    // ---- signature power: a straight piece of road, up to speed, nothing going wrong -----------------------
    this._specialCooldown -= dt;
    if (this._specialCooldown <= 0) {
      // (not while boosting: it would be wasted, and past top speed even a gentle crest lifts the car; not while
      // swinging across the road either, e.g. lining up with a branch just after a fork)
      if (grounded && this._reverseTime <= 0 && car.spinTime <= 0 && !(car.boostTime > 0) && Math.abs(c.steer) < 0.6 && aerr < 0.2 && cornerDist > 1e8 && crestDist > 4 + aspeed * 0.35 && speed > top * 0.6 && !rampNear && hazardBrake < 0) {
        this.wantsSpecial = true;
        this._specialCooldown = 1 + (1 - skill) * 2;
      } else this._specialCooldown = 0.2;
    }

    // ---- item usage heuristic ---------------------------------------------------------------------------
    this._fireCooldown -= dt;
    if (this._fireCooldown <= 0 && this._reverseTime <= 0 && car.spinTime <= 0) {
      const straightish = aerr < 0.25;
      if ((fireTarget && straightish) || tailgater || (straightish && vTarget >= top * 0.98 && speed > top * 0.6)) {
        this.wantsToFire = true;
        this._fireCooldown = 1.2 + (1 - skill) * 3 + ((this._time * 7.3 + this._phase) % 1) * 1.5;
      } else {
        this._fireCooldown = 0.25;
      }
    }
  }
}
