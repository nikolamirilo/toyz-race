// Track 10 — "Whispering Woods": a mossy dirt trail through a deep pine forest. A log bridge over the stream,
// leaf piles, toadstools, fireflies in the shade and a hedgehog that crosses whenever it likes.
import * as THREE from 'three';
import { jitter } from './util.js';
import { rock, mushroom } from './props.js';

const TAU = Math.PI * 2;

export const forest = {
  id: 'forest',
  name: 'Whispering Woods',
  description: 'A mossy trail under giant pines. A twisty chicane, a stream to ford, pinecones on the road and a hedgehog that will not hurry.',
  difficulty: 3,
  defaultLaps: 3,
  seed: 1010,
  halfWidth: 9,
  cornerRadius: 20,
  startFrac: 0.45,
  waypoints: [[-122, -65, 0], [85, -66.5, 0], [134, -16, 1.5], [100, 28, 2.5], [130, 74, 3.5], [36, 84, 2], [2, 34, 0.5], [-52, 76, 2], [-134, 28, 1]],
  humps: [{ at: 0.6, h: 1.3, len: 24 }],
  road: { style: 'asphalt', extra: 'leaves', base: '#43463f', edge: '#efe9d6', dash: '#f0c93a', fallback: 0x43463f, roughness: 0.9 },
  kerb: [0x6b4a2e, 0xe8dcc0],
  wall: { height: 1.1, block: 3, palette: [0x7a5a3a, 0x6b4e32, 0x86643f], top: [0x4f7a34, 0x5a8a3a, 0x46702e], skirt: 0x4a3420 },
  chevronCurvature: 1 / 30,
  chevron: { bg: '#e8dcc0', fg: '#3f6a2a' },
  gantry: { beam: 0x6b4a2e, post: 0x4a3420, bannerBg: '#3f6a2a', bannerFg: '#f6eed8', accent: '#e8a23a' },
  boostAt: [{ t: 0.12 }, { t: 0.625, lat: -2.5 }],
  pickupAt: [0.07, 0.23, 0.37, 0.53, 0.72, 0.9],
  // stumps are solid; pinecones and acorns are light: knock them into the ferns
  obstaclesAt: [
    { t: 0.3, lat: -3.5, r: 1.3, kind: 'stump' }, { t: 0.56, lat: 3.5, r: 1.3, kind: 'stump' },
    { t: 0.17, lat: 3, r: 1.0, kind: 'pinecone' }, { t: 0.44, lat: -2.5, r: 1.0, kind: 'pinecone' },
    { t: 0.5, lat: 2.5, r: 0.9, kind: 'acorn' }, { t: 0.87, lat: -3, r: 0.9, kind: 'acorn' },
  ],
  rampAt: [
    { t: 1 - 45 / 700, lat: 2.5 },
    // a fallen-log table-top in the clearing
    { t: 0.665, lat: -2.5, type: 'table', pad: false, colors: { top: [0x8a6a48, 0x6b4a2e], side: 0x4a3420 } },
  ],
  ramp: { top: [0xe8a23a, 0x6b4a2e], side: 0x4a3420, lip: 0x9bd34a },
  surfacesAt: [
    { t0: 0.2, t1: 0.235, lat1: -1.5, kind: 'mud', name: 'Muddy puddle' },
    { t0: 0.4, t1: 0.43, lat0: 1, kind: 'grass', name: 'Leaf pile', color: 0xc07a2a, tint: 0xc8782a },
    { t0: 0.74, t1: 0.765, lat1: -1, kind: 'spill', name: 'Stream ford', tint: 0x5aa0c8 },
  ],
  hazardsAt: [
    { kind: 'hedgehog', name: 'Hedgehog', mode: 'spin', path: 'cross', t: 0.805, radius: 1.5, speed: 9, wait: 4.5, bob: 0.12, bobRate: 10, glow: 0xffb347, draw: drawHedgehog },
  ],
  branches: [
    // a narrow log-plank path round the outside of the chicane: longer, but smooth, with a boost pad
    {
      name: 'Log Bridge', from: 0.12, to: 0.36, waypoints: [[158, -58, { r: 24 }], [160, 46, { r: 24 }]], lead: 14, leadOut: 14, leadRadius: 18, halfWidth: 6.5,
      road: { style: 'planks', fallback: 0xb98a55, roughness: 0.85 },
      boostAt: [{ u: 0.5, lat: 0 }],
      pickupAt: [0.3],
    },
  ],
  features: ['Table ramp', 'Hedgehog', 'Muddy puddle'],
  decorate,
};

