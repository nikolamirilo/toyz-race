// Toyz Race — race logic core. Dependency-injected (Car, AIDriver, CARS, resolveCarCollisions)
// so it can be tested without the cars module. `index.js` wires the real ones in.
import * as THREE from 'three';
import { SkyRamp } from './skyramp.js';
import { ITEMS, ITEM_BY_ID, ITEM_TUNING, MAX_SLOW_TIME, SLOW_GRACE, LOCAL_ONLY_ITEMS, pickItemFor } from './items.js';
import { Particles } from './particles.js';
import { PickupField } from './pickups.js';
import { Weapons } from './weapons.js';
import { Battle, BATTLE } from './battle.js';
import { BattleDriver } from './battle-ai.js';
import { PuppetTrack } from './puppet.js';
import { Kickables } from './kickables.js';
import { HostNet, ClientNet } from './net.js';
import { Powers, powerFor, POWER_TUNING as powerTuning } from './powers.js';
import { ItemFx } from './itemfx.js';
import { Stunts, COMBO_WINDOW } from './stunts.js';
import { TWISTS, ATTACK_ITEMS } from '../online/career.js';

const TWIST_IDS = TWISTS.map((t) => t.id);

export const DRIVER_NAMES = [
  'Zippy Zoe', 'Sprocket Sam', 'Captain Cog', 'Nitro Nell', 'Dizzy Dax', 'Pip Piston',
  'Wobbly Wes', 'Turbo Tam', 'Bolt Benny', 'Lulu Lugnut', 'Axel Fizz', 'Greta Grip',
];

const COUNTDOWN_AT = [0.2, 1.2, 2.2]; // '3', '2', '1'
const GO_AT = 3.2;
const RACE_OVER_DELAY = 1.6;
// Opponents per difficulty (Easy, Normal, Hard, Extra hard, Extreme): driving skill (AIDriver 0..1), car performance
// (x top speed and acceleration), and the rubber band: how much a bot eases off ahead of the player / pushes behind.
// Past Hard the bots already drive near the limit, so the top two levels add pace and drop most of the easing off.
export const DIFFICULTY_LEVELS = [
  { skill: 0.45, perf: 1, ease: 0.08, push: 0.06 },
  { skill: 0.68, perf: 1, ease: 0.08, push: 0.06 },
  { skill: 0.88, perf: 1, ease: 0.08, push: 0.06 },
  { skill: 0.95, perf: 1.04, ease: 0.04, push: 0.06 },
  { skill: 1.0, perf: 1.11, ease: 0, push: 0.07 },
];
const MAX_DIFFICULTY = DIFFICULTY_LEVELS.length - 1;
/** the most cars a race holds (player included) */
export const MAX_CARS = 12;
const CRASH_THRESHOLD = 4;
const WRONG_WAY_TIME = 1.0;
const MP_OVER_TIMEOUT = 20; // multiplayer: the race ends for everybody this long after the first human finished
const ALT_COLORS = ['#ff5a3c', '#3c8dff', '#ffd23f', '#41d67a', '#c05cff', '#ff8ad1', '#3fe0d0', '#f2f2f2'];
// the nine items of the original game: the only ones a network race hands out (their indices are a wire format)
const AIR_ITEMS = ITEMS.map((it) => it.id).filter((id) => id !== 'pogo');

// --- earned boosts (CONTRACT-FEEL 3.2)
const DRAFT_MIN = 3, DRAFT_MAX = 15, DRAFT_SIDE = 1.6; // the wake of the car ahead, in the follower's own frame
const DRAFT_SPEED = 0.55;         // both cars above this fraction of their top speed
const DRAFT_BUILD = 1.2;          // s to a full charge (it decays twice as fast)
const DRAFT_ON = 0.25;            // charge at which 'draft' (car, 'on') fires
const SLING_BOOST = 0.6, SLING_CD = 1.5, SLING_NEAR = 22;
const START_PERFECT = 0.30, START_GOOD = 0.65, START_BURNOUT = 1.6; // s the throttle was down before GO
const START_BOOST = [0, 0.7, 1.3], BURNOUT_TIME = 0.6, BURNOUT_ACCEL = 0.4;
const TIER_RGB = [[1, 1, 1], [0.3, 0.6, 1.0], [1.0, 0.55, 0.12], [1.0, 0.3, 0.8]]; // drift sparks: -, blue, orange, pink
// --- hoops, hazards, rescue (3.4)
const HOOP_BOOST = 1.0, HOOP_CD = 1.0;
const HAZARD_CD = 0.6, HAZARD_SPIN = 0.9, NEAR_MISS = 1.6;
const OFF_ROAD_TIME = 1.5, OFF_ROAD_MARGIN = 0.75, PICKUP_CD = 1.0;
// --- elimination (3.5)
const ELIM_PER_CAR = 20, ELIM_GRACE = 20, ELIM_WARN = [5, 3, 2, 1];

const _v = new THREE.Vector3();
const _aiOpts = { due: false, wants: false };

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/** is (x, z) in the lane right in front of a car at p heading (fx, fz), between `near` and `reach` units away? */
function inPath(p, fx, fz, reach, x, z, near) {
  const dx = x - p.x, dz = z - p.z;
  const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
  return along > near && along < reach && side > -1.6 && side < 1.6;
}

function byRank(a, b) {
  if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1; // knocked-out cars keep their place at the back
  if (a.eliminated) return a.elimPos - b.elimPos;
  if (a.finished !== b.finished) return a.finished ? -1 : 1;
  if (a.finished) return a.finishTime - b.finishTime || a.index - b.index;
  return b.progress - a.progress || a.index - b.index;
}

/** Battery battle: the cars still running by batteries (then by hits landed), the knocked-out ones in the order they went */
function byBattle(a, b) {
  if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
  if (a.eliminated) return a.elimPos - b.elimPos;
  return b.batteries - a.batteries || b.zaps - a.zaps || a.index - b.index;
}

/**
 * The controls a person's car reads this step. `pc` is one set (the player) or, in split screen, one per seat.
 * @param {any} pc  @param {any} st  @param {any} pst
 */
function seatControls(pc, st, pst) {
  if (!pc) return null;
  if (Array.isArray(pc)) return st.seat != null ? pc[st.seat] || null : st === pst ? pc[0] || null : null;
  return st === pst ? pc : null;
}

