// Toyz Race — multiplayer relay. Rooms over WebSocket; the server never interprets game messages.
//
// Wire protocol (JSON text frames)
//   client -> server
//     { t:'host', name, meta, auth? }          create a room, become host
//     { t:'host', kind:'couch', keys, name }   split screen (docs/SPLIT-SCREEN.md): a private room for one screen
//                                              and up to COUCH_SEATS phones. `keys`: one secret per seat; a phone
//                                              joins with { t:'join', code, key } and only with one of them. No
//                                              tokens, no results, nothing saved; the room ends with the host.
//     { t:'couch-keys', keys }                 host of a couch room: the seat secrets changed (player count)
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
//     { t:'quick', name, meta, auth?, mode? }  Quick race: join the oldest open public room of `mode` ('casual' |
//                                              'ranked' | 'battle' | 'cup') with a seat free, or open one and become
//                                              its host. 'cup' is the weekend cup: open on Saturday and Sunday (UTC),
//                                              four races on set tracks, the room keeps the points (room.quick.cup)
//                                              and nobody joins once its first race started. A party
//                                              leader brings the party: its other members get 'party-go'.
//                                              A public room starts QUICK_WAIT_MS after it opens (sooner once full);
//                                              its host starts the race when room.quick.startsIn runs out. When the
//                                              host of a public room leaves, the next player becomes host; a race
//                                              that was running ends (the room is unlocked).
//   presence (a socket that is not in a room; needs a profile, see server/api.js friendsOf)
//     { t:'hello', auth }                      be online for friends   -> 'presence' with every friend's status
//     { t:'friends' }                          the friend list changed: read it again
//     { t:'invite', to }                       (from a room socket) ask friend `to` into this room -> 'invited'
//                                              (also a rival: someone the player raced before, for a rematch)
//     { t:'party-invite', to }                 ask friend `to` into the party (the sender leads it)
//     { t:'party-join', leader }               take an invite
//     { t:'party-leave' }
//   server -> client
//     { t:'welcome', id, code, isHost, peers, room }
//     { t:'error', code:'unknown'|'full'|'bad', message }   (join/host failed; socket is closed after)
//                                              A room with `locked: true` (race running) still takes joins: the game
//                                              makes a late joiner a spectator until the next race.
//     { t:'peers', peers }                     [{ id, name, isHost, meta, pid, tag }] host first, join order
//                                              pid: the profile id of a player with a token; tag: their crew's tag
//     { t:'cup', final, standings, you }       a cup race was counted. standings: [{ name, points, isBot, pid }];
//                                              final: the fourth race, then you: { place, trophy, best, xp, drops }
//     { t:'room', room }
//     { t:'msg', type, data, from }
//     { t:'pong', n }
//     { t:'reward', matchId, drops, balance, career, rank }  the race was saved: what it paid this player (players
//                                              with a token). career: { xp, total, level, levelBefore, into, need,
//                                              unlocks, challenges, streak }; rank (Ranked): { rating, delta, games,
//                                              tier, tierBefore, placementsLeft }
//     { t:'closed', reason }                   room closed / kicked; socket is closed right after
//     { t:'presence', friends: { id: status }, off? }   status: 'offline' | 'online' | 'lobby' | 'racing'
//                                              off: no profile behind the token, or no database: nothing to show
//     { t:'invite', from: { id, name }, code } a friend asks this player into their room
//     { t:'invited', to, ok }                  ok: the friend is online and got it
//     { t:'party-invite', from: { id, name } }
//     { t:'party', party: { leader, members: [{ id, name, status }] } | null }
//     { t:'party-go', code, mode }             the leader took the party into a Quick race: join room `code`
//     { t:'party-error', message }
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { cupOf, cupPoints, CUP_RACES, CUP_LAPS } from '../src/online/extras.js';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O
export const MAX_MEMBERS = 8;
/** split screen: phones in one couch room (the screen that hosts it comes on top) */
export const COUCH_SEATS = 6;
/** split screen: the most frames a socket in a couch room may send per second (a phone sends about 30) */
export const COUCH_RATE = 120;
/** Quick race: humans in one public room, how long an open room waits for more, how soon a full one starts. */
export const QUICK_SEATS = 6;
export const QUICK_WAIT_MS = 20000;
export const QUICK_FULL_MS = 4000;
/** Ranked: a room takes players within this many rating points of its average, plus RANKED_WIDEN for every second it waited */
export const RANKED_SPREAD = 250;
export const RANKED_WIDEN = 15;
const RANKED_START = 1000;
/** players in a party, the leader included */
export const PARTY_MAX = 4;
/** what this relay does beyond rooms (GET /mp/info): the hosted relay (cloud/) has none of it */
export const RELAY_FEATURES = ['quick', 'presence', 'party', 'battle', 'cup', 'rematch', 'couch'];
/** a cup counts only when its races took at least this long per lap (as a match pays, server/api.js) */
const CUP_MS_PER_LAP = 12000;
const HOLD_MS = 15000; // a seat kept for a party member on its way in
const INVITE_MS = 60000; // a party invite can be taken for this long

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
  const body = JSON.stringify({ addresses: lanAddresses(), port: req.socket?.localPort ?? null, features: RELAY_FEATURES });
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
 * `recordMatch`); without them tokens and results are ignored. `friendsOf(playerId)` (server/api.js `friendIds`)
 * gives the ids of a player's friends, for their online status, invites and parties.
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, heartbeatMs?: number, maxMembers?: number,
 *   authenticate?: (token: string) => Promise<{ id: string, name: string } | null>,
 *   onResult?: (result: any) => Promise<{ matchId: number, rewards: { playerId: string, drops: number, balance: number }[] } | null>,
 *   friendsOf?: (playerId: string) => Promise<string[]>, ratingOf?: (playerId: string) => Promise<number>,
 *   rivalOf?: (a: string, b: string) => Promise<boolean>, onCup?: (cup: any) => Promise<any[]>, cupOf?: () => ReturnType<typeof cupOf>,
 *   quickWaitMs?: number, quickFullMs?: number, cupTimeScale?: number }} [opts]  cupTimeScale: tests (0: a cup counts however short)
 * @returns {{ wss: WebSocketServer, rooms: Map<string, any>, close(): void, path: string, parties: Map<string, any>, online: Map<string, any> }}
 */
