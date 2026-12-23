// Renderer + post-processing. three.js WebGPURenderer: WebGPU where the browser has it, otherwise its WebGL 2 backend
// (same code path, chosen at init). Post-processing is a TSL node graph: scene pass -> bloom -> colour grade
// (radial speed blur, saturation lift, vignette, in linear space) -> tone mapping + sRGB output.
// Quality levels: 'high' / 'medium' the full chain, 'lite' (phones) only the colour grade (saturation + vignette: one
// cheap full-screen pass, no bloom or blur), 'low' no post-processing at all.
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, smoothstep, vec3, vec4, mix, luminance, Fn, If } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** Firefox (Gecko): its WebGPU is young and runs this game slower and with glitches, so it gets WebGL 2 by default. */
export function isFirefox() {
  try {
    return /\bFirefox\//.test(navigator.userAgent) && !/\bSeamonkey\//i.test(navigator.userAgent);
  } catch {
    return false;
  }
}

/**
 * Which backend to ask for: `?renderer=webgl` / `?renderer=webgpu` (or localStorage 'toyzrace.renderer') forces one,
 * for comparing the two or working around a driver bug. Otherwise Firefox gets WebGL 2 and every other browser lets
 * three.js pick WebGPU first.
 * @returns {'webgl' | 'webgpu' | 'auto'}
 */
export function preferredBackend() {
  let v = '';
  try {
    const q = new URLSearchParams(location.search).get('renderer');
    v = (q || localStorage.getItem('toyzrace.renderer') || '').toLowerCase();
  } catch {}
  if (v === 'webgl' || v === 'webgpu') return v;
  return isFirefox() ? 'webgl' : 'auto';
}

/** The game's renderer. Call `await renderer.init()` before the first frame. */
export function createRenderer(canvas) {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: preferredBackend() === 'webgl',
    // float depth, far = 0: keeps the road and the ground under it apart at a distance (no flicker); WebGL without
    // EXT_clip_control falls back to the normal depth buffer by itself
    reversedDepthBuffer: true,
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
  let compileWanted = false;
  const warming = []; // [{ group, frames }] objects parked in the scene until their shaders and textures are on the GPU

  // grade settings (uniforms: changing them never rebuilds the pipeline)
  const uSpeed = uniform(0);
  const uVignette = uniform(0.32);
  const uSaturation = uniform(1.1);

  function build() {
    if (pipeline) { pipeline.dispose(); pipeline = null; }
    if (scenePass) { scenePass.dispose(); scenePass = null; }
    if (quality === 'low') return;
    const lite = quality === 'lite';
    scenePass = pass(scene, camera, { samples: 4 });
    const color = scenePass.getTextureNode('output');
    const glow = lite ? null : bloom(color, 0.32, 0.55, 0.9);

    const graded = Fn(() => {
      const uv = screenUV;
      const dir = uv.sub(0.5);
      const d = dir.length();
      const c = vec3(color.sample(uv).rgb).toVar();
      if (lite) {
        c.assign(mix(vec3(luminance(c)), c, uSaturation));
        c.mulAssign(smoothstep(0.38, 0.85, d).mul(uVignette).oneMinus());
        return vec4(c, 1);
      }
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

  const _clear = new THREE.Color();
  const _size = new THREE.Vector2();
  /** a frame starts: after precompile(), this frame is drawn with culling off (the objects it unculled come back) */
  function beginFrame() {
    if (!compileWanted) return null;
    compileWanted = false;
    const unculled = [], shown = [];
    // Objects that are hidden now but may appear later (a car's dirt coat, the speed lines...) say so with
    // `userData.warm`: they are drawn in this frame too, so their first showing mid-race compiles nothing. They
    // are made to draw nothing in that state (clean coat, black additive lines). (Their parents must be visible.)
    scene.traverse((o) => {
      if (!o.visible && o.userData.warm) { o.visible = true; shown.push(o); }
      if (o.frustumCulled && o.visible) { o.frustumCulled = false; unculled.push(o); }
    });
    return { unculled, shown };
  }
  function endFrame(f) {
    if (f) {
      for (const o of f.unculled) o.frustumCulled = true;
      for (const o of f.shown) o.visible = false;
    }
    for (let i = warming.length - 1; i >= 0; i--) {
      const w = warming[i];
      if (--w.frames > 0) continue;
      scene.remove(w.group);
      warming.splice(i, 1);
    }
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
      const next = q === 'low' || q === 'high' || q === 'lite' ? q : 'medium';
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
    /** 'low' | 'lite' | 'medium' | 'high' */
    get quality() { return quality; },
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
    /**
     * Build the shaders of everything in the scene now, instead of the first time each object comes into view (a short
     * freeze mid-race then). Call after a track or a race's cars are added: the next frame is drawn with culling off,
     * so every object, its shadow and its exact render pipeline are prepared in one go, at load time. Culling changes
     * nothing in the picture, so that frame looks like any other.
     */
    precompile() { compileWanted = true; },
    render(dt) {
      const unculled = beginFrame();
      if (pipeline) pipeline.render();
      else renderer.render(scene, camera);
      endFrame(unculled);
    },
    /**
     * Split screen (docs/SPLIT-SCREEN.md): draw the scene once per view, each with its own camera, into its own part of
     * the canvas (x / y from the top left, CSS pixels). Plain rendering, no post-processing: every view costs a full
     * pass over the scene, so the picture effects are what gives. `before(i)` runs just before view i is drawn (the
     * sun's shadow and the rain follow that view's car).
     * @param {{ camera: THREE.Camera, x: number, y: number, w: number, h: number }[]} views
     * @param {(i: number) => void} [before]
     */
    renderViews(views, before) {
      const unculled = beginFrame();
      const bg = /** @type {any} */ (scene.background);
      const flat = !!(bg && bg.isColor);
      const autoClear = renderer.autoClear;
      renderer.getClearColor(_clear);
      const alpha = renderer.getClearAlpha();
      // A colour background clears the whole canvas on every draw (WebGPU clears a pass in full, whatever the
      // scissor): clear once in that colour, then draw the views without clearing.
      if (flat) renderer.setClearColor(bg, 1);
      renderer.setScissorTest(false);
      renderer.getSize(_size);
      renderer.setViewport(0, 0, _size.x, _size.y);
      renderer.clear();
      renderer.autoClear = false;
      if (flat) scene.background = null;
      renderer.setScissorTest(true);
      try {
        for (let i = 0; i < views.length; i++) {
          const v = views[i];
          if (before) before(i);
          renderer.setViewport(v.x, v.y, v.w, v.h);
          renderer.setScissor(v.x, v.y, v.w, v.h);
          renderer.render(scene, v.camera);
        }
      } finally {
        if (flat) scene.background = bg;
        renderer.autoClear = autoClear;
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, _size.x, _size.y);
        renderer.setClearColor(_clear, alpha);
      }
      endFrame(unculled);
    },
  };
}
