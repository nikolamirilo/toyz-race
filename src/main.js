import * as THREE from 'three';
import { TRACKS, ARENAS, isArena, buildTrack } from './tracks/index.js';
import * as carsModule from './cars/index.js';
import { CARS, createCarMesh, setCarDetail, setCarShadows, refreshCarMaterials } from './cars/index.js';
import { addDirt, rinseDirt, getDirt, setDirt, prepareDirt } from './cars/dirt.js';
import { createWheelBatch } from './cars/wheelbatch.js';
import { NITRO_COLORS } from './cars/car.js';
import { ITEMS, Race } from './race/index.js';
import { createUI } from './ui/index.js';
import { createAudio } from './audio/index.js';
import { createInput } from './core/input.ts';
import { GameCamera } from './core/camera.js';
import { createGraphics, createRenderer, backendName } from './core/graphics.js';
import { createNet } from './net/index.js';
import { MULTIPLAYER, ONLINE, APP_VERSION } from './flags.js';
import { createOnline } from './online/index.js';
import { createPresence } from './online/presence.js';
import { looksOnly } from './cars/tuning.js';
import { createNameTags } from './core/nametags.js';
import { setTextMirror } from './tracks/util.js';
import { boardIdOf } from './tracks/rules.js';
import { createConditions, rollCondition, CONDITIONS } from './core/conditions.js';
import { REACTIONS, reactionKey } from './ui/reactions.js';
import { initStage } from './core/stage.js';
import { device } from './core/device.js';
import { initPWA } from './pwa/register.js';
import { powerFor, colorOf, powerById } from './race/powers.js';
import { ITEM_COLOR } from './ui/gameIcons.js';
import { itemArtSvg, powerArtSvg } from './ui/itemArt.js';
import { createReplay } from './core/replay.js';
import { createPodium, PODIUM_SECONDS } from './core/podium.js';
import { createPhotoMode } from './ui/photo.js';
import { createShowroom } from './core/showroom.js';
import { createTutorial, TUTORIAL_RACE } from './core/tutorial.js';
import { createPerf } from './core/perf.js';
import { createFrameCap } from './core/framecap.js';
import { createSkidMarks } from './core/skidmarks.js';
import { createTrails, TRAIL_COLORS } from './core/trails.js';
import { createSpeedLines } from './core/speedfx.js';
import { createHaptics } from './core/haptics.js';
import { createGhosts } from './core/ghost.js';
import { createProgress } from './core/progress.js';
import { createCouchSession } from './couch/session.js';
import { createCouchOverlay } from './couch/overlay.js';
import { couchLayout, fovFor } from './couch/layout.js';
import { lookParts, eventOf } from './online/career.js';

const CHAMP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
const MAX_STEP = 1 / 60;
const DRIFT_TIERS = carsModule.DRIFT_TIERS || [0.6, 1.3, 2.2];
const TIER_COLORS = [TRAIL_COLORS.boost, TRAIL_COLORS.tier1, TRAIL_COLORS.tier2, TRAIL_COLORS.tier3];
/** camera kick for the player when they launch something (item id -> punch strength) */
const THROWN_KICK = { rocket: 0.55, firecracker: 0.45, spintwins: 0.4, boomerang: 0.3, tickbomb: 0.35 };
// every car shows its signature power on the select screen
for (const c of CARS) c.power = powerFor(c.id);
// 3D portraits for the car-select tiles (made when a tile first needs one)
// They use a short-lived WebGL renderer of their own (a synchronous read-back), so that module and three.js's
// WebGLRenderer live in a chunk of their own, fetched right after boot. Until it arrives a tile shows its SVG car.
let carThumbs = null;
for (const c of CARS) c.thumb = (color, accent, scale) => (carThumbs ? carThumbs.get(c.id, color, accent, scale) : null);
function loadCarThumbs() {
  import('./core/carthumbs.js').then((m) => { carThumbs = m.createCarThumbs(createCarMesh); }, () => {});
}

const stage = initStage();
initPWA(); // offline cache + background updates; the notices are part of the UI (src/pwa/PwaLayer.jsx)

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('game');
// WebGPU where available, WebGL 2 otherwise (see core/graphics.js). Nothing renders before `renderer.init()` resolves.
const renderer = createRenderer(canvas);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.2, 1500); // (near 0.2: more depth precision far away)
const gameCam = new GameCamera(camera);
const gfx = createGraphics(renderer, scene, camera);
// VITE_RELAY_URL: relay on another origin (e.g. game on Vercel, relay on Cloudflare); unset = this page's origin.
const net = MULTIPLAYER ? createNet({ url: import.meta.env.VITE_RELAY_URL || undefined }) : null;
const nameTags = createNameTags(scene);
// night and rain (looks only; phones and Low quality get the light version)
const conditions = createConditions(scene, { lite: () => stage.isTouch || !renderer.shadowMap.enabled });
const skids = createSkidMarks(scene);
const trails = createTrails(scene);
const speedLines = createSpeedLines(scene, camera);
// every car's wheels in a few instanced draw calls (see cars/wheelbatch.js)
const wheelBatch = createWheelBatch(scene);
const podium = createPodium(scene);
// each firework over the podium pops (a little quieter behind the results)
podium.onBurst = () => play('firework', { volume: game.podium && game.podium.intro ? 0.55 : 0.3 });
const showroom = createShowroom(scene);
const haptics = createHaptics();
const ghosts = createGhosts(scene);
const progress = createProgress({ cars: CARS, tracks: TRACKS });
// Player profile, lap uploads and leaderboards (docs/DATABASE.md); the API is /api on this page's origin.
const online = ONLINE ? createOnline({ version: APP_VERSION }) : null;
// friends' status, invites and the party: one more socket to the relay, open while there is a profile
const presence = ONLINE && MULTIPLAYER ? createPresence({ url: import.meta.env.VITE_RELAY_URL || undefined, getToken: () => online.authToken }) : null;
let basePixelRatio = 1;
// Adaptive resolution: drops the render scale when frames run long, probes back up when there is headroom.
const perf = createPerf({
  minScale: stage.isTouch || device.lean ? 0.6 : 0.68,
  apply(scale) {
    renderer.setPixelRatio(basePixelRatio * scale);
    gfx.resize();
  },
});
// Optional frame-rate limit (settings): draws on every n-th screen refresh so frame times stay even.
const frameCap = createFrameCap();
const mp = { active: false, settings: { trackId: TRACKS[0].id, laps: 8, difficulty: 1, bots: 7 }, peerIds: [], names: {}, chatAt: 0,
  // the vote for the next track: the host's tally (peer id -> track id), this player's pick, when a private room starts
  votes: {}, myVote: null, goAt: 0, hostId: null, stoppedSeen: 0, reactAt: 0, reactSeen: {},
  cupWon: null }; // cupWon: what the weekend cup that just ended won this player ({ place, trophy, xp, drops }), until the next one starts
const CHAT_MAX = 200; // characters per chat message

const input = createInput();
const audio = createAudio();
const controls = { throttle: 0, steer: 0, handbrake: false, fire: false, special: false };
// hit-stop and slow motion scale the simulation clock only (single player, "motion effects" setting on)
const timeFx = { hitStop: 0, slow: 0, slowLen: 1, slowScale: 1, scale: 1 };

// ---------------------------------------------------------------- state
const game = {
  state: 'menu', // menu | racing | paused | results
  watch: null, // Battery battle online: the car the camera rides with after the player's knock-out
  track: null,
  race: null,
  config: null,
  conditions: 'day', // day | night | rain (core/conditions.js)
  mirror: false, // mirror mode: the view flipped on screen and the steering swapped (applyMirror)
  boardId: null, // the track id for laps, records and ghosts ('garden', or 'garden-m' in mirror mode)
  championship: null, // { round, order: [trackId], points: Map(name -> {points,isPlayer}) }
  preview: { screen: 'title', carId: CARS[0].id, trackId: TRACKS[0].id },
  previewCar: null,
  previewCarId: null,
  previewLook: null,
  tutorial: null,
  podium: null,
  flyT: 0,
  muted: false,
  lastResume: 0,
  pendingTrackTimer: 0,
  sunOffset: new THREE.Vector3(),
};

/** A TV or low-memory device (core/device.js) draws at most this many pixels: about 720p, scaled up to the screen. */
const LEAN_PIXELS = 1280 * 720;

/** The renderer's pixel ratio for quality `q` at the stage's current size (before the adaptive scale). */
function pixelRatioFor(q) {
  const dpr = window.devicePixelRatio || 1;
  // Phones get a lighter pipeline at the same setting: fewer pixels, bloom only on "high", only the colour grade
  // ('lite': saturation + vignette, one cheap pass) on "medium", nothing on "low". TVs and low-memory devices are
  // treated like phones, and draw no more than LEAN_PIXELS however big the screen is.
  if (device.lean) return Math.min(dpr, 1, Math.sqrt(LEAN_PIXELS / Math.max(1, stage.width * stage.height)));
  const cap = stage.isTouch ? (q === 'low' ? 1 : q === 'high' ? 1.75 : 1.35) : (q === 'low' ? 1 : q === 'high' ? 2 : 1.5);
  return Math.min(dpr, cap);
}

function applyQuality(q) {
  const light = stage.isTouch || device.lean;
  basePixelRatio = pixelRatioFor(q);
  renderer.setPixelRatio(basePixelRatio * perf.scale);
  perf.reset();
  gfx.setQuality(light ? (q === 'high' ? 'medium' : q === 'medium' ? 'lite' : 'low') : q);
  // phones: no shadow-map shadows from cars (the soft contact shadow under each car stays)
  setCarShadows(!light, scene);
  // clear-coat car paint and polished rims only where the post-processing runs at full quality (desktop High)
  setCarDetail(light ? (q === 'high' ? 'medium' : 'low') : q);
  refreshCarMaterials(scene);
  gfx.resize();
  renderer.shadowMap.enabled = q !== 'low';
  setupSunShadow(game.track);
  scene.traverse((/** @type {any} */ o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  gfx.precompile();
}

/** Shadow casting from the track's sun follows the quality; desktop High filters the edges wider (softer). */
function setupSunShadow(track) {
  const sun = track && track.sun;
  if (!sun) return;
  sun.castShadow = game.quality !== 'low';
  // radius = how far the shadow filter samples around each point (a uniform: changing it rebuilds nothing)
  sun.shadow.radius = !stage.isTouch && game.quality === 'high' ? 2.5 : 1;
}

function applySettings(s) {
  if (!s) return;
  audio.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume });
  gameCam.shakeEnabled = s.cameraShake !== false;
  game.motionFx = s.motionFx !== false;
  gameCam.motion = game.motionFx;
  speedLines.enabled = game.motionFx;
  haptics.enabled = s.haptics !== false;
  game.ghostOn = s.ghost !== false;
  if (s.cameraView) gameCam.setMode(s.cameraView);
  frameCap.set(s.frameRate || 0);
  if (s.quality !== game.quality) { game.quality = s.quality; applyQuality(s.quality); }
}

