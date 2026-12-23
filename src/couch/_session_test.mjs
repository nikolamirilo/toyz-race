// node src/couch/_session_test.mjs — split screen end to end over a real relay: the screen's session and simulated
// phones (the same net client the pad page uses).
import http from 'node:http';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { attachRelay } from '../../server/relay.js';
import { createNet } from '../net/index.js';
import { createCouchSession } from './session.js';
import { parsePadHash } from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 2000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await sleep(10); } };
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack)); }
}

const server = http.createServer((q, r) => r.writeHead(404).end());
const relay = attachRelay(server, { path: '/mp' });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
const mk = () => createNet({ url, WebSocketImpl: /** @type {any} */ (WebSocket), pingInterval: 500 });

const CARS = [{ id: 'a', name: 'A', color: '#ff0000', accent: '#ffffff' }, { id: 'b', name: 'B', color: '#00ff00', accent: '#000000' }, { id: 'c', name: 'C', color: '#0000ff', accent: '#ffffff' }];
const TRACKS = [{ id: 'garden', name: 'Garden', defaultLaps: 3 }, { id: 'kitchen', name: 'Kitchen', defaultLaps: 4 }];

function phone(seatUrl, name) {
  const net = mk();
  const link = parsePadHash(new URL(seatUrl).hash);
  const p = { net, link, seat: /** @type {any} */ (null), hud: null, closed: '' };
  net.on('message', (t, d) => { if (t === 'pad-seat') p.seat = d; if (t === 'pad-hud') p.hud = d; });
  net.on('close', (i) => { p.closed = i.reason; });
  p.join = async () => { await net.join(link.code, { key: link.key }); net.send('pad-hello', { seat: link.seat, key: link.key, name: name || null }); };
  p.send = (t, d) => net.send(t, d);
  return p;
}

await test('two phones join their seats, pick cars, player 1 starts the race', async () => {
  const tv = mk();
  let started = null, horn = -1;
  const s = createCouchSession({ net: tv, cars: CARS, tracks: TRACKS, origin: 'https://game.example', onStart: (c) => { started = c; }, onHorn: (i) => { horn = i; } });
  await s.start(2);
  assert.equal(s.screen, 'lobby');
  assert.match(s.seats[1].url, /^https:\/\/game\.example\/pad\.html#r=[A-Z]{4}&s=2&k=/);
  const p1 = phone(s.seats[0].url, 'Mia'), p2 = phone(s.seats[1].url, null);
  await p1.join(); await p2.join();
  await until(() => p1.seat && p2.seat);
  assert.equal(p1.seat.screen, 'car');
  assert.equal(p2.seat.screen, 'name'); // no name yet on that phone
  p2.send('pad-name', { name: '  Leo  ' });
  await until(() => p2.seat.screen === 'car');
  assert.equal(s.seats[1].name, 'Leo');
  p1.send('pad-pick', { action: 'right' });
  await until(() => p1.seat.carId === CARS[1].id);
  p1.send('pad-pick', { action: 'ok' });
  await until(() => p1.seat.ready);
  assert.equal(s.screen, 'lobby');
  p2.send('pad-pick', { action: 'ok' });
  await until(() => s.screen === 'map' && p2.seat.screen === 'map');
  assert.equal(p1.seat.lead, true); assert.equal(p2.seat.lead, false);
  p2.send('pad-pick', { action: 'right', row: 'map' }); // not the lead: ignored
  await sleep(60);
  assert.equal(s.trackIdx, 0);
  p1.send('pad-pick', { action: 'right', row: 'map' });
  await until(() => p1.seat.trackName === 'Kitchen');
  assert.equal(s.laps, 4);
  p1.send('pad-pick', { action: 'ok' });
  await until(() => started);
  assert.deepEqual(started, { trackId: 'kitchen', laps: 4, conditions: 'random', seats: [{ name: 'Mia', carId: 'b' }, { name: 'Leo', carId: CARS[3 % 3].id }] });
  await until(() => p1.seat.screen === 'race' && p2.seat.screen === 'race');

  // controls: steering and the taps reach their own seat only
  const out = {};
  p2.send('pad-in', { s: 1, th: 1, st: -0.5, hb: 1, f: 1, sp: 0 });
  await until(() => s.seats[1].input.seq === 1);
  s.controls(1, out);
  assert.deepEqual(out, { throttle: 1, steer: -0.5, handbrake: true, fire: true, special: false });
  s.controls(1, out);
  assert.equal(out.fire, false, 'one tap fires once');
  s.controls(0, out);
  assert.equal(out.throttle, 0, 'seat 1 sent nothing yet');
  p1.send('pad-horn', {});
  await until(() => horn === 0);

  // a phone that goes quiet is lost (its car lets go, the race waits)
  p1.send('pad-in', { s: 1, th: 1, st: 0, hb: 0, f: 0, sp: 0 });
  await until(() => s.seats[0].input.seq === 1);
  assert.equal(s.lostSeats().length, 0);
  await sleep(600);
  assert.deepEqual(s.lostSeats().map((x) => x.index).sort(), [0, 1]);

  s.hud(0, { place: 1, n: 2, lap: 2, laps: 4 }, 1);
  await until(() => p1.hud && p1.hud.lap === 2);

  s.toResults([2, 1]);
  await until(() => p1.seat.screen === 'results');
  assert.equal(p1.seat.place, 2);
  p1.send('pad-pick', { action: 'cars' });
  await until(() => p1.seat.screen === 'car' && !p1.seat.ready);
  p1.net.leave(); p2.net.leave(); s.close();
});

await test('a seat secret is needed; the same link on a new phone takes the seat over', async () => {
  const tv = mk();
  const s = createCouchSession({ net: tv, cars: CARS, tracks: TRACKS, origin: 'https://x' });
  await s.start(1);
  const intruder = mk();
  await assert.rejects(intruder.join(s.code, { key: 'WRONGKEY12' }), /not found/i);
  const a = phone(s.seats[0].url, 'Ana');
  await a.join();
  await until(() => a.seat);
  const b = phone(s.seats[0].url, 'Ben');
  await b.join();
  await until(() => b.seat && s.seats[0].name === 'Ben');
  await until(() => /removed/i.test(a.closed));
  assert.equal(s.seats[0].peer, b.net.id);
  b.net.leave(); s.close();
});

await test('more seats get new codes; fewer seats send their phones away', async () => {
  const tv = mk();
  const s = createCouchSession({ net: tv, cars: CARS, tracks: TRACKS, origin: 'https://x' });
  await s.start(1);
  s.setCount(3);
  assert.equal(s.seats.length, 3);
  await sleep(50);
  const c = phone(s.seats[2].url, 'Cy');
  await c.join();
  await until(() => c.seat && c.seat.seat === 2);
  s.setCount(2);
  await until(() => /removed/i.test(c.closed));
  const again = phone(c.link && `https://x/pad.html#r=${c.link.code}&s=3&k=${c.link.key}`, 'Cy');
  await assert.rejects(again.join(), /not found/i);
  s.close();
});

relay.close(); server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
