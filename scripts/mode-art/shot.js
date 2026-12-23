// Renders one main-menu tile picture (scenes.js) with the game's own tracks, cars, lights and shadows, plus depth of
// field and bloom, like the logo photo (scripts/logo/shot.js). Query: mode, w, h.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTrack } from '../../src/tracks/index.js';
import { Car, createCarMesh } from '../../src/cars/index.js';
import { SCENES } from './scenes.js';

const q = new URLSearchParams(location.search);
const W = +(q.get('w') || 960), H = +(q.get('h') || 640);
const S = { ...SCENES[q.get('mode') || 'champ'] };
for (const k of ['cam', 'look']) if (q.has(k)) S[k] = q.get(k).split(',').map(Number);
for (const k of ['t', 'fov', 'dutch', 'focus', 'blur']) if (q.has(k)) S[k] = +q.get(k);

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = S.exp || 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
if (!S.views) document.body.appendChild(renderer.domElement); // (split views draw into a 2D canvas of their own, below)

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = S.env || 0.45;

const track = buildTrack(S.track);
scene.add(track.group);
scene.background = track.background;
scene.fog = track.fog;
track.update(0.016, 3);

// the scene's frame: o = road centre at t, f = along the road, r = right of the road
const s0 = track.sample(S.t);
const o = s0.pos.clone();
const f = new THREE.Vector3(s0.tangent.x, 0, s0.tangent.z).normalize();
const r = new THREE.Vector3(f.z, 0, -f.x);
const baseHeading = Math.atan2(f.x, f.z);
const at = ([side, up, ahead]) => o.clone().addScaledVector(r, side).addScaledVector(f, ahead).add(new THREE.Vector3(0, up, 0));

function softTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}
const SOFT = softTex();

/** Smoke trailing behind a car (or rising round it when `pool`). */
function smoke(pos, heading, amount, color, pool) {
  const back = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
  const n = Math.round(46 * amount);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, color: new THREE.Color(color), transparent: true, opacity: 0.55 * (1 - k) + 0.08, depthWrite: false, fog: false }));
    if (pool) m.position.copy(pos).add(new THREE.Vector3((rnd() - 0.5) * 3, 0.2 + k * 2.2 * rnd(), (rnd() - 0.5) * 3));
    else m.position.copy(pos).addScaledVector(back, 0.8 + k * 4).add(new THREE.Vector3((rnd() - 0.5) * (0.3 + k), 0.15 + k * 0.9 * rnd(), (rnd() - 0.5) * (0.3 + k)));
    m.scale.setScalar(0.5 + k * 1.9);
    scene.add(m);
  }
}

const box = (w, h, d, color, opts = {}) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...opts }));
const place = (obj, [side, up, ahead], yaw = 0) => { obj.position.copy(at([side, up, ahead])); obj.rotation.y = baseHeading + yaw; obj.traverse((x) => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } }); scene.add(obj); return obj; };

function numberTex(n, bg) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,.95)'; g.font = '900 170px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), 128, 140);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

if (S.podium) {
  // 1st in the middle, 2nd on the left, 3rd on the right, numbers facing the camera (behind the cars' noses)
  for (const [side, h, n, col] of [[0, 1.1, 1, '#e9b52a'], [-2.3, 0.75, 2, '#b8c2d6'], [2.3, 0.45, 3, '#c9783a']]) {
    const mats = Array.from({ length: 6 }, (_, i) => new THREE.MeshStandardMaterial({ color: col, metalness: 0.35, roughness: 0.35, map: i === 4 ? numberTex(n, col) : null }));
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 2.4), mats);
    place(b, [side, h / 2, 0], 0);
  }
}

if (S.confetti) {
  const cols = ['#ffd23f', '#ffffff', '#ff6b1a', '#ff2e93', '#19d3c5'];
  for (let i = 0; i < S.confetti; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.2), new THREE.MeshStandardMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, emissive: cols[i % cols.length], emissiveIntensity: 0.35 }));
    m.position.copy(at([(rnd() - 0.5) * 11, 1.4 + rnd() * 4.2, (rnd() - 0.2) * 6]));
    m.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6);
    scene.add(m);
  }
}

if (S.finishLine) {
  // chequered strip across the road under the noses, and a banner overhead
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64;
  const g = cv.getContext('2d');
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 32, y * 32, 32, 32); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.9), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
  strip.rotation.x = -Math.PI / 2;
  const holder = new THREE.Group(); holder.add(strip);
  place(holder, [0, 0.03, 1.55], 0);
  const ban = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.6, 0.12), new THREE.MeshStandardMaterial({ map: tex }));
  place(ban, [0, 3.4, 1.55], 0);
  for (const side of [-4.8, 4.8]) place(box(0.18, 3.7, 0.18, '#e8e8e8'), [side, 1.85, 1.55], 0);
}

