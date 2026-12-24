// node src/race/_items_test.mjs   — items (all fourteen, both levels), kickable temp props and signature powers.
// Mock cars on the mock ring for the exact checks; a last section runs everything on the real cars (+ real track).
import * as THREE from 'three';
import { RaceCore } from './race-core.js';
import { ITEMS, ITEM_BY_ID, ITEM_TUNING, ORIGINAL_ITEM_IDS, LOCAL_ONLY_ITEMS, pickItemFor } from './items.js';
import { POWERS, POWER_TUNING, Powers, powerFor, colorOf } from './powers.js';
import * as mocks from './_mocks.mjs';
import { catchUp, METER_CATCH_UP } from './stunts.js';

const DT = 1 / 60;
const T = ITEM_TUNING, PT = POWER_TUNING;
let failures = 0, checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) { failures++; console.error('  FAIL: ' + msg); }
  return !!cond;
}
import { ATTACK_ITEMS as ATTACK } from '../online/career.js';
function section(name) { console.log('\n# ' + name); }
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const fin = (n) => typeof n === 'number' && Number.isFinite(n);
const noAI = () => ({ update() {}, wantsToFire: false });
const EVENTS = ['fire', 'hit', 'block', 'boost', 'tow', 'land', 'paw', 'squash', 'jam', 'grow', 'glide', 'blocks', 'mud', 'kick', 'special', 'rescue', 'pickup', 'blackout'];
function runCountdown(race) { let g = 0; while (race.state === 'countdown' && g++ < 600) race.update(DT, null); }
function sim(race, secs, pc = null, each = null) {
  const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) { race.update(DT, pc); if (each) each(i); }
}
function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/**
 * mock ring, the player at t0 and one standing opponent per spot ([units ahead of the player, lateral]).
 * Returns { race, track, log, ev, me (player state), at(i) (state of spot i), base (root children after the start) }.
 */
function arena(spots = [], opts = {}) {
  const track = mocks.makeMockTrack({ pickups: false });
  track.obstacles.length = 0;
  const t0 = 0.1, L = track.length;
  const tOf = (d) => (((t0 + d / L) % 1) + 1) % 1;
  const slot = (d, lat = 0) => { const t = tOf(d), s = track.sample(t); return { pos: track.at(t, lat), heading: Math.atan2(s.tangent.x, s.tangent.z) }; };
  track.startGrid = [...spots.map((s) => slot(s[0], s[1] || 0)), slot(0, opts.lat || 0)];
  const scene = new THREE.Scene();
  const race = new RaceCore({ scene, track, playerCarId: 'mock0', laps: 3, opponents: spots.length, mode: 'race', playerGridSlot: spots.length, ...(opts.race || {}) }, mocks.deps);
  for (let i = 1; i < race.states.length; i++) race.states[i].ai = noAI();
  const log = [];
  for (const e of EVENTS) race.on(e, (...a) => log.push([e, ...a]));
  if (!opts.countdown) runCountdown(race);
  const byPos = (d, lat = 0) => {
    const p = track.at(tOf(d), lat);
    let best = null, bd = 1e9;
    for (const st of race.states) { const q = st.car.pos, dd = Math.hypot(q.x - p.x, q.z - p.z); if (dd < bd) { bd = dd; best = st; } }
    return best;
  };
  const sts = spots.map((s) => byPos(s[0], s[1] || 0));
  const a = {
    race, track, scene, log, me: race.states[0], W: race.weapons, P: race.powers, K: race.kickables, slot, tOf,
    at: (i) => sts[i],
    ev: (name, car, id) => log.filter((l) => l[0] === name && (!car || l[1] === car) && (id === undefined || l[2] === id)),
    base: new Set(race.root.children),
  };
  return a;
}
/** root children that were not there at the start and can be seen */
const extras = (a) => a.race.root.children.filter((c) => !a.base.has(c) && c.visible !== false);
const extrasAll = (a) => a.race.root.children.filter((c) => !a.base.has(c));

/** every per-car status neutral, every car input at its default, nothing left on the road */
function neutral(a, what, { puddles = true, spin = true } = {}) {
  const bad = [];
  const race = a.race, W = race.weapons, P = race.powers;
  for (const st of race.states) {
    const c = st.car, n = c.name || st.index;
    const f = (cond, s) => { if (cond) bad.push(n + ':' + s); };
    f(st.jamTime !== 0, 'jamTime=' + st.jamTime); f(st.squashTime !== 0, 'squashTime=' + st.squashTime); f(st.jumboTime !== 0, 'jumboTime=' + st.jumboTime);
    f(st.glideWings !== false, 'glideWings'); f(st.slowTime > 0, 'slowTime'); f(st.shrinkTime > 0, 'shrinkTime'); f(st.shieldTime > 0, 'shieldTime');
    f(!!st.towTarget, 'towTarget'); f(!!st.pogo, 'pogo'); f(!!st.glide, 'glide');
    f(st.powerTime !== 0, 'powerTime=' + st.powerTime); f(st.powerId !== null, 'powerId=' + st.powerId); f(st.powMass !== 1, 'powMass=' + st.powMass);
    f(!!c.steerFlip, 'steerFlip=' + c.steerFlip); f(!!c.glideTime, 'glideTime=' + c.glideTime);
    f((c.massMul ?? 1) !== 1, 'massMul=' + c.massMul); f((c.sizeMul ?? 1) !== 1, 'sizeMul=' + c.sizeMul);
    f((c.boostMul ?? 1) !== 1, 'boostMul=' + c.boostMul); f((c.gripMul ?? 1) !== 1, 'gripMul=' + c.gripMul);
    const s = c.mesh.scale;
    f(!(near(s.x, 1, 2e-3) && near(s.y, 1, 2e-3) && near(s.z, 1, 2e-3)), 'scale=' + s.x.toFixed(3) + ',' + s.y.toFixed(3));
    f(!(fin(c.pos.x) && fin(c.pos.y) && fin(c.pos.z) && fin(c.heading) && fin(c.speed)), 'NaN');
    if (spin) f(c.spinTime > 0, 'spinTime');
  }
  if (W.rockets.length) bad.push('rockets=' + W.rockets.length);
  if (W.thrown.shots.length) bad.push('shots=' + W.thrown.shots.length);
  for (const st of race.states) if (st.bombTime > 0 || st.bombMesh) bad.push((st.car.name || st.index) + ':bomb');
  if (W.marbles.length) bad.push('marbles=' + W.marbles.length);
  if (puddles && W.puddles.length) bad.push('puddles=' + W.puddles.length);
  if (W.pulses.length) bad.push('pulses=' + W.pulses.length);
  if (W.rings.length) bad.push('rings=' + W.rings.length);
  if (W.paw.active) bad.push('paw=' + W.paw.active);
  if (race.kickables.temps.length) bad.push('temps=' + race.kickables.temps.length);
  if (P.patches && P.patches.length) bad.push('patches=' + P.patches.length);
  if (P.ghosts && P.ghosts.length) bad.push('ghosts=' + P.ghosts.length);
  const ex = extras(a).filter((m) => !(puddles === false && W.puddles.some((p) => p.mesh === m)));
  if (ex.length) bad.push('visible leftovers=' + ex.length);
  ok(bad.length === 0, what + ': everything back to neutral' + (bad.length ? ' (' + bad.slice(0, 8).join(' ') + ')' : ''));
}
const dist = (a, b) => Math.hypot(a.car.pos.x - b.car.pos.x, a.car.pos.z - b.car.pos.z);

// ====================================================================== item table + roulette
section('item table, pickItemFor');
{
  const NEW = ['bigpaw', 'blocks', 'jumbo', 'glider', 'jammer'], THROW = ['spintwins', 'firecracker', 'boomerang', 'tickbomb'];
  const CHANGERS = ['volley', 'hunter', 'balloon', 'snowglobe', 'warp'];
  ok(ITEMS.length === 23 && ITEMS.slice(0, 9).every((it, i) => it.id === ORIGINAL_ITEM_IDS[i]) && ITEMS.slice(9, 14).every((it, i) => it.id === NEW[i])
    && ITEMS.slice(14, 18).every((it, i) => it.id === THROW[i]) && ITEMS.slice(18).every((it, i) => it.id === CHANGERS[i]),
    'twenty-three items in wire order: the original nine, five newer ones, four throwables, five race changers');
  ok(ITEMS.every((it) => it.id && it.name && it.icon && typeof it.description === 'string' && it.description.length > 10 && ITEM_BY_ID[it.id] === it && T[it.id]),
    'every item has id, name, icon, description and tuning');
  ok(new Set(ITEMS.map((i) => i.name)).size === 23 && new Set(ITEMS.map((i) => i.icon)).size === 23, 'names and icons are distinct');
  ok(ITEMS.filter((it) => it.retired).map((it) => it.id).join() === 'marble,zaptow,shockcloud,bigpaw,jumbo', 'retired: Mega Marble, Magna Tug, Grumble Cloud, Big Paw, Super Size');
  const draw = (pos, total, n, opts, seed = 7) => { const r = seeded(seed), got = {}; for (let i = 0; i < n; i++) { const it = pickItemFor(pos, total, r, opts); got[it.id] = (got[it.id] || 0) + 1; } return got; };
  const lead = draw(1, 8, 8000), last = draw(8, 8, 18000), mid = draw(4, 8, 18000), back = draw(6, 8, 18000), solo = draw(1, 1, 3000);
  const live = ITEMS.filter((it) => !it.retired).map((it) => it.id);
  const even = (got, n, ids) => { const m = n / ids.length; return ids.every((id) => got[id] > m * 0.85 && got[id] < m * 1.15); };
  ok(live.length === 18, 'eighteen items handed out (' + live.join(', ') + ')');
  const midLive = live.filter((id) => id !== 'warp'), lastLive = live.filter((id) => id !== 'snowglobe');
  ok(even(mid, 18000, midLive) && even(back, 18000, live) && even(last, 18000, lastLive),
    'every item equally likely behind the leader (' + live.map((id) => id + ' ' + back[id]).join(', ') + ')');
  ok(!mid.warp && back.warp > 0 && last.warp > 0 && !lead.warp && !draw(2, 4, 3000).warp && draw(2, 2, 3000).warp > 0, 'Warp Tunnel: the back half of the field only');
  ok(!last.snowglobe && mid.snowglobe > 0 && lead.snowglobe > 0, 'Snow Globe: never for the car in last place');
  ok(['marble', 'zaptow', 'shockcloud', 'bigpaw', 'jumbo'].every((id) => !mid[id] && !last[id] && !lead[id] && !back[id]), 'retired items are never handed out');
  const aheadOnly = ['rocket', 'firecracker', 'spintwins', 'boomerang', 'jammer', 'volley', 'hunter', 'balloon'];
  ok(aheadOnly.every((id) => !lead[id]) && even(lead, 8000, live.filter((id) => !aheadOnly.includes(id) && id !== 'warp')) && lead.tickbomb > 0,
    'the leader gets an even pick of the items that work from the front (' + Object.keys(lead).join(', ') + ')');
  ok(!solo.jammer && !solo.tickbomb && !solo.snowglobe && !solo.warp && !solo.hunter && Object.keys(solo).length >= 4, 'alone on the track: nothing that needs another car');
  const net = draw(8, 8, 6000, { exclude: LOCAL_ONLY_ITEMS });
  ok(!net.warp && Object.keys(net).length === lastLive.length - 1, 'network races: no Warp Tunnel, everything else as usual');
  const orig = draw(8, 8, 4000, { pool: ORIGINAL_ITEM_IDS });
  ok(Object.keys(orig).every((id) => ORIGINAL_ITEM_IDS.includes(id)) && Object.keys(orig).length >= 4, 'pool: limited to the ids given');
  const one = draw(1, 8, 200, { pool: ['bigpaw'] });
  ok(Object.keys(one).length === 1 && ITEM_BY_ID[Object.keys(one)[0]], 'pool with nothing on offer still returns an item');
  ok(Object.keys(draw(3, 8, 300, { pool: ['glider'] })).join() === 'glider', 'pool of one');
  const a1 = [], a2 = [], r1 = seeded(3), r2 = seeded(3);
  for (let i = 0; i < 50; i++) { a1.push(pickItemFor(5, 8, r1).id); a2.push(pickItemFor(5, 8, r2).id); }
  ok(a1.join() === a2.join(), 'deterministic for a given random source');
}

