// Toyz Race — the career: driver level and XP, cosmetics, car mastery, daily challenges and the streak, seasons,
// the weekly event and ranked rating (docs/DATABASE.md, section 3.7).
//
// The server keeps every number (server/api.js); this file is shared so both sides agree on the rules and the game
// can draw bars and say what is next. Plain data and pure functions, no DOM: the server imports it.

// ---------------------------------------------------------------- XP and levels
export const LEVEL_MAX = 50;

/** XP from one race or session. Multiplayer by place (1st … 8th), single player by place (1st, 2nd, 3rd, finished). */
export const XP = {
  match: [150, 125, 110, 95, 85, 75, 70, 65],
  matchDnf: 30,
  single: [60, 45, 35, 25],
  session: 25,
  medal: 20,
  /** the most a player can earn in one day (UTC) from single-player races (multiplayer has no cap) */
  cap: { single: 600 },
  /** every 7th day of a streak */
  streak: 1000,
};
/** drops for every 7th day of a streak */
export const STREAK_DROPS = 300;
export const STREAK_DAYS = 7;

/** XP needed to go from level `n` to `n + 1` */
export const xpToNext = (n) => 200 + 60 * (Math.max(1, n) - 1);

/** level, XP into it and XP needed for the next, from a total */
export function levelOf(total) {
  let xp = Math.max(0, Math.floor(Number(total) || 0));
  let level = 1;
  while (level < LEVEL_MAX && xp >= xpToNext(level)) {
    xp -= xpToNext(level);
    level++;
  }
  return { level, into: level >= LEVEL_MAX ? 0 : xp, need: level >= LEVEL_MAX ? 0 : xpToNext(level), total: Math.max(0, Math.floor(Number(total) || 0)), max: level >= LEVEL_MAX };
}

/** XP for one car of a multiplayer race */
export function matchXp({ position, finished }) {
  if (!finished) return XP.matchDnf;
  return XP.match[Math.min(XP.match.length, Math.max(1, position | 0)) - 1];
}

// ---------------------------------------------------------------- cosmetics
/**
 * What levels (and seasons) unlock. `color` is 0xRRGGBB. `trail`: the tyre / boost trail; `flame`: the boost flame;
 * `horn`: the horn (H in a race); `frame`: the nameplate over the car in multiplayer; `gold`: the gold ultimate.
 * Level 1 items are what everybody has.
 */
export const COSMETICS = [
  { id: 'trail-stock', kind: 'trail', name: 'Stock', level: 1, color: null },
  { id: 'trail-mint', kind: 'trail', name: 'Mint', level: 3, color: 0x6ee0b8 },
  { id: 'trail-sunset', kind: 'trail', name: 'Sunset', level: 8, color: 0xff7a3d },
  { id: 'trail-violet', kind: 'trail', name: 'Violet', level: 15, color: 0xa77bff },
  { id: 'trail-gold', kind: 'trail', name: 'Gold', level: 25, color: 0xffcf3a },
  { id: 'flame-stock', kind: 'flame', name: 'Stock', level: 1, color: null },
  { id: 'flame-blue', kind: 'flame', name: 'Blue', level: 5, color: 0x4aa8ff },
  { id: 'flame-green', kind: 'flame', name: 'Emerald', level: 12, color: 0x2fe08a },
  { id: 'flame-pink', kind: 'flame', name: 'Pink', level: 20, color: 0xff4fa8 },
  { id: 'flame-white', kind: 'flame', name: 'White hot', level: 30, color: 0xf4f6ff },
  { id: 'horn-beep', kind: 'horn', name: 'Beep', level: 1 },
  { id: 'horn-duck', kind: 'horn', name: 'Squeaky duck', level: 4 },
  { id: 'horn-truck', kind: 'horn', name: 'Big truck', level: 10 },
  { id: 'horn-tune', kind: 'horn', name: 'Little tune', level: 18 },
  { id: 'horn-siren', kind: 'horn', name: 'Siren', level: 28 },
  { id: 'frame-plain', kind: 'frame', name: 'Plain', level: 1, color: null },
  { id: 'frame-teal', kind: 'frame', name: 'Teal', level: 6, color: 0x19d3c5 },
  { id: 'frame-orange', kind: 'frame', name: 'Orange', level: 14, color: 0xff6b1a },
  { id: 'frame-chrome', kind: 'frame', name: 'Chrome', level: 22, color: 0xd8e0f0 },
  { id: 'frame-gold', kind: 'frame', name: 'Gold', level: 35, color: 0xffcf3a },
  { id: 'gold-ult', kind: 'gold', name: 'Gold ultimate', level: 40 },
  // season rewards (season tiers 10, 20 and 30): kept for good once reached
  { id: 'trail-season', kind: 'trail', name: 'Season stripe', level: 0, color: 0x19d3c5, season: true },
  { id: 'flame-season', kind: 'flame', name: 'Season flame', level: 0, color: 0xc06bff, season: true },
  { id: 'frame-season', kind: 'frame', name: 'Season frame', level: 0, color: 0xff3d77, season: true },
];
export const COSMETIC_BY_ID = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));
export const COSMETIC_KINDS = ['trail', 'flame', 'horn', 'frame', 'gold'];
export const DEFAULT_LOOK = { trail: 'trail-stock', flame: 'flame-stock', horn: 'horn-beep', frame: 'frame-plain', gold: null };

