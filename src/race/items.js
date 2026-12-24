// Toyz Race — item definitions + the item roulette (every item equally likely).

export const ITEMS = [
  {
    id: 'rocket',
    name: 'Fizz Rocket',
    icon: '🚀',
    description: 'A shaken-up bottle rocket. Chases the racer ahead and pops them into the air.',
  },
  {
    id: 'turbo',
    name: 'Turbo Cell',
    icon: '🔋',
    description: 'An overcharged battery. A couple of seconds of flat-out extra speed.',
  },
  {
    id: 'glue',
    name: 'Oil Slick',
    icon: '🛢️',
    description: 'Pours a slick of black oil behind you. Anyone who drives through it spins out.',
  },
  {
    id: 'pulse',
    name: 'Zap Ring',
    icon: '⚡',
    description: 'A static shock-wave that bursts outward and scrambles every car close to you.',
  },
  {
    id: 'marble',
    name: 'Mega Marble',
    icon: '🔮',
    description: 'A giant glass marble that rolls down the track, bouncing off the walls.',
    // no longer handed out (its slot stays: item indices are a network wire format)
    retired: true,
  },
  {
    id: 'shield',
    name: 'Bubble Shield',
    icon: '🫧',
    description: 'A soapy force bubble. Shrugs off the next hit for a few seconds.',
  },
  {
    id: 'zaptow',
    name: 'Magna Tug',
    icon: '🧲',
    description: 'A crackling magnet beam. Latches onto the racer ahead and reels you in while they drag.',
    retired: true, // taken out of the crates (its slot stays: item indices are a network wire format)
  },
  {
    id: 'shockcloud',
    name: 'Grumble Cloud',
    icon: '🌩️',
    description: 'A grumpy little storm. Zaps everyone ahead of you tiny and slow for a moment.',
    retired: true, // taken out of the crates (its slot stays: item indices are a network wire format)
  },
  {
    id: 'pogo',
    name: 'Pogo Spring',
    icon: '🦘',
    description: 'A giant spring under the chassis. Hop clean over goo, marbles and rivals — the landing thump shoves cars nearby.',
  },
  // ---- the five below were added later: indices are a network wire format, so new items only ever go at the end
  {
    id: 'bigpaw',
    name: 'Big Paw',
    icon: '🐾',
    description: 'The house cat takes a swipe at the race leader: get out of the shadow before the paw comes down.',
    retired: true, // taken out of the crates (its slot stays: item indices are a network wire format)
  },
  {
    id: 'blocks',
    name: 'Block Party',
    icon: '🧱',
    description: 'Tips a row of toy blocks across the road behind you for the pack to plough through.',
  },
  {
    id: 'jumbo',
    name: 'Super Size',
    icon: '⬆️',
    description: 'Grow huge for a few seconds: nothing can hurt you and every car you touch is flicked aside.',
    retired: true, // taken out of the crates (its slot stays: item indices are a network wire format)
  },
  {
    id: 'glider',
    name: 'Paper Glider',
    icon: '🪁',
    description: 'Folds out paper wings and glides over everything, with a boost on touchdown — best off a ramp.',
  },
  {
    id: 'jammer',
    name: 'Remote Jammer',
    icon: '📡',
    description: 'Scrambles the radio of the racer ahead so their steering is back to front for a moment.',
  },
  // ---- throwables (throwables.js)
  {
    id: 'spintwins',
    name: 'Spin Twins',
    icon: '🔵',
    description: 'Two charged orbs spin round each other up the road and burst in the pack: every car nearby spins out and slows down.',
  },
  {
    id: 'firecracker',
    name: 'Firecracker Fan',
    icon: '🧨',
    description: 'Three firecrackers in a spread. Each one pops the first car it reaches.',
  },
  {
    id: 'boomerang',
    name: 'Boomerang',
    icon: '🪃',
    description: 'Curves out ahead and comes back to you, clipping cars on the way out and on the way back.',
  },
  {
    id: 'tickbomb',
    name: 'Tick Bomb',
    icon: '💣',
    description: 'Sticks to the car ahead and goes off three seconds later. Its driver can pass it on by bumping another car.',
  },
  // ---- race changers (specials.js; the volley and the hunter fly as rockets, the balloon as a shot)
  {
    id: 'volley',
    name: 'Rocket Volley',
    icon: '🎆',
    description: 'Five little rockets at once, each one chasing a different car ahead.',
  },
  {
    id: 'hunter',
    name: 'Leader Hunter',
    icon: '🎯',
    description: 'A big rocket that flies high over the pack, all the way to whoever is in first, and blows them sky high.',
  },
  {
    id: 'balloon',
    name: 'Water Balloon',
    icon: '🎈',
    description: 'Lobbed in a high arc over the cars ahead. It bursts where it lands and spins out everyone in the splash.',
  },
  {
    id: 'snowglobe',
    name: 'Snow Globe',
    icon: '❄️',
    description: 'Shakes up a blizzard behind you: the cars on your tail freeze over, slide on ice and can barely steer.',
  },
  {
    id: 'warp',
    name: 'Warp Tunnel',
    icon: '🌀',
    description: 'Opens a portal in front of you and shoots you out a quarter of a lap further on. Only for the back of the pack.',
  },
];

