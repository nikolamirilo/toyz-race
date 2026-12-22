# Toyz Race — multiplayer contract (addendum to CONTRACT.md)

Goal: a player hosts a room, other people on the network join with a 4-letter code (or a link), everybody
races together, and every grid slot not taken by a human is a bot. Up to 12 cars total, at most 8 of them human (relay).

Model: **host-authoritative world, client-authoritative own car.**
- Every human simulates THEIR OWN car locally with the normal `Car` physics (zero input lag) and streams its state.
- The host simulates bots, pickups, items/weapons, laps, positions, finishing — the whole Race — and treats remote
  humans' cars as "puppets" whose transform/velocity come from the network (extrapolated between packets).
- Clients run a replica Race: own car simulated locally, every other car is a puppet interpolated from host snapshots;
  pickups / projectiles / puddles / shields / held items / laps / positions / race state come from host snapshots;
  race events (countdown, go, lap, pickup, fire, hit, …) are forwarded by the host and re-emitted locally so the
  integrator's existing event wiring (HUD, audio, camera shake) works unchanged on clients.
- Effects on a remote human's car (weapon hit → spin/impulse/launch, turbo, boost) are sent by the host as a targeted
  message and applied by that client to its own car.

## 0. Feature flag — multiplayer is OPT-IN at build time

Everything in this document is compiled in only when the env var `VITE_MULTIPLAYER` is set to
`1`/`true`/`on`/`yes`. **Unset means OFF**, which is the default for every script and for plain
node (tests, the UI harness), where Vite's `define` never runs.

```
npm run dev        npm run build        npm run preview        npm run serve        # single-player
npm run dev:mp     npm run build:mp     npm run preview:mp     npm run serve:mp     # multiplayer
```

`src/flags.js` exports the resolved `MULTIPLAYER` constant; `vite.config.js` substitutes it via
`define: { __MULTIPLAYER__ }`. Because it folds to a literal, a flag-off build is *stripped*, not
merely hidden:

- `src/net/*` is dropped from the bundle (no WebSocket client, no `joinUrls`, no `/mp/info` fetch).
- The `mp` and `lobby` screens are never built; the main menu has no "Multiplayer" entry and
  `ui.showLobby` / `updateLobby` / `showMpError` are no-ops. A `?join=CODE` URL is ignored.
- The relay is not attached to the dev, preview or standalone server, and `/mp*` answers `404`.

The flag must match between build and serve: a `build:mp` bundle needs `serve:mp`, or the client
will look for a relay that is not there. The build and the server each print which mode they are in.

**Not stripped:** the host/client sync inside `src/race/*` (`net.js`, `puppet.js`) stays in the
bundle, dormant — `Race` only activates it when it is constructed with a `net` option, which cannot
happen when the flag is off. Gating it too would mean teaching `src/race` about build flags.

Three owners. Each edits ONLY its own area.

## 1. Transport — owner: net agent. Files: `server/*`, `vite.config.js`, `src/net/*`, may add deps to package.json (`ws`).

Relay server (Node, `ws`), attached to the Vite dev server AND the Vite preview server through a plugin in
`vite.config.js` (`configureServer` / `configurePreviewServer`, upgrade path `/mp`), so `npm run dev` is still the only
command. Also `server/standalone.js` (`npm run serve`) that serves `dist/` + the relay on one port for people who built
the game. `vite.config.js` must set `server.host: true` and `preview.host: true` (LAN access), port 5173 strict.
The plugin also answers `GET /mp/info` → `{ addresses: ["192.168.1.20", ...], port }` (non-internal IPv4s).

Rooms: 4-letter codes (unambiguous alphabet), max 8 members, first member is host; host leaving closes the room.
The host sets `locked: true` while a race runs; the relay still takes joins then (the game makes a late joiner a
spectator, see section 4) and only refuses unknown or full rooms. Heartbeat/ping to drop dead sockets.
The server only relays; it never interprets game messages.

