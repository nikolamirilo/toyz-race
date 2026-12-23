// Signature powers ("ultimates") — one per car, spent from the style meter (docs/CONTRACT-FEEL.md section 4.2).
//
//   pipsqueak    Sugar Rush        nitro; the kart shrinks and slips through other cars, a candy trail behind
//   hopscotch    Triple Skip       three chained hops, every landing thumps the cars around it and leaves a crater
//   biscuitbus   Crumb Plough      a cookie-cutter bulldozer: heavy, hit immune, shoves cars and props aside
//   mudmuffin    Mud Fling         a wave of mud that slows the cars behind ('mud' event per car hit)
//   gruffstomper Earthquake        a leap; the landing cracks the road, and for 3 s the cracks bounce cars about
//   brassknuckle Scorch Marks      burnout: boost + a trail of fire that spins whoever drives into it
//   needlenine   Slipstream Lance  2 s locked to the middle of the road at top speed; wind walls push cars aside
//   ionwisp      Spark Blink       teleport up the road; the afterimage left behind zaps cars that drive into it
//   velvetvortex Black Hole        drops a vortex behind that pulls cars in and slows them, and boosts away
//   scarletfang  Predator          marks the car ahead, a red dash at it, a bite that spins it
//   hornetedge   Swarm             six drones chase the nearest cars and sting them (a short slow-down)
//   silversonnet Mirage            invisible to the others for 4 s, rockets and jammers lose it, two decoys drive on
//   neonnoodle   Neon Drift        4 s: drift boosts doubled, every drift paints a neon line that makes cars skid
//   duskrunner   Blackout          4 s: every rival's screen goes dark (1.5 s behind a shield), the caster boosts
//   picnicrocket Balloon Hop       a balloon lifts the car over the pack for 3 s, untouchable, and drops it ahead
//   ironlunchbox Lid Slam          the lid snaps shut on the nearest car and spits it out behind
//
// A power with `kind` runs the code of that other power with its own tuning (POWER_TUNING[id]).
//
// Every power lasts at most 5 s (marks it leaves on the road up to 3 s more). Victims always go through
// race._powerHit / race._powerSlow, so shields, hit immunity, the 1.2 s spin cap and the 'hit' / 'block' events are
// the race's (the item id passed is the power id, the user is passed as `by` for the style credit). Landings of the
// hop powers emit 'land' (car, powerId). Blackout emits 'blackout' (car, seconds, caster) for the local player it
// darkens, and blinds AI drivers (st.blindTime).
// Per-car fields: st.powerTime (s left, 0 = none), st.powerId (string | null), st.powMass (mass request, composed
// with Jumbo Juice in Weapons._updateStatus), st.powScale (visual size request), st.mirageTime (s: nothing locks
// on), st.blindTime (AI: s of driving half blind). Car inputs written: boostMul, gripMul (back to 1 when the power
// ends), passThrough (no car collisions).
//
// Multiplayer: the machine that simulates the car runs its power for real (boost, hops, blink); every other machine
// runs it as a `visual` copy on the puppet (aura, particles, rings, fire) that moves no car and hits nobody.
// Victims always go through race._powerHit / race._powerSlow, which apply the hit here (host, offline) or send it
// to the host (a client's own car). Effects on what a player sees (Blackout, Mirage) and pulls on a car (Black Hole)
// are worked out on each machine for the cars it simulates, so they need no messages of their own.
// Particles of the new powers use Math.random: they never touch the race's random stream.
import * as THREE from 'three';
import { UltiProps } from './ultifx.js';

export const POWERS = {
  pipsqueak: { id: 'sugarrush', name: 'Sugar Rush', icon: '★', description: 'Three seconds of nitro: the kart shrinks and slips straight through other cars.' },
  hopscotch: { id: 'tripleskip', name: 'Triple Skip', icon: '★', description: 'Three big hops in a row, and every landing thumps the cars around it.' },
  biscuitbus: { id: 'crumbplough', name: 'Crumb Plough', icon: '★', description: 'Four seconds as an unstoppable cookie-cutter bulldozer that shoves cars out of the way.' },
  mudmuffin: { id: 'mudfling', name: 'Mud Fling', icon: '★', description: 'A wave of mud that slows everyone behind and splatters their view.' },
  gruffstomper: { id: 'earthquake', kind: 'grumpystomp', name: 'Earthquake', icon: '★', description: 'Leaps and lands so hard the road cracks: for three seconds the cracks bounce every car about.' },
  brassknuckle: { id: 'scorchmarks', name: 'Scorch Marks', icon: '★', description: 'A blazing burnout: a boost that leaves a wall of fire to spin whoever drives into it.' },
  needlenine: { id: 'slipstreamlance', kind: 'needledart', name: 'Slipstream Lance', icon: '★', description: 'Two seconds locked to the middle of the road at top speed; wind walls push cars aside.' },
  ionwisp: { id: 'sparkblink', name: 'Spark Blink', icon: '★', description: 'Blinks up the road. The electric afterimage left behind zaps any car that drives into it.' },
  velvetvortex: { id: 'blackhole', kind: 'surge', name: 'Black Hole', icon: '★', description: 'Drops a vortex behind that drags cars in and slows them, while you boost away.' },
  scarletfang: { id: 'predator', name: 'Predator', icon: '★', description: 'Marks the car ahead and dashes at it; the bite spins it out.' },
  hornetedge: { id: 'swarm', name: 'Swarm', icon: '★', description: 'Six drones chase the nearest cars and sting them with a short slow-down.' },
  silversonnet: { id: 'mirage', name: 'Mirage', icon: '★', description: 'Invisible to everyone for four seconds while two decoys drive on. Rockets and jammers lose you.' },
  neonnoodle: { id: 'neondrift', name: 'Neon Drift', icon: '★', description: 'Four seconds of double drift boosts, and every drift paints a neon line that makes cars skid.' },
  duskrunner: { id: 'blackout', kind: 'surge', name: 'Blackout', icon: '★', description: 'Four seconds of darkness for every rival while you race ahead with a boost and extra grip.' },
  picnicrocket: { id: 'balloonhop', name: 'Balloon Hop', icon: '★', description: 'A balloon lifts you over the pack for three seconds, untouchable, and drops you ahead.' },
  ironlunchbox: { id: 'lidslam', name: 'Lid Slam', icon: '★', description: 'The lid snaps shut on the nearest car and spits it out behind you.' },
};

// a car this file does not know (mods, test doubles) still gets something to spend its meter on
const FALLBACK = { id: 'surge', name: 'Power Surge', icon: '★', description: 'Two seconds of extra strong boost.' };

const BY_ID = Object.create(null);
for (const k of Object.keys(POWERS)) BY_ID[POWERS[k].id] = POWERS[k];
BY_ID[FALLBACK.id] = FALLBACK;
// the old kinds, kept runnable by id for tests and cheats (no car uses them)
BY_ID.zoomies = { id: 'zoomies', name: 'Sugar Zoomies', icon: '★', description: '' };
BY_ID.needledart = { id: 'needledart', name: 'Needle Dart', icon: '★', description: '' };
BY_ID.grumpystomp = { id: 'grumpystomp', name: 'Grumpy Stomp', icon: '★', description: '' };

