import * as THREE from 'three';

// Speed lines: thin white streaks rushing past the edges of the view at boost / top speed. Camera-space line
// segments (one draw call) that follow the camera; works without post-processing too.

const N = 56;

export function createSpeedLines(scene, camera) {
  const pos = new Float32Array(N * 2 * 3);
  const col = new Float32Array(N * 2 * 3);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    fog: false, toneMapped: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 20;
  lines.name = 'speed-lines';
  lines.visible = false;
  lines.userData.warm = true; // hidden until the first boost: drawn (black, additive: nothing) in the warm-up
  scene.add(lines);

  // each streak: angle around the view axis, radius from the centre, depth (camera space, negative z), speed
  const st = [];
  const rnd = () => Math.random();
  function respawn(s, far) {
    s.a = rnd() * Math.PI * 2;
    s.r = 3.0 + rnd() * 3.5;
    s.z = far ? -(18 + rnd() * 26) : -(6 + rnd() * 38);
    s.len = 2.5 + rnd() * 4;
    s.b = 0.5 + rnd() * 0.5;
  }
  for (let i = 0; i < N; i++) { const s = {}; respawn(s, false); st.push(s); }
  let amount = 0;

  return {
    enabled: true,
    /** `target` 0..1, `speed` in units/s (how fast the streaks fly), `dt` real seconds. */
    update(target, speed, dt) {
      if (!this.enabled) target = 0;
      amount += (target - amount) * (1 - Math.exp(-(target > amount ? 6 : 3) * dt));
      lines.visible = amount > 0.02;
      if (!lines.visible) return;
      lines.position.copy(camera.position);
      lines.quaternion.copy(camera.quaternion);
      const v = Math.max(30, speed * 2.2);
      const aspect = camera.aspect || 1.6;
      for (let i = 0; i < N; i++) {
        const s = st[i];
        s.z += v * dt;
        if (s.z > -1.5) respawn(s, true);
        const x = Math.cos(s.a) * s.r * Math.min(1.6, aspect), y = Math.sin(s.a) * s.r;
        const o = i * 6;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = s.z;
        pos[o + 3] = x; pos[o + 4] = y; pos[o + 5] = s.z - s.len * (0.6 + amount);
        // fade in from the distance, strongest near the camera
        const near = Math.min(1, Math.max(0, (s.z + 40) / 30));
        const c = amount * s.b * near * 0.35;
        col[o] = col[o + 1] = col[o + 2] = c;
        col[o + 3] = col[o + 4] = col[o + 5] = 0;
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    },
    hide() { amount = 0; lines.visible = false; },
  };
}
