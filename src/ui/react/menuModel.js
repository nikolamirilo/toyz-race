// Menu state + actions, without any rendering (the React screens in Menu.jsx read it and call into it).
// Flow: title -> main -> car select (car + paint) -> track select (skipped for championship) -> onStart(config)
// Modes: race, championship, timetrial, elimination. `progress` (optional) locks cars / paints and knows medals.
// plus options and controls, and the multiplayer screens (CONTRACT-NET.md section 3):
// main -> mp (name / host / join) -> car select -> "Connecting…" -> lobby (shown by the integrator).
// With the ONLINE flag: main -> boards (leaderboards) -> profile; their state and actions are in onlineModel.js.

import { cleanName } from '../storage.js';
import { isTouch, safe } from '../util.js';
import { MULTIPLAYER, ONLINE } from '../../flags.js';
import { Nav } from './store.js';
import { attachOnline } from './onlineModel.js';

export const DIFFICULTIES = [
  { value: 0, label: 'Easy' },
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Hard' },
  { value: 3, label: 'Extra hard' },
  { value: 4, label: 'Extreme' },
];
export const DEFAULT_DIFFICULTY = 1; // Normal
/** Race length: 1..30 laps, 8 unless the player picks another. */
export const MIN_LAPS = 1;
export const MAX_LAPS = 30;
export const DEFAULT_LAPS = 8;
/** Field size: up to 12 cars (11 opponents), 8 by default (7 opponents). */
export const MAX_OPPONENTS = 11;
export const DEFAULT_OPPONENTS = 7;
export const MODE_LABEL = { race: 'Single Race', championship: 'Championship', timetrial: 'Time Trial', elimination: 'Elimination', battle: 'Battery Battle' };
/** What each mode asks for on the track screen. */
export const MODE_ROWS = {
  race: { laps: true, opponents: true, difficulty: true, go: 'Start race' },
  timetrial: { laps: true, go: 'Start time trial' },
  elimination: { opponents: true, difficulty: true, go: 'Start elimination' },
  // Battery battle: an arena in place of a track, no laps, no lap records, no mirror
  battle: { opponents: true, difficulty: true, go: 'Start battle', arena: true },
};
/** multiplayer: cars on the grid (humans + bots); the relay lets up to 8 humans into a room */
export const MAX_SEATS = MAX_OPPONENTS + 1;
export const MAX_LINKS = 3;
/** cars in a public room's race (Quick race / Ranked): its players, then bots (QUICK_SEATS_TOTAL in src/main.js) */
export const QUICK_CARS = 8;
const SCREEN_ALIASES = { mode: 'main', menu: 'main', cars: 'car', tracks: 'track', settings: 'options', help: 'controls', multiplayer: 'mp', leaderboards: 'boards', leaderboard: 'boards', history: 'matches' };
const SCREENS = ['title', 'main', 'car', 'track', 'options', 'controls'].concat(MULTIPLAYER ? ['mp', 'lobby'] : [], ONLINE ? ['boards', 'profile', 'garage', 'matches', 'career', 'trophies', 'collection'] : [], ONLINE && MULTIPLAYER ? ['friends', 'rivals', 'crew', 'cup'] : []);

/** Everything but multiplayer runs from the service-worker cache; multiplayer needs the relay server. */
export const MP_OFFLINE_MSG = "You're offline. Multiplayer needs a network connection; Single Race, Championship and Time Trial work offline.";
/** navigator.onLine is false only with no network at all — a LAN without internet still counts as online. */
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// mp screen item positions: name, quick race, ranked, host, code, join, back, history, friends
export const MP_QUICK_I = 1;
export const MP_RANKED_I = 2;
export const MP_HOST_I = 3;
export const MP_CODE_I = 4;
export const MP_JOIN_I = 5;
// ... and after the small buttons at the foot (6 back, 7 history, 8 friends): the second row of public games
export const MP_BATTLE_I = 9;
export const MP_CUP_I = 10;
/** the host's setting rows in the lobby, between the vote and "Start": mode, track, laps, difficulty, conditions, mirror, bots */
export const LOBBY_HOST_ROWS = 7;

