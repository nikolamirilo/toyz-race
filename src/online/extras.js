// Toyz Race — what keeps players coming back, beyond the career: achievements, the collection book, rivals, the
// welcome-back gift, crews and weekend cups (docs/DATABASE.md, section 3.8).
//
// The rules are shared: the server (server/extras.js) counts and pays, the game shows. Plain data, no DOM.

import { CARS } from '../cars/defs.js';
import { TRACK_RULES, isMirrorBoard } from '../tracks/rules.js';
import { EPOCH } from './career.js';

const WEEK = 7 * 86400000;
const DAY = 86400000;
/** the race tracks (no mirror boards) */
export const TRACK_IDS = Object.keys(TRACK_RULES).filter((id) => !isMirrorBoard(id));

// ---------------------------------------------------------------- lifetime counters
/** counters added up over every race a profile drove (player_stats.stats) */
export const LIFE_KEYS = [
  'races', 'wins', 'podiums', 'mp', 'mpWins', 'tricks', 'hits', 'ults', 'items', 'drifts', 'event',
  'night', 'rain', 'mirror', 'battles', 'battleWins',
];

/**
 * What one race adds to the lifetime counters. `r`: { finished, position, total, mp, conditions, mirror, battle, event,
 * stats }. A battle counts as a battle, not as a race.
 */
export function lifeDelta(r) {
  const s = r && r.stats && typeof r.stats === 'object' ? r.stats : {};
  const n = (v, hi) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));
  const fin = !!(r && r.finished);
  const pos = r ? r.position | 0 : 0;
  const many = !!r && (r.total | 0) > 1;
  const battle = !!(r && r.battle);
  const race = fin && !battle;
  return {
    races: race ? 1 : 0,
    wins: race && many && pos === 1 ? 1 : 0,
    podiums: race && many && pos >= 1 && pos <= 3 ? 1 : 0,
    mp: race && r.mp ? 1 : 0,
    mpWins: race && r.mp && many && pos === 1 ? 1 : 0,
    tricks: n(s.tricks, 40), hits: n(s.hits, 20), ults: n(s.ults, 10), items: n(s.items, 30), drifts: n(s.drifts, 60),
    event: race && r.event ? 1 : 0,
    night: race && r.conditions === 'night' ? 1 : 0,
    rain: race && r.conditions === 'rain' ? 1 : 0,
    mirror: race && r.mirror ? 1 : 0,
    battles: battle && fin ? 1 : 0,
    battleWins: battle && fin && many && pos === 1 ? 1 : 0,
  };
}

