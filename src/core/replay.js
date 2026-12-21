// Toyz Race — the highlight replay.
// While a race runs, the recorder keeps every car's transform 30 times a second. Moments worth seeing again are scored
// as they happen (an ultimate that hits several cars, a photo finish, a multi-hit, a long trick combo); when the race
// ends, the best one is played back for a few seconds with an orbiting camera, in slow motion around the key instant.
// Visual only: the race simulation never reads any of this.

import * as THREE from 'three';

const HZ = 30;
const MAX_SECONDS = 6 * 60; // a ring of the last six minutes
const PER_CAR = 8;          // x y z, qx qy qz qw, visible
/** race seconds shown before / after the key instant, and the slow-motion part around it */
const BEFORE = 2.6, AFTER = 1.4;
const SLOW_FROM = -0.45, SLOW_TO = 0.6, SLOW = 0.4;
/** the least score that earns a replay */
export const REPLAY_MIN_SCORE = 14;

const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();

/**
 * @param {number} cars how many cars the race has (fixed for the race)
 */
export function createReplay(cars) {
  const frames = HZ * MAX_SECONDS;
  const data = new Float32Array(frames * cars * PER_CAR);
  const times = new Float64Array(frames);
  let head = 0, count = 0, nextAt = -Infinity;
  /** @type {{ score: number, t: number, car: any, caption: string, kind: string } | null} */
  let best = null;

  function record(t, list) {
    if (t < nextAt) return;
    nextAt = t + 1 / HZ;
    const base = head * cars * PER_CAR;
    times[head] = t;
    for (let i = 0; i < cars; i++) {
      const c = list[i], m = c && c.mesh, o = base + i * PER_CAR;
      if (!m) { data[o + 7] = 0; continue; }
      data[o] = m.position.x; data[o + 1] = m.position.y; data[o + 2] = m.position.z;
      data[o + 3] = m.quaternion.x; data[o + 4] = m.quaternion.y; data[o + 5] = m.quaternion.z; data[o + 6] = m.quaternion.w;
      data[o + 7] = m.visible === false ? 0 : 1;
    }
    head = (head + 1) % frames;
    if (count < frames) count++;
  }
  const slot = (k) => (head - count + k + frames) % frames; // k-th oldest frame
  const first = () => (count ? times[slot(0)] : Infinity);
  const lastT = () => (count ? times[slot(count - 1)] : -Infinity);

  /** the two recorded frames around race time t (binary search over the ring), and the blend between them */
  function around(t) {
    let lo = 0, hi = count - 1;
    if (t <= times[slot(0)]) return [slot(0), slot(0), 0];
    if (t >= times[slot(hi)]) return [slot(hi), slot(hi), 0];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[slot(mid)] <= t) lo = mid; else hi = mid;
    }
    const a = slot(lo), b = slot(hi);
    const span = times[b] - times[a];
    return [a, b, span > 0 ? (t - times[a]) / span : 0];
  }

  /** put every car mesh where it was at race time t */
  function pose(t, list) {
    if (!count) return;
    const [a, b, k] = around(t);
    for (let i = 0; i < cars; i++) {
      const c = list[i], m = c && c.mesh;
      if (!m) continue;
      const oa = a * cars * PER_CAR + i * PER_CAR, ob = b * cars * PER_CAR + i * PER_CAR;
      m.visible = data[oa + 7] > 0.5;
      m.position.set(
        data[oa] + (data[ob] - data[oa]) * k,
        data[oa + 1] + (data[ob + 1] - data[oa + 1]) * k,
        data[oa + 2] + (data[ob + 2] - data[oa + 2]) * k,
      );
      _q0.set(data[oa + 3], data[oa + 4], data[oa + 5], data[oa + 6]);
      _q1.set(data[ob + 3], data[ob + 4], data[ob + 5], data[ob + 6]);
      m.quaternion.copy(_q0.slerp(_q1, k));
    }
  }

  return {
    record,
    /** a moment worth replaying: keeps the best-scoring one */
    note(score, t, car, caption, kind) {
      if (!(score > 0) || !car) return;
      if (best && best.score >= score) return;
      best = { score, t, car, caption: String(caption || ''), kind: kind || '' };
    },
    get best() { return best; },
    /**
     * The playback plan for the best moment, or null when nothing earned one (or it fell out of the recording).
     * `at(realSeconds)` -> race time to show; `length` -> real seconds the playback lasts.
     */
    plan() {
      if (!best || best.score < REPLAY_MIN_SCORE || !count) return null;
      const from = Math.max(first(), best.t - BEFORE);
      const to = Math.min(lastT(), best.t + AFTER);
      if (to - from < 1.5) return null;
      const s0 = Math.max(from, best.t + SLOW_FROM), s1 = Math.min(to, best.t + SLOW_TO);
      const pre = Math.max(0, s0 - from), slow = Math.max(0, s1 - s0) / SLOW, post = Math.max(0, to - s1);
      return {
        moment: best,
        length: pre + slow + post,
        at(real) {
          if (real <= pre) return from + real;
          if (real <= pre + slow) return s0 + (real - pre) * SLOW;
          return Math.min(to, s1 + (real - pre - slow));
        },
        slowAt(real) { return real > pre && real <= pre + slow; },
      };
    },
    pose,
    /** where a car was at race time t (its mesh's recorded position) */
    carPos(t, list, car, out) {
      const i = list.indexOf(car);
      if (i < 0 || !count) return null;
      const [a, b, k] = around(t);
      const oa = a * cars * PER_CAR + i * PER_CAR, ob = b * cars * PER_CAR + i * PER_CAR;
      return out.set(
        data[oa] + (data[ob] - data[oa]) * k,
        data[oa + 1] + (data[ob + 1] - data[oa + 1]) * k,
        data[oa + 2] + (data[ob + 2] - data[oa + 2]) * k,
      );
    },
  };
}
