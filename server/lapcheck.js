// Toyz Race — checks on a Time Trial lap before it goes on a leaderboard (docs/DATABASE.md, section 3.2).
//
// The server cannot drive the lap again: the physics run in the browser. What it has is the lap's ghost recording
// (src/core/ghost.js: about 15 samples a second, each one lap time, lap progress, position x y z, rotation x y z w),
// and it checks that the recording is a possible lap of the claimed length. That stops an edited number in a request
// and a car with a raised top speed. It does not stop a whole recording forged with care; the answer to that is that
// every lap on a board can be watched as a ghost, and hidden by hand.
//
// The limits below were set against real recordings: the game's own autopilot on its hardest setting, in every car
// class, on every track (laps of 0.79 to 1.14 of the gold target, covering 0.74 to 1.05 of the track length, never
// faster between two samples than 1.44 times the car's top speed). An honest lap has to pass with room to spare,
// because a rejected lap is one a player really drove.

import { CARS } from '../src/cars/defs.js';
import { TRACK_RULES } from '../src/tracks/rules.js';

/** Fields per sample in a ghost recording. */
const STRIDE = 9;
/** src/core/ghost.js records at this rate at most. */
const SAMPLE_RATE = 15;
/** Top speed multiplier while boosting: BOOST_TOP in src/cars/car.js (that file needs three.js, so it is not imported). */
export const BOOST_TOP = 1.35;
/** No lap faster than this share of the track's gold target. */
export const LAP_FLOOR = 0.6;
/** Laps longer than this are not kept (the recorder stops at four minutes too). */
export const MAX_LAP_MS = 240000;
/** A step between two samples may be this much faster than the boosted top speed before it counts as too fast. */
export const SPEED_MARGIN = 1.3;
/** A recording has to cover at least this share of the track length (the shortest known route is 0.74). */
export const MIN_PATH = 0.55;
/** Largest time between two samples, in seconds (a slow device records about every 0.17 s at worst). */
const MAX_GAP = 0.6;

const CAR_BY_ID = new Map(CARS.map((c) => [c.id, c]));
const HEX = /^#[0-9a-f]{6}$/;
const round = (v, k) => Math.round(v * k) / k;

/** `{ ok: false, status, error, reason, message }` */
function reject(reason, message, extra) {
  return { ok: /** @type {const} */ (false), status: 422, error: 'lap_rejected', reason, message, ...extra };
}

/**
 * Check an uploaded lap: `{ trackId, ruleset, carId, lapMs, ghost: { s: number[], color?, accent? } }`.
 * Returns `{ ok: true, lap }` with the cleaned values to store, or `{ ok: false, status, error, reason, message }`.
 * @param {any} body
 */
export function checkLap(body) {
  if (!body || typeof body !== 'object') return reject('body', 'The lap is missing.');
  const { trackId, carId, lapMs, ghost } = body;

  const rules = typeof trackId === 'string' && Object.hasOwn(TRACK_RULES, trackId) ? TRACK_RULES[trackId] : null;
  if (!rules) return reject('track', 'Unknown track.');
  // An installed game keeps running its old build for a while after an update: its laps belong to an old ruleset.
  if (body.ruleset !== rules.ruleset) {
    return { ok: /** @type {const} */ (false), status: 409, error: 'ruleset', reason: 'ruleset', message: 'This track changed. Update the game to post lap times.', current: rules.ruleset };
  }
  const car = typeof carId === 'string' ? CAR_BY_ID.get(carId) : null;
  if (!car) return reject('car', 'Unknown car.');

  if (!Number.isInteger(lapMs) || lapMs <= 0 || lapMs > MAX_LAP_MS) return reject('time', 'The lap time is out of range.');
  if (lapMs < rules.goldLap * 1000 * LAP_FLOOR) return reject('floor', 'The lap is faster than this track allows.');
  const lapS = lapMs / 1000;

  // ---- the recording itself
  const s = ghost && typeof ghost === 'object' ? ghost.s : null;
  if (!Array.isArray(s) || s.length % STRIDE !== 0) return reject('ghost', 'The lap recording is missing.');
  const n = s.length / STRIDE;
  if (n < 8 || n > lapS * (SAMPLE_RATE + 0.5) + 3) return reject('ghost', 'The lap recording does not fit the lap time.');
  for (let i = 0; i < s.length; i++) {
    if (typeof s[i] !== 'number' || !Number.isFinite(s[i]) || Math.abs(s[i]) > 1e5) return reject('ghost', 'The lap recording is damaged.');
  }

  // ---- time: forward only, from the start of the lap to its end, without holes
  if (s[0] < 0 || s[0] > MAX_GAP) return reject('timeline', 'The lap recording does not start at the start of the lap.');
  const tEnd = s[(n - 1) * STRIDE];
  if (tEnd > lapS + 0.02 || tEnd < lapS - MAX_GAP) return reject('timeline', 'The lap recording does not end with the lap.');
  // ---- progress: from the start line to the finish line, through every part of the track
  // (it may step back for a moment: a car that reverses out of a wall, or a branch joining the main road)
  const quarter = [false, false, false, false];
  for (let i = 0; i < n; i++) {
    const f = s[i * STRIDE + 1];
    if (f < -0.2 || f > 1.001) return reject('progress', 'The lap recording leaves the lap.');
    if (f >= 0 && f < 1) quarter[Math.min(3, Math.floor(f * 4))] = true;
  }
  if (Math.abs(s[1]) > 0.15 || s[(n - 1) * STRIDE + 1] < 0.8 || quarter.includes(false)) {
    return reject('progress', 'The lap recording does not go once around the track.');
  }

  // ---- speed: no faster between two samples than the car can go. A few steps may be: a car put back on the road
  // (the reset button, a fall off the track) moves in one jump.
  const vMax = car.topSpeed * BOOST_TOP * SPEED_MARGIN;
  let path = 0;
  let tooFast = 0;
  for (let i = 1; i < n; i++) {
    const a = (i - 1) * STRIDE;
    const b = i * STRIDE;
    const dt = s[b] - s[a];
    if (!(dt > 0) || dt > MAX_GAP) return reject('timeline', 'The lap recording has a hole in it.');
    const d = Math.hypot(s[b + 2] - s[a + 2], s[b + 4] - s[a + 4]);
    if (d > vMax * dt) tooFast++;
    else path += d;
  }
  if (tooFast > 3 + (n - 1) * 0.02) return reject('speed', 'The car is faster than it can go.');
  if (path > car.topSpeed * BOOST_TOP * lapS) return reject('speed', 'The car is faster than it can go.');
  if (path < rules.length * MIN_PATH) return reject('path', 'The lap recording is shorter than the track.');

  // ---- store what the game needs to replay it, in the recorder's own precision
  const clean = new Array(s.length);
  for (let i = 0; i < s.length; i += STRIDE) {
    clean[i] = round(s[i], 1000);
    clean[i + 1] = round(s[i + 1], 1000);
    clean[i + 2] = round(s[i + 2], 100);
    clean[i + 3] = round(s[i + 3], 100);
    clean[i + 4] = round(s[i + 4], 100);
    for (let k = 5; k < STRIDE; k++) clean[i + k] = round(Math.max(-1, Math.min(1, s[i + k])), 1000);
  }
  const paint = (v) => (typeof v === 'string' && HEX.test(v.toLowerCase()) ? v.toLowerCase() : undefined);
  return {
    ok: /** @type {const} */ (true),
    lap: {
      trackId, ruleset: rules.ruleset, carId, carClass: car.class, lapMs,
      ghost: { s: clean, color: paint(ghost.color), accent: paint(ghost.accent) },
    },
  };
}
