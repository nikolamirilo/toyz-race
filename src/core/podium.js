// Toyz Race — the podium: when a race ends, its top three cars stand on three numbered steps on the road just past
// the start line, with confetti, before the results come up (and behind them afterwards).
//
// It only moves meshes, like the replay: the race underneath is left alone (a single-player world holds still, a
// network race keeps running), and hide() puts every car back where the race has it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Particles } from '../race/particles.js';
import { canvasTex, textOn } from '../tracks/util.js';

const STEP_W = 3.1, STEP_D = 3.6;
const HEIGHTS = [1.3, 0.9, 0.6];          // 1st, 2nd, 3rd
const SLOT_X = [0, -STEP_W, STEP_W];      // 1st in the middle, 2nd on its right hand, 3rd on its left
const TRIM = [0xffc93c, 0xcfd6de, 0xd08a4a];
const CONFETTI = [[1, 0.29, 0.36], [0.18, 0.49, 0.91], [1, 0.79, 0.24], [0.25, 0.77, 0.42], [0.64, 0.36, 1], [1, 1, 1]];
/** seconds the podium has the screen to itself before the results */
export const PODIUM_SECONDS = 4.2;

function coloured(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export function createPodium(scene) {
  const group = new THREE.Group();
  group.name = 'podium';
  group.visible = false;
  scene.add(group);

  // the three steps: a white block with a gold / silver / bronze top
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const h = HEIGHTS[i];
    parts.push(coloured(new THREE.BoxGeometry(STEP_W - 0.05, h, STEP_D).translate(SLOT_X[i], h / 2, 0), 0xf3efe6));
    parts.push(coloured(new THREE.BoxGeometry(STEP_W + 0.08, 0.14, STEP_D + 0.12).translate(SLOT_X[i], h, 0), TRIM[i]));
  }
  const steps = new THREE.Mesh(mergeGeometries(parts, false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 }));
  steps.castShadow = true;
  steps.receiveShadow = true;
  group.add(steps);

  // the numbers on the fronts (one texture of three tiles; drawn through textOn so a mirrored race still reads 1 2 3)
  const tex = canvasTex(384, 128, (g) => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 104px system-ui, "Arial Black", Arial, sans-serif';
    const cols = ['#c98a00', '#77828f', '#9a5a22'];
    for (let i = 0; i < 3; i++) {
      g.fillStyle = cols[i];
      textOn(g, 'fillText', String(i + 1), 64 + i * 128, 70);
    }
  }, { clamp: true });
  if (tex) {
    const nums = [];
    for (let i = 0; i < 3; i++) {
      const s = Math.min(1.1, HEIGHTS[i] * 0.85);
      const p = new THREE.PlaneGeometry(s, s).translate(SLOT_X[i], HEIGHTS[i] * 0.5 - 0.04, STEP_D / 2 + 0.012);
      const uv = p.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 3);
      nums.push(p);
    }
    group.add(new THREE.Mesh(mergeGeometries(nums, false), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
  }

  const confetti = new Particles(700, false);
  confetti.points.renderOrder = 12;
  scene.add(confetti.points);

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), centre = new THREE.Vector3(), tmp = new THREE.Vector3();
  let st = null;

  function burst(x, y, z, n, spread) {
    for (let i = 0; i < n; i++) {
      const c = CONFETTI[(Math.random() * CONFETTI.length) | 0];
      const a = Math.random() * Math.PI * 2, s = Math.random() * spread;
      confetti.emit(x, y, z, Math.cos(a) * s, 3 + Math.random() * 5, Math.sin(a) * s, 2.2 + Math.random() * 1.6,
        0.11 + Math.random() * 0.08, 0.09, c[0], c[1], c[2], 1, 5.5, 1.6);
    }
  }

  return {
    get active() { return !!st; },
    /** seconds since it came up */
    get time() { return st ? st.t : 0; },
    /**
     * @param {any} track the race's track
     * @param {any[]} cars every car of the race
     * @param {any[]} top the first three, in order (fewer shows nothing)
     * @param {any[]} [clutter] objects to hide meanwhile (the item boxes: the start line is full of them)
     */
    show(track, cars, top, clutter = []) {
      if (st) this.hide();
      top = (top || []).filter((c) => c && c.mesh).slice(0, 3);
      if (top.length < 3 || !track || !track.sample) return false;
      const s = track.sample((7 / Math.max(60, track.length || 400)) % 1);
      fwd.set(s.tangent.x, 0, s.tangent.z).normalize();
      right.set(s.right.x, 0, s.right.z).normalize();
      const k = Math.max(0.55, Math.min(1, (s.halfWidth * 2 * 0.9) / (STEP_W * 3)));
      group.position.set(s.pos.x, s.pos.y + 0.02, s.pos.z);
      group.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0);
      group.scale.setScalar(k);
      group.visible = true;
      group.updateMatrixWorld(true);
      st = {
        t: 0, k, top, cars,
        saved: cars.map((c) => ({ v: c.mesh.visible, p: c.mesh.position.clone(), q: c.mesh.quaternion.clone() })),
        yaw: group.rotation.y, next: 0,
        clutter: clutter.filter(Boolean).map((o) => ({ o, v: o.visible })),
      };
      for (const c of st.clutter) c.o.visible = false;
      this.update(0, null);
      return true;
    },
    /** poses the cars, throws confetti and, with a camera, frames the podium */
    update(dt, camera) {
      if (!st) return;
      st.t += dt;
      const t = st.t, k = st.k;
      for (const c of st.cars) if (c.mesh && !st.top.includes(c)) c.mesh.visible = false;
      for (let i = 0; i < 3; i++) {
        const m = st.top[i].mesh;
        // the winner hops for joy; the others give a small bounce as they land
        const hop = i === 0 ? Math.abs(Math.sin(t * 5.2)) * 0.32 * Math.max(0, 1 - t / 3.2) : Math.max(0, Math.sin(Math.min(Math.PI, t * 4 - i))) * 0.12;
        tmp.set(SLOT_X[i], HEIGHTS[i] + 0.1 + hop, 0.1).applyMatrix4(group.matrixWorld);
        m.visible = true;
        m.position.copy(tmp);
        m.rotation.set(0, st.yaw + (i === 1 ? 0.28 : i === 2 ? -0.28 : Math.sin(t * 2.6) * 0.1 * Math.max(0, 1 - t / 3.2)), 0);
      }
      // confetti from both sides while it has the screen, then a thin drizzle
      st.next -= dt;
      if (st.next <= 0) {
        st.next = t < PODIUM_SECONDS ? 0.16 : 0.7;
        const n = t < PODIUM_SECONDS ? 16 : 6;
        for (const side of [-1, 1]) {
          tmp.set(side * (STEP_W * 1.9), 3.4, 0.6).applyMatrix4(group.matrixWorld);
          burst(tmp.x, tmp.y, tmp.z, n, 2.8 * k);
        }
      }
      confetti.update(dt);
      if (camera) {
        centre.set(0, 1.5, 0).applyMatrix4(group.matrixWorld);
        const ease = 1 - Math.pow(1 - Math.min(1, t / 1.6), 3);
        const R = (12.5 - 4.2 * ease) * k + 1.5;
        const a = Math.sin(t * 0.32 + 0.6) * 0.5;
        camera.position.set(
          centre.x + (fwd.x * Math.cos(a) + right.x * Math.sin(a)) * R,
          centre.y + 0.9 + 1.1 * (1 - ease),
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
        if (s && c.mesh) { c.mesh.visible = s.v; c.mesh.position.copy(s.p); c.mesh.quaternion.copy(s.q); }
      });
      for (const c of st.clutter) c.o.visible = c.v;
      st = null;
      group.visible = false;
      confetti.count = 0;
      confetti.update(0);
    },
  };
}
