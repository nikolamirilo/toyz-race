// Item behaviour + visuals: rockets, marbles, goo puddles, zap rings, bubble shields, turbo,
// tow beams, shrink storms, pogo hops, the big paw (bigpaw.js), toy blocks (kickables.js), jumbo, paper glider,
// remote jammer. `use(st, id, level)`: level 2 is the upgraded item.
//
// Per-car status added here (created in _initState, a missing field counts as 0 / false):
//   st.jamTime, st.squashTime, st.jumboTime (s left), st.glideWings (bool: wings out)
// Car inputs written here: steerFlip (jammer), glideTime (glider), massMul + sizeMul (jumbo; the bulldozer power
// asks for mass through st.powMass), mesh.scale (shrink x jumbo x squash, composed in _updateStatus only).
import * as THREE from 'three';
import { ITEM_TUNING as T } from './items.js';
import { canvasTexture } from './particles.js';
import { BigPaw } from './bigpaw.js';
import { ShieldFx } from './shieldfx.js';
import { ZapFx } from './zapfx.js';
import { Throwables } from './throwables.js';
import { Specials } from './specials.js';

const TAU = Math.PI * 2;
const mr = Math.random; // for new visual-only randomness (the race's generator stays with the simulation)
const _v = new THREE.Vector3();
const CONFETTI_RGB = [[1, 0.35, 0.37], [0.24, 0.55, 1], [1, 0.82, 0.25], [0.26, 0.84, 0.48]];
const _axis = new THREE.Vector3();

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

/** out of the race: finished, knocked out (elimination mode) or a ghost */
const gone = (o) => o.finished || o.eliminated === true || o.car.noCollide === true;