function resize() {
  const w = stage.width, h = stage.height;
  // (a lean device's pixel ratio depends on the screen size)
  if (device.lean && game.quality) { basePixelRatio = pixelRatioFor(game.quality); renderer.setPixelRatio(basePixelRatio * perf.scale); }
  renderer.setSize(w, h, false);
  gfx.resize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
stage.onChange(resize);

// ---------------------------------------------------------------- track handling
// Every track is built once and kept (src/tracks builds them synchronously: geometry, canvas textures, and then
// the GPU has to compile their shaders). The boot loader builds them all up front, so picking another track in a
// menu, or starting a race on it, only swaps one group for another.
// A TV or low-memory device (core/device.js) has no room for all of them: it builds only the first one at boot,
// the others when they are first shown, and keeps the last TRACK_KEEP (the rest are freed, and built again if needed).
const trackCache = new Map();
const TRACK_KEEP = device.lean ? 2 : Infinity;
function evictTracks() {
  const kept = [...new Set(trackCache.values())]; // least recently used first
  while (kept.length > TRACK_KEEP) {
    const old = kept.find((t) => t !== game.track);
    if (!old) break;
    kept.splice(kept.indexOf(old), 1);
    for (const [k, v] of trackCache) if (v === old) trackCache.delete(k);
    if (old.group.parent) old.group.parent.remove(old.group);
    try { old.dispose(); } catch (e) { /* freed as far as it goes */ }
  }
}
function getTrack(id) {
  const hit = trackCache.get(id);
  if (hit) {
    if (device.lean) for (const [k, v] of [...trackCache]) if (v === hit) { trackCache.delete(k); trackCache.set(k, v); } // (most recent last)
    return hit;
  }
  const track = buildTrack(id);
  // The visible barrier sits outside ±halfWidth (kerb strip in between) while cars clamp their
  // centre at halfWidth - radius, so widen the physics band until bodywork just touches the wall.
  const pad = Math.min(1.3, track.wallOffset - 0.2);
  const sample0 = track.sample, project0 = track.project;
  track.sample = (t, out, branch) => { const r = sample0(t, out, branch); r.halfWidth += pad; return r; };
  track.project = (p, hint, out) => { const r = project0(p, hint, out); r.halfWidth += pad; return r; };
  gfx.prepareTrack(track);
  trackCache.set(id, track);
  if (track.id !== id) trackCache.set(track.id, track);
  if (device.lean) evictTracks();
  return track;
}

function loadTrack(id) {
  if (game.track && game.track.id === id) return game.track;
  if (game.track) scene.remove(game.track.group);
  const track = getTrack(id);
  game.track = track;
  scene.add(track.group);
  scene.background = track.background || new THREE.Color(0x87b5e0);
  scene.fog = track.fog || null;
  // a race may have switched them off (time trial, multiplayer); startRace sets them again for its own mode
  if (track.setHazardsEnabled) track.setHazardsEnabled(true);
  setupSunShadow(track);
  // build every shader of the new track the first time it is shown, not the first time each prop comes into view
  if (!track.userCompiled) { track.userCompiled = true; gfx.precompile(); }
  skids.clear();
  trails.clear();
  perf.reset();
  gameCam.resetFly();
  gameCam.snap();
  game.flyT = 0;
  return track;
}

const sunFocus = new THREE.Vector3();
function focusSun(pos) {
  if (!game.track || !game.track.followShadow) return;
  // Snap the shadow frustum to a coarse grid so shadow edges do not crawl as the car moves.
  sunFocus.set(Math.round(pos.x / 4) * 4, pos.y, Math.round(pos.z / 4) * 4);
  game.track.followShadow(sunFocus, 64);
}

// ---------------------------------------------------------------- menu preview
function clearPreviewCar() {
  if (game.previewCar) {
    scene.remove(game.previewCar);
    if (game.previewCar.userData.dispose) game.previewCar.userData.dispose();
    game.previewCar = null;
    game.previewCarId = null;
  }
  showroom.hide();
}

/**
 * The parts fitted to a car in the garage (src/cars/tuning.js), or null. Time Trial runs every car on its stock
 * numbers, so lap times on the leaderboards compare; only a custom paint goes along there.
 */
function myBuild(carId, timetrial) {
  if (!ONLINE || !online) return null;
  const b = online.buildFor(carId);
  return b ? (timetrial ? looksOnly(b) : b) : null;
}

/** The token a multiplayer room is joined with, so the relay can save the race to the player's match history. */
const mpAuth = () => (ONLINE && online ? online.authToken || undefined : undefined);

function ensurePreviewCar(carId, paintId, build) {
  const key = carId + ':' + (paintId || '') + ':' + (build ? JSON.stringify(build) : '');
  if (game.previewCarId === key && game.previewCar) return;
  // what changed since the car that stood here: another car revs, another colour gets a puff of spray
  const was = game.previewCar ? game.previewLook : null;
  const turning = showroom.active;
  if (game.previewCar) {
    scene.remove(game.previewCar);
    if (game.previewCar.userData.dispose) game.previewCar.userData.dispose();
    game.previewCar = null;
  }
  const paint = paintId ? progress.paintFor(carId, paintId) : null;
  const custom = build && build.paint;
  const mesh = custom
    ? createCarMesh(carId, custom.color, custom.accent, { finish: custom.finish, parts: build })
    : paint && paint.id !== 'stock' ? createCarMesh(carId, paint.color, paint.accent, build ? { parts: build } : undefined) : createCarMesh(carId, undefined, undefined, build ? { parts: build } : undefined);
  const slot = game.track.startGrid[0];
  mesh.position.copy(slot.pos);
  mesh.rotation.y = slot.heading;
  scene.add(mesh);
  game.previewCar = mesh;
  game.previewCarId = key;
  const color = custom ? custom.color : paint && paint.id !== 'stock' ? paint.color : (CARS.find((c) => c.id === carId) || {}).color;
  const look = { carId, color: String(color), finish: custom ? String(custom.finish || '') : '' };
  showroom.place(slot.pos, slot.heading);
  if (was && turning) {
    if (was.carId !== carId) { showroom.rev(); play('rev'); }
    else if (was.color !== look.color || was.finish !== look.finish) { showroom.spray(color); play('spray'); }
  }
  game.previewLook = look;
  showroom.update(0, mesh);
}

function onPreview(p) {
  if (game.state !== 'menu') return;
  Object.assign(game.preview, p || {});
  game.preview.conditions = p && p.conditions; // (only the track screens send one)
  const wantTrack = isTrackScreen() && game.preview.trackId ? game.preview.trackId : null;
  clearTimeout(game.pendingTrackTimer);
  if (wantTrack && (!game.track || game.track.id !== wantTrack)) {
    game.pendingTrackTimer = setTimeout(() => {
      if (game.state !== 'menu') return;
      clearPreviewCar();
      conditions.clear(); // (before the swap: it puts the old track's own sky and fog back)
      loadTrack(wantTrack);
      previewConditions();
    }, trackCache.has(wantTrack) ? 0 : 220);
  } else previewConditions();
}

/**
 * The track screens show the track in the conditions its race will have. 'random' is rolled here, once per track
 * and choice (game.previewRoll), and the race started from that screen takes this roll (previewRolled), so what was
 * shown is what is raced. Every other screen, and an arena, is plain day.
 */
function previewConditions() {
  const track = game.track, choice = isTrackScreen() ? game.preview.conditions : null;
  let kind = 'day';
  if (track && choice && track.id === game.preview.trackId && !isArena(track.id)) {
    const r = game.previewRoll;
    if (!r || r.trackId !== track.id || r.choice !== choice) game.previewRoll = { trackId: track.id, choice, kind: rollCondition(choice, track.id) };
    kind = game.previewRoll.kind;
    // a guest in a room cannot know what the host's 'random' rolls (the start message brings it)
    if (choice === 'random' && game.preview.screen === 'lobby' && !(MULTIPLAYER && net.isHost)) kind = 'day';
  }
  if (conditions.kind !== kind || (kind !== 'day' && conditions.track !== track)) conditions.apply(track, kind);
}

/** the conditions the track screen showed for a race on `trackId` with this choice ('random' rolled there), or undefined */
function previewRolled(trackId, choice) {
  const r = game.previewRoll;
  return r && r.trackId === trackId && r.choice === (choice || 'random') ? r.kind : undefined;
}

function isTrackScreen() {
  return game.preview.screen === 'track' || game.preview.screen === 'lobby' || game.preview.screen === 'boards' || game.preview.screen === 'couch-map';
}

function isCarScreen() {
  const s = String(game.preview.screen || '');
  return /car|garage/i.test(s);
}

// ---------------------------------------------------------------- race flow
function endRace() {
  if (game.replay) endReplay(true);
  if (game.tutorial) { game.tutorial.end(); game.tutorial = null; }
  endPodium(true);
  if (photoMode && photoMode.active) { game.state = 'paused'; photoMode.close(); }
  game.recorder = null;
  nameTags.clear();
  game.watch = null;
  ui.setSpectating(null);
  ghosts.end();
  speedLines.hide();
  gfx.setSpeed(0);
  game.darkUntil = 0; game.darkVis = 0;
  renderer.toneMappingExposure = 1.05;
  setTimeScale(1);
  timeFx.hitStop = 0; timeFx.slow = 0;
  conditions.clear();
  game.conditions = 'day';
  if (game.race) {
    try { game.race.dispose(); } catch (e) { console.warn(e); }
    game.race = null;
  }
}

/**
 * Mirror mode: the race runs on the normal track, but the 3D view is flipped on screen and the steering is swapped,
 * so every turn goes the other way. Words on signs and labels are drawn pre-flipped (tracks/util.js setTextMirror).
 */
const MIRROR_LEVEL = 10, MIRROR_RACES = 25;
function applyMirror(on) {
  on = !!on;
  game.mirror = on;
  setTextMirror(on);
  renderer.domElement.style.transform = on ? 'scaleX(-1)' : '';
  document.documentElement.classList.toggle('tr-mirror', on);
}

function startRace(config) {
  clearTimeout(game.pendingTrackTimer);
  clearPreviewCar();
  endRace();
  camera.clearViewOffset();
  game.config = config;
  const track = loadTrack(config.trackId);
  // a Battery battle is fought in an arena: no laps, no mirror; it is the one extra mode that also runs online
  const battle = config.mode === 'battle' && isArena(track.id);
  applyMirror(!!config.mirror && !battle);
  game.boardId = boardIdOf(track.id, game.mirror); // laps, records and ghosts of mirror races are kept apart
  const networked = !!config.net;
  const couchRun = !!config.couch && Array.isArray(config.seats); // split screen: people only, stock cars, nothing saved
  const mode = battle ? 'battle' : !networked && ['timetrial', 'elimination'].includes(config.mode) ? config.mode : 'race';
  const timetrial = mode === 'timetrial';
  const paint = networked || couchRun ? null : progress.paintFor(config.carId, config.paintId || progress.getPaint(config.carId));
  const race = new Race({
    scene,
    track,
    playerCarId: config.carId,
    playerName: config.playerName || 'You',
    laps: config.laps || track.defaultLaps || 3,
    opponents: timetrial ? 0 : Math.max(0, Math.min(11, config.opponents ?? 7)), // 12 cars at most
    difficulty: config.difficulty ?? 1,
    mode,
    playerColor: paint && paint.id !== 'stock' ? paint.color : undefined,
    playerAccent: paint && paint.id !== 'stock' ? paint.accent : undefined,
    playerBuild: couchRun ? null : myBuild(config.carId, timetrial),
    seats: couchRun ? config.seats : undefined,
    autopilot: !!config.autopilot, // debug/testing only
    net: config.net || undefined,
    botNames: config.botNames || undefined, // (a cup: the bots of its races before)
    // the weekly event's twist: only in its own race, on its track (src/online/career.js)
    twist: !networked && !couchRun && config.event && config.trackId === eventOf().trackId ? config.twist : undefined,
  });
  game.race = race;
  game.mode = mode;
  // night / rain: 'random' is rolled here (a multiplayer host rolls it once and sends the result)
  // (an arena is lit as it was built: battles have no weather)
  game.conditions = battle ? 'day' : CONDITIONS.includes(config.rolledConditions) ? config.rolledConditions : rollCondition(config.conditions, track.id);
  conditions.apply(track, game.conditions, race);
  game.previewRoll = null; // (the track screen rolls afresh next time)
  // what the player did this race, for the day's challenges (sent with the race's claim)
  game.stats = { tricks: 0, hits: 0, ults: 0, items: 0, drifts: 0 };
  game.topSpeed = 0;
  // the highlight replay: every car's transform, and the moments worth seeing again (src/core/replay.js)
  game.recorder = mode === 'timetrial' || couchRun ? null : createReplay(race.cars.length);
  game.moments = { ults: [], myHits: [] };
  ultFx.run = null; ultFx.marks.length = 0; if (ui.ultiMarks) ui.ultiMarks(null);
  game.photoAt = 0;
  if (!couchRun) applyLooks(race);
  for (const c of race.cars) if (c.mesh) prepareDirt(c.mesh); // every car's dirt coat (clean at the start of every race), warmed with the rest below
  game.paint = paint;
  if (ONLINE && !couchRun && !config.challenge && online.challenge) online.setChallenge(null); // a "beat my lap" link holds for its own races only
  if (track.setHazardsEnabled) track.setHazardsEnabled(!timetrial && !networked);
  if (track.setHazardTime) track.setHazardTime(race.clock || 0);
  skids.clear();
  trails.clear();
  // a lap picked on a leaderboard (config.ghost) is raced instead of the player's own best
  ghosts.begin(game.boardId, timetrial && game.ghostOn !== false, timetrial ? config.ghost : null);
  game.ghostDelta = null;
  game.darkUntil = 0;
  game.darkVis = 0;
  renderer.toneMappingExposure = 1.05;
  game.intensity = 1;
  // Upload every shader / texture the race can show later while the countdown hides the hitch.
  if (race.prewarm) { try { gfx.warm(race.prewarm()); } catch (e) { console.warn(e); } }
  gfx.precompile(); // the cars (and their paint) just added
  perf.reset();
  if (couchRun) wireCouch(race); else wireRace(race);
  game.tutorial = config.tutorial && !networked && !couchRun ? createTutorial({
    race, play,
    kind: () => (stage.isTouch ? 'touch' : padConnected() ? 'pad' : 'keys'),
    autoGas: () => true, // touch controls have no gas pedal: the car always accelerates by itself
    coach: (view) => ui.coach(view),
  }) : null;
  if (couchRun) nameTags.clear(); else setNameTags(race);
  if (MULTIPLAYER && networked) ui.setChat({ placement: 'race' });
  if (race.spectating) ui.setSpectating({ name: race.player.name });
  game.state = 'racing';
  input.capture = true;
  input.clear();
  ui.hideMenu();
  ui.hideResults();
  ui.hidePause();
  if (couchRun) ui.hideHUD(); else ui.showHUD();
  gameCam.snap();
  audio.stopMusic();
  audio.startMusic('race');
  if (audio.setMusicIntensity) audio.setMusicIntensity(1);
  // Prime transforms so the first rendered frame is correct.
  race.update(0.0001, couchRun ? config.seats.map(() => ({ throttle: 0, steer: 0, handbrake: false, fire: false, special: false })) : controls);
}

// ---------------------------------------------------------------- cosmetics (src/online/career.js)
/** the look the player picked (online builds with a profile), or null */
function myLook() { return ONLINE && online.profile ? online.look : null; }
/** what a multiplayer seat tells the others: the car, its build and the look */
function mpMeta(carId) {
  const look = myLook();
  return { carId, build: myBuild(carId, false), ...(look ? { look } : {}) };
}
/** the trail and flame colours, the nameplate frame and the horn of every car with a look (the player, the other people) */
function applyLooks(race) {
  for (const st of race.states || []) {
    const car = st.car;
    let look = null;
    if (car === race.player) look = myLook();
    else if (MULTIPLAYER && mp.active && st.netId != null) {
      const p = net.peers.find((x) => x.id === st.netId);
      look = p && p.meta ? p.meta.look : null;
    }
    const parts = lookParts(look);
    car.lookTrail = look ? parts.trail : null;
    car.lookFlame = look ? parts.flame : null;
    car.lookFrame = look ? parts.frame : null;
    car.lookHorn = parts.horn;
  }
}
/** H: the player's horn (heard by the others in a multiplayer race) */
let lastHonk = 0;
function honk() {
  const race = game.race;
  if (!race || !race.player || race.spectating) return;
  const now = performance.now();
  if (now - lastHonk < 700) return;
  lastHonk = now;
  play('horn', { kind: race.player.lookHorn || 'horn-beep' });
  if (MULTIPLAYER && mp.active) net.send('horn', {});
}
const hornAt = new Map();
function hornFrom(fromId) {
  const race = game.race;
  if (!race || game.state !== 'racing') return;
  const now = performance.now();
  if (now - (hornAt.get(fromId) || 0) < 500) return;
  hornAt.set(fromId, now);
  const st = (race.states || []).find((x) => x.netId === fromId);
  if (!st) return;
  const v = distVolume(st.car);
  if (v > 0.05) play('horn', { kind: st.car.lookHorn || 'horn-beep', volume: v });
}

/**
 * A battle online goes on after the player's last battery: the camera then rides with the car that has the most
 * batteries left (and stays with it until that car is out too). Null while the player is still running.
 */
function battleWatch(race) {
  const pst = race.battle && race._pst;
  // (the race is 'finished' for a knocked-out player; the battle itself runs until the results come)
  if (!pst || !pst.eliminated || game.state !== 'racing' || race.spectating) { if (game.watch) { game.watch = null; if (!race.spectating) ui.setSpectating(null); } return null; }
  let w = game.watch, st = w && race._byCar.get(w);
  if (!st || st.eliminated) {
    w = null;
    let best = -1;
    for (const s of race.states) if (!s.eliminated && s.batteries > best) { best = s.batteries; w = s.car; }
    game.watch = w;
    if (w) { gameCam.snap(); ui.setSpectating({ name: w.name }); }
  }
  return w;
}

/** name tags over every car but the one the camera follows (the local car, or the watched one when spectating) */
function setNameTags(race) {
  nameTags.set((race.states || race.cars.map((car) => ({ car }))).filter((st) => st.car !== race.player)
    .map((st) => ({ car: st.car, name: st.car.name, human: !!game.config.net && !!st.human, frame: st.car.lookFrame ?? null })));
}

/** spectator (joined mid-race): follow the next / previous car on the grid */
function spectate(dir) {
  const race = game.race;
  if (!race || game.state !== 'racing') return;
  if (game.watch) { // knocked out of a battle: on to the next car still running
    const run = race.states.filter((st) => !st.eliminated).map((st) => st.car);
    if (run.length < 2) return;
    game.watch = run[(run.indexOf(game.watch) + (dir < 0 ? run.length - 1 : 1)) % run.length];
    gameCam.snap();
    ui.setSpectating({ name: game.watch.name });
    audio.play('ui-move');
    return;
  }
  if (!race.spectating) return;
  const car = race.spectate(dir);
  if (!car) return;
  setNameTags(race);
  gameCam.snap();
  ui.setSpectating({ name: car.name });
  audio.play('ui-move');
}

function distVolume(car) {
  const p = game.race && game.race.player;
  if (!p || car === p) return 1;
  const d = car.pos.distanceTo(p.pos);
  return Math.max(0, 1 - d / 55);
}

function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

// ---------------------------------------------------------------- feel helpers
const timeFxAllowed = () => game.motionFx !== false && !mp.active && !(game.config && game.config.net);
function hitStop(seconds) { if (timeFxAllowed()) timeFx.hitStop = Math.max(timeFx.hitStop, seconds); }
function slowMo(seconds, scale) {
  if (!timeFxAllowed()) return;
  timeFx.slow = seconds; timeFx.slowLen = seconds; timeFx.slowScale = scale;
}
function setTimeScale(v) {
  if (timeFx.audioScale === v) return;
  timeFx.audioScale = v;
  if (audio.setTimeScale) audio.setTimeScale(v);
}
function popup(text, opts) {
  if (ui.popup) ui.popup(text, opts || {});
  else ui.flashMessage(text, 1000);
}
function screenFx(name, ms) { if (ui.screenFx) ui.screenFx(name, ms); }
function play(name, opts) { try { audio.play(name, opts); } catch (e) { /* sound not in this build */ } }
function sideKick(car, amount) {
  // knock the camera sideways relative to the car (random side), or along the car's motion when it is moving
  const sgn = Math.random() < 0.5 ? -1 : 1;
  gameCam.addKick(Math.cos(car.heading) * sgn, -Math.sin(car.heading) * sgn, amount);
}

function wireRace(race) {
  const trackId = game.boardId || game.track.id;
  const me = (car) => car === race.player;
  race.on('countdown', (n) => { ui.showCountdown(String(n)); audio.play('count'); });
  race.on('go', () => {
    ui.showCountdown('GO!');
    audio.play('go');
    ghosts.lapStart();
    const rival = ghosts.rival;
    if (rival && rival.name) setTimeout(() => popup(`${String(rival.name).toUpperCase()}'S GHOST  ${fmtTime(rival.lap)}`, { kind: 'bonus' }), 1100);
  });
  let bestSoFar = null; // the player's best lap of this race before the one just done
  race.on('lap', (car, lapNumber, lapTime, isBest) => {
    if (car !== race.player) return;
    audio.play('lap');
    if (lapTime > 1) {
      if (bestSoFar != null) ui.lapDelta(lapTime - bestSoFar);
      if (bestSoFar == null || lapTime < bestSoFar) bestSoFar = lapTime;
    }
    if (game.mode === 'timetrial') {
      const p = game.paint;
      const cp = car.build && car.build.paint; // a custom paint from the garage wins over the car's paint jobs
      if (ghosts.lapDone(lapTime, { carId: car.def.id, color: cp ? cp.color : p && p.id !== 'stock' ? p.color : undefined, accent: cp ? cp.accent : p && p.id !== 'stock' ? p.accent : undefined })) {
        setTimeout(() => popup('NEW GHOST SAVED', { kind: 'bonus' }), 900);
      }
      // every lap the player drove goes to the leaderboard queue; it only sends the ones worth sending
      const done = ghosts.takeLap();
      if (ONLINE && done && !game.config.autopilot && !game.config.tutorial) online.submitLap({ trackId, carId: done.carId, lapTime, s: done.s, color: done.color, accent: done.accent });
      ghosts.lapStart();
    }
    const prev = ui.records.getBestLap(trackId);
    if (lapTime > 1 && (!prev || lapTime < prev)) {
      ui.records.setBestLap(trackId, lapTime);
      game.newRecord = true;
      ui.flashMessage(`NEW LAP RECORD  ${fmtTime(lapTime)}`, 2200);
    } else if (isBest) {
      ui.flashMessage(`BEST LAP  ${fmtTime(lapTime)}`, 1600);
    } else {
      ui.flashMessage(`LAP  ${fmtTime(lapTime)}`, 1400);
    }
  });
  race.on('finalLap', (car) => {
    if (car !== race.player) return;
    audio.play('final-lap');
    game.intensity = 2;
    if (audio.setMusicIntensity) audio.setMusicIntensity(2);
    setTimeout(() => ui.flashMessage('FINAL LAP', 1800), 1500);
  });
  race.on('finish', (car, position) => {
    if (car !== race.player) return;
    // photo finish: someone right on the player's bumper (or just ahead) when the line is crossed
    const close = race.cars.some((c) => c !== car && c.mesh.visible !== false && c.pos.distanceTo(car.pos) < 9);
    if (game.mode === 'battle') { // no line to cross: the bell, or the last battery
      const out = !!race.info(car).eliminated;
      haptics.pulse(0.6, 120);
      audio.play(position === 1 ? 'win' : 'finish');
      ui.flashMessage(position === 1 ? 'YOU WIN!' : out ? 'KNOCKED OUT!' : 'TIME IS UP!', 2500);
      return;
    }
    if (game.mode !== 'elimination') slowMo(close ? 1.7 : 0.9, close ? 0.25 : 0.4);
    if (close && game.mode !== 'timetrial' && performance.now() - game.photoAt > 2000) popup('PHOTO FINISH!', { kind: 'bonus' });
    haptics.pulse(0.6, 120);
    audio.play(position === 1 ? 'win' : 'finish');
    ui.flashMessage(position === 1 ? 'YOU WIN!' : 'FINISHED!', 2500);
  });
  race.on('pickup', (car, item, level) => {
    if (car !== race.player) return;
    game.stats.items++;
    audio.play('pickup');
    if (level === 2) {
      const it = ITEMS.find((x) => x.id === item);
      popup(`${it ? it.name.toUpperCase() : 'ITEM'} x2`, { kind: 'bonus' });
    }
  });
  race.on('fire', (car, item) => {
    const v = distVolume(car);
    if (v > 0.05) audio.play('fire', { volume: v });
    if (car === race.player && THROWN_KICK[item]) { gameCam.punch(THROWN_KICK[item] * 0.5); gameCam.addShake(THROWN_KICK[item] * 0.5); } // a kick on launch
  });
  race.on('hit', (car, itemId) => {
    const dh = DIRT_HITS[itemId];
    if (dh && car.mesh) addDirt(car.mesh, dh[0], dh[1]);
    const v = distVolume(car);
    if (v > 0.05) audio.play(/shock|pulse|zap|snow/i.test(String(itemId)) ? 'zap' : /slick|glue|puddle|goo|balloon/i.test(String(itemId)) ? 'splat' : 'explosion', { volume: v });
    if (car === race.player) {
      gameCam.addShake(0.8);
      sideKick(car, 1);
      hitStop(0.07);
      haptics.pulse(0.9, 140);
    }
  });
  race.on('boost', (car) => { if (car === race.player) audio.play('boost'); });
  // light props knocked flying, ramp jumps, hard landings
  race.on('kick', (car, kind, strength) => {
    const v = distVolume(car) * Math.min(1, 0.35 + (strength || 0) / 30);
    if (v > 0.05) audio.play('kick', { volume: v });
    if (car === race.player) {
      gameCam.addShake(Math.min(0.25, (strength || 0) / 120));
      haptics.pulse(Math.min(0.5, (strength || 0) / 40), 40);
    }
  });
  race.on('jump', (car) => { const v = distVolume(car); if (v > 0.05) audio.play('jump', { volume: v }); });
  race.on('touchdown', (car, impact) => {
    if (car !== race.player) return;
    const s = Math.min(1, (impact || 0) / 22);
    audio.play('bump', { volume: 0.3 + s * 0.6 });
    gameCam.addShake(s * 0.35);
    gameCam.addDip(impact || 0);
    haptics.pulse(0.2 + s * 0.6, 50 + s * 60);
  });
  race.on('crash', (car, strength) => {
    if (car !== race.player) return;
    const s = Math.min(1, (strength || 0) / 20);
    audio.play(s > 0.45 ? 'crash' : 'bump', { volume: 0.4 + s * 0.6 });
    gameCam.addShake(s * 0.55);
    if (s > 0.2) gameCam.addKick(-car.vel.x, -car.vel.z, s * 0.8);
    if (s > 0.6) hitStop(0.05);
    haptics.pulse(0.25 + s * 0.75, 60 + s * 80);
  });
  wireFeel(race, me);
  wireMoments(race);
  race.on('raceOver', (standings) => onRaceOver(standings));
  if (MULTIPLAYER && game.config && game.config.net) race.on('net', (msg, toId) => {
    // Client packets without a target are meant for the host only.
    if (!toId && !net.isHost) { const h = net.peers.find((p) => p.isHost); toId = h && h.id; }
    net.send('r', msg, toId || undefined);
  });
  game.newRecord = false;
}

// ---------------------------------------------------------------- race moments
// The event ticker (who hit whom with what, ultimates, the winner, knockouts), the photo finish, and the moments the
// highlight replay picks from (src/core/replay.js).
const hexCss = (c) => '#' + (c >>> 0 & 0xffffff).toString(16).padStart(6, '0');
const PHOTO_FINISH = 0.3; // seconds between the winner and second place
function wireMoments(race) {
  const rec = game.recorder;
  const you = (car) => car === race.player && !race.spectating;
  const nameOf = (car) => (you(car) ? 'You' : String((car && car.name) || ''));
  const who = (car) => ({ t: nameOf(car), cls: you(car) ? 'me' : 'n' });
  const what = (id) => {
    const it = ITEMS.find((x) => x.id === id);
    if (it) return { t: it.name, cls: 'x', color: ITEM_COLOR[id], icon: itemArtSvg(id) };
    const p = powerById(id);
    return { t: p ? p.name : 'Power', cls: 'x', color: hexCss(colorOf(id)), icon: powerArtSvg(id) };
  };
  const tick = (parts) => { if (ui.ticker) ui.ticker(parts); };
  let last = { key: '', at: 0 };
  race.on('hitBy', (victim, id, by) => {
    // the same hit reported twice in a blink (a client's own copy and the host's) shows once
    const key = String(victim && victim.name) + ':' + id, now = performance.now();
    if (key !== last.key || now - last.at > 600) {
      last = { key, at: now };
      tick(by ? [who(by), what(id), who(victim)] : [what(id), { t: 'hit' }, who(victim)]);
    }
    if (!rec) return;
    const t = race.time;
    for (const u of game.moments.ults) if (u.id === id && (!by || u.car === by) && t - u.t < 4) u.victims.add(victim);
    // the player's items hitting several cars in a row
    if (by && you(by) && ITEMS.some((x) => x.id === id)) {
      const h = game.moments.myHits;
      h.push(t);
      while (h.length && t - h[0] > 1.5) h.shift();
      if (h.length >= 2) rec.note(10 + 6 * h.length, h[0] + 0.3, victim, h.length === 2 ? 'Double hit' : h.length + ' cars in one go', 'hits');
    }
  });
  race.on('special', (car, power) => {
    if (!power) return;
    tick([who(car), what(power.id)]);
    if (rec) game.moments.ults.push({ id: power.id, name: power.name, car, t: race.time, victims: new Set() });
  });
  race.on('stunt', (car, a) => {
    if (!rec || !a || !you(car) || a.kind !== 'trick' || !(a.combo >= 4)) return;
    rec.note(6 + 2 * a.combo, race.time, car, a.combo + '-trick combo', 'combo');
  });
  race.on('finish', (car, position) => {
    if (position !== 1) return;
    if (game.mode === 'battle') { tick([who(car), { t: you(car) ? 'win the battle' : 'wins the battle' }]); return; }
    if (game.mode !== 'elimination') tick([who(car), { t: you(car) ? 'win the race' : 'wins the race' }]);
    if (game.mode === 'timetrial' || game.mode === 'elimination') return;
    // photo finish: second place a blink behind the winner
    const second = race.cars.find((c) => c !== car && c.mesh.visible !== false && race.secondsToLine(c) < PHOTO_FINISH);
    if (!second) return;
    if (rec) rec.note(60, race.time, car, 'Photo finish', 'photo');
    if (performance.now() - game.photoAt < 2000) return;
    game.photoAt = performance.now();
    slowMo(1.8, 0.22);
    if (!you(car)) popup('PHOTO FINISH!', { kind: 'bonus' });
  });
  race.on('eliminated', (car) => tick([who(car), { t: you(car) ? 'are knocked out' : 'is knocked out' }]));
  // Battery battle: who took whose battery (a loss with no attacker, a wall or a hazard, is not news)
  race.on('battery', (car, count, delta, by) => {
    if (delta > 0 || !by || by === car) return;
    tick([who(by), { t: you(by) ? 'knock a battery off' : 'knocks a battery off' }, who(car)]);
  });
}

/** the ultimates that hit several cars, scored at the end of the race (their hits land over a few seconds) */
function settleMoments(race) {
  const rec = game.recorder;
  if (!rec) return;
  const alive = race.cars.filter((c) => c.mesh.visible !== false).length;
  for (const u of game.moments.ults) {
    // Blackout reaches every rival; the others count the cars they hit
    const n = u.id === 'blackout' ? alive - 1 : u.victims.size;
    if (n < 2) continue;
    const mine = u.car === race.player && !race.spectating;
    rec.note(8 * n + (mine ? 6 : 0), u.t + 0.5, u.car, (mine ? 'Your ' : String(u.car.name) + "'s ") + u.name + ' hits ' + n + ' cars', 'ult');
  }
}

/**
 * Play the race's best moment, then `done()`. Returns false (and plays nothing) when there is none.
 * The single-player world holds still meanwhile; a network race keeps running underneath (the replay only moves meshes).
 */
function startReplay(done) {
  const race = game.race, rec = game.recorder;
  if (!race || !rec || game.config.autopilot) return false;
  settleMoments(race);
  const plan = rec.plan();
  if (!plan) return false;
  const saved = race.cars.map((c) => ({ v: c.mesh.visible, p: c.mesh.position.clone(), q: c.mesh.quaternion.clone() }));
  const onPointer = () => endReplay();
  window.addEventListener('pointerdown', onPointer, true);
  game.replay = { plan, real: 0, done, saved, onPointer, padHeld: true };
  ui.replayLabel(plan.moment.caption);
  play('whoosh');
  return true;
}
const _rp = new THREE.Vector3();
function stepReplay(dt, padFire) {
  const r = game.replay, race = game.race;
  // a pad button skips it (once it has been let go since the race ended)
  if (!padFire) r.padHeld = false;
  else if (!r.padHeld) { endReplay(); return; }
  // a Quick race / Ranked room starts its next race on a timer: the results and the vote get the last 10 s
  // (a start time already past is the old one, before the room's update arrives)
  const q = MULTIPLAYER && mp.active && isPublic() ? quickUi() : null;
  const left = q && q.startsAt ? q.startsAt - Date.now() : 0;
  if (left > 0 && left < 10000) { endReplay(); return; }
  r.real += dt;
  const slow = r.plan.slowAt(r.real);
  const t = r.plan.at(r.real);
  game.recorder.pose(t, race.cars);
  const c = game.recorder.carPos(t, race.cars, r.plan.moment.car, _rp) || race.player.pos;
  focusSun(c);
  camera.clearViewOffset();
  gameCam.orbit(c, dt * (slow ? 0.45 : 1), { radius: 7.2, height: 2.3, speed: 0.32, lookY: 0.6 });
  setTimeScale(slow ? 0.5 : 1);
  if (r.real >= r.plan.length) endReplay();
}
/** stop the replay: the cars go back where the race has them; `quiet` = the race is being thrown away */
function endReplay(quiet = false) {
  const r = game.replay;
  if (!r) return;
  game.replay = null;
  window.removeEventListener('pointerdown', r.onPointer, true);
  ui.replayLabel(null);
  setTimeScale(1);
  const race = game.race;
  if (race) race.cars.forEach((c, i) => { const s = r.saved[i]; if (s && c.mesh) { c.mesh.visible = s.v; c.mesh.position.copy(s.p); c.mesh.quaternion.copy(s.q); } });
  if (!quiet && r.done) r.done();
}

// New events (docs/CONTRACT-FEEL.md): earned boosts, stunts, powers, items, hazards, modes.
function wireFeel(race, me) {
  const near = (car) => distVolume(car);
  const tierColor = (t) => TIER_COLORS[Math.max(0, Math.min(3, t | 0))];
  race.on('driftTier', (car, tier) => {
    if (!me(car)) return;
    play('drift-tier', { tier });
    haptics.pulse(0.12 + 0.08 * tier, 25);
  });
  race.on('driftBoost', (car, tier) => {
    car._trailColor = tierColor(tier);
    if (!me(car)) { const v = near(car); if (v > 0.1) play('drift-boost', { volume: v * 0.6 }); return; }
    if (car === race.player) game.stats.drifts++;
    play('drift-boost', { tier });
    gameCam.punch(0.35 + 0.2 * tier);
    haptics.pulse(0.3 + 0.15 * tier, 70);
  });
  race.on('draft', (car, phase) => {
    if (!me(car)) return;
    if (phase === 'sling') {
      car._trailColor = TRAIL_COLORS.tier1;
      play('sling');
      gameCam.punch(0.6);
      haptics.pulse(0.45, 80);
    } else play('draft');
  });
  race.on('startBoost', (car, level) => {
    if (!me(car)) return;
    // ROCKET START / GOOD START toasts come from the stunt scorer
    if (level >= 2) { play('start-boost', { tier: 2 }); gameCam.punch(1); haptics.pulse(0.7, 120); }
    else if (level === 1) { play('start-boost', { tier: 1 }); gameCam.punch(0.5); haptics.pulse(0.4, 80); }
    else { popup('BURNOUT!', { kind: 'warn' }); play('burnout'); haptics.pulse(0.5, 300); }
  });
  race.on('stunt', (car, a) => {
    if (!me(car) || !a) return;
    if (car === race.player && a.kind === 'trick') game.stats.tricks++;
    else if (car === race.player && a.kind === 'hit') game.stats.hits++;
    const combo = a.combo > 1 ? `  x${a.combo}` : '';
    popup(`${a.name} +${Math.round(a.points)}${combo}`, { kind: 'trick', points: a.points });
  });
  race.on('meterFull', (car) => {
    if (!me(car)) return;
    play('meter-full');
    popup(`${(powerFor(car.def.powerCar || car.def.id).name || 'POWER').toUpperCase()} READY`, { kind: 'bonus' });
    haptics.pulse(0.35, 60);
  });
  race.on('special', (car, power) => {
    const v = near(car);
    if (v > 0.05) play('special', { volume: v });
    const id = power && power.id, col = colorOf(id), name = power && power.name ? power.name : 'Power';
    if (me(car)) {
      if (car === race.player) { game.stats.ults++; ultStart(race, car, power); }
      // the wind-up: the camera pushes in, the name in its colour across the screen (gold with the Gold ultimate)
      if (ui.ultiBanner) ui.ultiBanner(name, col, powerArtSvg(id), car === race.player && lookParts(myLook()).gold);
      else popup(name.toUpperCase() + '!', { kind: 'boost' });
      gameCam.punch(1.3);
      gameCam.addShake(0.3);
      haptics.pulse(0.7, 140);
      return;
    }
    // a rival's: warn the player when it can reach them (Blackout reaches everyone)
    const pl = race.player;
    if (!pl || !ui.ultiWarn) return;
    const d = Math.hypot(car.pos.x - pl.pos.x, car.pos.z - pl.pos.z);
    const reach = id === 'blackout' ? Infinity : id === 'swarm' ? 70 : id === 'predator' ? 80 : 35;
    if (d < reach) ui.ultiWarn(String(car.name || ''), name, col, id === 'blackout' ? 1500 : 1800);
  });
  race.on('hitBy', (victim, id, by) => {
    ultHit(race, victim, id, by);
    // a rival's ultimate got the player: a flash in its colour with what and who
    if (me(victim) && by && by !== victim && !isItemId(id) && ui.ultiHit) {
      const p = powerById(id);
      ui.ultiHit(String(by.name || ''), p ? p.name : 'Ultimate', colorOf(id), 1600);
    }
  });
  race.on('blackout', (car, secs, by) => {
    if (!me(car)) return;
    if (by && ui.ultiHit) ui.ultiHit(String(by.name || ''), 'Blackout', colorOf('blackout'), 1500);
    const ms = Math.round((secs || 4) * 1000);
    screenFx('dark', ms);
    game.darkUntil = performance.now() + ms;
    play('jam');
    haptics.pulse(0.6, 200);
  });
  race.on('hoop', (car) => {
    car._trailColor = TRAIL_COLORS.hoop;
    if (!me(car)) return;
    play('hoop');
    gameCam.punch(0.7);
    haptics.pulse(0.35, 50);
  });
  race.on('hazard', (car, kind) => {
    const v = near(car);
    if (v > 0.05) play('hazard', { volume: v });
    if (!me(car)) return;
    gameCam.addShake(0.6);
    sideKick(car, 1);
    hitStop(0.06);
    haptics.pulse(0.85, 140);
  });
  race.on('hunted', (car) => {
    if (!me(car)) return;
    play('paw-warn');
    popup('LEADER HUNTER INCOMING!', { kind: 'warn' });
  });
  race.on('warp', (car) => {
    if (!me(car)) return;
    play('whoosh');
    popup('WARP!', { kind: 'boost' });
    screenFx('flash', 260);
    gameCam.snap();
    haptics.pulse(0.6, 120);
  });
  // the Sky Ramp (race/skyramp.js): up ahead near the end, a launch into the sky for whoever hits it
  race.on('skyramp', () => {
    if (game.config.couch) return;
    play('meter-full');
    ui.flashMessage('SKY RAMP AHEAD!', 2200);
    popup('Hit it at full speed to fly ahead', { kind: 'bonus' });
  });
  race.on('skylaunch', (car) => {
    if (!me(car)) {
      if (ui.ticker) ui.ticker([{ t: car.name || 'A rival', cls: 'n' }, { t: 'took the' }, { t: 'Sky Ramp', cls: 'x', color: '#ffd23a' }]);
      return;
    }
    play('start-boost');
    play('whoosh');
    popup('SKY LAUNCH!', { kind: 'boost' });
    screenFx('flash', 260);
    gameCam.addShake(0.6);
    haptics.pulse(0.8, 160);
  });
  race.on('skyland', (car) => {
    if (!me(car)) return;
    play('trick-land');
    gameCam.addShake(0.5);
    haptics.pulse(0.6, 100);
  });
  race.on('skymiss', (car) => { if (me(car)) popup('Missed the Sky Ramp!', { kind: 'warn' }); });
  race.on('skyslow', (car) => { if (me(car)) { play('bump'); popup('Too slow! Hit it at full speed', { kind: 'warn' }); } });
  race.on('rescue', (car) => {
    if (!me(car)) return;
    play('rescue');
    popup('RESCUED', { kind: 'warn' });
    gameCam.snap();
  });
  race.on('shortcut', (car) => {
    if (!me(car)) return;
    play('whoosh');
    haptics.pulse(0.5, 90);
  });
  race.on('elimWarn', (secondsLeft) => { play('elim-tick', { volume: secondsLeft <= 1 ? 1 : 0.7 }); });
  // ---- Battery battle
  race.on('battery', (car, count, delta, by) => {
    if (me(car)) {
      if (delta > 0) { play('pickup', { volume: 0.9 }); popup(count >= 5 ? 'FULL CHARGE!' : '+1 BATTERY', { kind: 'bonus' }); haptics.pulse(0.3, 60); }
      else if (count > 0) { popup(count === 1 ? 'LAST BATTERY!' : 'BATTERY LOST!', { kind: 'warn' }); screenFx('flash', 220); haptics.pulse(0.7, 140); }
    } else if (delta < 0 && by && me(by)) popup(count > 0 ? 'BATTERY KNOCKED OFF!' : 'KNOCKOUT!', { kind: 'bonus' });
  });
  race.on('battleWarn', (secondsLeft) => {
    if (secondsLeft === 60) { ui.flashMessage('SUDDEN DEATH', 1800); popup('Batteries now vanish', { kind: 'warn' }); play('elim-tick', { volume: 1 }); if (game.intensity < 2) { game.intensity = 2; if (audio.setMusicIntensity) audio.setMusicIntensity(2); } }
    else if (secondsLeft === 30) popup('30 SECONDS LEFT', { kind: 'warn' });
    else if (secondsLeft <= 10) play('elim-tick', { volume: secondsLeft <= 3 ? 1 : 0.7 });
  });
  race.on('eliminated', (car) => {
    play('eliminated', { volume: Math.max(0.35, near(car)) });
    if (me(car)) { screenFx('flash', 400); haptics.pulse(0.9, 250); }
    else ui.flashMessage(`${String(car.name).toUpperCase()} IS OUT`, 1300);
    const alive = race.cars.filter((c) => c.mesh.visible !== false).length;
    if (alive <= 3 && game.intensity < 2) { game.intensity = 2; if (audio.setMusicIntensity) audio.setMusicIntensity(2); }
  });
  race.on('paw', (target, phase, x, z) => {
    const p = race.player;
    const d = Math.hypot(p.pos.x - x, p.pos.z - z);
    if (phase === 'warn') {
      if (me(target)) { play('paw-warn'); popup('BIG PAW INCOMING!', { kind: 'warn' }); }
      else if (d < 40) play('paw-warn', { volume: 0.4 });
    } else {
      play('paw-slam', { volume: Math.max(0.15, 1 - d / 80) });
      if (d < 25) { gameCam.addShake(0.7 * (1 - d / 25)); haptics.pulse(0.6 * (1 - d / 25), 90); }
    }
  });
  race.on('squash', (car) => {
    const v = near(car);
    if (v > 0.05) play('squash', { volume: v });
    if (me(car)) { screenFx('squash', 1200); hitStop(0.09); haptics.pulse(1, 160); }
  });
  race.on('jam', (car, time) => {
    if (!me(car)) return;
    play('jam');
    screenFx('jam', Math.round((time || 1.5) * 1000));
    haptics.pulse(0.5, 200);
  });
  race.on('grow', (car) => { const v = near(car); if (v > 0.05) play('grow', { volume: v }); if (me(car)) gameCam.punch(-0.6); });
  race.on('glide', (car) => { const v = near(car); if (v > 0.05) play('glide', { volume: v }); });
  race.on('blocks', (car) => { const v = near(car); if (v > 0.05) play('blocks', { volume: v }); });
  race.on('land', (car) => {
    const v = near(car);
    if (v > 0.05) play('bump', { volume: 0.5 * v });
    if (me(car)) { gameCam.addDip(14); haptics.pulse(0.45, 70); }
  });
  race.on('mud', (car) => {
    if (!me(car)) return;
    play('mud');
    screenFx('mud', 1800);
    haptics.pulse(0.4, 90);
  });
}

// Per-step flags of the player's car (they reset every simulation step, so they are read after each step).
function pollPlayerStep(car) {
  if (car.trickDone) play('trick');
  if (car.trickFailed) {
    play('trick-fail');
    popup('WIPEOUT', { kind: 'warn' });
    gameCam.addShake(0.5);
    haptics.pulse(0.7, 120);
  } else if (car.trickLanded > 0) {
    play('trick-land');
    gameCam.punch(0.5 + 0.15 * car.trickLanded);
    haptics.pulse(0.4, 70);
  }
}

function onRaceOver(standings) {
  if (game.state !== 'racing' && game.state !== 'paused') return;
  const race = game.race;
  standings = standings || race.standings();
  game.state = 'results';
  if (game.tutorial) { game.tutorial.end(); game.tutorial = null; setTutorialDone(); }
  input.capture = false;
  ui.hidePause();
  ui.hideHUD();
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  if (audio.setWind) audio.setWind(0);
  if (audio.setSurface) audio.setSurface(null, 0);
  ghosts.end();

  const cfg = game.config;
  const me = standings.find((s) => s.isPlayer);
  let newRecord = !!game.newRecord;
  // (a best race time is a race's: a battle or an elimination ends when the last car is out, not at a finish line)
  const timed = game.mode === 'race' || game.mode === 'timetrial';
  if (timed && me && me.finished && me.finishTime > 0 && isFinite(me.finishTime) && cfg.mode !== 'championship' && !mp.active && !cfg.tutorial) {
    const prev = ui.records.getBestRace(game.boardId, cfg.laps);
    if (!prev || me.finishTime < prev) {
      ui.records.setBestRace(game.boardId, cfg.laps, me.finishTime);
      newRecord = true;
    }
  }

  let championship = null;
  if (game.championship) {
    const ch = game.championship;
    if (!ch.scored) {
      for (const s of standings) {
        const e = ch.points.get(s.name) || { name: s.name, points: 0, isPlayer: !!s.isPlayer };
        e.points += CHAMP_POINTS[s.position - 1] || 0;
        ch.points.set(s.name, e);
      }
      ch.scored = true;
    }
    const table = [...ch.points.values()].sort((a, b) => b.points - a.points);
    championship = { round: ch.round + 1, rounds: ch.order.length, table, final: ch.round >= ch.order.length - 1 };
  }

  // medals, unlocks, paints (single player only)
  let prog = null;
  let score = null;
  if (!mp.active && !cfg.net && me) {
    const info = race.info(race.player);
    score = me.score != null ? me.score : info.score != null ? info.score : null;
    try {
      prog = progress.record({
        mode: game.mode, trackId: game.boardId, carId: cfg.carId, position: me.position, total: standings.length,
        finished: !!me.finished || game.mode === 'elimination' || game.mode === 'battle', bestLap: info.bestLap, score: score || 0,
        championshipWon: !!(championship && championship.final && championship.table[0] && championship.table[0].isPlayer),
      });
    } catch (e) { console.warn(e); }
  }
  // oil drops: a single-player race pays a little (the server decides how much); the host of a multiplayer race
  // reports the standings, and the relay saves them to everyone's match history and pays the drops
  game.raceEndedAt = Date.now();
  if (ONLINE && online.profile && !cfg.autopilot && me) {
    if (!mp.active && !cfg.net) {
      const newMedal = prog && prog.rewards.some((r) => r.kind === 'medal') ? prog.medal : null;
      online.claim({ mode: cfg.mode === 'championship' ? 'championship' : game.mode, position: me.position, total: standings.length,
        finished: !!me.finished || game.mode === 'elimination' || game.mode === 'battle', medal: newMedal,
        carId: cfg.carId, trackId: game.track.id, event: !!cfg.event && game.mode === 'race', stats: game.stats,
        conditions: game.conditions, mirror: game.mirror, paint: game.paint ? game.paint.id : 'stock' });
    } else if (mp.active && !race.spectating) {
      // the relay pays a multiplayer race; this adds what only the game knows: the counters for the day's challenges,
      // the weather, and the car and paint for the collection book
      online.claim({ mode: 'mp', position: me.position, total: standings.length, finished: !!me.finished, medal: null, carId: cfg.carId, trackId: game.track.id, stats: game.stats,
        conditions: game.conditions, mirror: game.mirror, paint: 'stock' });
    }
  }
  if (MULTIPLAYER && mp.active && net.isHost) {
    const roster = race.getRoster ? race.getRoster() : [];
    const ms = (sec) => (sec > 0 && isFinite(sec) ? Math.round(sec * 1000) : null);
    net.sendResult({
      trackId: game.track.id, laps: cfg.laps, difficulty: cfg.difficulty, mode: game.mode === 'battle' ? 'battle' : 'race',
      entries: standings.map((s) => {
        const r = roster.find((x) => x.index === s.index) || /** @type {any} */ ({});
        return { netId: r.netId || null, name: s.name, carId: r.carId || '', kind: r.kind === 'human' || s.isHuman ? 'human' : 'bot',
          finished: !!s.finished, estimated: !!s.estimated, finishMs: ms(s.finishTime), bestLapMs: ms(s.bestLap), lapsDone: s.lapsDone | 0 };
      }),
    });
    // the race is saved: the room opens again and everybody votes for the next track
    net.setRoomState({ locked: false });
    newVote(game.track.id);
  }
  closeOverlay();
  // the top three on the podium (a race: their times; elimination: their cars)
  const podium = standings.slice(0, 3).map((s) => {
    const def = s.car && s.car.def ? CARS.find((c) => c.id === s.car.def.id) : null;
    let thumb = null;
    try { thumb = def && def.thumb ? def.thumb(s.car.color, s.car.accent) : null; } catch (e) { thumb = null; }
    const timed = game.mode !== 'elimination' && game.mode !== 'battle' && s.finished && s.finishTime != null;
    return { name: s.name, carName: s.carName, thumb, color: s.car ? s.car.color : undefined, isPlayer: !!s.isPlayer,
      finishTime: timed ? s.finishTime : null, estimated: !!s.estimated };
  });
  const data = {
    standings, mode: game.mode === 'battle' ? 'battle' : cfg.mode, trackName: game.track.name, trackId: game.track.id, newRecord, championship,
    multiplayer: MULTIPLAYER && mp.active ? { isHost: net.isHost, public: isPublic(), vote: voteUi(), quick: quickUi() } : undefined,
    medal: prog ? prog.medal : null, rewards: prog ? prog.rewards : [], score,
    stuntBest: null,
    endedAt: game.raceEndedAt, // the results show the oil drops the server pays after this
    podium,
    // what the player did, for the stats strip (not when only watching)
    stats: me && !race.spectating ? { ...game.stats, topKmh: (game.topSpeed || 0) * 3.6 } : null,
  };
  const show = () => {
    if (game.state !== 'results' || game.race !== race) return;
    // the vote may have moved on while the replay played
    if (data.multiplayer) data.multiplayer = { ...data.multiplayer, vote: voteUi(), quick: quickUi() };
    ui.showResults(data);
    if (prog && prog.rewards.length) {
      const tier = { gold: 3, silver: 2, bronze: 1 }[prog.medal] || 3;
      setTimeout(() => play(prog.rewards.some((r) => r.kind !== 'medal') ? 'unlock' : 'medal', { tier }), 700);
    }
  };
  // the race's best moment first, when it had one; then the top three on the podium; then the results
  const present = () => { if (!startPodium(standings, show)) show(); };
  if (!startReplay(present)) present();
}

/**
 * The top three cars (or two, when only two raced) on the podium at the start line: a few seconds on their own (a
 * tap, a key or a phone's Item button skips), then `done()` shows the results over it. Returns false (and shows
 * nothing) for a race of one car, and for a time trial.
 */
function startPodium(standings, done) {
  const race = game.race;
  if (!race || game.state !== 'results' || game.mode === 'timetrial') return false;
  const top = standings.slice(0, 3).map((s) => s.car).filter((c) => c && c.mesh);
  const boxes = race.pickups ? [race.pickups.boxes, race.pickups.rings] : [];
  if (top.length < 2 || !podium.show(game.track, race.cars, top, boxes)) return false;
  const onPointer = () => endPodiumIntro();
  window.addEventListener('pointerdown', onPointer, true);
  game.podium = { done, onPointer, padHeld: true, intro: true };
  ui.podiumLabel(standings.slice(0, top.length).map((s) => ({ name: s.name, isPlayer: !!s.isPlayer && !game.config.couch })));
  play('podium');
  return true;
}
/** the podium's own seconds are over (or skipped): the results come up, the podium stays behind them */
function endPodiumIntro() {
  const p = game.podium;
  if (!p || !p.intro) return;
  p.intro = false;
  window.removeEventListener('pointerdown', p.onPointer, true);
  ui.podiumLabel(null);
  if (p.done) p.done();
}
/** takes the podium down (the race is over or thrown away) */
function endPodium(quiet = false) {
  const p = game.podium;
  if (!p) { podium.hide(); return; }
  game.podium = null;
  window.removeEventListener('pointerdown', p.onPointer, true);
  ui.podiumLabel(null);
  podium.hide();
  if (!quiet && p.intro && p.done) p.done();
}
function stepPodium(dt, padFire) {
  const p = game.podium;
  if (p.intro) {
    if (!padFire) p.padHeld = false;
    else if (!p.padHeld) { endPodiumIntro(); }
    // a Quick race / Ranked room starts its next race on a timer: the results and the vote get the last 10 s
    const q = MULTIPLAYER && mp.active && isPublic() ? quickUi() : null;
    const left = q && q.startsAt ? q.startsAt - Date.now() : 0;
    if (podium.time >= PODIUM_SECONDS || (left > 0 && left < 10000)) endPodiumIntro();
  }
  const top = game.race.player;
  focusSun(top.mesh ? top.mesh.position : top.pos);
  camera.clearViewOffset();
  if (game.config && game.config.couch) {
    // split screen: the podium has the whole screen, through the main camera
    camera.aspect = stage.width / stage.height;
  }
  podium.update(dt, camera);
}

function startChampionshipRound() {
  const ch = game.championship;
  ch.scored = false;
  const trackId = ch.order[ch.round];
  const meta = TRACKS.find((t) => t.id === trackId);
  startRace({ ...ch.base, mode: 'championship', trackId, laps: meta.defaultLaps || ch.base.laps || 3 });
}

function toMenu(screen = 'title', opts) {
  closeCouch();
  endRace();
  applyMirror(false);
  ui.setChat(null);
  game.overlay = false;
  game.championship = null;
  game.state = 'menu';
  input.capture = false;
  ui.hideHUD();
  ui.hidePause();
  ui.hideResults();
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  audio.stopMusic();
  audio.startMusic('menu');
  gameCam.resetFly();
  game.preview.screen = screen;
  ui.showMenu(screen, opts);
}

// ---------------------------------------------------------------- split screen (docs/SPLIT-SCREEN.md)
// One screen, 1–6 people, each driving from their phone (pad.html). The session (src/couch/session.js) keeps the seats
// and talks to the phones through the relay; the overlay (src/couch/overlay.js) draws the lobby, the HUD of every view
// and the results. The race is an ordinary Single Race with people only: no bots, stock cars, nothing saved.
const HORNS = ['horn-beep', 'horn-duck', 'horn-truck', 'horn-tune', 'horn-siren', 'horn-beep'];
const couch = {
  /** @type {ReturnType<typeof createCouchSession> | null} */ s: null,
  /** @type {ReturnType<typeof createCouchOverlay> | null} */ ov: null,
  net: null,
  /** per seat: { cam, gc (GameCamera), ctl, mid, midUntil } */
  views: [],
  layoutKey: '',
  hudT: 0,
  shadows: true,
  countdown: '', countdownUntil: 0,
};

function couchOverlay() {
  if (couch.ov) return couch.ov;
  couch.ov = createCouchOverlay(/** @type {HTMLElement} */ (document.getElementById('ui-root')), {
    cars: CARS,
    itemSvg: (id) => itemArtSvg(id),
    powerSvg: (id) => powerArtSvg(id),
    onCount: (n) => { play('ui-select'); couch.s.start(n).catch(() => {}); },
    onPlayers: (n) => { play('ui-move'); couch.s.setCount(n); },
    onLeave: () => { play('ui-back'); closeCouch(); toMenu('main'); },
    onMapStep: (k) => { play('ui-move'); couch.s.pickTrack(k); },
    onStart: () => { if (couch.s.allIn()) couch.s.go(); },
    onBack: () => couch.s.toLobby(),
    onAgain: () => couch.s.go(),
    onCars: () => couch.s.toLobby(),
    onMap: () => couch.s.toMap(),
  });
  return couch.ov;
}

/** the Split screen tile: the player count first, then the room opens */
function openCouch() {
  if (!MULTIPLAYER) return;
  audio.unlock();
  closeCouch();
  ui.hideMenu();
  game.state = 'menu';
  game.preview.screen = 'couch';
  couch.net = createNet({ url: import.meta.env.VITE_RELAY_URL || undefined });
  // the codes point at this game's own address; VITE_PAD_ORIGIN when the phones must use another one (a LAN address)
  const origin = import.meta.env.VITE_PAD_ORIGIN || location.origin;
  couch.s = createCouchSession({
    net: couch.net, cars: CARS, tracks: TRACKS, origin,
    onChange: couchChanged,
    onStart: startCouchRace,
    onHorn: (i) => {
      const car = couchCars()[i];
      play('horn', { kind: HORNS[i] || 'horn-beep', volume: car ? 0.8 : 0.6 });
    },
    onLeave: () => { closeCouch(); toMenu('main'); },
    onEnd: () => {
      // the relay went away: the phones cannot steer any more
      if (game.race && game.config && game.config.couch) leaveCouchRace();
      const s = couch.s;
      if (s) { s.screen = 'count'; couchChanged(); }
    },
  });
  couchOverlay().show(couch.s);
}

function closeCouch() {
  if (!couch.s) return;
  const s = couch.s;
  couch.s = null;
  s.close();
  couch.net = null;
  couch.views = [];
  if (couch.ov) couch.ov.hide();
}

/** the session moved on: its screen on the TV, the track behind it */
function couchChanged() {
  const s = couch.s;
  if (!s) return;
  const inRace = !!(game.race && game.config && game.config.couch);
  if (inRace && s.screen !== 'race' && s.screen !== 'results') leaveCouchRace();
  if (s.screen === 'map') {
    const t = s.track();
    game.preview.screen = 'couch-map';
    // the weather behind the map pick is the race's: 'random' is rolled here (previewConditions) and the race takes it
    if (t) {
      game.preview.trackId = t.id;
      game.preview.conditions = s.weather;
      if (!game.track || game.track.id !== t.id) { clearPreviewCar(); conditions.clear(); loadTrack(t.id); }
      previewConditions();
      s.setRolled(previewRolled(t.id, s.weather) || '');
    }
  } else if (s.screen === 'lobby' || s.screen === 'count') {
    game.preview.screen = 'couch';
    game.preview.conditions = null;
    previewConditions();
  }
  if (s.screen === 'results') couch.ov.show(s, { rows: couchRows() });
  else if (s.screen === 'race' && game.podium && game.podium.intro) { /* the podium has the screen */ }
  else couch.ov.show(s, { rolled: s.weather === 'random' ? s.rolled : null });
}

function couchCars() {
  const r = game.race;
  if (!r) return [];
  return r.seats ? r.seats.map((st) => st.car) : [r.player];
}

function startCouchRace(cfg) {
  audio.unlock();
  couch.ov.hide();
  // the weather the map pick showed; "Again" keeps the last race's
  const prev = game.config && game.config.couch && game.config.trackId === cfg.trackId && game.config.conditions === cfg.conditions ? game.conditions : undefined;
  const rolled = previewRolled(cfg.trackId, cfg.conditions) || prev;
  startRace({
    mode: 'race', couch: true, trackId: cfg.trackId, laps: cfg.laps, conditions: cfg.conditions,
    carId: cfg.seats[0].carId, playerName: cfg.seats[0].name, opponents: 0, difficulty: 1, seats: cfg.seats,
    // the weather the map pick showed
    rolledConditions: rolled,
  });
  setupCouchViews(true);
  couch.countdown = ''; couch.countdownUntil = 0;
  couch.ov.show(couch.s);
}

/** one camera per seat, laid out for the screen (again after a resize) */
function setupCouchViews(fresh) {
  const n = couchCars().length;
  const L = couchLayout(n, stage.width, stage.height);
  couch.layoutKey = `${n}:${stage.width}x${stage.height}`;
  const settings = ui.getSettings ? ui.getSettings() : null;
  if (fresh || couch.views.length !== n) {
    couch.views = L.cells.map(() => {
      const cam = new THREE.PerspectiveCamera(62, 1, 0.2, 1500);
      const gc = new GameCamera(cam);
      gc.shakeEnabled = gameCam.shakeEnabled;
      gc.motion = gameCam.motion;
      if (settings && settings.cameraView) gc.setMode(settings.cameraView);
      return { cam, gc, rect: null, mid: '', midUntil: 0 };
    });
  }
  L.cells.forEach((r, i) => {
    const v = couch.views[i];
    v.rect = r;
    v.cam.aspect = r.w / r.h;
    v.gc.baseFov = fovFor(v.cam.aspect);
    v.cam.updateProjectionMatrix();
  });
  if (fresh) for (const v of couch.views) v.gc.snap();
  // three or more views: no shadow map (each view would draw it again), the soft shadow under each car stays
  couch.shadows = n <= 2 && game.quality !== 'low';
  const sun = game.track && game.track.sun;
  if (sun) sun.castShadow = couch.shadows && game.quality !== 'low';
  if (n > 1) gfx.setSpeed(0);
}

function leaveCouchRace() {
  endRace();
  applyMirror(false);
  game.state = 'menu';
  game.overlay = false;
  input.capture = false;
  ui.hidePause();
  ui.hideHUD();
  ui.hideResults();
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  audio.stopMusic();
  audio.startMusic('menu');
  setupSunShadow(game.track);
  gameCam.resetFly();
  couch.views = [];
}

/** a split-screen race's events: sounds, and the messages in each view */
function wireCouch(race) {
  const seatView = (car) => couch.views[race.seatOf ? (race.seatOf(car) < 0 && car === race.player ? 0 : race.seatOf(car)) : 0];
  const flash = (car, html, secs) => { const v = seatView(car); if (v) { v.mid = html; v.midUntil = performance.now() + secs * 1000; } };
  race.on('countdown', (n) => { couch.countdown = String(n); couch.countdownUntil = performance.now() + 900; audio.play('count'); });
  race.on('go', () => { couch.countdown = 'GO!'; couch.countdownUntil = performance.now() + 900; audio.play('go'); });
  race.on('lap', (car, lapNumber) => {
    if (!seatView(car)) return;
    audio.play('lap', { volume: 0.7 });
    if (lapNumber > 1 && lapNumber <= race.laps) flash(car, `Lap ${lapNumber}`, 1.2);
  });
  race.on('finalLap', (car) => { if (seatView(car)) { audio.play('final-lap', { volume: 0.7 }); flash(car, 'Final lap', 1.8); } });
  race.on('finish', (car, position) => {
    if (!seatView(car)) return;
    audio.play(position === 1 ? 'win' : 'finish');
    flash(car, `${position}${ordinalSuffix(position)}<small>${position === 1 ? 'Winner!' : 'Finished'}</small>`, 9999);
  });
  race.on('pickup', (car) => { if (seatView(car)) audio.play('pickup', { volume: 0.6 }); });
  race.on('fire', () => audio.play('fire', { volume: 0.5 }));
  race.on('hit', (car, itemId) => {
    const dh = DIRT_HITS[itemId];
    if (dh && car.mesh) addDirt(car.mesh, dh[0], dh[1]);
    audio.play(/shock|pulse|zap|snow/i.test(String(itemId)) ? 'zap' : /slick|glue|puddle|goo|balloon/i.test(String(itemId)) ? 'splat' : 'explosion', { volume: 0.6 });
    const v = seatView(car);
    if (v) v.gc.addShake(0.8);
  });
  race.on('boost', (car) => { if (seatView(car)) audio.play('boost', { volume: 0.6 }); });
  race.on('hunted', (car) => { if (seatView(car)) { audio.play('paw-warn', { volume: 0.7 }); flash(car, 'Leader Hunter<small>incoming!</small>', 1.8); } });
  race.on('warp', (car) => {
    const v = seatView(car);
    if (!v) return;
    v.gc.snap();
    audio.play('whoosh', { volume: 0.8 });
    flash(car, 'Warp!', 0.9);
  });
  race.on('skyramp', () => {
    audio.play('meter-full', { volume: 0.8 });
    for (const st of race.seats || []) flash(st.car, 'Sky Ramp ahead!<small>hit it at full speed</small>', 2.2);
  });
  race.on('skylaunch', (car) => {
    const v = seatView(car);
    if (!v) return;
    audio.play('whoosh', { volume: 0.8 });
    audio.play('start-boost', { volume: 0.7 });
    v.gc.addShake(0.6);
    flash(car, 'Sky launch!', 1.2);
  });
  race.on('skyland', (car) => { const v = seatView(car); if (v) { audio.play('trick-land', { volume: 0.7 }); v.gc.addShake(0.5); } });
  race.on('skymiss', (car) => { if (seatView(car)) flash(car, 'Missed it!', 0.9); });
  race.on('skyslow', (car) => { if (seatView(car)) flash(car, 'Too slow!<small>full speed needed</small>', 1.2); });
  race.on('crash', (car, strength) => {
    const v = seatView(car);
    if (!v) return;
    const s = Math.min(1, (strength || 0) / 20);
    audio.play(s > 0.45 ? 'crash' : 'bump', { volume: 0.3 + s * 0.5 });
    v.gc.addShake(s * 0.55);
  });
  race.on('touchdown', (car, impact) => { const v = seatView(car); if (v) { v.gc.addShake(Math.min(1, (impact || 0) / 22) * 0.35); v.gc.addDip(impact || 0); } });
  race.on('special', (car) => { if (seatView(car)) audio.play('special', { volume: 0.7 }); });
  race.on('raceOver', () => couchRaceOver());
}
const ordinalSuffix = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/** the table on the results screen, from the race's standings */
function couchRows() {
  const race = game.race;
  const s = couch.s;
  if (!race || !s) return [];
  const st = race.standings();
  const cars = couchCars();
  return st.filter((e) => cars.includes(e.car)).map((e, i) => {
    const seat = cars.indexOf(e.car);
    return { place: i + 1, name: e.name, car: e.carName, time: e.finished ? e.finishTime : 0, finished: e.finished, color: s.seats[seat] ? s.seats[seat].color : '#fff', seat };
  });
}

function couchRaceOver() {
  if (game.state !== 'racing' && game.state !== 'paused') return;
  const race = game.race;
  game.state = 'results';
  input.capture = false;
  ui.hidePause();
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  const rows = couchRows();
  const places = [];
  for (const r of rows) places[r.seat] = r.place;
  const results = () => { if (couch.s && game.state === 'results' && game.race === race) couch.s.toResults(places); };
  // the top cars on the podium first, over the whole screen (the views and their HUD make room), then the results
  if (startPodium(race.standings(), results)) couch.ov.hide();
  else results();
}

const couchCtl = Array.from({ length: 6 }, () => ({ throttle: 0, steer: 0, handbrake: false, fire: false, special: false }));
const couchCtlN = [1, 2, 3, 4, 5, 6].map((n) => couchCtl.slice(0, n)); // (no array per frame)
const couchMenuView = [{ camera, x: 0, y: 0, w: 1, h: 1 }];
/**
 * A split-screen frame: every seat's controls from its phone, the simulation (held while a phone is lost), one camera
 * per car, the HUD of every view. Drawing is renderCouch(), at the end of the frame.
 */
function couchFrame(dt) {
  const race = game.race, s = couch.s, track = game.track;
  if (!race || !s) return;
  const cars = couchCars();
  if (couch.views.length !== cars.length || couch.layoutKey !== `${cars.length}:${stage.width}x${stage.height}`) {
    setupCouchViews(couch.views.length !== cars.length);
    couch.ov.relayout(s);
  }
  const n = cars.length;
  let padFire = false;
  for (let i = 0; i < n; i++) {
    s.controls(i, couchCtl[i]);
    if (couchCtl[i].fire || couchCtl[i].special) padFire = true;
    if (race.state === 'countdown') couchCtl[i].throttle = 0; // (auto-gas would burn out the rocket start)
    if (game.state !== 'racing') { const c = couchCtl[i]; c.throttle = 0; c.steer = 0; c.handbrake = false; c.fire = false; c.special = false; }
  }
  const lost = s.lostSeats();
  const held = game.state === 'racing' && lost.length > 0 && race.state !== 'finished';
  if (game.state === 'racing' && !held) {
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 0.01));
    const h = dt / steps;
    const ctl = couchCtlN[n - 1];
    for (let i = 0; i < steps; i++) race.update(h, ctl);
  } else if (game.state === 'results') {
    // after the race the cars drive on by themselves under the results
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 0.01));
    for (let i = 0; i < steps; i++) race.update(dt / steps, couchCtlN[n - 1]);
  }
  if (!held && game.state !== 'paused') {
    if (track.setHazardTime) track.setHazardTime(race.clock != null ? race.clock : race.time);
    track.update(dt, time);
    if (game.podium) {
      // the cars stand on the podium: no tyre marks or trails from where the race has them
      for (const c of race.cars) { skids.track(c, 0); trails.emit(c, 0, 0, dt); }
      skids.update(dt);
      trails.update(dt);
    } else updateCarFx(race, dt);
  }
  if (game.podium) stepPodium(game.state === 'paused' ? 0 : dt, padFire);
  const live = !held && game.state !== 'paused';
  for (let i = 0; i < n; i++) couch.views[i].gc.follow(cars[i], live ? dt : 0, track);
  conditions.update(live ? dt : 0, couch.views[0].cam, race.cars);
  // the engine you hear: the fastest of the people's cars
  let loud = null, best = -1;
  for (const c of cars) { const r = Math.abs(c.speed) / ((c.def && c.def.topSpeed) || 35); if (r > best) { best = r; loud = c; } }
  if (loud && game.state === 'racing' && !held) {
    audio.setEngine({ rpm: Math.min(1.2, best), throttle: race.state === 'countdown' ? 0 : 1, active: true });
    audio.setSkid(cars.some((c) => c.drifting && c.onGround) ? 0.6 : 0);
  } else {
    audio.setEngine({ rpm: 0, throttle: 0, active: false });
    audio.setSkid(0);
  }
  // HUD: the views, the spare cell, the phones
  const now = performance.now();
  const cd = now < couch.countdownUntil ? couch.countdown : '';
  const list = cars.map((car, i) => {
    const inf = race.info(car);
    const v = couch.views[i];
    const msg = now < v.midUntil ? v.mid : '';
    const mid = cd || msg || (inf.wrongWay && !inf.finished ? 'Wrong way' : '');
    const it = inf.item || null; // (the item itself, { id, name, ... })
    const d = {
      place: inf.position, n: inf.total, lap: inf.lap, laps: inf.laps, item: it ? it.id : null, meter: inf.meter || 0, ready: !!inf.meterReady,
      mid, lost: lost.some((x) => x.index === i),
    };
    // the phone shows the item held and the car's power (what it is, and when it is ready)
    const pw = powerFor(car.def.powerCar || car.def.id);
    d.pw = pw.id; d.pwName = pw.name;
    s.hud(i, {
      place: d.place, n: d.n, lap: d.lap, laps: d.laps, item: d.item, itemName: it ? it.name : null,
      meter: inf.meterReady ? 1 : d.meter, pw: pw.id, pwName: pw.name, done: !!inf.finished,
    }, dt);
    return d;
  });
  // every view's own minimap, heading-up, every frame (like the single race HUD)
  const skyUp = race.sky && race.sky.active;
  couch.ov.minimaps(track.minimap, cars.map((c, i) => ({ x: c.pos.x, z: c.pos.z, heading: c.heading, color: (s.seats[i] && s.seats[i].color) || '#fff' })),
    skyUp ? { x: skyUp.mesh.position.x, z: skyUp.mesh.position.z } : null);
  couch.hudT -= dt;
  if (couch.hudT <= 0) {
    couch.hudT = 0.1;
    const order = race.standings().filter((e) => cars.includes(e.car));
    couch.ov.race(list, {
      points: track.minimap,
      cars: cars.map((c, i) => ({ x: c.pos.x, z: c.pos.z, color: (s.seats[i] && s.seats[i].color) || '#fff' })),
      standings: order.map((e) => ({ name: e.name, color: (s.seats[cars.indexOf(e.car)] || {}).color || '#fff' })),
      pause: held ? `Waiting for ${lost.map((x) => x.name || 'Player ' + (x.index + 1)).join(', ')}` : '',
    });
  }
}

