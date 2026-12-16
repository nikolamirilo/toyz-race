// Toyz Race — car upgrades: the parts catalogue, what each part does to the car, and what it costs in oil drops.
//
// A "build" is what is fitted to one car:
//   { engine, boost, spoiler, wheels, power, paint }
// `engine`, `boost`, `spoiler`, `wheels` are part ids from PARTS. `power` is the id of the car whose signature power
// this car uses ('own': its own). `paint` is null (the car keeps the paint job chosen on the car screen) or a custom
// paint { color, accent, finish }.
//
// tunedDef(def, build) gives the car definition the physics runs on: the same numbers as in defs.js, changed by the
// fitted parts. Car reads everything from its def, so a tuned car needs no other change in the simulation.
//
// Plain data and arithmetic, no three.js and no DOM: the leaderboard server imports this file to price parts, to
// check that a player owns what is fitted, and to know how fast a tuned car can go (server/lapcheck.js).

import { CARS } from './defs.js';

export const SLOTS = /** @type {const} */ (['engine', 'boost', 'spoiler', 'wheels']);
export const FINISH_IDS = ['gloss', 'metallic', 'pearl', 'satin', 'matte'];
export const FINISH_NAMES = { gloss: 'Gloss', metallic: 'Metallic', pearl: 'Pearl', satin: 'Satin', matte: 'Matte' };

/** Unlocking the paint shop for one car. After that every colour and finish is free. */
export const PAINT_PRICE = 80;
/** Fitting another car's signature power, per power and car. */
export const POWER_PRICE = 300;
/** The powers a car can use: its own, or the signature power of any car in the roster (by car id). */
export const POWER_IDS = ['own', ...CARS.map((c) => c.id)];

/**
 * The parts, per slot, cheapest first. The first of each slot is what the car ships with (free, always owned).
 * `fx`: factors on the car's physics numbers (topSpeed, acceleration, gripFactor, turnRate, mass), plus `boostPower`,
 * a factor on what a boost adds (pads, drift boosts, boost items). `needs`: the part that has to be owned first.
 */
export const PARTS = {
  engine: [
    { id: 'stock', name: 'Stock', price: 0, text: 'The engine the car came with.', fx: {} },
    { id: 'stage1', name: 'Stage 1', price: 100, text: 'Intake and exhaust.', fx: { topSpeed: 1.02, acceleration: 1.05 } },
    { id: 'stage2', name: 'Stage 2', price: 250, text: 'Bigger pistons, hotter cam.', needs: 'stage1', fx: { topSpeed: 1.04, acceleration: 1.1 } },
    { id: 'stage3', name: 'Stage 3', price: 600, text: 'A full race engine.', needs: 'stage2', fx: { topSpeed: 1.06, acceleration: 1.15 } },
  ],
  boost: [
    { id: 'none', name: 'None', price: 0, text: 'No extra kick.', fx: {} },
    { id: 'turbo', name: 'Turbo', price: 200, text: 'Pulls harder all the time, a little more from every boost.', fx: { acceleration: 1.06, boostPower: 1.1 } },
    { id: 'nitro', name: 'Nitro', price: 450, text: 'Every boost hits much harder.', fx: { acceleration: 1.03, boostPower: 1.3 } },
  ],
  spoiler: [
    { id: 'none', name: 'None', price: 0, text: 'Nothing on the tail.', fx: {} },
    { id: 'lip', name: 'Lip', price: 60, text: 'A small lip. A little more grip.', fx: { gripFactor: 1.04 } },
    { id: 'wing', name: 'Street wing', price: 150, text: 'More grip, a touch less top speed.', fx: { gripFactor: 1.08, topSpeed: 0.99 } },
    { id: 'gt', name: 'GT wing', price: 350, text: 'Glued to the road. Costs some top speed.', fx: { gripFactor: 1.12, turnRate: 1.03, topSpeed: 0.985 } },
  ],
  wheels: [
    { id: 'stock', name: 'Stock', price: 0, text: 'The wheels the car came with.', fx: {} },
    { id: 'sport', name: 'Sport', price: 80, text: 'Light rims. Turns in quicker.', fx: { turnRate: 1.05, gripFactor: 1.02 } },
    { id: 'chunky', name: 'Chunky', price: 200, text: 'Big knobbly tyres. Heavier, harder to shove.', fx: { mass: 1.15, gripFactor: 1.03, acceleration: 0.98 } },
    { id: 'slick', name: 'Slicks', price: 250, text: 'Wide racing tyres. The most grip.', fx: { gripFactor: 1.07, acceleration: 1.02 } },
  ],
};
export const SLOT_NAMES = { engine: 'Engine', boost: 'Turbo / nitro', spoiler: 'Spoiler', wheels: 'Wheels', power: 'Power', paint: 'Paint' };

