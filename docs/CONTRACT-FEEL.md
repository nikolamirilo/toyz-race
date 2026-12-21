# Toyz Race — "game feel" upgrade contract (addendum to CONTRACT.md)

Ten upgrades built in parallel by module owners. CONTRACT.md stays valid; everything here is ADDITIVE unless it
says "changes". Read CONTRACT.md first, then your own section here, then the sections of the modules you talk to.

| # | Upgrade | Owners |
|---|---------|--------|
| 1 | Frame pacing: adaptive resolution, shader prewarm, step-size independent physics | integrator, cars |
| 2 | Camera: corner look-ahead, drift swing, air cam, landing dip, smooth shake | integrator |
| 3 | Analog touch steering, tilt, rumble / vibration | ui, integrator |
| 4 | Earned boosts: drift charge, slipstream, rocket start | cars, race |
| 5 | Five new items + item levels (a second crate upgrades the held item) | items |
| 6 | Signature power per car, filled by a style meter | items, race |
| 7 | Stunt ramps: mega / table ramps, air tricks, landing boost, hoops, air crates | tracks, cars, race |
| 8 | Living tracks: moving hazards, surfaces, ramp shortcuts | tracks, cars, race |
| 9 | Juice: skid marks, trails, speed lines, hit-stop, slow motion, reactive music | integrator, audio |
| 10 | Replay value: ghosts, medals, unlocks + paints, Elimination and Stunt Park modes | integrator, ui, race, cars |

## 0. Ground rules

- **File ownership is strict.** Edit ONLY the files listed for your module. Several agents work in this same
  checkout at the same time, each in its own files. If you need something from another module, code against this
  contract, guard for it being absent (`track.hoops || []`, `car.driftTier | 0`), and put the request in your
  final report. Never "fix" a file you do not own.
- **No git.** Do not commit, stash, checkout, reset or branch. The integrator commits everything at the end.
- **No dev server** unless your section gives you a port. Verify with `node` scripts (three.js works in node; guard
  `document` / `window`). Imports from other modules can be broken for a minute while their owner is mid-edit: retry,
  or test against mocks. Do not run `vite build` into `dist/`; if you must build, use
  `npx vite build --outDir <your scratch dir> --emptyOutDir`.
- Everything stays procedural and ORIGINAL (no external assets, no names / designs from existing games).
- Performance: no per-frame allocation in hot paths (reuse vectors, pooled meshes, InstancedMesh), 60 fps with 8 cars
  on a phone is the target. New visuals must be created up front or pooled, and listed in the module's warm-up group
  (see `prewarm`) so nothing compiles a shader mid-race.
- Keep the existing node test scripts green and extend them for what you add
  (`src/cars/_verify.mjs`, `src/tracks/_verify.mjs`, `src/race/_test.mjs [--real]`, `src/race/_nettest.mjs`).
- **Multiplayer** (build flag, off by default) must keep working exactly as it does today, with the ORIGINAL feature
  set: in a network race (`race.netRole`) every item is handed out (all 14 since v1.6), at level 1, no moving hazards, modes
  `race` only. (Since v1.5 the style meter and signature powers are on in multiplayer too: CONTRACT-NET section 2.) Car-local mechanics (drift boost, tricks, slipstream for the locally
  simulated cars, hoops, surfaces, ramps) work as in single player. Do not change the wire format except by adding
  optional trailing fields.
- Final report (short): what you built, files touched, how you verified it (commands + results), any deviation from
  this contract, and anything you need from another module.

## 1. Cars — `src/cars/*` (car.js, ai.js, defs.js, mesh.js, collisions.js, index.js, _verify.mjs)

### 1.1 Step-size independent physics (upgrade 1)
`Car.update(dt)` is called with steps anywhere between 1/240 s and 1/60 s. Handling must not depend on the step:
replace every `x += (target - x) * Math.min(1, k * dt)` style smoothing by the exponential form
(`1 - Math.exp(-k' * dt)`, with k' chosen so that the result at dt = 1/60 is what it is today — 60 Hz is the reference
feel), and check launch / landing / wall code for the same. Add a regression to `_verify.mjs`: the same scripted lap
(AI on a real track) at 1/60, 1/90, 1/120, 1/144 and 1/240 gives lap times within 0.5 % of each other, and a ramp jump
gives the same distance / peak within 3 %.

