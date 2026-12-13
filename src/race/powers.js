// Signature powers — one per car, spent from the style meter (docs/CONTRACT-FEEL.md section 4.2).
//
//   pipsqueak    Sugar Zoomies   hyper-grip nitro                    (boostMul, gripMul)
//   hopscotch    Triple Skip     three chained hops, every landing thumps the cars around it
//   biscuitbus   Crumb Plough    bulldozer: heavy, hit immune, shoves cars and props aside
//   mudmuffin    Mud Fling       mud spray that slows the cars behind ('mud' event per car hit)
//   gruffstomper Grumpy Stomp    a leap and a big shockwave
//   brassknuckle Scorch Marks    burnout: boost + a trail of fire that spins whoever drives into it
//   needlenine   Needle Dart     2 s super boost
//   ionwisp      Spark Blink     teleport up the road, an afterimage, a short boost
//   velvetvortex Hyperdrive      (needledart)  the strongest straight-line boost, shock cone over the nose
//   scarletfang  Red Mist        (redline)     boost in which no hit lands
//   hornetedge   Sonic Boom      (pulse)       an instant shockwave around the car, then a short boost
//   silversonnet Vanishing Act   (sparkblink)  a longer blink up the road
//   neonnoodle   Smoke Show      (mudfling)    a tyre-smoke cloud that slows the cars behind (no screen splat)
//   duskrunner   Night Stint     (zoomies)     a long, grippy boost
//   picnicrocket Sky Picnic      (grumpystomp) a high leap, a softer landing ring
//   ironlunchbox Battering Ram   (crumbplough) a shorter, heavier bulldozer
//
// A power with `kind` runs the code of that other power with its own tuning (POWER_TUNING[id]).
//
// Every power lasts at most 5 s. Victims always go through race._hit / race._slowHit, so shields, hit immunity,
// the 1.2 s spin cap and the 'hit' / 'block' events are the race's (the item id passed is the power id, the user
// is passed as `by` for the style credit). Landings of the hop powers emit 'land' (car, powerId).
// Per-car fields: st.powerTime (s left, 0 = none), st.powerId (string | null), st.powMass (mass request, composed
// with Jumbo Juice in Weapons._updateStatus). Car inputs written: boostMul, gripMul (back to 1 when the power ends).
//
// Multiplayer: the machine that simulates the car runs its power for real (boost, hops, blink); every other machine
// runs it as a `visual` copy on the puppet (aura, particles, rings, fire) that moves no car and hits nobody.
// Victims always go through race._powerHit / race._powerSlow, which apply the hit here (host, offline) or send it
// to the host (a client's own car).
import * as THREE from 'three';

export const POWERS = {
  pipsqueak: { id: 'zoomies', name: 'Sugar Zoomies', icon: '🍬', description: 'Three seconds of nitro with tyres that stick like toffee.' },
  hopscotch: { id: 'tripleskip', name: 'Triple Skip', icon: '🐸', description: 'Three big hops in a row, and every landing thumps the cars around it.' },
  biscuitbus: { id: 'crumbplough', name: 'Crumb Plough', icon: '🚜', description: 'Four seconds as an unstoppable bulldozer that shoves cars and props out of the way.' },
  mudmuffin: { id: 'mudfling', name: 'Mud Fling', icon: '💦', description: 'Sprays a fan of mud that slows everyone behind and splatters their view.' },
  gruffstomper: { id: 'grumpystomp', name: 'Grumpy Stomp', icon: '💥', description: 'Leaps up and lands with a shockwave that bounces every car nearby.' },
  brassknuckle: { id: 'scorchmarks', name: 'Scorch Marks', icon: '🔥', description: 'A blazing burnout: a boost that leaves a trail of fire to spin whoever drives into it.' },
  needlenine: { id: 'needledart', name: 'Needle Dart', icon: '🎯', description: 'Two seconds of needle-straight super boost.' },
  ionwisp: { id: 'sparkblink', name: 'Spark Blink', icon: '✨', description: 'Blinks up the road in a flash, leaving an afterimage behind.' },
  velvetvortex: { id: 'hyperdrive', kind: 'needledart', name: 'Hyperdrive', icon: '🌀', description: 'The fastest boost in the garage: almost three seconds of warp speed.' },
  scarletfang: { id: 'redline', kind: 'redline', name: 'Red Mist', icon: '🌶️', description: 'Three seconds of boost in which nothing can touch you.' },
  hornetedge: { id: 'sonicboom', kind: 'pulse', name: 'Sonic Boom', icon: '🔊', description: 'A shockwave blasts out from the car and spins everyone close by, then a quick boost.' },
  silversonnet: { id: 'vanishingact', kind: 'sparkblink', name: 'Vanishing Act', icon: '🎩', description: 'Vanishes and reappears far up the road.' },
  neonnoodle: { id: 'smokeshow', kind: 'mudfling', name: 'Smoke Show', icon: '💨', description: 'A burnout cloud of tyre smoke that slows everyone behind.' },
  duskrunner: { id: 'nightstint', kind: 'zoomies', name: 'Night Stint', icon: '🌙', description: 'Four seconds of steady boost with tyres glued to the road.' },
  picnicrocket: { id: 'skypicnic', kind: 'grumpystomp', name: 'Sky Picnic', icon: '🧺', description: 'A sky-high leap over the pack and a landing that bounces the cars below.' },
  ironlunchbox: { id: 'batteringram', kind: 'crumbplough', name: 'Battering Ram', icon: '🐏', description: 'Three seconds as an armoured ram that bowls cars out of the way.' },
};