// ---------------------------------------------------------------- achievements
// Each is a toy trophy on the garage shelf. `stat`: a lifetime counter or a fact the server works out (level,
// friends, tracks, cars, paints, streak, mastery, ranked, rivalWins, crew, cups, cupPodiums, ghostWins).
// `shape`: how the trophy is drawn; `tier`: its metal.
const A = (id, name, text, stat, goal, drops, shape, tier) => ({ id, name, text, stat, goal, drops, shape, tier });
export const ACHIEVEMENTS = [
  A('race-1', 'Wheels Down', 'Finish your first race', 'races', 1, 10, 'flag', 'bronze'),
  A('race-25', 'Regular', 'Finish 25 races', 'races', 25, 30, 'flag', 'silver'),
  A('race-100', 'Road Worn', 'Finish 100 races', 'races', 100, 80, 'flag', 'gold'),
  A('race-500', 'Toy Box Legend', 'Finish 500 races', 'races', 500, 200, 'crown', 'gold'),
  A('win-1', 'First Win', 'Win a race', 'wins', 1, 15, 'cup', 'bronze'),
  A('win-10', 'Winning Habit', 'Win 10 races', 'wins', 10, 40, 'cup', 'silver'),
  A('win-50', 'Top Shelf', 'Win 50 races', 'wins', 50, 120, 'cup', 'gold'),
  A('podium-25', 'Steady Hands', 'Finish on the podium 25 times', 'podiums', 25, 40, 'medal', 'silver'),
  A('podium-100', 'Podium Regular', 'Finish on the podium 100 times', 'podiums', 100, 100, 'medal', 'gold'),

  A('mp-1', 'Hello World', 'Finish an online race', 'mp', 1, 15, 'globe', 'bronze'),
  A('mp-25', 'Well Travelled', 'Finish 25 online races', 'mp', 25, 50, 'globe', 'silver'),
  A('mp-100', 'Always Online', 'Finish 100 online races', 'mp', 100, 150, 'globe', 'gold'),
  A('mpwin-1', 'Beat a Human', 'Win an online race', 'mpWins', 1, 25, 'cup', 'bronze'),
  A('mpwin-10', 'Room Boss', 'Win 10 online races', 'mpWins', 10, 80, 'cup', 'gold'),
  A('friend-1', 'Pit Buddy', 'Make a friend', 'friends', 1, 15, 'heart', 'bronze'),
  A('friend-5', 'Full Paddock', 'Make 5 friends', 'friends', 5, 40, 'heart', 'silver'),
  A('rival-3', 'Got Your Number', 'Beat the same player 3 times', 'rivalWins', 3, 30, 'bolt', 'silver'),
  A('crew', 'Team Colours', 'Join or start a crew', 'crew', 1, 20, 'shield', 'bronze'),

  A('drift-100', 'Sideways', 'Land 100 drift boosts', 'drifts', 100, 20, 'wheel', 'bronze'),
  A('drift-1000', 'Tyre Smoker', 'Land 1000 drift boosts', 'drifts', 1000, 80, 'wheel', 'gold'),
  A('trick-50', 'Show Off', 'Land 50 tricks', 'tricks', 50, 20, 'star', 'bronze'),
  A('trick-500', 'Stunt Double', 'Land 500 tricks', 'tricks', 500, 80, 'star', 'gold'),
  A('hit-50', 'Bumper Car', 'Hit rivals with items 50 times', 'hits', 50, 20, 'bolt', 'bronze'),
  A('hit-500', 'Menace', 'Hit rivals with items 500 times', 'hits', 500, 80, 'bolt', 'gold'),
  A('ult-25', 'Big Button', 'Use your ultimate 25 times', 'ults', 25, 20, 'gem', 'bronze'),
  A('ult-250', 'Power Hungry', 'Use your ultimate 250 times', 'ults', 250, 80, 'gem', 'gold'),
  A('item-100', 'Box Collector', 'Use 100 items', 'items', 100, 20, 'box', 'bronze'),
  A('item-1000', 'Walking Arsenal', 'Use 1000 items', 'items', 1000, 80, 'box', 'gold'),

  A('night-5', 'Night Owl', 'Finish 5 night races', 'night', 5, 25, 'moon', 'silver'),
  A('rain-5', 'Rain Dancer', 'Finish 5 rain races', 'rain', 5, 25, 'drop', 'silver'),
  A('mirror-5', 'Through the Glass', 'Finish 5 mirror races', 'mirror', 5, 30, 'star', 'silver'),
  A('tracks-all', 'World Tour', 'Finish a race on every track', 'tracks', TRACK_IDS.length, 60, 'globe', 'gold'),
  A('cars-8', 'Test Driver', 'Finish a race in 8 different cars', 'cars', 8, 40, 'wheel', 'silver'),
  A('paints-16', 'Colour Chart', 'Collect 16 paint jobs in the collection book', 'paints', 16, 50, 'box', 'silver'),

  A('level-5', 'Rising', 'Reach driver level 5', 'level', 5, 20, 'medal', 'bronze'),
  A('level-15', 'Seasoned', 'Reach driver level 15', 'level', 15, 60, 'medal', 'silver'),
  A('level-30', 'Veteran', 'Reach driver level 30', 'level', 30, 150, 'medal', 'gold'),
  A('streak-7', 'Seven in a Row', 'Keep a 7-day streak', 'streak', 7, 50, 'flame', 'gold'),
  A('mastery-5', 'One With the Car', 'Take one car to mastery 5', 'mastery', 5, 60, 'crown', 'gold'),
  A('event-10', 'Eventful', 'Finish 10 weekly event races', 'event', 10, 40, 'flag', 'silver'),
  A('ranked-5', 'Placed', 'Finish your ranked placement races', 'ranked', 5, 40, 'shield', 'silver'),

  A('battle-1', 'Last Car Running', 'Win a battery battle', 'battleWins', 1, 20, 'battery', 'bronze'),
  A('battle-10', 'Fully Charged', 'Win 10 battery battles', 'battleWins', 10, 60, 'battery', 'gold'),
  A('cup-1', 'Weekend Racer', 'Finish a weekend cup', 'cups', 1, 40, 'cup', 'silver'),
  A('cup-podium', 'Cup Podium', 'Finish a weekend cup in the top 3', 'cupPodiums', 1, 100, 'crown', 'gold'),
  A('ghost-1', 'Ghost Buster', "Beat a friend's ghost challenge", 'ghostWins', 1, 30, 'ghost', 'silver'),
];
export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
/** the ids `facts` (counters and facts by name) has reached */
export const reached = (facts) => ACHIEVEMENTS.filter((a) => (Number(facts && facts[a.stat]) || 0) >= a.goal).map((a) => a.id);

