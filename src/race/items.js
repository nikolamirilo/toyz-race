// Toyz Race — item definitions + position-weighted item roulette.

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
    name: 'Goo Blob',
    icon: '🟢',
    description: 'Drops a sticky puddle behind you. Anyone who drives through it spins out.',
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
  },
  {
    id: 'shockcloud',
    name: 'Grumble Cloud',
    icon: '🌩️',
    description: 'A grumpy little storm. Zaps everyone ahead of you tiny and slow for a moment.',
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
  },
  {
    id: 'blocks',
    name: 'Block Party',
    icon: '🧱',
    description: 'Tips a row of toy blocks across the road behind you for the pack to plough through.',
  },
  {
    id: 'jumbo',
    name: 'Jumbo Juice',
    icon: '🧃',
    description: 'Grow huge for a few seconds: nothing can hurt you and every car you touch is flicked aside.',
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
};

export const MAX_SLOW_TIME = 2.5;   // fairness: a slow-down that still lets the driver steer lasts at most this long
export const SLOW_GRACE = 2.5;      // s after a slow-down ended during which the car can not be slowed again

const _w = new Float32Array(ITEMS.length);

/**
 * Weighted random item. `position` is 1-based, leaders get defensive items, back markers get turbo / rockets.
 * opts.pool: optional array of item ids the roulette is limited to (multiplayer passes ORIGINAL_ITEM_IDS);
 * opts.exclude: optional array of ids left out (an air crate never gives a pogo).
 */
export function pickItemFor(position, total, rnd = Math.random, opts) {
  const rel = total > 1 ? (position - 1) / (total - 1) : 0.5; // 0 = leader, 1 = last
  const mid = 1 - Math.abs(2 * rel - 1);
  const company = total > 1;
  _w[0] = 0.35 + 1.7 * rel; // rocket
  _w[1] = 0.55 + 1.7 * rel; // turbo
  _w[2] = 1.5 - 1.05 * rel; // glue
  _w[3] = 0.55 + 0.8 * mid; // pulse
  _w[4] = 0.75 + 0.45 * rel; // marble
  _w[5] = 1.5 - 1.15 * rel; // shield
  _w[6] = 0.2 + 0.7 * rel + 0.6 * mid; // tow beam: needs somebody ahead
  _w[7] = 0.03 + 1.25 * rel * rel; // storm: punishes the cars in front, so (almost) never for the leaders
  _w[8] = 0.6; // pogo
  _w[9] = company && position > 1 ? 0.12 + 0.9 * rel : 0; // big paw: goes for the leader, so NEVER for the leader
  _w[10] = 0.95 - 0.55 * rel; // blocks: a road block is a leader's tool
  _w[11] = 0.35 + 0.75 * mid + 0.25 * rel; // jumbo: for the brawl in the pack
  _w[12] = 0.5 + 0.35 * rel; // glider
  _w[13] = company ? 0.15 + 0.6 * rel + 0.5 * mid : 0; // jammer: needs somebody ahead
  const pool = opts && opts.pool, exclude = opts && opts.exclude;
  let sum = 0;
  for (let i = 0; i < _w.length; i++) {
    const id = ITEMS[i].id;
    if ((pool && pool.indexOf(id) < 0) || (exclude && exclude.indexOf(id) >= 0)) _w[i] = 0;
    sum += _w[i];
  }
  if (!(sum > 0)) return (pool && pool.length && ITEM_BY_ID[pool[0]]) || ITEMS[1];
  let r = rnd() * sum, last = 0;
  for (let i = 0; i < _w.length; i++) {
    if (!(_w[i] > 0)) continue;
    last = i;
    r -= _w[i];
    if (r <= 0) return ITEMS[i];
  }
  return ITEMS[last];
}
