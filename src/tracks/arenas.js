// Battery battle arenas: closed floors with no laps. Each one is a very wide road round a small island, so the
// track builder, the cars, the items and the walls all work as they do on a race track (builder.js: def.arena).
// Three of them, each in the style of a race map: a kitchen table, the toy shop floor and a space station.
import * as THREE from 'three';
import * as TX from './textures.js';
import { mug, pkg, rock, trafficCone, gores } from './props.js';

const TAU = Math.PI * 2;

/** a ring that is almost a circle: a square with corners as round as the builder allows */
const ring = (a) => ({ waypoints: [[-a, -a], [a, -a], [a, a], [-a, a]], cornerRadius: a - 1.5 });
/** a stadium: two straights joined by half circles */
const oval = (a, b) => ({ waypoints: [[-a, -b], [a, -b], [a, b], [-a, b]], cornerRadius: b - 1.5 });

// ------------------------------------------------------------------------------------------------ floors
/** a red and white checked tablecloth */
const drawCloth = () => (g, w, h) => {
  g.fillStyle = '#fbf4ea';
  g.fillRect(0, 0, w, h);
  const n = 4, c = w / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = 'rgba(214,48,49,0.55)';
    g.fillRect(i * c, 0, c / 2, h);
    g.fillRect(0, i * c, w, c / 2);
  }
  g.strokeStyle = 'rgba(120,20,20,0.12)';
  g.lineWidth = 1;
  for (let i = 0; i < w; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
};
/** dark shop tiles with a neon line through every one */
const drawShopFloor = () => (g, w, h) => {
  g.fillStyle = '#12142a';
  g.fillRect(0, 0, w, h);
  const n = 4, c = w / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#181b38' : '#1e2246';
      g.fillRect(x * c + 3, y * c + 3, c - 6, c - 6);
    }
  }
  g.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    g.strokeStyle = i % 2 ? 'rgba(39,240,255,0.75)' : 'rgba(255,63,208,0.7)';
    g.beginPath(); g.moveTo(i * c, 0); g.lineTo(i * c, h); g.stroke();
    g.beginPath(); g.moveTo(0, i * c); g.lineTo(w, i * c); g.stroke();
  }
};
/** station deck plates with rivets and a glowing seam */
const drawDeck = () => (g, w, h) => {
  g.fillStyle = '#23263a';
  g.fillRect(0, 0, w, h);
  const n = 2, c = w / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#2b2f48' : '#31365a';
      g.fillRect(x * c + 4, y * c + 4, c - 8, c - 8);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      for (const [rx, rz] of [[18, 18], [c - 18, 18], [18, c - 18], [c - 18, c - 18]]) { g.beginPath(); g.arc(x * c + rx, y * c + rz, 5, 0, TAU); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      g.lineWidth = 2;
      for (let k = 40; k < c; k += 40) { g.beginPath(); g.moveTo(x * c + k, y * c + 12); g.lineTo(x * c + k - 24, y * c + c - 12); g.stroke(); }
    }
  }
  g.strokeStyle = 'rgba(124,92,255,0.9)';
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
};

/** shared: every arena has item rows all the way round and no hazards, forks or humps */
const common = {
  difficulty: 2,
  defaultLaps: 1,
  startFrac: 0,
  chevronCurvature: 9, // (no bend signs)
  chevron: { bg: '#ffc928', fg: '#2c2350' },
  gantry: { beam: 0x333333, bannerBg: '#222222', bannerFg: '#ffffff', accent: '#ff6b1a' },
  hazardsAt: [],
  branches: [],
};

