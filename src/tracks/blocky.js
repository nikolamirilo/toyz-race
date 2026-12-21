// Track 8 — "Blocky Valley": a world built from cubes. Square trees, terraced hills, pixel cobbles, a waterfall
// of blue blocks and a rolling boulder. An original voxel setting: no real game's blocks, creatures or names.
import * as THREE from 'three';
import { jitter } from './util.js';

const TAU = Math.PI * 2;
const GRASS = [0x5fae3c, 0x67b843, 0x57a235, 0x6dbf48];
const DIRT = [0x8a5a36, 0x7c4f2e, 0x956440];

export const blocky = {
  id: 'blocky',
  name: 'Blocky Valley',
  description: 'Everything here is a cube: square trees, terraced hills and a cobbled road with hard corners. Knock the dirt blocks flying, dodge the rolling boulder.',
  difficulty: 2,
  defaultLaps: 3,
  seed: 8808,
  halfWidth: 9.5,
  cornerRadius: 18,
  startFrac: 0.45,
  waypoints: [[-115, -62, 0], [105, -63.5, 0], [105, 0, 2], [42, 0, 4], [42, 62, 4], [-62, 62, 2.5], [-62, 12, 1], [-115, 12, 0.5]],
  humps: [{ at: 0.63, h: 1.2, len: 24 }],
  road: { style: 'asphalt', extra: 'pixel', base: '#4b4d50', edge: '#f2f2f2', dash: '#f2d23a', fallback: 0x4b4d50, roughness: 0.9 },
  kerb: [0x3a3a3a, 0xf2d23a],
  wall: { height: 1.2, block: 2.4, palette: [0x8a8a8a, 0x7a7a7a, 0x9a9a9a], top: GRASS, skirt: 0x6b4a2e },
  chevronCurvature: 1 / 26,
  chevron: { bg: '#f2d23a', fg: '#2a2a2a' },
  gantry: { beam: 0x7c4f2e, post: 0x5a3a20, bannerBg: '#3c8a2e', bannerFg: '#ffffff', accent: '#f2d23a' },
  boostAt: [{ t: 0.1 }, { t: 0.69, lat: 2.5 }],
  pickupAt: [0.06, 0.24, 0.42, 0.58, 0.72, 0.88],
  // stone blocks are solid; dirt cubes and melons are light: knock them flying
  obstaclesAt: [
    { t: 0.33, lat: 3.5, r: 1.2, kind: 'stone' }, { t: 0.77, lat: -3.5, r: 1.2, kind: 'stone' },
    { t: 0.17, lat: -3, r: 1.0, kind: 'cube' }, { t: 0.45, lat: 2.5, r: 1.0, kind: 'cube' },
    { t: 0.62, lat: 3, r: 1.0, kind: 'melon' }, { t: 0.85, lat: 2.5, r: 1.0, kind: 'melon' },
  ],
  rampAt: [
    { t: 1 - 45 / 628, lat: 2.5 },
    // a grass-block table-top on the top terrace
    { t: 0.49, lat: -3, type: 'table', pad: false, colors: { top: [0x5fae3c, 0x8a5a36], side: 0x6b4a2e } },
  ],
  ramp: { top: [0xf2d23a, 0x3a3a3a], side: 0x7c4f2e, lip: 0x5fae3c },
  surfacesAt: [
    { t0: 0.2, t1: 0.235, lat0: 1, kind: 'grass', name: 'Tall grass' },
    { t0: 0.71, t1: 0.745, lat1: -1, kind: 'spill', name: 'Spring water', tint: 0x3a78d8 },
    { t0: 0.8, t1: 0.825, lat0: 1.5, kind: 'mud', name: 'Clay pit', color: 0x9a6a4a },
  ],
  hazardsAt: [
    { kind: 'boulder', name: 'Rolling boulder', mode: 'spin', path: 'cross', t: 0.135, radius: 1.6, speed: 8, wait: 4.5, roll: true, climb: 0.4, glow: 0xb0b0b0, draw: drawBoulder },
  ],
  branches: [
    // a cobbled cut straight across the valley, inside the top bend: much shorter, but narrow, with a clay patch
    // and no table-top
    {
      name: 'Cobble Cut', from: 0.38, to: 0.66, waypoints: [], lead: 12, leadOut: 12, leadRadius: 11, halfWidth: 6.5,
      road: { style: 'gravel', fallback: 0xa0a0a0, roughness: 0.95 },
      surfacesAt: [{ u0: 0.4, u1: 0.55, lat0: 0, kind: 'mud', name: 'Wet clay', color: 0x9a6a4a }],
      pickupAt: [0.3],
    },
  ],
  features: ['Table ramp', 'Rolling boulder', 'Dirt blocks'],
  decorate,
};

