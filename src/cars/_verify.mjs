// node src/cars/_verify.mjs  — headless verification of the cars module against a mock track.
import * as THREE from 'three';
import { CARS, createCarMesh, Car, AIDriver, resolveCarCollisions, maxYawRate, DRIFT_TIERS, DRIFT_BOOST, TRICK_TIME, BOOST_TOP, GRAVITY } from './index.js';
import { createMockTrack } from './_mockTrack.mjs';
import { TRACKS, buildTrack } from '../tracks/index.js';

const DT = 1 / 60;
let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.log('  FAIL: ' + msg); } return cond; };
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : String(v));
const quick = process.argv.includes('--quick');

const track = createMockTrack();
console.log(`mock track: length ${fmt(track.length)}  min centreline radius ${fmt(track.minRadius)} at t=${fmt(track.minRadiusAt, 3)}`);

// ---------------------------------------------------------------------------------------------- (a) meshes
console.log('\n(a) import + meshes');
ok(typeof document === 'undefined', 'expected to run without a DOM');
ok(CARS.length === 16, '16 cars');
for (const def of CARS) {
  for (const k of ['id', 'name', 'tagline', 'class', 'color', 'stats', 'topSpeed', 'acceleration', 'gripFactor', 'mass', 'turnRate']) {
    ok(def[k] !== undefined, `${def.id} missing ${k}`);
  }
  ok(['Rookie', 'Amateur', 'Pro'].includes(def.class), `${def.id} class`);
  const g = createCarMesh(def.id, def.id === 'pipsqueak' ? '#00ff88' : undefined);
  let meshes = 0, tris = 0, nan = false, shadow = true;
  g.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const p = o.geometry.attributes.position;
    tris += (o.geometry.index ? o.geometry.index.count : p.count) / 3;
    for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) nan = true;
    // the body (paint / metal / trim) and the wheels cast shadows; small parts and the contact shadow do not
    if (o.userData.shadowPart && !o.castShadow) shadow = false;
    if (o.name !== 'contact-shadow' && ![].concat(o.material).every((m) => m.isMeshStandardMaterial)) shadow = false;
  });
  g.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(g);
  const ud = g.userData;
  ok(ud.wheels && ud.wheels.length === 4 && ud.wheels.every((w) => w.isMesh), `${def.id} wheels`);
  ok(ud.wheels[0].parent !== g && ud.wheels[0].parent.parent === g && ud.wheels[1].parent !== g, `${def.id} front steer pivots`);
  ok(ud.body && ud.body.parent === g, `${def.id} body pivot`);
  // fl is on +X (left), front is +Z
  const wp = ud.wheels.map((w) => w.getWorldPosition(new THREE.Vector3()));
  ok(wp[0].x > 0 && wp[0].z > 0 && wp[1].x < 0 && wp[1].z > 0 && wp[2].x > 0 && wp[2].z < 0 && wp[3].x < 0 && wp[3].z < 0, `${def.id} wheel order`);
  ok(ud.wheels.every((w, i) => Math.abs(wp[i].y - w.userData.radius) < 1e-6), `${def.id} wheels touch ground`);
  ok(!nan, `${def.id} NaN in geometry`);
  ok(shadow, `${def.id} castShadow on body + wheels, MeshStandardMaterial on all meshes`);
  const paintMesh = g.getObjectByName('paint');
  ok(!!paintMesh && paintMesh.castShadow && ud.wheels.every((w) => w.castShadow && w.userData.shadowPart), `${def.id} body + wheels cast shadows`);
  ok(meshes <= 15, `${def.id} draw calls ${meshes}`);
  ok(Math.abs(box.min.y) < 0.02, `${def.id} sits on ground (min y ${fmt(box.min.y, 3)})`);
  console.log(`  ${def.id.padEnd(13)} ${def.name.padEnd(14)} drawcalls ${String(meshes).padStart(2)}  tris ${String(Math.round(tris)).padStart(5)}  size x ${fmt(box.max.x - box.min.x, 2)} y ${fmt(box.max.y, 2)} z ${fmt(box.max.z - box.min.z, 2)}`);
}

// --------------------------------------------------------------------------------------------- helpers
function checkCar(car, tag) {
  const bad = !Number.isFinite(car.pos.x) || !Number.isFinite(car.pos.y) || !Number.isFinite(car.pos.z) ||
    !Number.isFinite(car.heading) || !Number.isFinite(car.speed) || !Number.isFinite(car.vel.x) || !Number.isFinite(car.vel.z);
  if (bad) throw new Error(`NaN in ${tag}`);
}

/** progress tracker: accumulates wrapped trackT deltas -> laps */
function makeProgress(car) {
  return { last: car.trackT, laps: 0, lapTimes: [], lastCross: 0,
    step(time) {
      let d = car.trackT - this.last; d -= Math.round(d);
      const before = Math.floor(this.laps + 1e-9);
      this.laps += d; this.last = car.trackT;
      const after = Math.floor(this.laps + 1e-9);
      if (after > before && after >= 1) { this.lapTimes.push(time - this.lastCross); this.lastCross = time; }
    } };
}

function runSolo(def, skill, seconds, trk = track) {
  const car = new Car(def.id, { name: def.name });
  const g = trk.startGrid[0];
  car.placeAt(g.pos, g.heading, trk);
  const ai = new AIDriver(car, { skill });
  const prog = makeProgress(car);
  // start just behind the line: count the first crossing as lap start
  prog.laps = -(1 - car.trackT); prog.lastCross = 0;
  const cars = [car];
  let top = 0, topNB = 0, sinceBoost = 9, maxLat = 0, stuck = 0, maxStuck = 0, wallHits = 0, air = 0, drift = 0, minY = 1e9;
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    ai.update(DT, trk, cars);
    car.update(DT, trk);
    checkCar(car, `${def.id} skill ${skill}`);
    prog.step((i + 1) * DT);
    if (car.speed > top) top = car.speed;
    sinceBoost = car.boostTime > 0 ? 0 : sinceBoost + DT;
    if (sinceBoost > 2.5 && car.speed > topNB) topNB = car.speed;
    maxLat = Math.max(maxLat, Math.abs(car.lateral));
    if (Math.abs(car.speed) < 1) { stuck += DT; maxStuck = Math.max(maxStuck, stuck); } else stuck = 0;
    if (car.wallHit > 0) wallHits++;
    if (!car.onGround) air += DT;
    if (car.drifting) drift += DT;
    minY = Math.min(minY, car.pos.y - trk.project(car.pos, car.trackT).y);
  }
  return { car, laps: prog.laps, lapTimes: prog.lapTimes, top, topNB, maxLat, maxStuck, wallHits, air, drift, minY };
}

// ------------------------------------------------------------------------------------------ (b) solo AI laps
console.log('\n(b) AI solo, 120 s each (lap times exclude the standing-start lap where possible)');
const lapTable = {};
for (const def of CARS) {
  lapTable[def.id] = {};
  for (const skill of [0.3, 0.7, 1.0]) {
    const r = runSolo(def, skill, quick ? 60 : 120);
    const flying = r.lapTimes.slice(1);
    const best = flying.length ? Math.min(...flying) : NaN;
    lapTable[def.id][skill] = best;
    ok(r.laps >= (quick ? 1.5 : 3), `${def.id} skill ${skill}: only ${fmt(r.laps, 2)} laps`);
    ok(r.maxLat <= track.sample(0).halfWidth + 1e-6, `${def.id} skill ${skill}: left the road (${fmt(r.maxLat, 2)})`);
    ok(r.maxStuck < 3, `${def.id} skill ${skill}: stuck for ${fmt(r.maxStuck)} s`);
    ok(r.minY > -1e-6, `${def.id} skill ${skill}: below ground ${r.minY}`);
    console.log(`  ${def.id.padEnd(13)} skill ${fmt(skill)}  laps ${fmt(r.laps, 2)}  best lap ${fmt(best, 2)} s  top ${fmt(r.topNB)} (pad-boosted ${fmt(r.top)}) / ${def.topSpeed}  maxLat ${fmt(r.maxLat, 2)}  wallHits ${r.wallHits}  air ${fmt(r.air, 1)} s  drift ${fmt(r.drift, 1)} s  stuck ${fmt(r.maxStuck, 1)} s`);
  }
}

// --------------------------------------------------------------------------------------- (c) 8 cars together
console.log('\n(c) 8 cars racing together, 120 s, mixed skill (the roster in packs of 8)');
for (let k = 0; k < CARS.length; k += 8) {
  const cars = CARS.slice(k, k + 8).map((d, i) => new Car(d.id, { name: d.name, isPlayer: i === 0 }));
  cars.forEach((c, i) => c.placeAt(track.startGrid[i].pos, track.startGrid[i].heading, track));
  const ais = cars.map((c, i) => new AIDriver(c, { skill: 0.35 + 0.65 * (i / 7) }));
  const progs = cars.map((c) => { const p = makeProgress(c); p.laps = -(1 - c.trackT); return p; });
  const stuck = cars.map(() => 0), maxStuck = cars.map(() => 0), maxLat = cars.map(() => 0);
  let maxImpact = 0, fires = 0, minSep = 1e9;
  // countdown: frozen cars must not move
  cars.forEach((c) => { c.frozen = true; });
  for (let i = 0; i < 60; i++) { ais.forEach((a) => a.update(DT, track, cars)); cars.forEach((c) => c.update(DT, track)); resolveCarCollisions(cars); }
  ok(cars.every((c, i) => c.pos.distanceTo(track.startGrid[i].pos) < 0.01 && c.speed === 0), 'frozen cars stay on the grid');
  cars.forEach((c) => { c.frozen = false; });
  const steps = Math.round((quick ? 60 : 120) / DT);
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < 8; i++) {
      ais[i].playerProgressDelta = progs[i].laps - progs[0].laps;
      ais[i].update(DT, track, cars);
      if (ais[i].wantsToFire) { fires++; ais[i].wantsToFire = false; }
    }
    for (let i = 0; i < 8; i++) cars[i].update(DT, track);
    maxImpact = Math.max(maxImpact, resolveCarCollisions(cars));
    for (let i = 0; i < 8; i++) {
      const c = cars[i];
      checkCar(c, 'pack ' + c.def.id);
      progs[i].step((s + 1) * DT);
      maxLat[i] = Math.max(maxLat[i], Math.abs(track.project(c.pos, c.trackT).lateral));
      if (Math.abs(c.speed) < 1) { stuck[i] += DT; maxStuck[i] = Math.max(maxStuck[i], stuck[i]); } else stuck[i] = 0;
      for (let j = i + 1; j < 8; j++) minSep = Math.min(minSep, Math.hypot(c.pos.x - cars[j].pos.x, c.pos.z - cars[j].pos.z));
    }
  }
  cars.forEach((c, i) => {
    ok(progs[i].laps >= (quick ? 1.4 : 3), `pack: ${c.def.id} only ${fmt(progs[i].laps, 2)} laps`);
    ok(maxLat[i] <= 7.3, `pack: ${c.def.id} pushed off the road (${fmt(maxLat[i], 2)})`);
    ok(maxStuck[i] < 4, `pack: ${c.def.id} stuck ${fmt(maxStuck[i])} s`);
    const fl = progs[i].lapTimes.slice(1);
    console.log(`  ${c.def.id.padEnd(13)} skill ${fmt(ais[i].skill, 2)}  laps ${fmt(progs[i].laps, 2)}  best lap ${fl.length ? fmt(Math.min(...fl), 2) : '-'} s  maxLat ${fmt(maxLat[i], 2)}  longest stop ${fmt(maxStuck[i], 1)} s`);
  });
  console.log(`  max car-car impact ${fmt(maxImpact)}  min centre separation ${fmt(minSep, 2)}  wantsToFire events ${fires}`);
  ok(fires > 5, 'AI never wants to fire');
}

