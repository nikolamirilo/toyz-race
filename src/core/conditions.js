// Toyz Race — race conditions: day (the track as built), night and rain. Looks only: the race itself is the same.
//
// apply(track, kind) changes the track's own lights, sky, fog and road for the race and remembers what it changed;
// clear() puts it all back (tracks are built once and cached). update() moves the rain, the fireflies and the spray.
//   night  moonlight and a dark sky with stars, headlamp beams on the road in front of every car (a real spot light on
//          the player's car), fireflies drifting about
//   rain   grey sky and closer fog, a wet glossy road, falling rain around the camera, spray behind fast cars
// On phones ('lite') there is less rain, fewer fireflies and no spot light.
import * as THREE from 'three/webgpu';
import { Particles } from '../race/particles.js';
import { setHeadGlow } from '../cars/mesh.js';

import { CONDITIONS } from './weather.js';

export { CONDITIONS, CONDITION_CHOICES, rollCondition } from './weather.js';

const LOOK = {
  night: {
    hemi: 0.3, hemiSky: 0x6a7fc0, hemiGround: 0x1c1a2c, ambient: 0.3, sun: 0.42, sunColor: 0x9fb6ff, env: 0.07,
    sky: 0x161d3a, background: 0x0b1024, fog: 0x0c1228, fogFar: 0.5, head: 4.5,
  },
  rain: {
    hemi: 0.55, hemiSky: 0xaab4c4, hemiGround: 0x444a52, ambient: 0.6, sun: 0.28, sunColor: 0xd6dde8, env: 0.2,
    sky: 0x7b8595, background: 0x737d8c, fog: 0x7a8494, fogFar: 0.42, head: 2.2,
  },
};