// ------------------------------------------------------------------------------------------------ 1. kitchen table
const table = {
  ...common,
  id: 'arena-table',
  name: 'Table Top Tussle',
  description: 'A round kitchen table set for a fight. A cake in the middle, shakers to hide behind and a slick of syrup.',
  seed: 4101,
  halfWidth: 24,
  ...ring(30),
  road: { style: 'floorboards', fallback: 0xf2e6d8, roughness: 0.7 },
  arena: { floor: drawCloth(), tile: 22 },
  kerb: [0xd63031, 0xfff6e6],
  wall: { height: 1.15, block: 3.4, palette: [0xfff6e6, 0xffd9a8, 0xf8c98a], top: [0xd63031, 0xff7a59], skirt: 0xb07a45 },
  boostAt: [{ t: 0.07, lat: -9 }, { t: 0.57, lat: -9 }, { t: 0.32, lat: 12 }, { t: 0.82, lat: 12 }],
  pickupAt: [0.0, 0.167, 0.333, 0.5, 0.667, 0.833],
  obstaclesAt: [
    { t: 0.125, lat: 4, r: 1.7, kind: 'salt' }, { t: 0.375, lat: -6, r: 1.7, kind: 'salt' },
    { t: 0.625, lat: 4, r: 1.7, kind: 'salt' }, { t: 0.875, lat: -6, r: 1.7, kind: 'salt' },
    { t: 0.25, lat: 14, r: 1.1, kind: 'orange' }, { t: 0.75, lat: 14, r: 1.1, kind: 'orange' },
    { t: 0.05, lat: -14, r: 1.0, kind: 'orange' }, { t: 0.55, lat: -14, r: 1.0, kind: 'orange' },
  ],
  rampAt: [
    { t: 0.21, lat: -3, type: 'table', pad: false, colors: { top: [0xffc928, 0xfff6e6], side: 0xd63031 } },
    { t: 0.71, lat: -3, type: 'table', pad: false, colors: { top: [0xffc928, 0xfff6e6], side: 0xd63031 } },
  ],
  ramp: { top: [0xffc928, 0xd63031], side: 0xb07a45 },
  surfacesAt: [
    { t0: 0.42, t1: 0.48, lat0: 2, lat1: 18, kind: 'spill', name: 'Maple syrup', tint: 0xc9791f },
    { t0: 0.92, t1: 0.98, lat0: 2, lat1: 18, kind: 'spill', name: 'Maple syrup', tint: 0xc9791f },
  ],
  features: ['Cake island', 'Syrup slicks', '2 ramps'],
  decorate(ctx) {
    const b = ctx.batch, r = ctx.rng, L = ctx.line, cx = L.cx, cz = L.cz;
    ctx.background = new THREE.Color(0xf3dcc0);
    ctx.fog = new THREE.Fog(0xf3dcc0, 260, 900);
    ctx.lights({ hemi: [0xfff1dc, 0xb08a66, 1.05], sun: { color: 0xffe0ad, intensity: 2.0, dir: [0.3, 0.9, 0.5] } });
    ctx.ground(ctx.tex(512, 512, TX.drawWood('#b07a45')), 0xb07a45, 900, 14, { roughness: 0.6 });
    ctx.atlasTex = ctx.tex(1024, 1024, TX.drawPackages(), { clamp: true });
    ctx.bucket('atlas', new THREE.MeshLambertMaterial({ map: ctx.atlasTex, vertexColors: true }));

    for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
      if (o.kind === 'salt') {
        const pepper = (Math.round(o.x) + Math.round(o.z)) % 2 === 0;
        b.cyl('gloss', o.radius * 0.8, o.radius, 3.0, o.x, o.y, o.z, pepper ? 0x3a3330 : 0xf6f6f2, 14);
        b.sphere('gloss', o.radius * 0.84, o.x, o.y + 3.0, o.z, 0xb9c0c8, 1, 0.7, 1, 12, 8);
      } else {
        b.sphere('matte', o.radius, o.x, o.y + o.radius, o.z, 0xff8a1e, 1, 1, 1, 14, 10);
        b.cyl('matte', 0.07, 0.1, 0.28, o.x, o.y + o.radius * 1.95, o.z, 0x5a3a1e, 5);
      }
    });

    // the island: a cake on a stand, with a cherry on every slice
    b.cyl('gloss', 5.2, 4.4, 0.5, cx, 0, cz, 0xfdfdfd, 28);
    b.cyl('matte', 4.3, 4.3, 2.2, cx, 0.5, cz, 0xf7c8d8, 28);
    b.cyl('matte', 4.45, 4.45, 0.45, cx, 1.4, cz, 0x8a4a2a, 28);
    b.cyl('matte', 4.35, 4.3, 0.5, cx, 2.7, cz, 0xfff6ee, 28);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      b.sphere('gloss', 0.5, cx + Math.cos(a) * 3.3, 3.55, cz + Math.sin(a) * 3.3, 0xd61f3c, 1, 1, 1, 10, 8);
      b.sphere('matte', 0.62, cx + Math.cos(a) * 3.3, 3.15, cz + Math.sin(a) * 3.3, 0xffffff, 1, 0.5, 1, 10, 6);
    }
    b.cyl('matte', 0.16, 0.16, 2.6, cx, 3.2, cz, 0xffd23a, 8);
    b.sphere('glow', 0.34, cx, 6.05, cz, 0xffb02e, 0.8, 1.4, 0.8, 8, 6);
    ctx.reserve('cake', cx, cz, 6, true);

    // the rest of the table: giant mugs, boxes and plates round the arena
    const out = L.radius + ctx.def.halfWidth + 6;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU + 0.2, d = out + 10 + r() * 34;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (k % 3 === 0) mug(ctx, x, z, 5 + r() * 3, [0xd63031, 0x2b7de9, 0xffc928, 0x35b56a][k % 4]);
      else if (k % 3 === 1) pkg(ctx, 14 + r() * 6, 24 + r() * 10, 6, x, 0, z, a + 1.2);
      else {
        b.cyl('gloss', 9, 7.5, 0.7, x, 0, z, 0xfdfdfd, 24);
        b.cyl('gloss', 7, 7, 0.2, x, 0.7, z, 0xe9eef6, 24);
      }
      ctx.reserve('tableware', x, z, 9, true);
    }
  },
};

