// Toyz Race — dirt on the cars: mud, sand and soot build up over a race (surfaces, shortcuts, rain, hits) and stay
// on the player's car until it is washed in the garage.
//
// A see-through coat over the car's paint: the paint geometry again (shared, no copy) with a node material whose
// opacity is a noise mask that grows with the amount of dirt (mud clings low on the body first). Every coat shares
// ONE material: the amounts and the body's height range are per-object uniforms, read from the coat mesh when it is
// drawn, so all cars run the same shader and it is compiled once. A race gives every car its coat at the start
// (prepareDirt, hidden but warmed in the countdown): a car getting dirty mid-race then shows an object whose shader
// is already on the GPU, instead of building and compiling one on the spot (that was a freeze of up to a second when
// the rain dirtied the whole field at once). A clean car's coat stays hidden and costs nothing.
import * as THREE from 'three/webgpu';
import { uniform, positionLocal, mx_noise_float, vec3, float, smoothstep, clamp, mix } from 'three/tsl';

export const DIRT_KINDS = ['mud', 'sand', 'soot'];
const COLORS = { mud: new THREE.Color(0x4a3520), sand: new THREE.Color(0xc9a46a), soot: new THREE.Color(0x141214) };
const KEY = 'toyzrace.dirt.v1';

const clamp01 = (v) => (v > 1 ? 1 : v > 0 ? v : 0);

/** the dirt state of the coat mesh being drawn (its own, set in ensureCoat) */
const coatState = (object) => (object && object.userData && object.userData.dirtState) || null;

let COAT = null;
function coatMaterial() {
  if (COAT) return COAT;
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
  m.name = 'dirt-coat';
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  const per = (fn) => uniform(0).onObjectUpdate(({ object }) => { const s = coatState(object); return s ? fn(s) : 0; });
  const u = { mud: per((s) => s.mud), sand: per((s) => s.sand), soot: per((s) => s.soot) };
  const yMin = per((s) => s.yMin), ySpan = per((s) => s.ySpan);
  const p = positionLocal;
  const total = clamp(u.mud.add(u.sand).add(u.soot), 0, 1);
  // how low on the body: 1 at the sills, 0 at the roof (mud and sand gather low first)
  const low = float(1).sub(clamp(p.y.sub(yMin).div(ySpan), 0, 1));
  const grit = u.mud.add(u.sand).div(total.add(0.001));
  // the cars are about one unit long: blotches a hand wide, then grit and specks inside them
  const n = mx_noise_float(p.mul(7.5)).mul(0.5).add(0.5)
    .add(mx_noise_float(p.mul(21)).mul(0.2))
    .add(mx_noise_float(p.mul(55)).mul(0.1));
  // low on the body fills first; the roof only gets dirty on a very dirty car
  const reach = total.mul(0.62).add(low.mul(low).mul(total).mul(grit.mul(0.5).add(0.25)));
  // (no specks at all on a clean car: the coat is drawn clean once, in the warm-up)
  m.opacityNode = smoothstep(float(1).sub(reach), float(1.1).sub(reach), n).mul(0.94).mul(smoothstep(0.004, 0.02, total));
  const sum = total.add(0.001);
  const base = vec3(COLORS.mud.r, COLORS.mud.g, COLORS.mud.b).mul(u.mud)
    .add(vec3(COLORS.sand.r, COLORS.sand.g, COLORS.sand.b).mul(u.sand))
    .add(vec3(COLORS.soot.r, COLORS.soot.g, COLORS.soot.b).mul(u.soot)).div(sum);
  m.colorNode = mix(base.mul(0.75), base.mul(1.15), mx_noise_float(p.mul(5.3)).mul(0.5).add(0.5));
  return (COAT = m);
}

/** the dirt state of a car mesh (createCarMesh), created on first use */
function stateOf(group) {
  if (!group || !group.userData || group.userData.ghost) return null;
  let s = group.userData.dirt;
  if (!s) s = group.userData.dirt = { mud: 0, sand: 0, soot: 0, mesh: null, yMin: 0, ySpan: 1 };
  return s;
}

