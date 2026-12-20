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

/**
 * `quick`: a public room (Quick race / Ranked), written only by the relay: `startsIn` ms until its race starts (null
 * while one runs), `seats` humans it takes. `stopped`: bumped by the relay when a public room's host left mid-race.
 * `vote`: the host's track vote, `{ n, options: trackId[3], counts: { trackId: n }, go }`.
 */
export type RoomState = Record<string, unknown> & {
  locked?: boolean;
  quick?: { mode: QuickMode; startsIn: number | null; seats: number };
  stopped?: number;
  vote?: { n: number; options: string[]; counts: Record<string, number>; go: boolean };
};

export type QuickMode = 'casual' | 'ranked';
/** a friend as presence shows them */
export type FriendStatus = 'offline' | 'online' | 'lobby' | 'racing';
export interface PartyInfo { leader: string; members: { id: string; name: string; status: FriendStatus }[] }

// client -> server
export type ClientFrame =
  /** auth: the player's online token; the relay checks it and saves the player's races (never passed on) */
  | { t: 'host'; name?: string; meta?: Record<string, unknown>; auth?: string }
  | { t: 'join'; code: string; name?: string; meta?: Record<string, unknown>; auth?: string }
  | { t: 'meta'; patch: Record<string, unknown> }
  /** host only; `locked: true` means a race is running (joins are still taken: the game makes newcomers spectators) */
  | { t: 'room'; patch: RoomState }
  /** to everyone else, or only to peer `to` */
  | { t: 'msg'; type: string; data?: unknown; to?: string }
  /** host only */
  | { t: 'kick'; id: string }
  /** host only, once per locked race: the final standings for the match history (relays without a database ignore it) */
  | { t: 'result'; trackId: string; laps: number; difficulty: number; entries: ResultEntry[] }
  | { t: 'ping'; n: number }
  | { t: 'leave' }
  /** Quick race: the oldest open public room of `mode` with a seat, or a new one (you are its host) */
  | { t: 'quick'; name?: string; meta?: Record<string, unknown>; auth?: string; mode?: QuickMode }
  /** from a room socket: ask friend `to` into this room */
  | { t: 'invite'; to: string }
  // a presence socket (never in a room; needs a profile)
  | { t: 'hello'; auth: string }
  | { t: 'friends' }
  | { t: 'party-invite'; to: string }
  | { t: 'party-join'; leader: string }
  | { t: 'party-leave' };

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
  /** the race was saved to the match history: what it paid this player */
  | { t: 'reward'; matchId: number; drops: number; balance: number; career?: CareerNews | null; rank?: RankChange | null }
  /** room closed / kicked; the socket is closed right after */
  | { t: 'closed'; reason: string }
  /** the answer to 'invite': ok when the friend is online and got it */
  | { t: 'invited'; to: string; ok: boolean }
  // presence sockets
  /** full: the whole list (else only changes); off: no profile behind the token, or no database */
  | { t: 'presence'; friends: Record<string, FriendStatus>; full?: boolean; off?: boolean }
  | { t: 'invite'; from: { id: string; name: string }; code: RoomCode }
  | { t: 'party-invite'; from: { id: string; name: string } }
  | { t: 'party'; party: PartyInfo | null }
  /** the leader took the party into a public room: join `code` */
  | { t: 'party-go'; code: RoomCode; mode: QuickMode }
  | { t: 'party-error'; message: string };

/** One car in a `result` frame, in finishing order. Times in ms. */
export interface ResultEntry {
  netId: string | null;
  name: string;
  carId: string;
  kind: 'human' | 'bot';
  finished: boolean;
  estimated: boolean;
  finishMs: number | null;
  bestLapMs: number | null;
  lapsDone: number;
}

/** What a race changed in a player's career (server/api.js careerNews, src/online/career.js). */
export interface CareerNews {
  xp: number; total: number; level: number; levelBefore: number; into: number; need: number;
  unlocks: { id: string; kind: string; name: string }[];
  challenges: { id: string; text: string; xp: number; drops: number }[];
  streak: { days: number; bonus: boolean } | null;
}
/** A Ranked race's rating change for one player. */
export interface RankChange {
  rating: number; delta: number; games: number; tier: string | null; tierBefore: string | null; placementsLeft: number;
}
