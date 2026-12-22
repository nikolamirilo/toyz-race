// Procedural low-poly toy RC car models. No textures, no DOM: safe to import in node.
//
// Layout of the returned group (origin at ground centre, facing +Z, car's left = +X):
//   group
//     ├─ body pivot (group.userData.body)      <- roll / pitch / squash applied here by Car
//     │    ├─ paint mesh (vertex colours)  ├─ glass  ├─ headlights  ├─ taillights  [├─ glow]
//     │    └─ antenna (group.userData.antenna, pivot at its base)
//     ├─ steer pivot FL -> wheel FL            (group.userData.steerPivots = [fl, fr])
//     ├─ steer pivot FR -> wheel FR
//     ├─ wheel RL
//     ├─ wheel RR                               (group.userData.wheels = [fl, fr, rl, rr])
//     ├─ calipers (one merged mesh; road cars only, they do not spin)
//     └─ contact shadow (group.userData.blob)   <- Car keeps it on the ground under the car
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCarDef } from './defs.js';

const DARK = '#1c1f25';
const RUBBER = '#15161a';
const CHROME = '#d5dae2';
const GREY = '#6c727d';
const CARBON = '#24272e';
const FANG = '#f4f1ea';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------------------------------
// Geometry builder: collects primitives per material bucket and merges each bucket into one geometry.
class Builder {
  constructor() { this.buckets = {}; this.parts = []; }

  /**
   * A moving part (scissor door, lid, turbine, wind-up key): `fn(pb)` draws it into its own builder in car
   * coordinates, and createCarMesh puts it in a group at `pivot` that Car turns (see animateCarParts).
   * opts: { open (radians for 'hinge' / 'chomp'), side (+1 / -1 for 'scissor'), glow (colour of its glow bucket) }
   */
  part(name, anim, pivot, fn, opts = {}) {
    const pb = new Builder();
    fn(pb);
    this.parts.push({ name, anim, pivot, b: pb, ...opts });
    return this;
  }

  add(geom, color, bucket = 'paint', flat = false) {
    // chrome and black trim parts of the body get their own finish (polished metal / satin plastic)
    if (bucket === 'paint') {
      if (color === CHROME) bucket = 'metal';
      else if (color === DARK || color === RUBBER || color === CARBON) bucket = 'trim';
    }
    let g = geom.index ? geom.toNonIndexed() : geom;
    if (flat) g.computeVertexNormals();
    (this.buckets[bucket] || (this.buckets[bucket] = [])).push({ g, color });
    return this;
  }

  // ---- primitives (all return this) ----
  box(w, h, d, x, y, z, color, bucket, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    place(g, x, y, z, rx, ry, rz);
    return this.add(g, color, bucket);
  }

  /** cylinder; axis: 'x' | 'y' | 'z' */
  cyl(r, len, x, y, z, axis, color, bucket, seg = 10, r2 = r) {
    const g = new THREE.CylinderGeometry(r2, r, len, seg);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    else if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, color, bucket);
  }

  /** thin tube between two points */
  tube(ax, ay, az, bx, by, bz, r, color, bucket, seg = 6) {
    _a.set(ax, ay, az); _b.set(bx, by, bz);
    const len = _a.distanceTo(_b);
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    _p.copy(_b).sub(_a).normalize();
    _q.setFromUnitVectors(UP, _p);
    _m.compose(_s.copy(_a).add(_b).multiplyScalar(0.5), _q, _p.set(1, 1, 1));
    g.applyMatrix4(_m);
    return this.add(g, color, bucket);
  }

  sphere(r, x, y, z, color, bucket, sx = 1, sy = 1, sz = 1, seg = 10) {
    const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 3));
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return this.add(g, color, bucket);
  }

  /**
   * Side-profile extrusion: pts = [[z, y], ...] outline seen from the side, extruded across the car (X).
   * taper(z, y) -> x scale lets the plan view narrow toward the nose/tail (gives faceted low-poly normals).
   */
  profile(pts, width, color, bucket, { bevel = 0.03, x = 0, taper = null, bevelSegments = 2 } = {}) {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const depth = Math.max(0.001, width - 2 * bevel);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth, steps: 1, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
      bevelOffset: -bevel, bevelSegments, curveSegments: 4,
    });
    g.translate(0, 0, -depth / 2);
    g.rotateY(-Math.PI / 2); // shape x -> car z, extrusion -> car x
    if (taper) {
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setX(i, pos.getX(i) * taper(pos.getZ(i), pos.getY(i)));
      }
    }
    if (x) g.translate(x, 0, 0);
    return this.add(g, color, bucket, !!taper);
  }

  torus(R, r, x, y, z, color, bucket, rx = 0, ry = 0, seg = 12) {
    const g = new THREE.TorusGeometry(R, r, 6, seg);
    place(g, x, y, z, rx, ry, 0);
    return this.add(g, color, bucket);
  }

  /**
   * a thin arc on the side of the car (plane YZ at `x`), centre (y, z), radius R, tube r, `arc` radians long,
   * centred on angle `mid` (0 = toward the tail, PI/2 = up, PI = toward the nose). Wheel-arch lips, side swooshes.
   */
  arc(R, r, x, y, z, color, bucket = 'paint', arc = Math.PI, mid = Math.PI / 2, seg = 12) {
    const g = new THREE.TorusGeometry(R, r, 5, seg, arc);
    g.rotateZ(mid - arc / 2);
    g.rotateY(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, color, bucket);
  }

  /** half-cylinder fender arching over a wheel (axis along X) */
  fender(r, w, x, y, z, color, bucket) {
    const g = new THREE.CylinderGeometry(r, r, w, 10, 1, false, 0, Math.PI);
    g.rotateZ(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, color, bucket);
  }

  /** both sides: calls fn(sign) for +1 and -1 */
  mirror(fn) { fn(1); fn(-1); return this; }

  build(bucket) {
    const parts = this.buckets[bucket];
    if (!parts || !parts.length) return null;
    let count = 0;
    for (const p of parts) count += p.g.attributes.position.count;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let o = 0;
    for (const p of parts) {
      const n = p.g.attributes.position.count;
      pos.set(p.g.attributes.position.array, o * 3);
      nor.set(p.g.attributes.normal.array, o * 3);
      _c.set(p.color);
      for (let i = 0; i < n; i++) {
        col[(o + i) * 3] = _c.r; col[(o + i) * 3 + 1] = _c.g; col[(o + i) * 3 + 2] = _c.b;
      }
      o += n;
      p.g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

function place(g, x, y, z, rx, ry, rz) {
  if (rx || ry || rz) {
    _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
  } else {
    g.translate(x, y, z);
  }
}

// ---------------------------------------------------------------------------------------------------
// Shared materials (colour lives in vertex colours, so these are shared by every car).
//
// Paint comes in finishes (see `finish` on each paint in defs.js). The detail level picks how it is drawn:
// 'high' uses a clear-coat physical material (about 10 % of frame time on phones, so main.js only asks for it on
// desktop High and the car-select portraits), 'medium' / 'low' a standard material tuned to look close to it.
export const FINISHES = {
  gloss: { roughness: 0.3, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06 },
  metallic: { roughness: 0.34, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.04 },
  pearl: { roughness: 0.26, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.45 },
  satin: { roughness: 0.46, metalness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 },
  matte: { roughness: 0.78, metalness: 0.1, clearcoat: 0, clearcoatRoughness: 1 },
};
let detail = 'medium';
/** 'low' | 'medium' | 'high': how car paint is drawn from now on (see refreshCarMaterials for cars already built). */
export function setCarDetail(q) { detail = q === 'high' || q === 'low' ? q : 'medium'; }
export function getCarDetail() { return detail; }

// Real (shadow-map) shadows from cars. Only the parts big enough to show in a shadow cast one: the body (paint, metal,
// trim) and the wheels. Antennas, lamps, glass, glow strips and brake calipers would add shadow-pass draws for a few
// pixels nobody sees. Phones turn car shadows off altogether and rely on the soft contact shadow under each car.
let carShadows = true;
/** Turn shadow casting on/off for cars built from now on and, given `root`, for the cars already under it. */
export function setCarShadows(on, root) {
  carShadows = !!on;
  if (root) root.traverse((o) => { if (o.isMesh && o.userData.shadowPart) o.castShadow = carShadows; });
  if (BLOB) BLOB.opacity = blobOpacity();
}
// the contact shadow is the only car shadow on phones, so it is a little stronger there
const blobOpacity = () => (carShadows ? 0.7 : 0.8);

let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.9, envMapIntensity: 2.2 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 }),
    wheel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.12 }),
    rim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.4, envMapIntensity: 1.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x142233, roughness: 0.04, metalness: 0.45, envMapIntensity: 2.6 }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff0c0, emissiveIntensity: 1.5, roughness: 0.3 }),
    tail: new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1a1a, emissiveIntensity: TAIL_IDLE, roughness: 0.3 }),
    paint: {},
    glow: {},
  };
  return MATS;
}
/** headlamp glow for every car (night races turn it up; 1.5 is the daytime value) */
export function setHeadGlow(k) { mats().head.emissiveIntensity = k; }
/** tail-lamp glow at rest and with the brakes on (Car eases between them) */
export const TAIL_IDLE = 0.9;
export const TAIL_BRAKE = 3.2;

function paintMat(finish, tier) {
  const f = FINISHES[finish] ? finish : 'gloss';
  const physical = tier === 'high' && FINISHES[f].clearcoat > 0;
  const key = (physical ? 'p:' : 's:') + f;
  const cache = mats().paint;
  if (cache[key]) return cache[key];
  const F = FINISHES[f];
  const m = physical
    ? new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: F.roughness, metalness: F.metalness, envMapIntensity: 1.5,
      clearcoat: F.clearcoat, clearcoatRoughness: F.clearcoatRoughness, iridescence: F.iridescence || 0, iridescenceIOR: 1.6,
    })
    // without a clear coat, a little less roughness stands in for the lacquer's sharp highlight
    : new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: Math.max(0.2, F.roughness - 0.04 * F.clearcoat), metalness: F.metalness,
      envMapIntensity: 1.7,
    });
  m.name = 'paint-' + f;
  cache[key] = m;
  return m;
}

/** after setCarDetail(): give every car under `root` the paint material of the new detail level */
export function refreshCarMaterials(root) {
  if (!root) return;
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.carFinish) o.material = paintMat(o.userData.carFinish, detail);
    else if (o.userData.carWheel) o.material = wheelMats(mats(), detail);
  });
}

function glowMat(color) {
  const m = mats();
  if (!m.glow[color]) {
    m.glow[color] = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.4 });
  }
  return m.glow[color];
}

