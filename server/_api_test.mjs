// Online API self-test:  node server/_api_test.mjs
//
// The name rules and the lap checks run on their own. The laps they check are real ones: the game's autopilot drives
// every track in Node with the real physics and the real ghost recorder, so a change to either that would make the
// server turn honest laps away shows up here.
// The API tests need a PostgreSQL to talk to. Give one with TEST_DATABASE_URL (any empty or scratch database: the
// tests work in a schema of their own and drop it again); without it they are skipped and the run says so.
//
//   TEST_DATABASE_URL=postgres://user:password@127.0.0.1:5432/toyz_test node server/_api_test.mjs
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { checkName, nameKey, parseBlocklist } from './names.js';
import { checkPassword, hashPassword, verifyPassword, PASSWORD_MIN, PASSWORD_MAX } from './passwords.js';
import { checkLap, BOOST_TOP, LAP_FLOOR } from './lapcheck.js';
import { connect, migrate } from './db.js';
import { createApi, apiDisabled, BOARD_SIZE, TOKENS_MAX } from './api.js';
import { createStandaloneServer } from './standalone.js';
import { attachRelay } from './relay.js';
import WebSocket from 'ws';
import { DROPS, matchDrops, singleDrops, cleanClaim } from '../src/online/rewards.js';
import { PARTS, POWER_PRICE, PAINT_PRICE, tunedDef, looksOnly, buildFor } from '../src/cars/tuning.js';
import { mergeProgress } from '../src/core/progress.js';
import { TRACK_RULES } from '../src/tracks/rules.js';
import { TRACKS, buildTrack } from '../src/tracks/index.js';
import * as carsModule from '../src/cars/index.js';
import { BOOST_TOP as CAR_BOOST_TOP } from '../src/cars/car.js';
import { RaceCore } from '../src/race/race-core.js';
import { createGhosts } from '../src/core/ghost.js';
import { createOnline, ONLINE_KEYS } from '../src/online/index.js';
import * as CAREER from '../src/online/career.js';
import * as EXTRAS from '../src/online/extras.js';

/** today's UTC day plus `n` days, as YYYY-MM-DD */
const C_day = (n) => CAREER.dayKey(new Date(Date.now() + n * 86400000));