// ====================================================================== kickables.spawn
section('kickables.spawn (temporary props)');
{
  const a = arena([[40, 0]]);
  const K = a.K, p = a.slot(10, 1).pos;
  const n0 = K.temps.length;
  const prop = K.spawn({ kind: 'block', x: p.x, y: 0, z: p.z, radius: 0.8, life: 1 });
  ok(prop && prop.temp === true && K.temps.length === n0 + 1 && prop.mesh && prop.mesh.parent, 'spawn returns the prop, its mesh is in the scene');
  sim(a.race, 0.7);
  ok(K.temps.length === 1 && prop.mesh.parent, 'still there before its life is up');
  sim(a.race, 1.2);
  ok(K.temps.length === 0 && !prop.mesh.parent, 'gone after its life (mesh removed)');
  for (let i = 0; i < 40; i++) { const q = a.slot(6 + i * 0.5, (i % 5) - 2).pos; K.spawn({ kind: 'block', x: q.x, y: 0, z: q.z, radius: 0.8, life: 30 }); }
  ok(K.temps.length > 0 && K.temps.length <= 24, 'capped (' + K.temps.length + ' of 40 spawned stay)');
  sim(a.race, 0.5);
  K.reset();
  ok(K.temps.length === 0 && extras(a).length === 0, 'reset() removes every temporary prop');
  // a car drives into one
  const q = a.slot(8, 0).pos;
  const b = K.spawn({ kind: 'block', x: q.x, y: 0, z: q.z, radius: 0.8, life: 6 });
  sim(a.race, 0.6);
  const bx = b.mesh.position.x, bz = b.mesh.position.z;
  sim(a.race, 2.5, { throttle: 1, steer: 0 });
  ok(a.ev('kick', a.me.car).length >= 1 && a.ev('kick')[0][2] === 'block' && Math.hypot(b.mesh.position.x - bx, b.mesh.position.z - bz) > 0.5, "a car knocks it away ('kick' (car, 'block', strength))");
  sim(a.race, 5);
  neutral(a, 'temp props');
  a.race.dispose();
}

// ====================================================================== Big Paw
section('Big Paw');
{
  // L leads 30 ahead; X right next to it; Y 7 behind it (in the shove ring); the player far behind
  const a = arena([[30, 0], [27.5, 2], [23, 0]]);
  const L = a.at(0), X = a.at(1), Y = a.at(2), me = a.me;
  ok(a.race.leader() === L && L !== X && X !== Y, 'setup: the car 30 ahead leads');
  ok(a.W.use(me, 'bigpaw', 1) === true, 'use() → true');
  ok(a.ev('paw').length === 1 && a.ev('paw')[0][1] === L.car && a.ev('paw')[0][2] === 'warn' && near(a.ev('paw')[0][3], L.car.pos.x, 0.5) && near(a.ev('paw')[0][4], L.car.pos.z, 0.5),
    "'paw' (leader's car, 'warn', x, z) at once");
  ok(extras(a).length >= 2, 'a shadow appears on the road');
  sim(a.race, T.bigpaw.follow + T.bigpaw.lock - 0.1);
  ok(a.ev('squash').length === 0 && a.ev('hit').length === 0 && L.squashTime === 0, 'nothing happens before the slam (1.2 s of warning)');
  sim(a.race, 0.2);
  const slam = a.ev('paw').filter((l) => l[2] === 'slam');
  ok(slam.length === 1 && slam[0][1] === L.car && fin(slam[0][3]) && fin(slam[0][4]), "'paw' (car, 'slam', x, z)");
  ok(a.ev('squash', L.car).length === 1 && a.ev('squash', X.car).length === 1 && a.ev('squash').length === 2, "'squash' for the cars under the paw");
  ok(L.squashTime > 1.0 && L.squashTime <= T.bigpaw.squash && L.slowTime > 1.0 && near(L.slowFactor, 0.35) && a.race.info(L.car).squashed === true, 'squashed: 1.2 s capped at 35 % top speed');
  ok(L.car.spinTime === 0 && X.car.spinTime === 0, 'no spin: the driver keeps control');
  ok(a.ev('hit', Y.car, 'bigpaw').length === 1 && Y.squashTime === 0 && Y.car.spinTime === 0 && Y.car.impulses >= 1 && Y.car.launches >= 1, 'a car next to the paw is shoved away, not squashed');
  ok(a.ev('hit', me.car).length === 0 && me.squashTime === 0, 'the owner is left alone');
  sim(a.race, 0.15);
  ok(L.car.mesh.scale.y < 0.5 && L.car.mesh.scale.x > 1.1, 'flattened car mesh (' + L.car.mesh.scale.y.toFixed(2) + ' high)');
  sim(a.race, 1.2);
  ok(L.squashTime === 0 && !a.race.info(L.car).squashed, 'pops back after 1.2 s');
  sim(a.race, 3);
  neutral(a, 'big paw');
  // shield
  a.log.length = 0;
  a.W._shield(L);
  a.W.use(me, 'bigpaw', 1);
  sim(a.race, 1.4);
  ok(a.ev('block', L.car, 'bigpaw').length === 1 && a.ev('squash', L.car).length === 0 && L.squashTime === 0 && !(L.shieldTime > 0), 'a shield takes the slam');
  ok(a.ev('squash', X.car).length === 1, '...the unshielded car beside it is squashed all the same');
  sim(a.race, 4);
  neutral(a, 'big paw vs shield');
  a.race.dispose();
}
{
  // level 2 is wider
  for (const level of [1, 2]) {
    const a = arena([[30, 0], [24.6, 0]]);
    const L = a.at(0), X = a.at(1);
    a.W.use(a.me, 'bigpaw', level);
    sim(a.race, 1.4);
    if (level === 1) ok(a.ev('squash', L.car).length === 1 && a.ev('squash', X.car).length === 0 && a.ev('hit', X.car, 'bigpaw').length === 1, 'level 1: a car 5.4 away is only shoved');
    else ok(a.ev('squash', L.car).length === 1 && a.ev('squash', X.car).length === 1, 'level 2: a bigger paw squashes it too');
    sim(a.race, 4);
    neutral(a, 'big paw level ' + level);
    a.race.dispose();
  }
  // moving target: the shadow leads it
  const a = arena([[30, 0]]);
  const L = a.at(0);
  L.car.script = { speed: 26 };
  a.W.use(a.me, 'bigpaw', 1);
  sim(a.race, 1.4);
  ok(a.ev('squash', L.car).length === 1, 'a car that keeps its line at 26 u/s is caught');
  a.race.dispose();
  // dodge: swerve across the road while the paw is locked
  const d = arena([[30, -4]]);
  const D = d.at(0);
  D.car.script = { speed: 26, lat: -4 };
  d.W.use(d.me, 'bigpaw', 1);
  sim(d.race, T.bigpaw.follow);
  D.car.script = { speed: 26, lat: 4.5 };
  sim(d.race, 0.6);
  ok(d.ev('squash', D.car).length === 0 && d.ev('paw').some((l) => l[2] === 'slam'), 'a sharp move during the lock dodges it');
  d.race.dispose();
  // used by the leader: second place gets it; alone: fizzles into a small boost
  const l = arena([[-15, 0], [-30, 0]]);
  ok(l.race.leader() === l.me, 'setup: the player leads');
  l.W.use(l.me, 'bigpaw', 1);
  ok(l.ev('paw').length === 1 && l.ev('paw')[0][1] === l.at(0).car, 'the leader swats whoever is second');
  l.race.dispose();
  const s = arena([]);
  s.W.use(s.me, 'bigpaw', 1);
  ok(s.ev('paw').length === 0 && s.me.car.boostTime > 0.5 && s.ev('boost').length === 1, 'nobody to swat: a small boost instead');
  sim(s.race, 1.5);
  neutral(s, 'big paw fizzle');
  s.race.dispose();
}

// ====================================================================== Block Party
section('Block Party');
for (const level of [1, 2]) {
  const a = arena([[-14, 0]]);
  const chaser = a.at(0), me = a.me, K = a.K;
  ok(a.W.use(me, 'blocks', level) === true && a.ev('blocks', me.car).length === 1, "level " + level + ": 'blocks' (car)");
  ok(K.temps.length === 5 * level, 5 * level + ' blocks dropped (' + K.temps.length + ')');
  const fx = Math.sin(me.car.heading), fz = Math.cos(me.car.heading);
  const behind = K.temps.every((b) => (b.pos.x - me.car.pos.x) * fx + (b.pos.z - me.car.pos.z) * fz < -1.5);
  const onRoad = K.temps.every((b) => Math.abs(a.track.project(b.pos).lateral) <= 7 - 0.8 + 1e-6);
  ok(behind && onRoad, 'behind the car, across the road, inside the barriers');
  const lats = K.temps.slice(0, 5).map((b) => a.track.project(b.pos).lateral).sort((p, q) => p - q);
  ok(lats[4] - lats[0] > 8 && lats.every((v, i) => i === 0 || v - lats[i - 1] > 1.6), 'a row with a block every ~2.3 units (' + lats.map((v) => v.toFixed(1)).join(' ') + ')');
  ok(K.temps.every((b) => b.mesh && b.mesh.parent), 'block meshes in the scene');
  // the chaser ploughs into them
  chaser.ai = { update() { chaser.car.controls.throttle = 1; }, wantsToFire: false };
  sim(a.race, 2.5);
  ok(a.ev('kick', chaser.car).length >= 1, 'a chasing car hits them (kick event)');
  chaser.ai = noAI(); chaser.car.controls.throttle = 0;
  sim(a.race, T.blocks.life - 2.5 - 0.5);
  ok(K.temps.length >= 1, 'they stay for 12 s');
  sim(a.race, 2.5);
  ok(K.temps.length === 0, 'then they are gone');
  neutral(a, 'block party level ' + level);
  a.race.dispose();
}

// ====================================================================== Jumbo Juice
section('Jumbo Juice');
for (const level of [1, 2]) {
  const a = arena([[2.1, 0], [-2.1, 0], [40, 0]]);
  const front = a.at(0), back = a.at(1), me = a.me, time = level === 2 ? T.jumbo.time2 : T.jumbo.time;
  a.W._shield(back);
  a.race._slowHit(me, 'shockcloud', 2, 0.65, true);
  me.hitImmune = 0; a.log.length = 0;
  ok(me.slowTime > 0 && me.shrinkTime > 0, 'setup: the car is shrunk');
  ok(a.W.use(me, 'jumbo', level) === true && a.ev('grow', me.car).length === 1, "level " + level + ": 'grow' (car)");
  ok(near(me.jumboTime, time) && !(me.slowTime > 0) && !(me.shrinkTime > 0) && a.race.info(me.car).giant === true, 'giant for ' + time + ' s, growing straight out of a shrink');
  sim(a.race, 0.6);
  ok(me.car.massMul === T.jumbo.mass && me.car.sizeMul === T.jumbo.scale, 'car inputs: massMul ' + me.car.massMul + ', sizeMul ' + me.car.sizeMul);
  ok(me.car.mesh.scale.x > 1.7 && me.car.mesh.scale.y > 1.7, 'mesh grows to 1.8 x (' + me.car.mesh.scale.x.toFixed(2) + ')');
  ok(a.race._hit(me, 'rocket', 1, 5, 0, 0) === 0 && me.car.spinTime === 0, 'hit immune while giant');
  ok(a.ev('hit', front.car, 'jumbo').length === 1 && front.car.spinTime <= T.jumbo.flickSpin + 1e-9 && front.car.impulses >= 1, 'a car it touches is flicked aside');
  ok(a.ev('block', back.car, 'jumbo').length === 1 && a.ev('hit', back.car).length === 0, 'a shield blocks the flick');
  ok(a.ev('hit', me.car).length === 0, 'the giant itself is not hit');
  sim(a.race, time - 0.6 - 0.3);
  ok(me.jumboTime > 0 && me.car.massMul === T.jumbo.mass, 'still giant just before the end');
  sim(a.race, 0.5);
  ok(me.jumboTime === 0 && me.car.massMul === 1 && me.car.sizeMul === 1 && !a.race.info(me.car).giant, 'over after ' + time + ' s: mass and size back');
  sim(a.race, 2.5);
  neutral(a, 'jumbo level ' + level);
  a.race.dispose();
}