// a car this file does not know (mods, test doubles) still gets something to spend its meter on
const FALLBACK = { id: 'surge', name: 'Power Surge', icon: '★', description: 'Two seconds of extra strong boost.' };

const BY_ID = Object.create(null);
for (const k of Object.keys(POWERS)) BY_ID[POWERS[k].id] = POWERS[k];
BY_ID[FALLBACK.id] = FALLBACK;

export const POWER_TUNING = {
  surge: { time: 2, boostMul: 1.3 },
  zoomies: { time: 3, boostMul: 1.25, grip: 1.6 },
  // hops: `launch` (the third: `last`), landing ring `radius` (third: `lastRadius`) shoves cars (`nudge`, `hop`), no spin
  tripleskip: { launch: 12.5, last: 14, kick: 5, radius: 6.5, lastRadius: 9, nudge: 7, hop: 3, boost: 0.7, max: 5 },
  crumbplough: { time: 4, mass: 5, boostMul: 0.55, shove: 9, hop: 3, reach: 1.2 },
  // mud: cars up to `range` behind inside a fan (`width` + `fan` x distance either side) are capped at `slow` x top
  mudfling: { time: 3, range: 24, width: 2.2, fan: 0.32, slow: 0.7, slowTime: 2 },
  grumpystomp: { launch: 15, kick: 3, radius: 13, spin: 0.9, hop: 6, impulse: 9, boost: 0.5, max: 4 },
  // fire: a patch every `gap` units for `time` s; each burns `patchLife` s, all are out `total` s after the start
  scorchmarks: { time: 2.4, boostMul: 1.15, gap: 2.6, radius: 1.5, patchLife: 2.6, spin: 0.8, total: 5, max: 28 },
  needledart: { time: 2, boostMul: 1.8, grip: 1.25, flick: 6, hop: 2 },
  sparkblink: { distance: 30, boost: 0.9, ghost: 0.6 },
  hyperdrive: { time: 2.6, boostMul: 1.75, grip: 1.2, flick: 6, hop: 2, color: 0x9b7bff },
  redline: { time: 3, boostMul: 1.35, color: 0xff2a3a },
  // pulse: one shockwave at once (`radius`, `spin`, `hop`, `impulse`), then a boost for `time` s
  sonicboom: { time: 1.2, boostMul: 1.3, radius: 9.5, spin: 0.8, hop: 3, impulse: 8, color: 0xffd400 },
  vanishingact: { distance: 38, boost: 0.8, ghost: 0.6, color: 0xd5dae2 },
  smokeshow: { time: 3, range: 22, width: 2.4, fan: 0.34, slow: 0.75, slowTime: 1.8, tint: [1, 1, 1.08], grey: 0.75, splat: false },
  nightstint: { time: 4, boostMul: 1.2, grip: 1.45, color: 0x4f7bff },
  skypicnic: { launch: 17, kick: 4, radius: 10, spin: 0.6, hop: 5, impulse: 8, boost: 0.6, max: 4, color: 0x7cffb2 },
  batteringram: { time: 3, mass: 6, boostMul: 0.6, shove: 11, hop: 3, reach: 1.3, color: 0x9aa3ad },
};
const PT = POWER_TUNING;

/** the signature power of a car model: { id, name, icon, description } */
export function powerFor(carId) {
  return POWERS[carId] || FALLBACK;
}

const TAU = Math.PI * 2;
const _v = new THREE.Vector3();
const _rc = {};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
const out = (o) => o.finished || o.eliminated === true || o.car.noCollide === true;