let passed = 0;
let skipped = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${err?.stack || err}`);
  }
}

// ------------------------------------------------------------------------------------------------ real laps
const deps = { Car: carsModule.Car, AIDriver: carsModule.AIDriver, CARS: carsModule.CARS, resolveCarCollisions: carsModule.resolveCarCollisions };
const CAR_CLASS = Object.fromEntries(carsModule.CARS.map((c) => [c.id, c.class]));

/** Drive `laps` Time Trial laps with the autopilot, exactly as src/main.js runs and records them. */
function driveLaps(trackId, carId, laps = 2, fps = 60) {
  const scene = new THREE.Scene();
  const track = buildTrack(trackId);
  scene.add(track.group);
  const race = new RaceCore({ scene, track, playerCarId: carId, playerName: 'Test', laps, opponents: 0, difficulty: 3, mode: 'timetrial', autopilot: true }, deps);
  const ghosts = createGhosts(scene);
  ghosts.begin(trackId, false);
  const out = [];
  race.on('go', () => ghosts.lapStart());
  race.on('lap', (car, n, lapTime) => {
    if (car !== race.player) return;
    ghosts.lapDone(lapTime, { carId });
    const lap = ghosts.takeLap();
    if (lap) out.push({ trackId, ruleset: TRACK_RULES[trackId].ruleset, carId, lapMs: Math.round(lapTime * 1000), ghost: { s: lap.s } });
    ghosts.lapStart();
  });
  const dt = 1 / fps;
  for (let i = 0; race.state !== 'finished' && i < fps * 300; i++) {
    race.update(dt, null);
    if (race.state === 'racing') {
      const st = race._pst;
      ghosts.update(dt, race.player, race.info(race.player).lapTime, st.progress - st.lapsDone);
    }
  }
  const length = track.length;
  try { track.dispose(); } catch { /* nothing to free in Node */ }
  return { laps: out, length };
}

/** The same lap driven `k` times slower (k > 1) or faster: every sample time and the lap time scaled. */
function stretch(lap, k) {
  const s = lap.ghost.s.slice();
  for (let i = 0; i < s.length; i += 9) s[i] = Math.round(s[i] * k * 1000) / 1000;
  return { ...lap, lapMs: Math.round(lap.lapMs * k), ghost: { ...lap.ghost, s } };
}
/** The same lap played back faster (k < 1), with samples left out so that the recording still has 15 a second at most. */
function faster(lap, k) {
  const step = Math.ceil(1 / k);
  const src = stretch(lap, k).ghost.s;
  const s = [];
  for (let i = 0; i < src.length / 9; i += step) s.push(...src.slice(i * 9, i * 9 + 9));
  return { ...lap, lapMs: Math.round(lap.lapMs * k), ghost: { ...lap.ghost, s } };
}
const clone = (lap) => JSON.parse(JSON.stringify(lap));

console.log('\nNames');
await test('accepts ordinary names and builds the key they are compared by', () => {
  assert.deepEqual(checkName('Ana'), { ok: true, name: 'Ana', key: 'ana' });
  assert.deepEqual(checkName('  speedy   kid '), { ok: true, name: 'speedy kid', key: 'speedykid' });
  assert.equal(checkName('A_n.a').key, 'ana');
  assert.equal(checkName('Čedomir').ok, true);
  assert.equal(checkName('Ана').ok, true);
  assert.equal(checkName('ｆｕｌｌ').name, 'full'); // full-width letters fold to the plain ones
});
await test('refuses short, long, odd, mixed-alphabet, reserved and rude names', () => {
  const reason = (n, o) => { const r = checkName(n, o); return r.ok ? 'ok' : r.reason; };
  assert.equal(reason('x'), 'short');
  assert.equal(reason('thirteenchars'), 'long');
  assert.equal(reason(''), 'short');
  assert.equal(reason(undefined), 'missing');
  assert.equal(reason('<b>hi</b>'), 'chars');
  assert.equal(reason('a--b'), 'chars');
  assert.equal(reason('Аnа'), 'mixed'); // Cyrillic А and а around a Latin n
  assert.equal(reason('Player'), 'reserved');
  assert.equal(reason('ADMIN'), 'reserved');
  assert.equal(reason('sh1t head'), 'blocked');
  assert.equal(reason('Bass'), 'ok');
  assert.equal(reason('Grumpy', { extraBlocked: parseBlocklist('Grumpy, x') }), 'blocked');
});

console.log('\nPasswords');
await test('a new password has to be long enough and not one everybody tries first', () => {
  const reason = (pw, o) => { const r = checkPassword(pw, o); return r.ok ? 'ok' : r.reason; };
  assert.equal(reason('tiger-4821'), 'ok');
  assert.equal(reason('Šećer i so'), 'ok');
  assert.equal(reason('x'.repeat(PASSWORD_MIN)), 'common'); // one letter, over and over
  assert.equal(reason('ab1'.repeat(2)), 'ok');
  assert.equal(reason('x1'.repeat(PASSWORD_MIN)), 'common'); // two characters taking turns
  assert.equal(reason('abcde'), 'short');
  assert.equal(reason('a'.repeat(PASSWORD_MAX) + 'bc'), 'long');
  assert.equal(reason(''), 'missing');
  assert.equal(reason(undefined), 'missing');
  assert.equal(reason(123456), 'missing');
  for (const pw of ['123456', 'password', 'PASSWORD', 'Qwerty123', 'pass word', 'i-love-you']) assert.equal(reason(pw), 'common', pw);
  assert.equal(reason('Speedy Kid', { name: 'speedy kid' }), 'name');
  assert.equal(reason('speedy_kid', { name: 'Speedy Kid' }), 'name');
  assert.equal(reason('speedy kid 7', { name: 'Speedy Kid' }), 'ok');
  assert.equal(reason('tab\there!'), 'chars');
});
await test('a password is stored as a salted scrypt hash and checked against it', async () => {
  const a = await hashPassword('tiger-4821');
  const b = await hashPassword('tiger-4821');
  assert.match(a, /^scrypt\$15\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b); // a salt of its own each time
  assert.ok(!a.includes('tiger'));
  assert.deepEqual([await verifyPassword('tiger-4821', a), await verifyPassword('tiger-4821', b)], [true, true]);
  assert.deepEqual([await verifyPassword('tiger-4822', a), await verifyPassword('Tiger-4821', a), await verifyPassword('', a)], [false, false, false]);
  // the same letter as one code point or as a letter and an accent is one password
  const c = await hashPassword('caf\u00e9-4821');
  assert.equal(await verifyPassword('cafe\u0301-4821', c), true);
  // a text that is not a hash, or one asking for an absurd cost, matches nothing
  for (const junk of ['', 'tiger-4821', null, 'scrypt$30$8$1$' + 'a'.repeat(22) + '$' + 'b'.repeat(43), 'md5$abc']) assert.equal(await verifyPassword('tiger-4821', junk), false);
  // many at once: they wait their turn, and past the queue the caller is told the server is busy
  const all = await Promise.allSettled(Array.from({ length: 40 }, () => verifyPassword('tiger-4821', a)));
  assert.ok(all.some((r) => r.status === 'rejected' && r.reason.code === 'BUSY'));
  assert.ok(all.filter((r) => r.status === 'fulfilled').every((r) => r.value === true));
  assert.equal(await verifyPassword('tiger-4821', a), true); // and afterwards it works again
});
await test('the name a player signs in with is read like the name that was given out', () => {
  assert.equal(nameKey(' A_n.a '), checkName('Ana').key);
  assert.equal(nameKey('SPEEDY  kid'), 'speedykid');
  for (const bad of ['', 'x', 'thirteenchars', 5, null, 'a'.repeat(500)]) assert.equal(nameKey(bad), '', String(bad).slice(0, 20));
});

console.log('\nTrack rules');
await test('every track has rules, and the lengths match the built tracks', () => {
  assert.deepEqual(Object.keys(TRACK_RULES).sort(), TRACKS.flatMap((t) => [t.id, t.id + '-m']).sort());
  for (const t of TRACKS) assert.deepEqual(TRACK_RULES[t.id + '-m'], TRACK_RULES[t.id], `${t.id}: the mirror board has the same rules`);
  for (const t of TRACKS) {
    const track = buildTrack(t.id);
    const r = TRACK_RULES[t.id];
    assert.ok(Math.abs(track.length - r.length) < 1, `${t.id}: the track is ${track.length.toFixed(1)} m long, src/tracks/rules.js says ${r.length}. If the layout changed, update the length and raise the ruleset.`);
    assert.ok(Number.isInteger(r.ruleset) && r.ruleset >= 1 && r.goldLap > 5);
    try { track.dispose(); } catch { /* nothing to free in Node */ }
  }
  assert.equal(BOOST_TOP, CAR_BOOST_TOP, 'server/lapcheck.js BOOST_TOP must match src/cars/car.js');
});

console.log('\nLap checks');
/** @type {Record<string, any>} one honest lap per track, for the tests further down */
const honest = {};
await test('laps driven by the game itself pass, on every track and in every car class', () => {
  const cars = ['pipsqueak', 'brassknuckle', 'needlenine']; // Rookie, Amateur, Pro
  let n = 0;
  for (const t of TRACKS) {
    for (const carId of cars) {
      const { laps } = driveLaps(t.id, carId, 2);
      assert.equal(laps.length, 2, `${t.id} / ${carId}: two laps recorded`);
      for (const lap of laps) {
        const r = checkLap(lap);
        assert.ok(r.ok, `${t.id} / ${carId} ${lap.lapMs} ms: ${r.ok ? '' : r.reason + ' - ' + r.message}`);
        if (r.ok) {
          assert.equal(r.lap.carClass, CAR_CLASS[carId]);
          assert.equal(r.lap.ghost.s.length, lap.ghost.s.length);
        }
        n++;
      }
      if (carId === 'brassknuckle') honest[t.id] = laps[1]; // a flying lap
    }
  }
  assert.equal(n, TRACKS.length * cars.length * 2);
});
await test('a lap recorded at 30 frames a second passes too', () => {
  const { laps } = driveLaps('garden', 'mudmuffin', 2, 30);
  for (const lap of laps) assert.ok(checkLap(lap).ok);
});
await test('a slow lap with the car put back on the road passes', () => {
  // 40 % slower, and three jumps of 40 m as a rescue makes them
  const lap = stretch(honest.garden, 1.4);
  const s = lap.ghost.s;
  const n = s.length / 9;
  for (const at of [0.3, 0.5, 0.7]) {
    const from = Math.floor(n * at);
    for (let i = from; i < Math.min(n, from + 20); i++) { s[i * 9 + 2] += 40; }
  }
  const r = checkLap(lap);
  assert.ok(r.ok, r.ok ? '' : r.reason);
});
await test('refuses a lap time that does not match its recording', () => {
  // a fifth off the time: more samples than a lap that short can have
  const lap = clone(honest.garden);
  lap.lapMs = Math.round(lap.lapMs * 0.8);
  const r = checkLap(lap);
  assert.equal(r.ok, false);
  assert.deepEqual([r.status, r.error, r.reason], [422, 'lap_rejected', 'ghost']);
  // two hundredths off: the recording runs on after the lap has ended
  const near = clone(honest.garden);
  near.lapMs = Math.round(near.lapMs * 0.98);
  assert.equal(checkLap(near).reason, 'timeline');
  // and a slower time than the recording shows is no use either
  const slow = clone(honest.garden);
  slow.lapMs += 2000;
  assert.equal(checkLap(slow).reason, 'timeline');
});
await test('refuses a recording played back faster than the car can go', () => {
  assert.equal(checkLap(stretch(honest.garden, 0.5)).reason, 'floor'); // the whole lap at double speed
  // just above the floor it is the speed that gives it away, in the car that drove it and in a slower one
  const k = (TRACK_RULES.garden.goldLap * 1000 * LAP_FLOOR + 50) / honest.garden.lapMs;
  assert.ok(k < 0.75, 'the honest lap is not that close to the floor');
  assert.equal(checkLap(stretch(honest.garden, k)).reason, 'ghost'); // twice the samples the recorder makes
  assert.equal(checkLap(faster(honest.garden, k)).reason, 'speed');
  assert.equal(checkLap({ ...faster(honest.garden, k), carId: 'pipsqueak' }).reason, 'speed');
  // a Rookie lap claimed for a slower Rookie car, a tenth quicker: within the floor, too fast for the car
  const { laps } = driveLaps('garden', 'picnicrocket', 2);
  assert.ok(checkLap(laps[1]).ok);
  const claimed = checkLap({ ...faster(laps[1], 0.72), carId: 'pipsqueak' });
  assert.equal(claimed.ok, false);
  assert.equal(claimed.reason, 'speed');
});
await test('refuses recordings that are damaged, too short or not a lap', () => {
  const reason = (lap) => { const r = checkLap(lap); return r.ok ? 'ok' : r.reason; };
  const base = honest.kitchen;
  assert.equal(reason({ ...base, ghost: null }), 'ghost');
  assert.equal(reason({ ...base, ghost: { s: base.ghost.s.slice(0, -1) } }), 'ghost');
  assert.equal(reason({ ...base, ghost: { s: base.ghost.s.map((v, i) => (i === 40 ? 'x' : v)) } }), 'ghost');
  assert.equal(reason({ ...base, ghost: { s: base.ghost.s.map((v, i) => (i === 40 ? null : v)) } }), 'ghost');
  // positions shrunk to a third: a much shorter road than the track
  assert.equal(reason({ ...base, ghost: { s: base.ghost.s.map((v, i) => (i % 9 >= 2 && i % 9 <= 4 ? v / 3 : v)) } }), 'path');
  // only the second half of the lap
  const half = base.ghost.s.slice(Math.floor(base.ghost.s.length / 18) * 9);
  assert.equal(reason({ ...base, ghost: { s: half } }), 'timeline');
  // progress that never leaves the first quarter
  assert.equal(reason({ ...base, ghost: { s: base.ghost.s.map((v, i) => (i % 9 === 1 ? v / 5 : v)) } }), 'progress');
  // a hole of two seconds in the middle
  const holed = base.ghost.s.slice();
  holed.splice(9 * 100, 9 * 30);
  assert.equal(reason({ ...base, ghost: { s: holed } }), 'timeline');
});
await test('refuses unknown tracks and cars, bad times and old rulesets', () => {
  const base = honest.snow;
  const r = (lap) => checkLap(lap);
  assert.equal(r({ ...base, trackId: 'moon' }).reason, 'track');
  assert.equal(r({ ...base, trackId: '__proto__' }).reason, 'track');
  assert.equal(r({ ...base, carId: 'rocket' }).reason, 'car');
  assert.equal(r({ ...base, lapMs: 12.5 }).reason, 'time');
  assert.equal(r({ ...base, lapMs: 999999999 }).reason, 'time');
  assert.equal(r({ ...base, lapMs: 5000 }).reason, 'floor');
  const old = r({ ...base, ruleset: 0 });
  assert.equal(old.status, 409);
  assert.equal(old.error, 'ruleset');
  assert.equal(old.current, TRACK_RULES.snow.ruleset);
  assert.equal(r(null).reason, 'body');
});
await test('keeps valid paint colours and drops anything else', () => {
  const ok = checkLap({ ...honest.beach, ghost: { ...honest.beach.ghost, color: '#FF8800', accent: 'javascript:alert(1)' } });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual([ok.lap.ghost.color, ok.lap.ghost.accent], ['#ff8800', undefined]);
});

// ------------------------------------------------------------------------------------------------ API
console.log('\nGarage and saves');
await test('parts change the numbers the physics reads, and Time Trial keeps only the paint', () => {
  const def = carsModule.CAR_BY_ID.pipsqueak;
  const paint = { color: '#7a3ff2', accent: '#ffd23f', finish: 'pearl' };
  const build = buildFor('pipsqueak', { engine: 'stage2', boost: 'nitro', spoiler: 'gt', wheels: 'chunky', power: 'needlenine', paint });
  const t = tunedDef(def, build);
  assert.ok(t.acceleration > def.acceleration && t.gripFactor > def.gripFactor && t.mass > def.mass);
  assert.equal(t.boostPower, 1.3);
  assert.equal(t.powerCar, 'needlenine');
  assert.equal(tunedDef(def, buildFor('pipsqueak', null)), def); // stock: the definition itself
  const tt = looksOnly(build);
  assert.deepEqual(tt.paint, paint);
  assert.equal(tunedDef(def, tt), def); // paint changes no number
  const car = new carsModule.Car('pipsqueak', { build });
  assert.equal(car.def.acceleration, t.acceleration);
});
await test('two copies of the progress merge without asking', () => {
  const a = { v: 1, races: 5, wins: 2, laps: { garden: 30, snow: 40 }, carFinish: { x: 2 }, carGold: { x: true }, stunt: { p: 100 }, paint: { x: 'red' }, unlockAll: true };
  const b = { v: 1, races: 7, wins: 1, laps: { garden: 28, beach: 50 }, carFinish: { x: 1, y: 3 }, carGold: { y: true }, stunt: { p: 150 }, paint: { x: 'blue', y: 'g' } };
  const m = mergeProgress(a, b);
  assert.deepEqual([m.races, m.wins], [7, 2]);
  assert.deepEqual(m.laps, { garden: 28, beach: 50, snow: 40 });
  assert.deepEqual(m.carFinish, { x: 2, y: 3 });
  assert.deepEqual(m.carGold, { x: true, y: true });
  assert.deepEqual(m.stunt, { p: 150 });
  assert.deepEqual(m.paint, { x: 'red', y: 'g' }); // this device's choice wins
  assert.equal(m.unlockAll, true);
  assert.deepEqual(mergeProgress(m, m), m);
});

const DB_URL = process.env.TEST_DATABASE_URL;
if (!DB_URL) {
  skipped++;
  console.log('\nAPI\n  SKIPPED: set TEST_DATABASE_URL to a scratch PostgreSQL database to run the API tests.');
} else {
  console.log('\nAPI');
  const schema = 'toyz_test_' + crypto.randomBytes(5).toString('hex');
  const admin = connect(DB_URL, { max: 1 });
  await admin.unsafe(`create schema ${schema}`);
  const sql = connect(DB_URL, { connection: { search_path: schema } });
  const quiet = { info() {}, warn() {}, error: console.error };

  /** A server with the API, as server/standalone.js mounts it. */
  async function startApi(opts) {
    const api = createApi({ sql, log: quiet, ...opts });
    assert.equal(await api.start({ wait: 5000 }), true);
    const server = http.createServer((req, res) => { if (!api.handle(req, res)) res.writeHead(404).end('not the api'); });
    await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
    const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
    /** call(method, path, { token, body, headers }) -> { status, body, headers } */
    const call = async (method, p, { token, body, headers } = {}) => {
      const res = await fetch(base + p, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = text; }
      return { status: res.status, body: json, headers: res.headers };
    };
    return { api, call, base, stop: () => new Promise((r) => { server.close(() => r(undefined)); server.closeAllConnections(); }) };
  }

  const S = await startApi({});
  const { call } = S;
  const newPlayer = async (name) => {
    const r = await call('POST', '/api/players', { body: { name } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };

  await test('migrations create the tables once', async () => {
    const tables = (await sql`select table_name from information_schema.tables where table_schema = ${schema} order by 1`).map((r) => r.table_name);
    assert.deepEqual(tables, ['achievements', 'car_mastery', 'challenge_days', 'collection', 'crew_invites', 'crew_members', 'crew_scores', 'crews', 'cup_results',
      'drop_events', 'event_results', 'friend_links', 'garage', 'ghost_challenge_wins', 'ghost_challenges', 'lap_records', 'match_entries', 'matches',
      'player_saves', 'player_stats', 'player_tokens', 'players', 'ranked', 'rivals', 'schema_migrations', 'season_progress', 'xp_events']);
    assert.deepEqual(await migrate(sql), []);
    assert.equal((await sql`select count(*)::int as n from schema_migrations`)[0].n, 9);
  });

  let ana, bo;
  await test('status lists the rulesets', async () => {
    const r = await call('GET', '/api/status');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.rulesets.garden, TRACK_RULES.garden.ruleset);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
  await test('a profile is created with a secret token, and only its hash is stored', async () => {
    ana = await newPlayer('Ana');
    assert.match(ana.id, /^[0-9a-f-]{36}$/);
    assert.match(ana.token, /^[A-Za-z0-9_-]{43}$/);
    const [row] = await sql`select name, name_key, pass_hash from players where id = ${ana.id}`;
    assert.deepEqual([row.name_key, row.pass_hash, ana.hasPassword], ['ana', null, false]);
    const devices = await sql`select token_hash from player_tokens where player_id = ${ana.id}`;
    assert.equal(devices.length, 1);
    assert.equal(Buffer.from(devices[0].token_hash).toString('hex'), crypto.createHash('sha256').update(ana.token).digest('hex'));
    assert.ok(!JSON.stringify([row, devices]).includes(ana.token));
  });
  await test('names are unique, ignoring case and separators', async () => {
    for (const name of ['ana', 'ANA', 'A_na', 'a.n.a']) {
      const r = await call('POST', '/api/players', { body: { name } });
      assert.equal(r.status, 409, name);
      assert.equal(r.body.error, 'name_taken');
    }
    bo = await newPlayer('Bo');
  });
  await test('bad names and bad requests are refused', async () => {
    assert.equal((await call('POST', '/api/players', { body: { name: 'Player' } })).body.reason, 'reserved');
    assert.equal((await call('POST', '/api/players', { body: {} })).status, 400);
    assert.equal((await call('POST', '/api/players', { body: '{nope' })).status, 400);
    assert.equal((await call('POST', '/api/players', { body: 'name=Zed', headers: { 'content-type': 'text/plain' } })).status, 415);
    assert.equal((await call('POST', '/api/players', { body: { name: 'x'.repeat(10000) } })).status, 413);
  });
  await test('the profile is read with the token, and nothing without it', async () => {
    const me = await call('GET', '/api/me', { token: ana.token });
    assert.equal(me.status, 200);
    assert.deepEqual([me.body.id, me.body.name], [ana.id, 'Ana']);
    assert.equal(me.body.token, undefined);
    assert.equal((await call('GET', '/api/me')).status, 401);
    assert.equal((await call('GET', '/api/me', { token: 'x'.repeat(43) })).status, 401);
    assert.equal((await call('GET', '/api/me', { headers: { authorization: 'Basic abc' } })).status, 401);
  });
  await test('a profile can be renamed, but not to a taken name', async () => {
    const r = await call('PATCH', '/api/me', { token: bo.token, body: { name: 'Bobo' } });
    assert.deepEqual([r.status, r.body.name], [200, 'Bobo']);
    assert.equal((await call('PATCH', '/api/me', { token: bo.token, body: { name: 'ANA' } })).status, 409);
    assert.equal((await call('PATCH', '/api/me', { token: bo.token, body: { name: '!' } })).status, 400);
    // changing only the case of one's own name is fine
    assert.equal((await call('PATCH', '/api/me', { token: bo.token, body: { name: 'BOBO' } })).body.name, 'BOBO');
    assert.equal((await call('GET', '/api/me', { token: bo.token })).body.name, 'BOBO');
  });
  await test('a profile gets a password, and the name and the password sign in on another device', async () => {
    const pia = await newPlayer('Pia Pass');
    const me = (token) => call('GET', '/api/me', { token });
    assert.equal((await me(pia.token)).body.hasPassword, false);
    // a taken name says whether its owner can sign in
    assert.equal((await call('POST', '/api/players', { body: { name: 'pia pass' } })).body.hasPassword, false);
    // no password yet: nothing signs in, and the device cannot be signed out (nothing could open the profile again)
    assert.deepEqual([(await call('POST', '/api/login', { body: { name: 'Pia Pass', password: 'tiger-4821' } })).status], [401]);
    const stay = await call('DELETE', '/api/me/session', { token: pia.token });
    assert.deepEqual([stay.status, stay.body.error], [409, 'no_password']);
    // setting one: it needs the profile, and a password worth the name
    assert.equal((await call('PUT', '/api/me/password', { body: { password: 'tiger-4821' } })).status, 401);
    for (const [password, reason] of [['abc', 'short'], ['123456', 'common'], ['pia-pass', 'name'], [undefined, 'missing']]) {
      const r = await call('PUT', '/api/me/password', { token: pia.token, body: { password } });
      assert.deepEqual([r.status, r.body.error, r.body.reason], [400, 'bad_password', reason], String(password));
    }
    const set = await call('PUT', '/api/me/password', { token: pia.token, body: { password: 'tiger-4821' } });
    assert.deepEqual([set.status, set.body.hasPassword], [200, true]);
    assert.match(set.body.token, /^[A-Za-z0-9_-]{43}$/);
    // this device got a new token; the one from before (and any device link made with it) is signed out
    assert.notEqual(set.body.token, pia.token);
    assert.equal((await me(pia.token)).status, 401);
    assert.deepEqual([(await me(set.body.token)).body.id, (await me(set.body.token)).body.hasPassword], [pia.id, true]);
    const [row] = await sql`select pass_hash from players where id = ${pia.id}`;
    assert.match(row.pass_hash, /^scrypt\$/);
    assert.ok(!row.pass_hash.includes('tiger'));
    assert.equal((await call('POST', '/api/players', { body: { name: 'PIA_PASS' } })).body.hasPassword, true);
    // signing in: the wrong password, a name nobody has and a profile without a password all get the same answer
    for (const body of [{ name: 'Pia Pass', password: 'tiger-4822' }, { name: 'Nobody Here', password: 'tiger-4821' }, { name: 'Ana', password: 'tiger-4821' }, { name: 'Pia Pass' }, {}, { name: 5, password: 5 }]) {
      const r = await call('POST', '/api/login', { body });
      assert.deepEqual([r.status, r.body.error], [401, 'wrong_password'], JSON.stringify(body));
    }
    // the right one, with the name in any spelling the server reads as the same name
    const tv = await call('POST', '/api/login', { body: { name: ' pia_pass ', password: 'tiger-4821' } });
    assert.deepEqual([tv.status, tv.body.id, tv.body.name, tv.body.hasPassword, tv.body.drops], [200, pia.id, 'Pia Pass', true, DROPS.welcome]);
    assert.notEqual(tv.body.token, set.body.token);
    // two devices now, each with a token of its own; the relay knows both
    assert.deepEqual([(await me(tv.body.token)).status, (await me(set.body.token)).status], [200, 200]);
    assert.equal((await S.api.authenticate(tv.body.token)).id, pia.id);
    assert.equal((await sql`select count(*)::int as n from player_tokens where player_id = ${pia.id}`)[0].n, 2);
    // signing one device out leaves the other
    assert.equal((await call('DELETE', '/api/me/session', { token: tv.body.token })).status, 204);
    assert.deepEqual([(await me(tv.body.token)).status, (await me(set.body.token)).status], [401, 200]);
    assert.equal(await S.api.authenticate(tv.body.token), null);
    // a new password, set without the old one on a device that is signed in: every other device has to sign in again
    const phone = (await call('POST', '/api/login', { body: { name: 'Pia Pass', password: 'tiger-4821' } })).body;
    const changed = await call('PUT', '/api/me/password', { token: set.body.token, body: { password: 'otter 7734' } });
    assert.equal(changed.status, 200);
    assert.deepEqual([(await me(phone.token)).status, (await me(set.body.token)).status, (await me(changed.body.token)).status], [401, 401, 200]);
    assert.equal((await call('POST', '/api/login', { body: { name: 'Pia Pass', password: 'tiger-4821' } })).status, 401);
    assert.equal((await call('POST', '/api/login', { body: { name: 'Pia Pass', password: 'otter 7734' } })).status, 200);
    // a renamed profile signs in under its new name, with the same password
    assert.equal((await call('PATCH', '/api/me', { token: changed.body.token, body: { name: 'Pia Two' } })).status, 200);
    assert.equal((await call('POST', '/api/login', { body: { name: 'Pia Pass', password: 'otter 7734' } })).status, 401);
    assert.equal((await call('POST', '/api/login', { body: { name: 'pia two', password: 'otter 7734' } })).status, 200);
    // a blocked profile does not sign in
    await sql`update players set banned = true where id = ${pia.id}`;
    const blocked = await call('POST', '/api/login', { body: { name: 'Pia Two', password: 'otter 7734' } });
    assert.deepEqual([blocked.status, blocked.body.error], [403, 'banned']);
    await sql`update players set banned = false where id = ${pia.id}`;
    // deleting the profile signs every device out and frees the name
    assert.equal((await call('DELETE', '/api/me', { token: changed.body.token })).status, 204);
    assert.equal((await sql`select count(*)::int as n from player_tokens where player_id = ${pia.id}`)[0].n, 0);
    assert.equal((await call('POST', '/api/login', { body: { name: 'Pia Two', password: 'otter 7734' } })).status, 401);
  });
  await test('profiles made before passwords come through the migration signed in, each with its token', async () => {
    // a database as an older server left it: migrations 001 to 008, and two profiles with the one token each had
    const before = 'toyz_test_old_' + crypto.randomBytes(5).toString('hex');
    await admin.unsafe(`create schema ${before}`);
    const old = connect(DB_URL, { max: 2, connection: { search_path: before } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toyz-migrations-'));
    const all = path.join(path.dirname(new URL(import.meta.url).pathname), 'migrations');
    try {
      for (const f of fs.readdirSync(all).filter((f) => /^00[1-8]_/.test(f))) fs.copyFileSync(path.join(all, f), path.join(dir, f));
      assert.equal((await migrate(old, { dir })).length, 8);
      const hash = (t) => crypto.createHash('sha256').update(t).digest();
      const tokens = { Oldtimer: crypto.randomBytes(32).toString('base64url'), Veteran: crypto.randomBytes(32).toString('base64url') };
      const ids = {};
      for (const [name, token] of Object.entries(tokens)) {
        [{ id: ids[name] }] = await old`
          insert into players (name, name_key, token_hash, drops, created_at, last_seen_at)
          values (${name}, ${name.toLowerCase()}, ${hash(token)}, 420, now() - interval '9 days', now() - interval '2 days') returning id`;
      }
      // the new server starts on it
      assert.deepEqual(await migrate(old), ['009_passwords.sql']);
      const api = createApi({ sql: old, log: quiet });
      assert.equal(await api.start({ wait: 5000 }), true);
      for (const [name, token] of Object.entries(tokens)) assert.deepEqual(await api.authenticate(token), { id: ids[name], name, tag: null });
      const rows = await old`select p.name, p.drops, p.pass_hash, t.created_at = p.created_at as born, t.last_used_at = p.last_seen_at as seen from players p join player_tokens t on t.player_id = p.id order by p.name`;
      assert.deepEqual(rows.map((r) => [r.name, r.drops, r.pass_hash, r.born, r.seen]), [['Oldtimer', 420, null, true, true], ['Veteran', 420, null, true, true]]);
      assert.equal((await old`select count(*)::int as n from information_schema.columns where table_schema = ${before} and table_name = 'players' and column_name = 'token_hash'`)[0].n, 0);
      await api.close();
    } finally {
      await old.end({ timeout: 5 });
      await admin.unsafe(`drop schema ${before} cascade`);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await test('a device link made by hand lets a player back in who lost the password and every device', async () => {
    // the statement from docs/DATABASE.md for a player who lost the password and every device
    const lost = await newPlayer('Lost Pass');
    const pw = await call('PUT', '/api/me/password', { token: lost.token, body: { password: 'gone-and-forgotten' } });
    assert.equal((await call('DELETE', '/api/me/session', { token: pw.body.token })).status, 204);
    await sql.unsafe("insert into player_tokens (token_hash, player_id) select sha256('a-long-secret-made-by-hand-0001'::bytea), id from players where name = 'Lost Pass'");
    const back = await call('GET', '/api/me', { token: 'a-long-secret-made-by-hand-0001' });
    assert.deepEqual([back.status, back.body.id], [200, lost.id]);
    // back in, the player sets a new password, which ends the hand-made link
    const fresh = await call('PUT', '/api/me/password', { token: 'a-long-secret-made-by-hand-0001', body: { password: 'remembered-this-time' } });
    assert.equal(fresh.status, 200);
    assert.equal((await call('GET', '/api/me', { token: 'a-long-secret-made-by-hand-0001' })).status, 401);
    assert.equal((await call('POST', '/api/login', { body: { name: 'Lost Pass', password: 'remembered-this-time' } })).status, 200);
  });
  await test('unknown paths and methods answer in JSON', async () => {
    const a = await call('GET', '/api/nope');
    assert.deepEqual([a.status, a.body.error], [404, 'not_found']);
    const b = await call('PUT', '/api/me', { token: ana.token, body: {} });
    assert.equal(b.status, 405);
    assert.match(b.headers.get('allow'), /GET/);
    assert.equal((await call('GET', '/api/leaderboards/moon')).status, 404);
    assert.equal((await call('GET', '/api/leaderboards/garden?class=Hover')).status, 400);
    assert.equal((await fetch(S.base + '/elsewhere')).status, 404);
  });

  await test('an empty board is empty', async () => {
    const r = await call('GET', '/api/leaderboards/garden', { token: ana.token });
    assert.deepEqual(r.body, { trackId: 'garden', ruleset: TRACK_RULES.garden.ruleset, class: null, total: 0, entries: [], me: null });
  });
  await test('a lap needs a profile', async () => {
    assert.equal((await call('POST', '/api/laps', { body: honest.garden })).status, 401);
  });
  let anaLap;
  await test('a lap goes on the board with its recording', async () => {
    const r = await call('POST', '/api/laps', { token: ana.token, body: { ...honest.garden, appVersion: '1.4.0 (test)' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.kept, r.body.rank, r.body.total, r.body.lapMs, r.body.bestMs], [true, 1, 1, honest.garden.lapMs, honest.garden.lapMs]);
    anaLap = r.body.lapId;
    const board = await call('GET', '/api/leaderboards/garden', { token: ana.token });
    assert.equal(board.body.total, 1);
    assert.deepEqual(board.body.entries.map((e) => [e.rank, e.name, e.carId, e.lapMs, e.you]), [[1, 'Ana', 'brassknuckle', honest.garden.lapMs, true]]);
    assert.equal(board.body.me.rank, 1);
    const [row] = await sql`select car_class, app_version, jsonb_array_length(ghost->'s') as n from lap_records where id = ${anaLap}`;
    assert.deepEqual([row.car_class, row.app_version, row.n], ['Amateur', '1.4.0 (test)', honest.garden.ghost.s.length]);
  });
  await test('only a faster lap replaces the stored one', async () => {
    const slower = await call('POST', '/api/laps', { token: ana.token, body: stretch(honest.garden, 1.1) });
    assert.deepEqual([slower.status, slower.body.kept, slower.body.lapMs], [200, false, honest.garden.lapMs]);
    const faster = stretch(honest.garden, 0.97);
    const r = await call('POST', '/api/laps', { token: ana.token, body: faster });
    assert.deepEqual([r.body.kept, r.body.lapMs, r.body.lapId], [true, faster.lapMs, anaLap]);
    assert.equal((await sql`select count(*)::int as n from lap_records`)[0].n, 1);
  });
  await test('a lap that fails the checks is refused and not stored', async () => {
    const lap = clone(honest.garden);
    lap.lapMs = 13000;
    const r = await call('POST', '/api/laps', { token: bo.token, body: lap });
    assert.deepEqual([r.status, r.body.error, r.body.reason], [422, 'lap_rejected', 'ghost']);
    const old = await call('POST', '/api/laps', { token: bo.token, body: { ...honest.garden, ruleset: 0 } });
    assert.deepEqual([old.status, old.body.error, old.body.current], [409, 'ruleset', TRACK_RULES.garden.ruleset]);
    assert.equal((await sql`select count(*)::int as n from lap_records where player_id = ${bo.id}`)[0].n, 0);
  });
  await test('the board takes each player\'s best lap in any car, and the class filter narrows it', async () => {
    // Bo: a slow lap in an Amateur car and a quick one in a Rookie car
    const amateur = stretch(honest.garden, 1.2);
    const rookie = { ...stretch(honest.garden, 1.05), carId: 'picnicrocket' };
    assert.equal((await call('POST', '/api/laps', { token: bo.token, body: amateur })).body.rank, 2);
    const r = await call('POST', '/api/laps', { token: bo.token, body: rookie });
    assert.deepEqual([r.body.kept, r.body.rank, r.body.bestMs, r.body.lapMs], [true, 2, rookie.lapMs, rookie.lapMs]);
    const all = (await call('GET', '/api/leaderboards/garden', { token: bo.token })).body;
    assert.deepEqual(all.entries.map((e) => [e.rank, e.name, e.carId, e.you]), [[1, 'Ana', 'brassknuckle', false], [2, 'BOBO', 'picnicrocket', true]]);
    assert.deepEqual([all.total, all.me.rank], [2, 2]);
    const am = (await call('GET', '/api/leaderboards/garden?class=Amateur', { token: bo.token })).body;
    assert.deepEqual(am.entries.map((e) => [e.name, e.carId, e.lapMs]), [['Ana', 'brassknuckle', Math.round(honest.garden.lapMs * 0.97)], ['BOBO', 'brassknuckle', amateur.lapMs]]);
    const rk = (await call('GET', '/api/leaderboards/garden?class=Rookie')).body;
    assert.deepEqual(rk.entries.map((e) => e.name), ['BOBO']);
    assert.equal(rk.me, null);
    assert.equal((await call('GET', '/api/leaderboards/garden?class=Pro')).body.total, 0);
    assert.equal((await call('GET', '/api/leaderboards/kitchen')).body.total, 0); // another track is another board
  });
  await test('a board shows ten rows, and the caller\'s own rank when it is further down', async () => {
    // 11 more players on the kitchen board, straight into the table
    const ids = [];
    for (let i = 0; i < 11; i++) {
      const [p] = await sql`insert into players (name, name_key) values (${'Racer' + i}, ${'racer' + i}) returning id`;
      ids.push(p.id);
      await sql`insert into lap_records (player_id, track_id, ruleset, car_id, car_class, lap_ms) values (${p.id}, 'kitchen', ${TRACK_RULES.kitchen.ruleset}, 'needlenine', 'Pro', ${16000 + i * 100})`;
    }
    const slow = stretch(honest.kitchen, 1.5);
    const posted = await call('POST', '/api/laps', { token: ana.token, body: slow });
    assert.deepEqual([posted.body.rank, posted.body.total], [12, 12]);
    const b = (await call('GET', '/api/leaderboards/kitchen', { token: ana.token })).body;
    assert.equal(b.entries.length, BOARD_SIZE);
    assert.deepEqual(b.entries.map((e) => e.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(b.entries.map((e) => e.lapMs), b.entries.map((e) => e.lapMs).slice().sort((x, y) => x - y));
    assert.ok(b.entries.every((e) => !e.you));
    assert.deepEqual([b.total, b.me.rank, b.me.name, b.me.lapMs, b.me.you], [12, 12, 'Ana', slow.lapMs, true]);
    // laps of an old ruleset are not shown
    await sql`update lap_records set ruleset = 0 where player_id = ${ids[0]}`;
    assert.equal((await call('GET', '/api/leaderboards/kitchen')).body.total, 11);
    // equal times rank in the order they were set
    await sql`update lap_records set lap_ms = 16500, set_at = now() - interval '1 day' where player_id = ${ids[9]}`;
    await sql`update lap_records set lap_ms = 16500, set_at = now() - interval '2 days' where player_id = ${ids[8]}`;
    const tie = (await call('GET', '/api/leaderboards/kitchen')).body.entries.filter((e) => e.lapMs === 16500).map((e) => e.name);
    assert.deepEqual(tie, ['Racer8', 'Racer9', 'Racer5']);
  });
  await test('the recording of a lap on a board can be downloaded', async () => {
    const r = await call('GET', `/api/laps/${anaLap}/ghost`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-encoding'), 'gzip');
    assert.deepEqual([r.body.name, r.body.trackId, r.body.carId, r.body.lapMs], ['Ana', 'garden', 'brassknuckle', Math.round(honest.garden.lapMs * 0.97)]);
    assert.equal(r.body.ghost.s.length, honest.garden.ghost.s.length);
    assert.ok(r.body.ghost.s.every((v) => typeof v === 'number'));
    assert.equal((await call('GET', '/api/laps/999999/ghost')).status, 404);
    assert.equal((await call('GET', '/api/laps/abc/ghost')).status, 404);
  });
  await test('a hidden lap and a banned player are off the boards', async () => {
    await sql`update lap_records set hidden = true where id = ${anaLap}`;
    let b = (await call('GET', '/api/leaderboards/garden', { token: ana.token })).body;
    assert.deepEqual([b.entries.map((e) => e.name), b.me], [['BOBO'], null]);
    assert.equal((await call('GET', `/api/laps/${anaLap}/ghost`)).status, 404);
    await sql`update lap_records set hidden = false where id = ${anaLap}`;
    await sql`update players set banned = true where id = ${bo.id}`;
    b = (await call('GET', '/api/leaderboards/garden', { token: bo.token })).body;
    assert.deepEqual([b.entries.map((e) => e.name), b.me], [['Ana'], null]);
    const post = await call('POST', '/api/laps', { token: bo.token, body: honest.garden });
    assert.deepEqual([post.status, post.body.error], [403, 'banned']);
    assert.equal((await call('GET', '/api/me', { token: bo.token })).status, 403);
    await sql`update players set banned = false where id = ${bo.id}`;
  });
  await test('deleting a profile removes its laps and frees the name', async () => {
    assert.equal((await call('DELETE', '/api/me', { token: bo.token })).status, 204);
    assert.equal((await call('GET', '/api/me', { token: bo.token })).status, 401);
    assert.equal((await sql`select count(*)::int as n from lap_records where player_id = ${bo.id}`)[0].n, 0);
    assert.deepEqual((await call('GET', '/api/leaderboards/garden')).body.entries.map((e) => e.name), ['Ana']);
    await newPlayer('Bobo');
  });
  await test('a lap larger than the limit is refused', async () => {
    const r = await call('POST', '/api/laps', { token: ana.token, body: { ...honest.garden, pad: 'x'.repeat(500 * 1024) } });
    assert.equal(r.status, 413);
  });
  await S.stop();

  await test('rate limits answer 429 with the time to wait', async () => {
    const T = await startApi({ limits: { lapsPerMinute: 2, profilesPerHour: 2, renamesPerHour: 1 } });
    try {
      const p = (await T.call('POST', '/api/players', { body: { name: 'Limits1' } })).body;
      for (let i = 0; i < 2; i++) assert.equal((await T.call('POST', '/api/laps', { token: p.token, body: honest.beach })).status, 200);
      const third = await T.call('POST', '/api/laps', { token: p.token, body: honest.beach });
      assert.deepEqual([third.status, third.body.error], [429, 'slow_down']);
      assert.ok(Number(third.headers.get('retry-after')) >= 1);
      // a taken name does not use up the allowance for new profiles; a made profile does
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'limits1' } })).status, 409);
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'Limits2' } })).status, 201);
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'Limits3' } })).status, 429);
      assert.equal((await T.call('PATCH', '/api/me', { token: p.token, body: { name: 'Limits4' } })).status, 200);
      assert.equal((await T.call('PATCH', '/api/me', { token: p.token, body: { name: 'Limits5' } })).status, 429);
    } finally { await T.stop(); }
  });
  await test('behind a proxy the limits follow the visitor\'s address, not the proxy\'s', async () => {
    const T = await startApi({ limits: { profilesPerHour: 1 }, proxyHops: 1 });
    try {
      const from = (ip) => ({ headers: { 'x-forwarded-for': `203.0.113.99, ${ip}` } }); // the left entry is whatever the visitor sent
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'Proxy1' }, ...from('198.51.100.1') })).status, 201);
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'Proxy2' }, ...from('198.51.100.2') })).status, 201);
      assert.equal((await T.call('POST', '/api/players', { body: { name: 'Proxy3' }, ...from('198.51.100.1') })).status, 429);
    } finally { await T.stop(); }
  });
  await test('wrong passwords are counted per name and sign-in tries per address', async () => {
    const T = await startApi({ limits: { loginFailsPerHour: 3, loginsPer10Min: 8, passwordsPerHour: 2 } });
    try {
      const mk = async (name, password) => {
        const p = (await T.call('POST', '/api/players', { body: { name } })).body;
        const r = await T.call('PUT', '/api/me/password', { token: p.token, body: { password } });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        return { ...p, token: r.body.token };
      };
      const login = (name, password) => T.call('POST', '/api/login', { body: { name, password } });
      const guess = await mk('Guess Me', 'tiger-4821');
      const other = await mk('Other One', 'otter-7734');
      // a right password in between does not use up the allowance
      assert.equal((await login('Guess Me', 'tiger-4821')).status, 200);
      for (let i = 0; i < 3; i++) assert.equal((await login('guess me', 'wrong-' + i)).status, 401);
      // after three wrong ones the name takes no more tries for a while, not even the right password
      const shut = await login('Guess Me', 'tiger-4821');
      assert.deepEqual([shut.status, shut.body.error], [429, 'slow_down']);
      assert.ok(Number(shut.headers.get('retry-after')) >= 1);
      // other names are not touched, and a device that is signed in keeps working
      assert.equal((await login('Other One', 'otter-7734')).status, 200);
      assert.equal((await T.call('GET', '/api/me', { token: guess.token })).status, 200);
      // every try counts for the address, right or wrong: that was six, the eighth is the last one
      assert.equal((await login('Other One', 'otter-7734')).status, 200);
      assert.equal((await login('Other One', 'otter-7734')).status, 200);
      const ninth = await login('Other One', 'otter-7734');
      assert.deepEqual([ninth.status, ninth.body.error], [429, 'slow_down']);
      // a password is changed a few times an hour at most; one that was refused does not count
      assert.equal((await T.call('PUT', '/api/me/password', { token: other.token, body: { password: '123456' } })).status, 400);
      const second = await T.call('PUT', '/api/me/password', { token: other.token, body: { password: 'otter-7735' } });
      assert.equal(second.status, 200);
      assert.equal((await T.call('PUT', '/api/me/password', { token: second.body.token, body: { password: 'otter-7736' } })).status, 429);
    } finally { await T.stop(); }
  });
  await test('a profile keeps a limited number of devices signed in: the one unused the longest goes', async () => {
    const T = await startApi({ limits: { loginsPer10Min: 1000 } });
    try {
      const p = (await T.call('POST', '/api/players', { body: { name: 'Many Homes' } })).body;
      const first = (await T.call('PUT', '/api/me/password', { token: p.token, body: { password: 'tiger-4821' } })).body.token;
      // this device was used long ago, the others just now
      await sql`update player_tokens set last_used_at = now() - interval '30 days' where player_id = ${p.id}`;
      const tokens = [];
      for (let i = 0; i < TOKENS_MAX; i++) tokens.push((await T.call('POST', '/api/login', { body: { name: 'Many Homes', password: 'tiger-4821' } })).body.token);
      assert.equal((await sql`select count(*)::int as n from player_tokens where player_id = ${p.id}`)[0].n, TOKENS_MAX);
      assert.equal((await T.call('GET', '/api/me', { token: first })).status, 401);
      for (const t of [tokens[0], tokens[TOKENS_MAX - 1]]) assert.equal((await T.call('GET', '/api/me', { token: t })).status, 200);
    } finally { await T.stop(); }
  });
  // ---- oil drops, the garage, cloud saves and the match history
  {
    const D = await startApi({});
    const mk = async (name) => { const r = await D.call('POST', '/api/players', { body: { name } }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
    const balance = async (pl) => (await sql`select drops from players where id = ${pl.id}`)[0].drops;
    const ledger = async (pl) => (await sql`select coalesce(sum(amount), 0)::int as n from drop_events where player_id = ${pl.id}`)[0].n;
    const give = async (pl, n) => { await sql`insert into drop_events (player_id, amount, reason, ref) values (${pl.id}, ${n}, 'single', ${'test-' + crypto.randomUUID()})`; await sql`update players set drops = drops + ${n} where id = ${pl.id}`; };

    await test('a new profile starts with the welcome drops, and the profile tells the balance', async () => {
      const p = await mk('Drip');
      assert.equal(p.drops, DROPS.welcome);
      assert.equal((await D.call('GET', '/api/me', { token: p.token })).body.drops, DROPS.welcome);
      assert.equal(await ledger(p), DROPS.welcome);
    });
    await test('progress on a board pays drops: a better lap once a track a day, the top 10 and first place once', async () => {
      const lap = honest.kitchen;
      await sql`delete from lap_records where track_id = 'kitchen'`; // an empty board (the board tests above filled it)
      const cy = await mk('Cyan');
      const dee = await mk('Deep');
      const post = async (pl, l) => { const r = await D.call('POST', '/api/laps', { token: pl.token, body: l }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
      let r = await post(cy, stretch(lap, 1.1)); // first on an empty board
      assert.deepEqual([r.rank, r.drops.earned, r.drops.why], [1, DROPS.pb + DROPS.top10 + DROPS.record, ['pb', 'top10', 'record']]);
      assert.equal(r.drops.balance, DROPS.welcome + DROPS.pb + DROPS.top10 + DROPS.record);
      r = await post(cy, stretch(lap, 1.05)); // better again the same day, and still first: nothing more
      assert.deepEqual([r.rank, r.drops.earned], [1, 0]);
      r = await post(cy, stretch(lap, 1.2)); // slower: not kept, nothing
      assert.deepEqual([r.kept, r.drops.earned], [false, 0]);
      r = await post(dee, stretch(lap, 1.08)); // second
      assert.deepEqual([r.rank, r.drops.earned, r.drops.why], [2, DROPS.pb + DROPS.top10, ['pb', 'top10']]);
      r = await post(dee, lap); // takes first place
      assert.deepEqual([r.rank, r.drops.earned, r.drops.why], [1, DROPS.record, ['record']]);
      assert.equal(await balance(dee), await ledger(dee));
      assert.equal(await balance(cy), await ledger(cy));
    });
    await test('the garage: parts cost drops, are bought once and in order, and only owned parts can be fitted', async () => {
      const eve = await mk('Evie');
      const buy = (slot, id, carId = 'pipsqueak') => D.call('POST', '/api/me/garage/buy', { token: eve.token, body: { carId, slot, id } });
      const fit = (build, carId = 'pipsqueak') => D.call('PUT', '/api/me/garage/' + carId, { token: eve.token, body: { build } });
      assert.deepEqual((await D.call('GET', '/api/me/garage', { token: eve.token })).body, { drops: DROPS.welcome, cars: {}, paintVouchers: 0 });
      assert.equal((await D.call('GET', '/api/me/garage')).status, 401);
      let r = await buy('engine', 'stage2');
      assert.deepEqual([r.status, r.body.error, r.body.needs], [409, 'needs_part', 'stage1']);
      const stage1 = PARTS.engine.find((x) => x.id === 'stage1').price;
      r = await buy('engine', 'stage1');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual([r.body.drops, r.body.price, r.body.car.owned.engine], [DROPS.welcome - stage1, stage1, ['stage1']]);
      assert.equal((await buy('engine', 'stage1')).body.error, 'owned');
      r = await buy('boost', 'turbo');
      assert.deepEqual([r.status, r.body.error, r.body.drops], [409, 'not_enough', DROPS.welcome - stage1]);
      assert.equal((await buy('engine', 'stage9')).status, 400);
      assert.equal((await buy('roof', 'x')).status, 400);
      assert.equal((await buy('engine', 'stage1', 'nocar')).status, 400);
      // fitting: owned parts only, per car
      r = await fit({ engine: 'stage1' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.car.build.engine, 'stage1');
      r = await fit({ engine: 'stage1', boost: 'turbo' });
      assert.deepEqual([r.status, r.body.error, r.body.missing], [409, 'not_owned', { slot: 'boost', id: 'turbo' }]);
      assert.equal((await fit({ engine: 'stage1' }, 'needlenine')).status, 409); // bought for another car
      assert.equal((await fit({ power: 'pipsqueak' })).status, 200); // a car's own power is free
      // another car's power and the paint shop
      await give(eve, 1000);
      assert.equal((await buy('power', 'needlenine')).body.price, POWER_PRICE);
      assert.equal((await buy('paint', '')).body.price, PAINT_PRICE);
      const paint = { color: '#7a3ff2', accent: '#1e1e24', finish: 'pearl' };
      r = await fit({ engine: 'stage1', power: 'needlenine', paint });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const g = (await D.call('GET', '/api/me/garage', { token: eve.token })).body;
      assert.deepEqual(g.cars.pipsqueak.build, { engine: 'stage1', boost: 'none', spoiler: 'none', wheels: 'stock', power: 'needlenine', paint });
      assert.deepEqual(g.cars.pipsqueak.owned, { engine: ['stage1'], boost: [], spoiler: [], wheels: [], power: ['needlenine'], paint: true });
      assert.equal(g.drops, await ledger(eve));
      const buys = await sql`select amount, ref from drop_events where player_id = ${eve.id} and reason = 'buy' order by id`;
      assert.deepEqual(buys.map((x) => [x.amount, x.ref]), [[-stage1, 'pipsqueak:engine:stage1'], [-POWER_PRICE, 'pipsqueak:power:needlenine'], [-PAINT_PRICE, 'pipsqueak:paint:shop']]);
    });
    await test('two purchases at once cannot spend the same drops twice', async () => {
      const fay = await mk('Fayy');
      const lip = PARTS.spoiler.find((x) => x.id === 'lip').price;
      await sql`update players set drops = ${lip} where id = ${fay.id}`;
      const rs = await Promise.all(['pipsqueak', 'needlenine', 'brassknuckle'].map((carId) =>
        D.call('POST', '/api/me/garage/buy', { token: fay.token, body: { carId, slot: 'spoiler', id: 'lip' } })));
      assert.deepEqual(rs.map((x) => x.status).sort(), [200, 409, 409]);
      assert.equal(await balance(fay), 0);
    });
    await test('single-player races pay a little, once each, up to the daily cap', async () => {
      const gus = await mk('Gusto');
      const claim = (id, extra = {}) => ({ id, mode: 'race', position: 1, total: 6, finished: true, medal: null, ...extra });
      const first = claim('race-000001', { medal: 'gold' });
      let r = await D.call('POST', '/api/me/claims', { token: gus.token, body: { claims: [first, { id: 'bad id!', mode: 'race' }] } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual([r.body.earned, r.body.settled], [singleDrops(cleanClaim(first)), ['race-000001']]);
      assert.equal(singleDrops(cleanClaim(first)), DROPS.single[0] + DROPS.medal);
      r = await D.call('POST', '/api/me/claims', { token: gus.token, body: { claims: [first] } }); // the same race again
      assert.deepEqual([r.body.earned, r.body.settled], [0, ['race-000001']]);
      const many = Array.from({ length: 20 }, (_, i) => claim('race-1' + String(i).padStart(5, '0')));
      r = await D.call('POST', '/api/me/claims', { token: gus.token, body: { claims: many } });
      assert.equal(r.body.earned, DROPS.cap.single - singleDrops(cleanClaim(first)));
      assert.equal(r.body.settled.length, 20); // past the cap a claim is settled and pays nothing
      // the balance also holds what the day's challenges and the season paid: the races themselves paid the cap
      const paid = Object.fromEntries((await sql`select reason, sum(amount)::int as n from drop_events where player_id = ${gus.id} group by reason`).map((x) => [x.reason, x.n]));
      assert.equal(paid.single, DROPS.cap.single);
      assert.equal(r.body.drops, await ledger(gus));
      assert.equal((await sql`select sum(amount)::int as n from xp_events where player_id = ${gus.id} and reason = 'single'`)[0].n, CAREER.XP.cap.single);
      assert.equal((await D.call('POST', '/api/me/claims', { body: { claims: [first] } })).status, 401);
    });
    await test('cloud save: one progress object per player, replaced by each save', async () => {
      const hal = await mk('Halo');
      assert.deepEqual((await D.call('GET', '/api/me/save', { token: hal.token })).body, { progress: null, updatedAt: null });
      let r = await D.call('PUT', '/api/me/save', { token: hal.token, body: { progress: { v: 1, races: 3 } } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await D.call('PUT', '/api/me/save', { token: hal.token, body: { progress: { v: 1, races: 4, wins: 1 } } });
      r = await D.call('GET', '/api/me/save', { token: hal.token });
      assert.deepEqual(r.body.progress, { v: 1, races: 4, wins: 1 });
      assert.ok(r.body.updatedAt);
      assert.equal((await D.call('PUT', '/api/me/save', { token: hal.token, body: { progress: [1] } })).status, 400);
      assert.equal((await D.call('PUT', '/api/me/save', { token: hal.token, body: { progress: { pad: 'x'.repeat(70 * 1024) } } })).status, 413);
      assert.equal((await D.call('GET', '/api/me/save')).status, 401);
    });
    let ivy, jon;
    await test('a multiplayer race is saved with its standings and pays the players with a profile', async () => {
      ivy = await mk('Ivy');
      jon = await mk('Jonny');
      const started = new Date(Date.now() - 60000);
      const entries = [
        { playerId: ivy.id, name: 'Ivy', isBot: false, carId: 'needlenine', finished: true, finishMs: 95000, bestLapMs: 30500, lapsDone: 3 },
        { playerId: null, name: 'Guest', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 99000, bestLapMs: 31000, lapsDone: 3 },
        { playerId: jon.id, name: 'Jonny', isBot: false, carId: 'brassknuckle', finished: true, estimated: true, finishMs: 120000, bestLapMs: 33000, lapsDone: 2 },
        { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true, finishMs: 101000, bestLapMs: 32000, lapsDone: 3 },
      ];
      const saved = await D.api.recordMatch({ roomCode: 'ABCD', startedAt: started, trackId: 'garden', laps: 3, difficulty: 2, hostId: ivy.id, entries });
      assert.ok(saved && saved.matchId > 0);
      const pay = Object.fromEntries(saved.rewards.map((x) => [x.playerId, x.drops]));
      assert.deepEqual(pay, { [ivy.id]: matchDrops({ position: 1, finished: true }), [jon.id]: DROPS.matchDnf });
      let r = await D.call('GET', '/api/me/matches', { token: ivy.token });
      assert.equal(r.status, 200);
      assert.equal(r.body.more, false);
      const m = r.body.matches[0];
      assert.deepEqual([m.id, m.trackId, m.position, m.cars, m.humans, m.carId, m.finished, m.finishMs, m.bestLapMs, m.fastestLapMs, m.drops],
        [saved.matchId, 'garden', 1, 4, 3, 'needlenine', true, 95000, 30500, 30500, DROPS.match[0]]);
      r = await D.call('GET', '/api/matches/' + saved.matchId, { token: jon.token });
      assert.deepEqual(r.body.entries.map((e) => [e.position, e.name, e.isBot, e.you]), [[1, 'Ivy', false, false], [2, 'Guest', false, false], [3, 'Jonny', false, true], [4, 'Bot', true, false]]);
      assert.equal((await D.call('GET', '/api/matches/999999')).status, 404);
      assert.equal((await D.call('GET', '/api/me/matches')).status, 401);
    });
    await test('a race with one human, or too short to have been driven, is saved but pays nothing', async () => {
      const solo = await D.api.recordMatch({ roomCode: 'SOLO', startedAt: new Date(Date.now() - 60000), trackId: 'garden', laps: 3, difficulty: 2,
        entries: [{ playerId: ivy.id, name: 'Ivy', isBot: false, carId: 'needlenine', finished: true }, { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true }] });
      assert.deepEqual(solo.rewards.map((x) => x.drops), [0]);
      const quick = await D.api.recordMatch({ roomCode: 'FAST', startedAt: new Date(Date.now() - 5000), trackId: 'garden', laps: 3, difficulty: 2,
        entries: [{ playerId: ivy.id, name: 'Ivy', isBot: false, carId: 'needlenine', finished: true }, { playerId: jon.id, name: 'Jonny', isBot: false, carId: 'pipsqueak', finished: true }] });
      assert.deepEqual(quick.rewards.map((x) => x.drops), [0, 0]);
      const list = (await D.call('GET', '/api/me/matches', { token: ivy.token })).body.matches;
      assert.deepEqual(list.map((x) => x.drops), [0, 0, DROPS.match[0]]);
    });
    await test('match drops stop at the daily cap, and the history pages back', async () => {
      const kim = await mk('Kimmy');
      const lee = await mk('Leely');
      let paid = 0;
      for (let i = 0; i < 16; i++) {
        const s = await D.api.recordMatch({ roomCode: 'CAPS', startedAt: new Date(Date.now() - 60000), trackId: 'beach', laps: 2, difficulty: 1,
          entries: [{ playerId: kim.id, name: 'Kimmy', isBot: false, carId: 'needlenine', finished: true }, { playerId: lee.id, name: 'Leely', isBot: false, carId: 'pipsqueak', finished: true }] });
        paid += s.rewards.find((x) => x.playerId === kim.id).drops;
      }
      assert.equal(paid, DROPS.cap.match);
      const p1 = (await D.call('GET', '/api/me/matches', { token: kim.token })).body;
      assert.deepEqual([p1.matches.length, p1.more], [20 > 16 ? 16 : 20, false]);
      const extra = await D.api.recordMatch({ roomCode: 'MORE', startedAt: new Date(), trackId: 'beach', laps: 2, difficulty: 1,
        entries: Array.from({ length: 5 }, () => ({ playerId: kim.id, name: 'Kimmy', isBot: false, carId: 'needlenine', finished: true })) });
      assert.equal(extra.rewards.length, 1); // one player in a race once, however the host lists it
      for (let i = 0; i < 4; i++) await D.api.recordMatch({ roomCode: 'MORE', startedAt: new Date(), trackId: 'beach', laps: 2, difficulty: 1, entries: [{ playerId: kim.id, name: 'Kimmy', isBot: false, carId: 'needlenine', finished: true }] });
      const a = (await D.call('GET', '/api/me/matches', { token: kim.token })).body;
      assert.deepEqual([a.matches.length, a.more], [20, true]);
      const b = (await D.call('GET', '/api/me/matches?before=' + a.matches[19].id, { token: kim.token })).body;
      assert.deepEqual([b.matches.length, b.more], [1, false]);
    });
    await test('relay: races of players with a token are saved, and each hears what it paid', async () => {
      const server = http.createServer();
      const relay = attachRelay(server, { path: '/mp', authenticate: D.api.authenticate, onResult: D.api.recordMatch });
      await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
      const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
      const open = async (first) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/mp`);
        const inbox = [];
        ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
        await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
        ws.send(JSON.stringify(first));
        const next = async (pred, ms = 3000) => {
          for (let i = 0; i < ms / 20; i++) { const k = inbox.findIndex(pred); if (k >= 0) return inbox.splice(k, 1)[0]; await new Promise((r) => setTimeout(r, 20)); }
          return null;
        };
        const w = await next((m) => m.t === 'welcome');
        return { ws, inbox, next, id: w.id, code: w.code, send: (o) => ws.send(JSON.stringify(o)) };
      };
      try {
        const host = await open({ t: 'host', name: 'Ivy', meta: {}, auth: ivy.token });
        const guest = await open({ t: 'join', code: host.code, name: 'Imposter', meta: {}, auth: jon.token });
        const anon = await open({ t: 'join', code: host.code, name: 'Anon', meta: {}, auth: 'not-a-real-token-at-all-000' });
        // the relay shows the profile's name, not the one the client sent
        const named = await host.next((m) => m.t === 'peers' && m.peers.some((x) => x.name === 'Jonny'));
        assert.ok(named, 'the joiner shows up under its profile name');
        // a result before the race was locked is ignored
        const entries = [
          { netId: guest.id, name: 'Jonny', carId: 'pipsqueak', kind: 'human', finished: true, estimated: false, finishMs: 90000, bestLapMs: 29000, lapsDone: 3 },
          { netId: host.id, name: 'Ivy', carId: 'needlenine', kind: 'human', finished: true, estimated: false, finishMs: 91000, bestLapMs: 29500, lapsDone: 3 },
          { netId: anon.id, name: 'Anon', carId: 'pipsqueak', kind: 'human', finished: true, estimated: false, finishMs: 95000, bestLapMs: 30000, lapsDone: 3 },
          { netId: null, name: 'Bot', carId: 'pipsqueak', kind: 'bot', finished: false, estimated: true, finishMs: 99000, bestLapMs: 31000, lapsDone: 2 },
        ];
        const count = async () => (await sql`select count(*)::int as n from matches where room_code = ${host.code}`)[0].n;
        host.send({ t: 'result', trackId: 'garden', laps: 3, difficulty: 2, entries });
        await new Promise((r) => setTimeout(r, 200));
        assert.equal(await count(), 0);
        host.send({ t: 'room', patch: { locked: true } });
        await host.next((m) => m.t === 'room' && m.room.locked === true);
        relay.rooms.get(host.code).race.startedAt = new Date(Date.now() - 60000); // as if three laps had been driven
        guest.send({ t: 'result', trackId: 'garden', laps: 3, difficulty: 2, entries }); // not the host: ignored
        host.send({ t: 'result', trackId: 'garden', laps: 3, difficulty: 2, entries });
        host.send({ t: 'result', trackId: 'garden', laps: 3, difficulty: 2, entries }); // twice: saved once
        const rg = await guest.next((m) => m.t === 'reward');
        const rh = await host.next((m) => m.t === 'reward');
        assert.ok(rg && rh, 'both players with a profile hear about the reward');
        assert.deepEqual([rg.drops, rh.drops], [DROPS.match[0], DROPS.match[1]]);
        assert.equal(rg.matchId, rh.matchId);
        assert.equal(rg.balance, await balance(jon));
        assert.equal(await anon.next((m) => m.t === 'reward', 300), null);
        assert.equal(await count(), 1);
        const rows = await sql`select position, name, player_id, is_bot from match_entries where match_id = ${rg.matchId} order by position`;
        assert.deepEqual(rows.map((x) => [x.position, x.name, x.player_id, x.is_bot]), [[1, 'Jonny', jon.id, false], [2, 'Ivy', ivy.id, false], [3, 'Anon', null, false], [4, 'Bot', null, true]]);
        assert.equal((await sql`select host_id from matches where id = ${rg.matchId}`)[0].host_id, ivy.id);
      } finally {
        relay.close();
        await new Promise((r) => server.close(() => r(undefined)));
      }
    });
    await test('friends: a request, taking it, the recent players, removing; and the relay: status, invites, a party', async () => {
      const una = await mk('Una'), vic = await mk('Victor'), wes = await mk('Wes');
      const F = (who) => D.call('GET', '/api/me/friends', { token: who.token });
      // by name (any case, spaces ignored), then the other side takes it by asking back
      let r = await D.call('POST', '/api/me/friends', { token: una.token, body: { name: ' victor ' } });
      assert.deepEqual([r.status, r.body.state, r.body.id], [200, 'sent', vic.id]);
      r = await D.call('POST', '/api/me/friends', { token: una.token, body: { name: 'victor' } });
      assert.equal(r.body.state, 'sent', 'asking twice changes nothing');
      assert.deepEqual((await F(vic)).body.friends, [{ id: una.id, name: 'Una', state: 'received' }]);
      r = await D.call('POST', '/api/me/friends', { token: vic.token, body: { id: una.id } });
      assert.equal(r.body.state, 'friends');
      assert.deepEqual((await F(una)).body.friends, [{ id: vic.id, name: 'Victor', state: 'friends' }]);
      assert.deepEqual(await D.api.friendIds(una.id), [vic.id]);
      assert.equal((await D.call('POST', '/api/me/friends', { token: una.token, body: { name: 'nobody-at-all' } })).status, 404);
      assert.equal((await D.call('POST', '/api/me/friends', { token: una.token, body: { name: 'Una' } })).status, 400);
      assert.equal((await D.call('POST', '/api/me/friends', { token: una.token, body: {} })).status, 400);
      assert.equal((await D.call('GET', '/api/me/friends')).status, 401);
      // a race together puts Wes on Una's "recent" list (and Victor, a friend already, not)
      await D.api.recordMatch({ roomCode: 'FRND', startedAt: new Date(), trackId: 'garden', laps: 1, difficulty: 1, entries: [
        { playerId: una.id, name: 'Una', isBot: false, carId: 'pipsqueak', finished: true },
        { playerId: wes.id, name: 'Wes', isBot: false, carId: 'pipsqueak', finished: true },
        { playerId: vic.id, name: 'Victor', isBot: false, carId: 'pipsqueak', finished: true },
        { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true }] });
      assert.deepEqual((await F(una)).body.recent, [{ id: wes.id, name: 'Wes' }]);

      // the relay: presence for friends, a room invite, a party that goes into a Quick race together
      const server = http.createServer();
      const relay = attachRelay(server, { path: '/mp', authenticate: D.api.authenticate, onResult: D.api.recordMatch, friendsOf: D.api.friendIds });
      await new Promise((res) => server.listen(0, '127.0.0.1', () => res(undefined)));
      const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
      const sock = async (first) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/mp`);
        const inbox = [];
        ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
        await new Promise((res, j) => { ws.once('open', res); ws.once('error', j); });
        ws.send(JSON.stringify(first));
        const next = async (pred, ms = 3000) => {
          for (let i = 0; i < ms / 20; i++) { const k = inbox.findIndex(pred); if (k >= 0) return inbox.splice(k, 1)[0]; await new Promise((res) => setTimeout(res, 20)); }
          return null;
        };
        return { ws, inbox, next, send: (o) => ws.send(JSON.stringify(o)) };
      };
      try {
        const pu = await sock({ t: 'hello', auth: una.token });
        const first = await pu.next((m) => m.t === 'presence');
        assert.deepEqual(first.friends, { [vic.id]: 'offline' });
        const pv = await sock({ t: 'hello', auth: vic.token });
        assert.deepEqual((await pv.next((m) => m.t === 'presence')).friends, { [una.id]: 'online' });
        assert.ok(await pu.next((m) => m.t === 'presence' && m.friends[vic.id] === 'online'), 'Una sees Victor come online');
        const anon = await sock({ t: 'hello', auth: 'not-a-real-token-at-all-000' });
        assert.ok((await anon.next((m) => m.t === 'presence')).off, 'no profile: nothing to show');
        // Victor opens a room: Una sees him in a lobby, then racing
        const room = await sock({ t: 'host', name: 'V', meta: {}, auth: vic.token });
        const w = await room.next((m) => m.t === 'welcome');
        assert.ok(await pu.next((m) => m.t === 'presence' && m.friends[vic.id] === 'lobby'));
        room.send({ t: 'invite', to: una.id });
        const inv = await pu.next((m) => m.t === 'invite');
        assert.deepEqual([inv.from.id, inv.from.name, inv.code], [vic.id, 'Victor', w.code]);
        assert.deepEqual(await room.next((m) => m.t === 'invited'), { t: 'invited', to: una.id, ok: true });
        await new Promise((res) => setTimeout(res, 1100));
        room.send({ t: 'invite', to: wes.id }); // not a friend
        assert.equal((await room.next((m) => m.t === 'invited')).ok, false);
        room.send({ t: 'room', patch: { locked: true } });
        assert.ok(await pu.next((m) => m.t === 'presence' && m.friends[vic.id] === 'racing'));
        room.ws.close();
        assert.ok(await pu.next((m) => m.t === 'presence' && m.friends[vic.id] === 'online'));
        // a party: only friends can be asked; a stale invite cannot be taken
        pu.send({ t: 'party-invite', to: wes.id });
        pv.send({ t: 'party-join', leader: una.id });
        assert.ok(await pv.next((m) => m.t === 'party-error'), 'no invite yet');
        await new Promise((res) => setTimeout(res, 600));
        pu.send({ t: 'party-invite', to: vic.id });
        const pinv = await pv.next((m) => m.t === 'party-invite');
        assert.deepEqual(pinv.from, { id: una.id, name: 'Una' });
        await new Promise((res) => setTimeout(res, 600));
        pv.send({ t: 'party-join', leader: una.id });
        const pa = await pu.next((m) => m.t === 'party' && m.party);
        assert.deepEqual([pa.party.leader, pa.party.members.map((x) => x.id)], [una.id, [una.id, vic.id]]);
        assert.ok(await pv.next((m) => m.t === 'party' && m.party && m.party.members.length === 2));
        // the leader takes the party into a Quick race: Victor is told where to go, his seat is kept
        const q = await sock({ t: 'quick', name: 'U', meta: {}, auth: una.token });
        const qw = await q.next((m) => m.t === 'welcome');
        assert.ok(qw && qw.room.quick && qw.room.quick.mode === 'casual' && qw.isHost);
        const go = await pv.next((m) => m.t === 'party-go');
        assert.equal(go.code, qw.code);
        assert.equal(relay.rooms.get(qw.code).held.has(vic.id), true);
        const vq = await sock({ t: 'join', code: go.code, name: 'V', meta: {}, auth: vic.token });
        assert.ok(await vq.next((m) => m.t === 'welcome'));
        await new Promise((res) => setTimeout(res, 100));
        assert.equal(relay.rooms.get(qw.code).held.size, 0, 'the kept seat is taken');
        // leaving the party: it ends (one player is no party)
        pv.send({ t: 'party-leave' });
        assert.ok(await pu.next((m) => m.t === 'party' && m.party === null));
        assert.equal(relay.parties.size, 0);
        // removing a friend, and the relay reads the list again
        assert.equal((await D.call('DELETE', '/api/me/friends/' + vic.id, { token: una.token })).status, 204);
        assert.deepEqual((await F(vic)).body.friends, []);
        pu.send({ t: 'friends' });
        assert.ok(await pu.next((m) => m.t === 'presence' && m.full && !(vic.id in m.friends)));
        assert.ok(await pv.next((m) => m.t === 'presence' && m.full && !(una.id in m.friends)), 'the other side hears it too');
        for (const x of [pu, pv, anon, q, vq]) x.ws.close();
      } finally {
        relay.close();
        await new Promise((res) => server.close(() => res(undefined)));
      }
    });
    await test('career: XP and levels, the day\'s challenges, mastery, the event, the season, the look and ranked', async () => {
      const C = CAREER;
      const xan = await mk('Xander');
      const yur = await mk('Yurii');
      const day = C.dayKey();
      const ids = C.dailyChallenges(day, xan.id);
      const ev = C.eventOf();
      const G = async (pl) => { const r = await D.call('GET', '/api/me/career', { token: pl.token }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
      let c = await G(xan);
      assert.deepEqual([c.level.level, c.level.total, c.today.streak, c.today.streakDone], [1, 0, 0, false]);
      assert.deepEqual(c.today.challenges.map((x) => [x.id, x.progress, x.done]), ids.map((id) => [id, 0, false]));
      assert.deepEqual(c.look, C.DEFAULT_LOOK);
      assert.deepEqual([c.ranked.rating, c.ranked.tier, c.ranked.placementsLeft], [C.RANK.start, null, C.RANK.placements]);
      assert.deepEqual([c.event.trackId, c.event.twist, c.event.points, c.event.races], [ev.trackId, ev.twist, 0, 0]);
      assert.deepEqual([c.season.n, c.season.tier, c.season.xp], [C.seasonOf().n, 0, 0]);
      assert.equal((await D.call('GET', '/api/me/career')).status, 401);

      // three event wins with every counter full, and one race on another track that is not the event's
      const big = { tricks: 99, hits: 99, ults: 99, items: 99, drifts: 99 };
      const other = C.EVENT_TRACKS.find((t) => t !== ev.trackId);
      const claim = (id, trackId) => ({ id, mode: 'race', position: 1, total: 8, finished: true, medal: null, carId: 'needlenine', trackId, event: true, stats: big });
      let r = await D.call('POST', '/api/me/claims', { token: xan.token, body: { claims: [claim('evt-000001', ev.trackId), claim('evt-000002', ev.trackId), claim('evt-000003', ev.trackId), claim('evt-000004', other)] } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const byClaims = ids.filter((id) => id !== 'mp2'); // a multiplayer race is counted from the relay's result
      assert.deepEqual(r.body.career.challenges.map((x) => x.id).sort(), byClaims.slice().sort());
      assert.deepEqual(r.body.career.streak, { days: 1, bonus: false });
      const chXp = byClaims.reduce((n, id) => n + C.CHALLENGE_BY_ID[id].xp, 0);
      assert.equal(r.body.career.xp, 4 * C.XP.single[0] + chXp);
      assert.equal(r.body.career.levelBefore, 1);
      assert.equal(r.body.career.level, C.levelOf(r.body.career.total).level);
      c = await G(xan);
      assert.deepEqual([c.event.points, c.event.races], [3 * C.EVENT_POINTS[0], 3]);
      assert.deepEqual(c.mastery.needlenine, C.masteryOf(4 * C.XP.single[0])); // the challenges pay no car
      assert.deepEqual([c.today.streak, c.today.streakDone], [1, true]);
      for (const x of c.today.challenges) assert.equal(x.done, x.id !== 'mp2', x.id);
      // the same claims again pay nothing more
      const before = c.level.total;
      r = await D.call('POST', '/api/me/claims', { token: xan.token, body: { claims: [claim('evt-000001', ev.trackId)] } });
      assert.deepEqual([r.body.career.xp, r.body.career.challenges, (await G(xan)).event.races], [0, [], 3]);
      const ef = await D.call('GET', '/api/events/current', { token: xan.token });
      assert.equal(ef.status, 200);
      assert.deepEqual([ef.body.week, ef.body.trackId], [ev.week, ev.trackId]);
      assert.deepEqual(ef.body.entries.find((x) => x.you), { rank: 1, name: 'Xander', points: 30, races: 3, you: true });

      // ranked: five races between two people (and a bot) move both ratings; then the tiers show
      let rx = { rating: C.RANK.start, games: 0 }, ry = { rating: C.RANK.start, games: 0 };
      for (let i = 0; i < C.RANK.placements; i++) {
        const entries = [
          { playerId: xan.id, name: 'Xander', isBot: false, carId: 'needlenine', finished: true },
          { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true },
          { playerId: yur.id, name: 'Yurii', isBot: false, carId: 'pipsqueak', finished: true },
        ];
        const want = C.rankDeltas([{ id: xan.id, ...rx, finished: true }, { id: null, finished: true }, { id: yur.id, ...ry, finished: true }]);
        const m = await D.api.recordMatch({ roomCode: 'RANK', startedAt: new Date(Date.now() - 60000), trackId: 'garden', laps: 1, difficulty: 2, ranked: true, entries });
        const ax = m.rewards.find((x) => x.playerId === xan.id), ay = m.rewards.find((x) => x.playerId === yur.id);
        assert.deepEqual([ax.rank.delta, ay.rank.delta], [want.get(xan.id), want.get(yur.id)]);
        assert.ok(ax.rank.delta > 0 && ay.rank.delta < 0);
        assert.equal(ax.career.xp >= C.matchXp({ position: 1, finished: true }), true);
        rx = { rating: ax.rank.rating, games: ax.rank.games };
        ry = { rating: ay.rank.rating, games: ay.rank.games };
        assert.equal(ax.rank.placementsLeft, C.RANK.placements - i - 1);
        assert.equal(ax.rank.tier, i + 1 < C.RANK.placements ? null : C.tierOf(rx.rating, rx.games).id);
        if (i === 1 && ids.includes('mp2')) assert.deepEqual(ax.career.challenges.map((x) => x.id), ['mp2']);
      }
      assert.equal(await D.api.ratingOf(xan.id), rx.rating);
      assert.equal(await D.api.ratingOf('not-a-uuid'), C.RANK.start);
      // one person and a bot: a ranked race that moves nothing
      const lone = await D.api.recordMatch({ roomCode: 'LONE', startedAt: new Date(Date.now() - 60000), trackId: 'garden', laps: 1, difficulty: 2, ranked: true,
        entries: [{ playerId: xan.id, name: 'Xander', isBot: false, carId: 'needlenine', finished: true }, { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true }] });
      assert.equal(lone.rewards[0].rank, null);
      const top = (await D.call('GET', '/api/ranked/top', { token: yur.token })).body;
      const mine = top.entries.filter((x) => x.name === 'Xander' || x.name === 'Yurii');
      assert.deepEqual(mine.map((x) => [x.name, x.rating, x.tier, x.you]), [
        ['Xander', rx.rating, C.tierOf(rx.rating, 5).id, false], ['Yurii', ry.rating, C.tierOf(ry.rating, 5).id, true]]);
      c = await G(xan);
      assert.deepEqual([c.ranked.rating, c.ranked.games, c.ranked.placementsLeft, c.ranked.tier], [rx.rating, 5, 0, C.tierOf(rx.rating, 5).id]);
      assert.ok(c.level.total > before);

      // the season: every XP counts, and the tiers it crossed paid their drops
      assert.equal(c.season.xp, c.level.total);
      assert.equal(c.season.tier, C.seasonTier(c.level.total));
      const seasonDrops = Array.from({ length: c.season.tier }, (_, i) => C.seasonReward(i + 1)).reduce((n, x) => n + (x.drops || 0), 0);
      assert.equal((await sql`select coalesce(sum(amount), 0)::int as n from drop_events where player_id = ${xan.id} and reason = 'season'`)[0].n, seasonDrops);
      assert.equal(c.owned.includes('trail-season'), c.season.tier >= 10);

      // the look: only what the level has unlocked
      assert.ok(c.level.level >= 4 && c.level.level < 10, 'level ' + c.level.level);
      const L = (pl, look) => D.call('PUT', '/api/me/look', { token: pl.token, body: { look } });
      r = await L(xan, { horn: 'horn-duck' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.look.horn, 'horn-duck');
      r = await L(xan, { horn: 'horn-truck' });
      assert.deepEqual([r.status, r.body.error], [409, 'locked']);
      assert.equal((await L(xan, { horn: 'trail-mint' })).status, 400);
      assert.equal((await L(xan, { horn: 'nope' })).status, 400);
      assert.equal((await D.call('PUT', '/api/me/look', { body: { look: {} } })).status, 401);
      c = await G(xan);
      assert.deepEqual(c.look, { ...C.DEFAULT_LOOK, horn: 'horn-duck' });
    });
    await test('career: the 7th day of a streak pays its bonus', async () => {
      const zed = await mk('Zedd');
      const yesterday = C_day(-1);
      await sql`update players set streak = 6, streak_day = ${yesterday}::date where id = ${zed.id}`;
      const big = { tricks: 99, hits: 99, ults: 99, items: 99, drifts: 99 };
      const claims = [1, 2, 3].map((i) => ({ id: 'strk-00000' + i, mode: 'race', position: 1, total: 8, finished: true, medal: null, carId: 'pipsqueak', trackId: 'garden', event: false, stats: big }));
      const r = await D.call('POST', '/api/me/claims', { token: zed.token, body: { claims } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.career.streak, { days: 7, bonus: true });
      assert.equal((await sql`select amount from drop_events where player_id = ${zed.id} and reason = 'streak'`)[0].amount, CAREER.STREAK_DROPS);
      assert.equal((await sql`select amount from xp_events where player_id = ${zed.id} and reason = 'streak'`)[0].amount, CAREER.XP.streak);
      // a missed day starts the streak again
      await sql`delete from challenge_days where player_id = ${zed.id}`;
      await sql`update players set streak_day = ${C_day(-3)}::date where id = ${zed.id}`;
      const again = await D.call('POST', '/api/me/claims', { token: zed.token, body: { claims: claims.map((x) => ({ ...x, id: x.id.replace('strk', 'stra') })) } });
      assert.deepEqual(again.body.career.streak, { days: 1, bonus: false });
    });
    await test('career: the relay saving a race while its players claim their counters does not deadlock', async () => {
      // the race the relay saves and each player's own 'mp' claim touch the same rows at the same moment
      const a = await mk('Lockaa'), b = await mk('Lockbb');
      for (let round = 0; round < 8; round++) {
        await sql`delete from challenge_days where player_id in (${a.id}, ${b.id})`;
        const entries = [
          { playerId: round % 2 ? b.id : a.id, name: 'x', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 80000 },
          { playerId: round % 2 ? a.id : b.id, name: 'y', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 81000 },
        ];
        const mpClaim = (who, i) => D.call('POST', '/api/me/claims', { token: who.token, body: { claims: [{ id: `lk${round}-${i}-0000000`, mode: 'mp', position: 1, total: 8, finished: true, medal: null, carId: 'pipsqueak', stats: { tricks: 3, hits: 2, ults: 1, items: 4, drifts: 2 } }] } });
        const [saved, ra, rb] = await Promise.all([
          D.api.recordMatch({ roomCode: 'LOCK', startedAt: new Date(Date.now() - 120000), trackId: 'garden', laps: 3, difficulty: 2, entries }),
          mpClaim(a, 1), mpClaim(b, 2),
        ]);
        assert.ok(saved && saved.matchId, 'round ' + round + ': the race was saved');
        assert.equal(saved.rewards.length, 2);
        for (const r of saved.rewards) assert.ok(r.career && r.career.xp > 0, 'the race paid XP');
        assert.equal(ra.status, 200, JSON.stringify(ra.body));
        assert.equal(rb.status, 200, JSON.stringify(rb.body));
      }
    });

    // ---- achievements, the collection book, rivals, welcome back, ghost challenges, crews and cups
    const claimOf = (id, more = {}) => ({ id, mode: 'race', position: 1, total: 8, finished: true, medal: null, carId: 'pipsqueak', trackId: 'garden', event: false, stats: { tricks: 2, hits: 1, ults: 1, items: 3, drifts: 4 }, ...more });
    const extrasOf = async (pl) => { const r = await D.call('GET', '/api/me/extras', { token: pl.token }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
    await test('the shared rules: achievements, the collection and the cup calendar', async () => {
      assert.equal(new Set(EXTRAS.ACHIEVEMENTS.map((a) => a.id)).size, EXTRAS.ACHIEVEMENTS.length);
      assert.ok(EXTRAS.ACHIEVEMENTS.length >= 40);
      assert.deepEqual(EXTRAS.reached({ races: 1, wins: 0 }), ['race-1']);
      assert.equal(EXTRAS.COLLECTION_TOTAL, carsModule.CARS.reduce((n, c) => n + c.paints.length, 0));
      const d = EXTRAS.lifeDelta({ finished: true, position: 1, total: 8, conditions: 'night', mirror: true, stats: { drifts: 5 } });
      assert.deepEqual([d.races, d.wins, d.podiums, d.night, d.rain, d.mirror, d.drifts, d.battles], [1, 1, 1, 1, 0, 1, 5, 0]);
      const b = EXTRAS.lifeDelta({ finished: true, position: 1, total: 4, battle: true });
      assert.deepEqual([b.races, b.wins, b.battles, b.battleWins], [0, 0, 1, 1]);
      // a cup is open on Saturday and Sunday (UTC), with four different tracks that are the same all weekend
      const mon = Date.UTC(2026, 11, 21, 12), sat = Date.UTC(2026, 11, 26, 0, 0, 1), sun = Date.UTC(2026, 11, 27, 23, 59), nextMon = Date.UTC(2026, 11, 28);
      assert.deepEqual([EXTRAS.cupOf(mon).open, EXTRAS.cupOf(sat).open, EXTRAS.cupOf(sun).open, EXTRAS.cupOf(nextMon).open], [false, true, true, false]);
      assert.deepEqual(EXTRAS.cupOf(sat).tracks, EXTRAS.cupOf(sun).tracks);
      assert.equal(new Set(EXTRAS.cupOf(sat).tracks).size, EXTRAS.CUP_RACES);
      assert.equal(EXTRAS.cupOf(nextMon).weekend, EXTRAS.cupOf(sat).weekend + 1);
      assert.deepEqual([EXTRAS.crewPoints({ mp: true, position: 1, finished: true }), EXTRAS.crewPoints({ mp: false, position: 5, finished: true }), EXTRAS.crewPoints({ mp: false, finished: false })], [12, 2, 0]);
    });
    let ach;
    await test('a race counts for achievements and the collection book, once', async () => {
      ach = await mk('Achy');
      const start = await balance(ach);
      let r = await D.call('POST', '/api/me/claims', { token: ach.token, body: { claims: [claimOf('ach-000001', { conditions: 'night', mirror: true, paint: 'stock' })] } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.career.achievements.map((a) => a.id).sort(), ['race-1', 'win-1']);
      assert.deepEqual(r.body.career.collection.map((c) => [c.carId, c.paintId, c.have]), [['pipsqueak', 'stock', 1]]);
      const paid = EXTRAS.ACHIEVEMENT_BY_ID['race-1'].drops + EXTRAS.ACHIEVEMENT_BY_ID['win-1'].drops;
      // (a daily challenge may pay too: which ones a player has depends on their id)
      const by = async (reason) => Number((await sql`select coalesce(sum(amount), 0)::int as n from drop_events where player_id = ${ach.id} and reason = ${reason}`)[0].n);
      assert.deepEqual([await by('achievement'), await by('single')], [paid, singleDrops(cleanClaim(claimOf('ach-000001')))]);
      assert.ok((await balance(ach)) >= start + paid);
      assert.equal(await balance(ach), await ledger(ach));
      // the same claim again changes nothing: no counters, no entry, no drops
      r = await D.call('POST', '/api/me/claims', { token: ach.token, body: { claims: [claimOf('ach-000001', { paint: 'stock' })] } });
      assert.deepEqual([r.body.career.achievements.length, r.body.career.collection.length, r.body.settled], [0, 0, ['ach-000001']]);
      const x = await extrasOf(ach);
      assert.deepEqual([x.achievements.facts.races, x.achievements.facts.wins, x.achievements.facts.night, x.achievements.facts.mirror, x.achievements.facts.drifts, x.achievements.facts.tracks], [1, 1, 1, 1, 4, 1]);
      assert.deepEqual(Object.keys(x.achievements.earned).sort(), ['race-1', 'win-1']);
      assert.deepEqual(x.collection.have, [['pipsqueak', 'stock']]);
      assert.equal(x.collection.total, EXTRAS.COLLECTION_TOTAL);
      // a paint job the car does not have is no entry; an unfinished race is none either
      r = await D.call('POST', '/api/me/claims', { token: ach.token, body: { claims: [claimOf('ach-000002', { paint: 'no-such-paint' }), claimOf('ach-000003', { finished: false, paint: carsModule.CARS[0].paints[1].id, carId: carsModule.CARS[0].id })] } });
      assert.equal(r.body.career.collection.length, 0);
      assert.equal((await extrasOf(ach)).achievements.facts.races, 2);
      assert.equal((await D.call('GET', '/api/me/extras')).status, 401);
    });
    await test('filling the collection book pays at a quarter, a half, three quarters and the lot', async () => {
      const all = EXTRAS.COLLECTION.filter((e) => !(e.carId === 'pipsqueak' && e.paintId === 'stock'));
      const quarter = Math.ceil(EXTRAS.COLLECTION_TOTAL * 0.25);
      await sql`insert into collection ${sql(all.slice(0, quarter - 2).map((e) => ({ player_id: ach.id, car_id: e.carId, paint_id: e.paintId })))}`;
      const next = all[quarter - 2];
      const before = await balance(ach);
      const r = await D.call('POST', '/api/me/claims', { token: ach.token, body: { claims: [claimOf('ach-000010', { position: 8, carId: next.carId, paint: next.paintId, stats: null })] } });
      const got = r.body.career.collection[0];
      assert.deepEqual([got.have, got.pct >= 25, got.steps.map((s) => s.pct)], [quarter, true, [25]]);
      assert.ok((await balance(ach)) - before >= EXTRAS.COLLECTION_STEPS[0].drops);
      assert.equal(await balance(ach), await ledger(ach));
      const x = await extrasOf(ach);
      assert.deepEqual(x.collection.steps.map((s) => s.done), [true, false, false, false]);
      assert.ok(x.achievements.earned['cars-8'] || x.achievements.facts.cars < 8);
    });
    await test('back after three days: the next race pays double XP and a free paint shop', async () => {
      const wb = await mk('Welly');
      let r = await D.call('POST', '/api/me/claims', { token: wb.token, body: { claims: [claimOf('wel-000001')] } });
      assert.equal(r.body.career.welcomeBack, null); // a first race is no return
      assert.equal((await extrasOf(wb)).welcome.due, false);
      await sql`update players set last_race_at = now() - interval '4 days' where id = ${wb.id}`;
      assert.equal((await extrasOf(wb)).welcome.due, true);
      const xp0 = Number((await sql`select xp from players where id = ${wb.id}`)[0].xp);
      r = await D.call('POST', '/api/me/claims', { token: wb.token, body: { claims: [claimOf('wel-000002', { position: 2 }), claimOf('wel-000003', { position: 2 })] } });
      const race = CAREER.XP.single[1];
      assert.deepEqual(r.body.career.welcomeBack, { bonusXp: race, paint: true });
      // (the first of the two races is doubled, the second is an ordinary one; challenges may add their own XP)
      const earnedXp = Number((await sql`select coalesce(sum(amount), 0)::int as n from xp_events where player_id = ${wb.id} and reason in ('single', 'welcome') and ref in ('wel-000002', 'wel-000003')`)[0].n);
      assert.equal(earnedXp, race * 3);
      assert.ok(Number((await sql`select xp from players where id = ${wb.id}`)[0].xp) >= xp0 + race * 3);
      let g = await D.call('GET', '/api/me/garage', { token: wb.token });
      assert.equal(g.body.paintVouchers, 1);
      // the free paint shop costs nothing; the next one has its price again
      const drops = g.body.drops;
      r = await D.call('POST', '/api/me/garage/buy', { token: wb.token, body: { carId: 'pipsqueak', slot: 'paint', id: 'shop' } });
      assert.deepEqual([r.status, r.body.price, r.body.drops, r.body.paintVouchers], [200, 0, drops, 0]);
      r = await D.call('POST', '/api/me/garage/buy', { token: wb.token, body: { carId: carsModule.CARS[1].id, slot: 'paint', id: 'shop' } });
      assert.deepEqual([r.status, r.body.price], [200, PAINT_PRICE]);
      assert.equal((await extrasOf(wb)).welcome.due, false);
      assert.equal(await balance(wb), await ledger(wb));
    });
    let ria, rob;
    await test('rivals: an online race moves the head to head of every pair of people in it', async () => {
      ria = await mk('Ria');
      rob = await mk('Robb');
      const race = (first, second, code) => D.api.recordMatch({ roomCode: code, startedAt: new Date(Date.now() - 60000), trackId: 'garden', laps: 3, difficulty: 2, hostId: ria.id, entries: [
        { playerId: first.id, name: first.name, isBot: false, carId: 'pipsqueak', finished: true, finishMs: 90000, bestLapMs: 30000, lapsDone: 3 },
        { playerId: null, name: 'Bot', isBot: true, carId: 'pipsqueak', finished: true, finishMs: 91000, bestLapMs: 30000, lapsDone: 3 },
        { playerId: second.id, name: second.name, isBot: false, carId: 'pipsqueak', finished: true, finishMs: 92000, bestLapMs: 30000, lapsDone: 3 },
      ] });
      let saved = await race(ria, rob, 'RIV1');
      const of = (id) => saved.rewards.find((x) => x.playerId === id).career;
      assert.deepEqual(of(ria.id).rivals, [{ id: rob.id, name: 'Robb', wins: 1, losses: 0 }]);
      assert.deepEqual(of(rob.id).rivals, [{ id: ria.id, name: 'Ria', wins: 0, losses: 1 }]);
      assert.ok(of(ria.id).achievements.some((a) => a.id === 'mpwin-1'));
      await race(ria, rob, 'RIV2');
      saved = await race(rob, ria, 'RIV3');
      saved = await race(ria, rob, 'RIV4');
      assert.deepEqual(of(ria.id).rivals, [{ id: rob.id, name: 'Robb', wins: 3, losses: 1 }]);
      assert.ok(of(ria.id).achievements.some((a) => a.id === 'rival-3'));
      let r = await D.call('GET', '/api/me/rivals', { token: rob.token });
      assert.deepEqual(r.body.rivals.map((x) => [x.name, x.wins, x.losses]), [['Ria', 1, 3]]);
      r = await D.call('GET', '/api/me/rivals?ids=' + ria.id + ',not-an-id', { token: rob.token });
      assert.deepEqual(r.body.rivals.map((x) => x.id), [ria.id]);
      assert.deepEqual((await D.call('GET', '/api/me/rivals?ids=' + ach.id, { token: rob.token })).body.rivals, []);
      assert.deepEqual([await D.api.rivalOf(ria.id, rob.id), await D.api.rivalOf(ria.id, ach.id), await D.api.rivalOf('x', rob.id)], [true, false, false]);
      // a race against bots only, or one that was too short, is no rival race
      await D.api.recordMatch({ roomCode: 'RIV5', startedAt: new Date(), trackId: 'garden', laps: 3, difficulty: 2, hostId: ria.id, entries: [
        { playerId: rob.id, name: 'Robb', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 1, bestLapMs: 1, lapsDone: 3 },
        { playerId: ria.id, name: 'Ria', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 2, bestLapMs: 1, lapsDone: 3 }] });
      assert.deepEqual((await extrasOf(ria)).rivals.map((x) => [x.wins, x.losses]), [[3, 1]]);
      assert.equal((await extrasOf(ria)).achievements.facts.mp, 4);
      assert.equal((await sql`select mode from matches where room_code = 'RIV1'`)[0].mode, 'race');
    });
    await test('a battle is saved as a battle and counts as one', async () => {
      const saved = await D.api.recordMatch({ roomCode: 'BATL', startedAt: new Date(Date.now() - 60000), trackId: 'arena-kitchen', laps: 1, difficulty: 2, hostId: ria.id, mode: 'battle', entries: [
        { playerId: rob.id, name: 'Robb', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 50000, bestLapMs: null, lapsDone: 0 },
        { playerId: ria.id, name: 'Ria', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 40000, bestLapMs: null, lapsDone: 0 }] });
      assert.equal((await sql`select mode from matches where id = ${saved.matchId}`)[0].mode, 'battle');
      assert.ok(saved.rewards.find((x) => x.playerId === rob.id).career.achievements.some((a) => a.id === 'battle-1'));
      const f = (await extrasOf(rob)).achievements.facts;
      assert.deepEqual([f.battles, f.battleWins, f.mp], [1, 1, 4]); // not an online race, and no rival race
      assert.deepEqual((await extrasOf(rob)).rivals.map((x) => [x.wins, x.losses]), [[1, 3]]);
    });
    await test('a ghost challenge: a link to a lap, and its owner hears when it is beaten', async () => {
      const lap = honest.garden;
      const own = await mk('Ghosty');
      const fr = await mk('Chaser');
      assert.equal((await D.call('POST', '/api/me/challenges', { token: own.token, body: { trackId: 'garden' } })).status, 409); // no lap yet
      assert.equal((await D.call('POST', '/api/me/challenges', { token: own.token, body: { trackId: 'nowhere' } })).status, 400);
      assert.equal((await D.call('POST', '/api/laps', { token: own.token, body: stretch(lap, 1.1) })).status, 200);
      let r = await D.call('POST', '/api/me/challenges', { token: own.token, body: { trackId: 'garden' } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const ch = r.body;
      assert.match(ch.code, /^[A-Z0-9]{8}$/);
      assert.deepEqual([ch.track, ch.mirror, ch.name, ch.current, ch.lapMs], ['garden', false, 'Ghosty', true, stretch(lap, 1.1).lapMs]);
      // asking again gives the same link
      assert.equal((await D.call('POST', '/api/me/challenges', { token: own.token, body: { trackId: 'garden' } })).body.code, ch.code);
      r = await D.call('GET', '/api/challenges/' + ch.code); // no profile needed to look
      assert.deepEqual([r.status, r.body.lapId, r.body.name], [200, ch.lapId, 'Ghosty']);
      assert.equal((await D.call('GET', '/api/laps/' + ch.lapId + '/ghost')).status, 200);
      assert.equal((await D.call('GET', '/api/challenges/ZZZZZZZZ')).status, 404);
      // slower than the owner: not beaten
      r = await D.call('POST', '/api/laps', { token: fr.token, body: { ...stretch(lap, 1.2), challenge: ch.code } });
      assert.deepEqual([r.body.challenge.beaten, r.body.challenge.name, r.body.challenge.ownerMs], [false, 'Ghosty', ch.lapMs]);
      assert.deepEqual((await extrasOf(own)).news.ghost, []);
      // faster: beaten, once
      r = await D.call('POST', '/api/laps', { token: fr.token, body: { ...stretch(lap, 1.05), challenge: ch.code } });
      assert.deepEqual([r.body.challenge.beaten, r.body.challenge.first], [true, true]);
      const news = (await extrasOf(own)).news.ghost;
      assert.deepEqual(news.map((n) => [n.name, n.trackId, n.lapMs, n.code]), [['Chaser', 'garden', stretch(lap, 1.05).lapMs, ch.code]]);
      assert.ok((await extrasOf(fr)).achievements.earned['ghost-1']);
      assert.equal((await D.call('POST', '/api/me/news/seen', { token: own.token })).status, 204);
      assert.deepEqual((await extrasOf(own)).news.ghost, []);
      // the owner's own lap with their own code is nothing; a lap without a code neither
      r = await D.call('POST', '/api/laps', { token: own.token, body: { ...lap, challenge: ch.code } });
      assert.equal(r.body.challenge, null);
      assert.equal((await D.call('POST', '/api/laps', { token: fr.token, body: stretch(lap, 1.3) })).body.challenge, null);
    });
    let crewId;
    await test('crews: start one, find it, join, score for it, leave', async () => {
      const cap = await mk('Captain');
      const m1 = await mk('Matey');
      const m2 = await mk('Stowaway');
      let r = await D.call('POST', '/api/crews', { token: cap.token, body: { name: 'A', tag: 'TB' } });
      assert.deepEqual([r.status, r.body.error], [400, 'bad_name']);
      r = await D.call('POST', '/api/crews', { token: cap.token, body: { name: 'Toy Bandits', tag: '!' } });
      assert.deepEqual([r.status, r.body.error], [400, 'bad_tag']);
      r = await D.call('POST', '/api/crews', { token: cap.token, body: { name: 'Toy  Bandits ', tag: 'tb-x' } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      crewId = r.body.crew.id;
      assert.deepEqual([r.body.crew.name, r.body.crew.tag, r.body.crew.open, r.body.crew.members, r.body.crew.owner, r.body.crew.list.map((x) => x.name)], ['Toy Bandits', 'TBX', true, 1, true, ['Captain']]);
      assert.deepEqual(r.body.achievements.map((a) => a.id), ['crew']);
      assert.equal((await D.call('POST', '/api/crews', { token: cap.token, body: { name: 'Second', tag: 'SEC' } })).body.error, 'in_crew');
      r = await D.call('POST', '/api/crews', { token: m1.token, body: { name: 'toy bandits', tag: 'ZZ' } });
      assert.deepEqual([r.status, r.body.error, r.body.field], [409, 'taken', 'name']);
      r = await D.call('POST', '/api/crews', { token: m1.token, body: { name: 'Other Lot', tag: 'tbx' } });
      assert.deepEqual([r.status, r.body.field], [409, 'tag']);
      assert.equal((await D.call('POST', '/api/crews', { body: { name: 'No One', tag: 'NO' } })).status, 401);
      // found by name or by tag; the tag is on the relay's profile
      assert.deepEqual((await D.call('GET', '/api/crews?q=band')).body.crews.map((c) => c.tag), ['TBX']);
      assert.deepEqual((await D.call('GET', '/api/crews?q=tbx')).body.crews.map((c) => c.name), ['Toy Bandits']);
      assert.deepEqual((await D.call('GET', '/api/crews?q=nothing-like-it')).body.crews, []);
      assert.equal((await D.api.authenticate(cap.token)).tag, 'TBX');
      assert.equal((await D.api.authenticate(m1.token)).tag, null);
      // an open crew is joined directly
      r = await D.call('POST', '/api/crews/' + crewId + '/join', { token: m1.token });
      assert.deepEqual([r.status, r.body.crew.members, r.body.crew.mine, r.body.crew.owner], [200, 2, true, false]);
      // closed: by invite only
      assert.equal((await D.call('PATCH', '/api/me/crew', { token: m1.token, body: { open: false } })).status, 403);
      assert.equal((await D.call('PATCH', '/api/me/crew', { token: cap.token, body: { open: false } })).body.crew.open, false);
      assert.deepEqual([(r = await D.call('POST', '/api/crews/' + crewId + '/join', { token: m2.token })).status, r.body.error], [403, 'closed']);
      assert.equal((await D.call('POST', '/api/me/crew/invites', { token: m1.token, body: { name: 'stowaway' } })).status, 200);
      assert.equal((await D.call('POST', '/api/me/crew/invites', { token: m1.token, body: { name: 'Matey' } })).body.error, 'self');
      assert.equal((await D.call('POST', '/api/me/crew/invites', { token: m1.token, body: { name: 'Captain' } })).body.error, 'member');
      assert.equal((await D.call('POST', '/api/me/crew/invites', { token: m2.token, body: { name: 'Captain' } })).body.error, 'no_crew');
      assert.deepEqual((await extrasOf(m2)).crewInvites.map((i) => [i.tag, i.by]), [['TBX', 'Matey']]);
      r = await D.call('POST', '/api/crews/' + crewId + '/join', { token: m2.token });
      assert.deepEqual([r.status, r.body.crew.members], [200, 3]);
      assert.deepEqual((await extrasOf(m2)).crewInvites, []);
      // races score for the crew: an online race by place, single-player races a little, capped a day
      await D.api.recordMatch({ roomCode: 'CREW', startedAt: new Date(Date.now() - 60000), trackId: 'garden', laps: 3, difficulty: 2, hostId: cap.id, entries: [
        { playerId: cap.id, name: 'Captain', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 90000, bestLapMs: 30000, lapsDone: 3 },
        { playerId: m1.id, name: 'Matey', isBot: false, carId: 'pipsqueak', finished: true, finishMs: 91000, bestLapMs: 30000, lapsDone: 3 }] });
      r = await D.call('POST', '/api/me/claims', { token: m2.token, body: { claims: Array.from({ length: 18 }, (_, i) => claimOf('crw-' + String(i).padStart(6, '0'), { position: 3, stats: null })) } });
      assert.equal(r.body.career.crewPoints, EXTRAS.CREW.singlePerDay); // 18 races would be 36
      r = await D.call('GET', '/api/crews/' + crewId, { token: m2.token });
      const pts = EXTRAS.CREW.mp[0] + EXTRAS.CREW.mp[1] + EXTRAS.CREW.singlePerDay;
      assert.deepEqual([r.body.crew.points, r.body.crew.rank, r.body.crew.list.map((x) => [x.name, x.points, x.you])],
        [pts, 1, [['Stowaway', EXTRAS.CREW.singlePerDay, true], ['Captain', EXTRAS.CREW.mp[0], false], ['Matey', EXTRAS.CREW.mp[1], false]]]);
      r = await D.call('GET', '/api/crews', { token: m2.token });
      assert.deepEqual([r.body.crews.map((c) => [c.tag, c.points, c.you]), r.body.mine.tag], [[['TBX', pts, true]], 'TBX']);
      assert.equal((await extrasOf(cap)).crew.tag, 'TBX');
      // the owner removes a member; a member cannot
      assert.equal((await D.call('DELETE', '/api/me/crew/members/' + m2.id, { token: m1.token })).status, 403);
      assert.equal((await D.call('DELETE', '/api/me/crew/members/' + m2.id, { token: cap.token })).body.crew.members, 2);
      // the owner leaves: the longest member takes over; the last one out closes the crew
      assert.equal((await D.call('DELETE', '/api/me/crew', { token: cap.token })).status, 204);
      r = await D.call('GET', '/api/crews/' + crewId, { token: m1.token });
      assert.deepEqual([r.body.crew.members, r.body.crew.owner], [1, true]);
      assert.equal((await extrasOf(cap)).crew, null);
      assert.equal((await D.call('DELETE', '/api/me/crew', { token: m1.token })).status, 204);
      assert.equal((await D.call('GET', '/api/crews/' + crewId)).status, 404);
      assert.equal((await sql`select count(*)::int as n from crew_scores where crew_id = ${crewId}`)[0].n, 0);
    });
    await test('a weekend cup: the best finish of the weekend is kept, and it pays once', async () => {
      const c1 = await mk('Cupper'), c2 = await mk('Saucer');
      const weekend = EXTRAS.cupOf().weekend;
      const table = (a, b) => [{ playerId: a.id, name: a.name, points: 34 }, { playerId: null, name: 'Bot Bo', points: 30 }, { playerId: b.id, name: b.name, points: 21 }, { playerId: null, name: 'Bot Al', points: 12 }];
      const xp = async (pl) => Number((await sql`select xp from players where id = ${pl.id}`)[0].xp);
      const x1 = await xp(c1), x2 = await xp(c2), d2 = await balance(c2);
      let out = await D.api.recordCup({ weekend, roomCode: 'CUP1', standings: table(c1, c2) });
      assert.deepEqual(out.map((o) => [o.playerId, o.place, o.trophy, o.xp, o.drops]), [[c1.id, 1, 'gold', EXTRAS.CUP_XP[0], EXTRAS.CUP_DROPS[0]], [c2.id, 3, 'bronze', EXTRAS.CUP_XP[2], EXTRAS.CUP_DROPS[2]]]);
      assert.ok(out[0].achievements.some((a) => a.id === 'cup-podium'));
      // again: Saucer wins this time and is paid the difference; Cupper's worse finish changes nothing
      out = await D.api.recordCup({ weekend, roomCode: 'CUP2', standings: table(c2, c1) });
      assert.deepEqual(out.map((o) => [o.place, o.best, o.bestTrophy, o.xp, o.drops]), [[1, 1, 'gold', EXTRAS.CUP_XP[0] - EXTRAS.CUP_XP[2], EXTRAS.CUP_DROPS[0] - EXTRAS.CUP_DROPS[2]], [3, 1, 'gold', 0, 0]]);
      assert.equal(await xp(c1), x1 + EXTRAS.CUP_XP[0]);
      assert.equal(await xp(c2), x2 + EXTRAS.CUP_XP[0]);
      const achDrops = Number((await sql`select coalesce(sum(amount), 0)::int as n from drop_events where player_id = ${c2.id} and reason = 'achievement'`)[0].n);
      assert.equal(await balance(c2), d2 + EXTRAS.CUP_DROPS[0] + achDrops);
      assert.equal(await balance(c2), await ledger(c2));
      const r = await D.call('GET', '/api/cups/current', { token: c1.token });
      assert.deepEqual([r.status, r.body.weekend, r.body.tracks.length, r.body.best, r.body.entries.map((e) => [e.name, e.place, e.you]).sort()],
        [200, weekend, EXTRAS.CUP_RACES, { place: 1, points: 34, trophy: 'gold' }, [['Cupper', 1, true], ['Saucer', 1, false]]]);
      assert.deepEqual((await extrasOf(c1)).cup.trophies.map((t) => [t.weekend, t.trophy]), [[weekend, 'gold']]);
      assert.equal((await D.call('GET', '/api/cups/current')).body.best, null);
      assert.deepEqual(await D.api.recordCup({ weekend, standings: [] }), []);
    });
    await D.stop();
  }
  // ---- the game's side: src/online/index.js against the real API
  {
    const C = await startApi({});
    /** A browser's localStorage, and a network that can be switched off. */
    const device = () => {
      const data = new Map();
      const net = { up: true, calls: 0 };
      return {
        net,
        data,
        storage: { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: (k) => { data.delete(k); } },
        fetch: (url, init) => { net.calls++; if (!net.up) return Promise.reject(new TypeError('fetch failed')); return fetch(url, init); },
      };
    };
    const client = (d) => createOnline({ base: C.base + '/api', storage: d.storage, fetch: d.fetch, version: 'test', retry: [3600000] });
    const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail('timed out waiting for ' + what); };
    const lapOf = (lap) => ({ trackId: lap.trackId, carId: lap.carId, lapTime: lap.lapMs / 1000, s: lap.ghost.s });

    await test('client: a lap driven before the profile exists is kept and sent once there is one', async () => {
      const d = device();
      const on = client(d);
      let changes = 0;
      on.onChange(() => changes++);
      assert.equal(on.profile, null);
      assert.equal(on.submitLap(lapOf(honest.snow)), true);
      assert.equal(on.pending('snow'), 1);
      assert.equal(d.net.calls, 0); // nobody to send it as
      assert.ok(d.data.has(ONLINE_KEYS.outbox));
      const taken = await on.createProfile('Ana');
      assert.deepEqual([taken.ok, taken.error], [false, 'name_taken']);
      const made = await on.createProfile('Client1');
      assert.equal(made.ok, true);
      assert.deepEqual(Object.keys(on.profile), ['id', 'name']); // the token stays inside
      await until(() => on.pending() === 0, 'the lap to be sent');
      const r = on.lapResult('snow');
      assert.deepEqual([r.kept, r.lapMs, r.bestMs, r.rank], [true, honest.snow.lapMs, honest.snow.lapMs, 1]);
      assert.ok(changes >= 3);
      assert.equal(d.data.has(ONLINE_KEYS.outbox), false);
      // the same device after a restart: same profile, and a slower lap is not even queued
      const again = client(d);
      assert.equal(again.profile.name, 'Client1');
      await again.start();
      assert.equal(again.submitLap(lapOf(stretch(honest.snow, 1.1))), false);
      assert.equal(again.submitLap(lapOf(stretch(honest.snow, 0.97))), true);
      await until(() => again.pending() === 0, 'the faster lap');
      const board = await again.leaderboard('snow');
      assert.deepEqual(board.board.entries.map((e) => [e.name, e.lapMs, e.you]), [['Client1', Math.round(honest.snow.lapMs * 0.97), true]]);
      const g = await again.ghost(board.board.entries[0].lapId);
      assert.deepEqual([g.ok, g.ghost.name, g.ghost.carId, g.ghost.s.length], [true, 'Client1', honest.snow.carId, honest.snow.ghost.s.length]);
      assert.equal(g.ghost.lap, Math.round(honest.snow.lapMs * 0.97) / 1000);
    });
    await test('client: laps wait while the server cannot be reached, and only the best per car', async () => {
      const d = device();
      const on = client(d);
      assert.equal((await on.createProfile('Client2')).ok, true);
      d.net.up = false;
      assert.equal(on.submitLap(lapOf(honest.toyshop)), true);
      await until(() => d.net.calls >= 2, 'a failed attempt');
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(on.pending('toyshop'), 1);
      assert.equal(on.submitLap(lapOf(stretch(honest.toyshop, 1.05))), false); // slower than the one waiting
      assert.equal(on.submitLap(lapOf(stretch(honest.toyshop, 0.98))), true); // faster: takes its place
      assert.equal(on.pending(), 1);
      assert.deepEqual([(await on.leaderboard('toyshop')).error, (await on.rename('Other')).error], ['offline', 'offline']);
      // closed and opened again, the network back: the lap is still there and goes out
      d.net.up = true;
      const later = client(d);
      assert.equal(later.pending('toyshop'), 1);
      await later.start();
      await until(() => later.pending() === 0, 'the waiting lap');
      assert.equal(later.lapResult('toyshop').lapMs, Math.round(honest.toyshop.lapMs * 0.98));
      assert.equal((await later.leaderboard('toyshop')).board.entries[0].name, 'Client2');
    });
    await test('client: a refused lap is dropped with the reason, a deleted profile is forgotten', async () => {
      const d = device();
      const on = client(d);
      assert.equal((await on.createProfile('Client3')).ok, true);
      const bad = lapOf(honest.bedroom);
      bad.lapTime *= 0.985; // a time the recording does not show
      assert.equal(on.submitLap(bad), true);
      await until(() => on.lapResult('bedroom'), 'the refusal');
      const r = on.lapResult('bedroom');
      assert.deepEqual([r.rejected, r.reason, on.pending()], [true, 'timeline', 0]);
      assert.equal(on.submitLap({ ...lapOf(honest.bedroom), trackId: 'moon' }), false);
      assert.equal(on.submitLap({ ...lapOf(honest.bedroom), s: [] }), false);
      // renamed, then removed on the server behind the client's back
      assert.deepEqual([(await on.rename('Client3b')).ok, on.profile.name], [true, 'Client3b']);
      await sql`delete from players where id = ${on.profile.id}`;
      assert.equal(on.submitLap(lapOf(honest.bedroom)), true);
      await until(() => on.profile === null, 'the profile to be forgotten');
      assert.equal(d.data.has(ONLINE_KEYS.player), false);
      assert.equal(on.pending('bedroom'), 1); // the lap waits for a new profile
      // delete from the game
      const made = await on.createProfile('Client3c');
      await until(() => on.pending() === 0, 'the lap under the new profile');
      assert.equal((await sql`select count(*)::int as n from lap_records where player_id = ${made.profile.id}`)[0].n, 1);
      assert.equal((await on.deleteProfile()).ok, true);
      assert.deepEqual([on.profile, on.pending(), d.data.size], [null, 0, 0]);
      assert.equal((await sql`select count(*)::int as n from players where name = 'Client3c'`)[0].n, 0);
    });
    await test('client: at the start a new player learns whether the server gives out names', async () => {
      const d = device();
      const on = client(d);
      let changes = 0;
      on.onChange(() => { changes++; });
      assert.deepEqual([on.state, on.profile], ['unknown', null]);
      d.net.up = false;
      await on.start();
      assert.deepEqual([on.state, changes], ['unknown', 0]); // not reached: nothing is known yet
      d.net.up = true;
      await on.start();
      assert.deepEqual([on.state, on.profile, changes], ['ok', null, 1]);
      await on.start();
      assert.equal(changes, 1); // told once, when it changed
    });
    await test('client: a name is unique when it is chosen and when it is changed', async () => {
      const a = client(device());
      const b = client(device());
      assert.equal((await a.createProfile('Unique One')).ok, true);
      // taken, in any spelling the server reads as the same name
      for (const name of ['Unique One', 'unique one', 'UNIQUE_ONE', 'UniqueOne']) {
        const r = await b.createProfile(name);
        assert.deepEqual([name, r.ok, r.error, b.profile], [name, false, 'name_taken', null]);
      }
      assert.equal((await b.createProfile('Unique Two')).ok, true);
      // changing to a taken name is refused and changes nothing
      const taken = await b.rename('unique-one');
      assert.deepEqual([taken.ok, taken.error, b.profile.name], [false, 'name_taken', 'Unique Two']);
      const bad = await b.rename('x');
      assert.deepEqual([bad.ok, bad.error], [false, 'bad_name']);
      // a free name is accepted, and the old one is free for somebody else at once
      assert.deepEqual([(await b.rename('Unique Three')).ok, b.profile.name], [true, 'Unique Three']);
      const c = client(device());
      assert.equal((await c.createProfile('Unique Two')).ok, true);
      // a player may change the spelling of their own name
      assert.deepEqual([(await a.rename('UNIQUE ONE')).ok, a.profile.name], [true, 'UNIQUE ONE']);
      for (const on of [a, b, c]) assert.equal((await on.deleteProfile()).ok, true);
    });
    await test('client: drops, the garage, single-player rewards and the device link', async () => {
      const d = device();
      const on = client(d);
      assert.equal((await on.createProfile('Garagist')).ok, true);
      assert.equal(on.drops, DROPS.welcome);
      assert.equal(on.lastEarned.why, 'welcome');
      assert.equal(on.buildFor('pipsqueak'), null);
      const no = await on.buy('pipsqueak', 'boost', 'nitro');
      assert.deepEqual([no.ok, no.error], [false, 'not_enough']);
      assert.equal((await on.buy('pipsqueak', 'engine', 'stage1')).ok, true);
      assert.equal(on.drops, DROPS.welcome - PARTS.engine[1].price);
      assert.equal(on.buildFor('pipsqueak'), null); // bought, not fitted yet
      assert.equal((await on.fit('pipsqueak', { engine: 'stage1' })).ok, true);
      assert.equal(on.buildFor('pipsqueak').engine, 'stage1');
      on.claim({ mode: 'race', position: 1, total: 6, finished: true, medal: null });
      await until(() => on.lastEarned && on.lastEarned.why === 'race', 'the claim');
      assert.equal(on.lastEarned.drops, DROPS.single[0]);
      // the garage is kept on the device and read again by a new client
      assert.equal(client(d).buildFor('pipsqueak').engine, 'stage1');
      // the device link opens the same profile on another device, with its garage
      const link = on.deviceLink('https://game.example/');
      const token = link.split('#profile=')[1];
      const other = client(device());
      assert.deepEqual((await other.checkLink(token)).profile, on.profile);
      assert.equal((await other.checkLink('nope')).ok, false);
      assert.equal((await other.useLink(token)).ok, true);
      await until(() => other.buildFor('pipsqueak'), 'the garage on the other device');
      assert.equal(other.profile.id, on.profile.id);
      assert.equal(other.drops, on.drops);
      // the cloud save
      assert.equal((await on.pushSave({ v: 1, races: 9 })).ok, true);
      assert.deepEqual((await other.pullSave()).progress, { v: 1, races: 9 });
    });
    await test('client: a password, signing in on another device, a new password and signing out', async () => {
      const home = device();
      const on = client(home);
      assert.equal(on.hasPassword, null); // no profile
      assert.equal((await on.createProfile('Keeper')).ok, true);
      assert.equal(on.hasPassword, false);
      assert.equal((await on.buy('pipsqueak', 'spoiler', 'lip')).ok, true);
      // without a password the device cannot be signed out: nothing could open the profile again
      const stuck = await on.signOut();
      assert.deepEqual([stuck.ok, stuck.error, on.profile.name], [false, 'no_password', 'Keeper']);
      // a device link handed out before the password
      const linked = client(device());
      assert.equal((await linked.useLink(on.deviceLink('https://game.example/').split('#profile=')[1])).ok, true);
      const easy = await on.setPassword('123456');
      assert.deepEqual([easy.ok, easy.error, easy.reason, on.hasPassword], [false, 'bad_password', 'common', false]);
      const before = on.authToken;
      const set = await on.setPassword('tiger-4821');
      assert.deepEqual([set.ok, set.changed, on.hasPassword, on.profile.name], [true, false, true, 'Keeper']);
      assert.notEqual(on.authToken, before);
      // kept on the device, so a restart knows it and stays signed in
      const again = client(home);
      assert.deepEqual([again.hasPassword, again.authToken], [true, on.authToken]);
      await again.start();
      assert.equal(again.profile.name, 'Keeper');
      // the password ended the link: that device is signed out the next time it asks
      await linked.start();
      assert.equal(linked.profile, null);
      // another device: the name is taken, and the game hears that its owner can sign in
      const away = device();
      const tv = client(away);
      const taken = await tv.createProfile('keeper');
      assert.deepEqual([taken.ok, taken.error, taken.hasPassword, tv.profile], [false, 'name_taken', true, null]);
      const free = await tv.createProfile('Ana'); // a name without a password is simply taken
      assert.deepEqual([free.error, free.hasPassword], ['name_taken', false]);
      const wrong = await tv.login('Keeper', 'tiger-4822');
      assert.deepEqual([wrong.ok, wrong.error, tv.profile], [false, 'wrong_password', null]);
      const inn = await tv.login('keeper', 'tiger-4821');
      assert.deepEqual([inn.ok, inn.profile, tv.hasPassword], [true, on.profile, true]);
      // the profile came along: its drops and its garage
      assert.equal(tv.drops, on.drops);
      await until(() => tv.carGarage('pipsqueak').owned.spoiler.includes('lip'), 'the garage on the other device');
      assert.notEqual(tv.authToken, on.authToken);
      assert.equal(JSON.parse(away.data.get(ONLINE_KEYS.player)).pw, true);
      assert.ok(!JSON.stringify([...away.data.values()]).includes('tiger-4821')); // the password itself is never kept
      // a device that has a profile does not sign in to another one
      assert.equal((await tv.login('Keeper', 'tiger-4821')).error, 'exists');
      // both devices work side by side
      await on.start();
      assert.equal(on.profile.name, 'Keeper');
      // a new password from one device (the old one is not asked for): the other is signed out
      const changed = await tv.setPassword('otter-7734');
      assert.deepEqual([changed.ok, changed.changed], [true, true]);
      await on.start();
      assert.deepEqual([on.profile, home.data.has(ONLINE_KEYS.player)], [null, false]);
      assert.equal((await on.login('Keeper', 'tiger-4821')).error, 'wrong_password');
      assert.equal((await on.login('Keeper', 'otter-7734')).ok, true);
      // signing out here leaves the profile on the server and on the other device
      on.submitLap(lapOf(stretch(honest.garden, 1.2)));
      assert.equal((await on.signOut()).ok, true);
      assert.deepEqual([on.profile, on.pending(), home.data.has(ONLINE_KEYS.player)], [null, 0, false]);
      await tv.start();
      assert.equal(tv.profile.name, 'Keeper');
      assert.equal((await sql`select count(*)::int as n from player_tokens where player_id = ${tv.profile.id}`)[0].n, 1);
      assert.equal((await tv.deleteProfile()).ok, true);
    });
    await test('client: requests on their way while the password is saved do not sign the device out', async () => {
      // a new password gives the device a new token; the garage, a save or a lap can still be travelling with the old one
      const d = device();
      const plain = d.fetch;
      const gates = [];
      const gate = (method, path, when) => {
        const g = { method, path, when, release: () => {}, there: null, arrived: () => {}, open: null };
        g.open = new Promise((r) => { g.release = () => r(); });
        g.there = new Promise((r) => { g.arrived = () => r(); });
        gates.push(g);
        return g;
      };
      d.fetch = (url, init) => {
        const g = gates.find((x) => x.method === init.method && String(url).endsWith(x.path));
        if (!g) return plain(url, init);
        gates.splice(gates.indexOf(g), 1);
        if (g.when === 'send') return g.open.then(() => plain(url, init)); // reaches the server late
        const answer = plain(url, init); // reaches the server now; its answer is late
        answer.then(g.arrived, g.arrived);
        return g.open.then(() => answer);
      };
      const on = client(d);
      assert.equal((await on.createProfile('Juggler')).ok, true);
      await on.start();
      // 1. sent with the old token, at the server after the password: answered "not signed in", asked again
      const late = gate('GET', '/api/me', 'send');
      const asking = on.start();
      const before = on.authToken;
      assert.equal((await on.setPassword('tiger-4821')).ok, true);
      assert.notEqual(on.authToken, before);
      late.release();
      await asking;
      assert.deepEqual([on.profile && on.profile.name, on.hasPassword, d.data.has(ONLINE_KEYS.player)], ['Juggler', true, true]);
      // 2. the server has changed the password, its answer with the new token is still on its way, and another
      // request is refused in between: it waits for the new token
      const slow = gate('PUT', '/api/me/password', 'answer');
      const setting = on.setPassword('otter-7734');
      await slow.there;
      const between = on.start();
      await new Promise((r) => setTimeout(r, 150)); // the refusal is back; the new token is not
      assert.equal(on.profile.name, 'Juggler');
      slow.release();
      assert.deepEqual(await setting, { ok: true, changed: true });
      await between;
      assert.deepEqual([on.profile && on.profile.name, d.data.has(ONLINE_KEYS.player)], ['Juggler', true]);
      assert.equal((await on.pushSave({ v: 1, races: 2 })).ok, true); // and the device goes on working
      // a device that really was signed out still hears it: another device sets a new password
      const other = client(device());
      assert.equal((await other.login('Juggler', 'otter-7734')).ok, true);
      assert.equal((await other.setPassword('heron-2290')).ok, true);
      await on.start();
      assert.deepEqual([on.profile, d.data.has(ONLINE_KEYS.player)], [null, false]);
    });
    await test('client: a server without a database turns the online features off quietly', async () => {
      const server = http.createServer((req, res) => { if (!apiDisabled(req, res)) res.writeHead(404).end(); });
      await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
      const d = device();
      const on = createOnline({ base: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/api`, storage: d.storage, fetch: d.fetch });
      const r = await on.leaderboard('garden');
      assert.deepEqual([r.ok, r.error, on.state], [false, 'online_disabled', 'disabled']);
      assert.equal(on.submitLap(lapOf(honest.garden)), false);
      // a new player's game asks at the start, so no name screen is shown on such a server
      const fresh = createOnline({ base: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/api`, storage: device().storage });
      await fresh.start();
      assert.equal(fresh.state, 'disabled');
      // and a page that is not the API at all (an older server answering with the game's index.html) reads as offline
      const html = createOnline({ base: 'http://x/api', storage: device().storage, fetch: async () => new Response('<!doctype html>', { status: 200 }) });
      assert.equal((await html.leaderboard('garden')).error, 'offline');
      server.close(); server.closeAllConnections();
    });
    await C.stop();
  }

  await test('the game server mounts the API in front of its static files', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'toyz-api-'));
    fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>game</title>');
    const api = createApi({ sql, log: quiet });
    await api.start({ wait: 5000 });
    const on = createStandaloneServer({ root, multiplayer: false, api });
    const off = createStandaloneServer({ root, multiplayer: false });
    try {
      for (const s of [on, off]) await new Promise((r) => s.server.listen(0, '127.0.0.1', () => r(undefined)));
      const url = (s, p) => `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (s.server.address()).port}${p}`;
      const made = await fetch(url(on, '/api/players'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Mounted' }) });
      assert.equal(made.status, 201);
      assert.equal((await fetch(url(on, '/api/status'))).status, 200);
      assert.match(await (await fetch(url(on, '/'))).text(), /game/);
      assert.match(await (await fetch(url(on, '/some/page'))).text(), /game/); // the SPA fallback is still there
      // without a database every /api path is a JSON 404, never index.html
      for (const [method, p] of [['GET', '/api/status'], ['POST', '/api/players'], ['GET', '/api']]) {
        const r = await fetch(url(off, p), { method });
        assert.equal(r.status, 404, p);
        assert.equal((await r.json()).error, 'online_disabled');
      }
      assert.match(await (await fetch(url(off, '/apiary'))).text(), /game/); // not under /api
    } finally {
      for (const s of [on, off]) { s.server.close(); s.server.closeAllConnections(); }
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  await test('without the database the API answers 503 and the status says so', async () => {
    const dead = connect('postgres://nobody:nothing@127.0.0.1:1/none', { connect_timeout: 1, max: 1 });
    const api = createApi({ sql: dead, log: { info() {}, warn() {}, error() {} } });
    assert.equal(await api.start({ wait: 300, every: 100 }), false);
    const req = (method, url) => new Promise((resolve) => {
      const res = { headers: {}, statusCode: 0, headersSent: false, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, body: b ? JSON.parse(String(b)) : null }); } };
      api.handle({ method, url, headers: {}, socket: { remoteAddress: '127.0.0.1' }, resume() {}, on() {} }, res);
    });
    assert.deepEqual(await req('GET', '/api/status'), { status: 200, body: { ok: false, rulesets: Object.fromEntries(Object.entries(TRACK_RULES).map(([k, v]) => [k, v.ruleset])), boardSize: BOARD_SIZE } });
    const r = await req('GET', '/api/leaderboards/garden');
    assert.deepEqual([r.status, r.body.error], [503, 'unavailable']);
    await api.close();
    await dead.end({ timeout: 1 });
  });
  await test('the answer for a server without a database', async () => {
    assert.equal(apiDisabled({ url: '/assets/x.js', headers: {} }, null), false);
  });

  await sql.end({ timeout: 5 });
  await admin.unsafe(`drop schema ${schema} cascade`);
  await admin.end({ timeout: 5 });
}

console.log(`\n${passed} passed, ${failures.length} failed${skipped ? ', API tests skipped (no TEST_DATABASE_URL)' : ''}`);
process.exit(failures.length ? 1 : 0);