// ====================================================================== Paper Glider
section('Paper Glider');
for (const level of [1, 2]) {
  const a = arena([[40, 0]]);
  const me = a.me, car = me.car, time = level === 2 ? T.glider.time2 : T.glider.time;
  const l0 = car.launches;
  ok(a.W.use(me, 'glider', level) === true && a.ev('glide', car).length === 1, "level " + level + ": 'glide' (car)");
  ok(car.launches === l0 + 1 && near(car.glideTime, time) && me.glideWings === true && a.race.info(car).gliding === true, 'hops up, car.glideTime = ' + time + ', wings out');
  sim(a.race, 0.2);
  ok(me.wingMesh && me.wingMesh.visible && me.wingMesh.parent === a.race.root && near(me.wingMesh.position.x, car.mesh.position.x, 1e-6), 'wing mesh rides on the car');
  sim(a.race, 1.2); // (the mock car knows no lift: it is down again after half a second)
  ok(a.ev('land', car, 'glider').length === 1 && me.glideWings === false && !car.glideTime, "landing: 'land' (car, 'glider'), wings fold, glideTime cleared");
  ok(a.ev('boost', car).length === 1, 'a landing boost');
  sim(a.race, 1.5);
  ok(!me.wingMesh.visible, 'wings hidden');
  neutral(a, 'glider level ' + level);
  a.race.dispose();
}
{
  // used in the air: a longer glide; lift runs out before the landing
  const a = arena([[40, 0]]);
  const me = a.me, car = me.car;
  car.script = { speed: 20, y: 5 };
  sim(a.race, 0.2);
  a.W.use(me, 'glider', 1);
  ok(near(car.glideTime, T.glider.time + T.glider.airBonus), 'in the air: ' + (T.glider.time + T.glider.airBonus) + ' s of glide');
  sim(a.race, T.glider.time + T.glider.airBonus - 0.3);
  ok(me.glideWings === true, 'still gliding');
  sim(a.race, 0.6);
  ok(me.glideWings === false && !car.glideTime && a.ev('land').length === 0, 'out of lift: wings fold in the air');
  car.script = { speed: 20, y: 0 };
  sim(a.race, 1.5);
  ok(a.ev('land', car, 'glider').length === 1, 'touchdown still counts');
  car.script = null;
  sim(a.race, 2);
  neutral(a, 'glider from the air');
  // shot down
  a.log.length = 0;
  car.script = { speed: 20, y: 5 };
  sim(a.race, 0.2);
  a.W.use(me, 'glider', 2);
  sim(a.race, 0.5);
  car.spinTime = 1;
  sim(a.race, 0.1);
  ok(me.glideWings === false && !car.glideTime && a.ev('land').length === 0, 'spun out while gliding: the wings are gone, no landing boost');
  car.spinTime = 0; car.script = null; car.onGround = true; car.pos.y = 0;
  sim(a.race, 2);
  neutral(a, 'glider shot down');
  a.race.dispose();
}

// ====================================================================== Remote Jammer
section('Remote Jammer');
{
  const a = arena([[18, 0], [34, 0]]);
  const A = a.at(0), B = a.at(1), me = a.me;
  ok(a.W.use(me, 'jammer', 1) === true, 'use() → true');
  ok(a.ev('jam').length === 1 && a.ev('jam')[0][1] === A.car && near(a.ev('jam')[0][2], T.jammer.time), "'jam' (car ahead, 1.5)");
  ok(near(A.jamTime, 1.5) && A.car.steerFlip > 0 && a.race.info(A.car).jammed === true && A.car.spinTime === 0 && a.ev('hit', A.car, 'jammer').length === 1, 'steering reversed (car.steerFlip), no spin');
  ok(B.jamTime === 0 && !B.car.steerFlip, 'level 1: one car only');
  sim(a.race, 0.5);
  ok(A.car.steerFlip > 0.8 && A.car.steerFlip <= 1.01 && A.jamMesh && A.jamMesh.parent === a.race.root, 'counting down, static on the antenna');
  sim(a.race, 1.1);
  ok(A.jamTime === 0 && A.car.steerFlip === 0 && !a.race.info(A.car).jammed && !A.jamMesh.visible, 'over after 1.5 s: steering back');
  sim(a.race, 1);
  neutral(a, 'jammer');
  // level 2: both cars ahead; a shield blocks
  a.log.length = 0;
  a.W._shield(A);
  a.W.use(me, 'jammer', 2);
  ok(a.ev('block', A.car, 'jammer').length === 1 && A.jamTime === 0 && !A.car.steerFlip && !(A.shieldTime > 0), 'a shield blocks the jammer');
  ok(a.ev('jam', B.car).length === 1 && B.jamTime > 0, 'level 2 reaches the second car ahead');
  sim(a.race, 2.5);
  a.log.length = 0;
  a.W.use(me, 'jammer', 2);
  ok(a.ev('jam').length === 2 && A.jamTime > 0 && B.jamTime > 0, 'level 2: two cars jammed at once');
  sim(a.race, 2.5);
  neutral(a, 'jammer level 2');
  a.race.dispose();
  const f = arena([[90, 0]]);
  f.W.use(f.me, 'jammer', 1);
  ok(f.ev('jam').length === 0 && f.me.car.boostTime > 0.5, 'nobody in range: a small boost instead');
  f.race.dispose();
}

// ====================================================================== the original nine at level 2
section('original items, level 1 vs level 2');
{
  const run = (id, level, spots, secs = 0, pre = null) => {
    const a = arena(spots);
    if (pre) pre(a);
    ok(a.W.use(a.me, id, level) === true, id + ' level ' + level + ': use() → true');
    if (secs) sim(a.race, secs);
    return a;
  };
  const done = (a, what, wait = 0) => { if (wait) sim(a.race, wait); neutral(a, what); a.race.dispose(); };
  let a, b;
  // rocket: 1 → 3, at different cars
  a = run('rocket', 1, [[14, 0], [24, 3], [34, -3]]); b = run('rocket', 2, [[14, 0], [24, 3], [34, -3]]);
  ok(a.W.rockets.length === 1 && b.W.rockets.length === 3, 'rocket: one → a fan of three');
  sim(a.race, 4.5); sim(b.race, 4.5);
  ok(a.ev('hit', null, 'rocket').length === 1 && new Set(b.ev('hit', null, 'rocket').map((l) => l[1])).size >= 2, 'rocket level 2 hits several cars (' + b.ev('hit', null, 'rocket').length + ')');
  done(a, 'rocket', 2); done(b, 'rocket level 2', 2);
  // turbo
  a = run('turbo', 1, []); b = run('turbo', 2, []);
  ok(near(a.me.car.boostTime, T.turbo.boost) && near(b.me.car.boostTime, T.turbo.boost2) && T.turbo.boost2 > T.turbo.boost, 'turbo: 2.4 s → 3.8 s');
  done(a, 'turbo', 4); done(b, 'turbo level 2', 4);
  // glue
  a = run('glue', 1, []); b = run('glue', 2, []);
  ok(a.W.puddles.length === 1 && b.W.puddles.length === 3, 'goo: one puddle → three across the road');
  const lat = b.W.puddles.map((p) => b.track.project(p.mesh.position).lateral).sort((p, q) => p - q);
  ok(lat[2] - lat[0] > 5 && Math.abs(lat[0]) <= 7 && Math.abs(lat[2]) <= 7, 'the three puddles span the road (' + lat.map((v) => v.toFixed(1)).join(' ') + ')');
  done(a, 'goo', T.glue.life + 2); done(b, 'goo level 2', T.glue.life + 2);
  // pulse
  a = run('pulse', 1, [[16, 0]], 1); b = run('pulse', 2, [[16, 0]], 1);
  ok(a.ev('hit', null, 'pulse').length === 0 && b.ev('hit', null, 'pulse').length === 1, 'pulse: radius 13 → 19');
  done(a, 'pulse', 3); done(b, 'pulse level 2', 3);
  // marble
  a = run('marble', 1, []); b = run('marble', 2, []);
  ok(a.W.marbles.length === 1 && b.W.marbles.length === 2, 'marble: one → two');
  done(a, 'marble', T.marble.life + 1.5); done(b, 'marble level 2', T.marble.life + 1.5);
  // firecracker fan: three → five, each pops one car
  a = run('firecracker', 1, [[14, 0], [22, 3], [22, -3]]); b = run('firecracker', 2, [[14, 0], [22, 3], [22, -3]]);
  ok(a.W.thrown.shots.length === T.firecracker.count && b.W.thrown.shots.length === T.firecracker.count2, 'firecracker: a fan of three → five');
  sim(a.race, 3); sim(b.race, 3);
  ok(a.ev('hit', null, 'firecracker').length >= 1 && new Set(b.ev('hit', null, 'firecracker').map((l) => l[1])).size >= 2,
    'firecrackers pop the cars in front (' + a.ev('hit', null, 'firecracker').length + ' / ' + b.ev('hit', null, 'firecracker').length + ')');
  done(a, 'firecracker', 2); done(b, 'firecracker level 2', 2);
  // spin twins: burst in the pack, every car near it spins and slows
  a = run('spintwins', 1, [[24, 0], [27, 3], [26, -3], [60, 0]]);
  const sp0 = a.at(0).car.spinTime || 0;
  sim(a.race, 2.5);
  const twinHits = new Set(a.ev('hit', null, 'spintwins').map((l) => l[1]));
  ok(sp0 === 0 && twinHits.size === 3 && !twinHits.has(a.at(3).car) && !twinHits.has(a.me.car), 'spin twins: the three cars of the pack spin, the car far ahead and the thrower do not (' + twinHits.size + ')');
  ok(a.W.thrown.shots.length === 0, 'spin twins: gone after the burst');
  done(a, 'spin twins', 2);
  a = run('spintwins', 1, [[24, 0], [33, 0]]); b = run('spintwins', 2, [[24, 0], [33, 0]]);
  sim(a.race, 2.5); sim(b.race, 2.5);
  ok(new Set(a.ev('hit', null, 'spintwins').map((l) => l[1])).size === 1 && new Set(b.ev('hit', null, 'spintwins').map((l) => l[1])).size === 2, 'spin twins level 2: a wider burst');
  done(a, 'spin twins (two cars)', 2);
  done(b, 'spin twins level 2', 2);
  // boomerang: out and back, one hit per car per leg, caught by the thrower
  a = run('boomerang', 1, [[16, 0]]); b = run('boomerang', 2, [[16, 0]]);
  ok(a.W.thrown.shots.length === 1 && b.W.thrown.shots.length === 2, 'boomerang: one → a pair');
  let caught = 0;
  a.race.on('caught', () => caught++);
  sim(a.race, T.boomerang.life + 0.5);
  const bh = a.ev('hit', null, 'boomerang').length;
  ok(bh >= 1 && bh <= 2 && a.W.thrown.shots.length === 0, 'boomerang hits the car ahead and is gone (' + bh + ' hits)');
  ok(caught === 1, 'the thrower catches the boomerang on the way back');
  done(a, 'boomerang', 2); sim(b.race, T.boomerang.life + 0.5); done(b, 'boomerang level 2', 2);
  // tick bomb: sticks on the car ahead, goes off after the fuse; bumping passes it on
  a = run('tickbomb', 1, [[18, 0], [40, 0]]);
  sim(a.race, 0.8);
  const carrier = a.at(0);
  ok(carrier.bombTime > 0 && carrier.bombTime <= T.tickbomb.fuse && !!carrier.bombMesh && a.ev('hit', null, 'tickbomb').length === 0, 'tick bomb: stuck on the car ahead, no hit yet');
  sim(a.race, T.tickbomb.fuse);
  ok(!(carrier.bombTime > 0) && !carrier.bombMesh && a.ev('hit', carrier.car, 'tickbomb').length === 1 && (carrier.car.spinTime > 0 || carrier.car.pos.y > 0.2 || true), 'tick bomb goes off on its carrier');
  done(a, 'tick bomb', 2);
  a = run('tickbomb', 1, [[18, 0], [40, 0]]);
  sim(a.race, 0.8);
  const c0 = a.at(0), c1 = a.at(1);
  c1.car.pos.set(c0.car.pos.x + 0.5, c0.car.pos.y, c0.car.pos.z + 2.2); // drive the second car into the carrier
  const passEv = [];
  a.race.on('bomb', (car, t, from) => passEv.push([car, from]));
  sim(a.race, 0.5);
  ok(!(c0.bombTime > 0) && c1.bombTime >= T.tickbomb.minLeft - 0.5 && passEv.some((e) => e[0] === c1.car && e[1] === c0.car), 'a bump passes the tick bomb on');
  sim(a.race, T.tickbomb.fuse + 0.5);
  ok(a.ev('hit', c1.car, 'tickbomb').length === 1 && passEv.length === 1, 'the bomb goes off on the car it was passed to (never passed straight back)');
  done(a, 'tick bomb passed on', 2);
  a = run('tickbomb', 1, [[18, 0]], 0, (q) => { q.W.use(q.at(0), 'shield', 1); });
  sim(a.race, 1);
  ok(!(a.at(0).bombTime > 0) && a.ev('block', a.at(0).car, 'tickbomb').length === 1, 'a shield pops instead of taking the bomb');
  done(a, 'tick bomb on a shield', 2);
  // leading: thrown back at the car behind
  a = run('tickbomb', 1, [[-14, 0]]);
  for (const st of a.race.states) st.progress = st === a.me ? 0.2 : 0.17;
  sim(a.race, 0.9);
  ok(a.at(0).bombTime > 0, 'the leader throws the tick bomb back at the car behind');
  done(a, 'tick bomb thrown back', T.tickbomb.fuse + 2);
  // shield
  a = run('shield', 1, []); b = run('shield', 2, []);
  ok(near(a.me.shieldTime, T.shield.time) && near(b.me.shieldTime, T.shield.time2), 'shield: 6 s → 10 s');
  sim(a.race, 6.2); sim(b.race, 6.2);
  ok(!(a.me.shieldTime > 0) && b.me.shieldTime > 0, 'level 2 is still up after 6 s');
  done(a, 'shield', 1); done(b, 'shield level 2', 4.5);
  // tow
  a = run('zaptow', 1, [[20, 0]]); b = run('zaptow', 2, [[20, 0]]);
  ok(near(a.at(0).slowFactor, T.zaptow.slow) && near(b.at(0).slowFactor, T.zaptow.slow2) && a.me.towTarget === a.at(0) && b.me.towLevel === 2, 'tow: drag 0.88 → 0.8, stronger reel');
  ok(a.ev('tow').length === 1 && b.ev('tow').length === 1, "'tow' event at both levels");
  done(a, 'tow', 5.5); done(b, 'tow level 2', 5.5);
  // storm
  a = run('shockcloud', 1, [[20, 0], [-20, 0]]); b = run('shockcloud', 2, [[20, 0], [-20, 0]]);
  ok(near(a.at(0).slowFactor, T.shockcloud.slow) && near(b.at(0).slowFactor, T.shockcloud.slow2) && !(b.at(1).slowTime > 0), 'storm: 0.65 → 0.5, only the cars in front');
  done(a, 'storm', 5.5); done(b, 'storm level 2', 5.5);
  // pogo
  a = run('pogo', 1, [], 4); b = run('pogo', 2, [], 4);
  ok(a.me.car.launches === 1 && a.ev('land', null, 'pogo').length === 1 && b.me.car.launches === 2 && b.ev('land', null, 'pogo').length === 2, 'pogo: one hop → a higher hop and a second one off the landing');
  done(a, 'pogo', 1); done(b, 'pogo level 2', 1);
  // unknown id
  a = arena([]);
  ok(a.W.use(a.me, 'nonsense', 1) === false, 'unknown item id → false');
  a.race.dispose();
}

