import * as THREE from 'three';

// Light ribbons behind boosting cars (and the drift-charge colour while sliding). All ribbons live in one additive
// mesh: every car gets a fixed slot of POINTS samples; a slot that is not emitting fades its tail away.

const SLOTS = 10;
const POINTS = 18;
const SAMPLE = 1 / 60;   // seconds between samples
const LIFE = POINTS * SAMPLE;

export const TRAIL_COLORS = {
  boost: 0xffa040,
  tier1: 0x4fb6ff,
  tier2: 0xff9a2e,
  tier3: 0xff5ad2,
  hoop: 0x7dffb0,
};

export function createTrails(scene) {
  const verts = SLOTS * POINTS * 2;
  const positions = new Float32Array(verts * 3);
  const colors = new Float32Array(verts * 4);
  const idx = [];
  for (let s = 0; s < SLOTS; s++) {
    for (let p = 0; p < POINTS - 1; p++) {
      const a = (s * POINTS + p) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, fog: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.name = 'trails';
  scene.add(mesh);

  // per slot: ring of samples { x, y, z, sx, sz (side vector), age, w, color }
  const slots = [];
  for (let s = 0; s < SLOTS; s++) {
    const pts = [];
    for (let p = 0; p < POINTS; p++) pts.push({ x: 0, y: -1e4, z: 0, sx: 0, sz: 0, age: 99, w: 0, r: 0, g: 0, b: 0 });
    slots.push({ car: null, pts, head: 0, acc: 0, idle: 99 });
  }
  const byCar = new Map();
  const c = new THREE.Color();

  function slotFor(car) {
    let s = byCar.get(car);
    if (s) return s;
    // reuse the slot that has been idle longest
    let best = null;
    for (const sl of slots) if (!best || sl.idle > best.idle) best = sl;
    if (best.car) byCar.delete(best.car);
    best.car = car; best.idle = 0; best.acc = 0;
    for (const p of best.pts) { p.age = 99; p.w = 0; }
    byCar.set(car, best);
    return best;
  }

  return {
    mesh,
    enabled: true,
    /**
     * Call once per frame per car. `strength` 0..1 (0 = not emitting), `color` 0xRRGGBB. Only cars that emit take a
     * slot; others keep fading.
     */
    emit(car, strength, color, dt) {
      if (!this.enabled) strength = 0;
      let sl = byCar.get(car);
      if (strength <= 0.02) { if (sl) sl.idle += dt; return; }
      sl = sl || slotFor(car);
      sl.idle = 0;
      sl.acc += dt;
      const s = Math.sin(car.heading), co = Math.cos(car.heading);
      const r = car.radius || 1;
      c.setHex(color);
      // sample the tail point behind the car
      const x = car.pos.x - s * r * 0.95, z = car.pos.z - co * r * 0.95, y = car.pos.y + 0.32 * (car.sizeMul || 1);
      if (sl.acc >= SAMPLE) {
        sl.acc = 0;
        sl.head = (sl.head + 1) % POINTS;
      }
      const p = sl.pts[sl.head];
      p.x = x; p.y = y; p.z = z; p.sx = co; p.sz = -s; p.age = 0;
      p.w = (0.22 + 0.25 * strength) * (car.sizeMul || 1);
      p.r = c.r * strength; p.g = c.g * strength; p.b = c.b * strength;
    },
    update(dt) {
      for (let si = 0; si < SLOTS; si++) {
        const sl = slots[si];
        if (sl.car && sl.idle > LIFE + 0.2) { byCar.delete(sl.car); sl.car = null; }
        const p0 = sl.pts[sl.head];
        let lx = p0.x, ly = p0.y, lz = p0.z;
        for (let k = 0; k < POINTS; k++) {
          // k = 0 is the newest sample
          const p = sl.pts[(sl.head - k + POINTS) % POINTS];
          p.age += dt;
          const life = 1 - Math.min(1, p.age / LIFE);
          const along = 1 - k / (POINTS - 1);
          const fade = life * along;
          const w = p.w * (0.35 + 0.65 * along);
          const v = (si * POINTS + k) * 2;
          const o = v * 3, oc = v * 4;
          if (fade <= 0 || p.age > 50) {
            // collapse onto the last visible sample with no colour: additive black draws nothing, no stretched faces
            positions[o] = positions[o + 3] = lx; positions[o + 1] = positions[o + 4] = ly; positions[o + 2] = positions[o + 5] = lz;
            for (let e = 0; e < 8; e++) colors[oc + e] = 0;
            continue;
          }
          lx = p.x; ly = p.y; lz = p.z;
          positions[o] = p.x + p.sx * w; positions[o + 1] = p.y; positions[o + 2] = p.z + p.sz * w;
          positions[o + 3] = p.x - p.sx * w; positions[o + 4] = p.y; positions[o + 5] = p.z - p.sz * w;
          for (let e = 0; e < 2; e++) {
            colors[oc + e * 4] = p.r * fade; colors[oc + e * 4 + 1] = p.g * fade; colors[oc + e * 4 + 2] = p.b * fade;
            colors[oc + e * 4 + 3] = fade;
          }
        }
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    },
    clear() {
      byCar.clear();
      for (const sl of slots) { sl.car = null; sl.idle = 99; for (const p of sl.pts) { p.age = 99; p.w = 0; } }
    },
  };
}
