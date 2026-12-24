// The race changers that are not projectiles: Snow Globe and Warp Tunnel.
//
// Snow Globe: a glass globe pops round the car, shatters, and a frost wave rolls back down the road. Each car behind
// in reach (nearest first, `max` of them) freezes over when the wave gets there: a speed cap through race._slowHit
// and car.iceTime (little grip, a weak turn-in; cars.js), with an ice shell on the car until it thaws.
// Per-car status here: st.iceT (s of shell left), st.iceMesh.
//
// Warp Tunnel: a portal opens in front of the car; driving into it (or after T.warp.wait s) the car comes out of a
// second portal a quarter of a lap further on, at speed, with a boost. Never across the finish line on the last lap.
// Local races only (items.LOCAL_ONLY_ITEMS): in a network race every machine simulates its own car.
// Per-car status here: st.warp ({ portal, t, skip } while the car is on its way in).
//
// Visual randomness uses Math.random: the race's own generator is kept for the simulation.
import * as THREE from 'three';
import { ITEM_TUNING as T } from './items.js';
import { canvasTexture } from './particles.js';

const TAU = Math.PI * 2;
const mr = Math.random;
const gone = (o) => o.finished || o.eliminated === true || o.car.noCollide === true;
const WAVE_SPEED = 85; // u/s: how fast the frost wave rolls back
/** a boost on `car` (a nitro on a nitro: the next level) */
function boost(car, time) {
  if (typeof car.addBoost === 'function') car.addBoost(time);
  else car.boostTime = Math.max(car.boostTime || 0, time);
}

export class Specials {
  constructor(weapons) {
    this.W = weapons;
    this.race = weapons.race;
    this.replica = weapons.replica;
    this.waves = [];    // frost waves on their way back: { owner, list: [{ st, at }], age, level }
    this.globes = [];   // the glass globe popping round a car: { mesh, st, age }
    this.portals = [];  // warp portals: { mesh, parts, age, close (s of closing, 0 = open), life }
    const keep = (x) => {
      if (x) weapons._res.push(x);
      return x;
    };
    const glowTex = keep(canvasTexture(64, (ctx, S) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }));
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