/** draw the views: one pass each; the sun's shadow and the rain move to each view's car just before it */
const couchRects = [];
function renderCouch() {
  const cars = couchCars();
  const views = couch.views;
  if (!cars.length || views.length !== cars.length || game.podium) {
    // (the podium: the main camera, over the whole screen)
    if (game.podium) { camera.aspect = stage.width / stage.height; camera.updateProjectionMatrix(); }
    gfx.render(0);
    return;
  }
  if (views.length === 1) {
    // one player: the full picture, post-processing and all, as in Single Race
    camera.position.copy(views[0].cam.position);
    camera.quaternion.copy(views[0].cam.quaternion);
    camera.fov = views[0].cam.fov;
    camera.aspect = stage.width / stage.height;
    camera.updateProjectionMatrix();
    focusSun(cars[0].pos);
    gfx.render(0);
    return;
  }
  couchRects.length = views.length;
  for (let i = 0; i < views.length; i++) {
    const r = views[i].rect;
    couchRects[i] = { camera: views[i].cam, x: r.x, y: r.y, w: r.w, h: r.h };
  }
  gfx.renderViews(couchRects, (i) => {
    if (couch.shadows) focusSun(cars[i].pos);
    if (i > 0) conditions.update(0, views[i].cam, null);
  });
  // (the main camera stands at seat 1's view: sounds and effects that ask where "the camera" is)
  camera.position.copy(views[0].cam.position);
  camera.quaternion.copy(views[0].cam.quaternion);
}