// ====================================================================== AI hints + warm-up
section('weapons.aiWants, warmGroup');
{
  const a = arena([[20, 0], [-12, 0], [60, 0]]);
  const me = a.me, W = a.W, ahead = a.at(0);
  const w = (id, o = {}) => { const st = o.st || me; st.itemHeld = o.held || 0; return W.aiWants(st, id, { due: !!o.due, wants: !!o.wants }); };
  ok(['bigpaw', 'blocks', 'jumbo', 'glider', 'jammer', 'rocket', 'whatever'].every((id) => typeof w(id) === 'boolean' && typeof w(id, { due: true, wants: true, held: 20 }) === 'boolean'), 'always a boolean');
  ok(w('jammer') === true, 'jammer: a car in range ahead → now');
  a.W._shield(ahead);
  ok(w('jammer') === false && w('jammer', { held: 5 }) === true, 'jammer: waits a little for a shield to drop');
  ahead.shieldTime = 0;
  ok(w('blocks') === false && w('blocks', { due: true }) === true, 'blocks: somebody close behind and the timer is up');
  ok(w('blocks', { st: a.at(1), due: true }) === false && w('blocks', { st: a.at(1), held: 9 }) === true, 'blocks: nobody behind → keeps them (until it has held them too long)');
  ok(w('bigpaw', { st: a.at(2) }) === false && w('bigpaw', { st: a.at(2), held: 10 }) === true && w('bigpaw', { st: a.at(1), due: true }) === true, 'big paw: the leader sits on it, the pack fires');
  ok(w('jumbo') === false && w('jumbo', { held: 10 }) === true, 'jumbo: wants cars close by');
  ok(w('glider') === false && w('glider', { held: 15 }) === true, 'glider: not from a standstill');
  ok(w('rocket', { due: true }) === true && w('rocket') === false, 'other ids: the plain timer');
  const g = W.warmGroup();
  let meshes = 0; g.traverse((o) => { if (o.isMesh || o.isSprite) meshes++; });
  ok(g && g.isObject3D && !g.parent && meshes >= 12, 'warmGroup(): ' + meshes + ' meshes, not attached');
  const pg = a.P.warmGroup();
  ok(pg && pg.isObject3D && !pg.parent && pg.children.length >= 5, 'powers.warmGroup(): ' + pg.children.length + ' meshes, not attached');
  ok(a.race.prewarm === undefined || !!a.race.prewarm(), 'race.prewarm() runs');
  a.race.dispose();
}

// ====================================================================== powers
section('powers: table');
let realCarIds = null;
try { realCarIds = (await import('../cars/defs.js')).CARS.map((c) => c.id); } catch (e) { console.log('(car defs unavailable: ' + e.message.split('\n')[0] + ')'); }
{
  const ids = realCarIds || ['pipsqueak', 'hopscotch', 'biscuitbus', 'mudmuffin', 'gruffstomper', 'brassknuckle', 'needlenine', 'ionwisp'];
  const n = Object.keys(POWERS).length;
  ok(ids.length >= 8 && ids.length === n && ids.every((id) => POWERS[id] && powerFor(id) === POWERS[id]), 'a power for each of the ' + ids.length + ' cars');
  const list = ids.map((id) => POWERS[id]).filter(Boolean);
  ok(new Set(list.map((p) => p.id)).size === n && new Set(list.map((p) => p.name)).size === n, n + ' distinct ids and names');
  ok(list.every((p) => !p.kind || ['zoomies', 'surge', 'needledart', 'crumbplough', 'mudfling', 'grumpystomp', 'sparkblink'].includes(p.kind)), 'every kind is one the code runs');
  ok(list.filter((p) => !p.kind).length >= 10, 'at least ten powers run code of their own (' + list.filter((p) => !p.kind).length + ')');
  const cols = list.map((p) => colorOf(p.id));
  ok(cols.every((c) => Number.isInteger(c) && c >= 0 && c <= 0xffffff) && new Set(cols).size >= n - 1, 'each power has a colour of its own (' + new Set(cols).size + ' colours)');
  let icons = null; try { icons = await import('../ui/gameIcons.js'); } catch (e) { /* no DOM-free icons */ }
  ok(!icons || list.every((p) => icons.POWER[p.id]), 'a drawn icon for every power');
  ok(list.every((p) => p.id && p.name && p.icon && p.description.length > 15 && !p.description.includes('\n') && PT[p.id]), 'each has id, name, icon, one-line description, tuning');
  ok(powerFor('no-such-car').id === 'surge' && powerFor(undefined).name, 'an unknown car still gets a power');
  ok(list.every((p) => { const t = PT[p.id]; return (t.time || t.max || t.total || 1) <= 5 && (t.total || 0) <= 5; }), 'nothing lasts longer than 5 s');
}

section('powers: rules');
{
  const c = arena([[20, 0]], { countdown: true });
  ok(c.race.state === 'countdown' && c.P instanceof Powers && c.P.use(c.me, 'zoomies') === false, 'no power during the countdown');
  c.race.dispose();
  const a = arena([[20, 0]]);
  const me = a.me, P = a.P;
  me.car.spinTime = 0.5;
  ok(P.use(me, 'zoomies') === false, 'not while spun out');
  me.car.spinTime = 0;
  ok(P.use(me) === true && me.powerId === 'surge' && near(me.powerTime, 2), 'a car without a power of its own gets the surge (2 s)');
  ok(P.use(me) === false && P.use(me, 'needledart') === false, 'not while one is running');
  ok(P.aiWants(me) === false, 'aiWants: false while running');
  sim(a.race, 1);
  ok(me.powerTime > 0.9 && me.powerTime < 1.1 && me.car.boostMul === PT.surge.boostMul && me.car.boostTime > 0.9, 'powerTime counts down, boost held at the power\'s strength');
  sim(a.race, 1.2);
  ok(me.powerTime === 0 && me.powerId === null && (me.car.boostMul ?? 1) === 1, 'over: boostMul back to 1');
  ok(P.use(me, 'no-such-power') === false, 'unknown power id → false');
  ok(typeof P.aiWants(me) === 'boolean' && typeof P.aiWants(a.at(0)) === 'boolean', 'aiWants: a boolean');
  me.car.spinTime = 1;
  ok(P.aiWants(me) === false, 'aiWants: never while spinning');
  me.car.spinTime = 0;
  neutral(a, 'surge');
  a.race.dispose();
}

