// Toyz Race — multiplayer relay. Rooms over WebSocket; the server never interprets game messages.
//
// Wire protocol (JSON text frames)
//   client -> server
//     { t:'host', name, meta, auth? }          create a room, become host
//     { t:'join', code, name, meta, auth? }    join a room (code is case-insensitive)
//                                              auth: the player's online token (server/api.js). Checked here, never
//                                              passed on; with it the player's races go to their match history.
//     { t:'meta', patch }                      merge into own meta            -> 'peers' to everyone
//     { t:'room', patch }                      host only: merge room state    -> 'room' to everyone
//     { t:'msg', type, data, to? }             relay to everyone else, or only to peer `to`
//     { t:'kick', id }                         host only
//     { t:'result', trackId, laps, difficulty, entries }
//                                              host only, once per locked race: the final standings, in order. Each
//                                              entry { netId, name, carId, kind:'human'|'bot', finished, estimated,
//                                              finishMs, bestLapMs, lapsDone }. Saved by `opts.onResult`.
//     { t:'ping', n }                          -> { t:'pong', n }
//     { t:'leave' }
//   server -> client
//     { t:'welcome', id, code, isHost, peers, room }
//     { t:'error', code:'unknown'|'full'|'bad', message }   (join/host failed; socket is closed after)
//                                              A room with `locked: true` (race running) still takes joins: the game
//                                              makes a late joiner a spectator until the next race.
//     { t:'peers', peers }                     [{ id, name, isHost, meta }] host first, join order
//     { t:'room', room }
//     { t:'msg', type, data, from }
//     { t:'pong', n }
//     { t:'reward', matchId, drops, balance }  the race was saved: what it paid this player (players with a token)
//     { t:'closed', reason }                   room closed / kicked; socket is closed right after
import os from 'node:os';
import { WebSocketServer } from 'ws';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O
export const MAX_MEMBERS = 8;

const OPEN = 1;

/** Non-internal IPv4 addresses of this machine. */
export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      // Node 18.0 - 18.3 reported the family as a number
      if ((a.family === 'IPv4' || /** @type {unknown} */ (a.family) === 4) && !a.internal && !out.includes(a.address)) out.push(a.address);
    }
  }
  return out;
}

/**
 * http helper for `GET /mp/info`. Returns true when it handled the request.
 * Usable as a raw http handler step or through `mpInfoMiddleware()` in connect.
 */
export function handleMpInfo(req, res, { path = '/mp' } = {}) {
  const pathname = (req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '');
  if (pathname !== `${path}/info`) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end();
    return true;
  }
  const body = JSON.stringify({ addresses: lanAddresses(), port: req.socket?.localPort ?? null });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

/** connect-style middleware (Vite dev / preview). */
export function mpInfoMiddleware(opts) {
  return (req, res, next) => {
    if (!handleMpInfo(req, res, opts)) next();
  };
}

function cleanName(name) {
  const s = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return s || 'Player';
}

function cleanObj(o) {
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}

/**
 * Attach the relay to an http(s) server. Only upgrade requests for `path` are touched,
 * so other websocket users of the same server (Vite HMR) keep working.
 * `authenticate(token)` and `onResult(result)` connect the relay to the online API (server/api.js `authenticate`,
 * `recordMatch`); without them tokens and results are ignored.
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, heartbeatMs?: number, maxMembers?: number,
 *   authenticate?: (token: string) => Promise<{ id: string, name: string } | null>,
 *   onResult?: (result: any) => Promise<{ matchId: number, rewards: { playerId: string, drops: number, balance: number }[] } | null> }} [opts]
 * @returns {{ wss: WebSocketServer, rooms: Map<string, any>, close(): void, path: string }}
 */
