// Draws the wheels of every car in a few instanced draw calls instead of one draw call per wheel (48 with 12 cars,
// twice with shadows). Wheels with the same shape and material (cached in mesh.js) share one InstancedMesh.
//
// The wheels stay in each car's hierarchy, so Car keeps spinning and steering them as before; the batch hides them
// (visible = false: no draw, but their world matrices still update) and copies their world matrices into the
// instanced meshes once per frame, just before rendering. Nothing changes in how a wheel looks.
//
// Cars are found as direct children of the scene whose userData lists wheels (createCarMesh). Ghost cars are left
// alone: their wheels fade with the ghost's own transparent materials.
import * as THREE from 'three';

const START_CAPACITY = 16;

/** @param {THREE.Scene} scene */
export function createWheelBatch(scene) {
  /** @type {Map<string, { mesh: THREE.InstancedMesh, cap: number, used: number }>} */
  const buckets = new Map();
  const root = new THREE.Group();
  root.name = 'wheel-batch';
  scene.add(root);

  const materialKey = (m) => (Array.isArray(m) ? m.map((x) => x.id).join(',') : String(m.id));

  function bucketFor(w) {
    // the key only changes when the wheel's material is swapped (quality change) or shadows are switched
    let k = w.userData._batch;
    if (!k || k.geo !== w.geometry || k.mat !== w.material || k.cast !== w.castShadow) {
      k = w.userData._batch = {
        geo: w.geometry, mat: w.material, cast: w.castShadow,
        key: `${w.geometry.id}|${materialKey(w.material)}|${w.castShadow ? 1 : 0}`,
      };
    }
    let b = buckets.get(k.key);
    if (!b) {
      b = { mesh: makeMesh(w, START_CAPACITY), cap: START_CAPACITY, used: 0 };
      buckets.set(k.key, b);
    } else if (b.used >= b.cap) {
      // more cars than fit: replace with a mesh twice the size (the matrices written so far are copied over)
      const old = b.mesh;
      const mesh = makeMesh(w, b.cap * 2);
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      root.remove(old);
      old.dispose();
      b.mesh = mesh;
      b.cap *= 2;
    }
    return b;
  }

  function makeMesh(w, cap) {
    const mesh = new THREE.InstancedMesh(w.geometry, w.material, cap);
    mesh.name = 'wheels';
    mesh.castShadow = w.castShadow;
    mesh.receiveShadow = w.receiveShadow;
    mesh.frustumCulled = false; // the instances move every frame; 48 wheels off screen cost less than bounds upkeep
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    root.add(mesh);
    return mesh;
  }

  return {
    /** Call once per frame after the cars have moved, before rendering. */
    update() {
      for (const b of buckets.values()) b.used = 0;
      if (root.parent !== scene) scene.add(root);
      const kids = scene.children;
      for (let i = 0; i < kids.length; i++) {
        const car = kids[i];
        const ud = car.userData;
        const wheels = ud && ud.wheels;
        if (!wheels || ud.ghost) continue;
        if (!ud.wheelsBatched) {
          ud.wheelsBatched = true;
          for (const w of wheels) w.visible = false;
        }
        if (!car.visible) continue;
        car.updateMatrixWorld(true);
        for (let j = 0; j < wheels.length; j++) {
          const w = wheels[j];
          const b = bucketFor(w);
          b.mesh.setMatrixAt(b.used++, w.matrixWorld);
        }
      }
      for (const b of buckets.values()) {
        b.mesh.count = b.used;
        b.mesh.visible = b.used > 0;
        if (b.used) b.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    /** number of instanced meshes (for tests / the debug handle) */
    get buckets() { return buckets.size; },
  };
}