/** Colours offered in the paint shop. Any `#rrggbb` is accepted in a build; this list is only what the screen shows. */
export const PAINT_COLORS = [
  { hex: '#f5f6fa', name: 'White' }, { hex: '#c8d0dc', name: 'Silver' }, { hex: '#57606f', name: 'Grey' }, { hex: '#1e1e24', name: 'Black' },
  { hex: '#e63946', name: 'Red' }, { hex: '#ff7b1c', name: 'Orange' }, { hex: '#ffd23f', name: 'Yellow' }, { hex: '#a3de1a', name: 'Lime' },
  { hex: '#218c5a', name: 'Green' }, { hex: '#12b5cb', name: 'Teal' }, { hex: '#22e6ff', name: 'Cyan' }, { hex: '#2f6fed', name: 'Blue' },
  { hex: '#1d2a5c', name: 'Navy' }, { hex: '#7a3ff2', name: 'Purple' }, { hex: '#ff6fb5', name: 'Pink' }, { hex: '#5b1f4a', name: 'Plum' },
  { hex: '#8d5524', name: 'Brown' }, { hex: '#e8d3a8', name: 'Sand' },
];

const HEX = /^#[0-9a-f]{6}$/;
const partOf = (slot, id) => PARTS[slot].find((p) => p.id === id) || null;
/** The part with this id, or null. */
export const getPart = (slot, id) => (Object.hasOwn(PARTS, slot) ? partOf(slot, id) : null);
/** The stock part of a slot. */
export const stockPart = (slot) => PARTS[slot][0];

/** A custom paint from anything: `{ color, accent, finish }` with valid values, or null. */
export function cleanPaint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const color = String(raw.color || '').toLowerCase();
  const accent = String(raw.accent || '').toLowerCase();
  if (!HEX.test(color) || !HEX.test(accent)) return null;
  return { color, accent, finish: FINISH_IDS.includes(raw.finish) ? raw.finish : 'gloss' };
}

/**
 * A build from anything (a saved object, a network message): unknown parts become the stock part.
 * @returns {{ engine: string, boost: string, spoiler: string, wheels: string, power: string, paint: { color: string, accent: string, finish: string } | null }}
 */
export function cleanBuild(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = /** @type {any} */ ({});
  for (const slot of SLOTS) out[slot] = partOf(slot, r[slot]) ? r[slot] : PARTS[slot][0].id;
  out.power = POWER_IDS.includes(r.power) ? r.power : 'own';
  out.paint = cleanPaint(r.paint);
  return out;
}
/** The build for one car: a power that is the car's own is written 'own'. */
export const buildFor = (carId, raw) => { const b = cleanBuild(raw); if (b.power === carId) b.power = 'own'; return b; };
export const stockBuild = () => cleanBuild(null);
/** True when a part other than the stock one, or another car's power, is fitted (paint changes no number). */
export const isTuned = (build) => { const b = cleanBuild(build); return b.power !== 'own' || SLOTS.some((s) => b[s] !== PARTS[s][0].id); };
/** True for a build that changes nothing at all. */
export const isStock = (build) => !isTuned(build) && !cleanBuild(build).paint;
/** The build without what changes the car's numbers (Time Trial: lap times stay comparable): paint only. */
export const looksOnly = (build) => ({ ...stockBuild(), paint: cleanBuild(build).paint });

