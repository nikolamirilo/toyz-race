// Protocol checks against a running hosted relay:
//   npx wrangler dev                   (in cloud/)
//   node test.mjs [http://127.0.0.1:8787]
// Mirrors the checks in server/_test.mjs that matter for the hosted relay. Needs Node 22+ (global WebSocket).
import assert from 'node:assert/strict';
import { createNet } from '../src/net/index.js';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const WS_BASE = BASE.replace(/^http/, 'ws') + '/mp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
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

/** Minimal raw client over the global WebSocket. */
function raw(query) {
  const ws = new WebSocket(`${WS_BASE}${query}`);
  const c = { ws, inbox: [], waiters: [], closeCode: null, closed: false };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    const i = c.waiters.findIndex((w) => w.pred(m));
    if (i >= 0) c.waiters.splice(i, 1)[0].resolve(m);
    else c.inbox.push(m);
  };
  ws.onclose = (e) => {
    c.closed = true;
    c.closeCode = e.code;
    for (const w of c.waiters.splice(0)) w.reject(new Error(`closed ${e.code} while waiting`));
  };
  c.open = new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = () => j(new Error('socket error'));
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.next = (pred = () => true, ms = 3000) => {
    const i = c.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(c.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve, reject };
      c.waiters.push(w);
      setTimeout(() => {
        const k = c.waiters.indexOf(w);
        if (k >= 0) c.waiters.splice(k, 1), reject(new Error('timeout'));
      }, ms);
    });
  };
  c.whenClosed = async (ms = 3000) => {
    const t0 = Date.now();
    while (!c.closed && Date.now() - t0 < ms) await sleep(20);
    return c.closeCode;
  };
  return c;
}
const t = (type) => (m) => m.t === type;

async function host(name = 'Host', meta = {}) {
  const c = raw('?host=1');
  await c.open;
  c.send({ t: 'host', name, meta });
  const w = await c.next(t('welcome'));
  return { c, w };
}
async function join(code, name = 'Guest') {
  const c = raw(`?join=${code}`);
  await c.open;
  c.send({ t: 'join', code: code.toLowerCase(), name });
  const m = await c.next((m) => m.t === 'welcome' || m.t === 'error');
  return { c, m };
}

await test('/mp/info says hosted, with no LAN addresses', async () => {
  const r = await fetch(`${BASE}/mp/info`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { addresses: [], port: null, hosted: true });
});

await test('/ serves the game (full config) or the relay notice (relay-only)', async () => {
  const r = await fetch(`${BASE}/`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<html|multiplayer relay/i);
});

await test('host gets a 4-letter code and is host', async () => {
  const { c, w } = await host('  Ana   Lee  ', { car: 3 });
  assert.match(w.code, /^[A-HJ-NP-Z]{4}$/);
  assert.equal(w.isHost, true);
  assert.deepEqual(w.peers, [{ id: w.id, name: 'Ana Lee', isHost: true, meta: { car: 3 } }]);
  assert.deepEqual(w.room, {});
  c.ws.close();
});

await test('join, peers order, relay, direct message, ping', async () => {
  const h = await host('H');
  const a = await join(h.w.code, 'A');
  assert.equal(a.m.t, 'welcome');
  assert.equal(a.m.isHost, false);
  const hp = await h.c.next(t('peers'));
  assert.deepEqual(hp.peers.map((p) => p.name), ['H', 'A']);
  const b = await join(h.w.code, 'B');
  assert.deepEqual(b.m.peers.map((p) => p.name), ['H', 'A', 'B']);
  await h.c.next(t('peers'));
  await a.c.next(t('peers'));

  a.c.send({ t: 'msg', type: 'state', data: { x: 1 } });
  assert.deepEqual(await h.c.next(t('msg')), { t: 'msg', type: 'state', data: { x: 1 }, from: a.m.id });
  assert.deepEqual(await b.c.next(t('msg')), { t: 'msg', type: 'state', data: { x: 1 }, from: a.m.id });

  h.c.send({ t: 'msg', type: 'dm', data: 7, to: b.m.id });
  assert.equal((await b.c.next(t('msg'))).data, 7);
  await sleep(150);
  assert.equal(a.c.inbox.filter(t('msg')).length, 0, 'a got a message meant for b');
  assert.equal(h.c.inbox.filter(t('msg')).length, 0, 'sender got its own message');

  a.c.send({ t: 'ping', n: 42 });
  assert.deepEqual(await a.c.next(t('pong')), { t: 'pong', n: 42 });
  for (const x of [h, a, b]) x.c.ws.close();
});