/** Room codes are 4 letters. Accepts a pasted join link too (…?join=ABCD). */
export function cleanCode(v) {
  const s = String(v == null ? '' : v);
  const m = /[?&#]join=([a-z]{4})(?![a-z])/i.exec(s);
  return (m ? m[1] : s.replace(/[^a-z]/gi, '').slice(0, 4)).toUpperCase();
}
const int = (v, lo, hi, d) => {
  const n = Math.round(Number(v));
  return isFinite(n) && v != null && v !== '' ? Math.min(hi, Math.max(lo, n)) : d;
};
export const range = (a, b) => {
  const o = [];
  for (let i = a; i <= b; i++) o.push({ value: i, label: String(i) });
  return o;
};

/** `online` (optional): the online client (src/online/index.js); with it the menu has leaderboards and a profile. */
export function createMenuModel({ tracks, arenas = [], cars, items, handlers, store, bump, progress = null, online = null, presence = null }) {
  const { settings, sel, records } = store;
  const h = handlers || {};
  const sound = (n) => { if (h.onUiSound) h.onUiSound(n); };
  /** the mp screen row a flow came from (and goes back to) */
  const mpIndexOf = (purpose) => (purpose === 'join' ? MP_JOIN_I : purpose === 'battle' ? MP_BATTLE_I : purpose === 'cup' ? MP_CUP_I : purpose === 'quick' ? MP_QUICK_I : purpose === 'ranked' ? MP_RANKED_I : MP_HOST_I);
  /** purposes that go through the relay's public rooms, and the mode each asks for */
  const QUICK_MODES = { quick: 'casual', ranked: 'ranked', cup: 'cup', battle: 'battle' };
  const QUICK_BUSY = { quick: 'Finding a race', ranked: 'Finding a ranked race', cup: 'Finding a cup', battle: 'Finding a battle' };

  // ---- sanitise remembered selections against the data we were given
  if (!MODE_LABEL[sel.mode]) sel.mode = 'race';
  if (!cars.some((c) => c.id === sel.carId)) sel.carId = cars.length ? cars[0].id : null;
  if (!tracks.some((t) => t.id === sel.trackId)) sel.trackId = tracks.length ? tracks[0].id : null;
  if (!arenas.some((t) => t.id === sel.arenaId)) sel.arenaId = arenas.length ? arenas[0].id : null;
  if (sel.mode === 'battle' && !arenas.length) sel.mode = 'race';
  if (!(Number.isInteger(sel.laps) && sel.laps >= MIN_LAPS && sel.laps <= MAX_LAPS)) sel.laps = null;
  if (!(Number.isInteger(sel.opponents) && sel.opponents >= 1 && sel.opponents <= MAX_OPPONENTS)) sel.opponents = DEFAULT_OPPONENTS;
  if (!DIFFICULTIES.some((d) => d.value === sel.difficulty)) sel.difficulty = DEFAULT_DIFFICULTY;
  if (!sel.paints || typeof sel.paints !== 'object') sel.paints = {};
  sel.mirror = sel.mirror === true;
  if (!['random', 'day', 'night', 'rain'].includes(sel.conditions)) sel.conditions = 'random';

  // ---- progression (all optional: without `progress` nothing is locked and there are no medals)
  const pg = progress || null;
  const carLocked = (id) => !!(pg && pg.isCarUnlocked && safe(() => !pg.isCarUnlocked(id), false));
  // never come back to a car that is locked (a progress source with car unlock rules)
  if (carLocked(sel.carId)) {
    const free = cars.find((c) => !carLocked(c.id));
    if (free) sel.carId = free.id;
  }
  let openCar = sel.carId; // last highlighted car that can actually be driven

  const m = {
    tracks, arenas, cars, items, settings, sel, records, store, sound, handlers: h,
    nav: new Nav({ sound, onChange: bump }),
    visible: false,
    shownAt: 0,
    current: null,
    seq: 0, // bumps on every go(): screens remount, so their intro animations replay
    returnTo: 'main', // where options / controls go back to
    index: {}, // remembered focus per screen
    refs: { codeInput: null },
    progress: pg,
    online: null, // set by attachOnline()
    paintCur: -1, // highlighted swatch on the car screen (-1: follow the selected paint)
    nudge: 0, // bumps when a locked car / paint was asked for (replays the "locked" shake)
    mp: {
      purpose: null, // why the car screen is open: null (normal flow) | 'host' | 'join' | 'lobby' (change car)
      code: '', // join form
      busy: false, // "Connecting…" after onMpHost / onMpJoin
      busyText: '',
      lastJoin: false, // last connection attempt was a join (decides what an error screen focuses)
      lastPurpose: null, // 'host' | 'join' | 'quick' | 'ranked' of the last connection attempt
      msg: '',
      msgErr: false,
      active: false, // a lobby is being shown (also true while its "Change car" screen is open)
      carBefore: null,
      editAt: -1e9, // last time the host changed a setting locally
      lobby: { code: '', joinUrls: [], isHost: false, players: [], settings: {}, status: null, quick: null, vote: null },
      /** what the relay offers beyond rooms ('quick', 'presence', 'party'); [] until the integrator says */
      features: /** @type {string[]} */ ([]),
    },
    bump,
  };
  const mp = m.mp;
  if (Number.isFinite(sel.mainIndex)) m.index.main = sel.mainIndex | 0;

  // ---- selection helpers
  m.carIndex = () => Math.max(0, cars.findIndex((c) => c.id === sel.carId));
  // (a Battery battle is fought in an arena: its track screen lists those, and remembers its own choice)
  const inArena = () => sel.mode === 'battle' && !mp.purpose;
  m.trackList = () => (inArena() ? arenas : tracks);
  m.trackIndex = () => Math.max(0, m.trackList().findIndex((t) => t.id === (inArena() ? sel.arenaId : sel.trackId)));
  m.curTrack = () => m.trackList()[m.trackIndex()];
  m.curLaps = () => sel.laps || DEFAULT_LAPS;

  // ---- cars: locks, paints
  m.carLocked = carLocked;
  m.carHint = (id) => (pg && pg.carHint && safe(() => pg.carHint(id), '')) || 'Keep racing to unlock';
  /** [{ id, name, color, accent, unlocked, hint }] — from progress, else the car's own list (all open), else []. */
  m.paintsOf = (car) => {
    if (!car) return [];
    let list = pg && pg.paints ? safe(() => pg.paints(car.id), null) : null;
    if (!Array.isArray(list)) list = Array.isArray(car.paints) ? car.paints.map((x) => Object.assign({ unlocked: true }, x)) : [];
    return list.filter((x) => x && x.id != null);
  };
  /** The paint the car will wear: the stored choice if it is still valid and open, else the first open one. */
  m.paintId = (carId = sel.carId) => {
    const car = cars.find((c) => c.id === carId);
    const list = m.paintsOf(car);
    if (!list.length) return null;
    const want = pg && pg.getPaint ? safe(() => pg.getPaint(carId), null) : sel.paints[carId];
    const ok = list.find((x) => x.id === want && x.unlocked !== false) || list.find((x) => x.unlocked !== false);
    return ok ? ok.id : null;
  };
  /** Highlight swatch i of the current car; an open one is put on straight away. */
  m.setPaint = (i) => {
    const car = cars[m.carIndex()];
    const list = m.paintsOf(car);
    const n = list.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    m.paintCur = i;
    const x = list[i];
    if (x.unlocked === false) {
      sound('ui-back');
      m.nudge++;
    } else if (x.id !== m.paintId(car.id)) {
      if (pg && pg.setPaint) safe(() => pg.setPaint(car.id, x.id));
      else {
        sel.paints[car.id] = x.id;
        store.saveSel();
      }
      sound('ui-move');
      m.emitPreview();
    }
    bump();
  };
  m.paintIndex = () => {
    const list = m.paintsOf(cars[m.carIndex()]);
    if (m.paintCur >= 0 && m.paintCur < list.length) return m.paintCur;
    return Math.max(0, list.findIndex((x) => x.id === m.paintId()));
  };

  // ---- tracks: medals
  /** { medal, targets, best } for the lap medal, or the stunt medal with stunt = true. Nulls without progress. */
  m.trackMedal = (id, stunt) => {
    const o = { medal: null, targets: null, best: null };
    if (!pg) return o;
    o.medal = safe(() => (stunt ? pg.stuntMedal(id) : pg.medal(id)), null) || null;
    const t = safe(() => (stunt ? pg.stuntTargets(id) : pg.targets(id)), null);
    o.targets = t && (t.gold != null || t.silver != null || t.bronze != null) ? t : null;
    if (stunt) o.best = safe(() => pg.stuntBest(id), null);
    return o;
  };
  m.summary = () => (pg && pg.summary ? safe(() => pg.summary(), null) : null);

  m.normSettings = (raw, base) => {
    const b = base || {};
    const o = Object.assign({}, b, raw || {});
    if (!tracks.some((t) => t.id === o.trackId)) o.trackId = tracks.some((t) => t.id === b.trackId) ? b.trackId : sel.trackId;
    o.laps = int(o.laps, MIN_LAPS, MAX_LAPS, int(b.laps, MIN_LAPS, MAX_LAPS, m.curLaps()));
    o.difficulty = int(o.difficulty, 0, DIFFICULTIES.length - 1, int(b.difficulty, 0, DIFFICULTIES.length - 1, sel.difficulty));
    o.bots = int(o.bots, 0, MAX_SEATS - 1, int(b.bots, 0, MAX_SEATS - 1, DEFAULT_OPPONENTS));
    return o;
  };

  m.emitPreview = () => {
    const ls = mp.lobby.settings;
    const lobbyTrack = m.current === 'lobby' && (ls.mode === 'battle' && ls.arenaId ? ls.arenaId : ls.trackId);
    // paintId is null on the multiplayer screens (cars race in their stock colours there)
    const boardTrack = m.current === 'boards' && m.ob ? m.ob.trackId : null;
    // the weather the race will have, so the flyover behind the track screen shows it ('random' is rolled by the game)
    const conditions = m.current === 'lobby' ? (ls.mode === 'battle' ? undefined : ls.conditions || 'random')
      : m.current === 'track' && !inArena() ? sel.conditions || 'random' : undefined;
    if (h.onPreview) h.onPreview({ screen: m.current, carId: sel.carId, trackId: lobbyTrack || boardTrack || (inArena() && m.current === 'track' ? sel.arenaId : sel.trackId), paintId: mp.purpose || m.current === 'lobby' || m.current === 'mp' ? null : m.paintId(), conditions });
  };
  m.emitSettings = () => {
    store.saveSettings();
    if (h.onSettings) h.onSettings(store.getSettings());
  };
  m.setPlayerName = (v) => {
    const n = cleanName(v);
    if (n !== settings.playerName) {
      settings.playerName = n;
      m.emitSettings();
    }
  };

  const blurInput = () => {
    const a = /** @type {HTMLElement | null} */ (typeof document !== 'undefined' ? document.activeElement : null);
    if (a && a.classList && a.classList.contains('tr-input')) a.blur();
  };

  // ---- navigation
  m.go = (name, opts = {}) => {
    name = SCREEN_ALIASES[name] || name;
    if (!SCREENS.includes(name) || (['boards', 'profile', 'garage', 'matches', 'friends', 'career', 'trophies', 'collection', 'rivals', 'crew', 'cup'].includes(name) && !m.online)) name = SCREENS.includes(name) ? 'main' : 'title';
    blurInput();
    if (m.current) m.index[m.current] = m.nav.index;
    // leaving the car screen with a locked car highlighted: fall back to the last open one
    if (m.current === 'car' && name !== 'car' && carLocked(sel.carId) && cars.some((c) => c.id === openCar)) sel.carId = openCar;
    if (name === 'car') { m.paintCur = -1; openCar = carLocked(sel.carId) ? openCar : sel.carId; }
    m.current = name;
    m.seq++;
    if (name === 'mp') {
      // the offline notice comes and goes with the network
      if (!mp.busy && isOffline()) {
        mp.msg = MP_OFFLINE_MSG;
        mp.msgErr = true;
      } else if (mp.msg === MP_OFFLINE_MSG) mp.msg = '';
    }
    let index = opts.index != null ? opts.index : m.index[name] || 0;
    if (name === 'lobby' && opts.index == null) index = m.lobbyDefaultIndex();
    m.nav.reset(index);
    m.emitPreview();
    bump();
  };

  m.back = () => {
    const fn = m.backs[m.current];
    if (!fn) return false;
    sound('ui-back');
    fn();
    return true;
  };

  // ---- main / single-player flow
  m.pickMode = (mode) => {
    mp.purpose = null;
    sel.mode = mode;
    store.saveSel();
    m.go('car', { index: 0 });
  };
  /** Leave the title screen. An online build asks a new player for a name first (onlineModel.js). */
  m.start = (afterTutorial) => {
    // a new player's first race is the guided one (skippable); the menu comes after it
    if (!afterTutorial && h.tutorialDue && h.tutorialDue()) { h.onTutorial(); return; }
    if (m.askName && m.askName('main')) return;
    m.go('main');
  };
  m.playTutorial = () => { if (h.onTutorial) h.onTutorial(); };
  /** split screen on this screen, phones as controllers (docs/SPLIT-SCREEN.md) */
  m.openCouch = () => { if (h.onCouch) h.onCouch(); };
  m.openMp = () => {
    mp.msg = '';
    const at = { index: m.mpFirstIndex() };
    if (m.askName && m.askName('mp', at)) return;
    m.go('mp', at);
  };
  /** the relay can match players into public rooms */
  m.hasQuick = () => mp.features.includes('quick');
  /** Quick battle: a relay that knows battle rooms, and a build with arenas */
  m.hasQuickBattle = () => m.hasQuick() && mp.features.includes('battle') && arenas.length > 0;
  m.hasCup = () => m.hasQuick() && mp.features.includes('cup') && !!m.openCup;
  /** ranked needs a profile: the rating belongs to it */
  m.canRanked = () => m.hasQuick() && !!(m.online && m.online.profile);
  m.mpFirstIndex = () => (m.hasQuick() ? MP_QUICK_I : MP_HOST_I);
  m.setMpFeatures = (list) => {
    mp.features = Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
    bump();
  };
  /** The name sent to a multiplayer room: the player's online name when there is one. */
  m.mpName = () => (m.online && m.online.profile ? cleanName(m.online.profile.name) : settings.playerName);
  m.openOptions = (from) => { m.returnTo = from || 'main'; m.go('options', { index: 0 }); };
  m.openControls = (from) => { m.returnTo = from || 'main'; m.go('controls', { index: 0 }); };

  m.setCar = (i) => {
    const n = cars.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    if (cars[i].id === sel.carId) return;
    sel.carId = cars[i].id;
    m.paintCur = -1;
    if (!carLocked(sel.carId)) { openCar = sel.carId; store.saveSel(); } // a locked car can be looked at, not kept
    sound('ui-move');
    m.emitPreview();
    bump();
  };
  m.setTrack = (i) => {
    const list = m.trackList(), n = list.length, key = inArena() ? 'arenaId' : 'trackId';
    if (!n) return;
    i = ((i % n) + n) % n;
    if (list[i].id === sel[key]) return;
    sel[key] = list[i].id;
    store.saveSel();
    sound('ui-move');
    m.emitPreview();
    bump();
  };

  m.buildConfig = (mode) => {
    const t = mode === 'championship' ? tracks[0] : m.curTrack();
    return {
      mode,
      trackId: t ? t.id : null,
      carId: sel.carId,
      paintId: m.paintId(),
      laps: mode === 'championship' ? Math.min(8, Math.max(2, (t && t.defaultLaps) || 3)) : m.curLaps(),
      opponents: mode === 'timetrial' ? 0 : sel.opponents,
      difficulty: sel.difficulty,
      playerName: settings.playerName,
      mirror: mode !== 'championship' && mode !== 'battle' && m.mirrorOn(),
      conditions: sel.conditions || 'random',
    };
  };
  /** mirror mode: { open, hint } from the game (driver level), and whether the player picked it */
  m.mirrorState = () => (h.mirrorState ? h.mirrorState() : { open: false, hint: '' });
  m.mirrorOn = () => !!sel.mirror && m.mirrorState().open;

  m.confirmCar = () => {
    if (carLocked(sel.carId)) {
      // locked: say why (the hint is on the card) instead of going on
      sound('ui-back');
      m.nudge++;
      bump();
      return;
    }
    if (mp.purpose === 'lobby') {
      // "Change car" from the lobby
      store.saveSel();
      mp.purpose = null;
      const you = mp.lobby.players.find((p) => p.isYou);
      if (you) you.carId = sel.carId;
      m.go('lobby', { index: m.lobbyCarIndex() });
      if (h.onMpCar) h.onMpCar({ carId: sel.carId });
    } else if (mp.purpose) {
      store.saveSel();
      m.mpConnect();
    } else if (sel.mode === 'championship') {
      store.saveSel();
      if (h.onStart) h.onStart(m.buildConfig('championship'));
    } else {
      m.go('track', { index: 0 });
    }
  };

  m.startRace = () => {
    store.saveSel();
    if (carLocked(sel.carId)) return;
    if (h.onStart) h.onStart(m.buildConfig(MODE_ROWS[sel.mode] ? sel.mode : 'race'));
  };

  // ---- multiplayer: name / host / join
  m.setMsg = (text, err) => {
    mp.msg = text || '';
    mp.msgErr = !!err;
    bump();
  };
  /** True (and says so) when there is no network to host or join on. */
  const blockOffline = () => {
    if (!isOffline()) return false;
    m.setMsg(MP_OFFLINE_MSG, true);
    return true;
  };
  m.mpToCar = (purpose) => {
    if (blockOffline()) return;
    // the screen was opened while offline, so the name was not asked for yet
    if (m.askName && m.askName('mp', { index: mpIndexOf(purpose) })) return;
    mp.msg = '';
    mp.purpose = purpose;
    m.go('car', { index: 0 });
  };
  m.mpSubmitJoin = () => {
    if (blockOffline()) return;
    const input = m.refs.codeInput;
    if (input) mp.code = cleanCode(input.value);
    if (mp.code.length !== 4) {
      m.setMsg(mp.code ? 'Room codes have 4 letters — ' + (4 - mp.code.length) + ' more to go.' : 'Type the 4-letter room code from the host first.', true);
      m.nav.focus(MP_CODE_I, true);
      if (input) input.focus();
      return;
    }
    m.mpToCar('join');
  };
  m.setCode = (v) => {
    const c = cleanCode(v);
    if (c !== mp.code && mp.msg) { mp.msg = ''; bump(); }
    mp.code = c;
  };
  m.mpCancel = () => {
    if (!mp.busy) return;
    mp.busy = false;
    mp.msg = '';
    m.go('mp', { index: mpIndexOf(mp.lastPurpose) });
    if (h.onMpLeave) h.onMpLeave();
  };
  /** Called by the car screen once a car is confirmed for hosting / joining / a quick or ranked race. */
  m.mpConnect = () => {
    const purpose = mp.purpose;
    const host = purpose === 'host';
    const quick = Object.hasOwn(QUICK_MODES, purpose);
    mp.purpose = null;
    mp.lastJoin = purpose === 'join';
    mp.lastPurpose = purpose;
    const fn = quick ? h.onMpQuick : host ? h.onMpHost : h.onMpJoin;
    const back = { index: mpIndexOf(purpose) };
    if (isOffline()) {
      m.go('mp', back);
      m.setMsg(MP_OFFLINE_MSG, true);
      return;
    }
    if (!fn) {
      mp.msg = 'Multiplayer is not available here.';
      mp.msgErr = true;
      m.go('mp', back);
      return;
    }
    mp.busy = true;
    mp.busyText = quick ? QUICK_BUSY[purpose] : host ? 'Opening a new room' : 'Joining room ' + mp.code;
    mp.msg = '';
    m.go('mp');
    // After go(): the integrator may answer synchronously with showLobby() / showMpError().
    if (quick) fn({ playerName: m.mpName(), carId: sel.carId, mode: QUICK_MODES[purpose] });
    else if (host) fn({ playerName: m.mpName(), carId: sel.carId });
    else fn({ code: mp.code, playerName: m.mpName(), carId: sel.carId });
  };
  /** Join a room by its code straight away (an invite from a friend, the party leader's room): no car screen. */
  m.mpJoinCode = (code) => {
    const c = cleanCode(code);
    if (c.length !== 4 || !h.onMpJoin) return;
    if (mp.active || mp.busy) return;
    mp.code = c;
    mp.purpose = 'join';
    open();
    m.mpConnect();
  };
  /** Open a private room straight away with the car picked last (a rematch): no car screen. */
  m.mpHostNow = () => {
    if (!h.onMpHost || mp.active || mp.busy) return;
    mp.purpose = 'host';
    open();
    m.mpConnect();
  };
  /** The network came or went: refresh the offline notice. */
  m.onNetworkChange = () => {
    if (m.current === 'mp' && !mp.busy) {
      if (isOffline()) { mp.msg = MP_OFFLINE_MSG; mp.msgErr = true; }
      else if (mp.msg === MP_OFFLINE_MSG) mp.msg = '';
    }
    bump();
  };

  // ---- multiplayer: lobby
  // host: link, track, laps, difficulty, bots, start, car, leave    guest: link, car, leave
  // (the rows keep their place when hidden, so these hold whatever the mode: see Lobby in Menu.jsx)
  const lobbyVotes = () => (mp.lobby.vote && Array.isArray(mp.lobby.vote.options) ? mp.lobby.vote.options.length : 0);
  const lobbyOwner = () => !!mp.lobby.isHost && !mp.lobby.quick;
  m.lobbyDefaultIndex = () => (lobbyVotes() ? 1 : lobbyOwner() ? 1 + LOBBY_HOST_ROWS : 1); // a vote, else Start (host) / the car (guest)
  m.lobbyCarIndex = () => 1 + lobbyVotes() + (lobbyOwner() ? LOBBY_HOST_ROWS + 1 : 0);
  m.lobbyChange = (key, v) => {
    const st = mp.lobby.settings;
    if (st[key] === v) return;
    st[key] = v;
    mp.editAt = performance.now();
    bump();
    if (key === 'mode' && v === 'battle' && !arenas.some((a) => a.id === st.arenaId)) st.arenaId = arenas.length ? arenas[0].id : null;
    if (key === 'trackId' || key === 'arenaId' || key === 'mode' || key === 'conditions') m.emitPreview();
    if (h.onMpSettings) h.onMpSettings(Object.assign({}, st));
  };
  m.lobbyStart = () => { if (h.onMpStart) h.onMpStart(Object.assign({}, mp.lobby.settings)); };
  /** a vote for the next track (the lobby and the results screen) */
  m.lobbyVote = (trackId) => {
    const v = mp.lobby.vote;
    if (!v || !v.options.some((o) => o.id === trackId)) return;
    v.mine = trackId;
    bump();
    if (h.onMpVote) h.onMpVote(trackId);
  };
  m.lobbyChangeCar = () => {
    mp.carBefore = sel.carId;
    const you = mp.lobby.players.find((p) => p.isYou);
    if (you && cars.some((c) => c.id === you.carId)) sel.carId = you.carId;
    mp.purpose = 'lobby';
    m.go('car', { index: 0 });
  };
  m.lobbyLeave = () => {
    mp.active = false;
    mp.purpose = null;
    m.go('main');
    if (h.onMpLeave) h.onMpLeave();
  };

  const applyLobby = (p, full) => {
    const lb = mp.lobby;
    const d = p || {};
    const prevTrack = lb.settings.mode === 'battle' ? lb.settings.arenaId : lb.settings.trackId;
    const prevCond = lb.settings.conditions;
    if ('code' in d) lb.code = String(d.code == null ? '' : d.code).toUpperCase();
    if (Array.isArray(d.joinUrls)) lb.joinUrls = d.joinUrls.filter((u) => typeof u === 'string' && u);
    if ('isHost' in d) lb.isHost = !!d.isHost;
    if (Array.isArray(d.players)) lb.players = d.players.filter(Boolean).map((x) => Object.assign({}, x));
    // The host owns the settings: ignore echoes that race with what was just picked locally.
    if (d.settings && (full || !lb.isHost || performance.now() - mp.editAt > 1500)) lb.settings = m.normSettings(d.settings, lb.settings);
    if ('status' in d) lb.status = d.status;
    if ('quick' in d) lb.quick = d.quick ? Object.assign({}, d.quick) : null;
    if ('vote' in d) lb.vote = d.vote ? Object.assign({}, d.vote, { options: (d.vote.options || []).map((o) => Object.assign({}, o)) }) : null;
    bump();
    if (m.current === 'lobby' && ((lb.settings.mode === 'battle' ? lb.settings.arenaId : lb.settings.trackId) !== prevTrack || lb.settings.conditions !== prevCond)) m.emitPreview();
    if (m.lobbyChanged && (full || Array.isArray(d.players) || 'isHost' in d)) m.lobbyChanged(lb.players, lb.isHost); // (extrasModel.js)
  };

  const open = () => {
    if (m.visible) return;
    m.visible = true;
    m.shownAt = performance.now();
  };

  m.showLobby = (data) => {
    if (!MULTIPLAYER) return;
    const changingCar = m.visible && mp.active && m.current === 'car' && mp.purpose === 'lobby';
    mp.busy = false;
    mp.msg = '';
    if (!mp.active) {
      mp.lobby = { code: '', joinUrls: [], isHost: false, players: [], settings: m.normSettings(null, { trackId: sel.trackId, laps: m.curLaps(), difficulty: sel.difficulty, bots: DEFAULT_OPPONENTS }), status: null, quick: null, vote: null };
      mp.editAt = -1e9;
    }
    mp.active = true;
    if (!changingCar) mp.purpose = null;
    open();
    if (changingCar || m.current === 'lobby') {
      applyLobby(data, true); // already there (or picking a car): refresh in place, keep the focus where it is
      return;
    }
    // apply before go() so the first onPreview carries the lobby track
    const lb = mp.lobby;
    const d = data || {};
    if ('isHost' in d) lb.isHost = !!d.isHost;
    if (d.settings) lb.settings = m.normSettings(d.settings, lb.settings);
    m.go('lobby');
    applyLobby(data, true);
  };

  m.updateLobby = (partial) => {
    if (!MULTIPLAYER) return;
    if (!m.visible || !mp.active || !partial) return;
    applyLobby(partial, false);
  };

  m.showMpError = (message) => {
    if (!MULTIPLAYER) return;
    mp.busy = false;
    mp.active = false;
    mp.purpose = null;
    open();
    mp.msg = String(message == null || message === '' ? 'Could not connect.' : message);
    mp.msgErr = true;
    m.go('mp', { index: mpIndexOf(mp.lastPurpose) });
  };

  // ---- back actions per screen
  m.backs = {
    main: () => {
      sel.mainIndex = m.nav.index;
      store.saveSel();
      m.go('title');
    },
    car: () => {
      if (mp.purpose === 'lobby') {
        // cancelled: put the previous car back
        mp.purpose = null;
        if (mp.carBefore && cars.some((c) => c.id === mp.carBefore)) sel.carId = mp.carBefore;
        store.saveSel();
        m.go('lobby', { index: m.lobbyCarIndex() });
      } else if (mp.purpose) {
        const at = mpIndexOf(mp.purpose);
        mp.purpose = null;
        m.go('mp', { index: at });
      } else m.go('main');
    },
    track: () => m.go('car'),
    options: () => m.go(m.returnTo),
    controls: () => m.go(m.returnTo),
    mp: () => { mp.msg = ''; m.go('main'); },
    lobby: () => m.lobbyLeave(),
  };

  // ---- keyboard
  /** Screen-specific keys, before the generic focus-list handling. */
  const screenKey = (e) => {
    if (m.current === 'title') {
      if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) { sound('ui-select'); m.start(); }
        return true;
      }
      return false;
    }
    if (m.current === 'profile') {
      const it = m.nav.current();
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      // Typing with the name row / save button highlighted goes straight into the name field.
      if (m.refs.profileInput && it && (it.id === 'pname' || it.id === 'save') && plain && /^[\p{L}\p{N}]$/u.test(e.key)) {
        m.nav.focus(0, true);
        m.refs.profileInput.focus();
        m.refs.profileInput.select(); // a name that is there is replaced, not appended to
        return 'pass';
      }
      // ... and with the password row or its button highlighted, into the password field
      if (m.refs.passInput && it && (it.id === 'ppass' || it.id === 'pgo') && plain && e.key.length === 1 && e.key !== ' ') {
        m.nav.focus(m.nav.indexOf('ppass'), true);
        m.refs.passInput.focus();
        return 'pass';
      }
    }
    if (m.current === 'mp') {
      if (mp.busy) {
        if (e.key === 'Escape') {
          if (!e.repeat) { sound('ui-back'); m.mpCancel(); }
          return true;
        }
        return e.key === 'Backspace';
      }
      // Typing letters with the code row / join button highlighted goes straight into the code field.
      const it = m.nav.current();
      if (it && (it.id === 'code' || it.id === 'join') && /^[a-zA-Z]$/.test(e.key) && m.refs.codeInput) {
        m.nav.focus(MP_CODE_I, true);
        m.refs.codeInput.focus();
        m.refs.codeInput.select(); // a full code is replaced, not appended to
        return 'pass';
      }
    }
    return false;
  };

  /** Returns true (handled), 'pass' (let the browser use it but keep it away from the game) or false. */
  m.handleKey = (e) => {
    if (!m.current) return false;
    /** @type {any} text inputs carry their submit handler in `_ttSubmit` */
    const active = document.activeElement;
    if (active && active.classList && active.classList.contains('tr-input')) {
      if (e.key === 'Enter' && active._ttSubmit) {
        if (!e.repeat) { sound('ui-select'); active._ttSubmit(); }
        return true;
      }
      if (e.key === 'Enter' || e.key === 'Escape') {
        active.blur();
        sound('ui-select');
        return true;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        active.blur();
        return m.nav.key(e);
      }
      return 'pass';
    }
    const own = screenKey(e);
    if (own) return own;
    // Backspace must not throw you out of the lobby room
    if (e.key === 'Escape' || (e.key === 'Backspace' && m.current !== 'lobby')) {
      if (e.repeat) return true;
      if (m.backs[m.current]) m.back();
      return true;
    }
    if (m.current === 'title') return false;
    return m.nav.key(e);
  };

  // ---- show / hide (ui.showMenu / ui.hideMenu)
  m.show = (screen = 'title', opts) => {
    m.visible = true;
    m.shownAt = performance.now();
    mp.purpose = null;
    mp.busy = false;
    mp.active = false;
    let name = SCREEN_ALIASES[screen] || screen || 'title';
    if (name === 'lobby') name = 'mp'; // the lobby itself only opens through showLobby(data)
    if (name === 'mp' && !MULTIPLAYER) name = 'main';
    if (name === 'mp') {
      mp.msg = '';
      const jc = opts && opts.joinCode != null ? cleanCode(opts.joinCode) : '';
      if (jc) mp.code = jc;
      const at = { index: jc ? MP_JOIN_I : m.mpFirstIndex() };
      if (!(m.askName && m.askName('mp', at))) m.go('mp', at);
    } else if (name === 'boards' && m.online) m.openBoards(opts && opts.trackId);
    else if (name === 'profile' && m.online && opts && opts.link) m.openLink(opts.link);
    else if (name === 'profile' && m.online) m.openProfile('main');
    else if (name === 'garage' && m.online) m.openGarage();
    else if (name === 'matches' && m.online) m.openMatches('main');
    // back from a race: once, after a few of them, the game offers a password for the name (onlineModel.js)
    else if (name === 'main' && m.offerPassword && m.offerPassword()) { /* the name screen is open */ }
    else m.go(name);
  };
  m.hide = () => {
    mp.busy = false;
    mp.active = false;
    mp.purpose = null;
    if (!m.visible) return;
    blurInput();
    if (m.current) m.index[m.current] = m.nav.index;
    m.visible = false;
    bump();
  };
  m.getSelection = () => ({ mode: sel.mode, carId: sel.carId, paintId: m.paintId(), trackId: sel.trackId, laps: m.curLaps(), opponents: sel.opponents, difficulty: sel.difficulty });
  m.isTouch = isTouch;

  if (ONLINE && online) attachOnline(m, { online, store, bump, presence });

  return m;
}