// ---------------------------------------------------------------------------------------------------- ownership
/** What a player has bought for one car. The stock parts and the car's own power are owned without being listed. */
export const emptyOwned = () => ({ engine: [], boost: [], spoiler: [], wheels: [], power: [], paint: false });
export function cleanOwned(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = /** @type {any} */ (emptyOwned());
  for (const slot of SLOTS) {
    const list = Array.isArray(r[slot]) ? r[slot] : [];
    out[slot] = PARTS[slot].slice(1).map((p) => p.id).filter((id) => list.includes(id));
  }
  const pw = Array.isArray(r.power) ? r.power : [];
  out.power = POWER_IDS.slice(1).filter((id) => pw.includes(id));
  out.paint = r.paint === true;
  return out;
}
/** `slot` is a part slot, or 'power' (`id`: a car id or 'own'). `carId`: the car it is for (its own power is free). */
export function ownsPart(owned, slot, id, carId) {
  if (slot === 'power') return id === 'own' || id === carId || (POWER_IDS.includes(id) && cleanOwned(owned).power.includes(id));
  if (!Object.hasOwn(PARTS, slot) || !partOf(slot, id)) return false;
  return id === PARTS[slot][0].id || cleanOwned(owned)[slot].includes(id);
}
/** The first thing fitted in `build` that `owned` does not cover: `{ slot, id }`, or null when all of it is owned. */
export function notOwned(owned, build, carId) {
  const b = buildFor(carId, build);
  const o = cleanOwned(owned);
  for (const slot of SLOTS) if (!ownsPart(o, slot, b[slot], carId)) return { slot, id: b[slot] };
  if (!ownsPart(o, 'power', b.power, carId)) return { slot: 'power', id: b.power };
  if (b.paint && !o.paint) return { slot: 'paint', id: 'custom' };
  return null;
}
/**
 * Can this be bought for car `carId`? `slot` is a part slot, 'power' (`id`: a car id) or 'paint' (the car's paint
 * shop; `id` is ignored then).
 * @returns {{ ok: true, price: number } | { ok: false, reason: 'unknown' | 'owned' | 'needs', needs?: string }}
 */
export function buyCheck(owned, slot, id, carId) {
  const o = cleanOwned(owned);
  if (slot === 'paint') return o.paint ? { ok: false, reason: 'owned' } : { ok: true, price: PAINT_PRICE };
  if (slot === 'power') {
    if (!POWER_IDS.includes(id) || id === 'own') return { ok: false, reason: 'unknown' };
    return ownsPart(o, 'power', id, carId) ? { ok: false, reason: 'owned' } : { ok: true, price: POWER_PRICE };
  }
  const part = getPart(slot, id);
  if (!part) return { ok: false, reason: 'unknown' };
  if (ownsPart(o, slot, id)) return { ok: false, reason: 'owned' };
  if (part.needs && !ownsPart(o, slot, part.needs)) return { ok: false, reason: 'needs', needs: part.needs };
  return { ok: true, price: part.price };
}
/** `owned` with one more thing in it (a new object). */
export function withBought(owned, slot, id) {
  const o = cleanOwned(owned);
  if (slot === 'paint') o.paint = true;
  else if (slot === 'power') { if (POWER_IDS.includes(id) && id !== 'own' && !o.power.includes(id)) o.power = POWER_IDS.slice(1).filter((x) => x === id || o.power.includes(x)); }
  else if (Object.hasOwn(PARTS, slot) && partOf(slot, id) && !o[slot].includes(id) && id !== PARTS[slot][0].id) o[slot] = PARTS[slot].slice(1).map((p) => p.id).filter((x) => x === id || o[slot].includes(x));
  return o;
}

