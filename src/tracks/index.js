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
import { ARENA_DEFS } from './arenas.js';

const DEFS = [garden, kitchen, snow, toyshop, bedroom, beach, desert, blocky, galaxy, forest];

/** The centre line as an SVG path in a 100 x 100 box (x right, z down, like the race minimap), plus the start point. */
function outlineOf(line) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < line.N; i++) {
    x0 = Math.min(x0, line.px[i]); x1 = Math.max(x1, line.px[i]);
    z0 = Math.min(z0, line.pz[i]); z1 = Math.max(z1, line.pz[i]);
  }
  const s = 88 / Math.max(x1 - x0, z1 - z0, 1e-3);
  const ox = 50 - ((x0 + x1) / 2) * s, oz = 50 - ((z0 + z1) / 2) * s;
  const pt = (i) => [+(line.px[i] * s + ox).toFixed(1), +(line.pz[i] * s + oz).toFixed(1)];
  const step = Math.max(1, Math.floor(line.N / 96));
  const pts = [];
  for (let i = 0; i < line.N; i += step) pts.push(pt(i).join(' '));
  return { outline: 'M' + pts.join('L') + 'Z', outlineStart: pt(0) };
}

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
    ...outlineOf(line), // little map on the track-select screen
  };
};

/** Track catalogue for menus (single race, championship, time trial, multiplayer). */
export const TRACKS = DEFS.map(meta);

/** Battery battle arenas: closed floors with no laps. Not in TRACKS, so no other mode offers them. */
export const ARENAS = ARENA_DEFS.map(meta);
export const isArena = (id) => ARENA_DEFS.some((d) => d.id === id);

/** Build a fresh Track (see CONTRACT.md). Unknown ids fall back to the first track. */
export function buildTrack(id) {
  const def = DEFS.find((d) => d.id === id) || ARENA_DEFS.find((d) => d.id === id) || DEFS[0];
  return createTrack(def);
}
