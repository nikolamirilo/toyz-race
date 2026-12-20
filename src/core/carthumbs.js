// Little 3D portraits of the cars for the car-select tiles. Rendered on demand by a small renderer of its own
// (alpha, tone mapped like the game), copied onto a 2D canvas over a soft shadow and kept as data URLs.
// The renderer is thrown away a moment after the last portrait, so it never holds a WebGL context for long.
// `three-webgl` (a vite alias, see vite.config.js) is three.js's classic build: the only place that needs WebGLRenderer.
import * as THREE from 'three-webgl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const W = 480, H = 272; // drawn at twice the tile size: sharp on hi-dpi screens and big enough for the main menu's Single Race tile

export function createCarThumbs(createCarMesh) {
  const cache = new Map();
  let r = null, scene = null, cam = null, idle = 0, failed = false;

  function setup() {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    r.setClearColor(0x000000, 0);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;
    pm.dispose();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5a6478, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
    sun.position.set(4, 8, 6);
    scene.add(sun);
    cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 50);
    cam.position.set(3.4, 2.3, 4.2);
    cam.lookAt(0, 0.5, 0.05);
  }

  function release() {
    if (!r) return;
    if (scene.environment) scene.environment.dispose();
    r.dispose();
    r.forceContextLoss();
    r = scene = cam = null;
  }

  function draw(carId, color, accent) {
    if (!r) setup();
    // portraits are drawn once, so they always get the best paint; their soft shadow is drawn in 2D below
    const car = createCarMesh(carId, color, accent, { detail: 'high', blob: false });
    car.rotation.y = 0.35;
    car.updateMatrixWorld(true);
    // fit the car to the frame whatever its size
    const box = new THREE.Box3().setFromObject(car);
    const size = Math.max(box.max.x - box.min.x, (box.max.y - box.min.y) * 1.6, box.max.z - box.min.z);
    const k = 3.5 / size;
    car.scale.setScalar(k);
    scene.add(car);
    r.render(scene, cam);
    scene.remove(car);
    car.userData.dispose();
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const g = out.getContext('2d');
    const sh = g.createRadialGradient(W * 0.5, H * 0.78, 4, W * 0.5, H * 0.78, W * 0.42);
    sh.addColorStop(0, 'rgba(0,0,0,0.45)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(0, H * 0.78); g.scale(1, 0.26); g.translate(0, -H * 0.78);
    g.fillStyle = sh; g.fillRect(0, 0, W, H);
    g.restore();
    g.drawImage(r.domElement, 0, 0);
    return out.toDataURL('image/png');
  }

  /** data URL of `carId` in that paint, or null when there is no WebGL (then the caller draws its own icon) */
  function get(carId, color, accent) {
    if (failed || typeof document === 'undefined') return null;
    const key = carId + '|' + color + '|' + accent;
    let url = cache.get(key);
    if (url) return url;
    try {
      url = draw(carId, color, accent);
    } catch (e) {
      failed = true;
      release();
      return null;
    }
    cache.set(key, url);
    clearTimeout(idle);
    idle = setTimeout(release, 4000);
    return url;
  }

  return { get, dispose: release };
}
