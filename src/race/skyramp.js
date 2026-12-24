// Sky Ramp: a golden launch ramp that rises out of the road near the end of a race, a last-minute chance to steal
// the lead.
//
// When the leader starts the final lap (and the lap before it, in races of three laps or more) a ramp rises on a
// straight stretch some way up the road, with a beam of light over it so everyone sees it coming. It is narrow and
// it slides from side to side across the road: a car that drives onto it at speed is thrown high into the sky and
// comes down a good way further on, the further back it was racing the further it flies. It holds a few launches
// (the lamps on its lip), then sinks back into the road. Too slow: a hop and nothing more.
//
// The flight is scripted: the car rides an arc over the road ahead (along the racing line, high above it) and lands
// on the road at speed with a boost, never across the finish line. Local races only (in a network race every machine
// simulates its own car). Placement and the AI's tries use a generator of their own, seeded from the race, so the
// race's own random sequence is never touched. Visual randomness uses Math.random.
import * as THREE from 'three';
import { canvasTexture } from './particles.js';

export const SKY = {
  ahead: [0.2, 0.5],   // where the ramp rises: this much of a lap ahead of the leader (random in the range)
  w: 3.4,              // ramp width, units (the road is 12 to 18 wide)
  len: 6,              // ramp length
  h: 1.3,              // height of its lip
  rise: 0.9,           // s it takes to come out of the road
  sway: 3.6,           // s for one trip across the road and back
  edge: 1.4,           // the ramp stays this far inside the road edge as it slides
  minSpeed: 0.7,       // of the car's top speed, to be launched
  charges: 3,          // launches before it sinks
  life: 45,            // s at most before it sinks anyway
  gain: [0.02, 0.18],  // lap fraction gained on driving the same time: the leader, ... the car in last place
  home: 0.035,         // never closer than this to the finish line
  time: [2.1, 2.9],    // s in the air (the leader, ... the car in last place)
  apex: [14, 30],      // units over the road at the top of the arc
  boost: 1.6,          // s of boost on landing
  aiTry: [0.2, 0.55],  // chance an AI driver lines up and hits it (skill 0 .. 1), when it passes close by
};

