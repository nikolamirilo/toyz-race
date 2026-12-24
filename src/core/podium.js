// Toyz Race — the podium: when a race ends, its top three cars (two, when only two raced) stand on numbered steps on
// the road just past the start line, before the results come up (and behind them afterwards). The cars drop onto
// their steps and celebrate, a gold trophy turns over the winner and a medal over each of the others, under a
// "Winners" banner, with light beams, confetti cannons and fireworks.
//
// It only moves meshes, like the replay: the race underneath is left alone (a single-player world holds still, a
// network or split-screen race keeps running), and hide() puts every car back where the race has it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Particles } from '../race/particles.js';
import { canvasTex, textOn } from '../tracks/util.js';

const STEP_W = 3.1, STEP_D = 3.6;
const HEIGHTS = [1.3, 0.9, 0.6];          // 1st, 2nd, 3rd
const SLOT_X = [0, -STEP_W, STEP_W];      // 1st in the middle, 2nd on its right hand, 3rd on its left
const TRIM = [0xffc93c, 0xcfd6de, 0xd08a4a];
const METAL = [0xffc22e, 0xd9e0e8, 0xd4843f];
const CONFETTI = [[1, 0.29, 0.36], [0.18, 0.49, 0.91], [1, 0.79, 0.24], [0.25, 0.77, 0.42], [0.64, 0.36, 1], [1, 1, 1]];
const SPARKS = [[1, 0.82, 0.3], [1, 0.35, 0.45], [0.35, 0.75, 1], [0.5, 1, 0.55], [0.85, 0.5, 1], [1, 1, 1]];
const POST_X = STEP_W * 1.85, BACK_Z = -STEP_D / 2 - 0.7, BANNER_Y = 5.7;
/** seconds the podium has the screen to itself before the results */
export const PODIUM_SECONDS = 5.2;
/** when each place lands on its step (3rd first, the winner last) */
const LAND = [0.75, 0.45, 0.15];

function coloured(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
const easeOut = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
/** a springy 0 → 1 (overshoots a little) */
const pop = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2));
/** 0 → 1 → 0 over [a, a + d] */
const bump = (t, a, d) => (t < a || t > a + d ? 0 : Math.sin(((t - a) / d) * Math.PI));
/** 0 → 1 over [a, a + d], held at 1 after */
const span = (t, a, d) => Math.min(1, Math.max(0, (t - a) / d));

/** the gold cup: a lathed bowl on a stem, two handles, a two-tier base */
function trophyMesh() {
  const metal = new THREE.MeshStandardMaterial({ color: METAL[0], metalness: 0.55, roughness: 0.28, emissive: 0x4a3000, emissiveIntensity: 0.55 });
  const base = new THREE.MeshStandardMaterial({ color: 0x3b2a6a, roughness: 0.5 });
  const pts = [[0, 0.32], [0.16, 0.32], [0.08, 0.36], [0.06, 0.48], [0.07, 0.55], [0.2, 0.62], [0.33, 0.8], [0.38, 1.05], [0.4, 1.18], [0.36, 1.18], [0.33, 1.06], [0.28, 0.86], [0, 0.82]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const cup = new THREE.Group();
  cup.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 28), metal));
  for (const s of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 18, Math.PI * 1.25), metal);
    h.position.set(s * 0.38, 0.92, 0);
    h.rotation.set(0, 0, s > 0 ? -Math.PI * 0.62 : Math.PI * 1.62);
    cup.add(h);
  }
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), base);
  b1.position.y = 0.08;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.36), base);
  b2.position.y = 0.23;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.01), metal);
  plate.position.set(0, 0.09, 0.255);
  const star = new THREE.Mesh(starGeometry(0.15, 0.065, 0.05), metal);
  star.position.set(0, 1.34, 0);
  cup.add(b1, b2, plate, star);
  cup.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  cup.userData.star = star;
  return cup;
}
/** a five-point star, extruded */
function starGeometry(r1, r2, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? r2 : r1;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}
/** a medal on a ribbon: the disc with its number (both faces), a V of ribbon above it */
function medalMesh(i, numTex) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: METAL[i], metalness: 0.5, roughness: 0.3, emissive: i === 1 ? 0x2a2f36 : 0x3a1c00, emissiveIntensity: 0.6 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 32).rotateX(Math.PI / 2), metal);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 32), metal);
  g.add(disc, rim);
  if (numTex) {
    const face = new THREE.MeshBasicMaterial({ map: numTex[i], transparent: true, depthWrite: false });
    for (const s of [1, -1]) {
      const f = new THREE.Mesh(new THREE.CircleGeometry(0.27, 28), face);
      f.position.z = s * 0.04;
      if (s < 0) f.rotation.y = Math.PI;
      g.add(f);
    }
  }
  const ribbon = new THREE.MeshStandardMaterial({ color: [0xd63a4a, 0x2e6fd6, 0x2f9e57][i], roughness: 0.7, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.7), ribbon);
    r.position.set(s * 0.13, 0.55, -0.02);
    r.rotation.z = s * 0.32;
    g.add(r);
  }
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  return g;
}