### 1.2 New inputs (set by the race / items before `update`; all optional, defaults shown)
```js
car.draft = 0;       // 0..1 slipstream strength. top speed x (1 + 0.09 * draft), acceleration x (1 + 0.3 * draft)
car.boostMul = 1;    // strength of the running boost: top = topSpeed * (1 + (BOOST_TOP - 1) * boostMul); accel likewise.
                     // the car resets it to 1 when boostTime reaches 0
car.steerFlip = 0;   // s; while > 0 the steering input is inverted (decays in update)
car.glideTime = 0;   // s; while > 0 and airborne: gravity x 0.22, sink rate capped at 2.5 u/s, full steering authority,
                     // forward speed pulled toward topSpeedNow. Decays in update, zeroed on landing
car.massMul = 1;     // multiplies def.mass in resolveCarCollisions
car.sizeMul = 1;     // car.radius = def.radius * sizeMul (the VISUAL scale belongs to the race)
car.gripMul = 1;     // multiplies lateral grip and turn rate bonus (power-ups)
car.perf = 1;        // multiplies top speed and acceleration (opponents on Extra hard / Extreme)
car.noCollide = false; // true: skipped by resolveCarCollisions, track obstacles and hazards still apply
```
`car.controls` keeps its shape `{ throttle, steer, handbrake }`.

### 1.3 Drift charge (upgrade 4)
While drifting on the ground under power (throttle > 0.2, |speed| > 45 % of top, a real slip angle) the car charges:
`car.driftCharge` (seconds, 0 when not charging) and `car.driftTier` 0..3 with thresholds `DRIFT_TIERS = [0.6, 1.3, 2.2]`
(export it). When the slide ends (straightened up, with ~0.15 s grace) with tier >= 1 the car boosts:
`boostTime = max(boostTime, DRIFT_BOOST[tier - 1])`, `DRIFT_BOOST = [0.5, 0.9, 1.4]`, and `car.driftBoost = tier` on
that step (else 0). A wall / car hit above ~6, a spin-out or dropping below the speed threshold loses the charge.
The slide itself must stay controllable for the whole 2.2 s on a wide corner (tune the existing drift assist).

