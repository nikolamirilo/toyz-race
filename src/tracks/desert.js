// Track 7 — "Sunbaked Bazaar": a sun-baked desert town. Sandstone alleys, market stalls, crates and a rattling
// tumbleweed. An original setting: no real map's layout, names or art.
import * as THREE from 'three';
import { jitter } from './util.js';
import { rock } from './props.js';

const TAU = Math.PI * 2;
const STONE = [0xdcbc86, 0xd2b07a, 0xe4c895, 0xc9a56e];
const STONE_D = 0xb08a58;

export const desert = {
  id: 'desert',
  name: 'Sunbaked Bazaar',
  description: 'Hot laps through a sandstone desert town: tight alleys, a busy market, wooden crates to smash and a tumbleweed with a mind of its own.',
  difficulty: 3,
  defaultLaps: 3,
  seed: 7707,
  halfWidth: 9,
  cornerRadius: 20,
  startFrac: 0.45,
  waypoints: [[-125, -60, 0], [60, -61.5, 0], [118, -28, 1], [126, 32, 3], [76, 66, 4], [22, 42, 2], [-22, 66, 1], [-82, 62, 3], [-132, 12, 1]],
  humps: [{ at: 0.5, h: 1.4, len: 26 }],
  road: { style: 'asphalt', extra: 'sand', base: '#5e5850', edge: '#f4ead2', dash: '#f2b632', fallback: 0x5e5850, roughness: 0.92 },
  kerb: [0xb5562f, 0xf4e6c8],
  wall: { height: 1.2, block: 2.8, palette: STONE, top: [0xeed6a4, 0xe6cc96, 0xf2ddb0], skirt: STONE_D },
  chevronCurvature: 1 / 30,
  chevron: { bg: '#f4e6c8', fg: '#b5562f' },
  gantry: { beam: 0x7a5232, post: 0x5e3f26, bannerBg: '#b5562f', bannerFg: '#fff1d2', accent: '#2f8f8a' },
  boostAt: [{ t: 0.12 }, { t: 0.68, lat: 2.5 }],
  pickupAt: [0.07, 0.25, 0.36, 0.53, 0.72, 0.88],
  // barrels are solid; crates and clay jars are light: smash through them
  obstaclesAt: [
    { t: 0.28, lat: -3.5, r: 1.2, kind: 'barrel' }, { t: 0.8, lat: 3.5, r: 1.2, kind: 'barrel' },
    { t: 0.17, lat: 3, r: 1.0, kind: 'crate' }, { t: 0.45, lat: -2.5, r: 1.0, kind: 'crate' },
    { t: 0.43, lat: 2.5, r: 0.9, kind: 'jar' }, { t: 0.85, lat: -3, r: 0.9, kind: 'jar' },
  ],
  rampAt: [
    { t: 1 - 45 / 668, lat: -2.5 },
    // a sandstone table-top on the run down from the old town
    { t: 0.59, lat: 2.5, type: 'table', pad: false, colors: { top: [0xe4c895, 0xb5562f], side: 0x8a5a36 } },
  ],
  ramp: { top: [0xb5562f, 0xf4e6c8], side: 0x7a5232, lip: 0x2f8f8a },
  surfacesAt: [
    { t0: 0.2, t1: 0.235, lat1: -1.5, kind: 'sand', name: 'Sand drift' },
    { t0: 0.745, t1: 0.775, lat0: 1, kind: 'spill', name: 'Spilled oil', tint: 0x4a3a30 },
  ],
  hazardsAt: [
    { kind: 'tumbleweed', name: 'Tumbleweed', mode: 'spin', path: 'cross', t: 0.71, radius: 1.5, speed: 9, wait: 4.5, roll: true, climb: 0.4, glow: 0xffb347, draw: drawTumbleweed },
  ],
  branches: [
    // a narrow back alley under the arches: shorter, but rough cobbles, a sand pile and no boost pad
    {
      name: 'Back Alley', from: 0.1, to: 0.33, waypoints: [[138, -62, { r: 24 }], [146, 4, { r: 24 }]], lead: 16, leadOut: 14, leadRadius: 18, halfWidth: 6.5,
      road: { style: 'paving', fallback: 0xa8987e, roughness: 0.95 },
      boostAt: [{ u: 0.5, lat: 0 }],
      pickupAt: [0.3],
    },
  ],
  features: ['Table ramp', 'Tumbleweed', 'Wooden crates'],
  decorate,
};