// ------------------------------------------------------------------------------------------- (d) recovery
console.log('\n(d) recovery');
for (const def of CARS) {
  const scenarios = {
    backwards: (car) => { const s = track.sample(0.2); car.placeAt(s.pos, Math.atan2(-s.tangent.x, -s.tangent.z), track); },
    'nose-in-wall': (car) => { const s = track.sample(0.45); car.placeAt(s.pos.clone().addScaledVector(s.right, 6.0), Math.atan2(s.right.x, s.right.z), track); },
    'backwards-on-wall': (car) => { const s = track.sample(0.7); car.placeAt(s.pos.clone().addScaledVector(s.right, -6.0), Math.atan2(-s.tangent.x, -s.tangent.z) + 0.3, track); },
    'against-obstacle': (car) => { const o = track.obstacles[0]; const p = track.project(new THREE.Vector3(o.x, 0, o.z)); const s = track.sample(p.t - 2.4 / track.length);
      car.placeAt(s.pos.clone().addScaledVector(s.right, p.lateral), Math.atan2(s.tangent.x, s.tangent.z), track); },
  };
  const res = [];
  for (const [name, setup] of Object.entries(scenarios)) {
    const car = new Car(def.id);
    setup(car);
    const ai = new AIDriver(car, { skill: 0.7 });
    const prog = makeProgress(car);
    let tRec = -1, maxLat = 0;
    for (let i = 0; i < 20 / DT; i++) {
      ai.update(DT, track, [car]); car.update(DT, track); checkCar(car, 'recovery');
      prog.step(i * DT);
      maxLat = Math.max(maxLat, Math.abs(car.lateral));
      if (tRec < 0 && prog.laps > 40 / track.length) tRec = i * DT; // 40 units of forward progress
    }
    ok(tRec >= 0 && tRec < 9, `${def.id} ${name}: not recovered (t=${tRec}, progress ${fmt(prog.laps * track.length)} u)`);
    ok(maxLat <= 7 + 1e-6, `${def.id} ${name}: left road`);
    res.push(`${name} ${fmt(tRec, 1)}s`);
  }
  console.log(`  ${def.id.padEnd(13)} +40u progress after: ${res.join(', ')}`);
}

// ------------------------------------------------------------------------------ (e) scripted player inputs
console.log('\n(e) scripted inputs (flat open plane, no track)');
function freeCar(def) { const c = new Car(def.id); c.placeAt(new THREE.Vector3(0, 0, 0), 0, null); return c; }
function run(car, seconds, controls, each) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) { Object.assign(car.controls, controls); car.update(DT, null); checkCar(car, 'scripted'); if (each) each(i * DT); }
}
/** steady-state turn radius holding `frac` of top speed with full steer (throttle modulated to hold speed) */
function turnRadius(def, frac) {
  const car = freeCar(def);
  const target = def.topSpeed * frac;
  const hold = () => { car.controls.throttle = Math.hypot(car.vel.x, car.vel.z) < target ? 1 : 0; };
  for (let i = 0; i < 8 / DT; i++) { hold(); car.controls.steer = 0; car.update(DT, null); }
  for (let i = 0; i < 2.5 / DT; i++) { hold(); car.controls.steer = 1; car.update(DT, null); }
  // measure: path curvature = d(velocity direction)/ds over 1.5 s
  let ang = 0, dist = 0, prev = Math.atan2(car.vel.x, car.vel.z), drift = 0, spd = 0, n = 0;
  for (let i = 0; i < 1.5 / DT; i++) {
    hold(); car.controls.steer = 1; car.update(DT, null);
    const a = Math.atan2(car.vel.x, car.vel.z);
    let d = a - prev; d = Math.atan2(Math.sin(d), Math.cos(d)); ang += d; prev = a;
    const v = Math.hypot(car.vel.x, car.vel.z); dist += v * DT; spd += v; n++;
    if (car.drifting) drift++;
  }
  return { radius: dist / Math.abs(ang), speed: spd / n, left: ang > 0, drift: drift / n };
}
console.log('  car            0-90%   top    brake dist  R@50%   R@60%(v)       R@100%(v, drift%)   handbrake slip   reverse');
for (const def of CARS) {
  // acceleration / top speed
  let car = freeCar(def);
  let t90 = -1;
  run(car, 10, { throttle: 1, steer: 0, handbrake: false }, (t) => { if (t90 < 0 && car.speed >= 0.9 * def.topSpeed) t90 = t; });
  const top = car.speed;
  ok(Math.abs(top - def.topSpeed) < 0.02 * def.topSpeed, `${def.id} top speed ${fmt(top, 2)} vs ${def.topSpeed}`);
  ok(Math.abs(car.pos.x) < 1e-6 && car.pos.z > 100, `${def.id} drives along +Z at heading 0`);
  // braking distance
  const z0 = car.pos.z; let tb = 0;
  for (let i = 0; i < 300 && car.speed > 0.05; i++) { car.controls.throttle = -1; car.update(DT, null); tb += DT; }
  const brakeDist = car.pos.z - z0;
  ok(brakeDist > 6 && brakeDist < 30, `${def.id} brake distance ${fmt(brakeDist)}`);
  // reverse
  run(car, 2.5, { throttle: -1, steer: 0, handbrake: false });
  const rev = car.speed;
  ok(rev < -6, `${def.id} reverse speed ${fmt(rev)}`);
  // boost
  car = freeCar(def); run(car, 6, { throttle: 1, steer: 0 }); car.boostTime = 1.2; run(car, 1.1, { throttle: 1 });
  const boosted = car.speed; ok(boosted > def.topSpeed * 1.2, `${def.id} boost speed ${fmt(boosted)}`);
  run(car, 4, { throttle: 1 }); ok(Math.abs(car.speed - def.topSpeed) < 0.03 * def.topSpeed, `${def.id} settles after boost (${fmt(car.speed)})`);
  // turn radii
  const r50 = turnRadius(def, 0.5), r60 = turnRadius(def, 0.6), r100 = turnRadius(def, 1.0);
  ok(r50.left && r100.left, `${def.id} steer +1 must turn left (heading increases)`);
  ok(r60.radius <= 12 && r60.speed > 0.55 * def.topSpeed, `${def.id} cannot take R12 at 60% (R ${fmt(r60.radius)} at ${fmt(r60.speed)})`);
  ok(r100.radius < 40, `${def.id} top speed radius ${fmt(r100.radius)}`);
  // steer sign check on heading directly
  car = freeCar(def); run(car, 1.5, { throttle: 1, steer: 0 }); const h0 = car.heading; run(car, 0.5, { throttle: 1, steer: 1 });
  ok(car.heading > h0 + 0.2, `${def.id} +steer increases heading`);
  // standstill: no spinning on the spot
  car = freeCar(def); run(car, 1, { throttle: 0, steer: 1 }); ok(Math.abs(car.heading) < 1e-6, `${def.id} no yaw at standstill`);
  // handbrake drift
  car = freeCar(def); run(car, 5, { throttle: 1, steer: 0, handbrake: false });
  let maxSlip = 0, driftT = 0;
  run(car, 1.0, { throttle: 1, steer: 1, handbrake: true }, () => { maxSlip = Math.max(maxSlip, Math.abs(car.slip)); if (car.drifting) driftT += DT; });
  const spdAfter = Math.hypot(car.vel.x, car.vel.z);
  ok(driftT > 0.5 && maxSlip > 6, `${def.id} handbrake drift (slip ${fmt(maxSlip)}, drift ${fmt(driftT)} s)`);
  run(car, 1.5, { throttle: 1, steer: 0, handbrake: false });
  ok(!car.drifting && Math.abs(car.slip) < 1, `${def.id} recovers from drift (slip ${fmt(car.slip)})`);
  console.log(`  ${def.id.padEnd(13)} ${fmt(t90, 2)} s  ${fmt(top, 1)}  ${fmt(brakeDist, 1).padStart(5)} u    ${fmt(r50.radius, 1).padStart(5)}   ${fmt(r60.radius, 1).padStart(5)} (${fmt(r60.speed, 1)})   ${fmt(r100.radius, 1).padStart(5)} (${fmt(r100.speed, 1)}, ${fmt(r100.drift * 100, 0)}%)     ${fmt(maxSlip, 1)} u/s, exit ${fmt(spdAfter, 1)}   ${fmt(rev, 1)}`);
}

// ------------------------------------------------------------------------------- misc behaviour checks
console.log('\n(f) misc: walls, jump, spin, boost pad, large dt, collisions');
{
  const def = CARS[3];
  // wall glance at 30 degrees, full speed: must keep moving and stay inside
  let car = new Car(def.id); let s = track.sample(0.02);
  const h = Math.atan2(s.tangent.x, s.tangent.z);
  car.placeAt(s.pos, h + 0.5, track);
  car.vel.set(Math.sin(h + 0.5) * 30, 0, Math.cos(h + 0.5) * 30);
  let hit = 0, minSpeed = 99, maxLat = 0;
  for (let i = 0; i < 90; i++) { car.controls.throttle = 1; car.controls.steer = 0; car.update(DT, track); hit = Math.max(hit, car.wallHit); if (i > 2) minSpeed = Math.min(minSpeed, Math.hypot(car.vel.x, car.vel.z)); maxLat = Math.max(maxLat, Math.abs(car.lateral)); }
  ok(hit > 5, `wallHit reported (${fmt(hit)})`); ok(minSpeed > 18, `wall glance keeps speed (min ${fmt(minSpeed)})`); ok(maxLat <= 7, 'stays inside');
  console.log(`  wall glance 29deg @30: wallHit ${fmt(hit)}  min speed after ${fmt(minSpeed)}  maxLat ${fmt(maxLat, 2)}`);
  // head-on
  car = new Car(def.id); s = track.sample(0.02);
  car.placeAt(s.pos, Math.atan2(s.right.x, s.right.z), track); car.vel.set(s.right.x * 30, 0, s.right.z * 30);
  hit = 0; for (let i = 0; i < 60; i++) { car.controls.throttle = 0; car.update(DT, track); hit = Math.max(hit, car.wallHit); }
  ok(hit > 20 && Math.abs(car.lateral) <= 7, 'head-on wall hit'); console.log(`  head-on @30: wallHit ${fmt(hit)}, lateral after ${fmt(car.lateral, 2)}`);
  // crest jump at full speed
  car = new Car(def.id); const g = track.startGrid[0]; car.placeAt(g.pos, g.heading, track);
  let air = 0, landed = 0, maxH = 0;
  for (let i = 0; i < 6 / DT; i++) { car.controls.throttle = 1; car.controls.steer = clampSteer(car, track); car.update(DT, track); if (!car.onGround) { air += DT; maxH = Math.max(maxH, car.pos.y - track.project(car.pos, car.trackT).y); } landed = Math.max(landed, car.landed); }
  ok(air > 0.15 && air < 2.5 && landed > 0, `crest jump air time ${fmt(air, 2)}`);
  console.log(`  crest at full throttle: air time ${fmt(air, 2)} s, max height ${fmt(maxH, 2)}, landing impact ${fmt(landed)}`);
  // launch()
  car = freeCarAt(def); car.launch(8); let t = 0; while (!car.onGround && t < 3) { car.update(DT, null); t += DT; }
  ok(Math.abs(t - 16 / 30) < 0.06, `launch(8) air time ${fmt(t, 2)}`);
  // spin: controls ignored, heading unchanged at the end, finite
  car = freeCarAt(def); for (let i = 0; i < 120; i++) { car.controls.throttle = 1; car.update(DT, null); }
  const hBefore = car.heading; car.spinTime = 1.0;
  for (let i = 0; i < 60; i++) { car.controls.throttle = 1; car.controls.steer = 1; car.update(DT, null); }
  ok(Math.abs(car.heading - hBefore) < 1e-6 && car.spinTime === 0, 'spin ignores steering'); ok(car.speed < 30, 'spin slows the car');
  for (let i = 0; i < 60; i++) { car.controls.steer = 0; car.update(DT, null); }
  ok(Math.abs(car.mesh.rotation.y - car.heading) < 1e-6, 'spin visual settles');
  // boost pad triggers once
  car = new Car(def.id); const pad = track.boostPads[0]; const pp = track.project(new THREE.Vector3(pad.x, 0, pad.z));
  s = track.sample(pp.t - 8 / track.length); car.placeAt(s.pos.clone().addScaledVector(s.right, pp.lateral), Math.atan2(s.tangent.x, s.tangent.z), track);
  let trig = 0; for (let i = 0; i < 120; i++) { car.controls.throttle = 1; car.update(DT, track); if (car.boostPadHit) trig++; }
  ok(trig === 1, `boost pad triggered ${trig}x`);
  // big dt is clamped, tiny dt fine
  car = new Car(def.id); car.placeAt(g.pos, g.heading, track); const ai = new AIDriver(car, { skill: 0.8 });
  const prog = makeProgress(car);
  for (let i = 0; i < 1800; i++) { const d = i % 7 === 0 ? 0.25 : 1 / 30; ai.update(d, track, [car]); car.update(d, track); checkCar(car, 'dt'); prog.step(0); }
  ok(prog.laps > 1 && Math.abs(car.lateral) <= 7, `variable dt 30 fps laps ${fmt(prog.laps, 2)}`);
  // collisions: heavy vs light head-on
  const a = new Car('gruffstomper'), b = new Car('pipsqueak');
  a.placeAt(new THREE.Vector3(0, 0, 0), 0, null); b.placeAt(new THREE.Vector3(0, 0, 1.2), Math.PI, null);
  a.vel.set(0, 0, 10); b.vel.set(0, 0, -10);
  const imp = resolveCarCollisions([a, b]);
  ok(imp > 19 && b.vel.z > 0 && a.vel.z > -5 && Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) >= (a.radius + b.radius) * 0.82 - 1e-6, 'collision impulse');
  console.log(`  head-on 10 vs 10: impact ${fmt(imp)}, monster vz ${fmt(a.vel.z)}, kart vz ${fmt(b.vel.z)}`);
  // reversed `right` convention on the track still works for the AI
  const t2 = createMockTrack({ reverseRight: true });
  const r = runSolo(CARS[5], 0.8, 60, t2);
  ok(r.laps > 1.5 && r.maxLat <= 7, `reversed-right track laps ${fmt(r.laps, 2)}`);
  console.log(`  track with mirrored 'right' vector: ${fmt(r.laps, 2)} laps in 60 s, wallHits ${r.wallHits}`);
}