### 1.4 Air control, tricks and landings (upgrade 7)
- Air steering authority 0.3 -> 0.5.
- Tricks: in the air (airTime > 0.12 s, more than 0.7 above the ground, not spinning, not gliding) HOLDING the
  handbrake starts a trick, picked by the other inputs at that moment: |steer| > 0.5 -> `'roll-left'` / `'roll-right'`
  (barrel roll toward the steer side), else throttle > 0.5 -> `'frontflip'`, throttle < -0.5 -> `'backflip'`,
  else `'spin'` (flat 360). One rotation takes `TRICK_TIME = 0.5` s (export). Holding on chains another rotation.
  Tricks are VISUAL rotations of the mesh (about the car's centre, ~0.4 above its ground point); heading and velocity
  are untouched.
- State: `car.trick` = `null | { name, progress /* 0..1 */ }`, `car.airTricks` = completed rotations this flight,
  per-step flags (reset at the start of every update like `wallHit`): `car.trickDone` (`''` or the name completed on
  this step), `car.trickLanded` (0, or the number of tricks landed on this step), `car.trickFailed` (bool: touched
  down more than 30 % short of a full rotation -> 0.45 s wobble, speed x 0.8, no boost, charge lost),
  `car.cleanLanding` (bool: >= 0.45 s of air, nose within 14° of the travel direction, no failed trick),
  `car.lastAir` (air time of the flight that just ended, valid on the landing step).
- Landing boost (applied by the car): n tricks landed -> `boostTime = max(boostTime, min(1.5, 0.45 + 0.3 * n))`;
  a clean landing without tricks -> 0.3 s.
- A rotation that is within 30 % of done at touchdown snaps to done; the mesh never stays tilted on the ground.

### 1.5 Ramps v2, shortcuts, surfaces (upgrades 7, 8) — data comes from tracks (section 2)
- Ramps now have a height profile. Use `rc.h` from `track.rampContact()` (already the profile height) for the surface,
  `r.exitSlope` (default `r.h / r.len`) for the lip launch and `r.hEnd` (default `r.h`) to know whether the far end is
  a lip (`hEnd > 0.3`: launch as today) or rolls off smoothly (`table` ramps: the car simply leaves the crest with
  its vertical speed, the existing take-off code).
- Shortcut ramps (`r.shortcut === true`): a car launched off that lip is in `car.freeFlight` until it lands: no wall
  clamp, and the track projection is the global one (`track.project(pos)` without hint) so the ground height and `t`
  follow the nearest piece of road. On touchdown: inside the road (|lateral| <= halfWidth - radius + 0.5) ->
  `car.shortcutLanded = true` for that step; outside -> `car.offTrack = true` for that step (the race rescues it).
- Surfaces: after the projection, `car.surface = track.surfaceAt ? track.surfaceAt(t, lateral) : null`
  (`{ kind, grip, drag, bump, color }`). On the ground: lateral grip x `grip`, top speed x `(1 - drag)` (half the
  drag while boosting), `bump` > 0 adds a small body shake (visual only).

### 1.6 AI
- Takes `kicker`, `mega` and `table` ramps as today; never lines up for a `shortcut` ramp.
- Does tricks when the flight is long enough (skill > 0.4): estimates the remaining air time and only holds the
  handbrake while a full rotation still fits.
- Earns drift boosts on corners at a rate comparable to a decent human, either by really drifting or by a
  corner-exit boost credit that scales with skill (it must look right: sparks / boost flame come from the same
  `driftBoost` flag). Hard AI must stay competitive with a player who uses drift boosts.
- Avoids `track.hazards` (`[{ x, z, radius, vx, vz, active }]`, moving) when one is close ahead, prefers lanes without
  slow surfaces (`track.surfaces`, section 2) when it costs little.
- `ai.wantsSpecial` (bool, like `wantsToFire`): a good moment for the signature power (straight road, racing, not
  boosting, not steering hard).

### 1.7 Paints, ghost mesh, exports (upgrade 10)
- `CARS[i].paints = [{ id, name, color, accent }, ...]` — 4 per car, original names, index 0 = the stock look
  (`id: 'stock'`).
- `createCarMesh(carId, colorOverride, accentOverride, opts)`; `opts.ghost === true` -> translucent look (own
  materials, opacity ~0.35, depthWrite off, no shadows) for time-trial ghosts.
- `new Car(carId, { name, isPlayer, color, accent })`.
- `resolveCarCollisions` honours `massMul`, `sizeMul` (via `car.radius`) and `noCollide`.
- Export `DRIFT_TIERS`, `DRIFT_BOOST`, `TRICK_TIME` from `src/cars/index.js`.

## 2. Tracks — `src/tracks/*` (builder.js, the six track files, props.js, textures.js, util.js, index.js, _verify.mjs)

### 2.1 Ramp types (upgrade 7)
`def.rampAt: [{ t, lat, type = 'kicker' | 'mega' | 'table', w, len, h, pad, padGap, yaw = 0, shortcut = false }]`.
Every ramp object in `track.ramps` gains: `type`, `profile` (`[[u, h], ...]` piecewise linear, u from 0 to len),
`hEnd` (height at u = len), `exitSlope` (dh/du of the last segment), `shortcut` (bool). `rampContact()` returns the
profile height in `out.h` and the local `out.slope`.
- `kicker`: today's wedge. `mega`: longer, higher, curved (steeper toward the lip) — about 1.2-1.4 s of air and 6-7
  units of height from a boosted run-up. `table`: up-slope, flat top, down-slope (`hEnd = 0`), safe at any speed.
- Each track gets at least one `mega` or `table` in addition to its kickers, on a straight with enough road after
  it for the boosted flight (validate in the builder: throw if the road bends more than ~12° within the flight).
- Ramp `yaw` rotates the ramp relative to the road direction (shortcut ramps aim across the infield).

### 2.2 Hoops and air crates (upgrade 7)
- `track.hoops: [{ x, y, z, heading, radius, t }]` — glowing rings in the air on the flight path of ramps (apex of the
  BOOSTED trajectory for the ramp's lane, facing along the flight). The track draws and animates them.
  `track.hoopHit(index)` plays the collected animation (the race calls it; the hoop stays usable next lap).
- Air crates: extra entries in `track.pickupSpots` with `spot.air = true`, y at the apex of the UN-boosted flight of a
  ramp, so a plain jump collects a crate and a boosted one threads the hoop.

### 2.3 Surfaces (upgrade 8)
`def.surfacesAt: [{ t0, t1, lat0, lat1, kind }]`; kinds live in an exported table, e.g.
`SURFACES = { sand: { grip: 0.75, drag: 0.22 }, ice: { grip: 0.38, drag: 0 }, mud: {...}, carpet: {...}, spill: {...} }`
with `bump` (0..1) and `color` (dust colour, 0xRRGGBB) per kind. `track.surfaces` = the placed zones (with their
kind data merged in) and `track.surfaceAt(t, lateral)` -> zone | null (fast, allocation free; ~10 calls per frame).
Draw them as decals on the road. There must always be a clean line past a slow surface (never full width), except
ice on the snow track. 2-4 zones per track, themed.

### 2.4 Moving hazards (upgrade 8)
`track.hazards: [{ kind, name, x, y, z, radius, vx, vz, mode: 'bump' | 'spin', active, warn }]` — one or two per
track, themed to the room (a toy train on a crossing, a robot vacuum, a rolling snowball, a scuttling crab...).
Positions are a PURE FUNCTION of the hazard clock: `track.setHazardTime(seconds)` (the integrator passes the race
clock every frame); `active` is true while the hazard can hit a car on the road, `warn` goes true about 1.2 s before
it enters the road and drives a visible telegraph (blinking lights, a shadow, a bell...). The crossing must leave fair
gaps (a car at racing speed can always time it or drive around). `track.setHazardsEnabled(bool)` hides / disables them
(time trial, multiplayer). Track `update(dt, time)` keeps animating scenery as today.

### 2.5 Shortcuts (upgrade 8) — only where the geometry is honest
A `mega` ramp with `shortcut: true` and a `yaw` that aims over the infield at another leg of the road, reachable only
with the speed strip: a boosted flight lands on the other leg (heading within ~35° of the road there) and skips
8-20 % of the lap; an un-boosted one falls short (the race puts the car back with a time loss). The corridor must be
free of tall scenery (reserve it before `decorate`). Mark it clearly (own colours, a sign). Verify with the real `Car`
(freeFlight, section 1.5) in `_verify.mjs`: boosted run-up lands inside the road for every car class, un-boosted does
not. Aim for 2 tracks; if no track has a safe corridor, skip and say so.

### 2.6 Catalogue
`TRACKS[i].features: string[]` — short labels for the track-select screen, e.g. `['Mega ramp', 'Toy train', 'Ice']`.

## 3. Race core — `src/race/` : race-core.js, net.js, puppet.js, pickups.js, index.js, stunts.js (new), _test.mjs, _nettest.mjs, _mocks.mjs

### 3.1 Constructor and loop
```js
new Race({ ...existing, mode: 'race' | 'timetrial' | 'elimination' | 'stunt',
           playerColor, playerAccent,       // paint of the player's car (optional)
           stuntTime = 120 });              // s, 'stunt' mode
race.update(dt, { throttle, steer, handbrake, fire, special }); // special: bool (edge-detected here, like fire)
race.clock;        // seconds since the race object was created (countdown included); the hazard clock.
                   // On a multiplayer client: the estimate of the host's clock
race.prewarm();    // -> THREE.Group (NOT attached to the scene) holding one small instance of every material /
                   //    texture the race may show later (weapons.warmGroup() + powers.warmGroup() + own effects)
```
`race.info(car)` gains: `itemLevel` (1 | 2), `meter` (0..1), `meterReady` (bool), `special` (`{ id, name, icon,
description }` | null), `draft` (0..1), `score`, `combo` (multiplier, 1 = none), `comboTime` (0..1 left),
`timeLeft` (s, stunt mode, else null), `elimIn` (s to the next knockout, elimination mode, else null), `alive`
(cars still racing), `eliminated` (bool), `jammed`, `squashed`, `giant`, `gliding` (bools).
`race.standings()` entries gain `eliminated` (bool) and `score` (number | null).

### 3.2 Earned boosts (upgrade 4)
- Drift: read `car.driftTier` / `car.driftBoost`; emit `'driftTier' (car, tier)` when a tier is reached and
  `'driftBoost' (car, tier)` on release; tier-coloured sparks at the rear wheels while charging
  (1 blue, 2 orange, 3 pink) and a matching burst on release.
- Slipstream: for every locally simulated car, find a car ahead within 3..15 units along its own heading and within
  1.6 units sideways, both above 55 % of top speed; the charge builds over ~1.2 s and decays twice as fast; write it to
  `car.draft`. Fully charged and pulling out (or passing) fires a slingshot: `boostTime = max(boostTime, 0.6)`.
  Events `'draft' (car, 'on' | 'sling')`. Wind streak particles from the lead car to the follower.
- Rocket start: watch the throttle during the countdown. The throttle going down within 0.30 s before GO = perfect
  (boost 1.3 s), within 0.65 s = good (0.7 s); held for more than 1.6 s before GO = burnout (0.6 s of wheelspin:
  smoke, acceleration x 0.4). Anything else: a normal start. AI rolls it from its skill. Event
  `'startBoost' (car, level)` with 2 perfect, 1 good, 0 burnout.

### 3.3 Stunts and the style meter (upgrades 6, 7) — `stunts.js`
A style engine for every locally simulated car: awards points for tricks (`car.trickDone` / `trickLanded`), air
time, drift boosts by tier, slingshots, prop kicks, hoops, near misses of hazards and item hits landed. Chained awards
within ~3 s raise a combo multiplier (x1..x5); a crash, a failed trick or a spin-out resets it. Emits
`'stunt' (car, { name /* 'BACKFLIP' */, points, combo, total })`.
- In every mode except time trial and multiplayer the points fill `st.meter` (0..1; a full meter takes roughly 35-50 s
  of lively driving). At 1: `'meterFull' (car)`; the player's `special` input (or the AI) spends it:
  `this.powers.use(st)` -> `'special' (car, power)`.
- `'stunt'` mode: no opponents, no items, the session lasts `stuntTime` seconds after GO, the score is the total;
  `'raceOver'` fires when the time is up with a single standings entry carrying `score`.

### 3.4 Ramps, hoops, air crates, item levels, hazards, rescue (upgrades 5, 7, 8)
- Hoops (`track.hoops`): a locally simulated car whose path crosses the ring plane within the radius gets
  `boostTime = max(boostTime, 1.0)`; `track.hoopHit(i)`; `'hoop' (car, index)`.
- Air crates: `spot.air` crates are collected by 3D distance (so only by a jumping car) and never give `pogo`.
- Item levels: a car holding a level 1 item that reaches another crate consumes it and the item becomes level 2
  (`st.itemLevel`). `'pickup' (car, item, level)`, `'fire' (car, item, level)`; `this.weapons.use(st, id, level)`.
  The roulette is `pickItemFor(position, total, rnd, { pool })` (multiplayer uses the full list since v1.6).
- AI item usage for ids you do not know: `this.weapons.aiWants(st, id, { due, wants })` (items module).
- Hazards (`track.hazards`, enabled only outside time trial / multiplayer): circle test against every locally
  simulated car. `mode: 'bump'` shoves the car with the hazard's velocity (a wall-like hit), `'spin'` is a weapon-style
  hit (`_hit`, so shields and hit immunity apply). `'hazard' (car, kind)`. Pass `race.clock` semantics to the
  integrator (it calls `track.setHazardTime(race.clock)`).
- Rescue: `car.offTrack` (missed shortcut landing) or a car that is outside the road for more than 1.5 s -> placed back
  on the centreline at the nearest point facing forward, speed 0, `'rescue' (car)`. `car.shortcutLanded` -> accept
  the progress jump at once; `'shortcut' (car)`.
- Surface dust: tyre smoke / dust colour from `car.surface.color` while driving on a surface.

### 3.5 Elimination mode (upgrade 10)
`mode: 'elimination'`: a full grid, laps do not end the race. After a grace period following GO, the car in last
place is knocked out every `elimEvery` seconds (scaled so the session is ~`cars * 20` s); it pops in a puff, its mesh is
hidden, `car.noCollide = true`, it keeps its finishing position. `'elimWarn' (secondsLeft)` at 5, 3, 2, 1 for the HUD
and `'eliminated' (car, position)`. The player being knocked out, or being the last car left, ends the race
(`'finish'`, then `'raceOver'`, with the knocked-out cars ranked by the order they went).

### 3.6 Hooks the items module relies on (keep stable)
`race.states`, `race.cars`, `race.track`, `race.root`, `race.fx`, `race.smoke`, `race.random`, `race._nextId`,
`race._emit`, `race._hit(st, itemId, spin, launchVy, ix, iz, slow)`, `race._slowHit(st, itemId, time, factor, shrink)`,
`race._targetAhead(st, maxFrac)`, `race._nearestOther(st)`, `race._boostBurst(st)`, `race.kickables`,
`race._byCar`, `st.*` fields listed in `_addCar`. New: `race.leader()` -> the car state in first place that is
still racing; `race._rescue(st)`.
The race constructs `this.weapons = new Weapons(this)` and `this.powers = new Powers(this)` (after the cars), calls
`weapons.update(dt, time)` and `powers.update(dt, time)` every step and disposes both.

## 4. Items and powers — `src/race/` : items.js, weapons.js, kickables.js, powers.js (new; a stub exists), plus new files of your own

### 4.1 Five new items (upgrade 5) — appended to `ITEMS` AFTER the original nine (indices are a wire format)
| id | name | what it does |
|----|------|--------------|
| `bigpaw` | Big Paw | A giant cat paw goes for the race leader: a growing shadow follows the target for ~1 s, locks its spot for the last 0.35 s, then slams. Cars inside the slam circle are squashed flat (visual) and capped at 35 % speed for 1.2 s; a shockwave shoves cars near it. Dodged by leaving the circle, blocked by a shield. Never given to the leader. |
| `blocks` | Block Party | Drops a row of toy blocks across the road behind the car. They are kickable props (real physics), heavy enough to cost a car that ploughs through about a quarter of its speed, and they clear themselves after a while. |
| `jumbo` | Jumbo Juice | The user grows to ~1.8x for 4 s: immune to hits, `massMul` 4, a touch faster, cars it touches are flicked aside with a short spin. |
| `glider` | Paper Glider | Folds out paper wings: a hop plus `car.glideTime` ~2.6 s of flight over everything, with a short boost on landing. Much longer when used off a ramp. |
| `jammer` | Remote Jammer | Scrambles the radio of the racer ahead (range like Magna Tug): `car.steerFlip` 1.5 s with sparks on its antenna. Fizzles into a small boost when nobody is in range. |

Level 2 (`weapons.use(st, id, level)` with level 2) for ALL fourteen items, e.g. rocket: three rockets, turbo: longer,
glue: three puddles, pulse: wider, marble: two marbles, shield: longer, zaptow: stronger pull, shockcloud: deeper slow,
pogo: higher double hop, bigpaw: wider slam, blocks: two rows, jumbo: +2 s, glider: +1.2 s, jammer: the two cars ahead.
Keep "≤ 1.5 s loss of control" and the slow-down caps.

`pickItemFor(position, total, rnd, { pool })` — `pool`: optional array of item ids the roulette is limited to.
`weapons.aiWants(st, id, { due, wants })` -> bool for the new ids. `weapons.warmGroup()` -> THREE.Group with one small
instance of every material / texture / sprite the weapons can show (not attached to anything).
New per-car status must be reflected on the car state for the HUD: `st.jamTime`, `st.squashTime`, `st.jumboTime`,
`st.glideWings` (bool). Events: `'paw' (targetCar, 'warn' | 'slam', x, z)`, `'squash' (car)`, `'jam' (car, time)`,
`'grow' (car)`, `'glide' (car)`, `'blocks' (car)`, plus the existing `'hit'` / `'block'`.
`'hitBy' (victimCar, itemOrPowerId, attackerCar | null)` follows every `'hit'` (the event ticker and the highlight
replay; on a network client the attacker is always null). `race.secondsToLine(car)` -> seconds the car still needs to
reach the finish line at its current speed (visual only: the photo-finish check).
Kickables: `kickables.spawn({ kind, x, y, z, radius, life })` -> temporary props (mesh created by the caller or a
shared pooled block mesh), removed when their life ends.

### 4.2 Signature powers (upgrade 6) — `powers.js`
```js
export const POWERS;            // { [carId]: { id, name, icon, description } } — one per car, original names
export function powerFor(carId); // -> POWERS entry
export class Powers {
  constructor(race);
  use(st);            // spend the full meter: start that car's power. Returns true if it started.
  update(dt, time);   // every step
  aiWants(st);        // bool: sensible moment for an AI to use it
  warmGroup();        // THREE.Group, see prewarm
  dispose();
}
```
Eight distinct powers built mostly from existing mechanics (suggested): Pip Squeak — hyper-grip nitro
(`boostMul`, `gripMul`); Hopscotch — three chained pogo hops with landing rings; Biscuit Bus — bulldozer (`massMul` 5,
hit immune, shoves cars and props); Mud Muffin — mud spray that slows the cars behind and emits `'mud' (car)` for the
ones hit (the integrator shows a splat on the player's screen); Gruff Stomper — ground pound (leap + a big shockwave);
Brass Knuckle — burnout (a trail of fire that spins whoever drives into it + boost); Needle Nine — dart
(a 2 s super boost, `boostMul` 1.8); Ion Wisp — blink (teleport ~30 units up the road, an afterimage, a short boost).
Each lasts ≤ 5 s, is clearly visible, and respects shields / hit immunity on its victims.

## 5. UI and audio — `src/ui/*`, `src/audio/*`  (dev server allowed: `npx vite --port 5185 --strictPort`, harness `src/ui/_harness.html`)

### 5.1 HUD
`ui.updateHUD(data)` gains (all optional; absent / null = hide that widget):
`itemLevel` (2 -> a "x2" badge on the item), `meter` (0..1), `meterReady`, `special` (`{ name, icon }`),
`driftTier` (0..3) + `driftCharge` (0..1 toward the next tier) -> a small arc / pips near the speedo in the tier colour
(blue, orange, pink), `draft` (0..1) -> slipstream indicator, `score` + `combo` + `comboTime` (stunt points, shown in
every mode while a combo runs; the big score readout only when `timeLeft` != null), `timeLeft` (s), `elim`
(`{ secondsLeft, alive, danger }` | null; `danger` = the player is last), `jammed` (bool -> "STEERING JAMMED"),
`ghostDelta` (s, + = behind the ghost; time trial).
New calls:
```js
ui.popup(text, { kind = 'trick' | 'boost' | 'bonus' | 'warn', points });  // small stacking toasts, e.g. "BACKFLIP +250"
ui.screenFx(name, ms);   // full-screen overlays: 'mud' (splats that slide off), 'jam' (glitch), 'flash', 'squash'
```
All per-frame writes stay direct DOM writes guarded by cached values (see hud.js).

### 5.2 Touch controls and settings (upgrade 3)
- Steering is two buttons, LEFT and RIGHT: `ui.touch.steer` is -1 | 0 | 1 (+1 = left), 0 (straight) unless one is
  held. (An analog slider and tilt steering were tried and removed: the slider made it hard to drive straight.)
- `ui.touch.gas` (bool: the gas pedal is physically held — auto-gas does not count), `ui.touch.special` (bool, held).
- A POWER button (glows when `meterReady`), shown only when `meter` is not null. In the air the Drift button is the
  trick button (label swaps to "Trick" while `data.airborne` is true).
- New settings (Options screen + `ui.getSettings()`): `haptics` (bool,
  default true), `ghost` (bool, default true), `motionFx` (bool, default true: speed lines / slow motion / hit-stop).

### 5.3 Menus, results, progression (upgrade 10)
`createUI(root, { tracks, cars, items, handlers, progress })` — `progress` is provided by the integrator (the harness
needs a mock):
```js
progress.isCarUnlocked(carId) -> bool;      progress.carHint(carId) -> string   // how to unlock, e.g. "Win a race"
progress.paints(carId) -> [{ id, name, color, accent, unlocked, hint }];
progress.getPaint(carId) -> paintId;        progress.setPaint(carId, paintId);
progress.medal(trackId) -> 'gold' | 'silver' | 'bronze' | null;   // best-lap medal
progress.targets(trackId) -> { gold, silver, bronze };             // lap times in s
progress.stuntMedal(trackId), progress.stuntTargets(trackId), progress.stuntBest(trackId) -> number | null;
progress.summary() -> { medals, golds, carsUnlocked, carsTotal, wins };
progress.unlockAll -> bool (get / set);     progress.onChange(cb);     // repaint the menu when something unlocks
```
- Modes: `'race'`, `'championship'`, `'timetrial'`, `'elimination'` ("Elimination": last place is knocked out on a
  timer), `'stunt'` ("Stunt Park": score attack). `config.mode` carries them; `config.paintId` joins the config.
- Car select: locked cars are shown with a padlock + `carHint`, cannot be started; a paint row (swatches, locked ones
  dimmed with their hint); the card shows the car's signature power (`cars[i].power = { name, icon, description }`,
  added by the integrator). `onPreview({ screen, carId, trackId, paintId })`.
- Track select: medal + target times (or stunt score + targets in stunt mode), `tracks[i].features` chips.
- Results: `ui.showResults({ ..., mode, medal, rewards: [{ kind: 'car' | 'paint' | 'medal', title, text }], score,
  stuntBest, standings (entries may carry `eliminated`, `score`) })`.
- Options: the settings of 5.2 and an "Unlock all paints" toggle (`progress.unlockAll`; all cars are open from the start).
- Controls help: add `E` / `F` signature power, "hold Drift in the air for tricks", "drift to charge a boost".

### 5.4 Audio
New one-shots in `SOUNDS`: `'drift-tier'` (pitch rises with `opts.tier` 1..3 — `audio.play(name, { volume, tier })`),
`'drift-boost'`, `'draft'`, `'sling'`, `'start-boost'`, `'burnout'`, `'trick'`, `'trick-land'`, `'trick-fail'`, `'hoop'`,
`'whoosh'`, `'paw-warn'`, `'paw-slam'`, `'squash'`, `'blocks'`, `'grow'`, `'glide'`, `'jam'`, `'meter-full'`, `'special'`,
`'hazard'`, `'rescue'`, `'elim-tick'`, `'eliminated'`, `'medal'`, `'unlock'`, `'mud'`.
New continuous / state:
```js
audio.setWind(amount /* 0..1 */);        // air rush while flying / at boost speed
audio.setMusicIntensity(level /* 0 | 1 | 2 */); // 1 = normal race, 2 = final lap: faster tempo + an extra layer
audio.setTimeScale(s /* 0.25..1 */);     // slow motion: pitch / filter everything down smoothly
audio.setSurface(kind /* null | 'sand' | 'ice' | ... */, amount); // rolling noise coloured by the surface
```

## 6. Integrator — `src/main.js`, `src/core/*`, `index.html`, `package.json`, docs
Fixed-rate sub-stepping, adaptive resolution, prewarm (`gfx`), camera v2, skid marks, boost trails, speed lines,
hit-stop / slow motion, ghosts (record / replay in time trial), `progress` (medals, unlocks, paints; own localStorage
key), haptics / gamepad rumble, `controls.special` (keys `E` / `F` / `Enter`, gamepad Y / LB, `ui.touch.special`),
and wiring every event above to HUD, audio, camera and haptics.

## 7. As built (status after integration)

All ten upgrades are in. Where the result differs from the text above:
- **Frame pacing:** no fixed 120 Hz step with interpolation. Car physics are step-size independent instead (exponential
  smoothing calibrated to 60 Hz, exact flight parabolas); `main.js` still simulates exactly to "now" with sub-steps of at
  most 1/60 s. Measured spread of AI lap times over 60/90/120/144/240 Hz: 0.07-0.28 %; ramp jumps 0.1-0.34 %.
- **Shortcuts (2.5):** none placed. No track has an honest corridor (parallel legs >= 50 u apart, infield ~100 u wide),
  and "boosted lands, un-boosted falls short" cannot hold for every car class with one landing window. The builder,
  car (`freeFlight`) and race (rescue / progress jump) support stays and is tested on mocks.
- **Ramps:** one `mega` (toyshop); the other five tracks get a `table` (no straight long enough for a boosted mega flight).
- **Medals:** gold lap = hard-AI solo lap of the Amateur cars (`src/core/progress.js` `LAP_GOLD`); Stunt Park targets are
  per track (autopilot scores differ 4x between tracks).
- **Multiplayer:** every item at level 1 (all 14 since v1.6, see CONTRACT-NET section 2), no hazards, mode `race`, plus the style meter and
  signature powers (see CONTRACT-NET section 2).
- **Garage (v1.4):** 16 cars, all open from the start (`UNLOCKS` is empty; paints are still earned, and the Options
  toggle is now "Unlock all paints"). The eight added cars are original supercar-style designs (no real makes, names or
  badges): Picnic Rocket (roadster), Neon Noodle (drift coupe), Silver Sonnet (GT), Iron Lunchbox (armoured wedge
  truck), Dusk Runner (endurance prototype), Scarlet Fang (mid-engine wedge), Hornet Edge (angular wedge), Velvet
  Vortex (hypercar). Their powers either run the code of one of the original eight with their own tuning (`kind` in
  `POWERS`: Hyperdrive, Vanishing Act, Smoke Show, Night Stint, Sky Picnic, Battering Ram) or one of two new kinds:
  `redline` (Red Mist, a boost in which no hit lands) and `pulse` (Sonic Boom, an instant shockwave then a boost).
  Car meshes have two more finishes besides the glossy paint: polished `metal` (every CHROME part) and satin
  `trim` (every DARK / CARBON / RUBBER part). Car-select tiles show 3D portraits (`src/core/carthumbs.js`, a short-lived
  renderer of its own); the compact phone layout shows them as an 8 x 2 strip.
- **Snow track (v1.4):** lighting lowered and cooled, road an icy blue-grey, walls and ground off-white, so the road
  reads against the snow instead of washing out.
