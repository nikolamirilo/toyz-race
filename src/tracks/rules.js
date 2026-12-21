// Per-track numbers that the server needs as well as the game (leaderboards, see docs/DATABASE.md).
// Plain data only: server/lapcheck.js loads this file in Node, so it must not import three.js or touch the DOM.
//
// ruleset  The version of a track's lap times. A lap time only means something while the track layout and the car
//          physics stay the same, so raise this number by one whenever a change moves lap times: for one track when
//          its layout changes, for every track when the car physics change. The track's leaderboard then starts
//          again; laps stored under the old number stay in the database but are no longer shown, and the server
//          turns away laps that older builds still send.
// length   Length of the centre line in metres, rounded. The server compares the distance a lap recording covers
//          with it. server/_api_test.mjs fails when it no longer matches the built track, which is also the
//          reminder to raise `ruleset`.
// goldLap  Gold lap target in seconds: the solo lap of the hard AI (skill 0.88) in the two Amateur-class cars with
//          the highest top speed (Mud Muffin, Brass Knuckle), averaged and rounded. Rookie cars need a great lap for
//          gold, Pro cars get it more easily. Silver and bronze are 8 % and 18 % slower (src/core/progress.js).

/** @type {Record<string, { ruleset: number, length: number, goldLap: number }>} */
export const TRACK_RULES = {
  garden: { ruleset: 1, length: 668, goldLap: 18.5 },
  kitchen: { ruleset: 1, length: 676, goldLap: 19.6 },
  snow: { ruleset: 1, length: 677, goldLap: 20.2 },
  toyshop: { ruleset: 1, length: 800, goldLap: 25.2 },
  bedroom: { ruleset: 1, length: 605, goldLap: 18.3 },
  beach: { ruleset: 1, length: 702, goldLap: 22.3 },
  desert: { ruleset: 1, length: 669, goldLap: 20.8 },
  blocky: { ruleset: 1, length: 628, goldLap: 18.6 },
  galaxy: { ruleset: 1, length: 694, goldLap: 20.7 },
  forest: { ruleset: 1, length: 740, goldLap: 23.2 },
};

// Mirror mode (the same layout, shown flipped with the steering swapped) keeps its own boards and medals: the turns
// feel new, so the times are not mixed with the normal ones. Each mirror board is the track id + MIRROR_SUFFIX.
export const MIRROR_SUFFIX = '-m';
for (const id of Object.keys(TRACK_RULES)) TRACK_RULES[id + MIRROR_SUFFIX] = { ...TRACK_RULES[id] };
/** the board id of a track, in mirror mode or not */
export const boardIdOf = (trackId, mirror) => (mirror ? trackId + MIRROR_SUFFIX : trackId);
/** the track a board id belongs to ('garden-m' -> 'garden') */
export const baseTrackId = (id) => (String(id).endsWith(MIRROR_SUFFIX) ? String(id).slice(0, -MIRROR_SUFFIX.length) : String(id));
export const isMirrorBoard = (id) => String(id).endsWith(MIRROR_SUFFIX);

/** Current ruleset of a track, or 0 for a track without an entry (its laps are not sent to a leaderboard). */
export const rulesetOf = (trackId) => (Object.hasOwn(TRACK_RULES, trackId) ? TRACK_RULES[trackId].ruleset : 0);
