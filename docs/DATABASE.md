# Toyz Race — database

Status: all of it is built: player profiles with an optional password, Time Trial leaderboards with shared ghosts,
multiplayer match history, the cloud save with a device link, and the garage with oil drops.
[Running it](#running-it) says how to switch it on.

Without a database, progress lives in the browser's `localStorage`, rooms live in the relay's memory, and a
multiplayer result is gone once the results screen closes. This document says where a database earns its place,
which stack to use, and what is built and what is left, in order.

## Summary

- **Stack:** plain PostgreSQL as a Coolify database, plus a small JSON API inside the Node server that already serves
  the game and the relay (`server/standalone.js`). Self-hosted Supabase is more than this needs ([section 2](#2-stack)).
- **Worth a database, in this order:** player profiles, Time Trial leaderboards with shared ghosts, multiplayer match
  history, cloud save, and the garage (parts, powers and paint bought with oil drops, the game's currency).
- **Not worth a database:** single-player race history, chat, live room state, device settings.
- **Rule for all of it:** online is optional. The game keeps working offline and without a profile, as it does now.

> **Hosting.** The game and the relay both run on Coolify. The repo's Node server (`server/standalone.js`) serves
> both on one port, and the API joins them there, on the same address, so it needs no CORS setup and no extra URL
> variable. Vercel and the Cloudflare relay are not part of production.

## Running it

The online part is off unless both switches are set. Neither changes anything for a player who stays offline.

| Variable | Read | What it does |
| --- | --- | --- |
| `DATABASE_URL` | when the server starts | `postgres://user:password@host:5432/dbname`. With it the server offers the API under `/api` and brings the schema up to date. Without it `/api` answers 404 and the game runs as before |
| `VITE_ONLINE=1` | when the game is built | Puts the leaderboard and profile screens and the upload code into the bundle |
| `NAME_BLOCKLIST` | when the server starts | Optional. More names to refuse, separated by commas |
| `API_PROXY_HOPS` | when the server starts | Optional, default 1. How many reverse proxies stand in front of the server. Rate limits count per visitor address, taken from `X-Forwarded-For`. Coolify's own proxy is 1; with Cloudflare in front of it as well, set 2 |

**On Coolify:**

1. Add a PostgreSQL database to the project the game is in. Leave it off the public network.
2. In the game's environment variables, add `DATABASE_URL` with the database's internal URL, and `VITE_ONLINE=1` as
   a build variable next to `VITE_MULTIPLAYER=1`.
3. Redeploy. The server log says `Online API on /api - database ready`, and the main menu has Garage and
   Leaderboards entries.
4. Turn on scheduled backups for the database and send them to storage outside that server.

There are no queries to run by hand. The tables come from the numbered files in `server/migrations/`, which the
server applies when it starts.

**On your own machine,** with a PostgreSQL to point at:

```bash
DATABASE_URL=postgres://user:password@127.0.0.1:5432/toyz npm run dev:online
```

**Moderation** is by SQL for now (Coolify gives the database a terminal). There is no admin page.

```sql
-- take one lap off the boards (its id is in the board's answer as lapId); the player cannot overwrite it
update lap_records set hidden = true where id = 123;
-- remove it for good, so the player can post a lap for that track and car again
delete from lap_records where id = 123;
-- block a profile: off every board, no new laps
update players set banned = true where name = 'Somebody';
-- free a name: delete the profile with its laps, drops, garage and save (its races stay, under the name raced)
delete from players where name = 'Somebody';
-- give or take oil drops: always together with a row in the ledger
with p as (select id from players where name = 'Somebody')
  insert into drop_events (player_id, amount, reason, ref) select id, 100, 'admin', '2026-12-16 #1' from p;
update players set drops = drops + 100 where name = 'Somebody';
-- where a player's drops came from
select reason, sum(amount), count(*) from drop_events
  where player_id = (select id from players where name = 'Somebody') group by reason;
-- sign a profile out on every device. With a password the player signs in again; without one the profile is
-- closed to everybody until you make a link as below
delete from player_tokens where player_id = (select id from players where name = 'Somebody');
-- let a player back in who lost the password and every device: make a device link by hand. Put your own secret
-- of 20 to 128 letters and digits in place of the one here, and send the player https://<game>/#profile=<secret>.
-- The link works until they set a new password, which they should do at once (Options, Driver name)
insert into player_tokens (token_hash, player_id)
  select sha256('PUT-A-LONG-RANDOM-SECRET-HERE'::bytea), id from players where name = 'Somebody';
```

There is no email, so the game cannot reset a forgotten password by itself. A player who still has a device signed
in sets a new password there, without the old one. The statement above is for the player who has neither.

## Contents

- [Running it](#running-it)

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
| Player profile: id, name and this device's secret token (online builds) | `localStorage`, and `players` and `player_tokens` in PostgreSQL | `toyzrace.player` |
| Laps waiting to be sent to the leaderboard (online builds) | `localStorage` | `toyzrace.outbox` |
| Single-player drop claims waiting to be sent (online builds) | `localStorage` | `toyzrace.claims` |
| Copy of the player's garage, for offline play (online builds) | `localStorage`, and `garage` in PostgreSQL | `toyzrace.garage` |
| Best Time Trial lap per player, track and car, with its ghost | PostgreSQL | `lap_records` |
| Oil drop balance and every drop paid or spent | PostgreSQL | `players.drops`, `drop_events` |
| Cloud copy of the progress | PostgreSQL | `player_saves` |
| Multiplayer results | PostgreSQL, saved by the relay | `matches`, `match_entries` |
| Rooms and who is in them | relay memory | `server/relay.js` |
| Chat | memory, for the session only | `src/main.js` |

Without an online build or a database, everything in PostgreSQL above is simply missing and the game runs on
`localStorage` alone.

Three facts shaped the design:

- **Without a profile, a player is only a name.** Before phase 0, `playerName` was a 12-character setting, and two
  people could both be "Player". The profile gives every player an id and a unique name.
- **A multiplayer race does not count towards progress.** `onRaceOver` in `src/main.js` skips `progress.record` when
  a room is active. Since phase 2 the relay saves the race to the match history instead.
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

- **The name is asked for once, at the first start.** Leaving the title screen opens a "Choose your name" screen
  before the main menu. Saving it calls `POST /api/players`: the server checks that the name is free and returns a
  profile id and a secret token. Both go into `localStorage` (`toyzrace.player`), which is what ties the name to the
  device. The server keeps only a hash of the token.
- **A password is optional.** The name screen has "Add a password" (6 to 72 characters; the ones everybody tries
  first, and the name itself, are refused). The game offers it once per profile and device, when the player comes
  back to the main menu from a race with three single-player races or 150 XP behind them, and "Not now" is fine: a
  profile works without one. The server keeps a salted scrypt hash, never the password (`server/passwords.js`).
- **Signing in.** On a device without a profile the player types their name. It is taken, and when its owner has a
  password the same screen asks "Is this you?" and takes the password (`POST /api/login`). The drops, the garage
  and the progress are there again. The name is read as when names are given out, so "ana" signs in to "Ana".
- **One token per device.** Creating a profile and signing in each give the device a token of its own
  (`player_tokens`). "Sign out" on the name screen removes this device's token and leaves the others; it is only
  offered when there is a password, because nothing could open the profile again otherwise. A profile keeps 20
  devices; past that the one unused the longest is signed out.
- **A new password signs every other device out.** Setting or changing the password removes all the profile's
  tokens and gives the device that did it a new one. That also ends any device link handed out before, so a link
  that got into the wrong hands is taken back by setting a password.
- **A forgotten password** is replaced on any device that is still signed in: the name screen takes a new one
  without asking for the old one. A player with no such device cannot get back in alone, because there is no email
  to send a reset to. [Running it](#running-it) has the statement that lets them in by hand.
- **Guessing is limited.** A name takes 10 wrong passwords an hour, counted on the name, so trying from many
  addresses does not help; one address may try 30 sign-ins in ten minutes. A device that is signed in is not
  affected by either. Two password hashes are worked out at a time, so a flood of sign-ins cannot starve the relay
  that shares the process.
- **When the server cannot be reached** (no network, or the database is down), that screen offers "Play without a
  name". The player races single player under the local default name and is asked again at the next start. The
  leaderboards and multiplayer open the same screen first, so nobody is on a board or in a room without a name. A
  server without `DATABASE_URL` gives out no names, and the game then keeps its old free-text name field.
- Every later request carries the token. There is no email, and nothing personal is stored beyond the nickname.
- **Names are unique**, 2 to 12 characters (12 is the game's limit today). Otherwise anyone can appear on a board as
  anyone else. Two names are the same when they match after lower-casing and removing spaces, dots, dashes and
  underscores, so "Ana", "ANA" and "A_na" are one name. The server stores that form in `players.name_key`; it is
  worked out in Node, because the database's own `lower()` depends on its locale.
- A name is letters and digits of any alphabet, with single spaces, dots, dashes or underscores between them. Latin,
  Cyrillic and Greek letters cannot be mixed in one name, which stops look-alikes such as a Cyrillic "а" in "Ana".
- Some names are reserved ("Player", "Host", "Bot", "Admin", …), so the default name cannot be used online: the
  player picks a name once. A short list of rude words is refused too (`server/names.js`, plus `NAME_BLOCKLIST`).
- Renaming and banning by hand: see [Running it](#running-it).
- **One name everywhere.** The name on the boards is also the driver name in single player and in multiplayer
  rooms. There is no free-text name field in an online build.
- **Changing it** is done on the same screen, reached from Options, the multiplayer screen and the leaderboards
  ("Driver name"). A new name has to be free like the first one (`PATCH /api/me`, at most 5 changes an hour), and
  the old name becomes free for others at once.
- The relay does not check the name a client sends to a room, so a modified client can still show another name in
  multiplayer. Only the leaderboards are tied to the token.
- **Without a password, losing the token loses the profile.** That happens when site data is cleared. Safari also
  clears a site's storage after about seven days without a visit, unless the game is installed to the home screen.
  A password is the answer to this. For a profile without one there is the device link of phase 3: the token in the
  part of the URL after `#`, which never reaches server logs. The player saves it or opens it on another device.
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
2. The server checks the recording against the claimed time (`server/lapcheck.js`):
   - the sample count fits the lap time, and the samples run from the start of the lap to its end without a gap
     longer than 0.6 s;
   - lap progress starts at the line, ends at the line and passes through every quarter of the track;
   - no step between two samples is faster than the car's top speed with boost (`BOOST_TOP` in `src/cars/car.js`)
     plus 30 %. A few steps may be: a car put back on the road moves in one jump;
   - the average speed over the lap is within the boosted top speed, and the path is at least 55 % of the track's
     length.
3. A floor per track: no lap faster than 60 % of the gold target (`goldLap` in `src/tracks/rules.js`).
4. Rate limits per profile and per address, kept in memory. One address may create 30 names an hour: a classroom
   or a room of friends shares one address, and each of them needs a name.
5. Moderation: a `hidden` flag on a lap and a `banned` flag on a player, set by hand with SQL.

The limits were set against laps the game's own autopilot drove on its hardest setting, in every car class, on every
track: 0.79 to 1.14 of the gold target, 0.74 to 1.05 of the track length, and never more than 1.44 times the car's
top speed between two samples. The first proposal had the floor at 70 %, which is too close to 0.79 for a good human
lap. Progress is allowed to step back for a moment, because honest laps do that where a branch joins the road.
`server/_api_test.mjs` drives the same laps on every run, so a physics change that would make the server refuse
honest laps fails the test.

This stops casual cheating, such as editing a number in a request. It does not stop somebody who forges a whole
believable recording. The defence against that is that every lap on a board can be watched as a ghost, and a row can
be hidden.

**Ghosts.** A 20-second lap is roughly 16 KB as JSON (5 KB gzipped), so it sits in a `jsonb` column next to the lap.
Every stored lap keeps its ghost, which is one per player, track and car; the class filter can then show a lap that
is not the player's overall best and still offer its ghost. On the board screen the player picks any row and races
that ghost in Time Trial, in the car they have selected.

**Offline.** A finished lap goes into an outbox in `localStorage` (`toyzrace.outbox`, the best lap per track and car)
and is sent when the server can be reached. Laps driven before the player has a profile wait there too and are sent
once the profile exists. A lap slower than what the server already has for that track and car is not sent at all.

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
- The relay shows a player under their profile's name once it has checked the token, whatever name the client sent.
- **Built as:** the list is on the Multiplayer screen ("Match history"). It shows place, track, date, best lap (with a
  mark when it was the race's fastest) and the drops the race paid; the selected race's full standings are under it.

### 3.4 Cloud save (phase 3)

`toyzrace.progress` is one small object: counters (races, wins, podiums), best laps and Stunt Park scores per track,
and the chosen paints. A copy per profile gives two things: progress follows the player between phone and desktop,
and it survives a storage wipe.

Merging two copies needs no conflict screen, because every field only moves one way. Counters take the larger value,
best laps the smaller, Stunt Park scores the larger, and a flag stays on once it is set. Races played offline on two
devices at the same time can go uncounted this way, which is acceptable for totals that only unlock paint. The client
merges and uploads. The server stores the object as `jsonb` with a size limit and does not validate it.

Settings stay per device: quality, frame rate and touch options describe the device, not the player.

**Built as:** when the game starts with a profile, it reads the saved copy, merges it into this device's
(`mergeProgress` in `src/core/progress.js`) and sends the result back. After that every change is sent a few seconds
later. The chosen paints and the "unlock all" switch are this device's.

**The device link** (the recovery link of section 3.1) is on the name screen: "Use on another device" shows
`https://<game>/#profile=<token>`. Opening it asks "Use <name> on this device?" and then takes over the profile with
its drops, garage and progress. The token is after `#`, so it never reaches a server log, and the game removes it from
the address bar at once. Anyone with the link can use the profile, and the screen says so. The link carries this
device's token, so both devices then share one. Once the profile has a password the screen offers "Sign out" in
place of the link: the name and the password do the same job, and setting the password ended the links from before.

### 3.5 Oil drops and the garage (phase 4)

The first proposal was paint only. The garage that was built goes further, as asked: paint, parts that change the
numbers, and another car's signature power, all bought with **oil drops**, a currency the server keeps.

**Earning drops** (`src/online/rewards.js`, one table for the server and the game):

| Source | Drops | Limits |
| --- | --- | --- |
| A new profile | 150 | once; profiles made before this phase got the same |
| Multiplayer race | 50 / 40 / 30 / 20 by place, 5 without a finish | only with 2 or more humans and at least 12 s a lap since the start; 600 a day |
| Leaderboard: a better lap | 15 | once per track a day |
| Leaderboard: first time in the top 10 | 60 | once per track |
| Leaderboard: first time first | 200 | once per track |
| Single-player race | 8 / 5 / 4 by place, 2 for any other finish; 2 for a Time Trial or Stunt Park session; +5 for a new medal | 80 a day |

Multiplayer and the boards pay the most because the server stands behind them: the relay knows who raced, and every
lap passes the lap checks. Single player pays little and has the lowest cap, because the game reports those races
itself and nothing can check them. A time estimated when a race ended (the car never crossed the line) pays like a
car that did not finish, so sitting still earns 5.

**Spending them** (`src/cars/tuning.js`, also shared): each purchase is for one car.

| Slot | Parts (price) | Effect |
| --- | --- | --- |
| Engine | Stage 1 (100), Stage 2 (250), Stage 3 (600), each needing the one before | top speed +2 / 4 / 6 %, acceleration +5 / 10 / 15 % |
| Turbo / nitro | Turbo (200), Nitro (450) | acceleration, and a stronger boost from pickups and powers (+10 / +30 %) |
| Spoiler | Lip (60), Wing (150), GT wing (350) | grip +4 / 8 / 12 %; the bigger wings cost a little top speed |
| Wheels | Sport (80), Chunky (200), Slicks (250) | steering, grip, or weight and grip |
| Power | any other car's signature power (300) | the car fires that power instead of its own |
| Paint | the paint shop (80) | any colour, trim colour and finish |

Parts are drawn on the car (`src/cars/mesh.js`: spoilers and wheel styles) and change the numbers the physics reads
(`tunedDef`). The garage screen shows the stat bars moving as parts are tried on; ENTER buys (after a second press)
or fits.

**Fairness.** Parts count in races, championships, elimination, Stunt Park and multiplayer. Time Trial runs every car
on its stock numbers with the player's paint (`looksOnly`), so leaderboard laps stay comparable and the lap checks
are unchanged. In multiplayer each player's build travels in the room `meta`, and every machine builds the cars from
it, so everyone sees the same parts and paint.

**Server side.** The balance is a column on `players`, and every change is a row in `drop_events`, unique per
(player, reason, ref): a reward cannot be paid twice and a part cannot be bought twice. A purchase locks the player's
row, so two purchases at once cannot spend the same drops. The garage (`garage` table) is checked on every fit: only
owned parts can be fitted.

**Stock paints stay.** The three paints per car that are unlocked by playing (finish, win, gold) are still there
for players without a profile or offline. The paint shop is per car and costs drops.

### 3.6 Friends (multiplayer builds)

A friend list makes it easy to race the same people again. It is kept per player in `friend_links`, one row for
each side of a link: asking someone makes a `sent` row for the asker and a `received` row for the other player.
When the other player adds back (or presses Accept) both rows become `friends`. Removing a friend, turning down a
request or taking one back deletes both rows. A player can have 100 friends and open requests at most, and send 40
requests an hour.

Friends are found by driver name (compared the same way as when names are given out, 3.1), or picked from the
humans of the player's last 10 multiplayer races. Who is online is not stored: the relay knows it from the open
presence sockets and reads the list from the API (`friendIds`) when a player says hello. Parties are not stored
either; they live in the relay's memory like rooms.

### 3.7 Career (levels, challenges, seasons, the event, ranked)

The rules live in `src/online/career.js`, shared by the server and the game, so both show the same numbers.

- **XP and level.** Every race pays XP: a single-player race by its place (60 for a win down to 25), capped at 600 a
  day; a multiplayer race more (150 for a win down to 65, 30 for a car that did not finish), with no cap. Each
  payment is a row in `xp_events`, unique per `(reason, ref)` like `drop_events`, and `players.xp` keeps the total.
  Levels go to 50; each one needs 60 XP more than the last. Levels unlock cosmetics (boost trail and flame colours,
  horns, nameplate frames, and the gold ultimate banner at 40). The player's pick is `players.cosmetics.look`, and
  `PUT /api/me/look` only accepts what the level (or a season) has unlocked.
- **Car mastery.** The XP of a race also goes to its car (`car_mastery`), levels 1 to 5.
- **Daily challenges.** Three a day per player, picked from ten by a hash of the day and the player, so they need
  no table of their own. A race adds its counters (tricks, hits, ultimates, items, drift boosts, places) to the
  day's row in `challenge_days`; a finished challenge pays XP and drops once. The first challenge of a day moves the
  streak (`players.streak`, `streak_day`); every 7th day in a row pays 1000 XP and 300 drops. A missed day starts it
  again. Multiplayer places count from the relay's result; the game adds the race's other counters with a claim of
  mode `mp`, which pays nothing itself.
- **Seasons.** Eight weeks each, from 7 December 2026. All XP also counts for the season (`season_progress`); every
  600 XP is a tier, up to 30. A tier pays 40 drops (150 every fifth), and tiers 10, 20 and 30 a season-only
  cosmetic, kept for good in `players.cosmetics.season`.
- **The weekly event.** One track and one twist a week (Overcharge, Double trouble, Rocket rain), the same for
  everyone. A finished 3-lap single-player race on it scores 10-8-6-5-4-3-2-1 (10 a day at most, in
  `event_results`); the board adds up each player's best five.
- **Ranked.** A rating per season (`ranked`), starting at 1000. A Ranked room's race moves the ratings of the people
  in it (an Elo sum against every other car; a bot counts half), and only with two people or more. The first five
  races are placements and move more. Tiers go from Bronze to Champion; a new season starts from halfway between the
  last rating and 1000. The relay matches Ranked players within 250 points, wider the longer a room waits.

### 3.8 Achievements, collection, rivals, crews and cups

The rules live in `src/online/extras.js`; the server side is `server/extras.js` (migration `008_extras.sql`).

- **Lifetime counters.** `player_stats.stats` adds up every race of a profile: races, wins, podiums, online races
  and wins, tricks, hits, ultimates, items, drift boosts, night, rain and mirror races, battles, and the tracks
  driven. A single-player race is counted from its claim; an online race from the relay's result, and its claim adds
  what only the game knows (counters, night / rain / mirror, the car and paint). A claim is counted once: a row in
  `drop_events` with reason `claim` marks it.
- **Achievements.** About 45, each a goal on one counter or fact (level, friends, cars driven, best streak, car
  mastery, ranked games, wins over one rival, crew, cups, ghost wins). Checked after every race and when the game
  reads `GET /api/me/extras`. A new one is a row in `achievements` and pays its drops once.
- **Collection book.** `collection` has a row for every car and paint job the player finished a race in. Filling
  25, 50, 75 and 100 % pays drops and XP once each.
- **Welcome back.** `players.last_race_at` is stamped by every finished race. A gap of three days makes the next
  race pay double XP and adds one `players.paint_vouchers`: the next paint shop costs nothing.
- **Rivals.** `rivals` keeps wins and losses between two profiles (a row for each side), moved by every online race
  that pays. `GET /api/me/rivals?ids=` gives the record against the players of a lobby. The relay lets a player
  invite a rival into a room like a friend (a rematch).
- **Ghost challenges.** `POST /api/me/challenges` makes a link code for the caller's best lap on a board.
  `GET /api/challenges/:code` is public and names the lap to race. A lap posted with `challenge: code` that beats
  the owner's best is a row in `ghost_challenge_wins`; the owner reads it in `extras.news` until
  `POST /api/me/news/seen`.
- **Crews.** Up to 20 players, a name and a 2 to 4 character tag (both unique, checked against the name blocklist).
  Open crews are joined directly, closed ones by invite. Races score for the crew each week (`crew_scores`): an
  online race 12 points down to 1 by place, a single-player race 2, capped at 30 a day. The relay puts the tag in
  the peer list for name plates.
- **Weekend cups.** A cup is open on Saturday and Sunday (UTC): four races on four tracks picked by the weekend
  number. The relay runs it in public rooms (`quick` with mode `cup`), keeps the points table, and after the fourth
  race calls `recordCup`. `cup_results` keeps a player's best finish of the weekend; places 1 to 3 are the trophies.
  XP and drops are paid once a weekend, with the difference when the finish improves.

### 3.9 What stays out of the database

- **Single-player races, one by one.** There are many of them, they are against bots, and they are played offline, so
  each one would have to be queued and uploaded later. The totals worth keeping (races, wins, podiums, medals, best
  laps) are already in `progress` and travel with the cloud save. Time Trial bests go to the leaderboard. Each race
  is reported once for its oil drops, and only the drops are kept.
- **Chat.** The game tells players that chat is not saved. Keep it that way.
- **Live room state.** Rooms last minutes and belong in the relay's memory.
- **Settings.** Per device.

## 4. Schema

Times are whole milliseconds. Every table below exists (`server/migrations/001…009`) and is tested on PostgreSQL 16.

```sql
-- A player profile. No email. Each device holds a secret token; a password is optional.
create table players (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 12),
  name_key     text not null unique,           -- the name as it is compared: see 3.1
  pass_hash    text,                           -- scrypt hash of the password ('scrypt$15$8$1$salt$key'), or null
  banned       boolean not null default false,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- One row per device signed in to a profile.
create table player_tokens (
  token_hash   bytea primary key,              -- SHA-256 of the device's token; the token itself is never stored
  player_id    uuid not null references players (id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

-- A player's best Time Trial lap per track, car and ruleset.
create table lap_records (
  id          bigint generated always as identity primary key,
  player_id   uuid not null references players (id) on delete cascade,
  track_id    text not null,
  ruleset     int  not null,                   -- raised in code when a track or the physics change lap times
  car_id      text not null,
  car_class   text not null check (car_class in ('Rookie', 'Amateur', 'Pro')),
  lap_ms      int  not null check (lap_ms > 0),
  ghost       jsonb,                           -- the lap as src/core/ghost.js records it: { s, color, accent }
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

-- Oil drops: the balance on players, every change in a ledger.
alter table players add column drops int not null default 0 check (drops >= 0);
create table drop_events (
  id         bigint generated always as identity primary key,
  player_id  uuid not null references players (id) on delete cascade,
  amount     int  not null,           -- + earned, - spent
  reason     text not null,           -- welcome | match | pb | top10 | record | single | buy
  ref        text not null,           -- what for: a match id, track:day, car:slot:part ...
  created_at timestamptz not null default now(),
  unique (player_id, reason, ref)
);

-- What a player bought for each car, and what is fitted.
create table garage (
  player_id  uuid not null references players (id) on delete cascade,
  car_id     text not null,
  owned      jsonb not null default '{}',
  build      jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (player_id, car_id)
);

-- Friends: one row per side of a link (3.6).
create table friend_links (
  player_id  uuid not null references players (id) on delete cascade,
  friend_id  uuid not null references players (id) on delete cascade,
  state      text not null check (state in ('sent', 'received', 'friends')),
  created_at timestamptz not null default now(),
  primary key (player_id, friend_id),
  check (player_id <> friend_id)
);

-- The career (3.7). players gets: xp bigint, cosmetics jsonb ({ look, season }), streak int, streak_day date.
create table xp_events (
  id bigint generated always as identity primary key,
  player_id uuid not null references players (id) on delete cascade,
  amount int not null, reason text not null, ref text not null,
  created_at timestamptz not null default now(),
  unique (player_id, reason, ref)
);
create table car_mastery (player_id uuid, car_id text, xp int, primary key (player_id, car_id));
create table challenge_days (player_id uuid, day date, progress jsonb, done jsonb, primary key (player_id, day));
create table season_progress (player_id uuid, season int, xp int, primary key (player_id, season));
create table ranked (player_id uuid, season int, rating int, games int, peak int, updated_at timestamptz, primary key (player_id, season));
create table event_results (id bigint primary key, player_id uuid, week int, points int, ref text, created_at timestamptz, unique (player_id, week, ref));
```

(The career tables in full, with their foreign keys and indexes, are in `server/migrations/007_career.sql`.)

Saving a lap keeps it only when it is faster than the stored one:

```sql
insert into lap_records (player_id, track_id, ruleset, car_id, car_class, lap_ms, ghost)
values ($1, $2, $3, $4, $5, $6, $7)
on conflict (player_id, track_id, ruleset, car_id) do update
  set lap_ms = excluded.lap_ms, ghost = excluded.ghost, set_at = now()
  where excluded.lap_ms < lap_records.lap_ms
returning id;   -- no row back: the stored lap was already as fast
```

The top 10 of a track is each player's best lap in any car. `$3` is a car class, or null for all classes. The
server's query also numbers the rows, so the same statement gives the caller's own rank when it is below the top 10;
equal times rank in the order they were set:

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

Everything is under `/api`, in JSON. A request that needs a profile sends `Authorization: Bearer <token>`. All of it
is built (`server/api.js`).

| Request | Does |
| --- | --- |
| `GET /api/status` | `{ ok, rulesets, boardSize }`. `ok` is false while the database cannot be reached |
| `POST /api/players` | Create a profile from `{ name }`. Answers `{ id, name, createdAt, token, hasPassword }`; 409 `name_taken` with `hasPassword` (its owner can sign in); 400 `bad_name` with a `reason` |
| `POST /api/login` | Sign in on this device with `{ name, password }`. Answers like a new profile, with a token for this device; 401 `wrong_password` (also for a name nobody has and a profile without a password); 429 after too many wrong ones |
| `GET /api/me`, `PATCH /api/me`, `DELETE /api/me` | Read (`{ id, name, createdAt, drops, hasPassword }`), rename (`{ name }`) or delete the profile |
| `PUT /api/me/password` | Set or change the password from `{ password }`; the old one is not asked for. Signs every other device out and answers `{ token, hasPassword }` with this device's new token; 400 `bad_password` with a `reason` |
| `DELETE /api/me/session` | Sign this device out. 204; 409 `no_password` for a profile without a password |
| `GET /api/leaderboards/:trackId?class=` | `{ trackId, ruleset, class, total, entries, me }`. `entries` is the top 10: `{ rank, lapId, name, carId, lapMs, setAt, you }`. With a token, `me` is the caller's own row |
| `POST /api/laps` | Send a Time Trial lap: `{ trackId, ruleset, carId, lapMs, ghost: { s, color, accent } }`. Answers `{ kept, lapId, lapMs, bestMs, rank, total }`; 422 `lap_rejected` with a `reason` when it fails a check; 409 `ruleset` when the game is out of date |
| `GET /api/laps/:id/ghost` | The recording of one lap on a board: `{ lapId, trackId, ruleset, carId, name, lapMs, ghost }` |
| `GET /api/me/matches?before=` | Match history, 20 at a time: `{ matches: [{ id, trackId, position, cars, humans, carId, finished, finishMs, bestLapMs, fastestLapMs, drops }], more }` |
| `GET /api/matches/:id` | Full standings of one match, with `you` on the caller's row |
| `GET /api/me/save`, `PUT /api/me/save` | Cloud save: `{ progress }`, at most 64 KB |
| `GET /api/me/garage` | `{ drops, cars: { carId: { owned, build } } }` |
| `POST /api/me/garage/buy` | `{ carId, slot, id }` with `slot` a part slot, `power` or `paint`. Answers `{ drops, price, car }`; 409 `not_enough`, `owned` or `needs_part` |
| `PUT /api/me/garage/:carId` | Fit `{ build }`; 409 `not_owned` with the part that is missing |
| `POST /api/me/claims` | Report single-player results `{ claims: [{ id, mode, position, total, finished, medal, carId, trackId, event, stats }] }` (20 at most; mode `mp` adds a multiplayer race's counters). Answers `{ earned, drops, settled, career }`, `career` being `{ xp, total, level, levelBefore, into, need, unlocks, challenges, streak }` |
| `GET /api/me/career` | `{ level, look, owned, mastery, today: { day, challenges, streak, streakDone }, season, ranked, event }` |
| `PUT /api/me/look` | Pick cosmetics `{ look: { trail, flame, horn, frame, gold } }`; 409 `locked` for one not unlocked yet. Answers `{ look }` |
| `GET /api/events/current` | This week's event: `{ week, trackId, twist, start, end, entries: [{ rank, name, points, races, you }], me }` |
| `GET /api/ranked/top` | The season's ranked top 10: `{ season, entries: [{ rank, name, rating, tier, you }] }` (placements done) |
| `GET /api/me/friends` | `{ friends: [{ id, name, state }], recent: [{ id, name }] }`: friends and open requests (`state` is `friends`, `sent` or `received`), and humans from the last 10 races who are not on the list |
| `POST /api/me/friends` | Add `{ name }` or `{ id }`: sends a request, or takes theirs. Answers `{ id, name, state }`; 404 `not_found`, 400 `self`, 409 `friends_full` |
| `DELETE /api/me/friends/:id` | Remove a friend, turn down or take back a request. 204 |

`POST /api/players` and `GET /api/me` also give the balance (`drops`), and `POST /api/laps` answers with
`drops: { earned, why, balance }`.

Other answers: 401 without a valid token, 403 `banned`, 413 for a body over the limit (400 KB for a lap), 429
`slow_down` with `Retry-After`, 503 `unavailable` while the database is down, and 404 `online_disabled` on a server
without `DATABASE_URL`.

The relay protocol (WebSocket, not HTTP) has three additions (`src/types/relay-protocol.d.ts`). Older relays ignore
them, and older clients keep working with the new relay.

- `host` and `join` take an optional `auth` field with the token.
- A host-only frame, `{ t: 'result', trackId, laps, difficulty, entries }`, once per locked race.
- From the relay, `{ t: 'reward', matchId, drops, balance, career, rank }` to each player with a profile once the race
  is saved (`career` as in a claim's answer; `rank` is `{ rating, delta, games, tier, tierBefore, placementsLeft }` after
  a Ranked race, else null).

## 6. Changes in the code

Built in phases 0 and 1:

| Where | What |
| --- | --- |
| `server/db.js` | Connection from `DATABASE_URL`, migration runner |
| `server/migrations/*.sql` | `players` and `lap_records` |
| `server/api.js` | The `/api` routes and rate limits. `createApi()` gives `handle(req, res)`, the same shape as `handleMpInfo` |
| `server/names.js`, `server/lapcheck.js` | The name rules and the lap checks |
| `server/standalone.js` | Calls the API first, before the static files and the fallback to `index.html`. Without `DATABASE_URL`, `/api` answers 404 and the game runs as it did |
| `vite.config.js` | Mounts the API in dev and preview next to the relay. `/api` is in `navigateFallbackDenylist`, so the service worker never answers it with `index.html`. Defines `__ONLINE__` |
| `src/flags.js` | The `ONLINE` build flag, in the same pattern as `MULTIPLAYER`: off means the client code is not in the bundle |
| `src/online/index.js` | API client: profile and token, the outbox in `localStorage`, leaderboard and ghost requests |
| `src/tracks/rules.js` | Ruleset, length and gold lap per track, as plain data the server can import without three.js |
| `src/core/ghost.js` | Hands out the recording of the lap just finished, and plays a downloaded ghost in place of the player's own |
| `src/main.js` | Sends the lap from the `race.on('lap')` handler in Time Trial, shows the rank, starts a race against a board's ghost |
| `src/ui/react/` | `Online.jsx` and `onlineModel.js`: the leaderboard and profile screens. Main menu entry, a rank line and a Leaderboard button on the Time Trial results |
| `server/_api_test.mjs` | Plain-Node tests. The API part needs a PostgreSQL in `TEST_DATABASE_URL` and is skipped without one |

Built in phases 2 to 4:

| Where | What |
| --- | --- |
| `server/migrations/003…005` | `matches` and `match_entries`, `player_saves`, the drop balance with `drop_events`, and `garage` |
| `server/api.js` | The routes above, `grant()` for every drop paid, and `authenticate` / `recordMatch` for the relay |
| `server/relay.js`, `server/standalone.js`, `vite.config.js` | The relay checks tokens, notes who is in a race when the host locks the room, and saves the host's `result` |
| `src/online/rewards.js`, `src/cars/tuning.js` | What earns drops; the parts, prices and their effect. Plain data shared by the server and the game |
| `src/cars/car.js`, `src/cars/mesh.js`, `src/race/` | A car takes a `build`: tuned numbers, the chosen power, parts drawn on the body. Remote cars carry their build |
| `src/online/index.js` | Balance, garage cache, purchases and fitting, single-player claims (kept until sent), cloud save, match history, device link |
| `src/core/progress.js` | `mergeProgress`, `data` and `adopt` for the cloud save |
| `src/main.js` | Builds go into races (stock numbers in Time Trial), the host sends `result`, rewards are shown, the cloud save syncs, `#profile=` links open |
| `src/ui/react/` | `Drops.jsx` (the oil drop icon), the Garage and Match history screens and the device link in `Online.jsx`, the balance on the main menu, "+N oil drops" on the results |

Built in phase 5 (sign-in with a password):

| Where | What |
| --- | --- |
| `server/migrations/009_passwords.sql` | `players.pass_hash`, the `player_tokens` table, and the move of every profile's token into it |
| `server/passwords.js` | The rules for a new password, and scrypt hashing with a limit on how many run at once |
| `server/names.js` | `nameKey`: the name a player signs in with, read like the name that was given out |
| `server/api.js` | `POST /api/login`, `PUT /api/me/password`, `DELETE /api/me/session`; tokens are looked up in `player_tokens` (requests and the relay's `authenticate`) |
| `src/online/index.js` | `login`, `setPassword`, `signOut`, `hasPassword`; whether the offer was made is kept with the profile on the device |
| `src/ui/react/` | The name screen (`Online.jsx`, `onlineModel.js`): the password row, "Is this you?", "Sign out", the offer after a few races. `items.jsx`: a text row can be a password, with Show / Hide |

## 7. Coolify

- **Database:** add a PostgreSQL resource in the same project. Keep it off the public network, and give its internal
  URL to the app as `DATABASE_URL`.
- **Backups:** the server is your own machine, so turn on Coolify's scheduled database backups and send them
  somewhere else (S3-compatible storage). A leaderboard lost with a dead disk does not come back.
- **Same address:** the API is served by the same process and domain as the game and the relay. There is nothing new
  to route in Coolify.
- **Migrations** run when the app starts, before it listens, inside one transaction. If the database cannot be
  reached at that moment, the server waits 20 seconds, then serves the game anyway: the API answers 503 and keeps
  trying in the background, so a database restart does not take the game down.
- **One instance:** rooms are in the relay's memory, so the app already has to run as a single instance. The database
  does not change that, and a redeploy still closes open rooms.
- **Build variables:** `VITE_ONLINE=1` next to `VITE_MULTIPLAYER=1`. Both are read at build time. A game built with
  `VITE_ONLINE=1` on a server without `DATABASE_URL` shows the leaderboards as not set up.
- **Proxy:** rate limits count per visitor address, read from the `X-Forwarded-For` header Coolify's proxy adds. See
  `API_PROXY_HOPS` in [Running it](#running-it) if another proxy stands in front.
- **Size:** small. A match is a few kilobytes with its rows. Ghosts are the bulk: 1,000 players with a ghost on all
  six tracks is about 100 MB before compression.

## 8. Order of work

| Phase | What | Size |
| --- | --- | --- |
| 0 | **Built.** Foundation: `server/db.js`, migrations, the `/api` routes, the `ONLINE` flag, profiles (create, rename, delete), the client module with token and outbox | Medium |
| 1 | **Built.** Leaderboards: rulesets, lap upload and checks, the board screen with class filter and own rank, ghost download and "race this ghost" | Medium; most of it is UI |
| 2 | **Built.** Match history: `auth` and `result` in the relay, the two tables, the list on the Multiplayer screen | Medium |
| 3 | **Built.** Cloud save and the device link | Small |
| 4 | **Built.** Oil drops and the garage: parts, powers and paint, in single player and multiplayer | Large |
| 5 | **Built.** Sign-in with the driver name and an optional password, one token per device, sign out | Medium |
| Later | Stunt Park boards. An optional recovery email for a forgotten password, or passkeys | |

Each phase can ship without the next one. Phases 1 and 2 do not depend on each other.

## 9. Decisions for you

Hosting is settled: everything runs on Coolify. Two choices were built as recommended and can still be changed:

1. **Names.** Unique. The alternative is free names with possible duplicates on the boards.
2. **Boards.** One per track with a class filter. The alternative is a separate board for every car; the table
   already keeps one lap per car, so this would be a change to the query and the screen only.

Settled by building them:

3. **Custom cars.** Paint, parts that change the numbers, and powers, bought with oil drops; stock numbers in Time
   Trial.
4. **Single-player history.** Not kept; single-player races only pay drops.

Open, to tune after real play: the drop amounts and prices (one table each, in `src/online/rewards.js` and
`src/cars/tuning.js`; the server reads the same files, so a change is one redeploy).
