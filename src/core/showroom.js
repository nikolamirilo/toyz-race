// Toyz Race — the showroom: on the car and garage screens the car stands on a turntable that turns slowly, revs when
// a different car is picked and gets a puff of spray paint when its colour changes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Particles } from '../race/particles.js';

const R = 2.3, H = 0.14;

function coloured(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export function createShowroom(scene) {
  const table = new THREE.Group();
  table.name = 'showroom';
  table.visible = false;
  scene.add(table);

  // the fixed base ring, and the plate that turns (dark, with marks round its edge so the turning shows)
  const base = new THREE.Mesh(
    mergeGeometries([
      coloured(new THREE.CylinderGeometry(R + 0.22, R + 0.34, H * 0.8, 48).translate(0, H * 0.4, 0), 0x1a2038),
      coloured(new THREE.TorusGeometry(R + 0.2, 0.05, 6, 48).rotateX(Math.PI / 2).translate(0, H * 0.8, 0), 0xff6b1a),
    ], false),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 }));
  base.receiveShadow = true;
  table.add(base);
  const marks = [coloured(new THREE.CylinderGeometry(R, R, H, 48).translate(0, H / 2, 0), 0x262d4a)];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, long = i % 6 === 0;
    marks.push(coloured(new THREE.BoxGeometry(long ? 0.1 : 0.06, 0.02, long ? 0.5 : 0.26).translate(0, H + 0.005, R - (long ? 0.36 : 0.22)).rotateY(a), long ? 0xff6b1a : 0x8f98c2));
  }
  const plate = new THREE.Mesh(mergeGeometries(marks, false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.45 }));
  plate.receiveShadow = true;
  table.add(plate);

  const mist = new Particles(320, false);
  scene.add(mist.points);

  const st = { on: false, angle: 0, heading: 0, rev: 0, spray: 0, col: new THREE.Color(0xffffff), y: 0 };
  const _c = new THREE.Color();

  return {
    get active() { return st.on; },
    /** the car's yaw right now (the grid slot's heading plus the turn of the plate) */
    get yaw() { return st.heading + st.angle; },
    /** stand the turntable on a grid slot */
    place(pos, heading) {
      table.position.set(pos.x, pos.y + 0.01, pos.z);
      st.heading = heading;
      st.y = pos.y + H + 0.01;
      if (!st.on) { st.on = true; st.angle = 0; }
      table.visible = true;
    },
    /** a different car was picked: two blips of the throttle */
    rev() { st.rev = 0.75; },
    /** a new colour: a puff of spray in that colour */
    spray(color) {
      st.spray = 0.5;
      try { st.col.set(color); } catch (e) { st.col.set(0xffffff); }
    },
    /** turn the plate and the car on it */
    update(dt, mesh) {
      if (!st.on) return;
      st.angle += dt * 0.42;
      plate.rotation.y = st.angle;
      if (mesh) {
        let pitch = 0, lift = 0, squash = 1;
        if (st.rev > 0) {
          st.rev = Math.max(0, st.rev - dt);
          const u = 0.75 - st.rev; // 0 -> 0.75
          const blip = u < 0.26 ? Math.sin((u / 0.26) * Math.PI) * 0.6 : u < 0.74 ? Math.sin(((u - 0.26) / 0.48) * Math.PI) : 0;
          pitch = -0.045 * blip + Math.sin(u * 95) * 0.008 * blip; // the nose lifts and the body shivers
          lift = Math.abs(Math.sin(u * 95)) * 0.012 * blip;
          squash = 1 + 0.025 * blip;
        }
        mesh.rotation.order = 'YXZ';
        mesh.rotation.set(pitch, st.heading + st.angle, 0);
        mesh.position.set(table.position.x, st.y + lift, table.position.z);
        mesh.scale.set(squash, 2 - squash, squash);
        if (st.spray > 0) {
          st.spray -= dt;
          const s = Math.sin(st.heading + st.angle), c = Math.cos(st.heading + st.angle);
          for (let i = 0; i < 7; i++) {
            const lx = (Math.random() - 0.5) * 2.2, lz = (Math.random() - 0.5) * 4, ly = 0.25 + Math.random() * 1.2;
            _c.copy(st.col).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
            mist.emit(mesh.position.x + lx * c + lz * s, st.y + ly, mesh.position.z - lx * s + lz * c,
              (Math.random() - 0.5) * 1.6, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.6,
              0.45 + Math.random() * 0.45, 0.35, 1.05, _c.r, _c.g, _c.b, 0.5, -0.4, 2.2);
          }
        }
      }
      mist.update(dt);
    },
    hide() {
      if (!st.on) return;
      st.on = false;
      st.rev = 0; st.spray = 0;
      table.visible = false;
      mist.count = 0;
      mist.update(0);
    },
  };
}