// ------------------------------------------------------------------------------------------------ 2. toy shop floor
const shop = {
  ...common,
  id: 'arena-shop',
  name: 'Shop Floor Showdown',
  description: 'The toy shop after closing. A long shelf of blocks splits the floor in two, with neon bumpers at each end.',
  seed: 4202,
  halfWidth: 22,
  ...oval(50, 28),
  road: { style: 'neon', base: '#14151f', edge: '#27f0ff', dash: '#ff3fd0', fallback: 0x14151f, roughness: 0.22, metalness: 0.3, emissive: 0.5 },
  arena: { floor: drawShopFloor(), tile: 20 },
  kerb: [0x1b1f3d, 0xffe14a],
  wall: { height: 1.2, block: 4, palette: [0x232850, 0x1a1e40], top: [0x27f0ff, 0xff3fd0], skirt: 0x151833, glowTop: true },
  boostAt: [{ t: 0.125, lat: -8 }, { t: 0.625, lat: -8 }, { t: 0.375, lat: 10 }, { t: 0.875, lat: 10 }],
  pickupAt: [0.04, 0.2, 0.31, 0.54, 0.7, 0.81],
  obstaclesAt: [
    { t: 0.385, lat: 2, r: 2.0, kind: 'bumper' }, { t: 0.885, lat: 2, r: 2.0, kind: 'bumper' },
    { t: 0.26, lat: 12, r: 1.0, kind: 'cone' }, { t: 0.5, lat: 12, r: 1.0, kind: 'cone' },
    { t: 0.76, lat: 12, r: 1.0, kind: 'cone' }, { t: 0.0, lat: 12, r: 1.0, kind: 'cone' },
    { t: 0.13, lat: 6, r: 1.1, kind: 'ball' }, { t: 0.63, lat: 6, r: 1.1, kind: 'ball' },
  ],
  rampAt: [
    { t: 0.07, lat: 9, type: 'table', pad: false, colors: { top: [0xff3fd0, 0x27f0ff], side: 0x1b1f3b, lip: 0xfff04a } },
    { t: 0.57, lat: 9, type: 'table', pad: false, colors: { top: [0xff3fd0, 0x27f0ff], side: 0x1b1f3b, lip: 0xfff04a } },
  ],
  ramp: { top: [0xff3fd0, 0x27f0ff], side: 0x1b1f3b, lip: 0xfff04a },
  surfacesAt: [],
  features: ['Shelf down the middle', 'Neon bumpers', '2 ramps'],
  decorate(ctx) {
    const b = ctx.batch, r = ctx.rng, L = ctx.line, cx = L.cx, cz = L.cz;
    const NEON = [0x27f0ff, 0xff3fd0, 0xffe14a, 0xb6ff3a];
    ctx.background = new THREE.Color(0x070818);
    ctx.fog = new THREE.Fog(0x0a0c24, 150, 560);
    ctx.lights({ hemi: [0x7f8cff, 0x241638, 0.9], ambient: [0x4a4a80, 0.6], sun: { color: 0xb4c8ff, intensity: 1.2, dir: [-0.3, 1, 0.45] } });
    const floorTex = ctx.tex(512, 512, TX.drawTiles('#161c3c', '#1b2248', '#2a3470', ['rgba(140,170,255,0.8)', 'rgba(255,120,230,0.6)', 'rgba(0,0,0,0.5)']));
    ctx.ground(floorTex, 0x181e40, 760, 38, { roughness: 0.22, metalness: 0.35 });
    ctx.atlasTex = ctx.tex(1024, 1024, TX.drawPackages(), { clamp: true });
    const am = new THREE.MeshLambertMaterial({ map: ctx.atlasTex, vertexColors: true });
    if (ctx.atlasTex) { am.emissiveMap = ctx.atlasTex; am.emissive = new THREE.Color(0xffffff); am.emissiveIntensity = 0.42; }
    ctx.bucket('atlas', am, true, true);

    for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
      if (o.kind === 'cone') trafficCone(ctx, o.x, o.y, o.z, o.radius * 1.05);
      else if (o.kind === 'ball') b.add('gloss', new THREE.SphereGeometry(o.radius, 14, 10), gores([NEON[0], 0xffffff, NEON[1], 0xffffff]), o.x, o.y + o.radius, o.z, 0.4, 0.7);
      else {
        // a pinball bumper: a fat post with a glowing cap
        b.cyl('gloss', o.radius, o.radius * 1.1, 1.5, o.x, o.y, o.z, 0x232850, 18);
        b.cyl('glow', o.radius * 1.12, o.radius * 1.12, 0.3, o.x, o.y + 1.5, o.z, 0xff3fd0, 18);
        b.cyl('gloss', o.radius * 0.8, o.radius * 0.95, 0.9, o.x, o.y + 1.8, o.z, 0xfdfdff, 18);
        b.sphere('glow', o.radius * 0.5, o.x, o.y + 2.9, o.z, 0x27f0ff, 1, 0.7, 1, 10, 6);
      }
    });

    // the island: a shelf of toy blocks along the middle of the floor
    const half = 50 - 28;
    const cols = [0xe53a2f, 0x2b7de9, 0xffc928, 0x35b56a, 0xff6fa8, 0x9379ea];
    for (let k = -5; k <= 5; k++) {
      const x = cx + (k / 5) * half;
      const n = 1 + ((k * k + 3) % 3);
      for (let j = 0; j < n; j++) b.box('matte', 3.6, 3.2, 3.6, x + (j % 2) * 0.3, j * 3.2, cz, cols[(k + 5 + j) % cols.length], (k * 0.37 + j * 0.6) % 0.5);
      b.box('glow', 0.5, 0.5, 0.5, x, n * 3.2 + 0.2, cz, NEON[(k + 5) % NEON.length]);
    }
    ctx.reserveBox('shelf', cx, cz, half * 2 + 8, 9, 0, true);

    // shelves of boxes round the outside
    const outX = 50 + 22 + 10, outZ = 28 + 22 + 10;
    for (let k = 0; k < 9; k++) {
      const x = cx - outX + (k / 8) * outX * 2;
      for (const s of [-1, 1]) {
        const z = cz + s * (outZ + 6 + r() * 4);
        pkg(ctx, 12 + r() * 6, 16 + r() * 14, 7, x, 0, z, s > 0 ? Math.PI : 0);
        ctx.reserve('boxes', x, z, 8, true);
      }
    }
    for (let k = 0; k < 4; k++) {
      const z = cz - outZ + 14 + (k / 3) * (outZ * 2 - 28);
      for (const s of [-1, 1]) {
        const x = cx + s * (outX + 8 + r() * 4);
        pkg(ctx, 12 + r() * 6, 16 + r() * 14, 7, x, 0, z, s * Math.PI / 2);
        ctx.reserve('boxes', x, z, 8, true);
      }
    }
  },
};