// ------------------------------------------------------------------------------------------ (g) jump ramps
console.log('\n(g) jump ramps on the real tracks: ride up, fly, land; the sides are solid');
{
  const tracks = quick ? ['garden', 'beach'] : TRACKS.map((t) => t.id);
  for (const id of tracks) {
    const tr = buildTrack(id);
    const L = tr.length;
    // drive along a lane from `back` units before the ramp's front edge, full throttle
    const drive = (r, back, carId) => {
      const car = new Car(carId);
      const rp = tr.project(new THREE.Vector3(r.x, 0, r.z));
      const lat = rp.lateral, s = tr.sample(rp.t - back / L);
      car.placeAt(new THREE.Vector3(s.pos.x + s.right.x * lat, 0, s.pos.z + s.right.z * lat), Math.atan2(s.tangent.x, s.tangent.z), tr);
      let launch = 0, from = null, to = null, peak = 0, boosted = false, sideHit = 0;
      const lipless = (r.hEnd !== undefined ? r.hEnd : r.h) <= 0.3;
      for (let i = 0; i < 5 / DT && !to; i++) {
        const sp = tr.sample(car.trackT + 12 / L);
        let e = Math.atan2(sp.pos.x + sp.right.x * lat - car.pos.x, sp.pos.z + sp.right.z * lat - car.pos.z) - car.heading;
        e = Math.atan2(Math.sin(e), Math.cos(e));
        car.controls.throttle = 1; car.controls.steer = Math.max(-1, Math.min(1, e * 3));
        car.update(DT, tr); checkCar(car, `${id} ramp`);
        if (car.boostPadHit) boosted = true;
        if (!from && car.wallHit > 1 && (car.pos.x - r.x) * r.fx + (car.pos.z - r.z) * r.fz < r.len) sideHit = Math.max(sideHit, car.wallHit); // before / on the ramp
        if (car.rampJump > 0) { launch = car.rampJump; from = car.pos.clone(); }
        if (from) { peak = Math.max(peak, car.pos.y - tr.project(car.pos, car.trackT).y); if (car.onGround) to = car.pos.clone(); }
        if (lipless) { // table: done once the car is back on the road beyond it
          const d = (car.pos.x - r.x) * r.fx + (car.pos.z - r.z) * r.fz;
          if (!car.onGround) peak = Math.max(peak, car.height);
          if (d > r.len + 2 && car.onGround) break;
        }
      }
      const flight = from && to ? Math.hypot(to.x - from.x, to.z - from.z) : 0;
      return { car, launch, flight, peak, boosted, sideHit };
    };
    tr.ramps.forEach((r, i) => {
      const hEnd = r.hEnd !== undefined ? r.hEnd : r.h, type = r.type || 'kicker', tag = `${id} ramp ${i} (${type}${r.shortcut ? ', shortcut' : ''})`;
      // ram the side of the ramp where it is high: pushed back out, never climbs on top through a wall
      const sideRam = () => {
        const car = new Car('mudmuffin'), u = hEnd > 0.3 ? r.len * 0.75 : r.len * 0.5;
        car.placeAt(new THREE.Vector3(r.x + r.fx * u + r.lx * (r.hw + 4), 0, r.z + r.fz * u + r.lz * (r.hw + 4)), Math.atan2(-r.lx, -r.lz), tr);
        let hit = 0, top = 0;
        for (let k = 0; k < 90; k++) { car.controls.throttle = 1; car.controls.steer = 0; car.update(DT, tr); hit = Math.max(hit, car.wallHit); top = Math.max(top, car.pos.y - tr.project(car.pos, car.trackT).y); }
        const c = tr.rampContact(car.pos.x, car.pos.z, 0);
        ok(hit > 1 && top < r.h * 0.6 && !(c && c.inside), `${tag}: solid side (hit ${fmt(hit)}, max height ${fmt(top, 2)})`);
        return hit;
      };
      if (r.shortcut) { // aimed across the infield: flown by src/tracks/_verify.mjs with this Car; here only the solid side
        console.log(`  ${tag}: side hit ${fmt(sideRam())}`);
        return;
      }
      const slow = drive(r, 10, 'mudmuffin'), fast = drive(r, 60, 'mudmuffin'); // 10: past the speed strip
      if (hEnd > 0.3) {
        ok(!slow.boosted && slow.launch > 0 && slow.flight > 8 && slow.sideHit === 0, `${tag}: short run-up jumps (${fmt(slow.flight)}u)`);
        ok(fast.launch > 0 && fast.flight > slow.flight + (fast.boosted ? 5 : 1) && fast.peak > 1.5 && fast.peak < (type === 'mega' ? 11 : 8),
          `${tag}: longer run-up${fast.boosted ? ' + speed strip' : ''} -> longer jump (${fmt(fast.flight)}u, peak ${fmt(fast.peak, 2)})`);
      } else {
        // table: no lip, the car leaves the crest with the speed it has, never launched, never blocked
        const past = (res) => { const d = (res.car.pos.x - r.x) * r.fx + (res.car.pos.z - r.z) * r.fz; return d > r.len; };
        ok(slow.launch === 0 && fast.launch === 0 && slow.sideHit === 0 && fast.sideHit === 0, `${tag}: a table never lip-launches or blocks`);
        ok(past(slow) && past(fast) && slow.car.speed > 15 && fast.car.speed > 15, `${tag}: driven over at any speed`);
      }
      ok(Math.abs(fast.car.lateral) <= tr.sample(fast.car.trackT).halfWidth + 0.01, `${tag}: lands on the road`);
      const hit = sideRam();
      console.log(`  ${tag}: run-up 10 -> ${fmt(slow.flight)}u @ ${fmt(slow.launch)}  |  run-up 60${fast.boosted ? ' (speed strip)' : ''} -> ${fmt(fast.flight)}u @ ${fmt(fast.launch)}, peak ${fmt(fast.peak, 2)}, air ${fmt(fast.car.lastAir, 2)} s  |  side hit ${fmt(hit)}`);
    });
    tr.dispose();
  }
}
// =============================================================================================================
// CONTRACT-FEEL.md section 1
// =============================================================================================================
const HZ = [60, 90, 120, 144, 240];
const spread = (a) => (Math.max(...a) - Math.min(...a)) / (a.reduce((x, y) => x + y, 0) / a.length);
const pct = (v) => (v * 100).toFixed(2) + ' %';
const planeCar = (id, speed = 0, heading = 0) => {
  const c = new Car(id); c.placeAt(new THREE.Vector3(0, 0, 0), heading, null);
  c.vel.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed); c.speed = speed;
  return c;
};
const step = (car, n, controls, trk = null, each = null, dt = DT) => {
  for (let i = 0; i < n; i++) { if (controls) Object.assign(car.controls, controls); car.update(dt, trk); checkCar(car, 'feel'); if (each && each(i) === false) break; }
};

