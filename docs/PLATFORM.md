# Toyz Race — platform

What the game is built on, and the rules each layer brings. Short on purpose; each part links to its own doc.

## TypeScript (gradual)

- Every build runs `npm run typecheck` first: `tsc` over `src/` (browser, `tsconfig.json`) and over `server/` +
  `vite.config.js` (node, `tsconfig.node.json`). `checkJs` is on, `strict` is off, so plain JS keeps working.
- The module contracts that used to live only in `docs/CONTRACT*.md` are types now:
  `src/types/contracts.d.ts` (race options and deps, controls, standings, net) and
  `src/types/relay-protocol.d.ts` (every relay frame). Annotate with JSDoc (`/** @param {RaceOptions} opts */`).
- New files can be `.ts` straight away (`src/core/input.ts`, `src/core/models.ts`); Vite and Node 22 both run them.
  Convert old files one at a time, when you are working in them anyway.
- Files starting with `_` (tests, scratch) are not type-checked.

## Rendering: three.js WebGPURenderer

- `three` resolves to `three/webgpu` (alias in `vite.config.js`). The renderer uses WebGPU where the browser has it
  and WebGL 2 everywhere else. `?renderer=webgl` (or `localStorage['toyzrace.renderer'] = 'webgl'`) forces WebGL 2.
- Post-processing (bloom, speed blur, grade, vignette) is TSL node code in `src/core/graphics.js`, built on
  `RenderPipeline`. Write new effects as TSL nodes; the old `ShaderMaterial` / `EffectComposer` style does not run here.
- Do not rely on compute shaders or storage buffers: the WebGL 2 fallback cannot run them.
- Points draw 1 px under WebGPU. Sized particles are instanced sprites with `PointsNodeMaterial`
  (`src/race/particles.js`, snow in `src/tracks/snow.js`).
- Car thumbnails need synchronous pixel readback, so `src/core/carthumbs.js` keeps a small `WebGLRenderer`
  (import from `three-webgl`) and is loaded lazily, after the first frame.

## 3D models

Blender → glTF → `npm run models` → `public/models/*.glb` → `placeModel()`. Scale, axes, budgets and usage:
[MODELS.md](./MODELS.md).

## Multiplayer hosting

| | LAN | Hosted |
| --- | --- | --- |
| Run | `npm run dev` / `npm run serve` | relay on Cloudflare (`cloud/`), game on Vercel with `VITE_RELAY_URL` |
| Code | `server/relay.js` (Node, `ws`) | `cloud/src/worker.js` (Cloudflare Worker + one Durable Object per room) |
| Reach | same Wi-Fi | anyone on the internet |
| Page | http | https (needed for phone tilt and wake lock) |

Both speak one protocol; one client build talks to either. Details: [cloud/README.md](../cloud/README.md),
[CONTRACT-NET.md](./CONTRACT-NET.md).

## Physics

Car physics stay hand-written (`src/cars/`). They are tuned for feel, and a general physics engine would fight that.
Add a library such as Rapier only for things that should tumble: loose props, crashes.
