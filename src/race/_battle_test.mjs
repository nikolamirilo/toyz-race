// node src/race/_battle_test.mjs — Battery battle (mode 'battle'): the rules on the real cars and arenas, bot battles
// to the end on every arena, and a host with two clients over a fake network (latency, jitter, lost packets).
import * as THREE from 'three';
import { Race } from './index.js';
import { BATTLE } from './battle.js';
import { BattleDriver } from './battle-ai.js';
import { buildTrack, ARENAS, TRACKS, isArena } from '../tracks/index.js';

const DT = 1 / 60;
let failures = 0, checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) { failures++; console.error('  FAIL: ' + msg); }
  return !!cond;
}
function section(name) { console.log('\n# ' + name); }
const fin = (n) => typeof n === 'number' && Number.isFinite(n);
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a battle with nobody driving: the cars sit on the grid, the test moves them and lands the hits */
function make(opts = {}) {
  const scene = new THREE.Scene();
  const track = buildTrack(opts.arena || 'arena-table');
  scene.add(track.group);
  const race = new Race({ scene, track, playerCarId: 'brassknuckle', playerName: 'Me', opponents: opts.opponents ?? 3, difficulty: 1, mode: opts.mode || 'battle', random: rng(opts.seed || 5), ...(opts.extra || {}) });
  const ev = {};
  for (const n of ['battery', 'batteryDrop', 'batteryGrab', 'eliminated', 'finish', 'battleOver', 'battleWarn', 'raceOver', 'lap', 'hit', 'wrongWay']) {
    race.on(n, (...a) => { (ev[n] || (ev[n] = [])).push(a); });
  }
  if (!opts.drive) for (const st of race.states) { st.ai = null; } // nobody steers: see idle()
  return { race, track, scene, ev };
}
/** step with every car parked (no drivers, no input) */
function idle(g, seconds) {
  const { race } = g;
  for (let t = 0; t < seconds; t += DT) {
    for (const st of race.states) { if (!st.eliminated) { st.car.vel.set(0, 0, 0); st.car.speed = 0; } st.item = null; st.meter = 0; }
    race.update(DT, { throttle: 0, steer: 0, handbrake: true, fire: false });
  }
}
function go(g) { let n = 0; while (g.race.state === 'countdown' && n++ < 600) idle(g, DT); }
/** land a plain item hit on `st` from `by` */
const hit = (g, st, by) => g.race._hit(st, 'rocket', 1, 6, 0, 0, 0, by || null);
/** put a car somewhere on the floor, away from the others */
function park(g, st, t, lateral = 0) {
  const s = g.track.sample(t);
  const rx = s.tangent.z, rz = -s.tangent.x;
  st.car.placeAt(new THREE.Vector3(s.pos.x + rx * lateral, s.pos.y, s.pos.z + rz * lateral), Math.atan2(s.tangent.x, s.tangent.z), null);
  st.car.frozen = false;
}

// ------------------------------------------------------------------------------------------------ 1. the arenas
section('arenas');
{
  ok(ARENAS.length === 3 && ARENAS.every((a) => isArena(a.id)), 'three arenas, known as arenas');
  ok(TRACKS.length === 10 && TRACKS.every((t) => !isArena(t.id)), 'the ten tracks are not arenas');
  for (const a of ARENAS) {
    const track = buildTrack(a.id);
    ok(track.arena && fin(track.length) && track.length > 100, a.id + ': builds as an arena');
    const grid = track.startGrid;
    ok(grid.length >= 12, a.id + ': 12 grid slots');
    let onFloor = 0, apart = Infinity;
    for (let i = 0; i < 12; i++) {
      const pr = track.project(grid[i].pos);
      if (Math.abs(pr.lateral) < pr.halfWidth - 1.5) onFloor++;
      for (let k = 0; k < i; k++) apart = Math.min(apart, grid[i].pos.distanceTo(grid[k].pos));
    }
    ok(onFloor === 12, a.id + ': every grid slot is on the floor');
    ok(apart > 6, a.id + ': the cars start apart (' + apart.toFixed(1) + ')');
    ok(Array.isArray(track.minimap) && track.minimap.length > 8, a.id + ': has a minimap outline');
    track.dispose();
  }
}