// ------------------------------------------------------------------------------ (h) step-size independence
console.log('\n(h) step-size independence: the same lap and the same jump at 1/60, 1/90, 1/120, 1/144, 1/240 s');
{
  /** mean flying lap (line crossings interpolated inside the step) of a seeded AI */
  const lapAt = (trk, carId, hz, skill) => {
    const dt = 1 / hz, car = new Car(carId), g = trk.startGrid[0];
    car.placeAt(g.pos, g.heading, trk);
    const ai = new AIDriver(car, { skill, seed: 3 });
    let last = car.trackT, prog = -(1 - car.trackT), cross = 0; const times = [];
    for (let i = 0; i < 100 * hz && times.length < 3; i++) {
      ai.update(dt, trk, [car]); car.update(dt, trk); checkCar(car, 'lap ' + hz);
      let d = car.trackT - last; d -= Math.round(d); const before = prog; prog += d; last = car.trackT;
      if (Math.floor(prog) > Math.floor(before) && prog >= 0) {
        const t = (i + 1 - (d > 0 ? (prog - Math.floor(prog)) / d : 0)) * dt;
        if (Math.floor(prog) >= 1) times.push(t - cross);
        cross = t;
      }
    }
    return times.length ? times.reduce((a, b) => a + b, 0) / times.length : NaN;
  };
  const combos = quick ? [[TRACKS[0].id, 'mudmuffin', 0.9]] : [[TRACKS[0].id, 'mudmuffin', 0.9], [TRACKS[2].id, 'needlenine', 0.9], [TRACKS[TRACKS.length - 1].id, 'pipsqueak', 0.6], ['mock', 'brassknuckle', 0.8]];
  for (const [tid, cid, skill] of combos) {
    const trk = tid === 'mock' ? track : buildTrack(tid);
    const laps = HZ.map((hz) => lapAt(trk, cid, hz, skill));
    const sp = spread(laps);
    ok(laps.every(Number.isFinite) && sp < 0.005, `${tid} ${cid}: lap time differs by ${pct(sp)} between step sizes (limit 0.5 %)`);
    console.log(`  lap  ${tid.padEnd(8)} ${cid.padEnd(12)} skill ${fmt(skill)}: ${HZ.map((hz, k) => `${fmt(laps[k], 3)} s @${hz}`).join('  ')}   spread ${pct(sp)}`);
    if (trk !== track) trk.dispose();
  }
  /** fly a lip ramp along its lane; distance from the lip to the (interpolated) touchdown, peak height, air time */
  const jumpAt = (trk, r, back, hz) => {
    const dt = 1 / hz, car = new Car('mudmuffin'), L = trk.length;
    const rp = trk.project(new THREE.Vector3(r.x, 0, r.z)), lat = rp.lateral, s0 = trk.sample(rp.t - back / L);
    car.placeAt(new THREE.Vector3(s0.pos.x + s0.right.x * lat, 0, s0.pos.z + s0.right.z * lat), Math.atan2(s0.tangent.x, s0.tangent.z), trk);
    const lipX = r.x + r.fx * r.len, lipZ = r.z + r.fz * r.len;
    const along = () => (car.pos.x - lipX) * r.fx + (car.pos.z - lipZ) * r.fz;
    let flying = false, peak = 0, dist = NaN, pd = 0, ph = 0, pvy = 0, pg = 0;
    for (let i = 0; i < 6 * hz; i++) {
      const sp = trk.sample(car.trackT + 12 / L);
      let e = Math.atan2(sp.pos.x + sp.right.x * lat - car.pos.x, sp.pos.z + sp.right.z * lat - car.pos.z) - car.heading;
      e = Math.atan2(Math.sin(e), Math.cos(e));
      car.controls.throttle = 1; car.controls.steer = flying ? 0 : Math.max(-1, Math.min(1, e * 3));
      car.update(dt, trk);
      if (car.rampJump > 0) flying = true;
      if (!flying) continue;
      if (car.onGround) { // touchdown inside this step: where the free parabola met the ground
        const hFree = ph + pvy * dt - 0.5 * GRAVITY * dt * dt - (car._groundY - pg);
        const f = ph > 0 && hFree < ph ? Math.min(1, ph / (ph - hFree)) : 1;
        dist = pd + (along() - pd) * f;
        break;
      }
      const roadY = trk.project(car.pos, car.trackT).y;
      peak = Math.max(peak, car.pos.y - roadY);
      pd = along(); ph = car.height; pvy = car.vel.y; pg = car._groundY;
    }
    return { dist, peak, air: car.lastAir };
  };
  const tr = buildTrack(TRACKS[0].id);
  const lips = tr.ramps.filter((r) => (r.hEnd === undefined || r.hEnd > 0.3) && !r.shortcut);
  const megaTrack = TRACKS.map((t) => t.id).find((id) => id !== TRACKS[0].id && buildTrack(id).ramps.some((r) => r.type === 'mega' && !r.shortcut));
  const cases = [[tr, lips[0], 10, 'kicker, run-up 10'], [tr, lips[0], 60, 'kicker, speed strip']];
  if (megaTrack && !quick) { const t2 = buildTrack(megaTrack); cases.push([t2, t2.ramps.find((r) => r.type === 'mega' && !r.shortcut), 60, `mega (${megaTrack}), speed strip`]); }
  for (const [trk, r, back, name] of cases) {
    const js = HZ.map((hz) => jumpAt(trk, r, back, hz));
    const sd = spread(js.map((j) => j.dist)), sp = spread(js.map((j) => j.peak));
    ok(js.every((j) => Number.isFinite(j.dist) && j.dist > 8) && sd < 0.03 && sp < 0.03, `${name}: jump differs by ${pct(sd)} (distance) / ${pct(sp)} (peak) between step sizes (limit 3 %)`);
    console.log(`  jump ${name.padEnd(28)}: ${HZ.map((hz, k) => `${fmt(js[k].dist, 2)}u/${fmt(js[k].peak, 2)}@${hz}`).join('  ')}   spread ${pct(sd)} / ${pct(sp)}   air ${fmt(js[0].air, 2)} s`);
  }
  // scripted handling at different steps: acceleration, slalom and a held slide end up in the same place
  const script = (hz) => {
    const dt = 1 / hz, car = planeCar('ionwisp');
    const seg = (sec, c) => step(car, Math.round(sec * hz), c, null, null, dt);
    seg(3, { throttle: 1, steer: 0, handbrake: false }); seg(0.8, { steer: 0.6 }); seg(0.8, { steer: -0.6 }); seg(1.2, { steer: 0.5, handbrake: true });
    seg(1.0, { steer: 0, handbrake: false }); seg(0.7, { throttle: -1 });
    return car;
  };
  const cs = HZ.map(script), ref = cs[0];
  const dev = Math.max(...cs.map((c) => Math.hypot(c.pos.x - ref.pos.x, c.pos.z - ref.pos.z))), dh = Math.max(...cs.map((c) => Math.abs(c.heading - ref.heading)));
  const path = Math.hypot(ref.pos.x, ref.pos.z);
  ok(dev < 2.0 && dh < 0.06, `scripted run ends ${fmt(dev, 2)} u / ${fmt(dh, 3)} rad apart between step sizes`);
  console.log(`  scripted 7.5 s run (launch, slalom, held slide, brake): end points within ${fmt(dev, 2)} u (${fmt(path)} u from the start), headings within ${fmt(dh, 3)} rad`);
  tr.dispose();
}

// ------------------------------------------------------------------------------------- (i) new inputs
console.log('\n(i) inputs: draft, boostMul, steerFlip, glideTime, sizeMul, gripMul, massMul, noCollide');
{
  const def = CARS[3];
  let car = planeCar(def.id); car.draft = 1; step(car, 600, { throttle: 1, steer: 0, handbrake: false });
  ok(Math.abs(car.speed / def.topSpeed - 1.09) < 0.01, `draft 1 -> top x1.09 (got x${fmt(car.speed / def.topSpeed, 3)})`);
  const t50 = (draft) => { const c = planeCar(def.id); c.draft = draft; let n = 0; step(c, 600, { throttle: 1 }, null, () => { n++; return c.speed < 0.5 * def.topSpeed; }); return n * DT; };
  ok(t50(1) < t50(0) * 0.82, `draft accelerates harder (${fmt(t50(1), 2)} s vs ${fmt(t50(0), 2)} s to 50 %)`);
  const draftTop = car.speed;
  car = planeCar(def.id, def.topSpeed); car.boostTime = 4; car.boostMul = 2; step(car, 180, { throttle: 1 });
  const want = def.topSpeed * (1 + (BOOST_TOP - 1) * 2);
  ok(Math.abs(car.speed - want) < 0.02 * want && Math.abs(car.topSpeedNow - want) < 1e-6, `boostMul 2 -> top ${fmt(car.speed)} (want ${fmt(want)})`);
  step(car, 120, { throttle: 1 }); ok(car.boostTime === 0 && car.boostMul === 1, 'boostMul back to 1 when the boost ends');
  car = planeCar(def.id, 20); car.steerFlip = 0.5; step(car, 24, { throttle: 1, steer: 1 });
  const hFlip = car.heading; step(car, 60, { throttle: 1, steer: 1 });
  ok(hFlip < -0.3 && car.heading > hFlip + 0.5 && car.steerFlip === 0, `steerFlip inverts the steering, then wears off (${fmt(hFlip, 2)} -> ${fmt(car.heading, 2)})`);
  // glide
  const fly = (glide, steer = 0) => {
    const c = planeCar(def.id, 25); c.launch(8); if (glide) c.glideTime = glide;
    let t = 0, minVy = 0, maxH = 0; step(c, 600, { throttle: 1, steer }, null, () => { t += DT; minVy = Math.min(minVy, c.vel.y); maxH = Math.max(maxH, c.pos.y); return !c.onGround; });
    return { c, t, minVy, maxH };
  };
  const f0 = fly(0), f1 = fly(9), f2 = fly(9, 1);
  ok(f1.t > f0.t * 2.5 && f1.minVy >= -2.5 - 1e-9 && f1.c.glideTime === 0, `glide: ${fmt(f1.t, 2)} s of air vs ${fmt(f0.t, 2)} s, sink capped at ${fmt(-f1.minVy, 2)}, zeroed on landing`);
  ok(Math.abs(Math.atan2(f2.c.vel.x, f2.c.vel.z)) > 1.0 && Math.abs(Math.atan2(f0.c.vel.x, f0.c.vel.z)) < 1e-6, `glide steers the flight path (${fmt(Math.atan2(f2.c.vel.x, f2.c.vel.z), 2)} rad)`);
  ok(f1.c.speed > 25, `glide pulls toward top speed (${fmt(f1.c.speed)})`);
  car = planeCar(def.id); car.sizeMul = 1.8; car.update(DT, null); ok(Math.abs(car.radius - def.radius * 1.8) < 1e-9, 'sizeMul scales the radius');
  car.frozen = true; car.sizeMul = 1; car.update(DT, null); ok(Math.abs(car.radius - def.radius) < 1e-9, 'sizeMul applies while frozen too');
  const radiusWith = (g) => { const c = planeCar(def.id, def.topSpeed); c.gripMul = g; step(c, 90, { throttle: 1, steer: 1 }); const p0 = c.pos.clone(), h0 = Math.atan2(c.vel.x, c.vel.z); let d = 0; step(c, 60, { throttle: 1, steer: 1 }, null, () => { d += Math.hypot(c.vel.x, c.vel.z) * DT; }); let a = Math.atan2(c.vel.x, c.vel.z) - h0; a = Math.atan2(Math.sin(a), Math.cos(a)); return d / Math.abs(a); };
  ok(radiusWith(1.6) < radiusWith(1) * 0.9 && radiusWith(0.5) > radiusWith(1) * 1.2, `gripMul: radius ${fmt(radiusWith(0.5))} / ${fmt(radiusWith(1))} / ${fmt(radiusWith(1.6))} for 0.5 / 1 / 1.6`);
  // collisions
  const pair = () => { const a = new Car('pipsqueak'), b = new Car('pipsqueak'); a.placeAt(new THREE.Vector3(0, 0, 0), 0, null); b.placeAt(new THREE.Vector3(0, 0, 1.2), Math.PI, null); a.vel.set(0, 0, 10); b.vel.set(0, 0, -10); return [a, b]; };
  let [a, b] = pair(); a.massMul = 5; resolveCarCollisions([a, b]);
  ok(a.vel.z > 3 && b.vel.z > 10, `massMul 5 ploughs through (vz ${fmt(a.vel.z)} / ${fmt(b.vel.z)})`);
  [a, b] = pair(); b.noCollide = true; ok(resolveCarCollisions([a, b]) === 0 && a.vel.z === 10 && b.pos.z === 1.2, 'noCollide cars are skipped');
  [a, b] = pair(); b.pos.z = 2.5; ok(resolveCarCollisions([a, b]) === 0, 'cars 2.5 apart do not touch');
  b.sizeMul = 2.5; b.frozen = true; b.update(DT, null); b.frozen = false; ok(resolveCarCollisions([a, b]) > 0, 'sizeMul 2.5 makes them touch');
  console.log(`  draft top ${fmt(draftTop)} (x1.09), boostMul 2 top ${fmt(want)}, glide ${fmt(f1.t, 2)} s vs ${fmt(f0.t, 2)} s, gripMul radius ${fmt(radiusWith(0.5))} / ${fmt(radiusWith(1))} / ${fmt(radiusWith(1.6))}`);
}