function ensureCoat(group, s) {
  if (s.mesh) return;
  const body = group.userData.body;
  const paint = body && body.getObjectByName('paint');
  if (!paint) return;
  const g = paint.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox;
  s.yMin = bb.min.y;
  s.ySpan = Math.max(0.2, bb.max.y - bb.min.y);
  const mesh = new THREE.Mesh(g, coatMaterial());
  mesh.name = 'dirt';
  mesh.renderOrder = 1;
  mesh.userData.noDispose = true; // the geometry belongs to the paint mesh, the material is shared
  mesh.userData.dirtState = s;
  mesh.userData.warm = true; // drawn once by the warm-up (core/graphics.js precompile) while hidden
  mesh.visible = false;
  body.add(mesh);
  s.mesh = mesh;
}

function sync(group, s) {
  const total = s.mud + s.sand + s.soot;
  if (total > 0.02) ensureCoat(group, s);
  if (!s.mesh) return;
  s.mesh.visible = total > 0.02;
}

/**
 * Gives a car its (hidden) coat now, so the shader is built and drawn in the warm-up before the race, not the moment
 * the car first gets dirty. Call for every car of a race before gfx.precompile().
 */
export function prepareDirt(group) {
  const s = stateOf(group);
  if (!s) return;
  ensureCoat(group, s);
  sync(group, s);
}

/** adds `amount` (0..1) of one kind of dirt to a car mesh; the three kinds together top out at 1 */
export function addDirt(group, kind, amount) {
  const s = stateOf(group);
  if (!s || !(amount > 0) || !DIRT_KINDS.includes(kind)) return;
  const room = 1 - (s.mud + s.sand + s.soot);
  if (room <= 0) {
    // full: the new kind slowly takes over from the others
    const take = Math.min(amount, 1 - s[kind]);
    for (const k of DIRT_KINDS) if (k !== kind) s[k] = Math.max(0, s[k] - take / 2);
    s[kind] = clamp01(s[kind] + take);
  } else s[kind] = clamp01(s[kind] + Math.min(room, amount));
  sync(group, s);
}

/** water (a puddle, rain on a clean stretch) rinses a little off */
export function rinseDirt(group, amount) {
  const s = group && group.userData && group.userData.dirt;
  if (!s || !(amount > 0)) return;
  for (const k of DIRT_KINDS) s[k] = Math.max(0, s[k] - amount * (k === 'soot' ? 0.3 : 1));
  sync(group, s);
}

export function getDirt(group) {
  const s = group && group.userData && group.userData.dirt;
  return s ? { mud: s.mud, sand: s.sand, soot: s.soot } : { mud: 0, sand: 0, soot: 0 };
}

export function setDirt(group, d) {
  const s = stateOf(group);
  if (!s) return;
  for (const k of DIRT_KINDS) s[k] = clamp01(d && +d[k] || 0);
  sync(group, s);
}

export const dirtAmount = (d) => (d ? clamp01((+d.mud || 0) + (+d.sand || 0) + (+d.soot || 0)) : 0);

// ---------------------------------------------------------------- saved dirt (the player's cars, per car id)
function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
export function savedDirt(carId) {
  const d = load()[carId];
  return d ? { mud: clamp01(+d.mud || 0), sand: clamp01(+d.sand || 0), soot: clamp01(+d.soot || 0) } : { mud: 0, sand: 0, soot: 0 };
}
export function saveDirt(carId, d) {
  const all = load();
  const r2 = (x) => Math.round(clamp01(+x || 0) * 100) / 100;
  if (dirtAmount(d) < 0.02) delete all[carId];
  else all[carId] = { mud: r2(d.mud), sand: r2(d.sand), soot: r2(d.soot) };
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* in memory only */ }
}
export const washCar = (carId) => saveDirt(carId, null);