// ---------------------------------------------------------------------------------------------------- the numbers
const PHYSICS = ['topSpeed', 'acceleration', 'gripFactor', 'turnRate', 'mass'];
// how much of a physics number is one step of a 1..10 stat bar (the spread of the 16 cars in defs.js)
/** @type {Record<string, [string, number]>} */
const BAR = { speed: ['topSpeed', 1.5], accel: ['acceleration', 2], grip: ['gripFactor', 0.0625], weight: ['mass', 0.1375] };

/** Every factor of a build multiplied out: `{ topSpeed, acceleration, gripFactor, turnRate, mass, boostPower }`. */
export function buildFactors(build) {
  const b = cleanBuild(build);
  const f = { topSpeed: 1, acceleration: 1, gripFactor: 1, turnRate: 1, mass: 1, boostPower: 1 };
  for (const slot of SLOTS) {
    const fx = partOf(slot, b[slot]).fx;
    for (const k of Object.keys(fx)) f[k] *= fx[k];
  }
  return f;
}

const cache = new WeakMap(); // def -> Map(build key -> tuned def)
const keyOf = (b) => SLOTS.map((s) => b[s]).concat(b.power).join('|');

/**
 * The car definition with a build's parts applied. Returns `def` itself for a build without parts. The result also
 * carries `boostPower` (1 without a part that changes it), `powerCar` (the car whose signature power it uses),
 * `stats` (the 1..10 bars for the changed numbers, one decimal) and `stock` (the untouched definition).
 */
export function tunedDef(def, build) {
  const b = buildFor(def.id, build);
  if (!isTuned(b)) return def;
  let byKey = cache.get(def);
  if (!byKey) cache.set(def, byKey = new Map());
  const key = keyOf(b);
  if (byKey.has(key)) return byKey.get(key);
  const f = buildFactors(b);
  const out = { ...def, stock: def, boostPower: +f.boostPower.toFixed(4), powerCar: b.power === 'own' ? def.id : b.power };
  for (const k of PHYSICS) out[k] = +(def[k] * f[k]).toFixed(4);
  out.stats = tunedStats(def, out);
  byKey.set(key, out);
  return out;
}

/** The stat bars of a tuned definition: the stock bar moved by how far the physics number moved. */
function tunedStats(def, tuned) {
  const stats = { ...def.stats };
  for (const [bar, [k, step]] of Object.entries(BAR)) {
    const v = Number(def.stats ? def.stats[bar] : 5) + (Number(tuned[k]) - Number(def[k])) / step;
    stats[bar] = Math.round(Math.max(1, Math.min(10, v)) * 10) / 10;
  }
  return stats;
}

/** What one part would change on the stat bars, as text for the shop: "+1.4 speed, +1.7 accel". */
export function partEffect(def, slot, id) {
  const part = getPart(slot, id);
  if (!part) return '';
  const out = [];
  const fx = part.fx;
  for (const [bar, [k, step]] of Object.entries(BAR)) {
    if (!fx[k]) continue;
    const d = (Number(def[k]) * fx[k] - Number(def[k])) / step;
    if (Math.abs(d) >= 0.05) out.push((d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' ' + bar);
  }
  if (fx.turnRate) out.push('+' + Math.round((fx.turnRate - 1) * 100) + '% steering');
  if (fx.boostPower) out.push('+' + Math.round((fx.boostPower - 1) * 100) + '% boost');
  return out.join(', ');
}

/** Drops spent on everything in `owned`. */
export function ownedValue(owned) {
  const o = cleanOwned(owned);
  let sum = (o.paint ? PAINT_PRICE : 0) + o.power.length * POWER_PRICE;
  for (const slot of SLOTS) for (const id of o[slot]) sum += partOf(slot, id).price;
  return sum;
}