Hosted relay: `cloud/` runs the same protocol on Cloudflare Workers, one Durable Object per room (see `cloud/README.md`).
The client puts the route in the upgrade URL (`/mp?host=1`, `/mp?join=CODE`) so the Worker can pick the room before the
first frame; the LAN relay ignores the query. Its `/mp/info` answers `{ addresses: [], port: null, hosted: true }`, and
`joinUrls()` then shares the page's own origin.

`src/net/index.js`:

```js
export function createNet(); // -> net
net.host({ name, meta, auth })      // Promise<{ code }>            creates a room, you are host
net.join(code, { name, meta, auth })// Promise<{ code }>            rejects with Error(message) (unknown room, full)
                                     // auth (online builds): the player's token, see section 5
net.leave()
net.connected; net.isHost; net.id; net.code;
net.peers                            // [{ id, name, isHost, meta }] INCLUDING yourself, host first, join order
net.setMeta(patch)                   // merge into your meta (e.g. { carId }) and broadcast; triggers 'peers' everywhere
net.setRoomState(patch)              // host only: shared room state object (e.g. lobby settings, locked) -> 'room' everywhere
net.room                             // last room state
net.send(type, data, toId)           // relay JSON to everyone else, or to one peer when toId is given
net.on(event, cb) / net.off          // 'peers' (peers), 'room' (roomState), 'message' (type, data, fromId),
                                     // 'close' ({ reason }) — socket lost / room closed / kicked, 'ping' (ms),
                                     // 'reward' ({ matchId, drops, balance, career, rank }) — section 5,
                                     // 'cup' ({ final, race, standings, you }) — a weekend cup race was counted
net.sendResult(result)               // host only, once per race: final standings for the match history (section 5)
net.joinUrls()                       // Promise<string[]>  e.g. ["http://192.168.1.20:5173/?join=ABCD"] from /mp/info (+ location.origin)
```

WebSocket URL is derived from `location` (`ws(s)://host/mp`). Must work when the page is opened via LAN IP.
Must be importable in node without throwing (guard `window`/`WebSocket`).

## 2. Race sync — owner: race agent. Files: `src/race/*`, and minimal additive edits to `src/cars/car.js` if a puppet hook is needed.

```js
// host
new Race({ ...existing, net: { role: 'host', localId, remotes: [{ id, name, carId }] } });
//   `opponents` = number of other cars in total; the first remotes.length of them are remote humans, the rest bots.
// client
new Race({ ...existing, net: { role: 'client', localId, roster } });
//   roster comes verbatim from the host's race.getRoster(); the entry with netId === localId is the local player.

race.getRoster();            // host -> JSON: [{ index, name, carId, kind: 'human'|'bot', netId|null, color, slot, build|null }]  (grid order)
race.on('net', (msg, toId)); // something to transmit: toId null = everyone (host->all clients, client->host), else that peer only
race.netReceive(msg, fromId);// feed a received message
race.dropRemote(netId);      // host: that human left -> their car becomes a bot (AIDriver) seamlessly
race.netRole;                // 'host' | 'client' | null
race.spectating;             // client built from a roster without its own id (joined mid-race): no car of its own
race.spectate(dir);          // spectators only: watch the next (+1) / previous (-1) car in grid order; race.player
                             // follows (camera, HUD, sounds). Returns the watched car, or null when not spectating.
```

A spectator's replica Race simulates nothing of its own: every car is a puppet, it ignores the controls it is given,
sends no car state and no fire requests (only clock pings, which the host answers for any peer), and its 'raceOver'
comes with the host's final standings (nobody is `isPlayer`). It starts on car 0 (the host's car).

Everything else about `Race` keeps the existing contract (`cars`, `player`, `state`, `time`, `update(dt, playerControls)`,
`info(car)`, `standings()`, events, `dispose()`), on host AND client, so the integrator's code is role-agnostic:
`race.player` is always the local human's car; `info()/standings()` are correct on clients (from host data);
all events fire on clients too (re-emitted from host messages; 'raceOver' on a client fires after the local player
finished, with host standings). `standings()` entries get `isPlayer` = local player and `isHuman` = any human.

