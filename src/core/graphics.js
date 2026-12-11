import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Vignette + saturation lift + a radial "speed" blur, applied in linear space before tone mapping.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.32 }, saturation: { value: 1.1 }, speed: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float vignette; uniform float saturation; uniform float speed;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 dir = vUv - vec2(0.5);
      float d = length(dir);
      if (speed > 0.004) {
        // streak the edges of the picture toward the centre: the middle (the car) stays sharp
        vec2 k = dir * (speed * 0.05 * smoothstep(0.16, 0.72, d));
        vec3 acc = c.rgb;
        acc += texture2D(tDiffuse, vUv - k).rgb;
        acc += texture2D(tDiffuse, vUv - k * 2.0).rgb;
        acc += texture2D(tDiffuse, vUv - k * 3.0).rgb;
        acc += texture2D(tDiffuse, vUv - k * 4.0).rgb;
        c.rgb = acc * 0.2;
      }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      c.rgb *= 1.0 - vignette * smoothstep(0.38, 0.85, d);
      gl_FragColor = c;
    }`,
};

export function createGraphics(renderer, scene, camera) {
  // Soft image-based lighting so paint, glass and glossy floors pick up reflections.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  let composer = null;
  let bloom = null;
  let grade = null;
  let speed = 0;
  let quality = 'medium';
  let width = 1, height = 1;
  const warming = []; // [{ group, frames }] objects parked in the scene until their shaders and textures are on the GPU

  function build() {
    if (composer) { composer.dispose(); composer = null; grade = null; }
    if (quality === 'low') return;
    const target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: quality === 'high' ? 4 : 2,
    });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(width / 2, height / 2), 0.32, 0.55, 0.9);
    composer.addPass(bloom);
    grade = new ShaderPass(GradeShader);
    grade.uniforms.speed.value = speed;
    composer.addPass(grade);
    composer.addPass(new OutputPass());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
  }

  return {
    setQuality(q) {
      const next = q === 'low' || q === 'high' ? q : 'medium';
      if (next === quality && (composer || next === 'low')) return;
      quality = next;
      build();
    },
    resize(w, h) {
      width = Math.max(1, w); height = Math.max(1, h);
      if (composer) {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(width, height);
      } else if (quality !== 'low') build();
    },
    /** Sharper ground textures at grazing angles. */
    prepareTrack(track) {
      const aniso = Math.min(8, maxAniso);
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
      speed = v > 0 ? (v > 1 ? 1 : v) : 0;
      if (grade) grade.uniforms.speed.value = speed;
    },
    get postFx() { return !!composer; },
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
      if (composer) composer.render(dt);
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