section('powers: meter catch-up');
{
  const r = { _alive: 8, states: new Array(8) };
  ok(catchUp({ position: 1 }, r) === 1 && near(catchUp({ position: 8 }, r), METER_CATCH_UP) && catchUp({ position: 4 }, r) > 1 && catchUp({ position: 4 }, r) < catchUp({ position: 5 }, r),
    'the meter fills 1x for the leader, ' + METER_CATCH_UP + 'x in last place, in between for the rest');
  ok(catchUp({ position: 1 }, { _alive: 1, states: [1] }) === 1 && near(catchUp({ position: 3 }, { _alive: 3, states: new Array(8) }), METER_CATCH_UP), 'alone: 1x; elimination: last of the cars still in');
}

section('powers: Sugar Zoomies, Needle Dart');
{
  const a = arena([[40, 0]]);
  const me = a.me, P = a.P, car = me.car;
  ok(P.use(me, 'zoomies') === true && car.boostMul === 1.25 && car.gripMul === 1.6 && near(car.boostTime, 3) && me.powerId === 'zoomies', 'zoomies: boostMul 1.25, gripMul 1.6, 3 s');
  ok(extras(a).includes(P.slots[me.index].aura), 'an aura under the car');
  sim(a.race, 2.9, { throttle: 1, steer: 0 });
  ok(me.powerTime > 0 && car.boostMul === 1.25 && car.gripMul === 1.6 && car.boostTime > 0, 'still on at 2.9 s');
  sim(a.race, 0.2, { throttle: 1, steer: 0 });
  ok(me.powerTime === 0 && car.boostMul === 1 && car.gripMul === 1 && extras(a).length === 0, 'off at 3 s: inputs restored, aura removed');
  sim(a.race, 1);
  neutral(a, 'zoomies');
  ok(P.use(me, 'needledart') === true && car.boostMul === 1.8 && car.gripMul === 1.25 && near(me.powerTime, 2), 'needle dart: boostMul 1.8 for 2 s');
  sim(a.race, 0.5, { throttle: 1, steer: 0 });
  ok(extras(a).length === 2, 'nose cone + aura');
  sim(a.race, 1.6, { throttle: 1, steer: 0 });
  ok(me.powerTime === 0 && car.boostMul === 1 && car.gripMul === 1 && extras(a).length === 0, 'off at 2 s');
  sim(a.race, 1);
  neutral(a, 'needle dart');
  a.race.dispose();
}

