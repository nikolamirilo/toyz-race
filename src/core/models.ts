// Toyz Race — runtime side of the model pipeline (scripts/models.mjs, docs/MODELS.md).
//
// Models are optimised .glb files served at models/<name>.glb (public/models/ in the repo). Loading is async;
// the game's builders are sync, so `placeModel()` adds an empty group right away and fills it when the model
// arrives (at once when it is already loaded). Each placement is a clone: geometry and materials are shared,
// so twenty copies of a prop cost one download and one upload.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export interface PlaceOptions {
  position?: THREE.Vector3Like;
  /** rotation about the vertical axis, radians */
  rotationY?: number;
  scale?: number;
  /** default true: every mesh casts and receives shadows */
  shadows?: boolean;
  /** called once the model is in the scene (sync when it was already loaded) */
  onReady?: (model: THREE.Object3D) => void;
}

/** Where the models are served from: Vite's base URL + models/ (just models/ in node). */
const baseUrl = (): string => {
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  return (env && env.BASE_URL ? env.BASE_URL : '/') + 'models/';
};

let loader: GLTFLoader | null = null;
function getLoader(): GLTFLoader {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

const pending = new Map<string, Promise<GLTF>>();
const loaded = new Map<string, GLTF>();

/** Fetch and decode a model once; later calls return the same promise. Rejects on a missing / broken file. */
export function loadGLTF(name: string): Promise<GLTF> {
  let p = pending.get(name);
  if (!p) {
    p = getLoader().loadAsync(baseUrl() + name + '.glb').then((gltf) => {
      loaded.set(name, gltf);
      return gltf;
    });
    p.catch(() => pending.delete(name)); // a later call may retry (e.g. after coming back online)
    pending.set(name, p);
  }
  return p;
}

/** Load several models up front (loading screen / countdown). Resolves when all are in; missing ones are skipped. */
export async function preloadModels(names: string[]): Promise<{ ok: string[]; failed: string[] }> {
  const res = await Promise.allSettled(names.map((n) => loadGLTF(n)));
  const ok: string[] = [], failed: string[] = [];
  res.forEach((r, i) => (r.status === 'fulfilled' ? ok : failed).push(names[i]));
  return { ok, failed };
}

/** Is `name` decoded and ready for a sync `createModel()`? */
export function isModelLoaded(name: string): boolean {
  return loaded.has(name);
}

/** A new instance of a loaded model (null if it is not loaded yet). Skinned models get their own skeleton. */
export function createModel(name: string, shadows = true): THREE.Object3D | null {
  const gltf = loaded.get(name);
  if (!gltf) return null;
  const skinned = gltf.scene.getObjectByProperty('type', 'SkinnedMesh');
  const obj = skinned ? cloneSkinned(gltf.scene) : gltf.scene.clone(true);
  obj.name = name;
  if (shadows) {
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
  }
  return obj;
}

/** The animation clips of a loaded model (play them with a THREE.AnimationMixer on a createModel() instance). */
export function modelAnimations(name: string): THREE.AnimationClip[] {
  const gltf = loaded.get(name);
  return gltf ? gltf.animations : [];
}

/**
 * Put a model under `parent` now, even before it is loaded: returns its holder group at once (position, rotation
 * and scale are on the holder) and adds the model into it when it arrives. If the file is missing the holder stays
 * empty and a warning is logged, so a missing model never breaks a track.
 */
export function placeModel(parent: THREE.Object3D, name: string, opts: PlaceOptions = {}): THREE.Group {
  const holder = new THREE.Group();
  holder.name = 'model:' + name;
  if (opts.position) holder.position.set(opts.position.x, opts.position.y, opts.position.z);
  if (opts.rotationY) holder.rotation.y = opts.rotationY;
  if (opts.scale) holder.scale.setScalar(opts.scale);
  parent.add(holder);
  const fill = () => {
    const m = createModel(name, opts.shadows !== false);
    if (!m || !holder.parent) return; // disposed before it arrived
    holder.add(m);
    if (opts.onReady) opts.onReady(m);
  };
  if (loaded.has(name)) fill();
  else loadGLTF(name).then(fill, (e) => console.warn(`[models] ${name}.glb could not be loaded:`, e && e.message ? e.message : e));
  return holder;
}

/** Forget every loaded model (tests). Geometry / textures of live instances are left to their owners. */
export function clearModelCache(): void {
  pending.clear();
  loaded.clear();
}
