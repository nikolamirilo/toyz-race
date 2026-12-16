# Toyz Race — database proposal

Status: proposal. Nothing in this document is built yet.

The game has no database today. Progress lives in the browser's `localStorage`, rooms live in the relay's memory, and
a multiplayer result is gone once the results screen closes. This document says where a database earns its place,
which stack to use, and what has to be built, in order.

## Summary

- **Stack:** plain PostgreSQL as a Coolify database, plus a small JSON API inside the Node server that already serves
  the game and the relay (`server/standalone.js`). Self-hosted Supabase is more than this needs ([section 2](#2-stack)).
- **Worth a database, in this order:** player profiles, Time Trial leaderboards with shared ghosts, multiplayer match
  history, cloud save. Custom cars come last, and the database is the small part of that feature.
- **Not worth a database:** single-player race history, chat, live room state, device settings.
- **Rule for all of it:** online is optional. The game keeps working offline and without a profile, as it does now.

> **Hosting.** The game and the relay both run on Coolify. The repo's Node server (`server/standalone.js`) serves
> both on one port, and the API joins them there, on the same address, so it needs no CORS setup and no extra URL
> variable. Vercel and the Cloudflare relay are not part of production; the README's Deployment section still says
> they are and needs an update.

## Contents

1. [Where data lives today](#1-where-data-lives-today)
2. [Stack](#2-stack)
3. [Where the database is used](#3-where-the-database-is-used)
4. [Schema](#4-schema)
5. [API](#5-api)
6. [Changes in the code](#6-changes-in-the-code)
7. [Coolify](#7-coolify)
8. [Order of work](#8-order-of-work)
9. [Decisions for you](#9-decisions-for-you)

## 1. Where data lives today

| Data | Where | Key / file |
| --- | --- | --- |
| Settings (volume, quality, player name, camera, …) | `localStorage` | `toyzrace.settings` |
| Last menu selections | `localStorage` | `toyzrace.menu` |
| Best lap per track, best race time per track and lap count | `localStorage` | `toyzrace.records` |
| Progress: races, wins, podiums, medals, Stunt Park scores, paints | `localStorage` | `toyzrace.progress` |
| Time Trial ghost, one per track | `localStorage` | `toyzrace.ghosts` |
| Rooms and who is in them | relay memory | `server/relay.js` |
| Chat | memory, for the session only | `src/main.js` |
| Multiplayer results | nowhere | — |

Three gaps matter for what follows:

- **A player is only a name.** `playerName` is a 12-character setting, and two people can both be "Player". Nothing
  online can work until a player has an id.
- **A multiplayer race is not recorded.** `onRaceOver` in `src/main.js` skips `progress.record` when a room is active,
  so positions and times are gone when the results screen closes.
- **All game logic runs in the browser.** The server never sees a lap being driven, so a time reported by a client has
  to be checked before it goes on a public board.

## 2. Stack

### Recommendation: PostgreSQL and an API in the existing Node server

```
Browser / PWA ── HTTPS  /api/* ──┐
              ── WSS    /mp ─────┤  Node (server/standalone.js): static files + relay + API
                                 └────────► PostgreSQL (Coolify database, internal network only)
```

- **PostgreSQL:** Coolify's one-click database, a current major version, not exposed to the internet. The app gets
  one `DATABASE_URL` variable.
- **API:** a new `server/api.js`, mounted in `server/standalone.js` under `/api`. No framework: the server is already
  plain `node:http`.
- **Driver:** `postgres` (postgres.js). It is one dependency, and queries are tagged templates, so values are always
  sent as parameters. No ORM: the whole schema is six tables.
- **Migrations:** numbered `.sql` files in `server/migrations/`, applied at startup by a short runner that records
  what it ran in a `schema_migrations` table.

### Why not self-hosted Supabase

Supabase is Postgres with about a dozen services around it. The question is which of them this game would use:

| Supabase part | Would the game use it? |
| --- | --- |
| Postgres | Yes. Same as the plain option. |
| Auth | Partly. Anonymous sign-in fits, but a device token does the same job in little code ([3.1](#31-player-profile-phase-0)). |
| REST layer with row-level security (the browser writes to tables) | No. Every write that matters has to pass server code first: a lap has to be checked, a match has to come from the relay. Open table access would let anyone post any time. |
| Realtime | No. The relay already does this. |
| Storage | No. A ghost is about 16 KB of JSON and fits in a column. |
| Edge functions | No. There is already a Node server. |
| Dashboard (Studio) | Nice to have. Any Postgres client covers it. |

So Supabase would mean running and upgrading that whole stack on your server to use its database and one auth
feature. And the server logic that cannot be replaced is tied to the Node process: only the relay knows who was
really in a room ([3.3](#33-multiplayer-match-history-phase-2)).

**Pick Supabase instead if** you want email or social login with password reset from the first day, or you want to
remove the Node server and host the game as static files only. Neither is the case now. Moving later is cheap: it is
Postgres either way, and the tables move with a dump and restore.

## 3. Where the database is used

| | Feature | Verdict | Phase |
| --- | --- | --- | --- |
| 3.1 | Player profile | Needed by everything else | 0 |
| 3.2 | Time Trial leaderboards, top 10 per track | Yes. The main reason to add a database | 1 |
| 3.2 | Shared ghosts: race the record holder | Yes. Almost free once laps are uploaded | 1 |
| 3.3 | Multiplayer match history | Yes | 2 |
| 3.4 | Cloud save of progress | Yes, and small | 3 |
| 3.5 | Custom cars | Paint jobs only, and last. The database is a small part of it | 4 |
| 3.6 | Single-player match history | No | — |
| 3.6 | Chat, room state, settings | No | — |

### 3.1 Player profile (phase 0)

- The first time a player does something online, the game asks for a name and calls `POST /api/players`. The server
  returns a profile id and a secret token. Both go into `localStorage` (`toyzrace.player`). The server keeps only a
  hash of the token.
- Every later request carries the token. There is no email and no password, and nothing personal is stored beyond
  the nickname.
- **Names are unique**, ignoring case, 2 to 12 characters (12 is the game's limit today). Otherwise anyone can appear
  on a board as anyone else. It also means the default name "Player" cannot be used online: the player picks a name
  once.
- Names are public, so they need a small blocklist, and a way to rename or ban a profile by hand.
- **Losing the token loses the profile.** That happens when site data is cleared. Safari also clears a site's storage
  after about seven days without a visit, unless the game is installed to the home screen. Phase 3 adds a recovery
  link for this: the token in the part of the URL after `#`, which never reaches server logs. The player saves it or
  opens it on another device.
- `DELETE /api/me` removes the profile with its laps, save and paints. Matches stay, with the name as raced.

### 3.2 Leaderboards and ghosts (phase 1)

**What goes on a board.** The best lap in **Time Trial** only. In Time Trial the car is alone: no opponents, no
pickups, no style meter or signature powers, no hazards (`src/race/race-core.js`). Laps from races are not
comparable, because a rocket boost or a bump changes the time, so they stay off the boards.

There is one board per track. A row shows rank, name, car and time. The top 10 are listed, and the player's own rank
is shown below when it is outside the top 10. A filter for car class (Rookie, Amateur, Pro) matters: top speeds run
from 29 to 41, so without it every board is the two fastest Pro cars.

**What is stored.** One row per player, track and car: that player's best lap (table `lap_records`). The overall
board takes each player's best row. The class filter does the same inside one class.

**Rulesets.** A lap time only means something while the track layout and the car physics stay the same. Each track
gets a `ruleset` number in code, raised whenever a change to that track or to the physics moves lap times. Boards
show the current ruleset; older rows stay in the table. This also covers installed PWAs. A new version only takes
over on the next launch, so for a while old builds keep sending laps. They send their old ruleset number, and the
server turns those laps away.

**Checking a lap.** The server cannot run the physics again: it lives in the browser, on top of three.js. What it
can do:

1. The lap arrives with its ghost. That is the recording `src/core/ghost.js` already makes: 15 samples a second of
   time, lap progress, position and rotation.
2. The server checks the recording against the claimed time. The sample count has to match the lap time. Time and lap
   progress only go forward, from the start line to the finish line. No step between two samples may be faster than
   the car's top speed with boost (`BOOST_TOP` in `src/cars/car.js`) plus a margin.
3. A floor per track: no lap faster than a fixed share of the gold target (`LAP_GOLD` in `src/core/progress.js`).
   Start at 70 % and tune it once there are real times.
4. Rate limits per profile and per IP address, kept in memory.
5. Moderation: a `hidden` flag on a lap and a `banned` flag on a player, set by hand with SQL at first.

This stops casual cheating, such as editing a number in a request. It does not stop somebody who forges a whole
believable recording. The defence against that is that every lap on a board can be watched as a ghost, and a row can
be hidden.

**Ghosts.** A 20-second lap is roughly 16 KB as JSON (5 KB gzipped), so it sits in a `jsonb` column next to the lap.
Keep the ghost only for each player's best lap on a track. In Time Trial the player can then race the ghost of the
record holder, or of any row on the board, and not only their own best lap.

**Stunt Park** scores can get the same kind of board later. There is no recording to check for a score, only a
ceiling, so leave it out of the first version.

### 3.3 Multiplayer match history (phase 2)

**What the player sees.** A "Matches" list in the profile: date, track, position and number of cars, car, best lap,
and the fastest lap of the race. Opening a match shows the full standings, the same table as the results screen.

**Who writes the match.** Not the browser through the API: any client could then invent races. The relay writes it,
because the relay is the one part of the server that knows who was in the room.

1. The `host` and `join` frames carry the player's token. The relay checks it and keeps the profile id on that room
   member. It is never sent to the other players.
2. When the host locks the room for a race, the relay notes who is in it and when.
3. When the race ends, the host sends one new host-only frame, `result`, with the roster (`race.getRoster()`) and the
   final standings. Clients already get the same standings in the `'o'` message.
4. The relay matches every human in the standings to the profile it checked in step 1, and writes one `matches` row
   and one `match_entries` row per car, bots included.

A host can still misreport positions or times in their own room. A host cannot put a race into the history of
somebody who was not there. That is enough while match history is personal and feeds no global ranking. A ranked
multiplayer ladder would need the race to be simulated on a server, which is a different project.

Details:

- A player without a profile still races. Their row has no profile id and shows the name they used.
- A player who drops out during the race is on the list from step 2, so they still get a row (did not finish).
- Spectators are not in the standings, so they get no row.
- The relay takes one `result` per locked race.
- `relay.js` stays free of database code. `attachRelay` gets two callbacks: `authenticate(token)` and
  `onResult(room, result)`.
- The Cloudflare relay (`cloud/`) is not used in production and is left as it is. It ignores unknown frames, so it
  keeps working for anyone who deploys it, but races hosted on it are not saved.

### 3.4 Cloud save (phase 3)

`toyzrace.progress` is one small object: counters (races, wins, podiums), best laps and Stunt Park scores per track,
and the chosen paints. A copy per profile gives two things: progress follows the player between phone and desktop,
and it survives a storage wipe.

Merging two copies needs no conflict screen, because every field only moves one way. Counters take the larger value,
best laps the smaller, Stunt Park scores the larger, and a flag stays on once it is set. Races played offline on two
devices at the same time can go uncounted this way, which is acceptable for totals that only unlock paint. The client
merges and uploads. The server stores the object as `jsonb` with a size limit and does not validate it.

Settings stay per device: quality, frame rate and touch options describe the device, not the player.

### 3.5 Custom cars (phase 4)

"Custom car" can mean three things, with very different costs:

| Kind | What it takes | Verdict |
| --- | --- | --- |
| **Paint:** any colour, accent and finish on one of the 16 bodies | `createCarMesh(carId, color, accent, { finish })` already takes all of it. It needs an editor screen, and multiplayer has to carry the paint: today everyone races in stock colours, because the room `meta` only holds `carId`. | Do this |
| **Tuning:** move points between speed, acceleration, grip and weight | It changes the physics. Tuned cars would have to stay off the leaderboards or get their own. In multiplayer each client simulates its own car, so the values could not be trusted. | Not now |
| **Parts:** swap spoilers, wheels, bumpers | The 16 bodies are 16 hand-written builder functions in `src/cars/mesh.js`. Parts would mean rewriting them. | Not now |

For paint jobs the database does little: a `liveries` table, so a player's garage follows their profile. The garage
itself is saved in `localStorage` first, like everything else, so it works offline and without a profile. Sharing a
paint job by code can come later from the same table.

One design question comes with it. Each car has three paints to unlock today (finish a race, win a race, gold medal).
A free colour picker makes them pointless, unless the paint shop for a car is itself something to unlock.

### 3.6 What stays out of the database

- **Single-player races, one by one.** There are many of them, they are against bots, and they are played offline, so
  each one would have to be queued and uploaded later. The totals worth keeping (races, wins, podiums, medals, best
  laps) are already in `progress` and travel with the cloud save. Time Trial bests go to the leaderboard.
- **Chat.** The game tells players that chat is not saved. Keep it that way.
- **Live room state.** Rooms last minutes and belong in the relay's memory.
- **Settings.** Per device.

## 4. Schema

Times are whole milliseconds. This schema and the queries below were run against PostgreSQL 19 (PGlite, in process),
with sample rows.

```sql
-- A player profile. No email and no password: the device holds a secret token.
create table players (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 12),
  token_hash   bytea not null unique,          -- SHA-256 of the device token; the token itself is never stored
  banned       boolean not null default false,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create unique index players_name on players (lower(name));  -- names are unique, ignoring case

-- A player's best Time Trial lap per track, car and ruleset.
create table lap_records (
  id          bigint generated always as identity primary key,
  player_id   uuid not null references players (id) on delete cascade,
  track_id    text not null,
  ruleset     int  not null,                   -- raised in code when a track or the physics change lap times
  car_id      text not null,
  car_class   text not null check (car_class in ('Rookie', 'Amateur', 'Pro')),
  lap_ms      int  not null check (lap_ms > 0),
  ghost       jsonb,                           -- the lap as src/core/ghost.js records it
  hidden      boolean not null default false,  -- moderation: off the boards, but kept
  app_version text,
  set_at      timestamptz not null default now(),
  unique (player_id, track_id, ruleset, car_id)
);
create index lap_records_board on lap_records (track_id, ruleset, lap_ms) where not hidden;

-- One multiplayer race, written by the relay when the host reports the result.
create table matches (
  id         bigint generated always as identity primary key,
  room_code  text not null,
  track_id   text not null,
  laps       int  not null,
  difficulty int  not null,
  host_id    uuid references players (id) on delete set null,
  started_at timestamptz not null,
  ended_at   timestamptz not null default now()
);

-- Every car of that race, bots included, so the history can show the full standings.
create table match_entries (
  match_id    bigint not null references matches (id) on delete cascade,
  position    int  not null,                   -- finishing position, from 1
  player_id   uuid references players (id) on delete set null,  -- null: a bot, or a human without a profile
  name        text not null,                   -- as shown in that race
  is_bot      boolean not null,
  car_id      text not null,
  finished    boolean not null,
  estimated   boolean not null default false,  -- the race ended before this car crossed the line
  finish_ms   int,
  best_lap_ms int,
  laps_done   int  not null,
  primary key (match_id, position)
);
create index match_entries_player on match_entries (player_id, match_id desc) where player_id is not null;

-- Cloud save: the toyzrace.progress object, merged on the client.
create table player_saves (
  player_id  uuid primary key references players (id) on delete cascade,
  progress   jsonb not null,
  updated_at timestamptz not null default now()
);

-- Custom paint jobs (last phase).
create table liveries (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references players (id) on delete cascade,
  car_id     text not null,
  name       text not null check (char_length(name) between 1 and 24),
  color      text not null check (color  ~ '^#[0-9a-f]{6}$'),
  accent     text not null check (accent ~ '^#[0-9a-f]{6}$'),
  finish     text not null check (finish in ('gloss', 'metallic', 'pearl', 'satin', 'matte')),
  created_at timestamptz not null default now()
);
create index liveries_player on liveries (player_id);
```

Saving a lap keeps it only when it is faster than the stored one:

```sql
insert into lap_records (player_id, track_id, ruleset, car_id, car_class, lap_ms, ghost)
values ($1, $2, $3, $4, $5, $6, $7)
on conflict (player_id, track_id, ruleset, car_id) do update
  set lap_ms = excluded.lap_ms, ghost = excluded.ghost, set_at = now()
  where excluded.lap_ms < lap_records.lap_ms
returning id;   -- no row back: the stored lap was already as fast
```

The top 10 of a track is each player's best lap in any car. `$3` is a car class, or null for all classes:

```sql
select name, car_id, lap_ms
from (
  select distinct on (r.player_id) p.name, r.car_id, r.lap_ms, r.set_at
  from lap_records r join players p on p.id = r.player_id
  where r.track_id = $1 and r.ruleset = $2 and not r.hidden and not p.banned
    and ($3::text is null or r.car_class = $3)
  order by r.player_id, r.lap_ms, r.set_at
) best
order by lap_ms, set_at
limit 10;
```

One player's match history, with the size of each race and its fastest lap:

```sql
select m.id, m.track_id, m.laps, m.ended_at, e.position, e.car_id, e.finish_ms, e.best_lap_ms,
       (select count(*) from match_entries x where x.match_id = m.id) as cars,
       (select min(x.best_lap_ms) from match_entries x where x.match_id = m.id) as fastest_lap_ms
from match_entries e join matches m on m.id = e.match_id
where e.player_id = $1 and ($2::bigint is null or m.id < $2)   -- $2: the last id of the previous page
order by m.id desc
limit 20;
```

At this size the boards need no cache and no materialised view.

## 5. API

Everything is under `/api`, in JSON. A request that needs a profile sends `Authorization: Bearer <token>`.

| Request | Does |
| --- | --- |
| `POST /api/players` | Create a profile from `{ name }`. Answers `{ id, token }`, or 409 when the name is taken |
| `GET /api/me`, `PATCH /api/me`, `DELETE /api/me` | Read, rename or delete the profile |
| `GET /api/leaderboards/:trackId?class=` | Top 10. With a token, also the caller's best lap and rank |
| `POST /api/laps` | Send a Time Trial lap: `{ trackId, ruleset, carId, lapMs, ghost }`. Answers whether it was kept and the new rank |
| `GET /api/laps/:id/ghost` | The recording of one lap on a board |
| `GET /api/me/matches?before=` | Match history, 20 at a time |
| `GET /api/matches/:id` | Full standings of one match |
| `GET /api/me/save`, `PUT /api/me/save` | Cloud save |
| `GET /api/me/liveries`, `PUT /api/me/liveries` | Garage |

The relay protocol (WebSocket, not HTTP) gets two additions. Older relays ignore both, and older clients keep working
with the new relay.

- `host` and `join` get an optional `auth` field with the token.
- A new host-only frame, `{ t: 'result', … }`.

## 6. Changes in the code

| Where | Change |
| --- | --- |
| `server/db.js` (new) | Connection from `DATABASE_URL`, migration runner |
| `server/migrations/*.sql` (new) | The schema in section 4 |
| `server/api.js` (new) | The `/api` routes, lap checks, rate limits. Exposed as `handleApi(req, res)`, the same shape as `handleMpInfo` |
| `server/standalone.js` | Call `handleApi` before the "GET and HEAD only" check and before the fallback to `index.html`. Without `DATABASE_URL`, `/api` answers 404 and the game runs as it does today |
| `server/relay.js` | The `authenticate` and `onResult` callbacks; remember the room's members when a race starts |
| `vite.config.js` | Mount the API in dev and preview next to the relay. Add `/api` to `navigateFallbackDenylist`, so the service worker never answers it with `index.html`. Define `__ONLINE__` |
| `src/flags.js` | An `ONLINE` build flag in the same pattern as `MULTIPLAYER`: off means the client code is stripped from the bundle |
| `src/online/` (new, `.ts`) | API client: profile and token, an outbox in `localStorage` that retries uploads when the network is back, leaderboard and match requests |
| `src/tracks/` | A list of track ids and rulesets the server can import without three.js. `src/cars/defs.js` and `LAP_GOLD` already import cleanly in Node |
| `src/core/ghost.js` | Hand out the recording of the lap just finished (today it is kept only when it beats the local best) and play a downloaded ghost |
| `src/main.js` | Send the lap from the `race.on('lap')` handler in Time Trial. The host sends `result` in `onRaceOver`. Pass the token to `net.host` and `net.join` |
| `src/net/index.js`, `src/types/relay-protocol.d.ts` | The `auth` field and the `result` frame |
| `src/ui/react/` | Screens: profile (name, matches), leaderboard (from track select and from the Time Trial results), ghost picker |
| Tests | `server/_api_test.mjs` in the existing plain-Node style. It needs a Postgres: a throwaway container, or PGlite in process |
| Docs | The README says "no database and no accounts", and its Deployment section describes Vercel + Cloudflare as production: update both. Add the new frames to `docs/CONTRACT-NET.md` |

## 7. Coolify

- **Database:** add a PostgreSQL resource in the same project. Keep it off the public network, and give its internal
  URL to the app as `DATABASE_URL`.
- **Backups:** the server is your own machine, so turn on Coolify's scheduled database backups and send them
  somewhere else (S3-compatible storage). A leaderboard lost with a dead disk does not come back.
- **Same address:** the API is served by the same process and domain as the game and the relay. There is nothing new
  to route in Coolify.
- **Migrations** run when the app starts, before it listens.
- **One instance:** rooms are in the relay's memory, so the app already has to run as a single instance. The database
  does not change that, and a redeploy still closes open rooms.
- **Build variables:** `VITE_ONLINE=1` next to `VITE_MULTIPLAYER=1`. Both are read at build time.
- **Size:** small. A match is a few kilobytes with its rows. Ghosts are the bulk: 1,000 players with a ghost on all
  six tracks is about 100 MB before compression.

## 8. Order of work

| Phase | What | Size |
| --- | --- | --- |
| 0 | Foundation: Postgres on Coolify, `server/db.js`, migrations, the `/api` skeleton, the `ONLINE` flag, profiles (create, rename), the client module with token and outbox | Medium |
| 1 | Leaderboards: rulesets, lap upload and checks, the board screen with class filter and own rank. Then ghost download and "race this ghost" | Medium; most of it is UI |
| 2 | Match history: `auth` and `result` in the relay, the two tables, the matches list in the profile | Medium |
| 3 | Cloud save and the recovery link | Small |
| 4 | Custom paint jobs: editor, paint in multiplayer, sync | Large; mostly UI and netcode |
| Later | Stunt Park boards. A weekly challenge (one track, one class, a board that resets). "Players you raced with". Email or passkey login | |

Each phase can ship without the next one. Phases 1 and 2 do not depend on each other.

## 9. Decisions for you

Hosting is settled: everything runs on Coolify. Four choices are left:

1. **Names.** Unique (recommended), or free with possible duplicates on the boards.
2. **Boards.** One per track with a class filter (recommended), or a separate board for every car.
3. **Custom cars.** Paint only (recommended), or tuning as well.
4. **Single-player history.** None (recommended), or a list of recent races kept only on the device.