/** A boulder of stone cubes (it rolls across the road). */
function drawBoulder(b) {
  b.box('matte', 2.4, 2.4, 2.4, 0, -1.2, 0, 0x8a8a8a);
  for (const [x, y, z, s, c] of [[1, 0.6, 0.4, 1.2, 0x7a7a7a], [-0.9, -0.5, 0.8, 1.3, 0x9a9a9a], [0.3, 0.9, -0.9, 1.1, 0x6e6e6e], [-0.6, 0.7, -0.4, 1, 0xa4a4a4], [0.8, -0.9, -0.6, 1.1, 0x828282]]) {
    b.box('matte', s, s, s, x, y - s / 2, z, c);
  }
}

/** Pixel grass: a coarse grid of greens. */
const drawPixelGrass = () => (g, w, h) => {
  const n = 16, cw = w / n, ch = h / n;
  const tones = ['#5fae3c', '#67b843', '#57a235', '#6dbf48', '#4f9a30', '#74c44e'];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    g.fillStyle = tones[(x * 5 + y * 11 + ((x * y) % 7)) % tones.length];
    g.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
  }
};

function decorate(ctx) {
  const b = ctx.batch, r = ctx.rng, L = ctx.line;
  const cx = L.cx, cz = L.cz, R = L.radius;
  ctx.background = new THREE.Color(0x9fd0ff);
  ctx.fog = new THREE.Fog(0xa8d4ff, 260, 1000);
  ctx.lights({ hemi: [0xdff0ff, 0x5a8a3a, 1.1], sun: { color: 0xfff6dc, intensity: 2.4, dir: [0.4, 0.85, 0.35] } });
  ctx.skyDome([[0, 0xcfe8ff], [0.15, 0x9fd0ff], [0.5, 0x6ab2f2], [1, 0x3f8ee0]]);
  // grass blocks of ~1.8 m: crisp up close (nearest), smoothly blended far away (trilinear + anisotropic: no shimmer)
  const gt = ctx.tex(256, 256, drawPixelGrass(), { aniso: 16 });
  if (gt) { gt.magFilter = THREE.NearestFilter; gt.minFilter = THREE.LinearMipmapLinearFilter; }
  ctx.ground(gt, 0x5fae3c, 1700, 60);

  const cube = (x, y, z, s, c, key = 'matte') => b.box(key, s, s, s, x, y, z, c);

  // ---- obstacles ----
  for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
    const s = o.radius * 1.45;
    if (o.kind === 'stone') {
      b.box('matte', s * 1.2, s * 1.2, s * 1.2, o.x, o.y, o.z, 0x8a8a8a, o.heading);
      b.box('matte', s * 0.5, s * 0.3, s * 1.22, o.x, o.y + s * 0.6, o.z, 0x6e6e6e, o.heading);
    } else if (o.kind === 'cube') {
      // a dirt block with a grass top
      b.box('matte', s, s * 0.78, s, o.x, o.y, o.z, 0x8a5a36, o.heading);
      b.box('matte', s * 1.01, s * 0.22, s * 1.01, o.x, o.y + s * 0.78, o.z, 0x5fae3c, o.heading);
    } else {
      // a melon block: green with darker stripes
      b.box('matte', s, s, s, o.x, o.y, o.z, 0x5a9a2a, o.heading);
      for (const k of [-0.3, 0, 0.3]) b.box('matte', s * 0.1, s * 1.01, s * 1.01, o.x + Math.cos(o.heading) * k * s, o.y, o.z - Math.sin(o.heading) * k * s, 0x2f6a1a, o.heading);
    }
  });

  // ---- cube trees: a trunk column and a leaf cluster of cubes ----
  const tree = (x, z, s, birch, key = 'matte') => {
    const trunk = birch ? 0xe8e4d8 : 0x6b4a2e;
    const leaf = birch ? 0x7fbf4a : 0x3f8a2a;
    const th = (4 + Math.floor(r() * 3)) * s;
    b.box(key, 1.6 * s, th, 1.6 * s, x, 0, z, trunk);
    if (birch) for (let k = 1; k < th / s; k += 2) b.box(key, 1.62 * s, 0.4 * s, 1.62 * s, x, k * s, z, 0x2a2a2a);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      if (Math.abs(i) === 2 && Math.abs(j) === 2) continue;
      cube(x + i * 1.6 * s, th, z + j * 1.6 * s, 1.6 * s, jitter(leaf, r, 0.1), key);
      if (Math.abs(i) < 2 && Math.abs(j) < 2) cube(x + i * 1.6 * s, th + 1.6 * s, z + j * 1.6 * s, 1.6 * s, jitter(leaf, r, 0.1), key);
    }
    cube(x, th + 3.2 * s, z, 1.6 * s, jitter(leaf, r, 0.1), key);
  };
  ctx.scatter(46, [-210, -150, 210, 150], () => 5 + r() * 2, (x, z, rad) => tree(x, z, rad / 5, r() < 0.3), { name: 'tree', solid: true });
  ctx.scatterBeside(14, 2, 10, 4.5, (x, z, rad) => tree(x, z, 0.85, r() < 0.5), { name: 'tree', solid: true });

  // ---- terraced hills of grass and dirt blocks ----
  const hill = (x, z, w, steps) => {
    for (let k = 0; k < steps; k++) {
      const s = w * (1 - k / steps);
      b.box('matte', s, 3, s, x, k * 3, z, jitter(DIRT[k % DIRT.length], r, 0.05));
      b.box('matte', s * 1.0, 0.6, s * 1.0, x, k * 3 + 2.4, z, jitter(GRASS[k % GRASS.length], r, 0.05));
    }
  };
  for (const [x, z, w, n] of [[0, -25, 34, 4], [75, 30, 24, 3], [-90, 38, 20, 3], [-15, 30, 22, 5]]) {
    const p = ctx.spot('hill', x, z, w * 0.72);
    hill(p.x, p.z, w, n);
  }

  // ---- a waterfall of blue blocks off a cliff, into a pool ----
  const wf = ctx.spot('waterfall', 150, 70, 22);
  b.box('matte', 30, 40, 14, wf.x, 0, wf.z + 8, 0x7a7a7a);
  b.box('matte', 30.2, 1.2, 14.2, wf.x, 40, wf.z + 8, 0x5fae3c);
  const water = new THREE.Mesh(new THREE.BoxGeometry(8, 40, 1.2), new THREE.MeshStandardMaterial({ color: 0x3a78d8, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 }));
  water.position.set(wf.x, 20, wf.z + 0.6);
  water.name = 'waterfall';
  ctx.add(water);
  const pool = new THREE.Mesh(new THREE.BoxGeometry(26, 0.6, 12), new THREE.MeshStandardMaterial({ color: 0x3a78d8, roughness: 0.15, metalness: 0.15 }));
  pool.position.set(wf.x, 0.3, wf.z - 6);
  pool.name = 'pool';
  ctx.add(pool);
  ctx.onUpdate((dt, t) => { water.material.opacity = 0.78 + Math.sin(t * 6) * 0.07; });

  // ---- flowers, pumpkins, tall grass tufts ----
  ctx.scatterBeside(40, 0.5, 12, 0.8, (x, z) => {
    b.box('matte', 0.25, 1.6, 0.25, x, 0, z, 0x3f8a2a);
    b.box('matte', 0.8, 0.8, 0.8, x, 1.6, z, r.pick([0xe53a2f, 0xf2d23a, 0x4a7fe0, 0xffffff, 0xff7fb0]));
  }, { name: 'flower' });
  ctx.scatter(16, [-200, -140, 200, 140], 1.6, (x, z) => {
    b.box('matte', 2.6, 2.4, 2.6, x, 0, z, 0xe08a1e, r() * TAU);
    b.box('matte', 0.4, 0.8, 0.4, x, 2.4, z, 0x4f6a2a);
  }, { name: 'pumpkin' });
  ctx.scatter(60, [-220, -150, 220, 150], 1, (x, z) => {
    for (let k = 0; k < 3; k++) b.box('matte', 0.3, 1.2 + r(), 0.3, x + r.range(-0.6, 0.6), 0, z + r.range(-0.6, 0.6), jitter(0x4f9a30, r, 0.15));
  }, { name: 'grass', avoidSolids: false });

  // ---- cube sheep grazing (generic woolly blocks) ----
  ctx.scatter(8, [-180, -130, 180, 130], 3, (x, z) => {
    const ry = r() * TAU, fx = Math.sin(ry), fz = Math.cos(ry);
    b.box('matte', 2.6, 2.2, 3.6, x, 1.2, z, 0xf2f2f2, ry);
    b.box('matte', 1.4, 1.4, 1.4, x + fx * 2.2, 2, z + fz * 2.2, 0xd8c8b0, ry);
    for (const [a, c] of [[-0.8, -1.2], [0.8, -1.2], [-0.8, 1.2], [0.8, 1.2]]) b.box('matte', 0.6, 1.2, 0.6, x + Math.cos(ry) * a + fx * c, 0, z - Math.sin(ry) * a + fz * c, 0xd8c8b0, ry);
  }, { name: 'sheep', solid: true });

  // ---- far: blocky mountains with snow caps, a square sun, cube clouds ----
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU + r() * 0.15, d = 440 + r() * 80;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    const steps = 4 + Math.floor(r() * 4), base = 70 + r() * 40;
    for (let s = 0; s < steps; s++) {
      const w = base * (1 - s / (steps + 1));
      b.box('far', w, 22, w, x, s * 22 - 6, z, s >= steps - 1 ? 0xf2f6fa : jitter(s < 2 ? 0x5a8a3a : 0x8a8a8a, r, 0.06), a);
    }
  }
  for (let k = 0; k < 30; k++) {
    const a = (k / 30) * TAU, d = R + 70 + r() * 60;
    tree(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 2 + r(), r() < 0.3, 'far');
  }
  const sunDir = ctx.sunDir;
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshBasicMaterial({ color: 0xfff2a0, fog: false, depthWrite: false }));
  sun.position.set(cx, 0, cz).addScaledVector(sunDir, 560);
  sun.lookAt(cx, 0, cz);
  sun.renderOrder = -8;
  sun.name = 'sun';
  ctx.add(sun);
  const clouds = new THREE.Group();
  clouds.name = 'clouds';
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa8b8, transparent: true, opacity: 0.92 });
  for (let k = 0; k < 14; k++) {
    const w = 30 + r() * 40, d = 16 + r() * 20;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 6, d), cloudMat);
    m.position.set(cx + r.range(-400, 400), 130 + r() * 40, cz + r.range(-300, 300));
    clouds.add(m);
  }
  ctx.add(clouds);
  ctx.onUpdate((dt) => {
    for (const m of clouds.children) {
      m.position.x += dt * 4;
      if (m.position.x > cx + 420) m.position.x = cx - 420;
    }
  });
}
