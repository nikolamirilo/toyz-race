// Model pipeline test: builds a sample model in code, runs scripts/models.mjs on it, checks the result and decodes
// it with three.js's GLTFLoader (meshopt + instancing). Run: node scripts/_models_test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as ThreeMeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { optimizeModel, BUDGET } from './models.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  FAIL: ' + msg); } };

/** A crate: 24-vertex box with normals and uvs. */
function boxData(s) {
  const P = [], N = [], U = [], I = [];
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const base = P.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) P.push((n[k] + u[k] * a + v[k] * b) * s);
      N.push(...n);
      U.push((a + 1) / 2, (b + 1) / 2);
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { P: new Float32Array(P), N: new Float32Array(N), U: new Float32Array(U), I: new Uint16Array(I) };
}

async function makeSample(file) {
  const doc = new Document();
  const buf = doc.createBuffer();
  // 2048 px checker: the pipeline must shrink it to the budget and turn it into WebP
  const S = 2048, px = Buffer.alloc(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const c = ((x >> 7) + (y >> 7)) & 1 ? 230 : 60, o = (y * S + x) * 3;
    px[o] = c; px[o + 1] = c * 0.7; px[o + 2] = 40;
  }
  const png = await sharp(px, { raw: { width: S, height: S, channels: 3 } }).png().toBuffer();
  const tex = doc.createTexture('crate').setImage(new Uint8Array(png)).setMimeType('image/png');
  const wood = doc.createMaterial('wood').setBaseColorTexture(tex).setRoughnessFactor(0.8);
  const paint = doc.createMaterial('paint').setBaseColorFactor([0.9, 0.2, 0.1, 1]);
  const { P, N, U, I } = boxData(0.5);
  const acc = (arr, type) => doc.createAccessor().setArray(arr).setType(type).setBuffer(buf);
  const scene = doc.createScene('sample');
  const root = doc.createNode('sample-root');
  scene.addChild(root);
  // six separate copies of the same crate (an exporter often writes them like this): instancing should merge them
  for (let i = 0; i < 6; i++) {
    const prim = doc.createPrimitive().setMaterial(wood).setIndices(acc(I.slice(), 'SCALAR'))
      .setAttribute('POSITION', acc(P.slice(), 'VEC3')).setAttribute('NORMAL', acc(N.slice(), 'VEC3'))
      .setAttribute('TEXCOORD_0', acc(U.slice(), 'VEC2'));
    const mesh = doc.createMesh('crate-' + i).addPrimitive(prim);
    root.addChild(doc.createNode('crate-' + i).setMesh(mesh).setTranslation([i * 1.2, 0.5, 0]));
  }
  // a named part with its own plain material: names must survive the default (no --merge) run
  const basePrim = doc.createPrimitive().setMaterial(paint).setIndices(acc(I.slice(), 'SCALAR'))
    .setAttribute('POSITION', acc(P.map((v) => v * 4), 'VEC3')).setAttribute('NORMAL', acc(N.slice(), 'VEC3'))
    .setAttribute('TEXCOORD_0', acc(U.slice(), 'VEC2'));
  root.addChild(doc.createNode('base').setMesh(doc.createMesh('base').addPrimitive(basePrim)));
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  await io.write(file, doc);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toyz-models-'));
const src = path.join(dir, 'sample-crate.glb');
await makeSample(src);

console.log('# pipeline');
const r = await optimizeModel(src);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const out = await io.readBinary(r.glb);
const used = out.getRoot().listExtensionsUsed().map((e) => e.extensionName);
console.log(`  ${(r.inBytes / 1024).toFixed(0)} KB -> ${(r.glb.byteLength / 1024).toFixed(1)} KB; extensions: ${used.join(', ')}`);
console.log(`  before ${JSON.stringify(r.before)}\n  after  ${JSON.stringify(r.after)}`);
ok(r.glb.byteLength < r.inBytes / 4, 'output at least 4x smaller than the input');
ok(used.includes('EXT_meshopt_compression'), 'geometry is meshopt-compressed');
ok(used.includes('EXT_texture_webp'), 'textures are WebP');
ok(used.includes('EXT_mesh_gpu_instancing'), 'the six identical crates became one instanced mesh');
ok(r.after.texturePx > 0 && r.after.texturePx <= BUDGET.texturePx, `texture resized to <= ${BUDGET.texturePx} px (got ${r.after.texturePx})`);
ok(r.after.triangles === r.before.triangles, `triangle count kept (${r.before.triangles} -> ${r.after.triangles})`);
const names = out.getRoot().listNodes().map((n) => n.getName());
ok(names.includes('base') && names.includes('sample-root'), 'named nodes kept without --merge: ' + names.join(','));

console.log('# --merge');
const m = await optimizeModel(src, { merge: true });
ok(m.after.meshes < r.after.meshes || m.after.nodes < r.after.nodes, `merge reduces meshes / nodes (${r.after.meshes}/${r.after.nodes} -> ${m.after.meshes}/${m.after.nodes})`);

console.log('# three.js GLTFLoader decodes it');
const loader = new GLTFLoader().setMeshoptDecoder(ThreeMeshoptDecoder);
// node has no image decoder: decode a copy without the texture (the browser test covers textures)
const { MeshoptEncoder } = await import('meshoptimizer');
await MeshoptEncoder.ready;
const noTex = await io.readBinary(r.glb);
for (const t of noTex.getRoot().listTextures()) t.dispose();
const glbNoTex = await new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }).writeBinary(noTex);
const ab = glbNoTex.buffer.slice(glbNoTex.byteOffset, glbNoTex.byteOffset + glbNoTex.byteLength);
const gltf = await loader.parseAsync(ab, '');
let tris = 0, instanced = 0, named = false;
gltf.scene.traverse((o) => {
  if (o.isMesh) {
    const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    tris += n * (o.isInstancedMesh ? o.count : 1);
    if (o.isInstancedMesh) instanced += o.count;
  }
  if (o.name === 'base') named = true;
});
ok(tris === r.before.triangles, `decoded triangles match the source (${tris} / ${r.before.triangles})`);
ok(instanced === 6, `six crate instances (${instanced})`);
ok(named, 'node "base" found by name after loading');
const box = new THREE.Box3().setFromObject(gltf.scene);
// base spans x -2..2, the crates 0..6 +- 0.5: -2 .. 6.5
ok(Math.abs(box.max.x - box.min.x - 8.5) < 0.05, `layout kept: width ${(box.max.x - box.min.x).toFixed(2)} (expected 8.50)`);

// --out <dir>: keep the optimised sample (browser checks load it from <dir>/sample-crate.glb)
const outAt = process.argv.indexOf('--out');
if (outAt > 0 && process.argv[outAt + 1]) {
  fs.mkdirSync(process.argv[outAt + 1], { recursive: true });
  fs.writeFileSync(path.join(process.argv[outAt + 1], 'sample-crate.glb'), r.glb);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(fail ? `\n${fail} FAILURE(S), ${pass} passed` : `\nALL PASSED — ${pass} checks`);
process.exit(fail ? 1 : 0);