if (S.garageProps) {
  const tyre = () => {
    const gp = new THREE.Group();
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.15, 14, 28), new THREE.MeshStandardMaterial({ color: '#1b1b1f', roughness: 0.9 }));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.2, 20), new THREE.MeshStandardMaterial({ color: '#c9cdd6', metalness: 0.8, roughness: 0.25 }));
    hub.rotation.x = Math.PI / 2; gp.add(t, hub); return gp;
  };
  const a = tyre(); place(a, [-2.0, 0.49, -0.6], 0.6); a.rotation.x = 0; // standing
  const b = tyre(); place(b, [-1.7, 0.15, 0.9], 0); b.rotation.x = Math.PI / 2; // lying flat
  const c = tyre(); place(c, [-1.7, 0.45, 0.9], 0); c.rotation.x = Math.PI / 2; // stacked on it
  for (const [side, ahead, col] of [[1.7, -1.1, '#ff2e93'], [2.05, -0.7, '#19d3c5'], [1.55, -0.45, '#ffd23f']]) {
    const tin = new THREE.Group();
    tin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 24), new THREE.MeshStandardMaterial({ color: '#d7dbe3', metalness: 0.7, roughness: 0.3 })));
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.22, 24, 1, true), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24), new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 }));
    lid.position.y = 0.215; tin.add(label, lid);
    place(tin, [side, 0.2, ahead], 0);
  }
}

if (S.spotlight) {
  const sp = new THREE.SpotLight('#fff3e0', 60, 18, 0.5, 0.6, 1.6);
  sp.position.copy(at([0.4, 6.5, 0.6]));
  sp.target.position.copy(at([0, 0, 0]));
  sp.castShadow = true; sp.shadow.mapSize.set(2048, 2048);
  scene.add(sp, sp.target);
  // a soft pool of light on the floor
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.9, 48), new THREE.MeshBasicMaterial({ map: SOFT, color: '#ffe2b8', transparent: true, opacity: 0.35, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.copy(at([0, 0.02, 0])); scene.add(pool);
}

/** a toy battery cell, glowing in the colour the game gives a car with `n` of them left (race/battle.js) */
const CELL_COL = ['#ff4a3d', '#ff4a3d', '#ffc928', '#55e07a', '#55e07a', '#55e07a'];
function cell(color, size = 1) {
  const gp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.35 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * size, 0.13 * size, 0.4 * size, 18), mat);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * size, 0.06 * size, 0.09 * size, 12), new THREE.MeshStandardMaterial({ color: '#e9edf5', roughness: 0.4 }));
  cap.position.y = 0.24 * size;
  gp.add(body, cap);
  return gp;
}
for (const p of S.loose || []) {
  const c = cell('#55e07a', 1.5);
  c.position.copy(at(p)); c.rotation.set(0.5, 0.3, -0.7);
  scene.add(c);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, color: '#55e07a', transparent: true, opacity: 0.28, depthWrite: false, fog: false }));
  glow.position.copy(c.position); glow.scale.setScalar(1.7); scene.add(glow);
  const l = new THREE.PointLight('#55e07a', 8, 6, 1.6); l.position.copy(c.position); scene.add(l);
}

