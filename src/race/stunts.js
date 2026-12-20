// Toyz Race — style engine (docs/CONTRACT-FEEL.md section 3.3).
// Awards points to every locally simulated car for tricks, air time, drift boosts, slingshots, prop kicks, hoops,
// near misses and item hits; chained awards raise a combo multiplier; the points fill the style meter that pays
// for the car's signature power. All per-car data lives flat on the car state (`st`), nothing is allocated per step.

export const COMBO_WINDOW = 3;     // s an award keeps the combo alive
export const COMBO_MAX = 5;
export const METER_POINTS = 3000;  // awarded points (combo included) for a full meter
const METER_MAX_GAIN = 0.34;       // one award never fills more than this much of the meter
export const METER_CATCH_UP = 1.6; // last place fills the meter this much faster than the leader (straight line between)

/** how much faster this car's meter fills for its place: 1 for the leader, up to METER_CATCH_UP for the last car */
export function catchUp(st, race) {
  const n = race._alive > 1 ? race._alive : race.states ? race.states.length : 0; // (elimination: the cars still in)
  const pos = st.position | 0;
  if (!(n > 1) || !(pos > 1)) return 1;
  return 1 + (METER_CATCH_UP - 1) * Math.min(1, (pos - 1) / (n - 1));
}
const CRASH_WALL = 6;              // a wall / obstacle hit this hard breaks the combo
const CRASH_CAR = 9;               // … or a car hit this hard
const KICK_CD = 0.6;               // s between two prop-kick awards

// base points (before the combo multiplier)
export const STUNT_POINTS = {
  spin: 150, roll: 200, flip: 250,
  landed: 100,          // per trick landed
  clean: 50,            // clean landing without tricks
  airPerSecond: 100, airMin: 0.55, airBig: 1.1, airMax: 400,
  drift: [60, 140, 260],
  sling: 150,
  kick: 40,
  hoop: 200,
  nearMiss: 120,
  hit: 150,
  shortcut: 400,
  start: [0, 80, 200],  // burnout, good, perfect
};

const TRICK_NAMES = { backflip: 'BACKFLIP', frontflip: 'FRONTFLIP', 'roll-left': 'BARREL ROLL', 'roll-right': 'BARREL ROLL', spin: '360 SPIN' };
const TRICK_POINTS = { backflip: STUNT_POINTS.flip, frontflip: STUNT_POINTS.flip, 'roll-left': STUNT_POINTS.roll, 'roll-right': STUNT_POINTS.roll, spin: STUNT_POINTS.spin };
const CHAIN = ['', '', 'DOUBLE ', 'TRIPLE ', 'MEGA '];
const DRIFT_NAMES = ['DRIFT BOOST', 'SUPER DRIFT', 'ULTRA DRIFT'];

export class Stunts {
  /** @param race RaceCore  @param meter bool: do the points fill the style meter? */
  constructor(race, meter) {
    this.race = race;
    this.meter = !!meter;
    this.enabled = true;
  }

  /** the per-car fields (called by the race for every car state it creates) */
  init(st) {
    st.score = 0;
    st.combo = 1;
    st.comboTime = 0;
    st.meter = 0;
    st.meterReady = false;
    st.meterHeld = 0;
    st.airT = 0;          // air time of the running flight
    st.flightTricks = 0;  // rotations completed in the running flight
    st.lastTrick = '';
    st.sameTricks = 0;
    st.kickCd = 0;
  }

  /** break the combo (crash, failed trick, spin-out, rescue) */
  reset(st) {
    st.combo = 1;
    st.comboTime = 0;
  }

  /**
   * Award `base` points (x combo) to a car. `kind` is a machine-readable family
   * ('trick' | 'land' | 'air' | 'drift' | 'sling' | 'kick' | 'hoop' | 'near' | 'hit' | 'shortcut' | 'start').
   * Returns the points awarded (0 when the car can not score right now).
   */
  award(st, name, base, kind) {
    const race = this.race;
    if (!this.enabled || !(base > 0) || st.pup || st.finished || st.eliminated || race.state === 'countdown') return 0;
    if (st.comboTime > 0) { if (st.combo < COMBO_MAX) st.combo++; } else st.combo = 1;
    st.comboTime = COMBO_WINDOW;
    const points = Math.round(base * st.combo);
    st.score += points;
    if (this.meter && !st.meterReady) {
      const g = (points / METER_POINTS) * catchUp(st, race) * (race.meterRate || 1);
      st.meter += g > METER_MAX_GAIN ? METER_MAX_GAIN : g;
      if (st.meter >= 1) {
        st.meter = 1;
        st.meterReady = true;
        st.meterHeld = 0;
        race._emit('meterFull', st.car);
      }
    }
    race._emit('stunt', st.car, { name, points, combo: st.combo, total: st.score, kind: kind || 'style' });
    return points;
  }

