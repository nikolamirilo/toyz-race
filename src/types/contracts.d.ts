// Toyz Race — module contracts as types. These mirror docs/CONTRACT.md, docs/CONTRACT-FEEL.md and
// docs/CONTRACT-NET.md; when a contract changes, change it here too and `npm run typecheck` shows every caller
// that no longer fits. JavaScript modules use them through JSDoc, e.g.
//   /** @param {import('../types/contracts.js').RaceOptions} opts */

import type { Scene, Object3D } from 'three';

// ---------------------------------------------------------------- input

/** What drives one car for one simulation step (keyboard, gamepad, touch, or an AI). */
export interface CarControls {
  /** -1 (full brake / reverse) .. 1 (full gas) */
  throttle: number;
  /** -1 .. 1, +1 = left (keyboard convention) */
  steer: number;
  handbrake: boolean;
  /** use the held item; edge-detected by the race */
  fire?: boolean;
  /** spend a full style meter on the car's signature power; edge-detected */
  special?: boolean;
}

// ---------------------------------------------------------------- race

export type RaceMode = 'race' | 'timetrial' | 'elimination' | 'stunt' | 'battle';
export type RaceState = 'countdown' | 'racing' | 'finished';
/** 0 Easy .. 5 Extreme */
export type Difficulty = 0 | 1 | 2 | 3 | 4 | 5;

/** Options of `new Race(opts)` (CONTRACT.md, CONTRACT-FEEL.md §3, CONTRACT-NET.md §2). */
export interface RaceOptions {
  scene: Scene;
  /** a built track (src/tracks) */
  track: any;
  playerCarId: string;
  playerName?: string;
  /** default 3 */
  laps?: number;
  /** number of other cars in total (remote humans first, then bots) */
  opponents?: number;
  difficulty?: number;
  /** a network race is always 'race' */
  mode?: RaceMode;
  /** paint for the player's car, 0xRRGGBB or '#rrggbb' */
  playerColor?: number | string;
  playerAccent?: number | string;
  /** garage build of the player's car (src/cars/tuning.js): parts, power and paint; null or absent for a stock car */
  playerBuild?: CarBuild | null;
  /** length of a stunt session in s (default 120) */
  stuntTime?: number;
  /** elimination schedule: first knock-out after `elimGrace` s, then one every `elimEvery` s (defaults 20 / ~20) */
  elimGrace?: number;
  elimEvery?: number;
  /** false: no pickup crates */
  items?: boolean;
  /** rng in [0, 1) (tests make races repeatable with a seeded one) */
  random?: () => number;
  /** the AI drives the player's car from the start (attract mode) */
  autopilot?: boolean;
  /** the weekly event's twist, single player only: 'overcharge' (meter x2), 'double' (level-2 items), 'rockets' (attack items only) */
  twist?: 'overcharge' | 'double' | 'rockets' | string;
  /** default: the last occupied slot; 0 in time trial */
  playerGridSlot?: number;
  /** multiplayer, see NetHostConfig / NetClientConfig */
  net?: NetRaceConfig | null;
  /** overrides of the cars module (tests) */
  deps?: Partial<RaceDeps>;
  /** bot names to use first, in order (a cup keeps its bots from race to race); the rest come from the shuffled list */
  botNames?: string[];
  /**
   * split screen (docs/SPLIT-SCREEN.md): the people at this screen, seat 0 first (seat 0 is also playerCarId /
   * playerName). update() then takes one CarControls per seat. Ignored in a network race and in modes but 'race'.
   */
  seats?: Array<{ name: string; carId: string }>;
}

/** What the race needs from the cars module (src/cars/index.js). */
export interface RaceDeps {
  Car: any;
  AIDriver: any;
  CARS: any[];
  resolveCarCollisions: (cars: any[], ...rest: any[]) => any;
}