/** ids a player owns: everything up to their level, plus season rewards in `extra` */
export function ownedCosmetics(level, extra = []) {
  const set = new Set(COSMETICS.filter((c) => !c.season && c.level <= level).map((c) => c.id));
  for (const id of extra || []) if (COSMETIC_BY_ID[id] && COSMETIC_BY_ID[id].season) set.add(id);
  return [...set];
}
/** the unlocks a level-up from `from` to `to` brings */
export const unlocksBetween = (from, to) => COSMETICS.filter((c) => !c.season && c.level > from && c.level <= to);

/** a look as stored and sent: one owned id per kind (`gold`: 'gold-ult' or null) */
export function cleanLook(raw, owned) {
  const own = new Set(owned || []);
  const out = { ...DEFAULT_LOOK };
  const r = raw && typeof raw === 'object' ? raw : {};
  for (const kind of COSMETIC_KINDS) {
    const id = r[kind];
    const c = typeof id === 'string' ? COSMETIC_BY_ID[id] : null;
    if (c && c.kind === kind && own.has(id)) out[kind] = id;
  }
  return out;
}
/** the colours and sounds a look means in a race (any machine draws another player's look from this) */
export function lookParts(look) {
  const l = look && typeof look === 'object' ? look : {};
  const col = (id) => (COSMETIC_BY_ID[id] && COSMETIC_BY_ID[id].color != null ? COSMETIC_BY_ID[id].color : null);
  return {
    trail: col(l.trail),
    flame: col(l.flame),
    frame: col(l.frame),
    horn: COSMETIC_BY_ID[l.horn] && COSMETIC_BY_ID[l.horn].kind === 'horn' ? l.horn : 'horn-beep',
    gold: l.gold === 'gold-ult',
  };
}

// ---------------------------------------------------------------- car mastery
/** total XP for mastery 2, 3, 4 and 5 of one car (a car earns the XP of every race driven in it) */
export const MASTERY_AT = [0, 400, 1200, 2500, 4500];
export function masteryOf(xp) {
  const v = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < MASTERY_AT.length && v >= MASTERY_AT[level]) level++;
  const max = level >= MASTERY_AT.length;
  return { level, xp: v, into: max ? 0 : v - MASTERY_AT[level - 1], need: max ? 0 : MASTERY_AT[level] - MASTERY_AT[level - 1], max };
}

// ---------------------------------------------------------------- daily challenges and the streak
/** `stat`: what a race report counts (see raceStats). Three a day, picked from these by the day and the player. */
export const CHALLENGES = [
  { id: 'race3', text: 'Finish 3 races', stat: 'races', goal: 3, xp: 150, drops: 20 },
  { id: 'win1', text: 'Win a race', stat: 'wins', goal: 1, xp: 200, drops: 30 },
  { id: 'podium2', text: 'Finish on the podium twice', stat: 'podiums', goal: 2, xp: 200, drops: 25 },
  { id: 'mp2', text: 'Finish 2 multiplayer races', stat: 'mp', goal: 2, xp: 250, drops: 30 },
  { id: 'tricks10', text: 'Land 10 tricks', stat: 'tricks', goal: 10, xp: 150, drops: 20 },
  { id: 'hits5', text: 'Hit rivals 5 times with items', stat: 'hits', goal: 5, xp: 150, drops: 20 },
  { id: 'ults3', text: 'Fire your ultimate 3 times', stat: 'ults', goal: 3, xp: 150, drops: 20 },
  { id: 'items15', text: 'Pick up 15 items', stat: 'items', goal: 15, xp: 120, drops: 15 },
  { id: 'drift8', text: 'Get 8 drift boosts', stat: 'drifts', goal: 8, xp: 150, drops: 20 },
  { id: 'event1', text: 'Race the weekly event', stat: 'event', goal: 1, xp: 200, drops: 25 },
];
export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));
export const STAT_KEYS = ['races', 'wins', 'podiums', 'mp', 'tricks', 'hits', 'ults', 'items', 'drifts', 'event'];