The race module decides message content and rates itself (suggested: client → host own-car state 30 Hz, host → clients
snapshot 20 Hz, events immediately). Messages must be plain JSON-serialisable and compact (arrays of rounded numbers).
Smoothness requirements: puppets are interpolated/extrapolated (snapshot buffer with ~100 ms interpolation delay or
velocity-based dead reckoning with smooth correction — never teleport-jitter), wheel spin/steer still animate, particle
effects (smoke/sparks/boost flames) still work for puppets. Clients collide their own car against puppets locally
(`resolveCarCollisions` between local car and puppets is fine; puppets get corrected by the next snapshot).
In multiplayer the race is over for everybody at once: host emits/forwards 'raceOver' when all humans have finished
(or 20 s after the first human finished — remaining cars get estimated times), still also per the existing rule that the
local finished car goes on autopilot.

Style meter + signature powers (on in multiplayer): every machine fills the meter of the cars it simulates (a client
its own car; the host its own car and the bots). The POWER button runs the power on that machine for real (boost,
hops, blink move the real car) and tells the host (`{ t:'k', k }`, counter also in every state packet). The host
broadcasts a `'k'` event and every other machine runs a *visual* copy on the puppet (aura, rings, fire) that moves no
car and hits nobody. Hits of a client's power are reported to the host (`{ t:'H', i, k, a }`), which accepts them for
~6 s after that car's `'k'` and applies them through the normal hit path (shield, immunity, `'x'` to remote owners).
Items (all 14 since v1.6): the host decides every hit. The five newer items travel like this: Jumbo Juice, Paper
Glider and Block Party are replayed from the `'u'` event on every client — the owner's machine grows / launches /
glides its real car, everybody else shows the giant or the wings on the puppet, and each machine drops its own copy
of the blocks (cosmetic props, kickables.js). The giant's flicks are decided on the host for every car. The Remote
Jammer travels as a `'h'` hit: the victim's machine flips its own steering, the others draw the static. The Big Paw
sends `'P'` [owner, target, level] when it starts (clients draw a copy that decides nothing) and `'Q'` [car] for each
car it squashes; the speed cap reaches a remote victim through `'x'`.
Battery battle (`mode: 'battle'`, an arena from `ARENAS`; the one extra mode that runs over the network): the host
owns every battery. `'Y'` [car, count] sets a car's count, `'D'` [id, x, y, z, vx, vz, fromCar] drops a knocked-off
battery, `'G'` [id, car | -1] is a battery taken (or gone), `'O'` [car, place] is a car knocked out. The slow state
rows carry the counts too, so a lost event heals. The room's settings name the battle (`mode: 'battle'`, `arenaId`;
`trackId` stays for race mode), the host's `start` message carries `mode`, and the `result` sent to the relay has
`mode: 'battle'` with the arena as `trackId`.

## 3. Lobby UI — owner: ui agent. Files: `src/ui/*`.

Main menu gets a "Multiplayer" entry (after Single Race). Flow:
`mp` screen: player name field, "Host a game", "Join a game" (4-letter code input, auto upper-case) → car select
(existing screen, with the mode chip "Multiplayer") → `handlers.onMpHost({ playerName, carId })` or
`handlers.onMpJoin({ code, playerName, carId })` → UI shows a "Connecting…" state until the integrator calls
`ui.showLobby(...)` or `ui.showMpError(message)` (error shown on the mp screen, user can retry).

```js
ui.showMenu('mp', { joinCode })   // integrator opens the join form pre-filled when the page URL has ?join=CODE
ui.showLobby({ code, joinUrls /* string[] */, isHost, players /* [{ id, name, carId, isHost, isYou }] */,
               settings /* { trackId, laps, difficulty, bots (0..11 = max bots to fill the grid, default 7) } */, status /* string|null */ });
ui.updateLobby(partial);          // same shape, any subset; cheap; no-op if lobby not visible
ui.isLobbyVisible();
```

