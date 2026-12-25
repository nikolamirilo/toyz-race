# Toyz Race

A 3D arcade racer for the browser with toy RC cars. You race tiny cars through giant everyday places: a bedroom,
a kitchen, a garden, a beach, a snowy yard, a toy shop at night, a desert bazaar, a blocky valley, a moon and a
pine forest. It installs as an app (PWA), plays offline in
single player, and has online multiplayer for up to 8 people per room. With a database it adds player names,
leaderboards, match history and a garage paid for with oil drops, the game's currency.

Everything in the game is procedural. Textures are drawn on canvas, sounds and music are synthesised with WebAudio,
and the cars and tracks are built in code, so the game needs nothing from the network after the first load.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Multiplayer](#multiplayer)
- [Online features](#online-features)
- [Deployment](#deployment)
- [Controls](#controls)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Further documentation](#further-documentation)

## Features

- **10 tracks**: Bedtime Bash, Breakfast Blitz, Buttercup Backyard, Sandcastle Sunset, Frosty Flurry,
  Midnight Megamart, Sunbaked Bazaar, Blocky Valley, Stardust Circuit and Whispering Woods. Each has alternate routes, jump ramps, boost pads, surfaces like sand, ice and mud, and props
  you can knock around.
- **16 cars** in three classes (Rookie, Amateur, Pro). Every car has a signature power and unlockable paint jobs.
- **4 modes**: Single Race, Championship, Time Trial (with ghost replays) and Elimination.
- **14 items**, such as Fizz Rocket, Goo Blob, Bubble Shield and Paper Glider. There is also a style meter you fill
  with drifts and stunts.
- **Race moments**: a ticker of who hit whom, slow motion on a photo finish, a short replay of the race's best moment
  (an ultimate that hits several cars, a photo finish, a multi-hit, a long trick combo), and results with a podium,
  the player's race stats and, online, the XP, challenges, oil drops and rank the race earned.
- **AI opponents** at several difficulty levels, up to 12 cars per race.
- **Input**: keyboard, gamepad, and on-screen touch controls on phones and tablets.
- **Installable PWA** with offline play and background updates that never interrupt a race.
- **Online multiplayer** (optional build): host a room, share a 4-letter code or a link, and empty grid slots fill
  with bots.
- **Online features** (optional build, needs PostgreSQL):
  - a unique player name, chosen at the first start, with no email. A password is optional: with one, the player
    signs in on any device with the name and the password;
  - the ten fastest Time Trial laps on every track, with a car-class filter, and any lap on a board can be raced as
    a ghost;
  - **oil drops**, earned mostly in multiplayer races and on the leaderboards, and a little in single player;
  - a **garage** where drops buy paint, parts that change the car's stats (engine, turbo or nitro, spoiler, wheels)
    and another car's signature power;
  - a multiplayer match history, and progress saved on the server so it follows the player to another device.

## Architecture

Production runs on **Coolify**: one Node process (`server/standalone.js`) serves the built game, the multiplayer
relay and the online API, on one address. PostgreSQL is a separate Coolify database. All game logic runs in the
browser; the server only serves files, passes multiplayer messages between players, and keeps the online data.

```
┌──────────────────────── Player's device (browser / installed PWA) ────────────────────────┐
│                                                                                            │
│   React UI + three.js game (all game logic runs here)                                      │
│        │                         │                                │                        │
│   Service worker (Workbox)   WebSocket client (src/net)      Online client (src/online)    │
│   caches the whole game      multiplayer builds only         online builds only            │
└────────┼─────────────────────────┼────────────────────────────────┼────────────────────────┘
         │ HTTPS                   │ WSS /mp                        │ HTTPS /api
         ▼                         ▼                                ▼
┌──────────────────────────────── Coolify ──────────────────────────────────────────────────┐
│  Node server: server/standalone.js  (npm run serve:mp)                                     │
│                                                                                            │
│   static files from dist/     relay: server/relay.js         API: server/api.js            │
│   (index.html, JS, sw-*.js)   rooms in memory, forwards      profiles, leaderboards,       │
│                               messages, saves race results   drops, garage, history,       │
│                               through the API                cloud save                    │
│                                                                    │                       │
│                                                                    ▼                       │
│                                                         PostgreSQL (Coolify database)      │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

Without `DATABASE_URL` the server leaves out the API and the game runs on the browser's `localStorage` alone, as it
always has. A Cloudflare relay (`cloud/`) and a static host such as Vercel still work as an
[alternative setup](#other-setups), without the online features.

### The game

- Vite builds the game into static files.
- The build flags (`VITE_MULTIPLAYER`, `VITE_ONLINE`, `VITE_RELAY_URL`) are read **at build time**, so changing them
  needs a rebuild.
- The service worker precaches the whole build. A new version downloads in the background and takes over on the
  next launch, never in the middle of a race. It never answers `/api` or `/mp`.

### The relay

The relay knows almost nothing about the game: it manages rooms and forwards messages.

1. The client opens `wss://<host>/mp` and sends `host` (create a room) or `join` with a 4-letter code.
2. The relay keeps every socket in the room. Rules: at most 8 players, the first player is the host, the room closes
   when the host leaves, and a player who joins during a race watches it as a spectator.
3. In online builds the client also sends its token. The relay then shows the profile's name, and when a race ends
   it saves the host's results to the match history and tells each player what the race paid.

The wire protocol is JSON text frames, typed in [`src/types/relay-protocol.d.ts`](src/types/relay-protocol.d.ts):

| Direction | Frames |
| --- | --- |
| Client → relay | `host`, `join`, `meta`, `room`, `msg`, `kick`, `result`, `ping`, `leave` |
| Relay → client | `welcome`, `peers`, `room`, `msg`, `reward`, `pong`, `error`, `closed` |

Game traffic travels inside `msg` frames, which the relay forwards to everyone else in the room (or to one player)
without reading them. `result` and `reward` are for the match history and oil drops; the Cloudflare relay ignores
them.

### How a multiplayer race runs

```
Host's browser ──────┐                           ┌────── Other players' browsers
 drives own car,     │  msg (snapshots, events)  │  drive own car,
 runs bots, items,   ├──────►  Relay  ◄──────────┤  show everything else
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
| Server, relay and API | Node + [`ws`](https://github.com/websockets/ws) (`server/`), on Coolify |
| Database (optional) | PostgreSQL, through [postgres.js](https://github.com/porsager/postgres); migrations in `server/migrations/` |
| Hosted relay (alternative) | Cloudflare Workers + Durable Objects (`cloud/`) |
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
| `npm run dev:online` / `build:online` / `preview:online` | The same with multiplayer and the online screens. The API needs `DATABASE_URL` |
| `npm run preview` / `preview:mp` | Serve the built `dist/` with Vite |
| `npm run serve` / `serve:mp` | Serve `dist/` (plus the relay with `:mp`) with `server/standalone.js`. With `DATABASE_URL` set it also serves the online API. This is what runs in production |
| `npm run test:api` | Test the name rules, the lap checks, the parts and the save merge and, with `TEST_DATABASE_URL`, the online API |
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

| | Node server (production) | Cloudflare (alternative) |
| --- | --- | --- |
| Code | `server/relay.js` (Node, `ws`) | `cloud/src/worker.js` (Worker + one Durable Object per room) |
| Runs with | `npm run serve:mp` on Coolify, and `dev:mp` / `preview:mp` on your machine, on the same port as the game | Cloudflare, separate from the game |
| Reach | Anyone who can reach the server (only your network when run locally) | Anyone on the internet |
| Match history and drops | Yes, with `DATABASE_URL` | No |
| Quick race, Ranked, track vote timer, host handover | Yes | No (the menu hides them) |
| Friends, invites and parties | Yes, with `DATABASE_URL` | No |
| XP and levels, daily challenges, seasons, the weekly event, Ranked ratings | Yes, with `DATABASE_URL` | No |

The client connects to `VITE_RELAY_URL` if it is set, otherwise to the page's own origin. Production leaves it unset.
Phones need the page on https for the screen wake lock.

## Online features

Player names, leaderboards, oil drops, the garage, match history and the cloud save are optional and off by default.
They need the Node server (`server/standalone.js`) and a PostgreSQL database.

| Switch | When it is read | What it does |
| --- | --- | --- |
| `VITE_ONLINE=1` | at build time | Puts the online screens and client code into the game |
| `DATABASE_URL=postgres://…` | when the server starts | The server offers the API under `/api` and brings the tables up to date |

```bash
npm run build:online
```

```bash
DATABASE_URL=postgres://user:password@127.0.0.1:5432/toyz npm run serve:mp
```

- **Name:** the game asks for one at the first start. It is unique, it is the player's name on the boards and in
  multiplayer, and it can be changed. A secret token kept on the device proves whose name it is; there is no email.
- **Password:** optional, added on the name screen, and offered once after a few races. A player who types their
  own name on another device is asked for it and gets the profile there: drops, garage and progress. A new password
  signs every other device out. Without a password, "Use on another device" makes a link that moves the profile.
- **Leaderboards:** every finished Time Trial lap is checked by the server against its ghost recording before it goes
  on a board. Laps driven offline wait on the device and are sent later. Time Trial uses the stock car, so parts do
  not change lap times.
- **Oil drops:** paid by the server for multiplayer races against at least one other person (most), leaderboard
  progress, and single-player races (a little, with a low daily cap). Amounts are in `src/online/rewards.js`.
- **Garage:** paint, engine stages, turbo or nitro, spoilers, wheels and another car's power, bought per car. Prices
  and effects are in `src/cars/tuning.js`. Parts count in every mode except Time Trial, multiplayer included.
- **Match history:** the relay saves every multiplayer race, and each player with a name finds theirs on the
  Multiplayer screen.
- **Career:** XP from every race and driver levels that unlock boost trail and flame colours, horns (H), nameplate
  frames and a gold ultimate banner; car mastery; three daily challenges with a 7-day streak; 8-week seasons with 30
  tiers; a weekly event (one track, one twist, its own board); and Ranked ratings with tiers. The Career tile on the
  main menu shows it all. Rules and numbers are in `src/online/career.js`.
- **Cloud save:** progress is merged with the server's copy at start and sent after every change.

Setup on Coolify, the schema, the API and how to moderate are in [docs/DATABASE.md](docs/DATABASE.md).

## Deployment

Production runs on **Coolify**: the game, the relay and the API in one Node process, and PostgreSQL as a Coolify
database.

### On Coolify

1. **Database:** add a PostgreSQL database to the project. Leave it off the public network.
2. **App:** add this repository as an application, built with Node 22, using the repo's scripts:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm run build:online` |
   | Start command | `npm run serve:mp` |
   | Port | `5173`, or set `PORT` |

   The start command must run the Node server. A static-site deploy serves neither `/mp` nor `/api`.
3. **Variables:**

   | Name | Value | Read |
   | --- | --- | --- |
   | `VITE_MULTIPLAYER` | `1` | at build time (`serve:mp` also sets it when the server starts) |
   | `VITE_ONLINE` | `1` | at build time |
   | `DATABASE_URL` | the database's internal URL | when the server starts |
   | `API_PROXY_HOPS` | optional, default `1`; `2` if Cloudflare sits in front of Coolify's proxy | when the server starts |
   | `NAME_BLOCKLIST` | optional, more names to refuse, separated by commas | when the server starts |

4. **Deploy.** The server creates and updates its tables itself and logs `Online API on /api - database ready`.
5. **Backups:** turn on scheduled backups for the database and send them to storage outside that server.

Run one instance only: rooms live in the relay's memory, so a second instance would split them, and a redeploy
closes the rooms that are open.

### Other setups

These work without the online features.

- **Relay on Cloudflare, game on a static host such as Vercel:** deploy the relay from `cloud/` (Worker name
  `toyz-race-relay`, see [cloud/README.md](cloud/README.md)), then build the game with `VITE_MULTIPLAYER=1` and
  `VITE_RELAY_URL` set to the Worker URL.
- **Everything on Cloudflare:** `cloud/wrangler.full.jsonc` serves the built game and the relay from one Worker
  (`npm run cloud:deploy:full`).
- **On your own network:** `npm run build:mp` and then `npm run serve:mp`.

### Limits

- 8 players per room (up to 12 cars with bots), 512 KB per message.
- If the host disconnects, the room closes for everyone.
- On the Node server, one instance holds every room, and a redeploy closes them.
- On Cloudflare, the Workers Free plan allows 100,000 Durable Object requests a day. That is roughly 2.4 hours of
  8-player racing a day across all rooms; past it, multiplayer stops until 00:00 UTC. The Workers Paid plan
  ($5/month) lifts the limit.
  A room there lives in one Cloudflare location near the player who created it, so players far from it get more
  latency. More detail: [cloud/README.md](cloud/README.md).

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
│   ├── flags.js             build-time flags (MULTIPLAYER, ONLINE, app version)
│   ├── core/                renderer and post-processing, camera, input, adaptive resolution, frame-rate limit,
│   │                        skid marks, trails, ghosts, the highlight replay, saved progress, glTF model loading
│   ├── tracks/              the ten tracks and the track builder (road, branches, ramps, surfaces)
│   ├── cars/                car definitions, arcade physics, AI drivers, collisions, car meshes,
│   │                        tuning.js (garage parts, prices and their effect)
│   ├── race/                race rules: laps, positions, modes, items, weapons, powers, stunts,
│   │                        plus multiplayer sync (net.js, puppet.js)
│   ├── ui/                  React UI (menus, HUD, overlays, touch controls) and a headless fallback
│   ├── audio/               synthesised sound effects and music
│   ├── net/                 multiplayer WebSocket client
│   ├── online/              online client: profile, lap upload queue, boards and ghosts, drops, garage,
│   │                        match history, cloud save; rewards.js (what pays drops)
│   ├── pwa/                 service worker registration and update notices
│   └── types/               shared type contracts and the relay protocol
├── server/                  production server: dist/ plus the relay (standalone.js, relay.js), and the
│                            online API on PostgreSQL (api.js, db.js, migrations/)
├── cloud/                   alternative relay: Cloudflare Worker + Durable Objects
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

The online tests check the name rules, the lap checks, the garage parts and the save merge on their own. With a scratch PostgreSQL database in
`TEST_DATABASE_URL` they also test the API and the game's client against it, in a schema they create and drop:

```bash
TEST_DATABASE_URL=postgres://user:password@127.0.0.1:5432/toyz_test node server/_api_test.mjs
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
| [docs/CONTRACT-NET.md](docs/CONTRACT-NET.md) | Multiplayer model and messages, and the online frames (match results, rewards) |
| [docs/MODELS.md](docs/MODELS.md) | Blender → glTF model pipeline, scale and budgets |
| [cloud/README.md](cloud/README.md) | Deploying and running the Cloudflare relay (alternative setup) |
| [docs/DATABASE.md](docs/DATABASE.md) | Online features on PostgreSQL: profiles, leaderboards, oil drops, garage, match history, cloud save; setup on Coolify |
| [docs/SPLIT-SCREEN.md](docs/SPLIT-SCREEN.md) | Proposal: split screen on one TV for 1–6 players, with phones as tilt controllers |