// Soft contact shadow under each car: a radial alpha texture made from data (no DOM, safe in node).
let BLOB = null;
function blobMat() {
  if (BLOB) return BLOB;
  const N = 64, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N * 2 - 1, v = (y + 0.5) / N * 2 - 1;
      const r = Math.min(1, Math.hypot(u, v));
      const a = Math.pow(1 - r, 1.6) * (r < 1 ? 1 : 0);
      d.fill(Math.round(a * 255), (y * N + x) * 4, (y * N + x) * 4 + 4); // alphaMap reads the green channel
    }
  }
  const tex = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  BLOB = new THREE.MeshBasicMaterial({
    color: 0x000000, alphaMap: tex, transparent: true, opacity: blobOpacity(), depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  BLOB.alphaMap.needsUpdate = true;
  return BLOB;
}

// Coloured light pool under a car with underglow (Neon Noodle): a soft rounded rectangle, added on top of the road.
let POOL_TEX = null;
function poolMat(color) {
  if (!POOL_TEX) {
    const N = 64, d = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = Math.abs((x + 0.5) / N * 2 - 1), v = Math.abs((y + 0.5) / N * 2 - 1);
        const r = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
        const k = Math.min(1, Math.max(0, (1 - r) / 0.45));
        d.fill(Math.round(k * k * (3 - 2 * k) * 255), (y * N + x) * 4, (y * N + x) * 4 + 4);
      }
    }
    POOL_TEX = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
    POOL_TEX.magFilter = THREE.LinearFilter; POOL_TEX.minFilter = THREE.LinearFilter;
    POOL_TEX.needsUpdate = true;
  }
  return new THREE.MeshBasicMaterial({
    color, alphaMap: POOL_TEX, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
}

// ---------------------------------------------------------------------------------------------------
// Wheels, one merged vertex-coloured geometry each, cached by size and colours.
//   road: low-profile tyre with a rounded sidewall, dark barrel, brake disc, five twin spokes (hub colour), rim lip
//         and centre cap (rim colour)
//   knobbly (off-road): balloon tyre with tread blocks, solid dish, six spokes and a bead-lock ring
// The outer face points to +X; right-hand wheels are turned round (rotation.y = PI) when they are placed.
const wheelCache = new Map();
function wheelGeometry(r, w, rimColor, hubColor, knobbly) {
  const key = `${r}|${w}|${rimColor}|${hubColor}|${knobbly}`;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const b = new Builder();
  const hw = w / 2;
  const rr = r * (knobbly ? 0.58 : 0.66); // rim radius: road tyres are lower profile
  const V = (x, y) => new THREE.Vector2(x, y);
  const prof = knobbly
    ? [V(rr, -hw * 0.9), V(r * 0.86, -hw), V(r * 0.97, -hw * 0.86), V(r, -hw * 0.5), V(r, hw * 0.5), V(r * 0.97, hw * 0.86), V(r * 0.86, hw), V(rr, hw * 0.9)]
    : [V(rr, -hw * 0.9), V(r * 0.9, -hw), V(r * 0.985, -hw * 0.8), V(r, -hw * 0.45), V(r, hw * 0.45), V(r * 0.985, hw * 0.8), V(r * 0.9, hw), V(rr, hw * 0.9)];
  const tyre = new THREE.LatheGeometry(prof, 18);
  tyre.rotateZ(-Math.PI / 2);
  b.add(tyre, RUBBER, 'w');
  if (knobbly) { // tread blocks so big off-road tyres read as chunky and visibly spin
    for (let i = 0; i < 10; i++) {
      const g = new THREE.BoxGeometry(w * 0.9, r * 0.09, r * 0.18);
      g.translate((i % 2 ? 0.12 : -0.12) * w, r * 0.97, 0);
      g.rotateX((i / 10) * Math.PI * 2);
      b.add(g, '#24262c', 'w');
    }
    b.cyl(rr * 1.0, w * 0.82, 0, 0, 0, 'x', rimColor, 'r', 14);
    for (let i = 0; i < 6; i++) {
      const g = new THREE.BoxGeometry(w * 0.88, rr * 0.9, rr * 0.2);
      g.translate(0, rr * 0.45, 0);
      g.rotateX((i / 6) * Math.PI * 2);
      b.add(g, hubColor, 'r');
    }
    const ring = new THREE.TorusGeometry(rr * 0.92, r * 0.035, 4, 18);
    ring.rotateY(Math.PI / 2); ring.translate(w * 0.41, 0, 0);
    b.add(ring, CHROME, 'r');
    b.cyl(rr * 0.28, w * 0.92, 0, 0, 0, 'x', hubColor, 'r', 10);
  } else {
    // dark barrel + back plate so the spokes read against something
    b.cyl(rr * 0.99, w * 0.8, 0, 0, 0, 'x', '#2a2d33', 'w', 18);
    b.cyl(rr * 0.8, w * 0.1, hw * 0.25, 0, 0, 'x', '#8a9099', 'r', 18); // brake disc
    // five twin spokes from the centre cap to the lip; a very dark hub colour would vanish against the barrel
    _c.set(hubColor);
    const spoke = 0.2126 * _c.r + 0.7152 * _c.g + 0.0722 * _c.b < 0.1 ? rimColor : hubColor;
    for (let i = 0; i < 5; i++) {
      for (const d of [-0.13, 0.13]) {
        const g = new THREE.BoxGeometry(w * 0.14, rr * 0.82, rr * 0.14);
        g.translate(hw * 0.68, rr * 0.5, 0);
        g.rotateX((i / 5) * Math.PI * 2 + d);
        b.add(g, spoke, 'r'); // spokes in the hub colour, as the cars were designed (yellow on Scarlet Fang...)
      }
    }
    const lip = new THREE.TorusGeometry(rr * 0.97, r * 0.04, 4, 20);
    lip.rotateY(Math.PI / 2); lip.translate(hw * 0.78, 0, 0);
    b.add(lip, rimColor, 'r');
    b.cyl(rr * 0.24, w * 0.16, hw * 0.74, 0, 0, 'x', rimColor, 'r', 10); // centre cap
  }
  // one geometry, two looks: rubber and barrel in the 'w' group, the polished rim in the 'r' group
  const gw = b.build('w'), gr = b.build('r');
  const g = mergeGroups([gw, gr]);
  wheelCache.set(key, g);
  return g;
}

/** merges geometries (same attributes) into one with a draw group per input, for a material array */
function mergeGroups(list) {
  let count = 0;
  for (const x of list) count += x.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arr = new Float32Array(count * 3);
    let o = 0;
    for (const x of list) { arr.set(x.attributes[name].array, o * 3); o += x.attributes.position.count; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  let o = 0;
  list.forEach((x, i) => { out.addGroup(o, x.attributes.position.count, i); o += x.attributes.position.count; x.dispose(); });
  out.computeBoundingSphere();
  return out;
}

/** brake calipers for all four wheels in one mesh (they sit inside the rims and do not turn with them) */
function caliperGeometry(spec, color) {
  const b = new Builder();
  for (const [s, side] of [[spec.front, 1], [spec.front, -1], [spec.rear, 1], [spec.rear, -1]]) {
    const rr = s.r * 0.66;
    const g = new THREE.BoxGeometry(s.w * 0.2, rr * 0.46, rr * 0.34);
    g.rotateX(-0.75);
    g.translate(side * (s.x + s.w * 0.17), s.r + rr * 0.42, s.z - rr * 0.38);
    b.add(g, color, 'c');
  }
  return b.build('c');
}

/** translucent copies of the shared materials for one time-trial ghost (never shared with a real car) */
function ghostMats(opacity, glowColor) {
  const mk = (o) => new THREE.MeshStandardMaterial({ transparent: true, opacity, depthWrite: false, ...o });
  return {
    paint: mk({ vertexColors: true, roughness: 0.5, metalness: 0, emissive: 0x9fd8ff, emissiveIntensity: 0.12 }),
    metal: null, trim: null, // ghosts draw chrome and trim with the paint material
    wheel: mk({ vertexColors: true, roughness: 0.8, metalness: 0 }),
    rim: null,
    glass: mk({ color: 0x18283a, roughness: 0.2, metalness: 0.2 }),
    head: mk({ color: 0xfff6d8, emissive: 0xfff0c0, emissiveIntensity: 0.6, roughness: 0.3 }),
    tail: mk({ color: 0xff2a2a, emissive: 0xff1a1a, emissiveIntensity: 0.5, roughness: 0.3 }),
    glowFor: glowColor ? mk({ color: glowColor, emissive: glowColor, emissiveIntensity: 0.8, roughness: 0.4 }) : null,
  };
}

/** wheel materials: rubber + polished rim on 'high' (two draw calls a wheel), one shared material below that */
function wheelMats(m, tier) { return tier === 'high' && m.rim ? [m.wheel, m.rim] : m.wheel; }

function addWheels(root, spec, m, shadow, caliper, tier) {
  const wheels = [], pivots = [], radii = [];
  const defs = [
    { s: spec.front, side: 1, front: true }, { s: spec.front, side: -1, front: true },
    { s: spec.rear, side: 1, front: false }, { s: spec.rear, side: -1, front: false },
  ];
  for (const d of defs) {
    const geo = wheelGeometry(d.s.r, d.s.w, spec.rim || CHROME, spec.hub || GREY, !!spec.knobbly);
    const mesh = new THREE.Mesh(geo, wheelMats(m, tier));
    if (m.rim) mesh.userData.carWheel = true;
    mesh.castShadow = shadow;
    if (m.rim) mesh.userData.shadowPart = true; // not on ghosts (their wheel material set has no rim)
    if (d.side < 0) mesh.rotation.y = Math.PI; // outer face out (Car only ever writes rotation.x)
    mesh.name = (d.front ? 'wheel-f' : 'wheel-r') + (d.side > 0 ? 'l' : 'r');
    mesh.userData.radius = d.s.r;
    if (d.front) {
      const pivot = new THREE.Group();
      pivot.position.set(d.side * d.s.x, d.s.r, d.s.z);
      pivot.add(mesh);
      root.add(pivot);
      pivots.push(pivot);
    } else {
      mesh.position.set(d.side * d.s.x, d.s.r, d.s.z);
      root.add(mesh);
    }
    wheels.push(mesh);
    radii.push(d.s.r);
  }
  if (caliper && !spec.knobbly) {
    const cal = new THREE.Mesh(caliperGeometry(spec, caliper), m.wheel);
    cal.name = 'calipers';
    root.add(cal);
  }
  root.userData.wheels = wheels;
  root.userData.steerPivots = pivots;
  root.userData.wheelRadii = radii;
}

// ---------------------------------------------------------------------------------------------------
// Individual car designs. Each receives (b: Builder, C: body colour, A: accent colour) and returns
// { wheels: spec, antenna: [x, y, z], glow?: colour }.

function buildKart(b, C, A) {
  // a chubby toy go-kart: rounded nose cone with big lamp eyes, puffy side pods, bucket seat, roll hoop and a
  // little ducktail wing over the motor
  b.box(0.6, 0.05, 1.56, 0, 0.14, 0.0, DARK); // chassis tray
  const nose = (z) => (z > 0.55 ? Math.max(0.55, 1 - (z - 0.55) * 0.8) : 1);
  b.profile([[0.3, 0.13], [0.98, 0.13], [1.07, 0.19], [1.02, 0.27], [0.8, 0.36], [0.5, 0.4], [0.3, 0.37]], 0.64, C, 'paint',
    { taper: nose, bevel: 0.07 });
  // number plate on the nose
  b.cyl(0.13, 0.02, 0, 0.395, 0.6, 'y', '#ffffff', 'paint', 16);
  b.torus(0.13, 0.018, 0, 0.405, 0.6, A, 'paint', Math.PI / 2, 0, 16);
  // headlamp eyes with chrome bezels
  b.mirror((s) => {
    b.sphere(0.075, s * 0.15, 0.27, 0.98, '#ffffff', 'head', 1, 1, 0.55, 12);
    b.torus(0.078, 0.014, s * 0.15, 0.27, 1.0, CHROME, 'paint', 0, 0, 12);
  });
  b.box(0.36, 0.05, 0.05, 0, 0.17, 1.06, DARK); // chin
  // puffy side pods with a stripe and chrome nerf bars
  b.mirror((s) => {
    b.profile([[-0.42, 0.13], [0.36, 0.13], [0.46, 0.19], [0.4, 0.29], [-0.36, 0.31], [-0.46, 0.24]], 0.2, C, 'paint',
      { x: s * 0.38, bevel: 0.06 });
    b.box(0.16, 0.014, 0.58, s * 0.39, 0.312, -0.04, A);
    b.box(0.012, 0.05, 0.4, s * 0.49, 0.22, -0.04, '#ffffff');
    b.tube(s * 0.48, 0.15, 0.4, s * 0.52, 0.15, -0.38, 0.025, CHROME);
  });
  // bucket seat with a headrest
  b.profile([[-0.46, 0.17], [0.0, 0.17], [0.02, 0.27], [-0.25, 0.29], [-0.33, 0.58], [-0.42, 0.64], [-0.49, 0.6]], 0.4, A, 'paint', { bevel: 0.04 });
  b.sphere(0.1, 0, 0.66, -0.43, A, 'paint', 1.25, 0.8, 0.7, 10);
  // RC receiver + battery strapped behind the seat
  b.box(0.26, 0.1, 0.16, 0, 0.27, -0.62, DARK);
  b.box(0.27, 0.02, 0.04, 0, 0.33, -0.62, A);
  // roll hoop
  b.mirror((s) => b.tube(s * 0.22, 0.2, -0.5, s * 0.2, 0.74, -0.52, 0.026, CHROME));
  b.tube(-0.2, 0.74, -0.52, 0.2, 0.74, -0.52, 0.026, CHROME);
  // steering column and wheel
  b.tube(0, 0.2, 0.5, 0, 0.45, 0.2, 0.02, GREY);
  b.torus(0.11, 0.022, 0, 0.455, 0.19, DARK, 'paint', -0.85, 0, 14);
  b.box(0.05, 0.02, 0.2, 0, 0.46, 0.19, A, 'paint', -0.85);
  // motor, air filter and a curly exhaust
  b.box(0.3, 0.2, 0.24, -0.12, 0.28, -0.7, GREY);
  b.cyl(0.075, 0.14, -0.12, 0.43, -0.7, 'y', A, 'paint', 10);
  b.cyl(0.06, 0.02, -0.12, 0.505, -0.7, 'y', CHROME, 'paint', 10);
  b.tube(0.04, 0.3, -0.66, 0.24, 0.26, -0.78, 0.035, CHROME);
  b.cyl(0.045, 0.26, 0.24, 0.26, -0.9, 'z', CHROME, 'paint', 8);
  // ducktail wing on two struts
  b.mirror((s) => b.tube(s * 0.18, 0.3, -0.86, s * 0.18, 0.56, -0.9, 0.018, DARK));
  b.box(0.62, 0.025, 0.16, 0, 0.57, -0.92, A, 'paint', -0.18);
  b.mirror((s) => b.box(0.02, 0.1, 0.18, s * 0.31, 0.56, -0.92, C));
  // bumpers + axles
  b.cyl(0.035, 0.9, 0, 0.2, -1.0, 'x', CHROME, 'paint', 8);
  b.cyl(0.025, 0.86, 0, 0.16, 0.62, 'x', GREY, 'paint', 6);
  b.cyl(0.03, 0.9, 0, 0.2, -0.6, 'x', GREY, 'paint', 6);
  b.mirror((s) => b.box(0.08, 0.05, 0.03, s * 0.2, 0.24, -1.03, '#f00', 'tail'));
  // cross-head screws holding the side pods on
  b.mirror((s) => {
    for (const z of [0.27, -0.34]) {
      b.cyl(0.024, 0.012, s * 0.487, 0.22, z, 'x', CHROME, 'paint', 8);
      b.box(0.006, 0.032, 0.007, s * 0.494, 0.22, z, DARK);
      b.box(0.006, 0.007, 0.032, s * 0.494, 0.22, z, DARK);
    }
  });
  // wind-up key out of the motor: turns as the kart drives, spins flat out during Sugar Rush
  b.part('key', 'key', [0, 0.32, -0.92], (k) => {
    k.cyl(0.022, 0.28, 0, 0.32, -0.92, 'z', CHROME, 'paint', 8);
    k.sphere(0.034, 0, 0.32, -1.07, CHROME, 'paint', 1, 1, 0.8, 8);
    k.mirror((s) => {
      k.torus(0.072, 0.019, s * 0.088, 0.32, -1.08, CHROME, 'paint', 0, 0, 14);
      k.cyl(0.06, 0.014, s * 0.088, 0.32, -1.08, 'z', A, 'paint', 14);
    });
  });
  return {
    wheels: { front: { r: 0.17, w: 0.15, x: 0.44, z: 0.62 }, rear: { r: 0.21, w: 0.22, x: 0.47, z: -0.6 }, rim: A, hub: '#ffffff' },
    antenna: [0.2, 0.3, -0.66],
  };
}

function buildBuggy(b, C, A) {
  const nose = (z) => (z > 0.5 ? 1 - (z - 0.5) * 0.7 : 1);
  b.profile([[-0.85, 0.3], [0.7, 0.3], [1.02, 0.37], [1.02, 0.43], [0.45, 0.57], [-0.1, 0.61], [-0.85, 0.61]], 0.64, C, 'paint', { taper: nose });
  b.box(0.3, 0.012, 0.4, 0, 0.535, 0.68, A, 'paint', 0.245); // hood stripe
  b.box(0.46, 0.02, 0.56, 0, 0.615, -0.3, DARK); // cockpit opening
  b.mirror((s) => {
    b.box(0.17, 0.26, 0.07, s * 0.12, 0.74, -0.52, A); // seat backs
    // roll cage
    b.tube(s * 0.28, 0.58, 0.22, s * 0.25, 0.93, -0.02, 0.03, DARK);
    b.tube(s * 0.25, 0.93, -0.02, s * 0.25, 0.93, -0.58, 0.03, DARK);
    b.tube(s * 0.25, 0.93, -0.58, s * 0.28, 0.6, -0.86, 0.03, DARK);
    // suspension arms + chrome shocks
    b.tube(s * 0.2, 0.36, 0.68, s * 0.44, 0.26, 0.68, 0.025, GREY);
    b.tube(s * 0.25, 0.36, -0.62, s * 0.44, 0.29, -0.62, 0.03, GREY);
    b.tube(s * 0.3, 0.62, -0.66, s * 0.4, 0.34, -0.62, 0.035, CHROME);
    b.tube(s * 0.2, 0.52, 0.6, s * 0.38, 0.3, 0.68, 0.03, CHROME);
    // roof lights
    b.cyl(0.055, 0.05, s * 0.13, 1.0, 0.0, 'z', '#fff', 'head', 8);
    b.box(0.1, 0.06, 0.03, s * 0.24, 0.5, -0.86, '#f00', 'tail');
    // wing end plates
    b.box(0.025, 0.14, 0.3, s * 0.42, 0.97, -0.84, DARK);
  });
  b.tube(-0.25, 0.93, -0.02, 0.25, 0.93, -0.02, 0.03, DARK);
  b.tube(-0.25, 0.93, -0.58, 0.25, 0.93, -0.58, 0.03, DARK);
  b.box(0.52, 0.03, 0.5, 0, 0.955, -0.3, A); // roof panel
  b.box(0.84, 0.03, 0.26, 0, 1.0, -0.84, A, 'paint', -0.12); // wing
  b.box(0.34, 0.2, 0.22, 0, 0.5, -0.92, GREY); // rear motor
  b.cyl(0.05, 0.14, 0, 0.5, -1.05, 'z', CHROME, 'paint', 8);
  // nudge bar
  b.cyl(0.035, 0.6, 0, 0.36, 1.07, 'x', CHROME, 'paint', 6);
  b.mirror((s) => b.tube(s * 0.2, 0.36, 1.07, s * 0.16, 0.36, 0.9, 0.03, CHROME));
  return {
    wheels: { front: { r: 0.25, w: 0.2, x: 0.47, z: 0.68 }, rear: { r: 0.29, w: 0.26, x: 0.47, z: -0.62 }, rim: '#f2f2f2', hub: A, knobbly: true },
    antenna: [0.22, 0.6, -0.8],
  };
}

function buildVan(b, C, A) {
  b.profile([[-0.98, 0.2], [0.95, 0.2], [1.01, 0.28], [1.01, 0.56], [-0.98, 0.56]], 1.0, C, 'paint', { bevel: 0.04 });
  b.profile([[-0.98, 0.55], [1.01, 0.55], [0.84, 1.0], [0.72, 1.07], [-0.94, 1.07], [-0.98, 1.0]], 0.98, A, 'paint', { bevel: 0.05 });
  b.box(1.012, 0.05, 1.94, 0, 0.56, 0.01, DARK); // belt line
  // V-shaped two-tone nose
  b.profile([[1.0, 0.56], [1.0, 0.3], [1.02, 0.3], [1.02, 0.56]], 0.3, A, 'paint', { bevel: 0 });
  // glass
  b.box(0.82, 0.36, 0.02, 0, 0.79, 0.935, DARK, 'glass', -0.37);
  b.box(0.7, 0.26, 0.02, 0, 0.82, -0.975, DARK, 'glass', 0.04);
  b.mirror((s) => {
    b.box(0.02, 0.27, 0.42, s * 0.487, 0.8, 0.45, DARK, 'glass');
    b.box(0.02, 0.27, 0.5, s * 0.487, 0.8, -0.08, DARK, 'glass');
    b.box(0.02, 0.27, 0.42, s * 0.487, 0.8, -0.6, DARK, 'glass');
    b.cyl(0.08, 0.04, s * 0.34, 0.42, 1.01, 'z', '#fff', 'head', 10);
    b.cyl(0.1, 0.02, s * 0.34, 0.42, 1.0, 'z', CHROME, 'paint', 10);
    b.box(0.1, 0.16, 0.03, s * 0.4, 0.42, -0.985, '#f00', 'tail');
    // roof rack rails
    b.tube(s * 0.36, 1.13, 0.4, s * 0.36, 1.13, -0.8, 0.02, CHROME);
    b.tube(s * 0.36, 1.07, 0.4, s * 0.36, 1.13, 0.4, 0.02, CHROME);
    b.tube(s * 0.36, 1.07, -0.8, s * 0.36, 1.13, -0.8, 0.02, CHROME);
    // door mirrors
    b.box(0.1, 0.07, 0.04, s * 0.55, 0.66, 0.72, C);
  });
  b.box(0.36, 0.1, 0.03, 0, 0.42, 1.012, DARK); // grille
  b.box(1.06, 0.1, 0.1, 0, 0.25, 1.0, CHROME);
  b.box(1.06, 0.1, 0.1, 0, 0.25, -0.97, CHROME);
  // luggage: toy crate + rolled blanket
  b.box(0.44, 0.16, 0.4, -0.04, 1.22, -0.45, '#c98a4b');
  b.box(0.46, 0.03, 0.06, -0.04, 1.24, -0.45, DARK);
  b.cyl(0.07, 0.56, 0, 1.2, 0.05, 'x', C, 'paint', 8);
  return {
    wheels: { front: { r: 0.2, w: 0.16, x: 0.46, z: 0.62 }, rear: { r: 0.2, w: 0.16, x: 0.46, z: -0.62 }, rim: A, hub: CHROME },
    antenna: [0.4, 1.06, 0.55],
  };
}

function buildRally(b, C, A) {
  const nose = (z) => (z > 0.6 ? 1 - (z - 0.6) * 0.22 : 1);
  b.profile([[-0.95, 0.2], [0.92, 0.2], [1.01, 0.3], [0.99, 0.46], [0.4, 0.57], [-0.9, 0.59], [-0.98, 0.5]], 1.02, C, 'paint', { taper: nose, bevel: 0.04 });
  b.profile([[0.39, 0.56], [0.1, 0.87], [-0.62, 0.87], [-0.89, 0.58]], 0.86, DARK, 'glass', { bevel: 0.02 });
  b.profile([[0.15, 0.85], [0.1, 0.9], [-0.63, 0.9], [-0.69, 0.85]], 0.89, C, 'paint', { bevel: 0.02 });
  b.box(0.885, 0.32, 0.07, 0, 0.72, -0.22, C); // B-pillar hoop
  // roof scoop + spoiler
  b.profile([[0.1, 0.9], [-0.2, 0.9], [-0.2, 0.97], [0.04, 0.97]], 0.26, A, 'paint', { bevel: 0.015 });
  b.box(0.2, 0.04, 0.02, 0, 0.94, 0.085, DARK);
  b.box(0.94, 0.03, 0.2, 0, 0.96, -0.76, A, 'paint', -0.14);
  b.mirror((s) => {
    b.box(0.03, 0.12, 0.22, s * 0.46, 0.93, -0.76, C);
    b.tube(s * 0.3, 0.84, -0.7, s * 0.3, 0.95, -0.76, 0.02, DARK);
    // racing stripe along the side + number roundel
    b.box(0.02, 0.07, 1.5, s * 0.512, 0.37, -0.05, A);
    b.cyl(0.13, 0.02, s * 0.512, 0.46, -0.05, 'x', '#ffffff', 'paint', 12);
    // mud flaps
    b.box(0.2, 0.2, 0.02, s * 0.44, 0.2, 0.36, A);
    b.box(0.2, 0.2, 0.02, s * 0.44, 0.2, -0.88, A);
    // lamp pod lamps
    b.cyl(0.07, 0.05, s * 0.1, 0.62, 0.74, 'z', '#fff', 'head', 8);
    b.cyl(0.07, 0.05, s * 0.28, 0.61, 0.72, 'z', '#fff', 'head', 8);
    b.box(0.16, 0.08, 0.03, s * 0.36, 0.4, 0.985, '#fff', 'head');
    b.box(0.2, 0.07, 0.03, s * 0.34, 0.48, -0.965, '#f00', 'tail');
    b.box(0.1, 0.06, 0.04, s * 0.54, 0.62, 0.38, C); // mirrors
  });
  b.box(0.8, 0.12, 0.08, 0, 0.6, 0.67, DARK); // lamp pod backing
  b.box(0.7, 0.02, 0.5, 0, 0.535, 0.62, A, 'paint', 0.185); // bonnet panel
  b.box(1.0, 0.1, 0.08, 0, 0.25, 1.0, DARK);
  b.box(1.0, 0.1, 0.08, 0, 0.25, -0.96, DARK);
  b.cyl(0.04, 0.16, -0.3, 0.2, -1.0, 'z', CHROME, 'paint', 6);
  return {
    wheels: { front: { r: 0.23, w: 0.19, x: 0.46, z: 0.64 }, rear: { r: 0.23, w: 0.19, x: 0.46, z: -0.6 }, rim: '#ffffff', hub: A },
    antenna: [-0.3, 0.9, -0.5],
  };
}

function buildMonster(b, C, A) {
  // ladder chassis, axles, links
  b.box(0.46, 0.12, 1.5, 0, 0.52, 0, DARK);
  b.cyl(0.07, 0.9, 0, 0.42, 0.68, 'x', GREY, 'paint', 8);
  b.cyl(0.07, 0.9, 0, 0.42, -0.68, 'x', GREY, 'paint', 8);
  b.sphere(0.13, 0, 0.42, 0.68, GREY); b.sphere(0.13, 0, 0.42, -0.68, GREY);
  b.mirror((s) => {
    for (const z of [0.68, -0.68]) {
      const zi = z > 0 ? 0.22 : -0.22;
      b.tube(s * 0.2, 0.52, zi, s * 0.3, 0.42, z, 0.03, CHROME);
      b.tube(s * 0.22, 0.72, z * 0.82, s * 0.32, 0.44, z, 0.045, A); // big coloured shocks
    }
    // exhaust stacks
    b.cyl(0.045, 0.5, s * 0.44, 1.18, -0.42, 'y', CHROME, 'paint', 8);
    // side flash
    b.box(0.02, 0.09, 1.5, s * 0.502, 0.83, -0.1, A);
    b.box(0.16, 0.1, 0.03, s * 0.36, 0.84, 1.03, '#fff', 'head');
    b.box(0.12, 0.12, 0.03, s * 0.4, 0.84, -1.01, '#f00', 'tail');
    // roll bar
    b.tube(s * 0.36, 0.98, -0.5, s * 0.34, 1.36, -0.5, 0.035, CHROME);
    b.cyl(0.06, 0.05, s * 0.16, 1.43, -0.48, 'z', '#fff', 'head', 8);
    // bull bar uprights
    b.tube(s * 0.24, 0.7, 1.1, s * 0.24, 0.94, 1.1, 0.03, CHROME);
    b.tube(s * 0.24, 0.7, 1.1, s * 0.24, 0.7, 0.98, 0.03, CHROME);
  });
  b.tube(-0.34, 1.36, -0.5, 0.34, 1.36, -0.5, 0.035, CHROME);
  b.tube(-0.3, 0.94, 1.1, 0.3, 0.94, 1.1, 0.03, CHROME);
  b.tube(-0.3, 0.8, 1.1, 0.3, 0.8, 1.1, 0.03, CHROME);
  // pickup body
  b.profile([[-1.0, 0.66], [0.95, 0.66], [1.02, 0.74], [1.02, 0.93], [0.3, 0.99], [-1.0, 0.99]], 1.0, C, 'paint', { bevel: 0.04 });
  b.profile([[0.3, 0.98], [0.1, 1.29], [-0.3, 1.29], [-0.36, 0.98]], 0.86, DARK, 'glass', { bevel: 0.02 });
  b.profile([[0.15, 1.27], [0.1, 1.32], [-0.3, 1.32], [-0.34, 1.27]], 0.9, C, 'paint', { bevel: 0.02 });
  b.box(0.88, 0.31, 0.06, 0, 1.13, -0.33, C);
  b.box(0.8, 0.02, 0.56, 0, 0.995, -0.69, DARK); // bed floor
  b.box(0.5, 0.1, 0.03, 0, 0.84, 1.03, DARK); // grille
  b.box(1.04, 0.1, 0.08, 0, 0.7, -1.0, CHROME);
  b.box(0.5, 0.02, 0.5, 0, 0.972, 0.64, A, 'paint', 0.083); // hood flash
  return {
    wheels: { front: { r: 0.42, w: 0.36, x: 0.52, z: 0.68 }, rear: { r: 0.42, w: 0.36, x: 0.52, z: -0.68 }, rim: A, hub: CHROME, knobbly: true },
    antenna: [-0.4, 0.99, -0.9],
  };
}

function buildMuscle(b, C, A) {
  const tp = (z) => (z > 0.75 ? 1 - (z - 0.75) * 0.25 : z < -0.8 ? 1 + (z + 0.8) * 0.3 : 1);
  b.profile([[-1.0, 0.24], [1.0, 0.24], [1.03, 0.3], [1.02, 0.5], [0.25, 0.56], [-0.55, 0.58], [-1.0, 0.6], [-1.03, 0.5]], 1.06, C, 'paint', { taper: tp, bevel: 0.04 });
  // fastback glasshouse + roof + louvres
  b.profile([[0.22, 0.56], [-0.04, 0.81], [-0.45, 0.81], [-0.9, 0.59]], 0.84, DARK, 'glass', { bevel: 0.02 });
  b.profile([[0.0, 0.79], [-0.05, 0.84], [-0.46, 0.84], [-0.53, 0.79]], 0.87, C, 'paint', { bevel: 0.02 });
  b.box(0.865, 0.26, 0.06, 0, 0.69, -0.3, C);
  for (let i = 0; i < 3; i++) b.box(0.7, 0.02, 0.07, 0, 0.765 - i * 0.055, -0.56 - i * 0.11, DARK, 'paint', 0.3);
  // twin bonnet stripes continuing over the roof and tail
  b.mirror((s) => {
    b.box(0.13, 0.012, 0.76, s * 0.11, 0.538, 0.63, A, 'paint', 0.078);
    b.box(0.13, 0.012, 0.44, s * 0.11, 0.846, -0.26, A);
    b.box(0.13, 0.012, 0.14, s * 0.11, 0.606, -0.95, A);
    // side pipes
    b.cyl(0.04, 0.8, s * 0.55, 0.23, -0.08, 'z', CHROME, 'paint', 8);
    // quad headlights, tail lamps
    b.cyl(0.055, 0.04, s * 0.42, 0.42, 1.01, 'z', '#fff', 'head', 8);
    b.cyl(0.055, 0.04, s * 0.29, 0.42, 1.015, 'z', '#fff', 'head', 8);
    b.box(0.3, 0.07, 0.03, s * 0.3, 0.5, -1.0, '#f00', 'tail');
    b.box(0.1, 0.05, 0.04, s * 0.55, 0.6, 0.2, C); // mirrors
  });
  // supercharger sticking through the bonnet
  b.box(0.26, 0.14, 0.32, 0, 0.61, 0.52, CHROME);
  b.box(0.3, 0.07, 0.36, 0, 0.71, 0.53, DARK);
  b.box(0.26, 0.05, 0.03, 0, 0.71, 0.715, A);
  b.box(0.5, 0.1, 0.03, 0, 0.42, 1.0, DARK); // grille
  b.box(1.04, 0.07, 0.08, 0, 0.29, 1.0, CHROME);
  b.box(1.02, 0.07, 0.08, 0, 0.3, -1.0, CHROME);
  // ducktail
  b.profile([[-1.03, 0.58], [-0.84, 0.6], [-1.05, 0.69]], 1.0, C, 'paint', { bevel: 0.015 });
  return {
    wheels: { front: { r: 0.22, w: 0.18, x: 0.47, z: 0.66 }, rear: { r: 0.26, w: 0.26, x: 0.45, z: -0.6 }, rim: CHROME, hub: DARK },
    antenna: [0.38, 0.59, -0.86],
  };
}

function buildFormula(b, C, A) {
  const nose = (z) => (z > 0.25 ? Math.max(0.3, 1 - (z - 0.25) * 0.82) : 1);
  b.box(0.86, 0.03, 1.3, 0, 0.09, -0.15, DARK); // floor plank
  b.profile([[-0.9, 0.11], [1.06, 0.11], [1.16, 0.15], [1.16, 0.2], [0.3, 0.36], [0.05, 0.4], [-0.2, 0.4], [-0.9, 0.3]], 0.4, C, 'paint', { taper: nose });
  b.mirror((s) => {
    // side pods with dark intakes
    b.profile([[-0.78, 0.11], [0.3, 0.11], [0.36, 0.3], [-0.3, 0.33], [-0.78, 0.22]], 0.25, C, 'paint', { x: s * 0.31 });
    b.box(0.19, 0.13, 0.03, s * 0.31, 0.22, 0.345, DARK, 'paint', -0.3);
    b.box(0.255, 0.04, 0.6, s * 0.31, 0.2, -0.2, A);
    // wings end plates
    b.box(0.025, 0.14, 0.3, s * 0.56, 0.14, 1.06, A);
    b.box(0.03, 0.36, 0.34, s * 0.4, 0.5, -0.94, A);
    // wishbones
    b.tube(s * 0.1, 0.27, 0.8, s * 0.42, 0.25, 0.72, 0.016, DARK, 'paint', 5);
    b.tube(s * 0.14, 0.24, 0.5, s * 0.42, 0.2, 0.72, 0.016, DARK, 'paint', 5);
    b.tube(s * 0.1, 0.18, 0.82, s * 0.42, 0.18, 0.72, 0.016, DARK, 'paint', 5);
    b.tube(s * 0.18, 0.28, -0.62, s * 0.4, 0.26, -0.66, 0.02, DARK, 'paint', 5);
    b.tube(s * 0.18, 0.2, -0.86, s * 0.4, 0.22, -0.66, 0.02, DARK, 'paint', 5);
    b.box(0.06, 0.03, 0.02, s * 0.07, 0.19, 1.165, '#fff', 'head');
  });
  // engine cover / airbox fin
  b.profile([[-0.14, 0.4], [-0.28, 0.6], [-0.4, 0.6], [-0.96, 0.3], [-0.2, 0.3]], 0.2, A, 'paint', { taper: (z) => (z < -0.4 ? Math.max(0.35, 1 + (z + 0.4) * 1.2) : 1) });
  b.box(0.14, 0.09, 0.02, 0, 0.53, -0.2, DARK, 'paint', -0.6);
  // closed toy cockpit (no driver): moulded cover + painted-on windscreen
  b.box(0.24, 0.02, 0.3, 0, 0.405, -0.02, DARK);
  b.sphere(0.12, 0, 0.42, -0.04, C, 'paint', 1, 0.55, 1.6, 10);
  b.box(0.15, 0.04, 0.05, 0, 0.455, 0.08, DARK, 'glass', -0.5);
  // front wing (two elements) + rear wing
  b.box(1.1, 0.025, 0.24, 0, 0.09, 1.08, A);
  b.box(1.08, 0.02, 0.12, 0, 0.16, 1.0, C, 'paint', -0.25);
  b.box(0.8, 0.03, 0.24, 0, 0.66, -0.95, C, 'paint', -0.18);
  b.box(0.8, 0.025, 0.16, 0, 0.36, -0.98, DARK);
  b.tube(0, 0.3, -0.86, 0, 0.64, -0.94, 0.03, DARK, 'paint', 5);
  b.box(0.1, 0.06, 0.03, 0, 0.26, -1.0, '#f00', 'tail');
  return {
    wheels: { front: { r: 0.22, w: 0.2, x: 0.5, z: 0.72 }, rear: { r: 0.25, w: 0.3, x: 0.47, z: -0.66 }, rim: DARK, hub: A },
    antenna: [0.0, 0.58, -0.36],
  };
}

function buildFuture(b, C, A) {
  const tp = (z) => (z > 0.3 ? Math.max(0.45, 1 - (z - 0.3) * 0.62) : z < -0.6 ? 1 + (z + 0.6) * 0.4 : 1);
  b.profile([[-1.0, 0.2], [0.6, 0.16], [1.09, 0.22], [1.09, 0.27], [0.4, 0.44], [-0.5, 0.53], [-1.0, 0.47]], 0.68, C, 'paint', { taper: tp, bevel: 0.04 });
  // bubble canopy
  b.sphere(0.3, 0, 0.47, -0.08, DARK, 'glass', 0.86, 0.72, 1.75, 12);
  b.mirror((s) => {
    // wheel pods joined by pontoons
    b.fender(0.31, 0.27, s * 0.455, 0.22, 0.64, C);
    b.fender(0.31, 0.27, s * 0.455, 0.22, -0.64, C);
    b.profile([[-0.5, 0.16], [0.5, 0.16], [0.5, 0.36], [-0.5, 0.4]], 0.24, C, 'paint', { x: s * 0.455, bevel: 0.03 });
    // glow strips + pod accents
    b.box(0.02, 0.035, 1.0, s * 0.58, 0.28, 0, A, 'glow');
    b.box(0.2, 0.02, 0.05, s * 0.455, 0.535, 0.64, A, 'glow');
    b.box(0.2, 0.02, 0.05, s * 0.455, 0.535, -0.64, A, 'glow');
    // tail fins
    b.profile([[-0.55, 0.5], [-1.0, 0.86], [-1.07, 0.86], [-1.0, 0.44]], 0.04, C, 'paint', { x: s * 0.27, bevel: 0.01 });
    b.box(0.045, 0.03, 0.08, s * 0.27, 0.87, -1.03, '#f00', 'tail');
    b.box(0.13, 0.025, 0.02, s * 0.14, 0.25, 1.085, '#fff', 'head');
    // intakes
    b.box(0.12, 0.07, 0.03, s * 0.2, 0.4, 0.42, DARK, 'paint', -0.4);
  });
  // spine + thruster
  b.box(0.05, 0.02, 0.9, 0, 0.5, -0.2, A, 'glow', -0.085);
  b.cyl(0.15, 0.14, 0, 0.34, -1.0, 'z', DARK, 'paint', 12);
  b.torus(0.13, 0.03, 0, 0.34, -1.07, A, 'glow');
  b.cyl(0.09, 0.02, 0, 0.34, -1.075, 'z', A, 'glow', 10);
  return {
    wheels: { front: { r: 0.23, w: 0.2, x: 0.455, z: 0.64 }, rear: { r: 0.23, w: 0.2, x: 0.455, z: -0.64 }, rim: DARK, hub: A },
    antenna: [-0.2, 0.5, -0.7],
    glow: A,
  };
}

// ---- the supercar wing of the garage
function buildHyper(b, C, A) {
  // long, rounded hypercar: horseshoe grille, a contrasting C-swoosh down each flank, a spine over the roof
  // a longtail: the body runs on past the rear wheels into a boat tail with a turbine in it
  const tp = (z) => (z > 0.5 ? Math.max(0.6, 1 - (z - 0.5) * 0.5) : z < -0.65 ? Math.max(0.6, 1 + (z + 0.65) * 0.6) : 1);
  b.profile([[-1.2, 0.18], [0.9, 0.16], [1.06, 0.22], [1.06, 0.3], [0.7, 0.38], [0.35, 0.45], [-0.3, 0.5], [-0.9, 0.49], [-1.22, 0.41], [-1.3, 0.31], [-1.28, 0.22]],
    1.06, C, 'paint', { taper: tp, bevel: 0.06 });
  // glass canopy + roof
  b.profile([[0.4, 0.44], [0.08, 0.69], [-0.36, 0.7], [-0.86, 0.5]], 0.8, DARK, 'glass', { bevel: 0.03, taper: (z) => (z < -0.4 ? 1 + (z + 0.4) * 0.35 : 1) });
  b.profile([[0.1, 0.67], [0.04, 0.72], [-0.36, 0.73], [-0.44, 0.68]], 0.78, C, 'paint', { bevel: 0.025 });
  // the spine: a fin from the windscreen to the tail
  b.profile([[0.08, 0.72], [-0.4, 0.78], [-1.14, 0.47], [-1.14, 0.43], [-0.4, 0.72], [0.06, 0.7]], 0.05, A, 'paint', { bevel: 0.01 });
  b.mirror((s) => {
    // C-swoosh, open toward the nose
    b.arc(0.16, 0.016, s * 0.54, 0.3, 0.02, A, 'paint', Math.PI * 1.3, 0, 14);
    b.sphere(0.3, s * 0.41, 0.34, 0.64, C, 'paint', 0.48, 0.5, 1.3, 12);
    b.sphere(0.32, s * 0.4, 0.38, -0.64, C, 'paint', 0.58, 0.5, 1.25, 12);
    b.box(0.03, 0.12, 0.2, s * 0.525, 0.3, 0.1, DARK); // intake inside the C
    // quad lamps
    for (let i = 0; i < 4; i++) b.box(0.06, 0.035, 0.03, s * (0.24 + i * 0.065), 0.31 - i * 0.008, 1.04 - i * 0.03, '#fff', 'head');
    b.box(0.03, 0.04, 0.12, s * 0.44, 0.19, 0.93, DARK); // brake duct
    b.box(0.1, 0.06, 0.02, s * 0.5, 0.48, 0.46, C); // mirror
    b.tube(s * 0.42, 0.46, 0.44, s * 0.5, 0.48, 0.46, 0.012, DARK);
  });
  // horseshoe grille
  b.box(0.2, 0.14, 0.03, 0, 0.24, 1.065, CARBON);
  b.arc(0.1, 0.022, 0, 0.27, 1.08, CHROME, 'paint', Math.PI * 1.3, -Math.PI / 2, 12);
  b.box(0.9, 0.04, 0.12, 0, 0.17, 1.02, CARBON); // splitter
  // tail: lamp blades either side of the turbine, diffuser, a wing on two pylons
  b.mirror((s) => {
    b.box(0.16, 0.035, 0.03, s * 0.22, 0.37, -1.235, '#f00', 'tail', 0, s * 0.5);
    b.box(0.03, 0.14, 0.16, s * 0.26, 0.55, -1.04, CARBON);
  });
  b.box(0.62, 0.08, 0.06, 0, 0.22, -1.26, CARBON);
  b.box(0.82, 0.025, 0.2, 0, 0.64, -1.06, A, 'paint', -0.1);
  // turbine nacelle in the tail; the fan and its glowing ring spin (faster during Black Hole)
  b.cyl(0.17, 0.14, 0, 0.31, -1.28, 'z', CARBON, 'paint', 16);
  b.part('turbine', 'turbine', [0, 0.31, -1.36], (t) => {
    t.torus(0.15, 0.022, 0, 0.31, -1.365, '#a86bff', 'glow', 0, 0, 20);
    t.cyl(0.035, 0.02, 0, 0.31, -1.37, 'z', '#a86bff', 'glow', 10);
    t.sphere(0.05, 0, 0.31, -1.36, CHROME, 'paint', 1, 1, 0.7, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      t.box(0.04, 0.12, 0.012, Math.sin(a) * 0.085, 0.31 + Math.cos(a) * 0.085, -1.362, CHROME, 'paint', 0, 0, -a);
    }
  }, { glow: '#a86bff' });
  return {
    wheels: { front: { r: 0.24, w: 0.21, x: 0.47, z: 0.64 }, rear: { r: 0.25, w: 0.26, x: 0.47, z: -0.64 }, rim: CHROME, hub: A },
    antenna: [-0.3, 0.5, -0.7],
  };
}

function buildWedge(b, C, A) {
  // mid-engine supercar: low nose, cab-forward glass, side gills, louvred engine deck, round twin tail lamps
  const tp = (z) => (z > 0.6 ? Math.max(0.62, 1 - (z - 0.6) * 0.75) : z < -0.75 ? 1 + (z + 0.75) * 0.3 : 1);
  b.profile([[-1.0, 0.16], [0.92, 0.16], [1.06, 0.2], [1.05, 0.26], [0.75, 0.33], [0.5, 0.4], [-0.6, 0.47], [-1.0, 0.45], [-1.04, 0.3]],
    1.02, C, 'paint', { taper: tp, bevel: 0.05 });
  // fender humps over all four wheels
  b.mirror((s) => {
    b.sphere(0.27, s * 0.38, 0.33, 0.64, C, 'paint', 0.62, 0.42, 1.35, 12);
    b.sphere(0.29, s * 0.38, 0.37, -0.62, C, 'paint', 0.66, 0.42, 1.4, 12);
  });
  // cabin, pushed forward
  b.profile([[0.5, 0.4], [0.12, 0.65], [-0.3, 0.66], [-0.72, 0.48]], 0.78, DARK, 'glass', { bevel: 0.03, taper: (z) => (z > 0.2 ? 1 - (z - 0.2) * 0.25 : 1) });
  b.profile([[0.14, 0.63], [0.1, 0.68], [-0.3, 0.69], [-0.36, 0.64]], 0.76, C, 'paint', { bevel: 0.025 });
  b.mirror((s) => {
    // flying buttresses + gills
    b.profile([[-0.3, 0.64], [-0.36, 0.66], [-0.95, 0.47], [-0.86, 0.46]], 0.06, C, 'paint', { x: s * 0.36, bevel: 0.01 });
    for (let i = 0; i < 3; i++) b.box(0.03, 0.04, 0.26, s * 0.512, 0.36 - i * 0.06, -0.24, CARBON, 'paint', 0, 0, s * 0.1);
    // headlamps, swept back
    b.box(0.16, 0.035, 0.12, s * 0.33, 0.3, 0.92, '#fff', 'head', 0.25, s * -0.35);
    // round twin tail lamps
    b.cyl(0.055, 0.03, s * 0.36, 0.38, -1.03, 'z', '#f00', 'tail', 12);
    b.cyl(0.055, 0.03, s * 0.22, 0.38, -1.03, 'z', '#f00', 'tail', 12);
    b.box(0.1, 0.06, 0.02, s * 0.48, 0.44, 0.34, C); // mirror
    b.tube(s * 0.4, 0.42, 0.34, s * 0.48, 0.44, 0.34, 0.012, DARK);
    b.cyl(0.035, 0.08, s * 0.1, 0.24, -1.04, 'z', CHROME, 'paint', 8);
  });
  // engine deck louvres between the buttresses
  for (let i = 0; i < 5; i++) b.box(0.5, 0.02, 0.05, 0, 0.5 - i * 0.012, -0.48 - i * 0.09, CARBON, 'paint', 0.15);
  // nose: accent stripe down the middle, dark mouth and splitter
  b.box(0.14, 0.012, 0.8, 0, 0.37, 0.62, A, 'paint', 0.24);
  // the jaw: two big dark intakes with fangs top and bottom
  b.mirror((s) => {
    b.box(0.29, 0.13, 0.05, s * 0.19, 0.22, 1.04, CARBON, 'paint', 0, s * 0.15);
    b.cyl(0.001, 0.1, s * 0.3, 0.235, 1.06, 'y', FANG, 'paint', 6, 0.026);
    b.cyl(0.001, 0.07, s * 0.09, 0.25, 1.07, 'y', FANG, 'paint', 6, 0.02);
    b.cyl(0.018, 0.06, s * 0.19, 0.185, 1.068, 'y', FANG, 'paint', 6, 0.001);
  });
  b.box(0.86, 0.03, 0.1, 0, 0.15, 1.0, CARBON);
  b.box(0.8, 0.08, 0.06, 0, 0.2, -1.02, CARBON); // diffuser
  b.box(0.7, 0.02, 0.08, 0, 0.47, -1.0, A, 'paint', -0.3); // lip spoiler
  return {
    wheels: { front: { r: 0.23, w: 0.2, x: 0.46, z: 0.64 }, rear: { r: 0.25, w: 0.25, x: 0.46, z: -0.62 }, rim: '#2a2d33', hub: '#ffd400' },
    antenna: [-0.28, 0.48, -0.8],
  };
}

/** a lightning bolt (side view: [z, y]), pointing at the tail */
const BOLT = [[0.17, 0.05], [0.0, 0.0], [0.05, -0.02], [-0.17, -0.06], [-0.01, 0.01], [-0.06, 0.03]];

function buildBlade(b, C, A) {
  // angular wedge with scissor-door cut lines, Y lamps and a big fixed wing. Faceted on purpose.
  const tp = (z) => (z > 0.4 ? Math.max(0.6, 1 - (z - 0.4) * 0.6) : z < -0.8 ? 1 + (z + 0.8) * 0.4 : 1);
  b.profile([[-1.02, 0.15], [0.9, 0.15], [1.08, 0.2], [0.42, 0.42], [-0.15, 0.48], [-0.95, 0.47], [-1.05, 0.38]],
    1.04, C, 'paint', { taper: tp, bevel: 0.015 });
  b.profile([[0.44, 0.41], [0.02, 0.64], [-0.32, 0.64], [-0.82, 0.48]], 0.78, DARK, 'glass', { bevel: 0.012, taper: (z) => (z > 0 ? 1 - z * 0.25 : 1 + z * 0.18) });
  b.profile([[0.04, 0.62], [0.0, 0.66], [-0.32, 0.66], [-0.38, 0.62]], 0.76, C, 'paint', { bevel: 0.01 });
  b.mirror((s) => {
    // hexagon side intake
    b.cyl(0.16, 0.04, s * 0.52, 0.3, -0.28, 'x', CARBON, 'paint', 6);
    // scissor door (hinged at its front edge, swings up during Swarm) with its window and a bolt decal
    b.part(s > 0 ? 'doorL' : 'doorR', 'scissor', [s * 0.53, 0.42, 0.42], (d) => {
      d.box(0.03, 0.22, 0.56, s * 0.532, 0.33, 0.13, C);
      d.box(0.034, 0.014, 0.54, s * 0.533, 0.445, 0.13, CARBON);
      d.profile([[0.36, 0.43], [0.0, 0.6], [-0.22, 0.6], [-0.22, 0.43]], 0.014, DARK, 'glass', { x: s * 0.392, bevel: 0 });
      d.profile(BOLT.map(([z, y]) => [0.12 + z * 1.25, 0.32 + y * 1.25]), 0.008, A, 'paint', { x: s * 0.549, bevel: 0 });
    }, { side: s });
    // Y head and tail lamps
    b.box(0.2, 0.025, 0.03, s * 0.3, 0.27, 0.95, '#fff', 'head', 0, s * -0.4, s * -0.3);
    b.box(0.12, 0.025, 0.03, s * 0.36, 0.23, 0.92, '#fff', 'head', 0, s * -0.4, s * 0.5);
    b.box(0.24, 0.03, 0.03, s * 0.3, 0.38, -1.05, '#f00', 'tail', 0, 0, s * 0.35);
    b.box(0.14, 0.03, 0.03, s * 0.36, 0.33, -1.05, '#f00', 'tail', 0, 0, s * -0.6);
    // triangular front intakes
    b.box(0.22, 0.08, 0.03, s * 0.28, 0.19, 1.0, CARBON, 'paint', 0, s * -0.4, s * 0.2);
    // wing uprights
    b.box(0.03, 0.2, 0.08, s * 0.3, 0.57, -0.86, CARBON);
    b.box(0.03, 0.14, 0.26, s * 0.45, 0.66, -0.88, A);
  });
  b.box(0.94, 0.03, 0.22, 0, 0.68, -0.88, A, 'paint', -0.12); // wing
  // diffuser, twin exhausts and the stinger: banded segments ending in a chrome point
  b.box(0.8, 0.1, 0.06, 0, 0.2, -1.03, CARBON);
  b.mirror((s) => b.cyl(0.04, 0.08, s * 0.2, 0.22, -1.06, 'z', CHROME, 'paint', 6));
  const band = A === C ? DARK : A;
  b.cyl(0.075, 0.15, 0, 0.36, -1.1, 'z', C, 'paint', 12, 0.092);
  b.cyl(0.056, 0.12, 0, 0.365, -1.235, 'z', band, 'paint', 12, 0.074);
  b.cyl(0.034, 0.1, 0, 0.37, -1.345, 'z', C, 'paint', 12, 0.055);
  b.cyl(0.002, 0.14, 0, 0.375, -1.46, 'z', CHROME, 'paint', 10, 0.03);
  b.box(0.06, 0.012, 0.6, 0, 0.465, -0.5, A); // engine-deck stripe
  b.box(0.9, 0.025, 0.1, 0, 0.15, 1.0, CARBON);
  return {
    wheels: { front: { r: 0.23, w: 0.21, x: 0.47, z: 0.64 }, rear: { r: 0.25, w: 0.27, x: 0.47, z: -0.64 }, rim: '#1b1d22', hub: A === '#151515' ? C : A },
    antenna: [0.3, 0.48, -0.6],
  };
}

function buildGT(b, C, A) {
  // front-engine grand tourer: long bonnet, small cabin far back, a fastback with a ducktail, chrome grille
  const tp = (z) => (z > 0.65 ? Math.max(0.7, 1 - (z - 0.65) * 0.6) : z < -0.75 ? 1 + (z + 0.75) * 0.3 : 1);
  b.profile([[-1.0, 0.18], [0.95, 0.18], [1.06, 0.26], [1.04, 0.38], [0.6, 0.47], [-0.05, 0.53], [-0.98, 0.54], [-1.05, 0.44]],
    1.02, C, 'paint', { taper: tp, bevel: 0.05 });
  b.mirror((s) => {
    b.sphere(0.28, s * 0.39, 0.4, 0.6, C, 'paint', 0.5, 0.36, 1.7, 12); // bonnet shoulders
    b.sphere(0.3, s * 0.38, 0.42, -0.62, C, 'paint', 0.62, 0.42, 1.4, 12); // rear haunches
  });
  b.profile([[0.02, 0.52], [-0.24, 0.76], [-0.5, 0.77], [-0.92, 0.56]], 0.8, DARK, 'glass', { bevel: 0.03, taper: (z) => (z < -0.55 ? 1 + (z + 0.55) * 0.4 : 1) });
  b.profile([[-0.22, 0.74], [-0.26, 0.79], [-0.5, 0.8], [-0.56, 0.75]], 0.78, C, 'paint', { bevel: 0.025 });
  // ducktail lip
  b.profile([[-0.9, 0.55], [-1.06, 0.6], [-1.07, 0.54], [-0.95, 0.52]], 0.84, C, 'paint', { bevel: 0.015 });
  b.mirror((s) => {
    // side strake + pinstripe
    b.box(0.02, 0.05, 0.2, s * 0.515, 0.38, 0.32, CHROME);
    b.box(0.012, 0.018, 1.6, s * 0.512, 0.44, -0.05, A);
    // swept headlamps and slim tail lamps
    b.box(0.17, 0.05, 0.1, s * 0.33, 0.37, 0.98, '#fff', 'head', 0.2, s * -0.4);
    b.box(0.22, 0.04, 0.03, s * 0.3, 0.47, -1.04, '#f00', 'tail', 0, s * 0.25);
    b.cyl(0.03, 0.1, s * 0.22, 0.24, -1.04, 'z', CHROME, 'paint', 8);
    b.box(0.1, 0.06, 0.02, s * 0.49, 0.55, 0.06, C); // mirror
    b.tube(s * 0.4, 0.53, 0.04, s * 0.49, 0.55, 0.06, 0.012, DARK);
  });
  // grille: dark mouth with chrome frame and accent slats
  b.box(0.42, 0.13, 0.03, 0, 0.27, 1.06, CARBON);
  b.box(0.46, 0.02, 0.035, 0, 0.345, 1.06, CHROME);
  b.box(0.44, 0.02, 0.035, 0, 0.2, 1.06, CHROME);
  for (const x of [-0.12, 0, 0.12]) b.box(0.015, 0.11, 0.04, x, 0.27, 1.06, A);
  b.box(0.06, 0.02, 0.5, 0, 0.5, 0.62, CARBON, 'paint', 0.15); // bonnet vent
  b.box(0.9, 0.06, 0.05, 0, 0.2, -1.03, CARBON);
  return {
    wheels: { front: { r: 0.23, w: 0.2, x: 0.46, z: 0.62 }, rear: { r: 0.24, w: 0.23, x: 0.46, z: -0.62 }, rim: CHROME, hub: A },
    antenna: [0.3, 0.55, -0.78],
  };
}

function buildDrift(b, C, A) {
  // boxy 90s drift coupe: bolted-on over-fenders, pop-up lamps, big wing, a neon glow under the sills
  b.profile([[-0.98, 0.2], [0.95, 0.2], [1.04, 0.28], [1.03, 0.4], [0.45, 0.47], [-0.9, 0.5], [-1.0, 0.44]],
    0.94, C, 'paint', { bevel: 0.03, taper: (z) => (z > 0.8 ? 1 - (z - 0.8) * 0.3 : 1) });
  b.profile([[0.42, 0.46], [0.08, 0.74], [-0.46, 0.74], [-0.78, 0.5]], 0.82, DARK, 'glass', { bevel: 0.02 });
  b.profile([[0.1, 0.72], [0.06, 0.77], [-0.46, 0.77], [-0.52, 0.72]], 0.84, C, 'paint', { bevel: 0.02 });
  b.mirror((s) => {
    // over-fenders: boxy flares around each wheel
    for (const z of [0.64, -0.62]) {
      b.box(0.12, 0.2, 0.62, s * 0.51, 0.37, z, C, 'paint', 0, 0, 0);
      b.arc(0.27, 0.03, s * 0.575, 0.25, z, CARBON, 'paint', Math.PI * 1.05);
    }
    b.box(0.07, 0.05, 0.6, s * 0.5, 0.21, 0.0, CARBON); // side skirt
    // pop-up lamps, raised
    b.box(0.2, 0.07, 0.12, s * 0.28, 0.48, 0.82, C, 'paint', -0.4);
    b.box(0.17, 0.05, 0.02, s * 0.28, 0.5, 0.88, '#fff', 'head', -0.4);
    b.box(0.26, 0.07, 0.03, s * 0.28, 0.42, -1.0, '#f00', 'tail');
    // swan-neck uprights and big end plates for the huge wing
    b.tube(s * 0.3, 0.48, -0.7, s * 0.3, 0.86, -0.66, 0.028, CARBON);
    b.tube(s * 0.3, 0.86, -0.66, s * 0.3, 1.045, -0.82, 0.028, CARBON);
    b.box(0.03, 0.2, 0.4, s * 0.64, 1.03, -0.92, A);
    // sticker bomb: a number disc on each door
    b.cyl(0.12, 0.02, s * 0.475, 0.37, 0.0, 'x', '#ffffff', 'paint', 14);
    b.box(0.012, 0.05, 0.12, s * 0.488, 0.37, 0.0, A);
    b.box(0.1, 0.06, 0.02, s * 0.48, 0.52, 0.38, C); // mirror
  });
  b.box(1.28, 0.035, 0.34, 0, 1.06, -0.9, A, 'paint', -0.12); // huge wing
  b.box(1.24, 0.022, 0.14, 0, 1.09, -1.115, C, 'paint', 0.6); // its flap
  // neon: sills, lips, the wing's trailing edge and end plates (pulse during Neon Drift); a glow pool under the car
  b.part('neon', 'pulse', [0, 0, 0], (n) => {
    n.mirror((s) => {
      n.box(0.025, 0.03, 0.66, s * 0.5, 0.18, 0.0, A, 'glow');
      n.box(0.012, 0.18, 0.014, s * 0.657, 1.03, -0.725, A, 'glow');
    });
    n.box(0.9, 0.025, 0.025, 0, 0.15, 1.07, A, 'glow');
    n.box(0.86, 0.025, 0.025, 0, 0.2, -1.04, A, 'glow');
    n.box(1.2, 0.016, 0.02, 0, 1.13, -1.175, A, 'glow');
  }, { glow: A });
  b.box(0.98, 0.06, 0.12, 0, 0.18, 1.02, CARBON); // front lip
  b.box(0.44, 0.06, 0.02, 0, 0.32, 1.04, CARBON); // grille slot
  b.box(0.34, 0.012, 0.03, 0, 0.775, 0.0, A); // roof vent
  b.box(0.2, 0.04, 0.14, 0, 0.785, -0.02, CARBON);
  b.box(0.9, 0.08, 0.06, 0, 0.24, -1.0, CARBON);
  b.cyl(0.06, 0.16, -0.26, 0.24, -1.02, 'z', CHROME, 'paint', 10); // cannon exhaust
  b.box(0.04, 0.012, 1.9, 0.0, 0.505, 0.0, A); // centre stripe over the bonnet and boot
  return {
    wheels: { front: { r: 0.22, w: 0.22, x: 0.53, z: 0.64 }, rear: { r: 0.23, w: 0.26, x: 0.53, z: -0.62 }, rim: '#e8e8ec', hub: A },
    antenna: [-0.3, 0.5, -0.72],
    glow: A,
    underglow: A,
  };
}

function buildProto(b, C, A) {
  // endurance prototype: low tub between tall wheel humps, bubble cockpit, a shark fin and a full-width wing
  b.profile([[-1.02, 0.14], [0.98, 0.14], [1.1, 0.18], [1.06, 0.22], [0.5, 0.3], [-0.6, 0.36], [-1.02, 0.34]],
    0.62, C, 'paint', { bevel: 0.03, taper: (z) => (z > 0.6 ? Math.max(0.6, 1 - (z - 0.6) * 0.7) : 1) });
  b.mirror((s) => {
    // wheel humps joined into long side pods
    b.profile([[-1.0, 0.14], [0.95, 0.14], [1.06, 0.2], [0.88, 0.5], [0.44, 0.52], [0.22, 0.34], [-0.36, 0.34], [-0.52, 0.53], [-0.95, 0.53], [-1.04, 0.32]],
      0.3, C, 'paint', { x: s * 0.4, bevel: 0.04 });
    b.box(0.02, 0.05, 1.5, s * 0.555, 0.28, -0.05, A); // flank stripe
    // stacked slim headlamps on the humps
    b.box(0.14, 0.03, 0.06, s * 0.4, 0.37, 0.92, '#fff', 'head', 0.5);
    b.box(0.14, 0.03, 0.06, s * 0.4, 0.33, 0.96, '#fff', 'head', 0.5);
    b.box(0.03, 0.2, 0.42, s * 0.5, 0.64, -0.84, A); // wing end plates
  });
  // bubble cockpit
  b.sphere(0.3, 0, 0.4, 0.0, DARK, 'glass', 0.85, 0.85, 1.7, 14);
  b.sphere(0.31, 0, 0.38, -0.04, C, 'paint', 0.88, 0.75, 1.75, 14);
  // shark fin to the wing
  b.profile([[-0.3, 0.6], [-0.92, 0.74], [-0.92, 0.36], [-0.4, 0.36]], 0.03, A, 'paint', { bevel: 0.008 });
  // glowing fin: a light along its edge and three dashes each side (they flare during Blackout)
  b.part('fin', 'pulse', [0, 0, 0], (f) => {
    f.box(0.038, 0.022, 0.64, 0, 0.675, -0.61, A, 'glow', 0.22);
    for (let i = 0; i < 3; i++) f.mirror((s) => f.box(0.008, 0.03, 0.09, s * 0.018, 0.5 + i * 0.02, -0.5 - i * 0.13, A, 'glow', 0.22));
  }, { glow: A });
  // race number roundels on the rear humps
  b.mirror((s) => {
    b.cyl(0.09, 0.012, s * 0.556, 0.39, -0.74, 'x', '#ffffff', 'paint', 16);
    b.torus(0.09, 0.012, s * 0.558, 0.39, -0.74, A, 'paint', 0, Math.PI / 2, 16);
    b.box(0.004, 0.09, 0.018, s * 0.564, 0.39, -0.74, DARK);
  });
  b.box(1.02, 0.03, 0.26, 0, 0.74, -0.86, CARBON, 'paint', -0.08);
  b.box(1.0, 0.025, 0.03, 0, 0.765, -0.97, '#f00', 'tail'); // lamp strip on the wing
  b.box(0.98, 0.03, 0.22, 0, 0.12, 1.02, CARBON); // splitter
  b.box(0.9, 0.08, 0.06, 0, 0.18, -1.03, CARBON);
  b.box(0.12, 0.012, 0.7, 0, 0.33, 0.6, A, 'paint', 0.13); // nose stripe
  b.cyl(0.04, 0.1, 0.12, 0.3, -1.03, 'z', CHROME, 'paint', 8);
  return {
    wheels: { front: { r: 0.23, w: 0.22, x: 0.43, z: 0.66 }, rear: { r: 0.24, w: 0.26, x: 0.43, z: -0.66 }, rim: '#2a2d33', hub: A },
    antenna: [0.0, 0.5, -0.5],
  };
}

function buildRoadster(b, C, A) {
  // classic open roadster: round curves, round lamps, chrome bumpers, cream seats and a picnic basket on the boot
  b.profile([[-0.96, 0.2], [0.92, 0.2], [1.02, 0.28], [1.0, 0.38], [0.6, 0.45], [-0.6, 0.45], [-0.98, 0.4]],
    0.9, C, 'paint', { bevel: 0.08, taper: (z) => (z > 0.6 ? Math.max(0.7, 1 - (z - 0.6) * 0.6) : z < -0.6 ? Math.max(0.75, 1 + (z + 0.6) * 0.5) : 1) });
  b.mirror((s) => {
    // round fenders
    b.sphere(0.27, s * 0.4, 0.34, 0.6, C, 'paint', 0.62, 0.62, 1.25, 12);
    b.sphere(0.27, s * 0.4, 0.34, -0.62, C, 'paint', 0.62, 0.62, 1.25, 12);
    b.cyl(0.075, 0.05, s * 0.3, 0.45, 0.88, 'z', '#fff', 'head', 12); // round lamps on the fenders
    b.torus(0.078, 0.016, s * 0.3, 0.45, 0.91, CHROME, 'paint', 0, 0, 12);
    b.cyl(0.04, 0.03, s * 0.36, 0.43, -0.98, 'z', '#f00', 'tail', 10);
    b.tube(s * 0.43, 0.24, 0.38, s * 0.43, 0.24, -0.38, 0.02, CHROME); // sill trim
    // seats with headrest humps
    b.box(0.3, 0.1, 0.26, s * 0.18, 0.44, -0.18, A);
    b.box(0.3, 0.26, 0.08, s * 0.18, 0.56, -0.32, A, 'paint', -0.15);
    b.sphere(0.13, s * 0.18, 0.47, -0.48, C, 'paint', 1, 0.75, 1.5, 10);
    // windscreen frame
    b.tube(s * 0.36, 0.45, 0.28, s * 0.34, 0.66, 0.2, 0.016, CHROME);
  });
  b.box(0.8, 0.02, 0.5, 0, 0.452, -0.18, DARK); // cockpit floor
  b.box(0.66, 0.2, 0.012, 0, 0.56, 0.24, DARK, 'glass', -0.35);
  b.tube(-0.34, 0.66, 0.2, 0.34, 0.66, 0.2, 0.016, CHROME);
  b.torus(0.08, 0.015, 0.18, 0.53, 0.08, DARK, 'paint', -0.9, 0, 12); // steering wheel
  // oval grille + chrome bumpers
  b.cyl(0.13, 0.03, 0, 0.3, 1.02, 'z', CARBON, 'paint', 14, 0.13);
  b.torus(0.13, 0.018, 0, 0.3, 1.035, CHROME, 'paint', 0, 0, 14);
  b.cyl(0.035, 0.96, 0, 0.22, 1.04, 'x', CHROME, 'paint', 8);
  b.cyl(0.035, 0.96, 0, 0.22, -1.0, 'x', CHROME, 'paint', 8);
  // picnic basket on a chrome rack
  b.box(0.46, 0.02, 0.26, 0, 0.47, -0.78, CHROME);
  b.box(0.38, 0.16, 0.2, 0, 0.56, -0.78, '#c98a4b');
  b.box(0.392, 0.02, 0.212, 0, 0.55, -0.78, '#e63946'); // gingham cloth peeking out
  // the basket lid flips open for Balloon Hop
  b.part('basket', 'hinge', [0, 0.645, -0.89], (k) => {
    k.box(0.4, 0.03, 0.22, 0, 0.645, -0.78, '#a86b34');
    k.tube(-0.12, 0.668, -0.78, 0.12, 0.668, -0.78, 0.012, '#7b4a22');
  }, { open: -1.9 });
  // a star on each door
  const star = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.038 : 0.088;
    star.push([0.05 + Math.cos(a) * r, 0.335 + Math.sin(a) * r]);
  }
  b.mirror((s) => b.profile(star, 0.008, A, 'paint', { x: s * 0.452, bevel: 0 }));
  return {
    wheels: { front: { r: 0.21, w: 0.17, x: 0.43, z: 0.6 }, rear: { r: 0.21, w: 0.18, x: 0.43, z: -0.62 }, rim: A, hub: CHROME },
    antenna: [-0.36, 0.45, -0.85],
  };
}

function buildArmor(b, C, A) {
  // folded-steel wedge truck: one sharp apex, flat panels, full-width lamp bars, hazard-striped bumpers
  b.profile([[-1.04, 0.3], [1.02, 0.3], [1.06, 0.36], [1.04, 0.52], [-0.08, 0.98], [-1.04, 0.66]],
    1.04, C, 'paint', { bevel: 0.01, taper: (z) => (z > 0 ? 1 - z * 0.06 : 1) });
  b.profile([[0.7, 0.62], [-0.06, 0.95], [-0.42, 0.84], [-0.4, 0.66]], 1.045, DARK, 'glass', { bevel: 0.005 });
  // plastic arch cladding + lower body
  b.box(1.08, 0.14, 2.06, 0, 0.27, 0.0, CARBON);
  b.mirror((s) => {
    for (const z of [0.66, -0.66]) {
      b.box(0.08, 0.06, 0.66, s * 0.545, 0.6, z, CARBON);
      b.box(0.08, 0.32, 0.08, s * 0.545, 0.42, z + 0.3, CARBON);
      b.box(0.08, 0.32, 0.08, s * 0.545, 0.42, z - 0.3, CARBON);
    }
    b.box(0.012, 0.01, 1.2, s * 0.525, 0.75, -0.1, A); // crease line
    b.box(0.1, 0.06, 0.03, s * 0.49, 0.36, -1.065, A); // tow hooks
  });
  b.box(0.98, 0.035, 0.03, 0, 0.52, 1.05, '#fff', 'head'); // light bar
  b.box(0.98, 0.04, 0.03, 0, 0.64, -1.05, '#f00', 'tail');
  // hazard-striped bumpers
  for (let i = 0; i < 8; i++) {
    b.box(0.125, 0.1, 0.06, -0.44 + i * 0.125, 0.25, 1.07, i % 2 ? DARK : A);
    b.box(0.125, 0.1, 0.06, -0.44 + i * 0.125, 0.25, -1.07, i % 2 ? DARK : A);
  }
  // roof lamp pod
  b.box(0.5, 0.06, 0.1, 0, 0.99, -0.06, CARBON);
  for (const x of [-0.15, 0, 0.15]) b.box(0.08, 0.04, 0.03, x, 0.99, -0.005, '#fff', 'head');
  // rivets down the flanks
  b.mirror((s) => { for (const z of [-0.22, 0, 0.22]) b.sphere(0.02, s * 0.522, 0.45, z, CHROME, 'paint', 1, 1, 1, 6); });
  // the lunchbox lid over the rear deck, hinged at the tail: it chomps during Lid Slam (a dark mouth under it)
  b.box(0.94, 0.01, 0.6, 0, 0.776, -0.7, CARBON, 'paint', -0.322);
  b.part('lid', 'chomp', [0, 0.69, -1.01], (l) => {
    l.box(1.07, 0.04, 0.66, 0, 0.8, -0.7, A, 'paint', -0.322);
    l.box(0.14, 0.05, 0.03, 0, 0.9, -0.37, CHROME);
    l.tube(-0.18, 0.89, -0.6, 0.18, 0.89, -0.6, 0.018, CHROME);
    l.mirror((s) => {
      l.tube(s * 0.18, 0.84, -0.6, s * 0.18, 0.89, -0.6, 0.015, CHROME);
      for (const z of [-0.45, -0.95]) l.sphere(0.022, s * 0.47, z > -0.6 ? 0.9 : 0.735, z, CHROME, 'paint', 1, 0.6, 1, 6);
    });
    for (const x of [-0.36, -0.18, 0, 0.18, 0.36]) l.cyl(0.001, 0.08, x, 0.85, -0.42, 'y', FANG, 'paint', 6, 0.03);
  }, { open: -0.75 });
  return {
    wheels: { front: { r: 0.27, w: 0.24, x: 0.5, z: 0.66 }, rear: { r: 0.27, w: 0.24, x: 0.5, z: -0.66 }, rim: '#2a2d33', hub: A, knobbly: true },
    antenna: [0.42, 0.66, -0.95],
  };
}

// ---------------------------------------------------------------------------------------------------
// Garage parts (src/cars/tuning.js) drawn on any of the designs above: a spoiler fitted to the tail of the body, and
// other wheels. The body is measured from the paint geometry the design produced, so the 16 designs need no change.
const SPOILERS = {
  lip: { lift: 0.0, chord: 0.12, thick: 0.035, width: 0.82, struts: 0, plates: false },
  wing: { lift: 0.16, chord: 0.22, thick: 0.035, width: 0.9, struts: 0.03, plates: false },
  gt: { lift: 0.27, chord: 0.28, thick: 0.04, width: 1.04, struts: 0.035, plates: true },
};
const WHEEL_STYLES = {
  sport: { r: 1, w: 1, rim: '#e8c547', hub: '#1c1f25', knobbly: false },
  chunky: { r: 1.1, w: 1.2, rim: '#2a2d33', hub: null, knobbly: true },
  slick: { r: 1, w: 1.3, rim: '#1e1e24', hub: '#d5dae2', knobbly: false },
};

/** The tail of the body: { x (half width), y (top of the body near the tail), z (rear end) }. */
function measureTail(b) {
  const list = b.buckets.paint || [];
  let minZ = Infinity, maxX = 0;
  for (const p of list) {
    const a = p.g.attributes.position;
    for (let i = 0; i < a.count; i++) { const z = a.getZ(i); if (z < minZ) minZ = z; const x = Math.abs(a.getX(i)); if (x > maxX) maxX = x; }
  }
  if (!isFinite(minZ)) return { x: 0.5, y: 0.5, z: -1 };
  let y = 0;
  for (const p of list) {
    const a = p.g.attributes.position;
    for (let i = 0; i < a.count; i++) if (a.getZ(i) < minZ + 0.3 && Math.abs(a.getX(i)) < maxX * 0.8) y = Math.max(y, a.getY(i));
  }
  return { x: Math.min(0.62, maxX), y: y || 0.5, z: minZ };
}

/** Adds the fitted parts to a design: changes `info.wheels`, puts the spoiler into the builder's buckets. */
function addParts(b, info, parts, C, A) {
  const sp = SPOILERS[parts.spoiler];
  if (sp) {
    const t = measureTail(b);
    const w = t.x * 2 * sp.width;
    const y = t.y + sp.lift;
    const z = t.z + sp.chord * 0.5 + 0.02;
    b.box(w, sp.thick, sp.chord, 0, y + sp.thick / 2, z, A, 'paint', -0.12);
    if (sp.struts) b.mirror((s) => b.box(sp.struts, sp.lift + 0.02, sp.chord * 0.5, s * w * 0.3, t.y + sp.lift / 2, z, DARK, 'trim'));
    if (sp.plates) b.mirror((s) => b.box(0.025, 0.12, sp.chord + 0.06, s * (w / 2 + 0.012), y + 0.02, z, C));
  }
  const ws = WHEEL_STYLES[parts.wheels];
  if (ws && info.wheels) {
    const one = (s) => ({ ...s, r: +(s.r * ws.r).toFixed(3), w: +(s.w * ws.w).toFixed(3) });
    info.wheels = { ...info.wheels, front: one(info.wheels.front), rear: one(info.wheels.rear), rim: ws.rim, hub: ws.hub || A, knobbly: ws.knobbly };
  }
}

const BUILDERS = {
  kart: buildKart, buggy: buildBuggy, van: buildVan, rally: buildRally,
  monster: buildMonster, muscle: buildMuscle, formula: buildFormula, future: buildFuture,
  hyper: buildHyper, wedge: buildWedge, blade: buildBlade, gt: buildGT,
  drift: buildDrift, proto: buildProto, roadster: buildRoadster, armor: buildArmor,
};

// ---------------------------------------------------------------------------------------------------
/** body creases sharper than this stay hard; softer ones (bevels, tapers, 10-sided cylinders) shade smoothly */
const CREASE = 0.7;

/** the finish of the paint these colours belong to (a car's own paint list), else the car's stock finish */
function finishOf(def, C, A) {
  const list = def.paints || [];
  const p = list.find((x) => x.color === C && x.accent === A) || list.find((x) => x.color === C) || list[0];
  return (p && p.finish) || 'gloss';
}

/** a light accent makes a poor caliper: fall back to a classic red */
function caliperColor(A) {
  _c.set(A);
  const l = 0.2126 * _c.r + 0.7152 * _c.g + 0.0722 * _c.b;
  return l < 0.06 || l > 0.8 ? '#d7262e' : A;
}

/**
 * createCarMesh(carId, colorOverride, accentOverride, opts) -> THREE.Group (origin at ground centre, facing +Z).
 * `colorOverride` / `accentOverride`: a paint (see CARS[i].paints). `opts.ghost === true`: a translucent
 * time-trial ghost with its own materials (opacity `opts.opacity` = 0.35, depthWrite off, no shadows), listed in
 * `group.userData.materials` so the caller can fade them.
 * `opts.finish`: paint finish (FINISHES key; default: the finish of the matching paint in defs.js).
 * `opts.detail`: 'low' | 'medium' | 'high' for this mesh only (default: setCarDetail). `opts.blob === false`: no
 * contact shadow (portraits draw their own). `opts.parts`: a build from the garage (src/cars/tuning.js); its spoiler
 * and wheels are drawn.
 */
export function createCarMesh(carId, colorOverride, accentOverride, opts) {
  const def = getCarDef(carId);
  const ghost = !!(opts && opts.ghost);
  const C = colorOverride || def.color;
  const A = accentOverride || def.accent;
  const b = new Builder();
  const info = (BUILDERS[def.type] || buildRally)(b, C, A);
  if (opts && opts.parts) addParts(b, info, opts.parts, C, A);
  const M = ghost ? ghostMats(opts.opacity > 0 ? +opts.opacity : 0.35, info.glow) : mats();
  const shadow = !ghost && carShadows;
  const finish = (opts && FINISHES[opts.finish] ? opts.finish : null) || finishOf(def, C, A);
  const tier = (opts && opts.detail) || detail;
  // every car gets its own tail-lamp material so its brake lights can flare on their own
  const tailMat = ghost ? M.tail : M.tail.clone();

  const group = new THREE.Group();
  group.name = 'car-' + def.id;
  const body = new THREE.Group();
  body.name = 'body';
  group.add(body);

  const addMesh = (bucket, material) => {
    let g = b.build(bucket);
    if (!g) return null;
    if (bucket === 'paint' || bucket === 'metal' || bucket === 'trim') g = toCreasedNormals(g, CREASE);
    const mesh = new THREE.Mesh(g, material);
    const big = bucket === 'paint' || bucket === 'metal' || bucket === 'trim';
    mesh.castShadow = shadow && big;
    if (big && !ghost) mesh.userData.shadowPart = true;
    if (ghost) mesh.renderOrder = 2;
    mesh.name = bucket;
    body.add(mesh);
    return mesh;
  };
  const paintMesh = addMesh('paint', ghost ? M.paint : paintMat(finish, tier));
  if (paintMesh && !ghost) paintMesh.userData.carFinish = finish;
  addMesh('metal', M.metal || M.paint);
  addMesh('trim', M.trim || M.paint);
  addMesh('glass', M.glass);
  addMesh('head', M.head);
  addMesh('tail', tailMat);
  if (info.glow) addMesh('glow', ghost ? M.glowFor : glowMat(info.glow));

  // moving parts (scissor doors, lids, turbine, wind-up key): each a group at its hinge, turned by Car
  const parts = [];
  const ownMats = [];
  for (const p of b.parts) {
    const node = new THREE.Group();
    node.name = 'part-' + p.name;
    node.position.set(p.pivot[0], p.pivot[1], p.pivot[2]);
    let glow = null;
    for (const bucket of ['paint', 'metal', 'trim', 'glass', 'head', 'tail', 'glow']) {
      let g = p.b.build(bucket);
      if (!g) continue;
      g.translate(-p.pivot[0], -p.pivot[1], -p.pivot[2]);
      const big = bucket === 'paint' || bucket === 'metal' || bucket === 'trim';
      if (big) g = toCreasedNormals(g, CREASE);
      let mat;
      if (bucket === 'paint') mat = ghost ? M.paint : paintMat(finish, tier);
      else if (bucket === 'tail') mat = tailMat;
      else if (bucket === 'glow') {
        if (ghost) mat = M.glowFor || M.paint;
        else { mat = glow = glowMat(p.glow || info.glow || A).clone(); ownMats.push(mat); }
      } else mat = M[bucket] || M.paint;
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = shadow && big;
      if (big && !ghost) mesh.userData.shadowPart = true;
      if (bucket === 'paint' && !ghost) mesh.userData.carFinish = finish;
      if (ghost) mesh.renderOrder = 2;
      mesh.name = bucket;
      node.add(mesh);
    }
    body.add(node);
    parts.push({ name: p.name, anim: p.anim, node, glow, mat: null, open: p.open || 0, side: p.side || 0, ang: 0, t: 0, base: glow ? glow.emissiveIntensity : 0 });
  }

  // RC antenna with a little ball, pivoting at its base so it can whip around
  const ab = new Builder();
  ab.cyl(0.012, 0.56, 0, 0.28, 0, 'y', DARK, 'a', 5);
  ab.cyl(0.03, 0.04, 0, 0.02, 0, 'y', GREY, 'a', 6);
  ab.sphere(0.05, 0, 0.58, 0, A === '#ffffff' || A === '#fff3d6' ? '#ff5a36' : A, 'a', 1, 1, 1, 8);
  const antenna = new THREE.Mesh(ab.build('a'), ghost ? M.paint : paintMat('gloss', tier));
  antenna.castShadow = false;
  antenna.name = 'antenna';
  antenna.position.set(info.antenna[0], info.antenna[1], info.antenna[2]);
  antenna.rotation.x = -0.12;
  body.add(antenna);

  const noCaliper = def.type === 'kart' || def.type === 'buggy' || def.type === 'monster';
  addWheels(group, info.wheels, M, shadow, noCaliper ? null : caliperColor(A), tier);

  // contact shadow: a soft dark ellipse just above the ground under the car (Car keeps it there in the air)
  let blob = null;
  if (!ghost && !(opts && opts.blob === false)) {
    const bb = paintMesh ? paintMesh.geometry.boundingBox : null;
    const ws = info.wheels;
    const wx = 2 * Math.max(ws.front.x + ws.front.w / 2, ws.rear.x + ws.rear.w / 2);
    const sx = Math.max(bb ? bb.max.x - bb.min.x : 1, wx) * 1.3;
    const sz = (bb ? bb.max.z - bb.min.z : 2) * 1.22;
    blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blobMat());
    blob.geometry.rotateX(-Math.PI / 2);
    blob.scale.set(sx, 1, sz);
    blob.userData.sx = sx; blob.userData.sz = sz;
    blob.position.set(0, 0.015, bb ? (bb.max.z + bb.min.z) / 2 : 0);
    blob.name = 'contact-shadow';
    blob.renderOrder = 1;
    group.add(blob);
  }
  // underglow: a light pool on the road (rides on the contact shadow, so it follows the ground the same way)
  if (!ghost && info.underglow) {
    const bb = paintMesh ? paintMesh.geometry.boundingBox : null;
    const pm = poolMat(info.underglow);
    ownMats.push(pm);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), pm);
    pool.geometry.rotateX(-Math.PI / 2);
    pool.name = 'underglow';
    pool.renderOrder = 2;
    if (blob) { pool.scale.set(1.12, 1, 1.08); pool.position.y = 0.004; blob.add(pool); }
    else {
      pool.scale.set((bb ? bb.max.x - bb.min.x : 1) * 1.45, 1, (bb ? bb.max.z - bb.min.z : 2) * 1.3);
      pool.position.set(0, 0.02, bb ? (bb.max.z + bb.min.z) / 2 : 0);
      group.add(pool);
    }
    parts.push({ name: 'underglow', anim: 'pool', node: pool, glow: null, mat: pm, open: 0, side: 0, ang: 0, t: 0, base: pm.opacity });
  }

  group.userData.carId = def.id;
  group.userData.body = body;
  group.userData.antenna = antenna;
  group.userData.color = C;
  group.userData.accent = A;
  group.userData.ghost = ghost;
  group.userData.finish = finish;
  /** this car's own tail-lamp material (emissiveIntensity TAIL_IDLE .. TAIL_BRAKE) */
  group.userData.tailMat = ghost ? null : tailMat;
  group.userData.blob = blob;
  /** moving parts: [{ name, anim, node, ... }] for animateCarParts */
  group.userData.parts = parts;
  /** (ghost only) the materials of this mesh: set `.opacity` on them to fade the ghost */
  group.userData.materials = ghost ? [M.paint, M.wheel, M.glass, M.head, M.tail].concat(M.glowFor ? [M.glowFor] : []) : null;
  /** frees the per-car geometry (wheel geometry + the regular materials are shared and kept) */
  group.userData.dispose = () => {
    body.traverse((/** @type {any} */ o) => { if (o.isMesh) o.geometry.dispose(); });
    group.traverse((/** @type {any} */ o) => { if (o.isMesh && (o === blob || o.name === 'calipers' || o.name === 'underglow')) o.geometry.dispose(); });
    if (ghost) for (const m of group.userData.materials) m.dispose();
    else tailMat.dispose();
    for (const m of ownMats) m.dispose();
    const coat = /** @type {any} */ (body.getObjectByName('dirt')); // (cars/dirt.js: shares the paint geometry, owns its material)
    if (coat) coat.material.dispose();
  };
  return group;
}