    // --- snow globe: the glass, a snowy base ring, and the ice shell a frozen car wears
    this.globeGeo = keep(new THREE.SphereGeometry(1, 28, 18));
    this.globeMat = keep(new THREE.MeshStandardMaterial({
      color: 0xdff6ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, emissive: 0x6ac8ff, emissiveIntensity: 0.35,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    this.globeShine = keep(new THREE.SpriteMaterial({ map: glowTex, color: 0xbfeaff, ...add, opacity: glowTex ? 0.8 : 0 }));
    this.iceGeo = keep(new THREE.IcosahedronGeometry(1, 1));
    this.iceMat = keep(new THREE.MeshStandardMaterial({
      color: 0xc8f0ff, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.6, emissive: 0x2f8fd8, emissiveIntensity: 0.45,
      flatShading: true, depthWrite: false,
    }));
    this.iceGlow = keep(new THREE.SpriteMaterial({ map: glowTex, color: 0x8fdcff, ...add, opacity: glowTex ? 0.55 : 0 }));

    // --- warp portal: two counter-turning rings, a swirling disc and a glow
    this.ringGeoA = keep(new THREE.TorusGeometry(2.7, 0.24, 10, 48));
    this.ringGeoB = keep(new THREE.TorusGeometry(2.35, 0.1, 8, 48));
    this.discGeo = keep(new THREE.CircleGeometry(2.55, 48));
    this.swirlTex = keep(canvasTexture(256, (ctx, S) => {
      const c = S / 2;
      const bg = ctx.createRadialGradient(c, c, 0, c, c, c);
      bg.addColorStop(0, 'rgba(255,255,255,1)');
      bg.addColorStop(0.25, 'rgba(160,230,255,0.9)');
      bg.addColorStop(0.7, 'rgba(150,70,255,0.55)');
      bg.addColorStop(1, 'rgba(60,0,140,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, S, S);
      ctx.lineCap = 'round';
      for (let arm = 0; arm < 5; arm++) { // spiral arms
        ctx.beginPath();
        for (let k = 0; k <= 60; k++) {
          const f = k / 60, a = arm * (TAU / 5) + f * 5.2, r = f * c * 0.98;
          const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
          if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.strokeStyle = arm & 1 ? 'rgba(255,120,255,0.75)' : 'rgba(120,250,255,0.8)';
        ctx.lineWidth = S * 0.035;
        ctx.stroke();
      }
    }));
    this.ringMatA = keep(new THREE.MeshBasicMaterial({ color: 0xb46bff, ...add, opacity: 1 }));
    this.ringMatB = keep(new THREE.MeshBasicMaterial({ color: 0x5ef0ff, ...add, opacity: 1 }));
    this.discMat = keep(new THREE.MeshBasicMaterial({ map: this.swirlTex, color: 0xffffff, ...add, opacity: this.swirlTex ? 0.95 : 0.5, side: THREE.DoubleSide }));
    this.portalGlow = keep(new THREE.SpriteMaterial({ map: glowTex, color: 0xa06bff, ...add, opacity: glowTex ? 0.9 : 0 }));
  }

  // ------------------------------------------------------------------ use
  use(st, id, level) {
    if (id === 'snowglobe') return this._globe(st, level), true;
    if (id === 'warp') return this._warp(st, level), true;
    return false;
  }

  // ------------------------------------------------------------------ snow globe
  _globe(st, level) {
    const race = this.race, G = T.snowglobe, len = race.track.length || 500;
    this.globeFx(st);
    if (this.replica) return;
    const range = (level >= 2 ? G.range2 : G.range) / len, max = level >= 2 ? G.max2 : G.max;
    const list = [];
    for (const o of race.states) {
      if (o === st || gone(o)) continue;
      const d = race.gapBehind(st, o);
      if (d < range) list.push({ st: o, d });
    }
    list.sort((a, b) => a.d - b.d);
    list.length = Math.min(list.length, max);
    for (const x of list) x.at = 0.25 + (x.d * len) / WAVE_SPEED;
    this.waves.push({ owner: st, list, age: 0, level });
  }

  /** the look of a snow globe being used (on every machine): the globe, its burst, and the frost rolling back */
  globeFx(st) {
    const car = st.car, g = new THREE.Group();
    const glass = new THREE.Mesh(this.globeGeo, this.globeMat);
    const shine = new THREE.Sprite(this.globeShine);
    shine.scale.setScalar(2.4);
    shine.position.set(-0.35, 0.45, 0.35);
    g.add(glass, shine);
    g.position.set(car.pos.x, car.pos.y + 0.9, car.pos.z);
    g.scale.setScalar(0.01);
    this.race.root.add(g);
    this.globes.push({ mesh: g, st, age: 0, heading: car.heading, popped: false });
  }

  _popGlobe(gb) {
    const p = gb.mesh.position, fx = this.race.fx, sm = this.race.smoke, W = this.W;
    const bx = -Math.sin(gb.heading), bz = -Math.cos(gb.heading);
    // glass shards and a cloud of snow, most of it thrown back down the road
    for (let k = 0; k < 70; k++) {
      const a = mr() * TAU, sp = 3 + mr() * 7;
      fx.emit(p.x, p.y, p.z, Math.cos(a) * sp + bx * 9, 1 + mr() * 6, Math.sin(a) * sp + bz * 9, 0.6 + mr() * 0.5, 0.25 + mr() * 0.25, 0.05,
        0.85 + mr() * 0.15, 0.95, 1, 1, 9, 0.6);
    }
    for (let k = 0; k < 40; k++) { // big soft flakes that drift down
      fx.emit(p.x + (mr() - 0.5) * 3, p.y + 1 + mr() * 2, p.z + (mr() - 0.5) * 3, bx * (4 + mr() * 8) + (mr() - 0.5) * 3, 1 + mr() * 2, bz * (4 + mr() * 8) + (mr() - 0.5) * 3,
        1.4 + mr() * 0.8, 0.35, 0.3, 1, 1, 1, 0.95, 2.5, 1.2);
    }
    sm.burst(p.x + bx * 2, p.y, p.z + bz * 2, 14, 5, 1.2, 1.2, 3.6, 0.92, 0.97, 1, 0.55, -0.4, 1.4, 0.4, mr);
    W.shockRing(p.x, p.y - 0.7, p.z, 9, 0xbfeaff, 0.45);
    W.shockRing(p.x, p.y - 0.6, p.z, 5, 0xffffff, 0.3);
    this.race._emit('explode', p.clone(), 'snowglobe');
  }

  /** freeze `st` over for `time` s (the speed cap goes through the race; the ice is the car's own) */
  _freeze(st, time, by) {
    const r = this.race._slowHit(st, 'snowglobe', time, T.snowglobe.slow, false, by);
    if (r === 1) this.iceOn(st, time);
  }

  /** the ice shell, and on a car this machine drives, the ice under its wheels */
  iceOn(st, time = T.snowglobe.time) {
    const car = st.car;
    if (!st.pup && (!this.replica || st === this.race._pst)) car.iceTime = Math.max(car.iceTime || 0, time);
    st.iceT = time;
    if (!st.iceMesh && car.mesh) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(this.iceGeo, this.iceMat);
      const r = car.radius || 1;
      shell.scale.set(r * 1.25, r * 0.85, r * 1.8);
      shell.position.y = r * 0.5;
      const gl = new THREE.Sprite(this.iceGlow);
      gl.scale.setScalar(r * 3.6);
      gl.position.y = r * 0.6;
      g.add(shell, gl);
      car.mesh.add(g);
      st.iceMesh = g;
    }
    const p = car.pos, fx = this.race.fx;
    for (let k = 0; k < 26; k++) {
      const a = mr() * TAU;
      fx.emit(p.x + Math.cos(a) * 1.2, p.y + 0.4 + mr(), p.z + Math.sin(a) * 1.2, Math.cos(a) * 3, 2 + mr() * 3, Math.sin(a) * 3, 0.6, 0.3, 0.05, 0.8, 0.95, 1, 1, 5, 0.6);
    }
  }

  _thaw(st) {
    const car = st.car;
    if (st.iceMesh) {
      if (st.iceMesh.parent) st.iceMesh.parent.remove(st.iceMesh);
      st.iceMesh = null;
    }
    st.iceT = 0;
    car.iceTime = 0;
    const p = car.pos, fx = this.race.fx;
    for (let k = 0; k < 34; k++) { // the shell cracks off
      const a = mr() * TAU, sp = 3 + mr() * 6;
      fx.emit(p.x, p.y + 0.7, p.z, Math.cos(a) * sp, 2 + mr() * 5, Math.sin(a) * sp, 0.6 + mr() * 0.3, 0.3 + mr() * 0.2, 0.05, 0.75, 0.93, 1, 1, 16, 0.4);
    }
  }

  // ------------------------------------------------------------------ warp tunnel
  _warp(st, level) {
    const race = this.race, car = st.car, Wt = T.warp;
    let skip = level >= 2 ? Wt.skip2 : Wt.skip;
    if (race._lapsEnd) {
      const left = race.laps - st.progress; // laps to go: the exit stays short of the finish line
      skip = Math.min(skip, left - 0.05);
    }
    // the portal stands on the road ahead (round a bend too), where the car is heading across it
    const len = race.track.length || 500, h = car.heading;
    const sp = Number.isFinite(st.lastT) ? race._sample((st.lastT + Wt.ahead / len) % 1, car.branch ?? -1) : null;
    let px = car.pos.x + Math.sin(h) * Wt.ahead, py = car.pos.y, pz = car.pos.z + Math.cos(h) * Wt.ahead, ph = h;
    if (sp && sp.pos && sp.tangent) {
      const lat = Math.max(-2, Math.min(2, car.lateral || 0)); // (on the car's line, near the middle)
      const rx = sp.right ? sp.right.x : sp.tangent.z, rz = sp.right ? sp.right.z : -sp.tangent.x;
      px = sp.pos.x + rx * lat; py = sp.pos.y; pz = sp.pos.z + rz * lat;
      ph = Math.atan2(sp.tangent.x, sp.tangent.z);
    }
    const portal = this._portal(px, py, pz, ph);
    if (this.replica || st.pup || !(skip > 0.04)) { // nowhere to go (nearly home): a plain boost through the portal
      if (!this.replica && !st.pup) boost(car, Wt.boost);
      portal.life = 0.8;
      return;
    }
    boost(car, 0.9); // sucked in
    st.warp = { portal, t: 0, skip };
  }

  /** a portal standing across the road at x, y, z, facing along heading `h` */
  _portal(x, y, z, h) {
    const g = new THREE.Group(), spin = new THREE.Group();
    const a = new THREE.Mesh(this.ringGeoA, this.ringMatA), b = new THREE.Mesh(this.ringGeoB, this.ringMatB);
    const disc = new THREE.Mesh(this.discGeo, this.discMat), disc2 = new THREE.Mesh(this.discGeo, this.discMat);
    disc2.scale.setScalar(0.7);
    disc2.position.z = 0.05;
    const glow = new THREE.Sprite(this.portalGlow);
    glow.scale.setScalar(9);
    spin.add(a, b, disc, disc2);
    g.add(spin, glow);
    for (const o of [a, b, disc, disc2]) o.renderOrder = 8;
    g.position.set(x, y + 2.5, z);
    g.rotation.y = h;
    g.scale.setScalar(0.01);
    this.race.root.add(g);
    const p = { mesh: g, parts: { a, b, disc, disc2, glow }, age: 0, close: 0, life: Infinity, h };
    this.portals.push(p);
    return p;
  }

  /** through the portal: out a quarter of a lap further on, at speed */
  _jump(st) {
    const race = this.race, car = st.car, track = race.track, len = track.length || 500, w = st.warp;
    st.warp = null;
    w.portal.close = 0.0001;
    const from = car.pos.clone();
    let t = ((st.lastT + w.skip) % 1 + 1) % 1;
    let s = race._sample(t, -1);
    for (let k = 0; k < 6 && track.rampContact; k++) { // never onto a ramp
      const rc = track.rampContact(s.pos.x, s.pos.z, 1.5);
      if (!rc || !rc.inside) break;
      t = (t + 8 / len) % 1;
      s = race._sample(t, -1);
    }
    const top = (car.def && car.def.topSpeed) || 35;
    const v = Math.max(car.speed || 0, top * 0.85);
    const h = Math.atan2(s.tangent.x, s.tangent.z);
    car.placeAt(s.pos, h, track);
    car.speed = v;
    car.vel.set(Math.sin(h) * v, 0, Math.cos(h) * v);
    boost(car, T.warp.boost);
    st.offTime = 0; st.airT = 0; st.jumpTime = 0; st.jumpOk = true;
    st.draft = 0; st.draftOn = false; st.draftFull = false; st.draftLead = null;
    st.ox = car.pos.x; st.oy = car.pos.y; st.oz = car.pos.z;
    if (st.hitImmune < 0.8) st.hitImmune = 0.8;
    if (race.stunts) race.stunts.reset(st);
    // the way out: a portal the car shoots out of, with a burst of light along the road
    const out = this._portal(car.pos.x + Math.sin(h) * 2.5, car.pos.y, car.pos.z + Math.cos(h) * 2.5, h); // (bursting through it)
    out.life = T.warp.linger;
    out.age = 0.12;
    this._warpFx(from.x, from.y, from.z, w.portal.h, true);
    this._warpFx(car.pos.x, car.pos.y, car.pos.z, h, false);
    race._emit('warp', car);
  }

  _warpFx(x, y, z, h, inward) {
    const fx = this.race.fx, W = this.W, dx = Math.sin(h), dz = Math.cos(h);
    for (let k = 0; k < 70; k++) {
      const a = mr() * TAU, r = 1 + mr() * 2.4, sp = 10 + mr() * 22;
      const ox = Math.cos(a) * r, oy = Math.sin(a) * r;
      // (the ring stands across the road: its plane is the car's right / up)
      const px = x + dz * ox, pz = z - dx * ox, py = y + 2.5 + oy;
      const dir = inward ? 0.5 : 1;
      fx.emit(px, py, pz, dx * sp * dir - dz * ox * (inward ? 3 : -2), -oy * (inward ? 3 : -2), dz * sp * dir + dx * ox * (inward ? 3 : -2),
        0.35 + mr() * 0.3, 0.45, 0.05, k & 1 ? 0.75 : 0.45, k & 1 ? 0.45 : 0.95, 1, 1, 0, 1.2);
    }
    fx.burst(x, y + 2.5, z, 12, 3, 0.25, 4, 1.4, 0.85, 0.8, 1, 1, 0, 5, 0.5, mr); // white-violet flash
    W.shockRing(x, y + 0.1, z, 7, 0xb46bff, 0.45);
    W.shockRing(x, y + 0.15, z, 4, 0x5ef0ff, 0.3);
  }

  // ------------------------------------------------------------------ update
  update(dt, time) {
    const race = this.race;
    // globes: grow, then burst
    for (let i = this.globes.length - 1; i >= 0; i--) {
      const gb = this.globes[i];
      gb.age += dt;
      const car = gb.st.car, f = Math.min(1, gb.age / T.snowglobe.grow);
      gb.mesh.position.set(car.pos.x, car.pos.y + 0.9, car.pos.z);
      gb.mesh.scale.setScalar(0.01 + 3.6 * (1 - (1 - f) * (1 - f)));
      gb.mesh.rotation.y += dt * 2;
      if (gb.age < T.snowglobe.grow) { // snow swirling inside
        const p = gb.mesh.position;
        for (let k = 0; k < 3; k++) {
          const a = mr() * TAU, r = mr() * 3;
          race.fx.emit(p.x + Math.cos(a) * r, p.y + mr() * 2.5, p.z + Math.sin(a) * r, -Math.sin(a) * 4, -0.5, Math.cos(a) * 4, 0.5, 0.3, 0.2, 1, 1, 1, 0.9, 1, 1);
        }
      } else {
        this._popGlobe(gb);
        race.root.remove(gb.mesh);
        this.globes.splice(i, 1);
      }
    }
    // frost waves: freeze each car as the wave reaches it
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.age += dt;
      for (let k = w.list.length - 1; k >= 0; k--) {
        const x = w.list[k];
        if (w.age < x.at) continue;
        if (!gone(x.st)) this._freeze(x.st, w.level >= 2 ? T.snowglobe.time2 : T.snowglobe.time, w.owner);
        w.list.splice(k, 1);
      }
      if (!w.list.length) this.waves.splice(i, 1);
    }
    // frozen cars: snow off the shell until it thaws
    for (const st of race.states) {
      if (!(st.iceT > 0)) continue;
      st.iceT -= dt;
      if (st.iceMesh) {
        st.iceMesh.rotation.y = Math.sin(time * 1.3) * 0.05;
        if (mr() < dt * 25) {
          const p = st.car.pos;
          race.fx.emit(p.x + (mr() - 0.5) * 2, p.y + 1.2, p.z + (mr() - 0.5) * 2, (mr() - 0.5), 0.6, (mr() - 0.5), 0.8, 0.22, 0.15, 0.9, 0.97, 1, 0.9, 1, 1);
        }
      }
      if (st.iceT <= 0) this._thaw(st);
    }
    // warp: into the portal
    if (!this.replica) {
      for (const st of race.states) {
        const w = st.warp;
        if (!w) continue;
        w.t += dt;
        if (gone(st)) { w.portal.close = 0.0001; st.warp = null; continue; }
        const p = w.portal.mesh.position, c = st.car.pos, dx = p.x - c.x, dz = p.z - c.z;
        if (dx * dx + dz * dz < 2.8 * 2.8 || w.t >= T.warp.wait) this._jump(st);
      }
    }
    // portals: open with a bounce, spin, suck in sparks, close
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const P = this.portals[i], m = P.mesh, q = P.parts;
      P.age += dt;
      if (P.close === 0 && P.age >= P.life) P.close = 0.0001;
      let k;
      if (P.close > 0) {
        P.close += dt;
        k = Math.max(0, 1 - P.close / 0.3);
      } else {
        const f = Math.min(1, P.age / 0.3) - 1; // ease out with an overshoot
        k = 1 + 2.70158 * f * f * f + 1.70158 * f * f;
      }
      m.scale.setScalar(Math.max(0.01, k));
      q.a.rotation.z += dt * 2.2;
      q.b.rotation.z -= dt * 3.4;
      q.disc.rotation.z -= dt * 4.5;
      q.disc2.rotation.z += dt * 6;
      q.glow.scale.setScalar(8.5 + Math.sin(P.age * 13) * 1.2);
      if (P.close === 0 && mr() < dt * 60) { // sparks spiralling into the middle
        const a = mr() * TAU, r = 2.6 * k, dx = Math.sin(P.h), dz = Math.cos(P.h);
        const ox = Math.cos(a) * r, oy = Math.sin(a) * r;
        race.fx.emit(m.position.x + dz * ox, m.position.y + oy, m.position.z - dx * ox, -dz * ox * 2, -oy * 2, dx * ox * 2,
          0.45, 0.35, 0.05, mr() < 0.5 ? 0.7 : 0.4, mr() < 0.5 ? 0.45 : 0.95, 1, 1, 0, 0.5);
      }
      if (P.close > 0.3) { race.root.remove(m); this.portals.splice(i, 1); }
    }
  }

  // ------------------------------------------------------------------ AI
  aiWants(st, id, opt) {
    const due = !!(opt && opt.due), wants = !!(opt && opt.wants), race = this.race, held = st.itemHeld || 0, car = st.car;
    const len = race.track.length || 500;
    if (id === 'snowglobe') {
      let behind = false;
      for (const o of race.states) {
        if (o === st || gone(o)) continue;
        if (race.gapBehind(st, o) < (T.snowglobe.range * 0.8) / len) { behind = true; break; }
      }
      return (behind && (due || wants)) || held > 10;
    }
    if (id === 'warp') { // on the road, not in a spin: go
      if (car.spinTime > 0 || car.onGround === false || st.warp) return false;
      return held > 0.8 && (due || wants || held > 3);
    }
    return due;
  }

  // ------------------------------------------------------------------ warm-up / cleanup
  warm(g) {
    const add = (o) => { o.frustumCulled = false; g.add(o); };
    add(new THREE.Mesh(this.globeGeo, this.globeMat));
    add(new THREE.Sprite(this.globeShine));
    add(new THREE.Mesh(this.iceGeo, this.iceMat));
    add(new THREE.Sprite(this.iceGlow));
    add(new THREE.Mesh(this.ringGeoA, this.ringMatA));
    add(new THREE.Mesh(this.ringGeoB, this.ringMatB));
    add(new THREE.Mesh(this.discGeo, this.discMat));
    add(new THREE.Sprite(this.portalGlow));
  }

  dispose() {
    const root = this.race.root;
    for (const gb of this.globes) root.remove(gb.mesh);
    for (const P of this.portals) root.remove(P.mesh);
    this.globes.length = 0;
    this.portals.length = 0;
    this.waves.length = 0;
    for (const st of this.race.states) {
      if (st.iceMesh && st.iceMesh.parent) st.iceMesh.parent.remove(st.iceMesh);
      st.iceMesh = null;
      st.iceT = 0;
      st.warp = null;
      if (st.car) st.car.iceTime = 0;
    }
  }
}