/** the nine items of the original game, in wire order: the only ones a network race hands out */
export const ORIGINAL_ITEM_IDS = ['rocket', 'turbo', 'glue', 'pulse', 'marble', 'shield', 'zaptow', 'shockcloud', 'pogo'];

export const ITEM_BY_ID = Object.create(null);
for (const it of ITEMS) ITEM_BY_ID[it.id] = it;

// Tunables shared by the weapon code and the tests. Keys ending in `2` are the level 2 values (a second crate
// upgrades the held item, see Weapons.use(st, id, level)).
export const ITEM_TUNING = {
  // level 2: three rockets in a `fan` (rad between neighbours), each after a different car when there is one
  rocket: { spin: 1.1, launch: 5.5, impulse: 4, life: 4.0, turn: 3.2, fan: 0.16 },
  turbo: { boost: 2.4, boost2: 3.8 },
  // level 2: three puddles in a row across the road, `spread` apart
  glue: { spin: 0.9, slow: 0.45, life: 18, radius: 2.0, arm: 1.2, spread: 3.7 },
  pulse: { spin: 0.9, launch: 3.5, impulse: 5, radius: 10, duration: 0.45, radius2: 15 },
  // level 2: two marbles side by side (`spread` either side, `fan` rad apart)
  marble: { spin: 0.8, launch: 4, impulse: 9, life: 7, speed: 46, radius: 0.75, spread: 1.4, fan: 0.09 },
  shield: { time: 6, time2: 10 },
  // tow beam: `range` = max road distance to latch, `snap` = beam breaks beyond this, `pull` = extra accel toward the
  // target up to `top` x the car's top speed; the towed car is capped at `slow` x its top speed while latched
  zaptow: { time: 2.5, range: 45, snap: 62, pull: 30, top: 1.22, slow: 0.88, fizzleBoost: 0.7, pull2: 50, top2: 1.36, slow2: 0.8 },
  // storm: every car ahead in the standings is shrunk (visual `scale`) and capped at `slow` x top speed (can still steer)
  shockcloud: { time: 2.5, slow: 0.65, scale: 0.6, slow2: 0.5 },
  // pogo: hop (`launch` = vertical speed, ~0.9 s of air) + forward `kick`; landing ring nudges cars within `radius`
  // level 2: a higher hop (`launch2`) and a second one straight off the landing at `rehop` x that
  pogo: { launch: 14, kick: 9, radius: 6.5, nudge: 6, hop: 2.5, ring: 0.4, launch2: 17, rehop: 0.85 },
  // paw: the shadow chases the target's lead point for `follow` s (smoothing rate `chase`), freezes for `lock` s, then
  // slams. Cars inside `radius` are squashed: `squash` s flat and capped at `slow` x top speed. Cars up to `reach`
  // further out are shoved away (`shove` impulse, `hop` launch, no spin).
  bigpaw: { follow: 0.85, lock: 0.35, chase: 9, radius: 4.2, radius2: 6.0, squash: 1.2, slow: 0.35, reach: 4.5, shove: 7, hop: 2.2, press: 0.3, lift: 0.55 },
  // blocks: a row of up to `count` toy blocks `back` units behind the car, `spacing` apart; each is a kickable prop of
  // `mass` whose recoil the car feels `share` of (about a quarter of its speed for a full hit). Level 2: a second row
  // `rowGap` further back. They clear themselves after `life` s.
  blocks: { count: 5, spacing: 2.3, radius: 0.8, back: 3.4, rowGap: 4.6, life: 12, mass: 0.6, share: 0.45 },
  // jumbo: `scale` x the size for `time` s, mass x `mass`, hit immune, pushed up to `speed` x top speed (`assist` u/s²);
  // a car it touches gets `flickSpin` s of spin, a `flickHop` and a `flick` impulse away from it
  jumbo: { time: 4, time2: 6, scale: 1.8, mass: 4, speed: 1.07, assist: 9, flickSpin: 0.5, flickHop: 3, flick: 7 },
  // glider: `hop` + car.glideTime = `time`; used in the air (off a ramp) it gets `airBonus` s more and an `airLift`
  glider: { time: 2.6, time2: 3.8, hop: 7, airBonus: 1.6, airLift: 3.5, landBoost: 0.8 },
  // jammer: car.steerFlip for `time` s on the car ahead within `range` (road distance); level 2: the two cars ahead
  jammer: { time: 1.5, range: 45, fizzleBoost: 0.7 },
  // spin twins: fly up the road (homing on the car ahead) and burst within `trigger` of a car or when `life` runs out;
  // every car within `radius` spins (`spin` s), hops (`hop`) and loses `slow` of its speed
  spintwins: { speed: 58, life: 3.2, turn: 2.6, trigger: 6, radius: 11, radius2: 15, spin: 1.2, hop: 3.2, slow: 0.5, push: 3 },
  // firecrackers: `count` (level 2: `count2`) in a fan `fan` rad apart; each pops the first car it reaches
  firecracker: { count: 3, count2: 5, fan: 0.13, speed: 62, life: 2.4, turn: 1.6, spin: 0.85, launch: 3, impulse: 3 },
  // boomerang: `out` s up the road (swinging `swing` units to one side), then home on the thrower; each car is hit
  // once per leg. Level 2: a pair, one swinging to each side.
  boomerang: { speed: 56, out: 1.1, life: 4.2, turn: 3.0, back: 6.0, swing: 5, spin: 0.9, launch: 2.5, impulse: 4, catch: 2.6 },
  // tick bomb: thrown at the car ahead (the car behind when leading); stuck on, it goes off after `fuse` (level 2:
  // `fuse2` and a wider `splash2`). Bumping another car passes it on with the time that is left (at least `minLeft`,
  // which stays below `pass`, the wait before it can be passed again, so a bomb always goes off); never straight back.
  // volley: `count` (level 2: `count2`) rockets fanned `fan` rad apart, each after a different car ahead within `reach`
  volley: { count: 5, count2: 8, fan: 0.2, reach: 0.5, scale: 0.85, spin: 0.9, launch: 4, impulse: 3 },
  // hunter: flies `alt` above the road at `speed` (faster than any car) until it is `dive` units from the leader, then
  // dives onto them; walls and other cars do not stop it. Level 2: a wider blast that also catches cars near the leader.
  hunter: { speed: 82, alt: 7, dive: 22, life: 14, turn: 4.2, spin: 1.2, launch: 11, impulse: 6, scale: 2.1, blast: 0, blast2: 9 },
  // balloon: lobbed to the car ahead within `range` (else `lob` units up the road) in `air` s; bursts on landing, every
  // car within `splash` (level 2: `splash2`) spins `spin` s and loses `slow` of its speed
  balloon: { range: 55, lob: 38, air: 0.95, splash: 7.5, splash2: 11, spin: 1.0, hop: 3, slow: 0.4, push: 4 },
  // snow globe: every car behind within `range` road units (at most `max`; level 2: `range2`, `max2`) is frozen for
  // `time` s: top speed x `slow`, and car.iceTime (little grip, slow steering)
  snowglobe: { range: 48, range2: 70, max: 3, max2: 5, time: 2.2, time2: 2.5, slow: 0.6, grow: 0.45 },
  // warp: a portal opens `ahead` units in front; driving into it (or after `wait` s) the car comes out `skip` of a lap
  // further on (never across the finish line on the last lap), with a `boost` s boost. Level 2: a longer skip.
  warp: { ahead: 9, wait: 0.7, skip: 0.25, skip2: 0.33, boost: 1.4, linger: 1.1 },
  tickbomb: { speed: 64, life: 2.5, turn: 7, fuse: 3, fuse2: 2.4, minLeft: 0.6, pass: 0.8, spin: 1.2, launch: 7, splash: 4.5, splash2: 7, splashSpin: 0.7, splashPush: 6 },
};