// ---------------------------------------------------------------- the collection book
/** every car in every paint job: one entry for each the player finished a race in */
export const COLLECTION = CARS.flatMap((c) => (c.paints || []).map((p) => ({ carId: c.id, paintId: p.id })));
export const COLLECTION_TOTAL = COLLECTION.length;
export const inCollection = (carId, paintId) => COLLECTION.some((e) => e.carId === carId && e.paintId === paintId);
/** paid once each, when this share of the book is filled */
export const COLLECTION_STEPS = [
  { pct: 25, drops: 100, xp: 150 },
  { pct: 50, drops: 200, xp: 300 },
  { pct: 75, drops: 300, xp: 450 },
  { pct: 100, drops: 600, xp: 900 },
];
export const collectionPct = (n) => Math.floor((Math.max(0, n) * 100) / Math.max(1, COLLECTION_TOTAL));

// ---------------------------------------------------------------- welcome back
/** away this long: the next race pays double XP and a free paint shop */
export const WELCOME_DAYS = 3;
export const WELCOME_MS = WELCOME_DAYS * DAY;

// ---------------------------------------------------------------- rivals
/** races against the same player before they count as a rival */
export const RIVAL_RACES = 2;
export const RIVALS_SHOWN = 20;

// ---------------------------------------------------------------- crews
export const CREW = {
  max: 20, // players
  nameMin: 3, nameMax: 18,
  tagMin: 2, tagMax: 4,
  /** a finished online race by place, and a single-player race; single-player points are capped a day */
  mp: [12, 9, 7, 5, 4, 3, 2, 1],
  mpDnf: 1,
  single: 2,
  singlePerDay: 30,
  invitesOpen: 20, // open invites one crew can have
};
export const cleanTag = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CREW.tagMax);
export const cleanCrewName = (raw) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, CREW.nameMax);
/** crew points for one race */
export function crewPoints({ mp, position, finished }) {
  if (mp) return finished ? CREW.mp[Math.min(CREW.mp.length, Math.max(1, position | 0)) - 1] : CREW.mpDnf;
  return finished ? CREW.single : 0;
}

// ---------------------------------------------------------------- weekend cups
export const CUP_RACES = 4;
export const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const CUP_LAPS = 3;
export const CUP_XP = [300, 200, 150, 80]; // 1st, 2nd, 3rd, anyone who finished the cup
export const CUP_DROPS = [150, 100, 70, 30];
/** points for one cup race */
export const cupPoints = (position, finished) => (finished ? CUP_POINTS[Math.min(CUP_POINTS.length, Math.max(1, position | 0)) - 1] : 0);

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const CUP_NAMES = ['Garden Gate', 'Teaspoon', 'Snowglobe', 'Wind-up', 'Bedtime', 'Sandcastle', 'Tumbleweed', 'Brick', 'Stardust', 'Pinecone'];
/**
 * The cup of a weekend: its number (weeks since the season epoch), name and four tracks, and whether it is open now
 * (Saturday and Sunday, UTC). `start` / `end` are of this weekend, or of the next one while it is closed.
 */
export function cupOf(d = Date.now()) {
  const t = Number(d) || 0;
  const weekStart = EPOCH + Math.floor((t - EPOCH) / WEEK) * WEEK; // Monday 00:00 UTC
  const weekend = Math.max(1, Math.floor((t - EPOCH) / WEEK) + 1);
  const start = weekStart + 5 * DAY, end = weekStart + 7 * DAY;
  const rnd = mulberry(0xc0ffee ^ (weekend * 2654435761));
  const pool = TRACK_IDS.slice();
  const tracks = [];
  while (tracks.length < CUP_RACES && pool.length) tracks.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return { weekend, name: CUP_NAMES[(weekend - 1) % CUP_NAMES.length] + ' Cup', tracks, open: t >= start && t < end, start, end };
}
/** the trophy a cup place wins ('gold' | 'silver' | 'bronze'), or null */
export const cupTrophy = (place) => (place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : null);
