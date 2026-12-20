// Toyz Race — presence: being online for friends, their status, room invites and parties (server/relay.js, 'hello').
//
// One extra WebSocket to the relay, separate from the room socket (src/net/index.js), open while the player has a
// profile. It never joins a room. Safe to import in node: nothing connects until start().
//
//   const p = createPresence({ url, getToken: () => token, onChange: () => render() });
//   p.start(); p.statusOf(friendId); p.partyInvite(friendId); p.joinParty(leaderId); p.leaveParty(); p.stop();
//
// Events (on): 'invite' { from: { id, name }, code }, 'party-invite' { from }, 'party-go' { code, mode },
// 'party-error' { message }. State: friends (id -> 'offline' | 'online' | 'lobby' | 'racing'), party, invites.

import { resolveUrls } from '../net/index.js';

const RETRY_MS = [2000, 5000, 10000, 30000];
const KEEP_INVITES = 60000;

/**
 * @param {{ url?: string, getToken: () => string | null | undefined, onChange?: () => void,
 *   WebSocketImpl?: typeof WebSocket }} opts
 */
export function createPresence(opts) {
  const listeners = new Map();
  /** @type {WebSocket | null} */
  let ws = null;
  let timer = null;
  let tries = 0;
  let running = false;

  const p = {
    /** true once the relay answered for a profile (false: no relay, no profile, or no database) */
    live: false,
    /** @type {Record<string, string>} friend id -> status */
    friends: {},
    /** @type {{ leader: string, members: { id: string, name: string, status: string }[] } | null} */
    party: null,
    /** open invites, newest first: { kind: 'room' | 'party', from: { id, name }, code?, at } */
    invites: /** @type {any[]} */ ([]),

    on(ev, cb) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(cb);
      return () => listeners.get(ev).delete(cb);
    },
    start() {
      if (running) return;
      running = true;
      tries = 0;
      open();
    },
    stop() {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
      close();
      p.live = false;
      p.friends = {};
      p.party = null;
      p.invites = [];
      changed();
    },
    /** the friend list changed (added, accepted, removed): the relay reads it again */
    refresh() { return raw({ t: 'friends' }); },
    statusOf(id) { return p.friends[id] || 'offline'; },
    /** any state change (status, party, invites); returns an unsubscribe function */
    onChange(cb) { return p.on('change', cb); },
    partyInvite(id) { return raw({ t: 'party-invite', to: String(id) }); },
    joinParty(leader) {
      p.invites = p.invites.filter((i) => !(i.kind === 'party' && i.from.id === leader));
      changed();
      return raw({ t: 'party-join', leader: String(leader) });
    },
    leaveParty() { return raw({ t: 'party-leave' }); },
    dismiss(inv) {
      p.invites = p.invites.filter((i) => i !== inv);
      changed();
    },
    /** in a party and not its leader: the leader starts the races */
    get follower() { return !!(p.party && me && p.party.leader !== me); },
  };

  let me = null;

  function emit(ev, data) {
    for (const cb of [...(listeners.get(ev) || [])]) {
      try { cb(data); } catch (err) { console.error(`[presence] '${ev}' listener failed`, err); }
    }
  }
  function changed() {
    if (opts.onChange) opts.onChange();
    emit('change');
  }
  function raw(o) {
    if (!ws || ws.readyState !== 1) return false;
    try { ws.send(JSON.stringify(o)); return true; } catch { return false; }
  }
  function close() {
    const s = ws;
    ws = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = null;
    s.onerror = () => {};
    try { s.close(1000); } catch {}
  }
  function retry() {
    if (!running || timer) return;
    const wait = RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)];
    timer = setTimeout(() => { timer = null; open(); }, wait);
  }
  function open() {
    close();
    const token = opts.getToken && opts.getToken();
    const WS = opts.WebSocketImpl || globalThis.WebSocket;
    const base = resolveUrls(opts.url).ws;
    if (!running || !token || !WS || !base) return;
    let s;
    try { s = new WS(`${base}?presence=1`); } catch { retry(); return; }
    ws = s;
    s.onopen = () => raw({ t: 'hello', auth: token });
    s.onerror = () => {};
    s.onclose = () => {
      if (ws !== s) return;
      ws = null;
      p.live = false;
      changed();
      retry();
    };
    s.onmessage = (ev) => {
      if (ws !== s || typeof ev.data !== 'string') return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      tries = 0;
      switch (m.t) {
        case 'presence':
          if (m.off) { p.live = false; p.friends = {}; changed(); return; }
          p.live = true;
          p.friends = m.full || !Object.keys(p.friends).length ? { ...(m.friends || {}) } : { ...p.friends, ...(m.friends || {}) };
          changed();
          return;
        case 'invite':
        case 'party-invite': {
          if (!m.from || typeof m.from.id !== 'string') return;
          const kind = m.t === 'invite' ? 'room' : 'party';
          const now = Date.now();
          p.invites = [{ kind, from: { id: m.from.id, name: String(m.from.name || 'A friend').slice(0, 24) }, code: m.code, at: now },
            ...p.invites.filter((i) => now - i.at < KEEP_INVITES && !(i.kind === kind && i.from.id === m.from.id))].slice(0, 6);
          changed();
          emit(m.t, p.invites[0]);
          return;
        }
        case 'party':
          p.party = m.party && Array.isArray(m.party.members) ? m.party : null;
          changed();
          return;
        case 'party-go':
          if (typeof m.code === 'string') emit('party-go', { code: m.code, mode: m.mode });
          return;
        case 'party-error':
          emit('party-error', { message: String(m.message || 'Party error') });
          return;
        default:
      }
    };
  }

  /** the player's own id, to tell a leader from a follower */
  p.setMe = (id) => { me = id || null; };
  return p;
}
