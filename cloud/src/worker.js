// Toyz Race — hosted multiplayer relay on Cloudflare Workers + Durable Objects.
//
// Speaks exactly the wire protocol of server/relay.js (see src/types/relay-protocol.d.ts); only the
// routing differs. The LAN relay keeps every room in one process, so the first frame ('host' / 'join')
// is enough. Here every room is its own Durable Object, so the Worker has to know the room before it
// forwards the upgrade. The client says it in the query string, which the LAN relay ignores:
//   /mp?host=1        Worker picks a free code and forwards to that room's object
//   /mp?join=ABCD     Worker forwards to room ABCD's object
// The room object still waits for the 'host' / 'join' frame and answers it like server/relay.js does.
//
// The Worker also serves the built game (../dist) from the same origin, so the game is on HTTPS and
// the relay on WSS with nothing to configure.
import { DurableObject } from 'cloudflare:workers';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O, same as server/relay.js
const MAX_MEMBERS = 8;
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;
const MAX_FRAME = 512 * 1024;

const json = (body, init = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...init.headers },
  });

function newCode() {
  let c = '';
  const r = crypto.getRandomValues(new Uint8Array(4));
  for (let i = 0; i < 4; i++) c += CODE_ALPHABET[r[i] % CODE_ALPHABET.length];
  return c;
}

/** Answer an upgrade with one error frame and close it, the way relay.js rejects a join. */
function rejectSocket(code, message) {
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  server.send(JSON.stringify({ t: 'error', code, message }));
  server.close(4002, code);
  return new Response(null, { status: 101, webSocket: client });
}