// ------------------------------------------------------------------------------------- (j) drift charge
console.log('\n(j) drift charge: tiers, boost on release, a held slide stays controllable');
ok(DRIFT_TIERS.join() === '0.6,1.3,2.2' && DRIFT_BOOST.join() === '0.5,0.9,1.4' && TRICK_TIME === 0.5, 'DRIFT_TIERS / DRIFT_BOOST / TRICK_TIME exported');
for (const def of CARS) {
  // wide corner: hold the handbrake under power at half steer for 2.6 s (an arc of radius ~20-35)
  const car = planeCar(def.id, def.topSpeed * 0.95);
  const tiers = []; let maxSlip = 0, minV = 99, t = 0, ang = 0, dist = 0, prev = 0, chargeMono = true, lastCh = 0;
  step(car, Math.round(2.6 / DT), { throttle: 1, steer: 0.5, handbrake: true }, null, () => {
    t += DT; const v = Math.hypot(car.vel.x, car.vel.z);
    if (car.driftTier > tiers.length) tiers.push(t);
    if (car.driftCharge < lastCh) chargeMono = false; lastCh = car.driftCharge;
    if (t > 0.5) { maxSlip = Math.max(maxSlip, Math.abs(car.sideSpeed) / v); minV = Math.min(minV, v); const a = Math.atan2(car.vel.x, car.vel.z); let d = a - prev; d = Math.atan2(Math.sin(d), Math.cos(d)); ang += d; dist += v * DT; prev = a; } else prev = Math.atan2(car.vel.x, car.vel.z);
  });
  const R = dist / Math.abs(ang);
  ok(tiers.length === 3 && car.driftTier === 3 && chargeMono, `${def.id}: tier 3 after a 2.6 s slide (tiers at ${tiers.map((x) => fmt(x, 2)).join(', ')})`);
  ok(maxSlip < 0.6 && minV > 0.6 * def.topSpeed && R > 12 && R < 45, `${def.id}: slide under control (slip ${fmt(Math.asin(Math.min(1, maxSlip)) * 57.3, 0)} deg, min speed ${fmt(minV)}, radius ${fmt(R)})`);
  // steering still shapes the line: more lock = tighter, less = wider
  const arc = (steer) => { const c = planeCar(def.id, def.topSpeed * 0.9); step(c, 60, { throttle: 1, steer, handbrake: true }); let a0 = Math.atan2(c.vel.x, c.vel.z), an = 0, d = 0; step(c, 60, { throttle: 1, steer, handbrake: true }, null, () => { const a = Math.atan2(c.vel.x, c.vel.z); let dd = a - a0; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); an += dd; a0 = a; d += Math.hypot(c.vel.x, c.vel.z) * DT; }); return d / Math.abs(an); };
  const r3 = arc(0.3), r6 = arc(0.6), r10 = arc(1);
  ok(r3 > r6 * 1.3 && r6 > r10 * 1.05, `${def.id}: steering shapes the slide (R ${fmt(r3)} / ${fmt(r6)} / ${fmt(r10)} at steer 0.3 / 0.6 / 1)`);
  // release: the boost is paid on that step
  car.controls.handbrake = false; car.controls.steer = 0; car.update(DT, null);
  ok(car.driftBoost === 3 && car.boostTime >= DRIFT_BOOST[2] - 1e-9 && car.driftCharge === 0 && car.driftTier === 0, `${def.id}: release pays tier 3 (driftBoost ${car.driftBoost}, boost ${fmt(car.boostTime, 2)} s)`);
  car.update(DT, null); ok(car.driftBoost === 0, `${def.id}: driftBoost is a one-step flag`);
  let vmax = 0; step(car, 75, { throttle: 1, steer: 0, handbrake: false }, null, () => { vmax = Math.max(vmax, car.speed); });
  ok(vmax > def.topSpeed * 1.2 && Math.abs(car.slip) < 1.5 && !car.drifting, `${def.id}: straightens up and boosts (${fmt(vmax)})`);
  if (def.id === 'mudmuffin' || def.id === 'brassknuckle') console.log(`  ${def.id.padEnd(13)} tiers at ${tiers.map((x) => fmt(x, 2)).join(' / ')} s, slip <= ${fmt(Math.asin(maxSlip) * 57.3, 0)} deg, speed >= ${fmt(minV)} of ${def.topSpeed}, radius ${fmt(R)} (steer 0.3 / 0.6 / 1: ${fmt(r3)} / ${fmt(r6)} / ${fmt(r10)}), boosted to ${fmt(vmax)}`);
}
{
  const def = CARS[3];
  const slideFor = (sec, after) => { const car = planeCar(def.id, def.topSpeed * 0.95); step(car, Math.round(sec / DT), { throttle: 1, steer: 0.6, handbrake: true }); if (after) after(car); return car; };
  // tier 1 / 2 pay their own boost; a slide shorter than tier 1 pays nothing
  for (const [sec, tier] of [[0.4, 0], [0.9, 1], [1.6, 2]]) {
    const car = slideFor(sec); car.controls.handbrake = false; car.update(DT, null);
    ok(car.driftBoost === tier && (tier ? Math.abs(car.boostTime - DRIFT_BOOST[tier - 1]) < 1e-9 : car.boostTime === 0), `a ${sec} s slide pays tier ${tier} (got ${car.driftBoost}, boost ${fmt(car.boostTime, 2)})`);
  }
  // without the handbrake edge: easing off the steering ends the slide after the grace time
  let car = slideFor(1.6); let paid = 0, n = 0;
  step(car, 60, { throttle: 1, steer: 0, handbrake: true }, null, () => { n++; if (car.driftBoost) { paid = car.driftBoost; return false; } });
  ok(paid === 2 && n * DT > 0.15, `straightening up ends the slide (tier ${paid} after ${fmt(n * DT, 2)} s)`);
  // lost: spin-out, hard car hit, slowing right down
  car = slideFor(1.6); car.spinTime = 0.5; car.update(DT, null); ok(car.driftCharge === 0 && car.driftTier === 0 && car.driftBoost === 0, 'a spin-out loses the charge');
  car = slideFor(1.6); car.carHit = 8; car.update(DT, null); ok(car.driftCharge === 0 && car.driftBoost === 0, 'a hard car hit loses the charge');
  car = slideFor(1.6); car.carHit = 3; car.update(DT, null); ok(car.driftTier === 2, 'a light touch keeps it');
  car = slideFor(1.6); step(car, 90, { throttle: -1, steer: 0.6, handbrake: true }); ok(car.driftCharge === 0 && car.boostTime === 0, 'braking down below the speed threshold loses the charge');
  // off the throttle the charge waits
  car = slideFor(1.0); const ch = car.driftCharge; step(car, 6, { throttle: 0, steer: 0.6, handbrake: true }); ok(car.driftCharge === ch && car.driftTier === 1, 'no throttle, no charge (but it is kept)');
  // a wall hit above 6 loses it
  car = new Car(def.id); const s = track.sample(0.02), h = Math.atan2(s.tangent.x, s.tangent.z);
  car.placeAt(s.pos, h, track); car.vel.set(Math.sin(h) * 30, 0, Math.cos(h) * 30);
  let wall = 0, had = 0; step(car, 240, { throttle: 1, steer: 0.45, handbrake: true }, track, () => { had = Math.max(had, car.driftCharge); if (car.wallHit > 6) { wall = car.wallHit; return false; } });
  ok(wall > 6 && had > 0.2 && car.driftCharge === 0 && car.driftBoost === 0, `a wall hit of ${fmt(wall)} loses the charge (had ${fmt(had, 2)} s)`);
  // an ordinary corner: the mock track's R10 hairpin, handbrake held from turn-in to the exit
  let best = 0, hits = 0, maxLat = 0;
  for (const id of ['pipsqueak', 'mudmuffin', 'gruffstomper', 'needlenine']) {
    car = new Car(id); const s0 = track.sample(0.10); car.placeAt(s0.pos, Math.atan2(s0.tangent.x, s0.tangent.z), track);
    let tier = 0, paid = 0, w = 0;
    step(car, 9 * 60, null, track, () => {
      const sp = track.sample(car.trackT + 9 / track.length);
      let e = Math.atan2(sp.pos.x - car.pos.x, sp.pos.z - car.pos.z) - Math.atan2(car.vel.x, car.vel.z || 1e-9); e = Math.atan2(Math.sin(e), Math.cos(e));
      const inCorner = car.trackT > 0.185 && car.trackT < 0.255;
      car.controls.steer = Math.max(-1, Math.min(1, e * 2.5)); car.controls.handbrake = inCorner;
      car.controls.throttle = car.trackT > 0.16 && car.trackT < 0.185 && car.speed > car.def.topSpeed * 0.72 ? -1 : 1;
      tier = Math.max(tier, car.driftTier); if (car.driftBoost) paid = car.driftBoost; w = Math.max(w, car.wallHit); maxLat = Math.max(maxLat, Math.abs(car.lateral));
      return car.trackT < 0.3;
    });
    ok(paid >= 1 && w < 6, `${id}: hairpin drift pays a boost (tier ${paid}, wall ${fmt(w)})`);
    best = Math.max(best, paid); hits = Math.max(hits, w);
  }
  console.log(`  mock hairpin (R ${fmt(track.minRadius)}): boost paid for every car, best tier ${best}, worst wall touch ${fmt(hits)}, max lateral ${fmt(maxLat, 2)}`);
}

