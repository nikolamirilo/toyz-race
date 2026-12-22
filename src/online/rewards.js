// Toyz Race — oil drops: what earns them and how many (docs/DATABASE.md, section 3.5).
//
// The server pays every drop and keeps the balance; this table is shared so the game can say what a race is worth.
// Plain data, no DOM: server/api.js imports it.
//
// Multiplayer races and the leaderboards pay the most: the relay and the lap checks stand behind those. Single
// player pays a little, because the game reports those races itself and nothing on the server can check them, so
// they also have the lowest daily cap.

export const DROPS = {
  /** the start balance of a new profile */
  welcome: 150,

  /** multiplayer, by finishing position (1st, 2nd, 3rd, any other finisher), and for a car that did not finish */
  match: [50, 40, 30, 20],
  matchDnf: 5,
  /** paid only in a race with at least this many human drivers, and only when it lasted this long per lap */
  matchHumans: 2,
  matchMsPerLap: 12000,

  /** Time Trial leaderboards */
  pb: 15, // a better lap on a track's board: once per track a day
  top10: 60, // first time in the top 10 of a track
  record: 200, // first time first on a track

  /** single player: a race by position (1st, 2nd, 3rd, finished), a Time Trial or Stunt Park session, a new medal */
  single: [8, 5, 4, 2],
  session: 2,
  medal: 5,

  /** the most a player can earn in one day (UTC) from each source */
  cap: { match: 600, single: 80 },
};

/** Drops for one car of a multiplayer race. */
export function matchDrops({ position, finished }) {
  if (!finished) return DROPS.matchDnf;
  return DROPS.match[Math.min(DROPS.match.length, Math.max(1, position | 0)) - 1];
}

const RACE_MODES = ['race', 'championship', 'elimination', 'battle'];
/** 'mp': a multiplayer race's own counters (tricks, hits …) for the daily challenges; it pays nothing itself */
export const CLAIM_MODES = [...RACE_MODES, 'timetrial', 'stunt', 'mp'];
const MEDALS = ['bronze', 'silver', 'gold'];

/**
 * A single-player result as the game reports it: `{ id, mode, position, total, finished, medal, carId?, trackId?,
 * event?, stats? }` (`medal`: a medal reached for the first time in this race, or null; `event`: a weekly event race;
 * `stats`: the player's counters, src/online/career.js). Returns the claim cleaned up, or null when it is not one.
 */
export function cleanClaim(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id) || !CLAIM_MODES.includes(raw.mode)) return null;
  const total = Math.max(1, Math.min(12, raw.total | 0));
  return {
    id,
    mode: raw.mode,
    position: Math.max(1, Math.min(total, raw.position | 0)),
    total,
    finished: raw.finished === true,
    medal: MEDALS.includes(raw.medal) ? raw.medal : null,
    carId: typeof raw.carId === 'string' ? raw.carId.slice(0, 32) : null,
    trackId: typeof raw.trackId === 'string' ? raw.trackId.slice(0, 32) : null,
    event: raw.event === true,
    // night / rain, mirror mode and the paint job driven: for achievements and the collection book
    conditions: raw.conditions === 'night' || raw.conditions === 'rain' ? raw.conditions : 'day',
    mirror: raw.mirror === true,
    paint: typeof raw.paint === 'string' ? raw.paint.slice(0, 32) : null,
    stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : null,
  };
}

/** Drops for one single-player result (a cleaned claim). */
export function singleDrops(c) {
  if (c.mode === 'mp') return 0;
  let n = 0;
  if (c.finished) {
    if (RACE_MODES.includes(c.mode)) n += c.total > 1 ? DROPS.single[Math.min(DROPS.single.length, c.position) - 1] : DROPS.single[DROPS.single.length - 1];
    else n += DROPS.session;
  }
  if (c.medal) n += DROPS.medal;
  return n;
}
