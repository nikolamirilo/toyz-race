#!/usr/bin/env node
// Toyz Race — 3D model pipeline: Blender exports in models/ -> optimised .glb files in public/models/.
//
//   npm run models                 every models/*.glb / *.gltf
//   npm run models -- car-pip      only models/car-pip.glb (or .gltf)
//   npm run models -- --merge prop-cone
//                                  also merge meshes / flatten the hierarchy (static props only: names are lost)
//   npm run models -- --check      optimise in memory, report, write nothing; exit 1 if a model is over budget
//
// What it does to each file (glTF-Transform):
//   dedup -> instance (repeated meshes become one GPU-instanced mesh) -> palette (plain-colour materials share
//   one texture) -> [--merge: flatten + join] -> weld -> resample animations -> prune unused data ->
//   textures to WebP, at most 1024 px -> meshopt geometry compression (EXT_meshopt_compression).
// The game decodes meshopt with three.js's built-in decoder and WebP natively; no extra files to host.
// See docs/MODELS.md for the Blender side (scale, axes, naming, budgets).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup, instance, palette, flatten, join, weld, resample, prune, textureCompress, meshopt,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_DIR = path.join(ROOT, 'models');
export const OUT_DIR = path.join(ROOT, 'public', 'models');

/** Per-model limits: over these, --check fails and a normal run warns. */
export const BUDGET = {
  bytes: 400 * 1024,   // one model download
  triangles: 20000,    // a car or a big prop; scenery pieces should be far below
  texturePx: 1024,     // longest texture side after the pipeline
};

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

let ioPromise = null;
async function getIO() {
  if (!ioPromise) {
    ioPromise = (async () => {
      await MeshoptEncoder.ready;
      await MeshoptDecoder.ready;
      return new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    })();
  }
  return ioPromise;
}

function stats(doc) {
  const root = doc.getRoot();
  // triangles as drawn: a mesh used by several nodes, or GPU-instanced, counts once per copy
  const meshTris = (mesh) => {
    let n = 0;
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES only
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      n += idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0;
    }
    return n;
  };
  let triangles = 0;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const inst = node.getExtension('EXT_mesh_gpu_instancing');
    const attr = inst && inst.listAttributes ? inst.listAttributes()[0] : null;
    triangles += meshTris(mesh) * (attr ? attr.getCount() : 1);
  }
  let texturePx = 0;
  for (const tex of root.listTextures()) {
    const size = tex.getSize();
    if (size) texturePx = Math.max(texturePx, size[0], size[1]);
  }
  return {
    meshes: root.listMeshes().length,
    nodes: root.listNodes().length,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    animations: root.listAnimations().length,
    triangles: Math.round(triangles),
    texturePx,
  };
}

/**
 * Optimise one model.
 * @param {string} inPath   .glb or .gltf
 * @param {{ merge?: boolean, maxTexture?: number, verbose?: boolean }} [opts]
 * @returns {Promise<{ glb: Uint8Array, before: object, after: object, inBytes: number }>}
 */
export async function optimizeModel(inPath, opts = {}) {
  const io = await getIO();
  const maxTex = opts.maxTexture || BUDGET.texturePx;
  const doc = await io.read(inPath);
  doc.setLogger(new Logger(opts.verbose ? Logger.Verbosity.INFO : Logger.Verbosity.WARN));
  const before = stats(doc);
  const inBytes = inPath.endsWith('.glb')
    ? fs.statSync(inPath).size
    : (await io.writeBinary(doc)).byteLength; // .gltf + side files: measure them as one .glb

  const steps = [dedup(), instance({ min: 3 }), palette({ min: 3 })];
  if (opts.merge) steps.push(flatten(), join());
  steps.push(
    weld(),
    resample(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxTex, maxTex] }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await doc.transform(...steps);
  const after = stats(doc);
  const glb = await io.writeBinary(doc);
  return { glb, before, after, inBytes };
}

function overBudget(r) {
  const out = [];
  if (r.glb.byteLength > BUDGET.bytes) out.push(`${kb(r.glb.byteLength)} > ${kb(BUDGET.bytes)}`);
  if (r.after.triangles > BUDGET.triangles) out.push(`${r.after.triangles} triangles > ${BUDGET.triangles}`);
  if (r.after.texturePx > BUDGET.texturePx) out.push(`${r.after.texturePx} px texture > ${BUDGET.texturePx}`);
  return out;
}

const kb = (n) => (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';

async function main(argv) {
  const check = argv.includes('--check');
  const merge = argv.includes('--merge');
  const wanted = argv.filter((a) => !a.startsWith('--'));
  if (!fs.existsSync(SRC_DIR)) {
    console.log(`No ${path.relative(ROOT, SRC_DIR)}/ folder: nothing to do. Put Blender exports (.glb) there.`);
    return 0;
  }
  const files = fs.readdirSync(SRC_DIR)
    .filter((f) => /\.(glb|gltf)$/i.test(f))
    .filter((f) => !wanted.length || wanted.includes(f.replace(/\.(glb|gltf)$/i, '')));
  if (!files.length) {
    console.log(wanted.length ? `No model named ${wanted.join(', ')} in models/.` : 'models/ has no .glb / .gltf files.');
    return wanted.length ? 1 : 0;
  }
  if (!check) fs.mkdirSync(OUT_DIR, { recursive: true });
  let failed = 0;
  for (const f of files) {
    const name = f.replace(/\.(glb|gltf)$/i, '');
    if (!NAME.test(name)) {
      console.log(`  ✗ ${f}: rename to lower-case-with-dashes (it becomes the URL and the name used in code)`);
      failed++;
      continue;
    }
    try {
      const r = await optimizeModel(path.join(SRC_DIR, f), { merge });
      const over = overBudget(r);
      const line = `${name}: ${kb(r.inBytes)} -> ${kb(r.glb.byteLength)}, ${r.after.triangles} tris, `
        + `${r.after.meshes} meshes, ${r.after.materials} materials, ${r.after.textures} textures`
        + (r.after.texturePx ? ` (max ${r.after.texturePx} px)` : '')
        + (r.after.animations ? `, ${r.after.animations} animations` : '');
      if (!check) fs.writeFileSync(path.join(OUT_DIR, name + '.glb'), r.glb);
      if (over.length) {
        console.log(`  ! ${line}  OVER BUDGET: ${over.join(', ')}`);
        if (check) failed++;
      } else console.log(`  ✓ ${line}`);
    } catch (e) {
      console.log(`  ✗ ${f}: ${e && e.message ? e.message : e}`);
      failed++;
    }
  }
  if (!check) console.log(`\n  written to ${path.relative(ROOT, OUT_DIR)}/ (served at models/<name>.glb)`);
  return failed ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