// ------------------------------------------------------------------------------------- (k) tricks
console.log('\n(k) air tricks, landing flags and landing boost');
{
  const def = CARS[3];
  const upright = (car) => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(car.mesh.rotation.x, car.heading, 0, 'YXZ')); return car.mesh.quaternion.angleTo(q) < 1e-6 && Math.abs(car.mesh.position.y - car.pos.y) < 1e-9; };
  /** launch at 25 u/s; `hold(t, car)` -> controls for the flight. Returns what happened. */
  const run = (vy, hold, setup) => {
    const car = planeCar(def.id, 25); if (setup) setup(car); car.launch(vy);
    const r = { car, done: [], landed: 0, failed: false, clean: false, tilt: 0, boost: 0, vBefore: 0, vAfter: 0, started: -1, air: 0, h0: car.heading, onLandUpright: false };
    let t = 0;
    for (let i = 0; i < 600; i++) {
      Object.assign(car.controls, { throttle: 0, steer: 0, handbrake: false }, hold(t, car));
      const v0 = Math.hypot(car.vel.x, car.vel.z), boostBefore = car.boostTime;
      car.update(DT, null); checkCar(car, 'trick'); t += DT;
      if (car.trick && r.started < 0) r.started = t;
      if (car.trick) { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(car.mesh.rotation.x, car.heading, 0, 'YXZ')); r.tilt = Math.max(r.tilt, car.mesh.quaternion.angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, car.heading, 0, 'YXZ')))); }
      if (car.trickDone) r.done.push(car.trickDone);
      if (car.onGround) {
        r.landed = car.trickLanded; r.failed = car.trickFailed; r.clean = car.cleanLanding; r.air = car.lastAir; r.boost = car.boostTime;
        r.vBefore = v0; r.vAfter = Math.hypot(car.vel.x, car.vel.z); r.onLandUpright = upright(car) || car.trickFailed; r.trickNull = car.trick === null; r.airTricks = car.airTricks;
        break;
      }
    }
    return r;
  };
  // one rotation per trick, picked by the inputs at the moment it starts
  const picks = [[{}, 'spin'], [{ throttle: 1 }, 'frontflip'], [{ throttle: -1 }, 'backflip'], [{ steer: 1 }, 'roll-left'], [{ steer: -1 }, 'roll-right']];
  for (const [inp, name] of picks) {
    const r = run(12, (t) => (t > 0.1 && t < 0.3 ? { ...inp, handbrake: true } : {}));
    ok(r.done.length === 1 && r.done[0] === name && r.landed === 1 && !r.failed, `${name}: done once and landed (${r.done.join()}, landed ${r.landed})`);
    ok(Math.abs(r.boost - 0.75) < 1e-9, `${name}: landing boost 0.75 s (got ${fmt(r.boost, 2)})`);
    ok(r.tilt > 2.5 && r.onLandUpright && r.trickNull && r.airTricks === 0, `${name}: the mesh turns right round (max ${fmt(r.tilt, 2)} rad) and is upright on the ground`);
    ok(name.startsWith('roll') || Math.abs(r.car.heading - r.h0) < 1e-9, `${name}: heading untouched`);
    ok(r.started > 0.12 && r.started < 0.2, `${name}: starts after 0.12 s of air (${fmt(r.started, 2)})`);
  }
  // timing: one rotation = TRICK_TIME
  { const car = planeCar(def.id, 25); car.launch(14); let t0 = -1, t1 = -1, t = 0;
    step(car, 600, null, null, () => { t += DT; car.controls.handbrake = t > 0.3 && t < 0.4; if (car.trick && t0 < 0) t0 = t; if (car.trickDone && t1 < 0) t1 = t; return !car.onGround; });
    ok(Math.abs(t1 - t0 - TRICK_TIME) < 2 * DT, `a rotation takes ${fmt(t1 - t0, 3)} s (TRICK_TIME ${TRICK_TIME})`); }
  // chaining: holding on starts the next rotation; two landed -> min(1.5, 0.45 + 0.3 n)
  let r = run(20, (t, car) => ({ handbrake: car.airTricks < 2 && !(car.airTricks === 1 && car.trick && car.trick.progress > 0.5) || t < 0.2, throttle: 1 }));
  ok(r.done.length === 2 && r.landed === 2 && Math.abs(r.boost - 1.05) < 1e-9 && !r.failed, `two chained flips land: boost ${fmt(r.boost, 2)} s (done ${r.done.join()})`);
  r = run(36, (t, car) => ({ handbrake: t < 1.9 }));
  ok(r.landed === 4 && Math.abs(r.boost - 1.5) < 1e-9, `four spins: boost capped at 1.5 s (landed ${r.landed}, boost ${fmt(r.boost, 2)})`);
  // failed: touching down in the middle of a rotation
  r = run(10, (t) => ({ handbrake: t > 0.36 }));
  ok(r.failed && r.landed === 0 && r.boost === 0 && !r.clean && r.done.length === 0, `landing half way round fails (failed ${r.failed}, boost ${fmt(r.boost, 2)})`);
  ok(Math.abs(r.vAfter / r.vBefore - 0.8) < 0.02, `a failed trick costs 20 % speed (${fmt(r.vBefore)} -> ${fmt(r.vAfter)})`);
  { const car = r.car; let maxRoll = 0; step(car, 20, { throttle: 1, handbrake: false }, null, () => { maxRoll = Math.max(maxRoll, Math.abs(car.mesh.rotation.z)); }); ok(maxRoll > 0.03, 'wobble after a failed trick');
    step(car, 30, { throttle: 1 }); ok(upright(car) && Math.abs(car.mesh.rotation.z) < 1e-9, 'wobble over after 0.45 s: mesh upright'); }
  // a failed trick also loses a drift charge that was running
  // snap: a rotation >= 70 % done at touchdown counts
  r = run(10, (t) => ({ handbrake: t > 0.2 && t < 0.3 }));
  ok(!r.failed && r.landed === 1 && r.done.length === 1 && r.onLandUpright, `a rotation ${'>'}= 70 % done snaps to done on touchdown (landed ${r.landed})`);
  // clean landing without tricks
  r = run(8, () => ({ throttle: 1 }));
  ok(r.clean && r.landed === 0 && Math.abs(r.boost - 0.3) < 1e-9 && Math.abs(r.air - 16 / 30) < 0.04, `clean landing after ${fmt(r.air, 2)} s of air: boost ${fmt(r.boost, 2)} s`);
  r = run(5, () => ({ throttle: 1 }));
  ok(!r.clean && r.boost === 0, `a ${fmt(r.air, 2)} s hop is not a clean landing`);
  r = run(8, (t, car) => { if (t > 0.1 && t < 0.13) car.heading = 0.4; return { throttle: 1 }; });
  ok(!r.clean && r.boost === 0, 'landing 23 deg sideways is not clean');
  r = run(8, (t, car) => { if (t > 0.1 && t < 0.13) car.heading = 0.2; return { throttle: 1 }; });
  ok(r.clean, 'landing 11 deg off is still clean');
  // no trick: too low / too early, while spinning, while gliding
  r = run(4, () => ({ handbrake: true })); ok(r.started < 0 && r.done.length === 0, 'no trick on a hop lower than 0.7');
  r = run(12, () => ({ handbrake: true }), (car) => { car.spinTime = 2; }); ok(r.started < 0, 'no trick while spinning');
  r = run(12, () => ({ handbrake: true }), (car) => { car.glideTime = 30; }); ok(r.started < 0 && r.car.glideTime === 0, 'no trick while gliding');
  // puppets keep the defaults
  { const car = planeCar(def.id, 20); car.puppet = true; car.onGround = false; car.pos.y = 3; car.controls.handbrake = true;
    for (let i = 0; i < 30; i++) car.update(DT, null);
    ok(car.trick === null && car.driftTier === 0 && car.driftBoost === 0 && car.trickDone === '' && car.trickLanded === 0 && !car.trickFailed && !car.cleanLanding && !car.freeFlight, 'puppet: stunt state stays at its defaults'); }
  console.log(`  5 tricks x (done, landed, boost 0.75 s, upright), chain x2 -> 1.05 s, x4 -> 1.5 s, half rotation fails (speed x0.8, wobble), 70 % snaps, clean landing 0.3 s`);
}

// ------------------------------------------------------------ (l) ramps v2, shortcut free flight, surfaces
console.log('\n(l) ramps v2 (profile, exitSlope, hEnd), shortcut free flight, surfaces  [mock track]');
{
  const def = CARS[3];
  /** drive straight at a ramp of the mock track (placed on the back straight) from `back` units before it */
  const over = (trk, speed, back = 6, boost = 0) => {
    const r = trk.ramps[0], car = new Car(def.id);
    car.placeAt(new THREE.Vector3(r.x - r.fx * back, 0, r.z - r.fz * back), r.heading, trk);
    car.vel.set(r.fx * speed, 0, r.fz * speed); car.boostTime = boost;
    const o = { car, jump: 0, peak: 0, wall: 0, air: 0, free: false, maxOut: 0, landed: false, short: false, off: false, from: null, dist: 0, tLand: -1 };
    let left = false;
    step(car, 5 * 60, { throttle: 1, steer: 0, handbrake: false }, trk, () => {
      if (car.rampJump) { o.jump = car.rampJump; o.from = car.pos.clone(); }
      o.wall = Math.max(o.wall, car.wallHit); o.peak = Math.max(o.peak, car.height);
      if (!car.onGround) { left = true; o.air += DT; o.free = o.free || car.freeFlight; o.maxOut = Math.max(o.maxOut, Math.abs(car.lateral) - car.halfWidth); }
      if (car.shortcutLanded) o.short = true; if (car.offTrack) o.off = true;
      const d = (car.pos.x - r.x) * r.fx + (car.pos.z - r.z) * r.fz;
      if (left && car.onGround && d > r.len) { o.landed = true; o.dist = d - r.len; o.tLand = car.trackT; return false; }
    });
    return o;
  };
  // defaults: a ramp object without type / profile / hEnd / exitSlope is today's wedge
  const tK = createMockTrack({ obstacles: false, ramps: [{ t: 0.55, type: 'kicker' }] }), tL = createMockTrack({ obstacles: false, ramps: [{ t: 0.55, type: 'kicker' }], legacyRamps: true });
  const k1 = over(tK, 32), k0 = over(tL, 32);
  ok(k1.jump > 0 && Math.abs(k1.dist - k0.dist) < 1e-9 && Math.abs(k1.peak - k0.peak) < 1e-9, `kicker with and without the v2 fields flies the same (${fmt(k1.dist, 2)} vs ${fmt(k0.dist, 2)})`);
  // mega: exitSlope (steeper than h / len) gives the lift
  const tM = createMockTrack({ obstacles: false, ramps: [{ t: 0.55, type: 'mega' }] });
  const m1 = over(tM, 42), rM = tM.ramps[0];
  const vyWant = m1.jump * rM.exitSlope * 1.05 + 2;
  ok(m1.jump > 0 && rM.exitSlope > rM.h / rM.len * 1.3 && m1.air > 2 * vyWant / GRAVITY - 0.1 && m1.peak > k1.peak + 1, `mega launches with exitSlope (air ${fmt(m1.air, 2)} s, peak ${fmt(m1.peak, 2)}, ${fmt(m1.dist)} u)`);
  // table: hEnd 0 -> never lip-launched, flown / driven over at any speed
  const tT = createMockTrack({ obstacles: false, ramps: [{ t: 0.55, type: 'table' }] });
  for (const v of [12, 30, 46]) { const o = over(tT, v); ok(o.jump === 0 && o.landed && o.wall === 0 && o.car.speed > 8, `table at ${v}: no lip launch, lands beyond it (air ${fmt(o.air, 2)} s, peak ${fmt(o.peak, 2)})`); }
  { const car = new Car(def.id), r = tT.ramps[0]; car.placeAt(new THREE.Vector3(r.x + r.fx * (r.len + 4), 0, r.z + r.fz * (r.len + 4)), r.heading + Math.PI, tT); let top = 0, w = 0;
    step(car, 150, { throttle: 0.5 }, tT, () => { top = Math.max(top, car.height + (tT.rampContact(car.pos.x, car.pos.z, 0) || { h: 0 }).h); w = Math.max(w, car.wallHit); });
    ok(w === 0 && top > 1.2, `a table can be climbed from its far end too (top ${fmt(top, 2)})`); }
  // shortcut ramp: free flight across the infield
  const tS = createMockTrack({ obstacles: false, halfWidth: 12, ramps: [{ t: 0.124, lat: -4, type: 'mega', yaw: -1.2, shortcut: true }] });
  const fast = over(tS, 40, 1.5, 2), slow = over(tS, 22, 1.5), rS = tS.ramps[0];
  ok(fast.jump > 0 && fast.free && fast.maxOut > 1 && fast.wall === 0, `shortcut: free flight leaves the road without a wall (out by ${fmt(fast.maxOut)} u, wall ${fmt(fast.wall)})`);
  let dT = fast.tLand - rS.t; dT -= Math.floor(dT);
  ok(fast.short && !fast.off && !fast.car.freeFlight && dT > 0.08 && dT < 0.3, `shortcut: lands on the other leg (t ${fmt(rS.t, 3)} -> ${fmt(fast.tLand, 3)}, ${fmt(fast.dist)} u flight), shortcutLanded`);
  ok(Math.abs(fast.car.lateral) < 12 && fast.car.height < 1e-9, 'shortcut: on the road surface after landing');
  ok(slow.jump > 0 && slow.free && slow.off && !slow.short && !slow.car.freeFlight, `shortcut: a slow jump falls short -> offTrack (${fmt(slow.dist)} u flight)`);
  { const c = fast.car; c.update(DT, tS); ok(!c.shortcutLanded && !c.offTrack, 'shortcutLanded / offTrack are one-step flags'); }
  { const c = slow.car; const s0 = tS.sample(c.trackT); c.placeAt(s0.pos, Math.atan2(s0.tangent.x, s0.tangent.z), tS); c.update(DT, tS); ok(!c.freeFlight && !c.offTrack && Math.abs(c.lateral) < 0.01, 'placeAt (rescue) puts it back on the road'); }
  // a normal ramp never sets freeFlight, and walls still apply in the air
  ok(!k1.free && !m1.free, 'ordinary ramps: no free flight');
  // surfaces
  const sand = { t0: 0.5, t1: 0.62, lat0: -7, lat1: 0, kind: 'sand', grip: 0.5, drag: 0.25, bump: 0.6, color: 0xddcc88 };
  const tSf = createMockTrack({ obstacles: false, surfaces: [sand] });
  const onLat = (lat, boost) => { const c = new Car(def.id), s0 = tSf.sample(0.49); c.placeAt(s0.pos.clone().addScaledVector(s0.right, lat), Math.atan2(s0.tangent.x, s0.tangent.z), tSf);
    c.vel.set(s0.tangent.x * def.topSpeed, 0, s0.tangent.z * def.topSpeed); let seen = null, vEnd = 0, shake = 0;
    step(c, 200, null, tSf, () => { const sp = tSf.sample(c.trackT + 8 / tSf.length); let e = Math.atan2(sp.pos.x + sp.right.x * lat - c.pos.x, sp.pos.z + sp.right.z * lat - c.pos.z) - c.heading; e = Math.atan2(Math.sin(e), Math.cos(e));
      c.controls.throttle = 1; c.controls.steer = Math.max(-1, Math.min(1, e * 3)); if (boost) c.boostTime = 1;
      if (c.surface) { seen = c.surface; vEnd = c.speed; shake = Math.max(shake, Math.abs(c.mesh.userData.body.position.y)); } return c.trackT < 0.61; });
    return { c, seen, vEnd, shake }; };
  const inS = onLat(-3.5), outS = onLat(3.5), inB = onLat(-3.5, true);
  ok(inS.seen === sand && outS.seen === null, 'car.surface = track.surfaceAt(t, lateral)');
  ok(Math.abs(inS.vEnd - def.topSpeed * 0.75) < 0.6 && Math.abs(inS.c.topSpeedNow - def.topSpeed * 0.75) < 1e-6, `drag 0.25 caps the top speed at ${fmt(inS.vEnd)} (x0.75 = ${fmt(def.topSpeed * 0.75)})`);
  ok(Math.abs(inB.vEnd - def.topSpeed * BOOST_TOP * 0.875) < 0.8, `half the drag while boosting (${fmt(inB.vEnd)} vs ${fmt(def.topSpeed * BOOST_TOP * 0.875)})`);
  ok(inS.shake > 0.004, `bump shakes the body (${fmt(inS.shake, 3)})`);
  { const c = outS.c; step(c, 30, { throttle: 1 }, tSf); ok(c.surface === null, 'surface is null again off the zone'); }
  const ice = { t0: 0, t1: 1, lat0: -99, lat1: 99, kind: 'ice', grip: 0.38, drag: 0, bump: 0, color: 0xffffff };
  const flat = (surf) => ({ length: 1000, project: () => ({ t: 0.5, lateral: 0, y: 0, halfWidth: 1e6 }), sample: () => ({ pos: new THREE.Vector3(), tangent: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(1, 0, 0), halfWidth: 1e6 }), surfaceAt: () => surf });
  const rad = (surf) => { const c = planeCar(def.id, def.topSpeed), tr = flat(surf); step(c, 90, { throttle: 1, steer: 1 }, tr); let a0 = Math.atan2(c.vel.x, c.vel.z), an = 0, d = 0; step(c, 60, { throttle: 1, steer: 1 }, tr, () => { const a = Math.atan2(c.vel.x, c.vel.z); let dd = a - a0; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); an += dd; a0 = a; d += Math.hypot(c.vel.x, c.vel.z) * DT; }); return d / Math.abs(an); };
  ok(rad(ice) > rad(null) * 1.6, `grip 0.38 widens the turn (R ${fmt(rad(ice))} vs ${fmt(rad(null))})`);
  console.log(`  kicker ${fmt(k1.dist)} u / mega ${fmt(m1.dist)} u (peak ${fmt(m1.peak, 2)}, ${fmt(m1.air, 2)} s) / table driven over; shortcut: ${fmt(fast.dist)} u free flight lands at t ${fmt(fast.tLand, 3)}, slow ${fmt(slow.dist)} u -> offTrack; sand top ${fmt(inS.vEnd)} (boost ${fmt(inB.vEnd)}), ice radius ${fmt(rad(ice))} vs ${fmt(rad(null))}`);
}

