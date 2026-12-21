// Props and looks for the signature powers (race/powers.js keeps the rules, this file only draws).
// Visual only: Math.random here, never the race's random stream.
//
//   vortex     Black Hole: a spiral disk with a dark core that turns and breathes
//   crack      Earthquake: a cracked, glowing patch of road
//   crater     Triple Skip: a dust ring on every landing (fades by itself)
//   drone      Swarm: a small striped drone with flickering wings
//   balloon    Balloon Hop: a striped balloon on a string
//   lid        Lid Slam: a lunchbox lid on a hinge
//   reticle    Predator: a red lock-on mark over the prey
//   marker     Blackout: an orange ring over a rival, drawn through walls (the caster's view only)
//   walls      Slipstream Lance: two streaky wind walls either side of the car
//   neon       Neon Drift: one glowing piece of the line a drifting car paints
//   jaws       Predator: two red arcs that snap shut (fades by itself)
//   glass      Mirage: a silver see-through material for the caster's car and its decoys
import * as THREE from 'three';
import { canvasTexture } from './particles.js';

const TAU = Math.PI * 2;

function spiralTexture() {
  return canvasTexture(256, (ctx, S) => {
    const c = S / 2;
    ctx.clearRect(0, 0, S, S);
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.18, 'rgba(40,0,80,1)');
    g.addColorStop(0.45, 'rgba(155,91,255,0.85)');
    g.addColorStop(0.8, 'rgba(90,40,200,0.35)');
    g.addColorStop(1, 'rgba(60,20,160,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = 'lighter';
    for (let arm = 0; arm < 4; arm++) {
      ctx.beginPath();
      for (let k = 0; k <= 60; k++) {
        const t = k / 60, a = arm * TAU / 4 + t * 4.2, r = c * (0.12 + t * 0.85);
        const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = 'rgba(230,200,255,0.75)';
      ctx.lineWidth = 6;
      ctx.stroke();
    }
  });
}

function crackTexture() {
  return canvasTexture(256, (ctx, S) => {
    const c = S / 2;
    ctx.clearRect(0, 0, S, S);
    ctx.lineCap = 'round';
    const branch = (x, y, a, len, w, depth) => {
      if (depth > 4 || len < 6) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      ctx.strokeStyle = 'rgba(255,170,60,0.95)';
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,200,0.9)';
      ctx.lineWidth = Math.max(1, w * 0.35);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      branch(x2, y2, a + (Math.random() - 0.5) * 0.9, len * 0.72, w * 0.7, depth + 1);
      if (Math.random() < 0.6) branch(x2, y2, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5), len * 0.55, w * 0.6, depth + 1);
    };
    for (let i = 0; i < 9; i++) branch(c, c, (i / 9) * TAU + Math.random() * 0.4, 26 + Math.random() * 14, 7, 0);
    const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.35);
    g.addColorStop(0, 'rgba(255,200,90,0.8)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
  });
}

function stripeTexture(a, b, n) {
  return canvasTexture(128, (ctx, S) => {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 ? b : a;
      ctx.fillRect((i * S) / n, 0, S / n + 1, S);
    }
  });
}

function streakTexture() {
  return canvasTexture(128, (ctx, S) => {
    ctx.clearRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) {
      const y = Math.random() * S, x = Math.random() * S * 0.6, w = S * (0.25 + Math.random() * 0.5);
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(220,240,255,0.9)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, 1 + Math.random() * 2.5);
    }
  });
}