// ---------------------------------------------------------------- multiplayer
function lobbyPlayers() {
  if (!MULTIPLAYER) return [];
  return net.peers.map((p) => ({ id: p.id, name: p.name, carId: (p.meta && p.meta.carId) || CARS[0].id, isHost: !!p.isHost, isYou: p.id === net.id, pid: p.pid || null, tag: p.tag || null }));
}

function showLobby() {
  if (!MULTIPLAYER) return;
  endRace();
  game.overlay = false;
  game.state = 'menu';
  input.capture = false;
  ui.hideHUD();
  ui.hidePause();
  ui.hideResults();
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  audio.stopMusic();
  audio.startMusic('menu');
  gameCam.resetFly();
  const settings = (net.room && net.room.settings) || mp.settings;
  mp.settings = settings;
  ui.showLobby({ code: net.code, joinUrls: mp.joinUrls || [], isHost: net.isHost, players: lobbyPlayers(), settings, status: lobbyStatus(),
    quick: quickUi(), vote: voteUi() });
  ui.setChat({ placement: 'lobby' });
  onPreview({ screen: 'lobby', trackId: roomTrackId(settings) });
  net.joinUrls().then((urls) => { mp.joinUrls = urls; ui.updateLobby({ joinUrls: urls }); }).catch(() => {});
}