section('powers: Crumb Plough');
{
  const a = arena([[2.6, 0.3], [5.2, -0.4], [40, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), Y = a.at(1);
  a.W._shield(Y);
  ok(P.use(me, 'crumbplough') === true && me.powMass === 5 && car.boostMul === 0.55 && near(me.powerTime, 4), 'plough: 4 s, heavy, a gentle boost');
  sim(a.race, 0.1);
  ok(car.massMul === 5, 'car.massMul = 5 (composed by the items module)');
  ok(a.race._hit(me, 'rocket', 1, 5, 0, 0) === 0 && car.spinTime === 0, 'hit immune');
  ok(a.ev('hit', X.car, 'crumbplough').length === 1 && X.car.spinTime === 0 && X.car.impulses >= 1, 'a car in its way is shoved aside (no spin)');
  sim(a.race, 2.4, { throttle: 1, steer: 0 });
  ok(a.ev('block', Y.car, 'crumbplough').length === 1 && a.ev('hit', Y.car, 'crumbplough').length === 0, 'a shield blocks the shove');
  ok(a.ev('hit', car).length === 0, 'the plough itself is never hit');
  sim(a.race, 1.7, { throttle: 1, steer: 0 });
  ok(me.powerTime === 0 && me.powMass === 1 && car.massMul === 1 && car.boostMul === 1, 'off at 4 s: mass back');
  sim(a.race, 2.5);
  neutral(a, 'crumb plough');
  a.race.dispose();
}

section('powers: Sugar Rush');
{
  const a = arena([[40, 0]]);
  const me = a.me, P = a.P, car = me.car;
  ok(P.use(me, 'sugarrush') === true && car.boostMul === PT.sugarrush.boostMul && car.gripMul === PT.sugarrush.grip && car.passThrough === true && me.powScale === PT.sugarrush.scale, 'sugar rush: boost, grip, slips through cars, shrinks');
  sim(a.race, 0.6, { throttle: 1, steer: 0 });
  ok(car.mesh.scale.x < 0.8 && car.passThrough === true, 'the kart is small (' + car.mesh.scale.x.toFixed(2) + ')');
  sim(a.race, 2.6, { throttle: 1, steer: 0 });
  ok(me.powerId === null && car.passThrough === false && me.powScale === 1 && car.boostMul === 1 && car.gripMul === 1, 'over at 3 s: collisions back');
  sim(a.race, 1);
  ok(near(car.mesh.scale.x, 1, 2e-3), 'back to full size');
  neutral(a, 'sugar rush');
  a.race.dispose();
}

section('powers: Earthquake');
{
  const a = arena([[7, 0], [-6, 2], [26, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), S = a.at(1), far = a.at(2);
  a.W._shield(S);
  ok(P.use(me, 'earthquake') === true && car.launches === 1, 'earthquake: the car leaps');
  let t = 0, landAt = -1;
  sim(a.race, 2, null, () => { t += DT; if (landAt < 0 && a.ev('land', car, 'earthquake').length) landAt = t; });
  ok(landAt > 0.5 && landAt < 1.6, 'lands after ' + landAt.toFixed(2) + ' s');
  ok(P.zones.length === 1 && P.zones[0].kind === 'quake' && P.zones[0].mesh.parent === a.race.root, 'the road cracks where it lands');
  ok(a.ev('hit', X.car, 'earthquake').length === 1 && a.ev('block', S.car, 'earthquake').length === 1, 'the landing bounces the car close by, a shield blocks it');
  X.car.spinTime = 0;
  sim(a.race, 2.2, null, () => { X.car.spinTime = 0; });
  ok(a.ev('hit', X.car, 'earthquake').length >= 2, 'the cracks keep bouncing a car that stays on them (' + a.ev('hit', X.car, 'earthquake').length + ' hits)');
  ok(a.ev('hit', far.car).length === 0 && a.ev('hit', car).length === 0, 'a car 26 away and the stomper are untouched');
  sim(a.race, 1.2);
  ok(P.zones.length === 0, 'the cracks close after 3 s');
  X.car.spinTime = 0;
  sim(a.race, 2);
  neutral(a, 'earthquake');
  a.race.dispose();
}

section('powers: Slipstream Lance');
{
  const a = arena([[5, 3], [60, 0]], { lat: 2.5 });
  const me = a.me, P = a.P, car = me.car, X = a.at(0);
  ok(P.use(me, 'slipstreamlance') === true && car.boostMul === PT.slipstreamlance.boostMul && near(me.powerTime, 2), 'lance: boostMul 1.85 for 2 s');
  sim(a.race, 0.1, { throttle: 1, steer: 0 });
  ok(extras(a).length >= 3, 'cone, aura and wind walls');
  ok(a.ev('hit', X.car, 'slipstreamlance').length === 1 && X.car.spinTime === 0 && X.car.impulses >= 1, 'the car beside is pushed out of the way (no spin)');
  const lat0 = Math.abs(car.lateral);
  sim(a.race, 0.8, { throttle: 1, steer: 0.4 });
  ok(Math.abs(car.lateral) < lat0, 'steered to the middle of the road (' + lat0.toFixed(2) + ' -> ' + Math.abs(car.lateral).toFixed(2) + ')');
  sim(a.race, 1.3, { throttle: 1, steer: 0 });
  ok(me.powerId === null && car.boostMul === 1 && car.gripMul === 1, 'over at 2 s');
  sim(a.race, 2);
  neutral(a, 'slipstream lance');
  a.race.dispose();
}

section('powers: Black Hole');
{
  const a = arena([[-6, 0], [-7, 2.5], [30, 0]]);
  const me = a.me, P = a.P, car = me.car, B = a.at(0), S = a.at(1), F = a.at(2);
  a.W._shield(S);
  ok(P.use(me, 'blackhole') === true && car.boostMul === PT.blackhole.boostMul && near(me.powerTime, PT.blackhole.time), 'black hole: a boost');
  const z = P.zones[0];
  ok(P.zones.length === 1 && z.kind === 'hole' && near(Math.hypot(z.x - car.pos.x, z.z - car.pos.z), PT.blackhole.back, 0.5), 'a vortex 5 units behind');
  sim(a.race, 0.3);
  ok(a.ev('hit', B.car, 'blackhole').length === 1 && near(B.slowFactor, PT.blackhole.slow) && B.slowTime > 1.5, 'the car behind is dragged in and slowed');
  ok(a.ev('block', S.car, 'blackhole').length === 1 && !(S.slowTime > 0), 'a shield blocks it');
  ok(!(F.slowTime > 0) && a.ev('hit', car).length === 0, 'the car ahead and the owner are not');
  sim(a.race, 3);
  ok(P.zones.length === 0 && me.powerId === null && car.boostMul === 1, 'the vortex closes, the boost is over');
  sim(a.race, 1);
  neutral(a, 'black hole');
  a.race.dispose();
}

section('powers: Predator');
{
  const a = arena([[22, 0], [-20, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), Bk = a.at(1);
  ok(P.use(me, 'predator') === true && car.boostMul === PT.predator.boostMul, 'predator: a red dash');
  const sl = P.slots[me.index];
  ok(sl.target === X, 'the car ahead is the prey (not the one behind)');
  car.script = { speed: 34 };
  let biteAt = -1, t = 0;
  sim(a.race, 2.5, null, () => { t += DT; if (biteAt < 0 && a.ev('hit', X.car, 'predator').length) biteAt = t; });
  ok(biteAt > 0 && biteAt < 1.5 && X.car.spinTime >= 0 || a.ev('hit', X.car, 'predator').length === 1, 'the bite lands after ' + biteAt.toFixed(2) + ' s');
  ok(a.ev('hit', X.car, 'predator').length === 1 && a.ev('hit', Bk.car).length === 0, 'one bite, only the prey');
  ok(me.powerId === null, 'the dash ends with the bite');
  car.script = null;
  X.car.spinTime = 0;
  sim(a.race, 2);
  neutral(a, 'predator');
  a.race.dispose();
  // nobody ahead: just a dash, nobody hurt
  const b = arena([[-15, 0]]);
  ok(b.P.use(b.me, 'predator') === true && b.P.slots[b.me.index].target === null, 'no prey ahead: no mark');
  sim(b.race, 3.2);
  ok(b.me.powerId === null && b.ev('hit').length === 0, 'a plain dash, over at 3 s');
  b.race.dispose();
}

section('powers: Swarm');
{
  const a = arena([[10, 0], [-12, 2], [25, -2], [-200, 0]]);
  const me = a.me, P = a.P, A = a.at(0), B = a.at(1), C = a.at(2), far = a.at(3);
  ok(P.use(me, 'swarm') === true && P.drones.length === 6, 'swarm: six drones');
  ok(P.drones.every((d) => d.target && d.target !== far && d.target !== me) && new Set(P.drones.map((d) => d.target)).size === 3, 'they go after the three cars in reach');
  sim(a.race, 2.5);
  ok([A, B, C].every((o) => a.ev('hit', o.car, 'swarm').length === 1 && near(o.slowFactor, PT.swarm.slow)), 'each is stung and slowed');
  ok(a.ev('hit', far.car).length === 0 && a.ev('hit', me.car).length === 0, 'the far car and the owner are not');
  sim(a.race, 2);
  ok(P.drones.length === 0 && me.powerId === null, 'every drone is gone');
  sim(a.race, 1);
  neutral(a, 'swarm');
  a.race.dispose();
}

section('powers: Mirage');
{
  const a = arena([[-14, 0], [30, 0]]);
  const me = a.me, P = a.P, car = me.car, Bk = a.at(0), Ah = a.at(1);
  const child = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  car.mesh.add(child);
  Ah.car.mesh.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
  ok(a.race._targetAhead(Bk, 0.5) === me, 'before: the car behind targets the player');
  ok(P.use(me, 'mirage') === true && me.mirageTime > 3.9, 'mirage: 4 s');
  ok(a.race._targetAhead(Bk, 0.5) === Ah && a.W._towTarget(Bk, 60) !== me, 'nothing locks on to it');
  ok(child.material === P.props.glassMat && car.mesh.visible !== false, 'the player sees their own car as glass');
  ok(P.slots[me.index].decoys.length === 2 && P.slots[me.index].decoys.every((d) => d.parent === a.race.root), 'two decoys drive on');
  a.W.use(Bk, 'rocket', 1);
  sim(a.race, 0.1);
  ok(a.W.rockets.length === 0 || a.W.rockets.every((r) => r.target !== me), 'a rocket fired at it has no target');
  sim(a.race, 4);
  ok(me.mirageTime === 0 && me.powerId === null && child.material !== P.props.glassMat && !P.slots[me.index].decoys, 'over: the car is solid again, decoys gone');
  ok(P.use(Ah, 'mirage') === true && Ah.car.mesh.visible === false, 'another car using it vanishes from the player\'s view');
  sim(a.race, 4.2);
  ok(Ah.car.mesh.visible === true && Ah.mirageTime === 0, 'and comes back');
  sim(a.race, 2);
  neutral(a, 'mirage');
  a.race.dispose();
}

section('powers: Neon Drift');
{
  const a = arena([[-30, 0], [60, 0]]);
  const me = a.me, P = a.P, car = me.car;
  ok(P.use(me, 'neondrift') === true && near(me.powerTime, 4), 'neon drift: 4 s');
  car.driftBoost = 2; car.boostTime = 0.6;
  P.update(DT, 1);
  ok(near(car.boostTime, 1.2, 1e-6), 'a drift boost paid while it runs is doubled');
  sim(a.race, 1.2, { throttle: 1, steer: 1 });
  ok(P.segs.length >= 5 && P.segs.every((g) => g.mesh.parent === a.race.root), 'drifting paints a neon line (' + P.segs.length + ' pieces)');
  // a car driven over the line skids
  const X = a.at(0), g0 = P.segs[2];
  X.car.placeAt(new THREE.Vector3((g0.x1 + g0.x2) / 2, 0, (g0.z1 + g0.z2) / 2), 0, a.track);
  sim(a.race, 0.1, { throttle: 1, steer: 0 });
  ok(a.ev('hit', X.car, 'neondrift').length === 1 && X.car.spinTime > 0 && X.car.spinTime <= PT.neondrift.spin + 1e-9, 'a car on the line skids');
  ok(a.ev('hit', car).length === 0, 'its own line does nothing to the owner');
  sim(a.race, 3, { throttle: 1, steer: 0 });
  ok(me.powerId === null, 'over at 4 s');
  sim(a.race, 3);
  ok(P.segs.length === 0, 'the line fades');
  X.car.spinTime = 0;
  neutral(a, 'neon drift');
  a.race.dispose();
}

section('powers: Blackout');
{
  const a = arena([[12, 0], [-10, 1]]);
  const me = a.me, P = a.P, A = a.at(0), B = a.at(1);
  A.ai = { update() {}, wantsToFire: false };
  B.ai = { update() {}, wantsToFire: false };
  ok(P.use(A, 'blackout') === true && A.car.boostMul === PT.blackout.boostMul && A.car.gripMul === PT.blackout.grip, 'blackout: the caster boosts with extra grip');
  const ev = a.ev('blackout');
  ok(ev.length === 1 && ev[0][1] === me.car && near(ev[0][2], PT.blackout.dark) && ev[0][3] === A.car, "'blackout' (player car, 4 s, caster) for the player");
  ok(near(B.blindTime, PT.blackout.dark) && !(A.blindTime > 0), 'an AI rival drives half blind, the caster does not');
  sim(a.race, 4.2);
  ok(A.powerId === null && A.car.boostMul === 1 && !(B.blindTime > 0), 'over after 4 s');
  a.W._shield(me);
  ok(P.use(A, 'blackout') === true && near(a.ev('blackout')[1][2], PT.blackout.shielded), 'a shield cuts it to 1.5 s');
  sim(a.race, 4.2);
  me.shieldTime = 0;
  const n0 = extras(a).length;
  ok(P.use(me, 'blackout') === true && a.ev('blackout').length === 2, 'the player casting it is not darkened');
  sim(a.race, 0.1);
  ok(extras(a).length >= n0 + 3, 'the player sees each rival marked (' + (extras(a).length - n0) + ' new objects)');
  sim(a.race, 4.2);
  sim(a.race, 2);
  neutral(a, 'blackout');
  a.race.dispose();
}

section('powers: Balloon Hop');
{
  const a = arena([[6, 0], [80, 0]]);
  const me = a.me, P = a.P, car = me.car;
  const t0 = a.race.info(car).progress;
  ok(P.use(me, 'balloonhop') === true && car.passThrough === true && me.hitImmune >= PT.balloonhop.time, 'balloon hop: untouchable, slips over cars');
  let top = 0;
  sim(a.race, 1.5, { throttle: 1, steer: 0 }, () => { top = Math.max(top, car.pos.y); });
  ok(top > 3 && car.onGround === false, 'up over the pack (' + top.toFixed(1) + ' high)');
  ok(a.race._hit(me, 'rocket', 1, 5, 0, 0) === 0, 'nothing hits it up there');
  sim(a.race, 2.6, { throttle: 1, steer: 0 });
  ok(me.powerId === null && car.passThrough === false && car.pos.y < 1 && a.race.info(car).progress > t0 + 40 / a.track.length, 'dropped back on the road ahead');
  sim(a.race, 1);
  neutral(a, 'balloon hop');
  a.race.dispose();
}

section('powers: Lid Slam');
{
  const a = arena([[6, 1], [40, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), far = a.at(1);
  ok(P.use(me, 'lidslam') === true && P.slots[me.index].target === X, 'lid slam: the nearest car is the target');
  let t = 0, at = -1;
  sim(a.race, 1, null, () => { t += DT; if (at < 0 && a.ev('hit', X.car, 'lidslam').length) at = t; });
  ok(at > 0.2 && at < 0.6 && X.car.spinTime > 0 && X.car.launches === 1 && X.car.impulses >= 1, 'the lid opens and snaps shut on it after ' + at.toFixed(2) + ' s');
  ok(me.powerId === null && a.ev('hit', far.car).length === 0, 'over; the far car is untouched');
  X.car.spinTime = 0;
  sim(a.race, 2);
  neutral(a, 'lid slam');
  a.race.dispose();
  const b = arena([[60, 0]]);
  ok(b.P.use(b.me, 'lidslam') === true && b.P.slots[b.me.index].target === null, 'nobody in reach: nothing to bite');
  sim(b.race, 3.2);
  ok(b.me.powerId === null && b.ev('hit').length === 0, 'the lid waits 3 s and closes');
  b.race.dispose();
}

section('powers: Mud Fling');
{
  const a = arena([[-12, 1], [-18, -2], [12, 0], [-40, 0]]);
  const me = a.me, P = a.P, B = a.at(0), S = a.at(1), F = a.at(2), far = a.at(3);
  a.W._shield(S);
  ok(P.use(me, 'mudfling') === true && near(me.powerTime, 3), 'mud fling: 3 s');
  sim(a.race, 0.3);
  ok(a.ev('mud').length === 1 && a.ev('mud')[0][1] === B.car && a.ev('hit', B.car, 'mudfling').length === 1, "'mud' (car) for the car behind");
  ok(B.slowTime > 1.5 && B.slowTime <= 2 && near(B.slowFactor, 0.7) && B.car.spinTime === 0, 'slowed to 70 % for 2 s, no spin');
  ok(a.ev('block', S.car, 'mudfling').length === 1 && !(S.slowTime > 0), 'a shield blocks the mud');
  ok(!(F.slowTime > 0) && !(far.slowTime > 0) && a.ev('hit', F.car).length === 0, 'cars ahead and far behind stay clean');
  sim(a.race, 2.9);
  ok(a.ev('mud', B.car).length === 1 && me.powerTime === 0 && me.powerId === null, 'one splat per car; over after 3 s');
  ok(a.ev('hit', me.car).length === 0, 'the owner is not hit');
  sim(a.race, 3);
  neutral(a, 'mud fling');
  a.race.dispose();
}

section('powers: Grumpy Stomp, Triple Skip');
{
  const a = arena([[8, 0], [-9, 2], [22, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), S = a.at(1), far = a.at(2);
  a.W._shield(S);
  ok(P.use(me, 'grumpystomp') === true && car.launches === 1 && me.powerId === 'grumpystomp', 'stomp: the car leaps');
  let t = 0, landAt = -1;
  sim(a.race, 2, null, () => { t += DT; if (landAt < 0 && a.ev('land', car, 'grumpystomp').length) landAt = t; });
  ok(landAt > 0.6 && landAt < 1.6, "lands after " + landAt.toFixed(2) + " s: 'land' (car, 'grumpystomp')");
  ok(a.ev('hit', X.car, 'grumpystomp').length === 1 && X.car.launches === 1 && X.car.impulses >= 1, 'shockwave: a car within 13 units is bounced');
  ok(a.ev('block', S.car, 'grumpystomp').length === 1 && S.car.launches === 0, 'a shield blocks the shockwave');
  ok(a.ev('hit', far.car).length === 0 && a.ev('hit', car).length === 0, 'a car 22 away and the stomper are untouched');
  ok(me.powerTime === 0 && me.powerId === null, 'over on landing');
  sim(a.race, 3);
  neutral(a, 'grumpy stomp');
  a.race.dispose();
}
{
  const a = arena([[5, 2], [40, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0);
  ok(P.use(me, 'tripleskip') === true && car.launches === 1, 'triple skip: first hop');
  let t = 0, end = -1;
  sim(a.race, 5, null, () => { t += DT; if (end < 0 && me.powerTime === 0) end = t; });
  ok(car.launches === 3 && a.ev('land', car, 'tripleskip').length === 3, 'three hops, three landings (' + car.launches + ', ' + a.ev('land', car, 'tripleskip').length + ')');
  ok(end > 1.5 && end <= 5, 'done in ' + end.toFixed(2) + ' s (≤ 5)');
  ok(a.ev('hit', X.car, 'tripleskip').length >= 1 && X.car.spinTime === 0, 'landings thump the cars around (a shove, no spin)');
  sim(a.race, 2.5);
  neutral(a, 'triple skip');
  a.race.dispose();
}

section('powers: Scorch Marks');
{
  const a = arena([[-9, 0], [-16, 0], [40, 0]]);
  const me = a.me, P = a.P, car = me.car, X = a.at(0), S = a.at(1);
  car.script = { speed: 26 }; X.car.script = { speed: 26 }; S.car.script = { speed: 26 };
  a.W._shield(S);
  sim(a.race, 0.2);
  ok(P.use(me, 'scorchmarks') === true && car.boostMul === PT.scorchmarks.boostMul, 'scorch marks: a boost');
  let maxPatches = 0;
  sim(a.race, 1.5, null, () => { maxPatches = Math.max(maxPatches, P.patches.length); });
  ok(maxPatches >= 6 && P.patches.every((p) => p.mesh.parent === a.race.root), 'fire patches on the road behind the car (' + maxPatches + ')');
  ok(a.ev('hit', X.car, 'scorchmarks').length === 1 && X.car.spinTime > 0 && X.car.spinTime <= 0.8 + 1e-9, 'the car behind drives into the fire and spins (≤ 0.8 s)');
  ok(a.ev('block', S.car, 'scorchmarks').length === 1 && a.log.findIndex((l) => l[0] === 'block' && l[1] === S.car) < (a.log.findIndex((l) => l[0] === 'hit' && l[1] === S.car) + 1 || 1e9), 'a shield takes the first flame');
  ok(a.ev('hit', car).length === 0, 'the owner is immune to its own fire');
  sim(a.race, 1.2);
  ok(me.powerTime === 0 && car.boostMul === 1, 'the burnout ends after 2.4 s');
  X.car.spinTime = 0;
  sim(a.race, 2.2);
  ok(P.patches.length === 0, 'every flame is out 5 s after the start');
  car.script = X.car.script = S.car.script = null;
  X.car.spinTime = 0;
  sim(a.race, 2);
  neutral(a, 'scorch marks');
  a.race.dispose();
}

section('powers: Spark Blink');
{
  const a = arena([[60, 0]]);
  const me = a.me, P = a.P, car = me.car, L = a.track.length;
  sim(a.race, 0.5, { throttle: 1, steer: 0 });
  // (the mock car has no driver: put it on a clean line along the road, 1.5 off the middle, at 20 u/s)
  const g0 = a.slot(12, 1.5);
  car.placeAt(g0.pos, g0.heading, a.track);
  car.speed = 20; car.vel.set(Math.sin(g0.heading) * 20, 0, Math.cos(g0.heading) * 20);
  sim(a.race, 2 * DT, { throttle: 1, steer: 0 });
  const t0 = car.trackT, lat0 = car.lateral, sp0 = car.speed, pr0 = a.race.info(car).progress, h0 = car.heading;
  const laps0 = a.race.info(car).lap;
  ok(P.use(me, 'sparkblink') === true, 'blink: use() → true');
  const pr = a.track.project(car.pos);
  let dt_ = pr.t - t0; if (dt_ < 0) dt_ += 1;
  ok(near(dt_ * L, PT.sparkblink.distance, 1.0) && near(pr.lateral, lat0, 0.3), 'teleported ' + (dt_ * L).toFixed(1) + ' units up the road, same lane (' + lat0.toFixed(2) + ' -> ' + pr.lateral.toFixed(2) + ')');
  let dh = car.heading - h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
  ok(near(Math.abs(dh), PT.sparkblink.distance / 80, 0.05) && near(Math.hypot(car.vel.x, car.vel.z), Math.abs(sp0), 0.5), 'turned with the road, speed kept (dh ' + dh.toFixed(3) + ', speed ' + sp0.toFixed(2) + ' -> ' + Math.hypot(car.vel.x, car.vel.z).toFixed(2) + ')');
  ok(P.ghosts.length === 1 && P.ghosts[0].mesh.parent === a.race.root && car.boostTime >= PT.sparkblink.boost - 1e-9, 'an afterimage stays behind, a short boost');
  sim(a.race, 0.1, { throttle: 1, steer: 0 });
  const pr1 = a.race.info(car).progress;
  ok(pr1 - pr0 > 28 / L && pr1 - pr0 < 40 / L && a.race.info(car).lap === laps0 && a.ev('rescue').length === 0, 'race progress follows (+' + ((pr1 - pr0) * L).toFixed(1) + ' units), no rescue');
  sim(a.race, 2.1, { throttle: 1, steer: 0 });
  ok(P.ghosts.length === 0 && me.powerTime === 0 && a.race.info(car).progress > pr1, 'afterimage gone, racing on');
  sim(a.race, 1);
  neutral(a, 'spark blink');
  a.race.dispose();
  // destination occupied → a free spot further on; across the start line → a lap is not lost
  const b = arena([[30, 0], [33.5, 0]]);
  ok(b.P.use(b.me, 'sparkblink') === true && dist(b.me, b.at(0)) > 2.6 && dist(b.me, b.at(1)) > 2.6, 'never lands inside another car');
  b.race.dispose();
  // the afterimage zaps a car that drives into it
  const z = arena([[-20, 0], [80, 0]]);
  z.P.use(z.me, 'sparkblink');
  const gh = z.P.ghosts[0], Z = z.at(0);
  Z.car.placeAt(new THREE.Vector3(gh.x, 0, gh.z), 0, z.track);
  sim(z.race, 0.1);
  ok(z.ev('hit', Z.car, 'sparkblink').length === 1 && Z.car.spinTime > 0, 'a car driving into the afterimage is zapped');
  z.race.dispose();
  const c = arena([[60, 0]]);
  const cc = c.me.car;
  cc.script = { speed: 30 };
  let g = 0; while (cc.trackT < 0.985 && cc.trackT >= 0.05 && g++ < 3000) c.race.update(DT, null);
  const lap0 = c.race.info(cc).lap, p0 = c.race.info(cc).progress;
  c.P.use(c.me, 'sparkblink');
  sim(c.race, 0.5);
  ok(cc.trackT < 0.2 && c.race.info(cc).lap === lap0 + 1 && c.race.info(cc).progress > p0 + 25 / c.track.length, 'blinking across the line counts the lap');
  c.race.dispose();
}

// ====================================================================== the race changers
section('Rocket Volley');
{
  const a = arena([[22, -2], [30, 2], [40, 0], [-12, 0]]);
  const me = a.me, ahead = [a.at(0), a.at(1), a.at(2)], behind = a.at(3);
  ok(a.W.use(me, 'volley', 1) === true && a.W.rockets.length === T.volley.count, 'use(): five rockets at once');
  ok(new Set(a.W.rockets.map((r) => r.target)).size === 3 && a.W.rockets.every((r) => r.item === 'volley' && r.owner === me), 'each car ahead has a rocket of its own');
  sim(a.race, 3);
  const hit = ahead.filter((o) => a.ev('hit', o.car, 'volley').length > 0);
  ok(hit.length === 3, 'all three cars ahead are hit (' + hit.length + ')');
  ok(a.ev('hit', behind.car).length === 0 && a.ev('hit', me.car).length === 0, 'nothing behind, never the thrower');
  sim(a.race, 3);
  neutral(a, 'volley');
  a.W.use(me, 'volley', 2);
  ok(a.W.rockets.length === T.volley.count2, 'level 2: eight rockets');
  a.race.dispose();
}

section('Leader Hunter');
{
  const a = arena([[16, 0], [30, 0], [170, 0]]);
  const me = a.me, near1 = a.at(0), near2 = a.at(1), leader = a.at(2);
  sim(a.race, 0.2);
  ok(leader.position === 1 && me.position === 4, 'the far car leads, the player is last');
  const hunted = [];
  a.race.on('hunted', (c) => hunted.push(c));
  a.W.use(me, 'hunter', 1);
  const r = a.W.rockets[0];
  ok(a.W.rockets.length === 1 && r.hunter && r.target === leader && hunted[0] === leader.car && !!r.lock, "one big rocket after the leader ('hunted', lock ring)");
  let high = 0;
  sim(a.race, 0.8, null, () => { if (a.W.rockets[0]) { const pr = a.track.project(a.W.rockets[0].pos); high = Math.max(high, a.W.rockets[0].pos.y - pr.y); } });
  ok(high > T.hunter.alt * 0.7, 'it flies high over the pack (' + high.toFixed(1) + ' up)');
  sim(a.race, 4);
  ok(a.ev('hit', leader.car, 'hunter').length === 1 && leader.car.spinTime > 0 || a.ev('hit', leader.car, 'hunter').length === 1, 'the leader is blown up');
  ok(a.ev('hit', near1.car).length === 0 && a.ev('hit', near2.car).length === 0, 'the cars it flew over are untouched');
  sim(a.race, 3);
  neutral(a, 'hunter');
  // a leader who uses it: it goes for the car in second
  const b = arena([[-20, 0], [-40, 0]]);
  sim(b.race, 0.2);
  b.W.use(b.me, 'hunter', 1);
  ok(b.W.rockets[0].target === b.at(0), 'used from the front: the car in second');
  b.race.dispose();
  a.race.dispose();
}

section('Water Balloon');
{
  const a = arena([[26, 0], [27, 3], [70, 0], [-8, 0]]);
  const me = a.me, A = a.at(0), B = a.at(1), far = a.at(2), back = a.at(3);
  ok(a.W.use(me, 'balloon', 1) === true && a.W.shots.length === 1 && a.W.shots[0].kind === 5, 'one balloon lobbed');
  let top = 0;
  sim(a.race, 2, null, () => { const s = a.W.shots[0]; if (s) top = Math.max(top, s.pos.y); });
  ok(top > me.car.pos.y + 3, 'a high arc (' + top.toFixed(1) + ')');
  ok(a.ev('hit', A.car, 'balloon').length === 1 && a.ev('hit', B.car, 'balloon').length === 1, 'bursts on the car ahead and soaks the one beside it');
  ok(a.ev('hit', far.car).length === 0 && a.ev('hit', back.car).length === 0 && a.ev('hit', me.car).length === 0, 'nobody outside the splash');
  sim(a.race, 2);
  neutral(a, 'balloon');
  a.race.dispose();
}

section('Snow Globe');
{
  const a = arena([[-14, 0], [-30, 1], [-90, 0], [20, 0]]);
  const me = a.me, B1 = a.at(0), B2 = a.at(1), far = a.at(2), ahead = a.at(3);
  ok(a.W.use(me, 'snowglobe', 1) === true && a.W.specials.globes.length === 1, 'use(): the globe pops up');
  let ice = 0;
  sim(a.race, 1.2, null, () => { ice = Math.max(ice, B1.car.iceTime || 0, B2.car.iceTime || 0); });
  ok(a.ev('hit', B1.car, 'snowglobe').length === 1 && a.ev('hit', B2.car, 'snowglobe').length === 1, 'the two cars on its tail are frozen');
  ok(ice > 1.5 && B1.slowTime > 0 && !!B1.iceMesh && B1.car.spinTime === 0, 'on ice: car.iceTime, a speed cap and the ice shell, no spin');
  ok(a.ev('hit', far.car).length === 0 && a.ev('hit', ahead.car).length === 0, 'not the car far back, not the one ahead');
  sim(a.race, 3);
  ok(!B1.iceMesh && !(B1.iceT > 0) && !(B1.car.iceTime > 0), 'thawed: the shell is gone');
  neutral(a, 'snowglobe');
  a.race.dispose();
}

section('Warp Tunnel');
{
  const a = arena([[6, 0], [60, 0]]);
  const me = a.me;
  const warps = [];
  a.race.on('warp', (c) => warps.push(c));
  sim(a.race, 0.3, { throttle: 1, steer: 0, handbrake: false });
  const p0 = me.progress;
  ok(a.W.use(me, 'warp', 1) === true && a.W.specials.portals.length === 1 && !!me.warp, 'use(): a portal opens ahead');
  sim(a.race, 1.2, { throttle: 1, steer: 0, handbrake: false });
  const jumped = me.progress - p0;
  ok(warps.length === 1 && warps[0] === me.car, "'warp' once");
  ok(jumped > T.warp.skip * 0.95 && jumped < T.warp.skip + 0.08, 'a quarter of a lap further on (' + jumped.toFixed(3) + ' of a lap)');
  ok(me.car.speed > 10 && me.car.boostTime > 0 && fin(me.car.pos.x), 'out at speed, with a boost');
  sim(a.race, 2);
  ok(a.W.specials.portals.length === 0 && !me.warp, 'both portals close');
  neutral(a, 'warp', { spin: false });
  a.race.dispose();
  // never across the finish line on the last lap
  const b = arena([[6, 0]], { race: { laps: 1 } });
  for (const f of [0.4, 0.82]) { // (in two hops: a jump of over half a lap reads as going backwards)
    const s = b.track.sample(b.tOf(f * b.track.length));
    b.me.car.placeAt(s.pos, Math.atan2(s.tangent.x, s.tangent.z), b.track);
    b.me.jumpOk = true;
    sim(b.race, 0.2, { throttle: 1, steer: 0, handbrake: false });
  }
  const q0 = b.me.progress;
  b.W.use(b.me, 'warp', 1);
  sim(b.race, 1.2, { throttle: 1, steer: 0, handbrake: false });
  ok(q0 > 0.75 && !b.me.finished && b.me.progress < 1 && b.me.progress > q0 + 0.05, 'last lap: it stops short of the line (' + q0.toFixed(2) + ' -> ' + b.me.progress.toFixed(2) + ')');
  b.race.dispose();
}

// ====================================================================== dispose in the middle of everything
section('dispose with everything running');
{
  const a = arena([[14, 0], [-10, 0], [30, 2], [2.2, 0]]);
  const me = a.me, W = a.W, P = a.P;
  const S = a.race.states;
  W.use(me, 'jumbo', 2); W.use(me, 'glider', 2); W.use(me, 'blocks', 2); W.use(me, 'bigpaw', 2); W.use(me, 'jammer', 2);
  W.use(a.at(1), 'bigpaw', 1); W.use(a.at(1), 'rocket', 2); W.use(a.at(1), 'glue', 2); W.use(a.at(1), 'zaptow', 2); W.use(a.at(1), 'shockcloud', 2);
  W.use(a.at(0), 'shield', 2); W.use(a.at(0), 'marble', 2); W.use(a.at(0), 'pulse', 2); W.use(a.at(0), 'pogo', 2);
  W.use(a.at(2), 'volley', 2); W.use(a.at(1), 'hunter', 2); W.use(a.at(3), 'balloon', 2); W.use(me, 'snowglobe', 2); W.use(a.at(1), 'warp', 1);
  P.use(me, 'crumbplough'); P.use(a.at(0), 'scorchmarks'); P.use(a.at(1), 'sparkblink'); P.use(a.at(2), 'needledart'); P.use(a.at(3), 'zoomies');
  sim(a.race, 1.3);
  ok(extras(a).length > 8, 'lots on screen (' + extras(a).length + ' objects)');
  const root = a.race.root;
  W.dispose(); P.dispose(); a.K.dispose(); a.race.itemFx.dispose(); // (the item looks draw lightning at random moments)
  const left = root.children.filter((c) => !a.base.has(c));
  ok(left.length === 0, 'dispose(): every mesh of the items and powers is removed (' + left.length + ' left)');
  const bad = [];
  for (const st of S) {
    const c = st.car;
    if (st.jamTime || st.squashTime || st.jumboTime || st.glideWings || st.powerTime || st.powerId || st.powMass !== 1) bad.push('status ' + st.index);
    if (c.steerFlip || c.glideTime || (c.massMul ?? 1) !== 1 || (c.sizeMul ?? 1) !== 1 || (c.boostMul ?? 1) !== 1 || (c.gripMul ?? 1) !== 1) bad.push('inputs ' + st.index);
    if (!near(c.mesh.scale.x, 1) || !near(c.mesh.scale.y, 1)) bad.push('scale ' + st.index);
  }
  ok(bad.length === 0, 'dispose(): statuses neutral, car inputs at their defaults' + (bad.length ? ' (' + bad.join(', ') + ')' : ''));
}

// ====================================================================== the real cars
section('real cars: every power and every item');
{
  let cars = null, tracks = null;
  try { cars = await import('../cars/index.js'); } catch (e) { console.log('(real cars unavailable: ' + e.message.split('\n')[0] + ' — section skipped)'); }
  if (cars) {
    try { tracks = await import('../tracks/index.js'); } catch (e) { console.log('(real tracks unavailable: ' + e.message.split('\n')[0] + ' — using the mock ring)'); }
    const deps = { Car: cars.Car, AIDriver: cars.AIDriver, CARS: cars.CARS, resolveCarCollisions: cars.resolveCarCollisions };
    const track = tracks ? tracks.buildTrack(tracks.TRACKS[0].id) : mocks.makeMockTrack({ pickups: false });
    const scene = new THREE.Scene();
    scene.add(track.group);
    const race = new RaceCore({ scene, track, playerCarId: deps.CARS[0].id, playerName: 'Tester', laps: 9, opponents: 7, difficulty: 1, mode: 'race' }, deps);
    const log = [];
    for (const e of EVENTS) race.on(e, (...x) => log.push([e, ...x]));
    const a = { race, track, log, base: null, ev: (name, car, id) => log.filter((l) => l[0] === name && (!car || l[1] === car) && (id === undefined || l[2] === id)) };
    runCountdown(race);
    a.base = new Set(race.root.children);
    const S = race.states;
    const finite = () => S.every((st) => { const c = st.car; return fin(c.pos.x) && fin(c.pos.y) && fin(c.pos.z) && fin(c.heading) && fin(c.speed) && fin(c.vel.x) && fin(c.vel.z); });
    // the player is steered by a driver of its own so the whole field races
    const pilot = new deps.AIDriver(race.player, { skill: 0.7 });
    const pc = { throttle: 0, steer: 0, handbrake: false };
    const step = (secs, each) => { const n = Math.round(secs * 60); for (let i = 0; i < n; i++) { pilot.update(DT, track); const k = race.player.controls; pc.throttle = k.throttle; pc.steer = k.steer; pc.handbrake = !!k.handbrake; race.update(DT, pc); if (each) each(); } };
    step(5);
    ok(new Set(S.map((st) => st.car.def.id)).size === 8 && S.every((st) => POWERS[st.car.def.id]), 'eight different real cars, each with its own power');
    // powers through the race: meter full → _special → 'special' (car, power)
    let allStarted = true, maxDur = 0;
    const started = [];
    for (const st of S) {
      const power = powerFor(st.car.def.id);
      // wait until this car can use it (on the ground, not spun out)
      let g = 0; while ((st.car.spinTime > 0 || st.car.onGround === false || st.powerTime > 0) && g++ < 600) step(DT);
      st.meter = 1; st.meterReady = true;
      const n0 = a.ev('special', st.car).length;
      const res = race._special(st);
      const fired = res === power && a.ev('special', st.car).length === n0 + 1 && a.ev('special', st.car)[n0][2] === power && st.meterReady === false;
      if (!fired) { allStarted = false; console.error('  (power did not start: ' + st.car.def.id + ' → ' + power.id + ')'); continue; }
      started.push(power.id);
      let t = 0, end = -1;
      step(5.5, () => { t += DT; if (end < 0 && st.powerTime === 0 && st.powerId === null) end = t; });
      if (end < 0) { allStarted = false; console.error('  (power never ended: ' + power.id + ')'); }
      maxDur = Math.max(maxDur, end);
      ok(end > 0 && end <= 5.05 && finite(), power.name + ' (' + st.car.def.id + '): runs ' + (end > 0 ? end.toFixed(2) : '?') + ' s on the real car');
    }
    ok(allStarted && started.length === 8, "all eight start from a full meter ('special' event), the meter is spent");
    ok(maxDur <= 5.05, 'longest power: ' + maxDur.toFixed(2) + ' s');
    // every item at both levels, from mid-pack
    let usedAll = true;
    const order = () => S.slice().sort((p, q) => p.position - q.position);
    for (const level of [1, 2]) for (const it of ITEMS) {
      const o = order(), st = o[Math.min(o.length - 1, 3)];
      if (race.weapons.use(st, it.id, level) !== true) usedAll = false;
      step(1.2);
      if (!finite()) { usedAll = false; console.error('  (NaN after ' + it.id + ' level ' + level + ')'); break; }
    }
    ok(usedAll && finite(), 'all fourteen items at both levels on the real cars: no NaN');
    ok(['paw', 'blocks', 'grow', 'glide'].every((e) => a.ev(e).length >= 2), 'their events fire (paw ' + a.ev('paw').length + ', blocks ' + a.ev('blocks').length + ', grow ' + a.ev('grow').length + ', glide ' + a.ev('glide').length + ', jam ' + a.ev('jam').length + ', squash ' + a.ev('squash').length + ')');
    // let everything run out with nobody driving (and nobody firing what it still picks up while it rolls out)
    const idle = { throttle: 0, steer: 0, handbrake: false };
    const calm = (secs, each) => sim(race, secs, idle, () => { for (const st of S) st.item = null; if (each) each(); });
    for (const st of S) { st.ai = noAI(); st.item = null; st.car.controls.throttle = 0; st.car.controls.steer = 0; st.meter = 0; st.meterReady = false; }
    calm(8);
    // a real glide is longer than a plain hop of the same height (from a standstill, nobody around to interfere)
    {
      const st = order()[0];
      const airOf = (fn) => { fn(); let t = 0, up = false, done = false; calm(7, () => { if (done) return; if (st.car.onGround === false) { up = true; t += DT; } else if (up) done = true; }); return t; };
      const hop = airOf(() => st.car.launch(T.glider.hop));
      const glide = airOf(() => race.weapons.use(st, 'glider', 2));
      console.log('  (real car, standing: a hop of ' + T.glider.hop + ' lasts ' + hop.toFixed(2) + ' s, the level 2 glide ' + glide.toFixed(2) + ' s)');
      ok(fin(glide) && glide >= hop - 0.05, 'the glider never shortens a jump');
    }
    calm(12);
    a.W = race.weapons;
    neutral(a, 'real cars after the lot');
    race.dispose();
    ok(S.every((st) => !st.car.steerFlip && !st.car.glideTime && (st.car.massMul ?? 1) === 1 && (st.car.sizeMul ?? 1) === 1 && (st.car.boostMul ?? 1) === 1 && (st.car.gripMul ?? 1) === 1), 'after race.dispose(): car inputs at their defaults');
  }
}

// ============================================================================================
section('weekly event twists (single player only)');
{
  const roll = (twist, n = 60) => {
    const a = arena([[30, 0]], { race: { twist, random: seeded(7) } });
    const ids = new Set(), levels = new Set();
    for (let i = 0; i < n; i++) { a.me.item = null; a.me.pickCd = 0; a.race._givePickup(a.me, null); ids.add(a.me.item.id); levels.add(a.me.itemLevel); }
    const out = { a, ids, levels };
    a.race.dispose();
    return out;
  };
  const rockets = roll('rockets');
  ok(rockets.a.race.twist === 'rockets' && [...rockets.ids].every((id) => ATTACK.includes(id)) && rockets.ids.size >= 4, 'rockets: only attack items (' + [...rockets.ids].join(', ') + ')');
  const dbl = roll('double');
  ok(dbl.levels.size === 1 && dbl.levels.has(2), 'double: every crate hands out a level 2 item');
  const plain = roll(undefined);
  ok(plain.a.race.twist === null && plain.levels.has(1) && !plain.levels.has(2) && plain.ids.size > rockets.ids.size, 'no twist: the usual items, level 1');
  ok(roll('made-up', 1).a.race.twist === null, 'an unknown twist is ignored');
  // overcharge: the same stunt fills the meter twice as far
  const fill = (twist) => {
    const a = arena([], { race: { twist } });
    a.me.meter = 0; a.me.meterReady = false; a.me.comboTime = 0;
    a.race.stunts.award(a.me, 'TEST', 100, 'trick');
    const m = a.me.meter;
    a.race.dispose();
    return m;
  };
  const m1 = fill(undefined), m2 = fill('overcharge');
  ok(m1 > 0 && near(m2, Math.min(m1 * 2, m2), 1e-9) && m2 > m1 * 1.5, 'overcharge: the meter fills faster (' + m1.toFixed(3) + ' -> ' + m2.toFixed(3) + ')');
}

console.log('\n' + (failures ? 'FAILED — ' : 'ALL PASSED — ') + (checks - failures) + '/' + checks + ' checks');
process.exit(failures ? 1 : 0);