// ------------------------------------------------------------------------------------------------ 2. setup
section('setup');
{
  const g = make({ opponents: 7 });
  const { race } = g;
  ok(race.mode === 'battle' && !!race.battle, 'the race is a battle');
  ok(race.cars.length === 8, '8 cars');
  ok(race.states.every((st) => st.batteries === BATTLE.start && st.zaps === 0), 'three batteries each, no hits yet');
  const i = race.info(race.player);
  ok(i.batteries === 3 && Math.abs(i.battleLeft - BATTLE.time) < 0.01, 'info: batteries and the whole clock during the countdown');
  go(g);
  ok(race.state === 'racing', 'countdown ends');
  idle(g, 3);
  ok(!g.ev.lap && !g.ev.wrongWay, 'no laps and no wrong-way in an arena');
  ok(Math.abs(race.info(race.player).battleLeft - (BATTLE.time - race.time)) < 0.05, 'the clock runs');
  // a battle on a normal track is a plain race
  const r = make({ arena: 'garden', mode: 'battle' });
  ok(r.race.mode === 'race' && !r.race.battle, 'mode battle on a track without an arena falls back to a race');
  ok(r.race.info(r.race.player).batteries == null, '... and its info has no batteries');
}

// ------------------------------------------------------------------------------------------------ 3. hits, drops, grabs
section('a hit knocks a battery loose');
{
  const g = make();
  const { race, ev } = g;
  go(g);
  const [me, a, b, c] = race.states;
  park(g, me, 0.05); park(g, a, 0.3); park(g, b, 0.55); park(g, c, 0.8);
  idle(g, 0.2);
  ok(hit(g, a, me) === 1, 'the hit lands');
  ok(a.batteries === 2 && me.zaps === 1, 'victim 3 -> 2, attacker credited');
  ok(race.battle.loose.length === 1 && ev.batteryDrop.length === 1, 'one loose battery on the floor');
  const last = ev.battery[ev.battery.length - 1];
  ok(last[0] === a.car && last[1] === 2 && last[2] === -1 && last[3] === me.car, "event 'battery': car, count, -1, attacker");
  ok(a.hitImmune >= BATTLE.immune - 0.01, 'the victim can not be hit for a moment');
  ok(hit(g, a, me) === 0 && a.batteries === 2, 'a second hit at once does nothing');
  // the loose battery stops on the floor
  const bat = race.battle.loose[0];
  idle(g, 0.5);
  const pr = g.track.project(new THREE.Vector3(bat.x, 0, bat.z));
  ok(Math.abs(pr.lateral) <= pr.halfWidth - 1, 'the loose battery stays on the floor');
  ok(a.batteries === 2 && race.battle.loose.length === 1, 'not taken during the grab delay / by nobody near');

  // its owner drives over it early: nothing; another car: takes it
  idle(g, 0.4);
  a.car.pos.set(bat.x, bat.y, bat.z);
  idle(g, 0.3);
  ok(a.batteries === 2 && race.battle.loose.length === 1, 'the car that lost it can not take it straight back');
  park(g, a, 0.3);
  b.car.pos.set(bat.x, bat.y, bat.z);
  idle(g, 0.1);
  ok(b.batteries === 4 && b.grabs === 1 && race.battle.loose.length === 0, 'another car takes it: 3 -> 4');
  const grab = ev.batteryGrab[ev.batteryGrab.length - 1];
  ok(grab[0] === bat.id && grab[1] === b.car, "event 'batteryGrab': id, car");
  park(g, b, 0.55);

  // the owner can take its own back once the own-delay passed
  idle(g, BATTLE.immune + 0.2);
  hit(g, c, me);
  const bat2 = race.battle.loose[0];
  idle(g, BATTLE.ownDelay + 0.3);
  c.car.pos.set(bat2.x, bat2.y, bat2.z);
  idle(g, 0.1);
  ok(c.batteries === 3, 'after a while the owner can pick its own battery up again');
  park(g, c, 0.8);

  // the cap
  b.batteries = BATTLE.max;
  idle(g, BATTLE.immune + 0.2);
  hit(g, a, me);
  const bat3 = race.battle.loose[0];
  idle(g, BATTLE.grabDelay + 0.2);
  b.car.pos.set(bat3.x, bat3.y, bat3.z);
  idle(g, 0.2);
  ok(b.batteries === BATTLE.max && race.battle.loose.length === 1, 'a car with ' + BATTLE.max + ' takes no more');
  park(g, b, 0.55);
  // ... and a battery nobody takes goes away
  const before = ev.batteryGrab.length;
  idle(g, BATTLE.life);
  ok(race.battle.loose.length === 0, 'a battery left lying disappears after ' + BATTLE.life + ' s');
  const gone = ev.batteryGrab[ev.batteryGrab.length - 1];
  ok(ev.batteryGrab.length === before + 1 && gone[0] === bat3.id && gone[1] == null, "event 'batteryGrab' with no car");
  // a shield takes the hit, not a battery
  idle(g, BATTLE.immune);
  c.shieldTime = 5;
  ok(hit(g, c, me) === 2 && c.batteries === 3 && c.shieldTime === 0, 'a shield takes the hit: no battery lost');
}