// ------------------------------------------------------------------------------------------------ 3. space station
const station = {
  ...common,
  id: 'arena-station',
  name: 'Station Zero',
  description: 'The landing deck of a space station. A reactor hums in the middle, fuel tanks give cover, the edge glows.',
  seed: 4303,
  halfWidth: 28,
  ...ring(36),
  road: { style: 'neon', base: '#12111c', edge: '#b45cff', dash: '#38e8ff', fallback: 0x23263a, roughness: 0.35, metalness: 0.3, emissive: 0.35 },
  arena: { floor: drawDeck(), tile: 26 },
  kerb: [0x27f0ff, 0xff3fd0],
  wall: { height: 1.1, block: 3.2, palette: [0x2a2f4a, 0x23283f, 0x30365a], top: [0x27f0ff, 0x7a5cff, 0xff3fd0], skirt: 0x14172a, glowTop: true },
  boostAt: [{ t: 0.0, lat: 0 }, { t: 0.25, lat: 0 }, { t: 0.5, lat: 0 }, { t: 0.75, lat: 0 }, { t: 0.125, lat: 16 }, { t: 0.625, lat: 16 }],
  pickupAt: [0.0625, 0.1875, 0.3125, 0.4375, 0.5625, 0.6875, 0.8125, 0.9375],
  obstaclesAt: [
    { t: 0.0, lat: -13, r: 2.3, kind: 'tank' }, { t: 0.25, lat: -13, r: 2.3, kind: 'tank' },
    { t: 0.5, lat: -13, r: 2.3, kind: 'tank' }, { t: 0.75, lat: -13, r: 2.3, kind: 'tank' },
    { t: 0.125, lat: 8, r: 1.9, kind: 'asteroid' }, { t: 0.375, lat: 8, r: 1.9, kind: 'asteroid' },
    { t: 0.625, lat: 8, r: 1.9, kind: 'asteroid' }, { t: 0.875, lat: 8, r: 1.9, kind: 'asteroid' },
  ],
  rampAt: [
    { t: 0.19, lat: 17, type: 'table', pad: false, colors: { top: [0x27f0ff, 0x14172a], side: 0x7a5cff, lip: 0xff3fd0 } },
    { t: 0.44, lat: 17, type: 'table', pad: false, colors: { top: [0x27f0ff, 0x14172a], side: 0x7a5cff, lip: 0xff3fd0 } },
    { t: 0.69, lat: 17, type: 'table', pad: false, colors: { top: [0x27f0ff, 0x14172a], side: 0x7a5cff, lip: 0xff3fd0 } },
    { t: 0.94, lat: 17, type: 'table', pad: false, colors: { top: [0x27f0ff, 0x14172a], side: 0x7a5cff, lip: 0xff3fd0 } },
  ],
  ramp: { top: [0xff3fd0, 0x27f0ff], side: 0x1b1f3b, lip: 0xfff04a },
  surfacesAt: [],
  features: ['Reactor core', 'Fuel tank cover', '4 ramps'],
  decorate(ctx) {
    const b = ctx.batch, r = ctx.rng, L = ctx.line, cx = L.cx, cz = L.cz;
    ctx.background = new THREE.Color(0x0a0820);
    ctx.fog = new THREE.Fog(0x120e30, 300, 1200);
    ctx.lights({ hemi: [0x9aa8ff, 0x2a2040, 0.95], ambient: [0x40306a, 0.4], sun: { color: 0xe8ecff, intensity: 2.2, dir: [-0.4, 0.75, 0.45] } });
    ctx.skyDome([[0, 0x2a1a5a], [0.12, 0x1a1248], [0.4, 0x0e0b2e], [1, 0x05040f]]);
    // (the hull round the deck is much darker than the deck, so the edge of the arena reads from anywhere on it)
    ctx.ground(ctx.tex(512, 512, TX.drawTiles('#11132a', '#161933', '#0a0b1a')), 0x11132a, 1500, 60, { roughness: 0.6, metalness: 0.3 });

    for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
      if (o.kind === 'asteroid') {
        rock(ctx, o.x, o.z, o.radius * 1.25, 0x6a6280, o.y);
        b.sphere('glow', 0.25, o.x + 0.5, o.y + o.radius * 1.4, o.z, 0x27f0ff, 1, 1, 1, 6, 4);
      } else {
        // a fuel tank: a white drum with an orange band and a cap
        b.cyl('gloss', o.radius * 0.92, o.radius * 0.92, 3.6, o.x, o.y, o.z, 0xeef0f8, 16);
        b.cyl('glow', o.radius * 0.95, o.radius * 0.95, 0.5, o.x, o.y + 1.5, o.z, 0xffb02e, 16);
        b.cyl('matte', o.radius * 0.4, o.radius * 0.4, 0.5, o.x, o.y + 3.6, o.z, 0x5a6278, 10);
      }
    });

    // the island: the reactor, a glowing core in a ring of struts
    b.cyl('gloss', 6.0, 6.4, 1.0, cx, 0, cz, 0x2a2f4a, 24);
    b.cyl('glow', 2.6, 2.6, 7.5, cx, 1.0, cz, 0x7cffd0, 18);
    b.sphere('glow', 3.2, cx, 9.4, cz, 0xb6ffe6, 1, 1, 1, 16, 12);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      b.box('gloss', 0.7, 8.6, 0.7, cx + Math.cos(a) * 4.8, 1.0, cz + Math.sin(a) * 4.8, 0x4a5078);
    }
    b.torus('glow', 4.9, 0.22, cx, 5.0, cz, 0x27f0ff, Math.PI / 2, 0, 0, TAU, 28, 5);
    b.torus('glow', 4.9, 0.22, cx, 8.6, cz, 0xff3fd0, Math.PI / 2, 0, 0, TAU, 28, 5);
    ctx.reserve('reactor', cx, cz, 7, true);

    // beyond the deck: landing lights and moon rocks
    const out = L.radius + ctx.def.halfWidth + 6;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU, x = cx + Math.cos(a) * (out + 3), z = cz + Math.sin(a) * (out + 3);
      b.cyl('gloss', 0.3, 0.4, 3.2, x, 0, z, 0x4a5078, 8);
      b.sphere('glow', 0.6, x, 3.5, z, k % 2 ? 0x27f0ff : 0xff3fd0, 1, 1, 1, 8, 6);
    }
    for (let k = 0; k < 18; k++) {
      const a = r() * TAU, d = out + 14 + r() * 70;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, s = 2.5 + r() * 5;
      rock(ctx, x, z, s, 0x5a5670);
      ctx.reserve('moonrock', x, z, s, true);
    }
  },
};

export const ARENA_DEFS = [table, shop, station];
