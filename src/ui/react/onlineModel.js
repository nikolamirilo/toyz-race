// Menu state and actions for the online screens (leaderboards, profile), added to the menu model when the game is
// built with the ONLINE flag. The screens are in Online.jsx; the server calls are made by src/online/index.js.

import { cleanName, DEFAULT_SETTINGS } from '../storage.js';

/** navigator.onLine is false only with no network at all (same test as the multiplayer screens). */
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export const BOARD_CLASSES = [
  { value: '', label: 'All cars' },
  { value: 'Rookie', label: 'Rookie' },
  { value: 'Amateur', label: 'Amateur' },
  { value: 'Pro', label: 'Pro' },
];
export const BOARD_OFFLINE_MSG = "You're offline. The leaderboards need a network connection.";
/** What the player may type as a name; the server decides what is allowed. */
const draftName = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, 12);

/**
 * @param {any} m the menu model (menuModel.js)
 * @param {{ online: ReturnType<typeof import('../../online/index.js').createOnline>, store: any, bump: () => void }} ctx
 */
export function attachOnline(m, { online, store, bump }) {
  const { sel, settings, tracks } = m;
  const h = m.handlers;

  m.online = online;
  /** leaderboard screen */
  const ob = m.ob = {
    trackId: sel.trackId,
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
  /** profile screen */
  const pf = m.pf = { draft: '', busy: false, msg: '', msgErr: false, confirm: false, returnTo: 'boards' };
  m.refs.profileInput = null;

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
    const { trackId, cls } = ob;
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

  m.openBoards = (trackId) => {
    if (trackId && tracks.some((t) => t.id === trackId)) ob.trackId = trackId;
    else if (!tracks.some((t) => t.id === ob.trackId)) ob.trackId = sel.trackId;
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
    const trackId = ob.trackId;
    const r = await online.ghost(row.lapId);
    ob.busy = false;
    if (!m.visible || m.current !== 'boards' || ob.trackId !== trackId) { bump(); return; } // the player moved on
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
    if (h.onStart) h.onStart({ ...m.buildConfig('timetrial'), trackId, ghost: r.ghost });
  };

  // ---------------------------------------------------------------- profile
  m.openProfile = (from) => {
    pf.returnTo = from || 'boards';
    const p = online.profile;
    pf.draft = p ? p.name : settings.playerName !== DEFAULT_SETTINGS.playerName ? settings.playerName : '';
    pf.msg = '';
    pf.msgErr = false;
    pf.confirm = false;
    pf.busy = false;
    m.go('profile', { index: 0 });
  };
  m.setProfileDraft = (v) => {
    pf.draft = draftName(v);
    if (pf.msg || pf.confirm) { pf.msg = ''; pf.confirm = false; bump(); }
  };
  const say = (text, err) => { pf.msg = text; pf.msgErr = !!err; bump(); };

  /** Create the profile, or rename it when there is one. */
  m.submitProfile = async () => {
    if (pf.busy) return;
    const input = m.refs.profileInput;
    if (input) pf.draft = draftName(input.value);
    const name = pf.draft.replace(/\s+/g, ' ').trim();
    const had = online.profile;
    pf.confirm = false;
    if (name.length < 2) return say('Type a name of 2 to 12 letters or digits.', true);
    if (had && name === had.name) return say('That is your name already.', false);
    if (isOffline()) return say(BOARD_OFFLINE_MSG, true);
    pf.busy = true;
    say(had ? 'Saving…' : 'Creating your profile…', false);
    const r = had ? await online.rename(name) : await online.createProfile(name);
    pf.busy = false;
    if (!r.ok) return say(r.error === 'offline' ? "Can't reach the server. Try again." : r.message, true);
    pf.draft = r.profile.name;
    if (input) { input.blur(); input.value = pf.draft; } // done typing: on a phone this puts the keyboard away
    // the same name everywhere: single-player results and multiplayer rooms show it too
    if (cleanName(r.profile.name) !== settings.playerName) { settings.playerName = cleanName(r.profile.name); m.emitSettings(); }
    ob.board = null;
    return say(had ? 'Name changed.' : 'Profile created. Your Time Trial laps now go on the leaderboards.', false);
  };

  /** Asks once more, then deletes the profile and its lap times. */
  m.deleteProfile = async () => {
    if (pf.busy || !online.profile) return;
    if (!pf.confirm) {
      pf.confirm = true;
      return say('This removes your name and all your lap times from the leaderboards. Press again to delete.', true);
    }
    pf.confirm = false;
    if (isOffline()) return say(BOARD_OFFLINE_MSG, true);
    pf.busy = true;
    say('Deleting…', false);
    const r = await online.deleteProfile();
    pf.busy = false;
    if (!r.ok) return say(r.error === 'offline' ? "Can't reach the server. Try again." : r.message, true);
    pf.draft = '';
    if (m.refs.profileInput) m.refs.profileInput.value = '';
    ob.board = null;
    return say('Profile deleted.', false);
  };

  m.backs.boards = () => m.go('main');
  m.backs.profile = () => (pf.returnTo === 'boards' ? m.openBoards() : m.go(pf.returnTo));
}