await test('meta and room patches; only the host may patch the room', async () => {
  const h = await host('H');
  const a = await join(h.w.code, 'A');
  await h.c.next(t('peers'));
  a.c.send({ t: 'meta', patch: { car: 5 }, name: 'Alpha' });
  const p = await h.c.next(t('peers'));
  assert.deepEqual(p.peers[1], { id: a.m.id, name: 'Alpha', isHost: false, meta: { car: 5 } });
  a.c.send({ t: 'room', patch: { track: 'hack' } });
  h.c.send({ t: 'room', patch: { track: 'beach' } });
  assert.deepEqual((await a.c.next(t('room'))).room, { track: 'beach' });
  h.c.send({ t: 'room', patch: { laps: 3 } });
  assert.deepEqual((await a.c.next(t('room'))).room, { track: 'beach', laps: 3 });
  // a late joiner gets the room state in its welcome
  const b = await join(h.w.code, 'B');
  assert.deepEqual(b.m.room, { track: 'beach', laps: 3 });
  for (const x of [h, a, b]) x.c.ws.close();
});

await test('unknown, malformed and full rooms are refused with 4002; a locked room still takes joins', async () => {
  const u = await join('ZZZZ');
  assert.equal(u.m.t, 'error');
  assert.equal(u.m.code, 'unknown');
  assert.equal(await u.c.whenClosed(), 4002);

  const bad = await join('AB1');
  assert.equal(bad.m.code, 'unknown');
  assert.equal(await bad.c.whenClosed(), 4002);

  const h = await host('H');
  h.c.send({ t: 'room', patch: { locked: true } });
  await sleep(100);
  const l = await join(h.w.code, 'Late');
  assert.equal(l.m.t, 'welcome');
  assert.equal(l.m.room.locked, true);
  h.c.send({ t: 'room', patch: { locked: false } });
  await sleep(100);
  const guests = [l];
  for (let i = 0; i < 6; i++) {
    const g = await join(h.w.code, 'G' + i);
    assert.equal(g.m.t, 'welcome', `guest ${i}`);
    guests.push(g);
  }
  const f = await join(h.w.code, 'G8');
  assert.equal(f.m.code, 'full');
  assert.match(f.m.message, /8 players max/);
  for (const x of [h, ...guests]) x.c.ws.close();
});

await test('kick sends closed + 4003; others see the new peer list', async () => {
  const h = await host('H');
  const a = await join(h.w.code, 'A');
  const b = await join(h.w.code, 'B');
  await sleep(100);
  b.c.inbox.length = 0;
  a.c.send({ t: 'kick', id: b.m.id }); // not host: ignored
  h.c.send({ t: 'kick', id: a.m.id });
  assert.deepEqual(await a.c.next(t('closed')), { t: 'closed', reason: 'You were removed by the host' });
  assert.equal(await a.c.whenClosed(), 4003);
  const p = await b.c.next(t('peers'));
  assert.deepEqual(p.peers.map((x) => x.name), ['H', 'B']);
  for (const x of [h, b]) x.c.ws.close();
});

await test('a guest leaving updates peers; the host leaving closes the room with 4001', async () => {
  const h = await host('H');
  const a = await join(h.w.code, 'A');
  const b = await join(h.w.code, 'B');
  await sleep(100);
  h.c.inbox.length = 0;
  a.c.send({ t: 'leave' });
  assert.equal(await a.c.whenClosed(), 1000);
  assert.deepEqual((await h.c.next(t('peers'))).peers.map((x) => x.name), ['H', 'B']);
  h.c.ws.close();
  assert.deepEqual(await b.c.next(t('closed')), { t: 'closed', reason: 'The host left the game' });
  assert.equal(await b.c.whenClosed(), 4001);
  // the code is free again
  const again = await join(h.w.code);
  assert.equal(again.m.code, 'unknown');
});

await test('createNet() works end to end against the hosted relay', async () => {
  const mk = () => createNet({ url: BASE, pingInterval: 100 });
  const h = mk();
  const g = mk();
  const { code } = await h.host({ name: 'Host', meta: { car: 1 } });
  await g.join(code.toLowerCase(), { name: 'Guest' });
  assert.equal(g.code, code);
  const got = new Promise((r) => h.on('message', (type, data, from) => r({ type, data, from })));
  g.send('hello', { a: 1 });
  assert.deepEqual(await got, { type: 'hello', data: { a: 1 }, from: g.id });
  await sleep(300);
  assert.ok(typeof h.ping === 'number', 'ping measured');
  assert.deepEqual(h.peers.map((p) => p.name).sort(), ['Guest', 'Host']);
  await assert.rejects(mk().join('QQQQ', { name: 'x' }), /not found/);
  const closed = new Promise((r) => g.on('close', r));
  h.leave();
  assert.equal((await closed).reason, 'The host left the game');
});

console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
