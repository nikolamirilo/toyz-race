# Toyz Race — 3D models (glTF pipeline)

Everything in the game is still built in code. This pipeline is the way in for hand-made models: you model in
Blender, export glTF, and one command makes a small, compressed file the game loads.

```
models/<name>.glb          your Blender export (source, committed)
        │  npm run models
        ▼
public/models/<name>.glb   optimised: meshopt geometry, WebP textures ≤ 1024 px, instancing (committed, served)
        │  src/core/models.ts
        ▼
placeModel(parent, '<name>', { position, rotationY, scale })   in a track / car / UI builder
```

Everything stays original: model it yourselves, no downloaded or ripped assets, no designs from existing games.

## 1. Blender export

- **Scale:** 1 Blender metre = 1 game unit. A car is about 1.5 wide × 1.0–1.7 tall × 2.5 long. Model at that size
  and keep the object scale at 1 (Object ▸ Apply ▸ All Transforms before export).
- **Axes:** leave the glTF exporter's **+Y Up** on. The model's front points along **+Z** in the game, which is
  **−Y** in Blender (Blender's front view looks along +Y; turn the model so its nose points toward the viewer).
- **Origin:** at the bottom centre (where it touches the ground), so `position` puts it on the road.
- **Export:** File ▸ Export ▸ glTF 2.0, format **glTF Binary (.glb)**. Include: selected objects; Mesh: Apply
  Modifiers, UVs, Normals; Materials: Export; Compression: **off** (the pipeline compresses, and compressing twice
  makes files bigger). Animation on only if the model has some.
- **Materials:** Principled BSDF only (base colour, roughness, metallic, normal map, emission). Plain colours are
  fine and cheap: the pipeline packs them into one small palette texture. Textures: PNG or JPEG, power of two;
  anything above 1024 px is scaled down.
- **Names:** the file name is the model's name in code: lower-case-with-dashes (`car-pip-squeak.glb`,
  `prop-flower-pot.glb`). Name the parts code needs to find (`wheel-fl`, `wheel-fr`, `wheel-rl`, `wheel-rr`, `lid`,
  …); everything else can keep Blender's names.

## 2. Optimise

```bash
npm run models                      # every file in models/
npm run models -- prop-flower-pot   # one model
npm run models -- --merge prop-flower-pot   # also merge meshes: fastest to draw, but part names are lost
npm run models:check                # report only, exit 1 if a model is over budget (CI)
```

The report shows size before → after, triangles as drawn (instances counted), meshes, materials and textures.
Run it on Blender exports, not on files that already went through it. Re-encoding WebP makes them bigger.

**Budgets** (in `scripts/models.mjs`; a normal run warns, `models:check` fails):

| | limit | why |
|---|---|---|
| file | 400 KB | the whole game is ~0.5 MB gzipped; a phone on mobile data feels every MB |
| triangles | 20 000 | a car; scenery pieces should be a few hundred to a few thousand |
| texture | 1024 px | GPU memory on phones (WebP is decoded to full size on the GPU) |

Draw calls matter more than triangles: 60 fps with 8 cars on a phone is the target. Repeat a prop with the same
model (the pipeline instances copies inside one file, and clones share geometry and materials), and prefer one
material per model.

## 3. Use it in the game

```ts
import { placeModel, preloadModels } from '../core/models.ts';

// in a builder (sync): an empty group now, the model drops in when loaded
placeModel(ctx.group, 'prop-flower-pot', { position: { x: 12, y: 0, z: -40 }, rotationY: Math.PI / 2, scale: 1.2 });

// before a race (async): have them ready so nothing pops in
await preloadModels(['prop-flower-pot', 'car-pip-squeak']);
```

Also `createModel(name)` (a sync clone once loaded, else `null`), `isModelLoaded(name)` and
`modelAnimations(name)` (clips for a `THREE.AnimationMixer`). A missing file logs a warning and leaves the holder
empty, so a typo never breaks a track. Meshes cast and receive shadows unless `shadows: false`.

Models are precached by the service worker like the rest of the game (`*.glb`, `*.webp` are in its glob), so
they work offline after the first visit.

Until the game places a model itself, the loader is a lazy chunk; in the browser console:
`(await __game.loadModels()).placeModel(__game.scene, 'name', { position: __game.game.race.player.pos })`.

## 4. Why these formats

- **Meshopt** (`EXT_meshopt_compression`) for geometry: typically 3–5× smaller, and three.js ships the decoder
  inline (no wasm or worker files to host). Draco compresses a bit more, but needs extra decoder files.
- **WebP** for textures: encoded by `sharp` from npm, decoded natively by every current browser. KTX2/Basis
  would also save GPU memory, but its encoder is a native tool (`toktx`) that npm can't install, and its
  transcoder adds ~700 KB to every player's download. Worth revisiting if textures become the bottleneck.

## 5. Tests

`node scripts/_models_test.mjs` builds a sample model in code, runs the pipeline and decodes the result with
three.js's GLTFLoader (meshopt, instancing, node names, layout, texture size).