// ------------------------------------------------------------------------------------------------ 4. knock-outs and the end
section('knock-outs, last car running');
{
  const g = make();
  const { race, ev } = g;
  go(g);
  const [me, a, b, c] = race.states;
  park(g, me, 0.05); park(g, a, 0.3); park(g, b, 0.55); park(g, c, 0.8);
  const drain = (st, by) => { while (!st.eliminated) { st.hitImmune = 0; hit(g, st, by); } };
  drain(a, me);
  ok(a.eliminated && a.batteries === 0 && a.car.mesh.visible === false, 'no batteries left: out, off the floor');
  ok(ev.eliminated.length === 1 && ev.eliminated[0][0] === a.car, "event 'eliminated'");
  ok(a.elimPos === 4, 'first out is placed last (4th of 4)');
  ok(me.zaps === 3, 'three hits credited');
  ok(race.state === 'racing' && !race.battle.over, 'the battle goes on');
  drain(b, c);
  ok(b.elimPos === 3 && !race.battle.over, 'second out is 3rd');
  // ranking while it runs: batteries, then hits landed
  idle(g, 0.1);
  ok(me.position === 1 && c.position === 2, 'equal batteries: the car with more hits leads (' + me.position + ',' + c.position + ')');
  c.batteries = 4;
  idle(g, 0.05);
  ok(c.position === 1 && me.position === 2, 'more batteries leads');
  ok(a.position === 4 && b.position === 3, 'knocked-out cars keep their places');
  drain(c, me);
  ok(race.battle.over && race.battle.reason === 'last', 'one car left: the battle is over');
  ok(ev.battleOver.length === 1 && ev.battleOver[0][0] === 'last' && ev.battleOver[0][1] === me.car, "event 'battleOver': last, the winner");
  const mine = ev.finish.find((f) => f[0] === me.car);
  ok(mine && mine[1] === 1, "the winner's 'finish' says 1st");
  idle(g, 6);
  ok(ev.raceOver && ev.raceOver.length === 1, 'raceOver fires once');
  const table = ev.raceOver[0][0];
  ok(table.map((e) => e.index).join() === [me, c, b, a].map((s) => s.index).join(), 'final table: winner, then the knocked-out cars, last out first');
  ok(table[0].batteries === 3 && table[0].zaps === 7 && table[3].batteries === 0, 'the table carries batteries and hits (' + table[0].zaps + ')');
  ok(table.every((e, i) => e.position === i + 1), 'positions 1..4');
}

