// Track 9 — "Stardust Circuit": a neon race track on a little moon, under a sky full of planets. A mega ramp off
// the start straight, glowing crystals, floating asteroids and a patrolling flying saucer.
import * as THREE from 'three';
import { Batch, jitter } from './util.js';
import { rock } from './props.js';

const TAU = Math.PI * 2;

export const galaxy = {
  id: 'galaxy',
  name: 'Stardust Circuit',
  description: 'A neon ribbon across a tiny moon. Launch off the mega ramp into the stars, skate over comet ice and mind the saucer that sweeps the back straight.',
  difficulty: 3,
  defaultLaps: 3,
  seed: 9909,
  halfWidth: 9,
  cornerRadius: 22,
  startFrac: 0.45,
  waypoints: [[-130, -55, 0], [92, -56.5, 0], [134, -3, 2], [104, 56, 5], [30, 72, 6], [-18, 32, 3], [-72, 72, 4.5], [-136, 24, 1]],
  humps: [{ at: 0.42, h: 1.6, len: 28 }],
  road: { style: 'neon', base: '#12111c', edge: '#b45cff', dash: '#38e8ff', fallback: 0x12111c, roughness: 0.28, metalness: 0.25, emissive: 0.7 },
  kerb: [0x27f0ff, 0xff3fd0],
  wall: { height: 1.1, block: 3.2, palette: [0x2a2f4a, 0x23283f, 0x30365a], top: [0x27f0ff, 0x7a5cff, 0xff3fd0], skirt: 0x14172a },
  chevronCurvature: 1 / 30,
  chevron: { bg: '#14172a', fg: '#27f0ff' },
  gantry: { beam: 0x30365a, post: 0x23283f, bannerBg: '#1b1f3b', bannerFg: '#27f0ff', accent: '#ff3fd0' },
  boostAt: [{ t: 0.3, lat: 2.5 }, { t: 0.78, lat: -2.5 }],
  pickupAt: [0.17, 0.27, 0.4, 0.53, 0.7, 0.86],
  hoop: { color: 0xff3fd0 },
  // asteroids are solid; energy orbs and fuel canisters are light: send them spinning off into space
  obstaclesAt: [
    { t: 0.235, lat: 3.5, r: 1.3, kind: 'asteroid' }, { t: 0.64, lat: -3.5, r: 1.3, kind: 'asteroid' },
    { t: 0.33, lat: -2.5, r: 1.0, kind: 'orb' }, { t: 0.5, lat: 3, r: 1.0, kind: 'orb' },
    { t: 0.465, lat: -3, r: 0.9, kind: 'canister' }, { t: 0.82, lat: 3, r: 0.9, kind: 'canister' },
  ],
  rampAt: [
    { t: 1 - 45 / 682, lat: -2.5 },
    // the launch ramp: just past the line, a big boosted jump down the start straight
    { t: 0.035, lat: 1.5, type: 'mega', colors: { top: [0x27f0ff, 0x14172a], side: 0x7a5cff, lip: 0xff3fd0 } },
  ],
  ramp: { top: [0xff3fd0, 0x27f0ff], side: 0x1b1f3b, lip: 0xfff04a },
  surfacesAt: [
    { t0: 0.36, t1: 0.39, lat1: -1, kind: 'ice', name: 'Comet ice' },
    { t0: 0.555, t1: 0.585, lat0: 1, kind: 'spill', name: 'Plasma pool', tint: 0x9a5cff },
    { t0: 0.845, t1: 0.87, lat1: -1.5, kind: 'sand', name: 'Moon dust', color: 0x9a96a8 },
  ],
  hazardsAt: [
    { kind: 'saucer', name: 'Flying saucer', mode: 'bump', path: 'sweep', t: 0.72, radius: 1.7, speed: 4.5, wait: 2.2, spin: 3, glow: 0x7cff5a, draw: drawSaucer },
  ],
  branches: [
    // a glass tube round the outside of the east bend: longer, but flat, smooth and with two boost pads
    {
      name: 'Glass Tube', from: 0.11, to: 0.36, waypoints: [[160, -52, { r: 26 }], [162, 24, { r: 26 }]], lead: 14, leadOut: 14, leadRadius: 18, halfWidth: 7,
      road: { style: 'mat', fallback: 0x3a3e4b, roughness: 0.4, metalness: 0.2 },
      boostAt: [{ u: 0.35, lat: 0 }, { u: 0.68, lat: 0 }],
      pickupAt: [0.5],
    },
  ],
  features: ['Mega ramp', 'Flying saucer', 'Comet ice'],
  decorate,
};

