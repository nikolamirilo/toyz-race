import * as THREE from 'three';
import { createCarMesh } from '../cars/index.js';

// Time-trial ghosts: the player's best lap on each track is recorded (15 samples a second: lap time, lap progress,
// position, orientation) and replayed as a translucent car on later laps. Stored in localStorage, one per track.
// With the leaderboards on (src/online/), every finished lap is also handed out for upload (takeLap), and a lap
// downloaded from a board can be shown in place of the player's own best (begin's third argument).

const KEY = 'toyzrace.ghosts';
const RATE = 1 / 15;
const MAX_SAMPLES = 15 * 60 * 4; // 4 minutes: anything longer is not a lap worth keeping

function loadAll() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
function saveAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* full or unavailable: keep in memory */ }
}
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export function createGhosts(scene) {
  let all = loadAll();
  let rec = null;        // { samples: [], acc }
  let play = null;       // { data, mesh, idx }
  let trackId = null;
  let last = null;       // the lap that just finished, kept or not: { lap, carId, color, accent, s }
  let rival = null;      // a downloaded lap shown instead of the player's own best, for this session only
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

  function removeMesh() {
    if (play && play.mesh) {
      scene.remove(play.mesh);
      if (play.mesh.userData.dispose) play.mesh.userData.dispose();
    }
    play = null;
  }

  function showGhost(data) {
    removeMesh();
    if (!data || !data.s || data.s.length < 8) return;
    let mesh = null;
    try { mesh = createCarMesh(data.carId, data.color, data.accent, { ghost: true }); } catch (e) { mesh = null; }
    if (!mesh) return;
    if (!mesh.userData.ghostStyled) {
      // older car module without the ghost look: make it translucent here
      mesh.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false;
        o.material = [].concat(o.material).map((m) => {
          const c = m.clone(); c.transparent = true; c.opacity = 0.35; c.depthWrite = false; return c;
        });
        if (o.material.length === 1) o.material = o.material[0];
      });
    }
    mesh.visible = false;
    scene.add(mesh);
    play = { data, mesh, idx: 0 };
  }

  return {
    /**
     * Start a time-trial session. `enabled`: show the player's best lap as a ghost. `other`: a lap from a leaderboard
     * ({ lap, carId, color, accent, s, name }) to race against instead; it is shown even with the ghost option off,
     * because the player asked for it.
     */
    begin(id, enabled, other) {
      this.end();
      trackId = id;
      rival = other && Array.isArray(other.s) ? other : null;
      if (enabled || rival) showGhost(rival || all[id]);
    },
    end() { removeMesh(); rec = null; trackId = null; last = null; rival = null; },
    get hasGhost() { return !!play; },
    /** The leaderboard lap being raced against, or null when the ghost is the player's own. */
    get rival() { return play && rival ? rival : null; },
    best(id) { const g = all[id]; return g ? g.lap : null; },
    clearAll() { all = {}; saveAll(all); removeMesh(); },
    /** New lap started for the player (call on GO and on every 'lap'). */
    lapStart() { rec = { s: [], acc: RATE }; if (play) play.idx = 0; },
    /**
     * Lap finished: keep the recording when it beats the stored ghost. Returns true when a new ghost was saved.
     * `meta` = { carId, color, accent }.
     */
    lapDone(lapTime, meta) {
      const r = rec;
      rec = null;
      last = null;
      if (!trackId || !r || r.s.length < 8 || !(lapTime > 1)) return false;
      last = { lap: r3(lapTime), carId: meta.carId, color: meta.color, accent: meta.accent, s: r.s };
      const prev = all[trackId];
      if (prev && prev.lap <= lapTime) return false;
      all[trackId] = last;
      saveAll(all);
      return true;
    },
    /** The recording of the lap that lapDone() just closed, whether it became the ghost or not. Handed out once. */
    takeLap() { const l = last; last = null; return l; },
    /**
     * Per frame while racing. `lapT` = seconds since the lap started, `lapFrac` = progress in this lap (0..1).
     * Returns the time delta to the ghost at the same point of the lap (+ = behind), or null.
     */
    update(dt, car, lapT, lapFrac) {
      if (rec && rec.s.length < MAX_SAMPLES * 8) {
        rec.acc += dt;
        if (rec.acc >= RATE) {
          rec.acc = 0;
          const q = car.mesh.quaternion, p = car.mesh.position;
          rec.s.push(r3(lapT), r3(lapFrac), r2(p.x), r2(p.y), r2(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w));
        }
      }
      if (!play) return null;
      const s = play.data.s;
      const n = s.length / 9;
      // replay: sample pair around lapT
      let i = Math.min(play.idx, n - 2);
      while (i < n - 2 && s[(i + 1) * 9] <= lapT) i++;
      while (i > 0 && s[i * 9] > lapT) i--;
      play.idx = i;
      const a = i * 9, b = (i + 1) * 9;
      const ta = s[a], tb = s[b];
      const k = tb > ta ? Math.min(1, Math.max(0, (lapT - ta) / (tb - ta))) : 0;
      const m = play.mesh;
      const done = lapT > s[(n - 1) * 9] + 0.5;
      m.visible = !done;
      m.position.set(s[a + 2] + (s[b + 2] - s[a + 2]) * k, s[a + 3] + (s[b + 3] - s[a + 3]) * k, s[a + 4] + (s[b + 4] - s[a + 4]) * k);
      qa.set(s[a + 5], s[a + 6], s[a + 7], s[a + 8]).normalize();
      qb.set(s[b + 5], s[b + 6], s[b + 7], s[b + 8]).normalize();
      m.quaternion.slerpQuaternions(qa, qb, k);
      // fade when the player's car is right on top of it
      const d = m.position.distanceTo(car.mesh.position);
      m.userData.fade = Math.min(1, Math.max(0.15, (d - 1.5) / 4));
      m.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material)) o.material.opacity = 0.35 * m.userData.fade; });
      // delta: when did the ghost reach the player's lap fraction?
      if (!(lapFrac > 0.02)) return null;
      let lo = 0, hi = n - 1;
      if (s[hi * 9 + 1] < lapFrac) return null;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid * 9 + 1] < lapFrac) lo = mid; else hi = mid; }
      const fa = s[lo * 9 + 1], fb = s[hi * 9 + 1];
      const kk = fb > fa ? (lapFrac - fa) / (fb - fa) : 0;
      const ghostT = s[lo * 9] + (s[hi * 9] - s[lo * 9]) * kk;
      return lapT - ghostT;
    },
  };
}