section('the player is knocked out (single player)');
{
  const g = make();
  const { race, ev } = g;
  go(g);
  const [me, a] = race.states;
  park(g, me, 0.05); park(g, a, 0.3);
  while (!me.eliminated) { me.hitImmune = 0; hit(g, me, a); }
  ok(race.battle.over && race.battle.reason === 'out', 'the battle ends when the player is out');
  const mine = ev.finish.find((f) => f[0] === me.car);
  ok(mine && mine[1] === 4, 'the player is placed last');
  idle(g, 6);
  const table = ev.raceOver[0][0];
  ok(table[0].index === a.index && table[3].isPlayer && table[3].eliminated, 'table: the attacker first (most hits), the player last and out');
}

section('the clock: warnings, sudden death, time up');
{
  const g = make();
  const { race, ev } = g;
  go(g);
  const [me, a, b, c] = race.states;
  park(g, me, 0.05); park(g, a, 0.3); park(g, b, 0.55); park(g, c, 0.8);
  ok(!race.battle.sudden, 'no sudden death at the start');
  race.time = BATTLE.time - BATTLE.sudden - 0.5;
  idle(g, 1);
  ok(race.battle.sudden, 'sudden death in the last ' + BATTLE.sudden + ' s');
  ok(ev.battleWarn && ev.battleWarn[0][0] === 60, "event 'battleWarn' 60");
  const drops = (ev.batteryDrop || []).length;
  hit(g, a, me);
  ok(a.batteries === 2 && (ev.batteryDrop || []).length === drops && race.battle.loose.length === 0, 'sudden death: the battery is gone, nothing to pick up');
  b.batteries = 5; c.batteries = 1;
  race.time = BATTLE.time - 11;
  idle(g, 11.2);
  ok(race.battle.over && race.battle.reason === 'time', 'time up ends the battle');
  ok(ev.battleWarn.map((w) => w[0]).join() === '60,30,10,5,4,3,2,1', 'warnings: ' + ev.battleWarn.map((w) => w[0]).join());
  ok(ev.battleOver[0][1] === b.car, 'the car with the most batteries wins');
  idle(g, 6);
  const table = ev.raceOver[0][0];
  ok(table.map((e) => e.index).join() === [b, me, a, c].map((s) => s.index).join(), 'table by batteries, then hits: ' + table.map((e) => e.name + ':' + e.batteries).join(' '));
  ok(table.every((e) => e.finished && !e.eliminated), 'nobody is out, everybody is placed');
  const n = ev.battery.length;
  ok(hit(g, c, me) === 0 && ev.battery.length === n && c.batteries === 1, 'nothing lands after the bell');
}

// ------------------------------------------------------------------------------------------------ 5. targeting without laps
section('who is ahead and who is behind, without a road');
{
  const g = make();
  const { race } = g;
  go(g);
  const [me, a, b] = race.states;
  me.car.pos.set(0, me.car.pos.y, 0); me.car.heading = 0; // nose along +z
  a.car.pos.set(1, me.car.pos.y, 20);  // in front
  b.car.pos.set(-1, me.car.pos.y, -15); // behind
  const fa = race.gapAhead(me, a), fb = race.gapAhead(me, b);
  ok(fa < 0.49 && fb >= 0.5, 'gapAhead: in front is near, behind is far (' + fa.toFixed(3) + ', ' + fb.toFixed(3) + ')');
  ok(race.gapBehind(me, b) < 0.49 && race.gapBehind(me, a) >= 0.5, 'gapBehind: the other way round');
  a.car.pos.set(1, me.car.pos.y, 8);
  ok(race.gapAhead(me, a) < fa, 'nearer in front is a smaller gap');
  ok(race._targetAhead(me, 0.5) === a, 'the target ahead is the car in front');
}