function drawTumbleweed(b) {
  // a ball of dry twigs: rings at every angle around a dark core
  b.sphere('matte', 1.05, 0, 0, 0, 0x8a6a3c, 1, 1, 1, 10, 8);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI;
    b.torus('matte', 1.45, 0.07, 0, 0, 0, k % 2 ? 0xb8925a : 0xa07a46, a, (k * 1.3) % Math.PI, 0, TAU, 18, 4);
  }
  for (let k = 0; k < 14; k++) {
    const a = k * 2.4, e = Math.sin(k * 1.7);
    b.add('matte', new THREE.CylinderGeometry(0.04, 0.06, 1.2, 4), 0xc9a066, Math.cos(a) * 1.2 * Math.sqrt(1 - e * e), e * 1.2, Math.sin(a) * 1.2 * Math.sqrt(1 - e * e), a, 0.6, k);
  }
}

/** Ground: pale, wind-rippled sand. */
const drawDunes = () => (g, w, h) => {
  g.fillStyle = '#e2c48e';
  g.fillRect(0, 0, w, h);
  for (let k = 0; k < 9000; k++) {
    g.fillStyle = ['#d8b97f', '#ecd3a2', '#cfae72', '#f2dcb0'][k % 4];
    g.globalAlpha = 0.5;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  g.globalAlpha = 0.16;
  g.strokeStyle = '#b8955c';
  g.lineWidth = 3;
  for (let y = 0; y < h; y += 22) {
    g.beginPath();
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 5);
    g.stroke();
  }
  g.globalAlpha = 1;
};