export class Powers {
  constructor(race) {
    this.race = race;
    this.now = 0;
    this.slots = [];       // one per car state (by index), made on first use
    this.patches = [];     // burning ground (Scorch Marks)
    this._patchFree = [];
    this.ghosts = [];      // afterimages (Spark Blink)
    this._ghostFree = [];
    this._res = [];
    const keep = (x) => { this._res.push(x); return x; };

    // bulldozer blade: a curved shield in front of the car (car space: +Z forward)
    const blade = new THREE.CylinderGeometry(1.55, 1.75, 0.95, 12, 1, true, -0.95, 1.9);
    blade.translate(0, 0.5, 0.25);
    this.bladeGeo = keep(blade);
    this.bladeMat = keep(new THREE.MeshStandardMaterial({
      color: 0xffa126, emissive: 0x7a3a00, emissiveIntensity: 0.7, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide,
    }));
    // dart: a shock cone over the nose, tip forward
    const cone = new THREE.ConeGeometry(1.05, 3.6, 14, 1, true);
    cone.rotateX(Math.PI / 2);
    cone.translate(0, 0.5, 1.5);
    this.coneGeo = keep(cone);
    this.coneMat = keep(new THREE.MeshBasicMaterial({
      color: 0xffc8e6, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    // fire patch (unit radius, ragged edge)
    const flame = new THREE.CircleGeometry(1, 14);
    const fp = flame.attributes.position;
    for (let i = 1; i < fp.count; i++) {
      const a = Math.atan2(fp.getY(i), fp.getX(i)), k = 1 + 0.22 * Math.sin(a * 4 + 1) + 0.12 * Math.sin(a * 9);
      fp.setXY(i, fp.getX(i) * k, fp.getY(i) * k);
    }
    flame.rotateX(-Math.PI / 2);
    this.flameGeo = keep(flame);
    this.flameMat = keep(new THREE.MeshBasicMaterial({
      color: 0xff7a1a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    // afterimage: a car-sized slab of light
    const ghost = new THREE.BoxGeometry(1.15, 0.62, 2.1);
    ghost.translate(0, 0.42, 0);
    this.ghostGeo = keep(ghost);
    // aura: a ring of light under the car
    const aura = new THREE.RingGeometry(0.72, 1, 32);
    aura.rotateX(-Math.PI / 2);
    this.auraGeo = keep(aura);

    for (let i = 0; i < race.states.length; i++) this._initState(race.states[i]);
  }

  _initState(st) {
    st.powerTime = 0;
    st.powerId = null;
    if (st.powMass === undefined) st.powMass = 1;
    st.pwWait = -1;
  }

  _lightMat(color, opacity) {
    return new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
  }

  _slot(st) {
    let s = this.slots[st.index];
    if (!s) {
      if (st.powerTime === undefined) this._initState(st);
      s = this.slots[st.index] = {
        st, def: null, id: '', kind: '', vis: false, t: 0, t0: 0, phase: 0, n: 0, acc: 0, acc2: 0, tick: 0, lx: 0, lz: 0, dur: 0,
        aura: null, auraMat: null, blade: null, cone: null,
      };
    }
    return s;
  }

  /** the power of `st` that is running right now, or null */
  active(st) {
    const s = st ? this.slots[st.index] : null;
    return s && s.def ? s.def : null;
  }

  // ------------------------------------------------------------------ use
  /**
   * spend the full meter: start that car's power. Returns true if it started (false: already running, spun out,
   * not racing). `forceId` (tests / cheats): a power id to run instead of the car's own.
   */
  use(st, forceId, visual) {
    const race = this.race;
    if (!st || !st.car || race.state === 'countdown') return false;
    const car = st.car;
    visual = !!visual;
    if (out(st)) return false;
    if (!visual && (race._replica ? st !== race._pst : st.pup)) return false; // only the car's own machine runs it for real
    if (!visual && (car.frozen || car.spinTime > 0)) return false;
    const s = this._slot(st);
    if (s.def) {
      if (!visual) return false;
      this._end(s); // a copy still running (late end): the owner has started a new one
    }
    s.vis = visual;
    const def = forceId ? BY_ID[forceId] : powerFor(car.def && car.def.id);
    if (!def) return false;
    const P = PT[def.id];
    const kind = def.kind || def.id;
    s.def = def; s.id = def.id; s.kind = kind;
    s.t = 0; s.t0 = 0; s.phase = 0; s.n = 0; s.acc = 0; s.acc2 = 0; s.tick = 0;
    s.dur = P.time || P.max || P.boost || 1;
    st.powerId = def.id;
    st.powerTime = s.dur;
    st.pwWait = -1;
    const p = car.pos;
    switch (kind) {
      case 'zoomies': this._aura(s, P.color || 0xff7ad9); this._boost(car, P, visual); race.fx.burst(p.x, p.y + 0.5, p.z, 26, 9, 0.5, 0.5, 0.08, 1.0, 0.5, 0.85, 1, 0, 2, 0.5, race.random); break;
      case 'surge': this._aura(s, 0x9fd8ff); this._boost(car, P, visual); break;
      case 'needledart': this._aura(s, P.color || 0xffffff); this._boost(car, P, visual); this._attach(s, 'cone'); break;
      case 'crumbplough': this._aura(s, P.color || 0xffa126); this._boost(car, P, visual); if (!visual) st.powMass = P.mass; this._attach(s, 'blade'); break;
      case 'scorchmarks': this._aura(s, 0xff5a1a); this._boost(car, P, visual); s.lx = p.x; s.lz = p.z; break;
      case 'mudfling': break;
      case 'tripleskip': this._hop(s, P.launch, P.kick); break;
      case 'grumpystomp': this._hop(s, P.launch, P.kick); break;
      case 'sparkblink': this._blink(s); this._aura(s, P.color || 0x22e6ff); break;
      case 'redline': this._aura(s, P.color); this._boost(car, P, visual); st.hitImmune = Math.max(st.hitImmune || 0, P.time); break;
      case 'pulse':
        this._aura(s, P.color); this._boost(car, P, visual);
        this._shock(st, P.radius, def.id, P.spin, P.hop, P.impulse, P.color);
        if (this.race.weapons && this.race.weapons.shockRing) this.race.weapons.shockRing(p.x, p.y + 0.3, p.z, P.radius * 0.55, 0xffffff, 0.3);
        break;
      default:
    }
    return true;
  }

  _boost(car, P, visual) {
    if (visual) return; // a puppet: its owner boosts the real car
    car.boostMul = P.boostMul;
    if (!(car.boostTime >= P.time)) car.boostTime = P.time;
    if (P.grip) car.gripMul = P.grip;
  }

  _aura(s, color) {
    if (!s.aura) {
      s.auraMat = this._lightMat(color, 0.7);
      s.aura = new THREE.Mesh(this.auraGeo, s.auraMat);
      s.aura.renderOrder = 8;
    }
    s.auraMat.color.setHex(color);
    this.race.root.add(s.aura);
    s.aura.visible = true;
  }

  _attach(s, what) {
    if (!s[what]) {
      const m = what === 'blade' ? new THREE.Mesh(this.bladeGeo, this.bladeMat) : new THREE.Mesh(this.coneGeo, this.coneMat);
      m.frustumCulled = false;
      if (what === 'blade') m.castShadow = true; else m.renderOrder = 9;
      s[what] = m;
    }
    this.race.root.add(s[what]);
    s[what].visible = true;
  }

  _hop(s, vy, kick) {
    const car = s.st.car, race = this.race, p = car.pos;
    if (!s.vis) {
      car.launch(vy);
      if (kick) car.applyImpulse(_v.set(Math.sin(car.heading) * kick, 0, Math.cos(car.heading) * kick));
    }
    s.phase = 1; s.t0 = s.t;
    race.fx.burst(p.x, p.y + 0.2, p.z, 16, 7, 0.35, 0.45, 0.08, 1.0, 0.8, 0.3, 1, 14, 1, 0.2, race.random);
    race.smoke.burst(p.x, p.y + 0.2, p.z, 6, 3, 0.6, 0.6, 1.8, 0.85, 0.85, 0.85, 0.35, 0, 1.5, 0.2, race.random);
  }

  /** a landing thump at the car: ring, dust, props jump, cars within `radius` get a race._hit */
  _shock(st, radius, id, spin, hop, impulse, color) {
    const race = this.race, S = race.states, p = st.car.pos, W = race.weapons;
    if (W && W.shockRing) {
      W.shockRing(p.x, p.y + 0.2, p.z, radius, color, 0.42);
      if (radius > 10) W.shockRing(p.x, p.y + 0.25, p.z, radius * 0.6, 0xffffff, 0.3);
    }
    race.smoke.burst(p.x, p.y + 0.2, p.z, radius > 10 ? 22 : 10, radius > 10 ? 9 : 5, 0.7, 0.7, 2.4, 0.8, 0.78, 0.72, 0.4, 0, 2, 0.15, race.random);
    if (radius > 10) race.fx.burst(p.x, p.y + 0.4, p.z, 34, 16, 0.5, 0.6, 0.1, 0.75, 1.0, 0.35, 1, 14, 1.2, 0.4, race.random);
    if (race.kickables && race.kickables.blast) race.kickables.blast(p.x, p.y, p.z, radius, 8, 7);
    race._emit('land', st.car, id);
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o.car.noCollide === true) continue;
      const cp = o.car.pos, dx = cp.x - p.x, dz = cp.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + (o.car.radius || 1) || Math.abs(cp.y - p.y) > 2.5) continue;
      const inv = d > 1e-3 ? 1 / d : 0;
      race._powerHit(st, o, id, spin, hop, dx * inv * impulse, dz * inv * impulse);
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, time) {
    if (!(dt > 0)) return;
    this.now += dt;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s && s.def) this._step(s, dt, time || this.now);
    }
    if (this.patches.length) this._updatePatches(dt, time || this.now);
    if (this.ghosts.length) this._updateGhosts(dt);
  }

  _step(s, dt, time) {
    const st = s.st, car = st.car, race = this.race, P = PT[s.id], p = car.pos, rnd = race.random, kind = s.kind;
    s.t += dt;
    const h = car.heading, fx_ = Math.sin(h), fz_ = Math.cos(h); // forward; left = (fz_, -fx_)
    let rem = s.dur - s.t;
    switch (kind) {
      case 'zoomies': case 'surge': case 'needledart': case 'crumbplough': case 'scorchmarks': case 'redline': case 'pulse': {
        if (rem <= 0) { this._end(s); return; }
        // the boost runs for the whole power, at this power's strength
        if (!s.vis) {
          car.boostMul = P.boostMul;
          if (!(car.boostTime >= rem)) car.boostTime = rem;
          if (P.grip) car.gripMul = P.grip;
        }
        if (kind === 'redline') {
          if (!(st.hitImmune >= rem)) st.hitImmune = rem;
          s.acc += dt * 50;
          while (s.acc >= 1) { // red heat haze off the tail
            s.acc -= 1;
            const side = (rnd() - 0.5) * 1.1;
            race.fx.emit(p.x - fx_ * 1.0 + fz_ * side, p.y + 0.3 + rnd() * 0.4, p.z - fz_ * 1.0 - fx_ * side, -car.vel.x * 0.3, 1 + rnd() * 2, -car.vel.z * 0.3,
              0.4, 0.35, 0.06, 1, 0.15 + rnd() * 0.25, 0.15, 1, 2, 0.4);
          }
        } else if (kind === 'zoomies') {
          s.acc += dt * 70;
          while (s.acc >= 1) { // candy sparks off the rear wheels
            s.acc -= 1;
            const side = rnd() < 0.5 ? -0.45 : 0.45, c = rnd();
            race.fx.emit(p.x - fx_ * 0.8 + fz_ * side, p.y + 0.2, p.z - fz_ * 0.8 - fx_ * side, (rnd() - 0.5) * 3, 1 + rnd() * 3, (rnd() - 0.5) * 3,
              0.45, 0.4, 0.05, c < 0.33 ? 1 : c < 0.66 ? 1 : 0.4, c < 0.33 ? 0.45 : c < 0.66 ? 0.9 : 1, c < 0.33 ? 0.85 : c < 0.66 ? 0.3 : 1, 1, 5, 0.5);
          }
        } else if (kind === 'needledart') {
          const m = s.cone, k = 1 + 0.12 * Math.sin(time * 50);
          this._follow(m, car, 1, k);
          s.acc += dt * 60;
          while (s.acc >= 1) { // slipstream streaks
            s.acc -= 1;
            const side = (rnd() - 0.5) * 1.6;
            race.fx.emit(p.x + fx_ * 1.2 + fz_ * side, p.y + 0.3 + rnd() * 0.7, p.z + fz_ * 1.2 - fx_ * side, -car.vel.x * 0.5, 0, -car.vel.z * 0.5,
              0.22, 0.3, 0.04, 1, 0.85, 0.95, 0.8, 0, 0);
          }
          this._touch(st, s.id, 0, P.hop, P.flick, 0.3);
        } else if (kind === 'crumbplough') {
          if (!s.vis) st.powMass = P.mass;
          if (!(st.hitImmune >= rem)) st.hitImmune = rem;
          this._follow(s.blade, car, 1 + 0.04 * Math.sin(time * 30), 1);
          this._touch(st, s.id, 0, P.hop, P.shove, P.reach);
          s.acc += dt * 30;
          while (s.acc >= 1) { // crumbs and dust off the blade
            s.acc -= 1;
            const side = (rnd() - 0.5) * 2.6, g = 0.75 + rnd() * 0.15;
            race.smoke.emit(p.x + fx_ * 1.6 + fz_ * side, p.y + 0.2, p.z + fz_ * 1.6 - fx_ * side, fz_ * side * 2, 1 + rnd() * 2, -fx_ * side * 2,
              0.5, 0.4, 1.6, g, g * 0.85, g * 0.6, 0.4, 3, 1);
          }
        } else if (kind === 'scorchmarks') {
          if (car.onGround !== false) {
            const dx = p.x - s.lx, dz = p.z - s.lz;
            if (dx * dx + dz * dz >= P.gap * P.gap) {
              s.lx = p.x; s.lz = p.z;
              this._patch(st, p.x - fx_ * 1.2, p.y, p.z - fz_ * 1.2, Math.min(P.patchLife, P.total - s.t));
            }
          }
        }
        break;
      }
      case 'mudfling': {
        if (rem <= 0) { this._end(s); return; }
        s.acc += dt * 110;
        if (s.acc > 12) s.acc = 12;
        while (s.acc >= 1) { // a fan of mud off the rear wheels
          s.acc -= 1;
          const side = rnd() < 0.5 ? -0.5 : 0.5, sp = 9 + rnd() * 12, a = (rnd() - 0.5) * 0.9, b = P.grey ? P.grey + rnd() * 0.15 : 0.3 + rnd() * 0.2;
          const tr = P.tint ? b * P.tint[0] : b, tg = P.tint ? b * P.tint[1] : b * 0.62, tb = P.tint ? Math.min(1, b * P.tint[2]) : b * 0.3;
          const bx = -(fx_ * Math.cos(a) + fz_ * Math.sin(a)), bz = -(fz_ * Math.cos(a) - fx_ * Math.sin(a));
          race.smoke.emit(p.x - fx_ * 0.9 + fz_ * side, p.y + 0.25, p.z - fz_ * 0.9 - fx_ * side,
            car.vel.x * 0.4 + bx * sp, 3 + rnd() * 5, car.vel.z * 0.4 + bz * sp, 0.55 + rnd() * 0.35, 0.3, 0.7, tr, tg, tb, 0.95, 12, 0.4);
        }
        s.tick -= dt;
        if (s.tick <= 0) {
          s.tick = 0.1;
          const S = race.states;
          for (let i = 0; i < S.length; i++) {
            const o = S[i];
            if (o === st || out(o) || o.slowImmune > 0 || o.hitImmune > 0) continue;
            const cp = o.car.pos, dx = cp.x - p.x, dz = cp.z - p.z;
            const back = -(dx * fx_ + dz * fz_), side = dx * fz_ - dz * fx_;
            if (back < 1.5 || back > P.range || Math.abs(side) > P.width + back * P.fan || Math.abs(cp.y - p.y) > 3) continue;
            if (race._powerSlow(st, o, s.id, P.slowTime, P.slow, P.splat !== false) === 1) {
              if (P.grey) race.smoke.burst(cp.x, cp.y + 0.7, cp.z, 14, 5, 0.6, 0.5, 1.2, P.grey, P.grey, P.grey, 0.8, 8, 1, 0.5, rnd);
              else race.smoke.burst(cp.x, cp.y + 0.7, cp.z, 14, 5, 0.6, 0.5, 1.2, 0.36, 0.22, 0.1, 0.95, 8, 1, 0.5, rnd);
            }
          }
        }
        break;
      }
      case 'tripleskip': case 'grumpystomp': {
        rem = P.max - s.t;
        if (s.phase === 1) {
          if (car.onGround === false) s.phase = 2;
          else if (s.t - s.t0 > (s.vis ? 1 : 0.3)) { this._end(s); return; } // never left the ground (a puppet's lift-off shows late)
        } else if (car.onGround !== false && s.t - s.t0 > 0.15) {
          if (kind === 'grumpystomp') {
            this._shock(st, P.radius, s.id, P.spin, P.hop, P.impulse, P.color || 0xb6ff3b);
            if (!s.vis && !(car.boostTime >= P.boost)) car.boostTime = P.boost;
            this._end(s); return;
          }
          s.n++;
          const last = s.n >= 3;
          this._shock(st, last ? P.lastRadius : P.radius, s.id, 0, P.hop, P.nudge, last ? 0xff7b1c : 0xffd76a);
          if (last || car.spinTime > 0) {
            if (last && !s.vis && !(car.boostTime >= P.boost)) car.boostTime = P.boost;
            this._end(s); return;
          }
          this._hop(s, s.n === 2 ? P.last : P.launch, P.kick * 0.5);
        }
        if (rem <= 0 || (car.spinTime > 0 && car.onGround !== false)) { this._end(s); return; }
        break;
      }
      case 'sparkblink': {
        if (rem <= 0) { this._end(s); return; }
        s.acc += dt * 40;
        while (s.acc >= 1) {
          s.acc -= 1;
          race.fx.emit(p.x + (rnd() - 0.5) * 1.4, p.y + 0.2 + rnd() * 0.8, p.z + (rnd() - 0.5) * 1.4, 0, 1 + rnd() * 2, 0, 0.3, 0.3, 0.04, 0.3, 0.9, 1, 0.9, 0, 0);
        }
        break;
      }
      default:
        this._end(s); return;
    }
    st.powerTime = rem > 0 ? rem : 0;
    const a = s.aura;
    if (a && a.visible) {
      const k = (1.7 + 0.25 * Math.sin(time * 16)) * (st.sclX || 1);
      a.position.set(p.x, p.y + 0.14, p.z);
      a.scale.set(k, 1, k);
      s.auraMat.opacity = 0.75 * Math.min(1, rem * 3);
    }
  }

  /** keep an attached prop (blade, cone) on the car: same place, attitude and size */
  _follow(m, car, kxy, kz) {
    if (!m) return;
    const cm = car.mesh;
    if (cm) { m.position.copy(cm.position); m.quaternion.copy(cm.quaternion); m.scale.set(cm.scale.x * kxy, cm.scale.y * kxy, cm.scale.z * kz); }
    else { m.position.copy(car.pos); m.rotation.set(0, car.heading, 0); m.scale.set(kxy, kxy, kz); }
  }

  /** cars this one touches (in front of its middle, `reach` beyond bumper to bumper) are shoved aside */
  _touch(st, id, spin, hop, impulse, reach) {
    const race = this.race, S = race.states, car = st.car, p = car.pos;
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading), ra = car.radius || 1;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o.hitImmune > 0 || o.car.noCollide === true) continue;
      const cp = o.car.pos, dx = cp.x - p.x, dz = cp.z - p.z, ro = o.car.radius || 1;
      const along = dx * fx_ + dz * fz_, side = dx * fz_ - dz * fx_; // side > 0: on the left
      if (along < -0.4 || along > ra + ro + reach || Math.abs(side) > (ra + ro) * 0.85 + 0.3 || Math.abs(cp.y - p.y) > 2) continue;
      const sg = side >= 0 ? 1 : -1;
      race._powerHit(st, o, id, spin, hop, (fz_ * sg * 0.75 + fx_ * 0.6) * impulse, (-fx_ * sg * 0.75 + fz_ * 0.6) * impulse);
    }
  }

  _end(s) {
    const st = s.st, car = st.car, id = s.kind || s.id;
    if (!s.vis && (id === 'zoomies' || id === 'surge' || id === 'needledart' || id === 'crumbplough' || id === 'scorchmarks' || id === 'redline' || id === 'pulse')) {
      car.boostMul = 1;
      if (PT[s.id].grip) car.gripMul = 1;
    }
    if (id === 'crumbplough' && !s.vis) st.powMass = 1;
    const root = this.race.root;
    if (s.aura) { s.aura.visible = false; root.remove(s.aura); }
    if (s.blade) { s.blade.visible = false; root.remove(s.blade); }
    if (s.cone) { s.cone.visible = false; root.remove(s.cone); }
    s.def = null; s.id = ''; s.kind = ''; s.vis = false;
    st.powerTime = 0;
    st.powerId = null;
  }

  // ------------------------------------------------------------------ scorch marks
  _patch(owner, x, y, z, life) {
    if (!(life > 0.2)) return;
    const P = PT.scorchmarks;
    if (this.patches.length >= P.max) return;
    let pa = this._patchFree.pop();
    if (!pa) {
      const mesh = new THREE.Mesh(this.flameGeo, this.flameMat);
      mesh.renderOrder = 3;
      pa = { mesh, owner: null, x: 0, y: 0, z: 0, life: 0, max: 0, acc: 0, rot: 0 };
    }
    pa.owner = owner; pa.x = x; pa.y = y; pa.z = z; pa.life = life; pa.max = life; pa.acc = 0;
    pa.mesh.position.set(x, y + 0.08, z);
    pa.mesh.rotation.y = this.race.random() * TAU;
    pa.mesh.scale.setScalar(0.01);
    this.race.root.add(pa.mesh);
    this.patches.push(pa);
  }

  _updatePatches(dt, time) {
    const race = this.race, S = race.states, P = PT.scorchmarks, fx = race.fx, rnd = race.random;
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const pa = this.patches[i];
      pa.life -= dt;
      if (pa.life <= 0) {
        race.root.remove(pa.mesh);
        pa.owner = null;
        this._patchFree.push(pa);
        this.patches.splice(i, 1);
        continue;
      }
      const grow = Math.min(1, (pa.max - pa.life) / 0.15), fade = Math.min(1, pa.life / 0.35);
      const k = P.radius * grow * fade * (1 + 0.1 * Math.sin(time * 23 + i));
      pa.mesh.scale.set(k, 1, k);
      pa.acc += dt * 16;
      while (pa.acc >= 1) { // flames
        pa.acc -= 1;
        const hot = rnd();
        fx.emit(pa.x + (rnd() - 0.5) * P.radius * 1.4, pa.y + 0.15, pa.z + (rnd() - 0.5) * P.radius * 1.4, (rnd() - 0.5), 2.5 + rnd() * 3, (rnd() - 0.5),
          0.35 + rnd() * 0.25, 0.7 * fade, 0.1, 1.0, 0.35 + hot * 0.5, 0.08, 1, -2, 0.5);
      }
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o === pa.owner || o.hitImmune > 0 || o.car.onGround === false || o.car.noCollide === true) continue;
        const cp = o.car.pos, dx = cp.x - pa.x, dz = cp.z - pa.z, rr = P.radius + 0.35;
        if (dx * dx + dz * dz < rr * rr && Math.abs(cp.y - pa.y) < 1.5) race._powerHit(pa.owner, o, 'scorchmarks', P.spin, 0, 0, 0);
      }
    }
  }

  // ------------------------------------------------------------------ spark blink
  _blink(s) {
    const st = s.st, car = st.car, race = this.race, track = race.track, P = PT[s.id] || PT.sparkblink, rnd = race.random;
    if (s.vis) {
      // a puppet: its owner moves the car (the next state packets show the jump); leave the afterimage behind
      this._ghost(car.pos.x, car.pos.y, car.pos.z, car.heading, st.sclX || 1);
      race.fx.burst(car.pos.x, car.pos.y + 0.5, car.pos.z, 22, 9, 0.4, 0.5, 0.06, 0.3, 0.9, 1, 1, 0, 2, 0.5, rnd);
      if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(car.pos.x, car.pos.y + 0.2, car.pos.z, 3, 0x22e6ff, 0.35);
      st.blinkOk = race.time + 1.5; // host: the jump in this car's progress is real
      return;
    }
    const len = track.length || 500, S = race.states;
    const pr = track.project(car.pos, Number.isFinite(car.trackT) ? car.trackT : undefined);
    const t0 = pr && Number.isFinite(pr.t) ? pr.t : car.trackT || 0;
    const lat0 = pr && Number.isFinite(pr.lateral) ? pr.lateral : 0;
    const above = pr && Number.isFinite(pr.y) ? Math.max(0, car.pos.y - pr.y) : 0;
    const br = pr ? pr.branch : car.branch;   // (blinks along the road it is on, a branch included)
    const s0 = track.sample(t0, undefined, br);
    const h0 = Math.atan2(s0.tangent.x, s0.tangent.z);
    const ox = car.pos.x, oy = car.pos.y, oz = car.pos.z;
    // a free spot ~`distance` up the road, in the same lane
    let adv = P.distance, x = ox, y = oy, z = oz, h1 = h0, t1 = t0, lat = lat0;
    for (let tries = 0; tries < 6; tries++) {
      t1 = (t0 + adv / len) % 1;
      const s1 = track.sample(t1, undefined, br);
      const lim = Math.max(0, s1.halfWidth - (car.radius || 1) - 0.4);
      lat = clamp(lat0, -lim, lim);
      x = s1.pos.x + s1.right.x * lat; z = s1.pos.z + s1.right.z * lat; y = s1.pos.y;
      h1 = Math.atan2(s1.tangent.x, s1.tangent.z);
      let free = true;
      for (let i = 0; i < S.length && free; i++) {
        const o = S[i];
        if (o === st || o.car.noCollide === true) continue;
        const dx = o.car.pos.x - x, dz = o.car.pos.z - z;
        free = dx * dx + dz * dz > 7.3;
      }
      const obs = track.obstacles;
      for (let i = 0; obs && i < obs.length && free; i++) {
        const dx = obs[i].x - x, dz = obs[i].z - z, rr = obs[i].radius + (car.radius || 1) + 0.4;
        free = dx * dx + dz * dz > rr * rr;
      }
      if (free) break;
      adv += 3.5;
    }
    // what stays behind: an afterimage and a bolt along the road
    this._ghost(ox, oy, oz, car.heading, st.sclX || 1);
    for (let k = 0; k <= 16; k++) {
      const sp = track.sample((t0 + ((adv / len) * k) / 16) % 1, undefined, br);
      race.fx.emit(sp.pos.x + sp.right.x * lat0 + (rnd() - 0.5) * 0.8, sp.pos.y + above + 0.5 + (rnd() - 0.5) * 0.5, sp.pos.z + sp.right.z * lat0 + (rnd() - 0.5) * 0.8,
        0, 0.5, 0, 0.35 + rnd() * 0.25, 0.7, 0.1, 0.35, 0.9, 1, 1, 0, 0);
    }
    race.fx.burst(ox, oy + 0.5, oz, 22, 9, 0.4, 0.5, 0.06, 0.3, 0.9, 1, 1, 0, 2, 0.5, rnd);
    // move: same speed, same slide angle, turned with the road
    const dh = wrapAngle(h1 - h0), cs = Math.cos(dh), sn = Math.sin(dh);
    const vx = car.vel.x, vz = car.vel.z;
    car.vel.x = vx * cs + vz * sn;
    car.vel.z = -vx * sn + vz * cs;
    car.heading += dh;
    const pg = track.project(_v.set(x, y, z), t1);
    if (pg && Number.isFinite(pg.y)) y = pg.y;
    if (track.rampContact) {
      const rc = track.rampContact(x, z, 0, _rc);
      if (rc && rc.inside && rc.h > 0) y += rc.h; // on top of a ramp, not inside it
    }
    car.pos.set(x, y + above, z);
    car.trackT = t1; car.lateral = lat;
    car._hasTrack = false; // the next update re-projects from scratch
    if (car.mesh) car.mesh.position.copy(car.pos);
    // the race's bookkeeping: this is real progress, not a glitch
    const d = adv / len;
    st.lastT = t1;
    st.progress += d;
    if (st.progress > st.maxProgress) st.maxProgress = st.progress;
    st.jumpTime = 0;
    st.px = x; st.pz = z;
    if (race._net) st.tp = (st.tp + 1) & 15; // the other machines snap their copy instead of sliding it up the road
    if (!(car.boostTime >= P.boost)) car.boostTime = P.boost;
    race.fx.burst(x, y + above + 0.5, z, 26, 10, 0.45, 0.55, 0.06, 0.5, 1, 1, 1, 0, 2, 0.5, rnd);
    const W = race.weapons;
    if (W && W.shockRing) {
      W.shockRing(ox, oy + 0.2, oz, 3, 0x22e6ff, 0.35);
      W.shockRing(x, y + above + 0.2, z, 4.5, 0x22e6ff, 0.4);
    }
  }

  _ghost(x, y, z, heading, scale) {
    let g = this._ghostFree.pop();
    if (!g) {
      const mat = this._lightMat(0x22e6ff, 0.6);
      mat.side = THREE.FrontSide;
      const mesh = new THREE.Mesh(this.ghostGeo, mat);
      mesh.renderOrder = 9;
      g = { mesh, mat, t: 0 };
    }
    g.t = 0;
    g.mesh.position.set(x, y, z);
    g.mesh.rotation.y = heading;
    g.mesh.scale.setScalar(scale);
    this.race.root.add(g.mesh);
    this.ghosts.push(g);
  }

  _updateGhosts(dt) {
    const life = PT.sparkblink.ghost;
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt;
      const k = g.t / life;
      if (k >= 1) {
        this.race.root.remove(g.mesh);
        this._ghostFree.push(g);
        this.ghosts.splice(i, 1);
        continue;
      }
      g.mat.opacity = 0.6 * (1 - k);
      g.mesh.scale.y = 1 + k * 1.5; // stretches up as it fades
    }
  }

  // ------------------------------------------------------------------ AI
  /** is this a sensible moment for an AI driver to use its power? (call it while the meter is full) */
  aiWants(st) {
    const race = this.race, car = st && st.car;
    if (!car || race.state !== 'racing' || out(st) || car.spinTime > 0 || car.frozen) return false;
    const s = this.slots[st.index];
    if (s && s.def) return false;
    if (!(st.pwWait >= 0)) st.pwWait = this.now;
    const waited = this.now - st.pwWait;
    const pd = powerFor(car.def && car.def.id), id = pd.kind || pd.id;
    const top = (car.def && car.def.topSpeed) || 35, S = race.states, p = car.pos;
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
    const ground = car.onGround !== false;
    const straight = typeof race._straightAhead === 'function' ? race._straightAhead(st) : Math.abs(car.controls.steer || 0) < 0.3;
    const fast = car.speed > top * 0.5;
    let near = Infinity, ahead = Infinity, behind = Infinity; // nearest car / nearest in front / nearest behind, in units
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o)) continue;
      const dx = o.car.pos.x - p.x, dz = o.car.pos.z - p.z, d = Math.hypot(dx, dz), along = dx * fx_ + dz * fz_;
      if (d < near) near = d;
      if (along > 0 && Math.abs(dx * fz_ - dz * fx_) < 4 && along < ahead) ahead = along;
      if (along < 0 && Math.abs(dx * fz_ - dz * fx_) < 7 && -along < behind) behind = -along;
    }
    switch (id) {
      case 'tripleskip': return ground && fast && straight && (near < 9 || waited > 4);
      case 'grumpystomp': return ground && (near < 11 || (waited > 8 && straight));
      case 'crumbplough': return ground && fast && (ahead < 16 || waited > 6);
      case 'mudfling': return ground && fast && (behind < 20 || waited > 10);
      case 'sparkblink': return ground && fast && (waited > 0.5 || ahead < 25);
      case 'pulse': return ground && (near < 8 || waited > 8);
      case 'redline': return ground && fast && (near < 10 || straight);
      default: return ground && fast && straight; // the boosts: any clear straight
    }
  }

  // ------------------------------------------------------------------ warm-up / dispose
  /** one small instance of every material the powers can show (not attached to anything) */
  warmGroup() {
    const g = new THREE.Group();
    g.name = 'warm-powers';
    if (!this._warmMat) this._warmMat = this._lightMat(0xffffff, 0.5);
    const list = [
      new THREE.Mesh(this.bladeGeo, this.bladeMat), new THREE.Mesh(this.coneGeo, this.coneMat),
      new THREE.Mesh(this.flameGeo, this.flameMat), new THREE.Mesh(this.ghostGeo, this._warmMat),
      new THREE.Mesh(this.auraGeo, this._warmMat),
    ];
    list[0].castShadow = true;
    for (const m of list) { m.frustumCulled = false; g.add(m); }
    g.scale.setScalar(0.01);
    return g;
  }

  dispose() {
    const root = this.race.root;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s) continue;
      if (s.def) this._end(s);
      if (s.aura) root.remove(s.aura);
      if (s.auraMat) s.auraMat.dispose();
      if (s.blade) root.remove(s.blade);
      if (s.cone) root.remove(s.cone);
    }
    this.slots.length = 0;
    for (const pa of this.patches) root.remove(pa.mesh);
    for (const g of this.ghosts) { root.remove(g.mesh); g.mat.dispose(); }
    for (const g of this._ghostFree) g.mat.dispose();
    this.patches.length = this._patchFree.length = this.ghosts.length = this._ghostFree.length = 0;
    if (this._warmMat) { this._warmMat.dispose(); this._warmMat = null; }
    for (const st of this.race.states) { st.powerTime = 0; st.powerId = null; st.powMass = 1; }
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
