// Player progression: medals (best lap vs target times), Stunt Park scores, car unlocks and paint jobs.
// Own localStorage key; the UI reads it through the API below (docs/CONTRACT-FEEL.md 5.3).

import { TRACK_RULES } from '../tracks/rules.js';

const KEY = 'toyzrace.progress';
const RECORDS_KEY = 'toyzrace.records';

// Gold lap targets in seconds, per track. The numbers live in src/tracks/rules.js (the leaderboard server reads them
// too); how they were measured is written there. Silver and bronze are 8 % and 18 % slower. A track without an entry
// falls back to 30 s.
export const LAP_GOLD = Object.fromEntries(Object.entries(TRACK_RULES).map(([id, r]) => [id, r.goldLap]));
// Stunt Park targets per track (120 s session). Measured: the race autopilot in Mud Muffin scores about
// garden 7.5k, kitchen 27k, snow 9.7k, toyshop 28k, bedroom 12.6k, beach 6.8k. Gold asks for about 1.5x that.
export const STUNT_TARGETS = {
  garden: { gold: 11000, silver: 7000, bronze: 3500 },
  kitchen: { gold: 40000, silver: 25000, bronze: 12000 },
  snow: { gold: 14000, silver: 9000, bronze: 4500 },
  toyshop: { gold: 42000, silver: 26000, bronze: 13000 },
  bedroom: { gold: 19000, silver: 12000, bronze: 6000 },
  beach: { gold: 10000, silver: 6500, bronze: 3200 },
};
const STUNT_DEFAULT = { gold: 12000, silver: 7500, bronze: 3500 };
const stuntTargetsFor = (id) => STUNT_TARGETS[id] || STUNT_DEFAULT;

// how a car is earned: every car is open from the start, so no rules (an entry { hint, test(s) } would lock that car)
export const UNLOCKS = {};

// paint jobs by index in CARS[i].paints (0 = stock, always open)
const PAINT_RULES = [
  null,
  { hint: 'Finish a race with this car', test: (s, id) => (s.carFinish[id] | 0) >= 1 },
  { hint: 'Win a race with this car', test: (s, id) => (s.carWins[id] | 0) >= 1 },
  { hint: 'Gold medal with this car', test: (s, id) => !!s.carGold[id] },
];

const MAX_KEYS = ['v', 'races', 'finishes', 'wins', 'podiums', 'champWins', 'golds', 'stuntTop', 'stuntGolds'];
const num = (v) => (Number.isFinite(v) ? v : 0);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/**
 * Two copies of the progress made one (the cloud save, docs/DATABASE.md 3.4). Every field only moves one way, so
 * there is nothing to ask: counters take the larger value, best laps the smaller, Stunt Park scores the larger, and a
 * flag stays on once set. The chosen paints and the unlock-all switch are this device's (`local`).
 */
export function mergeProgress(local, remote) {
  const a = obj(local), b = obj(remote);
  const out = { ...b, ...a };
  for (const k of MAX_KEYS) out[k] = Math.max(num(a[k]), num(b[k]));
  for (const k of ['carFinish', 'carWins', 'stunt']) {
    const m = { ...obj(b[k]) };
    for (const [id, v] of Object.entries(obj(a[k]))) m[id] = Math.max(num(v), num(m[id]));
    out[k] = m;
  }
  for (const k of ['carGold', 'seen']) {
    const m = { ...obj(b[k]) };
    for (const [id, v] of Object.entries(obj(a[k]))) m[id] = !!(v || m[id]);
    out[k] = m;
  }
  const laps = { ...obj(b.laps) };
  for (const [id, v] of Object.entries(obj(a.laps))) if (num(v) > 0 && !(num(laps[id]) > 0 && laps[id] <= v)) laps[id] = v;
  out.laps = laps;
  out.medals = { ...obj(b.medals), ...obj(a.medals) };
  out.paint = { ...obj(b.paint), ...obj(a.paint) };
  out.unlockAll = !!a.unlockAll;
  return out;
}

function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
}