function decorate(ctx) {
  const b = ctx.batch, r = ctx.rng, L = ctx.line;
  const cx = L.cx, cz = L.cz, R = L.radius;
  ctx.background = new THREE.Color(0xf3d7a6);
  ctx.fog = new THREE.Fog(0xf0d4a2, 260, 1050);
  ctx.lights({ hemi: [0xfff0d0, 0xc59a62, 1.05], sun: { color: 0xfff0c8, intensity: 2.7, dir: [0.35, 0.85, 0.3] } });
  ctx.skyDome([[0, 0xfbe4b6], [0.12, 0xf3cf92], [0.4, 0x9cc6e6], [1, 0x3f86d0]]);
  ctx.ground(ctx.tex(512, 512, drawDunes()), 0xe2c48e, 1700, 70);

  // ---- obstacles ----
  for (const o of ctx.obstacles) ctx.drawObstacle(o, (b) => {
    if (o.kind === 'barrel') {
      b.cyl('matte', o.radius * 0.92, o.radius * 0.92, 2.3, o.x, o.y, o.z, 0x5b6f7a, 14);
      for (const y of [0.35, 1.95]) b.cyl('matte', o.radius * 0.97, o.radius * 0.97, 0.18, o.x, o.y + y, o.z, 0x2f3a40, 14);
      b.cyl('matte', o.radius * 0.6, o.radius * 0.6, 0.06, o.x, o.y + 2.3, o.z, 0x3c4a52, 10);
    } else if (o.kind === 'crate') {
      const s = o.radius * 1.45;
      b.box('matte', s, s, s, o.x, o.y, o.z, 0xb5803f, o.heading);
      for (const k of [-1, 1]) {
        b.box('matte', s * 1.04, s * 0.16, s * 1.04, o.x, o.y + (k > 0 ? s * 0.84 : 0), o.z, 0x7a4f22, o.heading);
      }
      b.box('matte', s * 0.16, s * 1.02, s * 1.04, o.x + Math.cos(o.heading) * s * 0.44, o.y, o.z - Math.sin(o.heading) * s * 0.44, 0x7a4f22, o.heading);
      b.box('matte', s * 0.16, s * 1.02, s * 1.04, o.x - Math.cos(o.heading) * s * 0.44, o.y, o.z + Math.sin(o.heading) * s * 0.44, 0x7a4f22, o.heading);
    } else {
      // clay jar
      b.sphere('matte', o.radius * 0.85, o.x, o.y + o.radius * 0.8, o.z, 0xc7663a, 1, 1.05, 1, 12, 9);
      b.cyl('matte', o.radius * 0.38, o.radius * 0.5, o.radius * 0.6, o.x, o.y + o.radius * 1.45, o.z, 0xb5562f, 10);
      b.torus('matte', o.radius * 0.4, 0.09, o.x, o.y + o.radius * 2.05, o.z, 0xd9804e, Math.PI / 2, 0, 0, TAU, 12, 4);
      b.torus('matte', o.radius * 0.82, 0.06, o.x, o.y + o.radius * 0.9, o.z, 0xf0d2a0, Math.PI / 2, 0, 0, TAU, 16, 4);
    }
  });

  // ---- sandstone houses: flat roofs, dark windows, a parapet; some with a dome ----
  const house = (x, z, w, d, h, ry, dome) => {
    const c = r.pick(STONE);
    b.box('matte', w, h, d, x, 0, z, jitter(c, r, 0.04), ry);
    b.box('matte', w + 0.8, 1.2, d + 0.8, x, h, z, jitter(0xeed6a4, r, 0.04), ry);
    const cs = Math.cos(ry), sn = Math.sin(ry);
    // windows / door on the two long faces
    for (const side of [-1, 1]) {
      const nx = sn * side * (d / 2 + 0.05), nz = cs * side * (d / 2 + 0.05);
      const nwin = Math.max(1, Math.floor(w / 9));
      for (let k = 0; k < nwin; k++) {
        const u = (k + 0.5) / nwin - 0.5;
        const wx = x + cs * u * w + nx, wz = z - sn * u * w + nz;
        for (let fl = 0; fl < Math.floor(h / 9); fl++) b.box('matte', 2.6, 3.4, 0.4, wx, 3.5 + fl * 9, wz, 0x3a2a1c, ry);
      }
      b.box('matte', 4, 6.5, 0.4, x + nx, 0, z + nz, 0x5a3d24, ry);
    }
    if (dome) {
      b.cyl('matte', Math.min(w, d) * 0.3, Math.min(w, d) * 0.3, 2.5, x, h + 1.2, z, c, 16);
      b.add('matte', new THREE.SphereGeometry(Math.min(w, d) * 0.3, 18, 10, 0, TAU, 0, Math.PI / 2), dome, x, h + 3.7, z);
    }
  };
  const blocks = [
    [-60, -20, 26, 18, 14, 0.05], [-20, -25, 18, 16, 20, -0.1], [30, -18, 30, 18, 12, 0.08], [80, -5, 20, 20, 16, 0.3],
    [0, 15, 16, 14, 10, 0], [-95, 30, 18, 22, 13, 0.4], [-50, 40, 14, 14, 18, 0.2], [60, 30, 18, 16, 12, -0.3],
  ];
  for (const [x, z, w, d, h, ry] of blocks) {
    const sp = ctx.spot('house', x, z, Math.hypot(w, d) / 2 + 1);
    house(sp.x, sp.z, w, d, h, ry, r() < 0.4 ? r.pick([0x2f8f8a, 0xe4c895, 0x3a6fb0]) : 0);
  }
  // ---- outer town ring: houses, a tall watch tower, arches ----
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * TAU + r() * 0.1, d = R + 45 + r() * 55;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (!ctx.free(x, z, 14)) continue;
    ctx.reserve('town', x, z, 12, true);
    house(x, z, 14 + r() * 14, 12 + r() * 10, 10 + r() * 16, a + Math.PI / 2, r() < 0.3 ? 0x2f8f8a : 0);
  }
  const tw = ctx.spot('tower', -10, 100, 9);
  b.box('matte', 12, 46, 12, tw.x, 0, tw.z, 0xd2b07a, 0.2);
  b.box('matte', 15, 3, 15, tw.x, 46, tw.z, 0xeed6a4, 0.2);
  for (let k = 0; k < 4; k++) b.box('matte', 2.4, 4, 2.4, tw.x + Math.cos(k * Math.PI / 2 + 0.2) * 6, 49, tw.z - Math.sin(k * Math.PI / 2 + 0.2) * 6, 0xeed6a4, 0.2);
  b.cone('matte', 6, 9, tw.x, 49, tw.z, 0x2f8f8a, 8);

  // ---- market stalls with striped awnings ----
  const awnings = [[0xb5562f, 0xf4e6c8], [0x2f8f8a, 0xf4e6c8], [0xd9a13a, 0x7a3a2a], [0x3a6fb0, 0xf4e6c8]];
  ctx.scatterBeside(16, 2, 9, 4.2, (x, z, rad, i, h) => {
    const [ca, cb] = awnings[i % awnings.length];
    for (const [dx, dz] of [[-2.6, -1.8], [2.6, -1.8], [-2.6, 1.8], [2.6, 1.8]]) b.cyl('matte', 0.18, 0.18, 4.2, x + dx * Math.cos(h) + dz * Math.sin(h), 0, z - dx * Math.sin(h) + dz * Math.cos(h), 0x6b4a2e, 5);
    for (let s = 0; s < 6; s++) {
      const u = (s + 0.5) / 6 - 0.5;
      b.box('matte', 6.2 / 6 + 0.02, 0.2, 4.6, x + Math.cos(h) * u * 6.2, 4.2, z - Math.sin(h) * u * 6.2, s % 2 ? ca : cb, h, 0.12);
    }
    b.box('matte', 5, 1.2, 3, x, 0, z, 0x8a5a36, h);
    for (let k = 0; k < 5; k++) b.sphere('matte', 0.45, x + (k - 2) * 0.9 * Math.cos(h), 1.5, z - (k - 2) * 0.9 * Math.sin(h), r.pick([0xff8a1e, 0xe53a2f, 0x9bc44a, 0xffd21f]), 1, 1, 1, 7, 5);
  }, { name: 'stall', solid: true });

  // ---- crate stacks and barrels at the roadside ----
  ctx.scatterBeside(30, 0.8, 7, () => 1.6 + r() * 1.2, (x, z, rad, i, h) => {
    const s = rad * 1.2, n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const ry = h + r() * 0.4;
      b.box('matte', s, s, s, x + (k === 1 ? s * 0.55 : 0), k === 2 ? s : 0, z + (k === 1 ? s * 0.3 : 0), jitter(0xb5803f, r, 0.08), ry);
      b.box('matte', s * 1.03, s * 0.14, s * 1.03, x + (k === 1 ? s * 0.55 : 0), (k === 2 ? s : 0) + s * 0.43, z + (k === 1 ? s * 0.3 : 0), 0x7a4f22, ry);
    }
  }, { name: 'crates', solid: true });
  ctx.scatterBeside(16, 0.6, 6, 1.1, (x, z) => {
    b.cyl('matte', 1, 1, 2.3, x, 0, z, r.pick([0x5b6f7a, 0x8a3a2a, 0x4a6a3a]), 12);
    b.cyl('matte', 1.05, 1.05, 0.16, x, 1.9, z, 0x2f3a40, 12);
  }, { name: 'barrels' });

  // ---- palms ----
  const palm = (x, z, s) => {
    let px = x, py = 0, pz = z, tilt = 0.04;
    const lean = r() * TAU;
    for (let k = 0; k < 7; k++) {
      const hh = 6 * s;
      b.add('matte', new THREE.CylinderGeometry((1.5 - k * 0.08) * s, (1.7 - k * 0.08) * s, hh, 8), k % 2 ? 0x8a6a48 : 0x7a5c3e, px + Math.sin(lean) * Math.sin(tilt) * hh / 2, py + Math.cos(tilt) * hh / 2, pz + Math.cos(lean) * Math.sin(tilt) * hh / 2, lean, tilt);
      px += Math.sin(lean) * Math.sin(tilt) * hh; pz += Math.cos(lean) * Math.sin(tilt) * hh; py += Math.cos(tilt) * hh;
      tilt += 0.05;
    }
    for (let k = 0; k < 8; k++) {
      const g = new THREE.SphereGeometry(1, 8, 5);
      g.scale(11 * s, 0.6 * s, 2.8 * s);
      g.translate(10 * s, 0, 0);
      b.add('matte', g, jitter(0x4f9a3a, r, 0.12), px, py, pz, (k / 8) * TAU + r() * 0.3, 0, -0.35 - r() * 0.25);
    }
  };
  ctx.scatter(22, [-200, -140, 200, 150], 4, (x, z) => palm(x, z, 0.9 + r() * 0.5), { name: 'palm', solid: true });

  // ---- the well in the square ----
  const wl = ctx.spot('well', 22, 12, 6);
  b.cyl('matte', 4, 4.4, 3, wl.x, 0, wl.z, 0xc9a56e, 16);
  b.cyl('matte', 3.2, 3.2, 3.05, wl.x, 0, wl.z, 0x2a3a4a, 16);
  for (const s of [-1, 1]) b.box('matte', 0.5, 6, 0.5, wl.x + s * 3.6, 3, wl.z, 0x6b4a2e);
  b.box('matte', 8, 0.5, 0.6, wl.x, 8.8, wl.z, 0x6b4a2e);
  b.add('matte', new THREE.ConeGeometry(5.6, 3, 4), 0xb5562f, wl.x, 10.4, wl.z, Math.PI / 4);

  // ---- rocks and dry bushes ----
  ctx.scatter(40, [-220, -150, 220, 160], () => 1.5 + r() * 3, (x, z, rad) => rock(ctx, x, z, rad, r.pick([0xc29a62, 0xb58a55, 0xd2ad74])), { name: 'rock' });
  ctx.scatterBeside(24, 1, 10, 1.4, (x, z, rad) => {
    for (let k = 0; k < 5; k++) b.add('matte', new THREE.ConeGeometry(0.25, 2.4, 4), 0x9a8a4a, x + r.range(-0.6, 0.6), 1, z + r.range(-0.6, 0.6), r() * TAU, (r() - 0.5) * 0.9);
  }, { name: 'bush' });

  // ---- far: mesas and dunes ----
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU + r() * 0.2, d = 470 + r() * 80, w = 60 + r() * 60, h = 60 + r() * 70;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    b.cyl('far', w * 0.75, w, h, x, -4, z, jitter(0xc07a48, r, 0.06), 9, r() * TAU);
    b.cyl('far', w * 0.8, w * 0.78, 4, x, h - 4, z, 0xd8955a, 9);
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU + 0.1, d = 330 + r() * 60;
    b.sphere('far', 90 + r() * 40, cx + Math.cos(a) * d, -10, cz + Math.sin(a) * d, jitter(0xe0bd80, r, 0.06), 1.3, 0.3, 1, 14, 8);
  }

  // ---- heat haze: a few circling birds of prey high up ----
  const birds = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 6, 1.5, -1, 5, 1, 2, 0, 0, 0, -5, 1, 2, -6, 1.5, -1]), 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x3a2a1c, side: THREE.DoubleSide, fog: false }));
    m.name = 'bird';
    ctx.add(m);
    birds.push(m);
  }
  ctx.onUpdate((dt, t) => {
    birds.forEach((m, i) => {
      const a = t * (0.12 + i * 0.03) + i * 2.1;
      m.position.set(cx + Math.cos(a) * (80 + i * 30), 120 + i * 18, cz + Math.sin(a) * (80 + i * 30));
      m.rotation.y = -a;
    });
  });
}