/** soft beam texture: bright near the car, fading out ahead and to the sides */
function beamTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const along = 1 - y / 255; // 0 at the car, 1 far ahead (the canvas is flipped on upload: row 255 is v = 0)
    const half = 0.18 + along * 0.32; // the cone widens ahead
    for (let x = 0; x < 128; x++) {
      const side = Math.abs(x / 127 - 0.5);
      const e = Math.max(0, 1 - side / half);
      const a = Math.pow(e, 1.6) * Math.pow(1 - along, 1.3) * Math.min(1, along * 8);
      const i = (y * 128 + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 240; img.data[i + 2] = 205; img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createConditions(scene, opts = {}) {
  let kind = 'day';
  let saved = null; // what apply() changed: { lights, materials, background, fog, env }
  const extras = []; // objects added for the race (stars, rain, particles)
  const beams = []; // { mesh, car }
  let spot = null;
  let beamTex = null, beamMat = null;
  const lite = () => (opts.lite ? opts.lite() : false);

  // ---- rain streaks: short lines around the camera, falling and wrapping
  let rain = null;
  const RAIN_BOX = 46, RAIN_TOP = 26, RAIN_LEN = 1.3, RAIN_SPEED = 30;
  function makeRain(n) {
    const pos = new Float32Array(n * 6);
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(pos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    const mat = new THREE.LineBasicMaterial({ color: 0xcfd9ea, transparent: true, opacity: 0.42, depthWrite: false, fog: false });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.renderOrder = 9;
    lines.name = 'rain';
    const drops = new Float32Array(n * 3); // offsets x, y, z from the box corner
    for (let i = 0; i < n; i++) { drops[i * 3] = Math.random() * RAIN_BOX; drops[i * 3 + 1] = Math.random() * RAIN_TOP; drops[i * 3 + 2] = Math.random() * RAIN_BOX; }
    return { lines, pos, attr, drops, n };
  }

  // ---- particles: fireflies (additive glow) and road spray / splashes (soft white)
  let glow = null, mist = null;
  let fireflyT = 0, splashT = 0;

  function addExtra(o) { scene.add(o); extras.push(o); return o; }

  function stars(track) {
    const n = 900, R = 560;
    const pos = new Float32Array(n * 3);
    const c = track.center || new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const u = Math.random() * Math.PI * 2, v = 0.08 + Math.random() * 0.9;
      const y = v * R, r = Math.sqrt(R * R - y * y);
      pos[i * 3] = c.x + Math.cos(u) * r; pos[i * 3 + 1] = y - 20; pos[i * 3 + 2] = c.z + Math.sin(u) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
    p.name = 'stars';
    p.renderOrder = -9;
    return p;
  }

  function apply(track, next, race) {
    clear();
    kind = CONDITIONS.includes(next) ? next : 'day';
    if (kind === 'day' || !track) return;
    const L = LOOK[kind];
    saved = { lights: [], materials: new Map(), background: scene.background, fog: scene.fog, env: scene.environmentIntensity };
    // lights of the track: hemisphere, ambient, the sun
    track.group.traverse((o) => {
      if (!o.isLight) return;
      saved.lights.push({ o, intensity: o.intensity, color: o.color.clone(), ground: o.groundColor ? o.groundColor.clone() : null });
      if (o.isHemisphereLight) { o.intensity *= L.hemi; o.color.setHex(L.hemiSky); o.groundColor.setHex(L.hemiGround); }
      else if (o.isAmbientLight) o.intensity *= L.ambient;
      else if (o.isDirectionalLight) { o.intensity *= L.sun; o.color.setHex(L.sunColor); }
    });
    // sky dome, road
    const keep = (m, props) => {
      if (!m || saved.materials.has(m)) return false;
      const rec = {};
      for (const k of props) rec[k] = m[k] && m[k].isColor ? m[k].clone() : m[k];
      saved.materials.set(m, rec);
      return true;
    };
    track.group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (o.name === 'sky' && keep(o.material, ['color', 'vertexColors'])) {
        // night keeps the dome's gradient, only darker; rain is one flat overcast grey
        o.material.color.setHex(L.sky);
        if (kind === 'rain') { o.material.vertexColors = false; o.material.needsUpdate = true; }
      }
      if (o.name === 'road' && kind === 'rain' && keep(o.material, ['roughness', 'metalness', 'color', 'envMapIntensity'])) {
        // wet: dark and glossy, the sky and the lamps shine in it
        o.material.roughness = Math.min(o.material.roughness, 0.34);
        o.material.metalness = Math.max(o.material.metalness, 0.12);
        o.material.color.multiplyScalar(0.68);
        o.material.envMapIntensity = 1.3;
      }
      if (o.name === 'ground' && kind === 'night' && keep(o.material, ['color'])) o.material.color.multiplyScalar(0.8);
    });
    scene.background = new THREE.Color(L.background);
    const f = scene.fog;
    if (f && f.isFog) scene.fog = new THREE.Fog(L.fog, f.near * L.fogFar, f.far * L.fogFar);
    else if (f && f.isFogExp2) scene.fog = new THREE.FogExp2(L.fog, f.density / L.fogFar);
    else scene.fog = new THREE.Fog(L.fog, 60, 420);
    scene.environmentIntensity = L.env;
    setHeadGlow(L.head);

    if (kind === 'night') {
      addExtra(stars(track));
      glow = new Particles(lite() ? 60 : 160, true);
      addExtra(glow.points);
      // headlamp beams: a soft light pool on the road ahead of every car
      if (!beamTex) beamTex = beamTexture();
      if (!beamMat) beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: 0xfff1d6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false });
      if (race) for (const c of race.cars) addBeam(c, c === race.player);
    } else {
      rain = makeRain(lite() ? 420 : 1100);
      addExtra(rain.lines);
      mist = new Particles(lite() ? 160 : 420, false);
      addExtra(mist.points);
    }
  }

  function addBeam(car, player) {
    const root = car && car.mesh;
    if (!root || !beamMat) return;
    const paint = root.userData.body && root.userData.body.getObjectByName('paint');
    const g = paint && paint.geometry;
    if (g && !g.boundingBox) g.computeBoundingBox();
    const front = g ? g.boundingBox.max.z : 1;
    const len = 9, w = 4.2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), beamMat);
    m.geometry.rotateX(-Math.PI / 2);
    m.geometry.rotateY(Math.PI); // texture v = 0 at the car
    m.name = 'beam';
    m.renderOrder = 3;
    // on the contact shadow (it follows the ground under the car), just in front of the nose
    const blob = root.userData.blob;
    const nose = Math.max(0.6, front);
    if (blob) {
      m.scale.set(1 / blob.userData.sx, 1, 1 / blob.userData.sz);
      m.position.set(0, 0.01, (nose + len / 2 - blob.position.z) / blob.userData.sz);
      blob.add(m);
    } else { m.position.set(0, 0.05, nose + len / 2); root.add(m); }
    beams.push({ mesh: m, parent: m.parent });
    if (player && !lite() && !spot) {
      spot = new THREE.SpotLight(0xfff0d0, 14, 34, 0.5, 0.6, 1.4);
      spot.position.set(0, 0.7, nose);
      spot.target.position.set(0, 0, nose + 14);
      spot.castShadow = false;
      root.add(spot);
      root.add(spot.target);
    }
  }

  function clear() {
    for (const o of extras) {
      if (o.parent) o.parent.remove(o);
      if (o.geometry && o.name !== '' && o.geometry.dispose) o.geometry.dispose();
    }
    extras.length = 0;
    if (glow) { glow.dispose(); glow = null; }
    if (mist) { mist.dispose(); mist = null; }
    if (rain) { rain.lines.material.dispose(); rain = null; }
    for (const b of beams) { if (b.mesh.parent) b.mesh.parent.remove(b.mesh); b.mesh.geometry.dispose(); }
    beams.length = 0;
    if (spot) { if (spot.parent) { spot.parent.remove(spot.target); spot.parent.remove(spot); } spot.dispose(); spot = null; }
    if (saved) {
      for (const l of saved.lights) { l.o.intensity = l.intensity; l.o.color.copy(l.color); if (l.ground) l.o.groundColor.copy(l.ground); }
      for (const [m, rec] of saved.materials) {
        if ('vertexColors' in rec && m.vertexColors !== rec.vertexColors) m.needsUpdate = true;
        for (const k in rec) { if (rec[k] && rec[k].isColor) m[k].copy(rec[k]); else m[k] = rec[k]; }
      }
      scene.background = saved.background;
      scene.fog = saved.fog;
      scene.environmentIntensity = saved.env;
      saved = null;
    }
    setHeadGlow(1.5);
    kind = 'day';
  }

  const _f = new THREE.Vector3();
  /** cam: the camera (rain and fireflies stay around it); cars: the race's cars (spray) */
  function update(dt, cam, cars) {
    if (kind === 'day' || !cam) return;
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    if (rain) {
      const { pos, drops, n } = rain;
      const x0 = cx - RAIN_BOX / 2, z0 = cz - RAIN_BOX / 2, y0 = cy - 8;
      const fall = RAIN_SPEED * dt;
      for (let i = 0; i < n; i++) {
        let y = drops[i * 3 + 1] - fall;
        if (y < 0) y += RAIN_TOP;
        drops[i * 3 + 1] = y;
        // keep the box around the camera: wrap x / z
        const x = x0 + ((drops[i * 3] - x0) % RAIN_BOX + RAIN_BOX) % RAIN_BOX;
        const z = z0 + ((drops[i * 3 + 2] - z0) % RAIN_BOX + RAIN_BOX) % RAIN_BOX;
        const k = i * 6;
        pos[k] = x; pos[k + 1] = y0 + y; pos[k + 2] = z;
        pos[k + 3] = x + 0.12; pos[k + 4] = y0 + y + RAIN_LEN; pos[k + 5] = z + 0.06;
      }
      rain.attr.needsUpdate = true;
      // splashes on the road near the camera
      splashT += dt;
      const every = lite() ? 0.05 : 0.02;
      while (splashT > every && mist) {
        splashT -= every;
        const sx = cx + (Math.random() - 0.5) * 30, sz = cz + (Math.random() - 0.5) * 30;
        mist.emit(sx, 0.15, sz, 0, 1.4, 0, 0.25, 0.08, 0.22, 0.85, 0.9, 0.98, 0.5, 6, 0);
      }
    }
    if (mist && cars) {
      // spray: a mist behind every fast car on the ground
      for (const c of cars) {
        if (!c || !c.pos || !c.onGround || Math.abs(c.speed) < 12 || (c.mesh && !c.mesh.visible)) continue;
        if (Math.random() < (lite() ? 0.7 : 0.45)) continue;
        _f.set(Math.sin(c.heading), 0, Math.cos(c.heading));
        const v = Math.min(1, Math.abs(c.speed) / 40);
        mist.emit(c.pos.x - _f.x * 1.1 + (Math.random() - 0.5) * 0.9, c.pos.y + 0.25, c.pos.z - _f.z * 1.1 + (Math.random() - 0.5) * 0.9,
          -_f.x * 3 + (Math.random() - 0.5) * 2, 1.2 + Math.random(), -_f.z * 3 + (Math.random() - 0.5) * 2,
          0.45, 0.22, 0.7 + v * 0.5, 0.86, 0.89, 0.94, 0.16 * v + 0.04, 2, 1.5);
      }
    }
    if (glow) {
      fireflyT += dt;
      const every = lite() ? 0.12 : 0.05;
      while (fireflyT > every) {
        fireflyT -= every;
        const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 34;
        glow.emit(cx + Math.cos(a) * r, 0.6 + Math.random() * 3.2, cz + Math.sin(a) * r,
          (Math.random() - 0.5) * 0.8, (Math.random() - 0.3) * 0.5, (Math.random() - 0.5) * 0.8,
          2.5 + Math.random() * 2.5, 0.22, 0.12, 0.85, 1, 0.45, 0.95, 0, 0.2);
      }
      glow.update(dt);
    }
    if (mist) mist.update(dt);
  }

  return {
    apply, clear, update,
    get kind() { return kind; },
  };
}