const TAU = Math.PI * 2;
const mr = Math.random;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const frac = (t) => ((t % 1) + 1) % 1;
const out = (o) => o.finished || o.eliminated === true;
/** mulberry32: a small generator of the ramp's own (the race's sequence stays as it is) */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class SkyRamp {
  /** @param {any} race the RaceCore */
  constructor(race) {
    this.race = race;
    this.on = race.mode === 'race' && !race._net && !race.netRole && race.cars.length > 1;
    this.rand = rng(hash(`${race.track.id || ''}:${race.laps}:${race.cars.length}`));
    this.ramp = null;        // the ramp up now: { t, prog, lat, A, mesh, ... }
    this.done = new Set();   // laps (0-based) a ramp already came up on
    this.flights = [];       // cars in the air: { st, t, D, p0, skip, lat0, y0, ... }
    this._res = [];
    this._s = null;  // track samples, reused
    this._s2 = null;
    if (!this.on) return;
    const keep = (x) => (x && this._res.push(x), x);
    // the ramp's top: gold, with chevrons pointing up it
    this.topTex = keep(canvasTexture(128, (ctx, S) => {
      const g = ctx.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#fff3a0'); g.addColorStop(0.5, '#ffc928'); g.addColorStop(1, '#e8961a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (let k = 0; k < 3; k++) {
        const y = S * (0.12 + k * 0.3);
        ctx.beginPath();
        ctx.moveTo(S * 0.18, y + S * 0.2); ctx.lineTo(S * 0.5, y); ctx.lineTo(S * 0.82, y + S * 0.2);
        ctx.lineTo(S * 0.82, y + S * 0.3); ctx.lineTo(S * 0.5, y + S * 0.1); ctx.lineTo(S * 0.18, y + S * 0.3);
        ctx.closePath();
        ctx.fill();
      }
    }));
    // the beam over it: bright at the bottom, fading out up the sky
    this.beamTex = keep(canvasTexture(64, (ctx, S) => {
      const g = ctx.createLinearGradient(0, S, 0, 0);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }));
    this.glowTex = keep(canvasTexture(64, (ctx, S) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.4, 'rgba(255,255,255,0.4)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }));
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    this.topMat = keep(new THREE.MeshStandardMaterial({ map: this.topTex, color: 0xffffff, emissive: 0xff9a10, emissiveIntensity: 0.18, roughness: 0.45, metalness: 0.2 }));
    this.sideMat = keep(new THREE.MeshStandardMaterial({ color: 0x5a2bd0, emissive: 0x2a0c80, emissiveIntensity: 0.5, roughness: 0.5, metalness: 0.2 }));
    this.lipMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2b0, emissiveIntensity: 1, roughness: 0.3 }));
    this.lampOn = keep(new THREE.MeshBasicMaterial({ color: 0x7dffb2 }));
    this.lampOff = keep(new THREE.MeshBasicMaterial({ color: 0x3a3348 }));
    this.beamMat = keep(new THREE.MeshBasicMaterial({ map: this.beamTex, color: 0xffd23a, side: THREE.DoubleSide, opacity: this.beamTex ? 0.3 : 0, ...add }));
    this.glowMat = keep(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd23a, opacity: this.glowTex ? 0.6 : 0, ...add }));
    this.ringMat = keep(new THREE.MeshBasicMaterial({ color: 0xffd23a, side: THREE.DoubleSide, opacity: 0.8, ...add }));
    this.wedgeGeo = keep(this._wedge());
    this.lipGeo = keep(new THREE.BoxGeometry(1, 0.16, 0.22));
    this.lampGeo = keep(new THREE.SphereGeometry(0.22, 12, 8));
    this.beamGeo = keep(new THREE.CylinderGeometry(0.9, 1.8, 46, 20, 1, true));
    this.ringGeo = keep(new THREE.RingGeometry(0.82, 1, 40));
  }

  /** the wedge: u (local +z) up the ramp, 0 .. len; v (local x) across it; top, two sides and the back */
  _wedge() {
    const L = SKY.len, H = SKY.h, w = SKY.w / 2;
    const P = [], N = [], UV = [];
    const quad = (a, b, c, d, n, uv) => {
      for (const [p, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]], [a, uv[0]], [c, uv[2]], [d, uv[3]]]) { P.push(...p); N.push(...n); UV.push(...t); }
    };
    const ny = L / Math.hypot(L, H), nz = -H / Math.hypot(L, H);
    // top: counter-clockwise from above
    quad([-w, 0, 0], [w, 0, 0], [w, H, L], [-w, H, L], [0, ny, nz], [[0, 1], [1, 1], [1, 0], [0, 0]]);
    quad([w, 0, 0], [w, -0.05, 0], [w, -0.05, L], [w, H, L], [1, 0, 0], [[0, 0], [0, 0], [0, 0], [0, 0]]);
    quad([-w, -0.05, 0], [-w, 0, 0], [-w, H, L], [-w, -0.05, L], [-1, 0, 0], [[0, 0], [0, 0], [0, 0], [0, 0]]);
    quad([-w, -0.05, L], [-w, H, L], [w, H, L], [w, -0.05, L], [0, 0, 1], [[0, 0], [0, 0], [0, 0], [0, 0]]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    // two groups: the top (gold) and the rest (sides, back)
    g.addGroup(0, 6, 0);
    g.addGroup(6, 18, 1);
    return g;
  }

  /** is there a ramp up? (for the HUD) { x, z, t, charges } */
  get active() { return this.ramp && this.ramp.close === 0 ? this.ramp : null; }

  // ------------------------------------------------------------------ the race step
  /** after the cars' physics, before progress is counted: raise a ramp, launch cars onto it, fly the ones in the air */
  step(dt) {
    if (!this.on) return;
    const race = this.race;
    if (race.state === 'countdown') return;
    this._fly(dt);
    const r = this.ramp;
    if (r) this._rampStep(r, dt);
    else this._maybeRaise();
  }

  _maybeRaise() {
    const race = this.race, L = race.laps, lead = race._order && race._order[0];
    if (!lead || out(lead)) return;
    // the lap the leader is on (0-based): the last one, and the one before it in races of 3 laps or more
    const lap = Math.floor(lead.progress);
    if (this.done.has(lap) || lead.progress - lap < (L === 1 ? 0.25 : 0.02)) return;
    if (!(lap === L - 1 || (L >= 3 && lap === L - 2))) return;
    this.done.add(lap);
    const R = this.rand, A = SKY.ahead;
    // a spot on a straight bit of the main road: try a few distances ahead of the leader
    // (away from the forks first, where every car comes by; beside one only if there is nowhere else)
    for (const fork of [false, true]) {
      for (let k = 0; k < 14; k++) {
        const prog = lead.progress + lerp(A[0], A[1], R());
        if (prog > L - 0.12) continue; // room to land before the line
        const spot = this._spot(frac(prog), fork);
        if (spot) return this._raise(prog, spot);
      }
      // none of those: the first good place from a little ahead, a lap of twisty road can still have one
      const start = this.rand() * 0.04;
      for (let a = 0.12 + start; a < 0.8; a += 0.005) {
        const prog = lead.progress + a;
        if (prog > L - 0.12) break;
        const spot = this._spot(frac(prog), fork);
        if (spot) return this._raise(prog, spot);
      }
    }
  }

  /**
   * a good place for the ramp at track t, or null: on the main road (beside a fork too when `fork`, but never where
   * the roads part or meet), straight, wide, clear of ramps, slicks, props and the start
   */
  _spot(t, fork = true) {
    const track = this.race.track, len = track.length || 500;
    if (t < 0.06 || t > 0.97) return null;
    const near = (a, m) => { let d = Math.abs(t - a); if (d > 0.5) d = 1 - d; return d < m; };
    for (const B of track.branches || []) {
      const a = Number.isFinite(B.tSplit) ? B.tSplit : B.t0, b = Number.isFinite(B.tJoin) ? B.tJoin : B.t1;
      if (near(a, 0.03) || near(b, 0.03) || near(B.t0, 0.02) || near(B.t1, 0.02)) return null;
      if (!fork) { const p = frac(B.t0 - 0.02), q = frac(B.t1 + 0.02); if (p <= q ? t >= p && t <= q : t >= p || t <= q) return null; }
    }
    const s = (this._s = track.sample(t, this._s || undefined, -1));
    if (!s || !s.pos || !(s.halfWidth > SKY.w / 2 + SKY.edge + 0.5)) return null;
    const h0 = Math.atan2(s.tangent.x, s.tangent.z);
    for (const du of [-10, -5, 5, 10, 16]) {
      const q = (this._s2 = track.sample(frac(t + du / len), this._s2 || undefined, -1));
      let d = Math.atan2(q.tangent.x, q.tangent.z) - h0;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      if (Math.abs(d) > 0.22) return null;
    }
    for (const du of [-3, 0, SKY.len, SKY.len + 4]) {
      const q = (this._s2 = track.sample(frac(t + du / len), this._s2 || undefined, -1));
      for (const lat of [-1, 0, 1]) {
        const x = q.pos.x + q.right.x * lat * (q.halfWidth - 1), z = q.pos.z + q.right.z * lat * (q.halfWidth - 1);
        if (track.rampContact && track.rampContact(x, z, 2)) return null;
        if (track.surfaceAt) {
          const z0 = track.surfaceAt(frac(t + du / len), lat * (q.halfWidth - 1), -1);
          if (z0 && /ice|spill|slick|oil/.test(String(z0.kind))) return null;
        }
      }
    }
    // nothing standing in the road where it slides (posts, pots, props that get kicked about)
    const cx = s.pos.x + Math.sin(h0) * (SKY.len / 2), cz = s.pos.z + Math.cos(h0) * (SKY.len / 2);
    const R = Math.hypot(s.halfWidth, SKY.len / 2 + 6);
    for (const o of [...(track.obstacles || []), ...(track.kickables || [])]) {
      if (Math.hypot(o.x - cx, o.z - cz) < R + (o.radius || 1)) return null;
    }
    return { x: s.pos.x, y: s.pos.y, z: s.pos.z, h: h0, rx: s.right.x, rz: s.right.z, hw: s.halfWidth };
  }

  _raise(prog, sp) {
    const race = this.race;
    const A = Math.max(0, sp.hw - SKY.w / 2 - SKY.edge);
    const g = new THREE.Group();
    const body = new THREE.Group();
    const wedge = new THREE.Mesh(this.wedgeGeo, [this.topMat, this.sideMat]);
    wedge.castShadow = true;
    const lip = new THREE.Mesh(this.lipGeo, this.lipMat);
    lip.scale.x = SKY.w;
    lip.position.set(0, SKY.h + 0.05, SKY.len - 0.1);
    const lamps = [];
    for (let i = 0; i < SKY.charges; i++) {
      const l = new THREE.Mesh(this.lampGeo, this.lampOn);
      l.position.set((i - (SKY.charges - 1) / 2) * 0.8, SKY.h + 0.32, SKY.len + 0.05);
      lamps.push(l);
      body.add(l);
    }
    body.add(wedge, lip);
    const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
    beam.position.set(0, 23, SKY.len / 2);
    beam.renderOrder = 6;
    const glow = new THREE.Sprite(this.glowMat);
    glow.position.set(0, 2.4, SKY.len / 2);
    glow.scale.setScalar(6);
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.12, SKY.len / 2);
    g.add(body, beam, glow, ring);
    g.rotation.y = sp.h;
    race.root.add(g);
    this.ramp = {
      prog, t: frac(prog), x: sp.x, y: sp.y, z: sp.z, h: sp.h, rx: sp.rx, rz: sp.rz, hw: sp.hw, A,
      lat: 0, age: 0, close: 0, charges: SKY.charges, phase: this.rand() * TAU,
      mesh: g, body, beam, glow, ring, lamps, passed: new Set(),
    };
    this._place(this.ramp);
    race._emit('skyramp', this.ramp);
  }

  /** the ramp where it is now (sliding across the road: a steady, readable rhythm in race time) */
  _place(r) {
    r.lat = r.A * Math.sin((this.race.time / SKY.sway) * TAU + r.phase);
    const u = -SKY.len / 2; // the ramp's middle stands on the ramp's t
    r.mesh.position.set(r.x + r.rx * r.lat + Math.sin(r.h) * u, r.y, r.z + r.rz * r.lat + Math.cos(r.h) * u);
  }

  _rampStep(r, dt) {
    const race = this.race;
    r.age += dt;
    this._place(r);
    // look: rising out of the road, the beam pulsing, the ring breathing, sparkles
    const up = Math.min(1, r.age / SKY.rise);
    const pop = up < 1 ? 1 - Math.pow(1 - up, 3) * Math.cos(up * 9) : 1;
    const sink = r.close > 0 ? Math.max(0, 1 - r.close / 0.8) : 1;
    r.body.scale.set(1, Math.max(0.01, pop * sink), 1);
    r.body.position.y = -0.2 * (1 - pop);
    const pulse = 0.75 + 0.25 * Math.sin(r.age * 6);
    r.beam.material.opacity = (this.beamTex ? 0.3 : 0) * up * sink * pulse;
    r.beam.scale.set(1, up * sink, 1);
    r.glow.scale.setScalar(6 * (0.85 + 0.15 * Math.sin(r.age * 9)) * sink);
    const rk = (r.age * 0.9) % 1;
    r.ring.scale.setScalar(2 + rk * 5);
    r.ring.material.opacity = 0.8 * (1 - rk) * sink;
    if (sink > 0.2 && mr() < dt * 26) {
      const p = r.mesh.position, a = mr() * TAU, d = 1 + mr() * 2.5;
      race.fx.emit(p.x + Math.cos(a) * d, p.y + 0.4 + mr() * 1.4, p.z + Math.sin(a) * d, 0, 3 + mr() * 4, 0,
        0.6 + mr() * 0.4, 0.28, 0.04, 1, 0.85, 0.3, 1, -2, 0.6);
    }
    if (r.close > 0) {
      r.close += dt;
      if (r.close >= 0.8) this._remove();
      return;
    }
    // launches: cars crossing the ramp's t this step
    const S = race.states, len = race.track.length || 500;
    let live = 0;
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (out(st) || st.pup) continue;
      if (r.passed.has(st)) continue;
      live++;
      const car = st.car;
      // how far past the ramp the car's progress is (laps): it crossed when this changes sign this step
      const now = Number.isFinite(car.trackT) ? car.trackT : st.lastT;
      let dNow = now - r.t, dWas = st.lastT - r.t;
      if (dNow > 0.5) dNow -= 1; else if (dNow < -0.5) dNow += 1;
      if (dWas > 0.5) dWas -= 1; else if (dWas < -0.5) dWas += 1;
      const lapOk = Math.abs(st.progress + dNow - r.prog) < 0.5; // (on the ramp's lap, not one behind)
      if (!lapOk) { if (st.progress > r.prog + 0.1) r.passed.add(st); continue; }
      if (!(dWas < 0 && dNow >= 0 && (dNow - dWas) * len < 40)) continue;
      r.passed.add(st);
      if (st.sky || st.warp || car.onGround === false || car.spinTime > 0 || car.puppet) continue;
      if ((car.branch ?? -1) !== -1) continue; // on the other road of a fork: it went past beside it
      const lat = Number.isFinite(car.lateral) ? car.lateral : 0;
      const off = Math.abs(lat - r.lat), reach = SKY.w / 2 + (car.radius || 1) * 0.35;
      const top = (car.def && car.def.topSpeed) || 35;
      const sp = Math.hypot(car.vel.x, car.vel.z);
      let hit = off <= reach;
      if (st.ai && !hit && off < reach + 4.5) {
        // an AI driver passing close by lines up for it, now and then (better drivers more often)
        const skill = clamp(st.ai.skill != null ? +st.ai.skill : 0.5, 0, 1);
        hit = this.rand() < lerp(SKY.aiTry[0], SKY.aiTry[1], skill);
      }
      if (!hit) { if (off < reach + 2.5) race._emit('skymiss', car); continue; }
      if (sp < top * SKY.minSpeed && !st.ai) { car.launch(6); race._emit('skyslow', car); continue; }
      this._launch(st, r);
      r.charges--;
      for (let k = 0; k < r.lamps.length; k++) r.lamps[k].material = k < r.charges ? this.lampOn : this.lampOff;
      if (r.charges <= 0) { r.close = 0.0001; return; }
    }
    if (r.age > SKY.life || (live === 0 && r.age > 1)) r.close = 0.0001;
  }

  _remove() {
    const r = this.ramp;
    if (!r) return;
    if (r.mesh.parent) r.mesh.parent.remove(r.mesh);
    this.ramp = null;
  }

  // ------------------------------------------------------------------ the flight
  _launch(st, r) {
    const race = this.race, car = st.car, n = race.states.filter((o) => !out(o)).length;
    // the further back, the further it flies (1st: the shortest hop up the road, last: the longest)
    const pos = st.position || 1, k = n > 1 ? clamp((pos - 1) / (n - 1), 0, 1) : 0.5;
    const track = race.track, len = track.length || 500, L = race.laps, from = st.progress;
    const top = (car.def && car.def.topSpeed) || 35;
    const v = Math.max(Math.hypot(car.vel.x, car.vel.z), top * 0.95);
    const D = lerp(SKY.time[0], SKY.time[1], k);
    // the road it would have driven in that time, and the gain on top
    let skip = Math.min((D * v) / len + lerp(SKY.gain[0], SKY.gain[1], k), L - SKY.home - from);
    if (!(skip > 0.04)) { car.launch(8); return; }
    // never down on a ramp
    for (let q = 0; q < 6 && track.rampContact; q++) {
      const s = (this._s = track.sample(frac(st.lastT + skip), this._s || undefined, -1));
      const rc = track.rampContact(s.pos.x, s.pos.z, 2);
      if (!rc) break;
      skip = Math.min(skip + 8 / len, L - SKY.home - from);
    }
    st.sky = {
      t: 0, D, skip, t0: st.lastT, lat0: Number.isFinite(car.lateral) ? car.lateral : 0, y0: car.pos.y,
      apex: lerp(SKY.apex[0], SKY.apex[1], k), v,
      roll: mr() < 0.5 ? -1 : 1, from, x: car.pos.x, y: car.pos.y, z: car.pos.z,
    };
    car.noCollide = true;
    car.passThrough = true;
    car.noTricks = true;
    car.onGround = false;
    car.skyFlight = true; // (the chase camera pulls back and keeps up)
    if (!(st.hitImmune >= D + 0.6)) st.hitImmune = D + 0.6;
    this.flights.push(st.sky);
    st.sky.st = st;
    // a burst of gold off the lip
    const p = car.pos;
    race.fx.burst(p.x, p.y + 0.6, p.z, 40, 9, 0.5, 0.9, 0.12, 1, 0.85, 0.3, 1, -1, 6, 0.6, mr);
    if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(p.x, p.y + 0.1, p.z, 6, 0xffd23a, 0.4);
    race._emit('skylaunch', car, { skip, from: pos });
  }

  _fly(dt) {
    const F = this.flights;
    if (!F.length) return;
    const race = this.race, track = race.track;
    for (let i = F.length - 1; i >= 0; i--) {
      const f = F[i], st = f.st, car = st.car;
      if (out(st)) { this._land(f, false); F.splice(i, 1); continue; }
      f.t += dt;
      const s = Math.min(1, f.t / f.D);
      // along the road: a little quicker off the lip, a little slower coming down onto the road
      const e = s + 0.06 * Math.sin(s * Math.PI);
      const t = frac(f.t0 + f.skip * e);
      const sp = (this._s = track.sample(t, this._s || undefined, -1));
      const lat = f.lat0 * (1 - Math.min(1, s / 0.6)) * (1 - Math.min(1, s / 0.6) * 0.3);
      const H = f.apex * 4 * s * (1 - s) + (f.y0 - sp.pos.y) * Math.max(0, 1 - s * 3);
      const x = sp.pos.x + sp.right.x * lat, z = sp.pos.z + sp.right.z * lat, y = sp.pos.y + Math.max(0, H);
      const vx = (x - car.pos.x) / Math.max(dt, 1e-4), vy = (y - car.pos.y) / Math.max(dt, 1e-4), vz = (z - car.pos.z) / Math.max(dt, 1e-4);
      car.pos.set(x, y, z);
      if (Math.abs(vx) + Math.abs(vz) < 400) { car.vel.x = vx; car.vel.z = vz; car._vy = clamp(vy, -60, 60); }
      const head = Math.atan2(sp.tangent.x, sp.tangent.z);
      let dh = head - car.heading;
      while (dh > Math.PI) dh -= TAU;
      while (dh < -Math.PI) dh += TAU;
      car.heading += dh * Math.min(1, dt * 8);
      car.trackT = t;
      car.lateral = lat;
      car.onGround = false;
      car.airTime = 0;
      st.airT = 0; st.offTime = 0; st.jumpOk = true;
      car.noCollide = true;
      // nose up off the lip, level over the top, nose down to the road; a barrel roll over the top
      car._pitch = clamp(Math.atan2(car._vy, Math.max(10, Math.hypot(car.vel.x, car.vel.z))) * 0.8, -0.5, 0.5);
      if (typeof car._syncMesh === 'function') car._syncMesh();
      if (car.mesh) {
        const rk = clamp((s - 0.3) / 0.4, 0, 1);
        car.mesh.rotation.z = f.roll * TAU * (rk * rk * (3 - 2 * rk));
      }
      // a golden trail behind
      if (mr() < 0.9) {
        race.fx.emit(x - Math.sin(car.heading) * 1.2 + (mr() - 0.5), y + 0.3 + (mr() - 0.5) * 0.6, z - Math.cos(car.heading) * 1.2 + (mr() - 0.5),
          (mr() - 0.5) * 2, (mr() - 0.5) * 2, (mr() - 0.5) * 2, 0.7 + mr() * 0.4, 0.5, 0.08, 1, 0.82 + mr() * 0.15, 0.25, 1, 0, 0.8);
      }
      if (s >= 1) { this._land(f, true); F.splice(i, 1); }
    }
  }

  _land(f, ok) {
    const race = this.race, st = f.st, car = st.car, track = race.track;
    st.sky = null;
    car.skyFlight = false;
    car.noCollide = false;
    car.passThrough = false;
    car.noTricks = false;
    if (car.mesh) car.mesh.rotation.z = 0;
    if (!ok) return;
    const t = frac(f.t0 + f.skip);
    const sp = (this._s = track.sample(t, this._s || undefined, -1));
    const h = Math.atan2(sp.tangent.x, sp.tangent.z);
    car.placeAt(sp.pos, h, track);
    car.speed = f.v;
    car.vel.set(Math.sin(h) * f.v, 0, Math.cos(h) * f.v);
    if (typeof car.addBoost === 'function') car.addBoost(SKY.boost); else car.boostTime = Math.max(car.boostTime || 0, SKY.boost);
    st.offTime = 0; st.airT = 0; st.jumpTime = 0; st.jumpOk = true;
    st.draft = 0; st.draftOn = false; st.draftFull = false; st.draftLead = null;
    st.ox = car.pos.x; st.oy = car.pos.y; st.oz = car.pos.z;
    if (!(st.hitImmune >= 0.8)) st.hitImmune = 0.8;
    if (race.stunts) race.stunts.reset(st);
    const p = car.pos;
    race.fx.burst(p.x, p.y + 0.4, p.z, 34, 8, 0.45, 0.8, 0.12, 1, 0.85, 0.35, 1, 0, 5, 0.6, mr);
    if (race.weapons && race.weapons.shockRing) {
      race.weapons.shockRing(p.x, p.y + 0.1, p.z, 8, 0xffd23a, 0.45);
      race.weapons.shockRing(p.x, p.y + 0.15, p.z, 4.5, 0xffffff, 0.3);
    }
    race._emit('skyland', car);
  }

  /** a car being put back on the road (a rescue, a restart): out of the air at once */
  cancel(st) {
    const i = this.flights.indexOf(st.sky);
    if (i >= 0) { this._land(this.flights[i], false); this.flights.splice(i, 1); }
  }

  dispose() {
    for (const f of this.flights) this._land(f, false);
    this.flights.length = 0;
    this._remove();
    for (const r of this._res) if (r && typeof r.dispose === 'function') r.dispose();
    this._res.length = 0;
  }
}
