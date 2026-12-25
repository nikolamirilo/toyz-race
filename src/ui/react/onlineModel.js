// Menu state and actions for the online screens (leaderboards, the player's name), added to the menu model when the
// game is built with the ONLINE flag. The screens are in Online.jsx; the server calls are made by src/online/index.js.
//
// The name: an online build has one name per player, unique on the server and kept with a secret token on the device
// (the "profile"). A new player is asked for it once, on leaving the title screen, and it is then the name everywhere:
// leaderboards, multiplayer rooms, results. It is changed on the same screen, reached from Options, the multiplayer
// screen and the leaderboards.
//
// The password: optional, added on the same screen. With one, a player who types their own name on another device
// (the name is taken) is asked "is this you?" and signs in with the password. The game offers a password once, after
// a few races; nobody has to have one.

import { cleanName, DEFAULT_SETTINGS } from '../storage.js';
import { PARTS, SLOTS, PAINT_COLORS, PAINT_PRICE, POWER_PRICE, FINISH_IDS, buyCheck, ownsPart, buildFor, stockBuild } from '../../cars/tuning.js';
import { COSMETICS, COSMETIC_BY_ID, EVENT_LAPS } from '../../online/career.js';
import { boardIdOf, baseTrackId, isMirrorBoard } from '../../tracks/rules.js';
import { attachExtras } from './extrasModel.js';

/** navigator.onLine is false only with no network at all (same test as the multiplayer screens). */
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export const BOARD_CLASSES = [
  { value: '', label: 'All cars' },
  { value: 'Rookie', label: 'Rookie' },
  { value: 'Amateur', label: 'Amateur' },
  { value: 'Pro', label: 'Pro' },
];
export const BOARD_OFFLINE_MSG = "You're offline. The leaderboards need a network connection.";
const NAME_OFFLINE_MSG = "You're offline. Names are checked on the server, so this needs a network connection.";
const PASS_OFFLINE_MSG = "You're offline. This needs a network connection.";
const UNREACHABLE_MSG = "Can't reach the server. Try again.";
/** What the player may type as a name; the server decides what is allowed. */
const draftName = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, 12);
/** A password as typed: nothing is cut out of it but what no keyboard types. The server's rules: server/passwords.js. */
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;
const draftPass = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, PASSWORD_MAX);
/** Single-player races before the game offers a password, and the XP that stands for as many races online. */
const OFFER_RACES = 3;
const OFFER_XP = 150;

/**
 * @param {any} m the menu model (menuModel.js)
 * @param {{ online: ReturnType<typeof import('../../online/index.js').createOnline>, store: any, bump: () => void, presence?: any }} ctx
 */
