// Toyz Race — multiplayer relay wire protocol (JSON text frames over one WebSocket).
// Spoken by src/net/index.js (client), server/relay.js (LAN relay) and cloud/src/worker.js (hosted relay).
// The relay never interprets game messages: `msg.data` is opaque to it.

export type RoomCode = string; // 4 letters from CODE_ALPHABET (no I / O)

export interface PeerInfo {
  id: string;
  name: string;
  isHost: boolean;
  meta: Record<string, unknown>;
}

export type RoomState = Record<string, unknown> & { locked?: boolean };

// client -> server
export type ClientFrame =
  | { t: 'host'; name?: string; meta?: Record<string, unknown> }
  | { t: 'join'; code: string; name?: string; meta?: Record<string, unknown> }
  | { t: 'meta'; patch: Record<string, unknown> }
  /** host only; `locked: true` means a race is running (joins are still taken: the game makes newcomers spectators) */
  | { t: 'room'; patch: RoomState }
  /** to everyone else, or only to peer `to` */
  | { t: 'msg'; type: string; data?: unknown; to?: string }
  /** host only */
  | { t: 'kick'; id: string }
  | { t: 'ping'; n: number }
  | { t: 'leave' };

/** 'locked' is only sent by relays older than spectator mode, which refused joins during a race */
export type JoinErrorCode = 'unknown' | 'full' | 'locked' | 'bad';

// server -> client
export type ServerFrame =
  | { t: 'welcome'; id: string; code: RoomCode; isHost: boolean; peers: PeerInfo[]; room: RoomState }
  /** host / join failed; the socket is closed right after */
  | { t: 'error'; code: JoinErrorCode; message: string }
  /** host first, join order */
  | { t: 'peers'; peers: PeerInfo[] }
  | { t: 'room'; room: RoomState }
  | { t: 'msg'; type: string; data?: unknown; from: string }
  | { t: 'pong'; n: number }
  /** room closed / kicked; the socket is closed right after */
  | { t: 'closed'; reason: string };
