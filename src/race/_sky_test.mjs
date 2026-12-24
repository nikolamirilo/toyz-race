// Sky Ramp (race/skyramp.js) on the real tracks: node src/race/_sky_test.mjs
// Full 3-lap races of eight AI cars: a ramp comes up on the last two laps, cars that hit it fly, land on the road
// and gain on the field; nothing breaks (no rescues, no NaN, everybody finishes).
import * as THREE from 'three';
import { RaceCore } from './race-core.js';
import { SKY } from './skyramp.js';

const cars = await import('../cars/index.js');
const tracks = await import('../tracks/index.js');
const deps = { Car: cars.Car, AIDriver: cars.AIDriver, CARS: cars.CARS, resolveCarCollisions: cars.resolveCarCollisions };
const DT = 1 / 60;
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.error('  FAIL ' + msg); } };

const ids = tracks.TRACKS.filter((t) => !t.arena).map((t) => t.id);
let launches = 0, gained = 0;
for (const id of ids) {
  const track = tracks.buildTrack(id);
  const scene = new THREE.Scene();
  scene.add(track.group);
  const race = new RaceCore({ scene, track, playerCarId: deps.CARS[0].id, playerName: 'P', laps: 3, opponents: 7, difficulty: 1, mode: 'race' }, deps);
  const ev = { skyramp: 0, skylaunch: 0, skyland: 0, rescue: 0 };
  for (const e of Object.keys(ev)) race.on(e, () => ev[e]++);
  const flights = [];
  race.on('skylaunch', (car) => { const st = race.states.find((s) => s.car === car); flights.push({ st, p0: st.progress, t0: race.time, pos0: st.position }); });
  race.on('skyland', (car) => {
    const f = flights.find((x) => x.st.car === car && x.p1 === undefined);
    if (!f) return;
    f.p1 = f.st.progress; f.t1 = race.time;
    const sp = track.sample(car.trackT, undefined, -1);
    f.lat = Math.abs(car.lateral || 0); f.hw = sp.halfWidth; f.dy = Math.abs(car.pos.y - sp.pos.y);
  });
  const pilot = new deps.AIDriver(race.player, { skill: 0.7 });
  const pc = { throttle: 0, steer: 0, handbrake: false };
  let bad = 0, rampLaps = new Set();
  for (let i = 0; i < 60 * 400 && !race.states.every((s) => s.finished); i++) {
    pilot.update(DT, track);
    const k = race.player.controls;
    pc.throttle = k.throttle; pc.steer = k.steer; pc.handbrake = !!k.handbrake;
    race.update(DT, pc);
    if (race.sky.ramp) rampLaps.add(Math.floor(race.sky.ramp.prog));
    for (const st of race.states) if (!Number.isFinite(st.car.pos.x + st.car.pos.y + st.car.pos.z)) bad++;
  }
  const lead = race.states.reduce((a, b) => (a.maxProgress > b.maxProgress ? a : b));
  ok(ev.skyramp === 2 && rampLaps.has(1) && rampLaps.has(2), `${id}: a ramp on each of the last two laps (${ev.skyramp}, laps ${[...rampLaps].join(',')})`);
  ok(race.states.every((s) => s.finished), `${id}: every car finishes`);
  ok(bad === 0 && ev.rescue === 0, `${id}: no NaN, no rescues (${bad}, ${ev.rescue})`);
  ok(ev.skylaunch === ev.skyland, `${id}: every launch lands (${ev.skylaunch} / ${ev.skyland})`);
  for (const f of flights) {
    launches++;
    const air = f.t1 - f.t0, flown = f.p1 - f.p0, driven = (air * 0.9 * (f.st.car.def.topSpeed || 35)) / (track.length || 500);
    if (flown > driven) gained++;
    ok(f.lat < 0.5 && f.dy < 0.6, `${id}: ${f.st.car.name} lands on the road (lateral ${f.lat.toFixed(2)}, ${f.dy.toFixed(2)} over it)`);
    ok(air <= SKY.time[1] + 0.05 && flown > 0, `${id}: ${f.st.car.name} flies ${air.toFixed(2)} s, ${flown.toFixed(3)} lap`);
    ok(f.p1 < race.laps - SKY.home + 0.01, `${id}: lands short of the finish line`);
  }
  race.dispose();
  ok(!race.sky.ramp && race.sky.flights.length === 0, `${id}: dispose() takes the ramp away`);
  console.log(`${id}: ${ev.skyramp} ramps, ${ev.skylaunch} launches`);
}
ok(launches >= ids.length, `cars take the ramp (${launches} launches over ${ids.length} races)`);
ok(gained === launches, `every flight beats driving the same time (${gained}/${launches})`);
console.log(fail ? `FAILED — ${fail} of ${pass + fail} checks` : `ALL PASSED — ${pass}/${pass + fail} checks`);
process.exit(fail ? 1 : 0);