export class RaceCore {
  /**
   * @param {import('../types/contracts.js').RaceOptions} opts { scene, track, playerCarId, playerName, laps, opponents, difficulty, mode }
   *   extras: random (rng fn), autopilot (bool: AI drives the player car from the start — attract mode),
   *           playerGridSlot (number, default last occupied slot; 0 in time trial),
   *           items (false: no pickup crates), playerBuild (parts fitted in the garage, src/cars/tuning.js)
   *   split screen (docs/SPLIT-SCREEN.md): seats: [{ name, carId }] — several people on this one machine, seat 0 is
   *           `race.player`; update() then takes one set of controls per seat (an array). A plain race only.
   *   multiplayer (CONTRACT-NET.md): net: { role: 'host', localId, remotes: [{ id, name, carId, build? }] }
   *                                  net: { role: 'client', localId, roster }   (roster = host's getRoster())
   * @param {import('../types/contracts.js').RaceDeps} deps { Car, AIDriver, CARS, resolveCarCollisions }
   */
  constructor(opts, deps) {
    const {
      scene, track, playerCarId, playerName = 'Player', laps = 3, opponents = 0,
      difficulty = 1, mode = 'race',
    } = opts;
    this.deps = deps;
    this.scene = scene;
    this.track = track;
    // multiplayer role (a network race is always a plain 'race': no new modes, original items, no hazards)
    const netCfg = opts.net && (opts.net.role === 'host' || opts.net.role === 'client') && mode !== 'timetrial' ? opts.net : null;
    // (a Battery battle needs an arena; it is the one extra mode that also runs over the network)
    this.mode = mode === 'timetrial' ? 'timetrial' : mode === 'battle' && track.arena ? 'battle'
      : netCfg ? 'race' : mode === 'elimination' ? mode : 'race';
    /** @type {Battle | null} the rules of a Battery battle (null in every other mode) */
    this.battle = null;
    this.stuntTime = Math.max(1, +opts.stuntTime || 120);
    this.laps = Math.max(1, laps | 0);
    this.difficulty = Math.min(MAX_DIFFICULTY, Math.max(0, difficulty | 0));
    this._lvl = DIFFICULTY_LEVELS[this.difficulty];
    this.random = opts.random || Math.random;
    this.state = 'countdown';
    this.time = 0;
    this.cars = [];
    this.states = [];
    this._byCar = new Map();
    this._order = [];
    this._listeners = new Map();
    this._cd = 0;
    this._cdStep = 0;
    this._clock = 0;
    this._overTimer = -1;
    this._raceOverFired = false;
    this._final = null;
    this._finishedCount = 0;
    this._disposed = false;
    this._prevFire = false;
    this._prevSpecial = false;
    this._goClock = -1;       // value of _clock when the race started
    this._nextId = 0;         // ids for projectiles / puddles (stable across the network)
    this._countdownAt = COUNTDOWN_AT;
    this._goAt = GO_AT;
    this._crashThreshold = CRASH_THRESHOLD;
    this._pair = [null, null];

    this.netRole = netCfg ? netCfg.role : null;
    this._replica = this.netRole === 'client';   // world state comes from the host
    /**
     * The sync object of this side: HostNet on the host, ClientNet on a client (race/net.js). Their methods differ;
     * every call below is behind a role check, which JSDoc cannot narrow, hence `any`.
     * @type {any}
     */
    this._net = null;

    const rnd = this.random;
    const { Car, AIDriver, CARS } = deps;
    const grid = track.startGrid || [];
    const remotes = netCfg && netCfg.role === 'host' && Array.isArray(netCfg.remotes)
      ? netCfg.remotes.filter((r) => r && r.id != null && r.id !== netCfg.localId).slice(0, 7) : [];
    const solo = this.mode === 'timetrial' || this.mode === 'stunt';
    // split screen: the other people at this screen (seat 0 is the player); never with a network race
    const couchSeats = !netCfg && Array.isArray(opts.seats) && opts.seats.length > 1 && this.mode === 'race'
      ? opts.seats.slice(1, 6).filter((x) => x && typeof x === 'object') : [];
    /** split screen: the seats' states in seat order (seat 0 = the player); null in every other race */
    this.seats = null;
    const extraHumans = Math.max(remotes.length, couchSeats.length);
    // elimination wants a field: a full grid unless a size is asked for
    const wantOpp = this.mode === 'elimination' || this.mode === 'battle' ? (opts.opponents == null ? 7 : Math.max(1, opponents | 0)) : opponents | 0;
    const nOpp = solo ? 0
      : Math.min(MAX_CARS - 1, Math.max(0, wantOpp, extraHumans), Math.max(0, grid.length - 1, extraHumans));
    const total = nOpp + 1;

    // --- feature switches
    this._lapsEnd = this.mode === 'race' || this.mode === 'timetrial';      // do laps finish the race?
    this.meterOn = this.mode !== 'timetrial';                               // style meter + signature powers (multiplayer too)
    this._levels = !this.netRole;                                            // a second crate upgrades the held item
    this._hazardsOn = !this.netRole && this.mode !== 'timetrial' && this.mode !== 'battle';
    this._pool = null;                                                       // item roulette limits (null = everything; online too)
    // the weekly event's twist (single player only): 'overcharge' fills the meter twice as fast, 'double' hands out
    // level-2 items, 'rockets' rolls only attack items
    this.twist = !this.netRole && TWIST_IDS.includes(opts.twist) ? opts.twist : null;
    this.meterRate = this.twist === 'overcharge' ? 2 : 1;
    if (this.twist === 'rockets') this._pool = ATTACK_ITEMS.filter((id) => ITEM_BY_ID[id]);
    this._poolAir = AIR_ITEMS;
    this._poolOpt = { pool: null, exclude: null };
    this.stunts = new Stunts(this, this.meterOn);
    this._lastUser = new Map();   // item / power id -> { st, at }: who used it last (credit for hits landed)
    this._smp = null;             // scratch for track.sample(t, out)
    this._prj = {};               // scratch for track.project(pos, hint, out)
    this._warm = null;
    if (typeof track.setHazardsEnabled === 'function') track.setHazardsEnabled(this._hazardsOn);
    this._hazards = this._hazardsOn && Array.isArray(track.hazards) && track.hazards.length ? track.hazards : null;
    this._hoops = Array.isArray(track.hoops) && track.hoops.length ? track.hoops : null;

    // --- visuals root + particles
    this.root = new THREE.Group();
    this.root.name = 'race-fx';
    scene.add(this.root);
    this.fx = new Particles(1600, true);
    this.smoke = new Particles(700, false);
    this.root.add(this.smoke.points, this.fx.points);

    // --- cars
    const defs = CARS && CARS.length ? CARS : [{ id: playerCarId, name: String(playerCarId) }];
    this._playerBuild = opts.playerBuild || null;
    if (this._replica) {
      this._net = new ClientNet(this, netCfg);
      this._buildFromRoster(netCfg, defs, grid);
    } else {
    const pid = defs.some((c) => c.id === playerCarId) ? playerCarId : defs[0].id;
    const playerSlot = Math.min(total - 1, Math.max(0, opts.playerGridSlot != null ? opts.playerGridSlot | 0 : total - 1));
    const popt = { name: playerName, isPlayer: true };
    if (opts.playerColor != null) popt.color = opts.playerColor;
    if (opts.playerAccent != null) popt.accent = opts.playerAccent;
    if (opts.playerBuild) popt.build = opts.playerBuild;
    const player = new Car(pid, popt);
    this.player = player;
    this._pst = this._addCar(player, null);
    this._pst.human = !opts.autopilot;

    // remote humans (host): their cars are puppets fed by the owners' state packets
    const taken = new Set([pid]);
    if (this.netRole === 'host') {
      this._net = new HostNet(this, netCfg);
      this._pst.netId = netCfg.localId != null ? netCfg.localId : null;
      const colors = new Set([String(player.color || '').toLowerCase()]);
      for (const r of remotes) {
        const cid = defs.some((c) => c.id === r.carId) ? r.carId : defs[0].id;
        const def = defs.find((c) => c.id === cid);
        // two humans in the same model: give the later one a different paint job
        let color;
        if (colors.has(String(def.color || '').toLowerCase())) color = ALT_COLORS.find((c) => !colors.has(c)) || undefined;
        const car = new Car(cid, { name: String(r.name || 'Player').slice(0, 24), isPlayer: false, color, build: r.build || undefined });
        colors.add(String(car.color || color || def.color || '').toLowerCase());
        taken.add(cid);
        const st = this._addCar(car, null);
        st.human = true;
        st.netId = r.id;
        st.pup = new PuppetTrack();
        car.puppet = true;
        this._net.addRemote(st);
      }
    }
    if (couchSeats.length) {
      this._pst.seat = 0;
      this.seats = [this._pst];
      const colors = new Set([String(player.color || '').toLowerCase()]);
      couchSeats.forEach((x, i) => {
        if (this.states.length > nOpp) return; // (a track with fewer grid slots than people)
        const cid = defs.some((c) => c.id === x.carId) ? x.carId : defs[0].id;
        const def = defs.find((c) => c.id === cid);
        // two people in the same model: the later one gets another colour, so the cars can be told apart
        let color;
        if (colors.has(String(def.color || '').toLowerCase())) color = ALT_COLORS.find((c) => !colors.has(c)) || undefined;
        const car = new Car(cid, { name: String(x.name || `Player ${i + 2}`).slice(0, 24), isPlayer: true, color });
        colors.add(String(car.color || color || def.color || '').toLowerCase());
        taken.add(cid);
        const st = this._addCar(car, null);
        st.human = true;
        st.seat = i + 1;
        this.seats.push(st);
      });
    }
    const nBots = nOpp - (this.states.length - 1);

    let pool = shuffle(defs.filter((c) => !taken.has(c.id)).map((c) => c.id), rnd);
    if (!pool.length) pool = shuffle(defs.filter((c) => c.id !== pid).map((c) => c.id), rnd);
    if (!pool.length) pool = [pid];
    let names = shuffle(DRIVER_NAMES.slice(), rnd);
    // (a cup keeps its bots: the names of the races before come first, in their order)
    if (Array.isArray(opts.botNames) && opts.botNames.length) {
      const keep = opts.botNames.filter((n) => typeof n === 'string' && n).slice(0, 11);
      names = keep.concat(names.filter((n) => !keep.includes(n)));
    }
    const lvl = this._lvl;
    const base = lvl.skill;
    for (let i = 0; i < nBots; i++) {
      const car = new Car(pool[i % pool.length], { name: names[i % names.length], isPlayer: false });
      car.perf = lvl.perf;
      // small spread; cars nearer the front of the grid are a touch better
      const skill = Math.min(1, Math.max(0.05, base + 0.07 - (0.14 * i) / Math.max(1, nBots - 1) + (rnd() - 0.5) * 0.06));
      const ai = this._driver(car, { skill, ease: lvl.ease, push: lvl.push });
      this._addCar(car, ai).skill = skill;
    }
    if (opts.autopilot) this.states[0].ai = this._driver(player, { skill: base });

    // --- grid: opponents fill the slots the player does not use, in order
    //     (multiplayer: bots in front, the humans share the back rows in random order)
    let slot = 0;
    const mixed = this.netRole === 'host' || !!this.seats;
    if (mixed) {
      const order = this.states.filter((st) => !st.human).concat(shuffle(this.states.filter((st) => st.human), rnd));
      order.forEach((st, s) => { st.gridSlot = s; });
    }
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      let s;
      if (mixed) s = st.gridSlot;
      else if (i === 0) s = playerSlot;
      else { if (slot === playerSlot) slot++; s = slot++; }
      st.gridSlot = s;
    }
    }
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      const s = st.gridSlot;
      {
      const g = grid[s] || grid[grid.length - 1];
      const car = st.car;
      if (g) car.placeAt(g.pos, g.heading, track);
      car.frozen = true;
      let t = car.trackT;
      if (!Number.isFinite(t) && g) t = track.project(g.pos).t;
      if (!Number.isFinite(t)) t = 0;
      st.lastT = t;
      st.progress = t > 0.5 ? t - 1 : t; // grid sits just behind the line → slightly negative
      st.maxProgress = st.progress;
      st.px = car.pos.x; st.pz = car.pos.z;
      st.ox = car.pos.x; st.oy = car.pos.y; st.oz = car.pos.z;
      scene.add(car.mesh);
      }
    }
    this._rank();
    this._live = this.cars.slice();   // cars still on the road (elimination removes the knocked-out ones)

    // --- elimination schedule: knock-out k happens at grace + k * every (session ≈ cars x 20 s)
    const nCars = this.states.length;
    this.elimGrace = this.mode === 'elimination' ? Math.max(0, opts.elimGrace != null ? +opts.elimGrace || 0 : ELIM_GRACE) : 0;
    this.elimEvery = this.mode === 'elimination'
      ? Math.max(1, +opts.elimEvery || (nCars * ELIM_PER_CAR - this.elimGrace) / Math.max(1, nCars - 1)) : 0;
    this._elimAt = this.elimGrace + this.elimEvery;   // race time of the next knock-out
    this._elimWarn = 0;                               // index into ELIM_WARN
    this._alive = nCars;
    if (this.mode === 'battle') this.battle = new Battle(this);

    // --- pickups + weapons + powers + the light props on the road
    this.weapons = new Weapons(this);
    this.sky = new SkyRamp(this); // the Sky Ramp near the end of a race (local races)
    this.powers = new Powers(this);
    this.itemFx = new ItemFx(this);
    this.kickables = new Kickables(this);
    this.pickups =
      !solo && opts.items !== false && track.pickupSpots && track.pickupSpots.length
        ? new PickupField(this, track.pickupSpots)
        : null;
    // style points for knocking props about (the event comes from the kickables)
    this.on('kick', (car) => { const st = this._byCar.get(car); if (st && !st.pup) this.stunts.kick(st); });
  }

  /** seconds since the race object was created, countdown included (the hazard clock; on a client: the host's clock) */
  get clock() { return this._clock; }

  /** a bot driver for this race: the arena one in a Battery battle, the road one everywhere else */
  _driver(car, o) {
    return this.mode === 'battle' ? new BattleDriver(car, { skill: o.skill, race: this }) : new this.deps.AIDriver(car, o);
  }

  // ------------------------------------------------------------- who is ahead of whom
  // Items and bots ask "who is ahead of me / behind me, and how far". In a race that is a matter of laps. A Battery
  // battle has no laps: there, ahead is in front of the car's nose and behind is at its back.
  /** how far `o` is ahead of `st`, as a part of a lap (0..1) */
  gapAhead(st, o) {
    if (this.battle) return this._gapGeo(st, o, 1);
    const d = (o.progress - st.progress) % 1;
    return d < 0 ? d + 1 : d;
  }

  /** how far `o` is behind `st`, as a part of a lap (0..1) */
  gapBehind(st, o) {
    if (this.battle) return this._gapGeo(st, o, -1);
    const d = (st.progress - o.progress) % 1;
    return d < 0 ? d + 1 : d;
  }

  _gapGeo(st, o, dir) {
    const p = st.car.pos, q = o.car.pos, h = st.car.heading;
    const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz);
    const d = dist / (this.track.length || 500);
    const front = (dx * Math.sin(h) + dz * Math.cos(h)) * dir;
    return front >= dist * 0.2 ? Math.min(0.49, d) : Math.min(0.99, 0.5 + d); // (inside a cone of about 80° each side)
  }

  _addCar(car, ai) {
    const st = {
      car, ai, index: this.states.length, skill: 0, gridSlot: 0,
      progress: 0, maxProgress: 0, lastT: 0, jumpTime: 0,
      lapsDone: 0, lapStart: 0, bestLap: null, lastLap: null,
      finished: false, finishTime: null, estimated: false, position: this.states.length + 1,
      item: null, itemHeld: 0, aiFireAt: 0,
      wrongWay: false, wrongTimer: 0,
      shieldTime: 0, shieldMesh: null, hitImmune: 0,
      wasBoosting: false, crashCd: 0, flameAcc: 0, smokeAcc: 0,
      // status effects (see Weapons._updateStatus / _statusPhysics)
      slowTime: 0, slowFactor: 1, slowImmune: 0,           // top speed capped at slowFactor x def.topSpeed
      shrinkTime: 0, scaleVis: 1, cloudMesh: null, cloudAcc: 0, // storm visual: small car + cloud
      towTarget: null, towTime: 0, towMesh: null,          // tow beam: this car is being reeled toward towTarget
      pogo: 0, pogoT: 0,                                   // 1 = hop requested, 2 = airborne (landing makes a ring)
      // item level, status of the newer items (written by the items module), earned boosts, hazards, elimination
      itemLevel: 1, pickCd: 0, jamTime: 0, squashTime: 0, jumboTime: 0, glideWings: false,
      driftTier: 0, sparkAcc: 0, dustAcc: 0,
      draft: 0, draftLead: null, draftOn: false, draftFull: false, draftAcc: 0, slingCd: 0,
      thrDown: -1, startLevel: -1, burnout: 0, burnAcc: 0, creditAt: -9,
      ox: 0, oy: 0, oz: 0, hoopCd: 0, hazCd: 0, nearIdx: -1, offTime: 0, jumpOk: false,
      eliminated: false, elimPos: 0, elimTime: null,
      // multiplayer
      seat: null, prevFire: false, prevSpecial: false, // split screen: whose car (seat index) and its tap edges
      human: false, netId: null, pup: null, pupN: 0, tp: 0, wh: 0, px: 0, pz: 0, teleported: false, fireReq: 0, fireSeen: 0,
      specialReq: 0, specialSeen: 0, pwNetUntil: -1, blinkOk: -1,
    };
    this.stunts.init(st);
    this.states.push(st);
    this._order.push(st);
    this.cars.push(car);
    this._byCar.set(car, st);
    return st;
  }

  /** client: build the same cars (same indices) as the host from its roster */
  _buildFromRoster(cfg, defs, grid) {
    const { Car } = this.deps;
    const roster = (Array.isArray(cfg.roster) ? cfg.roster : []).filter((e) => e && typeof e === 'object')
      .slice().sort((a, b) => (a.index | 0) - (b.index | 0)).slice(0, MAX_CARS);
    let local = null;
    roster.forEach((e, i) => {
      const cid = defs.some((c) => c.id === e.carId) ? e.carId : defs[0].id;
      const mine = !local && cfg.localId != null && e.netId === cfg.localId;
      // the client's own car runs on its own build; the others wear theirs (paint, parts, power visuals)
      const build = mine ? this._playerBuild || e.build : e.build;
      const car = new Car(cid, { name: String(e.name || 'Racer').slice(0, 24), isPlayer: mine, color: typeof e.color === 'string' ? e.color : undefined, build: build && typeof build === 'object' ? build : undefined });
      const st = this._addCar(car, null);
      st.human = e.kind === 'human';
      st.netId = e.netId != null ? e.netId : null;
      st.gridSlot = Number.isFinite(e.slot) ? Math.max(0, Math.min(grid.length - 1, e.slot | 0)) : i;
      if (mine) local = st;
      else { st.pup = new PuppetTrack(); car.puppet = true; }
    });
    if (!this.states.length) { // empty / broken roster: a lone car so nothing downstream breaks
      const car = new Car(defs[0].id, { name: 'Player', isPlayer: true });
      local = this._addCar(car, null);
      local.human = true;
    }
    if (!local) { this._net.localSim = false; local = this.states[0]; } // not in the roster: spectate car 0
    this._pst = local;
    this.player = local.car;
  }

  // ------------------------------------------------------------- multiplayer API
  /** JSON roster in grid order: [{ index, name, carId, kind: 'human'|'bot', netId|null, color, slot, build|null }] */
  getRoster() {
    return this.states.slice().sort((a, b) => a.gridSlot - b.gridSlot).map((st) => ({
      index: st.index,
      name: st.car.name,
      carId: st.car.def && st.car.def.id,
      kind: st.human ? 'human' : 'bot',
      netId: st.netId != null ? st.netId : null,
      color: st.car.color || (st.car.def && st.car.def.color) || null,
      slot: st.gridSlot,
      build: st.car.build || null,
    }));
  }

  /** client that joined mid-race (not in the roster): watching another car, no car of its own */
  get spectating() {
    return !!(this._net && this._net.role === 'client' && !this._net.localSim);
  }

  /**
   * Spectators only: watch the next (+1) or previous (-1) car in grid order. `race.player` follows, so the camera,
   * HUD and sounds of the integrator move with it. Returns the watched car, or null when not spectating.
   */
  spectate(dir = 1) {
    if (!this.spectating) return null;
    const order = this.states.slice().sort((a, b) => a.gridSlot - b.gridSlot);
    if (order.length < 2) return this.player;
    const at = Math.max(0, order.indexOf(this._pst));
    const st = order[(at + (dir < 0 ? -1 : 1) + order.length) % order.length];
    this._pst = st;
    this.player = st.car;
    return st.car;
  }

  /** feed a message received from the network (never throws on malformed input) */
  netReceive(msg, fromId) {
    if (this._disposed || !this._net) return;
    try { this._net.receive(msg, fromId); } catch (e) { /* malformed message: ignore */ }
  }

  /** host: that human left — the car carries on as a bot */
  dropRemote(netId) {
    const net = this._net;
    if (this._disposed || !net || net.role !== 'host') return false;
    const st = net.byId.get(netId);
    if (!st) return false;
    net.byId.delete(netId);
    net.waiting.delete(netId);
    st.pup = null;
    st.human = false;
    st.netId = null;
    st.fireReq = 0;
    st.car.puppet = false;
    st.px = st.car.pos.x; st.pz = st.car.pos.z;
    st.ai = this._driver(st.car, { skill: st.finished ? 0.55 : this._lvl.skill });
    st.skill = st.ai.skill || 0;
    this._mpCheckOver();
    return true;
  }

  // ------------------------------------------------------------- events
  on(event, cb) {
    let l = this._listeners.get(event);
    if (!l) this._listeners.set(event, (l = []));
    l.push(cb);
    return () => this.off(event, cb);
  }

  off(event, cb) {
    const l = this._listeners.get(event);
    if (!l) return;
    const i = l.indexOf(cb);
    if (i >= 0) l.splice(i, 1);
  }

  _emit(event, a, b, c, d) {
    if (this.netRole === 'host' && event !== 'net') this._net.forward(event, a, b, c, d);
    const l = this._listeners.get(event);
    if (!l) return;
    for (let i = 0; i < l.length; i++) l[i](a, b, c, d);
  }

  // ------------------------------------------------------------- queries
  info(car) {
    const st = this._byCar.get(car);
    if (!st) return null;
    const racing = this.state !== 'countdown';
    return {
      lap: this._lapsEnd ? Math.min(st.lapsDone + 1, this.laps) : st.lapsDone + 1,
      laps: this.laps,
      position: st.position,
      total: this.states.length,
      lapTime: st.finished ? st.lastLap || 0 : racing ? Math.max(0, this.time - st.lapStart) : 0,
      bestLap: st.bestLap,
      lastLap: st.lastLap,
      item: st.item,
      wrongWay: st.wrongWay,
      finished: st.finished,
      finishTime: st.finishTime,
      progress: st.maxProgress,
      // extras
      shield: st.shieldTime > 0,
      boosting: (car.boostTime || 0) > 0,
      slowed: st.slowTime > 0,
      shrunk: st.shrinkTime > 0,
      towing: !!st.towTarget,
      // game-feel extras (CONTRACT-FEEL 3.1)
      itemLevel: st.item && st.itemLevel > 1 ? 2 : 1,
      meter: st.meter,
      meterReady: st.meterReady,
      special: this.meterOn ? powerFor(car.def && (car.def.powerCar || car.def.id)) : null,   // null: no meter in this race (time trial)
      draft: st.draft,
      score: st.score,
      combo: st.combo,
      comboTime: st.comboTime > 0 ? Math.min(1, st.comboTime / COMBO_WINDOW) : 0,
      timeLeft: this.mode === 'stunt' ? Math.max(0, this.stuntTime - this.time) : null,
      elimIn: this.mode === 'elimination' && this._overTimer < 0 && !this._raceOverFired && this._alive > 1
        ? Math.max(0, this._elimAt - this.time) : null,
      alive: this._alive,
      eliminated: st.eliminated,
      // Battery battle: this car's batteries and the time left on the clock (null in every other mode)
      batteries: this.battle ? st.batteries : null,
      battleLeft: this.battle ? this.battle.timeLeft : null,
      jammed: st.jamTime > 0,
      squashed: st.squashTime > 0,
      giant: st.jumboTime > 0,
      gliding: !!st.glideWings || car.glideTime > 0,
      startLevel: st.startLevel,   // -1 none yet / normal, 0 burnout, 1 good, 2 perfect
    };
  }

  /** the car state in first place that is still racing (null when nobody is) */
  leader() {
    const o = this._order;
    for (let i = 0; i < o.length; i++) if (!o[i].finished && !o[i].eliminated) return o[i];
    return null;
  }

  /**
   * One small instance of every material / texture the race may show later, in a group that is NOT attached to the
   * scene: compile it up front (renderer.compile) so nothing builds a shader mid-race. Owned by the race.
   */
  prewarm() {
    if (this._warm) return this._warm;
    const g = new THREE.Group();
    g.name = 'race-prewarm';
    const add = (make) => { try { const o = make(); if (o && o.isObject3D) g.add(o); } catch (e) { /* a module without warm-up */ } };
    add(() => (typeof this.weapons.warmGroup === 'function' ? this.weapons.warmGroup() : null));
    add(() => (typeof this.powers.warmGroup === 'function' ? this.powers.warmGroup() : null));
    add(() => { const w = new THREE.Group(); this.itemFx.warm(w); w.scale.setScalar(0.01); return w; });
    add(() => (this.pickups && typeof this.pickups.warmGroup === 'function' ? this.pickups.warmGroup() : null));
    // the two particle materials (boost flames, sparks, wind streaks / smoke, dust, puffs): one instanced sprite each,
    // the same object type the particle systems draw with, so the warmed pipeline is the one used in the race
    for (const ps of [this.fx, this.smoke]) {
      const spr = new THREE.Sprite(ps.material);
      spr.count = 1;
      spr.frustumCulled = false;
      g.add(spr);
    }
    return (this._warm = g);
  }

  /** @returns {import('../types/contracts.js').StandingsEntry[]} */
  standings() {
    if (this._final) return this._final.map((e) => ({ ...e }));
    return this._buildStandings(false);
  }

  _buildStandings(estimate) {
    const out = [];
    if (estimate && (this.mode === 'elimination' || this.battle)) {
      // final table: survivors by their place on the road, then the knocked-out cars in the order they went
      for (let i = 0; i < this._order.length; i++) {
        const st = this._order[i];
        out.push(this._standingEntry(st, i + 1, true, st.finishTime != null ? st.finishTime : this.time, false, st.bestLap, st.lapsDone));
      }
      return out;
    }
    let prev = 0;
    for (let i = 0; i < this._order.length; i++) {
      const st = this._order[i];
      let finished = st.finished, finishTime = st.finishTime, estimated = false;
      if (!finished && estimate) {
        // extrapolate from average pace so far; keep the order monotonic
        const pace = this.time / Math.max(0.05, st.progress + 0.02);
        let est = Math.min(this.time * 3 + 30, pace * this.laps);
        est = Math.max(est, this.time + 0.4, prev + 0.15);
        finished = true;
        estimated = true;
        finishTime = est;
      }
      if (finishTime != null) prev = finishTime;
      out.push(this._standingEntry(st, i + 1, finished, finishTime, estimated, st.bestLap, st.lapsDone));
    }
    return out;
  }

  /** @returns {import('../types/contracts.js').StandingsEntry} */
  _standingEntry(st, position, finished, finishTime, estimated, bestLap, lapsDone) {
    return {
      car: st.car,
      name: st.car.name,
      carName: st.car.def && st.car.def.name ? st.car.def.name : '',
      position,
      finished,
      finishTime,
      bestLap,
      isPlayer: !!st.car.isPlayer,
      estimated,
      lapsDone,
      isHuman: !!st.human, // (multiplayer) any human driver, local or remote
      index: st.index,
      eliminated: !!st.eliminated,                       // elimination mode: knocked out
      score: this.mode === 'stunt' ? st.score : null,    // stunt mode: the style total
      batteries: this.battle ? st.batteries | 0 : null,  // Battery battle: what the car had left, and the hits it landed
      zaps: this.battle ? st.zaps | 0 : null,
    };
  }

  /**
   * Seconds a car still needs to cross the finish line at its current speed (0 once it has finished,
   * Infinity when it is stopped). Visual only: the photo-finish check.
   */
  secondsToLine(car) {
    const st = this._byCar.get(car);
    if (!st) return Infinity;
    if (st.finished) return 0;
    const left = Math.max(0, this.laps - st.progress) * (this.track.length || 500);
    const v = Math.hypot(car.vel.x, car.vel.z);
    return v > 1 ? left / v : Infinity;
  }

  /** Extra: give a car an item directly (tests / cheats). */
  giveItem(car, itemId, level = 1) {
    const st = this._byCar.get(car);
    const it = ITEM_BY_ID[itemId];
    if (!st || !it) return false;
    st.item = it;
    st.itemLevel = level >= 2 && this._levels ? 2 : 1;
    st.itemHeld = 0;
    st.aiFireAt = 1 + this.random() * 3;
    return true;
  }

  /** Extra: use the held item of a car right now. Returns the item used or null. */
  useItem(car) {
    const st = this._byCar.get(car);
    return st ? this._fire(st) : null;
  }

  /** Extra: fill (part of) a car's style meter (tests / cheats). */
  fillMeter(car, amount = 1) {
    const st = this._byCar.get(car);
    if (!st || !this.meterOn || st.meterReady) return false;
    st.meter = Math.min(1, st.meter + amount);
    if (st.meter >= 1) { st.meterReady = true; st.meterHeld = 0; this._emit('meterFull', car); }
    return true;
  }

  /** Extra: spend a car's full meter on its signature power right now. Returns the power or null. */
  useSpecial(car) {
    const st = this._byCar.get(car);
    return st ? this._special(st) : null;
  }

  // ------------------------------------------------------------- update
  /**
   * @param {number} dt simulation step in s
   * @param {import('../types/contracts.js').CarControls | import('../types/contracts.js').CarControls[]} pc the local
   *   player's controls; in split screen one set per seat (index = seat)
   */
  update(dt, pc) {
    if (this._disposed) return;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05;
    const net = this._net;
    if (net && net.role === 'client') { net.update(dt, pc); return; }
    const S = this.states, cars = this.cars, track = this.track;
    if (net && net.begin(dt) && this.state === 'countdown') {
      // host: hold the countdown until every remote player has checked in (or a few seconds passed)
      for (let i = 0; i < cars.length; i++) { cars[i].frozen = true; cars[i].update(dt, track); }
      this._updateFx(dt);
      net.end(dt);
      return;
    }
    this._clock += dt;
    if (this._hazards && track.setHazardTime) track.setHazardTime(this._clock);

    if (this.state === 'countdown') {
      this._cd += dt;
      while (this._cdStep < 3 && this._cd >= COUNTDOWN_AT[this._cdStep]) {
        this._emit('countdown', 3 - this._cdStep);
        this._cdStep++;
      }
      this._startWatch(pc);
      if (this._cd < GO_AT) {
        for (let i = 0; i < cars.length; i++) {
          cars[i].frozen = true;
          if (S[i].pup) S[i].pup.advance(cars[i], net.wall, dt);
          cars[i].update(dt, track);
        }
        this._updateFx(dt);
        if (net) net.end(dt);
        return;
      }
      this.state = 'racing';
      this._goClock = this._clock - dt;
      for (let i = 0; i < cars.length; i++) cars[i].frozen = false;
      this._emit('go');
      this._startGo(GO_AT);
    }

    this.time += dt;
    const pst = this._pst, live = this._live;
    if (this.mode === 'stunt' && !pst.finished && this.time >= this.stuntTime) { // time is up: the score stands
      pst.finished = true;
      pst.finishTime = this.stuntTime;
      this._finishedCount = 1;
      this._onFinish(pst);
    }

    // --- drivers
    this._slipstream(dt);
    const ref = net ? this._humanProgress() : pst.progress;
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (st.eliminated) continue;
      if (st.pup) {
        // remote human: dead-reckon from the owner's last state packet
        st.pup.advance(st.car, net.wall, dt);
        if (st.pup.snapped) {
          st.tp = (st.tp + 1) & 15;
          st.teleported = true;
          if (st.blinkOk > this.time) st.jumpOk = true; // its owner blinked up the road: real progress
        } else st.teleported = false;
      } else if (st.ai) {
        if ('playerProgressDelta' in st.ai) st.ai.playerProgressDelta = st.progress - ref; // laps, + = AI ahead of the player
        st.ai.update(dt, track, live);
        if (st.blindTime > 0) { // Blackout: driving half blind, off the throttle and wobbly
          const c = st.car.controls;
          c.throttle *= powerTuning.blackout.aiSlow;
          c.steer = Math.max(-1, Math.min(1, (c.steer || 0) + Math.sin(this.time * 5.3 + i) * 0.18));
        }
      } else if (pc && (st === pst || st.seat != null)) {
        const own = seatControls(pc, st, pst);
        if (own) {
          const c = st.car.controls;
          c.throttle = +own.throttle || 0;
          c.steer = +own.steer || 0;
          c.handbrake = !!own.handbrake;
        }
      }
      if (st.burnout > 0 && !st.pup) this._burnout(st, dt);
    }
    for (let i = 0; i < cars.length; i++) if (!S[i].eliminated) cars[i].update(dt, track);
    for (let i = 0; i < S.length; i++) if (!S[i].pup && (S[i].towTarget || S[i].slowTime > 0)) this._statusPhysics(S[i], dt);
    if (this._hazards) this._hazardStep(dt);
    this.sky.step(dt);
    const impact = live.length > 1 ? (net ? this._collideNet() : this.deps.resolveCarCollisions(live) || 0) : 0;
    if (net) for (let i = 0; i < S.length; i++) if (!S[i].pup) this._teleportCheck(S[i], dt);

    // --- car-local mechanics (hoops, shortcut landing / rescue, style) + progress / laps / wrong way
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (st.eliminated) continue;
      if (!st.pup) this._local(st, dt);
      if (this.battle) { if (Number.isFinite(st.car.trackT)) st.lastT = st.car.trackT; } // (no laps, no wrong way)
      else this._updateProgress(st, dt);
    }
    this._rank();
    if (this.mode === 'elimination') this._elimStep();

    // --- car feedback (boost, smoke, sparks, crashes)
    for (let i = 0; i < S.length; i++) if (!S[i].eliminated) this._carFx(S[i], dt);
    if (impact > CRASH_THRESHOLD) this._carImpact(impact);

    // --- items + signature powers
    if (this.seats) {
      for (let i = 0; i < this.seats.length; i++) {
        const st = this.seats[i], own = seatControls(pc, st, pst);
        const f = !!(own && own.fire), sp = !!(own && own.special);
        if (f && !st.prevFire && !st.ai && !st.finished) this._fire(st);
        if (sp && !st.prevSpecial && !st.ai) this._special(st);
        st.prevFire = f;
        st.prevSpecial = sp;
      }
    } else {
    const p0 = seatControls(pc, pst, pst);
    const fire = !!(p0 && p0.fire);
    if (fire && !this._prevFire && !pst.ai && !pst.finished) this._fire(pst);
    this._prevFire = fire;
    const special = !!(p0 && p0.special);
    if (special && !this._prevSpecial && !pst.ai) this._special(pst);
    this._prevSpecial = special;
    }
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (st.eliminated) continue;
      if (st.hitImmune > 0) st.hitImmune -= dt;
      if (st.pickCd > 0) st.pickCd -= dt;
      if (st.ai) {
        this._aiItems(st, dt);
        if (this.meterOn) this._aiSpecial(st, dt);
      } else if (st.fireReq) { // remote human asked to use the item: valid only if it holds one
        st.fireReq = 0;
        if (st.pup && !st.finished) this._fire(st);
      }
      if (st.specialReq) { // remote human started its signature power on its own machine
        st.specialReq = 0;
        if (st.pup) this._remoteSpecial(st);
      }
    }

    this._updateFx(dt);

    // --- race over
    if (this._overTimer >= 0 && !this._raceOverFired) {
      this._overTimer -= dt;
      if (this._overTimer <= 0) {
        this._raceOverFired = true;
        this._final = this._buildStandings(true);
        if (this.seats) for (const st of this.seats) if (!st.ai && !st.eliminated) st.ai = this._driver(st.car, { skill: 0.55 });
        if (net) {
          this._goAutopilot();       // the host may not have finished when the time ran out
          net.sendFinal(this._final);
        }
        this._emit('raceOver', this.standings());
      }
    }
    if (net) net.end(dt);
  }

  // ------------------------------------------------------------- multiplayer helpers
  /** rubber-band reference in multiplayer: mean progress of the humans still racing */
  _humanProgress() {
    let sum = 0, n = 0;
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      if (st.human && !st.finished) { sum += st.progress; n++; }
    }
    return n ? sum / n : this._pst.progress;
  }

  /**
   * Car-vs-car with network puppets: locally simulated cars collide normally; against a puppet only the
   * local car takes its share (the puppet belongs to its owner, who resolves the same contact on their side).
   */
  _collideNet() {
    const S = this.states, resolve = this.deps.resolveCarCollisions, pair = this._pair;
    let impact = 0, nSim = 0;
    const sims = this._sims || (this._sims = []);
    sims.length = 0;
    for (let i = 0; i < S.length; i++) if (!S[i].pup) sims.push(S[i].car);
    nSim = sims.length;
    if (nSim > 1) impact = resolve(sims) || 0;
    if (nSim === S.length) return impact;
    for (let i = 0; i < S.length; i++) {
      if (!S[i].pup) continue;
      const p = S[i].car;
      const x = p.pos.x, y = p.pos.y, z = p.pos.z, vx = p.vel.x, vy = p.vel.y, vz = p.vel.z;
      for (let j = 0; j < nSim; j++) {
        const c = sims[j];
        const dx = c.pos.x - x, dz = c.pos.z - z, rr = (c.radius || 1) + (p.radius || 1);
        if (dx * dx + dz * dz > rr * rr) continue;
        pair[0] = c; pair[1] = p;
        const im = resolve(pair) || 0;
        if (im > impact) impact = im;
        p.pos.x = x; p.pos.y = y; p.pos.z = z;
        p.vel.x = vx; p.vel.y = vy; p.vel.z = vz;
      }
    }
    pair[0] = pair[1] = null;
    return impact;
  }

  /** a locally simulated car that jumped (reset to track, respawn) tells the others to snap instead of slide */
  _teleportCheck(st, dt) {
    const car = st.car;
    const dx = car.pos.x - st.px, dz = car.pos.z - st.pz;
    const lim = 4 + 1.5 * Math.hypot(car.vel.x, car.vel.z) * dt;
    st.teleported = dx * dx + dz * dz > lim * lim;
    if (st.teleported) st.tp = (st.tp + 1) & 15;
    st.px = car.pos.x; st.pz = car.pos.z;
  }

  /**
   * split screen: a person crossed the line. Their car drives itself on; the race is over shortly after the last one
   * is home, or MP_OVER_TIMEOUT after the first (as in a network race), so nobody waits for ever.
   */
  _seatFinish(st) {
    if (!st.ai && !st.pup && !st.eliminated) st.ai = this._driver(st.car, { skill: 0.55 });
    const p = st.car.pos;
    this.fx.burst(p.x, p.y + 1, p.z, 60, 14, 1.1, 0.6, 0.1, 1.0, 0.85, 0.3, 1, 9, 0.8, 0.9, this.random);
    const S = this.seats;
    let done = 0;
    for (let i = 0; i < S.length; i++) if (S[i].finished) done++;
    if (done >= S.length) {
      this.state = 'finished';
      this._overTimer = this._overTimer < 0 ? RACE_OVER_DELAY : Math.min(this._overTimer, RACE_OVER_DELAY);
    } else if (this._overTimer < 0) this._overTimer = MP_OVER_TIMEOUT;
  }

  /** split screen: the seat (0…5) whose car this is, or -1 (always -1 outside split screen) */
  seatOf(car) {
    const st = this._byCar.get(car);
    return st && st.seat != null ? st.seat : -1;
  }

  /** the local player's car drives itself from now on (finished / race over) */
  _goAutopilot() {
    const st = this._pst;
    this.state = 'finished';
    if (!st.ai && !st.pup && !st.eliminated) st.ai = this._driver(st.car, { skill: 0.55 });
  }

  /** host: all humans home → results after a short beat; first human home → everybody else gets 20 s */
  _mpCheckOver() {
    if (this._raceOverFired || this.netRole !== 'host') return;
    if (this.battle) { // a battle is not a race to the line: it ends when no human is left running
      if (this.state === 'countdown' || this.battle.over) return;
      for (let i = 0; i < this.states.length; i++) if (this.states[i].human && !this.states[i].eliminated) return;
      this._battleEnd('humans');
      return;
    }
    let humans = 0, done = 0;
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      if (st.human) { humans++; if (st.finished) done++; }
    }
    if (!done && humans) return;
    if (done >= humans) {
      if (this.state === 'countdown') return;
      this._overTimer = this._overTimer < 0 ? RACE_OVER_DELAY : Math.min(this._overTimer, RACE_OVER_DELAY);
    } else if (this._overTimer < 0) this._overTimer = MP_OVER_TIMEOUT;
  }

  /** client: the host says this car finished */
  _clientFinish(st, position, finishTime) {
    if (st.finished) return;
    st.finished = true;
    st.finishTime = finishTime;
    st.item = null;
    st.wrongWay = false;
    this._finishedCount = Math.max(this._finishedCount + 1, position | 0);
    this._emit('finish', st.car, position > 0 ? position : this._finishedCount);
    if (st === this._pst && !this.spectating) this._finishFx(st); // a spectator's watched car finishing ends nothing
  }

  _finishFx(st) {
    this.state = 'finished';
    if (!st.ai && !st.pup && !st.eliminated) st.ai = this._driver(st.car, { skill: 0.55 }); // autopilot cool-down lap
    const p = st.car.pos;
    this.fx.burst(p.x, p.y + 1, p.z, 60, 14, 1.1, 0.6, 0.1, 1.0, 0.85, 0.3, 1, 9, 0.8, 0.9, this.random);
  }

  _updateFx(dt) {
    this.kickables.update(dt, this._live);
    if (this.pickups) this.pickups.update(dt, this._clock);
    this.weapons.update(dt, this._clock);
    this.powers.update(dt, this._clock);
    this.itemFx.update(dt, this._clock);
    if (this.battle) this.battle.update(dt);
    this.fx.update(dt);
    this.smoke.update(dt);
  }

  _updateProgress(st, dt) {
    const car = st.car, track = this.track;
    let t = car.trackT;
    if (!Number.isFinite(t)) {
      const pr = track.project(car.pos, st.lastT);
      t = pr ? pr.t : NaN;
      if (!Number.isFinite(t)) return;
    }
    let d = t - st.lastT;
    if (d > 0.5) d -= 1;
    else if (d < -0.5) d += 1;

    // anti-teleport: a car can not physically cover this much track in one frame
    const maxStep = Math.max(0.01, (160 * dt) / (track.length || 500));
    let accept = true;
    if (Math.abs(d) > maxStep && !st.jumpOk) { // (jumpOk: a landed shortcut / a rescue — accepted at once)
      // wait for the projection to come back; re-sync only if the jump persists
      // (quickly for a loss, slowly for a gain; never while the car is flying free over the infield)
      if (car.freeFlight) accept = false;
      else {
        st.jumpTime += dt;
        if (st.jumpTime < (d < 0 ? 0.4 : 1.5)) accept = false;
      }
    }
    if (accept) {
      st.jumpOk = false;
      st.jumpTime = 0;
      st.lastT = t;
      st.progress += d;
      if (st.progress > st.maxProgress) st.maxProgress = st.progress;

      // lap crossing: unwrapped progress passes the next integer (never fires going backwards,
      // and re-crossing the line after reversing over it does not count twice)
      while (!st.finished && st.progress >= st.lapsDone + 1) {
        const target = st.lapsDone + 1;
        const frac = d > 1e-9 ? Math.min(1, Math.max(0, (st.progress - target) / d)) : 0;
        const cross = this.time - dt * frac;
        const lapTime = cross - st.lapStart;
        st.lapStart = cross;
        st.lapsDone = target;
        st.lastLap = lapTime;
        const isBest = st.bestLap == null || lapTime < st.bestLap;
        if (isBest) st.bestLap = lapTime;
        this._emit('lap', car, target, lapTime, isBest);
        if (!this._lapsEnd) continue; // elimination / stunt: laps are counted but do not end the race
        if (target >= this.laps) {
          st.finished = true;
          st.finishTime = cross;
          this._finishedCount++;
          this._onFinish(st);
        } else if (target === this.laps - 1) {
          this._emit('finalLap', car);
        }
      }
    }

    this._wrongWay(st, dt);
  }

  _wrongWay(st, dt) {
    const car = st.car, track = this.track;
    // wrong way: heading against the track direction while driving forward for > 1 s
    let wrong = false;
    if (!st.finished && car.speed > 2.5 && !(car.spinTime > 0)) {
      const sp = this._sample(st.lastT, car.branch);
      const tg = sp && sp.tangent;
      if (tg) wrong = Math.sin(car.heading) * tg.x + Math.cos(car.heading) * tg.z < -0.25;
    }
    if (wrong) {
      st.wrongTimer += dt;
      if (st.wrongTimer > WRONG_WAY_TIME) st.wrongWay = true;
    } else {
      st.wrongTimer = 0;
      st.wrongWay = false;
    }
  }

  _onFinish(st) {
    const car = st.car;
    st.item = null;
    st.wrongWay = false;
    this._emit('finish', car, this._finishedCount);
    if (this.seats && st.seat != null) this._seatFinish(st);
    else if (st === this._pst) {
      this._finishFx(st);
      if (!this._net) this._overTimer = RACE_OVER_DELAY;
    }
    if (this._net) this._mpCheckOver();
  }

  /** track.sample into a scratch object (valid until the next call) */
  _sample(t, branch) {
    return (this._smp = this.track.sample(t, this._smp || undefined, branch));
  }

  _rank() {
    const o = this._order;
    o.sort(this.battle ? byBattle : byRank);
    for (let i = 0; i < o.length; i++) o[i].position = i + 1;
  }

  // ------------------------------------------------------------- car fx
  _boostBurst(st) {
    const p = st.car.pos, h = st.car.heading;
    this.fx.burst(p.x - Math.sin(h), p.y + 0.4, p.z - Math.cos(h), 18, 8, 0.4, 0.8, 0.1, 0.4, 0.8, 1.0, 1, 0, 2, 0.4, this.random);
  }

  _carFx(st, dt) {
    const car = st.car, rnd = this.random, fx = this.fx;
    const h = car.heading, fx_ = Math.sin(h), fz = Math.cos(h); // forward
    const px = fz, pz = -fx_; // sideways
    const p = car.pos;

    // boost start (pads handled by Car, turbo by us) + flames
    const boosting = car.boostTime > 0;
    if (boosting && !st.wasBoosting) {
      this._boostBurst(st);
      this._emit('boost', car);
    }
    st.wasBoosting = boosting;
    if (boosting) {
      st.flameAcc += dt * 90;
      const vx = car.vel ? car.vel.x : 0, vz = car.vel ? car.vel.z : 0;
      while (st.flameAcc >= 1) {
        st.flameAcc -= 1;
        const side = rnd() < 0.5 ? -0.32 : 0.32;
        const hot = rnd();
        fx.emit(
          p.x - fx_ * 1.05 + px * side, p.y + 0.38, p.z - fz * 1.05 + pz * side,
          vx * 0.35 - fx_ * (5 + rnd() * 5) + (rnd() - 0.5) * 1.5, (rnd() - 0.3) * 1.5, vz * 0.35 - fz * (5 + rnd() * 5) + (rnd() - 0.5) * 1.5,
          0.16 + rnd() * 0.14, 0.75, 0.12,
          hot < 0.3 ? 0.5 : 1.0, hot < 0.3 ? 0.8 : 0.45 + hot * 0.4, hot < 0.3 ? 1.0 : 0.12, 1, 0, 0
        );
      }
    } else st.flameAcc = 0;

    // drift charge: tier events, tier-coloured sparks at the rear wheels, a matching burst on release
    const tier = st.pup ? st.pup.driftTier | 0 : car.driftTier | 0;
    if (tier !== st.driftTier) {
      if (tier > st.driftTier && !st.pup) this._emit('driftTier', car, tier);
      st.driftTier = tier;
    }
    if (tier > 0) {
      const c = TIER_RGB[tier > 3 ? 3 : tier];
      st.sparkAcc += dt * (36 + 22 * tier);
      while (st.sparkAcc >= 1) {
        st.sparkAcc -= 1;
        const side = rnd() < 0.5 ? -0.5 : 0.5;
        fx.emit(
          p.x - fx_ * 0.85 + px * side, p.y + 0.12, p.z - fz * 0.85 + pz * side,
          -fx_ * (2 + rnd() * 4) + px * side * 3 + (rnd() - 0.5) * 2, 1.5 + rnd() * 3, -fz * (2 + rnd() * 4) + pz * side * 3 + (rnd() - 0.5) * 2,
          0.2 + rnd() * 0.18, 0.2 + 0.05 * tier, 0.03, c[0], c[1], c[2], 1, 14, 0.5
        );
      }
    } else st.sparkAcc = 0;
    const released = st.pup ? 0 : car.driftBoost | 0;
    if (released > 0) {
      const c = TIER_RGB[released > 3 ? 3 : released];
      fx.burst(p.x - fx_ * 0.9, p.y + 0.3, p.z - fz * 0.9, 10 + 8 * released, 7 + 2 * released, 0.4, 0.45, 0.05, c[0], c[1], c[2], 1, 6, 1.5, 0.4, rnd);
      this._emit('driftBoost', car, released);
      this.stunts.drift(st, released);
    }

    // ramp launch + hard landings: a puff of dust (and an event for audio / camera)
    if (car.rampJump > 0) {
      fx.burst(p.x - fx_ * 0.9, p.y + 0.2, p.z - fz * 0.9, 14, 5, 0.35, 0.5, 0.08, 1.0, 0.9, 0.6, 1, 4, 1.2, 0.5, rnd);
      this._emit('jump', car, car.rampJump);
    }
    if (car.landed > 8) {
      for (let k = 0; k < 10; k++) {
        const a = rnd() * Math.PI * 2, g = 0.78 + rnd() * 0.12;
        this.smoke.emit(p.x + Math.sin(a) * 0.8, p.y + 0.1, p.z + Math.cos(a) * 0.8,
          Math.sin(a) * (2 + rnd() * 2), 0.6 + rnd() * 0.8, Math.cos(a) * (2 + rnd() * 2), 0.5 + rnd() * 0.3, 0.45, 1.8, g, g, g, 0.3, 0, 1.1);
      }
      this._emit('touchdown', car, car.landed);
    }

    // tyre smoke — dust in the colour of the surface (sand, mud, snow…) while the car is on one
    const sf = car.surface, sc = sf && typeof sf.color === 'number' ? sf.color : -1;
    const sr = sc >= 0 ? ((sc >> 16) & 255) / 255 : 1, sg = sc >= 0 ? ((sc >> 8) & 255) / 255 : 1, sb = sc >= 0 ? (sc & 255) / 255 : 1;
    const grounded = car.onGround !== false, spd = Math.abs(car.speed);
    if (car.drifting && grounded && spd > 6) {
      st.smokeAcc += dt * 34;
      while (st.smokeAcc >= 1) {
        st.smokeAcc -= 1;
        const side = rnd() < 0.5 ? -0.5 : 0.5;
        const g = 0.8 + rnd() * 0.15;
        this.smoke.emit(
          p.x - fx_ * 0.8 + px * side, p.y + 0.15, p.z - fz * 0.8 + pz * side,
          (rnd() - 0.5) * 1.5, 0.8 + rnd() * 0.9, (rnd() - 0.5) * 1.5,
          0.55 + rnd() * 0.35, 0.5, 2.1, g * sr, g * sg, g * sb, sc >= 0 ? 0.45 : 0.32, 0, 1.2
        );
      }
    } else st.smokeAcc = 0;
    if (sc >= 0 && grounded && spd > 8 && !car.drifting) { // just driving over it kicks some up too
      st.dustAcc += dt * (10 + spd * 0.4);
      while (st.dustAcc >= 1) {
        st.dustAcc -= 1;
        const side = rnd() < 0.5 ? -0.5 : 0.5;
        const g = 0.82 + rnd() * 0.18;
        this.smoke.emit(
          p.x - fx_ * 0.9 + px * side, p.y + 0.12, p.z - fz * 0.9 + pz * side,
          -fx_ * (1 + rnd() * 2) + (rnd() - 0.5), 0.7 + rnd() * 0.8, -fz * (1 + rnd() * 2) + (rnd() - 0.5),
          0.4 + rnd() * 0.3, 0.35, 1.5, g * sr, g * sg, g * sb, 0.38, 0, 1.4
        );
      }
    } else st.dustAcc = 0;

    // wall / obstacle hits
    if (st.crashCd > 0) st.crashCd -= dt;
    let wh = car.wallHit;
    if (st.pup) { wh = st.pup.wallHit; st.pup.wallHit = 0; }   // puppet: as reported by its owner
    if (this._net && wh > st.wh) st.wh = wh;                    // latched for the next outgoing packet
    if (wh > 1.5) {
      const n = Math.min(14, 2 + (wh | 0));
      const a = rnd() * Math.PI * 2;
      fx.burst(p.x + Math.sin(a) * 0.6, p.y + 0.35, p.z + Math.cos(a) * 0.6, n, 6 + wh * 0.5, 0.35, 0.28, 0.04, 1.0, 0.8, 0.35, 1, 16, 0.5, 0.6, rnd);
      if (wh > CRASH_THRESHOLD && st.crashCd <= 0 && !st.pup) {
        st.crashCd = 0.3;
        this._emit('crash', car, wh);
      }
    }
  }

  _carImpact(strength) {
    const S = this.states, rnd = this.random;
    for (let i = 0; i < S.length; i++) {
      for (let j = i + 1; j < S.length; j++) {
        const a = S[i], b = S[j];
        const dx = b.car.pos.x - a.car.pos.x, dz = b.car.pos.z - a.car.pos.z;
        const rr = (a.car.radius || 1) + (b.car.radius || 1) + 0.25;
        if (dx * dx + dz * dz > rr * rr) continue;
        if (a.crashCd > 0 && b.crashCd > 0) continue;
        if (a.pup && b.pup) continue; // neither is simulated here
        this.fx.burst(a.car.pos.x + dx * 0.5, a.car.pos.y + 0.45, a.car.pos.z + dz * 0.5,
          Math.min(12, 3 + (strength | 0)), 6 + strength * 0.4, 0.3, 0.28, 0.04, 1.0, 0.85, 0.4, 1, 16, 0.5, 0.6, rnd);
        if (a.crashCd <= 0) { a.crashCd = 0.3; if (!a.pup) this._emit('crash', a.car, strength); }
        if (b.crashCd <= 0) { b.crashCd = 0.3; if (!b.pup) this._emit('crash', b.car, strength); }
      }
    }
  }

  // ------------------------------------------------------------- earned boosts (CONTRACT-FEEL 3.2)
  /** rocket start: remember when the player put the throttle down during the countdown */
  _startWatch(pc) {
    const list = this.seats || [this._pst];
    for (let i = 0; i < list.length; i++) {
      const st = list[i], own = seatControls(pc, st, this._pst);
      if (st.ai || st.pup) continue;
      if (own && +own.throttle > 0.5) { if (st.thrDown < 0) st.thrDown = this._cd; } else st.thrDown = -1;
    }
  }

  /** GO: hand out the start boosts (the player by timing, the AI by a skill roll) */
  _startGo(goAt) {
    const S = this.states, rnd = this.random;
    for (let i = 0; i < S.length; i++) {
      const st = S[i], car = st.car;
      if (st.pup) continue; // a remote human's own machine judges its start
      let level = -1;
      if (st.ai) {
        const k = st.skill || st.ai.skill || 0.5, r = rnd();
        const pP = 0.5 * k * k, pG = 0.45 * k, pB = 0.22 * (1 - k);
        level = r < pP ? 2 : r < pP + pG ? 1 : r < pP + pG + pB ? 0 : -1;
      } else if (st.thrDown >= 0) {
        const held = Math.max(0, goAt - st.thrDown);
        level = held <= START_PERFECT ? 2 : held <= START_GOOD ? 1 : held > START_BURNOUT ? 0 : -1;
      }
      st.thrDown = -1;
      st.startLevel = level;
      if (level < 0) continue;
      if (level === 0) st.burnout = BURNOUT_TIME;
      else car.boostTime = Math.max(car.boostTime || 0, START_BOOST[level]);
      this._emit('startBoost', car, level);
      this.stunts.start(st, level);
    }
  }

  /** burnout: the wheels spin, the car barely pulls (called after the driver wrote the controls) */
  _burnout(st, dt) {
    const car = st.car, c = car.controls, rnd = this.random;
    st.burnout -= dt;
    if (c.throttle > 0) c.throttle *= BURNOUT_ACCEL;
    const h = car.heading, fx = Math.sin(h), fz = Math.cos(h), p = car.pos;
    st.burnAcc += dt * 55;
    while (st.burnAcc >= 1) {
      st.burnAcc -= 1;
      const side = rnd() < 0.5 ? -0.5 : 0.5, g = 0.85 + rnd() * 0.15;
      this.smoke.emit(p.x - fx * 0.85 + fz * side, p.y + 0.15, p.z - fz * 0.85 - fx * side,
        -fx * (1 + rnd() * 2.5) + (rnd() - 0.5), 0.8 + rnd(), -fz * (1 + rnd() * 2.5) + (rnd() - 0.5),
        0.6 + rnd() * 0.4, 0.5, 2.3, g, g, g, 0.4, 0, 1.2);
    }
  }

  /**
   * Slipstream for every locally simulated car: sitting in the wake of a car ahead charges `car.draft`;
   * a full charge that pulls out (or drives past) is a slingshot.
   */
  _slipstream(dt) {
    const S = this.states, rnd = this.random, racing = this.state !== 'countdown';
    for (let i = 0; i < S.length; i++) {
      const st = S[i];
      if (st.pup || st.eliminated) continue;
      const car = st.car, p = car.pos;
      if (st.slingCd > 0) st.slingCd -= dt;
      const top = (car.def && car.def.topSpeed) || 35;
      const fast = racing && car.speed > DRAFT_SPEED * top && !(car.spinTime > 0) && !(st.slowTime > 0); // (a dragged car gets no tow)
      let lead = null;
      if (fast && st.slingCd <= 0 && car.onGround !== false) {
        const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
        let best = DRAFT_MAX;
        for (let j = 0; j < S.length; j++) {
          const o = S[j];
          if (o === st || o.eliminated) continue;
          const oc = o.car, dx = oc.pos.x - p.x, dz = oc.pos.z - p.z;
          const along = dx * fx + dz * fz;
          if (along < DRAFT_MIN || along > best) continue;
          const side = dx * fz - dz * fx;
          if (side > DRAFT_SIDE || side < -DRAFT_SIDE) continue;
          const v = oc.vel;
          if (v.x * fx + v.z * fz < DRAFT_SPEED * ((oc.def && oc.def.topSpeed) || 35)) continue; // going our way, fast
          best = along;
          lead = o;
        }
      }
      if (lead) {
        st.draftLead = lead;
        st.draft += dt / DRAFT_BUILD;
        if (st.draft >= 1) { st.draft = 1; st.draftFull = true; }
        if (!st.draftOn && st.draft >= DRAFT_ON) { st.draftOn = true; this._emit('draft', car, 'on'); }
        // wind streaks from the lead car back to the follower
        st.draftAcc += dt * (12 + 40 * st.draft);
        const q = lead.car.pos, v = car.vel;
        while (st.draftAcc >= 1) {
          st.draftAcc -= 1;
          const u = rnd();
          this.fx.emit(
            p.x + (q.x - p.x) * u + (rnd() - 0.5) * 1.6, p.y + 0.35 + rnd() * 0.7 + (q.y - p.y) * u, p.z + (q.z - p.z) * u + (rnd() - 0.5) * 1.6,
            v.x * 0.45, 0, v.z * 0.45, 0.14 + rnd() * 0.1, 0.16, 0.04, 0.75, 0.9, 1.0, 0.25 + 0.45 * st.draft, 0, 0
          );
        }
      } else {
        if (st.draftFull) {
          st.draftFull = false;
          const L = st.draftLead;
          if (L && fast && st.slingCd <= 0 && !L.eliminated) {
            const dx = L.car.pos.x - p.x, dz = L.car.pos.z - p.z;
            if (dx * dx + dz * dz < SLING_NEAR * SLING_NEAR) this._sling(st);
          }
        }
        if (st.draft > 0) {
          st.draft -= (2 * dt) / DRAFT_BUILD;
          if (st.draft <= 0) { st.draft = 0; st.draftOn = false; st.draftLead = null; st.draftAcc = 0; }
        }
      }
      car.draft = st.draft;
    }
  }

  _sling(st) {
    const car = st.car, p = car.pos;
    car.boostTime = Math.max(car.boostTime || 0, SLING_BOOST);
    st.draft = 0; st.draftOn = false; st.draftLead = null; st.draftAcc = 0;
    st.slingCd = SLING_CD;
    this.fx.burst(p.x, p.y + 0.5, p.z, 16, 9, 0.35, 0.4, 0.06, 0.75, 0.92, 1.0, 1, 0, 2.5, 0.3, this.random);
    this._emit('draft', car, 'sling');
    this.stunts.sling(st);
  }

  // ------------------------------------------------------------- hoops, hazards, rescue (CONTRACT-FEEL 3.4)
  /** car-local mechanics of a locally simulated car, right after its physics step */
  _local(st, dt) {
    const car = st.car;
    if (this._hoops) this._hoopStep(st, dt);
    st.ox = car.pos.x; st.oy = car.pos.y; st.oz = car.pos.z;
    if (car.shortcutLanded) { // a boosted flight over the infield came down on the road: the progress jump is genuine
      st.jumpOk = true;
      this._emit('shortcut', car);
      this.stunts.shortcut(st);
    }
    if (car.offTrack) this._rescue(st);
    else {
      const flying = car.onGround === false;
      const hw = car.halfWidth > 0 ? car.halfWidth : 0;
      if (hw > 0 && Math.abs(car.lateral) > hw + OFF_ROAD_MARGIN && !(flying && car.freeFlight)) {
        st.offTime += dt;
        if (st.offTime > OFF_ROAD_TIME) this._rescue(st);
      } else if (flying && st.airT > 10) this._rescue(st); // never came down
      else st.offTime = 0;
    }
    this.stunts.update(st, dt);
  }

  /** did the car's path of this step cross a hoop's plane inside the ring? */
  _hoopStep(st, dt) {
    if (st.hoopCd > 0) { st.hoopCd -= dt; return; }
    const car = st.car, H = this._hoops, p = car.pos;
    const x0 = st.ox, y0 = st.oy + 0.4, z0 = st.oz;
    const mx = p.x - x0, my = p.y + 0.4 - y0, mz = p.z - z0;
    if (mx * mx + mz * mz > 36) return; // teleported
    for (let i = 0; i < H.length; i++) {
      const h = H[i], R = (h.radius || 2.5) + 0.25;
      const dx = p.x - h.x, dz = p.z - h.z, far = R + 6;
      if (dx * dx + dz * dz > far * far) continue;
      const nx = Math.sin(h.heading || 0), nz = Math.cos(h.heading || 0);
      const d1 = dx * nx + dz * nz, d0 = (x0 - h.x) * nx + (z0 - h.z) * nz;
      if (d0 === d1 || (d0 < 0) === (d1 < 0)) continue;
      const u = d0 / (d0 - d1);
      const cx = x0 + mx * u - h.x, cy = y0 + my * u - (h.y || 0), cz = z0 + mz * u - h.z;
      if (cx * cx + cy * cy + cz * cz > R * R) continue;
      st.hoopCd = HOOP_CD;
      car.boostTime = Math.max(car.boostTime || 0, HOOP_BOOST);
      if (typeof this.track.hoopHit === 'function') this.track.hoopHit(i);
      this.fx.burst(h.x, h.y || 0, h.z, 34, 12, 0.5, 0.5, 0.06, 1.0, 0.9, 0.35, 1, 4, 1.5, 0.5, this.random);
      this._emit('hoop', car, i);
      this.stunts.hoop(st);
      return;
    }
  }

  /** moving track hazards against every locally simulated car: 'bump' shoves, 'spin' is a weapon-style hit */
  _hazardStep(dt) {
    const H = this._hazards, S = this.states;
    for (let j = 0; j < S.length; j++) {
      const st = S[j];
      if (st.pup || st.eliminated) continue;
      if (st.hazCd > 0) st.hazCd -= dt;
      const car = st.car, p = car.pos, cr = (car.radius || 1) * 0.8;
      for (let i = 0; i < H.length; i++) {
        const h = H[i];
        const dx = p.x - h.x, dz = p.z - h.z, rr = (h.radius || 1) + cr;
        const d2 = dx * dx + dz * dz, on = h.active !== false;
        if (st.nearIdx === i) { // it brushed past: style points once it is clear
          const clear = rr + NEAR_MISS + 1.2;
          if (!on || d2 > clear * clear) { st.nearIdx = -1; if (st.hazCd <= 0) this.stunts.nearMiss(st); }
        }
        if (!on || d2 >= (rr + NEAR_MISS) * (rr + NEAR_MISS)) continue;
        if (p.y - (h.y || 0) > (h.height || 1.8)) continue; // flying over it
        if (d2 >= rr * rr) {
          if (st.hazCd <= 0 && Math.abs(car.speed) > 0.4 * ((car.def && car.def.topSpeed) || 35)) st.nearIdx = i;
          continue;
        }
        // --- contact: never inside it
        st.nearIdx = -1;
        let d = Math.sqrt(d2), nx, nz;
        if (d < 1e-4) { nx = -Math.sin(car.heading); nz = -Math.cos(car.heading); d = 0; } else { nx = dx / d; nz = dz / d; }
        p.x += nx * (rr - d); p.z += nz * (rr - d);
        const hvx = h.vx || 0, hvz = h.vz || 0;
        const vn = (car.vel.x - hvx) * nx + (car.vel.z - hvz) * nz; // < 0: closing
        const kind = h.kind || 'hazard';
        let res = -1;
        if (h.mode === 'spin' && st.hazCd <= 0) {
          st.hazCd = HAZARD_CD;
          const k = (vn < 0 ? -vn * 0.6 : 0) + 3;
          res = this._hit(st, kind, HAZARD_SPIN, 3, nx * k + hvx * 0.5, nz * k + hvz * 0.5);
          if (res === 1) this._emit('hazard', car, kind);
          else if (res === 2) st.hazCd = 1.5; // the shield took it: time to get clear before it can hit again
        }
        if (res !== 1 && vn < 0) {
          // a wall-like hit: bounce off it and get carried along by whatever it is
          const jn = -vn * 1.4 + 1;
          car.applyImpulse(_v.set(nx * jn, 0, nz * jn));
          if (-vn > (car.wallHit || 0)) car.wallHit = -vn;
          if (h.mode !== 'spin' && st.hazCd <= 0 && -vn > 1.5) {
            st.hazCd = HAZARD_CD;
            this.stunts.reset(st);
            this._emit('hazard', car, kind);
          }
        }
      }
    }
  }

  /**
   * Put a car back on the centreline, facing forward, standing still. The spot is the nearest point of the road
   * around the car's last accepted progress, so a missed shortcut can not gain ground.
   */
  _rescue(st) {
    const car = st.car, track = this.track, len = track.length || 500;
    if (st.pup || st.eliminated) return false;
    if (st.sky) this.sky.cancel(st);
    let t = st.lastT, br = car.branch ?? -1;  // (put back on the road it was on: a branch, if it took one)
    const pr = track.project(car.pos, st.lastT, this._prj);
    if (pr && Number.isFinite(pr.t)) {
      let d = pr.t - st.lastT;
      if (d > 0.5) d -= 1; else if (d < -0.5) d += 1;
      if (Math.abs(d) * len < 60) { t = pr.t; br = pr.branch ?? -1; }
    }
    if (!Number.isFinite(t)) t = 0;
    const ox = car.pos.x, oy = car.pos.y, oz = car.pos.z;
    let s = this._sample(t, br);
    for (let k = 0; k < 6 && track.rampContact; k++) { // not on top of a ramp
      const rc = track.rampContact(s.pos.x, s.pos.z, 1.5);
      if (!rc || !rc.inside) break;
      t = (t + 8 / len) % 1;
      s = this._sample(t, br);
    }
    car.placeAt(s.pos, Math.atan2(s.tangent.x, s.tangent.z), track);
    car.boostTime = 0; car.spinTime = 0; car.draft = 0;
    st.offTime = 0; st.airT = 0; st.jumpTime = 0; st.jumpOk = true;
    st.draft = 0; st.draftOn = false; st.draftFull = false; st.draftLead = null;
    st.ox = car.pos.x; st.oy = car.pos.y; st.oz = car.pos.z;
    if (st.hitImmune < 1) st.hitImmune = 1;
    this.stunts.reset(st);
    const p = car.pos, rnd = this.random;
    this.smoke.burst(ox, oy + 0.4, oz, 10, 4, 0.6, 0.6, 1.8, 0.9, 0.9, 0.9, 0.4, 0, 1.5, 0.4, rnd);
    this.fx.burst(p.x, p.y + 0.6, p.z, 22, 7, 0.5, 0.45, 0.06, 0.6, 0.95, 1.0, 1, 0, 2, 0.6, rnd);
    this._emit('rescue', car);
    return true;
  }

  // ------------------------------------------------------------- elimination (CONTRACT-FEEL 3.5)
  _elimStep() {
    if (this.state !== 'racing' || this._overTimer >= 0 || this._raceOverFired || this._alive <= 1) return;
    const left = this._elimAt - this.time;
    while (this._elimWarn < ELIM_WARN.length && left <= ELIM_WARN[this._elimWarn]) {
      const next = this._elimWarn + 1 < ELIM_WARN.length ? ELIM_WARN[this._elimWarn + 1] : 0;
      if (left > next) this._emit('elimWarn', ELIM_WARN[this._elimWarn]);
      this._elimWarn++;
    }
    if (left > 0) return;
    this._elimAt += this.elimEvery;
    this._elimWarn = 0;
    this._eliminate(this._order[this._alive - 1]); // last place among the cars still racing
  }

  /** knock a car out: a puff, gone from the road, it keeps the place it held (`forced`: the place the host gave it) */
  _eliminate(st, forced) {
    if (!st || st.eliminated) return;
    const car = st.car, place = forced > 0 ? forced | 0 : this._alive, p = car.pos, rnd = this.random;
    if (this.battle) st.batteries = 0;
    st.eliminated = true;
    st.elimPos = place;
    st.elimTime = this.time;
    st.finished = true;           // (the weapons leave finished cars alone)
    st.finishTime = this.time;
    st.item = null; st.itemLevel = 1; st.wrongWay = false;
    st.shieldTime = 0; st.shrinkTime = 0; st.slowTime = 0;
    st.draft = 0; st.driftTier = 0; st.burnout = 0;
    st.hitImmune = 1e9;
    this._alive--;
    car.noCollide = true;
    car.frozen = true;
    car.boostTime = 0; car.spinTime = 0; car.draft = 0; car.speed = 0; car.drifting = false;
    car.vel.set(0, 0, 0);
    if (car.mesh) car.mesh.visible = false;
    const li = this._live.indexOf(car);
    if (li >= 0) this._live.splice(li, 1);
    this.smoke.burst(p.x, p.y + 0.6, p.z, 26, 6, 0.9, 0.9, 2.8, 0.95, 0.95, 0.95, 0.5, 0, 1.6, 0.5, rnd);
    this.fx.burst(p.x, p.y + 0.6, p.z, 40, 13, 0.6, 0.5, 0.06, 1.0, 0.8, 0.3, 1, 8, 1.2, 0.6, rnd);
    this._rank();
    this._emit('eliminated', car, place);
    if (this.battle) { this._battleAfterOut(st, place); return; }
    if (st === this._pst) { // the player is out: that is the end of the race
      this.state = 'finished';
      this._emit('finish', car, place);
      this._overTimer = RACE_OVER_DELAY;
    } else if (this._alive === 1 && this._order[0] === this._pst) { // last car standing
      const w = this._pst;
      w.finished = true;
      w.finishTime = this.time;
      this._finishedCount = 1;
      this._onFinish(w);
    }
  }

  // ------------------------------------------------------------- Battery battle
  /** a car ran out of batteries (it is already off the floor): does that end the battle? */
  _battleAfterOut(st, place) {
    const mine = st === this._pst && !this.spectating;
    if (this._replica) { // the host decides when the battle is over
      if (mine) { this.state = 'finished'; this._emit('finish', st.car, place); }
      return;
    }
    if (mine) { this.state = 'finished'; this._emit('finish', st.car, place); }
    if (this._alive <= 1) this._battleEnd('last');
    else if (this._net) this._mpCheckOver();             // multiplayer: it goes on while a human is still running
    else if (mine) this._battleEnd('out');               // single player: the cars left are placed as they stand
  }

  /** the battle is decided: the cars still running are placed by their batteries */
  _battleEnd(reason) {
    const B = this.battle;
    if (!B || B.over || this._replica) return;
    B.over = true;
    B.reason = reason;
    this._rank();
    for (let i = 0; i < this._order.length; i++) {
      const st = this._order[i];
      if (st.eliminated || st.finished) continue;
      st.finished = true;
      st.finishTime = this.time;
      st.item = null; st.itemLevel = 1;
      st.hitImmune = 1e9; // nothing lands after the bell
      this._finishedCount++;
      this._emit('finish', st.car, st.position);
      if (st === this._pst) this._finishFx(st);
    }
    this._emit('battleOver', reason, this._order[0] ? this._order[0].car : null);
    this._overTimer = this._overTimer < 0 ? RACE_OVER_DELAY : Math.min(this._overTimer, RACE_OVER_DELAY);
  }

  /** client: the host says this car is out of the battle */
  _clientOut(st, place) {
    if (this.battle && !st.eliminated) this._eliminate(st, place);
  }

  // ------------------------------------------------------------- items
  /** can this car take a crate right now? (nothing held, or a level 1 item that the crate would upgrade) */
  _canPickup(st) {
    if (st.finished || st.eliminated) return false;
    return !st.item || (this._levels && st.itemLevel < 2 && st.pickCd <= 0);
  }

  /** a car reached a crate (`spot.air`: one hanging over a ramp — never a pogo) */
  _givePickup(st, spot) {
    st.pickCd = PICKUP_CD;
    if (st.item) { // a second crate: the held item goes up a level
      st.itemLevel = 2;
      this._emit('pickup', st.car, st.item, 2);
      return;
    }
    const pool = spot && spot.air ? this._poolAir : this._pool;
    const total = Math.max(this._alive, st.position), rnd = this.random;
    this._poolOpt.pool = pool;
    // a network race: nothing that moves a car across the map (each machine simulates its own car)
    this._poolOpt.exclude = this._net ? LOCAL_ONLY_ITEMS : null;
    let item = pickItemFor(st.position, total, rnd, pool || this._net ? this._poolOpt : undefined);
    for (let k = 0; pool && k < 12 && pool.indexOf(item.id) < 0; k++) item = pickItemFor(st.position, total, rnd, this._poolOpt);
    if (pool && pool.indexOf(item.id) < 0) item = ITEM_BY_ID[pool[(rnd() * pool.length) | 0]] || item;
    st.item = item;
    st.itemLevel = this.twist === 'double' && this._levels ? 2 : 1;
    st.itemHeld = 0;
    st.aiFireAt = 1 + rnd() * 3;
    this._emit('pickup', st.car, item, st.itemLevel);
  }

  _fire(st) {
    const item = st.item;
    if (!item || this.state === 'countdown' || st.eliminated) return null;
    const level = st.itemLevel > 1 && this._levels ? 2 : 1;
    st.item = null;
    st.itemLevel = 1;
    st.itemHeld = 0;
    this._used(st, item.id);
    this.weapons.use(st, item.id, level);
    this._emit('fire', st.car, item, level);
    return item;
  }

  /** remember who used an item / power last: the style engine credits them for the hits it lands */
  _used(st, id) {
    let u = this._lastUser.get(id);
    if (!u) this._lastUser.set(id, (u = { st: null, at: 0 }));
    u.st = st;
    u.at = this.time;
  }

  /** who did it: the car passed in, else the last car that used this item / power (rockets, oil and the like do not say) */
  _attacker(itemId, by) {
    if (by) return by;
    const u = this._lastUser.get(itemId);
    return u && this.time - u.at < 25 ? u.st : null;
  }

  _credit(victim, itemId, by) {
    by = this._attacker(itemId, by);
    // for the event ticker and the highlight replay (visual only: nothing here touches the simulation)
    this._emit('hitBy', victim.car, itemId, by && by !== victim ? by.car : null);
    if (!by || by === victim || by.pup || this.time - by.creditAt < 0.4) return;
    by.creditAt = this.time;
    this.stunts.hit(by);
  }

  /** spend the full style meter on the car's signature power */
  _special(st) {
    if (!this.meterOn || !st.meterReady || this.state === 'countdown' || st.finished || st.eliminated) return null;
    const power = powerFor(st.car.def && (st.car.def.powerCar || st.car.def.id));
    if (power && power.id) this._used(st, power.id);
    if (!this.powers.use(st)) return null;
    st.meter = 0;
    st.meterReady = false;
    st.meterHeld = 0;
    this._emit('special', st.car, power);
    return power;
  }

  /**
   * host: a remote human's own machine started its signature power (it spent its own meter). Run the visual copy on
   * the puppet, accept the hits it reports for a while, and tell every client.
   */
  _remoteSpecial(st) {
    if (this.state === 'countdown' || st.finished || st.eliminated) return;
    const power = powerFor(st.car.def && (st.car.def.powerCar || st.car.def.id));
    if (power && power.id) this._used(st, power.id);
    st.pwNetUntil = this.time + 8; // every power lasts at most 5 s, its marks on the road (fire, cracks, neon) up to 3 s more
    this.powers.use(st, null, true);
    this._emit('special', st.car, power);
  }

  /**
   * A signature power `by` is running hits car `o`. Offline / host: applied here (a remote human's car gets it through
   * the network, see _hit). Client: only our own car's power counts, and the host applies it. Visual copies of
   * other machines' powers hit nobody.
   */
  _powerHit(by, o, id, spin, hop, ix, iz) {
    if (!by || !o || o === by || by.pup) return 0;
    if (this._replica) {
      if (by === this._pst && this._net.localSim) this._net.powerHit(o, 0, [spin, hop, ix, iz]);
      return 0;
    }
    return this._hit(o, id, spin, hop, ix, iz, 0, by);
  }

  /** like _powerHit, for a slow-down (mud / smoke); `splat` throws mud on the victim's screen */
  _powerSlow(by, o, id, time, factor, splat) {
    if (!by || !o || o === by || by.pup) return 0;
    if (this._replica) {
      if (by === this._pst && this._net.localSim) this._net.powerHit(o, 1, [time, factor, splat ? 1 : 0]);
      return 0;
    }
    return this._applySlow(by, o, id, time, factor, splat);
  }

  _applySlow(by, o, id, time, factor, splat) {
    const r = this._slowHit(o, id, time, factor, false, by);
    if (r === 1 && splat) {
      if (o.pup && this._net) this._net.mud(o);
      else this._emit('mud', o.car);
    }
    return r;
  }

  /** host: a hit reported by the machine that runs `by`'s power (race/net.js 'H'); numbers come from the network */
  _netPowerHit(by, o, kind, a) {
    if (!by || !o || o === by || !(this.time < by.pwNetUntil) || o.eliminated) return;
    const id = powerFor(by.car.def && (by.car.def.powerCar || by.car.def.id)).id;
    const n = (i, lo, hi) => { const v = +a[i]; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0; };
    if (kind === 1) {
      const time = n(0, 0, MAX_SLOW_TIME), factor = n(1, 0.4, 1);
      if (time > 0 && factor < 1) this._applySlow(by, o, id, time, factor, !!a[2]);
    } else {
      this._hit(o, id, n(0, 0, 1.2), n(1, 0, 8), n(2, -15, 15), n(3, -15, 15), 0, by);
    }
  }

  _aiSpecial(st, dt) {
    const ai = st.ai;
    const wants = !!ai.wantsSpecial;
    if (wants) ai.wantsSpecial = false;
    if (!st.meterReady || st.finished || st.car.spinTime > 0) return;
    st.meterHeld += dt;
    if (st.meterHeld < 0.8) return;
    const P = this.powers;
    let go = typeof P.aiWants === 'function' && !!P.aiWants(st);
    // the power sees no use for itself: after a while any straight bit of racing will do
    if (!go && st.meterHeld > 5) go = wants || (st.meterHeld > 10 && this._straightAhead(st));
    if (go && !this._special(st)) st.meterHeld = 0.3; // refused: ask again in a moment
  }

  /**
   * Apply a weapon hit. Returns 0 = ignored (recently hit), 1 = hit, 2 = blocked by a shield.
   * Loss of control is capped at 1.2 s.
   */
  _hit(st, itemId, spin, launchVy, ix, iz, slow, by) {
    if (st.hitImmune > 0 || st.eliminated) return 0;
    const car = st.car;
    if (st.shieldTime > 0) {
      st.shieldTime = 0;
      st.hitImmune = 0.6;
      this._blockFx(st);
      this._emit('block', car, itemId);
      return 2;
    }
    st.hitImmune = 1.8;
    car.spinTime = Math.max(car.spinTime || 0, Math.min(1.2, spin));
    if (st.pup && this._net) {
      // remote human's car: its owner simulates it — send the effect instead of touching the physics here
      // (the spin above is only our visual copy until the owner's state shows it)
      this._net.effect(st, itemId, Math.min(1.2, spin), launchVy, slow ? 0 : ix, slow ? 0 : iz, slow || 0, 0);
    } else {
      if (ix || iz) car.applyImpulse(_v.set(ix || 0, 0, iz || 0));
      if (launchVy > 0) car.launch(launchVy);
    }
    this._hitFx(st, itemId);
    by = this._attacker(itemId, by);
    this._emit('hit', car, itemId, by && by !== st ? by.car : null);
    this._credit(st, itemId, by);
    if (this.battle) this.battle.onHit(st, by);
    return 1;
  }

  /**
   * Hostile slow-down that leaves the driver in control (tow drag, shrink storm): top speed is capped at
   * `factor` x the car's own for `time` s (≤ 2.5 s), optionally with the shrink visual.
   * Returns 0 = ignored (recently hit / slowed), 1 = applied, 2 = blocked by a shield.
   */
  _slowHit(st, itemId, time, factor, shrink, by) {
    if (st.hitImmune > 0 || st.slowImmune > 0 || st.eliminated) return 0;
    const car = st.car;
    if (st.shieldTime > 0) {
      st.shieldTime = 0;
      st.hitImmune = 0.6;
      this._blockFx(st);
      this._emit('block', car, itemId);
      return 2;
    }
    time = Math.min(MAX_SLOW_TIME, time);
    st.hitImmune = 0.5;
    st.slowImmune = time + SLOW_GRACE;
    st.slowTime = time;
    st.slowFactor = Math.min(1, Math.max(0.4, factor));
    if (shrink) this.weapons._shrink(st, time);
    // remote human's car: the owner applies the cap to the real thing
    if (st.pup && this._net) this._net.effect(st, itemId, 0, 0, 0, 0, 0, 0, time, st.slowFactor, 0);
    this._hitFx(st, itemId);
    by = this._attacker(itemId, by);
    this._emit('hit', car, itemId, by && by !== st ? by.car : null);
    this._credit(st, itemId, by);
    if (this.battle) this.battle.onHit(st, by);
    return 1;
  }

  /**
   * Status effects on a locally simulated car, right after its physics step: tow-beam pull toward the target
   * and the slow-down speed cap. (Puppets get theirs from their owners.)
   */
  _statusPhysics(st, dt) {
    const car = st.car, v = car.vel;
    const top = (car.def && car.def.topSpeed) || 35;
    const tg = st.towTarget;
    if (tg && !(car.spinTime > 0)) {
      const Z = ITEM_TUNING.zaptow;
      const dx = tg.car.pos.x - car.pos.x, dz = tg.car.pos.z - car.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 3.5) {
        const nx = dx / d, nz = dz / d;
        const along = v.x * nx + v.z * nz;
        const cap = top * Z.top;
        if (along < cap) {
          const add = Math.min(Z.pull * dt, cap - along);
          v.x += nx * add; v.z += nz * add;
          car.speed += add * (nx * Math.sin(car.heading) + nz * Math.cos(car.heading));
        }
      }
    }
    if (st.slowTime > 0) {
      const cap = top * st.slowFactor;
      const sp = Math.hypot(v.x, v.z);
      if (sp > cap) {
        // ease down, never a dead stop (harder while a boost — drift, slingshot, pad — pushes against the cap)
        const k = Math.max(cap, sp - (car.boostTime > 0 ? 160 : 70) * dt) / sp;
        v.x *= k; v.z *= k;
        car.speed *= k;
      }
    }
  }

  _blockFx(st) {
    const p = st.car.pos;
    this.fx.burst(p.x, p.y + 0.6, p.z, 30, 11, 0.5, 0.5, 0.08, 0.5, 0.92, 1.0, 1, 5, 1.5, 0.5, this.random);
  }

  _hitFx(st, itemId) {
    const p = st.car.pos;
    const c = itemId === 'glue' ? 0 : 1;
    if (itemId === 'zaptow') { // a tug, not a bang
      this.fx.burst(p.x, p.y + 0.6, p.z, 10, 5, 0.35, 0.4, 0.08, 0.5, 0.75, 1.0, 1, 0, 2, 0.5, this.random);
      return;
    }
    if (itemId === 'balloon' || itemId === 'snowglobe') { // soaked / frosted: no fire
      this.fx.burst(p.x, p.y + 0.6, p.z, 20, 8, 0.5, 0.45, 0.08, 0.7, 0.92, 1.0, 1, 8, 1, 0.7, this.random);
      return;
    }
    this.fx.burst(p.x, p.y + 0.6, p.z, 20, 9, 0.5, 0.5, 0.08, c ? 1.0 : 0.05, c ? 0.9 : 0.05, c ? 0.4 : 0.07, 1, 10, 1, 0.7, this.random); // oil: black
  }

  /** Nearest car ahead on the road within `maxFrac` of a lap (lapped cars count), or null. */
  _targetAhead(st, maxFrac) {
    let best = null, bd = maxFrac;
    for (let i = 0; i < this.states.length; i++) {
      const o = this.states[i];
      if (o === st || o.eliminated || o.mirageTime > 0) continue;
      const d = this.gapAhead(st, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  _nearestOther(st) {
    let bd = Infinity;
    const p = st.car.pos;
    for (let i = 0; i < this.states.length; i++) {
      const o = this.states[i];
      if (o === st || o.eliminated) continue;
      const dx = o.car.pos.x - p.x, dz = o.car.pos.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) bd = d;
    }
    return Math.sqrt(bd);
  }

  _aiItems(st, dt) {
    const ai = st.ai;
    const wants = !!ai.wantsToFire;
    if (wants) ai.wantsToFire = false;
    if (!st.item || st.finished || st.car.spinTime > 0) return;
    st.itemHeld += dt;
    if (st.itemHeld < 0.6) return;
    const id = st.item.id;
    const len = this.track.length || 500;
    const due = st.itemHeld >= st.aiFireAt;
    let go = false;
    if (id === 'rocket' || id === 'marble') {
      const ahead = this._targetAhead(st, 70 / len);
      go = (ahead && (wants || due)) || st.itemHeld > 9;
    } else if (id === 'glue') {
      // someone close behind?
      let behind = false;
      for (let i = 0; i < this.states.length && !behind; i++) {
        const o = this.states[i];
        if (o === st || o.eliminated) continue;
        behind = this.gapBehind(st, o) < 30 / len;
      }
      go = (behind && (wants || due)) || st.itemHeld > 7;
    } else if (id === 'pulse') {
      go = this._nearestOther(st) < 8.5 || st.itemHeld > 12;
    } else if (id === 'shield') {
      go = due || wants;
    } else if (id === 'turbo') {
      go = (wants || due) && Math.abs(st.car.controls.steer || 0) < 0.35 && !(st.car.boostTime > 0);
      if (st.itemHeld > 8) go = true;
    } else if (id === 'zaptow') {
      // somebody in reach but not already on our bumper
      const tg = this.weapons._towTarget(st);
      if (tg) {
        const dx = tg.car.pos.x - st.car.pos.x, dz = tg.car.pos.z - st.car.pos.z;
        go = dx * dx + dz * dz > 64 && !(tg.shieldTime > 0 && st.itemHeld < 4);
      }
      if (st.itemHeld > 12) go = true;
    } else if (id === 'shockcloud') {
      // worth it only with cars in front; the further back, the sooner
      go = st.position > 1 && (due || wants || st.position > 3);
      if (st.itemHeld > 15) go = true;
    } else if (id === 'pogo') {
      go = this._aiPogo(st, due && wants) || st.itemHeld > 10;
      if (go && !this._straightAhead(st)) go = st.itemHeld > 14; // never hop into a bend
    } else {
      // an item of the items module: it knows best when it is worth using
      const W = this.weapons;
      if (typeof W.aiWants === 'function') {
        _aiOpts.due = due; _aiOpts.wants = wants;
        go = !!W.aiWants(st, id, _aiOpts);
      } else go = due || wants;
      if (st.itemHeld > 14) go = true;
    }
    if (go) this._fire(st);
  }

  /** is the road ahead straight enough to fly over it for a second? */
  _straightAhead(st) {
    const car = st.car, track = this.track, len = track.length || 500;
    if (car.onGround === false || Math.abs(car.controls.steer || 0) > 0.3) return false;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const sp = this._sample((st.lastT + Math.max(26, Math.abs(car.speed || 0) * 1.1) / len) % 1, car.branch);
    const tg = sp && sp.tangent;
    return !tg || fx * tg.x + fz * tg.z > 0.9;
  }

  /** pogo heuristic: something worth hopping over right in front (car, goo, marble), or a free straight */
  _aiPogo(st, idle) {
    const car = st.car, top = (car.def && car.def.topSpeed) || 35;
    if (!(car.speed > top * 0.45)) return false;
    const p = car.pos, fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const reach = 4 + car.speed * 0.3;
    const S = this.states, W = this.weapons;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o !== st && !o.eliminated && inPath(p, fx, fz, reach, o.car.pos.x, o.car.pos.z, 2.5) && (o.car.speed || 0) < car.speed - 1) return true;
    }
    for (let i = 0; i < W.puddles.length; i++) if (!W.puddles[i].dying && inPath(p, fx, fz, reach, W.puddles[i].x, W.puddles[i].z, 2.5)) return true;
    for (let i = 0; i < W.marbles.length; i++) if (inPath(p, fx, fz, reach, W.marbles[i].pos.x, W.marbles[i].pos.z, 1.5)) return true;
    return idle;
  }

  // ------------------------------------------------------------- dispose
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.pickups) this.pickups.dispose();
    if (this.battle) this.battle.dispose();
    this.weapons.dispose();
    this.sky.dispose();
    this.powers.dispose();
    this.itemFx.dispose();
    if (this._warm) {
      if (this._warm.parent) this._warm.parent.remove(this._warm);
      this._warm.clear(); // the warm-up sprites share the particle materials and the global sprite quad: nothing to free
      this._warm = null;
    }
    this._lastUser.clear();
    this.kickables.reset(); // the track (and its props) may outlive the race
    this.fx.dispose();
    this.smoke.dispose();
    // anything left under the fx root
    this.root.traverse((/** @type {any} */ o) => {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose && x.dispose());
      else if (m && m.dispose) m.dispose();
    });
    this.root.clear();
    this.scene.remove(this.root);
    for (const car of this.cars) {
      if (car.mesh) {
        car.mesh.visible = true;
        if (car.mesh.parent) car.mesh.parent.remove(car.mesh);
        else this.scene.remove(car.mesh);
        // free its own geometry and materials (cars/mesh.js; the shared ones stay): every race builds new cars,
        // and without this each race left about 60 geometries on the GPU
        const free = car.mesh.userData && car.mesh.userData.dispose;
        if (typeof free === 'function') { car.mesh.userData.dispose = null; try { free(); } catch (e) { /* freed as far as it goes */ } }
        // and tell the renderer each part is gone: it keeps a listener on the shared materials and wheel geometry for
        // every part it has drawn, which would hold on to the whole car (three.js RenderObject, 'dispose' event)
        car.mesh.traverse((/** @type {any} */ o) => { if (o.isMesh || o.isSprite || o.isLine || o.isPoints) o.dispatchEvent({ type: 'dispose' }); });
      }
      if (typeof car.dispose === 'function') car.dispose();
    }
    this._listeners.clear();
  }
}

export { ITEMS };