/** One line of `race.standings()` (RaceCore#_standingEntry). */
export interface StandingsEntry {
  car: any;
  name: string;
  /** the car model's display name */
  carName: string;
  /** 1-based */
  position: number;
  finished: boolean;
  /** race time in s at the line, or null while still racing */
  finishTime: number | null;
  /** true when finishTime is an estimate (the race ended before this car finished) */
  estimated: boolean;
  bestLap: number | null;
  lapsDone: number;
  /** the local player */
  isPlayer: boolean;
  /** any human driver, local or remote (multiplayer) */
  isHuman: boolean;
  /** grid index of the car in race.cars */
  index: number;
  /** elimination mode / Battery battle: knocked out */
  eliminated: boolean;
  /** Battery battle: the batteries the car had left and the hits it landed (null in every other mode) */
  batteries?: number | null;
  zaps?: number | null;
  /** stunt mode: the style total, else null */
  score: number | null;
}

// ---------------------------------------------------------------- multiplayer: race sync (CONTRACT-NET.md §2)

export interface RemotePlayer {
  id: string;
  name: string;
  carId: string;
  /** that player's garage build, or null for a stock car */
  build?: CarBuild | null;
}

/** A garage build (src/cars/tuning.js `cleanBuild`). */
export interface CarBuild {
  engine: string;
  boost: string;
  spoiler: string;
  wheels: string;
  /** 'own' or the id of the car whose signature power is used */
  power: string;
  paint: { color: string; accent: string; finish: string } | null;
}

export interface NetHostConfig {
  role: 'host';
  localId: string;
  /** remote humans; they take the first `remotes.length` of the `opponents` slots */
  remotes: RemotePlayer[];
}

export interface NetClientConfig {
  role: 'client';
  localId: string;
  /** verbatim from the host's `race.getRoster()` */
  roster: RosterEntry[];
}

export type NetRaceConfig = NetHostConfig | NetClientConfig;

/** `race.getRoster()`: the grid, in grid order. */
export interface RosterEntry {
  index: number;
  name: string;
  carId: string;
  kind: 'human' | 'bot';
  netId: string | null;
  color: string;
  slot: number;
  /** the car's garage build, or null for a stock car */
  build?: CarBuild | null;
}

// ---------------------------------------------------------------- multiplayer: transport (CONTRACT-NET.md §1)

/** A member of a room, yourself included. */
export interface Peer {
  id: string;
  name: string;
  isHost: boolean;
  meta: Record<string, unknown>;
}

export interface NetEvents {
  peers: (peers: Peer[]) => void;
  room: (room: Record<string, unknown>) => void;
  message: (type: string, data: unknown, fromId: string) => void;
  close: (info: { reason: string }) => void;
  ping: (ms: number) => void;
}

/** `createNet()` in src/net/index.js. */
export interface Net {
  host(opts: { name: string; meta?: Record<string, unknown> }): Promise<{ code: string }>;
  /** rejects with Error(message): unknown room, full, locked */
  join(code: string, opts: { name: string; meta?: Record<string, unknown> }): Promise<{ code: string }>;
  leave(): void;
  readonly connected: boolean;
  readonly isHost: boolean;
  readonly id: string | null;
  readonly code: string | null;
  /** host first, join order, yourself included */
  readonly peers: Peer[];
  readonly room: Record<string, unknown>;
  setMeta(patch: Record<string, unknown>): void;
  /** host only */
  setRoomState(patch: Record<string, unknown>): void;
  /** to everyone else, or to one peer */
  send(type: string, data: unknown, toId?: string): void;
  on<K extends keyof NetEvents>(event: K, cb: NetEvents[K]): void;
  off<K extends keyof NetEvents>(event: K, cb: NetEvents[K]): void;
  /** e.g. ["http://192.168.1.20:5173/?join=ABCD"] */
  joinUrls(): Promise<string[]>;
}

/** Anything that can be parked in the scene for shader warm-up (gfx.warm). */
export type WarmGroup = Object3D;