export class Weapons {
  constructor(race) {
    this.race = race;
    this.replica = !!race._replica; // multiplayer client: visuals only, driven by host snapshots (see sync())
    this.rockets = [];
    this.marbles = [];
    this.puddles = [];
    this.pulses = [];
    this.rings = [];  // pogo landing shock rings (visual)
    this._res = []; // shared disposables

    const keep = (x) => {
      if (x) this._res.push(x);
      return x;
    };

    // --- rocket (points +Z) ---
    const body = new THREE.CylinderGeometry(0.17, 0.17, 0.9, 10);
    body.rotateX(Math.PI / 2);
    const nose = new THREE.ConeGeometry(0.2, 0.42, 10);
    nose.rotateX(Math.PI / 2);
    nose.translate(0, 0, 0.66);
    const stick = new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5);
    stick.rotateX(Math.PI / 2);
    stick.translate(0.16, -0.05, -0.9);
    const fin = new THREE.BoxGeometry(0.5, 0.04, 0.26);
    fin.translate(0, 0, -0.4);
    this.rocketGeo = { body: keep(body), nose: keep(nose), stick: keep(stick), fin: keep(fin) };
    this.rocketMat = {
      body: keep(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4, emissive: 0x333333 })),
      nose: keep(new THREE.MeshStandardMaterial({ color: 0xff3344, roughness: 0.35, emissive: 0x661018 })),
      stick: keep(new THREE.MeshStandardMaterial({ color: 0xc9a26b, roughness: 0.8 })),
    };
    this.glowTex = keep(
      canvasTexture(64, (ctx, S) => {
        const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.3, 'rgba(255,220,140,0.7)');
        g.addColorStop(1, 'rgba(255,120,20,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, S, S);
      })
    );
    this.glowMat = keep(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0xffc070,
        transparent: true,
        opacity: this.glowTex ? 0.9 : 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.coreMat = keep(
      new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xffffff, transparent: true, opacity: this.glowTex ? 1 : 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );

    // the Leader Hunter's red halo
    this.hunterGlow = keep(
      new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xff3a3a, transparent: true, opacity: this.glowTex ? 0.85 : 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );

    // --- marble ---
    this.marbleGeo = keep(new THREE.SphereGeometry(T.marble.radius, 20, 14));
    this.marbleTex = keep(
      canvasTexture(128, (ctx, S) => {
        ctx.fillStyle = '#bfe9ff';
        ctx.fillRect(0, 0, S, S);
        const cols = ['#2f6bff', '#ff4fa3', '#ffe14a', '#ffffff'];
        for (let i = 0; i < 4; i++) {
          ctx.strokeStyle = cols[i];
          ctx.lineWidth = 12;
          ctx.beginPath();
          for (let x = 0; x <= S; x += 4) {
            const y = S * (0.2 + i * 0.2) + Math.sin((x / S) * TAU * 2 + i) * 14;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      })
    );
    this.marbleMat = keep(
      new THREE.MeshStandardMaterial({
        color: this.marbleTex ? 0xffffff : 0x7fd0ff,
        map: this.marbleTex,
        emissive: 0x2244cc,
        emissiveIntensity: 0.45,
        roughness: 0.12,
        metalness: 0.25,
      })
    );

    // --- goo puddle (unit radius, flat, wobbly edge) ---
    const goo = new THREE.CircleGeometry(1, 22);
    const gp = goo.attributes.position;
    for (let i = 1; i < gp.count; i++) {
      const a = Math.atan2(gp.getY(i), gp.getX(i));
      const k = 1 + 0.16 * Math.sin(a * 3 + 0.6) + 0.1 * Math.sin(a * 7 + 2.0);
      gp.setXY(i, gp.getX(i) * k, gp.getY(i) * k);
    }
    goo.rotateX(-Math.PI / 2);
    this.gooGeo = keep(goo);
    // Oil Slick: glossy black with a rainbow film on top (the film is a texture; without a canvas, plain black)
    this.oilTex = keep(
      canvasTexture(256, (ctx, S) => {
        const c = S / 2;
        const g = ctx.createRadialGradient(c, c, 0, c, c, c);
        g.addColorStop(0, '#16161c');
        g.addColorStop(0.75, '#0b0b0f');
        g.addColorStop(1, '#020203');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, S, S);
        // thin-film colours: soft bands of shifting hue, swirled
        ctx.globalCompositeOperation = 'screen';
        const blobs = [[0.38, 0.42, 0.34, 0], [0.62, 0.58, 0.28, 120], [0.5, 0.3, 0.22, 230], [0.36, 0.66, 0.2, 300]];
        for (const [bx, by, br, h0] of blobs) {
          for (let k = 0; k < 7; k++) {
            ctx.strokeStyle = `hsla(${(h0 + k * 42) % 360},95%,60%,0.12)`;
            ctx.lineWidth = S * 0.028;
            ctx.beginPath();
            ctx.ellipse(bx * S, by * S, br * S * (1 - k * 0.11), br * S * (0.62 - k * 0.06), h0 * 0.01 + k * 0.25, 0, TAU);
            ctx.stroke();
          }
        }
        // a wet highlight
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = S * 0.025;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(c * 0.92, c * 0.9, S * 0.3, Math.PI * 1.1, Math.PI * 1.45);
        ctx.stroke();
      })
    );
    this.gooMat = keep(
      new THREE.MeshStandardMaterial({
        color: this.oilTex ? 0xffffff : 0x0c0c10,
        map: this.oilTex,
        roughness: 0.06,
        metalness: 0.55,
        envMapIntensity: 1.4,
        transparent: true,
        opacity: 0.96,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );

    // --- zap ring (unit radius) ---
    const ring = new THREE.RingGeometry(0.8, 1, 48);
    ring.rotateX(-Math.PI / 2);
    this.ringGeo = keep(ring);

    // --- shield: the Emerald Guard (shieldfx.js)
    this.shieldFx = new ShieldFx(this);
    // --- the Zap Ring's shock wave (zapfx.js)
    this.zapFx = new ZapFx(this);

    // --- tow beam (unit length along +Z, from the origin)
    const beam = new THREE.CylinderGeometry(0.09, 0.09, 1, 6, 1, true);
    beam.rotateX(Math.PI / 2);
    beam.translate(0, 0, 0.5);
    this.beamGeo = keep(beam);
    this.beamMat = keep(
      new THREE.MeshBasicMaterial({
        color: 0xe2d8ff,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    // the magnet: a red horseshoe lying on the roof, open end forward, with steel poles
    const shoe = new THREE.TorusGeometry(0.34, 0.11, 8, 18, Math.PI);
    shoe.rotateZ(Math.PI);
    shoe.rotateX(Math.PI / 2);
    this.shoeGeo = keep(shoe);
    const pole = new THREE.CylinderGeometry(0.115, 0.115, 0.24, 10);
    pole.rotateX(Math.PI / 2);
    pole.translate(0, 0, 0.12);
    this.poleGeo = keep(pole);
    this.shoeMat = keep(new THREE.MeshStandardMaterial({ color: 0xe0262a, emissive: 0x4a0606, roughness: 0.32, metalness: 0.25 }));
    this.poleMat = keep(new THREE.MeshStandardMaterial({ color: 0xe8eef5, emissive: 0x202830, roughness: 0.22, metalness: 0.85 }));
    // field lines: red and blue glows that flow from the pulled car to the magnet
    const fieldMat = (color) => keep(new THREE.SpriteMaterial({
      map: this.glowTex, color, transparent: true, opacity: this.glowTex ? 0.95 : 0, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.fieldMats = [fieldMat(0xff3b3b), fieldMat(0x3b8bff)];

    // --- storm cloud (three puffs sharing one sphere)
    this.cloudGeo = keep(new THREE.SphereGeometry(0.5, 10, 7));
    this.cloudMat = keep(new THREE.MeshStandardMaterial({ color: 0x5b6075, emissive: 0x23263a, roughness: 0.95 }));

    // --- pooled shock rings (zap ring, landing thumps, paw / power shockwaves): one material each for the fade
    this._ringFree = [];
    this._ringAll = [];

    // --- paper glider: one creased paper wing (root along Z at x = 0, tip toward +X)
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 1.05, 1.0, 0.16, -0.7, 0, 0, -0.85,
      0, 0, 1.05, 2.1, 0, -0.55, 1.0, 0.16, -0.7,
    ], 3));
    wing.computeVertexNormals();
    this.wingGeo = keep(wing);
    this.wingMat = keep(new THREE.MeshStandardMaterial({
      color: 0xfbfaf2, emissive: 0x6a6a66, emissiveIntensity: 0.6, roughness: 0.9, side: THREE.DoubleSide, flatShading: true,
    }));

    // --- jammer: flickering "static" rings over the victim's antenna
    this.jamMat = keep(new THREE.MeshBasicMaterial({
      color: 0xff4dff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));

    this.paw = new BigPaw(this);
    this.thrown = new Throwables(this); // spin twins, firecrackers, boomerangs, tick bombs, water balloons
    this.specials = new Specials(this); // snow globe, warp tunnel
    for (let i = 0; i < race.states.length; i++) this._initState(race.states[i]);
  }

  /** the thrown things in flight (throwables.js) */
  get shots() { return this.thrown.shots; }

  /** this machine runs this car's physics (its own car on a client; everything but remote humans on the host) */
  _local(st) {
    const r = this.race;
    return this.replica ? st === r._pst : !st.pup;
  }

  /** the per-car fields of the newer items (the race's _addCar does not know them) */
  _initState(st) {
    st.jamTime = 0; st.jamAcc = 0; st.jamMesh = null;
    st.squashTime = 0; st.squashVis = 0; st.squashVel = 0;
    st.jumboTime = 0; st.growVis = 1; st.jumboAcc = 0;
    st.glideWings = false; st.glide = 0; st.glideT = 0; st.glideLeft = 0; st.wingVis = 0; st.wingMesh = null; st.wingAcc = 0; st.glideCopy = false;
    st.sclX = 1; st.sclY = 1; st.massOut = 1; st.sizeOut = 1;
    if (st.powMass === undefined) st.powMass = 1;
    st.towLevel = 1; st.towAcc = 0; st.pogoHops = 0;
    st.bombTime = 0; st.bombPass = 0; st.bombBy = null; st.bombFrom = null; st.bombLevel = 1; st.bombTick = 0; st.bombMesh = null;
  }

  // ------------------------------------------------------------------ pooled rings
  _ringGet(color, opacity) {
    let r = this._ringFree.pop();
    if (!r) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.renderOrder = 9;
      r = { mesh, mat };
      this._ringAll.push(r);
    }
    r.mat.color.setHex(color);
    r.mat.opacity = opacity;
    this.race.root.add(r.mesh);
    return r;
  }

  _ringPut(r) {
    this.race.root.remove(r.mesh);
    this._ringFree.push(r);
  }

  /** visual only: a flat ring that grows to `radius` over `dur` s (landing thumps, paw and power shockwaves) */
  shockRing(x, y, z, radius, color = 0xffd76a, dur = T.pogo.ring) {
    const r = this._ringGet(color, 0.9);
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(0.1);
    this.rings.push({ mesh: r.mesh, mat: r.mat, ring: r, age: 0, radius, dur: dur > 0.05 ? dur : 0.05 });
  }

  // ------------------------------------------------------------------ use
  /** use item `id` for car state `st`. `level` 2 = upgraded (a second crate was collected while holding it). */
  use(st, id, level = 1) {
    const L = level >= 2 ? 2 : 1;
    switch (id) {
      case 'rocket': this._fireRocket(st, L); break;
      case 'turbo': this._turbo(st, L > 1 ? T.turbo.boost2 : T.turbo.boost); break;
      case 'glue': this._dropGoo(st, L); break;
      case 'pulse': this._pulse(st, L); break;
      case 'marble': this._rollMarble(st, L); break;
      case 'shield': this._shield(st, L > 1 ? T.shield.time2 : T.shield.time); break;
      case 'zaptow': this._tow(st, L); break;
      case 'shockcloud': this._storm(st, L); break;
      case 'pogo': this._pogo(st, L); break;
      case 'bigpaw': this._paw(st, L); break;
      case 'blocks': this._dropBlocks(st, L); break;
      case 'jumbo': this._jumbo(st, L); break;
      case 'glider': this._glider(st, L); break;
      case 'jammer': this._jam(st, L); break;
      case 'spintwins': case 'firecracker': case 'boomerang': case 'tickbomb': case 'balloon': this.thrown.use(st, id, L); break;
      case 'volley': this._volley(st, L); break;
      case 'hunter': this._hunter(st, L); break;
      case 'snowglobe': case 'warp': this.specials.use(st, id, L); break;
      default: return false;
    }
    return true;
  }

  _turbo(st, time = T.turbo.boost) {
    const car = st.car;
    if (typeof car.addBoost === 'function') car.addBoost(time); // a nitro on a nitro: the next level
    else car.boostTime = Math.max(car.boostTime || 0, time);
    st.wasBoosting = true;
    // remote human: the owner simulates the car, so the boost itself travels as an effect message
    if (st.pup && this.race._net) this.race._net.effect(st, 'turbo', 0, 0, 0, 0, 0, time);
    this.race._boostBurst(st);
    this.race._emit('boost', car);
  }

  _shield(st, time = T.shield.time, quiet = false) {
    st.shieldTime = time;
    this.shieldFx.attach(st);
    if (quiet) return;
    const p = st.car.pos;
    this.race.fx.burst(p.x, p.y + 0.6, p.z, 16, 5, 0.45, 0.5, 0.1, 0.2, 1.0, 0.6, 0.9, 0, 2, 0.5, this.race.random);
  }

  _fireRocket(st, level = 1) {
    const race = this.race, car = st.car, R = T.rocket;
    const h = car.heading, n = level >= 2 ? 3 : 1;
    const speed = Math.max(52, Math.max(0, car.speed || 0) + 30);
    // level 2: a fan of three, each after a different car when there is one (else it follows the road)
    const t1 = race._targetAhead(st, 0.35);
    const t2 = n > 1 && t1 ? this._aheadExcept(st, 0.35, t1, null) : null;
    const t3 = n > 1 && t2 ? this._aheadExcept(st, 0.35, t1, t2) : null;
    for (let k = 0; k < n; k++) {
      const off = k === 0 ? 0 : k === 1 ? 1 : -1; // centre, left, right
      const a = h + off * R.fan, dx = Math.sin(a), dz = Math.cos(a);
      const r = this._spawnRocket(++race._nextId, car.pos.x + dx * 1.9 + Math.cos(h) * off * 0.7, car.pos.y + 0.75,
        car.pos.z + dz * 1.9 - Math.sin(h) * off * 0.7, a, speed);
      r.owner = st;
      r.target = k === 0 ? t1 : k === 1 ? t2 : t3;
      r.multi = n > 1;
      r.t = car.trackT;
    }
    this._launchFx(car, n);
  }

  /** Rocket Volley: a wide fan of little rockets, each after a different car ahead (the rest follow the road) */
  _volley(st, level = 1) {
    const race = this.race, car = st.car, V = T.volley, h = car.heading;
    const n = level >= 2 ? V.count2 : V.count;
    const speed = Math.max(54, Math.max(0, car.speed || 0) + 28);
    const targets = [];
    for (let k = 0; k < n; k++) {
      const o = this._aheadNotIn(st, V.reach, targets);
      if (!o) break;
      targets.push(o);
    }
    // middle rocket first, then outwards: the nearest car gets the middle one, each car at least one of its own
    const order = [];
    for (let k = 0; k < n; k++) order.push(k);
    order.sort((i, j) => Math.abs(i - (n - 1) / 2) - Math.abs(j - (n - 1) / 2));
    for (let j = 0; j < n; j++) {
      const k = order[j], off = k - (n - 1) / 2, a = h + off * V.fan, dx = Math.sin(a), dz = Math.cos(a);
      const r = this._spawnRocket(++race._nextId, car.pos.x + dx * 1.8 + Math.cos(h) * off * 0.45, car.pos.y + 0.8 + Math.abs(off) * 0.12,
        car.pos.z + dz * 1.8 - Math.sin(h) * off * 0.45, a, speed + Math.abs(off) * 2);
      r.owner = st;
      r.target = targets.length ? targets[j % targets.length] : null;
      r.multi = true;
      r.t = car.trackT;
      this._rocketLook(r, 'volley');
    }
    this._launchFx(car, 2);
  }

  /** the nearest car ahead within `maxFrac` of a lap that is not in `list` */
  _aheadNotIn(st, maxFrac, list) {
    const S = this.race.states;
    let best = null, bd = maxFrac;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || list.indexOf(o) >= 0 || gone(o) || o.mirageTime > 0) continue;
      const d = this.race.gapAhead(st, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  /** the car a Leader Hunter goes for: the leader, or (when `st` leads) the car in second */
  _hunterTarget(st) {
    const S = this.race.states;
    let best = null;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || gone(o)) continue;
      if (!best || o.position < best.position) best = o;
    }
    return best;
  }

  /** Leader Hunter: one big rocket that climbs over the pack and flies to the leader, wherever they are */
  _hunter(st, level = 1) {
    const race = this.race, car = st.car, H = T.hunter, h = car.heading;
    const r = this._spawnRocket(++race._nextId, car.pos.x + Math.sin(h) * 1.6, car.pos.y + 1.4, car.pos.z + Math.cos(h) * 1.6, h, H.speed);
    r.owner = st;
    r.hunter = true;
    r.level = level;
    r.life = H.life;
    r.t = car.trackT;
    r.target = this._hunterTarget(st);
    this._rocketLook(r, 'hunter');
    if (r.target) {
      r.lock = this._ringGet(0xff2a3a, 0.85); // a red lock ring under the target until it lands
      race._emit('hunted', r.target.car, car);
    }
    this._launchFx(car, 3);
    this.shockRing(car.pos.x, car.pos.y + 0.1, car.pos.z, 4, 0xff5a3a, 0.35);
  }

  /** the volley's little rockets and the hunter's big red one */
  _rocketLook(r, kind) {
    if (!r || !kind) return;
    r.item = kind;
    if (kind === 'hunter') {
      r.hunter = true;
      r.mesh.scale.setScalar(T.hunter.scale);
      const halo = new THREE.Sprite(this.hunterGlow);
      halo.scale.set(3.4, 3.4, 1);
      halo.position.z = 0.4;
      r.mesh.add(halo);
      r.halo = halo;
    } else r.mesh.scale.setScalar(T.volley.scale);
  }

  /** the hunter lands: a huge blast, a fire ring and a column of smoke */
  _hunterBlast(x, y, z) {
    this._explode(x, y, z, true);
    const fx = this.race.fx, sm = this.race.smoke;
    fx.burst(x, y + 1, z, 40, 24, 0.8, 1.4, 0.2, 1, 0.35, 0.12, 1, 10, 1.4, 0.7, mr);
    fx.burst(x, y + 0.5, z, 24, 8, 0.5, 3.2, 0.8, 1, 0.95, 0.7, 1, 0, 4, 0.5, mr);
    sm.burst(x, y + 2, z, 14, 3, 2.2, 2.2, 6, 0.2, 0.18, 0.18, 0.6, -3, 1, 1, mr);
    this.shockRing(x, y + 0.15, z, 13, 0xff3a2a, 0.55);
    this.shockRing(x, y + 0.2, z, 9, 0xffd76a, 0.4);
    this.race._emit('explode', new THREE.Vector3(x, y, z), 'hunter');
  }

  /** launch flash and a puff of smoke off the roof */
  _launchFx(car, n = 1) {
    const fx = this.race.fx, sm = this.race.smoke, h = car.heading, dx = Math.sin(h), dz = Math.cos(h);
    const x = car.pos.x + dx * 1.6, y = car.pos.y + 0.8, z = car.pos.z + dz * 1.6;
    fx.burst(x, y, z, 14 + n * 4, 9, 0.22, 1.1, 0.2, 1, 0.92, 0.6, 1, 0, 4, 0.6, mr);           // hot flash
    fx.burst(x, y, z, 10, 14, 0.25, 0.3, 0.05, 1, 0.75, 0.3, 1, 4, 2, 0.25, mr);                  // sparks
    sm.burst(x - dx * 1.4, y, z - dz * 1.4, 6 + n * 2, 3, 0.9, 0.7, 2.4, 0.75, 0.75, 0.78, 0.55, -1, 1.6, 0.6, mr); // smoke puff
  }

  /** nearest car ahead within `maxFrac` of a lap that is neither `a` nor `b` */
  _aheadExcept(st, maxFrac, a, b) {
    const S = this.race.states;
    let best = null, bd = maxFrac;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o === a || o === b || o.eliminated || o.mirageTime > 0) continue;
      const d = this.race.gapAhead(st, o);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  _spawnRocket(id, x, y, z, ang, speed) {
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(this.rocketGeo.body, this.rocketMat.body),
      new THREE.Mesh(this.rocketGeo.nose, this.rocketMat.nose),
      new THREE.Mesh(this.rocketGeo.stick, this.rocketMat.stick),
      new THREE.Mesh(this.rocketGeo.fin, this.rocketMat.nose)
    );
    const glow = new THREE.Sprite(this.glowMat);
    glow.scale.set(2.3, 2.3, 1);
    glow.position.z = -0.65;
    const core = new THREE.Sprite(this.coreMat);
    core.scale.set(0.9, 0.9, 1);
    core.position.z = -0.6;
    g.add(glow, core);
    const r = {
      id, owner: null, target: null, mesh: g, glow,
      pos: new THREE.Vector3(x, y, z),
      ang, speed,
      life: T.rocket.life,
      t: undefined,
      age: 0, acc: 0, py: y,
      item: '', hunter: false, level: 1, lock: null, halo: null, multi: false,
      net: null, // replica: last host sample [id, x, y, z, ang, speed, look]
      nt: 0,     //          and its host time stamp
    };
    g.position.copy(r.pos);
    g.rotation.y = ang;
    g.scale.setScalar(1.3);
    this.race.root.add(g);
    this.rockets.push(r);
    return r;
  }

  _rollMarble(st, level = 1) {
    const race = this.race, car = st.car, M = T.marble;
    const h = car.heading, n = level >= 2 ? 2 : 1;
    const speed = Math.max(M.speed, Math.max(0, car.speed || 0) + 16);
    for (let k = 0; k < n; k++) {
      const off = n === 1 ? 0 : k ? 1 : -1; // level 2: a pair, side by side, rolling slightly apart
      const a = h + off * M.fan, dx = Math.sin(a), dz = Math.cos(a);
      const m = this._spawnMarble(++race._nextId, car.pos.x + Math.sin(h) * 2.2 + Math.cos(h) * off * M.spread, car.pos.y + M.radius,
        car.pos.z + Math.cos(h) * 2.2 - Math.sin(h) * off * M.spread, dx, dz, speed);
      m.owner = st;
      m.t = car.trackT;
    }
  }

  _spawnMarble(id, x, y, z, dx, dz, speed) {
    const mesh = new THREE.Mesh(this.marbleGeo, this.marbleMat);
    mesh.castShadow = true;
    const m = {
      id, owner: null, mesh,
      pos: new THREE.Vector3(x, y, z),
      dx, dz, speed,
      life: T.marble.life,
      t: undefined,
      age: 0, acc: 0,
      net: null, nt: 0,
    };
    mesh.position.copy(m.pos);
    this.race.root.add(mesh);
    this.marbles.push(m);
    return m;
  }

  _dropGoo(st, level = 1) {
    const race = this.race, car = st.car, G = T.glue, track = race.track;
    const h = car.heading;
    const x = car.pos.x - Math.sin(h) * 2.6, z = car.pos.z - Math.cos(h) * 2.6;
    _v.set(x, car.pos.y, z);
    const pr = track.project(_v, car.trackT);
    const y = pr && Number.isFinite(pr.y) ? pr.y : car.pos.y;
    const pt = pr && Number.isFinite(pr.t) ? pr.t : car.trackT;
    const lat = pr && Number.isFinite(pr.lateral) ? pr.lateral : 0, hw = pr && pr.halfWidth > 0 ? pr.halfWidth : 8;
    this._spawnPuddle(++race._nextId, x, y, z).owner = st;
    if (level < 2) return;
    // level 2: two more, either side across the road (kept off the barriers)
    let rx = Math.cos(h), rz = -Math.sin(h);
    const sp = track.sample(pt, undefined, pr ? pr.branch : undefined);
    if (sp && sp.right) { rx = sp.right.x; rz = sp.right.z; }
    const lim = hw - G.radius * 0.7;
    for (let side = -1; side <= 1; side += 2) {
      let off = side * G.spread;
      if (lat + off > lim) off = lim - lat;
      else if (lat + off < -lim) off = -lim - lat;
      if (off * side < G.radius * 0.8) continue; // no room on that side
      const px = x + rx * off, pz = z + rz * off;
      const q = track.project(_v.set(px, y, pz), pt);
      this._spawnPuddle(++race._nextId, px, q && Number.isFinite(q.y) ? q.y : y, pz).owner = st;
    }
  }

  _spawnPuddle(id, x, y, z) {
    const race = this.race;
    const mesh = new THREE.Mesh(this.gooGeo, this.gooMat);
    mesh.position.set(x, y + 0.07, z);
    mesh.rotation.y = race.random() * TAU;
    mesh.scale.setScalar(0.01);
    mesh.renderOrder = 2;
    race.root.add(mesh);
    const p = { id, owner: null, mesh, x, y, z, life: this.replica ? Infinity : T.glue.life, age: 0, radius: T.glue.radius, dying: 0 };
    this.puddles.push(p);
    race.fx.burst(x, y + 0.3, z, 10, 4, 0.4, 0.5, 0.15, 0.04, 0.04, 0.06, 0.95, 12, 1, 0.6, race.random); // black splash
    return p;
  }

  _pulse(st, level = 1) {
    const race = this.race;
    // a soft halo just behind the front; the lightning itself is zapfx.js
    const r = this._ringGet(0x5aa8ff, 0.6);
    r.mesh.scale.setScalar(0.1);
    this.pulses.push({
      owner: st, mesh: r.mesh, mat: r.mat, ring: r, age: 0, hit: new Uint8Array(race.states.length),
      radius: level >= 2 ? T.pulse.radius2 : T.pulse.radius, fx: this.zapFx.start(st.car.pos),
    });
    // (this burst draws on the race's own random, as it always has: the race stays the same from the same seed)
    const p = st.car.pos;
    race.fx.burst(p.x, p.y + 0.5, p.z, 40, 22, 0.4, 0.55, 0.1, 0.6, 0.85, 1.0, 1, 0, 3, 0.15, race.random);
  }

  // ------------------------------------------------------------ tow beam
  /** nearest car ahead on the road within the beam's range (lapped cars count), or null */
  _towTarget(st, range = T.zaptow.range, skip = null) {
    const race = this.race, S = race.states;
    const len = race.track.length || 500;
    const p = st.car.pos, far = range + 10;
    let best = null, bd = range / len;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o === skip || o.finished || o.mirageTime > 0) continue;
      const d = race.gapAhead(st, o);
      if (d >= bd) continue;
      const dx = o.car.pos.x - p.x, dz = o.car.pos.z - p.z;
      if (dx * dx + dz * dz > far * far) continue;
      bd = d; best = o;
    }
    return best;
  }

  _tow(st, level = 1) {
    const race = this.race, Z = T.zaptow, p = st.car.pos;
    const tg = this._towTarget(st);
    if (!tg) {
      // nobody in reach: the magnet fizzles into a small kick so the item is not a dud
      race.fx.burst(p.x, p.y + 0.6, p.z, 14, 6, 0.4, 0.4, 0.08, 1.0, 0.45, 0.85, 0.9, 0, 2, 0.5, race.random);
      this._turbo(st, Z.fizzleBoost);
      return;
    }
    if (race._slowHit(tg, 'zaptow', Z.time, level >= 2 ? Z.slow2 : Z.slow, false) === 2) return; // popped a shield instead
    this._latch(st, tg, Z.time);
    st.towLevel = level >= 2 ? 2 : 1; // level 2: a stronger reel (see _updateStatus) and a heavier drag
    race._emit('tow', st.car, tg.car, Z.time);
  }

  /** beam from `st` to `tg` for `time` seconds (also called on clients from the host's tow event) */
  _latch(st, tg, time) {
    if (!tg || tg === st || !(time > 0)) return;
    st.towTarget = tg;
    st.towLevel = 1;
    st.towTime = Math.min(T.zaptow.time, time);
    if (!st.towMesh) st.towMesh = this._magnetMesh();
    st.towMesh.visible = true;
    this._beam(st, 0);
    const a = st.car.pos, b = tg.car.pos, fx = this.race.fx, rnd = this.race.random;
    fx.burst(a.x, a.y + 0.6, a.z, 10, 5, 0.35, 0.4, 0.08, 1.0, 0.45, 0.85, 1, 0, 2, 0.5, rnd);
    fx.burst(b.x, b.y + 0.6, b.z, 10, 5, 0.35, 0.4, 0.08, 0.5, 0.75, 1.0, 1, 0, 2, 0.5, rnd);
  }

  _unlatch(st) {
    st.towTarget = null;
    st.towTime = 0;
    st.towLevel = 1;
    if (st.towMesh) st.towMesh.visible = false;
  }

  /** the magnet's look: horseshoe + poles, a faint core beam and two strands of field-line glows */
  _magnetMesh() {
    const g = new THREE.Group();
    g.frustumCulled = false;
    const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
    beam.renderOrder = 9;
    beam.frustumCulled = false;
    const shoe = new THREE.Group();
    const body = new THREE.Mesh(this.shoeGeo, this.shoeMat);
    const p1 = new THREE.Mesh(this.poleGeo, this.poleMat), p2 = new THREE.Mesh(this.poleGeo, this.poleMat);
    p1.position.x = 0.34; p2.position.x = -0.34;
    body.castShadow = true;
    shoe.add(body, p1, p2);
    shoe.scale.setScalar(1.6);
    shoe.rotation.order = 'YXZ'; // yaw, then the tilt that shows its face to the chase camera
    g.add(beam, shoe);
    const dots = [];
    for (let k = 0; k < 20; k++) {
      const sp = new THREE.Sprite(this.fieldMats[k & 1]);
      sp.renderOrder = 10;
      sp.frustumCulled = false;
      g.add(sp);
      dots.push(sp);
    }
    g.userData = { beam, shoe, dots };
    this.race.root.add(g);
    return g;
  }

  _beam(st, time) {
    const m = st.towMesh, car = st.car, a = car.pos, b = st.towTarget.car.pos;
    const u = m.userData, h = car.heading, sh = Math.sin(h), ch = Math.cos(h), sy = st.sclY || 1;
    // the magnet rides on the roof and turns to face the car it pulls
    const mx = a.x + sh * 0.1, my = a.y + 1.35 * sy, mz = a.z + ch * 0.1;
    const dx = b.x - mx, dy = b.y + 0.6 - my, dz = b.z - mz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(d > 0.2)) { m.visible = false; return d; }
    m.visible = true;
    u.shoe.position.set(mx, my + Math.sin(time * 9) * 0.04, mz);
    u.shoe.rotation.set(0.7, Math.atan2(dx, dz), Math.sin(time * 31) * 0.06);
    const ax = mx + (dx / d) * 0.6, ay = my + (dy / d) * 0.6, az = mz + (dz / d) * 0.6; // from the poles
    u.beam.position.set(ax, ay, az);
    u.beam.lookAt(b.x, b.y + 0.6, b.z);
    const w = 1 + 0.35 * Math.sin(time * 43 + st.index), L = Math.max(0.1, d - 0.6);
    u.beam.scale.set(w, w, L);
    // field lines: two strands twisting round the beam, the glows flowing towards the magnet
    const fx = dx / d, fy = dy / d, fz = dz / d;
    let rx = fz, rz = -fx; // a side vector (level) ...
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy; // ... and the one at right angles to both
    const dots = u.dots, n = dots.length >> 1, flow = time * 1.3;
    for (let k = 0; k < dots.length; k++) {
      const strand = k & 1, i = k >> 1;
      let t = 1 - (((i / n) + flow) % 1); // 1 at the pulled car, 0 at the magnet
      const bulge = Math.sin(t * Math.PI) * (0.55 + 0.25 * Math.min(1, L / 12));
      const th = t * TAU * 1.6 - time * 7 + strand * Math.PI;
      const c = Math.cos(th) * bulge, s2 = Math.sin(th) * bulge;
      dots[k].position.set(ax + fx * L * t + rx * c + ux * s2, ay + fy * L * t + uy * s2, az + fz * L * t + rz * c + uz * s2);
      const sz = 0.28 + 0.22 * Math.sin(t * Math.PI);
      dots[k].scale.set(sz, sz, 1);
    }
    return d;
  }

  // -------------------------------------------------------------- storm
  _storm(st, level = 1) {
    const race = this.race, S = race.states, Z = T.shockcloud;
    const slow = level >= 2 ? Z.slow2 : Z.slow;
    this._stormFx(st);
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || o.finished || o.position >= st.position) continue; // only the cars in front
      race._slowHit(o, 'shockcloud', Z.time, slow, true);
    }
  }

  _stormFx(st) {
    const p = st.car.pos, race = this.race;
    race.smoke.burst(p.x, p.y + 1.2, p.z, 10, 3, 0.9, 0.8, 2.4, 0.4, 0.42, 0.55, 0.5, -3, 1.5, 0.9, race.random);
    race.fx.burst(p.x, p.y + 1.4, p.z, 18, 9, 0.4, 0.4, 0.06, 1.0, 0.95, 0.4, 1, 0, 2, 0.9, race.random);
  }

  /** shrink visual (mesh scale + cloud) for `time` seconds; the speed cap is st.slowTime / st.slowFactor */
  _shrink(st, time) {
    st.shrinkTime = Math.min(T.shockcloud.time, time);
    if (!st.cloudMesh) {
      const g = new THREE.Group();
      const a = new THREE.Mesh(this.cloudGeo, this.cloudMat);
      const b = new THREE.Mesh(this.cloudGeo, this.cloudMat);
      const c = new THREE.Mesh(this.cloudGeo, this.cloudMat);
      a.scale.set(1.5, 0.8, 1.1);
      b.position.set(0.55, 0.12, 0.1); b.scale.set(1.0, 0.75, 0.9);
      c.position.set(-0.55, 0.08, -0.1); c.scale.set(1.1, 0.7, 0.9);
      g.add(a, b, c);
      st.cloudMesh = g;
      this.race.root.add(g);
    }
    st.cloudMesh.visible = true;
  }

  // --------------------------------------------------------------- pogo
  _pogo(st, level = 1) {
    const race = this.race, car = st.car, P = T.pogo;
    if (st.pup && race._net) race._net.effect(st, 'pogo', 0, P.launch, 0, 0, 0, 0, 0, 0, P.kick); // the owner hops
    else {
      car.launch(level >= 2 ? P.launch2 : P.launch);
      car.applyImpulse(_v.set(Math.sin(car.heading) * P.kick, 0, Math.cos(car.heading) * P.kick));
      st.pogoHops = level >= 2 ? 1 : 0; // level 2: one more hop straight off the landing
    }
    this._pogoArm(st);
  }

  /** take-off puff + watch this car for its landing (host and clients) */
  _pogoArm(st) {
    const p = st.car.pos, race = this.race;
    st.pogo = 1;
    st.pogoT = 0;
    race.fx.burst(p.x, p.y + 0.2, p.z, 16, 7, 0.35, 0.45, 0.08, 1.0, 0.8, 0.3, 1, 14, 1, 0.2, race.random);
    race.smoke.burst(p.x, p.y + 0.2, p.z, 6, 3, 0.6, 0.6, 1.8, 0.85, 0.85, 0.85, 0.35, 0, 1.5, 0.2, race.random);
  }

  _pogoLand(st) {
    const race = this.race, S = race.states, P = T.pogo, p = st.car.pos;
    this.shockRing(p.x, p.y + 0.2, p.z, P.radius, 0xffd76a, P.ring);
    race.smoke.burst(p.x, p.y + 0.2, p.z, 10, 5, 0.7, 0.6, 2.0, 0.8, 0.8, 0.8, 0.4, 0, 2, 0.15, race.random);
    race._emit('land', st.car, 'pogo');
    if (this.replica) return; // hits are decided by the host
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st) continue;
      const cp = o.car.pos, cx = cp.x - p.x, cz = cp.z - p.z;
      const d = Math.hypot(cx, cz);
      if (d < P.radius + (o.car.radius || 1) && Math.abs(cp.y - p.y) < 2) {
        const inv = d > 1e-3 ? 1 / d : 0;
        race._hit(o, 'pogo', 0, P.hop, cx * inv * P.nudge, cz * inv * P.nudge); // a shove, no spin
      }
    }
  }

  /**
   * per-car status: slow / shrink / jumbo / squash timers + the car's visual scale (composed HERE and nowhere
   * else), mass / size inputs, cloud, tow beam, pogo landing watch, jammer, glider
   */
  _updateStatus(dt, time) {
    const race = this.race, S = race.states, fx = race.fx, rnd = race.random;
    const Z = T.zaptow, small = T.shockcloud.scale, J = T.jumbo;
    const kS = 1 - Math.exp(-13.4 * dt); // (what 12 * dt was per 1/60 s frame, at any step size)
    for (let j = 0; j < S.length; j++) {
      const st = S[j], car = st.car, p = car.pos;
      if (st.jumboTime === undefined) this._initState(st);
      if (st.slowTime > 0) st.slowTime -= dt;
      if (st.slowImmune > 0) st.slowImmune -= dt;

      // --- size: shrink (storm) x grow (jumbo) x squash (paw)
      let want = 1;
      if (st.shrinkTime > 0) {
        st.shrinkTime -= dt;
        if (st.shrinkTime > 0) want = small;
      }
      if (st.scaleVis !== want) {
        st.scaleVis += (want - st.scaleVis) * kS;
        if (Math.abs(want - st.scaleVis) < 0.004) st.scaleVis = want;
      }
      let grow = 1;
      if (st.jumboTime > 0) {
        st.jumboTime -= dt;
        if (st.jumboTime > 0) { grow = J.scale; this._jumboStep(st, dt); }
        else this._jumboEnd(st);
      }
      if (st.growVis !== grow) {
        st.growVis += (grow - st.growVis) * (1 - Math.exp(-10 * dt));
        if (Math.abs(grow - st.growVis) < 0.006) st.growVis = grow;
      }
      let q = st.squashVis;
      if (st.squashTime > 0) {
        st.squashTime -= dt;
        if (st.squashTime > 0) { // pressed flat
          q += (1 - q) * (1 - Math.exp(-40 * dt));
          if (q > 0.997) q = 1;
          st.squashVel = 0;
        } else { st.squashTime = 0; st.squashVel = -3; this._unsquashFx(st); }
      } else if (q !== 0 || st.squashVel !== 0) { // springs back with a wobble
        st.squashVel += (-320 * q - 14 * st.squashVel) * dt;
        q += st.squashVel * dt;
        if (q < -0.35) q = -0.35;
        if (Math.abs(q) < 0.004 && Math.abs(st.squashVel) < 0.08) { q = 0; st.squashVel = 0; }
      }
      st.squashVis = q;
      // a power asks for a size of its own (Sugar Rush shrinks the kart)
      const pw = st.powScale > 0 ? st.powScale : 1;
      if (!(st.powScaleVis > 0)) st.powScaleVis = 1;
      if (st.powScaleVis !== pw) {
        st.powScaleVis += (pw - st.powScaleVis) * (1 - Math.exp(-10 * dt));
        if (Math.abs(pw - st.powScaleVis) < 0.006) st.powScaleVis = pw;
      }
      const s0 = st.scaleVis * st.growVis * st.powScaleVis;
      const sx = s0 * (1 + 0.3 * q), sy = s0 * (1 - 0.72 * q);
      if (sx !== st.sclX || sy !== st.sclY) {
        st.sclX = sx; st.sclY = sy;
        if (car.mesh) car.mesh.scale.set(sx, sy, sx);
      }
      // --- mass / collision size (jumbo here; the bulldozer power asks through st.powMass)
      const pm = st.powMass > 1 ? st.powMass : 1;
      const mass = st.jumboTime > 0 && J.mass > pm ? J.mass : pm;
      if (mass !== st.massOut) { st.massOut = mass; car.massMul = mass; }
      const size = st.jumboTime > 0 ? J.scale : 1;
      if (size !== st.sizeOut) { st.sizeOut = size; car.sizeMul = size; }

      const cl = st.cloudMesh;
      if (cl) {
        if (st.shrinkTime > 0) {
          cl.visible = true;
          cl.position.set(p.x, p.y + 1.55 + 0.08 * Math.sin(time * 6 + j), p.z);
          cl.rotation.y = time * 0.8 + j;
          st.cloudAcc += dt * 16;
          while (st.cloudAcc >= 1) { // little lightning sparks raining on the car
            st.cloudAcc -= 1;
            fx.emit(p.x + (rnd() - 0.5) * 1.2, p.y + 1.4, p.z + (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 2, -3 - rnd() * 4, (rnd() - 0.5) * 2,
              0.22, 0.3, 0.05, 1.0, 0.95, 0.35, 1, 0, 0);
          }
        } else if (cl.visible) cl.visible = false;
      }

      // --- tow beam
      const tg = st.towTarget;
      if (tg) {
        st.towTime -= dt;
        let d = 0;
        if (st.towTime > 0) d = this._beam(st, time);
        // the host decides when the beam snaps (too far / somebody finished); clients follow its state
        if (!(st.towTime > 0) || (!this.replica && (d > Z.snap || tg.finished || st.finished))) this._unlatch(st);
        else {
          const q2 = tg.car.pos;
          if (st.towLevel > 1 && !this.replica && !st.pup && !(car.spinTime > 0)) {
            // level 2: a stronger reel. The race applies `pull` up to `top`; this adds the difference up to `top2`
            const dx = q2.x - p.x, dz = q2.z - p.z, hd = Math.hypot(dx, dz);
            if (hd > 3.5) {
              const nx = dx / hd, nz = dz / hd, v = car.vel;
              const along = v.x * nx + v.z * nz, cap = ((car.def && car.def.topSpeed) || 35) * Z.top2;
              if (along < cap) {
                const add = Math.min((Z.pull2 - Z.pull) * dt, cap - along);
                v.x += nx * add; v.z += nz * add;
                car.speed += add * (nx * Math.sin(car.heading) + nz * Math.cos(car.heading));
              }
            }
          }
          st.towAcc += dt * 30;
          if (st.towAcc > 4) st.towAcc = 4;
          while (st.towAcc >= 1) {
            st.towAcc -= 1;
            const u = rnd();
            fx.emit(p.x + (q2.x - p.x) * u, p.y + 0.55 + (q2.y - p.y) * u, p.z + (q2.z - p.z) * u, (rnd() - 0.5) * 3, rnd() * 2, (rnd() - 0.5) * 3,
              0.2, 0.3, 0.05, u < 0.5 ? 1.0 : 0.5, u < 0.5 ? 0.45 : 0.75, u < 0.5 ? 0.85 : 1.0, 1, 0, 0);
          }
        }
      }

      // --- pogo: wait for take-off, then for the landing
      if (st.pogo) {
        st.pogoT += dt;
        if (st.pogo === 1) { if (car.onGround === false) st.pogo = 2; }
        else if (car.onGround !== false && st.pogoT > 0.15) {
          st.pogo = 0;
          this._pogoLand(st);
          if (st.pogoHops > 0 && !this.replica && !st.pup && !(car.spinTime > 0)) {
            // level 2: bounce straight into a second hop
            const P2 = T.pogo;
            st.pogoHops--;
            car.launch(P2.launch2 * P2.rehop);
            car.applyImpulse(_v.set(Math.sin(car.heading) * P2.kick * 0.5, 0, Math.cos(car.heading) * P2.kick * 0.5));
            this._pogoArm(st);
          } else st.pogoHops = 0;
        }
        if (st.pogoT > 3) { st.pogo = 0; st.pogoHops = 0; }
      }

      if (st.jamTime > 0) this._jamStep(st, dt, time);
      if (st.glide || st.wingVis > 0) this._glideStep(st, dt, time);
    }

    // --- shock rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const k = Math.min(1, r.age / r.dur);
      const rad = r.radius * (1 - (1 - k) * (1 - k));
      r.mesh.scale.set(rad, 1, rad);
      r.mat.opacity = 0.9 * (1 - k * k);
      if (k >= 1) {
        this._ringPut(r.ring);
        this.rings.splice(i, 1);
      }
    }
  }

  // --------------------------------------------------------------- update
  update(dt, time) {
    if (this.replica) this._updateReplica(dt);
    else {
      this._updateRockets(dt);
      this._updateMarbles(dt);
    }
    this._updatePuddles(dt, time);
    this._updatePulses(dt);
    this._updateShields(dt, time);
    this._updateStatus(dt, time);
    this.paw.update(dt, time);
    this.thrown.update(dt, time);
    this.specials.update(dt, time);
  }

  // ------------------------------------------------------- replica (multiplayer client)
  /**
   * Feed the projectile lists of a host snapshot (each may be undefined = none):
   *   rockets [[id, x, y, z, ang, speed]], marbles [[id, x, y, z, dx, dz, speed]], puddles [[id, x, y, z]].
   * Ids are stable, so meshes are created / updated / removed to match. `stamp` = host time of the snapshot.
   */
  sync(rockets, marbles, puddles, stamp, shots) {
    if (!this.replica) return;
    this._syncList(this.rockets, rockets, 6, stamp, 0);
    this._syncList(this.marbles, marbles, 7, stamp, 1);
    this._syncList(this.puddles, puddles, 4, stamp, 2);
    this.thrown.sync(shots, stamp);
  }

  _syncList(list, data, len, stamp, kind) {
    const fx = this.race.fx, rnd = this.race.random;
    if (!Array.isArray(data)) data = [];
    for (let i = 0; i < list.length; i++) list[i]._seen = false;
    for (let k = 0; k < data.length && k < 64; k++) {
      const a = data[k];
      if (!Array.isArray(a) || a.length < len) continue;
      let good = true;
      for (let j = 0; j < len; j++) if (typeof a[j] !== 'number' || !Number.isFinite(a[j])) { good = false; break; }
      if (!good) continue;
      let o = null;
      for (let i = 0; i < list.length; i++) if (list[i].id === a[0]) { o = list[i]; break; }
      if (!o) {
        if (kind === 0) { o = this._spawnRocket(a[0], a[1], a[2], a[3], a[4], a[5]); this._rocketLook(o, a[6] === 1 ? 'hunter' : a[6] === 2 ? 'volley' : ''); }
        else if (kind === 1) o = this._spawnMarble(a[0], a[1], a[2], a[3], a[4], a[5], a[6]);
        else o = this._spawnPuddle(a[0], a[1], a[2], a[3]);
      }
      o._seen = true;
      o.net = a;
      o.nt = stamp;
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (o._seen) continue;
      if (kind === 2) { if (!o.dying) o.dying = 0.0001; continue; } // shrinks away in _updatePuddles
      if (kind === 0) { if (o.hunter) this._hunterBlast(o.pos.x, o.pos.y, o.pos.z); else this._explode(o.pos.x, o.pos.y, o.pos.z, o.item !== 'volley'); }
      else fx.burst(o.pos.x, o.pos.y, o.pos.z, 30, 12, 0.5, 0.6, 0.1, 0.6, 0.85, 1.0, 1, 12, 1, 0.6, rnd);
      this.race.root.remove(o.mesh);
      list.splice(i, 1);
    }
  }

  /** client-side motion of replicated projectiles: fly on locally, ease toward the extrapolated host state */
  _updateReplica(dt) {
    const race = this.race;
    const now = race._net ? race._net.wallNow : 0;
    const k = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i], n = r.net;
      r.age += dt;
      if (n) {
        let e = now - r.nt;
        e = e < 0 ? 0 : e > 0.5 ? 0.5 : e;
        r.ang += wrapAngle(n[4] - r.ang) * k;
        r.speed = n[5];
        const dx = Math.sin(r.ang), dz = Math.cos(r.ang);
        r.pos.x += dx * r.speed * dt;
        r.pos.z += dz * r.speed * dt;
        r.pos.x += (n[1] + Math.sin(n[4]) * n[5] * e - r.pos.x) * k;
        r.pos.z += (n[3] + Math.cos(n[4]) * n[5] * e - r.pos.z) * k;
        r.pos.y += (n[2] - r.pos.y) * k;
      }
      r.mesh.position.copy(r.pos);
      r.mesh.rotation.y = r.ang;
      r.mesh.rotation.z += dt * 9;
      this._rocketTrail(r, Math.sin(r.ang), Math.cos(r.ang), dt);
    }
    const R = T.marble.radius;
    for (let i = 0; i < this.marbles.length; i++) {
      const m = this.marbles[i], n = m.net;
      m.age += dt;
      if (n) {
        let e = now - m.nt;
        e = e < 0 ? 0 : e > 0.5 ? 0.5 : e;
        m.dx = n[4]; m.dz = n[5]; m.speed = n[6];
        m.pos.x += m.dx * m.speed * dt;
        m.pos.z += m.dz * m.speed * dt;
        m.pos.x += (n[1] + n[4] * n[6] * e - m.pos.x) * k;
        m.pos.z += (n[3] + n[5] * n[6] * e - m.pos.z) * k;
        m.pos.y += (n[2] - m.pos.y) * k;
      }
      m.mesh.position.copy(m.pos);
      _axis.set(m.dz, 0, -m.dx);
      if (_axis.lengthSq() > 1e-6) m.mesh.rotateOnWorldAxis(_axis.normalize(), (m.speed * dt) / R);
      this._marbleTrail(m, dt);
    }
  }

  // (trails are paced by time, not by update calls: the race is sub-stepped)
  _rocketTrail(r, dx, dz, dt) {
    const race = this.race, fx = race.fx, rnd = race.random;
    r.acc += dt * 60;
    if (r.acc > 6) r.acc = 6;
    while (r.acc >= 1) {
      r.acc -= 1;
      fx.emit(r.pos.x - dx * 0.7, r.pos.y, r.pos.z - dz * 0.7,
        -dx * 6 + (rnd() - 0.5) * 2, (rnd() - 0.5) * 2, -dz * 6 + (rnd() - 0.5) * 2,
        0.28, 0.6, 0.1, 1.0, 0.7 + rnd() * 0.3, 0.25, 1, 0, 0);
      if (rnd() < 0.5)
        race.smoke.emit(r.pos.x - dx, r.pos.y, r.pos.z - dz, 0, 0.8, 0, 0.6, 0.4, 1.4, 0.8, 0.8, 0.8, 0.3, 0, 1);
      // a white-hot core and a longer smoke ribbon (visual only)
      fx.emit(r.pos.x - dx * 0.6, r.pos.y, r.pos.z - dz * 0.6, -dx * 3, 0, -dz * 3, 0.14, 0.45, 0.12, 1, 0.97, 0.85, 1, 0, 0);
      if (mr() < 0.6)
        race.smoke.emit(r.pos.x - dx * 1.2, r.pos.y, r.pos.z - dz * 1.2, (mr() - 0.5) * 0.6, 0.5, (mr() - 0.5) * 0.6, 1.1, 0.35, 1.2, 0.86, 0.84, 0.82, 0.38, 0, 1.2);
    }
    if (r.glow) { const k = 2.1 + Math.sin(r.age * 60) * 0.35; r.glow.scale.set(k, k, 1); } // flicker
  }

  _marbleTrail(m, dt) {
    const fx = this.race.fx, rnd = this.race.random, R = T.marble.radius;
    m.acc += dt * 30;
    if (m.acc > 4) m.acc = 4;
    while (m.acc >= 1) {
      m.acc -= 1;
      fx.emit(m.pos.x, m.pos.y - R * 0.6, m.pos.z, (rnd() - 0.5) * 3, 1 + rnd() * 2, (rnd() - 0.5) * 3,
        0.35, 0.35, 0.05, 0.6, 0.85, 1.0, 0.9, 6, 0);
    }
  }

  _explode(x, y, z, big) {
    const fx = this.race.fx, sm = this.race.smoke, rnd = this.race.random;
    fx.burst(x, y, z, big ? 46 : 24, big ? 17 : 11, 0.55, 0.9, 0.15, 1.0, 0.62, 0.18, 1, 14, 1.2, 0.55, rnd);
    fx.burst(x, y, z, big ? 12 : 6, 5, 0.3, 2.6, 0.6, 1.0, 0.9, 0.6, 0.9, 0, 3, 0.5, rnd);
    sm.burst(x, y + 0.3, z, big ? 12 : 6, 4, 0.9, 1.0, 3.0, 0.55, 0.55, 0.55, 0.5, -1.5, 1.5, 0.7, rnd);
    if (!big) return;
    // the big one: a white flash, a fireball, hot debris, a dark smoke column and a shockwave on the ground
    fx.burst(x, y + 0.4, z, 6, 2, 0.16, 4.2, 1.5, 1, 1, 0.92, 1, 0, 6, 0.4, mr);
    fx.burst(x, y + 0.6, z, 18, 6, 0.6, 2.2, 0.5, 1, 0.45, 0.1, 1, -2, 3, 0.5, mr);
    fx.burst(x, y + 0.3, z, 16, 20, 0.9, 0.22, 0.08, 1, 0.8, 0.35, 1, 22, 0.6, 0.8, mr);
    sm.burst(x, y + 1, z, 8, 2.5, 1.6, 1.6, 4.2, 0.18, 0.17, 0.17, 0.55, -2.5, 1.2, 0.95, mr);
    this.shockRing(x, y + 0.15, z, 7, 0xffa040, 0.4);
    this.shockRing(x, y + 0.2, z, 4.5, 0xffffff, 0.25);
  }

  _updateRockets(dt) {
    const race = this.race, track = race.track, S = race.states, fx = race.fx, rnd = race.random;
    const len = track.length || 500;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.life -= dt;
      r.age += dt;
      let dead = r.life <= 0;
      let pr = track.project(r.pos, r.t);
      if (pr && Number.isFinite(pr.t)) { r.t = pr.t; r.branch = pr.branch; }
      else pr = null;

      // aim: target when close, otherwise follow the road (a target gone invisible is lost: Mirage)
      let ax = NaN, az = NaN, diving = false;
      if (r.hunter && (!r.target || gone(r.target))) r.target = this._hunterTarget(r.owner); // the leader crossed the line: the next one
      if (r.target && r.target.mirageTime > 0 && !r.hunter) r.target = null;
      const tg = r.target;
      if (r.hunter && tg) {
        // high over the road until close, then straight down onto them
        const tp = tg.car.pos, ddx = tp.x - r.pos.x, ddz = tp.z - r.pos.z;
        diving = ddx * ddx + ddz * ddz < T.hunter.dive * T.hunter.dive;
        if (diving || race.battle) { ax = tp.x; az = tp.z; }
      } else if (tg) {
        const tp = tg.car.pos;
        const ddx = tp.x - r.pos.x, ddz = tp.z - r.pos.z;
        if (race.battle || ddx * ddx + ddz * ddz < 34 * 34) { ax = tp.x; az = tp.z; }
      }
      if (ax !== ax && !race.battle) { // (an arena has no road to follow: there a rocket without a target flies straight)
        let lt = (r.t + 16 / len) % 1;
        if (lt < 0) lt += 1;
        const sp = track.sample(lt, undefined, r.branch);   // (along the road it is flying over: a branch, maybe)
        if (sp && sp.pos) { ax = sp.pos.x; az = sp.pos.z; }
      }
      if (ax === ax) {
        const want = Math.atan2(ax - r.pos.x, az - r.pos.z);
        const d = wrapAngle(want - r.ang);
        const mx = (r.hunter ? (diving ? T.hunter.turn * 1.6 : T.hunter.turn) : T.rocket.turn) * dt;
        r.ang += d > mx ? mx : d < -mx ? -mx : d;
      }
      const dx = Math.sin(r.ang), dz = Math.cos(r.ang);
      r.pos.x += dx * r.speed * dt;
      r.pos.z += dz * r.speed * dt;
      if (r.hunter) {
        // climbs out of the pack, cruises high, dives on the target
        const ground = pr && Number.isFinite(pr.y) ? pr.y : r.pos.y - T.hunter.alt;
        const want = diving && tg ? tg.car.pos.y + 0.6 : ground + T.hunter.alt * Math.min(1, r.age / 0.6);
        r.pos.y += (want - r.pos.y) * Math.min(1, dt * (diving ? 7 : 4.5));
        if (r.lock && tg) {
          const k = 2.3 + Math.sin(r.age * 14) * 0.35;
          r.lock.mesh.position.set(tg.car.pos.x, tg.car.pos.y + 0.12, tg.car.pos.z);
          r.lock.mesh.scale.setScalar(k);
          r.lock.mat.opacity = 0.55 + 0.35 * Math.sin(r.age * 20);
        }
        if (r.halo) { const k = 3.2 + Math.sin(r.age * 30) * 0.5; r.halo.scale.set(k, k, 1); }
      } else if (pr && Number.isFinite(pr.y)) r.pos.y += (pr.y + 0.75 - r.pos.y) * Math.min(1, dt * 10);
      r.mesh.position.copy(r.pos);
      r.mesh.rotation.y = r.ang;
      r.mesh.rotation.x = r.hunter ? Math.max(-0.9, Math.min(0.9, -(r.pos.y - r.py) / Math.max(1e-3, r.speed * dt))) * 0.8 : 0;
      r.py = r.pos.y;
      r.mesh.rotation.z += dt * 9;

      this._rocketTrail(r, dx, dz, dt);

      // walls / obstacles (the hunter flies over them)
      if (!r.hunter && pr && Math.abs(pr.lateral) > pr.halfWidth + 0.4) dead = true;
      const obs = r.hunter ? null : track.obstacles;
      if (obs && !dead) {
        for (let k = 0; k < obs.length; k++) {
          const o = obs[k], ox = o.x - r.pos.x, oz = o.z - r.pos.z, rr = o.radius + 0.3;
          if (ox * ox + oz * oz < rr * rr) { dead = true; break; }
        }
      }
      // cars
      let hitCar = false;
      if (!dead) {
        for (let k = 0; k < S.length; k++) {
          const st = S[k];
          if (st === r.owner) continue;
          if (r.hunter && st !== r.target) continue; // it only has eyes for its target
          // a rocket of a fan flies past a car one of its sisters has just hit, on to its own target
          if (r.multi && st !== r.target && st.hitImmune > 0 && !(st.shieldTime > 0)) continue;
          const cp = st.car.pos, cx = cp.x - r.pos.x, cz = cp.z - r.pos.z;
          const rr = (st.car.radius || 1) + (r.hunter ? 1.4 : 0.75);
          if (cx * cx + cz * cz < rr * rr && Math.abs(cp.y + 0.5 - r.pos.y) < (r.hunter ? 3.4 : 2.6)) {
            if (r.hunter) {
              const H = T.hunter;
              race._hit(st, 'hunter', H.spin, H.launch, dx * H.impulse, dz * H.impulse, 0, r.owner);
              const B = r.level >= 2 ? H.blast2 : H.blast;
              for (let q = 0; B > 0 && q < S.length; q++) { // level 2: the cars around the leader go up too
                const o = S[q];
                if (o === st || o === r.owner || gone(o)) continue;
                const ox = o.car.pos.x - st.car.pos.x, oz = o.car.pos.z - st.car.pos.z, od = Math.hypot(ox, oz);
                if (od < B) race._hit(o, 'hunter', 0.8, 5, (ox / (od || 1)) * 5, (oz / (od || 1)) * 5, 0, r.owner);
              }
            } else if (r.item === 'volley') {
              const V = T.volley;
              race._hit(st, 'volley', V.spin, V.launch, dx * V.impulse, dz * V.impulse, 0, r.owner);
            } else race._hit(st, 'rocket', T.rocket.spin, T.rocket.launch, dx * T.rocket.impulse, dz * T.rocket.impulse);
            dead = hitCar = true;
            break;
          }
        }
      }
      if (dead) {
        if (r.hunter) this._hunterBlast(r.pos.x, r.pos.y, r.pos.z);
        else this._explode(r.pos.x, r.pos.y, r.pos.z, r.item !== 'volley');
        if (!hitCar && !r.hunter) race._emit('explode', r.pos, 'rocket');
        if (r.lock) { this._ringPut(r.lock); r.lock = null; }
        race.root.remove(r.mesh);
        this.rockets.splice(i, 1);
      }
    }
  }

  _updateMarbles(dt) {
    const race = this.race, track = race.track, S = race.states, fx = race.fx, rnd = race.random;
    const R = T.marble.radius;
    for (let i = this.marbles.length - 1; i >= 0; i--) {
      const m = this.marbles[i];
      m.life -= dt;
      m.age += dt;
      let dead = m.life <= 0;

      m.pos.x += m.dx * m.speed * dt;
      m.pos.z += m.dz * m.speed * dt;
      const pr = track.project(m.pos, m.t);
      if (pr && Number.isFinite(pr.t)) {
        m.t = pr.t;
        const sp = track.sample(m.t, undefined, pr.branch);
        if (sp && sp.right && sp.tangent) {
          const rx = sp.right.x, rz = sp.right.z;
          const lim = Math.max(0.5, pr.halfWidth - R);
          if (Math.abs(pr.lateral) > lim) {
            const sgn = pr.lateral > 0 ? 1 : -1;
            const vn = m.dx * rx + m.dz * rz;
            if (vn * sgn > 0) {
              m.dx -= 2 * vn * rx;
              m.dz -= 2 * vn * rz;
              fx.burst(m.pos.x, m.pos.y, m.pos.z, 8, 7, 0.3, 0.4, 0.05, 0.7, 0.9, 1.0, 1, 10, 1, 0.5, rnd);
              race._emit('bounce', m.pos, 'marble');
            }
            const over = Math.abs(pr.lateral) - lim;
            m.pos.x -= rx * sgn * over;
            m.pos.z -= rz * sgn * over;
          }
          // gentle bias down the road so it never rolls back
          const k = 1.6 * dt;
          m.dx += sp.tangent.x * k;
          m.dz += sp.tangent.z * k;
          const l = Math.hypot(m.dx, m.dz) || 1;
          m.dx /= l;
          m.dz /= l;
        }
        if (Number.isFinite(pr.y)) m.pos.y += (pr.y + R - m.pos.y) * Math.min(1, dt * 14);
      }
      const obs = track.obstacles;
      if (obs) {
        for (let k = 0; k < obs.length; k++) {
          const o = obs[k];
          let nx = m.pos.x - o.x, nz = m.pos.z - o.z;
          const d = Math.hypot(nx, nz), rr = o.radius + R;
          if (d < rr && d > 1e-4) {
            nx /= d; nz /= d;
            const vn = m.dx * nx + m.dz * nz;
            if (vn < 0) { m.dx -= 2 * vn * nx; m.dz -= 2 * vn * nz; }
            m.pos.x = o.x + nx * rr;
            m.pos.z = o.z + nz * rr;
          }
        }
      }
      m.mesh.position.copy(m.pos);
      _axis.set(m.dz, 0, -m.dx);
      m.mesh.rotateOnWorldAxis(_axis, (m.speed * dt) / R);
      this._marbleTrail(m, dt);

      if (!dead) {
        for (let k = 0; k < S.length; k++) {
          const st = S[k];
          if (st === m.owner && m.age < 1.0) continue;
          const cp = st.car.pos, cx = cp.x - m.pos.x, cz = cp.z - m.pos.z;
          const rr = (st.car.radius || 1) + R;
          if (cx * cx + cz * cz < rr * rr && Math.abs(cp.y - (m.pos.y - R)) < 2.2) {
            const res = race._hit(st, 'marble', T.marble.spin, T.marble.launch, m.dx * T.marble.impulse, m.dz * T.marble.impulse);
            if (res) { dead = true; break; }
          }
        }
      }
      if (dead) {
        fx.burst(m.pos.x, m.pos.y, m.pos.z, 30, 12, 0.5, 0.6, 0.1, 0.6, 0.85, 1.0, 1, 12, 1, 0.6, rnd);
        race.root.remove(m.mesh);
        this.marbles.splice(i, 1);
      }
    }
  }

  _updatePuddles(dt, time) {
    const race = this.race, S = race.states;
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const p = this.puddles[i];
      p.age += dt;
      p.life -= dt;
      if (p.life <= 0 && !p.dying) p.dying = 0.0001;
      if (p.dying) {
        p.dying += dt;
        const k = Math.max(0, 1 - p.dying / 0.35);
        p.mesh.scale.setScalar(Math.max(0.001, p.radius * k));
        if (k <= 0) {
          race.root.remove(p.mesh);
          this.puddles.splice(i, 1);
        }
        continue;
      }
      const grow = Math.min(1, p.age / 0.25);
      const wob = 1 + 0.04 * Math.sin(time * 4 + i);
      p.mesh.scale.set(p.radius * grow * wob, 1, p.radius * grow * (2 - wob));
      if (this.replica) continue; // hits are decided by the host
      for (let k = 0; k < S.length; k++) {
        const st = S[k];
        if (st === p.owner && p.age < T.glue.arm) continue;
        const car = st.car;
        if (car.onGround === false) continue;
        const cx = car.pos.x - p.x, cz = car.pos.z - p.z;
        const rr = p.radius + 0.35;
        if (cx * cx + cz * cz < rr * rr && Math.abs(car.pos.y - p.y) < 1.5) {
          const res = race._hit(st, 'glue', T.glue.spin, 0, -car.vel.x * T.glue.slow, -car.vel.z * T.glue.slow, T.glue.slow);
          if (res) {
            race.fx.burst(p.x, p.y + 0.3, p.z, 18, 7, 0.5, 0.6, 0.15, 0.05, 0.05, 0.07, 1, 14, 1, 0.7, race.random); // oil spray
            p.dying = 0.0001;
            break;
          }
        }
      }
    }
  }

  _updatePulses(dt) {
    const race = this.race, S = race.states;
    const P = T.pulse;
    if (this.pulses.length) this.zapFx.tick(dt);
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      const k = Math.min(1, p.age / P.duration);
      const rad = p.radius * (1 - (1 - k) * (1 - k));
      const op = p.owner.car.pos;
      p.mesh.position.set(op.x, op.y + 0.45, op.z);
      p.mesh.scale.set(rad * 1.04, 1, rad * 1.04);
      p.mat.opacity = 0.6 * (1 - k * k);
      this.zapFx.update(p.fx, op, rad, k, dt);
      for (let j = 0; j < S.length && !this.replica; j++) {
        const st = S[j];
        if (st === p.owner || p.hit[j]) continue;
        const cp = st.car.pos;
        const cx = cp.x - op.x, cz = cp.z - op.z;
        const d = Math.hypot(cx, cz);
        if (d < rad + (st.car.radius || 1) && Math.abs(cp.y - op.y) < 4) {
          p.hit[j] = 1;
          const inv = d > 1e-3 ? 1 / d : 0;
          race._hit(st, 'pulse', P.spin, P.launch, cx * inv * P.impulse, cz * inv * P.impulse);
        }
      }
      if (k >= 1) {
        this._ringPut(p.ring);
        this.zapFx.end(p.fx);
        this.pulses.splice(i, 1);
      }
    }
  }

  _updateShields(dt, time) {
    const S = this.race.states;
    for (let j = 0; j < S.length; j++) {
      const st = S[j];
      if (st.shieldTime > 0) st.shieldTime -= dt;
      this.shieldFx.update(st, dt, time, j);
    }
  }

  // ================================================================== the five newer items
  /** the best placed car still racing that is not `st` */
  _bestOther(st) {
    const S = this.race.states;
    let best = null;
    for (let i = 0; i < S.length; i++) {
      const o = S[i];
      if (o === st || gone(o)) continue;
      if (!best || o.position < best.position) best = o;
    }
    return best;
  }

  // ---------------------------------------------------------------- big paw
  _paw(st, level = 1) {
    const race = this.race;
    let tg = typeof race.leader === 'function' ? race.leader() : null;
    if (!tg || tg === st || gone(tg)) tg = this._bestOther(st); // used by the leader: it goes for whoever is second
    if (!tg || !this.paw.strike(st, tg, level)) this._turbo(st, T.jammer.fizzleBoost); // nobody to swat
  }

  /** squash visual for `time` s (the speed cap is st.slowTime / st.slowFactor, set by the caller through _slowHit) */
  _squash(st, time) {
    if (st.jumboTime === undefined) this._initState(st);
    st.squashTime = Math.min(T.bigpaw.squash, time);
    st.squashVis = 1;
    st.squashVel = 0;
    const p = st.car.pos, race = this.race;
    race.smoke.burst(p.x, p.y + 0.2, p.z, 10, 6, 0.6, 0.7, 2.2, 0.8, 0.78, 0.7, 0.4, 0, 2, 0.1, race.random);
  }

  _unsquashFx(st) {
    const p = st.car.pos, race = this.race;
    race.fx.burst(p.x, p.y + 0.5, p.z, 12, 6, 0.35, 0.4, 0.06, 1.0, 0.95, 0.6, 0.9, 6, 1.5, 0.8, race.random);
  }

  // ---------------------------------------------------------------- block party
  _dropBlocks(st, level = 1) {
    const race = this.race, car = st.car, B = T.blocks, kk = race.kickables, track = race.track, rnd = race.random;
    if (!kk || typeof kk.spawn !== 'function') return;
    const h = car.heading, fxh = Math.sin(h), fzh = Math.cos(h);
    const rows = level >= 2 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const back = B.back + r * B.rowGap;
      const cx = car.pos.x - fxh * back, cz = car.pos.z - fzh * back;
      const pr = track.project(_v.set(cx, car.pos.y, cz), car.trackT);
      const pt = pr && Number.isFinite(pr.t) ? pr.t : car.trackT;
      const lat = pr && Number.isFinite(pr.lateral) ? pr.lateral : 0, hw = pr && pr.halfWidth > 0 ? pr.halfWidth : 8;
      const y = pr && Number.isFinite(pr.y) ? pr.y : car.pos.y;
      let rx = fzh, rz = -fxh;
      const sp = track.sample(pt, undefined, pr ? pr.branch : undefined);
      if (sp && sp.right) { rx = sp.right.x; rz = sp.right.z; }
      // a row across the road, centred on the car's lane and kept inside the barriers
      const lim = hw - B.radius - 0.3;
      let n = Math.min(B.count, Math.floor((2 * lim) / B.spacing) + 1);
      if (!(n >= 1)) n = 1;
      const half = ((n - 1) * B.spacing) / 2;
      let c = lat + (r ? (lat > 0 ? -0.5 : 0.5) * B.spacing : 0); // the second row covers the gaps of the first
      const room = Math.max(0, lim - half);
      if (c > room) c = room; else if (c < -room) c = -room;
      for (let i = 0; i < n; i++) {
        const off = c - half + i * B.spacing - lat;
        const bx = cx + rx * off, bz = cz + rz * off;
        const q = track.project(_v.set(bx, y, bz), pt);
        kk.spawn({
          kind: 'block', x: bx, y: q && Number.isFinite(q.y) ? q.y : y, z: bz, radius: B.radius,
          life: B.life + i * 0.07, mass: B.mass, share: B.share, heading: h + (rnd() - 0.5) * 0.6, vy: 3 + rnd() * 2,
          // tumbling down out of the sky, one after the other
          lift: 2.2 + i * 0.35 + r * 0.8, spin: { x: (rnd() - 0.5) * 12, y: (rnd() - 0.5) * 6, z: (rnd() - 0.5) * 12 },
        });
        race.fx.burst(bx, y + 2.6, bz, 7, 5, 0.35, 0.45, 0.1, ...CONFETTI_RGB[i % CONFETTI_RGB.length], 1, 0, 2.5, 0.5, rnd);
      }
      race.smoke.burst(cx, y + 0.4, cz, 8, 4, 0.5, 0.6, 1.8, 0.9, 0.88, 0.8, 0.35, 0, 1.5, 0.4, rnd);
    }
    race._emit('blocks', car);
  }

  // ---------------------------------------------------------------- jumbo juice
  _jumbo(st, level = 1) {
    const race = this.race, J = T.jumbo, p = st.car.pos;
    if (st.jumboTime === undefined) this._initState(st);
    const time = level >= 2 ? J.time2 : J.time;
    st.jumboTime = Math.max(st.jumboTime, time);
    if (!(st.hitImmune >= time)) st.hitImmune = time; // nothing hurts a giant
    st.shrinkTime = 0; st.slowTime = 0;               // ...and it grows straight out of a storm or a tow
    race.fx.burst(p.x, p.y + 0.8, p.z, 34, 10, 0.6, 0.7, 0.1, 1.0, 0.6, 0.9, 1, 0, 2, 0.6, race.random);
    race.smoke.burst(p.x, p.y + 0.3, p.z, 8, 5, 0.6, 0.8, 2.4, 1.0, 0.8, 0.9, 0.35, 0, 1.5, 0.2, race.random);
    race._emit('grow', st.car);
  }

  _jumboStep(st, dt) {
    const race = this.race, car = st.car, J = T.jumbo, S = race.states, p = car.pos;
    if (!(st.hitImmune >= st.jumboTime)) st.hitImmune = st.jumboTime;
    // a touch faster: nudged up to `speed` x its top speed while on the power (where this car's physics runs)
    if (this._local(st) && car.onGround !== false && !(car.spinTime > 0) && (car.controls.throttle || 0) > 0.2) {
      const top = ((car.def && car.def.topSpeed) || 35) * J.speed;
      if (car.speed > top * 0.5 && car.speed < top) {
        const add = Math.min(J.assist * dt, top - car.speed);
        car.vel.x += Math.sin(car.heading) * add; car.vel.z += Math.cos(car.heading) * add;
        car.speed += add;
      }
    }
    // cars it touches are flicked aside (the host decides, a remote human's giant included)
    const ra = car.radius || 1;
    for (let i = 0; !this.replica && i < S.length; i++) {
      const o = S[i];
      if (o === st || o.hitImmune > 0 || o.car.noCollide === true) continue;
      const cp = o.car.pos, dx = cp.x - p.x, dz = cp.z - p.z;
      const rr = ra + (o.car.radius || 1) + 0.3; // (ra already includes the giant's size: car.sizeMul)
      const d2 = dx * dx + dz * dz;
      if (d2 > rr * rr || Math.abs(cp.y - p.y) > 2.2) continue;
      const d = Math.sqrt(d2), inv = d > 1e-3 ? 1 / d : 0;
      race._hit(o, 'jumbo', J.flickSpin, J.flickHop, dx * inv * J.flick, dz * inv * J.flick, 0, st);
    }
    st.jumboAcc += dt * 14;
    while (st.jumboAcc >= 1) {
      st.jumboAcc -= 1;
      const rnd = race.random, a = rnd() * TAU;
      race.fx.emit(p.x + Math.sin(a) * ra, p.y + 0.3 + rnd() * 1.6, p.z + Math.cos(a) * ra, 0, 1.5 + rnd(), 0, 0.4, 0.35, 0.05, 1.0, 0.6, 0.9, 0.9, 0, 0);
    }
  }

  _jumboEnd(st) {
    const p = st.car.pos, race = this.race;
    st.jumboTime = 0;
    race.smoke.burst(p.x, p.y + 0.6, p.z, 12, 6, 0.6, 0.9, 2.6, 1.0, 0.82, 0.92, 0.4, 0, 1.5, 0.5, race.random);
  }

  // ---------------------------------------------------------------- paper glider
  _wingMesh() {
    const g = new THREE.Group();
    for (let side = 1; side >= -1; side -= 2) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.3, 0.82, -0.05);
      const m = new THREE.Mesh(this.wingGeo, this.wingMat);
      m.scale.x = side;
      m.castShadow = true;
      m.frustumCulled = false;
      pivot.add(m);
      g.add(pivot);
    }
    return g;
  }

  _glider(st, level = 1) {
    const race = this.race, G = T.glider, car = st.car, p = car.pos;
    if (st.jumboTime === undefined) this._initState(st);
    let time = level >= 2 ? G.time2 : G.time;
    if (!this._local(st)) { // somebody else's car: wings only, its owner flies it (the snapshots show the flight)
      st.glide = 1; st.glideLeft = time + G.airBonus; st.glideT = 0; st.glideWings = true; st.glideCopy = true;
      if (!st.wingMesh) { st.wingMesh = this._wingMesh(); race.root.add(st.wingMesh); }
      race._emit('glide', car);
      return;
    }
    st.glideCopy = false;
    if (car.onGround === false) { // already flying (off a ramp): a much longer glide from up there
      time += G.airBonus;
      car.launch(G.airLift);
      st.glide = 2;
    } else {
      car.launch(G.hop);
      st.glide = 1;
    }
    car.glideTime = time;
    st.glideLeft = time; st.glideT = 0; st.glideWings = true;
    if (!st.wingMesh) { st.wingMesh = this._wingMesh(); race.root.add(st.wingMesh); }
    race.fx.burst(p.x, p.y + 0.7, p.z, 14, 6, 0.4, 0.45, 0.08, 1.0, 1.0, 0.95, 0.9, 0, 2, 0.5, race.random);
    race._emit('glide', car);
  }

  _glideStep(st, dt, time) {
    const car = st.car, race = this.race;
    if (st.glide) {
      st.glideT += dt;
      if (st.glide === 1) {
        if (car.onGround === false) st.glide = 2;
        else if (st.glideT > (st.glideCopy ? 0.9 : 0.25)) this._glideEnd(st, false); // never left the ground (a copy waits for the owner's flight)
      } else {
        st.glideLeft -= dt;
        if (car.spinTime > 0) this._glideEnd(st, false); // shot down
        else if (car.onGround !== false && st.glideT > 0.12) this._glideEnd(st, true);
        else if (st.glideT > 15) this._glideEnd(st, false);
        else if (st.glideLeft <= 0 && st.glideWings) { st.glideWings = false; car.glideTime = 0; } // out of lift: falling
      }
    }
    const w = st.wingMesh;
    if (!w) { st.wingVis = 0; return; }
    const tgt = st.glideWings ? 1 : 0;
    if (st.wingVis !== tgt) {
      st.wingVis += (tgt - st.wingVis) * (1 - Math.exp(-(tgt ? 16 : 10) * dt));
      if (Math.abs(tgt - st.wingVis) < 0.01) st.wingVis = tgt;
    }
    if (!(st.wingVis > 0)) { w.visible = false; return; }
    w.visible = true;
    const m = car.mesh;
    if (m) { w.position.copy(m.position); w.quaternion.copy(m.quaternion); w.scale.copy(m.scale); }
    else w.position.copy(car.pos);
    const fold = (1 - st.wingVis) * 1.4 + 0.1 + (st.glideWings ? Math.sin(time * 7 + st.index) * 0.07 : 0);
    w.children[0].rotation.z = fold;
    w.children[1].rotation.z = -fold;
    if (st.glideWings) { // paper-white streaks off the wing tips
      st.wingAcc += dt * 26;
      if (st.wingAcc > 4) st.wingAcc = 4;
      const lx = Math.cos(car.heading), lz = -Math.sin(car.heading), s = (st.sclX || 1) * 2.3;
      while (st.wingAcc >= 1) {
        st.wingAcc -= 1;
        const side = race.random() < 0.5 ? -s : s;
        race.smoke.emit(car.pos.x + lx * side, car.pos.y + 0.85, car.pos.z + lz * side, 0, 0.2, 0, 0.45, 0.22, 0.5, 1, 1, 1, 0.35, 0, 0.5);
      }
    }
  }

  _glideEnd(st, landed) {
    const car = st.car, race = this.race, p = car.pos;
    st.glide = 0; st.glideWings = false; st.glideLeft = 0;
    car.glideTime = 0;
    if (!landed || st.glideCopy) return; // (a copy: the owner's machine does the landing boost)
    race.smoke.burst(p.x, p.y + 0.2, p.z, 8, 4, 0.6, 0.6, 1.8, 0.95, 0.95, 0.9, 0.35, 0, 2, 0.15, race.random);
    this.shockRing(p.x, p.y + 0.2, p.z, 3.5, 0xffffff, 0.3);
    this._turbo(st, T.glider.landBoost); // a clean touchdown slings the car forward
    race._emit('land', car, 'glider');
  }

  // ---------------------------------------------------------------- remote jammer
  _jam(st, level = 1) {
    const race = this.race, J = T.jammer, p = st.car.pos;
    const a = this._towTarget(st, J.range, null);
    if (!a) { // nobody in range: the gadget fizzles into a small kick
      race.fx.burst(p.x, p.y + 0.6, p.z, 14, 6, 0.4, 0.4, 0.08, 1.0, 0.3, 1.0, 0.9, 0, 2, 0.5, race.random);
      this._turbo(st, J.fizzleBoost);
      return;
    }
    const b = level >= 2 ? this._towTarget(st, J.range, a) : null; // level 2: the two cars ahead
    this._jamHit(st, a);
    if (b) this._jamHit(st, b);
  }

  _jamHit(from, tg) {
    const race = this.race, J = T.jammer, fx = race.fx, rnd = race.random;
    const a = from.car.pos, b = tg.car.pos;
    for (let k = 0; k < 14; k++) { // a crackle of static from the jammer to its victim
      const u = k / 13;
      fx.emit(a.x + (b.x - a.x) * u + (rnd() - 0.5) * 1.2, a.y + 0.8 + (b.y - a.y) * u + (rnd() - 0.5) * 0.8, a.z + (b.z - a.z) * u + (rnd() - 0.5) * 1.2,
        (rnd() - 0.5) * 2, rnd() * 2, (rnd() - 0.5) * 2, 0.3 + u * 0.2, 0.4, 0.05, 1.0, 0.3, 1.0, 1, 0, 0);
    }
    if (race._hit(tg, 'jammer', 0, 0, 0, 0, 0, from) !== 1) return; // popped a shield / recently hit
    this._jamOn(tg);
  }

  /** a jammed car: steering flipped (on the machine that drives it) and static over its antenna */
  _jamOn(tg) {
    const race = this.race, J = T.jammer;
    if (tg.jumboTime === undefined) this._initState(tg);
    tg.jamTime = J.time;
    tg.car.steerFlip = J.time;
    if (!tg.jamMesh) {
      const g = new THREE.Group();
      const r1 = new THREE.Mesh(this.ringGeo, this.jamMat), r2 = new THREE.Mesh(this.ringGeo, this.jamMat);
      r1.scale.setScalar(0.42); r2.scale.setScalar(0.28); r2.position.y = 0.22;
      r1.renderOrder = r2.renderOrder = 9;
      g.add(r1, r2);
      tg.jamMesh = g;
      race.root.add(g);
    }
    race._emit('jam', tg.car, J.time);
  }

  _jamStep(st, dt, time) {
    const car = st.car, race = this.race, p = car.pos;
    st.jamTime -= dt;
    const m = st.jamMesh;
    if (!(st.jamTime > 0)) {
      st.jamTime = 0;
      car.steerFlip = 0;
      if (m) m.visible = false;
      return;
    }
    if (!this.replica && !st.pup) car.steerFlip = st.jamTime; // (the car counts it down too: keep the two in step)
    // sparks on the antenna
    const an = car.mesh && car.mesh.userData && car.mesh.userData.antenna;
    const ax = an ? an.position.x : 0, ay = (an ? an.position.y : 0.7) + 0.62, az = an ? an.position.z : -0.6;
    const sh = Math.sin(car.heading), ch = Math.cos(car.heading), sx = st.sclX || 1, sy = st.sclY || 1;
    const wx = p.x + (ax * ch + az * sh) * sx, wy = p.y + ay * sy, wz = p.z + (-ax * sh + az * ch) * sx;
    if (m) {
      m.visible = Math.sin(time * 61 + st.index) > -0.5;
      m.position.set(wx, wy + 0.12, wz);
      m.rotation.y = time * 9;
      const s = 1 + 0.35 * Math.sin(time * 37);
      m.scale.set(s, 1, s);
    }
    st.jamAcc += dt * 42;
    if (st.jamAcc > 4) st.jamAcc = 4;
    const fx = race.fx, rnd = race.random;
    while (st.jamAcc >= 1) {
      st.jamAcc -= 1;
      const c = rnd();
      fx.emit(wx, wy, wz, (rnd() - 0.5) * 6, 1 + rnd() * 4, (rnd() - 0.5) * 6, 0.25, 0.28, 0.04,
        c < 0.5 ? 1.0 : 0.4, c < 0.5 ? 0.3 : 1.0, 1.0, 1, 9, 0);
    }
  }

  // ---------------------------------------------------------------- AI
  /** should an AI driver holding item `id` use it now? `due`: its hold timer ran out, `wants`: the driver asked */
  aiWants(st, id, opt) {
    const due = !!(opt && opt.due), wants = !!(opt && opt.wants);
    const race = this.race, car = st.car, held = st.itemHeld || 0;
    switch (id) {
      case 'bigpaw': // from the pack at the leader; a leader keeps it for whoever is second
        return st.position > 1 ? due || wants || st.position > 3 : held > 9;
      case 'blocks': { // somebody close behind
        const S = race.states, lim = 32 / (race.track.length || 500);
        let behind = false;
        for (let i = 0; i < S.length && !behind; i++) {
          const o = S[i];
          if (o === st || gone(o)) continue;
          behind = race.gapBehind(st, o) < lim;
        }
        return (behind && (due || wants)) || held > 8;
      }
      case 'jumbo':
        return race._nearestOther(st) < 9 || (due && wants) || held > 9;
      case 'glider': {
        if (car.spinTime > 0) return false;
        if (car.onGround === false) return car.airTime > 0.15 && !st.pogo && !(car.glideTime > 0); // off a ramp: the long glide
        const top = (car.def && car.def.topSpeed) || 35;
        const straight = typeof race._straightAhead === 'function' ? race._straightAhead(st) : Math.abs(car.controls.steer || 0) < 0.3;
        return (straight && car.speed > top * 0.5 && (due || wants)) || held > 14;
      }
      case 'jammer': {
        const tg = this._towTarget(st, T.jammer.range, null);
        if (tg) return !(tg.jamTime > 0) && !(tg.shieldTime > 0 && held < 4);
        return held > 12;
      }
      case 'spintwins': case 'firecracker': case 'boomerang': case 'tickbomb': case 'balloon':
        return this.thrown.aiWants(st, id, opt);
      case 'volley': // a fan is worth it with at least one car in reach, better with two
        return (!!this._aheadNotIn(st, 80 / (race.track.length || 500), []) && (due || wants)) || held > 9;
      case 'hunter': // always worth it from behind; a leader saves it until it is passed
        return st.position > 1 ? due || wants || held > 3 : held > 20;
      case 'snowglobe': case 'warp':
        return this.specials.aiWants(st, id, opt);
      default:
        return due;
    }
  }

  // ---------------------------------------------------------------- warm-up
  /** one small instance of every material / texture / sprite the items can show (not attached to anything) */
  warmGroup() {
    const g = new THREE.Group();
    g.name = 'warm-weapons';
    const add = (o, shadow) => {
      o.frustumCulled = false;
      if (shadow) o.castShadow = true;
      g.add(o);
      return o;
    };
    add(new THREE.Mesh(this.rocketGeo.body, this.rocketMat.body));
    add(new THREE.Mesh(this.rocketGeo.nose, this.rocketMat.nose));
    add(new THREE.Mesh(this.rocketGeo.stick, this.rocketMat.stick));
    add(new THREE.Sprite(this.glowMat));
    add(new THREE.Mesh(this.marbleGeo, this.marbleMat), true);
    add(new THREE.Mesh(this.gooGeo, this.gooMat));
    const ring = this._ringFree.length ? this._ringFree[this._ringFree.length - 1] : this._ringAll[0];
    let ringMat = ring && ring.mat;
    if (!ringMat) { const r = this._ringGet(0xffffff, 1); this._ringPut(r); ringMat = r.mat; }
    add(new THREE.Mesh(this.ringGeo, ringMat));
    this.shieldFx.warm(g);
    add(new THREE.Mesh(this.beamGeo, this.beamMat));
    add(new THREE.Mesh(this.shoeGeo, this.shoeMat), true);
    add(new THREE.Mesh(this.poleGeo, this.poleMat));
    add(new THREE.Sprite(this.fieldMats[0]));
    add(new THREE.Sprite(this.coreMat));
    add(new THREE.Mesh(this.cloudGeo, this.cloudMat));
    add(new THREE.Mesh(this.wingGeo, this.wingMat), true);
    add(new THREE.Mesh(this.ringGeo, this.jamMat));
    this.paw.warm(g);
    this.thrown.warm(g);
    this.specials.warm(g);
    add(new THREE.Sprite(this.hunterGlow));
    const kk = this.race.kickables;
    if (kk && typeof kk.warm === 'function') kk.warm(g);
    g.scale.setScalar(0.01);
    return g;
  }

  dispose() {
    const root = this.race.root;
    for (const r of this.rockets) { root.remove(r.mesh); if (r.lock) { this._ringPut(r.lock); r.lock = null; } }
    this.specials.dispose();
    for (const m of this.marbles) root.remove(m.mesh);
    for (const p of this.puddles) root.remove(p.mesh);
    for (const st of this.race.states) {
      const car = st.car;
      this.shieldFx.remove(st);
      if (st.towMesh) { root.remove(st.towMesh); st.towMesh = null; }
      if (st.cloudMesh) { root.remove(st.cloudMesh); st.cloudMesh = null; }
      if (st.wingMesh) { root.remove(st.wingMesh); st.wingMesh = null; }
      if (st.jamMesh) { root.remove(st.jamMesh); st.jamMesh = null; }
      st.towTarget = null; st.towLevel = 1; st.pogoHops = 0;
      // statuses back to neutral, car inputs back to their defaults
      if (st.jamTime > 0) car.steerFlip = 0;
      if (st.glide || car.glideTime > 0) car.glideTime = 0;
      if (st.massOut !== undefined && st.massOut !== 1) car.massMul = 1;
      if (st.sizeOut !== undefined && st.sizeOut !== 1) car.sizeMul = 1;
      st.jamTime = 0; st.squashTime = 0; st.squashVis = 0; st.squashVel = 0; st.jumboTime = 0; st.growVis = 1;
      st.glide = 0; st.glideWings = false; st.glideLeft = 0; st.wingVis = 0; st.massOut = 1; st.sizeOut = 1;
      st.scaleVis = 1;
      if (car.mesh && (st.sclX !== 1 || st.sclY !== 1 || car.mesh.scale.x !== 1 || car.mesh.scale.y !== 1)) car.mesh.scale.setScalar(1);
      st.sclX = 1; st.sclY = 1;
    }
    this.paw.dispose();
    this.thrown.dispose();
    this.shieldFx.dispose();
    this.zapFx.dispose();
    for (const r of this._ringAll) { root.remove(r.mesh); r.mat.dispose(); }
    this._ringAll.length = this._ringFree.length = 0;
    this.rockets.length = this.marbles.length = this.puddles.length = this.pulses.length = this.rings.length = 0;
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
