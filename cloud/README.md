# Toyz Race multiplayer relay (Cloudflare)

The online multiplayer relay, on Cloudflare Workers. Each room is its own Durable Object, so rooms
scale independently and an idle lobby costs nothing (the WebSocket Hibernation API lets the object
sleep between messages). It runs on the Workers Free plan.

This is an alternative setup. Production runs the game, the relay and the online API in one Node process on
Coolify (see the main README). This relay has no database: it does not save match history or pay oil drops, and it
ignores the `auth` and `result` frames. Use it with a static host for the game, such as Vercel, which cannot hold
WebSocket connections open.

| File | What it is |
| --- | --- |
| `src/worker.js` | Worker (routes `/mp`, `/mp/info`) and the `Room` Durable Object |
| `wrangler.jsonc` | Relay only (Worker `toyz-race-relay`). This is the one you deploy. |
| `wrangler.full.jsonc` | Relay plus the built game on one origin, if you ever leave Vercel |
| `test.mjs` | Protocol checks against a running relay (same behaviour as `server/_test.mjs`) |

The wire protocol is the one in `server/relay.js` and `src/types/relay-protocol.d.ts`. The one
difference is routing: the client sends `/mp?host=1` or `/mp?join=CODE`, so the Worker can find the
room's object before the first frame. The LAN relay ignores that query, so one client build talks to both.

## Deploy from the Cloudflare dashboard

1. Sign in at dash.cloudflare.com (a free account is enough).
2. Go to **Workers & Pages** → **Create application** → **Import a repository** (Workers, not Pages).
3. Connect GitHub and pick the `toyz-race` repository.
4. Fill in the build settings:

   | Setting | Value |
   | --- | --- |
   | Project name | `toyz-race-relay` (must match `name` in `wrangler.jsonc`) |
   | Production branch | `main` |
   | Root directory / Path | `cloud` |
   | Build command | leave empty |
   | Deploy command | `npx wrangler deploy` |

5. Select **Create and deploy**. When the build finishes, the Worker page shows its URL,
   like `https://toyz-race-relay.<your-subdomain>.workers.dev`. Opening it should show
   "Toyz Race multiplayer relay".
6. Optional: under the Worker's **Settings → Build → Build watch paths**, include only `cloud/*`,
   so game-only commits do not redeploy the relay.

Every push to `main` that touches `cloud/` redeploys it.

## Point the game on Vercel at it

In the Vercel project → **Settings → Environment Variables**, add for Production (and Preview if you want):

| Name | Value |
| --- | --- |
| `VITE_MULTIPLAYER` | `1` |
| `VITE_RELAY_URL` | the Worker URL from step 5, e.g. `https://toyz-race-relay.<your-subdomain>.workers.dev` |

Then redeploy (Deployments → ⋯ → Redeploy). Vite reads these at build time, so a redeploy is required.
The multiplayer menu appears, and the share link / code points to your Vercel site.

## From the command line instead

```bash
npm install --prefix cloud
```

```bash
npx --prefix cloud wrangler login
```

```bash
npm run relay:deploy
```

## Run it locally

```bash
npm run relay:dev
```

With it running, in another terminal:

```bash
npm --prefix cloud run check
```

`npm run cloud:dev:full` serves the multiplayer build of the game from the same Worker instead.

## Limits worth knowing

- 8 players per room (same as the LAN relay), 512 KB per message.
- Free plan: 100,000 Durable Object requests a day. Incoming WebSocket messages count 20 to 1, so
  that is roughly 2.4 hours of 8-player racing (or 11 hours of 2-player racing) a day across all rooms.
  Past it, multiplayer fails until 00:00 UTC; the Workers Paid plan ($5/month) lifts it.
- The relay sits in one Cloudflare location per room, chosen near the first player. Players far
  from it get more latency than on a LAN; for casual races this is fine.
