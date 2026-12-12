// Toyz Race — race module public API (see CONTRACT.md).
import { Car, AIDriver, CARS, resolveCarCollisions } from '../cars/index.js';
import { RaceCore } from './race-core.js';

export { ITEMS } from './items.js';

export class Race extends RaceCore {
  /**
   * new Race({ scene, track, playerCarId, playerName, laps, opponents, difficulty, mode })
   *   mode: 'race' | 'timetrial' | 'elimination' | 'stunt' (CONTRACT-FEEL.md §3; a network race is always 'race').
   *   playerColor / playerAccent (0xRRGGBB): paint for the player's car.   stuntTime (s, default 120): length of a stunt session.
   *   elimGrace / elimEvery (s): elimination schedule (defaults: 20 s, then one car out every ~20 s).
   * race.update(dt, { throttle, steer, handbrake, fire, special }) — `special` (edge-detected) spends the full style meter.
   * race.clock (race time in s, the host's clock on a client), race.prewarm() (detached group to compile shaders), race.leader().
   * New events: 'driftTier' (car, tier)  'driftBoost' (car, tier)  'draft' (car, 'on' | 'sling')  'startBoost' (car, 2 | 1 | 0)
   *   'stunt' (car, { name, points, combo, total, kind })  'meterFull' (car)  'special' (car, power)  'hoop' (car, index)
   *   'hazard' (car, kind)  'rescue' (car)  'shortcut' (car)  'elimWarn' (seconds)  'eliminated' (car, position)
   *   'pickup' (car, item, level)  'fire' (car, item, level)
   * Optional extras: { random, autopilot, playerGridSlot, deps } — `deps` overrides the cars module (tests).
   * Multiplayer (CONTRACT-NET.md §2): net: { role: 'host', localId, remotes: [{ id, name, carId }] }
   *                                   net: { role: 'client', localId, roster }  — roster from the host's getRoster().
   *   race.getRoster(), race.on('net', (msg, toId) => …), race.netReceive(msg, fromId), race.dropRemote(netId), race.netRole
   * @param {import('../types/contracts.js').RaceOptions} opts
   */
  constructor(opts) {
    super(opts, { Car, AIDriver, CARS, resolveCarCollisions, ...(opts && opts.deps) });
  }
}