export function createPodium(scene) {
  const group = new THREE.Group();
  group.name = 'podium';
  group.visible = false;
  scene.add(group);
  /** the steps, the banner and the beams: shifted half a step when only two cars stand on it */
  const stage = new THREE.Group();
  group.add(stage);

  // the three steps: a white block with a gold / silver / bronze top, a step each (the 3rd can stand empty)
  const stepMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  const steps = [];
  for (let i = 0; i < 3; i++) {
    const h = HEIGHTS[i];
    const m = new THREE.Mesh(mergeGeometries([
      coloured(new THREE.BoxGeometry(STEP_W - 0.05, h, STEP_D).translate(SLOT_X[i], h / 2, 0), 0xf3efe6),
      coloured(new THREE.BoxGeometry(STEP_W + 0.08, 0.14, STEP_D + 0.12).translate(SLOT_X[i], h, 0), TRIM[i]),
      coloured(new THREE.BoxGeometry(STEP_W + 0.02, 0.1, 0.06).translate(SLOT_X[i], 0.05, STEP_D / 2 + 0.03), TRIM[i]),
    ], false), stepMat);
    m.castShadow = true;
    m.receiveShadow = true;
    stage.add(m);
    steps.push(m);
  }
  // a red carpet up to the steps
  const carpet = new THREE.Mesh(new THREE.BoxGeometry(STEP_W * 3.3, 0.03, 2.6).translate(0, 0.015, STEP_D / 2 + 1.3),
    new THREE.MeshStandardMaterial({ color: 0xb8202e, roughness: 0.85 }));
  carpet.receiveShadow = true;
  stage.add(carpet);

  // the numbers on the fronts, and the same digits for the medals (drawn through textOn so a mirrored race still reads 1 2 3)
  const cols = ['#c98a00', '#77828f', '#9a5a22'];
  const tex = canvasTex(384, 128, (g) => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 104px system-ui, "Arial Black", Arial, sans-serif';
    for (let i = 0; i < 3; i++) {
      g.fillStyle = cols[i];
      textOn(g, 'fillText', String(i + 1), 64 + i * 128, 70);
    }
  }, { clamp: true });
  const nums = [];
  if (tex) {
    for (let i = 0; i < 3; i++) {
      const s = Math.min(1.1, HEIGHTS[i] * 0.85);
      const p = new THREE.PlaneGeometry(s, s).translate(SLOT_X[i], HEIGHTS[i] * 0.5 - 0.04, STEP_D / 2 + 0.012);
      const uv = p.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 3);
      const m = new THREE.Mesh(p, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      stage.add(m);
      nums.push(m);
    }
  }
  const medalTex = [0, 1, 2].map((i) => canvasTex(128, 128, (g) => {
    g.fillStyle = ['#ffe08a', '#f1f4f7', '#f0b27a'][i];
    g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
    g.strokeStyle = cols[i]; g.lineWidth = 6;
    g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 78px system-ui, "Arial Black", Arial, sans-serif';
    g.fillStyle = cols[i];
    textOn(g, 'fillText', String(i + 1), 64, 70);
  }, { clamp: true }));

  // the banner: two striped posts and a "Winners" sign between them, a string of flags under it
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xffc93c, metalness: 0.4, roughness: 0.35, emissive: 0x3a2600, emissiveIntensity: 0.5 });
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, BANNER_Y + 0.9, 12), postMat);
    post.position.set(s * POST_X, (BANNER_Y + 0.9) / 2, BACK_Z);
    post.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), capMat);
    cap.position.set(s * POST_X, BANNER_Y + 1.0, BACK_Z);
    stage.add(post, cap);
  }
  const signTex = canvasTex(1024, 192, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#ff4a5e'); gr.addColorStop(1, '#c4172d');
    g.fillStyle = gr;
    g.beginPath();
    if (g.roundRect) g.roundRect(6, 6, w - 12, h - 12, 34); else g.rect(6, 6, w - 12, h - 12);
    g.fill();
    g.lineWidth = 10; g.strokeStyle = '#ffd24a'; g.stroke();
    g.fillStyle = '#ffd24a';
    for (const x of [90, w - 90]) {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 22 : 52;
        g.lineTo(x + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
      }
      g.fill();
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 900 118px system-ui, "Arial Black", Arial, sans-serif';
    g.fillStyle = 'rgba(0,0,0,.25)';
    textOn(g, 'fillText', 'WINNERS', w / 2 + 5, h / 2 + 12);
    g.fillStyle = '#ffffff';
    textOn(g, 'fillText', 'WINNERS', w / 2, h / 2 + 6);
  }, { clamp: true });
  const signW = POST_X * 2 - 0.4, signH = signW * (192 / 1024);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), new THREE.MeshStandardMaterial({ map: signTex || null, color: signTex ? 0xffffff : 0xd63a4a, roughness: 0.6, emissive: 0xffffff, emissiveMap: signTex || null, emissiveIntensity: 0.25 }));
  sign.position.set(0, BANNER_Y + 0.25, BACK_Z + 0.02);
  sign.castShadow = true;
  stage.add(sign);
  {
    // the flags: little triangles along a sagging string between the posts
    const tris = [], n = 15;
    for (let i = 0; i < n; i++) {
      const u0 = (i + 0.1) / n, u1 = (i + 0.9) / n, um = (i + 0.5) / n;
      const x = (u) => -POST_X + u * POST_X * 2, y = (u) => BANNER_Y - 0.8 - Math.sin(u * Math.PI) * 0.32;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([x(u0), y(u0), 0, x(um), y(um) - 0.42, 0, x(u1), y(u1), 0], 3));
      g.computeVertexNormals();
      tris.push(coloured(g, [0xff4a5e, 0xffc93c, 0x2e7de8, 0x40c46b, 0xa45cff][i % 5]));
    }
    const flags = new THREE.Mesh(mergeGeometries(tris, false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }));
    flags.position.z = BACK_Z + 0.06;
    stage.add(flags);
  }

  // two light beams sweeping the sky from behind the steps
  const beamTex = canvasTex(4, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.6, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, { clamp: true });
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8, map: beamTex || null, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beams = [-1, 1].map((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * (POST_X + 0.9), 0, BACK_Z - 0.8);
    // a cone with its tip at the pivot, opening upwards (the texture fades it out towards the top)
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.12, 11, 20, 1, true).translate(0, 5.5, 0), beamMat);
    cone.renderOrder = 9;
    pivot.add(cone);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.4, 14), new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.6 }));
    lamp.position.y = 0.2;
    pivot.add(lamp);
    stage.add(pivot);
    return { pivot, cone, s };
  });

  const trophy = trophyMesh();
  group.add(trophy);
  const medals = [null, medalMesh(1, medalTex[1] ? medalTex : null), medalMesh(2, medalTex[2] ? medalTex : null)];
  group.add(medals[1], medals[2]);

  const confetti = new Particles(1400, false);
  confetti.points.renderOrder = 12;
  scene.add(confetti.points);
  const sparks = new Particles(1600, true);
  sparks.points.renderOrder = 13;
  scene.add(sparks.points);

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), centre = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const box = new THREE.Box3();
  let st = null;
  /** called when a firework bursts (a sound) */
  let onBurst = /** @type {null | ((x: number) => void)} */ (null);

  /** a world point from the podium's own coordinates (x right, y up, z towards the camera) */
  const at = (x, y, z, out = tmp) => out.set(x, y, z).applyMatrix4(group.matrixWorld);

  function cannon(side, n) {
    // from the top of a post, towards the middle and up
    const k = st.k;
    at(side * POST_X, BANNER_Y + 0.9, BACK_Z + 0.3);
    at(-side * 2.2, 3.2, 4, tmp2).sub(tmp).normalize();
    for (let i = 0; i < n; i++) {
      const c = CONFETTI[(Math.random() * CONFETTI.length) | 0];
      const sp = (6 + Math.random() * 7) * k;
      confetti.emit(tmp.x, tmp.y, tmp.z,
        tmp2.x * sp + (Math.random() - 0.5) * 3 * k, tmp2.y * sp + 3 + Math.random() * 4, tmp2.z * sp + (Math.random() - 0.5) * 3 * k,
        3 + Math.random() * 1.8, 0.16 + Math.random() * 0.1, 0.13, c[0], c[1], c[2], 1, 5, 1.7);
    }
  }
  function rain(n) {
    // confetti drifting down over the whole podium
    const k = st.k;
    for (let i = 0; i < n; i++) {
      const c = CONFETTI[(Math.random() * CONFETTI.length) | 0];
      at((Math.random() - 0.5) * STEP_W * 4, 7.5 + Math.random() * 2, (Math.random() - 0.5) * 6);
      confetti.emit(tmp.x, tmp.y, tmp.z, (Math.random() - 0.5) * 1.5 * k, -0.6 - Math.random(), (Math.random() - 0.5) * 1.5 * k,
        4.5 + Math.random() * 2, 0.15 + Math.random() * 0.09, 0.12, c[0], c[1], c[2], 1, 1.2, 0.8);
    }
  }
  function launch() {
    const s = Math.random() < 0.5 ? -1 : 1;
    st.rockets.push({
      x: s * (1.5 + Math.random() * 6), y: 0.5, z: BACK_Z - 1.5 - Math.random() * 3,
      vy: 9 + Math.random() * 3, top: 6.8 + Math.random() * 2.4, c: SPARKS[(Math.random() * SPARKS.length) | 0], vx: -s * Math.random() * 0.8,
    });
  }
  function explode(r) {
    const k = st.k;
    at(r.x, r.y, r.z);
    const n = 110, sp = (5 + Math.random() * 2) * k;
    const c2 = SPARKS[(Math.random() * SPARKS.length) | 0];
    for (let i = 0; i < n; i++) {
      // even directions on a sphere
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, q = Math.sqrt(1 - u * u);
      const c = i % 4 === 0 ? c2 : r.c, v = sp * (0.85 + Math.random() * 0.15);
      sparks.emit(tmp.x, tmp.y, tmp.z, Math.cos(a) * q * v, u * v, Math.sin(a) * q * v,
        1.1 + Math.random() * 0.6, 0.34 * k, 0.04, c[0], c[1], c[2], 1, 3.2, 1.6);
    }
    // a white flash in the middle
    sparks.emit(tmp.x, tmp.y, tmp.z, 0, 0, 0, 0.25, 2.4 * k, 0.4, 1, 1, 1, 0.9, 0, 0);
    if (onBurst) onBurst(r.x);
  }

  return {
    get onBurst() { return onBurst; },
    set onBurst(fn) { onBurst = fn; },
    get active() { return !!st; },
    /** seconds since it came up */
    get time() { return st ? st.t : 0; },
    /** how many cars stand on it */
    get places() { return st ? st.top.length : 0; },
    /**
     * @param {any} track the race's track
     * @param {any[]} cars every car of the race
     * @param {any[]} top the first three (or two), in order (fewer shows nothing)
     * @param {any[]} [clutter] objects to hide meanwhile (the item boxes: the start line is full of them)
     */
    show(track, cars, top, clutter = []) {
      if (st) this.hide();
      top = (top || []).filter((c) => c && c.mesh).slice(0, 3);
      if (top.length < 2 || !track || !track.sample) return false;
      const s = track.sample((7 / Math.max(60, track.length || 400)) % 1);
      fwd.set(s.tangent.x, 0, s.tangent.z).normalize();
      right.set(s.right.x, 0, s.right.z).normalize();
      const k = Math.max(0.55, Math.min(1, (s.halfWidth * 2 * 0.9) / (STEP_W * 3)));
      group.position.set(s.pos.x, s.pos.y + 0.02, s.pos.z);
      group.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0);
      group.scale.setScalar(k);
      group.visible = true;
      // two cars: the 3rd step goes, the other two move over to stand in the middle
      const two = top.length === 2;
      steps[2].visible = !two;
      if (nums[2]) nums[2].visible = !two;
      stage.position.x = two ? STEP_W / 2 : 0;
      medals[2].visible = false;
      medals[1].visible = false;
      trophy.visible = false;
      group.updateMatrixWorld(true);
      st = {
        t: 0, k, top, cars, two,
        saved: cars.map((c) => ({ v: c.mesh.visible, p: c.mesh.position.clone(), q: c.mesh.quaternion.clone(), o: c.mesh.rotation.order })),
        // each car's height, for the trophy and the medals over it
        tall: top.map((c) => { box.setFromObject(c.mesh); return Math.max(0.6, Math.min(2.5, box.max.y - box.min.y)); }),
        yaw: group.rotation.y, next: 0, rainNext: 0.4, fwNext: 0.9, rockets: [], cannons: [0.2, 0.35, 2.6],
        clutter: clutter.filter(Boolean).map((o) => ({ o, v: o.visible })),
      };
      for (const c of st.clutter) c.o.visible = false;
      this.update(0, null);
      return true;
    },
    /** poses the cars, throws confetti and fireworks and, with a camera, frames the podium */
    update(dt, camera) {
      if (!st) return;
      st.t += dt;
      const t = st.t, k = st.k, n = st.top.length;
      for (const c of st.cars) if (c.mesh && !st.top.includes(c)) c.mesh.visible = false;
      for (let i = 0; i < n; i++) {
        const m = st.top[i].mesh;
        // each car drops onto its step with a bounce, then has its moment
        const land = LAND[i], fall = Math.max(0, land - t) / 0.45;
        let dy = fall > 0 ? Math.pow(Math.min(1, fall), 2) * 6 : bump(t, land, 0.28) * 0.22;
        let yaw = 0, pitch = 0, roll = 0;
        if (i === 0) {
          // the winner: a jump with a full turn, a barrel roll, then a little hop now and then
          dy += bump(t, 1.35, 0.9) * 1.5;
          yaw += easeOut(span(t, 1.35, 0.9)) * Math.PI * 2;
          dy += bump(t, 3.1, 0.85) * 1.1;
          roll += easeOut(span(t, 3.1, 0.85)) * Math.PI * 2;
          const later = t > 4.4 ? (t - 4.4) % 4 : -1;
          dy += later >= 0 ? bump(later, 0, 0.6) * 0.5 : 0;
          yaw += later >= 0 ? Math.sin(Math.min(1, later / 0.6) * Math.PI) * 0.35 : 0;
        } else if (i === 1) {
          // 2nd: rears up on its back wheels, twice
          const w = bump(t, 1.9, 0.7) + bump(t, 4.0, 0.7) + (t > 5 ? bump((t - 5) % 5, 0, 0.7) : 0);
          pitch -= w * 0.45;
          dy += w * 0.3;
        } else {
          // 3rd: a happy wiggle and a hop
          const w = span(t, 2.3, 0.9) < 1 && t > 2.3 ? Math.sin((t - 2.3) * 22) * 0.22 * (1 - span(t, 2.3, 0.9)) : 0;
          yaw += w;
          dy += bump(t, 2.5, 0.45) * 0.35 + (t > 6 ? bump((t - 6) % 5, 0, 0.45) * 0.3 : 0);
        }
        at(SLOT_X[i] + stage.position.x, HEIGHTS[i] + 0.1 + dy, 0.1);
        m.visible = true;
        m.position.copy(tmp);
        const turn = i === 1 ? 0.28 : i === 2 ? -0.28 : 0;
        m.rotation.order = 'YXZ';
        m.rotation.set(pitch, st.yaw + turn + yaw, roll);
      }
      // the trophy over the winner, a medal over each of the others: they pop up after the car lands, and turn
      for (let i = 0; i < n; i++) {
        const o = i === 0 ? trophy : medals[i];
        const s = pop(span(t, LAND[i] + 0.5, 0.55));
        o.visible = s > 0.01;
        if (!o.visible) continue;
        const x = SLOT_X[i] + stage.position.x;
        const y = HEIGHTS[i] + st.tall[i] / k + (i === 0 ? 0.15 : 0.7) + Math.sin(t * 2.2 + i) * 0.08;
        o.position.set(x, y, 0.1);
        o.scale.setScalar(s * (i === 0 ? 1.35 : 1.25));
        o.rotation.set(0, t * (i === 0 ? 1.4 : 1.8) + i, 0);
        if (i === 0 && trophy.userData.star) trophy.userData.star.rotation.z = Math.sin(t * 3) * 0.2;
      }
      // a glint now and then on the trophy
      if (trophy.visible && dt > 0 && Math.random() < dt * 9) {
        at(SLOT_X[0] + stage.position.x + (Math.random() - 0.5) * 0.9, HEIGHTS[0] + st.tall[0] / k + 0.55 + Math.random() * 1.3, 0.1 + (Math.random() - 0.5) * 0.6);
        sparks.emit(tmp.x, tmp.y, tmp.z, 0, 0.3, 0, 0.5, 0.32 * k, 0.02, 1, 0.92, 0.6, 1, 0, 0);
      }
      // the beams sweep
      for (const b of beams) {
        b.pivot.rotation.set(Math.sin(t * 0.9 + b.s) * 0.2 - 0.3, 0, -b.s * (0.32 + Math.sin(t * 0.7 * (b.s > 0 ? 1 : 1.3)) * 0.28));
      }
      // confetti: a cannon blast from each post as the podium comes up (and again later), then a steady fall
      while (st.cannons.length && t >= st.cannons[0]) {
        st.cannons.shift();
        cannon(-1, 110);
        cannon(1, 110);
      }
      st.rainNext -= dt;
      if (st.rainNext <= 0) {
        st.rainNext = t < PODIUM_SECONDS ? 0.12 : 0.3;
        rain(t < PODIUM_SECONDS ? 10 : 5);
      }
      // fireworks behind the podium: often while it has the screen, now and then behind the results
      st.fwNext -= dt;
      if (st.fwNext <= 0) {
        st.fwNext = t < PODIUM_SECONDS ? 0.4 + Math.random() * 0.35 : 1.2 + Math.random() * 1.2;
        launch();
      }
      for (let j = st.rockets.length - 1; j >= 0; j--) {
        const r = st.rockets[j];
        r.y += r.vy * dt;
        r.x += r.vx * dt;
        r.vy = Math.max(3, r.vy - 4 * dt);
        at(r.x, r.y, r.z);
        sparks.emit(tmp.x, tmp.y, tmp.z, (Math.random() - 0.5) * 0.4, -1, (Math.random() - 0.5) * 0.4, 0.45, 0.2 * k, 0.03, 1, 0.8, 0.45, 0.9, 0, 0);
        if (r.y >= r.top) { explode(r); st.rockets.splice(j, 1); }
      }
      confetti.update(dt);
      sparks.update(dt);
      if (camera) {
        // from high and far, down to the front of the steps; then a slow sway from side to side
        const aspect = camera.aspect || 16 / 9;
        const fit = Math.min(2.1, Math.max(1, 1.62 / aspect));
        const lift = 2.75 * k;
        centre.set(0, 0, 0).applyMatrix4(group.matrixWorld);
        centre.y += lift;
        const ease = easeOut(t / 2.2);
        const R = ((15.5 - 5 * ease) * k + 1.5) * fit;
        const a = Math.sin(t * 0.3 + 0.5) * 0.42;
        camera.position.set(
          centre.x + (fwd.x * Math.cos(a) + right.x * Math.sin(a)) * R,
          centre.y + (0.4 + 3.2 * (1 - ease)) * k,
          centre.z + (fwd.z * Math.cos(a) + right.z * Math.sin(a)) * R);
        camera.lookAt(centre);
        camera.fov += (42 - camera.fov) * Math.min(1, dt * 4);
        camera.updateProjectionMatrix();
      }
    },
    /** the cars go back where the race has them */
    hide() {
      if (!st) return;
      st.cars.forEach((c, i) => {
        const s = st.saved[i];
        if (s && c.mesh) { c.mesh.visible = s.v; c.mesh.rotation.order = s.o; c.mesh.position.copy(s.p); c.mesh.quaternion.copy(s.q); }
      });
      for (const c of st.clutter) c.o.visible = c.v;
      st = null;
      group.visible = false;
      confetti.count = 0;
      confetti.update(0);
      sparks.count = 0;
      sparks.update(0);
    },
  };
}