export function attachRelay(httpServer, opts = {}) {
  const path = opts.path || '/mp';
  const heartbeatMs = opts.heartbeatMs ?? 15000;
  const maxMembers = opts.maxMembers ?? MAX_MEMBERS;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024, perMessageDeflate: false });
  /**
   * `race`: who was in the room when the host locked it for a race (a result is only taken for such a race, once).
   * @type {Map<string, { code: string, members: any[], state: import('../src/types/relay-protocol.js').RoomState,
   *   race?: { startedAt: Date, members: Map<string, any>, reported: boolean } | null }>}
   */
  const rooms = new Map();
  let nextId = 1;

  const send = (ws, obj) => {
    if (ws.readyState === OPEN) ws.send(JSON.stringify(obj));
  };
  const peersOf = (room) => room.members.map((m) => ({ id: m.id, name: m.name, isHost: m.isHost, meta: m.meta }));
  const broadcast = (room, obj, except) => {
    const raw = JSON.stringify(obj);
    for (const m of room.members) if (m !== except && m.ws.readyState === OPEN) m.ws.send(raw);
  };

  function newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function reject(ws, code, message) {
    send(ws, { t: 'error', code, message });
    ws.close(4002, code);
  }

  function closeRoom(room, reason, except) {
    rooms.delete(room.code);
    for (const m of room.members) {
      m.room = null;
      if (m === except) continue;
      send(m.ws, { t: 'closed', reason });
      m.ws.close(4001, 'room closed');
    }
    room.members = [];
  }

  function removeMember(m) {
    const room = m.room;
    if (!room) return;
    m.room = null;
    if (m.isHost) {
      closeRoom(room, 'The host left the game', m);
      return;
    }
    const i = room.members.indexOf(m);
    if (i >= 0) room.members.splice(i, 1);
    if (room.members.length === 0) rooms.delete(room.code);
    else broadcast(room, { t: 'peers', peers: peersOf(room) });
  }

  /** Check a player's token in the background: `m.who` is a promise of their profile ({ id, name }) or null. */
  function identify(m, token) {
    m.who = null;
    if (!opts.authenticate || typeof token !== 'string' || !token) return;
    m.who = Promise.resolve()
      .then(() => opts.authenticate(token))
      .catch(() => null)
      .then((who) => {
        // the name everyone sees is the profile's, whatever the client sent
        if (who && m.room && who.name && who.name !== m.name) {
          m.name = cleanName(who.name);
          broadcast(m.room, { t: 'peers', peers: peersOf(m.room) });
        }
        return who || null;
      });
  }

  /** The host reported the end of a locked race: save it and tell each player with a profile what it paid. */
  async function onResult(m, room, msg) {
    const race = room.race;
    if (!race || race.reported || !opts.onResult || !Array.isArray(msg.entries)) return;
    race.reported = true;
    const num = (v) => (Number.isFinite(v) ? v : null);
    const entries = [];
    for (const e of msg.entries.slice(0, 12)) {
      if (!e || typeof e !== 'object') continue;
      const isBot = e.kind !== 'human';
      const member = !isBot && typeof e.netId === 'string' ? race.members.get(e.netId) : null;
      const who = member && member.who ? await member.who : null;
      entries.push({
        playerId: who ? who.id : null, name: cleanName(e.name), isBot, carId: String(e.carId || '').slice(0, 32),
        finished: !!e.finished, estimated: !!e.estimated, finishMs: num(e.finishMs), bestLapMs: num(e.bestLapMs), lapsDone: num(e.lapsDone),
      });
    }
    const host = race.members.get(m.id);
    const hostWho = host && host.who ? await host.who : null;
    let saved = null;
    try {
      saved = await opts.onResult({
        roomCode: room.code, startedAt: race.startedAt, trackId: String(msg.trackId || '').slice(0, 32),
        laps: num(msg.laps), difficulty: num(msg.difficulty), hostId: hostWho ? hostWho.id : null, entries,
      });
    } catch (err) {
      console.warn('[relay] could not save a match:', err && err.message ? err.message : err);
    }
    if (!saved) return;
    for (const r of saved.rewards || []) {
      for (const x of room.members) {
        const who = x.who ? await x.who : null;
        if (who && who.id === r.playerId) send(x.ws, { t: 'reward', matchId: saved.matchId, drops: r.drops, balance: r.balance });
      }
    }
  }

  function enter(m, room, msg) {
    identify(m, msg.auth);
    m.name = cleanName(msg.name);
    m.meta = cleanObj(msg.meta);
    m.room = room;
    m.isHost = room.members.length === 0;
    room.members.push(m);
    const peers = peersOf(room);
    send(m.ws, { t: 'welcome', id: m.id, code: room.code, isHost: m.isHost, peers, room: room.state });
    broadcast(room, { t: 'peers', peers }, m);
  }

  function onMessage(m, raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const room = m.room;
    switch (msg.t) {
      case 'msg': {
        if (!room) return;
        const out = JSON.stringify({ t: 'msg', type: msg.type, data: msg.data, from: m.id });
        if (msg.to != null) {
          const target = room.members.find((x) => x.id === msg.to);
          if (target && target !== m && target.ws.readyState === OPEN) target.ws.send(out);
        } else {
          for (const x of room.members) if (x !== m && x.ws.readyState === OPEN) x.ws.send(out);
        }
        return;
      }
      case 'ping':
        send(m.ws, { t: 'pong', n: msg.n });
        return;
      case 'host': {
        if (room) return;
        const r = { code: newCode(), members: [], state: {} };
        rooms.set(r.code, r);
        enter(m, r, msg);
        return;
      }
      case 'join': {
        if (room) return;
        const code = String(msg.code ?? '').trim().toUpperCase();
        const r = rooms.get(code);
        if (!r) return reject(m.ws, 'unknown', `Room ${code || '????'} not found. Check the code and try again.`);
        if (r.members.length >= maxMembers) return reject(m.ws, 'full', `Room ${code} is full (${maxMembers} players max).`);
        enter(m, r, msg);
        return;
      }
      case 'meta':
        if (!room) return;
        Object.assign(m.meta, cleanObj(msg.patch));
        if (typeof msg.name === 'string') m.name = cleanName(msg.name);
        broadcast(room, { t: 'peers', peers: peersOf(room) });
        return;
      case 'room': {
        if (!room || !m.isHost) return;
        const wasLocked = room.state.locked === true;
        Object.assign(room.state, cleanObj(msg.patch));
        // a race starts when the host locks the room: remember who is in it, to know who really raced
        if (room.state.locked === true && !wasLocked) {
          room.race = { startedAt: new Date(), members: new Map(room.members.map((x) => [x.id, x])), reported: false };
        }
        broadcast(room, { t: 'room', room: room.state });
        return;
      }
      case 'result':
        if (!room || !m.isHost) return;
        onResult(m, room, msg).catch((err) => console.warn('[relay] result:', err && err.message ? err.message : err));
        return;
      case 'kick': {
        if (!room || !m.isHost) return;
        const target = room.members.find((x) => x.id === msg.id);
        if (!target || target === m) return;
        removeMember(target);
        send(target.ws, { t: 'closed', reason: 'You were removed by the host' });
        target.ws.close(4003, 'kicked');
        return;
      }
      case 'leave':
        removeMember(m);
        m.ws.close(1000, 'bye');
        return;
      default:
    }
  }

  wss.on('connection', (ws) => {
    const m = { id: 'p' + (nextId++).toString(36), ws, name: 'Player', meta: {}, isHost: false, room: null, who: null };
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data, isBinary) => {
      ws.isAlive = true;
      if (!isBinary) onMessage(m, data.toString());
    });
    ws.on('close', () => removeMember(m));
    ws.on('error', () => {});
  });

  const onUpgrade = (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0].replace(/\/+$/, '');
    if (pathname !== path) return; // not ours (e.g. Vite HMR)
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  };
  httpServer.on('upgrade', onUpgrade);

  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {}
    }
  }, heartbeatMs);
  timer.unref?.();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    httpServer.off('upgrade', onUpgrade);
    for (const ws of wss.clients) ws.terminate();
    rooms.clear();
    wss.close();
  }
  httpServer.once('close', close);

  return { wss, rooms, close, path };
}