function drawSaucer(b) {
  b.sphere('gloss', 1.7, 0, 1.1, 0, 0xb8c2d8, 1, 0.32, 1, 20, 10);
  b.sphere('gloss', 0.85, 0, 1.45, 0, 0x7cff5a, 1, 0.8, 1, 14, 9);
  b.torus('glow', 1.55, 0.09, 0, 1.05, 0, 0x7cff5a, Math.PI / 2, 0, 0, TAU, 24, 4);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    b.sphere('glow', 0.16, Math.cos(a) * 1.25, 0.92, Math.sin(a) * 1.25, k % 2 ? 0xff3fd0 : 0x27f0ff, 1, 1, 1, 6, 4);
  }
  b.cyl('matte', 0.5, 0.9, 0.5, 0, 0.35, 0, 0x5a6278, 12);
}

/** Moon ground: grey-violet dust with craters. */
const drawMoon = () => (g, w, h) => {
  g.fillStyle = '#4a4660';
  g.fillRect(0, 0, w, h);
  for (let k = 0; k < 9000; k++) {
    g.fillStyle = ['#3e3a52', '#56526e', '#423e58', '#5e5a78'][k % 4];
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  for (let k = 0; k < 14; k++) {
    const x = Math.random() * w, y = Math.random() * h, rr = 6 + Math.random() * 26;
    g.fillStyle = 'rgba(20,18,32,0.35)';
    g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
    g.strokeStyle = 'rgba(140,134,170,0.35)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(x - 1, y - 1, rr, 3.6, 6.0); g.stroke();
  }
};

function decorate(ctx) {
  const b = ctx.batch, r = ctx.rng, L = ctx.line;
  const cx = L.cx, cz = L.cz, R = L.radius;
  ctx.background = new THREE.Color(0x0a0820);
  ctx.fog = new THREE.Fog(0x120e30, 320, 1300);
  ctx.lights({ hemi: [0x9aa8ff, 0x2a2040, 0.9], ambient: [0x40306a, 0.35], sun: { color: 0xe8ecff, intensity: 2.3, dir: [-0.4, 0.75, 0.45] } });
  ctx.skyDome([[0, 0x2a1a5a], [0.12, 0x1a1248], [0.4, 0x0e0b2e], [1, 0x05040f]]);
  ctx.ground(ctx.tex(512, 512, drawMoon()), 0x4a4660, 1700, 40, { roughness: 1 });

  // ---- obstacles ----
  for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
    if (o.kind === 'asteroid') {
      rock(ctx, o.x, o.z, o.radius * 1.25, 0x6a6280, o.y);
      b.sphere('glow', 0.25, o.x + 0.5, o.y + o.radius * 1.4, o.z, 0x27f0ff, 1, 1, 1, 6, 4);
    } else if (o.kind === 'orb') {
      b.sphere('glow', o.radius * 0.7, o.x, o.y + o.radius, o.z, 0xff3fd0, 1, 1, 1, 14, 10);
      b.torus('gloss', o.radius * 0.95, 0.12, o.x, o.y + o.radius, o.z, 0xd8e0ff, 0.6, 0.3, 0, TAU, 20, 5);
      b.torus('gloss', o.radius * 0.95, 0.12, o.x, o.y + o.radius, o.z, 0xd8e0ff, -0.6, 1.2, 0, TAU, 20, 5);
    } else {
      // fuel canister: a white cylinder with a stripe and a cap
      b.cyl('gloss', o.radius * 0.7, o.radius * 0.7, o.radius * 2, o.x, o.y, o.z, 0xeef0f8, 14);
      b.cyl('glow', o.radius * 0.72, o.radius * 0.72, o.radius * 0.35, o.x, o.y + o.radius * 0.8, o.z, 0xffb02e, 14);
      b.cyl('matte', o.radius * 0.3, o.radius * 0.3, o.radius * 0.3, o.x, o.y + o.radius * 2, o.z, 0x5a6278, 10);
    }
  });

  // ---- stars: a shell of tiny glowing points (never fogged) ----
  const starGeo = new THREE.OctahedronGeometry(1, 0);
  for (let k = 0; k < 1400; k++) {
    const u = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - u * u);
    const y = Math.abs(u) * 520 + 30, d = 560;
    const x = cx + Math.cos(a) * s * d, z = cz + Math.sin(a) * s * d;
    const g = starGeo.clone();
    g.scale(1, 1, 1).scale(0.9 + r() * 1.6, 0.9 + r() * 1.6, 0.9 + r() * 1.6);
    b.add('glowNoFog', g, r.pick([0xffffff, 0xcfe0ff, 0xffe8c8, 0xd8c8ff]), x, y, z);
  }

  // ---- planets ----
  const planet = (a, elev, d, rad, c1, c2, ring) => {
    const x = cx + Math.cos(a) * d * Math.cos(elev), y = Math.sin(elev) * d, z = cz + Math.sin(a) * d * Math.cos(elev);
    const g = new THREE.SphereGeometry(rad, 32, 20);
    const tmp = new THREE.Color(), A = new THREE.Color(c1), B = new THREE.Color(c2);
    b.add('glowNoFog', g, (px, py) => tmp.copy(A).lerp(B, 0.5 + 0.5 * Math.sin((py / rad) * 7)), x, y, z);
    if (ring) b.torus('glowNoFog', rad * 1.7, rad * 0.18, x, y, z, ring, Math.PI / 2 - 0.35, 0.4, 0, TAU, 48, 3);
  };
  planet(0.6, 0.32, 520, 70, 0xff9a5a, 0xc0503a, 0xe8c89a);
  planet(2.4, 0.55, 540, 34, 0x5ad0ff, 0x2a6ad8, 0);
  planet(4.1, 0.22, 530, 48, 0xb07aff, 0x6a3ad0, 0xd8b0ff);
  planet(5.3, 0.7, 500, 18, 0xe8e8f0, 0xa8a8c0, 0);

  // ---- glowing crystals beside the road, craters and rocks on the plain ----
  const crystal = (x, z, s, c) => {
    for (let k = 0; k < 4; k++) {
      const g = new THREE.ConeGeometry(0.9 * s, (4 + r() * 4) * s, 5);
      g.translate(0, (2 + r() * 2) * s, 0);
      b.add('glow', g, jitter(c, r, 0.12), x + r.range(-1, 1) * s, 0, z + r.range(-1, 1) * s, r() * TAU, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7);
    }
  };
  ctx.scatterBeside(34, 1, 10, () => 1.8 + r() * 1.5, (x, z, rad) => crystal(x, z, rad / 1.8, r.pick([0x27f0ff, 0xff3fd0, 0x9a5cff, 0x7cff5a])), { name: 'crystal', solid: true });
  ctx.scatter(26, [-230, -160, 230, 160], () => 6 + r() * 12, (x, z, rad) => {
    b.cyl('matte', rad, rad * 1.15, 1.2, x, 0, z, 0x3a3650, 22);
    b.cyl('matte', rad * 0.82, rad * 0.82, 1.25, x, 0, z, 0x2a2640, 22);
  }, { name: 'crater', solid: true });
  ctx.scatter(50, [-230, -160, 230, 160], () => 1 + r() * 3.5, (x, z, rad) => rock(ctx, x, z, rad, r.pick([0x5a5470, 0x6a6280, 0x4a4660])), { name: 'moonrock' });

  // ---- a rocket on its launch pad, a dome base, antenna towers ----
  const rk = ctx.spot('rocket', -40, -5, 14);
  b.cyl('matte', 12, 13, 2, rk.x, 0, rk.z, 0x30365a, 20);
  for (let k = 0; k < 4; k++) b.box('matte', 1.4, 26, 1.4, rk.x + Math.cos(k * Math.PI / 2) * 9, 2, rk.z + Math.sin(k * Math.PI / 2) * 9, 0x5a6278);
  b.cyl('gloss', 4, 4, 30, rk.x, 2, rk.z, 0xeef0f8, 20);
  b.cyl('gloss', 4.05, 4.05, 3, rk.x, 22, rk.z, 0xff3fd0, 20);
  b.cone('gloss', 4, 10, rk.x, 32, rk.z, 0xff3fd0, 20);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU;
    b.box('gloss', 0.6, 8, 5, rk.x + Math.cos(a) * 4.6, 2, rk.z + Math.sin(a) * 4.6, 0x27f0ff, -a);
  }
  b.sphere('glow', 1.2, rk.x, 16, rk.z + 4.05, 0x27f0ff, 1, 1, 0.3, 10, 8);
  const dm = ctx.spot('dome', 30, 30, 18);
  b.add('gloss', new THREE.SphereGeometry(16, 24, 12, 0, TAU, 0, Math.PI / 2), 0xd8e0ff, dm.x, 0, dm.z);
  b.torus('glow', 16, 0.4, dm.x, 0.4, dm.z, 0x27f0ff, Math.PI / 2, 0, 0, TAU, 40, 4);
  b.cyl('matte', 3, 3, 5, dm.x + 16, 0, dm.z, 0x5a6278, 10);
  for (const [x, z] of [[100, 20], [-100, 50], [60, -20]]) {
    const p = ctx.spot('antenna', x, z, 4);
    b.cyl('matte', 0.5, 1.2, 34, p.x, 0, p.z, 0x5a6278, 6);
    b.add('gloss', new THREE.SphereGeometry(6, 16, 8, 0, TAU, 0, Math.PI / 3), 0xd8e0ff, p.x, 34, p.z, 0, -0.8);
    b.sphere('glow', 0.8, p.x, 36, p.z, 0xff3fd0, 1, 1, 1, 8, 6);
  }

  // ---- floating asteroids that slowly turn, high over the track ----
  const ab = new Batch();
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * TAU + r() * 0.3, d = R * 0.5 + r() * R * 0.9, y = 60 + r() * 60, s = 3 + r() * 7;
    const g = new THREE.IcosahedronGeometry(s, 0);
    ab.add('a', g, jitter(0x6a6280, r, 0.12), Math.cos(a) * d, y, Math.sin(a) * d, r() * TAU, r() * TAU);
  }
  const belt = ab.build({ a: ctx.mats.far })[0];
  belt.matrixAutoUpdate = true;
  belt.position.set(cx, 0, cz);
  belt.name = 'asteroids';
  ctx.add(belt);
  ctx.onUpdate((dt) => { belt.rotation.y += dt * 0.03; });

  // ---- mountains on the horizon ----
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU + r() * 0.2, d = 430 + r() * 70, h = 70 + r() * 90;
    b.cone('far', 90 + r() * 50, h, cx + Math.cos(a) * d, -6, cz + Math.sin(a) * d, jitter(0x2e2a48, r, 0.08), 6);
  }
  // shooting star
  const streak = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.05, 60, 6).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.9, depthWrite: false }));
  streak.name = 'shooting-star';
  ctx.add(streak);
  ctx.onUpdate((dt, t) => {
    const k = (t % 9) / 9;
    streak.visible = k < 0.12;
    streak.position.set(cx - 300 + k * 5200, 300 - k * 1200, cz + 260);
    streak.material.opacity = 0.9 * (1 - k / 0.12);
  });
}
