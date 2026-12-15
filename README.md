# Toyz Race

A 3D arcade racer for the browser with toy RC cars. You race tiny cars through giant everyday places: a bedroom,
a kitchen, a garden, a beach, a snowy yard and a toy shop at night. It installs as an app (PWA), plays offline in
single player, and has online multiplayer for up to 8 people per room.

Everything in the game is procedural. Textures are drawn on canvas, sounds and music are synthesised with WebAudio,
and the cars and tracks are built in code, so the game needs nothing from the network after the first load.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Multiplayer](#multiplayer)
- [Deployment](#deployment)
- [Controls](#controls)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Further documentation](#further-documentation)

## Features

- **6 tracks**: Bedtime Bash, Breakfast Blitz, Buttercup Backyard, Sandcastle Sunset, Frosty Flurry and
  Midnight Megamart. Each has alternate routes, jump ramps, boost pads, surfaces like sand, ice and mud, and props
  you can knock around.
- **16 cars** in three classes (Rookie, Amateur, Pro). Every car has a signature power and unlockable paint jobs.
- **5 modes**: Single Race, Championship, Time Trial (with ghost replays), Elimination and Stunt Park.
- **14 items**, such as Fizz Rocket, Goo Blob, Bubble Shield and Paper Glider. There is also a style meter you fill
  with drifts and stunts.
- **AI opponents** at several difficulty levels, up to 12 cars per race.
- **Input**: keyboard, gamepad, and on-screen touch controls on phones and tablets.
- **Installable PWA** with offline play and background updates that never interrupt a race.
- **Online multiplayer** (optional build): host a room, share a 4-letter code or a link, and empty grid slots fill
  with bots.

## Architecture

The app is two separately deployed parts: a static web app and a small WebSocket relay. There is no backend with
game logic, no database and no accounts. Progress and settings are kept in the browser's `localStorage`.

```
┌──────────────────────── Player's device (browser / installed PWA) ────────────────────────┐
│                                                                                            │
│   React UI + three.js game (all game logic runs here)                                      │
│        │                                   │                                               │
│   Service worker (Workbox)            WebSocket client (src/net)                           │
│   caches the whole game → offline     multiplayer builds only                              │
└────────┼───────────────────────────────────┼───────────────────────────────────────────────┘
         │ HTTPS (first load + updates)       │ WSS  /mp?host=1  or  /mp?join=ABCD
         ▼                                    ▼
┌──────────────────────┐          ┌──────────────────────────────────────────────────┐
│ Vercel               │          │ Cloudflare  (Worker: toyz-race-relay)            │
│ static Vite build    │          │                                                  │
│ (index.html, JS,     │          │  Worker: stateless router                        │
│  sw.js, manifest)    │          │    reads ?host / ?join and picks the room        │
│                      │          │        │                                         │
│ no server code       │          │        ▼                                         │
│                      │          │  Durable Object "Room": one per 4-letter code    │
│                      │          │    holds the room's sockets, the player list     │
│                      │          │    and a small room state (settings, locked)     │
└──────────────────────┘          └──────────────────────────────────────────────────┘
```

### Web app (Vercel)

- Vite builds the game into static files. Vercel only serves them.
- The multiplayer settings (`VITE_MULTIPLAYER`, `VITE_RELAY_URL`) are read **at build time**, so changing them needs
  a redeploy.
- The service worker precaches the whole build. A new version downloads in the background and takes over on the
  next launch, never in the middle of a race.

### Relay (Cloudflare Worker + Durable Objects)

The relay exists because Vercel cannot keep WebSocket connections open. It knows nothing about the game: it manages
rooms and forwards messages.

1. The client opens `wss://<relay>/mp?host=1` (create a room) or `wss://<relay>/mp?join=ABCD` (join one).
2. The **Worker** reads the query string before accepting the connection. To host, it draws a free room code; to
   join, it checks the code. It then hands the connection to that room's Durable Object.
3. The **Room** Durable Object keeps every socket in the room. It uses the WebSocket Hibernation API, so an idle
   room costs nothing. Rules: at most 8 players, the first player is the host, a room locked for a running race
   refuses new joins, and the room closes when the host leaves.

The wire protocol is JSON text frames, typed in [`src/types/relay-protocol.d.ts`](src/types/relay-protocol.d.ts):

| Direction | Frames |
| --- | --- |
| Client → relay | `host`, `join`, `meta`, `room`, `msg`, `kick`, `ping`, `leave` |
| Relay → client | `welcome`, `peers`, `room`, `msg`, `pong`, `error`, `closed` |

Game traffic travels inside `msg` frames, which the relay forwards to everyone else in the room (or to one player)
without reading them.

### How a multiplayer race runs

```
Host's browser ──────┐                           ┌────── Other players' browsers
 drives own car,     │  msg (snapshots, events)  │  drive own car,
 runs bots, items,   ├──────► Room DO ◄──────────┤  show everything else
 laps, positions     │      (forwards only)      │  from host snapshots,
                     │  ◄── own car's state ─────┤  send own car's state
```

- **Each player's own car** is simulated on their own device, so steering has no input lag.
- **The host's browser acts as the game server.** It runs the bots, items, laps, positions and the finish, and sends
  snapshots and events to the others.
- **Other cars** are drawn by smoothing between snapshots from the network.
- When an effect hits another human's car (a rocket, a boost), the host sends it to that player, whose game applies
  it to their own car.

Details: [docs/CONTRACT-NET.md](docs/CONTRACT-NET.md).

## Tech stack

| Area | Technology |
| --- | --- |
| Build and dev server | [Vite](https://vitejs.dev) 5 |
| 3D rendering | [three.js](https://threejs.org) `WebGPURenderer` (WebGPU, falls back to WebGL 2), TSL post-processing |
| UI | React 18 (menus, HUD, overlays, touch controls) |
| Audio | WebAudio synthesis, no audio files |
| Offline / install | `vite-plugin-pwa` (Workbox `generateSW`) |
| Language | JavaScript with JSDoc types, checked by TypeScript (`checkJs`); new files may be `.ts` |
| Multiplayer relay (hosted) | Cloudflare Workers + Durable Objects (`cloud/`) |
| Multiplayer relay (LAN / dev) | Node + [`ws`](https://github.com/websockets/ws) (`server/`) |
| 3D models (optional) | Blender → glTF → `glTF-Transform` + `meshoptimizer` |

Car physics are written by hand (`src/cars/`) and tuned for arcade feel. No physics engine is used.

## Getting started

Requirements: **Node.js 22** or newer and npm.

```bash
npm install
```

Single player:

```bash
npm run dev
```

With multiplayer (the relay runs inside the dev server, so other devices on your Wi-Fi can join):

```bash
npm run dev:mp
```

Open http://localhost:5173. The dev server also listens on your local network address, so you can open the game
on a phone on the same Wi-Fi.

Useful URL options:

- `?renderer=webgl` forces the WebGL 2 renderer (also `localStorage['toyzrace.renderer'] = 'webgl'`).
- `?join=ABCD` opens the game and joins room `ABCD` (multiplayer builds only).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 5173, single player |
| `npm run dev:mp` | Dev server with multiplayer and the LAN relay |
| `npm run build` | Type-check, then build single player into `dist/` |
| `npm run build:mp` | Type-check, then build with multiplayer |
| `npm run preview` / `preview:mp` | Serve the built `dist/` with Vite |
| `npm run serve` / `serve:mp` | Serve `dist/` (plus the LAN relay with `:mp`) with `server/standalone.js` |
| `npm run typecheck` | Run `tsc` over `src/` (browser) and `server/` + `vite.config.js` (node) |
| `npm run relay:dev` | Run the Cloudflare relay locally (`wrangler dev`) |
| `npm run relay:deploy` | Deploy the Cloudflare relay |
| `npm run cloud:dev:full` / `cloud:deploy:full` | Build the game and run/deploy it together with the relay on one Worker |
| `npm run models` / `models:check` | Optimise Blender exports in `models/` into `public/models/` |
| `npm run icons` | Regenerate the PWA icons |

## Multiplayer

### The build flag

Multiplayer is **off by default** and is turned on at build time with `VITE_MULTIPLAYER=1` (the `:mp` scripts set
it). With the flag off, the WebSocket client, lobby screens and relay endpoints are removed from the bundle, not
just hidden.

The flag must match between building and serving: a `build:mp` bundle needs a relay to talk to.

### Where the relay runs

Both relays speak the same protocol, so one client build works with either.

| | LAN | Hosted |
| --- | --- | --- |
| Code | `server/relay.js` (Node, `ws`) | `cloud/src/worker.js` (Worker + one Durable Object per room) |
| Runs with | `npm run dev:mp`, `preview:mp` or `serve:mp`, on the same port as the game | Cloudflare, separate from the game |
| Reach | Same network | Anyone on the internet |
| Page | http | https (needed for screen wake lock on phones) |

The client connects to `VITE_RELAY_URL` if it is set, otherwise to the page's own origin.

## Deployment

Production is the game on **Vercel** and the relay on **Cloudflare**.

### 1. Relay on Cloudflare

From the dashboard: **Workers & Pages → Create application → Import a repository**, pick this repo, set the root
directory to `cloud` and the deploy command to `npx wrangler deploy`. The Worker name must be `toyz-race-relay`
(as in `cloud/wrangler.jsonc`). Every push to `main` that touches `cloud/` redeploys it.

Or from the command line:

```bash
npm install --prefix cloud
```

```bash
npx --prefix cloud wrangler login
```

```bash
npm run relay:deploy
```

Opening the Worker URL should show "Toyz Race multiplayer relay".

### 2. Game on Vercel

Vercel builds the repo as a Vite project. In **Settings → Environment Variables** add:

| Name | Value |
| --- | --- |
| `VITE_MULTIPLAYER` | `1` |
| `VITE_RELAY_URL` | The Worker URL, e.g. `https://toyz-race-relay.<subdomain>.workers.dev` |

Then redeploy, because Vite reads these values at build time.

### Other setups

- **Everything on Cloudflare:** `cloud/wrangler.full.jsonc` serves the built game and the relay from one Worker
  (`npm run cloud:deploy:full`).
- **Self-hosted:** `npm run build:mp` and then `npm run serve:mp` serve the game and the relay from one Node process.

### Limits

- 8 players per room (up to 12 cars with bots), 512 KB per message.
- The Cloudflare Workers Free plan allows 100,000 Durable Object requests a day. That is roughly 2.4 hours of
  8-player racing a day across all rooms; past it, multiplayer stops until 00:00 UTC. The Workers Paid plan
  ($5/month) lifts the limit.
- A room lives in one Cloudflare location near the player who created it. Players far from it get more latency.
- If the host disconnects, the room closes for everyone.

More detail: [cloud/README.md](cloud/README.md).

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate / brake and reverse | `W` / `S` or `↑` / `↓` | Gas / brake buttons |
| Steer | `A` / `D` or `←` / `→` | Left / right buttons |
| Handbrake / drift | `Shift` or `B` | Drift button |
| Use item | `Space`, `X` or `Ctrl` | Item button |
| Special power (full style meter) | `E`, `F` or `Enter` | Special button |
| Change camera | `C` | |
| Reset car onto the track | `R` | |
| Pause | `Esc` or `P` | |
| Mute | `M` | |

A connected gamepad also works for driving.

## Project structure

```
├── index.html               page shell
├── src/
│   ├── main.js              ties everything together: game state, main loop, race wiring, lobby
│   ├── flags.js             build-time flags (MULTIPLAYER, app version)
│   ├── core/                renderer and post-processing, camera, input, adaptive resolution, frame-rate limit,
│   │                        skid marks, trails, ghosts, saved progress, glTF model loading
│   ├── tracks/              the six tracks and the track builder (road, branches, ramps, surfaces)
│   ├── cars/                car definitions, arcade physics, AI drivers, collisions, car meshes
│   ├── race/                race rules: laps, positions, modes, items, weapons, powers, stunts,
│   │                        plus multiplayer sync (net.js, puppet.js)
│   ├── ui/                  React UI (menus, HUD, overlays, touch controls) and a headless fallback
│   ├── audio/               synthesised sound effects and music
│   ├── net/                 multiplayer WebSocket client
│   ├── pwa/                 service worker registration and update notices
│   └── types/               shared type contracts and the relay protocol
├── server/                  LAN relay (relay.js) and standalone server for dist/ (standalone.js)
├── cloud/                   hosted relay: Cloudflare Worker + Durable Objects
├── public/                  icons, web manifest, screenshots
├── models/                  Blender glTF sources (optimised into public/models/)
├── scripts/                 icon and model pipelines, logo renders
└── docs/                    module contracts and platform notes
```

`main.js` is the only file that knows about every module. The others talk to each other through the contracts in
`docs/CONTRACT*.md` and `src/types/contracts.d.ts`.

## Testing

Tests are plain Node scripts; files starting with `_` are tests and scratch files and are not type-checked.

```bash
npm run typecheck
```

```bash
node src/race/_test.mjs
```

```bash
node src/race/_items_test.mjs
```

```bash
node src/race/_nettest.mjs
```

```bash
node src/cars/_verify.mjs
```

```bash
node src/tracks/_verify.mjs
```

```bash
node server/_test.mjs
```

```bash
node scripts/_models_test.mjs
```

To check the Cloudflare relay, start it with `npm run relay:dev` and then run:

```bash
npm --prefix cloud run check
```

## Further documentation

| Document | Covers |
| --- | --- |
| [docs/PLATFORM.md](docs/PLATFORM.md) | TypeScript setup, the WebGPU renderer, hosting, physics choices |
| [docs/CONTRACT.md](docs/CONTRACT.md) | Module interfaces: tracks, cars, race, UI, audio, PWA |
| [docs/CONTRACT-FEEL.md](docs/CONTRACT-FEEL.md) | Game feel: drifting, boosts, modes, camera and effects |
| [docs/CONTRACT-NET.md](docs/CONTRACT-NET.md) | Multiplayer model and messages |
| [docs/MODELS.md](docs/MODELS.md) | Blender → glTF model pipeline, scale and budgets |
| [cloud/README.md](cloud/README.md) | Deploying and running the Cloudflare relay |
| [docs/DATABASE.md](docs/DATABASE.md) | Proposal, not built yet: PostgreSQL, leaderboards, match history, cloud save |