/** lobby status line: ping, and a note for somebody who joined while the others are still racing */
function lobbyStatus(ms) {
  const ping = ms != null ? `ping ${Math.round(ms)} ms` : '';
  if (!net.isHost && net.room && net.room.locked) return ['Race in progress — you race in the next one', ping].filter(Boolean).join(' · ');
  return ping ? `Connected · ${ping}` : null;
}

function chatSystem(text) {
  ui.addChat({ text, system: true });
}

function mpEnter(promise) {
  if (!MULTIPLAYER) return;
  audio.unlock();
  promise.then(() => {
    mp.active = true;
    mp.peerIds = net.peers.map((p) => p.id);
    mp.names = Object.fromEntries(net.peers.map((p) => [p.id, p.name]));
    mp.votes = {};
    mp.myVote = null;
    mp.goAt = 0;
    mp.stoppedSeen = (net.room && net.room.stopped) | 0;
    mp.hostId = (net.peers.find((p) => p.isHost) || {}).id || null;
    ui.clearChat();
    if (net.isHost && isPublic()) {
      // a new public room: the next race is on a voted track, three laps, bots in the empty seats
      mp.settings = { trackId: TRACKS[Math.floor(Math.random() * TRACKS.length)].id, laps: QUICK_LAPS, difficulty: 1, bots: 7 };
      // (a Quick battle room: the vote picks the arena)
      if (roomBattle(mp.settings)) Object.assign(mp.settings, { mode: 'battle', arenaId: ARENAS[Math.floor(Math.random() * ARENAS.length)].id });
      net.setRoomState({ settings: mp.settings, locked: false });
      newVote(null);
    } else if (net.isHost) net.setRoomState({ settings: mp.settings, locked: false });
    showLobby();
    chatSystem(isPublic() ? (roomCup() ? 'Weekend cup: four races on set tracks, points for every race. The first race starts when the timer runs out.' : roomBattle(mp.settings) ? 'Quick battle: the battle starts when the timer runs out. Vote for the arena.' : 'Quick race: the race starts when the timer runs out. Vote for the track.') + ' Chat is only for this session and is not saved.'
      : net.isHost ? `Room ${net.code} is open. Chat is only for this session and is not saved.` : 'Chat is only for this session and is not saved.');
  }).catch((e) => {
    mp.active = false;
    ui.showMpError((e && e.message) || 'Could not connect');
  });
}

function mpLeave() {
  if (!MULTIPLAYER) return;
  if (!mp.active && !net.connected) return;
  mp.active = false;
  ui.setChat(null);
  ui.clearChat();
  try { net.leave(); } catch (e) { /* already closed */ }
}

function mpStart(settings) {
  if (!MULTIPLAYER) return;
  if (!net.isHost) return;
  mp.settings = { ...mp.settings, ...settings };
  const me = net.peers.find((p) => p.id === net.id) || {};
  const remotes = net.peers.filter((p) => p.id !== net.id).slice(0, 7)
    .map((p) => ({ id: p.id, name: p.name, carId: (p.meta && p.meta.carId) || CARS[0].id, build: (p.meta && p.meta.build) || null }));
  const opponents = Math.min(11, remotes.length + Math.max(0, mp.settings.bots | 0)); // 12 cars at most (MAX_CARS in race-core)
  const battle = roomBattle(mp.settings);
  const cup = roomCup();
  const cfg = {
    mode: battle ? 'battle' : 'race', trackId: roomTrackId(mp.settings), laps: mp.settings.laps, difficulty: mp.settings.difficulty,
    mirror: !battle && !isPublic() && !!mp.settings.mirror, // (a private room's choice; public rooms race the normal tracks)
    // rolled once (on the track screen, when the host saw it there), sent to all
    conditions: battle ? 'day' : mpConditions(isPublic() ? 'random' : mp.settings.conditions || 'random', roomTrackId(mp.settings)),
    carId: (me.meta && me.meta.carId) || CARS[0].id, playerName: me.name || 'Host', opponents,
    net: { role: 'host', localId: net.id, remotes },
    botNames: cup && Array.isArray(cup.standings) ? cup.standings.filter((x) => x.isBot).map((x) => x.name) : undefined, // the same bots all cup long
  };
  if (cup && !(cup.race | 0)) mp.cupWon = null; // a new cup starts
  mp.votes = {};
  mp.myVote = null;
  mp.goAt = 0;
  net.setRoomState({ settings: mp.settings, locked: true, vote: null });
  startRace(cfg);
  net.send('start', startMsg());
}

/** the conditions of the host's next race: what the lobby showed the host, else a fresh roll */
function mpConditions(choice, trackId) {
  return previewRolled(trackId, choice) || rollCondition(choice, trackId);
}

/** host: the 'start' message for the running race. Somebody who is not in its roster spectates it. */
function startMsg() {
  const cfg = game.config;
  return { mode: game.mode === 'battle' ? 'battle' : 'race', trackId: cfg.trackId, laps: cfg.laps, difficulty: cfg.difficulty, mirror: !!cfg.mirror, conditions: game.conditions, roster: game.race.getRoster() };
}

// ---- Quick race (public rooms) and the vote for the next track
const QUICK_LAPS = 3;
const VOTE_GO_MS = 3000; // a private room: everybody voted -> the next race starts this soon
const QUICK_SEATS_TOTAL = 8; // cars in a public room's race: humans, then bots
const trackName = (id) => (TRACKS.find((t) => t.id === id) || ARENAS.find((t) => t.id === id) || { name: id }).name;
const isPublic = () => !!(MULTIPLAYER && net && net.room && net.room.quick);
/** a room that plays Battery battles: a public Quick battle room, or a private one whose host chose the mode */
const roomBattle = (settings) => (isPublic() ? net.room.quick.mode === 'battle' : !!settings && settings.mode === 'battle') && ARENAS.length > 0;
/** the weekend cup a public cup room plays ({ name, tracks, laps, race, races, standings, final }), or null */
const roomCup = () => (isPublic() && net.room.quick.mode === 'cup' && net.room.quick.cup) || null;
/** a cup races set tracks: the one of its next race */
const cupTrackId = (cup) => {
  const list = Array.isArray(cup.tracks) ? cup.tracks : [];
  const id = list[(cup.race | 0) % Math.max(1, list.length)];
  return TRACKS.some((t) => t.id === id) ? id : TRACKS[0].id;
};
/** the arena (battle), the cup's next track, or the track the room plays next */
const roomTrackId = (settings) => {
  const cup = roomCup();
  if (cup) return cupTrackId(cup);
  return roomBattle(settings) ? (ARENAS.find((a) => a.id === settings.arenaId) || ARENAS[0]).id : settings.trackId;
};
/** the cup as the lobby and the results show it, or null */
function cupUi() {
  const c = roomCup();
  if (!c) return null;
  const mine = ONLINE && online && online.profile ? online.profile.id : null;
  const rows = (list) => (Array.isArray(list) ? list : []).slice(0, 12)
    .map((x, i) => ({ place: i + 1, name: String(x.name || '').slice(0, 24), points: x.points | 0, isBot: !!x.isBot, you: !!(mine && x.pid === mine) }));
  return {
    name: String(c.name || 'Weekend Cup'), race: c.race | 0, races: (c.races | 0) || 4, laps: (c.laps | 0) || QUICK_LAPS,
    tracks: (Array.isArray(c.tracks) ? c.tracks : []).map((id) => ({ id, name: trackName(id) })), next: trackName(cupTrackId(c)),
    standings: rows(c.standings), final: c.final ? rows(c.final) : null, won: mp.cupWon,
  };
}
const hostPeer = () => (MULTIPLAYER && net ? net.peers.find((p) => p.isHost) : null) || null;