export function createProgress({ cars, tracks }) {
  const blank = () => ({
    v: 1, races: 0, finishes: 0, wins: 0, podiums: 0, champWins: 0, golds: 0,
    carFinish: {}, carWins: {}, carGold: {}, laps: {}, medals: {}, stunt: {}, paint: {}, unlockAll: false, seen: {},
  });
  let s = Object.assign(blank(), load() || {});
  for (const k of ['carFinish', 'carWins', 'carGold', 'laps', 'medals', 'stunt', 'paint', 'seen']) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
  // seed best laps from the lap records the game kept before progression existed
  try {
    const rec = JSON.parse(localStorage.getItem(RECORDS_KEY) || 'null');
    if (rec && rec.lap) for (const [id, t] of Object.entries(rec.lap)) if (t > 0 && !(s.laps[id] <= t)) s.laps[id] = t;
  } catch (e) { /* ignore */ }
  const listeners = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* in memory only */ } };
  const changed = () => { save(); for (const cb of listeners) try { cb(); } catch (e) { console.warn(e); } };

  const trackMeta = (id) => tracks.find((t) => t.id === id);
  function targets(trackId) {
    let gold = LAP_GOLD[trackId];
    if (!gold) {
      const m = trackMeta(trackId);
      gold = m && m.goldLap ? m.goldLap : 30;
    }
    return { gold: +gold.toFixed(2), silver: +(gold * 1.08).toFixed(2), bronze: +(gold * 1.18).toFixed(2) };
  }
  function medalFor(t, tg) {
    if (!(t > 0)) return null;
    if (t <= tg.gold) return 'gold';
    if (t <= tg.silver) return 'silver';
    if (t <= tg.bronze) return 'bronze';
    return null;
  }
  const countGolds = () => { let g = 0; for (const t of tracks) if (medalFor(s.laps[t.id], targets(t.id)) === 'gold') g++; return g; };
  const stuntMedalFor = (p, id) => {
    const tg = stuntTargetsFor(id);
    return p >= tg.gold ? 'gold' : p >= tg.silver ? 'silver' : p >= tg.bronze ? 'bronze' : null;
  };
  const countStuntGolds = () => tracks.filter((t) => stuntMedalFor(s.stunt[t.id] || 0, t.id) === 'gold').length;
  const RANK = { gold: 3, silver: 2, bronze: 1 };
  s.golds = countGolds();
  s.stuntGolds = countStuntGolds();

  const carUnlockedRaw = (id) => { const u = UNLOCKS[id]; return !u || u.test(s); };
  const paintsRaw = (carId) => {
    const car = cars.find((c) => c.id === carId);
    const list = (car && car.paints) || [{ id: 'stock', name: 'Stock', color: car && car.color, accent: car && car.accent }];
    return list.map((p, i) => {
      const rule = PAINT_RULES[i];
      const open = !rule || rule.test(s, carId);
      return { ...p, unlocked: open, hint: rule ? rule.hint : '' };
    });
  };

  // snapshot of what is unlocked, to report rewards after a race
  function snapshot() {
    const out = new Set();
    for (const c of cars) {
      if (carUnlockedRaw(c.id)) out.add('car:' + c.id);
      for (const p of paintsRaw(c.id)) if (p.unlocked) out.add('paint:' + c.id + ':' + p.id);
    }
    return out;
  }

  const api = {
    /** races started and finished in single player (all modes) */
    get races() { return s.races | 0; },
    isCarUnlocked: (id) => s.unlockAll || carUnlockedRaw(id),
    carHint: (id) => (UNLOCKS[id] ? UNLOCKS[id].hint : ''),
    paints(carId) {
      return paintsRaw(carId).map((p) => (s.unlockAll ? { ...p, unlocked: true } : p));
    },
    getPaint(carId) {
      const id = s.paint[carId];
      const p = api.paints(carId).find((x) => x.id === id);
      return p && p.unlocked ? p.id : 'stock';
    },
    setPaint(carId, paintId) { s.paint[carId] = paintId; changed(); },
    paintFor(carId, paintId) {
      const list = api.paints(carId);
      return list.find((p) => p.id === paintId && p.unlocked) || list[0];
    },
    medal(trackId) { return medalFor(s.laps[trackId], targets(trackId)); },
    bestLap(trackId) { return s.laps[trackId] || null; },
    targets,
    stuntMedal(trackId) { return stuntMedalFor(s.stunt[trackId] || 0, trackId); },
    stuntTargets(trackId) { return { ...stuntTargetsFor(trackId) }; },
    stuntBest(trackId) { return s.stunt[trackId] || null; },
    summary() {
      let medals = 0, golds = 0;
      for (const t of tracks) { const m = api.medal(t.id); if (m) medals++; if (m === 'gold') golds++; }
      return { medals, golds, carsUnlocked: cars.filter((c) => api.isCarUnlocked(c.id)).length, carsTotal: cars.length, wins: s.wins };
    },
    get unlockAll() { return !!s.unlockAll; },
    set unlockAll(v) { s.unlockAll = !!v; changed(); },
    onChange(cb) { listeners.push(cb); return () => { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); }; },

    /**
     * Record the outcome of a race. `r` = { mode, trackId, carId, position, total, finished, bestLap, score,
     * championshipWon }. Returns { medal, rewards: [{ kind, title, text }] }.
     */
    record(r) {
      const before = snapshot();
      const rewards = [];
      let medal = null;
      s.races++;
      if (r.mode === 'stunt') {
        const prev = s.stunt[r.trackId] || 0;
        const prevMedal = stuntMedalFor(prev, r.trackId);
        if (r.score > prev) s.stunt[r.trackId] = Math.round(r.score);
        s.stuntTop = Math.max(s.stuntTop || 0, Math.round(r.score || 0));
        medal = stuntMedalFor(r.score || 0, r.trackId);
        s.stuntGolds = countStuntGolds();
        if (medal && (!prevMedal || RANK[medal] > RANK[prevMedal])) rewards.push({ kind: 'medal', title: `${medal[0].toUpperCase()}${medal.slice(1)} medal`, text: 'Stunt Park' });
      } else {
        if (r.finished) {
          s.finishes++;
          s.carFinish[r.carId] = (s.carFinish[r.carId] | 0) + 1;
          if (r.mode !== 'timetrial' && r.total > 1) {
            if (r.position === 1) { s.wins++; s.carWins[r.carId] = (s.carWins[r.carId] | 0) + 1; }
            if (r.position <= 3) s.podiums++;
          }
        }
        if (r.championshipWon) s.champWins++;
        if (r.bestLap > 0) {
          const tg = targets(r.trackId);
          const prevMedal = medalFor(s.laps[r.trackId], tg);
          if (!(s.laps[r.trackId] <= r.bestLap)) s.laps[r.trackId] = r.bestLap;
          medal = medalFor(r.bestLap, tg);
          const now = medalFor(s.laps[r.trackId], tg);
          if (now && (!prevMedal || RANK[now] > RANK[prevMedal])) {
            rewards.push({ kind: 'medal', title: `${now[0].toUpperCase()}${now.slice(1)} medal`, text: `Best lap ${r.bestLap.toFixed(2)} s` });
          }
          if (medal === 'gold' && r.mode === 'timetrial') { s.carGold[r.carId] = true; }
        }
        s.golds = countGolds();
      }
      const after = snapshot();
      for (const k of after) {
        if (before.has(k)) continue;
        const [kind, carId, paintId] = k.split(':');
        const car = cars.find((c) => c.id === carId);
        if (kind === 'car') rewards.push({ kind: 'car', title: `${car.name} unlocked`, text: car.tagline || 'New car in the garage' });
        else {
          const p = paintsRaw(carId).find((x) => x.id === paintId);
          rewards.push({ kind: 'paint', title: `${p ? p.name : 'New'} paint`, text: `for ${car.name}` });
        }
      }
      changed();
      return { medal, rewards };
    },
    reset() { s = blank(); changed(); },
    /** A copy of everything, for the cloud save. */
    get data() { return JSON.parse(JSON.stringify(s)); },
    /** Take in a copy from the cloud save (merged with this one). Returns true when something changed here. */
    adopt(remote) {
      if (!remote || typeof remote !== 'object') return false;
      const merged = mergeProgress(s, remote);
      if (JSON.stringify(merged) === JSON.stringify(s)) return false;
      s = Object.assign(blank(), merged);
      changed();
      return true;
    },
  };
  return api;
}