  /** every step, for a locally simulated car, right after its physics (reads the car's per-step flags) */
  update(st, dt) {
    const car = st.car;
    if (st.kickCd > 0) st.kickCd -= dt;
    if (st.comboTime > 0) {
      st.comboTime -= dt;
      if (st.comboTime <= 0) { st.comboTime = 0; st.combo = 1; }
    }
    if (st.finished || st.eliminated) return;

    // --- combo breakers
    const spinning = car.spinTime > 0;
    if (spinning || car.trickFailed || car.wallHit > CRASH_WALL || car.carHit > CRASH_CAR) this.reset(st);

    // --- tricks completed in the air
    const done = car.trickDone;
    if (done && typeof done === 'string') {
      st.flightTricks++;
      if (done === st.lastTrick) st.sameTricks++; else { st.lastTrick = done; st.sameTricks = 1; }
      const n = st.flightTricks;
      const base = (TRICK_POINTS[done] || STUNT_POINTS.spin) * (1 + 0.5 * Math.min(4, n - 1));
      const label = TRICK_NAMES[done] || String(done).toUpperCase();
      this.award(st, st.sameTricks > 1 ? CHAIN[Math.min(4, st.sameTricks)] + label : label, base, 'trick');
    }

    // --- flight / landing
    if (car.onGround === false) st.airT += dt;
    else if (st.airT > 0) {
      const air = car.lastAir > 0 ? car.lastAir : st.airT;
      const landed = car.trickLanded | 0;
      st.airT = 0; st.flightTricks = 0; st.lastTrick = ''; st.sameTricks = 0;
      if (!spinning && !car.trickFailed) {
        const P = STUNT_POINTS;
        let base = 0, name = '';
        if (air >= P.airMin) {
          base = Math.min(P.airMax, Math.round((air * P.airPerSecond) / 10) * 10);
          name = air >= P.airBig ? 'BIG AIR' : 'AIR TIME';
        }
        if (landed > 0) { base += P.landed * landed; name = landed > 1 ? landed + ' TRICKS LANDED' : 'TRICK LANDED'; }
        else if (car.cleanLanding) { base += P.clean; name = air >= P.airBig ? 'BIG AIR' : 'CLEAN LANDING'; }
        if (base > 0) this.award(st, name, base, landed > 0 ? 'land' : 'air');
      }
    }
  }

  // ---- hooks called by the race
  drift(st, tier) {
    const i = Math.max(1, Math.min(3, tier | 0)) - 1;
    this.award(st, DRIFT_NAMES[i], STUNT_POINTS.drift[i], 'drift');
  }

  sling(st) { this.award(st, 'SLINGSHOT', STUNT_POINTS.sling, 'sling'); }

  hoop(st) { this.award(st, 'HOOP', STUNT_POINTS.hoop, 'hoop'); }

  nearMiss(st) { this.award(st, 'NEAR MISS', STUNT_POINTS.nearMiss, 'near'); }

  hit(st) { this.award(st, 'DIRECT HIT', STUNT_POINTS.hit, 'hit'); }

  shortcut(st) { this.award(st, 'SHORTCUT', STUNT_POINTS.shortcut, 'shortcut'); }

  start(st, level) {
    if (level >= 1) this.award(st, level >= 2 ? 'ROCKET START' : 'GOOD START', STUNT_POINTS.start[level >= 2 ? 2 : 1], 'start');
  }

  kick(st) {
    if (st.kickCd > 0) return;
    st.kickCd = KICK_CD;
    this.award(st, 'PUNT', STUNT_POINTS.kick, 'kick');
  }
}