// ------------------------------------------------------------------------------------- (m) paints + ghost
console.log('\n(m) paints, accent override, ghost mesh');
{
  const names = new Set(), n = CARS.reduce((a, d) => a + (d.paints || []).length, 0);
  for (const def of CARS) {
    const P = def.paints || [];
    ok(P.length === 4 && P[0].id === 'stock' && P[0].color === def.color && P[0].accent === def.accent, `${def.id}: 4 paints, index 0 = stock look`);
    ok(new Set(P.map((p) => p.id)).size === 4 && P.every((p) => p.id && p.name && /^#[0-9a-f]{6}$/i.test(p.color) && /^#[0-9a-f]{6}$/i.test(p.accent)), `${def.id}: paint ids / names / colours`);
    P.forEach((p) => names.add(p.name));
    for (const p of P) {
      const g = createCarMesh(def.id, p.color, p.accent);
      let bad = false; g.traverse((o) => { if (o.isMesh) { const a = o.geometry.attributes.position.array; for (let i = 0; i < a.length; i += 97) if (!Number.isFinite(a[i])) bad = true; if (o.userData.shadowPart && !o.castShadow) bad = true; } });
      ok(!bad && g.userData.color === p.color && g.userData.accent === p.accent && g.userData.wheels.length === 4, `${def.id} / ${p.id}: mesh`);
      g.userData.dispose();
    }
    const solid = createCarMesh(def.id), ghost = createCarMesh(def.id, P[1].color, P[1].accent, { ghost: true });
    const mats = new Set(), solidMats = new Set(); let okGhost = true, meshes = 0;
    solid.traverse((o) => { if (o.isMesh) solidMats.add(o.material); });
    ghost.traverse((o) => { if (!o.isMesh) return; meshes++; mats.add(o.material); const m = o.material; if (o.castShadow || !m.transparent || m.depthWrite || Math.abs(m.opacity - 0.35) > 1e-9 || solidMats.has(m)) okGhost = false; });
    ok(okGhost && meshes >= 6 && ghost.userData.ghost === true && [...mats].every((m) => ghost.userData.materials.includes(m)), `${def.id}: ghost mesh is translucent, shadowless, with its own materials`);
    ok(ghost.userData.wheels.length === 4 && ghost.userData.body && ghost.userData.steerPivots.length === 2, `${def.id}: ghost keeps the mesh layout`);
    ghost.userData.dispose();
    const car = new Car(def.id, { name: 'P', color: P[2].color, accent: P[2].accent });
    ok(car.color === P[2].color && car.accent === P[2].accent && car.mesh.userData.accent === P[2].accent && new Car(def.id).accent === def.accent, `${def.id}: new Car(id, { color, accent })`);
  }
  ok(names.size === n && n === CARS.length * 4, `paint names are unique (${names.size} / ${n})`);
  ok(createCarMesh('ionwisp', null, null, { ghost: true, opacity: 0.2 }).userData.materials.every((m) => m.opacity === 0.2), 'ghost opacity option');
  console.log(`  ${n} paints (${CARS.map((d) => d.paints.map((p) => p.name).join(' / ')).slice(0, 2).join(' | ')} | ...), ghost meshes for all 8 cars`);
}

// ------------------------------------------------------------------------------ (n) AI: the new behaviours
console.log('\n(n) AI: ramps (never a shortcut), tricks, drift boosts, hazards, slow surfaces, wantsSpecial');
{
  /** a seeded AI drives `seconds` alone; `each(car, ai, i)` after every step; `noDrift` keeps the handbrake off */
  const drive = (trk, carId, skill, seconds, each = null, noDrift = false) => {
    const car = new Car(carId), g = trk.startGrid[0];
    car.placeAt(g.pos, g.heading, trk);
    const ai = new AIDriver(car, { skill, seed: 3 });
    const o = { car, ai, laps: 0, hard: 0, boosts: 0, landed: 0, failed: 0, jumps: 0, free: 0, special: 0, badSpecial: 0, drifted: false, surfT: 0, airBrake: 0 };
    let last = car.trackT;
    for (let i = 0; i < seconds * 60; i++) {
      if (noDrift) ai._driftCool = 9;
      if (trk.setHazardTime) trk.setHazardTime(i * DT);
      ai.update(DT, trk, [car]); car.update(DT, trk); checkCar(car, 'ai');
      let d = car.trackT - last; d -= Math.round(d); o.laps += d; last = car.trackT;
      if (car.wallHit > 6) o.hard++;
      if (car.driftBoost) o.boosts++;
      if (car.trickLanded) o.landed += car.trickLanded;
      if (car.trickFailed) o.failed++;
      if (car.rampJump > 0) o.jumps++;
      if (car.freeFlight) o.free++;
      if (ai._drift >= 0) o.drifted = true;
      if (car.surface) o.surfT += DT;
      if (!car.onGround && car.controls.handbrake) o.airBrake++;
      if (ai.wantsSpecial) {              // the race reads + clears it
        o.special++; ai.wantsSpecial = false;
        if (!car.onGround || car.spinTime > 0 || car.speed < car.def.topSpeed * 0.45 || Math.abs(car.controls.steer) > 0.75) o.badSpecial++;
      }
      if (each) each(car, ai, i);
    }
    return o;
  };

  // --- shortcut ramps are never taken; the same ramp square to the road is
  {
    let lane = 0, pl = 0;
    drive(createMockTrack({ obstacles: false, halfWidth: 12 }), 'mudmuffin', 0.9, 40, (car) => { if (pl < 0.124 && car.trackT >= 0.124 && car.trackT < 0.2) lane = car.lateral; pl = car.trackT; });
    lane = Math.round(lane);
    const out = [];
    for (const skill of [0.9, 0.6, 0.3]) {
      const tS = createMockTrack({ obstacles: false, halfWidth: 12, ramps: [{ t: 0.124, lat: lane, type: 'mega', yaw: -1.2, shortcut: true }] });
      const s = drive(tS, 'mudmuffin', skill, 60);
      ok(s.jumps === 0 && s.free === 0 && s.hard === 0 && s.laps > 2, `AI ${skill}: a shortcut ramp on its line is driven round (jumps ${s.jumps}, free flight steps ${s.free}, hard wall hits ${s.hard}, laps ${fmt(s.laps, 2)})`);
      const tN = createMockTrack({ obstacles: false, halfWidth: 12, ramps: [{ t: 0.124, lat: lane, type: 'mega' }] });
      const n = drive(tN, 'mudmuffin', skill, 60);
      ok(n.jumps >= 2 && n.failed === 0 && n.hard === 0, `AI ${skill}: the same mega ramp square to the road is jumped (jumps ${n.jumps}, failed tricks ${n.failed})`);
      ok(skill > 0.4 ? n.landed >= 2 : n.landed === 0 && n.airBrake === 0, `AI ${skill}: tricks on the mega ramp only above skill 0.4 (landed ${n.landed})`);
      out.push(`skill ${skill}: 0 / ${n.jumps} jumps, ${n.landed} tricks`);
    }
    console.log(`  mock shortcut vs square mega ramp at lane ${lane}  ->  ${out.join('  |  ')}`);
  }

  // --- real tracks: tricks never fail, drifts pay and do not cost time, no hard wall hits, ramps are used
  {
    const ids = quick ? [TRACKS[0].id] : TRACKS.map((t) => t.id);
    let with_ = 0, without = 0, boosts = 0, landed = 0, megaSeen = 0, megaTaken = 0, tableSeen = 0, tableTaken = 0, kickTaken = 0, specials = 0;
    for (const id of ids) {
      const trk = buildTrack(id);
      const vis = trk.ramps.map(() => 0);
      const seen = (car) => trk.ramps.forEach((r, i) => { const dx = car.pos.x - r.x, dz = car.pos.z - r.z, u = dx * r.fx + dz * r.fz, v = dx * r.lx + dz * r.lz; if (u > 0.2 * r.len && u < 0.8 * r.len && Math.abs(v) < r.hw && car.height < 0.3) vis[i]++; });
      const a = drive(trk, 'mudmuffin', 0.9, 70, seen), b = drive(trk, 'mudmuffin', 0.9, 70, null, true), c = drive(trk, 'brassknuckle', 0.9, 70, seen);
      const e = drive(trk, 'mudmuffin', 0.45, 50), z = drive(trk, 'mudmuffin', 0.3, 50);
      with_ += a.laps; without += b.laps; boosts += a.boosts + c.boosts; landed += a.landed + c.landed; specials += a.special;
      trk.ramps.forEach((r, i) => {
        if (r.shortcut === true) { ok(!vis[i], `${id}: the AI stays off shortcut ramp ${i}`); return; }
        if (r.type === 'mega') { megaSeen++; if (vis[i]) megaTaken++; } else if (r.type === 'table') { tableSeen++; if (vis[i]) tableTaken++; } else if (vis[i]) kickTaken++;
      });
      ok(a.failed + c.failed + e.failed + z.failed === 0, `${id}: an AI trick was not finished before landing (${a.failed + c.failed + e.failed + z.failed})`);
      ok(a.landed >= 1 && c.landed >= 1, `${id}: hard AI lands tricks (${a.landed}, ${c.landed})`);
      ok(z.landed === 0 && z.airBrake === 0, `${id}: AI below skill 0.4 does no tricks`);
      ok(a.free + c.free + e.free === 0, `${id}: the AI never leaves the road on a shortcut ramp`);
      ok(a.hard === 0 && c.hard === 0, `${id}: hard AI hits a wall hard (${a.hard}, ${c.hard} steps)`);
      ok(!e.drifted && !z.drifted, `${id}: easy AI does not handbrake-drift`);
      ok(a.badSpecial + c.badSpecial + e.badSpecial === 0, `${id}: wantsSpecial fired in a corner / in the air / in a spin`);
      console.log(`  ${id.padEnd(8)} hard AI 70 s: ${fmt(a.laps, 3)} laps with drifts (${a.boosts} boosts), ${fmt(b.laps, 3)} without; tricks landed ${a.landed} + ${c.landed}, failed 0; ramps ${trk.ramps.map((r, i) => `${r.type || 'kicker'}:${vis[i] ? 'taken' : 'passed'}`).join(' ')}; wantsSpecial x${a.special}`);
      trk.dispose();
    }
    ok(boosts >= 2 * ids.length, `hard AI earns drift boosts on the real tracks (${boosts})`);
    ok(with_ >= without * 0.997, `drifting costs the hard AI time: ${fmt(with_, 3)} laps vs ${fmt(without, 3)} without`);
    ok(specials >= 3 * ids.length, `wantsSpecial fires on the straights (${specials})`);
    if (!quick) {
      ok(kickTaken >= 3, `hard AI takes kicker ramps (${kickTaken})`);
      ok(megaSeen === 0 || megaTaken >= 1, `hard AI takes a mega ramp (${megaTaken} of ${megaSeen})`);
      ok(tableSeen === 0 || tableTaken >= 1, `hard AI drives over a table (${tableTaken} of ${tableSeen})`);
    }
    console.log(`  all tracks: ${fmt(with_, 3)} laps with drifts vs ${fmt(without, 3)} without (${pct(with_ / without - 1)}), ${boosts} drift boosts, ${landed} tricks landed, mega ${megaTaken}/${megaSeen}, tables ${tableTaken}/${tableSeen}`);
  }

  // --- mock track: drift boosts on the hairpin / S-bends
  {
    const trk = createMockTrack({ obstacles: false });
    const a = drive(trk, 'mudmuffin', 0.9, 70), b = drive(trk, 'mudmuffin', 0.9, 70, null, true), m = drive(trk, 'mudmuffin', 0.68, 70), e = drive(trk, 'mudmuffin', 0.45, 70);
    ok(a.boosts >= 6 && a.hard === 0 && a.laps > b.laps, `mock: hard AI drifts for boosts and gains (${a.boosts} boosts, ${fmt(a.laps, 3)} vs ${fmt(b.laps, 3)} laps, hard wall hits ${a.hard})`);
    ok(m.boosts >= 2 && m.hard === 0 && !e.drifted && b.boosts === 0, `mock: medium AI drifts some corners (${m.boosts}), easy AI none`);
    console.log(`  mock: hard ${a.boosts} drift boosts, ${fmt(a.laps, 3)} laps in 70 s (${fmt(b.laps, 3)} without drifting); medium ${m.boosts} boosts; easy 0`);
  }

  // --- hazards: a parked one on the AI's own line, and one crossing the road back and forth
  {
    const base = createMockTrack({ obstacles: false });
    let px = 0, pz = 0, pl = 0;
    drive(base, 'mudmuffin', 0.9, 40, (car) => { if (pl < 0.04 && car.trackT >= 0.04 && car.trackT < 0.1) { px = car.pos.x; pz = car.pos.z; } pl = car.trackT; });
    const out = [];
    for (const skill of [0.9, 0.6, 0.3]) {
      const run = (active) => {
        const hz = [{ x: px, z: pz, radius: 1.5, vx: 0, vz: 0, active }];
        let c = 1e9;
        const r = drive(createMockTrack({ obstacles: false, hazards: hz }), 'mudmuffin', skill, 45, (car) => { c = Math.min(c, Math.hypot(car.pos.x - hz[0].x, car.pos.z - hz[0].z) - 1.5 - car.radius); });
        return { c, r };
      };
      const on = run(true), off = run(false);
      ok(on.c > 0.2 && on.r.hard === 0 && on.r.laps > off.r.laps * 0.97, `AI ${skill}: a parked hazard on its line is driven round (clearance ${fmt(on.c, 2)}, laps ${fmt(on.r.laps, 2)} vs ${fmt(off.r.laps, 2)})`);
      ok(off.c < -1, `AI ${skill}: an inactive hazard is ignored (clearance ${fmt(off.c, 2)})`);
      const s0 = base.sample(0.7), hz = [{ x: s0.pos.x, z: s0.pos.z, radius: 1.5, vx: 0, vz: 0, active: true }];
      let c = 1e9, t = 0;
      const mv = drive(createMockTrack({ obstacles: false, hazards: hz }), 'mudmuffin', skill, 90, (car) => {
        t += DT;
        const l = 4.5 * Math.sin(0.6 * t), dl = 4.5 * 0.6 * Math.cos(0.6 * t);
        hz[0].x = s0.pos.x + s0.right.x * l; hz[0].z = s0.pos.z + s0.right.z * l; hz[0].vx = s0.right.x * dl; hz[0].vz = s0.right.z * dl;
        c = Math.min(c, Math.hypot(car.pos.x - hz[0].x, car.pos.z - hz[0].z) - 1.5 - car.radius);
      });
      ok(c > 0 && mv.hard === 0 && mv.laps > 3, `AI ${skill}: a hazard crossing the road is not hit (clearance ${fmt(c, 2)}, laps ${fmt(mv.laps, 2)})`);
      out.push(`skill ${skill}: parked ${fmt(on.c, 2)} (inactive ${fmt(off.c, 2)}), crossing ${fmt(c, 2)}`);
    }
    console.log(`  hazard clearance  ->  ${out.join('  |  ')}`);
  }

  // --- slow surfaces: the clean side when the detour is small, straight through when there is none; ice
  {
    let lane = 0, pl = 0;
    drive(createMockTrack({ obstacles: false }), 'mudmuffin', 0.9, 40, (car) => { if (pl < 0.68 && car.trackT >= 0.68 && car.trackT < 0.75) lane = car.lateral; pl = car.trackT; });
    const sand = (lat0, lat1) => ({ t0: 0.66, t1: 0.7, lat0, lat1, kind: 'sand', grip: 0.8, drag: 0.3, bump: 0.4 });
    const out = [];
    for (const skill of [0.9, 0.6, 0.3]) {
      const half = drive(createMockTrack({ obstacles: false, surfaces: [lane > 0 ? sand(lane - 3, 7) : sand(-7, lane + 3)] }), 'mudmuffin', skill, 60);
      const other = drive(createMockTrack({ obstacles: false, surfaces: [lane > 0 ? sand(-7, lane - 3) : sand(lane + 3, 7)] }), 'mudmuffin', skill, 60);
      const full = drive(createMockTrack({ obstacles: false, surfaces: [sand(-7, 7)] }), 'mudmuffin', skill, 60);
      ok(half.surfT < 0.05 && half.hard === 0, `AI ${skill}: sand over its usual lane is avoided (${fmt(half.surfT, 2)} s on it)`);
      ok(other.surfT < 0.05, `AI ${skill}: sand beside its lane is left alone (${fmt(other.surfT, 2)} s on it)`);
      ok(full.surfT > 1 && full.laps > 2 && full.hard === 0, `AI ${skill}: sand across the whole road is driven through (${fmt(full.surfT, 2)} s, laps ${fmt(full.laps, 2)})`);
      out.push(`skill ${skill}: ${fmt(half.surfT, 2)} / ${fmt(full.surfT, 2)} s`);
    }
    const ice = [];
    for (const [cid, skill] of [['mudmuffin', 0.9], ['needlenine', 0.9], ['pipsqueak', 0.6]]) {
      const r = drive(createMockTrack({ obstacles: false, surfaces: [{ t0: 0.17, t1: 0.24, lat0: -7, lat1: 7, kind: 'ice', grip: 0.38, drag: 0, bump: 0 }] }), cid, skill, 60);
      ok(r.hard === 0 && r.laps > 2, `${cid} AI ${skill}: an iced hairpin is taken without hitting the wall hard (${r.hard} steps, laps ${fmt(r.laps, 2)})`);
      ice.push(`${cid} ${fmt(r.laps, 2)} laps`);
    }
    console.log(`  sand on the usual lane (${fmt(lane, 1)}): time on it, half / full road  ->  ${out.join('  |  ')};  iced hairpin: ${ice.join(', ')}, no wall`);
  }
}

function freeCarAt(def) { const c = new Car(def.id); c.placeAt(new THREE.Vector3(0, 0, 0), 0, null); return c; }
function clampSteer(car, trk) { // tiny centring controller for the straight
  const s = trk.sample(car.trackT + 8 / trk.length);
  let e = Math.atan2(s.pos.x - car.pos.x, s.pos.z - car.pos.z) - car.heading; e = Math.atan2(Math.sin(e), Math.cos(e));
  return Math.max(-1, Math.min(1, e * 3));
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