export function attachOnline(m, { online, store, bump, presence = null }) {
  const { sel, settings, tracks } = m;
  const h = m.handlers;

  m.online = online;
  /** leaderboard screen */
  const ob = m.ob = {
    trackId: sel.trackId,
    mirror: false, // the track's mirror board (its own times)
    cls: '',
    row: 0, // highlighted row of the table
    board: null, // the answer being shown, for this track and class
    loading: false,
    err: '',
    req: 0, // number of the latest request: an older answer that arrives late is dropped
    busy: false, // downloading a ghost
    msg: '',
    msgErr: false,
  };
  /**
   * name screen. `first`: it was opened because a name is needed before `dest` (the main menu on the first start, the
   * leaderboards, multiplayer), not from a menu row. `failed`: the last try failed for a reason other than the name
   * itself. `skipped`: the player chose to play without a name for now; asked again the next time the game starts.
   */
  const pf = m.pf = {
    draft: '', busy: false, msg: '', msgErr: false, confirm: false, returnTo: 'boards',
    first: false, dest: 'main', destOpts: null, failed: false, skipped: false,
    /** @type {{ token: string, name: string, checking: boolean, err: string } | null} a device link being opened */
    link: null,
    shown: '', // this device's link, on screen
    pass: '', // the password being typed
    show: false, // it is on screen as text, not dots
    login: '', // the taken name whose owner is asked for the password ("is this you?"), or ''
    offer: false, // the game opened the screen to offer a password (once, after a few races)
    toPass: false, // the cursor goes into the password field as soon as that row is drawn (see m.focusPassword)
  };
  m.refs.profileInput = null;
  m.refs.passInput = null;

  // ---------------------------------------------------------------- leaderboards
  /** The rows on screen: the top of the board, then the player's own row when it is further down. */
  m.boardRows = () => {
    const b = ob.board;
    if (!b) return [];
    const rows = b.entries.slice();
    if (b.me && !rows.some((e) => e.you)) rows.push(b.me);
    return rows;
  };

  m.loadBoard = async (fresh) => {
    const req = ++ob.req;
    const { cls } = ob;
    const trackId = m.boardId();
    if (isOffline()) {
      ob.loading = false;
      ob.board = null;
      ob.err = BOARD_OFFLINE_MSG;
      bump();
      return;
    }
    ob.loading = true;
    ob.err = '';
    bump();
    const r = await online.leaderboard(trackId, cls || undefined, { fresh: !!fresh });
    if (req !== ob.req) return;
    ob.loading = false;
    if (r.ok) {
      ob.board = r.board;
      ob.err = '';
      const rows = m.boardRows();
      // start on the player's own row when there is one
      const own = rows.findIndex((e) => e.you);
      ob.row = Math.max(0, Math.min(rows.length - 1, own >= 0 && !fresh ? own : ob.row));
    } else {
      ob.board = null;
      ob.err = r.error === 'offline' ? "Can't reach the server. Check your connection and try again." : r.message;
    }
    bump();
  };

  /** the board on screen: the track's id, or its mirror board ('garden-m') */
  m.boardId = () => boardIdOf(ob.trackId, !!ob.mirror);
  m.setBoardMirror = (on) => {
    on = !!on;
    if (on === !!ob.mirror) return;
    ob.mirror = on;
    ob.board = null;
    ob.row = 0;
    ob.msg = '';
    m.loadBoard();
  };
  m.openBoards = (trackId) => {
    if (trackId) { ob.mirror = isMirrorBoard(trackId) && m.mirrorState().open; trackId = baseTrackId(trackId); }
    if (trackId && tracks.some((t) => t.id === trackId)) ob.trackId = trackId;
    else if (!tracks.some((t) => t.id === ob.trackId)) ob.trackId = sel.trackId;
    if (m.askName('boards')) return;
    ob.board = null;
    ob.row = 0;
    ob.msg = '';
    ob.busy = false;
    m.go('boards', { index: 0 });
    m.loadBoard();
  };
  m.setBoardTrack = (id) => {
    if (id === ob.trackId) return;
    ob.trackId = id;
    ob.board = null;
    ob.row = 0;
    ob.msg = '';
    m.emitPreview();
    m.loadBoard();
  };
  m.setBoardClass = (cls) => {
    if (cls === ob.cls) return;
    ob.cls = cls;
    ob.board = null;
    ob.row = 0;
    ob.msg = '';
    m.loadBoard();
  };
  m.setBoardRow = (i) => {
    const n = m.boardRows().length;
    if (!n) return;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === ob.row) return;
    ob.row = i;
    m.sound('ui-move');
    bump();
  };

  /** Start a Time Trial on the board's track against the highlighted lap. */
  m.raceGhost = async () => {
    const row = m.boardRows()[ob.row];
    if (!row) { if (!ob.loading) m.loadBoard(true); return; }
    if (ob.busy) return;
    ob.busy = true;
    ob.msg = `Loading ${row.you ? 'your' : row.name + "'s"} lap…`;
    ob.msgErr = false;
    bump();
    const trackId = ob.trackId, mirror = !!ob.mirror;
    const r = await online.ghost(row.lapId);
    ob.busy = false;
    if (!m.visible || m.current !== 'boards' || ob.trackId !== trackId || !!ob.mirror !== mirror) { bump(); return; } // the player moved on
    if (!r.ok) {
      ob.msg = r.error === 'offline' ? "Can't reach the server. Try again." : r.message;
      ob.msgErr = true;
      bump();
      return;
    }
    ob.msg = '';
    sel.trackId = trackId;
    sel.mode = 'timetrial';
    store.saveSel();
    if (h.onStart) h.onStart({ ...m.buildConfig('timetrial'), trackId, mirror: !!ob.mirror, ghost: r.ghost });
  };

  // ---------------------------------------------------------------- name
  /** The online name is the name everywhere: single-player results and multiplayer rooms show it too. */
  const syncName = (tell) => {
    const p = online.profile;
    const n = p ? cleanName(p.name) : '';
    if (!n || n === settings.playerName) return;
    settings.playerName = n;
    if (tell) m.emitSettings(); else store.saveSettings();
  };
  syncName(false); // the handlers are not ready to be called while the UI is being built

  const clearPass = () => {
    pf.pass = '';
    pf.show = false;
    if (m.refs.passInput) m.refs.passInput.value = '';
  };
  const openName = (returnTo, index = 0) => {
    pf.returnTo = returnTo;
    const p = online.profile;
    // a name typed into Options before the game had online names is offered again
    pf.draft = p ? p.name : settings.playerName !== DEFAULT_SETTINGS.playerName ? settings.playerName : '';
    pf.msg = '';
    pf.msgErr = false;
    pf.confirm = false;
    pf.busy = false;
    pf.failed = false;
    pf.login = '';
    pf.offer = false;
    pf.toPass = false;
    clearPass();
    m.go('profile', { index });
  };
  /** The name screen, opened from a menu row. `from`: the screen Back returns to. */
  m.openProfile = (from) => {
    pf.first = false;
    openName(from || 'boards');
  };
  /**
   * A player without a name chooses one before the main menu (first start), the leaderboards or multiplayer.
   * Returns true when the name screen was opened in place of `dest`; the player goes on to `dest` once the name is
   * saved. Not asked while offline or on a server without leaderboards, where no name can be given out.
   * @param {'main' | 'boards' | 'mp' | 'garage' | 'matches' | 'friends' | 'career'} dest
   * @param {{ index?: number }} [opts] passed to go(dest)
   */
  m.askName = (dest, opts) => {
    if (online.profile || online.state === 'disabled' || isOffline()) return false;
    if (dest === 'main' && pf.skipped) return false;
    pf.first = true;
    pf.dest = dest;
    pf.destOpts = opts || null;
    openName(dest === 'main' ? 'title' : 'main');
    return true;
  };
  /** Go on to where the player was heading when the name screen came up. */
  const arrive = () => {
    const { dest, destOpts } = pf;
    pf.first = false;
    if (dest === 'boards') m.openBoards();
    else if (dest === 'garage') m.openGarage();
    else if (dest === 'matches') m.openMatches(destOpts && destOpts.from);
    else if (dest === 'friends') m.openFriends(destOpts && destOpts.from);
    else if (dest === 'career') m.openCareer(destOpts && destOpts.from);
    else if (['trophies', 'collection', 'rivals', 'crew'].includes(dest)) m.openCareerTab(dest, destOpts && destOpts.from);
    else if (dest === 'cup' && m.openCup) m.openCup(destOpts && destOpts.from);
    else m.go(dest, destOpts || {});
  };
  /** Only on the first start, and only when the server cannot give a name right now: play, choose a name later. */
  m.canSkipName = () => pf.first && pf.dest === 'main' && !online.profile && (online.state !== 'ok' || pf.failed);
  m.skipName = () => {
    if (!m.canSkipName()) return;
    pf.skipped = true;
    arrive();
  };
  const tidyName = (v) => draftName(v).replace(/\s+/g, ' ').trim();
  // (a field also reports its text when it loses the cursor: only a text that changed takes the message away)
  m.setProfileDraft = (v) => {
    const draft = draftName(v);
    if (draft === pf.draft) return;
    pf.draft = draft;
    let changed = !!(pf.msg || pf.confirm);
    // another name than the one the password was asked for: back to choosing a name
    if (pf.login && tidyName(draft) !== pf.login) { pf.login = ''; clearPass(); changed = true; }
    if (changed) { pf.msg = ''; pf.confirm = false; bump(); }
  };
  m.setPassDraft = (v) => {
    const pass = draftPass(v);
    if (pass === pf.pass) return;
    pf.pass = pass;
    if (pf.msg && pf.msgErr) { pf.msg = ''; bump(); }
  };
  m.togglePassShown = () => { pf.show = !pf.show; };
  const say = (text, err) => { pf.msg = text; pf.msgErr = !!err; bump(); };
  /** Put the highlight on the password row and the cursor in its field. */
  const toPassword = () => {
    const i = m.nav.indexOf('ppass');
    if (i >= 0) m.nav.focus(i, true);
    const el = m.refs.passInput;
    if (el) { try { el.focus(); } catch (e) { /* the row is highlighted: Enter gets there too */ } }
  };
  /**
   * Called by the screen in the same step that draws the password row for "is this you?". Not from a timer: a key
   * pressed before the timer ran would still land in the name field, change the name and leave the question.
   */
  m.focusPassword = () => {
    pf.toPass = false;
    toPassword();
  };
  /** A name was saved or signed in to: on to where the player was heading, when the screen came up for that. */
  const settled = (text) => {
    syncName(true);
    ob.board = null;
    if (pf.first && m.visible && m.current === 'profile') { pf.msg = ''; arrive(); return undefined; }
    return say(text, false);
  };

  /** Create the profile, or rename it when there is one. With "is this you?" on screen: sign in. */
  m.submitProfile = async () => {
    if (pf.busy) return;
    const input = m.refs.profileInput;
    if (input) m.setProfileDraft(input.value);
    if (pf.login) return m.signIn();
    const name = tidyName(pf.draft);
    const had = online.profile;
    pf.confirm = false;
    if (name.length < 2) return say('Type a name of 2 to 12 letters or digits.', true);
    if (had && name === had.name) return say('That is your name already.', false);
    if (isOffline()) { pf.failed = true; return say(NAME_OFFLINE_MSG, true); }
    pf.busy = true;
    say('Saving…', false);
    const r = had ? await online.rename(name) : await online.createProfile(name);
    pf.busy = false;
    if (!r.ok) {
      // a name that is taken or not allowed is the player's to fix; anything else is the server's
      pf.failed = r.error !== 'name_taken' && r.error !== 'bad_name';
      // a new player typed a name whose owner has a password: it may be theirs, from another device
      if (!had && r.error === 'name_taken' && /** @type {any} */ (r).hasPassword) {
        pf.login = name;
        clearPass();
        pf.toPass = m.visible && m.current === 'profile'; // the screen moves the cursor when it draws the row
        say(`${name} is taken. Is it yours? Type your password.`, false);
        return undefined;
      }
      return say(r.error === 'offline' ? UNREACHABLE_MSG : r.message, true);
    }
    pf.failed = false;
    pf.draft = r.profile.name;
    if (input) { input.blur(); input.value = pf.draft; } // done typing: on a phone this puts the keyboard away
    return settled(had ? 'Name changed.' : 'Name saved. Your Time Trial laps now go on the leaderboards.');
  };

  // ---------------------------------------------------------------- password
  /** "Is this you?": sign in to the taken name with its password. */
  m.signIn = async () => {
    if (pf.busy || online.profile || !pf.login) return undefined;
    const input = m.refs.passInput;
    if (input) pf.pass = draftPass(input.value);
    if (!pf.pass) { say('Type your password.', true); toPassword(); return undefined; }
    if (isOffline()) { pf.failed = true; return say(NAME_OFFLINE_MSG, true); }
    pf.busy = true;
    say('Signing in…', false);
    const r = await online.login(pf.login, pf.pass);
    pf.busy = false;
    if (!r.ok) {
      pf.failed = r.error !== 'wrong_password' && r.error !== 'slow_down';
      return say(r.error === 'offline' ? UNREACHABLE_MSG : r.message, true);
    }
    pf.failed = false;
    pf.login = '';
    if (input) input.blur();
    clearPass();
    pf.draft = r.profile.name;
    if (m.refs.profileInput) m.refs.profileInput.value = pf.draft;
    return settled(`Welcome back, ${r.profile.name}. Your oil drops, garage and progress are here.`);
  };

  /** Give the profile a password, or a new one. Other devices are signed out by it. */
  m.savePassword = async () => {
    if (pf.busy || !online.profile) return undefined;
    const input = m.refs.passInput;
    if (input) pf.pass = draftPass(input.value);
    pf.confirm = false;
    if ([...pf.pass].length < PASSWORD_MIN) { say(`A password needs at least ${PASSWORD_MIN} characters.`, true); toPassword(); return undefined; }
    if (isOffline()) return say(PASS_OFFLINE_MSG, true);
    pf.busy = true;
    say('Saving…', false);
    const r = await online.setPassword(pf.pass);
    pf.busy = false;
    if (!r.ok) return say(r.error === 'offline' ? UNREACHABLE_MSG : r.message, true);
    if (input) input.blur();
    clearPass();
    pf.shown = ''; // a device link from before the password stopped working
    const text = r.changed
      ? 'Password changed. Other devices need the new one to sign in.'
      : 'Password saved. Sign in on any device with your name and this password.';
    pf.offer = false; // the offer was taken: the screen is the ordinary name screen again, Back leads to the menu
    return say(text, false);
  };

  /** Sign this device out. The profile stays on the server; the name and the password open it again. */
  m.signOut = async () => {
    if (pf.busy || !online.profile) return undefined;
    pf.confirm = false;
    if (isOffline()) return say(PASS_OFFLINE_MSG, true);
    pf.busy = true;
    say('Signing out…', false);
    const r = await online.signOut();
    pf.busy = false;
    if (!r.ok) return say(r.error === 'offline' ? UNREACHABLE_MSG : r.message, true);
    clearPass();
    ob.board = null;
    return say('Signed out on this device. Type your name and your password to sign in again.', false);
  };

  /**
   * After a few races the game offers a password, once per profile on this device: without one the name lives only
   * on this device. Returns true when the name screen was opened for it, in place of the main menu.
   */
  m.offerPassword = () => {
    if (!online.profile || online.hasPassword !== false || online.passwordOffered || online.state !== 'ok' || isOffline()) return false;
    const c = online.careerInfo;
    const played = (m.progress && m.progress.races >= OFFER_RACES) || !!(c && c.level && c.level.total >= OFFER_XP);
    if (!played) return false;
    online.notePasswordOffered();
    pf.first = false;
    openName('main', 2); // the highlight on the password row
    pf.offer = true;
    say(`Add a password and ${online.profile.name} is yours on every device, and still yours if this browser forgets it.`, false);
    return true;
  };
  /** "Not now" on the offer. A password can be added later from Options. */
  m.skipPassword = () => {
    pf.offer = false;
    m.go('main');
  };

  /** Asks once more, then deletes the profile and its lap times. */
  m.deleteProfile = async () => {
    if (pf.busy || !online.profile) return;
    if (!pf.confirm) {
      pf.confirm = true;
      return say('This removes your name, your lap times, your oil drops and your garage. Press again to delete.', true);
    }
    pf.confirm = false;
    if (isOffline()) return say(BOARD_OFFLINE_MSG, true);
    pf.busy = true;
    say('Deleting…', false);
    const r = await online.deleteProfile();
    pf.busy = false;
    if (!r.ok) return say(r.error === 'offline' ? UNREACHABLE_MSG : r.message, true);
    pf.draft = '';
    if (m.refs.profileInput) m.refs.profileInput.value = '';
    clearPass();
    ob.board = null;
    return say('Profile deleted.', false);
  };

  // ---------------------------------------------------------------- garage (phase 4)
  /**
   * `draft`: the build on screen (what the preview car wears). Owned parts in it are fitted when the player leaves the
   * car or the screen; a part that is not owned is only tried on, and goes back to the fitted one.
   * `confirm`: 'slot:id' of a purchase waiting for a second press.
   */
  const gg = m.gg = { carId: sel.carId, draft: stockBuild(), busy: false, msg: '', msgErr: false, confirm: '' };
  const openCars = () => m.cars.filter((c) => !m.carLocked(c.id));
  const fitted = () => online.carGarage(gg.carId).build;
  const owned = () => online.carGarage(gg.carId).owned;
  const gsay = (text, err) => { gg.msg = text; gg.msgErr = !!err; bump(); };
  /** Rows of the garage, in screen order: [slot, label]. 'color' | 'accent' | 'finish' are the paint shop. */
  m.GARAGE_ROWS = [['engine', 'Engine'], ['boost', 'Turbo / nitro'], ['spoiler', 'Spoiler'], ['wheels', 'Wheels'], ['power', 'Power'], ['color', 'Paint'], ['accent', 'Trim'], ['finish', 'Finish']];
  const paintSlot = (row) => row === 'color' || row === 'accent' || row === 'finish';
  /** The options of a garage row: [{ value, label }]. */
  m.garageOptions = (row) => {
    const car = m.cars.find((c) => c.id === gg.carId);
    if (SLOTS.includes(/** @type {any} */ (row))) return PARTS[row].map((x) => ({ value: x.id, label: x.name }));
    if (row === 'power') return [{ value: 'own', label: (car && car.power ? car.power.name : 'Own power') + ' (own)' }].concat(m.cars.filter((c) => c.id !== gg.carId && c.power).map((c) => ({ value: c.id, label: c.power.name })));
    if (row === 'color') return [{ value: '', label: 'Factory' }].concat(PAINT_COLORS.map((x) => ({ value: x.hex, label: x.name })));
    if (row === 'accent') return PAINT_COLORS.map((x) => ({ value: x.hex, label: x.name }));
    return FINISH_IDS.map((f) => ({ value: f, label: f[0].toUpperCase() + f.slice(1) }));
  };
  m.garageValue = (row) => {
    const d = gg.draft;
    if (row === 'color') return d.paint ? d.paint.color : '';
    if (row === 'accent') return d.paint ? d.paint.accent : '';
    if (row === 'finish') return d.paint ? d.paint.finish : 'gloss';
    return d[row];
  };
  m.setGarageValue = (row, v) => {
    const car = m.cars.find((c) => c.id === gg.carId);
    const d = { ...gg.draft };
    if (row === 'color') d.paint = v ? { color: v, accent: d.paint ? d.paint.accent : String(car.accent || '#1e1e24').toLowerCase(), finish: d.paint ? d.paint.finish : 'gloss' } : null;
    else if (row === 'accent' || row === 'finish') {
      if (!d.paint) d.paint = { color: String(car.color || '#ffffff').toLowerCase(), accent: String(car.accent || '#1e1e24').toLowerCase(), finish: 'gloss' };
      d.paint = { ...d.paint, [row]: v };
    } else d[row] = v;
    gg.draft = buildFor(gg.carId, d);
    gg.confirm = '';
    gg.msg = '';
    m.emitPreview();
    bump();
  };
  /** What a row's current option costs or whether it is there: { state: 'fitted' | 'owned' | 'buy' | 'needs', price, needs } */
  m.garageState = (row) => {
    const o = owned();
    const f = fitted();
    if (paintSlot(row)) {
      if (!o.paint) return { state: gg.draft.paint ? 'buy' : 'fitted', price: PAINT_PRICE, slot: 'paint', id: 'shop' };
      return { state: JSON.stringify(gg.draft.paint) === JSON.stringify(f.paint) ? 'fitted' : 'owned', price: 0 };
    }
    const id = gg.draft[row];
    if (ownsPart(o, row, id, gg.carId)) return { state: f[row] === id ? 'fitted' : 'owned', price: 0 };
    const c = buyCheck(o, row, id, gg.carId);
    if (c.ok === false && c.reason === 'needs') return { state: 'needs', needs: PARTS[row].find((x) => x.id === c.needs).name, price: 0, slot: row, id };
    return { state: 'buy', price: c.ok ? c.price : row === 'power' ? POWER_PRICE : 0, slot: row, id };
  };
  /** The draft with every part that is not owned put back to the fitted one. */
  const ownedDraft = () => {
    const o = owned();
    const f = fitted();
    const d = { ...gg.draft };
    for (const s of [...SLOTS, 'power']) if (!ownsPart(o, s, d[s], gg.carId)) d[s] = f[s];
    if (!o.paint) d.paint = f.paint;
    return buildFor(gg.carId, d);
  };
  /** Fit what is owned in the draft, if it differs from what is fitted. */
  const saveDraft = async () => {
    if (!online.profile) return;
    const d = ownedDraft();
    if (JSON.stringify(d) === JSON.stringify(fitted())) return;
    const r = await online.fit(gg.carId, d);
    if (!r.ok) gsay(r.error === 'offline' ? "Can't reach the server: the parts were not fitted." : r.message, true);
  };
  const loadCar = (carId) => {
    gg.carId = carId;
    gg.draft = fitted();
    gg.confirm = '';
    m.emitPreview();
  };
  m.openGarage = () => {
    if (m.askName('garage')) return;
    const list = openCars();
    loadCar(list.some((c) => c.id === sel.carId) ? sel.carId : (list[0] || m.cars[0]).id);
    gg.msg = '';
    m.go('garage', { index: 0 });
    const before = JSON.stringify(gg.draft);
    online.loadGarage().then((r) => {
      if (!r.ok) gsay(r.error === 'offline' ? "Can't reach the server. Showing what was saved on this device." : r.message, true);
      // the server's copy, unless the player already started trying parts on
      else if (m.current === 'garage' && JSON.stringify(gg.draft) === before) { gg.draft = fitted(); m.emitPreview(); bump(); }
    });
  };
  m.garageCars = () => openCars().map((c) => ({ value: c.id, label: c.name }));
  m.setGarageCar = async (carId) => {
    if (carId === gg.carId) return;
    saveDraft().catch(() => {}); // reads the car and the draft before it waits
    loadCar(carId);
    gg.msg = '';
    bump();
  };
  /** Enter on a row: buy what it shows (asks once more first), or fit it. */
  m.garageEnter = async (row) => {
    if (gg.busy) return;
    const s = m.garageState(row);
    if (s.state === 'needs') return gsay(`Buy ${s.needs} first.`, true);
    if (s.state !== 'buy') { await saveDraft(); return gsay('Fitted.', false); }
    const key = s.slot + ':' + s.id;
    const what = s.slot === 'paint' ? 'the paint shop for this car' : m.garageOptions(row).find((x) => x.value === s.id).label;
    const have = online.drops == null ? 0 : online.drops;
    const free = s.slot === 'paint' && online.paintVouchers > 0; // the welcome-back gift: one paint shop for nothing
    if (!free && have < s.price) return gsay(`${what[0].toUpperCase() + what.slice(1)} costs ${s.price} oil drops. You have ${have}.`, true);
    if (gg.confirm !== key) { gg.confirm = key; return gsay(free ? `Use your free paint shop on this car? Tap Confirm (or press ENTER again).` : `Buy ${what} for ${s.price} oil drops? Tap Confirm (or press ENTER again) to buy.`, false); }
    gg.confirm = '';
    gg.busy = true;
    gsay('Buying…', false);
    const r = await online.buy(gg.carId, s.slot, s.id);
    gg.busy = false;
    if (!r.ok) return gsay(r.error === 'offline' ? "Can't reach the server. Try again." : r.message, true);
    m.sound('ui-select');
    await saveDraft();
    return gsay(`Bought ${what}. ${online.drops} oil drops left.`, false);
  };
  m.garageBack = () => {
    saveDraft().catch(() => {});
    m.go('main');
  };
  m.backs.garage = m.garageBack;
  {
    // the preview car wears the draft on the garage screen
    const base = m.emitPreview;
    m.emitPreview = () => {
      if (m.current !== 'garage') return base();
      if (h.onPreview) h.onPreview({ screen: 'garage', carId: gg.carId, trackId: sel.trackId, paintId: null, build: gg.draft });
    };
  }

  // ---------------------------------------------------------------- match history (phase 2)
  const mh = m.mh = { list: [], more: false, loading: false, err: '', row: 0, detail: null, detailId: null, req: 0, returnTo: 'main' };
  const loadMatches = async (more) => {
    const req = ++mh.req;
    if (isOffline()) { mh.err = "You're offline. The match history needs a network connection."; mh.loading = false; bump(); return; }
    mh.loading = true;
    mh.err = '';
    bump();
    const r = await online.matches(more && mh.list.length ? mh.list[mh.list.length - 1].id : undefined);
    if (req !== mh.req) return;
    mh.loading = false;
    if (!r.ok) { mh.err = r.error === 'offline' ? "Can't reach the server. Try again." : r.message; bump(); return; }
    mh.list = more ? mh.list.concat(r.matches) : r.matches;
    mh.more = r.more;
    bump();
    if (!more && mh.list.length) m.openMatch(mh.list[0].id);
  };
  m.loadMoreMatches = () => { if (mh.more && !mh.loading) loadMatches(true); };
  m.openMatches = (from) => {
    if (m.askName('matches', { from })) return;
    mh.returnTo = from || 'main';
    mh.row = 0;
    mh.detail = null;
    mh.detailId = null;
    m.go('matches', { index: 0 });
    loadMatches(false);
  };
  m.openMatch = async (id) => {
    if (mh.detailId === id && mh.detail) return;
    mh.detailId = id;
    mh.detail = null;
    bump();
    const r = await online.match(id);
    if (mh.detailId !== id) return;
    mh.detail = r.ok ? r.match : { error: r.message };
    bump();
  };
  m.setMatchRow = (i) => {
    const n = mh.list.length;
    if (!n) return;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === mh.row) return;
    mh.row = i;
    m.sound('ui-move');
    m.openMatch(mh.list[i].id);
    if (i >= n - 3) m.loadMoreMatches();
    bump();
  };
  m.backs.matches = () => m.go(mh.returnTo);

  // ---------------------------------------------------------------- friends and the party (multiplayer builds)
  /** friends screen */
  const fr = m.fr = {
    returnTo: 'mp',
    loading: false,
    err: '',
    /** @type {{ id: string, name: string, state: 'friends' | 'sent' | 'received' }[]} */
    list: [],
    /** @type {{ id: string, name: string }[]} players from the last races who are not friends yet */
    recent: [],
    draft: '',
    msg: '',
    msgErr: false,
    busy: false,
    req: 0,
  };
  m.presence = presence;
  m.refs.friendInput = null;
  const frSay = (text, err) => { fr.msg = text || ''; fr.msgErr = !!err; bump(); };
  const loadFriends = async () => {
    const req = ++fr.req;
    if (isOffline()) { fr.loading = false; fr.err = "You're offline. Friends need a network connection."; bump(); return; }
    fr.loading = true;
    fr.err = '';
    bump();
    const r = await online.friends();
    if (req !== fr.req) return;
    fr.loading = false;
    if (r.ok) {
      const order = { received: 0, friends: 1, sent: 2 };
      fr.list = r.friends.slice().sort((a, b) => order[a.state] - order[b.state] || String(a.name).localeCompare(String(b.name)));
      fr.recent = r.recent;
    } else fr.err = r.error === 'offline' ? "Can't reach the server. Try again." : r.message;
    bump();
  };
  m.loadFriends = loadFriends;
  m.openFriends = (from) => {
    if (m.askName('friends', { from })) return;
    // the lobby stays open behind this screen: the room keeps running
    fr.returnTo = from || 'mp';
    fr.msg = '';
    m.go('friends', { index: 0 });
    loadFriends();
  };
  m.backs.friends = () => {
    if (fr.returnTo === 'lobby' && m.mp.active) m.go('lobby', { index: 0 });
    else m.go(fr.returnTo === 'lobby' ? 'mp' : fr.returnTo);
  };
  m.setFriendDraft = (v) => {
    fr.draft = String(v == null ? '' : v).slice(0, 16);
    if (fr.msg) { fr.msg = ''; bump(); }
  };
  const changedFriends = () => { if (presence) presence.refresh(); return loadFriends(); };
  /** add by the name typed in, or by id (a recent player, or taking a request) */
  m.addFriend = async (id) => {
    if (fr.busy) return;
    let body;
    if (id) body = { id };
    else {
      const input = m.refs.friendInput;
      if (input) fr.draft = String(input.value || '').slice(0, 16);
      const name = fr.draft.trim();
      if (name.length < 2) return frSay('Type the driver name of a friend.', true);
      body = { name };
    }
    fr.busy = true;
    bump();
    const r = await online.addFriend(body);
    fr.busy = false;
    if (!r.ok) return frSay(r.message || 'Could not add that driver.', true);
    const f = r.friend || {};
    if (!id) fr.draft = '';
    frSay(f.state === 'friends' ? f.name + ' is your friend now.' : 'Request sent to ' + f.name + '. You are friends once they add you too.', false);
    await changedFriends();
    return undefined;
  };
  m.removeFriend = async (id) => {
    const f = fr.list.find((x) => x.id === id);
    if (!f || fr.busy) return;
    fr.busy = true;
    bump();
    const r = await online.removeFriend(id);
    fr.busy = false;
    if (!r.ok) return frSay(r.message || 'Could not change that.', true);
    frSay(f.state === 'friends' ? f.name + ' is no longer on your list.' : f.state === 'received' ? 'Request from ' + f.name + ' turned down.' : 'Request to ' + f.name + ' taken back.', false);
    await changedFriends();
    return undefined;
  };
  /** 'offline' | 'online' | 'lobby' | 'racing' */
  m.friendStatus = (id) => (presence && presence.live ? presence.statusOf(id) : 'offline');
  /** in a room right now: friends can be invited into it */
  m.canInviteToRoom = () => !!(m.mp.active && h.onInviteFriend);
  m.inviteToRoom = (id) => {
    const f = fr.list.find((x) => x.id === id);
    if (!f || !m.canInviteToRoom()) return;
    h.onInviteFriend(id);
    frSay('Invited ' + f.name + ' to your room.', false);
  };
  m.inviteToParty = (id) => {
    const f = fr.list.find((x) => x.id === id);
    if (!f || !presence) return;
    presence.partyInvite(id);
    frSay('Asked ' + f.name + ' to join your party.', false);
  };
  m.leaveParty = () => {
    if (!presence || !presence.party) return;
    presence.leaveParty();
    frSay('You left the party.', false);
  };
  if (presence) presence.onChange(bump);

  // ---------------------------------------------------------------- the profile on another device (phase 3)
  /** `link`: a device link being opened ({ token, name, checking, err }), or null. `shown`: this device's link is on screen. */
  m.showDeviceLink = () => {
    pf.shown = pf.shown ? '' : online.deviceLink() || '';
    if (pf.shown) say('Open this link on another device to use your name and oil drops there. Keep it private: anyone with it can use your profile.', false);
    else say('', false);
  };
  m.openLink = async (token) => {
    pf.link = { token, name: '', checking: true, err: '' };
    pf.first = false;
    pf.returnTo = 'main';
    m.go('profile', { index: 0 });
    const r = await online.checkLink(token);
    if (!pf.link || pf.link.token !== token) return;
    pf.link = { token, name: r.ok ? r.profile.name : '', checking: false, err: r.ok ? '' : r.error === 'offline' ? "Can't reach the server. Try again." : r.message };
    bump();
  };
  m.useLink = async () => {
    const l = pf.link;
    if (!l || l.checking || l.err || pf.busy) return;
    pf.busy = true;
    say('One moment…', false);
    const r = await online.useLink(l.token);
    pf.busy = false;
    if (!r.ok) return say(r.message, true);
    pf.link = null;
    syncName(true);
    say(`You are ${r.profile.name} on this device now.`, false);
    pf.draft = r.profile.name;
    return undefined;
  };
  m.cancelLink = () => { pf.link = null; m.go('main'); };

  m.backs.boards = () => m.go('main');
  m.backs.profile = () => {
    pf.first = false;
    pf.link = null;
    pf.shown = '';
    pf.login = '';
    pf.offer = false;
    pf.toPass = false;
    clearPass();
    if (pf.returnTo === 'boards') m.openBoards(); else m.go(pf.returnTo);
  };

  // ---------------------------------------------------------------- the career (src/online/career.js)
  /** career screen: the level, today's challenges, the event, the season, ranked and the look */
  const cr = m.cr = {
    returnTo: 'main',
    loading: false,
    err: '',
    /** @type {any} GET /me/career */
    data: null,
    /** @type {any} GET /events/current */
    ev: null,
    /** @type {any[] | null} the ranked top 10 */
    top: null,
    msg: '',
    msgErr: false,
    req: 0,
  };
  const crSay = (text, err) => { cr.msg = text || ''; cr.msgErr = !!err; bump(); };
  const loadCareer = async () => {
    const req = ++cr.req;
    if (isOffline()) { cr.loading = false; cr.err = "You're offline. The career needs a network connection."; bump(); return; }
    cr.loading = true;
    cr.err = '';
    bump();
    const [c, e, t] = await Promise.all([online.career(), online.eventBoard(), online.rankedTop()]);
    if (req !== cr.req) return;
    cr.loading = false;
    if (c.ok) cr.data = c.career;
    else cr.err = c.error === 'offline' ? "Can't reach the server. Try again." : c.message;
    if (e.ok) cr.ev = e.event;
    if (t.ok) cr.top = t.entries;
    bump();
  };
  m.loadCareer = loadCareer;
  m.openCareer = (from) => {
    if (m.askName('career', { from })) return;
    cr.returnTo = from || 'main';
    cr.msg = '';
    cr.data = online.careerInfo || cr.data;
    m.go('career', { index: 0 });
    loadCareer();
  };
  m.backs.career = () => m.go(cr.returnTo);
  /** The cosmetics of one kind the player can wear (unlocked first, by level), and the next locked one. */
  m.lookOptions = (kind) => {
    const owned = new Set((cr.data && cr.data.owned) || []);
    const all = COSMETICS.filter((c) => c.kind === kind && (!c.season || owned.has(c.id)));
    const have = all.filter((c) => owned.has(c.id));
    const next = all.filter((c) => !owned.has(c.id)).sort((a, b) => a.level - b.level)[0] || null;
    const options = have.map((c) => ({ value: c.id, label: kind === 'gold' ? 'Gold' : c.name }));
    if (kind === 'gold') options.unshift({ value: null, label: have.length ? 'Standard' : 'Gold at level ' + (next ? next.level : '') });
    return { options, next };
  };
  // looks are sent a moment after the last change, so stepping through them sends one request
  /** @type {Record<string, string | null>} */
  let lookDraft = {};
  let lookTimer = 0;
  m.setLook = (kind, id) => {
    const d = cr.data;
    if (!d || (id != null && !COSMETIC_BY_ID[id])) return;
    d.look = { ...d.look, [kind]: id };
    lookDraft[kind] = id;
    if (kind === 'horn' && h.onUiSound) h.onUiSound('horn', { kind: id });
    bump();
    clearTimeout(lookTimer);
    lookTimer = /** @type {any} */ (setTimeout(async () => {
      const send = lookDraft;
      lookDraft = {};
      const r = await online.setLook(send);
      if (!r.ok) { crSay(r.error === 'offline' ? "Can't reach the server. Your look was not saved." : r.message, true); loadCareer(); return; }
      if (cr.data) cr.data.look = r.look;
      crSay('Saved. Others see it in multiplayer races.', false);
    }, 600));
  };
  /** Race this week's event: its track, 3 laps, a full grid and the week's twist, in the car picked on the menu. */
  m.playEvent = () => {
    const ev = (cr.data && cr.data.event) || cr.ev;
    if (!ev || !h.onStart) return;
    h.onStart({ ...m.buildConfig('race'), trackId: ev.trackId, laps: EVENT_LAPS, opponents: 7, event: true, twist: ev.twist });
  };

  attachExtras(m, { online, bump }); // trophies, the collection book, rivals, ghost challenges, the crew, the cup

  online.onChange(() => {
    syncName(true); // the server's copy of the name wins (online.start() reads it)
    // the answer came after the name screen opened: this server gives out no names, so nothing to ask
    if (m.visible && m.current === 'profile' && pf.first && !pf.busy && online.state === 'disabled') arrive();
  });
}
