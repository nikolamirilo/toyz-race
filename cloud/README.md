# Hosted Toyz Race (Cloudflare)

One Worker serves the built game and the multiplayer relay from a single HTTPS origin.
Each room is its own Durable Object, so rooms scale independently and an idle lobby costs nothing
(the WebSocket Hibernation API lets the object sleep between messages).

HTTPS also matters for phones: tilt steering and the wake lock only work on secure pages, which the
LAN relay (`npm run serve`, plain http) cannot give.

## Layout

| File | What it is |
| --- | --- |
| `src/worker.js` | Worker (routes `/mp`, `/mp/info`, serves `../dist`) and the `Room` Durable Object |
| `wrangler.jsonc` | Worker config: static assets, the `ROOMS` binding, the SQLite migration |
| `test.mjs` | Protocol checks against a running relay (same behaviour as `server/_test.mjs`) |

The wire protocol is the one in `server/relay.js` and `src/types/relay-protocol.d.ts`. The one
difference is routing: the client sends `/mp?host=1` or `/mp?join=CODE`, so the Worker can find the
room's object before the first frame. The LAN relay ignores that query, so one client build talks to both.

## Run it locally

```bash
npm install --prefix cloud
```

```bash
npm run cloud:dev
```

That builds the multiplayer game into `dist/` and starts `wrangler dev` on http://localhost:8787.
With it running, in another terminal:

```bash
npm --prefix cloud run check
```

(`node cloud/test.mjs http://127.0.0.1:PORT` if you started it on another port.)

## Deploy

You need a Cloudflare account; Durable Objects with SQLite storage are on the free plan.

```bash
npx --prefix cloud wrangler login
```

```bash
npm run cloud:deploy
```

It prints the `*.workers.dev` URL. Open it on any device, host a room, and share the link or code;
players anywhere on the internet can join. To use your own domain, add a custom domain to the
`toyz-race` Worker in the Cloudflare dashboard.

## Limits worth knowing

- 8 players per room (same as the LAN relay), 512 KB per message.
- The relay sits in one Cloudflare location per room, chosen near the first player. Players far
  from it get more latency than on a LAN; for casual races this is fine.
- Every client `ping` (every 2 s) wakes the room's object, so a full 8-player room sends about
  14,000 messages an hour on top of game traffic. Check Durable Objects pricing before a big launch.