function drawHedgehog(b) {
  b.sphere('matte', 1.3, 0, 1.0, -0.1, 0x5a3e28, 1, 0.75, 1.2, 14, 10);
  // spines: little cones all over the back
  for (let k = 0; k < 40; k++) {
    const a = k * 2.399, u = (k / 40) * 0.9 + 0.05;
    const y = Math.cos(u * Math.PI * 0.55), s = Math.sqrt(1 - y * y);
    const nx = Math.cos(a) * s, nz = Math.sin(a) * s * 1.2 - 0.25;
    if (nz > 0.9) continue;
    const g = new THREE.ConeGeometry(0.12, 0.6, 4);
    g.rotateX(Math.PI / 2);
    g.lookAt(new THREE.Vector3(nx, y * 0.75, nz));
    b.add('matte', g, k % 3 ? 0x3a2818 : 0xd8c8a8, nx * 1.25, 1.0 + y * 0.95, nz * 1.25 - 0.1);
  }
  b.sphere('matte', 0.6, 0, 0.85, 1.15, 0xc8a07a, 1, 0.9, 1.3, 10, 8);
  b.sphere('matte', 0.15, 0, 0.9, 1.9, 0x111111, 1, 1, 1, 6, 4);
  for (const s of [-1, 1]) b.sphere('matte', 0.1, s * 0.28, 1.15, 1.6, 0x111111, 1, 1, 1, 6, 4);
  for (const [x, z] of [[-0.6, 0.5], [0.6, 0.5], [-0.6, -0.6], [0.6, -0.6]]) b.cyl('matte', 0.16, 0.18, 0.5, x, 0, z, 0x8a6a48, 6);
}

/** Forest floor: dark moss, needles and leaf litter. */
const drawFloor = () => (g, w, h) => {
  g.fillStyle = '#3f5a2a';
  g.fillRect(0, 0, w, h);
  for (let k = 0; k < 12000; k++) {
    g.fillStyle = ['#36502a', '#4a6a30', '#5a4a2a', '#4a3a22', '#567a34', '#6b5a32'][k % 6];
    g.globalAlpha = 0.6;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2);
  }
  g.globalAlpha = 0.35;
  for (let k = 0; k < 40; k++) {
    g.fillStyle = ['#c8782a', '#a8541e', '#e0a23a'][k % 3];
    g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3, 6, Math.random() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
};

