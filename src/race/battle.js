// Battery battle (race mode 'battle'): no laps. Every car carries three batteries. A hit from any item or power
// knocks one loose; it lies on the floor for a while and anyone can drive over it to take it. A car with none left
// is out, and the last car running wins. In the last minute ("sudden death") a battery that is knocked off is gone
// for good, so the field thins out fast. When the clock runs out, the car with the most batteries wins.
//
// The rules run where the race is decided: here in a single-player race, on the host in a multiplayer one. A
// multiplayer client only shows what the host reports (netSet / netDrop / netGrab).
import * as THREE from 'three';

export const BATTLE = {
  start: 3,        // batteries on every car at the start
  max: 5,          // most a car can carry
  time: 180,       // seconds; then the most batteries win
  sudden: 60,      // the last seconds: a battery knocked off is gone for good
  immune: 3,       // seconds nothing can hit a car after it lost a battery
  grabDelay: 0.7,  // a loose battery can not be taken at once …
  ownDelay: 3,     // … and for this long not by the car that lost it
  life: 12,        // seconds a loose battery stays on the floor
  grabR: 2.3,      // how close a car has to pass (plus its own radius)
  warn: [60, 30, 10, 5, 4, 3, 2, 1],
};

const MAX_LOOSE = 24;
const CHARGE = [0xff4a3d, 0xff4a3d, 0xffc928, 0x55e07a, 0x55e07a, 0x4fd8ff]; // colour of a car's cells by how many it has
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler(), _c = new THREE.Color(), _v = new THREE.Vector3();

export class Battle {
  constructor(race) {
    this.race = race;
    this.replica = !!race._replica;
    this.loose = [];          // { id, x, y, z, vx, vz, age, from, spin }
    this.over = false;
    this.reason = null;       // 'last' | 'time' | 'humans'
    this._warn = 0;
    for (const st of race.states) { st.batteries = BATTLE.start; st.zaps = 0; st.grabs = 0; }

    // every battery in the arena is one instance of two meshes (the cell and its cap): the ones floating over the
    // cars, and the loose ones on the floor
    const n = race.states.length * BATTLE.max + MAX_LOOSE;
    const body = new THREE.CylinderGeometry(0.17, 0.17, 0.5, 10);
    const cap = new THREE.CylinderGeometry(0.08, 0.08, 0.12, 8);
    cap.translate(0, 0.31, 0);
    this.body = new THREE.InstancedMesh(body, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.cap = new THREE.InstancedMesh(cap, new THREE.MeshBasicMaterial({ color: 0xf4f6ff }), n);
    for (const mesh of [this.body, this.cap]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.name = 'batteries';
      race.root.add(mesh);
    }
    this.body.setColorAt(0, _c.set(0xffffff)); // (allocates the per-instance colours)
  }

  /** seconds left on the clock (the whole time during the countdown) */
  get timeLeft() {
    return Math.max(0, BATTLE.time - this.race.time);
  }

  /** the last minute: batteries no longer come loose, they are gone */
  get sudden() {
    return this.race.state !== 'countdown' && this.timeLeft <= BATTLE.sudden;
  }

  // ------------------------------------------------------------------------------------------------ rules
  /** a hit landed on `st` (by `by`, when known): one battery comes loose */
  onHit(st, by) {
    const race = this.race;
    if (this.replica || this.over || st.eliminated || race.state !== 'racing' || !(st.batteries > 0)) return;
    st.batteries--;
    if (st.hitImmune < BATTLE.immune) st.hitImmune = BATTLE.immune;
    if (by && by !== st) by.zaps++;
    const p = st.car.pos, a = race.random() * Math.PI * 2, v = 7 + race.random() * 4;
    if (this.sudden) race.fx.burst(p.x, p.y + 1.2, p.z, 22, 8, 0.5, 0.5, 0.08, 1.0, 0.3, 0.2, 1, 6, 1, 0.5, Math.random); // burnt out
    else this._drop(++race._nextId, p.x, p.y, p.z, Math.sin(a) * v, Math.cos(a) * v, st);
    race._emit('battery', st.car, st.batteries, -1, by && by !== st ? by.car : null);
    if (st.batteries <= 0) race._eliminate(st);
  }

  _drop(id, x, y, z, vx, vz, from) {
    if (this.loose.length >= MAX_LOOSE) this.loose.shift();
    const b = { id, x, y, z, vx, vz, age: 0, from: from || null, spin: this.race.random() * 6 };
    this.loose.push(b);
    this.race.fx.burst(x, y + 0.9, z, 14, 6, 0.4, 0.5, 0.08, 1.0, 0.9, 0.3, 1, 5, 1, 0.5, Math.random);
    this.race._emit('batteryDrop', b);
    return b;
  }

  _take(b, st) {
    const i = this.loose.indexOf(b);
    if (i >= 0) this.loose.splice(i, 1);
    if (st) this.race.fx.burst(b.x, b.y + 0.8, b.z, 12, 5, 0.35, 0.4, 0.06, 0.4, 1.0, 0.6, 1, -2, 1, 0.4, Math.random);
  }

  update(dt) {
    const race = this.race, track = race.track, S = race.states;
    const racing = race.state !== 'countdown';
    // loose batteries: they slide to a stop, turn back from the walls, and wait
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const b = this.loose[i];
      b.age += dt;
      b.spin += dt * 3;
      if (b.vx || b.vz) {
        b.x += b.vx * dt; b.z += b.vz * dt;
        const k = Math.max(0, 1 - dt * 2.6);
        b.vx *= k; b.vz *= k;
        if (b.vx * b.vx + b.vz * b.vz < 0.05) b.vx = b.vz = 0;
        const pr = track.project(_v.set(b.x, 0, b.z), undefined, race._prj);
        if (pr && Number.isFinite(pr.lateral)) {
          const lim = pr.halfWidth - 1.2, over = Math.abs(pr.lateral) - lim;
          if (over > 0) { // back onto the floor, and bouncing off the wall
            const sg = pr.lateral > 0 ? 1 : -1, ox = pr.rx * sg, oz = pr.rz * sg;
            b.x -= ox * over; b.z -= oz * over;
            const out = b.vx * ox + b.vz * oz;
            if (out > 0) { b.vx -= ox * out * 1.6; b.vz -= oz * out * 1.6; }
          }
          if (Number.isFinite(pr.y)) b.y = pr.y;
        }
      }
      if (this.replica) continue; // the host says when one is taken or gone
      if (b.age > BATTLE.life) {
        this._take(b, null);
        race._emit('batteryGrab', b.id, null);
        continue;
      }
      if (b.age < BATTLE.grabDelay || !racing) continue;
      for (let k = 0; k < S.length; k++) {
        const st = S[k];
        if (st.eliminated || st.batteries >= BATTLE.max || (st === b.from && b.age < BATTLE.ownDelay)) continue;
        const p = st.car.pos, dx = p.x - b.x, dz = p.z - b.z, r = BATTLE.grabR + (st.car.radius || 1) * 0.5;
        if (dx * dx + dz * dz > r * r || Math.abs(p.y - b.y) > 3) continue;
        st.batteries++;
        st.grabs++;
        this._take(b, st);
        race._emit('batteryGrab', b.id, st.car);
        race._emit('battery', st.car, st.batteries, 1, null);
        break;
      }
    }

    // the clock (a client counts along for its own warnings; the host rings the bell)
    if (!this.over && racing && !race._raceOverFired) {
      const left = this.timeLeft;
      while (this._warn < BATTLE.warn.length && left <= BATTLE.warn[this._warn]) {
        const next = this._warn + 1 < BATTLE.warn.length ? BATTLE.warn[this._warn + 1] : 0;
        if (left > next) race._emit('battleWarn', BATTLE.warn[this._warn]);
        this._warn++;
      }
      if (left <= 0 && !this.replica) race._battleEnd('time');
    }
    this._draw();
  }