export class UltiProps {
  constructor(race) {
    this.race = race;
    this._res = [];
    this._pool = Object.create(null);
    this.fading = []; // craters and jaws: { mesh, mat, t, life, kind }
    const keep = (x) => { if (x) this._res.push(x); return x; };
    const light = (color, opacity, map) => keep(new THREE.MeshBasicMaterial({
      color, map: map || null, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));

    // vortex: a flat spiral disk, a dark core and a thin rim
    const disk = new THREE.CircleGeometry(1, 48);
    disk.rotateX(-Math.PI / 2);
    this.diskGeo = keep(disk);
    this.spiralTex = keep(spiralTexture());
    this.vortexMat = keep(new THREE.MeshBasicMaterial({
      color: 0xffffff, map: this.spiralTex, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    if (!this.spiralTex) { this.vortexMat.color.setHex(0x6a2bd8); this.vortexMat.opacity = 0.7; }
    this.coreGeo = keep(new THREE.SphereGeometry(1, 20, 12));
    this.coreMat = keep(new THREE.MeshBasicMaterial({ color: 0x07000f }));
    const rim = new THREE.TorusGeometry(1, 0.045, 6, 48);
    rim.rotateX(Math.PI / 2);
    this.rimGeo = keep(rim);
    this.rimMat = light(0xc59bff, 0.9);

    // crack: a decal on the road
    this.crackTex = keep(crackTexture());
    this.crackMat = keep(new THREE.MeshBasicMaterial({
      color: 0xffffff, map: this.crackTex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    if (!this.crackTex) this.crackMat.color.setHex(0xff9a3c);
    const crackGeo = new THREE.PlaneGeometry(2, 2);
    crackGeo.rotateX(-Math.PI / 2);
    this.crackGeo = keep(crackGeo);

    // crater: a dust ring (unit outer radius)
    const crater = new THREE.RingGeometry(0.55, 1, 36);
    crater.rotateX(-Math.PI / 2);
    this.craterGeo = keep(crater);

    // drone: a small striped body with two wings
    this.droneTex = keep(stripeTexture('#ffd400', '#1b1b22', 6));
    const body = new THREE.CapsuleGeometry(0.16, 0.42, 4, 8);
    body.rotateX(Math.PI / 2);
    this.droneGeo = keep(body);
    this.droneMat = keep(new THREE.MeshStandardMaterial({ color: this.droneTex ? 0xffffff : 0xffd400, map: this.droneTex, roughness: 0.4, metalness: 0.2, emissive: 0x332a00 }));
    const wing = new THREE.PlaneGeometry(0.55, 0.22);
    wing.rotateX(-Math.PI / 2);
    this.wingGeo = keep(wing);
    this.wingMat = light(0xfff6c8, 0.55);

    // balloon: striped sphere + a knot + a string
    this.balloonTex = keep(stripeTexture('#ff5b6e', '#fff4e6', 8));
    const bal = new THREE.SphereGeometry(1, 24, 18);
    bal.scale(1, 1.18, 1);
    this.balloonGeo = keep(bal);
    this.balloonMat = keep(new THREE.MeshStandardMaterial({ color: this.balloonTex ? 0xffffff : 0xff5b6e, map: this.balloonTex, roughness: 0.25, metalness: 0.05, emissive: 0x2a0508 }));
    this.knotGeo = keep(new THREE.ConeGeometry(0.16, 0.25, 8));
    this.stringGeo = keep(new THREE.CylinderGeometry(0.02, 0.02, 1, 4));
    this.stringMat = keep(new THREE.MeshBasicMaterial({ color: 0xf0ead8 }));

    // lid: a lunchbox lid (hinged at its back edge) with a handle
    const lid = new THREE.BoxGeometry(1.7, 0.18, 2.3);
    lid.translate(0, 0.09, 1.15); // hinge at z = 0
    this.lidGeo = keep(lid);
    this.lidMat = keep(new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.75, roughness: 0.3 }));
    const handle = new THREE.TorusGeometry(0.32, 0.06, 6, 16, Math.PI);
    handle.translate(0, 0.18, 1.15);
    this.handleGeo = keep(handle);
    const teeth = new THREE.ConeGeometry(0.09, 0.22, 4);
    teeth.rotateX(Math.PI);
    this.toothGeo = keep(teeth);
    this.toothMat = keep(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 }));

    // reticle (predator) and marker (blackout): rings drawn over everything
    const ret = new THREE.RingGeometry(0.85, 1, 32);
    this.reticleGeo = keep(ret);
    const tickG = new THREE.PlaneGeometry(0.12, 0.45);
    this.tickGeo = keep(tickG);
    this.reticleMat = keep(new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.markerMat = keep(new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    const chev = new THREE.ConeGeometry(0.35, 0.6, 3);
    chev.rotateX(Math.PI);
    this.chevGeo = keep(chev);

    // wind walls
    this.streakTex = keep(streakTexture());
    if (this.streakTex) { this.streakTex.wrapS = THREE.RepeatWrapping; this.streakTex.wrapT = THREE.RepeatWrapping; }
    const wall = new THREE.PlaneGeometry(6, 1.6);
    wall.rotateY(Math.PI / 2);
    wall.translate(0, 0.8, 0.6);
    this.wallGeo = keep(wall);

    // neon line piece (1 unit long, along +Z)
    const seg = new THREE.BoxGeometry(1, 0.08, 1);
    seg.translate(0, 0.05, 0);
    this.segGeo = keep(seg);
    this.neonMats = [light(0xff2bd6, 0.95), light(0x2be8ff, 0.95)];

    // jaws: two arcs facing each other
    const jaw = new THREE.TorusGeometry(1.1, 0.13, 6, 20, Math.PI * 0.9);
    this.jawGeo = keep(jaw);
    const fang = new THREE.ConeGeometry(0.12, 0.45, 5);
    this.fangGeo = keep(fang);

    // mirage glass
    this.glassMat = keep(new THREE.MeshStandardMaterial({
      color: 0xdfe6f0, metalness: 1, roughness: 0.12, transparent: true, opacity: 0.38, depthWrite: false, emissive: 0x404a5a,
    }));
    this.decoyMat = keep(new THREE.MeshStandardMaterial({
      color: 0xe8eef6, metalness: 1, roughness: 0.18, transparent: true, opacity: 0.72, emissive: 0x2a3240,
    }));
    this._light = light;
  }

  _get(kind, make) {
    const p = this._pool[kind];
    const m = p && p.length ? p.pop() : make();
    m.visible = true;
    this.race.root.add(m);
    return m;
  }

  /** give a prop back (taken off the scene, kept for the next use) */
  put(kind, m) {
    if (!m) return;
    this.race.root.remove(m);
    m.visible = false;
    (this._pool[kind] || (this._pool[kind] = [])).push(m);
  }

  vortex() {
    return this._get('vortex', () => {
      const g = new THREE.Group();
      const d = new THREE.Mesh(this.diskGeo, this.vortexMat); d.renderOrder = 4; d.name = 'disk';
      const c = new THREE.Mesh(this.coreGeo, this.coreMat); c.name = 'core';
      const r = new THREE.Mesh(this.rimGeo, this.rimMat); r.renderOrder = 9; r.name = 'rim';
      g.add(d, c, r);
      g.userData.disk = d; g.userData.core = c; g.userData.rim = r;
      return g;
    });
  }

  crack() {
    return this._get('crack', () => { const m = new THREE.Mesh(this.crackGeo, this.crackMat.clone()); m.renderOrder = 3; return m; });
  }

  /** a dust ring that grows and fades on its own */
  crater(x, y, z, radius, color) {
    const mat = this._light(color != null ? color : 0xd9c7a0, 0.6);
    mat.blending = THREE.NormalBlending;
    const m = new THREE.Mesh(this.craterGeo, mat);
    m.position.set(x, y + 0.07, z);
    m.renderOrder = 3;
    this.race.root.add(m);
    this.fading.push({ mesh: m, mat, t: 0, life: 1.4, kind: 'crater', r: radius });
  }

  drone() {
    return this._get('drone', () => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(this.droneGeo, this.droneMat); b.castShadow = true;
      const w1 = new THREE.Mesh(this.wingGeo, this.wingMat); w1.position.set(0.3, 0.12, 0.05);
      const w2 = new THREE.Mesh(this.wingGeo, this.wingMat); w2.position.set(-0.3, 0.12, 0.05);
      g.add(b, w1, w2);
      g.userData.w1 = w1; g.userData.w2 = w2;
      g.scale.setScalar(1.25);
      return g;
    });
  }

  balloon() {
    return this._get('balloon', () => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(this.balloonGeo, this.balloonMat); b.position.y = 3.6; b.castShadow = true;
      const k = new THREE.Mesh(this.knotGeo, this.balloonMat); k.position.y = 2.3;
      const s = new THREE.Mesh(this.stringGeo, this.stringMat); s.scale.y = 1.6; s.position.y = 1.4;
      g.add(b, k, s);
      g.userData.ball = b;
      return g;
    });
  }

  lid() {
    return this._get('lid', () => {
      const g = new THREE.Group();
      const hinge = new THREE.Group();
      const l = new THREE.Mesh(this.lidGeo, this.lidMat); l.castShadow = true;
      const h = new THREE.Mesh(this.handleGeo, this.lidMat);
      hinge.add(l, h);
      for (let i = 0; i < 5; i++) {
        const t = new THREE.Mesh(this.toothGeo, this.toothMat);
        t.position.set(-0.6 + i * 0.3, -0.08, 2.2);
        hinge.add(t);
      }
      hinge.position.set(0, 0.95, -1.05);
      g.add(hinge);
      g.userData.hinge = hinge;
      return g;
    });
  }

  reticle() {
    return this._get('reticle', () => {
      const g = new THREE.Group();
      const r = new THREE.Mesh(this.reticleGeo, this.reticleMat); r.renderOrder = 30;
      g.add(r);
      for (let i = 0; i < 4; i++) {
        const t = new THREE.Mesh(this.tickGeo, this.reticleMat); t.renderOrder = 30;
        const a = (i / 4) * TAU;
        t.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0);
        t.rotation.z = a + Math.PI / 2;
        g.add(t);
      }
      return g;
    });
  }

  marker() {
    return this._get('marker', () => {
      const g = new THREE.Group();
      const r = new THREE.Mesh(this.reticleGeo, this.markerMat); r.renderOrder = 31; r.scale.setScalar(1.3);
      const c = new THREE.Mesh(this.chevGeo, this.markerMat); c.renderOrder = 31; c.position.y = 1.9;
      g.add(r, c);
      return g;
    });
  }

  walls() {
    return this._get('walls', () => {
      const g = new THREE.Group();
      const mat = this._light(0xbfe6ff, 0.0, this.streakTex);
      const a = new THREE.Mesh(this.wallGeo, mat); a.position.x = 2.2; a.renderOrder = 9;
      const b = new THREE.Mesh(this.wallGeo, mat); b.position.x = -2.2; b.renderOrder = 9;
      g.add(a, b);
      g.userData.mat = mat;
      if (mat.map) { mat.map = mat.map.clone(); mat.map.needsUpdate = true; }
      return g;
    });
  }

  neon(i) {
    const k = i & 1;
    return this._get('neon' + k, () => { const m = new THREE.Mesh(this.segGeo, this.neonMats[k]); m.renderOrder = 4; return m; });
  }

  /** two red arcs that snap shut at (x, y, z), facing `heading`; fade on their own */
  jaws(x, y, z, heading) {
    const mat = this._light(0xff2a3a, 1);
    const g = new THREE.Group();
    for (let s = -1; s <= 1; s += 2) {
      const j = new THREE.Mesh(this.jawGeo, mat);
      j.rotation.set(0, 0, s > 0 ? 0.05 : Math.PI + 0.05);
      j.name = s > 0 ? 'top' : 'bottom';
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(this.fangGeo, mat);
        const a = 0.35 + i * 0.6;
        f.position.set(Math.cos(a) * 1.1, Math.sin(a) * 1.1 - 0.15, 0);
        f.rotation.z = a + Math.PI / 2 + Math.PI;
        j.add(f);
      }
      g.add(j);
    }
    g.position.set(x, y + 1, z);
    g.rotation.y = heading + Math.PI / 2;
    this.race.root.add(g);
    this.fading.push({ mesh: g, mat, t: 0, life: 0.55, kind: 'jaws' });
  }

  /** a copy of a car's mesh in silver glass (Mirage decoy) */
  decoy(carMesh) {
    const m = carMesh.clone(true);
    m.traverse((o) => {
      if (o.isMesh) { o.material = this.decoyMat; o.castShadow = false; }
    });
    m.visible = true;
    this.race.root.add(m);
    return m;
  }

  dropDecoy(m) {
    if (!m) return;
    this.race.root.remove(m);
  }

  /** swap every material of a car mesh for the glass (or back): returns what to restore */
  glass(carMesh, on, saved) {
    if (!carMesh) return null;
    if (on) {
      const keepMats = [];
      carMesh.traverse((o) => { if (o.isMesh) { keepMats.push(o, o.material); o.material = this.glassMat; } });
      return keepMats;
    }
    if (saved) for (let i = 0; i < saved.length; i += 2) saved[i].material = saved[i + 1];
    return null;
  }

  update(dt) {
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i];
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) {
        this.race.root.remove(f.mesh);
        f.mat.dispose();
        this.fading.splice(i, 1);
        continue;
      }
      if (f.kind === 'crater') {
        const r = f.r * (0.5 + 0.6 * Math.min(1, k * 4));
        f.mesh.scale.set(r, 1, r);
        f.mat.opacity = 0.55 * (1 - k);
      } else {
        // jaws: open, snap shut in the first third, then fade
        const shut = Math.min(1, k * 3);
        const top = f.mesh.children[0], bot = f.mesh.children[1];
        top.position.y = 0.9 * (1 - shut);
        bot.position.y = -0.9 * (1 - shut);
        f.mat.opacity = k < 0.4 ? 1 : 1 - (k - 0.4) / 0.6;
        f.mesh.scale.setScalar(1 + 0.25 * k);
      }
    }
  }

  /** one of every material for the warm-up (not attached to anything) */
  warm(g) {
    const list = [
      new THREE.Mesh(this.diskGeo, this.vortexMat), new THREE.Mesh(this.coreGeo, this.coreMat), new THREE.Mesh(this.rimGeo, this.rimMat),
      new THREE.Mesh(this.crackGeo, this.crackMat), new THREE.Mesh(this.droneGeo, this.droneMat), new THREE.Mesh(this.wingGeo, this.wingMat),
      new THREE.Mesh(this.balloonGeo, this.balloonMat), new THREE.Mesh(this.stringGeo, this.stringMat), new THREE.Mesh(this.lidGeo, this.lidMat),
      new THREE.Mesh(this.toothGeo, this.toothMat), new THREE.Mesh(this.reticleGeo, this.reticleMat), new THREE.Mesh(this.reticleGeo, this.markerMat),
      new THREE.Mesh(this.segGeo, this.neonMats[0]), new THREE.Mesh(this.segGeo, this.neonMats[1]), new THREE.Mesh(this.coreGeo, this.glassMat),
      new THREE.Mesh(this.coreGeo, this.decoyMat),
    ];
    for (const m of list) { m.frustumCulled = false; g.add(m); }
  }

  dispose() {
    for (const f of this.fading) { this.race.root.remove(f.mesh); f.mat.dispose(); }
    this.fading.length = 0;
    for (const k in this._pool) {
      for (const m of this._pool[k]) {
        if (k === 'walls' && m.userData.mat) { if (m.userData.mat.map && m.userData.mat.map !== this.streakTex) m.userData.mat.map.dispose(); m.userData.mat.dispose(); }
        if (k === 'crack') m.material.dispose();
      }
    }
    this._pool = Object.create(null);
    for (const x of this._res) x.dispose();
    this._res.length = 0;
  }
}