function decorate(ctx) {
  const b = ctx.batch, r = ctx.rng, L = ctx.line;
  const cx = L.cx, cz = L.cz, R = L.radius;
  ctx.background = new THREE.Color(0xa9c8b0);
  ctx.fog = new THREE.Fog(0x9cbfa4, 160, 780);
  ctx.lights({ hemi: [0xd8f0d0, 0x3a5a28, 0.95], sun: { color: 0xfff0c8, intensity: 2.2, dir: [0.3, 0.85, 0.42] } });
  ctx.skyDome([[0, 0xc8e0c8], [0.15, 0xa8d0e8], [0.5, 0x78b4e0], [1, 0x4a8ad0]]);
  ctx.ground(ctx.tex(512, 512, drawFloor()), 0x3f5a2a, 1700, 80);

  // ---- obstacles ----
  for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
    if (o.kind === 'stump') {
      b.cyl('matte', o.radius * 0.95, o.radius * 1.15, 1.6, o.x, o.y, o.z, 0x6b4a2e, 12);
      b.cyl('matte', o.radius * 0.9, o.radius * 0.9, 0.08, o.x, o.y + 1.6, o.z, 0xd8b884, 12);
      b.torus('matte', o.radius * 0.5, 0.05, o.x, o.y + 1.69, o.z, 0xa8844e, Math.PI / 2, 0, 0, TAU, 14, 3);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + 0.4;
        b.add('matte', new THREE.CylinderGeometry(0.22, 0.35, 1.4, 6), 0x5a3e24, o.x + Math.cos(a) * o.radius, o.y + 0.25, o.z + Math.sin(a) * o.radius, -a, 0, 1.2);
      }
      b.sphere('matte', 0.45, o.x + 0.5, o.y + 1.75, o.z - 0.3, 0xe53a2f, 1, 0.45, 1, 10, 6);
    } else if (o.kind === 'pinecone') {
      for (let k = 0; k < 6; k++) {
        const y = o.y + 0.25 + k * 0.28, rr = o.radius * (0.75 - Math.abs(k - 2) * 0.12);
        b.add('matte', new THREE.ConeGeometry(rr, 0.4, 8), k % 2 ? 0x8a5a2e : 0x6b4420, o.x, y, o.z, k * 0.4, Math.PI);
      }
      b.sphere('matte', 0.2, o.x, o.y + 1.95, o.z, 0x5a3a1c, 1, 1, 1, 6, 4);
    } else {
      // acorn: a nut with a scaly cap and a stalk
      b.sphere('gloss', o.radius * 0.72, o.x, o.y + o.radius * 0.8, o.z, 0xb5803f, 1, 1.15, 1, 12, 9);
      b.sphere('matte', o.radius * 0.78, o.x, o.y + o.radius * 1.28, o.z, 0x7a5a32, 1, 0.55, 1, 12, 6);
      b.cyl('matte', 0.08, 0.1, 0.4, o.x, o.y + o.radius * 1.6, o.z, 0x5a3a1c, 5);
    }
  });

  // ---- trees: tall pines, round oaks, birches ----
  const pine = (x, z, s, key = 'matte') => {
    b.cyl(key, 0.9 * s, 1.3 * s, 8 * s, x, 0, z, 0x5a3e24, 6);
    for (let k = 0; k < 4; k++) b.cone(key, (7 - k * 1.4) * s, 9 * s, x, (5 + k * 5) * s, z, jitter(0x2f5a2a, r, 0.12), 8);
  };
  const oak = (x, z, s) => {
    b.cyl('matte', 1.2 * s, 1.6 * s, 9 * s, x, 0, z, 0x6b4a2e, 7);
    for (let k = 0; k < 5; k++) b.sphere('matte', (4 + r() * 2) * s, x + r.range(-3, 3) * s, (11 + r() * 4) * s, z + r.range(-3, 3) * s, jitter(0x4a7a2e, r, 0.15), 1, 0.85, 1, 10, 7);
  };
  const birch = (x, z, s) => {
    b.cyl('matte', 0.6 * s, 0.75 * s, 14 * s, x, 0, z, 0xf0ece0, 7);
    for (let k = 1; k < 7; k++) b.cyl('matte', 0.62 * s, 0.62 * s, 0.3 * s, x, k * 2 * s, z, 0x2a2a2a, 7);
    for (let k = 0; k < 3; k++) b.sphere('matte', (2.6 + r()) * s, x + r.range(-1.5, 1.5) * s, (13 + k * 1.6) * s, z + r.range(-1.5, 1.5) * s, jitter(0x8ac04a, r, 0.12), 1, 1.2, 1, 9, 6);
  };
  ctx.scatter(70, [-220, -150, 220, 160], () => 6 + r() * 4, (x, z, rad) => {
    const k = r();
    if (k < 0.55) pine(x, z, rad / 7);
    else if (k < 0.8) oak(x, z, rad / 6);
    else birch(x, z, rad / 4);
  }, { name: 'tree', solid: true });
  ctx.scatterBeside(18, 2.5, 9, 5, (x, z, rad) => pine(x, z, 0.7), { name: 'tree', solid: true });

  // ---- toadstools, ferns, logs, mossy rocks ----
  ctx.scatterBeside(26, 0.6, 9, () => 2.4 + r() * 2.2, (x, z, rad) => mushroom(ctx, x, z, rad / 3.5), { name: 'toadstool', solid: true });
  const fern = (x, z, s) => {
    for (let k = 0; k < 7; k++) {
      const g = new THREE.SphereGeometry(1, 6, 4);
      g.scale(3.2 * s, 0.25 * s, 0.9 * s);
      g.translate(2.8 * s, 0, 0);
      b.add('matte', g, jitter(0x4f8a34, r, 0.15), x, 0.8 * s, z, (k / 7) * TAU + r() * 0.3, 0, -0.45);
    }
  };
  ctx.scatterBeside(40, 0.5, 12, () => 1.5 + r(), (x, z, rad) => fern(x, z, rad / 2), { name: 'fern' });
  ctx.scatter(40, [-220, -150, 220, 160], 2.5, (x, z, rad) => fern(x, z, 1.2), { name: 'fern', avoidSolids: false });
  ctx.scatterBeside(8, 3, 10, 5.5, (x, z, rad, i, h) => {
    b.add('matte', new THREE.CylinderGeometry(1.4, 1.6, 10, 10), 0x6b4a2e, x, 1.4, z, h, 0, Math.PI / 2);
    b.sphere('matte', 1.2, x, 2.6, z, 0x5a8a3a, 2.5, 0.4, 1, 8, 5);
  }, { name: 'log', solid: true });
  ctx.scatter(30, [-220, -150, 220, 160], () => 1.5 + r() * 3, (x, z, rad) => {
    rock(ctx, x, z, rad, r.pick([0x7a7a70, 0x8a8a7c, 0x6b6b62]));
    b.sphere('matte', rad * 0.7, x, rad * 0.75, z, 0x5a8a3a, 1.2, 0.35, 1.2, 8, 5);
  }, { name: 'rock' });

  // ---- a log cabin with a smoking chimney ----
  const cb = ctx.spot('cabin', -40, -20, 16);
  for (let k = 0; k < 7; k++) {
    b.add('matte', new THREE.CylinderGeometry(0.9, 0.9, 24, 8), jitter(0x8a5a32, r, 0.05), cb.x, 0.9 + k * 1.7, cb.z - 8, 0, 0, Math.PI / 2);
    b.add('matte', new THREE.CylinderGeometry(0.9, 0.9, 24, 8), jitter(0x8a5a32, r, 0.05), cb.x, 0.9 + k * 1.7, cb.z + 8, 0, 0, Math.PI / 2);
    b.add('matte', new THREE.CylinderGeometry(0.9, 0.9, 17, 8), jitter(0x7a4f2c, r, 0.05), cb.x - 11.2, 0.9 + k * 1.7, cb.z, 0, Math.PI / 2, 0);
    b.add('matte', new THREE.CylinderGeometry(0.9, 0.9, 17, 8), jitter(0x7a4f2c, r, 0.05), cb.x + 11.2, 0.9 + k * 1.7, cb.z, 0, Math.PI / 2, 0);
  }
  b.add('matte', new THREE.CylinderGeometry(0.1, 13, 7, 4, 1), 0x8a2f24, cb.x, 15.5, cb.z, Math.PI / 4);
  b.box('matte', 3, 10, 3, cb.x + 6, 8, cb.z + 3, 0x7a7a70);
  b.box('matte', 4, 6, 0.4, cb.x, 0, cb.z + 8.9, 0x4a3420);
  for (const s of [-1, 1]) b.box('glow', 3, 3, 0.3, cb.x + s * 6.5, 4, cb.z + 8.9, 0xffd27a);
  const smoke = [];
  const smokeMat = new THREE.MeshLambertMaterial({ color: 0xd8d8d0, transparent: true, opacity: 0.5, depthWrite: false });
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), smokeMat);
    m.name = 'smoke';
    ctx.add(m);
    smoke.push(m);
  }
  ctx.onUpdate((dt, t) => {
    smoke.forEach((m, i) => {
      const k = ((t * 0.25 + i / smoke.length) % 1);
      m.position.set(cb.x + 6 + Math.sin(t + i) * k * 2, 19 + k * 22, cb.z + 3 + k * 4);
      m.scale.setScalar(0.6 + k * 2.2);
    });
  });

  // ---- a stream across the meadow ----
  const stream = new THREE.Mesh(new THREE.PlaneGeometry(26, 600), new THREE.MeshStandardMaterial({ color: 0x4a90b8, roughness: 0.15, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  stream.rotation.x = -Math.PI / 2;
  const sx = cx - 210, sz = cz;
  stream.position.set(sx, 0.05, sz);
  stream.name = 'stream';
  ctx.add(stream);
  ctx.reserveBox('stream', sx, sz, 26, 600, 0, false);

  // ---- far: a wall of dark pines and blue hills ----
  for (let k = 0; k < 80; k++) {
    const a = (k / 80) * TAU + r() * 0.05, d = R + 80 + r() * 90;
    pine(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 3 + r() * 2.5, 'far');
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU + 0.3, d = 470 + r() * 60;
    b.sphere('far', 150 + r() * 50, cx + Math.cos(a) * d, -30, cz + Math.sin(a) * d, jitter(0x5a7a8a, r, 0.06), 1.2, 0.55, 1, 14, 8);
  }

  // ---- fireflies drifting in the shade ----
  const N = 140, base = [];
  for (let tries = 0; base.length < N && tries < 4000; tries++) {
    const x = cx + r.range(-200, 200), z = cz + r.range(-150, 150);
    if (ctx.clearance(x, z) > 6) base.push([x, 1 + r() * 8, z]);
  }
  const flyMat = new THREE.MeshBasicMaterial({ color: 0xeaff7a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const flies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 6, 4), flyMat, base.length);
  flies.name = 'fireflies';
  flies.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  ctx.add(flies);
  ctx.onUpdate((dt, t) => {
    for (let i = 0; i < base.length; i++) {
      const p = base[i];
      m4.makeTranslation(p[0] + Math.sin(t * 0.5 + i) * 3, p[1] + Math.sin(t * 0.9 + i * 1.7) * 1.2, p[2] + Math.cos(t * 0.4 + i * 0.7) * 3);
      flies.setMatrixAt(i, m4);
    }
    flies.instanceMatrix.needsUpdate = true;
    flyMat.opacity = 0.6 + 0.3 * Math.sin(t * 3);
  });
}