/** 'YYYY-MM-DD' of a date in UTC */
export const dayKey = (d = new Date()) => new Date(d).toISOString().slice(0, 10);

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
/** the three challenge ids of one player on one day (always the same three) */
export function dailyChallenges(day, playerId) {
  const pool = CHALLENGES.map((c) => c.id);
  const out = [];
  let h = hash(String(day) + ':' + String(playerId || ''));
  while (out.length < 3 && pool.length) {
    out.push(pool.splice(h % pool.length, 1)[0]);
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
  }
  return out;
}

/**
 * What one race report adds to the challenge counters. `r`: { finished, position, total, mp, event, stats: { tricks,
 * hits, ults, items, drifts } }. Numbers are clamped: one race cannot count more than a race can hold.
 */
export function raceStats(r) {
  const s = r && r.stats && typeof r.stats === 'object' ? r.stats : {};
  const n = (v, hi) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));
  const finished = !!(r && r.finished);
  const pos = r ? r.position | 0 : 0;
  const many = r && (r.total | 0) > 1;
  return {
    races: finished ? 1 : 0,
    wins: finished && many && pos === 1 ? 1 : 0,
    podiums: finished && many && pos >= 1 && pos <= 3 ? 1 : 0,
    mp: finished && r.mp ? 1 : 0,
    tricks: n(s.tricks, 40),
    hits: n(s.hits, 20),
    ults: n(s.ults, 8),
    items: n(s.items, 30),
    drifts: n(s.drifts, 30),
    event: r && r.event ? 1 : 0,
  };
}
/** a stats object as the game sends it (anything else is dropped) */
export function cleanStats(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const n = (v) => Math.max(0, Math.min(999, Math.floor(Number(v) || 0)));
  return { tricks: n(s.tricks), hits: n(s.hits), ults: n(s.ults), items: n(s.items), drifts: n(s.drifts) };
}

// ---------------------------------------------------------------- seasons
const WEEK = 7 * 86400000;
/** Monday 7 December 2026, 00:00 UTC: the start of season 1 and of week 1 */
export const EPOCH = Date.UTC(2026, 11, 7);
export const SEASON_WEEKS = 8;
export const SEASON_TIERS = 30;
export const SEASON_TIER_XP = 600;

/** the season of a date: { n, start, end } (ms) */
export function seasonOf(d = Date.now()) {
  const t = new Date(d).getTime();
  const n = Math.max(1, Math.floor((t - EPOCH) / (SEASON_WEEKS * WEEK)) + 1);
  const start = EPOCH + (n - 1) * SEASON_WEEKS * WEEK;
  return { n, start, end: start + SEASON_WEEKS * WEEK };
}
/** tier reached (0 … 30) with `xp` earned this season */
export const seasonTier = (xp) => Math.max(0, Math.min(SEASON_TIERS, Math.floor((Number(xp) || 0) / SEASON_TIER_XP)));

/** the free reward of each tier: drops, and a cosmetic every 10 tiers */
export function seasonReward(tier) {
  if (tier === 10) return { tier, kind: 'cosmetic', id: 'trail-season', name: 'Season stripe trail' };
  if (tier === 20) return { tier, kind: 'cosmetic', id: 'flame-season', name: 'Season flame' };
  if (tier === 30) return { tier, kind: 'cosmetic', id: 'frame-season', name: 'Season frame' };
  const drops = tier % 5 === 0 ? 150 : 40;
  return { tier, kind: 'drops', drops, name: drops + ' oil drops' };
}

// ---------------------------------------------------------------- the weekly event
/**
 * One featured track a week with a twist (single player, 3 laps against 7 bots). A finished event race scores
 * EVENT_POINTS by place; the week's board adds up a player's best EVENT_BEST results.
 */
