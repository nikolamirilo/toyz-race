// Signature powers — one per car, spent from the style meter (docs/CONTRACT-FEEL.md section 4.2).
// STUB: the interface only. The items module replaces the bodies.
import * as THREE from 'three';

export const POWERS = Object.create(null);

const NONE = { id: 'none', name: 'Power', icon: '★', description: '' };

/** the signature power of a car model */
export function powerFor(carId) {
  return POWERS[carId] || NONE;
}

export class Powers {
  constructor(race) {
    this.race = race;
  }

  /** spend the full meter: start that car's power. Returns true if it started. */
  use(st) { return false; } // eslint-disable-line no-unused-vars

  update(dt, time) {} // eslint-disable-line no-unused-vars

  /** is this a sensible moment for an AI driver to use its power? */
  aiWants(st) { return false; } // eslint-disable-line no-unused-vars

  /** one small instance of every material / texture the powers can show (not attached to anything) */
  warmGroup() { return new THREE.Group(); }

  dispose() {}
}
