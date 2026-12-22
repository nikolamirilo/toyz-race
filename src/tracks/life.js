// Toyz Race — things that move in the scenery: a cheering crowd at the start line on every track, and on each map
// something of its own (butterflies, popping toast, sliding penguins, spinning tops and a wind-up robot, a hanging
// mobile, gulls and crabs, tumbleweeds and vultures, a toy train, meteors, a flock of birds).
//
// Looks only: nothing here collides or touches the race, and it uses its own random numbers (the track's ctx.rng
// stays as it was, so the rest of the scenery does not move). Everything is placed off the road with ctx.free()
// and animated from ctx.onUpdate (track.update runs every frame, in races and behind the menus).
// Draw calls stay low: each kind of thing is one instanced mesh of one merged, vertex-coloured geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './util.js';

const TAU = Math.PI * 2;
const LAMBERT = new Map();
/** one shared vertex-coloured material per look */
function vmat(key = 'lambert', opts = {}) {
  let m = LAMBERT.get(key);
  if (!m) { m = new THREE.MeshLambertMaterial({ vertexColors: true, ...opts }); LAMBERT.set(key, m); }
  return m;
}

/** merges [geometry, hex colour] pairs into one geometry with a colour attribute (positions and normals only) */
function merge(parts) {
  const list = parts.map(([g, hex]) => {
    let geo = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const n = geo.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return geo;
  });
  return mergeGeometries(list, false);
}
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  return g;
};

/** n copies of one geometry, each with its own colour tint and transform */
function herd(group, geo, n, name, mat = vmat()) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  m.count = n;
  m.frustumCulled = false;
  m.name = name;
  group.add(m);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const c = new THREE.Color();
  return {
    mesh: m,
    tint(i, hex) { m.setColorAt(i, c.setHex(hex)); },
    set(i, x, y, z, rx = 0, ry = 0, rz = 0, s = 1, order = 'XYZ') {
      E.set(rx, ry, rz, /** @type {any} */ (order));
      M.compose(P.set(x, y, z), Q.setFromEuler(E), S.set(s, s, s));
      m.setMatrixAt(i, M);
    },
    /** a child transform: (x, y, z) and the rotation in the frame of `parent` (a Matrix4) */
    setIn(i, parent, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
      M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(s, s, s));
      M.premultiply(parent);
      m.setMatrixAt(i, M);
    },
    done() { m.instanceMatrix.needsUpdate = true; },
  };
}
const _F = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
/** a frame matrix (position, yaw, then pitch / roll) for child parts */
const frame = (x, y, z, ry, rx = 0, rz = 0) => _F.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s);