let focusPos = at([0, 0, 0]);
for (const c of S.cars) {
  const heading = baseHeading + (c.yaw || 0) + (c.slide || 0);
  const pos = at([c.side || 0, c.y || 0, c.ahead || 0]);
  if (!c.y) { const s = track.sample(S.t); pos.y = s.pos.y; }
  if (c.ghost) {
    const mesh = createCarMesh(c.car, c.color, c.accent, { ghost: true, opacity: 0.5 });
    mesh.position.copy(pos); mesh.rotation.set(0, heading, 0, 'YXZ');
    scene.add(mesh);
    // the in-game ghost look, a touch bluer so it reads in a still picture
    mesh.traverse((x) => { if (x.isMesh) for (const m of [].concat(x.material)) if (m.emissive) { m.emissive.set('#7cc4ff'); m.emissiveIntensity = Math.max(m.emissiveIntensity, 0.45); } });
    continue;
  }
  const car = new Car(c.car, { color: c.color, accent: c.accent });
  car.placeAt(pos, heading, null);
  car.pos.y = pos.y;
  car.steerAngle = c.steer || 0;
  car._bodyRoll = c.roll || 0;
  car._bodyPitch = c.pitch || 0.01;
  car._wheelSpin = 0.7; car._rearSpin = 2.1;
  car._antX = 0.3; car._antZ = -0.35;
  car._syncMesh();
  if (c.flip) { car.mesh.rotation.z = c.flip; car.mesh.position.y += 0.55; }
  car.mesh.traverse((x) => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } });
  scene.add(car.mesh);
  if (c.smoke) smoke(pos, heading, c.smoke, '#efe9df', false);
  for (let k = 0; k < (c.cells || 0); k++) { // its batteries, in a row over the roof
    const b = cell(CELL_COL[c.cells], 1.35);
    b.position.copy(pos).addScaledVector(r, (k - (c.cells - 1) / 2) * 0.52).add(new THREE.Vector3(0, 1.6, 0));
    scene.add(b);
  }
  if (c.knocked) {
    smoke(pos, heading, 1.6, '#15151a', true);
    const red = new THREE.PointLight('#ff2a3a', 120, 10, 1.4);
    red.position.copy(pos).add(new THREE.Vector3(0, 1.6, 0));
    scene.add(red);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, color: '#ff2a3a', transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    glow.position.copy(pos).add(new THREE.Vector3(0, 0.5, 0)); glow.scale.setScalar(3.0); glow.material.opacity = 0.4; scene.add(glow);
  }
  if (c === S.cars[0]) focusPos = pos;
}

if (track.sun) { track.sun.castShadow = true; track.sun.shadow.mapSize.set(4096, 4096); if (track.followShadow) track.followShadow(o, 16); }

if (S.views) {
  // Split screen: one chase view per car in a 2x2 grid, each framed in its seat colour, as the TV shows a race
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  document.body.appendChild(out);
  const g = out.getContext('2d');
  g.fillStyle = '#0b0f1e'; g.fillRect(0, 0, W, H);
  const gap = Math.round(W * 0.008), cw = Math.floor((W - gap) / 2), ch = Math.floor((H - gap) / 2);
  renderer.setSize(cw, ch);
  for (let i = 0; i < 4; i++) {
    const c = S.cars[S.views[i].car], v = S.views[i];
    const vc = new THREE.PerspectiveCamera(S.fov || 52, cw / ch, 0.1, 1500);
    vc.position.copy(at([c.side + (v.dx || 0), 1.3, c.ahead - 4.4]));
    vc.lookAt(at([c.side + (v.lx || 0), 0.5, c.ahead + 6]));
    vc.updateMatrixWorld();
    const rt = new THREE.WebGLRenderTarget(cw, ch, { type: THREE.HalfFloatType, samples: 4 });
    const comp = new EffectComposer(renderer, rt);
    comp.addPass(new RenderPass(scene, vc));
    comp.addPass(new UnrealBloomPass(new THREE.Vector2(cw / 2, ch / 2), S.bloom ?? 0.2, 0.55, 0.9));
    comp.addPass(new OutputPass());
    comp.setSize(cw, ch);
    comp.render(0.016); comp.render(0.016);
    const x = (i % 2) * (cw + gap), y = Math.floor(i / 2) * (ch + gap);
    g.drawImage(renderer.domElement, x, y, cw, ch);
    const col = S.seats[i], lw = Math.max(3, Math.round(W * 0.005));
    g.strokeStyle = col; g.lineWidth = lw; g.strokeRect(x + lw / 2, y + lw / 2, cw - lw, ch - lw);
    // the seat's tag, top left, as on the TV
    const th = Math.round(H * 0.06), tw = Math.round(th * 1.9), tx = x + lw * 3, ty = y + lw * 3;
    g.fillStyle = col; g.beginPath(); g.roundRect(tx, ty, tw, th, th / 2); g.fill();
    g.fillStyle = '#10131f'; g.font = `800 ${Math.round(th * 0.55)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('P' + (i + 1), tx + tw / 2, ty + th / 2 + 1);
  }
  window.__ready = true;
} else {
const cam = new THREE.PerspectiveCamera(S.fov || 32, W / H, 0.1, 1500);
cam.position.copy(at(S.cam));
cam.lookAt(at(S.look));
cam.rotation.z += S.dutch || 0;
cam.updateMatrixWorld();

const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, cam));
if ((S.blur ?? 1) > 0) composer.addPass(new BokehPass(scene, cam, { focus: S.focus || cam.position.distanceTo(focusPos), aperture: 0.0009 * (S.blur ?? 1), maxblur: 0.012 }));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), S.bloom ?? 0.3, 0.55, 0.9));
composer.addPass(new OutputPass());
composer.setSize(W, H);
composer.render(0.016);
composer.render(0.016);
window.__ready = true;
}