export const TWISTS = [
  { id: 'overcharge', name: 'Overcharge', text: 'Ultimates charge twice as fast' },
  { id: 'double', name: 'Double trouble', text: 'Every item box gives a level 2 item' },
  { id: 'rockets', name: 'Rocket rain', text: 'Item boxes only hold attack items' },
];
export const TWIST_BY_ID = Object.fromEntries(TWISTS.map((t) => [t.id, t]));
export const EVENT_TRACKS = ['garden', 'kitchen', 'snow', 'toyshop', 'bedroom', 'beach', 'desert', 'blocky', 'galaxy', 'forest'];
export const EVENT_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const EVENT_BEST = 5;
export const EVENT_LAPS = 3;
/** event races that count per day */
export const EVENT_PER_DAY = 10;
/** the items 'rockets' allows */
export const ATTACK_ITEMS = ['rocket', 'firecracker', 'spintwins', 'boomerang', 'tickbomb', 'pulse', 'zaptow', 'bigpaw', 'jammer', 'shockcloud'];

/** the week of a date: { n, start, end } (ms), week 1 starts at EPOCH */
export function weekOf(d = Date.now()) {
  const t = new Date(d).getTime();
  const n = Math.max(1, Math.floor((t - EPOCH) / WEEK) + 1);
  const start = EPOCH + (n - 1) * WEEK;
  return { n, start, end: start + WEEK };
}
/** this week's event: { week, trackId, twist, start, end } */
export function eventOf(d = Date.now()) {
  const w = weekOf(d);
  const h = hash('event:' + w.n);
  return { week: w.n, trackId: EVENT_TRACKS[h % EVENT_TRACKS.length], twist: TWISTS[(h >>> 8) % TWISTS.length].id, start: w.start, end: w.end };
}
export const eventPoints = (position, finished) => (finished ? EVENT_POINTS[Math.min(EVENT_POINTS.length, Math.max(1, position | 0)) - 1] : 0);

// ---------------------------------------------------------------- ranked
export const RANK = {
  start: 1000,
  placements: 5,
  kPlacement: 64,
  k: 28,
  /** what a bot counts as */
  bot: 1000,
  /** a ranked race changes ratings only with this many human drivers */
  humans: 2,
};
export const RANK_TIERS = [
  { id: 'bronze', name: 'Bronze', min: 0, color: 0xc9814a },
  { id: 'silver', name: 'Silver', min: 1100, color: 0xc8d0dc },
  { id: 'gold', name: 'Gold', min: 1250, color: 0xffcf3a },
  { id: 'platinum', name: 'Platinum', min: 1400, color: 0x6ee0d0 },
  { id: 'diamond', name: 'Diamond', min: 1550, color: 0x7fb4ff },
  { id: 'champion', name: 'Champion', min: 1700, color: 0xff5ea8 },
];
/** the tier of a rating; null while placement races are left */
export function tierOf(rating, games) {
  if ((games | 0) < RANK.placements) return null;
  let t = RANK_TIERS[0];
  for (const x of RANK_TIERS) if (rating >= x.min) t = x;
  return t;
}
/** a new season starts every player halfway back to the start */
export const softReset = (rating) => Math.round(RANK.start + ((Number(rating) || RANK.start) - RANK.start) / 2);

/**
 * Rating changes for one ranked race. `cars` in finishing order: { id (null for a bot), rating, games, finished }.
 * Each human is scored against every other car (beating it: 1, losing: 0, by place; a car that did not finish
 * loses to every finisher), Elo style, with a bigger step during placements. Returns Map id -> delta.
 */
export function rankDeltas(cars) {
  const out = new Map();
  const list = cars.map((c, i) => ({ ...c, place: i, rating: c.id ? (Number(c.rating) || RANK.start) : RANK.bot }));
  const n = list.length;
  if (n < 2) return out;
  for (const a of list) {
    if (!a.id) continue;
    let sum = 0;
    for (const b of list) {
      if (b === a) continue;
      const expected = 1 / (1 + Math.pow(10, (b.rating - a.rating) / 400));
      const won = a.finished && (!b.finished || a.place < b.place) ? 1 : 0;
      // a bot counts half: beating the field matters, but rating is about the other people
      sum += (won - expected) * (b.id ? 1 : 0.5);
    }
    const weight = list.reduce((w, b) => w + (b === a ? 0 : b.id ? 1 : 0.5), 0);
    const k = (a.games | 0) < RANK.placements ? RANK.kPlacement : RANK.k;
    out.set(a.id, Math.round((k * sum) / Math.max(1, weight) * 2));
  }
  return out;
}