  // ------------------------------------------------------------------------------------------------ multiplayer client
  netSet(st, n) {
    n = Math.max(0, Math.min(BATTLE.max, n | 0));
    if (st.batteries === n) return;
    const d = n - st.batteries;
    st.batteries = n;
    this.race._emit('battery', st.car, n, d > 0 ? 1 : -1, null);
  }

  netDrop(id, x, y, z, vx, vz, from) {
    if (this.loose.some((b) => b.id === id)) return;
    if (this.loose.length >= MAX_LOOSE) this.loose.shift();
    this.loose.push({ id, x, y, z, vx, vz, age: 0, from: from || null, spin: 0 });
    this.race.fx.burst(x, y + 0.9, z, 14, 6, 0.4, 0.5, 0.08, 1.0, 0.9, 0.3, 1, 5, 1, 0.5, Math.random);
  }

  netGrab(id, st) {
    const b = this.loose.find((x) => x.id === id);
    if (b) this._take(b, st);
  }

  // ------------------------------------------------------------------------------------------------ drawing
  _draw() {
    const race = this.race, S = race.states, t = race._clock;
    let n = 0;
    const put = (x, y, z, scale, tilt, spin, color) => {
      _e.set(tilt, spin, 0, 'YXZ');
      _q.setFromEuler(_e);
      _m.compose(_p.set(x, y, z), _q, _s.set(scale, scale, scale));
      this.body.setMatrixAt(n, _m);
      this.cap.setMatrixAt(n, _m);
      this.body.setColorAt(n, _c.set(color));
      n++;
    };
    for (let i = 0; i < S.length; i++) {
      const st = S[i], k = st.batteries | 0;
      if (st.eliminated || k <= 0 || st.car.mesh.visible === false) continue;
      // a ring of cells turning slowly over the roof; they flash while the car can not be hit
      const p = st.car.pos, big = st.jumboTime > 0 ? 1.7 : 1;
      const blink = st.hitImmune > 0.2 && Math.sin(t * 22) > 0 ? 0xffffff : CHARGE[k];
      const y = p.y + 2.5 * big + Math.sin(t * 2.4 + i) * 0.07;
      for (let j = 0; j < k; j++) {
        const a = t * 1.5 + i * 0.9 + (j / k) * Math.PI * 2, r = k > 1 ? 0.52 : 0;
        put(p.x + Math.sin(a) * r, y, p.z + Math.cos(a) * r, 1, 0, a, blink);
      }
    }
    for (let i = 0; i < this.loose.length; i++) {
      const b = this.loose[i];
      // a loose one: bigger, lying at an angle, bobbing; it blinks before it goes
      const last = BATTLE.life - b.age;
      if (last < 3 && Math.sin(b.age * 18) > 0.3) continue;
      const pulse = 1.9 + Math.sin(b.age * 6) * 0.18;
      put(b.x, b.y + 0.95 + Math.sin(b.age * 3.2) * 0.2, b.z, pulse, 0.5, b.spin, b.age < BATTLE.grabDelay ? 0xffffff : 0xffe14a);
    }
    this.body.count = this.cap.count = n;
    this.body.instanceMatrix.needsUpdate = true;
    this.cap.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.loose.length = 0;
  }
}