export const POWER_TUNING = {
  surge: { time: 2, boostMul: 1.3, color: 0x9fd8ff },
  zoomies: { time: 3, boostMul: 1.25, grip: 1.6, color: 0xff7ad9 },
  sugarrush: { time: 3, boostMul: 1.28, grip: 1.55, scale: 0.68, color: 0xff9ad5 },
  // hops: `launch` (the third: `last`), landing ring `radius` (third: `lastRadius`) shoves cars (`nudge`, `hop`), no spin
  tripleskip: { launch: 12.5, last: 14, kick: 5, radius: 6.5, lastRadius: 9, nudge: 7, hop: 3, boost: 0.7, max: 5, color: 0x5ee36a },
  crumbplough: { time: 4, mass: 5, boostMul: 0.55, shove: 9, hop: 3, reach: 1.2, color: 0xe0a24a },
  // mud: cars up to `range` behind inside a fan (`width` + `fan` x distance either side) are capped at `slow` x top
  mudfling: { time: 3, range: 24, width: 2.2, fan: 0.32, slow: 0.7, slowTime: 2, color: 0x9a6a35 },
  grumpystomp: { launch: 15, kick: 3, radius: 13, spin: 0.9, hop: 6, impulse: 9, boost: 0.5, max: 4, color: 0xb6ff3b },
  // a stomp, then a cracked zone (`zone` radius, `zoneTime` s) that bounces cars on the ground (`quakeHop`, `quakeSpin`)
  earthquake: { launch: 14, kick: 3, radius: 10, spin: 0.7, hop: 5, impulse: 8, boost: 0.5, max: 4, zone: 10, zoneTime: 3, quakeHop: 3.5, quakeSpin: 0.35, quakePush: 3, color: 0xb6ff3b },
  // fire: a patch every `gap` units for `time` s; each burns `patchLife` s, all are out `total` s after the start
  scorchmarks: { time: 2.4, boostMul: 1.15, gap: 2.6, radius: 1.5, patchLife: 2.6, spin: 0.8, total: 5, max: 28, color: 0xff5a1a },
  needledart: { time: 2, boostMul: 1.8, grip: 1.25, flick: 6, hop: 2, color: 0xffffff },
  // the lance: steered to the middle of the road (`lock` /s), cars inside the wind walls (`wall` either side) pushed out
  slipstreamlance: { time: 2, boostMul: 1.85, grip: 1.3, flick: 6, hop: 1.5, lock: 7, wall: 5, push: 9, color: 0x4fa8ff },
  // blink: the afterimage stays `ghost` s and zaps (`spin`, `hop`) a car that comes within `zap`
  sparkblink: { distance: 30, boost: 0.9, ghost: 2, zap: 1.9, spin: 0.7, zapHop: 1.5, color: 0x22e6ff },
  // a vortex `back` units behind, `radius` wide, for `life` s: pulls cars (`pull` u/s² at the core) and slows them once
  blackhole: { time: 2.5, boostMul: 1.45, back: 5, radius: 8.5, life: 3, pull: 22, slow: 0.65, slowTime: 2, color: 0x9b5bff },
  // the prey: the nearest car ahead within `range`; homing at `turn` rad/s; a bite when within `bite` of bumper to bumper
  predator: { time: 3, boostMul: 1.6, range: 80, turn: 1.6, bite: 1.2, spin: 1.1, hop: 2.5, impulse: 6, after: 0.6, color: 0xff2a3a },
  // drones: `count`, chase cars within `range` at `speed` for `life` s; a sting slows (`slow`, `slowTime`)
  swarm: { time: 0.8, count: 6, range: 70, speed: 42, life: 4, slow: 0.72, slowTime: 1.2, color: 0xffd400 },
  mirage: { time: 4, offset: 2.8, lead: 5, color: 0xd5dae2 },
  // neon: a piece every `gap` units while drifting, each `life` s; a car that touches one skids (`spin`, `impulse`)
  neondrift: { time: 4, gap: 1.1, life: 2.6, spin: 0.55, impulse: 3, width: 0.55, color: 0xff2bd6 },
  // dark for `dark` s (`shielded` s behind a shield); AI drivers lose `aiSlow` of their throttle for as long
  blackout: { time: 4, boostMul: 1.3, grip: 1.4, dark: 4, shielded: 1.5, aiSlow: 0.78, color: 0xff8a1f },
  // the balloon: `height` over the road, `speed` x the car's top speed, `rise` s up and down
  balloonhop: { time: 3, height: 4.5, speed: 1.05, rise: 0.5, color: 0x7cffb2 },
  // the lid: a car within `range` is the target; it snaps once the car is within `snap` (`open` s to open)
  lidslam: { time: 3, range: 15, snap: 9, open: 0.3, spin: 1.2, hop: 5.5, impulse: 14, boost: 1.2, boostMul: 1.2, color: 0x9aa3ad },
};
const PT = POWER_TUNING;

/** the signature power of a car model: { id, name, icon, description } */
export function powerFor(carId) {
  return POWERS[carId] || FALLBACK;
}

/** a power by its id (POWERS[car].id), or null */
export function powerById(id) {
  return BY_ID[id] || null;
}

/** the colour of a power, 0xRRGGBB (banners, warnings, boost flames) */
export function colorOf(id) {
  const P = PT[id];
  return P && P.color != null ? P.color : 0x9fd8ff;
}