/** a free spot beside the track near parameter t (tries further out, then the other side) */
function sideSpot(ctx, t, side, gap, r) {
  for (const s of [side, -side]) {
    for (let g = gap; g < gap + 30; g += 2) {
      const p = ctx.beside(t, s, g, r);
      if (ctx.free(p.x, p.z, r, true, 0.6)) return { ...p, side: s, y: Math.max(0, p.roadY - 0.1) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- the crowd at the start line (every track)
function crowd(ctx, rnd, group) {
  const want = 28;
  const shirts = [0xff4b5c, 0x2f7de9, 0xffc93c, 0x3fc46b, 0xa45cff, 0xff8a1f, 0x18c6c6, 0xf2f2f2];
  const fans = [];
  for (let i = 0; i < want; i++) {
    const p = sideSpot(ctx, (rnd.range(-0.012, 0.016) + 1) % 1, i % 2 ? 1 : -1, rnd.range(0.8, 3.2), 0.5);
    if (!p) continue;
    fans.push({ ...p, face: p.heading + (p.side > 0 ? -Math.PI / 2 : Math.PI / 2), ph: rnd() * TAU, f: rnd.range(5, 8), jump: rnd.range(0.18, 0.45), flag: rnd() < 0.55, shirt: rnd.pick(shirts), flagC: rnd.pick(shirts) });
  }
  // body (white, tinted per fan) with a skin-coloured head; a flag on a pole
  const person = merge([
    [at(new THREE.CylinderGeometry(0.32, 0.42, 1.1, 8), 0, 0.55, 0), 0xffffff],
    [at(new THREE.SphereGeometry(0.34, 10, 8), 0, 1.42, 0), 0xffe0c4],
    [at(new THREE.SphereGeometry(0.06, 6, 4), -0.12, 1.48, 0.3), 0x222222],
    [at(new THREE.SphereGeometry(0.06, 6, 4), 0.12, 1.48, 0.3), 0x222222],
  ]);
  const flagGeo = merge([
    [at(new THREE.PlaneGeometry(0.55, 0.36), 0.3, 2.05, 0), 0xffffff],
    [at(new THREE.PlaneGeometry(0.55, 0.36), 0.3, 2.05, 0, 0, Math.PI), 0xffffff],
    [at(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 4), 0, 1.7, 0), 0x777777],
  ]);
  const flagged = fans.filter((f) => f.flag);
  const bodies = herd(group, person, fans.length, 'crowd');
  const flags = herd(group, flagGeo, flagged.length, 'crowd-flags');
  fans.forEach((f, i) => bodies.tint(i, f.shirt));
  flagged.forEach((f, i) => flags.tint(i, f.flagC));
  return (dt, time) => {
    let k = 0;
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i];
      const y = f.y + Math.abs(Math.sin(time * f.f * 0.5 + f.ph)) * f.jump;
      bodies.set(i, f.x, y, f.z, 0, f.face, Math.sin(time * 3 + f.ph) * 0.08, 1.3);
      if (f.flag) flags.set(k++, f.x, y, f.z, 0, f.face + Math.sin(time * f.f + f.ph) * 0.6, 0, 1.3);
    }
    bodies.done(); flags.done();
  };
}

// ---------------------------------------------------------------- flying things: one body herd and two wing herds
function flyers(group, rnd, n, color, place, span = 1.4, wingShape = 'bird') {
  const wing = wingShape === 'bird'
    ? at(new THREE.PlaneGeometry(span / 2, 0.42), span / 4, 0, 0, -Math.PI / 2)
    : at(new THREE.CircleGeometry(span / 4, 10), span / 4, 0, 0, -Math.PI / 2);
  const wingGeo = merge([[wing, 0xffffff], [at(wing.clone(), 0, 0, 0, Math.PI), 0xffffff]]); // two-sided
  const body = merge([[at(new THREE.SphereGeometry(0.22, 8, 6), 0, 0, 0, 0, 0, 0, 0.8, 0.7, wingShape === 'bird' ? 1.6 : 2.2), 0xffffff]]);
  const B = herd(group, body, n, 'flyer'), L = herd(group, wingGeo, n, 'flyer-wing'), R = herd(group, wingGeo, n, 'flyer-wing');
  for (let i = 0; i < n; i++) { const c = typeof color === 'function' ? color(i) : color; B.tint(i, wingShape === 'bird' ? c : 0x222222); L.tint(i, c); R.tint(i, c); }
  const st = [];
  for (let i = 0; i < n; i++) st.push({ ph: rnd() * TAU, flap: rnd.range(7, 10) * (wingShape === 'bird' ? 1 : 1.5) });
  return (time, i, x, y, z, yaw, bank) => {
    const F = frame(x, y, z, yaw, 0, bank);
    B.setIn(i, F, 0, 0, 0);
    const w = Math.sin(time * st[i].flap + st[i].ph) * (wingShape === 'bird' ? 0.7 : 1.1);
    L.setIn(i, F, 0, 0, 0, 0, 0, w);
    R.setIn(i, F, 0, 0, 0, 0, Math.PI, w); // (mirrored: the right wing is the left one turned round)
    if (i === n - 1) { B.done(); L.done(); R.done(); }
  };
}
/** a flock circling (cx, cz) at height h */
function flock(group, rnd, n, color, cx, cz, rad, h, span, speed) {
  const draw = flyers(group, rnd, n, color, null, span);
  const list = [];
  for (let i = 0; i < n; i++) list.push({ a: rnd() * TAU, r: rad * rnd.range(0.6, 1.1), h: h + rnd.range(-3, 3), s: speed * rnd.range(0.8, 1.3), ph: rnd() * TAU });
  return (dt, time) => {
    list.forEach((o, i) => {
      o.a += o.s * dt;
      draw(time, i, cx + Math.cos(o.a) * o.r, o.h + Math.sin(time * 0.7 + o.ph) * 1.2, cz + Math.sin(o.a) * o.r, -o.a, -0.25);
    });
  };
}

// ---------------------------------------------------------------- one thing per map
const MAPS = {
  garden(ctx, rnd, group) {
    // butterflies fluttering over the flower beds beside the road
    const cols = [0xff7ab8, 0xffd23f, 0x7ad7ff, 0xffffff, 0xff9a3c, 0xb98cff];
    const list = [];
    for (let i = 0; i < 12; i++) {
      const p = sideSpot(ctx, rnd(), rnd.sign(), rnd.range(2, 10), 1);
      if (p) list.push({ x: p.x, z: p.z, y: p.y + rnd.range(1.5, 4), ph: rnd() * TAU, r: rnd.range(1.5, 4), c: rnd.pick(cols) });
    }
    if (!list.length) return null;
    const draw = flyers(group, rnd, list.length, (i) => list[i].c, null, 1.3, 'butterfly');
    return (dt, time) => list.forEach((b, i) => {
      const a = time * 0.6 + b.ph;
      draw(time, i, b.x + Math.cos(a) * b.r, b.y + Math.sin(time * 1.7 + b.ph) * 0.6, b.z + Math.sin(a * 1.3) * b.r, -a, 0);
    });
  },

  kitchen(ctx, rnd, group) {
    // toasters beside the road that pop their toast up high every few seconds
    const list = [];
    for (const t of [0.18, 0.55, 0.82]) {
      const p = sideSpot(ctx, t, rnd.sign(), 1.5, 2.4);
      if (p) list.push({ ...p, ph: rnd() * 5, period: rnd.range(4.5, 6.5) });
    }
    if (!list.length) return null;
    const bodyGeo = merge([
      [at(new THREE.BoxGeometry(3.2, 2.4, 2.2), 0, 1.2, 0), 0xd8dde4],
      [at(new THREE.BoxGeometry(2.4, 0.06, 0.5), 0, 2.42, 0), 0x222222],
      [at(new THREE.BoxGeometry(0.12, 1.4, 0.2), 1.62, 1.3, 0), 0x555555],
    ]);
    const shiny = vmat('shiny', { color: 0xffffff });
    const bodies = herd(group, bodyGeo, list.length, 'toaster', shiny);
    const levers = herd(group, merge([[new THREE.BoxGeometry(0.22, 0.22, 0.6), 0x333333]]), list.length, 'toaster-lever');
    const toast = herd(group, merge([
      [new THREE.BoxGeometry(1.9, 1.7, 0.3), 0xd99a4e],
      [new THREE.BoxGeometry(2.0, 1.8, 0.26), 0x8a5426],
    ]), list.length, 'toast');
    list.forEach((o, i) => { bodies.set(i, o.x, o.y, o.z, 0, o.heading, 0); bodies.tint(i, 0xffffff); levers.tint(i, 0xffffff); toast.tint(i, 0xffffff); });
    bodies.done();
    return (dt, time) => {
      list.forEach((o, i) => {
        const u = ((time + o.ph) % o.period) / o.period;
        const k = u < 0.7 ? 0 : (u - 0.7) / 0.3; // down most of the time, then a pop with a flip
        const h = k > 0 ? 4 * k * (1 - k) * 9 : 0;
        const F = frame(o.x, o.y, o.z, o.heading);
        toast.setIn(i, F, 0, 1.9 + h, 0, k * TAU);
        levers.setIn(i, F, 1.75, k > 0 ? 1.8 : 1.0, 0);
      });
      toast.done(); levers.done();
    };
  },

  snow(ctx, rnd, group) {
    // penguins sliding on their bellies back and forth beside the road
    const list = [];
    for (let i = 0; i < 4; i++) {
      const p = sideSpot(ctx, rnd(), rnd.sign(), rnd.range(3, 8), 4);
      if (p) list.push({ ...p, ang: p.heading + rnd.range(-0.3, 0.3), len: rnd.range(4, 7), ph: rnd() * TAU, s: rnd.range(0.35, 0.6) });
    }
    if (!list.length) return null;
    const geo = merge([
      [at(new THREE.SphereGeometry(0.6, 12, 10), 0, 0, 0, 0, 0, 0, 1, 1, 1.6), 0x2b3550],
      [at(new THREE.SphereGeometry(0.6, 12, 10), 0, -0.16, 0.05, 0, 0, 0, 1.08, 0.8, 1.5), 0xf4f6f8], // white belly, showing along both sides
      [at(new THREE.SphereGeometry(0.42, 10, 8), 0, 0.2, 1.0), 0x2b3550],
      [at(new THREE.SphereGeometry(0.2, 8, 6), -0.26, 0.22, 1.16), 0xf4f6f8], // white cheeks
      [at(new THREE.SphereGeometry(0.2, 8, 6), 0.26, 0.22, 1.16), 0xf4f6f8],
      [at(new THREE.ConeGeometry(0.13, 0.4, 6), 0, 0.14, 1.5, Math.PI / 2), 0xff9a1f],
      [at(new THREE.SphereGeometry(0.06, 6, 4), -0.2, 0.36, 1.3), 0x111111],
      [at(new THREE.SphereGeometry(0.06, 6, 4), 0.2, 0.36, 1.3), 0x111111],
      [at(new THREE.SphereGeometry(0.3, 8, 6), -0.7, -0.05, 0.1, 0, 0, 0, 1, 0.25, 1.6), 0x2b3550], // flippers held out
      [at(new THREE.SphereGeometry(0.3, 8, 6), 0.7, -0.05, 0.1, 0, 0, 0, 1, 0.25, 1.6), 0x2b3550],
      [at(new THREE.SphereGeometry(0.2, 8, 6), -0.25, -0.1, -1.0, 0, 0, 0, 1, 0.4, 1.5), 0xff9a1f], // feet trailing behind
      [at(new THREE.SphereGeometry(0.2, 8, 6), 0.25, -0.1, -1.0, 0, 0, 0, 1, 0.4, 1.5), 0xff9a1f],
    ]);
    const H = herd(group, geo, list.length, 'penguin');
    list.forEach((o, i) => H.tint(i, 0xffffff));
    return (dt, time) => {
      list.forEach((o, i) => {
        const u = Math.sin(time * o.s + o.ph), dir = Math.cos(time * o.s + o.ph) >= 0 ? 0 : Math.PI;
        H.set(i, o.x + Math.sin(o.ang) * u * o.len, o.y + 0.75 + Math.abs(Math.sin(time * 6 + o.ph)) * 0.1, o.z + Math.cos(o.ang) * u * o.len, 0, o.ang + dir, Math.sin(time * 5 + o.ph) * 0.12, 1.5, 'YXZ');
      });
      H.done();
    };
  },

  toyshop(ctx, rnd, group) {
    // spinning tops wandering in small circles, and a wind-up robot walking up and down
    const cols = [0xff4b5c, 0x2f7de9, 0xffc93c, 0x3fc46b];
    const tops = [];
    for (let i = 0; i < 4; i++) {
      const p = sideSpot(ctx, rnd(), rnd.sign(), rnd.range(2, 7), 2.5);
      if (p) tops.push({ ...p, r: rnd.range(0.6, 1.6), ph: rnd() * TAU, c: cols[i % 4] });
    }
    const T = herd(group, merge([
      [at(new THREE.ConeGeometry(1.1, 1.6, 12), 0, 0.95, 0, Math.PI), 0xffffff],
      [at(new THREE.CylinderGeometry(1.1, 1.1, 0.25, 12), 0, 1.85, 0), 0xe8e8e8],
      [at(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 6), 0, 2.3, 0), 0x333333],
      [at(new THREE.TorusGeometry(0.85, 0.08, 6, 16), 0, 1.35, 0, Math.PI / 2), 0xffffff],
    ]), tops.length, 'top', vmat('shiny'));
    tops.forEach((o, i) => T.tint(i, o.c));
    const rp = sideSpot(ctx, 0.4, 1, 3, 3);
    let R = null, legs = null;
    if (rp) {
      R = herd(group, merge([
        [at(new THREE.BoxGeometry(1.4, 1.6, 1), 0, 2.1, 0), 0xb9c2cc],
        [at(new THREE.BoxGeometry(1, 0.8, 0.9), 0, 3.3, 0), 0xb9c2cc],
        [at(new THREE.SphereGeometry(0.12, 8, 6), -0.22, 3.35, 0.46), 0xff3030],
        [at(new THREE.SphereGeometry(0.12, 8, 6), 0.22, 3.35, 0.46), 0xff3030],
        [at(new THREE.BoxGeometry(0.5, 0.1, 0.1), 0, 3.05, 0.46), 0x333333],
        [at(new THREE.TorusGeometry(0.3, 0.07, 6, 12), 0, 2.2, -0.7), 0xffc93c],
      ]), 1, 'robot', vmat('shiny'));
      R.tint(0, 0xffffff);
      legs = herd(group, merge([[at(new THREE.BoxGeometry(0.4, 1.3, 0.5), 0, -0.65, 0), 0xb9c2cc]]), 2, 'robot-legs', vmat('shiny'));
      legs.tint(0, 0xffffff); legs.tint(1, 0xffffff);
    }
    return (dt, time) => {
      tops.forEach((o, i) => {
        const a = time * 0.8 + o.ph;
        T.set(i, o.x + Math.cos(a) * o.r, o.y, o.z + Math.sin(a) * o.r, Math.sin(time * 2.1 + o.ph) * 0.12, time * 14, Math.cos(time * 1.9 + o.ph) * 0.12);
      });
      T.done();
      if (R) {
        const u = Math.sin(time * 0.35), yaw = rp.heading + (Math.cos(time * 0.35) >= 0 ? 0 : Math.PI);
        const F = frame(rp.x + Math.sin(rp.heading) * u * 5, rp.y + Math.abs(Math.sin(time * 4)) * 0.1, rp.z + Math.cos(rp.heading) * u * 5, yaw);
        R.setIn(0, F, 0, 0, 0);
        legs.setIn(0, F, -0.35, 1.3, 0, Math.sin(time * 4) * 0.5);
        legs.setIn(1, F, 0.35, 1.3, 0, -Math.sin(time * 4) * 0.5);
        R.done(); legs.done();
      }
    };
  },

  bedroom(ctx, rnd, group) {
    // a mobile of a moon and stars turning slowly over the start
    const s = ctx.at(0.02);
    const top = Math.min((ctx.ceilingHeight || 40) - 1, 24);
    const star = (x, y, z) => {
      const sh = new THREE.Shape();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - Math.PI / 2, r = i % 2 ? 0.45 : 1; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      return at(new THREE.ExtrudeGeometry(sh, { depth: 0.25, bevelEnabled: false }).center(), x, y, z);
    };
    const parts = [
      [at(new THREE.CylinderGeometry(0.06, 0.06, 12, 4), 0, 0, 0, 0, 0, Math.PI / 2), 0xdddddd],
      [at(new THREE.CylinderGeometry(0.06, 0.06, 12, 4), 0, 0, 0, Math.PI / 2), 0xdddddd],
    ];
    [[6, 0], [-6, 0], [0, 6], [0, -6]].forEach(([x, z], i) => {
      const len = 3 + i * 0.8;
      parts.push([at(new THREE.CylinderGeometry(0.02, 0.02, len, 3), x, -len / 2, z), 0xdddddd]);
      parts.push([i === 0 ? at(new THREE.TorusGeometry(1, 0.35, 8, 16, Math.PI * 1.3), x, -len - 1, z) : star(x, -len - 1, z), i % 2 ? 0x9fd0ff : 0xffe27a]);
    });
    const glow = vmat('mobile', { emissive: 0x6a5a30, emissiveIntensity: 1 });
    const M = herd(group, merge(parts), 1, 'mobile', glow);
    M.tint(0, 0xffffff);
    return (dt, time) => { M.set(0, s.x, top, s.z, 0, time * 0.18, Math.sin(time * 0.5) * 0.03); M.done(); };
  },

  beach(ctx, rnd, group) {
    const gulls = flock(group, rnd, 6, 0xf4f4f4, ctx.line.cx, ctx.line.cz, ctx.line.radius * 0.7, 30, 2.2, 0.18);
    // crabs scuttling sideways in the sand beside the road
    const list = [];
    for (let i = 0; i < 4; i++) {
      const p = sideSpot(ctx, rnd(), rnd.sign(), rnd.range(2, 6), 2);
      if (p) list.push({ ...p, ph: rnd() * TAU });
    }
    const C = herd(group, merge([
      [at(new THREE.SphereGeometry(0.6, 10, 8), 0, 0.4, 0, 0, 0, 0, 1.3, 0.55, 1), 0xff5a3c],
      [at(new THREE.SphereGeometry(0.1, 6, 4), -0.2, 0.75, 0.45), 0x111111],
      [at(new THREE.SphereGeometry(0.1, 6, 4), 0.2, 0.75, 0.45), 0x111111],
      [at(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 4), -0.6, 0.2, 0.1, 0, 0, 0.9), 0xd9452c],
      [at(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 4), 0.6, 0.2, 0.1, 0, 0, -0.9), 0xd9452c],
    ]), list.length, 'crab');
    const claws = herd(group, merge([[new THREE.SphereGeometry(0.25, 8, 6), 0xff5a3c]]), list.length * 2, 'crab-claw');
    list.forEach((o, i) => { C.tint(i, 0xffffff); claws.tint(i * 2, 0xffffff); claws.tint(i * 2 + 1, 0xffffff); });
    return (dt, time) => {
      gulls(dt, time);
      list.forEach((o, i) => {
        const u = Math.sin(time * 0.5 + o.ph) * 2.5;
        const F = frame(o.x + Math.cos(o.heading) * u, o.y + Math.abs(Math.sin(time * 9 + o.ph)) * 0.06, o.z - Math.sin(o.heading) * u, o.heading);
        C.setIn(i, F, 0, 0, 0);
        claws.setIn(i * 2, F, -0.75, 0.5 + Math.max(0, Math.sin(time * 4 + o.ph)) * 0.25, 0.55);
        claws.setIn(i * 2 + 1, F, 0.75, 0.5 + Math.max(0, Math.sin(time * 4 + o.ph + 1.5)) * 0.25, 0.55);
      });
      C.done(); claws.done();
    };
  },

  desert(ctx, rnd, group) {
    const vultures = flock(group, rnd, 3, 0x2a221e, ctx.line.cx, ctx.line.cz, ctx.line.radius * 0.45, 34, 3, 0.12);
    // tumbleweeds rolling along beside the road
    const list = [];
    for (let i = 0; i < 4; i++) {
      const p = sideSpot(ctx, rnd(), rnd.sign(), rnd.range(4, 9), 3);
      if (p) list.push({ ...p, len: rnd.range(6, 10), ph: rnd() * TAU, s: rnd.range(0.12, 0.2) });
    }
    const W = herd(group, merge([
      [new THREE.IcosahedronGeometry(1.1, 1), 0xb08a55],
      [new THREE.IcosahedronGeometry(0.75, 0), 0x8f6c3e],
    ]), list.length, 'tumbleweed', vmat('wire', { wireframe: true }));
    list.forEach((o, i) => W.tint(i, 0xffffff));
    return (dt, time) => {
      vultures(dt, time);
      list.forEach((o, i) => {
        const u = ((time * o.s + o.ph) % 1) * 2 - 1; // rolls one way, shrinks away at the end, comes back at the start
        const s = Math.max(0.01, Math.min(1, (1 - Math.abs(u)) * 5));
        W.set(i, o.x + Math.sin(o.heading) * u * o.len, o.y + 1.1 * s + Math.abs(Math.sin(time * 3 + o.ph)) * 0.6, o.z + Math.cos(o.heading) * u * o.len, time * 2.5, o.heading, 0, s, 'YXZ');
      });
      W.done();
    };
  },

  blocky(ctx, rnd, group) {
    // a blocky toy train going round its own little loop of track off the road
    const R = 9;
    let spot = null;
    for (let k = 0; k < 40 && !spot; k++) {
      const p = ctx.beside(rnd(), rnd.sign(), rnd.range(4, 20), R + 2);
      if (ctx.free(p.x, p.z, R + 2, true, 1)) spot = { ...p, y: Math.max(0, p.roadY - 0.1) };
    }
    if (!spot) return null;
    ctx.reserve('train', spot.x, spot.z, R + 2, false);
    const rail = herd(group, merge([[at(new THREE.TorusGeometry(R, 0.25, 6, 48), 0, 0, 0, Math.PI / 2), 0x6b4a2b]]), 1, 'train-rail');
    rail.tint(0, 0xffffff);
    rail.set(0, spot.x, spot.y + 0.15, spot.z);
    rail.done();
    const wheels = [];
    for (const z of [-0.8, 0.8]) for (const x of [-0.95, 0.95]) wheels.push([at(new THREE.BoxGeometry(0.25, 0.7, 0.7), x, 0.4, z), 0x222222]);
    const engine = herd(group, merge([
      [at(new THREE.BoxGeometry(1.8, 1.6, 2.6), 0, 1.1, 0), 0xd23b3b],
      [at(new THREE.BoxGeometry(0.6, 1.0, 0.6), 0, 2.4, 0.7), 0x333333],
      [at(new THREE.BoxGeometry(1.8, 1.0, 1.0), 0, 2.2, -0.8), 0x8a2a2a],
      ...wheels.map(([g, c]) => [g.clone(), c]),
    ]), 1, 'train');
    const wagons = herd(group, merge([[at(new THREE.BoxGeometry(1.8, 1.6, 2.6), 0, 1.1, 0), 0xffffff], ...wheels]), 3, 'train');
    engine.tint(0, 0xffffff);
    [0x2f7de9, 0xffc93c, 0x3fc46b].forEach((c, i) => wagons.tint(i, c));
    return (dt, time) => {
      const a0 = time * 0.35;
      for (let i = 0; i < 4; i++) {
        const a = a0 - i * 0.33;
        const args = [spot.x + Math.cos(a) * R, spot.y + Math.abs(Math.sin(time * 8 + i)) * 0.05, spot.z + Math.sin(a) * R, 0, -a, 0];
        if (i === 0) engine.set(0, ...args); else wagons.set(i - 1, ...args);
      }
      engine.done(); wagons.done();
    };
  },

  galaxy(ctx, rnd, group) {
    // meteors streaking across the sky now and then
    const c = { x: ctx.line.cx, z: ctx.line.cz };
    const n = 4;
    const heads = herd(group, merge([[new THREE.IcosahedronGeometry(1.6, 0), 0xffd27a]]), n, 'meteor', vmat('meteor-head', { emissive: 0xffb040, emissiveIntensity: 1.2, fog: false }));
    const tails = herd(group, merge([[at(new THREE.ConeGeometry(1.4, 18, 8, 1, true), 0, 0, -9, -Math.PI / 2), 0xff7ad9]]), n,
      'meteor-tail', new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const list = [];
    for (let i = 0; i < n; i++) { heads.tint(i, 0xffffff); tails.tint(i, 0xffffff); list.push({ t: 99, dur: 2.4, from: new THREE.Vector3(), dir: new THREE.Vector3(), yaw: 0, pitch: 0 }); }
    const R = (ctx.line.radius || 200) + 120;
    return (dt) => {
      list.forEach((o, i) => {
        o.t += dt;
        if (o.t > o.dur) {
          // a new one: high in the sky, falling at a slant over the track
          const a = rnd() * TAU, b = a + Math.PI + rnd.range(-0.7, 0.7);
          o.from.set(c.x + Math.cos(a) * R, rnd.range(120, 180), c.z + Math.sin(a) * R);
          o.dir.set(c.x + Math.cos(b) * R - o.from.x, rnd.range(40, 80) - o.from.y, c.z + Math.sin(b) * R - o.from.z);
          o.yaw = Math.atan2(o.dir.x, o.dir.z);
          o.pitch = -Math.atan2(o.dir.y, Math.hypot(o.dir.x, o.dir.z));
          o.t = -rnd.range(1.5, 5);
        }
        const k = Math.max(0, o.t / o.dur), on = o.t >= 0 ? 1 : 0;
        const x = o.from.x + o.dir.x * k, y = o.from.y + o.dir.y * k, z = o.from.z + o.dir.z * k;
        heads.set(i, x, y, z, o.pitch, o.yaw, 0, on, 'YXZ');
        tails.set(i, x, y, z, o.pitch, o.yaw, 0, on, 'YXZ');
      });
      heads.done(); tails.done();
    };
  },

  forest(ctx, rnd, group) {
    return flock(group, rnd, 8, 0x3a2a22, ctx.line.cx, ctx.line.cz, ctx.line.radius * 0.55, 26, 1.6, 0.3);
  },
};

/** adds the crowd and the map's own moving things to the track (called by createTrack after the scenery) */
export function addLife(ctx) {
  const rnd = makeRng(0x7a11fe ^ String(ctx.def.id || '').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7));
  const group = new THREE.Group();
  group.name = 'life';
  const fns = ctx.def.arena ? [] : [crowd(ctx, rnd, group)]; // (an arena has no start line to stand at)
  const own = MAPS[ctx.def.id];
  if (own) { const f = own(ctx, rnd, group); if (f) fns.push(f); }
  ctx.add(group);
  ctx.onUpdate((dt, time) => { for (const f of fns) f(dt, time); });
  // a first pose, so a track shown without update() (tests, thumbnails) is not all at the origin
  for (const f of fns) f(0, 0);
  return group;
}