/** public room: { mode, startsAt (Date.now() clock) or null while a race runs, seats } */
function quickUi() {
  const q = isPublic() ? net.room.quick : null;
  return q ? { mode: ['ranked', 'battle', 'cup'].includes(q.mode) ? q.mode : 'casual', startsAt: q.startsAt || null, seats: q.seats | 0, cup: cupUi() } : null;
}
/** the vote as the menus show it: { options: [{ id, name, votes }], mine, go, voters, total } or null */
function voteUi() {
  const v = MULTIPLAYER && net && net.room ? net.room.vote : null;
  if (!v || !Array.isArray(v.options)) return null;
  const counts = v.counts && typeof v.counts === 'object' ? v.counts : {};
  const options = v.options.filter((id) => TRACKS.some((t) => t.id === id) || isArena(id)).map((id) => ({ id, name: trackName(id), votes: Math.max(0, counts[id] | 0) }));
  return { options, mine: mp.myVote, go: !!v.go, voters: options.reduce((a, o) => a + o.votes, 0), total: net.peers.length };
}
function onVoteChanged() {
  const vote = voteUi(), quick = quickUi();
  ui.updateLobby({ vote, quick });
  ui.updateResults({ vote, quick });
}
/** host: three tracks to vote on; after a race the one just raced comes first ("race again") */
function newVote(lastTrackId) {
  if (!net.isHost) return;
  if (roomCup()) { // a cup races set tracks: nothing to vote on
    mp.votes = {};
    mp.myVote = null;
    mp.goAt = 0;
    if (net.room && net.room.vote) net.setRoomState({ vote: null });
    onVoteChanged();
    return;
  }
  // (a battle room votes for its next arena)
  const pool = (roomBattle(mp.settings) ? ARENAS : TRACKS).map((t) => t.id).filter((id) => id !== lastTrackId);
  const options = lastTrackId ? [lastTrackId] : [];
  while (options.length < 3 && pool.length) options.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  const prev = net.room && net.room.vote;
  mp.votes = {};
  mp.myVote = null;
  mp.goAt = 0;
  net.setRoomState({ vote: { n: ((prev && prev.n) | 0) + 1 + Math.floor(Math.random() * 1000), options, counts: {}, go: false } });
  onVoteChanged();
}
/** host: count the votes of the players still here and tell everybody; a private room starts once all voted */
function publishVote() {
  const v = net.room && net.room.vote;
  if (!net.isHost || !v) return;
  const here = new Set(net.peers.map((p) => p.id));
  const counts = {};
  for (const [pid, t] of Object.entries(mp.votes)) if (here.has(pid) && v.options.includes(t)) counts[t] = (counts[t] | 0) + 1;
  const all = net.peers.length > 0 && net.peers.every((p) => v.options.includes(mp.votes[p.id]));
  const go = !isPublic() && all;
  if (go && !mp.goAt) mp.goAt = Date.now() + VOTE_GO_MS;
  else if (!go) mp.goAt = 0;
  net.setRoomState({ vote: { ...v, counts, go } });
  onVoteChanged();
}
function winningTrack() {
  const v = net.room && net.room.vote;
  if (!v || !Array.isArray(v.options) || !v.options.length) return roomTrackId(mp.settings);
  let best = v.options[0], most = -1;
  for (const id of v.options) {
    const c = (v.counts && v.counts[id]) | 0;
    if (c > most) { most = c; best = id; }
  }
  return best;
}
function vote(trackId) {
  if (!MULTIPLAYER || !mp.active) return;
  const v = net.room && net.room.vote;
  if (!v || !v.options.includes(trackId)) return;
  mp.myVote = trackId;
  if (net.isHost) {
    mp.votes[net.id] = trackId;
    publishVote();
  } else {
    const h = hostPeer();
    if (h) net.send('vote', { trackId, n: v.n }, h.id);
    onVoteChanged();
  }
}
/** host: the timer ran out (public) or everybody voted (private): race on the winning track */
function voteStart() {
  const cup = roomCup();
  const id = cup ? cupTrackId(cup) : winningTrack();
  const where = roomBattle(mp.settings) ? { arenaId: id } : { trackId: id };
  const settings = isPublic()
    ? { ...mp.settings, ...where, laps: cup ? (cup.laps | 0) || QUICK_LAPS : QUICK_LAPS, difficulty: 1, bots: Math.max(0, QUICK_SEATS_TOTAL - net.peers.length) }
    : { ...mp.settings, ...where };
  mpStart(settings);
}
if (MULTIPLAYER) {
  setInterval(() => {
    if (!mp.active || !net.connected || !net.isHost || net.room.locked) return;
    if (game.state !== 'menu' && game.state !== 'results') return; // a race of this room runs
    if (isPublic()) {
      const at = net.room.quick.startsAt;
      if (at && Date.now() >= at && net.peers.length) voteStart();
    } else if (mp.goAt && Date.now() >= mp.goAt) voteStart();
  }, 250);
}

// ---- reactions: keys 1-6 in a race (or the reaction button): a bubble over the car and a chat line
function sendReaction(k) {
  k |= 0;
  if (!MULTIPLAYER || !mp.active || !net.connected || k < 0 || k >= REACTIONS.length) return;
  const now = performance.now();
  if (now - mp.reactAt < 1200) return; // one every 1.2 s
  mp.reactAt = now;
  net.send('react', { k });
  showReaction(net.id, k);
}
function showReaction(fromId, k) {
  k = Number.isInteger(k) ? k : -1;
  const r = REACTIONS[k];
  if (!r) return;
  // three a few seconds from one player at most: more is noise
  const now = performance.now();
  const seen = mp.reactSeen[fromId] || (mp.reactSeen[fromId] = []);
  while (seen.length && now - seen[0] > 4000) seen.shift();
  if (seen.length >= 3) return;
  seen.push(now);
  const self = fromId === net.id;
  const name = self ? 'You' : (net.peers.find((p) => p.id === fromId) || {}).name || mp.names[fromId] || 'Player';
  ui.addChat({ name, text: r.text, self, react: r.color });
  const race = game.race;
  if (race && game.state === 'racing') {
    let car = null;
    if (self) car = race.player;
    else if (race.getRoster) {
      const row = race.getRoster().find((x) => x.netId === fromId);
      car = row ? race.cars[row.index] : null;
    }
    if (car) nameTags.react(car, r.text, r.color);
  }
}

function sendChat(text) {
  if (!MULTIPLAYER || !mp.active || !net.connected) return;
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
  if (!clean) return;
  const now = performance.now();
  if (now - mp.chatAt < 400) return; // no flooding
  mp.chatAt = now;
  net.send('chat', { text: clean });
  const me = net.peers.find((p) => p.id === net.id);
  ui.addChat({ name: (me && me.name) || 'You', text: clean, self: true });
}

// All multiplayer glue below is dropped from the bundle when the flag is off.
if (MULTIPLAYER) {
  net.on('message', (type, data, fromId) => {
    if (!mp.active) return;
    if (type === 'r') {
      if (game.race && game.race.netReceive) game.race.netReceive(data, fromId);
    } else if (type === 'start' && !net.isHost && data && Array.isArray(data.roster)) {
      // not in the roster = joined while this race was running: watch it as a spectator
      const mine = data.roster.find((r) => r.netId === net.id);
      if (!mine && game.state !== 'menu') return; // already racing / on the results: a stray copy
      startRace({
        mode: data.mode === 'battle' ? 'battle' : 'race', trackId: data.trackId, laps: data.laps, difficulty: data.difficulty, mirror: data.mirror === true,
        conditions: ['day', 'night', 'rain'].includes(data.conditions) ? data.conditions : 'day', carId: mine ? mine.carId : CARS[0].id,
        playerName: mine ? mine.name : 'Spectator', opponents: data.roster.length - 1,
        net: { role: 'client', localId: net.id, roster: data.roster },
      });
      if (!mine) ui.flashMessage('SPECTATING', 1400);
    } else if (type === 'chat' && data && typeof data.text === 'string') {
      // the sender's name comes from the relay's peer list, never from the message itself
      const text = data.text.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
      if (!text) return;
      ui.addChat({ name: (net.peers.find((p) => p.id === fromId) || {}).name || mp.names[fromId] || 'Player', text });
      audio.play('ui-move');
    } else if (type === 'lobby' && !net.isHost) {
      showLobby();
    } else if (type === 'vote' && net.isHost && data && typeof data.trackId === 'string') {
      const v = net.room.vote;
      if (v && v.options.includes(data.trackId) && (data.n | 0) === v.n) {
        mp.votes[fromId] = data.trackId;
        publishVote();
      }
    } else if (type === 'react' && data) {
      showReaction(fromId, data.k);
    } else if (type === 'horn') {
      hornFrom(fromId);
    }
  });
  // the relay saved the race to the match history: what it paid
  net.on('reward', (r) => { if (ONLINE && online) online.noteReward(r); });
  // a race of the weekend cup was counted (the room's state with the new table follows); after the last one: what it won
  net.on('cup', (c) => {
    if (!mp.active) return;
    const lead = c.standings[0];
    if (c.final) {
      const y = c.you;
      mp.cupWon = y ? { place: y.place | 0, trophy: y.trophy || null, xp: y.xp | 0, drops: y.drops | 0 } : null;
      if (y && ONLINE && online) online.noteCup(y);
      chatSystem('The cup is over.' + (lead ? ' ' + lead.name + ' wins it with ' + (lead.points | 0) + ' points.' : '') + ' A new cup starts in this room.');
      if (y && y.trophy) audio.play('medal', { tier: y.place === 1 ? 3 : y.place === 2 ? 2 : 1 });
    } else if (lead) chatSystem('Race ' + (c.race | 0) + ' of the cup is done. ' + lead.name + ' leads with ' + (lead.points | 0) + ' points.');
    onVoteChanged();
  });
  net.on('peers', () => {
    if (!mp.active) return;
    const ids = net.peers.map((p) => p.id);
    if (net.isHost && game.race && game.race.dropRemote) {
      for (const id of mp.peerIds) if (!ids.includes(id)) game.race.dropRemote(id);
    }
    const racing = net.isHost && game.state === 'racing' && game.race && game.race.netRole === 'host';
    for (const p of net.peers) {
      if (mp.peerIds.includes(p.id) || p.id === net.id) continue;
      // joined while the race is running: send it the race; it is not in the roster, so it spectates
      if (racing) net.send('start', startMsg(), p.id);
      chatSystem(`${p.name || 'A player'} joined${net.room && net.room.locked ? ' (spectating until the next race)' : ''}`);
    }
    for (const id of mp.peerIds) if (!ids.includes(id) && id !== net.id) chatSystem(`${mp.names[id] || 'A player'} left`);
    mp.peerIds = ids;
    for (const p of net.peers) mp.names[p.id] = p.name;
    // a new host (public rooms hand the room over): it takes the vote, the others tell it their pick again
    const h = hostPeer();
    const hid = h ? h.id : null;
    if (hid !== mp.hostId) {
      const was = mp.hostId;
      mp.hostId = hid;
      if (was && h) {
        if (net.isHost) {
          mp.votes = {};
          if (mp.myVote) mp.votes[net.id] = mp.myVote;
          if (net.room.settings) mp.settings = { ...mp.settings, ...net.room.settings };
          chatSystem('The host left. You host the room now.');
          if (!net.room.locked) {
            if (net.room.vote) publishVote();
            else if (isPublic()) newVote(null);
          }
          if (game.state === 'menu' && ui.isLobbyVisible()) showLobby();
        } else {
          chatSystem(`The host left. ${h.name || 'Another player'} hosts the room now.`);
          if (mp.myVote && net.room.vote) net.send('vote', { trackId: mp.myVote, n: net.room.vote.n }, hid);
        }
      }
    } else if (net.isHost && net.room.vote && !net.room.locked) publishVote();
    ui.updateLobby({ players: lobbyPlayers(), isHost: net.isHost });
    onVoteChanged();
  });
  net.on('room', (room) => {
    if (!mp.active || !room) return;
    // the host left in the middle of a race: it is over for everybody, back to the room
    if ((room.stopped | 0) > mp.stoppedSeen) {
      mp.stoppedSeen = room.stopped | 0;
      if (game.state === 'racing' || game.state === 'paused' || game.state === 'results' || (game.race && game.race.netRole)) {
        showLobby();
        chatSystem('The host left, so that race was stopped.');
        if (net.isHost && isPublic() && !room.vote) newVote(null);
      }
    }
    onVoteChanged();
    // the host made these settings: its own echo would only roll the lobby back to an older pick
    if (net.isHost || !room.settings) return;
    mp.settings = room.settings;
    ui.updateLobby({ settings: room.settings });
    if (game.state === 'menu' && ui.isLobbyVisible()) onPreview({ screen: 'lobby', trackId: roomTrackId(room.settings) });
  });
  net.on('ping', (ms) => { if (mp.active) ui.updateLobby({ status: lobbyStatus(ms) }); });
  net.on('close', (info) => {
    if (!mp.active) return;
    mp.active = false;
    ui.clearChat();
    toMenu('mp');
    ui.showMpError(`Disconnected: ${(info && info.reason) || 'connection lost'}`);
  });
}

function closeOverlay() {
  if (!game.overlay) return;
  game.overlay = false;
  ui.hidePause();
}

function pause() {
  if (game.state !== 'racing') return;
  if (performance.now() - game.lastResume < 250) return;
  if (mp.active) {
    // A network race cannot be frozen: show the menu on top while the race keeps running.
    if (game.overlay) return;
    game.overlay = true;
    input.capture = false;
    input.clear();
    setTimeout(() => { if (game.overlay) ui.showPause({ multiplayer: true }); }, 0);
    return;
  }
  game.state = 'paused';
  input.capture = false;
  audio.setEngine({ rpm: 0, throttle: 0, active: false });
  audio.setSkid(0);
  // Deferred so the same key event cannot immediately close the overlay again.
  setTimeout(() => { if (game.state === 'paused') ui.showPause({ tutorial: !!(game.config && game.config.tutorial) }); }, 0);
}

function resume() {
  if (game.overlay) {
    closeOverlay();
    game.lastResume = performance.now();
    input.capture = true;
    input.clear();
    return;
  }
  if (game.state !== 'paused') return;
  game.state = 'racing';
  game.lastResume = performance.now();
  input.capture = true;
  input.clear();
  ui.hidePause();
}

// ---------------------------------------------------------------- UI
const ui = createUI(document.getElementById('ui-root'), {
  tracks: TRACKS,
  arenas: ARENAS,
  cars: CARS,
  items: ITEMS.filter((it) => !it.retired),
  progress,
  online,
  presence,
  handlers: {
    onStart(config) {
      audio.unlock();
      if (!progress.isCarUnlocked(config.carId)) config = { ...config, carId: CARS.find((c) => progress.isCarUnlocked(c.id)).id };
      if (config.mode === 'championship') {
        game.championship = { round: 0, order: TRACKS.map((t) => t.id), points: new Map(), base: { ...config }, scored: false };
        startChampionshipRound();
      } else {
        game.championship = null;
        const trackId = config.trackId || TRACKS[0].id;
        startRace({ ...config, trackId, rolledConditions: previewRolled(trackId, config.conditions) }); // (as the track screen showed it)
      }
    },
    onPreview,
    onCouch: openCouch,
    /** mirror mode opens at driver level 10 (online), or after MIRROR_RACES single-player races without an account */
    mirrorState() {
      const c = ONLINE && online.profile ? online.careerInfo : null;
      const level = c && c.level ? c.level.level | 0 : 0;
      const open = progress.unlockAll || level >= MIRROR_LEVEL || (!c && progress.races >= MIRROR_RACES);
      return { open, hint: c ? `Reach driver level ${MIRROR_LEVEL}` : `Finish ${MIRROR_RACES} races (${Math.min(progress.races, MIRROR_RACES)}/${MIRROR_RACES})` };
    },
    onResume: resume,
    onPhoto: openPhoto,
    onRestart() {
      if (!game.config || mp.active) return;
      if (couch.s && game.config.couch) { couch.s.go(); return; }
      if (game.championship) startChampionshipRound();
      // after the guided race, "Race again" is an ordinary race on the same track
      else if (game.config.tutorial) startRace({ ...game.config, tutorial: false, laps: 3, opponents: 5 });
      else startRace({ ...game.config, rolledConditions: game.conditions }); // (the same weather again)
    },
    onQuit() {
      // split screen: back to the cars, everyone still connected
      if (couch.s && game.config && game.config.couch) { leaveCouchRace(); couch.s.toLobby(); return; }
      if (game.config && game.config.tutorial && !mp.active) { leaveTutorial(); return; }
      mpLeave(); toMenu('main');
    },
    /** a new player's first race is the guided one: nothing raced yet and the tutorial neither played nor skipped */
    tutorialDue() { return !tutorialDone() && progress.races === 0 && !/[?&]notutorial\b/.test(location.search); },
    onTutorial: startTutorial,
    onTutorialSkip: leaveTutorial,
    onLeaderboard() { if (ONLINE && !mp.active) toMenu('boards', { trackId: game.track ? game.boardId || game.track.id : undefined }); },
    onMpHost({ playerName, carId }) { mpEnter(net.host({ name: playerName || 'Host', meta: mpMeta(carId), auth: mpAuth() })); },
    onMpQuick({ playerName, carId, mode }) {
      mpEnter(net.quick({ name: playerName || 'Player', meta: mpMeta(carId), auth: mpAuth(), mode }));
    },
    onMpVote(trackId) { vote(trackId); },
    onInviteFriend(playerId) { if (MULTIPLAYER && mp.active) net.invite(playerId); },
    onLobbyNote(text) { if (MULTIPLAYER && mp.active) ui.addChat({ name: 'Room', text, system: true }); },
    onInviteAccept(inv) { acceptInvite(inv); },
    onReact(k) { sendReaction(k); },
    onMpJoin({ code, playerName, carId }) { mpEnter(net.join(code, { name: playerName || 'Player', meta: mpMeta(carId), auth: mpAuth() })); },
    onMpLeave() { mpLeave(); },
    onMpCar({ carId }) { if (MULTIPLAYER && mp.active) net.setMeta(mpMeta(carId)); },
    onMpSettings(settings) {
      if (!MULTIPLAYER || !mp.active || !net.isHost) return;
      mp.settings = { ...mp.settings, ...settings };
      net.setRoomState({ settings: mp.settings });
      onPreview({ screen: 'lobby', trackId: roomTrackId(mp.settings) });
    },
    onMpStart(settings) { mpStart(settings || mp.settings); },
    onChatSend(text) { sendChat(text); },
    onSpectate(dir) { spectate(dir); },
    onMpLobby() {
      if (!MULTIPLAYER || !mp.active) { toMenu('main'); return; }
      if (net.isHost) { net.setRoomState({ locked: false }); net.send('lobby', {}); }
      showLobby();
    },
    onNextRace() {
      const ch = game.championship;
      if (!ch) return;
      if (ch.round >= ch.order.length - 1) { toMenu('main'); return; }
      ch.round += 1;
      startChampionshipRound();
    },
    onSettings: applySettings,
    onPauseRequest() { if (game.state === 'racing' && !game.overlay) pause(); },
    onCameraRequest() { if (game.state === 'racing') cycleCamera(); },
    onResetRequest() { if (game.state === 'racing') resetPlayer(); },
    onUiSound(name, opts) { audio.unlock(); audio.play(name, opts); },
  },
});