export const MAX_SLOW_TIME = 2.5;   // fairness: a slow-down that still lets the driver steer lasts at most this long
export const SLOW_GRACE = 2.5;      // s after a slow-down ended during which the car can not be slowed again

/** items that only work on a car in front: never handed to the race leader */
const NEEDS_AHEAD = new Set(['rocket', 'firecracker', 'spintwins', 'boomerang', 'zaptow', 'shockcloud', 'bigpaw', 'jammer',
  'volley', 'hunter', 'balloon']);
/** items that only work on a car behind: never handed to the car in last place */
const NEEDS_BEHIND = new Set(['snowglobe']);
/** items for the back half of the field only (a car must be behind at least half the others) */
const BACK_HALF = new Set(['warp']);
/** items that need another car somewhere in the race */
const NEEDS_COMPANY = new Set(['tickbomb']);
/** items that move the car itself across the map: kept out of network races (the owner simulates its own car) */
export const LOCAL_ONLY_ITEMS = ['warp'];

const _pick = new Int32Array(ITEMS.length);

/**
 * Random item, every item equally likely wherever the car is. Items that could do nothing are left out: ones aimed
 * at a car in front for the leader (`position` 1), ones aimed behind for the last car, ones that need company in a
 * race of one; the race changers (BACK_HALF) only go to the back half of the field.
 * opts.pool: optional array of item ids the roulette is limited to (race twists, air crates);
 * opts.exclude: optional array of ids left out. Uses exactly one `rnd()` call.
 */
export function pickItemFor(position, total, rnd = Math.random, opts) {
  const alone = !(total > 1), leader = alone || position <= 1, last = alone || position >= total;
  const back = !alone && position > total / 2;
  const pool = opts && opts.pool, exclude = opts && opts.exclude;
  let n = 0;
  for (let i = 0; i < ITEMS.length; i++) {
    const it = ITEMS[i], id = it.id;
    if (it.retired) continue;
    if ((pool && pool.indexOf(id) < 0) || (exclude && exclude.indexOf(id) >= 0)) continue;
    if ((leader && NEEDS_AHEAD.has(id)) || (last && NEEDS_BEHIND.has(id)) || (alone && NEEDS_COMPANY.has(id))) continue;
    if (!back && BACK_HALF.has(id)) continue;
    _pick[n++] = i;
  }
  const r = rnd();
  if (!n) return (pool && pool.length && ITEM_BY_ID[pool[0]]) || ITEMS[1];
  return ITEMS[_pick[Math.min(n - 1, (r * n) | 0)]];
}
