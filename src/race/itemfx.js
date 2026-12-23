// Extra looks for the items: visual only, never touches the race's random stream (Math.random here) or any rule.
//
//   Fizz Rocket   a spiralling fizz trail, a red lock-on marker under its target, confetti when it pops
//   Turbo / boost blue-white exhaust flames while a car boosts (a power's colour while a power runs, else the
//                 car's flame cosmetic: car.lookFlame)
//   Oil Slick     glints on the puddle; a car that drove through drips oil and lays black tyre marks
//   Zap Ring      a lightning arc from the user to every car it hits
//   Mega Marble   a sparkle of glass on every bounce
//   Magna Tug     sparks at both ends of the beam
//   Grumble Cloud lightning strikes from the cloud onto each shrunk car
//   Remote Jammer sparks crackling off the victim's antenna
import { NITRO_COLORS } from '../cars/car.js';
import * as THREE from 'three';

const BOLT_PTS = 9;
const CONFETTI = [[1, 0.25, 0.35], [1, 0.85, 0.2], [0.25, 0.8, 1], [0.4, 1, 0.45], [1, 0.45, 0.9], [1, 1, 1]];

export class ItemFx {
  constructor(race) {
    this.race = race;
    this.bolts = [];
    this._boltFree = [];
    this.marks = new Map();   // target state -> marker
    this._markFree = [];
    this.drip = new Map();    // state -> s of goo drips left
    this.dripMud = new Set(); // ... and those dripping mud, not goo
    this.acc = 0;
    this._res = [];
    const keep = (x) => { this._res.push(x); return x; };
    const mark = new THREE.RingGeometry(1.35, 1.6, 4, 1);
    mark.rotateX(-Math.PI / 2);
    this.markGeo = keep(mark);
    const tick = new THREE.RingGeometry(1.75, 2.05, 24, 1, 0, Math.PI * 0.3);
    tick.rotateX(-Math.PI / 2);
    this.tickGeo = keep(tick);
    this.markMat = keep(new THREE.MeshBasicMaterial({
      color: 0xff2a3a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this._off = [
      race.on('explode', (pos, kind) => { if (kind === 'rocket' || kind == null) this._confetti(pos); }),
      race.on('hit', (car, id) => this._onHit(car, id)),
      race.on('bounce', (pos, kind) => { if (kind === 'marble') this._glass(pos); }),
    ];
  }

  _st(car) {
    const S = this.race.states;
    for (let i = 0; i < S.length; i++) if (S[i].car === car) return S[i];
    return null;
  }

  // ------------------------------------------------------------------ events
  _onHit(car, id) {
    const st = this._st(car);
    if (!st) return;
    const p = car.pos, fx = this.race.fx;
    if (id === 'pulse') {
      // the arc comes from the nearest car that has a zap ring going
      const W = this.race.weapons;
      let best = null, bd = Infinity;
      for (const q of (W && W.pulses) || []) {
        const o = q.owner.car.pos, d = (o.x - p.x) ** 2 + (o.z - p.z) ** 2;
        if (d < bd) { bd = d; best = o; }
      }
      if (best) this.bolt(best.x, best.y + 0.6, best.z, p.x, p.y + 0.6, p.z, 0xc9b6ff, 0.3);
      fx.burst(p.x, p.y + 0.7, p.z, 16, 6, 0.3, 0.3, 0.05, 0.8, 0.75, 1, 1, 0, 2, 0.5, Math.random);
    } else if (id === 'glue') {
      this.drip.set(st, 1.2);
      this.dripMud.delete(st);
      car._oily = 1.8; // main.js lays black tyre marks while this runs down
    } else if (id === 'mudfling') {
      this.drip.set(st, 1.6); // mud stuck to the car
      this.dripMud.add(st);
    }
  }

  _confetti(pos) {
    if (!pos) return;
    const fx = this.race.fx;
    for (const c of CONFETTI) fx.burst(pos.x, pos.y + 0.5, pos.z, 7, 9, 1.1, 0.28, 0.2, c[0], c[1], c[2], 1, 7, 1.6, 0.9, Math.random);
  }

  _glass(pos) {
    if (!pos) return;
    this.race.fx.burst(pos.x, pos.y, pos.z, 10, 5, 0.35, 0.22, 0.04, 0.75, 0.95, 1, 1, 9, 1.5, 0.6, Math.random);
  }

  // ------------------------------------------------------------------ lightning
  /** a jagged lightning bolt from a to b that fades over `life` s */
  bolt(ax, ay, az, bx, by, bz, color = 0xd8ccff, life = 0.25) {
    const b = this._boltFree.pop() || this._newBolt(color, life);
    b.mat.color.setHex(color);
    b.age = 0; b.life = life;
    const arr = b.geo.attributes.position.array;
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz) || 1;
    const jag = Math.min(1.2, len * 0.12);
    for (let i = 0; i < BOLT_PTS; i++) {
      const k = i / (BOLT_PTS - 1), e = i === 0 || i === BOLT_PTS - 1 ? 0 : jag;
      arr[i * 3] = ax + dx * k + (Math.random() - 0.5) * e;
      arr[i * 3 + 1] = ay + dy * k + (Math.random() - 0.5) * e;
      arr[i * 3 + 2] = az + dz * k + (Math.random() - 0.5) * e;
      // the line is one pixel wide: a few bright points along it give it body
      if (i > 0 && i < BOLT_PTS - 1) this.race.fx.emit(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2], 0, 0, 0, life * 0.8, 0.35, 0.05, 0.85, 0.8, 1, 1, 0, 0);
    }
    b.geo.attributes.position.needsUpdate = true;
    this.race.root.add(b.line);
    this.bolts.push(b);
    return b;
  }

  _newBolt(color, life) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(BOLT_PTS * 3), 3));
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = 10;
    return { line, geo, mat, age: 0, life };
  }

  // ------------------------------------------------------------------ lock-on marker
  _mark(st, on, time) {
    let m = this.marks.get(st);
    if (!on) {
      if (m) { this.race.root.remove(m.g); this._markFree.push(m); this.marks.delete(st); }
      return;
    }
    if (!m) {
      m = this._markFree.pop();
      if (!m) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(this.markGeo, this.markMat));
        for (let k = 0; k < 3; k++) {
          const t = new THREE.Mesh(this.tickGeo, this.markMat);
          t.rotation.y = (k / 3) * Math.PI * 2;
          g.add(t);
        }
        for (const c of g.children) { c.frustumCulled = false; c.renderOrder = 9; }
        m = { g };
      }
      this.race.root.add(m.g);
      this.marks.set(st, m);
    }
    const p = st.car.pos;
    m.g.position.set(p.x, p.y + 0.08, p.z);
    m.g.rotation.y = time * 3;
    const s = 1 + 0.08 * Math.sin(time * 14);
    m.g.scale.set(s, 1, s);
  }

  // ------------------------------------------------------------------ update
  update(dt, time) {
    if (!(dt > 0)) return;
    const race = this.race, fx = race.fx, S = race.states, W = race.weapons, P = race.powers;
    const rnd = Math.random;
    this.acc += dt;
    const tick = this.acc >= 1 / 40;  // the emitters below run at most 40 times a second
    if (tick) this.acc = 0;

    // rockets: a spiral of fizz, and the marker under whoever they chase
    const chased = new Set();
    for (const r of (W && W.rockets) || []) {
      if (r.target && r.target.car) chased.add(r.target);
      if (!tick) continue;
      const a = r.age * 26, c = Math.cos(a) * 0.35, s = Math.sin(a) * 0.35;
      const h = r.ang, fx_ = Math.sin(h), fz_ = Math.cos(h);
      fx.emit(r.pos.x - fx_ * 0.9 + fz_ * c, r.pos.y + s, r.pos.z - fz_ * 0.9 - fx_ * c, 0, 0.6, 0, 0.45, 0.28, 0.04, 0.85, 0.95, 1, 0.9, -1, 1.5);
    }
    for (const st of S) this._mark(st, chased.has(st), time);
    for (const st of [...this.marks.keys()]) if (!S.includes(st)) this._mark(st, false, time);

    if (tick) {
      for (let i = 0; i < S.length; i++) {
        const st = S[i], car = st.car;
        if (!car || car.noCollide === true) continue;
        const p = car.pos, h = car.heading, fx_ = Math.sin(h), fz_ = Math.cos(h);
        // boost flames out of the back, in the running power's colour if there is one
        if (car.boostTime > 0) {
          // nitro level 2 and 3: purple, then white-gold, longer and wider; otherwise a power's colour or the
          // player's flame cosmetic, or plain nitro blue
          const lvl = car.boostLevel | 0;
          const pw = lvl >= 2 ? null : P && P.active ? P.active(st) : null;
          const col = lvl >= 2 ? NITRO_COLORS[Math.min(3, lvl)] : pw && P.colorOf ? P.colorOf(pw.id) : car.lookFlame || null;
          const r_ = col ? ((col >> 16) & 255) / 255 : 0.25, g_ = col ? ((col >> 8) & 255) / 255 : 0.55, b_ = col ? (col & 255) / 255 : 1;
          const big = lvl >= 3 ? 1.55 : lvl === 2 ? 1.3 : 1;
          for (let k = 0; k < (lvl >= 2 ? 3 : 2); k++) {
            const side = (k === 2 ? 0 : k ? 1 : -1) * 0.32;
            fx.emit(p.x - fx_ * 1.25 + fz_ * side, p.y + 0.38, p.z - fz_ * 1.25 - fx_ * side,
              -fx_ * 7 * big - car.vel.x * 0.2 + (rnd() - 0.5), 0.4, -fz_ * 7 * big - car.vel.z * 0.2 + (rnd() - 0.5),
              0.16 * big, 0.42 * big, 0.06, r_, g_, b_, 0.85, 0, 2);
          }
          fx.emit(p.x - fx_ * 1.2, p.y + 0.4, p.z - fz_ * 1.2, -fx_ * 5, 0.2, -fz_ * 5, 0.08, 0.22 * big, 0.04, 0.85, 0.92, 1, 0.9, 0, 2);
          if (lvl >= 3 && rnd() < 0.5) { // sparks off a level 3
            fx.emit(p.x - fx_ * 1.3, p.y + 0.45, p.z - fz_ * 1.3, -fx_ * 9 + (rnd() - 0.5) * 6, 1 + rnd() * 3, -fz_ * 9 + (rnd() - 0.5) * 6,
              0.3, 0.16, 0.03, 1, 0.95, 0.7, 1, 10, 0.5);
          }
        }
        // oil (or mud) drips
        const d = this.drip.get(st);
        if (d > 0) {
          if (this.dripMud.has(st)) fx.emit(p.x + (rnd() - 0.5) * 1.4, p.y + 0.5, p.z + (rnd() - 0.5) * 1.8, 0, -0.5, 0, 0.5, 0.3, 0.14, 0.36, 0.22, 0.1, 1, 14, 0.5);
          else fx.emit(p.x + (rnd() - 0.5) * 1.4, p.y + 0.5, p.z + (rnd() - 0.5) * 1.8, 0, -0.5, 0, 0.5, 0.22, 0.1, 0.04, 0.04, 0.06, 1, 14, 0.5);
          this.drip.set(st, d - 1 / 40);
        } else if (d !== undefined) { this.drip.delete(st); this.dripMud.delete(st); }
        // tow beam: sparks at both ends
        if (st.towTarget && st.towTarget.car) {
          const q = st.towTarget.car.pos;
          const red = rnd() < 0.5; // magnet sparks: red and blue, at the poles and on the pulled car
          fx.emit(p.x + fx_ * 0.6, p.y + 1.35, p.z + fz_ * 0.6, (rnd() - 0.5) * 4, rnd() * 3, (rnd() - 0.5) * 4, 0.25, 0.2, 0.03, red ? 1 : 0.3, red ? 0.3 : 0.6, red ? 0.3 : 1, 1, 9, 1);
          fx.emit(q.x, q.y + 0.6, q.z, (rnd() - 0.5) * 4, rnd() * 3, (rnd() - 0.5) * 4, 0.25, 0.2, 0.03, red ? 0.3 : 1, red ? 0.6 : 0.3, red ? 1 : 0.3, 1, 9, 1);
          if (rnd() < 0.06) this.bolt(p.x + fx_ * 0.6, p.y + 1.35, p.z + fz_ * 0.6, q.x, q.y + 0.6, q.z, 0x9cc4ff, 0.12);
        }
        // jammer: static off the antenna
        if (st.jamTime > 0 && rnd() < 0.6) {
          fx.emit(p.x, p.y + 1.45, p.z, (rnd() - 0.5) * 5, rnd() * 3, (rnd() - 0.5) * 5, 0.2, 0.18, 0.02, 1, 0.3, 1, 1, 6, 1);
        }
        // grumble cloud: lightning from the cloud onto the shrunk car
        if (st.shrinkTime > 0 && st.cloudMesh && st.cloudMesh.visible && rnd() < 0.09) {
          const c = st.cloudMesh.position;
          this.bolt(c.x + (rnd() - 0.5) * 0.6, c.y, c.z + (rnd() - 0.5) * 0.6, p.x + (rnd() - 0.5) * 0.6, p.y + 0.4, p.z + (rnd() - 0.5) * 0.6, 0xfff3a0, 0.16);
        }
      }
      // oil slicks glint: small rainbow sparkles that come and go on the surface
      for (const q of (W && W.puddles) || []) {
        if (q.dying || rnd() > 0.3) continue;
        const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * (q.radius || 2) * 0.75;
        const h = rnd() * 6, k = h | 0, f = h - k; // a quick hue wheel
        const cr = [1, 1 - f, 0, 0, f, 1][k], cg = [f, 1, 1, 1 - f, 0, 0][k], cb = [0, 0, f, 1, 1, 1 - f][k];
        fx.emit(q.x + Math.cos(a) * rr, q.y + 0.1, q.z + Math.sin(a) * rr, 0, 0.15, 0, 0.45, 0.05, 0.32, 0.4 + cr * 0.6, 0.4 + cg * 0.6, 0.4 + cb * 0.6, 0.85, 0, 1);
      }
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      b.mat.opacity = Math.max(0, 1 - b.age / b.life) * (0.7 + 0.3 * Math.sin(b.age * 90));
      if (b.age >= b.life) {
        race.root.remove(b.line);
        this.bolts.splice(i, 1);
        this._boltFree.push(b);
      }
    }
  }

  warm(g) {
    const m = new THREE.Mesh(this.markGeo, this.markMat);
    m.frustumCulled = false;
    g.add(m);
    // one lightning bolt (a line strip: a pipeline of its own), drawn in the warm-up, then the first one fired
    const b = this._newBolt(0xd8ccff, 0.25);
    g.add(b.line);
    this._boltFree.push(b);
  }

  dispose() {
    for (const off of this._off) off();
    const root = this.race.root;
    for (const b of this.bolts) root.remove(b.line);
    for (const b of this.bolts.concat(this._boltFree)) { b.geo.dispose(); b.mat.dispose(); }
    this.bolts.length = this._boltFree.length = 0;
    for (const m of this.marks.values()) root.remove(m.g);
    this.marks.clear();
    this.drip.clear();
    this.dripMud.clear();
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