// Cloud save (docs/DATABASE.md 3.4): the progress of a profile is kept on the server too. At the start the two
// copies are merged; after that every change is sent, a few seconds later.
if (ONLINE) {
  let pushTimer = null;
  let synced = null; // the profile whose save has been read
  const push = () => {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { if (online.profile && synced === online.profile.id) online.pushSave(progress.data); }, 3000);
  };
  const sync = async () => {
    const p = online.profile;
    if (!p || synced === p.id || online.state !== 'ok') return;
    synced = p.id;
    const r = await online.pullSave();
    if (!r.ok) { synced = null; return; }
    if (r.progress) progress.adopt(r.progress);
    online.pushSave(progress.data);
  };
  progress.onChange(push);
  online.onChange(() => { if (!online.profile) synced = null; else sync(); });
}

// The server answered for a lap while the player is still driving: say where it stands on the board.
if (ONLINE) {
  let shownAt = 0;
  online.onChange(() => {
    if (game.state !== 'racing' || game.mode !== 'timetrial' || !game.track) return;
    const r = online.lapResult(game.boardId || game.track.id);
    if (!r || r.at === shownAt) return;
    shownAt = r.at;
    if ('rejected' in r || !r.kept || r.rank == null || r.bestMs !== r.lapMs) return;
    popup(r.rank === 1 ? 'TRACK RECORD!' : `LEADERBOARD  ${r.rank} OF ${r.total}`, { kind: 'bonus' });
  });
}

// ---- what the relay offers beyond rooms: Quick race / Ranked ('quick'), friends ('presence'), parties ('party')
let mpFeatures = [];
const loadFeatures = () => (MULTIPLAYER ? net.features() : Promise.resolve([])).then((f) => {
  mpFeatures = f;
  ui.setMpFeatures(f);
  return f;
});
const mpReady = loadFeatures();
// asked while offline: ask again once the network is back
if (MULTIPLAYER && typeof window !== 'undefined') window.addEventListener('online', () => { if (!mpFeatures.length) loadFeatures().then(() => { if (presence) presence.setMe(online.profile ? online.profile.id : null); }); });

// ---- friends: the presence socket follows the profile; invites and the party leader's room
/** a friend's invite (Join on the toast): a room by its code, or their party */
function acceptInvite(inv) {
  if (!MULTIPLAYER || !inv) return;
  if (inv.kind === 'party') { if (presence) presence.joinParty(inv.from.id); return; }
  if (!inv.code) return;
  goToRoom(inv.code);
}
/** leave whatever runs (a race, another room) and join `code` with the car picked last */
function goToRoom(code) {
  if (mp.active && net.code === String(code).toUpperCase()) return;
  if (mp.active || net.connected) mpLeave();
  if (game.state !== 'menu') toMenu('mp');
  ui.joinRoom(code);
}
if (presence) {
  const follow = () => {
    presence.setMe(online.profile ? online.profile.id : null);
    if (online.profile && mpFeatures.includes('presence')) presence.start();
    else presence.stop();
  };
  online.onChange(follow);
  // the party leader started Quick race or Ranked: follow into that room (from the menus; a race of one's own ends)
  presence.on('party-go', ({ code }) => { if (code) goToRoom(code); });
  presence.on('party-error', ({ message }) => { if (game.state === 'menu') ui.flashMessage(message, 2500); });
  presence.on('invite', () => audio.play('ui-select'));
  presence.on('party-invite', () => audio.play('ui-select'));
  net.on('invited', ({ ok }) => { if (!ok && mp.active) ui.addChat({ name: 'Room', text: 'That driver is not online right now.', system: true }); });
  mpReady.then(follow);
}

// ---------------------------------------------------------------- the guided first race (src/core/tutorial.js)
const TUTORIAL_KEY = 'toyz-race:tutorial';
function tutorialDone() { try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch (e) { return true; } }
function setTutorialDone() { try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch (e) { /* private mode: it shows again next time */ } }
function padConnected() {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) if (p && p.connected) return true;
  return false;
}
function startTutorial() {
  if (mp.active) return;
  startRace({ ...TUTORIAL_RACE, carId: CARS[0].id, tutorial: true }); // the first rookie car: easy to drive, always unlocked
}
/** the tutorial is skipped or left: it does not come back by itself, and the menu opens as from the title */
function leaveTutorial() {
  setTutorialDone();
  toMenu('title');
  ui.enterMain();
}
window.addEventListener('toyz:tutorial-skip', () => { if (game.config && game.config.tutorial && game.race) leaveTutorial(); });

// ---------------------------------------------------------------- photo mode (from the pause menu, single player)
let photoMode = null;
function openPhoto() {
  const race = game.race;
  if (game.state !== 'paused' || mp.active || !race) return;
  const host = document.querySelector('#ui-root .tr-root');
  if (!host) return;
  if (!photoMode) {
    photoMode = createPhotoMode({
      host: /** @type {HTMLElement} */ (host), canvas: renderer.domElement, camera, play,
      onClose() {
        if (game.state !== 'photo') return;
        game.state = 'paused';
        ui.showHUD();
        ui.showPause({ tutorial: !!(game.config && game.config.tutorial) });
      },
    });
  }
  const shown = race.cars.filter((c) => c.mesh && c.mesh.visible !== false);
  const cars = [race.player, ...shown.filter((c) => c !== race.player)].filter((c) => c && c.mesh);
  if (!cars.length) return;
  const d = new Date();
  const carDef = CARS.find((c) => c.id === game.config.carId);
  game.state = 'photo';
  ui.hidePause();
  ui.hideHUD();
  photoMode.open({
    targets: cars.map((c) => ({ name: c === race.player ? 'You' : String(c.name || 'Car'), pos: () => c.mesh.position })),
    caption: game.track.name,
    sub: [carDef ? carDef.name : '', d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })].filter(Boolean).join(' · '),
    mirror: !!game.mirror,
  });
}

input.onPress((code) => {
  audio.unlock();
  if (game.replay && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || code === 'Escape')) { endReplay(); return; }
  if (game.podium && game.podium.intro && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || code === 'Escape')) { endPodiumIntro(); return; }
  if (code === 'KeyM') {
    game.muted = !game.muted;
    audio.setMuted(game.muted);
    if (game.state === 'racing') ui.flashMessage(game.muted ? 'SOUND OFF' : 'SOUND ON', 900);
    return;
  }
  if (MULTIPLAYER && mp.active && game.state === 'racing' && !game.overlay && reactionKey(code) >= 0) {
    sendReaction(reactionKey(code));
    return;
  }
  if (couch.s && game.state === 'menu' && code === 'Escape') {
    // split screen: one step back (the map pick to the cars, the cars to the player count, then out)
    const sc = couch.s.screen;
    if (sc === 'map') couch.s.toLobby();
    else { closeCouch(); toMenu('main'); }
    return;
  }
  if (game.state === 'racing' && !game.overlay) {
    if (code === 'Escape' || code === 'KeyP') pause();
    else if (code === 'KeyC') cycleCamera();
    else if (code === 'KeyR') resetPlayer();
    else if (code === 'KeyH') honk();
    else if (game.race && (game.race.spectating || game.watch)) { // (game.watch: knocked out of a battle, watching the rest)
      if (code === 'ArrowLeft' || code === 'KeyA') spectate(-1);
      else if (code === 'ArrowRight' || code === 'KeyD') spectate(1);
    }
  }
});
window.addEventListener('pointerdown', () => audio.unlock(), { once: false });
window.addEventListener('blur', () => { if (!mp.active && game.state === 'racing' && game.race && game.race.state !== 'finished') pause(); });

function cycleCamera() {
  const name = gameCam.nextMode();
  ui.setCameraView(gameCam.modeId);
  ui.flashMessage(`CAMERA: ${name.toUpperCase()}`, 900);
}

function resetPlayer() {
  const race = game.race;
  if (!race || race.state !== 'racing' || race.spectating) return;
  const car = race.player;
  const s = game.track.sample(car.trackT, undefined, car.branch);
  car.placeAt(s.pos.clone(), Math.atan2(s.tangent.x, s.tangent.z), game.track);
  gameCam.snap();
}

// ---------------------------------------------------------------- per-car effects: skid marks, light trails
const skidTint = new Map();
function skidColorFor(surface) {
  if (!surface || surface.color == null) return 0x1d1d22;
  let c = skidTint.get(surface.color);
  if (c == null) {
    // a darker groove in the surface colour (sand ruts, dark lines on snow / ice)
    const r = (surface.color >> 16) & 255, g = (surface.color >> 8) & 255, b = surface.color & 255;
    c = (Math.round(r * 0.55) << 16) | (Math.round(g * 0.55) << 8) | Math.round(b * 0.55);
    skidTint.set(surface.color, c);
  }
  return c;
}
/** a car's nitro went up a level (2 or 3): the player hears and feels it */
function nitroUp(c, lvl) {
  const race = game.race;
  if (!race || c !== race.player) return;
  popup('NITRO x' + lvl, { kind: 'boost' });
  audio.play('drift-boost', { tier: lvl });
  gameCam.punch(lvl >= 3 ? 1.1 : 0.8);
  gameCam.addShake(lvl >= 3 ? 0.35 : 0.2);
  haptics.pulse(lvl >= 3 ? 0.7 : 0.5, 90);
}

// dirt on the cars (cars/dirt.js): mud and sand from the ground under the wheels, a rinse in puddles, rain spray
const DIRT_ROADS = { dirt: 0.07, gravel: 0.05, sand: 0.08, mud: 0.12 };
function dirtStep(c, dt) {
  if (!c.mesh || !c.onGround) return;
  const v = Math.abs(c.speed);
  if (v < 3) return;
  const k = Math.min(1, v / 20) * dt;
  const sf = c.surface && c.surface.kind;
  if (sf === 'spill') { rinseDirt(c.mesh, 0.12 * k); return; }
  if (sf === 'mud') addDirt(c.mesh, 'mud', 0.2 * k);
  else if (sf === 'sand') addDirt(c.mesh, 'sand', 0.16 * k);
  else if (sf === 'grass') addDirt(c.mesh, 'mud', 0.035 * k);
  else if (c.offTrack) addDirt(c.mesh, 'sand', 0.05 * k);
  else if (c.branch >= 0 && game.track && game.track.branches) {
    const B = game.track.branches[c.branch], rate = B && DIRT_ROADS[B.road];
    if (rate) addDirt(c.mesh, B.road === 'mud' ? 'mud' : 'sand', rate * k);
  }
  if (game.conditions === 'rain') addDirt(c.mesh, 'mud', 0.008 * k);
}
// hits that leave a mark: soot from blasts and fire, black from oil, mud from a mud power
const DIRT_HITS = { rocket: ['soot', 0.22], firecracker: ['soot', 0.12], tickbomb: ['soot', 0.3], pulse: ['soot', 0.06], glue: ['soot', 0.18],
  scorchmarks: ['soot', 0.25], mudfling: ['mud', 0.3], blackhole: ['soot', 0.1], earthquake: ['sand', 0.15], bigpaw: ['sand', 0.12] };

function updateCarFx(race, dt) {
  for (const c of race.cars) {
    if (c.mesh && c.mesh.visible === false) { skids.track(c, 0); trails.emit(c, 0, 0, dt); continue; }
    const top = (c.def && c.def.topSpeed) || 35;
    const slip = Math.abs(c.slip || 0);
    let mark = 0;
    if (c.onGround && Math.abs(c.speed) > 4) {
      if (c.drifting) mark = Math.min(1, 0.45 + slip / 10);
      else if (slip > 3.5) mark = Math.min(1, (slip - 3.5) / 6);
      else if (c.surface && c.surface.kind === 'sand') mark = 0.35; // ruts even without sliding
    }
    let markCol = skidColorFor(c.surface);
    if (c._oily > 0) { // drove through an Oil Slick: black tyre marks for a moment
      c._oily -= dt;
      if (c.onGround && Math.abs(c.speed) > 2) { mark = Math.max(mark, 0.5 + 0.5 * Math.min(1, c._oily)); markCol = 0x060607; }
    }
    skids.track(c, mark, markCol);
    if (game.state === 'racing') dirtStep(c, dt);
    let str = 0, col = c.lookTrail || TRAIL_COLORS.boost;
    const lvl = c.boostTime > 0 ? c.boostLevel | 0 : 0;
    if (lvl >= 2 && lvl > (c._nitroSeen | 0)) nitroUp(c, lvl); // a nitro on a nitro: the next level
    c._nitroSeen = lvl;
    if (c.boostTime > 0) {
      str = Math.min(1, 0.55 + c.boostTime * 0.6) * Math.min(1, Math.abs(c.speed) / (top * 0.5));
      if (c._trailColor) col = c._trailColor;
      if (lvl >= 2) { col = NITRO_COLORS[Math.min(3, lvl)]; str = Math.min(1, str * 1.2 + 0.15); }
    } else {
      c._trailColor = 0;
      const tier = c.driftTier | 0;
      if (tier > 0 && c.drifting) { str = 0.25 + 0.12 * tier; col = TIER_COLORS[Math.min(3, tier)]; }
    }
    trails.emit(c, str, col, dt);
  }
  skids.update(dt);
  trails.update(dt);
}

// ---------------------------------------------------------------- frame loop
const hud = { minimap: { points: null, cars: [] } };
let last = performance.now();
let dtSmooth = 1 / 60;
let lastFrameAt = 0;
let time = 0;

// ---------------------------------------------------------------- what the player's ultimate did
// The caster sees a line under the banner ("Black Hole · caught 3 cars"), updated with every car it gets, and a marker
// over each car it hit (an arrow at the screen edge when that car is behind). With no car hit: the places gained.
const ULT_WINDOW = 5;
const ULT_VERB = {
  blackhole: 'caught', swarm: 'stung', predator: 'bit', earthquake: 'shook', mudfling: 'splattered', scorchmarks: 'burned',
  sparkblink: 'zapped', neondrift: 'spun out', lidslam: 'swallowed', crumbplough: 'shoved', tripleskip: 'thumped', grumpystomp: 'thumped',
  slipstreamlance: 'blew aside', needledart: 'blew aside', sugarrush: 'bumped', balloonhop: 'bumped', mirage: 'fooled',
};
const ULT_SELF = new Set(['mirage', 'balloonhop', 'sugarrush', 'zoomies', 'surge']); // mainly about the caster: no "nobody in reach"
const ultFx = { run: null, marks: [] };
const _um = new THREE.Vector3();
let _itemIds = null;
const isItemId = (id) => (_itemIds || (_itemIds = new Set(ITEMS.map((x) => x.id)))).has(id);
const carsWord = (n) => n + (n === 1 ? ' car' : ' cars');

function ultStart(race, car, power) {
  const id = power && power.id;
  if (!id) return;
  const st = race.states.find((s) => s.car === car);
  ultFx.run = { id, name: power.name || 'Power', color: colorOf(id), icon: powerArtSvg(id), t0: race.time, until: race.time + ULT_WINDOW,
    pos0: st ? st.position : 0, hit: new Set(), shown: false };
  if (id === 'blackout') {
    // it reaches everyone at once: say how many are in the dark
    let n = 0;
    for (const o of race.states) if (o.car !== car && !o.finished && !o.eliminated) n++;
    ultFx.run.blackout = n;
  }
}

function ultHit(race, victim, id, by) {
  const r = ultFx.run;
  if (!r || by !== race.player || victim === by || isItemId(id) || race.time > r.until || r.hit.has(victim)) return;
  r.hit.add(victim);
  const verb = ULT_VERB[r.id] || 'hit';
  if (ui.ultiResult) ui.ultiResult(r.name, verb + ' ' + carsWord(r.hit.size), r.color, r.icon, 2600);
  r.shown = true;
  ultFx.marks.push({ car: victim, until: race.time + 2.6, color: r.color });
  if (ultFx.marks.length > 8) ultFx.marks.shift();
}

function updateUltFx(race) {
  const r = ultFx.run;
  if (r) {
    if (r.blackout !== undefined && !r.shown && race.time - r.t0 > 0.6) {
      r.shown = true;
      if (ui.ultiResult) ui.ultiResult(r.name, r.blackout ? r.blackout + (r.blackout === 1 ? ' rival' : ' rivals') + ' in the dark' : 'nobody to blind', r.color, r.icon, 3000);
    }
    if (race.time > r.until) {
      if (!r.shown) {
        const st = race.states.find((s) => s.car === race.player);
        const gained = st && r.pos0 ? r.pos0 - st.position : 0;
        const text = gained > 0 ? '+' + gained + (gained === 1 ? ' place' : ' places') : ULT_SELF.has(r.id) ? '' : 'no cars in reach';
        if (text && ui.ultiResult) ui.ultiResult(r.name, text, r.color, r.icon, 2200);
      }
      ultFx.run = null;
    }
  }
  const M = ultFx.marks;
  if (!M.length) return;
  for (let i = M.length - 1; i >= 0; i--) if (race.time > M[i].until || !M[i].car.mesh || M[i].car.mesh.visible === false) M.splice(i, 1);
  const list = [];
  camera.updateMatrixWorld();
  for (const m of M) {
    const p = m.car.pos;
    _um.set(p.x, p.y + 1.9, p.z).applyMatrix4(camera.matrixWorldInverse);
    if (_um.z > -0.5) {
      // behind the camera: an arrow on the bottom edge, left or right by where it is, pointing down that way
      const ux = (game.mirror ? -_um.x : _um.x) / (Math.abs(_um.x) + Math.abs(_um.z) + 1e-3);
      list.push({ x: 0.5 + ux * 0.24, y: 0.9, color: m.color, edge: true, a: Math.atan2(1, ux * 1.4) }); // (clear of the minimap and the speedometer)
      continue;
    }
    _um.applyMatrix4(camera.projectionMatrix); // x, y: NDC (the depth mapping does not matter here)
    const sx = ((game.mirror ? -_um.x : _um.x) + 1) / 2, sy = (1 - _um.y) / 2;
    if (sx > 0.05 && sx < 0.95 && sy > 0.1 && sy < 0.92) { list.push({ x: sx, y: sy, color: m.color, edge: false, a: 0 }); continue; }
    // ahead but off screen: an arrow on that edge, pointing at it
    const dx = sx - 0.5, dy = sy - 0.5;
    const k = Math.min(0.44 / Math.max(1e-4, Math.abs(dx)), 0.4 / Math.max(1e-4, Math.abs(dy)));
    list.push({ x: 0.5 + dx * k, y: 0.5 + dy * k, color: m.color, edge: true, a: Math.atan2(dy * (innerHeight || 1), dx * (innerWidth || 1)) });
  }
  if (ui.ultiMarks) ui.ultiMarks(list);
}

