// Big Paw: the house cat takes a swipe at the race leader. A shadow on the road chases the spot the target is
// heading for and grows, freezes for the last moment (red rim), then a giant paw slams down on it: cars inside the
// circle are squashed flat and slowed, cars just outside are shoved away, loose props jump. Dodged by not being
// where the shadow froze (brake, swerve, boost), blocked by a shield.
import * as THREE from 'three';
import { ITEM_TUNING as T } from './items.js';

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _pOut = {};
const _sOut = { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3(), halfWidth: 0 };

/** merge transformed copies of simple geometries into one (position + normal, non-indexed) */
function merge(parts) {
  const pos = [], nor = [];
  for (const [geo, px, py, pz, sx, sy, sz, rx] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    _m.compose(_p.set(px, py, pz), _q.setFromAxisAngle(_v.set(1, 0, 0), rx || 0), _s.set(sx, sy, sz));
    g.applyMatrix4(_m);
    const a = g.attributes.position.array, b = g.attributes.normal.array;
    for (let i = 0; i < a.length; i++) { pos.push(a[i]); nor.push(b[i]); }
    g.dispose();
    geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

const gone = (o) => o.finished || o.eliminated === true || o.car.noCollide === true;

export class BigPaw {
  /** @param weapons the Weapons instance (race, shockRing, _squash) */
  constructor(weapons) {
    this.w = weapons;
    this.race = weapons.race;
    this.slots = [];   // pooled strikes
    this.active = 0;

    // the paw, built for a slam circle of radius 1 (pads down at y = 0, toes toward +Z, the arm up into the sky)
    const toes = [[-0.6, 0.6], [-0.22, 0.82], [0.22, 0.82], [0.6, 0.6]];
    const fur = [
      [new THREE.SphereGeometry(0.8, 14, 10), 0, 0.46, -0.08, 1, 0.56, 1.05],
      [new THREE.CylinderGeometry(0.5, 0.6, 12, 12, 1, true), 0, 6.5, -0.75, 1, 1, 1, -0.1],
    ];
    const pads = [[new THREE.SphereGeometry(0.44, 12, 8), 0, 0.09, -0.12, 1.25, 0.22, 1]];
    for (const [x, z] of toes) {
      fur.push([new THREE.SphereGeometry(0.34, 10, 8), x, 0.3, z, 1, 0.82, 1.2]);
      pads.push([new THREE.SphereGeometry(0.17, 8, 6), x, 0.07, z + 0.04, 1, 0.3, 1.25]);
    }
    this.furGeo = merge(fur);
    this.padGeo = merge(pads);
    this.furMat = new THREE.MeshStandardMaterial({ color: 0xf0a04e, roughness: 0.92, emissive: 0x3a1d05, emissiveIntensity: 0.5 });
    this.padMat = new THREE.MeshStandardMaterial({ color: 0xff8fa8, roughness: 0.7, emissive: 0x40121c, emissiveIntensity: 0.5 });
    const disc = new THREE.CircleGeometry(1, 36);
    disc.rotateX(-Math.PI / 2);
    this.discGeo = disc;
    const rim = new THREE.RingGeometry(0.9, 1, 48);
    rim.rotateX(-Math.PI / 2);
    this.rimGeo = rim;
  }

  _slot() {
    for (let i = 0; i < this.slots.length; i++) if (!this.slots[i].on) return this.slots[i];
    const sMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xffb347, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const shadow = new THREE.Mesh(this.discGeo, sMat);
    shadow.renderOrder = 3;
    const rim = new THREE.Mesh(this.rimGeo, rMat);
    rim.renderOrder = 4;
    const paw = new THREE.Group();
    const a = new THREE.Mesh(this.furGeo, this.furMat), b = new THREE.Mesh(this.padGeo, this.padMat);
    a.castShadow = true;
    a.frustumCulled = b.frustumCulled = false;
    paw.add(a, b);
    const s = {
      on: false, owner: null, target: null, R: 1, t: 0, slammed: false,
      x: 0, y: 0, z: 0, hint: NaN, yaw: 0, shadow, sMat, rim, rMat, paw,
    };
    this.slots.push(s);
    return s;
  }

  /** start a strike of `owner` on `target` (car states). Returns false when there is nothing to hit. */
  /** `visual`: a client's copy of the host's strike (draws, decides nothing) */
  strike(owner, target, level = 1, visual = false) {
    if (!target || !target.car) return false;
    const P = T.bigpaw, race = this.race, c = target.car;
    const s = this._slot();
    s.on = true; s.owner = owner; s.target = target; s.t = 0; s.slammed = false; s.vis = !!visual;
    if (!visual && race._net && race.netRole === 'host' && race._net.paw) race._net.paw(owner, target, level);
    s.R = level >= 2 ? P.radius2 : P.radius;
    s.x = c.pos.x + c.vel.x * P.lock; s.z = c.pos.z + c.vel.z * P.lock; s.y = c.pos.y;
    s.hint = Number.isFinite(c.trackT) ? c.trackT : NaN;
    s.yaw = c.heading || 0;
    this._ground(s);
    race.root.add(s.shadow, s.rim, s.paw);
    s.paw.visible = false;
    this.active++;
    this._draw(s, 0);
    race._emit('paw', c, 'warn', s.x, s.z);
    return true;
  }

  /** keep the spot on the road: height, slope, inside the barriers */
  _ground(s) {
    const track = this.race.track;
    _v.set(s.x, s.y, s.z);
    const pr = track.project(_v, Number.isFinite(s.hint) ? s.hint : undefined, _pOut);
    if (!pr || !Number.isFinite(pr.t)) return;
    s.hint = pr.t;
    if (Number.isFinite(pr.y)) s.y = pr.y;
    const lat = pr.lateral, hw = pr.halfWidth;
    const sp = track.sample(pr.t, _sOut, pr.branch);
    if (!sp || !sp.right) return;
    if (lat > hw || lat < -hw) {
      const over = lat > 0 ? lat - hw : lat + hw;
      s.x -= sp.right.x * over; s.z -= sp.right.z * over;
    }
    // road normal (the disc lies on slopes instead of cutting through them)
    _n.crossVectors(sp.tangent, sp.right);
    if (_n.y < 0) _n.negate();
    if (_n.lengthSq() > 1e-6 && _n.y > 0.5) {
      _n.normalize();
      s.shadow.quaternion.setFromUnitVectors(UP, _n);
      s.rim.quaternion.copy(s.shadow.quaternion);
    }
  }

  update(dt, time) {
    if (!this.active) return;
    const P = T.bigpaw, tot = P.follow + P.lock, end = tot + P.press + P.lift;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.on) continue;
      s.t += dt;
      if (s.t < P.follow && !gone(s.target)) {
        // chase the spot the target is heading for; the lag of the chase is what a sharp move dodges
        const c = s.target.car, lead = P.lock + 1 / P.chase, k = 1 - Math.exp(-P.chase * dt);
        s.x += (c.pos.x + c.vel.x * lead - s.x) * k;
        s.z += (c.pos.z + c.vel.z * lead - s.z) * k;
        s.yaw = c.heading || 0;
        this._ground(s);
      }
      if (!s.slammed && s.t >= tot) this._slam(s);
      if (s.t >= end) {
        s.on = false; s.owner = s.target = null;
        this.race.root.remove(s.shadow, s.rim, s.paw);
        this.active--;
        continue;
      }
      this._draw(s, time);
    }
  }

  _draw(s, time) {
    const P = T.bigpaw, tot = P.follow + P.lock, R = s.R, t = s.t;
    let rad, dark, h, squash = 1, shrink = 1;
    if (t < P.follow) {
      const u = t / P.follow;
      rad = R * (0.3 + 0.7 * u); dark = 0.16 + 0.3 * u;
      h = 34 - 22 * u * u;                                   // coming down out of the sky
      s.rMat.color.setHex(0xffb347); s.rMat.opacity = 0.35 + 0.3 * u;
    } else if (t < tot) {
      const u = (t - P.follow) / P.lock;
      rad = R; dark = 0.5 + 0.15 * u;
      h = 12 * (1 - u * u);                                   // the swipe: faster and faster
      s.rMat.color.setHex(0xff3524); s.rMat.opacity = 0.65 + 0.35 * Math.sin(time * 44);
    } else {
      const u = Math.min(1, (t - tot) / (P.press + P.lift));
      rad = R; dark = 0.6 * (1 - u);
      const l = Math.max(0, (t - tot - P.press) / P.lift);
      h = 16 * l * l;
      squash = l > 0 ? 1 : 0.86;
      shrink = 1 - 0.75 * l * l;
      s.rMat.opacity = 0.6 * (1 - u);
    }
    s.shadow.position.set(s.x, s.y + 0.09, s.z);
    s.shadow.scale.setScalar(rad);
    s.sMat.opacity = dark;
    s.rim.position.set(s.x, s.y + 0.13, s.z);
    s.rim.scale.setScalar(rad);
    const paw = s.paw;
    paw.visible = t > P.follow * 0.25;
    paw.position.set(s.x, s.y + h, s.z);
    paw.rotation.y = s.yaw;
    paw.scale.set(R * shrink, R * shrink * squash, R * shrink);
  }

  _slam(s) {
    const P = T.bigpaw, race = this.race, S = race.states, R = s.R, w = this.w;
    s.slammed = true;
    const x = s.x, y = s.y, z = s.z;
    for (let i = 0; !s.vis && i < S.length; i++) {
      const o = S[i];
      if (o === s.owner || gone(o)) continue;
      const cp = o.car.pos, dx = cp.x - x, dz = cp.z - z;
      if (Math.abs(cp.y - y) > 8) continue;
      const d = Math.hypot(dx, dz);
      if (d < R) {
        // flattened: a slow-down that leaves the steering alone (shields pop, recently hit cars are spared)
        if (race._slowHit(o, 'bigpaw', P.squash, P.slow, false, s.owner) === 1) {
          if (o.slowFactor > P.slow) o.slowFactor = P.slow;
          w._squash(o, P.squash);
          race._emit('squash', o.car);
        }
      } else if (d < R + P.reach) {
        const f = (1 - (d - R) / P.reach) * 0.6 + 0.4, inv = 1 / d;
        race._hit(o, 'bigpaw', 0, P.hop, dx * inv * P.shove * f, dz * inv * P.shove * f, 0, s.owner); // a shove, no spin
      }
    }
    if (race.kickables && race.kickables.blast) race.kickables.blast(x, y, z, R + P.reach, 10, 8);
    // dust ring + shockwave
    const rnd = race.random, sm = race.smoke, fx = race.fx;
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI * 2 + rnd() * 0.2, c = Math.sin(a), d = Math.cos(a), g = 0.72 + rnd() * 0.14;
      sm.emit(x + c * R * 0.9, y + 0.25, z + d * R * 0.9, c * (5 + rnd() * 5), 1 + rnd() * 2.5, d * (5 + rnd() * 5),
        0.6 + rnd() * 0.4, 0.8, 3.2, g, g * 0.95, g * 0.85, 0.45, 0, 1.6);
    }
    fx.burst(x, y + 0.4, z, 36, 16, 0.5, 0.6, 0.1, 1.0, 0.8, 0.45, 1, 16, 1.2, 0.5, rnd);
    w.shockRing(x, y + 0.25, z, R + P.reach, 0xffe2b0, 0.45);
    race._emit('paw', s.target ? s.target.car : null, 'slam', x, z);
  }

  /** one instance of every material the paw shows (see Weapons.warmGroup) */
  warm(group) {
    const s = this._slot();
    const a = new THREE.Mesh(this.furGeo, this.furMat), b = new THREE.Mesh(this.padGeo, this.padMat);
    a.castShadow = true;
    const c = new THREE.Mesh(this.discGeo, s.sMat), d = new THREE.Mesh(this.rimGeo, s.rMat);
    for (const m of [a, b, c, d]) { m.frustumCulled = false; group.add(m); }
    return group;
  }

  dispose() {
    const root = this.race.root;
    for (const s of this.slots) {
      root.remove(s.shadow, s.rim, s.paw);
      s.sMat.dispose(); s.rMat.dispose();
      s.on = false; s.owner = s.target = null;
    }
    this.slots.length = 0;
    this.active = 0;
    this.furGeo.dispose(); this.padGeo.dispose(); this.discGeo.dispose(); this.rimGeo.dispose();
    this.furMat.dispose(); this.padMat.dispose();
  }
}
