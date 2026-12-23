# Toyz Race — split screen with phones as controllers

Status: **built** on the branch `feature/split-screen-mode` (section 10 says what is where). Decisions: section 9.

## Summary

One screen (a TV's browser, or a MacBook connected to the TV) runs the whole race. Up to 6 people play on it at once,
each in their own part of the screen. Each player's phone is their controller: they scan a QR code on the TV, type a
name, pick a car, and drive with big on-screen arrows, an on-screen steering wheel, or by tilting the phone.

A split-screen session is **local and temporary**. Names, seats and results live in the TV's memory and in the relay's
memory for as long as the session lasts; each phone only remembers its own last name. Nothing goes to the database: no profiles, no leaderboard laps, no match
history, no oil drops, no challenges.

## Contents

1. [How it feels to the players](#1-how-it-feels-to-the-players)
2. [Architecture](#2-architecture)
3. [Screen layouts](#3-screen-layouts)
4. [The phone controller](#4-the-phone-controller)
5. [Messages](#5-messages)
6. [Changes in the code](#6-changes-in-the-code)
7. [Risks](#7-risks)
8. [Order of work](#8-order-of-work)
9. [Decisions made](#9-decisions-made)

## 1. How it feels to the players

1. On the TV: main menu → **Split screen**.
2. Pick the number of players: **1, 2, 3, 4, 5 or 6**. The number is chosen here, on the TV, not counted from who
   joins.
3. The TV splits right away into the layout of the race (see [Screen layouts](#3-screen-layouts)). **Every part of
   the screen shows its own QR code**: "Player 3 — scan to join". So each player already sits where their view will
   be during the race.
4. Each player scans the QR code in their part of the screen. A web page opens on the phone (no app to install),
   and that phone belongs to that seat.
5. The phone asks for a name (filled in with the last name used on that phone, and the player can change it) and becomes a controller. On the TV, that seat's QR code is replaced by the player's
   name. Every player starts with **tilt off**, steering with the arrows; tilt is one tap away (see
   [The phone controller](#4-the-phone-controller)).
6. Car choice: **all 16 cars**, whatever is unlocked on this device. The player's part of the TV shows a big car;
   the phone has ◀ ▶ and **Ready**. Cars race in their stock look and stats (no profile, so no garage parts or
   paints).
7. When every seat is ready, player 1 picks the map (their phone works as the TV remote: ◀ ▶ and OK).
8. The race starts. The screen is split into one view per player. Each phone steers with arrows or a wheel (tilt on
   top if wanted), with buttons for brake, drift, item and power. The car accelerates by itself: there is no gas
   button.
9. Results show on the TV. "Again", "Change map" or "Change cars". Closing the session on the TV forgets everything.

**It is a Single Race, only with people.** The same race as the Single Race mode (laps, items, signature powers,
every track), nothing else changes. No other modes for now.

**Phones only.** Every player drives with a phone; keyboards and gamepads on the TV or computer do not take a seat.

**No bots.** Only the people playing are in the race: pick 4 players and 4 cars race, one per view. One player is a
valid choice too: the whole screen for one car alone on the track, with the phone as the gamepad.

## 2. Architecture

The TV is the only place the game runs. Phones are thin controllers: they draw no 3D and know nothing about the race.
They send input and receive a little state back (the car's colours, place, lap, item).

```
 Phone 1 … Phone 6                       Coolify (existing Node server)                 TV / MacBook
┌──────────────────┐                   ┌──────────────────────────────┐               ┌──────────────────────────┐
│ pad.html         │  WSS /mp          │ server/relay.js              │  WSS /mp      │ the game (index.html)    │
│ (no three.js)    │ ── input 30 Hz ──►│ room kind 'couch':           │ ─────────────►│ runs every car locally   │
│ tilt + buttons   │                   │ forwards messages only,      │               │ N cameras, N viewports   │
│ name, car pick   │ ◄── seat state ── │ private, never saved         │ ◄──────────── │ one HUD per viewport     │
└──────────────────┘                   └──────────────────────────────┘               └──────────────────────────┘
```

Why this shape:

- **Phones cannot talk straight to the TV.** A browser cannot open a server, so the messages need a meeting point. The
  relay already exists, already does rooms with 4-letter codes, and already forwards messages without reading them.
  Split screen reuses it with a new room kind.
- **The TV simulates all cars**, exactly like a single-player race today, only with several cars that take their
  controls from phones instead of from the AI. There is no network sync of the race itself, so there is no rubber
  banding between devices and no puppets.
- **Phones stay light.** The controller page is a separate small page (`pad.html`), not the game. It loads in a
  second and does not need WebGPU.

Network path: the controller messages go phone → relay → TV. The relay runs on your own Coolify server; if that server
is on the same home network as the TV and the phones, the hop is a few milliseconds. A later step can switch the
input to a direct WebRTC data channel between phone and TV (the relay then only introduces them), which removes the
server hop altogether. That is an optimisation, not a requirement.

## 3. Screen layouts

The rule: every player gets the **same size** view (fair), and the views are as close to 16:9 as possible. When the
grid has one spare cell, that cell shows the **mini-map and the standings** instead of being empty.

| Players | Grid (columns × rows) | One view on a 16:9 TV | Spare cell |
| --- | --- | --- | --- |
| 1 | 1 × 1 | 16:9 (full screen) | — |
| 2 | 2 × 1 (side by side) | 8:9 | — |
| 3 | 2 × 2 | 16:9 | map + standings |
| 4 | 2 × 2 | 16:9 | — |
| 5 | 3 × 2 | 1.19 : 1 | map + standings |
| 6 | 3 × 2 | 1.19 : 1 | — |

```
 2 players        3 players        4 players        5 players            6 players
┌─────┬─────┐    ┌─────┬─────┐   ┌─────┬─────┐   ┌───┬───┬───┐       ┌───┬───┬───┐
│     │     │    │ P1  │ P2  │   │ P1  │ P2  │   │P1 │P2 │P3 │       │P1 │P2 │P3 │
│ P1  │ P2  │    ├─────┼─────┤   ├─────┼─────┤   ├───┼───┼───┤       ├───┼───┼───┤
│     │     │    │ P3  │ map │   │ P3  │ P4  │   │P4 │P5 │map│       │P4 │P5 │P6 │
└─────┴─────┘    └─────┴─────┘   └─────┴─────┘   └───┴───┴───┘       └───┴───┴───┘
```

Notes:

- With 2 players the screen is split **vertically: side by side**, each player in their own half (decided).
  Side by side and top/bottom are equally far from 16:9 (8:9 vs 32:9). Side by side gives each player a taller,
  narrower view: more road ahead, less to the sides. The camera's field of view makes up for the narrower width (see
  below). Top/bottom can still be a setting later if it is wanted.
- On a screen that is not 16:9 (a MacBook is 16:10) a small function picks, for each player count, the grid whose
  cells are closest to 16:9. It is a pure function in `src/couch/layout.js` with a unit test.
- **Field of view per cell.** three.js sets the vertical field of view. In a narrow cell (8:9 with 2 players, 1.19:1
  with 5–6) the same vertical value would give a tunnel, and in a very wide one a fish-eye picture. Each camera's vertical FOV is set so its
  *horizontal* FOV matches what the game uses on 16:9 today, within limits.
- Thin 4 px dividers in the seat colour, and a name tag in the corner of each view, so everyone finds their view fast.

## 4. The phone controller

### Tilt steering (yes, it is possible)

Phones expose the gravity vector to web pages (`devicemotion`, `accelerationIncludingGravity`). Held sideways like a
steering wheel, the angle of gravity in the screen plane is the wheel angle:

```
angle = atan2(gravity.x, gravity.y)   (corrected for which way the phone is turned)
steer = curve(clamp((angle - centre) / 35°, -1, 1))
```

- **Centre**: taken when the player turns tilt on (and again from a "re-centre" button), so any natural hold works.
- **Filtering**: a light low-pass filter against hand shake, a small dead zone (about 3°) in the middle, and a curve
  so small tilts give fine control and the last part of the range turns hard.
- **Range**: about ±35° for full lock; a sensitivity slider on the phone changes it.
- **iPhone**: motion data needs a permission prompt (`DeviceMotionEvent.requestPermission()`), and it can only be
  asked from a tap. The first tap on the Tilt button is that tap. Android Chrome gives the data without asking.
- **HTTPS only**: browsers give motion data only on secure pages. Production needs a domain with a certificate on
  Coolify (it issues one for an app with a domain); local testing on a phone needs HTTPS too (see [Risks](#7-risks)).
- **Fallback**: if the sensor is missing or the permission is refused, tilt stays off and the arrows steer.

### Steering: arrows or wheel, tilt on or off

The left side of the controller steers. A switch at the top picks **how**: **Arrows** or **Wheel**. Every player
starts on Arrows. Tilt is a separate button that works with either.

- **Arrows** (the default): big ◀ and ▶ buttons, full left, straight or full right, like the touch controls on a
  phone today (`src/ui/touch.js`).
- **Wheel**: a real-looking steering wheel drawn on the left side, about as tall as the screen. The player puts one
  finger on it and turns it in a circle, left or right, like a real wheel; the car turns as far as the wheel is
  turned. Let go and the wheel springs back to straight, as a car's wheel does. Unlike the arrows this is gradual
  steering: a little turn of the wheel is a gentle curve, a big turn is a sharp one.
- **Tilt** (off at the start): tilting the phone steers left and right. Turning it on takes a new centre from how
  the phone is held at that moment, so the car does not jerk to one side. **While a finger is on the arrows or the
  wheel, the finger wins over the tilt**; when it lets go, the tilt steers again.

All three can be changed **in the middle of a race**: each is one tap, and the side the thumb is on never moves, so
the right-hand buttons stay exactly where they were.

How the wheel works inside:

```
finger angle  = atan2(finger − wheel centre)       (each move adds the change in angle,
wheel angle   = clamp(sum of changes, −135°, +135°)  so going past the bottom is fine)
steer         = curve(wheel angle / 135°)          −1 … 1, sent to the game like the arrows
```

- One finger turns it. The finger can slide off the wheel and keep turning (the page keeps following that finger
  until it lifts).
- A touch very near the centre does not count until the finger moves out a little, so the wheel cannot spin wildly.
- The wheel is drawn as a picture (SVG) and turned with a CSS rotation: cheap, smooth on any phone, and it can look
  like the toy cars' own wheels (in the car's colours, with a horn button in the middle that plays the horn).
- About ±135° from straight to full lock, so a quick flick of the finger is enough for a sharp turn.

The action buttons are the game's own controls:

| Button | What it does in the game |
| --- | --- |
| **◀ ▶** or **wheel** | steer (always on the left side) |
| **Brake** | brake, and reverse when held |
| **Drift** | handbrake slide (drift boosts) |
| **Item** | use the item picked up from a crate |
| **Ultimate** | the car's signature power, once the style meter is full |
| **Arrows / Wheel** | which one steers |
| **Tilt** | tilt steering on / off (and a new centre when it goes on) |

### Layout (phone held sideways)

The left thumb steers. The right thumb has brake and drift on the bottom row and item and ultimate above them. The
car always accelerates by itself (as with the game's own touch controls): there is **no gas button**, Brake slows
down and reverses.

Arrows:

```
┌────────────────────────────────────────────────────────────┐
│ ●3   2nd/3  Lap 2/3        [ ARROWS | wheel ]  [ TILT ]    │
│ [         ] [         ]              [ ITEM  ] [ ULTIMATE ]│
│ [    ◀    ] [    ▶    ]              [ DRIFT ] [  BRAKE   ]│
└────────────────────────────────────────────────────────────┘
```

Wheel:

```
┌────────────────────────────────────────────────────────────┐
│ ●3   2nd/3  Lap 2/3        [ arrows | WHEEL ]  [ TILT ]    │
│    .─────────.                                             │
│   /  ╲  │  ╱  \                       [ ITEM  ] [ ULTIMATE ]│
│  │  ── (●) ──  │                       [ DRIFT ] [  BRAKE   ]│
│   \     │     /                                            │
│    '─────────'                                             │
└────────────────────────────────────────────────────────────┘
```

- **Big buttons.** The arrows take most of the left half and the four action buttons about a third of the screen height each (the wheel nearly all of it), and no button is smaller than
  about 15 mm, so they can be hit without looking down. The whole area around a button counts as the button.
- **Several fingers at once** (steer + brake + item).
- **Auto-gas, always.** The game's own phone controls work the same way now: the gas pedal that used to show before
  the start and vanish at GO is gone.
- The Ultimate button lights up when the power is ready, and the Item button shows the item the player holds.
- The page keeps the screen on (Screen Wake Lock API) and goes full screen where the browser allows it.
- The phone screen shows the place, lap and current item, so a player can glance down.

### The controller wears the car's colours

The whole controller screen is themed by the car the player picked, so every car's controller looks different and a
player knows their phone at a glance.

- Every car already has two colours in `src/cars/defs.js`: a main `color` and an `accent` (Pip Squeak is banana
  yellow with red, Hopscotch tangerine with navy, Biscuit Bus seafoam with cream, and so on).
- **Background**: a gradient of the main colour, from bright at the top to a darker shade at the bottom, with a faint
  large outline of the car type (kart, buggy, van, rally…) behind the buttons.
- **Buttons**: glassy dark or light panels (whichever reads better on that colour), outlined in the accent colour.
  The wheel's top mark and the lit-up Ultimate button use the accent colour.
- **The wheel** is drawn in the car's colours too.
- **Readable on every car**: text and icons pick black or white by how light the background is, so a yellow car and
  a dark blue car are both easy to read.
- **While picking a car**, the background changes live with each ◀ ▶ press, so the phone already shows what the
  controller will look like.
- Two players can pick the same car and get the same colours; their name and player number stay on the phone, so
  they can still tell them apart.

The TV keeps one fixed **seat colour** per player (the dividers and name tags of the views), so two players with the
same car are still easy to tell apart on the big screen.

### Big buttons on every phone

This matters most for the controller, so the layout is built for it from the start:

- **Sizes follow the phone, not fixed pixels.** Button sizes are a share of the screen's short side, with a minimum
  of about 15 mm, so a small phone and a big one both get buttons that fill the thumb's reach. On a tablet they stop
  growing at a maximum, so they do not become absurd.
- **iPhone screen shapes.** The page uses the whole screen (`viewport-fit=cover`) and keeps the buttons clear of the
  notch or Dynamic Island and the home bar (`env(safe-area-inset-*)`). iPhone Safari has no full screen mode and its
  address bar can take space in landscape, so sizes use the visible height (`svh` / `dvh`), not the full screen
  height.
- **No browser gestures getting in the way.** No zoom on double tap, no text selection, no long-press menu, no
  pull-to-refresh, no scrolling (`touch-action: none`, `user-select: none`, `-webkit-touch-callout: none`).
- **Instant response.** Buttons react on the finger going down (`pointerdown`), not on release, and the button
  lights up at once so the player sees the press.
- **Tested on real sizes** before it ships: a small iPhone (SE, 667 × 375), a big iPhone (Pro Max), a small and a big
  Android phone, and a tablet. A test page in the browser's device mode covers the rest.

### Joining safely

Each seat has its own QR code, and each code holds the room code, the seat number **and a secret for that seat**:
`https://<host>/pad.html#r=ABCD&s=3&k=<10 random characters>` (in the `#` part, which browsers never send to a
server). The TV makes one secret per seat when the session
opens and tells the relay about them. The relay only lets a phone in with one of them, so somebody guessing 4-letter
codes cannot get in. The TV checks that the secret belongs to that seat and gives the phone that seat.

- A seat that is taken stops showing its QR code. If a second phone opens the same link, it takes the seat over and
  the first phone is told so (a player can switch phones; the codes only show on the TV in the room).
- The player count can change in the lobby with − and +. Adding a player adds a part of the screen with a new QR
  code; removing a seat sends its phone away.
- The TV can also remove a player from a seat.
- The QR codes are drawn on the TV by a small local library; no QR web service is used. Even at 6 players each part
  of the screen is a sixth of the TV, so the code is big enough to scan from the sofa.

If a phone drops (screen locked, browser in the background), it reconnects to the same seat with the same link when
it comes back.
Meanwhile the race pauses and that player's view says "Player 3 — controller lost". A split-screen race is local, so
pausing is allowed, unlike an online race.

## 5. Messages

Everything rides inside the relay's existing `msg` frames, so the relay does not need to understand them.

Phone → TV (sent to the host only, `to: hostId`):

| Type | Data | When |
| --- | --- | --- |
| `pad-hello` | `{ seat, key, name }` | after the name is typed; the TV checks `key` against the seat |
| `pad-name` | `{ name }` | the player changed their name between races |
| `pad-pick` | `{ action: 'left' \| 'right' \| 'ok' \| 'back' \| 'again' \| 'map' \| 'cars' \| 'quit', row? }` | car choice, map / weather / laps (player 1, `row`), what next after a race |
| `pad-horn` | `{}` | the horn in the middle of the wheel |
| `pad-in` | `{ s, th, st, hb, f, sp }` | while racing: 30 times a second and on every change |

`pad-in`: `s` sequence number, `th` throttle −1..1, `st` steer −1..1 (two decimals), `hb` handbrake 0/1, and `f` /
`sp` counters that go up by one on each tap of item / power. Counters, not flags, so a quick tap is never lost
between two TV frames (the network race already does the same with `fireReq`).

TV → phone:

| Type | Data | When |
| --- | --- | --- |
| `pad-seat` | `{ seat, seatColor, lead, name, carId, carColor, carAccent, carType, ready, trackName, weather, laps, place, screen: 'name' \| 'car' \| 'map' \| 'race' \| 'results' }` | the phone's screen changes, or what it shows |
| `pad-hud` | `{ place, n, lap, laps, item, meter, done }` (`meter` 0..1: the Ultimate button lights up at 1) | five times a second while racing |

If the TV has heard nothing from a phone for half a second during a race, that car lets go and the race waits
("Waiting for Mia") until the phone is back: it reconnects with the same link, or the page is opened again.

## 6. Changes in the code

The plan as written before building; section 10 lists what was built and where.

| Where | Change |
| --- | --- |
| `server/relay.js` | `host` takes `kind: 'couch'`: a private room (never in Quick race), up to 7 members (TV + 6 phones), joins need one of the seat secrets the TV registered, `result` frames are ignored, no tokens. Does not log names. |
| `pad.html`, `src/pad/` (new) | The phone controller page: name, car / map picker, tilt, buttons, wake lock, reconnect. No three.js. A second Vite entry in `vite.config.js`. |
| `src/couch/layout.js` (new) | Player count + screen size → grid and viewport rectangles. Pure, tested. |
| `src/couch/session.js` (new) | TV side: opens the couch room, makes one secret and one QR link per seat, gives each phone its seat, keeps each seat's latest controls, detects lost controllers. |
| `src/race/race-core.js` | **The big one.** Today a race has one local player (`race.player`, `_pst`) and `update(dt, controls)` takes one set of controls. New option `seats: [{ name, carId }]`: several local human cars and no AI cars (`opponents: 0`), `update(dt, controlsBySeat)`, item and power taps per seat, and the end of the race follows the humans, as the network race already does (`_mpCheckOver`). One seat stays the default, so single player and online races are unchanged. |
| `src/main.js` | One `GameCamera` per seat (the class already works per instance). In the frame loop, for each seat: follow its car, set the viewport and scissor, draw. About 40 places check `car === race.player` for camera shake, sound and HUD; they move to a "which seat owns this car" lookup. In couch mode every online hook is skipped: leaderboard laps, drops, challenges, match history, career. |
| `src/core/graphics.js` | A split-screen render path. The post-processing chain (bloom, blur) is built for one full-screen view; split screen starts with plain rendering per viewport and turns effects back on per player count once measured. Shadows follow one car today (`focusSun`); with several cars far apart they need a wider shadow area or are turned off at 5–6 players. |
| `src/ui/react/` | `Couch.jsx`: the lobby (player count, QR, seat cards, car choice, map choice) and a small HUD per viewport (place, lap, item, power meter). The countdown and the results are shared, full screen. |
| `package.json` | One small dependency for drawing the QR code (for example `qrcode-generator`, MIT, about 20 kB). |

Split screen needs the relay, so it ships in multiplayer builds (`VITE_MULTIPLAYER=1`), which is what production
runs.

## 7. Risks

Ranked by how much they could hurt.

1. **Performance (high).** Each extra player is another full draw of the scene every frame: 6 players is about six
   times the draw calls of one. Each view is smaller, so the GPU fill cost stays about the same, but the CPU work of
   submitting the scene grows with N. A recent MacBook should hold 4 players at 60 fps and 6 players at a lower frame
   rate with effects off; a **TV's built-in browser** (Samsung Tizen, LG webOS, Android TV) is much weaker, usually
   has no WebGPU, and may manage only 1–2 players. Mitigations: plain rendering in split screen, shadows and weather
   off at higher counts, a shorter draw distance per camera, a 30 fps cap for 5–6, and the existing adaptive
   resolution. The first step of the work is to measure this before building the rest.
2. **The game assumes one player (high).** `race.player` and the single `controls` object run through the race core,
   the camera, the HUD, sound and the online hooks. Making them per seat touches code every mode uses, so a mistake can
   break single player or online races. Mitigations: one seat stays the default path, the race core tests
   (`src/race/_test.mjs`) get multi-seat cases, and the online hooks are switched off by one `couch` flag rather than
   case by case.
3. **Screen mirroring lag (medium).** Sending a MacBook's screen to the TV over AirPlay or Chromecast adds roughly
   100–200 ms of picture delay and can drop frames; steering will feel late. An HDMI cable has no such delay. Opening
   the game in the TV's own browser has no delay but runs into risk 1. Worth saying on the lobby screen: "Best with a
   cable".
4. **Tilt steering quality (medium).** Sensors differ between phones, the centre drifts as arms get tired, and some
   players find tilt tiring for long races. Mitigations: re-centre button, sensitivity slider, touch steering as a
   fallback and a choice. iPhone needs the permission tap; if a player refuses it, only touch steering is left until
   they reload.
5. **HTTPS for local testing (medium, development only).** Motion sensors and wake lock only work on HTTPS. Testing on
   a phone against `http://192.168.x.x:5173` will not get tilt. The dev server needs a local certificate (Vite's
   basic-ssl plugin) or the tests run against the Coolify deployment.
6. **Phones going to sleep or to the background (medium).** iPhone closes the page's connection when the screen locks
   or another app opens. Wake lock prevents most of it; reconnecting to the same seat and pausing the race covers the
   rest.
7. **Readability at 5–6 players (low to medium).** A 1/6 view on a TV across the room is small. The per-view HUD has
   to be big and simple (place, lap, item); everything else stays on the phone or in the map cell.
8. **Sound (low).** One speaker, up to six engines. Plan: item and crash sounds for every car at normal volume, engine
   sounds mixed down and capped. Not hard, but it needs tuning by ear.
9. **Needs a network (low).** Single player works offline today; split screen needs the TV and the phones to reach
   the relay. On a home network with the Coolify server this is a given; it just will not work on a plane.
10. **Relay load (low).** Six phones at 30 messages a second is 180 small messages a second per session, trivial for
    the Node relay. A per-socket message limit in couch rooms keeps a broken phone page from flooding it.

## 8. Order of work

1. **Spike: performance.** Render 2, 4 and 6 viewports of an existing track with plain rendering, on the MacBook and
   on the TV browser. Note the frame rates. This decides the default quality per player count, and whether the TV
   browser is supported at all.
2. **Spike: tilt.** A bare `pad.html` that shows the steering value on an iPhone and an Android phone, over HTTPS.
3. **One player, phone as controller.** Couch room on the relay, the controller page, the TV session, full screen,
   one car. Proves the whole input path end to end.
4. **Several seats in the race core,** with tests. Single player and online races checked for no change.
5. **Split rendering and the per-view HUD,** using the layout function.
6. **Lobby:** player count, QR, seat cards, car choice, map choice, results.
7. **Polish:** lost-controller pause, sound mix, quality per player count.

### Phase 2 (after the first version)

- **Direct connection** between phone and TV (WebRTC) instead of going through the relay, for a little less delay.

Left out for now: **vibration**. iPhone browsers cannot vibrate at all, so it would only work on Android.

## 9. Decisions made

Settled on 23 December 2026:

- **Players**: picked on the TV (1–6), not counted from who joins; every seat has its own QR code.
- **2 players**: split side by side.
- **Mode**: a Single Race, exactly as in single player, only with people. No other modes for now.
- **No bots**: only the people playing race.
- **Cars**: all 16, in their stock look.
- **Controllers**: phones only.
- **Steering**: arrows by default, a switch to the wheel, tilt as an extra that starts off.
- **Controller look**: themed in the colours of the player's car.
- **Vibration**: left out for now.
- **Names**: the phone remembers the last name typed and fills it in next time. The player can always change it:
  when joining, and later from the phone between races (the TV shows the new name at once). It is kept only on
  that phone (`localStorage`), never sent anywhere but the TV for the session.

## 10. What was built

| Where | What |
| --- | --- |
| `server/relay.js` | Couch rooms: `host` with `kind: 'couch'` and one secret per seat, `couch-keys` when the player count changes, joins without a secret rejected as an unknown room, 7 members at most, 120 frames a second per socket, `result` ignored. Tests in `server/_test.mjs`. |
| `src/net/index.js` | `hostCouch({ keys })`, `setCouchKeys(keys)`, `join(code, { key })`. |
| `src/race/race-core.js` | `seats: [{ name, carId }]`: one human car per seat, no bots, controls per seat (`update(dt, controls[])`), item and power taps per seat, the race ends when every seat is home (or a while after the first). `seatOf(car)`. Tests in `src/race/_test.mjs`. |
| `src/couch/layout.js` | The grid per player count and the field of view per view. |
| `src/couch/protocol.js` | Seat colours, links, the message helpers, the car colour theme for the phone. |
| `src/couch/session.js` | The TV side of a session: seats, phones, cars → map → race → results. Tested over a real relay in `src/couch/_session_test.mjs`. |
| `src/couch/overlay.js` | What the TV shows over the game: player count, lobby with QR codes, map card, the HUD of every view, the spare cell (map + standings), results. |
| `pad.html`, `src/pad/` | The phone controller page. |
| `src/core/graphics.js` | `renderViews(views)`: one plain pass per view, the canvas cleared once. |
| `src/main.js` | The Split screen tile, one camera per seat, the split frame (`couchFrame`, `renderCouch`), the race's events per view. One player plays full screen with every picture effect, like Single Race. |

Smoothness:

- With 2 or more players the picture has no post-processing, and the lobby and the map pick are drawn the same way,
  so the track's shaders are ready before the race starts.
- With 3 or more players the sun casts no shadow map (each view would draw it again); the soft shadow under every
  car stays. With 2 players the shadow follows each view's car.
- The weather behind the map pick is the weather the race gets: a random choice is rolled there, shown on the TV and
  the phones ("Random weather · Rain"), and the race starts with it.

Trying it locally: `npm run dev:mp` (or `VITE_MULTIPLAYER=1 npx vite`), open the game, Split screen. The QR codes
point at the address the game was opened with, so open it by the computer's LAN address for phones on the same
Wi-Fi (`VITE_PAD_ORIGIN` sets another address). Tilt needs HTTPS on the phone.