// ------------------------------------------------------------------------------------------------ 6. bots to the end
section('bot battles to the end, every arena');
for (const a of ARENAS) {
  const scene = new THREE.Scene();
  const track = buildTrack(a.id);
  scene.add(track.group);
  const race = new Race({ scene, track, playerCarId: 'brassknuckle', playerName: 'Me', opponents: 7, difficulty: 2, mode: 'battle', autopilot: true, random: rng(977) });
  const n = { hit: 0, drop: 0, grab: 0, out: 0, lap: 0 };
  let over = null, why = null, nan = 0, off = 0, most = 0, least = 9;
  race.on('hit', () => n.hit++);
  race.on('batteryDrop', () => n.drop++);
  race.on('batteryGrab', (id, car) => { if (car) n.grab++; });
  race.on('eliminated', () => n.out++);
  race.on('lap', () => n.lap++);
  race.on('battleOver', (r) => { why = r; });
  race.on('raceOver', (st) => { over = st; });
  for (let i = 0; !over && i < 60 * 240; i++) {
    race.update(DT, null);
    if (i % 10) continue;
    let total = 0;
    for (const st of race.states) {
      const c = st.car;
      if (!fin(c.pos.x + c.pos.y + c.pos.z + c.heading + c.speed)) nan++;
      if (st.eliminated) continue;
      total += st.batteries;
      most = Math.max(most, st.batteries); least = Math.min(least, st.batteries);
      const pr = track.project(c.pos);
      if (Math.abs(pr.lateral) - pr.halfWidth > 1.5) off++;
    }
    if (total + race.battle.loose.length > 8 * BATTLE.start) nan++; // batteries are never made, only moved
  }
  ok(!!over, a.id + ': ends (' + why + ' at ' + race.time.toFixed(0) + ' s)');
  ok(race.time <= BATTLE.time + 6, a.id + ': within the time limit');
  ok(nan === 0, a.id + ': no NaN, no battery made from nothing');
  ok(off === 0, a.id + ': no car leaves the floor');
  ok(n.lap === 0, a.id + ': no laps');
  ok(n.hit > 10 && n.drop > 5 && n.grab > 2, a.id + ': hits ' + n.hit + ', drops ' + n.drop + ', grabs ' + n.grab + ', out ' + n.out);
  ok(most <= BATTLE.max && least >= 1, a.id + ': running cars hold 1..' + BATTLE.max);
  if (over) {
    ok(over.length === 8 && over.every((e, i) => e.position === i + 1), a.id + ': 8 places');
    const run = over.filter((e) => !e.eliminated), out = over.filter((e) => e.eliminated);
    ok(over.indexOf(out[0] || over[7]) >= run.length - 0, a.id + ': running cars are placed before knocked-out ones');
    ok(run.every((e, i) => i === 0 || e.batteries <= run[i - 1].batteries), a.id + ': running cars in battery order');
  }
  race.dispose(); track.dispose();
}