function updateHUD() {
  const race = game.race;
  updateUltFx(race);
  const car = race.player;
  const info = race.info(car);
  hud.speed = Math.abs(car.speed);
  hud.topSpeed = car.def.topSpeed;
  hud.lap = info.lap;
  hud.laps = info.laps;
  hud.position = info.position;
  hud.total = info.total;
  hud.time = race.time;
  hud.lapTime = info.lapTime;
  hud.bestLap = info.bestLap;
  hud.lastLap = info.lastLap;
  hud.item = info.item;
  hud.wrongWay = info.wrongWay;
  hud.boost = car.boostTime > 0;
  hud.nitro = car.boostLevel | 0;
  // game-feel upgrade fields (absent / null hides the widget)
  hud.itemLevel = info.itemLevel || 1;
  hud.meter = info.meter != null ? info.meter : null;
  hud.meterReady = !!info.meterReady;
  hud.special = info.special || null;
  const tier = car.driftTier | 0;
  hud.driftTier = car.drifting || tier ? tier : 0;
  const charge = car.driftCharge || 0;
  hud.driftCharge = tier >= 3 ? 1 : Math.max(0, Math.min(1, (charge - (tier ? DRIFT_TIERS[tier - 1] : 0)) / (DRIFT_TIERS[tier] - (tier ? DRIFT_TIERS[tier - 1] : 0))));
  hud.draft = info.draft || 0;
  hud.score = info.score != null ? info.score : null;
  hud.combo = info.combo || 1;
  hud.comboTime = info.comboTime || 0;
  hud.timeLeft = info.timeLeft != null ? info.timeLeft : null;
  hud.elim = info.elimIn != null ? { secondsLeft: info.elimIn, alive: info.alive, danger: info.position >= (info.alive || info.total) && !info.eliminated } : null;
  hud.battle = info.batteries != null
    ? { batteries: info.batteries, left: info.battleLeft, alive: info.alive, sudden: !!(race.battle && race.battle.sudden) } : null;
  hud.jammed = !!info.jammed;
  hud.ghostDelta = game.ghostDelta;
  hud.airborne = !car.onGround && (car.airTime || 0) > 0.15;
  hud.minimap.points = game.track.minimap;
  hud.minimap.heading = car.heading; // the minimap turns heading-up
  const skyUp = race.sky && race.sky.active;
  hud.minimap.sky = skyUp ? { x: skyUp.mesh.position.x, z: skyUp.mesh.position.z } : null;
  const cars = hud.minimap.cars;
  // in the dark (Blackout) the map shows only the player; a car under Mirage is not on it
  const blind = game.darkUntil > performance.now();
  let n = 0;
  for (let i = 0; i < race.cars.length; i++) {
    const c = race.cars[i];
    if (c !== car && (blind || c._mirageHidden)) continue;
    const e = cars[n] || (cars[n] = {});
    n++;
    e.x = c.pos.x; e.z = c.pos.z; e.isPlayer = c === car; e.color = c.color || (c.def && c.def.color) || '#ffffff';
  }
  cars.length = n;
  ui.updateHUD(hud);
}

function frame(now) {
  requestAnimationFrame(frame);
  lastFrameAt = performance.now();
  // frame-rate limit: skipped refreshes neither simulate nor draw (the next frame's dt covers them)
  if (!frameCap.shouldDraw(now)) return;
  let dt = (now - last) / 1000;
  last = now;
  perf.frame(dt, game.state === 'racing' && !game.overlay);
  if (dt > 0.1) dt = 0.1;
  if (dt <= 0) return;
  // Filter timer jitter so motion is even on high-refresh displays; real hitches pass straight through.
  if (Math.abs(dt - dtSmooth) < dtSmooth * 0.35) { dtSmooth += (dt - dtSmooth) * 0.15; dt = dtSmooth; } else dtSmooth = dt;
  time += dt;
  const track = game.track;
  const w = stage.width, h = stage.height;
  const couchRace = !!(couch.s && game.race && game.config && game.config.couch);

  if (couchRace) {
    couchFrame(game.state === 'paused' ? 0 : dt);
  } else if (game.state === 'racing' || game.state === 'results') {
    const race = game.race;
    input.read(controls);
    const touch = ui.touch;
    if (touch && touch.active) {
      // countdown: only a physically held pedal counts (auto-gas would always burn out the rocket start)
      const tThr = race.state === 'countdown' && typeof touch.gas === 'boolean' ? (touch.gas ? 1 : 0) : touch.throttle;
      if (tThr) controls.throttle = tThr;
      if (touch.steer) controls.steer = touch.steer;
      if (touch.handbrake) controls.handbrake = true;
      if (touch.fire) controls.fire = true;
      if (touch.special) controls.special = true;
    }
    if (game.mirror) controls.steer = -controls.steer; // the view is flipped: left on screen is right on the track
    const padFire = !!(controls.fire || controls.special);
    if (game.state === 'results' || game.overlay) {
      controls.throttle = 0; controls.steer = 0; controls.handbrake = false; controls.fire = false; controls.special = false;
    }
    // the replay: a single-player world holds still underneath it
    const frozen = (!!game.replay || !!game.podium) && !mp.active && !(game.config && game.config.net);
    // time effects: hit-stop (a few frames almost frozen) and slow motion (eases back to full speed)
    let scale = 1;
    if (timeFx.hitStop > 0) { timeFx.hitStop -= dt; scale = 0.05; }
    else if (timeFx.slow > 0) {
      timeFx.slow -= dt;
      const k = Math.max(0, timeFx.slow / timeFx.slowLen); // 1 -> 0
      const e = k > 0.4 ? 1 : k / 0.4;                    // hold, then ease out over the last 40 %
      scale = 1 - (1 - timeFx.slowScale) * e;
    }
    timeFx.scale = scale;
    setTimeScale(timeFx.slow > 0 ? Math.max(0.25, scale) : 1);
    const simDt = dt * scale;
    // Simulate exactly up to "now" every frame (sub-stepping long frames) so there is no 60 Hz judder on 120 Hz screens.
    const steps = Math.max(1, Math.ceil(simDt / MAX_STEP - 0.01));
    const h = simDt / steps;
    if (!frozen) {
      for (let i = 0; i < steps; i++) {
        race.update(h, controls);
        if (game.state === 'racing') pollPlayerStep(race.player);
      }
    }
    if (game.state === 'racing') {
      if (game.tutorial && !game.overlay) game.tutorial.update(simDt);
      if (game.recorder) game.recorder.record(race.time, race.cars);
      if (race.state === 'racing') game.topSpeed = Math.max(game.topSpeed || 0, Math.abs(race.player.speed));
    }
    input.consumeFire();
    if (track.setHazardTime) track.setHazardTime(race.clock != null ? race.clock : race.time);
    track.update(simDt, time);
    const car = race.player;
    if (game.podium && !game.replay) {
      // the cars stand on the podium: no tyre marks or trails from where the race has them
      for (const c of race.cars) { skids.track(c, 0); trails.emit(c, 0, 0, dt); }
      skids.update(dt);
      trails.update(dt);
    } else if (!game.replay) {
      focusSun(car.pos);
      camera.clearViewOffset();
      updateCarFx(race, dt);
    }
    conditions.update(dt, camera, race.cars);
    if (game.replay) {
      stepReplay(dt, padFire);
      speedLines.update(0, 0, dt);
      gfx.setSpeed(0);
    } else if (game.state === 'racing') {
      if (game.mode === 'timetrial' && race.state === 'racing') {
        const st = race._pst;
        const inf = race.info(car);
        game.ghostDelta = ghosts.update(simDt, car, inf.lapTime, st ? st.progress - st.lapsDone : 0);
      }
      gameCam.follow(battleWatch(race) || car, dt, track);
      updateHUD();
      const top = car.def.topSpeed || 35;
      const active = race.state !== 'countdown' || true;
      audio.setEngine({
        rpm: Math.min(1.2, Math.abs(car.speed) / top),
        throttle: race.state === 'countdown' ? Math.abs(controls.throttle) * 0.6 : Math.abs(controls.throttle),
        active,
      });
      audio.setSkid(car.drifting && car.onGround ? Math.min(1, Math.abs(car.speed) / (top * 0.6)) : 0);
      const ratio = Math.abs(car.speed) / top;
      const boosting = car.boostTime > 0 ? 1 : 0;
      if (audio.setWind) audio.setWind(Math.min(1, (car.onGround ? 0 : 0.35 + Math.min(0.5, (car.airTime || 0) * 0.5)) + boosting * 0.3 + Math.max(0, ratio - 0.85) * 1.5));
      if (audio.setSurface) audio.setSurface(car.onGround && car.surface ? car.surface.kind : null, Math.min(1, Math.abs(car.speed) / 20));
      // speed lines + edge blur at boost / top speed
      const rush = game.motionFx !== false ? Math.min(1, Math.max(0, (ratio - 0.9) * 4) * 0.5 + boosting * 0.65) : 0;
      speedLines.update(rush, Math.abs(car.speed), dt);
      gfx.setSpeed(rush * 0.8);
      // Blackout on this player: the whole picture drops toward night (the HUD layer closes the vignette)
      const dark = game.darkUntil > performance.now() ? 1 : 0;
      game.darkVis = (game.darkVis || 0) + (dark - (game.darkVis || 0)) * (1 - Math.exp(-(dark ? 7 : 3) * dt));
      renderer.toneMappingExposure = 1.05 * (1 - 0.6 * game.darkVis);
    } else if (game.podium) {
      stepPodium(dt, padFire);
      speedLines.update(0, 0, dt);
      gfx.setSpeed(0);
    } else {
      gameCam.orbit(car.pos, dt, { radius: 7.5, height: 2.6, speed: 0.35 });
      speedLines.update(0, 0, dt);
      gfx.setSpeed(0);
    }
  } else if (game.state === 'paused') {
    // world frozen, keep rendering
  } else if (game.state === 'photo') {
    // world frozen; the photo camera looks around
    if (photoMode) photoMode.update(dt);
    camera.clearViewOffset();
  } else if (track) {
    // menu / attract mode
    track.update(dt, time);
    conditions.update(dt, camera, null); // (the track screen's preview of night / rain)
    if (isCarScreen()) {
      const pc = game.preview.carId || CARS[0].id;
      // multiplayer screens race in stock colours (the network only carries the car id)
      const mpScreen = /mp|lobby/i.test(String(game.preview.screen || ''));
      // the garage shows the parts being looked at; everywhere else the car wears what is fitted
      const build = game.preview.screen === 'garage' && game.preview.build ? game.preview.build : myBuild(pc, false);
      ensurePreviewCar(pc, mpScreen ? null : game.preview.paintId || progress.getPaint(pc), build);
      // the showroom: the car turns on its plate, the camera only sways in front of it
      showroom.update(dt, game.previewCar);
      const p = game.previewCar.position;
      focusSun(p);
      gameCam.showroom(p, dt, game.track.startGrid[0].heading + 0.55 + Math.sin(time * 0.23) * 0.22, { radius: 5.6, height: 1.7, lookY: 0.5 });
      camera.setViewOffset(w, h, -w * 0.2, -h * 0.04, w, h);
    } else {
      clearPreviewCar();
      const onTrackScreen = isTrackScreen();
      game.flyT += (dt * (onTrackScreen ? 26 : 14)) / track.length;
      const s = track.sample(((game.flyT % 1) + 1) % 1);
      focusSun(s.pos);
      gameCam.flyover(track, game.flyT, dt, onTrackScreen ? { height: 11, back: 16, ahead: 0.04 } : { height: 5, back: 10, ahead: 0.03 });
      if (onTrackScreen) camera.setViewOffset(w, h, -w * 0.16, 0, w, h);
      else camera.clearViewOffset();
    }
  }

  nameTags.update(camera, !!game.race && game.state !== 'menu' && game.state !== 'photo' && !game.replay && !game.podium);
  wheelBatch.update();
  if (couchRace) renderCouch();
  // split screen with 2+ players draws without post-processing: the lobby and the map pick draw the same way, so the
  // track's shaders for it are built while people pick, not when the race starts
  else if (couch.s && couch.s.seats.length > 1 && game.state === 'menu') { couchMenuView[0].camera = camera; couchMenuView[0].w = w; couchMenuView[0].h = h; gfx.renderViews(couchMenuView); }
  else gfx.render(dt);
  if (photoMode && photoMode.active) photoMode.afterRender(); // a photo is copied off this frame's picture
}

// A hidden tab gets no animation frames; keep a network race alive so other players are not frozen.
let hiddenLast = 0;
setInterval(() => {
  const now = performance.now();
  const stalled = document.hidden || now - lastFrameAt > 150;
  if (!stalled || !mp.active || !game.race || (game.state !== 'racing' && game.state !== 'results')) { hiddenLast = 0; return; }
  const dt = hiddenLast ? Math.min(1.1, (now - hiddenLast) / 1000) : 0;
  hiddenLast = now;
  if (dt <= 0) return;
  controls.throttle = 0; controls.steer = 0; controls.handbrake = false; controls.fire = false;
  const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
  for (let i = 0; i < steps; i++) game.race.update(dt / steps, controls);
  last = now;
}, 33);

// ---------------------------------------------------------------- boot
/** @returns {Promise<void>} */
const nextFrame = () => new Promise((res) => { requestAnimationFrame(() => res(undefined)); });
const bootEl = document.getElementById('boot');
function bootProgress(k, text) {
  if (!bootEl) return;
  const bar = bootEl.querySelector('.bar i'), label = bootEl.querySelector('small');
  if (bar) /** @type {HTMLElement} */ (bar).style.width = Math.round(Math.min(1, Math.max(0, k)) * 100) + '%';
  if (label) label.textContent = text || '';
}
function bootDone() {
  if (!bootEl) return;
  bootEl.classList.add('done');
  setTimeout(() => bootEl.remove(), 600);
}

/**
 * Build every track and draw each once with culling off (gfx.precompile), so all their shaders and textures are on
 * the GPU; warm the cars too. Behind the loader, one track per frame, so the page keeps breathing.
 */
async function preloadEverything() {
  // (a TV or low-memory device builds only the first track now: see getTrack)
  const all = device.lean ? [TRACKS[0]] : TRACKS.concat(ARENAS), ids = all.map((t) => t.id);
  const steps = ids.length + 1;
  for (let i = 0; i < ids.length; i++) {
    bootProgress(i / steps, 'Building ' + all[i].name);
    await nextFrame();
    try {
      loadTrack(ids[i]);
      const s = game.track.sample(0);
      camera.position.set(s.pos.x, s.pos.y + 6, s.pos.z);
      camera.lookAt(game.track.center || s.pos);
      gfx.render(0);
    } catch (e) { console.warn('preload ' + ids[i], e); }
  }
  bootProgress(ids.length / steps, 'Warming up the cars');
  await nextFrame();
  try {
    // one of every car (they share their materials by paint finish): parked out of sight for two frames
    const g = new THREE.Group();
    for (const c of CARS) g.add(createCarMesh(c.id));
    gfx.warm(g);
    gfx.render(0);
    await nextFrame();
    gfx.render(0);
  } catch (e) { console.warn('preload cars', e); }
  loadTrack(ids[0]);
  bootProgress(1, 'Ready');
}

/** Car-select portraits for every car, made in idle moments after boot (each one is a small synchronous render). */
function preloadCarThumbs() {
  const queue = [];
  for (const c of CARS) {
    queue.push([c.id, undefined, undefined]);
    const p = progress.paintFor(c.id, progress.getPaint(c.id));
    if (p && p.id !== 'stock') queue.push([c.id, p.color, p.accent]);
  }
  /** @type {(fn: (dl: { timeRemaining(): number }) => void) => void} */
  const idle = window.requestIdleCallback ? (fn) => { window.requestIdleCallback(fn); } : (fn) => { setTimeout(() => fn({ timeRemaining: () => 8 }), 30); };
  const step = (dl) => {
    if (!carThumbs) { setTimeout(() => idle(step), 200); return; }
    do {
      const job = queue.shift();
      if (!job) return;
      const c = CARS.find((x) => x.id === job[0]);
      try { c.thumb(job[1] || c.color, job[2] || c.accent); } catch (e) { /* the tile draws its SVG car */ }
    } while (dl && dl.timeRemaining && dl.timeRemaining() > 6);
    idle(step);
  };
  idle(step);
}

async function boot() {
  // which renderer runs: shown in Options next to the version (helps with "it is slow in browser X")
  document.documentElement.dataset.renderer = (backendName(renderer) === 'webgpu' ? 'WebGPU' : 'WebGL 2') + (device.lean ? ' · Lite' : '');
gfx.init();
loadCarThumbs();
resize();
applySettings(ui.getSettings());
if (!game.quality) { game.quality = 'medium'; applyQuality('medium'); }
await preloadEverything();
bootDone();
// (a TV or low-memory device draws each car picture when a menu first shows it, not all of them up front)
if (!device.lean) preloadCarThumbs();
if (ONLINE) online.start(); // check the profile with the server, send laps that were waiting
// a device link (#profile=<secret>): offer to use that profile here. The secret leaves the address bar at once.
const linkToken = ONLINE ? (/[#&]profile=([A-Za-z0-9_-]{20,128})/.exec(location.hash) || [])[1] : null;
if (linkToken) try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* keep going */ }
const joinCode = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
// a "beat my lap" link (?ghost=CODE): the main menu offers the race (ui: extrasModel.js). The code leaves the address bar.
const ghostCode = ONLINE ? (new URLSearchParams(location.search).get('ghost') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
if (ghostCode.length === 8) {
  ui.openGhostLink(ghostCode);
  try { const u = new URL(location.href); u.searchParams.delete('ghost'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) { /* keep going */ }
}
if (linkToken) ui.showMenu('profile', { link: linkToken });
else if (MULTIPLAYER && joinCode.length === 4) { game.preview.screen = 'mp'; ui.showMenu('mp', { joinCode }); } else ui.showMenu('title');
audio.startMusic('menu');
requestAnimationFrame(frame);
}
renderer.init().then(boot, (e) => {
  // neither WebGPU nor WebGL 2: say so instead of a black screen
  console.error(e);
  if (bootEl) bootEl.remove(); // the loading screen would cover the message
  document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:40% 1em auto;text-align:center;color:#fff;font:600 1.1em system-ui">This browser cannot run 3D graphics (WebGPU or WebGL 2 is needed).</p>');
});

// Debug handle for automated testing.
window.__game = {
  game, net, mp, gfx, perf, frameCap, wheelBatch, progress, ghosts, online, skids, trails, timeFx, haptics, mpEnter, mpStart, ui, audio, renderer, scene, camera,
  startRace, toMenu, TRACKS, CARS, ITEMS, dirt: { setDirt, addDirt, getDirt },
  podium, pause, openPhoto, get photo() { return photoMode; },
  // the glTF model loader (core/models.ts), as a lazy chunk until the game itself places models
  loadModels: () => import('./core/models.ts'),
};
