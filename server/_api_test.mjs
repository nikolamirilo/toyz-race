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
import { checkName, parseBlocklist } from './names.js';
import { checkLap, BOOST_TOP, LAP_FLOOR } from './lapcheck.js';
import { connect, migrate } from './db.js';
import { createApi, apiDisabled, BOARD_SIZE } from './api.js';
import { createStandaloneServer } from './standalone.js';
import { TRACK_RULES } from '../src/tracks/rules.js';
import { TRACKS, buildTrack } from '../src/tracks/index.js';
import * as carsModule from '../src/cars/index.js';
import { BOOST_TOP as CAR_BOOST_TOP } from '../src/cars/car.js';
import { RaceCore } from '../src/race/race-core.js';
import { createGhosts } from '../src/core/ghost.js';
import { createOnline, ONLINE_KEYS } from '../src/online/index.js';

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

console.log('\nTrack rules');
await test('every track has rules, and the lengths match the built tracks', () => {
  assert.deepEqual(Object.keys(TRACK_RULES).sort(), TRACKS.map((t) => t.id).sort());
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
    assert.deepEqual(tables, ['lap_records', 'players', 'schema_migrations']);
    assert.deepEqual(await migrate(sql), []);
    assert.equal((await sql`select count(*)::int as n from schema_migrations`)[0].n, 2);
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
    const [row] = await sql`select name, name_key, token_hash from players where id = ${ana.id}`;
    assert.equal(row.name_key, 'ana');
    assert.equal(Buffer.from(row.token_hash).toString('hex'), crypto.createHash('sha256').update(ana.token).digest('hex'));
    assert.ok(!JSON.stringify(row).includes(ana.token));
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
      const [p] = await sql`insert into players (name, name_key, token_hash) values (${'Racer' + i}, ${'racer' + i}, ${crypto.randomBytes(32)}) returning id`;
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