Lobby screen (keeps the right half reasonably clear; integrator shows the selected track fly-over behind it and gets
`onPreview({ screen: 'lobby', trackId })`): big room code, copyable join link(s) (click to copy), player list (name, car,
host crown, "you" tag, empty slots shown as "Bot" up to the bots setting), and
- host: track selector, laps (1–30, default 8), difficulty (Easy … Extreme), bots, "Start race" (enabled always; solo + bots allowed), "Change car", "Leave".
  Every change → `handlers.onMpSettings(settings)`. Start → `handlers.onMpStart(settings)`. The track selector wraps
  round both ways. The host never applies the relay's echo of its own room settings (it can be older than the host's
  latest pick).
- client: read-only view of the host's settings, "Waiting for host…", "Change car", "Leave".
"Change car" → car select → `handlers.onMpCar({ carId })` → back to lobby. "Leave"/Esc → `handlers.onMpLeave()` (UI goes back to main menu).

Results in multiplayer: `ui.showResults({ ..., multiplayer: { isHost } })` → humans marked in the table (`standings[i].isHuman`),
single button "Back to lobby" → `handlers.onMpLobby()` (integrator then calls showLobby again). Pause overlay in
multiplayer: integrator calls `ui.showPause({ multiplayer: true })` → title "MENU" (the race does not stop), buttons
Resume / Leave race (→ `onQuit`), no Restart.

## 4. Session chat and spectators — owner: integrator (`src/main.js`) + ui (`src/ui/react/Chat.jsx`).

**Chat** rides on the relay's plain message relay: `net.send('chat', { text })` to everybody else, received as
`'message'` with type `'chat'`. The relay never stores messages, and the game keeps them only in memory: they are
dropped when you leave the room (`ui.clearChat()`), so a chat lives exactly as long as the session. Rules:
- text is whitespace-collapsed and cut to 200 characters on both ends; empty lines are dropped; one message per 400 ms;
- the sender's name is taken from the relay's peer list (`fromId`), never from the message;
- lines are rendered as plain text (React), never as HTML;
- the game adds system lines: room open, "X joined" (with "spectating until the next race" while locked), "X left".

```js
ui.setChat({ placement: 'lobby' | 'race' } | null) // lobby: panel with an always-visible input; race: the last lines
                                                   // fade out, T (or the chat button) opens the input; null hides it
ui.addChat({ name, text, self, system });          // one line
ui.clearChat();                                    // forget every line
handlers.onChatSend(text)                          // the user sent a line (UI already trimmed it)
```

While the chat input has the focus it owns the keyboard: no key reaches the menus or the game (driving keys, Esc /
P pause, C, R, M). Enter sends (and, in a race, closes the input); Esc closes it.

**Spectators.** When a peer joins while the host is racing, the host sends that peer the race's `'start'` message
(same shape as the broadcast one). The peer is not in its roster, so it builds a spectator Race (section 2). The
host's roster and cars do not change. Somebody who joins while the host is on the results screen waits in the lobby
("Race in progress — you race in the next one") and is a normal player from the next race on.

```js
ui.setSpectating({ name } | null)   // bar at the bottom: "Spectating <name>" with ◀ ▶ (→ handlers.onSpectate(-1 | 1));
                                    // the touch controls are hidden while it is shown
```

Keys while spectating: ← / A and → / D switch the watched car; R does nothing (no car to reset).

## 5. Online builds: match history, oil drops and car builds — owner: integrator + server.

Only with `VITE_ONLINE=1` and a server started with `DATABASE_URL` (see [DATABASE.md](./DATABASE.md)). Without them
none of this is sent, and the relay ignores the frames below. The Cloudflare relay (`cloud/`) has no database: it
ignores `auth` and `result` and never sends `reward`, so races there are not saved.

Frames, typed in `src/types/relay-protocol.d.ts`:

| Frame | Direction | When | Content |
| --- | --- | --- | --- |
| `host` / `join` with `auth` | client → relay | entering a room | the player's online token. The relay checks it in the background and never passes it on |
| `result` | host → relay | once per race, after `'raceOver'` | `{ trackId, laps, difficulty, entries }`, entries in finishing order: `{ netId, name, carId, kind, finished, estimated, finishMs, bestLapMs, lapsDone }`, times in ms |
| `reward` | relay → one client | after the race is saved | `{ matchId, drops, balance, career, rank }`: what the race paid this player, their new balance, the XP, level, challenges and streak it moved (`career`), and after a Ranked race the rating change (`rank`, else null) |