export function attachRelay(httpServer, opts = {}) {
  const path = opts.path || '/mp';
  const heartbeatMs = opts.heartbeatMs ?? 15000;
  const maxMembers = opts.maxMembers ?? MAX_MEMBERS;
  const quickWait = opts.quickWaitMs ?? QUICK_WAIT_MS;
  const quickFull = opts.quickFullMs ?? QUICK_FULL_MS;
  const cupNow = opts.cupOf || (() => cupOf());

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024, perMessageDeflate: false });
  /**
   * `race`: who was in the room when the host locked it for a race (a result is only taken for such a race, once).
   * `pub`: a public (Quick race) room: its mode, when it opened and when its next race starts (server clock); `held`:
   * seats kept for party members on their way in (player id -> until).
   * @type {Map<string, { code: string, members: any[], state: import('../src/types/relay-protocol.js').RoomState,
   *   race?: { startedAt: Date, members: Map<string, any>, reported: boolean } | null,
   *   pub?: { mode: string, createdAt: number, startsAt: number, rating?: number, ratings?: number[], cup?: any } | null, held?: Map<string, number>, couch?: { keys: Set<string> } | null }>}
   */
  const rooms = new Map();
  let nextId = 1;

  // ---- presence: who is online, for their friends (player id -> sockets; a socket counts once its token checked out)
  /** @type {Map<string, Set<any>>} */
  const online = new Map();
  /** @type {Map<string, Set<string>>} player id -> friend ids, for players with a socket here */
  const friendCache = new Map();
  /** @type {Map<string, string>} last status each player's friends were told */
  const told = new Map();
  /** @type {Map<string, { leader: string, members: string[] }>} leader id -> party (leader first) */
  const parties = new Map();
  /** @type {Map<string, string>} player id -> leader id */
  const partyOf = new Map();
  /** @type {Map<string, Map<string, number>>} invitee id -> (leader id -> until) */
  const partyInvites = new Map();

  const send = (ws, obj) => {
    if (ws.readyState === OPEN) ws.send(JSON.stringify(obj));
  };
  // (pid and tag only for a player with a profile: a room without profiles looks as it always did)
  const peersOf = (room) => room.members.map((m) => ({ id: m.id, name: m.name, isHost: m.isHost, meta: m.meta, ...(m.pid ? { pid: m.pid } : {}), ...(m.tag ? { tag: m.tag } : {}) }));
  /** the room state as the players see it: a public room adds its Quick race info (the server owns that part) */
  const roomOut = (room) => {
    if (!room.pub) return room.state;
    const startsIn = room.state.locked ? null : Math.max(0, room.pub.startsAt - Date.now());
    const c = room.pub.cup;
    const cup = c ? { weekend: c.weekend, name: c.name, tracks: c.tracks, laps: CUP_LAPS, race: c.race, races: CUP_RACES, standings: cupStandings(c), final: c.final || null } : undefined;
    return { ...room.state, quick: { mode: room.pub.mode, startsIn, seats: QUICK_SEATS, cup } };
  };
  /** a cup's table: most points first; level on points, the better place in the last race */
  const cupStandings = (c) => [...c.points.values()].sort((a, b) => b.points - a.points || a.last - b.last)
    .map((x) => ({ name: x.name, points: x.points, isBot: x.isBot, pid: x.playerId || null }));
  const heldSeats = (room) => {
    if (!room.held) return 0;
    const now = Date.now();
    for (const [id, until] of room.held) if (until < now) room.held.delete(id);
    return room.held.size;
  };
  const capacity = (room) => (room.pub ? QUICK_SEATS : room.couch ? COUCH_SEATS + 1 : maxMembers);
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
    const others = room.members.filter((x) => x !== m);
    if (m.isHost && !(room.pub && others.length)) {
      closeRoom(room, 'The host left the game', m);
      for (const x of others) changed(x.pid);
      changed(m.pid);
      return;
    }
    room.members = others;
    m.isHost = false;
    if (room.members.length === 0) rooms.delete(room.code);
    else {
      if (!room.members.some((x) => x.isHost)) {
        // a public room lives on: the next player hosts it; a race that was running is over
        room.members[0].isHost = true;
        if (room.state.locked) {
          room.state.locked = false;
          room.race = null;
          if (room.pub) room.pub.startsAt = Date.now() + quickWait;
          room.state.stopped = (room.state.stopped | 0) + 1; // the clients end the race they are in
        }
        broadcast(room, { t: 'peers', peers: peersOf(room) });
        broadcast(room, { t: 'room', room: roomOut(room) });
        for (const x of room.members) changed(x.pid);
      } else broadcast(room, { t: 'peers', peers: peersOf(room) });
    }
    changed(m.pid);
  }

  /** Check a player's token in the background: `m.who` is a promise of their profile ({ id, name }) or null. */
  function identify(m, token) {
    m.who = null;
    if (!opts.authenticate || typeof token !== 'string' || !token) return;
    m.who = Promise.resolve()
      .then(() => opts.authenticate(token))
      .catch(() => null)
      .then(async (who) => {
        if (who && !m.gone) {
          m.pid = who.id;
          m.pname = cleanName(who.name);
          m.tag = typeof who.tag === 'string' && /^[A-Z0-9]{2,4}$/.test(who.tag) ? who.tag : null;
        }
        // the name everyone sees is the profile's, whatever the client sent; the profile id and crew tag go with it
        if (who && m.room) {
          if (who.name) m.name = cleanName(who.name);
          broadcast(m.room, { t: 'peers', peers: peersOf(m.room) });
        }
        if (who && !m.gone) {
          if (!online.has(who.id)) online.set(who.id, new Set());
          online.get(who.id).add(m);
          if (m.room && m.room.held) m.room.held.delete(who.id);
          if (!friendCache.has(who.id)) await loadFriends(who.id);
          changed(who.id);
        }
        return who || null;
      });
  }

  // ---------------------------------------------------------------- presence
  async function loadFriends(pid) {
    let ids = [];
    try {
      ids = opts.friendsOf ? await opts.friendsOf(pid) : [];
    } catch (err) {
      console.warn('[relay] friends:', err && err.message ? err.message : err);
    }
    const before = friendCache.get(pid) || new Set();
    const now = new Set((Array.isArray(ids) ? ids : []).map(String));
    friendCache.set(pid, now);
    return { before, now };
  }
  /** what a player's friends see: in a room ('racing' while its race runs), online, or offline */
  function statusOf(pid) {
    let st = 'offline';
    for (const x of online.get(pid) || []) {
      if (x.room) {
        if (x.room.state.locked) return 'racing';
        st = 'lobby';
      } else if (x.presence && st === 'offline') st = 'online';
    }
    return st;
  }
  const presenceSockets = function* (pid) {
    for (const x of online.get(pid) || []) if (x.presence && x.ws.readyState === OPEN) yield x;
  };
  const nameOf = (pid) => {
    for (const x of online.get(pid) || []) if (x.pname) return x.pname;
    return 'Player';
  };
  /** a player's status may have changed: tell their friends (only when it did) */
  function changed(pid) {
    if (!pid) return;
    const st = statusOf(pid);
    if (told.get(pid) === st) return;
    if (st === 'offline') told.delete(pid);
    else told.set(pid, st);
    for (const f of friendCache.get(pid) || []) for (const x of presenceSockets(f)) send(x.ws, { t: 'presence', friends: { [pid]: st } });
    const l = partyOf.get(pid);
    if (l && parties.has(l)) sendParty(parties.get(l));
  }
  function presenceFor(pid) {
    return Object.fromEntries([...(friendCache.get(pid) || [])].map((f) => [f, statusOf(f)]));
  }
  const isFriend = (a, b) => !!(friendCache.get(a) && friendCache.get(a).has(b));

  // ---------------------------------------------------------------- parties
  function partyOut(pid) {
    const l = partyOf.get(pid);
    const p = l ? parties.get(l) : null;
    return p ? { leader: p.leader, members: p.members.map((id) => ({ id, name: nameOf(id), status: statusOf(id) })) } : null;
  }
  function sendParty(p) {
    for (const id of p.members) for (const x of presenceSockets(id)) send(x.ws, { t: 'party', party: partyOut(id) });
  }
  function leaveParty(pid) {
    const l = partyOf.get(pid);
    if (!l) return;
    const p = parties.get(l);
    partyOf.delete(pid);
    for (const x of presenceSockets(pid)) send(x.ws, { t: 'party', party: null });
    if (!p) return;
    p.members = p.members.filter((x) => x !== pid);
    if (p.members.length <= 1) {
      // nobody left to race with
      parties.delete(l);
      for (const id of p.members) {
        partyOf.delete(id);
        for (const x of presenceSockets(id)) send(x.ws, { t: 'party', party: null });
      }
      return;
    }
    if (l === pid) {
      parties.delete(l);
      p.leader = p.members[0];
      parties.set(p.leader, p);
      for (const id of p.members) partyOf.set(id, p.leader);
    }
    sendParty(p);
  }
  /** a socket is done: forget it, and a player with no presence socket left leaves their party */
  function untrack(m) {
    m.gone = true;
    if (!m.pid) return;
    const set = online.get(m.pid);
    if (set) {
      set.delete(m);
      if (!set.size) online.delete(m.pid);
    }
    if (![...presenceSockets(m.pid)].length) leaveParty(m.pid);
    if (!online.has(m.pid)) {
      // nobody of theirs is left: their friend list is read again when they come back
      const fr = friendCache.get(m.pid);
      changed(m.pid);
      if (fr) friendCache.delete(m.pid);
      partyInvites.delete(m.pid);
    } else changed(m.pid);
  }
  /** a few presence frames a second per socket at most */
  function tooSoon(m, key, ms) {
    const now = Date.now();
    m.lastAt = m.lastAt || {};
    if (now - (m.lastAt[key] || 0) < ms) return true;
    m.lastAt[key] = now;
    return false;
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
        ranked: !!(room.pub && room.pub.mode === 'ranked'),
        mode: (room.pub ? room.pub.mode === 'battle' : msg.mode === 'battle') ? 'battle' : 'race',
      });
    } catch (err) {
      console.warn('[relay] could not save a match:', err && err.message ? err.message : err);
    }
    if (room.pub && room.pub.cup) await cupRace(room, entries).catch((err) => console.warn('[relay] cup:', err && err.message ? err.message : err));
    if (!saved) return;
    for (const r of saved.rewards || []) {
      for (const x of room.members) {
        const who = x.who ? await x.who : null;
        if (who && who.id === r.playerId) send(x.ws, { t: 'reward', matchId: saved.matchId, drops: r.drops, balance: r.balance, career: r.career || null, rank: r.rank || null });
      }
    }
  }

  /** One race of a cup is over: add its points; after the last race the cup is saved and a new one starts in the room. */
  async function cupRace(room, entries) {
    const c = room.pub.cup;
    if (!c.race) { c.startedAt = Date.now(); c.final = null; }
    entries.forEach((e, i) => {
      const key = e.playerId ? 'p:' + e.playerId : (e.isBot ? 'b:' : 'h:') + e.name;
      const row = c.points.get(key) || { playerId: e.playerId || null, name: e.name, isBot: e.isBot, points: 0, last: 99 };
      row.name = e.playerId ? nameOf(e.playerId) : e.name; // a profile's own name, whatever the host called the car
      row.points += cupPoints(i + 1, e.finished || e.estimated);
      row.last = i + 1;
      c.points.set(key, row);
    });
    c.race++;
    const standings = cupStandings(c);
    const final = c.race >= CUP_RACES;
    /** @type {any[]} */
    let paid = [];
    if (final) {
      // only a cup that took as long as four races take is saved
      const real = Date.now() - c.startedAt >= CUP_RACES * CUP_LAPS * CUP_MS_PER_LAP * (opts.cupTimeScale ?? 1);
      if (real && opts.onCup) {
        paid = (await opts.onCup({ weekend: c.weekend, roomCode: room.code, standings: standings.map((x) => ({ playerId: x.pid, name: x.name, points: x.points })) }).catch((err) => {
          console.warn('[relay] could not save a cup:', err && err.message ? err.message : err);
          return [];
        })) || [];
      }
      c.final = standings;
      c.race = 0;
      c.points = new Map();
    }
    for (const x of room.members) {
      const you = final && x.pid ? paid.find((r) => r.playerId === x.pid) || null : null;
      send(x.ws, { t: 'cup', final, race: final ? CUP_RACES : c.race, standings, you });
    }
    broadcast(room, { t: 'room', room: roomOut(room) });
  }

  function enter(m, room, msg, identified = false) {
    if (!identified) identify(m, msg.auth);
    m.name = cleanName(msg.name);
    m.meta = cleanObj(msg.meta);
    m.room = room;
    m.isHost = room.members.length === 0;
    room.members.push(m);
    const peers = peersOf(room);
    if (room.pub && room.members.length + heldSeats(room) >= QUICK_SEATS) room.pub.startsAt = Math.min(room.pub.startsAt, Date.now() + quickFull);
    send(m.ws, { t: 'welcome', id: m.id, code: room.code, isHost: m.isHost, peers, room: roomOut(room) });
    broadcast(room, { t: 'peers', peers }, m);
    if (room.pub) broadcast(room, { t: 'room', room: roomOut(room) }, m);
    changed(m.pid);
  }

  /** Quick race: the oldest open public room of this mode with seats for the player (and their party), or a new one */
  async function quick(m, msg) {
    m.quicking = true;
    identify(m, msg.auth);
    const who = m.who ? await m.who : null;
    m.quicking = false;
    if (m.room || m.gone || m.ws.readyState !== OPEN) return;
    const mode = ['ranked', 'battle', 'cup'].includes(msg.mode) ? msg.mode : 'casual';
    if ((mode === 'ranked' || mode === 'cup') && !who) {
      send(m.ws, { t: 'error', code: 'bad', message: (mode === 'cup' ? 'The weekend cup' : 'Ranked') + ' needs a driver name.' });
      m.ws.close(4000, 'no profile');
      return;
    }
    const cup = mode === 'cup' ? cupNow() : null;
    if (cup && !cup.open) {
      send(m.ws, { t: 'error', code: 'bad', message: 'The weekend cup is open on Saturday and Sunday.' });
      m.ws.close(4000, 'cup closed');
      return;
    }
    // Ranked: rooms of players near one's own rating; the window widens the longer a room has waited
    const rating = mode === 'ranked' && opts.ratingOf ? await opts.ratingOf(who.id).catch(() => RANKED_START) : RANKED_START;
    if (m.room || m.gone || m.ws.readyState !== OPEN) return;
    const near = (r) => mode !== 'ranked' || Math.abs((r.pub.rating ?? RANKED_START) - rating) <= RANKED_SPREAD + ((Date.now() - r.pub.createdAt) / 1000) * RANKED_WIDEN;
    // a party leader brings the party (the members with a presence socket); anyone else in a party goes alone
    const party = who && parties.get(who.id);
    const crew = party ? party.members.filter((id) => id !== who.id && [...presenceSockets(id)].length) : [];
    if (who && !party) leaveParty(who.id);
    const seats = 1 + crew.length;
    let room = null;
    for (const r of rooms.values()) {
      if (!r.pub || r.pub.mode !== mode || r.state.locked) continue;
      if (r.pub.cup && (r.pub.cup.race > 0 || r.pub.cup.weekend !== cup.weekend)) continue; // a cup takes nobody once it started
      if (r.members.length + heldSeats(r) + seats > QUICK_SEATS) continue;
      if (!near(r)) continue;
      if (!room || r.pub.createdAt < room.pub.createdAt) room = r;
    }
    if (!room) {
      const now = Date.now();
      room = { code: newCode(), members: [], state: {}, race: null, pub: { mode, createdAt: now, startsAt: now + quickWait, rating, ratings: [] }, held: new Map() };
      if (cup) room.pub.cup = { weekend: cup.weekend, name: cup.name, tracks: cup.tracks, race: 0, points: new Map(), final: null, startedAt: 0 };
      rooms.set(room.code, room);
    }
    const until = Date.now() + HOLD_MS;
    for (const id of crew) room.held.set(id, until);
    if (mode === 'ranked') {
      // the room's rating is the average of the players matched into it
      room.pub.ratings.push(rating);
      room.pub.rating = Math.round(room.pub.ratings.reduce((a, b) => a + b, 0) / room.pub.ratings.length);
    }
    enter(m, room, msg, true);
    for (const id of crew) for (const x of presenceSockets(id)) send(x.ws, { t: 'party-go', code: room.code, mode });
  }

  /** a couch room's seat secrets: up to COUCH_SEATS short strings */
  function couchKeys(keys) {
    const out = new Set();
    if (Array.isArray(keys)) for (const k of keys.slice(0, COUCH_SEATS)) if (typeof k === 'string' && /^[A-Za-z0-9_-]{6,32}$/.test(k)) out.add(k);
    return out;
  }

  /** couch rooms: false when this socket already sent COUCH_RATE frames in the last second (the frame is dropped) */
  function couchRate(m) {
    const now = Date.now();
    if (!m.rate || now - m.rate.at >= 1000) m.rate = { at: now, n: 0 };
    return ++m.rate.n <= COUCH_RATE;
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
    if (room && room.couch && !couchRate(m)) return;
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
        if (msg.kind === 'couch') {
          // split screen: nobody here has a profile, so no token is checked (identified = true skips it)
          r.couch = { keys: couchKeys(msg.keys) };
          rooms.set(r.code, r);
          enter(m, r, msg, true);
          return;
        }
        rooms.set(r.code, r);
        enter(m, r, msg);
        return;
      }
      case 'couch-keys':
        if (!room || !room.couch || !m.isHost) return;
        room.couch.keys = couchKeys(msg.keys);
        return;
      case 'join': {
        if (room) return;
        const code = String(msg.code ?? '').trim().toUpperCase();
        const r = rooms.get(code);
        // a couch room is only for the phones that scanned one of its codes: without the secret it does not exist
        if (!r || (r.couch && !(typeof msg.key === 'string' && r.couch.keys.has(msg.key)))) {
          return reject(m.ws, 'unknown', `Room ${code || '????'} not found. Check the code and try again.`);
        }
        if (r.couch) {
          if (r.members.length >= capacity(r)) return reject(m.ws, 'full', 'Every seat is taken.');
          enter(m, r, msg, true);
          return;
        }
        if (r.members.length >= capacity(r)) return reject(m.ws, 'full', `Room ${code} is full (${capacity(r)} players max).`);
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
        const patch = { ...cleanObj(msg.patch) };
        delete patch.quick; // the server's part
        delete patch.stopped;
        Object.assign(room.state, patch);
        // a race starts when the host locks the room: remember who is in it, to know who really raced
        if (room.state.locked === true && !wasLocked) {
          room.race = { startedAt: new Date(), members: new Map(room.members.map((x) => [x.id, x])), reported: false };
        }
        // a public room's next race starts a while after this one ended
        if (room.pub && wasLocked && room.state.locked !== true) room.pub.startsAt = Date.now() + quickWait;
        broadcast(room, { t: 'room', room: roomOut(room) });
        if (wasLocked !== (room.state.locked === true)) for (const x of room.members) changed(x.pid);
        return;
      }
      case 'quick':
        if (room || m.presence || m.quicking) return;
        quick(m, msg).catch((err) => console.warn('[relay] quick:', err && err.message ? err.message : err));
        return;
      case 'hello': {
        if (room || m.presence || m.quicking) return;
        m.presence = true;
        identify(m, msg.auth);
        if (!m.who) {
          send(m.ws, { t: 'presence', friends: {}, off: true });
          return;
        }
        m.who.then((who) => {
          if (m.gone) return;
          if (!who || !opts.friendsOf) send(m.ws, { t: 'presence', friends: {}, off: true });
          else send(m.ws, { t: 'presence', friends: presenceFor(who.id) });
          if (who) {
            const pa = partyOut(who.id);
            if (pa) send(m.ws, { t: 'party', party: pa });
          }
        });
        return;
      }
      case 'friends': {
        if (!m.who || tooSoon(m, 'friends', 1000)) return;
        m.who.then(async (who) => {
          if (!who || m.gone) return;
          const { before, now } = await loadFriends(who.id);
          for (const x of presenceSockets(who.id)) send(x.ws, { t: 'presence', friends: presenceFor(who.id), full: true });
          // the other side of every link that came or went: their copy is stale too
          for (const id of new Set([...before, ...now])) {
            if (before.has(id) === now.has(id) || !online.has(id)) continue;
            await loadFriends(id);
            for (const x of presenceSockets(id)) send(x.ws, { t: 'presence', friends: presenceFor(id), full: true });
            if (!now.has(id) && partyOf.get(id) && partyOf.get(id) === partyOf.get(who.id)) leaveParty(id);
          }
        });
        return;
      }
      case 'invite': {
        if (!room || !m.who || tooSoon(m, 'invite', 1000)) return;
        const to = String(msg.to ?? '');
        m.who.then(async (who) => {
          // a friend, or someone raced before (a rematch)
          let can = !!who && !!m.room && isFriend(who.id, to);
          if (!can && who && m.room && opts.rivalOf) can = await opts.rivalOf(who.id, to).catch(() => false);
          if (!can || !m.room) return send(m.ws, { t: 'invited', to, ok: false });
          let ok = false;
          for (const x of presenceSockets(to)) {
            send(x.ws, { t: 'invite', from: { id: who.id, name: m.pname || m.name }, code: m.room.code });
            ok = true;
          }
          send(m.ws, { t: 'invited', to, ok });
        });
        return;
      }
      case 'party-invite': {
        if (!m.presence || !m.pid || tooSoon(m, 'party', 500)) return;
        const to = String(msg.to ?? '');
        if (!isFriend(m.pid, to) || to === m.pid) return;
        const l = partyOf.get(m.pid);
        if (l && l !== m.pid) return send(m.ws, { t: 'party-error', message: 'Only the party leader can invite.' });
        if (l && parties.get(l).members.length >= PARTY_MAX) return send(m.ws, { t: 'party-error', message: `A party has ${PARTY_MAX} players at most.` });
        if (!partyInvites.has(to)) partyInvites.set(to, new Map());
        partyInvites.get(to).set(m.pid, Date.now() + INVITE_MS);
        for (const x of presenceSockets(to)) send(x.ws, { t: 'party-invite', from: { id: m.pid, name: m.pname } });
        return;
      }
      case 'party-join': {
        if (!m.presence || !m.pid || tooSoon(m, 'party', 500)) return;
        const leader = String(msg.leader ?? '');
        const inv = partyInvites.get(m.pid);
        const until = inv && inv.get(leader);
        if (!until || until < Date.now() || ![...presenceSockets(leader)].length) {
          return send(m.ws, { t: 'party-error', message: 'That invite is no longer open.' });
        }
        inv.delete(leader);
        // the leader may have joined somebody else's party since
        const lp = partyOf.get(leader);
        if (lp && lp !== leader) return send(m.ws, { t: 'party-error', message: 'That invite is no longer open.' });
        let p = parties.get(leader);
        if (p && p.members.length >= PARTY_MAX) return send(m.ws, { t: 'party-error', message: 'That party is full.' });
        if (partyOf.get(m.pid) === leader) return;
        leaveParty(m.pid);
        if (!p) {
          p = { leader, members: [leader] };
          parties.set(leader, p);
          partyOf.set(leader, leader);
        }
        p.members.push(m.pid);
        partyOf.set(m.pid, leader);
        sendParty(p);
        return;
      }
      case 'party-leave':
        if (m.pid) leaveParty(m.pid);
        return;
      case 'result':
        if (!room || !m.isHost || room.couch) return; // (a split-screen race is never saved)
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
    ws.on('close', () => {
      removeMember(m);
      untrack(m);
    });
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
    online.clear();
    parties.clear();
    partyOf.clear();
    wss.close();
  }
  httpServer.once('close', close);

  return { wss, rooms, close, path, parties, online };
}