/**
 * Moves a car's parts (createCarMesh -> userData.parts). `amt` 0..1: how far its ultimate is in (Car eases it in and
 * out); `speed`: forward speed (the wind-up key and the turbine turn with it).
 */
export function animateCarParts(parts, amt, dt, speed) {
  const v = Math.min(30, Math.abs(speed || 0));
  for (const p of parts) {
    p.t += dt;
    const n = p.node;
    switch (p.anim) {
      case 'scissor': n.rotation.set(amt * 1.05, 0, -p.side * amt * 0.16); break;
      case 'hinge': n.rotation.x = p.open * amt; break;
      case 'chomp': n.rotation.x = p.open * amt * (0.55 + 0.45 * Math.abs(Math.sin(p.t * 9))); break;
      case 'key': p.ang += dt * (1.5 + v * 0.25) * (1 + amt * 4); n.rotation.z = p.ang; break;
      case 'turbine': p.ang += dt * (2 + v * 0.5 + amt * 28); n.rotation.z = p.ang; break;
      case 'pool': p.mat.opacity = Math.min(1, p.base * (0.85 + 0.15 * Math.sin(p.t * 2.4)) * (1 + amt * (0.5 + 0.3 * Math.sin(p.t * 15)))); break;
      default: break;
    }
    if (p.glow) p.glow.emissiveIntensity = p.base * (0.85 + 0.15 * Math.sin(p.t * 2.4)) + amt * (2.2 + 1.2 * Math.sin(p.t * 15));
  }
}