Rules on the relay (`server/relay.js`):
- **Names:** once a token checks out, the name everyone sees is the profile's name, whatever the client sent.
- **Who raced:** when the host sets `locked: true`, the relay notes who is in the room. A `result` is accepted only
  for that race and only once, and a player counts only if they were in the room at that moment, so a host cannot add
  a race to somebody else's history.
- **Saving:** the relay hands the result to the API (`recordMatch` in `server/api.js`), which saves the race and pays
  drops (amounts in `src/online/rewards.js`). A car that never crossed the line, or whose time was estimated, is paid
  as not finished.
- **Trust:** the host still reports places and times for its own room. The daily cap on match drops limits what a
  dishonest host can gain.

**Car builds.** A player's garage build (paint, parts, power) travels in their peer meta, `{ carId, build }`, set on
`host`, `join` and `setMeta`. The host passes it on in `remotes[i].build` and the roster's `build`, so every machine
draws each car with its parts and runs its power. Every car is simulated by the machine that owns it, so a client's
own tuned numbers apply only on its own device. Time Trial uses the stock numbers with the player's paint
(`looksOnly` in `src/cars/tuning.js`).

## 6. Quick race, the track vote, reactions, friends and parties — owner: integrator + server + ui.

The Node relay offers these; `GET /mp/info` lists them in `features: ['quick', 'presence', 'party']`. The Cloudflare
relay (`cloud/`) has none of them: its `/mp/info` has no `features`, so the menu hides Quick race, Ranked and Friends
and a game on that relay works as before. Frames are typed in `src/types/relay-protocol.d.ts`.

**Quick race and Ranked (public rooms).** `net.quick({ name, meta, auth, mode })` sends `{ t: 'quick' }`; the relay puts
the player in the oldest open public room of that mode with a seat (6 humans), or opens one and makes them its host.
The relay owns `room.quick = { mode, startsIn, seats }`: a room starts 20 s after it opens, or 4 s after it fills. The
client turns `startsIn` into `startsAt` (its own clock). The host starts the race when the time is up, on the track
with the most votes, 3 laps, Normal, bots up to 8 cars. While a race runs the room is locked and gets no new players.
When a public room's host leaves, the next player becomes host; a race that was running ends (`room.stopped` goes up,
everybody returns to the lobby) and the timer starts again. A private room still closes when its host leaves.

**The vote.** After every race (and in a public room before the first one) the host puts three tracks in `room.vote`,
the one just raced first ("Race again"). Players send `'vote' { trackId, n }` to the host, who counts the votes of
players still in the room and publishes `counts`. A private room races 3 s after everybody voted (`go: true`), or
whenever the host presses Start; a public room races when its timer runs out. UI: `ui.updateLobby({ vote, quick })`,
`ui.updateResults({ vote, quick })`, `handlers.onMpVote(trackId)`.

**Reactions.** Keys 1–6 in a multiplayer race (or the reaction button on phones) send `'react' { k }` with one of the
six lines in `src/ui/reactions.js`: a bubble over the sender's car and a coloured chat line. One every 1.2 s from a
sender, at most three in 4 s shown from anybody.

**Friends and presence** (online builds). The API keeps the friend list (`GET/POST/DELETE /api/me/friends`,
[DATABASE.md](./DATABASE.md) 3.6). A second socket (`src/online/presence.js`) sends `{ t: 'hello', auth }` while the
player has a profile and gets each friend's status: offline, online, in a lobby, or racing. From a room,
`net.invite(friendId)` asks a friend in; the friend sees a toast with Join (`handlers.onInviteAccept`).

**Parties** (up to 4). A player asks online friends into their party; the party's leader starts Quick race or Ranked
and the relay holds seats for the others in that room for 15 s and sends them `party-go { code }`, and their games
join it. A member who starts a Quick race on their own leaves the party.