export default {
  /**
   * @param {Request} request
   * @param {{ ROOMS: DurableObjectNamespace, ASSETS?: { fetch(r: Request): Promise<Response> } }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    if (path === '/mp/info') {
      // No LAN addresses here: the page's own https origin is the link to share.
      return json({ addresses: [], port: null, hosted: true });
    }

    if (path === '/mp') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket upgrade', { status: 426 });

      if (url.searchParams.has('join')) {
        const code = String(url.searchParams.get('join') ?? '').trim().toUpperCase();
        // A malformed code cannot name a room: answer without waking an object.
        if (!CODE_RE.test(code)) return rejectSocket('unknown', `Room ${code || '????'} not found. Check the code and try again.`);
        return roomStub(env, code).fetch(withRoute(request, code, 'join'));
      }
      if (url.searchParams.has('host')) {
        // 24^4 = 331,776 codes; a busy code answers 409 and we draw another.
        for (let i = 0; i < 12; i++) {
          const code = newCode();
          const res = await roomStub(env, code).fetch(withRoute(request, code, 'host'));
          if (res.status !== 409) return res;
        }
        return rejectSocket('bad', 'The game server is busy. Try again in a moment.');
      }
      return rejectSocket('bad', 'This version of the game is out of date. Reload the page and try again.');
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    if (path === '') return new Response('Toyz Race multiplayer relay. Play the game on its own site.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response('Not found', { status: 404 });
  },
};

function roomStub(env, code) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

function withRoute(request, code, intent) {
  const headers = new Headers(request.headers);
  headers.set('X-Room-Code', code);
  headers.set('X-Room-Intent', intent);
  return new Request(request.url, { headers, method: 'GET' });
}

function cleanName(name) {
  const s = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return s || 'Player';
}

function cleanObj(o) {
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}

/**
 * @typedef {{ id: string, seq: number, intent: 'host'|'join', joined: boolean, isHost: boolean, name: string, meta: object }} Member
 * Members live in each socket's attachment, so the object can hibernate between frames.
 */

/** One room. Uses the WebSocket Hibernation API: an idle lobby costs nothing. */
export class Room extends DurableObject {
  /** @param {DurableObjectState} ctx @param {any} env */
  constructor(ctx, env) {
    super(ctx, env);
    this.code = null;
    /** @type {import('../../src/types/relay-protocol.js').RoomState} */
    this.state = {};
    this.seq = 0;
    ctx.blockConcurrencyWhile(async () => {
      this.code = (await ctx.storage.get('code')) ?? null;
      this.state = (await ctx.storage.get('state')) ?? {};
      for (const ws of ctx.getWebSockets()) this.seq = Math.max(this.seq, this.member(ws)?.seq ?? 0);
    });
  }

  /** @param {Request} request */
  async fetch(request) {
    const code = request.headers.get('X-Room-Code');
    const intent = request.headers.get('X-Room-Intent') === 'host' ? 'host' : 'join';
    if (!code) return new Response('Bad route', { status: 400 });

    const open = this.ctx.getWebSockets();
    // A host needs an empty object; any socket at all (even one that has not said hello yet) means taken.
    if (intent === 'host' && open.length > 0) return new Response('Room code in use', { status: 409 });

    if (open.length === 0) {
      // Fresh room (or one left over from earlier): start clean.
      await this.ctx.storage.deleteAll();
      this.state = {};
      this.seq = 0;
      this.code = code;
      await this.ctx.storage.put('code', code);
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    this.seq++;
    /** @type {Member} */
    const m = { id: 'p' + this.seq.toString(36), seq: this.seq, intent, joined: false, isHost: false, name: 'Player', meta: {} };
    server.serializeAttachment(m);
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- members ------------------------------------------------------------------------------

  /** @returns {Member | null} */
  member(ws) {
    try {
      return ws.deserializeAttachment() ?? null;
    } catch {
      return null;
    }
  }

  save(ws, m) {
    ws.serializeAttachment(m);
  }

  /** Joined members with their sockets, host first, then join order. */
  members() {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      const m = this.member(ws);
      if (m && m.joined) out.push({ ws, m });
    }
    out.sort((a, b) => (b.m.isHost ? 1 : 0) - (a.m.isHost ? 1 : 0) || a.m.seq - b.m.seq);
    return out;
  }

  peers() {
    return this.members().map(({ m }) => ({ id: m.id, name: m.name, isHost: m.isHost, meta: m.meta }));
  }

  send(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {}
  }

  broadcast(obj, exceptWs) {
    const raw = JSON.stringify(obj);
    for (const { ws } of this.members()) {
      if (ws === exceptWs) continue;
      try {
        ws.send(raw);
      } catch {}
    }
  }

  close(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {}
  }

  reject(ws, code, message) {
    this.send(ws, { t: 'error', code, message });
    this.close(ws, 4002, code);
  }

  async closeRoom(reason, exceptWs) {
    for (const ws of this.ctx.getWebSockets()) {
      const m = this.member(ws);
      if (m) this.save(ws, { ...m, joined: false });
      if (ws === exceptWs) continue;
      if (m?.joined) this.send(ws, { t: 'closed', reason });
      this.close(ws, 4001, 'room closed');
    }
    this.state = {};
    await this.ctx.storage.deleteAll();
  }

  /** Same rules as relay.js removeMember(). */
  async removeMember(ws) {
    const m = this.member(ws);
    if (!m || !m.joined) return;
    this.save(ws, { ...m, joined: false });
    if (m.isHost) {
      await this.closeRoom('The host left the game', ws);
      return;
    }
    if (this.members().length === 0) {
      this.state = {};
      await this.ctx.storage.deleteAll();
    } else this.broadcast({ t: 'peers', peers: this.peers() });
  }

  enter(ws, m, msg) {
    const hasHost = this.members().some((x) => x.m.isHost);
    const next = { ...m, joined: true, isHost: !hasHost, name: cleanName(msg.name), meta: cleanObj(msg.meta) };
    this.save(ws, next);
    const peers = this.peers();
    this.send(ws, { t: 'welcome', id: next.id, code: this.code, isHost: next.isHost, peers, room: this.state });
    this.broadcast({ t: 'peers', peers }, ws);
  }

  // --- hibernation handlers -----------------------------------------------------------------

  /** @param {WebSocket} ws @param {string | ArrayBuffer} raw */
  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string') return; // binary frames are ignored, as in relay.js
    if (raw.length > MAX_FRAME) {
      this.close(ws, 1009, 'frame too large');
      await this.removeMember(ws);
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const m = this.member(ws);
    if (!m) return;
    const inRoom = m.joined;

    switch (msg.t) {
      case 'msg': {
        if (!inRoom) return;
        const out = JSON.stringify({ t: 'msg', type: msg.type, data: msg.data, from: m.id });
        for (const x of this.members()) {
          if (x.ws === ws) continue;
          if (msg.to != null && x.m.id !== msg.to) continue;
          try {
            x.ws.send(out);
          } catch {}
        }
        return;
      }
      case 'ping':
        this.send(ws, { t: 'pong', n: msg.n });
        return;
      case 'host':
        if (inRoom) return;
        if (m.intent !== 'host' || this.members().length > 0) return this.reject(ws, 'bad', 'Could not create a room. Try again.');
        this.enter(ws, m, msg);
        return;
      case 'join': {
        if (inRoom) return;
        const code = String(msg.code ?? '').trim().toUpperCase();
        const members = this.members();
        if (code !== this.code || members.length === 0) return this.reject(ws, 'unknown', `Room ${code || '????'} not found. Check the code and try again.`);
        if (this.state.locked === true) return this.reject(ws, 'locked', 'That race has already started. Try again when it is over.');
        if (members.length >= MAX_MEMBERS) return this.reject(ws, 'full', `Room ${code} is full (${MAX_MEMBERS} players max).`);
        this.enter(ws, m, msg);
        return;
      }
      case 'meta': {
        if (!inRoom) return;
        const next = { ...m, meta: { ...m.meta, ...cleanObj(msg.patch) } };
        if (typeof msg.name === 'string') next.name = cleanName(msg.name);
        this.save(ws, next);
        this.broadcast({ t: 'peers', peers: this.peers() });
        return;
      }
      case 'room':
        if (!inRoom || !m.isHost) return;
        Object.assign(this.state, cleanObj(msg.patch));
        await this.ctx.storage.put('state', this.state);
        this.broadcast({ t: 'room', room: this.state });
        return;
      case 'kick': {
        if (!inRoom || !m.isHost) return;
        const target = this.members().find((x) => x.m.id === msg.id);
        if (!target || target.ws === ws) return;
        await this.removeMember(target.ws);
        this.send(target.ws, { t: 'closed', reason: 'You were removed by the host' });
        this.close(target.ws, 4003, 'kicked');
        return;
      }
      case 'leave':
        await this.removeMember(ws);
        this.close(ws, 1000, 'bye');
        return;
      default:
    }
  }

  async webSocketClose(ws, code, reason) {
    await this.removeMember(ws);
    // Older compatibility dates need the server side closed by hand; harmless otherwise.
    this.close(ws, 1000, 'bye');
  }

  async webSocketError(ws) {
    await this.removeMember(ws);
  }
}
