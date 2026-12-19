// Toyz Race — tracks module. See CONTRACT.md.
import { buildCenterline, createTrack } from './builder.js';

export { SURFACES } from './builder.js';
import { garden } from './garden.js';
import { kitchen } from './kitchen.js';
import { toyshop } from './toyshop.js';
import { beach } from './beach.js';
import { snow } from './snow.js';
import { bedroom } from './bedroom.js';
import { desert } from './desert.js';
import { blocky } from './blocky.js';
import { galaxy } from './galaxy.js';
import { forest } from './forest.js';

const DEFS = [garden, kitchen, snow, toyshop, bedroom, beach, desert, blocky, galaxy, forest];

const meta = (d) => {
  const line = buildCenterline(d);
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    difficulty: d.difficulty,
    defaultLaps: d.defaultLaps,
    lengthLabel: `${Math.round(line.L)} m`,
    features: (d.features || []).slice(), // short labels for the track-select screen
  };
};

/** Track catalogue for menus (single race, championship, time trial, multiplayer). */
export const TRACKS = DEFS.map(meta);

/** Build a fresh Track (see CONTRACT.md). Unknown ids fall back to the first track. */
export function buildTrack(id) {
  const def = DEFS.find((d) => d.id === id) || DEFS[0];
  return createTrack(def);
}