/** powers that reach every rival wherever they are (the others only matter to the cars close by) */
export const GLOBAL_POWERS = ['blackout', 'swarm', 'predator'];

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
const mr = Math.random; // particles of the new powers: never the race's random stream
const MAX_SEGS = 90;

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
    this.props = new UltiProps(race);
    this.zones = [];       // cracked road (Earthquake) and vortices (Black Hole)
    this.drones = [];      // Swarm
    this.segs = [];        // neon line pieces (Neon Drift)
    const keep = (x) => { this._res.push(x); return x; };

    // bulldozer blade: a cookie cutter in front of the car (car space: +Z forward), scalloped along the top
    const blade = new THREE.CylinderGeometry(1.55, 1.75, 0.95, 36, 2, true, -0.95, 1.9);
    const bp = blade.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      if (bp.getY(i) < 0.4) continue;
      const a = Math.atan2(bp.getX(i), bp.getZ(i));
      bp.setY(i, bp.getY(i) + 0.13 * Math.abs(Math.sin(a * 9)));
    }
    blade.computeVertexNormals();
    blade.translate(0, 0.5, 0.25);
    this.bladeGeo = keep(blade);
    this.bladeMat = keep(new THREE.MeshStandardMaterial({
      color: 0xe0a24a, emissive: 0x6a3a08, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide,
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
        st, def: null, id: '', kind: '', vis: false, t: 0, t0: 0, t2: 0, phase: 0, n: 0, acc: 0, acc2: 0, tick: 0, lx: 0, lz: 0, dur: 0,
        aura: null, auraMat: null, blade: null, cone: null, boosted: false, gripped: false,
        target: null, walls: null, reticle: null, lid: null, ball: null, marks: null, decoys: null, saved: null, hid: false,
        dT: 0, lat: 0,
      };
    }
    return s;
  }

  /** the colour of a power (0xRRGGBB) */
  colorOf(id) { return colorOf(id); }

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
    car.ultiOn = true;
    s.t = 0; s.t0 = 0; s.phase = 0; s.n = 0; s.acc = 0; s.acc2 = 0; s.tick = 0;
    s.dur = P.time || P.max || P.boost || 1;
    st.powerId = def.id;
    st.powerTime = s.dur;
    st.pwWait = -1;
    const p = car.pos;
    s.boosted = false; s.gripped = false;
    this._windup(st, P.color != null ? P.color : 0x9fd8ff);
    switch (kind) {
      case 'zoomies': this._aura(s, P.color || 0xff7ad9); this._boost(car, P, visual, s); race.fx.burst(p.x, p.y + 0.5, p.z, 26, 9, 0.5, 0.5, 0.08, 1.0, 0.5, 0.85, 1, 0, 2, 0.5, race.random); break;
      case 'sugarrush':
        this._aura(s, P.color); this._boost(car, P, visual, s);
        car.passThrough = true; st.powScale = P.scale;
        race.fx.burst(p.x, p.y + 0.5, p.z, 26, 9, 0.5, 0.5, 0.08, 1.0, 0.5, 0.85, 1, 0, 2, 0.5, race.random); // (Sugar Zoomies' burst: same draws)
        break;
      case 'surge':
        this._aura(s, P.color || 0x9fd8ff); this._boost(car, P, visual, s);
        if (def.id === 'blackhole') this._hole(st, P);
        else if (def.id === 'blackout') this._blackout(s, P);
        break;
      case 'needledart':
        this._aura(s, P.color || 0xffffff); this._boost(car, P, visual, s); this._attach(s, 'cone');
        if (def.id === 'slipstreamlance') s.walls = this.props.walls();
        break;
      case 'crumbplough': this._aura(s, P.color || 0xffa126); this._boost(car, P, visual, s); if (!visual) st.powMass = P.mass; this._attach(s, 'blade'); break;
      case 'scorchmarks': this._aura(s, 0xff5a1a); this._boost(car, P, visual, s); s.lx = p.x; s.lz = p.z; break;
      case 'mudfling': break;
      case 'tripleskip': this._hop(s, P.launch, P.kick); break;
      case 'grumpystomp': this._hop(s, P.launch, P.kick); break;
      case 'sparkblink': this._blink(s); this._aura(s, P.color || 0x22e6ff); break;
      case 'predator':
        this._aura(s, P.color); this._boost(car, P, visual, s);
        s.target = this._prey(st, P.range); s.tick = 0.25;
        break;
      case 'swarm': this._aura(s, P.color); this._swarm(st, P); break;
      case 'mirage': this._aura(s, P.color); this._mirage(s, P, true); break;
      case 'neondrift': this._aura(s, P.color); s.lx = p.x - Math.sin(car.heading) * 0.9; s.lz = p.z - Math.cos(car.heading) * 0.9; break;
      case 'balloonhop': this._balloon(s, P); break;
      case 'lidslam':
        this._aura(s, P.color);
        s.lid = this.props.lid();
        s.target = this._lidPrey(st, P.range); s.tick = 0.2; s.phase = 0; s.t2 = 0;
        break;
      default:
    }
    return true;
  }

  _boost(car, P, visual, s) {
    if (s) { s.boosted = true; s.gripped = !!P.grip; }
    if (visual) return; // a puppet: its owner boosts the real car
    car.boostMul = P.boostMul;
    if (typeof car.addBoost === 'function') car.addBoost(P.time); // on a running nitro: the next level
    else if (!(car.boostTime >= P.time)) car.boostTime = P.time;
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
    const T = time || this.now;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s && s.def) this._step(s, dt, T);
    }
    if (this.patches.length) this._updatePatches(dt, T);
    if (this.ghosts.length) this._updateGhosts(dt);
    if (this.zones.length) this._updateZones(dt, T);
    if (this.drones.length) this._updateDrones(dt, T);
    if (this.segs.length) this._updateSegs(dt, T);
    if (this.props.fading.length) this.props.update(dt);
    // blinded AI drivers and mirage timers count down here (the effects themselves live elsewhere)
    const S = this.race.states;
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (st.blindTime > 0) st.blindTime -= dt;
      if (st.mirageTime > 0 && !(this.slots[i] && this.slots[i].id === 'mirage')) st.mirageTime = 0;
    }
  }

  _step(s, dt, time) {
    const st = s.st, car = st.car, race = this.race, P = PT[s.id], p = car.pos, rnd = race.random, kind = s.kind;
    s.t += dt;
    const h = car.heading, fx_ = Math.sin(h), fz_ = Math.cos(h); // forward; left = (fz_, -fx_)
    let rem = s.dur - s.t;
    switch (kind) {
      case 'zoomies': case 'sugarrush': case 'surge': case 'needledart': case 'crumbplough': case 'scorchmarks': {
        if (rem <= 0) { this._end(s); return; }
        // the boost runs for the whole power, at this power's strength
        if (!s.vis) {
          car.boostMul = P.boostMul;
          if (!(car.boostTime >= rem)) car.boostTime = rem;
          if (P.grip) car.gripMul = P.grip;
        }
        if (kind === 'sugarrush') {
          car.passThrough = true;
          if (st.powScale !== P.scale) st.powScale = P.scale;
          s.acc2 += dt * 90;
          while (s.acc2 >= 1) { // a candy trail: pink, white and mint sprinkles off the tail
            s.acc2 -= 1;
            const c = mr(), side = (mr() - 0.5) * 0.9;
            race.fx.emit(p.x - fx_ * 0.7 + fz_ * side, p.y + 0.25 + mr() * 0.3, p.z - fz_ * 0.7 - fx_ * side, (mr() - 0.5) * 1.5, 0.5 + mr(), (mr() - 0.5) * 1.5,
              0.55, 0.32, 0.06, c < 0.45 ? 1 : c < 0.75 ? 1 : 0.55, c < 0.45 ? 0.5 : c < 0.75 ? 1 : 1, c < 0.45 ? 0.85 : c < 0.75 ? 1 : 0.8, 1, 3, 0.6);
          }
        } else if (kind === 'surge' && s.id === 'blackout') {
          this._blackoutStep(s, dt, time);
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
          if (s.id === 'slipstreamlance') this._lance(s, P, dt, time);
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
          if (mr() < dt * 40) { // chunky crumbs thrown off the cutter's edge
            const side = (mr() - 0.5) * 3, sp = 3 + mr() * 4, b = 0.75 + mr() * 0.2;
            race.fx.emit(p.x + fx_ * 1.7 + fz_ * side, p.y + 0.6, p.z + fz_ * 1.7 - fx_ * side, fz_ * side * sp * 0.5 + car.vel.x * 0.6, 3 + mr() * 4,
              -fx_ * side * sp * 0.5 + car.vel.z * 0.6, 0.6, 0.22, 0.12, b, b * 0.72, b * 0.4, 1, 16, 0.2);
          }
        } else if (kind === 'scorchmarks') {
          if (mr() < dt * 45) { // red-hot body: sparks and embers off the car
            const side = (mr() - 0.5) * 1.2;
            race.fx.emit(p.x + fz_ * side, p.y + 0.4 + mr() * 0.5, p.z - fx_ * side, (mr() - 0.5) * 2, 2 + mr() * 3, (mr() - 0.5) * 2,
              0.5, 0.18, 0.04, 1, 0.45 + mr() * 0.3, 0.1, 1, -1, 0.5);
          }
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
        for (let c = 0, nc = (dt * 70) | 0 || (mr() < dt * 70 ? 1 : 0); c < nc; c++) { // heavy clumps in the wave
          const side = mr() < 0.5 ? -0.5 : 0.5, sp = 8 + mr() * 8, a = (mr() - 0.5) * 0.8, b = 0.28 + mr() * 0.12;
          const bx = -(fx_ * Math.cos(a) + fz_ * Math.sin(a)), bz = -(fz_ * Math.cos(a) - fx_ * Math.sin(a));
          const tr = P.tint ? b * P.tint[0] : b, tg = P.tint ? b * P.tint[1] : b * 0.62, tb = P.tint ? Math.min(1, b * P.tint[2]) : b * 0.3;
          race.fx.emit(p.x - fx_ * 0.9 + fz_ * side, p.y + 0.4, p.z - fz_ * 0.9 - fx_ * side, car.vel.x * 0.4 + bx * sp, 4 + mr() * 5, car.vel.z * 0.4 + bz * sp,
            0.9, 0.8, 0.5, tr, tg, tb, 1, 18, 0.2);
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
              if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(cp.x, cp.y + 0.2, cp.z, 3, P.color || 0x9a6a35, 0.35); // splat
            }
          }
        }
        break;
      }
      case 'tripleskip': case 'grumpystomp': {
        rem = P.max - s.t;
        if (s.phase === 2 && car.onGround === false) this._dustTrail(s, P.color || 0xb6ff3b);
        if (s.phase === 1) {
          if (car.onGround === false) s.phase = 2;
          else if (s.t - s.t0 > (s.vis ? 1 : 0.3)) { this._end(s); return; } // never left the ground (a puppet's lift-off shows late)
        } else if (car.onGround !== false && s.t - s.t0 > 0.15) {
          if (kind === 'grumpystomp') {
            this._shock(st, P.radius, s.id, P.spin, P.hop, P.impulse, P.color || 0xb6ff3b);
            if (!s.vis && !(car.boostTime >= P.boost)) car.boostTime = P.boost;
            if (s.id === 'earthquake') this._quake(st, P);
            else this.props.crater(p.x, p.y, p.z, P.radius * 0.6, 0xcfe7a0);
            this._end(s); return;
          }
          s.n++;
          const last = s.n >= 3;
          this._shock(st, last ? P.lastRadius : P.radius, s.id, 0, P.hop, P.nudge, last ? 0xff7b1c : 0xffd76a);
          this.props.crater(p.x, p.y, p.z, (last ? P.lastRadius : P.radius) * 0.55, 0xd9c7a0);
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
      case 'predator': {
        if (rem <= 0) { this._end(s); return; }
        if (this._predatorStep(s, P, dt, time, rem)) return;
        break;
      }
      case 'swarm': {
        if (rem <= 0) { this._end(s); return; }
        break;
      }
      case 'mirage': {
        if (rem <= 0) { this._end(s); return; }
        st.mirageTime = rem;
        this._decoyStep(s, P, dt, time);
        break;
      }
      case 'neondrift': {
        if (rem <= 0) { this._end(s); return; }
        this._neonStep(s, P, dt, time);
        break;
      }
      case 'balloonhop': {
        if (rem <= 0) { this._end(s); return; }
        this._balloonStep(s, P, dt, time, rem);
        break;
      }
      case 'lidslam': {
        if (rem <= 0) { this._end(s); return; }
        if (this._lidStep(s, P, dt, time)) return;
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
    const st = s.st, car = st.car, race = this.race, props = this.props;
    if (!s.vis && s.boosted) {
      car.boostMul = 1;
      if (s.gripped) car.gripMul = 1;
    }
    if (s.kind === 'crumbplough' && !s.vis) st.powMass = 1;
    if (s.id === 'sugarrush' || s.id === 'balloonhop') car.passThrough = false;
    if (s.id === 'sugarrush') st.powScale = 1;
    if (s.id === 'mirage') this._mirage(s, null, false);
    if (s.id === 'balloonhop') { car.noTricks = false; if (s.ball) this._pop(s.ball.position, 0xff5b6e); }
    const root = race.root;
    if (s.aura) { s.aura.visible = false; root.remove(s.aura); }
    if (s.blade) { s.blade.visible = false; root.remove(s.blade); }
    if (s.cone) { s.cone.visible = false; root.remove(s.cone); }
    if (s.walls) { props.put('walls', s.walls); s.walls = null; }
    if (s.reticle) { props.put('reticle', s.reticle); s.reticle = null; }
    if (s.lid) { props.put('lid', s.lid); s.lid = null; }
    if (s.ball) { props.put('balloon', s.ball); s.ball = null; }
    if (s.marks) { for (const m of s.marks) if (m) props.put('marker', m); s.marks = null; }
    s.target = null;
    car.ultiOn = false;
    s.def = null; s.id = ''; s.kind = ''; s.vis = false; s.boosted = false; s.gripped = false;
    st.powerTime = 0;
    st.powerId = null;
  }

  /** this machine moves this car (its own physics, not a copy of someone else's) */
  _local(o) {
    const r = this.race;
    return r._replica ? o === r._pst : !o.pup;
  }

  /** the 0.3 s wind-up every power starts with: light pulled in from a ring around the car, a column of colour */
  _windup(st, color) {
    const race = this.race, p = st.car.pos, fx = race.fx;
    const r_ = ((color >> 16) & 255) / 255, g_ = ((color >> 8) & 255) / 255, b_ = (color & 255) / 255;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, R = 3.6 + mr() * 0.6;
      fx.emit(p.x + Math.cos(a) * R, p.y + 0.4 + mr() * 0.8, p.z + Math.sin(a) * R, -Math.cos(a) * R / 0.3, 0, -Math.sin(a) * R / 0.3,
        0.3, 0.32, 0.1, r_, g_, b_, 1, 0, 0);
    }
    for (let i = 0; i < 10; i++) {
      fx.emit(p.x + (mr() - 0.5) * 0.8, p.y + 0.3, p.z + (mr() - 0.5) * 0.8, 0, 7 + mr() * 6, 0, 0.45, 0.45, 0.08, Math.min(1, r_ + 0.3), Math.min(1, g_ + 0.3), Math.min(1, b_ + 0.3), 1, 0, 1);
    }
    if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(p.x, p.y + 0.15, p.z, 3.2, color, 0.3);
  }

  /** a balloon (or anything) popping: a ring of bits */
  _pop(pos, color) {
    const r_ = ((color >> 16) & 255) / 255, g_ = ((color >> 8) & 255) / 255, b_ = (color & 255) / 255;
    for (let i = 0; i < 26; i++) {
      const a = mr() * Math.PI * 2, e = (mr() - 0.3) * 1.2, sp = 5 + mr() * 6;
      this.race.fx.emit(pos.x, pos.y + 3.6, pos.z, Math.cos(a) * sp, e * sp, Math.sin(a) * sp, 0.6, 0.3, 0.08, i % 2 ? 1 : r_, i % 2 ? 1 : g_, i % 2 ? 1 : b_, 1, 12, 0.8);
    }
  }

  /** dust and colour streaming off a car in the air (Earthquake's leap) */
  _dustTrail(s, color) {
    const p = s.st.car.pos;
    if (mr() > 0.5) return;
    const r_ = ((color >> 16) & 255) / 255, g_ = ((color >> 8) & 255) / 255, b_ = (color & 255) / 255;
    this.race.fx.emit(p.x + (mr() - 0.5), p.y + 0.2, p.z + (mr() - 0.5), 0, -1, 0, 0.4, 0.35, 0.05, r_, g_, b_, 0.8, 0, 1);
  }

  /** turn a car (and its velocity) by `da` radians */
  _turn(car, da) {
    const cs = Math.cos(da), sn = Math.sin(da), vx = car.vel.x, vz = car.vel.z;
    car.vel.x = vx * cs + vz * sn;
    car.vel.z = -vx * sn + vz * cs;
    car.heading += da;
  }

  // ------------------------------------------------------------------ Earthquake
  _quake(st, P) {
    const p = st.car.pos, m = this.props.crack();
    m.position.set(p.x, p.y + 0.06, p.z);
    m.rotation.y = mr() * Math.PI * 2;
    m.scale.set(0.01, 1, 0.01);
    this.zones.push({ kind: 'quake', owner: st, id: 'earthquake', x: p.x, y: p.y, z: p.z, r: P.zone, life: P.zoneTime, max: P.zoneTime, tick: 0, mesh: m, hit: null });
    for (let i = 0; i < 18; i++) { // rubble thrown up
      const a = mr() * Math.PI * 2, d = mr() * P.zone * 0.8, b = 0.45 + mr() * 0.25;
      this.race.fx.emit(p.x + Math.cos(a) * d, p.y + 0.2, p.z + Math.sin(a) * d, Math.cos(a) * 2, 5 + mr() * 6, Math.sin(a) * 2, 0.9, 0.45, 0.3, b, b * 0.9, b * 0.75, 1, 22, 0.2);
    }
  }

  // ------------------------------------------------------------------ Black Hole
  _hole(st, P) {
    const car = st.car, p = car.pos, race = this.race;
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
    let x = p.x - fx_ * P.back, z = p.z - fz_ * P.back, y = p.y;
    const pr = race.track && race.track.project ? race.track.project(_v.set(x, y, z), car.trackT) : null;
    if (pr && Number.isFinite(pr.y)) y = pr.y;
    const m = this.props.vortex();
    m.position.set(x, y + 0.08, z);
    m.scale.setScalar(0.01);
    this.zones.push({ kind: 'hole', owner: st, id: 'blackhole', x, y, z, r: P.radius, life: P.life, max: P.life, tick: 0, mesh: m, hit: new Set(), pulse: 0 });
    // it opens with a bang that shows from far away: a flash, a ring across the road
    const W = race.weapons, fx = race.fx;
    fx.burst(x, y + 0.8, z, 30, 12, 0.5, 1.2, 0.2, 0.75, 0.5, 1, 1, 0, 3, 0.6, mr);
    if (W && W.shockRing) { W.shockRing(x, y + 0.25, z, P.radius * 1.5, 0xb98bff, 0.5); W.shockRing(x, y + 0.3, z, P.radius, 0xffffff, 0.3); }
  }

  _updateZones(dt, time) {
    const race = this.race, S = race.states, fx = race.fx;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt;
      if (z.life <= 0) {
        this.props.put(z.kind === 'quake' ? 'crack' : 'vortex', z.mesh);
        this.zones.splice(i, 1);
        continue;
      }
      const age = z.max - z.life, grow = Math.min(1, age / 0.25), fade = Math.min(1, z.life / 0.4);
      const P = PT[z.id], owner = z.owner;
      if (z.kind === 'quake') {
        const k = z.r * grow * (1 + 0.03 * Math.sin(time * 40));
        z.mesh.scale.set(k, 1, k);
        z.mesh.material.opacity = (0.65 + 0.35 * Math.sin(time * 18 + i)) * fade;
        if (mr() < dt * 30) { // dust and grit jumping off the cracks
          const a = mr() * Math.PI * 2, d = mr() * z.r, b = 0.6 + mr() * 0.2;
          race.smoke.emit(z.x + Math.cos(a) * d, z.y + 0.2, z.z + Math.sin(a) * d, 0, 1.5 + mr() * 2, 0, 0.8, 0.5, 1.4, b, b * 0.9, b * 0.72, 0.35 * fade, 0, 1);
          fx.emit(z.x + Math.cos(a) * d, z.y + 0.2, z.z + Math.sin(a) * d, 0, 3 + mr() * 4, 0, 0.5, 0.2, 0.12, 1, 0.7, 0.3, 1, 20, 0.2);
        }
        z.tick -= dt;
        if (z.tick > 0) continue;
        z.tick = 0.2;
        for (let j = 0; j < S.length; j++) {
          const o = S[j];
          if (o === owner || out(o) || o.car.onGround === false) continue;
          const cp = o.car.pos, dx = cp.x - z.x, dz = cp.z - z.z, d = Math.hypot(dx, dz);
          if (d > z.r + (o.car.radius || 1) * 0.5 || Math.abs(cp.y - z.y) > 2) continue;
          const inv = d > 1e-3 ? 1 / d : 0;
          race._powerHit(owner, o, z.id, P.quakeSpin, P.quakeHop, dx * inv * P.quakePush, dz * inv * P.quakePush);
        }
      } else {
        const d0 = z.mesh.userData;
        const k = z.r * grow * fade * (1 + 0.05 * Math.sin(time * 6));
        z.mesh.scale.set(k, k * 0.6, k);
        d0.disk.rotation.y -= dt * 5;
        d0.rim.rotation.y += dt * 2;
        d0.core.scale.setScalar(0.22 * (1 + 0.15 * Math.sin(time * 11)));
        d0.core.position.y = 0.25;
        let nl = dt * 140; // light spiralling into the core (lots of it: it has to read from a distance)
        while (nl > 0 && (nl >= 1 || mr() < nl)) {
          nl -= 1;
          const a = mr() * Math.PI * 2, R = z.r * grow * (0.6 + mr() * 0.45), w = 8;
          const ca = Math.cos(a), sa = Math.sin(a);
          fx.emit(z.x + ca * R, z.y + 0.3 + mr() * 0.8, z.z + sa * R, (-ca * 0.8 - sa * 0.6) * w, 0.4, (-sa * 0.8 + ca * 0.6) * w,
            0.6, 0.45, 0.06, 0.75, 0.5, 1, 1, 0, 0);
        }
        if (mr() < dt * 45) { // a column of violet light over the core
          fx.emit(z.x + (mr() - 0.5) * 0.8, z.y + 0.5, z.z + (mr() - 0.5) * 0.8, 0, 7 + mr() * 6, 0, 0.9, 1.1 * fade, 0.2, 0.7, 0.45, 1, 1, -2, 0.3);
        }
        z.pulse -= dt;
        if (z.pulse <= 0 && fade > 0.5 && race.weapons && race.weapons.shockRing) {
          z.pulse = 0.7;
          race.weapons.shockRing(z.x, z.y + 0.25, z.z, z.r * 1.15, 0x9b5bff, 0.45);
        }
        for (let j = 0; j < S.length; j++) {
          const o = S[j];
          if (o === owner || out(o)) continue;
          const cp = o.car.pos, dx = cp.x - z.x, dz = cp.z - z.z, d = Math.hypot(dx, dz);
          if (d > z.r || Math.abs(cp.y - z.y) > 3) continue;
          if (this._local(o) && !(o.shieldTime > 0) && d > 0.6) {
            const f = P.pull * (1 - d / z.r) * dt / d;
            o.car.vel.x -= dx * f;
            o.car.vel.z -= dz * f;
          }
          if (!z.hit.has(o)) {
            z.hit.add(o);
            race._powerSlow(owner, o, z.id, P.slowTime, P.slow, false);
            fx.burst(cp.x, cp.y + 0.7, cp.z, 18, 6, 0.5, 0.7, 0.1, 0.75, 0.5, 1, 1, 0, 2, 0.5, mr); // caught: a violet flare on the car
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ Slipstream Lance
  _lance(s, P, dt, time) {
    const st = s.st, car = st.car, race = this.race, p = car.pos, S = race.states;
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading), ra = car.radius || 1;
    const w = s.walls;
    if (w) {
      this._follow(w, car, 1, 1);
      w.userData.mat.opacity = 0.55 * Math.min(1, s.t * 6, (s.dur - s.t) * 4);
      if (w.userData.mat.map) w.userData.mat.map.offset.x = (time * 3) % 1;
    }
    if (!s.vis && race.track && race.track.project) {
      // locked to the middle of the road: aim along the road, back toward the centre line
      const pr = race.track.project(p, Number.isFinite(car.trackT) ? car.trackT : undefined);
      if (pr && Number.isFinite(pr.t)) {
        const sp = race.track.sample(pr.t, undefined, pr.branch);
        const lat = Number.isFinite(pr.lateral) ? pr.lateral : 0;
        const k = clamp(lat * 0.12, -0.45, 0.45);
        const dx = sp.tangent.x - sp.right.x * k, dz = sp.tangent.z - sp.right.z * k;
        const da = wrapAngle(Math.atan2(dx, dz) - car.heading);
        if (Math.abs(da) < 1.2) this._turn(car, da * Math.min(1, dt * P.lock));
      }
    }
    // the wind walls push the cars beside and just ahead out of the way
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o) || o.hitImmune > 0) continue;
      const cp = o.car.pos, dx = cp.x - p.x, dz = cp.z - p.z, ro = o.car.radius || 1;
      const along = dx * fx_ + dz * fz_, side = dx * fz_ - dz * fx_;
      if (along < -2 || along > ra + ro + 4 || Math.abs(side) > P.wall || Math.abs(cp.y - p.y) > 2) continue;
      const sg = side >= 0 ? 1 : -1;
      race._powerHit(st, o, s.id, 0, P.hop, fz_ * sg * P.push, -fx_ * sg * P.push);
    }
    if (mr() < dt * 50) {
      const sg = mr() < 0.5 ? -1 : 1;
      race.fx.emit(p.x + fz_ * sg * 2.2 + fx_ * 2, p.y + 0.4 + mr() * 1.2, p.z - fx_ * sg * 2.2 + fz_ * 2, -car.vel.x * 0.6, 0, -car.vel.z * 0.6,
        0.25, 0.25, 0.03, 0.75, 0.9, 1, 0.9, 0, 0);
    }
  }

  // ------------------------------------------------------------------ Predator
  /** the nearest car ahead within `range` units (by progress) that can be seen */
  _prey(st, range) {
    const race = this.race, S = race.states, len = (race.track && race.track.length) || 500;
    let best = null, bd = range / len;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o) || o.mirageTime > 0) continue;
      const d = race.gapAhead(st, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  _predatorStep(s, P, dt, time, rem) {
    const st = s.st, car = st.car, race = this.race, p = car.pos;
    if (!s.vis) {
      car.boostMul = P.boostMul;
      if (!(car.boostTime >= rem)) car.boostTime = rem;
    }
    let tg = s.target;
    if (tg && (out(tg) || tg.mirageTime > 0)) tg = s.target = null;
    if (!tg) {
      s.tick -= dt;
      if (s.tick <= 0) { s.tick = 0.25; tg = s.target = this._prey(st, P.range); }
    }
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
    if (mr() < dt * 60) { // red streaks off the flanks
      const sg = mr() < 0.5 ? -0.6 : 0.6;
      race.fx.emit(p.x + fz_ * sg - fx_ * 0.6, p.y + 0.45, p.z - fx_ * sg - fz_ * 0.6, -car.vel.x * 0.4, 0.3, -car.vel.z * 0.4, 0.35, 0.3, 0.04, 1, 0.12, 0.15, 1, 0, 0);
    }
    if (!tg) {
      if (s.reticle) { this.props.put('reticle', s.reticle); s.reticle = null; }
      return false;
    }
    const tp = tg.car.pos, dx = tp.x - p.x, dz = tp.z - p.z, d = Math.hypot(dx, dz);
    if (!s.reticle) s.reticle = this.props.reticle();
    const rk = 1.2 + 0.15 * Math.sin(time * 14);
    s.reticle.position.set(tp.x, tp.y + 0.2, tp.z);
    s.reticle.rotation.set(-Math.PI / 2, 0, time * 2.5);
    s.reticle.scale.setScalar(rk * Math.max(1, (tg.car.radius || 1)));
    if (!s.vis && d > 1e-3) { // the dash bends toward the prey
      const da = wrapAngle(Math.atan2(dx, dz) - car.heading);
      if (Math.abs(da) < 1.0) this._turn(car, clamp(da, -P.turn * dt, P.turn * dt));
    }
    if (d < (car.radius || 1) + (tg.car.radius || 1) + P.bite && Math.abs(tp.y - p.y) < 2.5) {
      race._powerHit(st, tg, s.id, P.spin, P.hop, fx_ * P.impulse, fz_ * P.impulse);
      this.props.jaws(tp.x, tp.y, tp.z, car.heading);
      race.fx.burst(tp.x, tp.y + 0.8, tp.z, 24, 9, 0.4, 0.45, 0.06, 1, 0.15, 0.2, 1, 6, 1, 0.4, mr);
      const vis = s.vis;
      this._end(s);
      if (!vis && !(car.boostTime >= P.after)) car.boostTime = P.after;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ Swarm
  _swarm(st, P) {
    const race = this.race, S = race.states, p = st.car.pos;
    const list = [];
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o) || o.mirageTime > 0) continue;
      const d = Math.hypot(o.car.pos.x - p.x, o.car.pos.z - p.z);
      if (d <= P.range) list.push([d, o]);
    }
    list.sort((a, b) => a[0] - b[0]);
    const n = Math.min(list.length, P.count);
    for (let i = 0; i < P.count; i++) {
      const m = this.props.drone();
      const a = (i / P.count) * Math.PI * 2 + st.car.heading;
      const dr = {
        mesh: m, owner: st, target: n ? list[i % n][1] : null, life: n ? P.life : 1.2,
        x: p.x + Math.cos(a) * 1.2, y: p.y + 1.2, z: p.z + Math.sin(a) * 1.2,
        vx: Math.cos(a) * 9, vy: 6, vz: Math.sin(a) * 9, ph: mr() * 6,
      };
      m.position.set(dr.x, dr.y, dr.z);
      this.drones.push(dr);
    }
  }

  _updateDrones(dt, time) {
    const race = this.race, P = PT.swarm, S = race.states;
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const dr = this.drones[i];
      dr.life -= dt;
      let tg = dr.target;
      if (tg && (out(tg) || tg.mirageTime > 0)) {
        // lost it: the nearest other car within reach, if any
        tg = dr.target = null;
        let bd = P.range;
        for (let j = 0; j < S.length; j++) {
          const o = S[j];
          if (o === dr.owner || out(o) || o.mirageTime > 0) continue;
          const d = Math.hypot(o.car.pos.x - dr.x, o.car.pos.z - dr.z);
          if (d < bd) { bd = d; tg = dr.target = o; }
        }
      }
      if (dr.life <= 0) {
        race.fx.burst(dr.x, dr.y, dr.z, 8, 4, 0.3, 0.25, 0.04, 1, 0.85, 0.2, 1, 6, 1, 0.5, mr);
        this.props.put('drone', dr.mesh);
        this.drones.splice(i, 1);
        continue;
      }
      let tx, ty, tz;
      if (tg) { const q = tg.car.pos; tx = q.x; ty = q.y + 0.8; tz = q.z; }
      else { const q = dr.owner.car.pos, a = time * 4 + i; tx = q.x + Math.cos(a) * 2; ty = q.y + 2; tz = q.z + Math.sin(a) * 2; }
      const dx = tx - dr.x, dy = ty - dr.y, dz = tz - dr.z, d = Math.hypot(dx, dy, dz) || 1;
      const sp = P.speed * Math.min(1, 0.45 + (P.life - dr.life) * 1.2);
      const k = Math.min(1, dt * 5);
      dr.vx += (dx / d * sp - dr.vx) * k;
      dr.vy += (dy / d * sp - dr.vy) * k + Math.sin(time * 9 + dr.ph) * dt * 6;
      dr.vz += (dz / d * sp - dr.vz) * k;
      dr.x += dr.vx * dt; dr.y += dr.vy * dt; dr.z += dr.vz * dt;
      const m = dr.mesh;
      m.position.set(dr.x, dr.y, dr.z);
      m.rotation.set(0, Math.atan2(dr.vx, dr.vz), 0);
      const fl = 0.35 + 0.65 * Math.abs(Math.sin(time * 70 + dr.ph));
      m.userData.w1.scale.set(1, 1, fl); m.userData.w2.scale.set(1, 1, fl);
      if (mr() < dt * 30) race.fx.emit(dr.x, dr.y, dr.z, 0, 0, 0, 0.25, 0.18, 0.02, 1, 0.85, 0.2, 0.9, 0, 0);
      if (tg && d < 1.3 + (tg.car.radius || 1) * 0.4) {
        race._powerSlow(dr.owner, tg, 'swarm', P.slowTime, P.slow, false);
        race.fx.burst(dr.x, dr.y, dr.z, 14, 7, 0.3, 0.3, 0.04, 1, 0.9, 0.25, 1, 4, 1, 0.5, mr);
        this.props.put('drone', m);
        this.drones.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ Mirage
  _mirage(s, P, on) {
    const st = s.st, car = st.car, race = this.race, props = this.props;
    if (on) {
      st.mirageTime = P.time;
      const mine = (st === race._pst || st.seat != null) && !race.spectating; // (split screen: every seat's own view)
      if (car.mesh) {
        s.decoys = [props.decoy(car.mesh), props.decoy(car.mesh)];
        if (mine) s.saved = props.glass(car.mesh, true);
        else { s.hid = true; car.mesh.visible = false; car._mirageHidden = true; }
      }
      s.dT = Number.isFinite(car.trackT) ? car.trackT : 0;
      s.lat = Number.isFinite(car.lateral) ? car.lateral : 0;
      // rockets already flying at this car lose it
      const W = race.weapons;
      if (W && W.rockets) for (const r of W.rockets) if (r.target === st) r.target = null;
      const p = car.pos;
      race.fx.burst(p.x, p.y + 0.6, p.z, 34, 8, 0.5, 0.5, 0.06, 0.85, 0.9, 1, 1, 0, 1.5, 0.5, mr);
      return;
    }
    st.mirageTime = 0;
    if (s.saved) { props.glass(car.mesh, false, s.saved); s.saved = null; }
    if (s.hid) { s.hid = false; if (car.mesh) car.mesh.visible = true; car._mirageHidden = false; }
    if (s.decoys) {
      for (const d of s.decoys) {
        race.fx.burst(d.position.x, d.position.y + 0.6, d.position.z, 18, 6, 0.4, 0.45, 0.05, 0.85, 0.9, 1, 1, 0, 1.5, 0.5, mr);
        props.dropDecoy(d);
      }
      s.decoys = null;
    }
    const p = car.pos;
    race.fx.burst(p.x, p.y + 0.6, p.z, 24, 6, 0.45, 0.45, 0.05, 0.85, 0.9, 1, 1, 0, 1.5, 0.5, mr);
  }

  _decoyStep(s, P, dt, time) {
    const st = s.st, car = st.car, race = this.race, track = race.track;
    if (s.hid && car.mesh && car.mesh.visible) car.mesh.visible = false; // something else showed it again
    if (!s.decoys || !track || !track.sample) return;
    const len = track.length || 500, sp = Math.max(8, Math.hypot(car.vel.x, car.vel.z));
    s.dT = (s.dT + sp * dt / len) % 1;
    for (let k = 0; k < s.decoys.length; k++) {
      const d = s.decoys[k];
      const smp = track.sample((s.dT + (P.lead + k * 2) / len) % 1, undefined, car.branch);
      const lim = Math.max(0, smp.halfWidth - 1.4);
      const lat = clamp(s.lat + (k ? -1 : 1) * P.offset + Math.sin(time * 2 + k * 3) * 0.6, -lim, lim);
      d.position.set(smp.pos.x + smp.right.x * lat, smp.pos.y, smp.pos.z + smp.right.z * lat);
      d.rotation.set(0, Math.atan2(smp.tangent.x, smp.tangent.z), 0);
      d.scale.copy(car.mesh ? car.mesh.scale : d.scale);
    }
    if (mr() < dt * 10) { // the odd shimmer where the real car is
      const p = car.pos;
      race.fx.emit(p.x + (mr() - 0.5) * 1.5, p.y + 0.3 + mr() * 0.8, p.z + (mr() - 0.5) * 1.5, 0, 0.6, 0, 0.4, 0.2, 0.02, 0.85, 0.9, 1, 0.5, 0, 0);
    }
  }

  // ------------------------------------------------------------------ Neon Drift
  _neonStep(s, P, dt, time) {
    const st = s.st, car = st.car, race = this.race, p = car.pos;
    if (!s.vis && car.driftBoost > 0) car.boostTime *= 2; // this step paid a drift boost: double it
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
    const rx = p.x - fx_ * 0.9, rz = p.z - fz_ * 0.9;
    const painting = car.onGround !== false && (car.drifting || (st.ai && Math.abs(car.controls.steer || 0) > 0.45));
    if (painting) {
      const dx = rx - s.lx, dz = rz - s.lz, d = Math.hypot(dx, dz);
      if (d >= P.gap) {
        if (d < P.gap * 4) this._seg(st, s.lx, p.y, s.lz, rx, rz, P, s.n++);
        s.lx = rx; s.lz = rz;
      }
    } else { s.lx = rx; s.lz = rz; }
    if (mr() < dt * 40) { // underglow
      const c = mr() < 0.5;
      race.fx.emit(p.x + (mr() - 0.5) * 1.6, p.y + 0.12, p.z + (mr() - 0.5) * 1.6, 0, 0.3, 0, 0.35, 0.5, 0.1, c ? 1 : 0.17, c ? 0.17 : 0.9, c ? 0.84 : 1, 0.8, 0, 0);
    }
  }

  _seg(owner, x1, y, z1, x2, z2, P, n) {
    if (this.segs.length >= MAX_SEGS) {
      const old = this.segs.shift();
      this.props.put(old.kind, old.mesh);
    }
    const kind = 'neon' + (n & 1), m = this.props.neon(n);
    const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz);
    m.position.set((x1 + x2) / 2, y + 0.03, (z1 + z2) / 2);
    m.rotation.set(0, Math.atan2(dx, dz), 0);
    m.scale.set(P.width, 1, l + 0.15);
    this.segs.push({ mesh: m, kind, owner, x1, z1, x2, z2, y, life: P.life, max: P.life });
  }

  _updateSegs(dt, time) {
    const race = this.race, S = race.states, P = PT.neondrift;
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const g = this.segs[i];
      g.life -= dt;
      if (g.life <= 0) { this.props.put(g.kind, g.mesh); this.segs.splice(i, 1); continue; }
      const f = Math.min(1, g.life / 0.5);
      g.mesh.scale.y = 0.6 + 0.4 * f + 0.15 * Math.sin(time * 30 + i);
      g.mesh.scale.x = P.width * (0.4 + 0.6 * f);
      const ex = g.x2 - g.x1, ez = g.z2 - g.z1, ll = ex * ex + ez * ez || 1;
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o === g.owner || out(o) || o.hitImmune > 0 || o.car.onGround === false) continue;
        const cp = o.car.pos;
        if (Math.abs(cp.y - g.y) > 1.5) continue;
        const t = clamp(((cp.x - g.x1) * ex + (cp.z - g.z1) * ez) / ll, 0, 1);
        const qx = g.x1 + ex * t - cp.x, qz = g.z1 + ez * t - cp.z, rr = P.width * 0.5 + (o.car.radius || 1) * 0.6;
        if (qx * qx + qz * qz > rr * rr) continue;
        const sx = Math.sin(o.car.heading), sz = Math.cos(o.car.heading);
        race._powerHit(g.owner, o, 'neondrift', P.spin, 0, sz * P.impulse, -sx * P.impulse);
      }
    }
  }

  // ------------------------------------------------------------------ Blackout
  _blackout(s, P) {
    const st = s.st, race = this.race, S = race.states, me = race._pst;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o)) continue;
      const dur = o.shieldTime > 0 ? P.shielded : P.dark;
      if ((o === me || o.seat != null) && !race.spectating) race._emit('blackout', o.car, dur, st.car);
      else if (o.ai && !o.pup) o.blindTime = Math.max(o.blindTime || 0, dur);
    }
    const p = st.car.pos;
    for (let i = 0; i < 40; i++) { // night falls: dark smoke rolling out from the car
      const a = mr() * Math.PI * 2, sp = 6 + mr() * 8;
      race.smoke.emit(p.x, p.y + 0.5, p.z, Math.cos(a) * sp, 0.5 + mr(), Math.sin(a) * sp, 1.2, 0.8, 3, 0.05, 0.04, 0.08, 0.7, 0, 1.2);
    }
    if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(p.x, p.y + 0.2, p.z, 14, P.color, 0.5);
  }

  /** the caster sees every rival marked in orange, through walls */
  _blackoutStep(s, dt, time) {
    const st = s.st, race = this.race, S = race.states;
    if (st !== race._pst || race.spectating) return;
    if (!s.marks) s.marks = [];
    const p = st.car.pos;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      let m = s.marks[i];
      if (o === st || out(o)) {
        if (m) { this.props.put('marker', m); s.marks[i] = null; }
        continue;
      }
      if (!m) m = s.marks[i] = this.props.marker();
      const cp = o.car.pos, d = Math.hypot(cp.x - p.x, cp.z - p.z);
      m.position.set(cp.x, cp.y + 2.2, cp.z);
      m.lookAt(p.x, cp.y + 2.2, p.z);
      m.scale.setScalar((1 + d * 0.02) * (1 + 0.08 * Math.sin(time * 9 + i)));
    }
  }

  // ------------------------------------------------------------------ Balloon Hop
  _balloon(s, P) {
    const st = s.st, car = st.car;
    s.ball = this.props.balloon();
    s.ball.position.copy(car.pos);
    s.ball.userData.ball.scale.setScalar(0.2);
    car.passThrough = true;
    st.hitImmune = Math.max(st.hitImmune || 0, P.time + 0.25);
    s.lat = Number.isFinite(car.lateral) ? car.lateral : 0;
    if (!s.vis) { car.noTricks = true; car.launch(5); }
  }

  _balloonStep(s, P, dt, time, rem) {
    const st = s.st, car = st.car, race = this.race, p = car.pos, track = race.track;
    car.passThrough = true;
    if (!(st.hitImmune >= rem)) st.hitImmune = rem;
    const b = s.ball;
    if (b) {
      b.position.set(p.x, p.y + 0.3, p.z);
      b.rotation.set(Math.sin(time * 2.3) * 0.12, car.heading, Math.sin(time * 3.1) * 0.12);
      b.userData.ball.scale.setScalar(0.2 + 1.05 * Math.min(1, s.t / 0.35));
    }
    if (s.vis || !track || !track.project) return;
    car.noTricks = true;
    const pr = track.project(p, Number.isFinite(car.trackT) ? car.trackT : undefined);
    if (!pr || !Number.isFinite(pr.t)) return;
    const sp = track.sample(pr.t, undefined, pr.branch);
    const ground = Number.isFinite(pr.y) ? pr.y : sp.pos.y;
    const up = Math.min(1, s.t / P.rise), down = Math.min(1, rem / P.rise);
    const e = Math.min(up, down), h = P.height * e * e * (3 - 2 * e);
    const top = (car.def && car.def.topSpeed) || 35;
    const v = Math.max(Math.hypot(car.vel.x, car.vel.z), top * P.speed);
    const lim = Math.max(0, sp.halfWidth - (car.radius || 1) - 0.5);
    const lat = Number.isFinite(pr.lateral) ? pr.lateral : 0, err = clamp(s.lat, -lim, lim) - lat;
    car.vel.x = sp.tangent.x * v + sp.right.x * err * 2;
    car.vel.z = sp.tangent.z * v + sp.right.z * err * 2;
    const want = ground + h, dy = want - p.y;
    p.y += dy * (1 - Math.exp(-8 * dt));
    if (p.y > ground + 0.05) car.onGround = false;
    car._vy = dy * 4;
    const da = wrapAngle(Math.atan2(sp.tangent.x, sp.tangent.z) - car.heading);
    this._turn(car, da * Math.min(1, dt * 5));
  }

  // ------------------------------------------------------------------ Lid Slam
  /** the car to swallow: the nearest within `range`, those in front count as closer */
  _lidPrey(st, range) {
    const S = this.race.states, car = st.car, p = car.pos;
    const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
    let best = null, bs = Infinity;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || out(o) || o.mirageTime > 0) continue;
      const dx = o.car.pos.x - p.x, dz = o.car.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > range || Math.abs(o.car.pos.y - p.y) > 3) continue;
      const score = d - (dx * fx_ + dz * fz_) * 0.3;
      if (score < bs) { bs = score; best = o; }
    }
    return best;
  }

  /** returns true when the power ended */
  _lidStep(s, P, dt, time) {
    const st = s.st, car = st.car, race = this.race, p = car.pos;
    const lid = s.lid, hinge = lid && lid.userData.hinge;
    if (lid) this._follow(lid, car, 1, 1);
    let tg = s.target;
    if (tg && (out(tg) || tg.mirageTime > 0)) tg = s.target = null;
    if (s.phase === 0) {
      if (!tg) { s.tick -= dt; if (s.tick <= 0) { s.tick = 0.2; tg = s.target = this._lidPrey(st, P.range); } }
      if (hinge) hinge.rotation.x = -0.08 * Math.abs(Math.sin(time * 18)); // rattling
      if (tg && Math.hypot(tg.car.pos.x - p.x, tg.car.pos.z - p.z) < P.snap + (tg.car.radius || 1)) { s.phase = 1; s.t2 = 0; }
      return false;
    }
    s.t2 += dt;
    if (s.phase === 1) {
      if (hinge) hinge.rotation.x = -1.25 * Math.min(1, s.t2 / P.open);
      if (s.t2 < P.open) return false;
      const fx_ = Math.sin(car.heading), fz_ = Math.cos(car.heading);
      if (tg && Math.hypot(tg.car.pos.x - p.x, tg.car.pos.z - p.z) < (P.snap + (tg.car.radius || 1)) * 1.4) {
        const tp = tg.car.pos;
        race._powerHit(st, tg, s.id, P.spin, P.hop, -fx_ * P.impulse, -fz_ * P.impulse);
        race.fx.burst(tp.x, tp.y + 0.8, tp.z, 26, 9, 0.45, 0.45, 0.08, 0.85, 0.88, 0.95, 1, 10, 1, 0.5, mr);
        if (race.weapons && race.weapons.shockRing) race.weapons.shockRing(tp.x, tp.y + 0.3, tp.z, 4, P.color, 0.35);
        this._boost(car, { boostMul: P.boostMul, time: P.boost }, s.vis, s);
      }
      s.phase = 2; s.t2 = 0;
      return false;
    }
    if (hinge) hinge.rotation.x = -1.25 * Math.max(0, 1 - s.t2 / 0.12);
    if (s.t2 > 0.35) { this._end(s); return true; }
    return false;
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
      let nf = dt * 36; // a wall of flame: tall licks, embers drifting up, a little smoke
      while (nf > 0 && (nf >= 1 || mr() < nf)) {
        nf -= 1;
        fx.emit(pa.x + (mr() - 0.5) * P.radius * 1.2, pa.y + 0.3, pa.z + (mr() - 0.5) * P.radius * 1.2, (mr() - 0.5) * 0.5, 6 + mr() * 4, (mr() - 0.5) * 0.5,
          0.5, 1.35 * fade, 0.25, 1, 0.5 + mr() * 0.35, 0.1, 0.95, -3, 0.8);
        if (mr() < 0.4) fx.emit(pa.x, pa.y + 0.8, pa.z, (mr() - 0.5) * 3, 3 + mr() * 4, (mr() - 0.5) * 3, 1.2, 0.14, 0.05, 1, 0.7, 0.25, 1, -1, 0.3);
      }
      if (mr() < dt * 5) race.smoke.emit(pa.x, pa.y + 1.6, pa.z, 0, 2, 0, 1.4, 0.8, 2.2, 0.2, 0.17, 0.15, 0.4 * fade, -1, 1);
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
      this._ghost(car.pos.x, car.pos.y, car.pos.z, car.heading, st.sclX || 1, st);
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
    this._ghost(ox, oy, oz, car.heading, st.sclX || 1, st);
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

  _ghost(x, y, z, heading, scale, owner) {
    let g = this._ghostFree.pop();
    if (!g) {
      const mat = this._lightMat(0x22e6ff, 0.6);
      mat.side = THREE.FrontSide;
      const mesh = new THREE.Mesh(this.ghostGeo, mat);
      mesh.renderOrder = 9;
      g = { mesh, mat, t: 0 };
    }
    g.t = 0;
    g.owner = owner || null;
    g.x = x; g.y = y; g.z = z;
    g.mesh.position.set(x, y, z);
    g.mesh.rotation.y = heading;
    g.mesh.scale.setScalar(scale);
    this.race.root.add(g.mesh);
    this.ghosts.push(g);
  }

  _updateGhosts(dt) {
    const P = PT.sparkblink, life = P.ghost, race = this.race, S = race.states;
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.t += dt;
      const k = g.t / life;
      if (k >= 1) {
        race.root.remove(g.mesh);
        g.owner = null;
        this._ghostFree.push(g);
        this.ghosts.splice(i, 1);
        continue;
      }
      g.mat.opacity = (0.55 + 0.2 * Math.sin(g.t * 40)) * (1 - k * k);
      g.mesh.scale.y = 1 + Math.max(0, k - 0.7) * 4; // stretches up as it goes
      if (mr() < dt * 24) { // it crackles
        const a = mr() * Math.PI * 2;
        race.fx.emit(g.x + Math.cos(a) * 0.7, g.y + 0.3 + mr() * 0.6, g.z + Math.sin(a) * 0.7, Math.cos(a) * 3, 1 + mr() * 2, Math.sin(a) * 3,
          0.2, 0.18, 0.02, 0.4, 0.95, 1, 1, 0, 0);
      }
      if (!g.owner || k > 0.9) continue;
      // a car that drives into the afterimage gets zapped
      for (let j = 0; j < S.length; j++) {
        const o = S[j];
        if (o === g.owner || out(o) || o.hitImmune > 0) continue;
        const cp = o.car.pos, dx = cp.x - g.x, dz = cp.z - g.z, rr = P.zap + (o.car.radius || 1) * 0.5;
        if (dx * dx + dz * dz > rr * rr || Math.abs(cp.y - g.y) > 2) continue;
        if (race._powerHit(g.owner, o, 'sparkblink', P.spin, P.zapHop, 0, 0) === 1) {
          race.fx.burst(cp.x, cp.y + 0.6, cp.z, 18, 8, 0.3, 0.35, 0.04, 0.4, 0.95, 1, 1, 0, 1.5, 0.5, mr);
        }
      }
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
    const pd = powerFor(car.def && (car.def.powerCar || car.def.id)), id = pd.id, kind = pd.kind || pd.id;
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
      case 'earthquake': return ground && (near < 11 || (waited > 8 && straight));
      case 'crumbplough': return ground && fast && (ahead < 16 || waited > 6);
      case 'mudfling': return ground && fast && (behind < 20 || waited > 10);
      case 'sparkblink': return ground && fast && (waited > 0.5 || ahead < 25);
      case 'sugarrush': return ground && fast && (ahead < 10 || (straight && waited > 2));
      case 'slipstreamlance': return ground && fast && (straight || ahead < 18);
      case 'blackhole': return ground && fast && (behind < 18 || waited > 6);
      case 'predator': return ground && fast && (!!this._prey(st, PT.predator.range * 0.6) || waited > 8);
      case 'swarm': return near < 40 || waited > 5;
      case 'mirage': return waited > 1.5;
      case 'neondrift': return ground && fast && (!straight || waited > 6);
      case 'blackout': return ground && fast && waited > 1;
      case 'balloonhop': return ground && fast && (ahead < 14 || waited > 6);
      case 'lidslam': return ground && (near < 9 || waited > 9);
      default:
        if (kind === 'grumpystomp') return ground && (near < 11 || (waited > 8 && straight));
        return ground && fast && straight; // the boosts: any clear straight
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
    this.props.warm(g);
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
    for (const z of this.zones) this.props.put(z.kind === 'quake' ? 'crack' : 'vortex', z.mesh);
    for (const d of this.drones) this.props.put('drone', d.mesh);
    for (const g of this.segs) this.props.put(g.kind, g.mesh);
    this.zones.length = this.drones.length = this.segs.length = 0;
    this.props.dispose();
    for (const pa of this.patches) root.remove(pa.mesh);
    for (const g of this.ghosts) { root.remove(g.mesh); g.mat.dispose(); }
    for (const g of this._ghostFree) g.mat.dispose();
    this.patches.length = this._patchFree.length = this.ghosts.length = this._ghostFree.length = 0;
    if (this._warmMat) { this._warmMat.dispose(); this._warmMat = null; }
    for (const st of this.race.states) {
      st.powerTime = 0; st.powerId = null; st.powMass = 1; st.powScale = 1; st.mirageTime = 0; st.blindTime = 0;
      if (st.car) { st.car.passThrough = false; st.car.noTricks = false; }
    }
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
