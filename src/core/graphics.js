// Renderer + post-processing. three.js WebGPURenderer: WebGPU where the browser has it, otherwise its WebGL 2 backend
// (same code path, chosen at init). Post-processing is a TSL node graph: scene pass -> bloom -> colour grade
// (radial speed blur, saturation lift, vignette, in linear space) -> tone mapping + sRGB output.
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, smoothstep, vec3, vec4, mix, luminance, Fn, If } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * Which backend to ask for: `?renderer=webgl` (or localStorage 'toyzrace.renderer' = 'webgl') forces the WebGL 2
 * backend, for comparing the two or working around a driver bug. Anything else lets three.js pick WebGPU first.
 */
export function preferredBackend() {
  try {
    const q = new URLSearchParams(location.search).get('renderer');
    const v = (q || localStorage.getItem('toyzrace.renderer') || '').toLowerCase();
    return v === 'webgl' ? 'webgl' : 'auto';
  } catch {
    return 'auto';
  }
}

/** The game's renderer. Call `await renderer.init()` before the first frame. */
export function createRenderer(canvas) {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: preferredBackend() === 'webgl',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

/** 'webgpu' | 'webgl' once the renderer is initialised, else null. */
export function backendName(renderer) {
  const b = renderer && renderer.backend;
  if (!b || !renderer._initialized) return null;
  return b.isWebGPUBackend ? 'webgpu' : 'webgl';
}

export function createGraphics(renderer, scene, camera) {
  let pipeline = null;
  let scenePass = null;
  let quality = 'medium';
  const warming = []; // [{ group, frames }] objects parked in the scene until their shaders and textures are on the GPU

  // grade settings (uniforms: changing them never rebuilds the pipeline)
  const uSpeed = uniform(0);
  const uVignette = uniform(0.32);
  const uSaturation = uniform(1.1);

  function build() {
    if (pipeline) { pipeline.dispose(); pipeline = null; }
    if (scenePass) { scenePass.dispose(); scenePass = null; }
    if (quality === 'low') return;
    scenePass = pass(scene, camera, { samples: 4 });
    const color = scenePass.getTextureNode('output');
    const glow = bloom(color, 0.32, 0.55, 0.9);

    const graded = Fn(() => {
      const uv = screenUV;
      const dir = uv.sub(0.5);
      const d = dir.length();
      const c = vec3(color.sample(uv).rgb).toVar();
      If(uSpeed.greaterThan(0.004), () => {
        // streak the edges of the picture toward the centre: the middle (the car) stays sharp
        const k = dir.mul(uSpeed.mul(0.035).mul(smoothstep(0.3, 0.75, d)));
        const acc = c.add(color.sample(uv.sub(k)).rgb)
          .add(color.sample(uv.sub(k.mul(2))).rgb)
          .add(color.sample(uv.sub(k.mul(3))).rgb)
          .add(color.sample(uv.sub(k.mul(4))).rgb);
        c.assign(acc.mul(0.2));
      });
      c.addAssign(glow.rgb);
      c.assign(mix(vec3(luminance(c)), c, uSaturation));
      c.mulAssign(smoothstep(0.38, 0.85, d).mul(uVignette).oneMinus());
      return vec4(c, 1);
    })();

    pipeline = new THREE.RenderPipeline(renderer, graded);
  }

  return {
    /** Once `renderer.init()` has resolved: soft image-based lighting, so paint, glass and glossy floors reflect. */
    init() {
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.3;
      pmrem.dispose();
    },
    setQuality(q) {
      const next = q === 'low' || q === 'high' ? q : 'medium';
      if (next === quality && (pipeline || next === 'low')) return;
      quality = next;
      build();
    },
    /** The pipeline follows the renderer's size and pixel ratio by itself. */
    resize() {
      if (!pipeline && quality !== 'low') build();
    },
    /** Sharper ground textures at grazing angles. */
    prepareTrack(track) {
      const aniso = Math.min(8, renderer.getMaxAnisotropy ? renderer.getMaxAnisotropy() : 8);
      track.group.traverse((o) => {
        if (!o.material) return;
        for (const m of [].concat(o.material)) {
          for (const key of ['map', 'emissiveMap', 'roughnessMap', 'normalMap']) {
            const tex = m[key];
            if (tex && tex.anisotropy !== aniso) { tex.anisotropy = aniso; tex.needsUpdate = true; }
          }
        }
      });
    },
    /** 0..1: radial blur at the edges of the picture (only with post-processing; see speedfx.js for the streaks). */
    setSpeed(v) {
      const speed = v > 0 ? (v > 1 ? 1 : v) : 0;
      uSpeed.value = speed;
    },
    get postFx() { return !!pipeline; },
    get backend() { return backendName(renderer); },
    /**
     * Shader / texture warm-up. `group` holds one instance of everything that may appear later (item meshes, effect
     * sprites...). It is parked in the scene, out of sight but never culled, for two frames: the programs are built
     * with the real lights, fog and render target, and the textures and buffers are uploaded, so nothing has to
     * compile the first time a rocket is fired. Call it where a hitch does not show (the countdown).
     */
    warm(group) {
      if (!group) return;
      group.traverse((o) => { o.frustumCulled = false; });
      group.position.set(0, -4000, 0);
      group.scale.setScalar(0.01);
      scene.add(group);
      warming.push({ group, frames: 2 });
    },
    render(dt) {
      if (pipeline) pipeline.render();
      else renderer.render(scene, camera);
      for (let i = warming.length - 1; i >= 0; i--) {
        const w = warming[i];
        if (--w.frames > 0) continue;
        scene.remove(w.group);
        warming.splice(i, 1);
      }
    },
  };
}
