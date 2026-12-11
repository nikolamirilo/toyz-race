import * as THREE from 'three';

// Tyre marks: one ring buffer of quads shared by every car (a single draw call). Each rear wheel of a car that is
// sliding on the ground lays a strip; old quads are overwritten and fade by age in the vertex colours.

const MAX_QUADS = 1600;
const MIN_SEG = 0.45;       // units travelled before a new quad is laid
const WIDTH = 0.26;
const LIFE = 14;            // seconds a mark stays fully visible before the ring wraps or it fades

export function createSkidMarks(scene) {
  const positions = new Float32Array(MAX_QUADS * 4 * 3);
  const colors = new Float32Array(MAX_QUADS * 4 * 4);
  const born = new Float32Array(MAX_QUADS);
  const indices = new Uint16Array(MAX_QUADS * 6);
  for (let q = 0; q < MAX_QUADS; q++) {
    const v = q * 4, i = q * 6;
    indices[i] = v; indices[i + 1] = v + 2; indices[i + 2] = v + 1;
    indices[i + 3] = v + 1; indices[i + 4] = v + 2; indices[i + 5] = v + 3;
  }
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'skid-marks';
  scene.add(mesh);

  let head = 0;
  let count = 0;
  let clock = 0;
  let dirtyMin = Infinity, dirtyMax = -1;
  const wheels = new Map(); // car -> [left, right] { x, y, z, lx, lz, rx, rz, on }
  const tmpColor = new THREE.Color();

  function wheelState(car) {
    let w = wheels.get(car);
    if (!w) { w = [{ on: false }, { on: false }]; wheels.set(car, w); }
    return w;
  }

  function addQuad(a, x, y, z, nx, nz, color, alpha) {
    const q = head;
    head = (head + 1) % MAX_QUADS;
    count = Math.min(MAX_QUADS, count + 1);
    const p = q * 12;
    const hw = WIDTH * 0.5;
    // previous edge
    positions[p] = a.x + a.nx * hw; positions[p + 1] = a.y; positions[p + 2] = a.z + a.nz * hw;
    positions[p + 3] = a.x - a.nx * hw; positions[p + 4] = a.y; positions[p + 5] = a.z - a.nz * hw;
    // new edge
    positions[p + 6] = x + nx * hw; positions[p + 7] = y; positions[p + 8] = z + nz * hw;
    positions[p + 9] = x - nx * hw; positions[p + 10] = y; positions[p + 11] = z - nz * hw;
    const c = q * 16;
    tmpColor.setHex(color);
    for (let k = 0; k < 4; k++) {
      colors[c + k * 4] = tmpColor.r; colors[c + k * 4 + 1] = tmpColor.g; colors[c + k * 4 + 2] = tmpColor.b;
      colors[c + k * 4 + 3] = k < 2 ? a.alpha : alpha;
    }
    born[q] = clock;
    if (q < dirtyMin) dirtyMin = q;
    if (q > dirtyMax) dirtyMax = q;
  }

  const api = {
    enabled: true,
    /** Call once per frame for each car. `intensity` 0..1 (0 = no mark), `color` 0xRRGGBB. */
    track(car, intensity, color = 0x1d1d22) {
      const w = wheelState(car);
      if (!api.enabled || intensity <= 0.05 || !car.onGround) { w[0].on = false; w[1].on = false; return; }
      const s = Math.sin(car.heading), c = Math.cos(car.heading);
      const r = car.radius || 1;
      const back = r * 0.72, side = r * 0.5;
      const alpha = Math.min(0.55, 0.12 + intensity * 0.45);
      for (let i = 0; i < 2; i++) {
        const sgn = i === 0 ? 1 : -1;
        // forward (s, c); left (c, -s)
        const x = car.pos.x - s * back + c * side * sgn;
        const z = car.pos.z - c * back - s * side * sgn;
        const y = car.pos.y + 0.035;
        const st = w[i];
        if (!st.on) {
          st.on = true; st.x = x; st.y = y; st.z = z; st.nx = c; st.nz = -s; st.alpha = 0;
          continue;
        }
        const dx = x - st.x, dz = z - st.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < MIN_SEG * MIN_SEG) continue;
        if (d2 > 9) { st.x = x; st.y = y; st.z = z; st.alpha = 0; continue; } // teleport / respawn
        const d = Math.sqrt(d2);
        const nx = -dz / d, nz = dx / d; // perpendicular to the direction of travel
        addQuad(st, x, y, z, nx, nz, color, alpha);
        st.x = x; st.y = y; st.z = z; st.nx = nx; st.nz = nz; st.alpha = alpha;
      }
    },
    update(dt) {
      clock += dt;
      // fade the oldest marks: walk a slice of the ring each frame so the cost stays flat
      if (count === 0) return;
      const slice = 96;
      for (let n = 0; n < slice; n++) {
        const q = (fadeCursor = (fadeCursor + 1) % MAX_QUADS);
        if (q >= count && count < MAX_QUADS) continue;
        const age = clock - born[q];
        if (age < LIFE) continue;
        const k = Math.max(0, 1 - (age - LIFE) / 6);
        const c = q * 16;
        let changed = false;
        for (let v = 0; v < 4; v++) {
          const a = colors[c + v * 4 + 3];
          const na = Math.min(a, (v < 2 ? 0.55 : 0.55) * k);
          if (na !== a) { colors[c + v * 4 + 3] = na; changed = true; }
        }
        if (changed) { if (q < dirtyMin) dirtyMin = q; if (q > dirtyMax) dirtyMax = q; }
      }
      if (dirtyMax >= 0) {
        posAttr.clearUpdateRanges(); colAttr.clearUpdateRanges();
        posAttr.addUpdateRange(dirtyMin * 12, (dirtyMax - dirtyMin + 1) * 12);
        colAttr.addUpdateRange(dirtyMin * 16, (dirtyMax - dirtyMin + 1) * 16);
        posAttr.needsUpdate = true; colAttr.needsUpdate = true;
        dirtyMin = Infinity; dirtyMax = -1;
      }
    },
    clear() {
      positions.fill(0); colors.fill(0); born.fill(0);
      head = 0; count = 0; wheels.clear();
      posAttr.clearUpdateRanges(); colAttr.clearUpdateRanges();
      posAttr.needsUpdate = true; colAttr.needsUpdate = true;
    },
    mesh,
  };
  let fadeCursor = 0;
  return api;
}