// ------------------------------------------------------------------------------------------------ 7. multiplayer
section('multiplayer: a host and two clients, 80-160 ms, 3 % loss');
{
  const LAT = [0.08, 0.16], LOSS = 0.03;
  const rnd = rng(31);
  let T = 0;
  const queue = [];
  const sims = [];
  const add = (id, make) => {
    const scene = new THREE.Scene();
    const track = buildTrack('arena-shop');
    scene.add(track.group);
    const race = make(scene, track);
    const sim = { id, race, track, ev: {}, over: null, drv: null };
    for (const n of ['battery', 'eliminated', 'finish', 'battleWarn', 'lap']) race.on(n, (...a) => { (sim.ev[n] || (sim.ev[n] = [])).push(a); });
    race.on('raceOver', (st) => { sim.over = st; });
    race.on('net', (msg, toId) => {
      const text = JSON.stringify(msg);
      for (const to of id === 'H' ? (toId == null ? ['A', 'B'] : [toId]) : ['H']) {
        if (rnd() < LOSS) continue;
        queue.push({ due: T + LAT[0] + (LAT[1] - LAT[0]) * rnd(), from: id, to, text });
      }
    });
    sim.drv = new BattleDriver(race.player, { skill: 0.8, race });
    sims.push(sim);
    return sim;
  };
  const remotes = [{ id: 'A', name: 'Alice', carId: null }, { id: 'B', name: 'Bob', carId: null }];
  const host = add('H', (scene, track) => new Race({ scene, track, playerCarId: 'none', playerName: 'Hosty', laps: 3, opponents: 5, difficulty: 1, mode: 'battle', random: rng(8), net: { role: 'host', localId: 'H', remotes } }));
  const roster = JSON.parse(JSON.stringify(host.race.getRoster()));
  const cl = (id) => add(id, (scene, track) => new Race({ scene, track, playerCarId: 'x', playerName: id, laps: 3, opponents: roster.length - 1, mode: 'battle', random: rng(id.charCodeAt(0)), net: { role: 'client', localId: id, roster: JSON.parse(JSON.stringify(roster)) } }));
  const A = cl('A'), B = cl('B');
  ok(host.race.mode === 'battle' && A.race.mode === 'battle' && B.race.mode === 'battle', 'a battle on all three machines');
  ok(roster.length === 6, 'six cars: three humans, three bots');

  let mismatch = 0, samples = 0, nan = 0, firstOut = -1;
  const step = (s, dt) => {
    const race = s.race, pst = race._pst;
    let pc = { throttle: 0, steer: 0, handbrake: false, fire: false };
    if (pst && !pst.eliminated && race.state === 'racing') {
      s.drv.update(dt, s.track, race.cars);
      const c = race.player.controls;
      pc = { throttle: c.throttle, steer: c.steer, handbrake: c.handbrake, fire: !!s.drv.wantsToFire, special: !!s.drv.wantsSpecial };
    }
    race.update(dt, pc);
  };
  for (let f = 0; f < 60 * 230 && !(host.over && A.over && B.over); f++) {
    T += DT;
    queue.sort((x, y) => x.due - y.due);
    while (queue.length && queue[0].due <= T) { const m = queue.shift(); const s = sims.find((x) => x.id === m.to); s.race.netReceive(JSON.parse(m.text), m.from); }
    for (const s of sims) step(s, DT * (0.9 + 0.2 * rnd()));
    if (firstOut < 0 && host.ev.eliminated) firstOut = T;
    if (f % 30 === 0 && host.race.state === 'racing' && !host.race.battle.over) {
      for (const s of [A, B]) {
        for (let i = 0; i < roster.length; i++) {
          const h = host.race.states[i], c = s.race.states[i];
          samples++;
          if (h.batteries !== c.batteries || !!h.eliminated !== !!c.eliminated) mismatch++;
          if (!fin(c.car.pos.x + c.car.pos.z)) nan++;
        }
      }
    }
  }
  ok(!!host.over && !!A.over && !!B.over, 'the battle ends on all three machines (' + host.race.battle.reason + ' at ' + host.race.time.toFixed(0) + ' s)');
  ok(nan === 0, 'no NaN on the clients');
  ok(samples > 100 && mismatch / samples < 0.06, 'battery counts and knock-outs agree while it runs (' + mismatch + ' of ' + samples + ' samples differ, in flight)');
  ok((host.ev.battery || []).length > 6, 'batteries moved (' + (host.ev.battery || []).length + ' changes on the host)');
  ok((A.ev.battery || []).length > 3 && (B.ev.battery || []).length > 3, 'the clients heard about it');
  ok(!host.ev.lap && !A.ev.lap && !B.ev.lap, 'no laps anywhere');
  if (host.over && A.over && B.over) {
    const key = (t) => t.map((e) => e.index + ':' + e.batteries + ':' + (e.eliminated ? 'x' : 'o')).join(' ');
    ok(key(A.over) === key(host.over) && key(B.over) === key(host.over), 'the same final table everywhere');
    ok(host.over.every((e, i) => e.position === i + 1), 'positions 1..6');
    ok(A.over.filter((e) => e.isPlayer).length === 1 && A.over.find((e) => e.isPlayer).name === 'Alice', "each client knows its own row");
    const outH = (host.ev.eliminated || []).length;
    ok((A.ev.eliminated || []).length === outH && (B.ev.eliminated || []).length === outH, 'the same knock-outs everywhere (' + outH + ')');
  }
  // a client's loose batteries are the host's
  ok(A.race.battle.loose.length === host.race.battle.loose.length || Math.abs(A.race.battle.loose.length - host.race.battle.loose.length) <= 1, 'loose batteries match at the end');
}

console.log(failures ? `\nFAILED — ${failures} of ${checks} checks` : `\nALL PASSED — ${checks}/${checks} checks`);
process.exit(failures ? 1 : 0);
