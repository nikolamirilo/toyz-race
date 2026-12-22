// Menu state and actions for the trophies, the collection book, rivals, ghost challenges, the crew and the weekend
// cup. Added to the menu model by attachOnline(); the screens are in Extras.jsx, the rules in src/online/extras.js.

import { ACHIEVEMENTS, CREW } from '../../online/extras.js';
import { baseTrackId, isMirrorBoard } from '../../tracks/rules.js';
import { MULTIPLAYER } from '../../flags.js';
import { fmtLap } from '../util.js';

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const OFFLINE = "You're offline. This needs a network connection.";

/** the screens that share the tab strip of the career */
export const CAREER_TABS = [
  ['career', 'Career'],
  ['trophies', 'Trophies'],
  ['collection', 'Collection'],
  ...(MULTIPLAYER ? [['rivals', 'Rivals'], ['crew', 'Crew']] : []),
];
const TAB_IDS = CAREER_TABS.map((t) => t[0]);

/**
 * @param {any} m the menu model
 * @param {{ online: ReturnType<typeof import('../../online/index.js').createOnline>, bump: () => void }} ctx
 */
export function attachExtras(m, { online, bump }) {
  const h = m.handlers;
  const { tracks } = m;
  const trackName = (boardId) => {
    const t = tracks.find((x) => x.id === baseTrackId(boardId));
    return (t ? t.name : boardId) + (isMirrorBoard(boardId) ? ' (mirror)' : '');
  };
  m.trackNameOf = trackName;

  const ex = m.ex = {
    loading: false,
    err: '',
    msg: '',
    msgErr: false,
    req: 0,
    /** notices the player closed in this session */
    dismissed: new Set(),
    /** a "beat my lap" link that was opened: { code, loading, err, data } */
    /** @type {any} */
    link: null,
    busy: '', // id of the row whose action is running
    /** a rival to invite once the room is open: { id, name } */
    /** @type {{ id: string, name: string } | null} */
    rematch: null,
    /** pid -> { wins, losses } for the players of the lobby */
    /** @type {Record<string, { wins: number, losses: number }>} */
    lobby: {},
    lobbyKey: '',
  };
  const say = (text, err) => { ex.msg = text || ''; ex.msgErr = !!err; bump(); };
  m.exSay = say;

  const loadExtras = async () => {
    const req = ++ex.req;
    if (isOffline()) { ex.loading = false; ex.err = OFFLINE; bump(); return; }
    ex.loading = true;
    ex.err = '';
    bump();
    const r = await online.extras();
    if (req !== ex.req) return;
    ex.loading = false;
    if (!r.ok) ex.err = r.error === 'offline' ? "Can't reach the server. Try again." : r.message;
    bump();
  };
  m.loadExtras = loadExtras;

  // ---------------------------------------------------------------- the tab strip
  /** [{ value, label, badge }] */
  m.careerTabs = () => {
    const x = online.extrasInfo;
    return CAREER_TABS.map(([value, label]) => ({
      value, label,
      badge: value === 'crew' && x && !x.crew && x.crewInvites && x.crewInvites.length ? x.crewInvites.length : 0,
    }));
  };
  m.openCareerTab = (tab, from) => {
    if (!TAB_IDS.includes(tab)) return;
    if (from) m.cr.returnTo = from;
    if (tab === m.current) return;
    ex.msg = '';
    if (tab === 'career') { m.openCareer(m.cr.returnTo); return; }
    if (m.askName(tab, { from: m.cr.returnTo })) return;
    m.go(tab, { index: 0 });
    loadExtras();
    if (tab === 'crew' && m.loadCrew) m.loadCrew();
  };
  // (the trophy shelf can be opened from the garage: going back there loads the garage again)
  const leave = () => (m.cr.returnTo === 'garage' ? m.openGarage() : m.go(m.cr.returnTo));
  for (const id of TAB_IDS) m.backs[id] = leave;
  m.openTrophies = (from) => m.openCareerTab('trophies', from || 'main');
  m.openCollection = (from) => m.openCareerTab('collection', from || 'main');
  m.openRivals = (from) => m.openCareerTab('rivals', from || 'main');
  m.openCrew = (from) => m.openCareerTab('crew', from || 'main');

  // ---------------------------------------------------------------- trophies
  /** every trophy with what the player has of it: { ...a, earned, at, have } (earned ones first, then by progress) */
  m.trophies = () => {
    const x = online.extrasInfo;
    const earned = x ? x.achievements.earned : {};
    const facts = x ? x.achievements.facts : {};
    return ACHIEVEMENTS.map((a) => ({ ...a, earned: !!earned[a.id], at: earned[a.id] || null, have: Math.min(a.goal, Math.max(0, facts[a.stat] | 0)) }));
  };
  m.trophyCount = () => { const x = online.extrasInfo; return x ? Object.keys(x.achievements.earned).length : 0; };

  // ---------------------------------------------------------------- rivals
  m.rivals = () => { const x = online.extrasInfo; return x ? x.rivals : []; };
  /** Ask a rival into a room for a rematch: the room the player is in, or a new private one. */
  m.rematch = (id, name) => {
    if (!MULTIPLAYER || !h.onInviteFriend) return;
    if (isOffline()) return say(OFFLINE, true);
    if (m.mp.active) {
      h.onInviteFriend(id);
      return say(`Asked ${name} into your room.`, false);
    }
    if (!m.mpHostNow) return;
    ex.rematch = { id, name };
    m.mpHostNow();
  };
  /** The lobby opened (or its players changed): send a waiting rematch invite, and read the records against them. */
  m.lobbyChanged = (players, isHost) => {
    if (ex.rematch && isHost && h.onInviteFriend) {
      const r = ex.rematch;
      ex.rematch = null;
      h.onInviteFriend(r.id);
      if (h.onLobbyNote) h.onLobbyNote(`Asked ${r.name} for a rematch. They get an invite if they are online.`);
    }
    const ids = (players || []).filter((p) => p.pid && !p.isYou).map((p) => p.pid).sort();
    const key = ids.join(',');
    if (key === ex.lobbyKey) return;
    ex.lobbyKey = key;
    if (!ids.length || !online.profile) { ex.lobby = {}; return; }
    online.rivalsFor(ids).then((r) => {
      if (key !== ex.lobbyKey || !r.ok) return;
      ex.lobby = Object.fromEntries(r.rivals.map((x) => [x.id, { wins: x.wins, losses: x.losses }]));
      bump();
    });
  };
  m.lobbyRecord = (pid) => (pid && ex.lobby[pid]) || null;

  // ---------------------------------------------------------------- ghost challenges
  /** A "beat my lap" link was opened (?ghost=CODE): read what it points at. */
  m.openGhostLink = async (code) => {
    const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (c.length !== 8) return;
    ex.link = { code: c, loading: true, err: '', data: null };
    bump();
    const r = await online.challengeGet(c);
    if (!ex.link || ex.link.code !== c) return;
    ex.link.loading = false;
    if (!r.ok) ex.link.err = r.error === 'offline' ? "Can't reach the server." : r.error === 'not_found' ? 'This challenge link is no longer there.' : r.message;
    else if (!r.challenge.lapId) ex.link.err = 'The lap behind this link is gone.';
    else if (!r.challenge.current) ex.link.err = 'This challenge is from an older version of the track.';
    else ex.link.data = r.challenge;
    bump();
  };
  /** Race the lap of the opened link in a Time Trial. */
  m.raceGhostLink = async () => {
    const l = ex.link;
    if (!l || !l.data || ex.busy) return;
    ex.busy = 'link';
    bump();
    const r = await online.ghost(l.data.lapId);
    ex.busy = '';
    if (!r.ok) { l.err = r.error === 'offline' ? "Can't reach the server. Try again." : r.message; bump(); return; }
    const d = l.data;
    online.setChallenge({ code: d.code, trackId: d.trackId });
    ex.link = null;
    m.sel.trackId = d.track;
    m.sel.mode = 'timetrial';
    m.store.saveSel();
    if (h.onStart) h.onStart({ ...m.buildConfig('timetrial'), trackId: d.track, mirror: !!d.mirror, ghost: r.ghost, challenge: d.code });
  };
  m.closeGhostLink = () => { ex.link = null; bump(); };

  // ---------------------------------------------------------------- notices on the main menu
  /**
   * What the main menu has to tell, most important first: [{ id, kind, title, text, action?, label?, close }].
   * One is shown at a time.
   */
  m.notices = () => {
    const out = [];
    const x = online.extrasInfo;
    const l = ex.link;
    if (l) {
      if (l.loading) out.push({ id: 'link', kind: 'ghost', title: 'Ghost challenge', text: 'Reading the link…', close: m.closeGhostLink });
      else if (l.err) out.push({ id: 'link', kind: 'ghost', title: 'Ghost challenge', text: l.err, close: m.closeGhostLink });
      else {
        out.push({
          id: 'link', kind: 'ghost', title: `${l.data.name} challenges you`, text: `Beat ${fmtLap(l.data.lapMs)} on ${trackName(l.data.trackId)}`,
          label: ex.busy === 'link' ? 'Loading…' : 'Race the ghost', action: m.raceGhostLink, close: m.closeGhostLink,
        });
      }
    }
    if (!x || !online.profile) return out;
    for (const n of x.news && x.news.ghost ? x.news.ghost.slice(0, 1) : []) {
      out.push({
        id: 'beaten', kind: 'ghost', title: `${n.name} beat your lap`, text: `${fmtLap(n.lapMs)} on ${trackName(n.trackId)}. Take it back.`,
        label: 'Open the board', action: () => { online.newsSeen(); m.openBoards(n.trackId); }, close: () => { online.newsSeen(); bump(); },
      });
    }
    if (x.welcome && x.welcome.due && !ex.dismissed.has('welcome')) {
      out.push({ id: 'welcome', kind: 'gift', title: 'Welcome back', text: 'Your next race pays double XP and a free paint shop.', close: () => { ex.dismissed.add('welcome'); bump(); } });
    }
    if (MULTIPLAYER && !x.crew) {
      for (const inv of (x.crewInvites || []).slice(0, 1)) {
        if (ex.dismissed.has('crew:' + inv.id)) continue;
        out.push({
          id: 'crew:' + inv.id, kind: 'crew', title: `[${inv.tag}] ${inv.name}`, text: (inv.by ? inv.by + ' asks' : 'You are asked') + ' you to join the crew.',
          label: 'Open', action: () => m.openCrew('main'), close: () => { ex.dismissed.add('crew:' + inv.id); bump(); },
        });
      }
    }
    if (MULTIPLAYER && x.cup && x.cup.open && !ex.dismissed.has('cup:' + x.cup.weekend) && m.openCup) {
      out.push({
        id: 'cup', kind: 'cup', title: x.cup.name, text: x.cup.best ? `On this weekend. Your best: place ${x.cup.best.place}.` : 'This weekend only: four races, trophies for the top three.',
        label: 'Open', action: () => m.openCup('main'), close: () => { ex.dismissed.add('cup:' + x.cup.weekend); bump(); },
      });
    }
    return out;
  };

  // ---------------------------------------------------------------- crews (the screen is Crew in Extras.jsx)
  const cw = m.cw = {
    /** @type {any[] | null} the week's best crews, or the answer of a search */
    list: null,
    week: 0,
    q: '',
    searched: '',
    loading: false,
    name: '',
    tag: '',
    invite: '',
    creating: false, // the "start a crew" form is open
    confirm: '', // 'leave' | 'kick:<id>': asked once more
  };
  m.crew = () => { const x = online.extrasInfo; return x ? x.crew : null; };
  m.crewInvites = () => { const x = online.extrasInfo; return x && !x.crew ? x.crewInvites || [] : []; };
  m.loadCrew = async (q) => {
    const query = q == null ? cw.searched : String(q).trim();
    cw.loading = true;
    bump();
    const [list, mine] = await Promise.all([online.crewSearch(query), m.crew() ? online.crewGet(m.crew().id) : Promise.resolve(null)]);
    cw.loading = false;
    if (list.ok) { cw.list = list.crews; cw.week = list.week; cw.searched = query; }
    if (mine && mine.ok && online.extrasInfo && mine.crew && mine.crew.mine) online.extrasInfo.crew = mine.crew;
    bump();
  };
  const crewDone = (r, okText) => {
    ex.busy = '';
    cw.confirm = '';
    if (!r.ok) return say(r.error === 'offline' ? "Can't reach the server. Try again." : r.message, true);
    m.sound('ui-select');
    say(okText, false);
    m.loadCrew();
    return true;
  };
  m.setCrewField = (k, v) => {
    if (k === 'tag') cw.tag = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CREW.tagMax);
    else if (k === 'name') cw.name = String(v || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, CREW.nameMax);
    else if (k === 'q') cw.q = String(v || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, CREW.nameMax);
    else if (k === 'invite') cw.invite = String(v || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 16);
    if (ex.msg) { ex.msg = ''; bump(); }
  };
  m.crewForm = (on) => { cw.creating = !!on; ex.msg = ''; bump(); };
  m.crewCreate = async () => {
    if (ex.busy) return;
    if (cw.name.trim().length < CREW.nameMin) return say(`A crew name has ${CREW.nameMin} to ${CREW.nameMax} characters.`, true);
    if (cw.tag.length < CREW.tagMin) return say(`A tag has ${CREW.tagMin} to ${CREW.tagMax} letters or digits.`, true);
    ex.busy = 'create';
    say('Starting the crew…', false);
    const r = await online.crewCreate(cw.name.trim(), cw.tag, true);
    if (crewDone(r, `[${r.ok ? r.crew.tag : ''}] ${r.ok ? r.crew.name : ''} is on the road.`)) { cw.creating = false; cw.name = ''; cw.tag = ''; bump(); }
  };
  m.crewJoin = async (id) => {
    if (ex.busy) return;
    ex.busy = 'join:' + id;
    bump();
    const r = await online.crewJoin(id);
    crewDone(r, r.ok ? `You joined [${r.crew.tag}] ${r.crew.name}.` : '');
  };
  m.crewDecline = async (id) => { await online.crewDecline(id); bump(); };
  m.crewSearch = () => m.loadCrew(cw.q);
  m.crewToggleOpen = async () => {
    const c = m.crew();
    if (!c || ex.busy) return;
    ex.busy = 'open';
    const r = await online.crewOpen(!c.open);
    crewDone(r, r.ok ? (r.crew.open ? 'Anyone can join now.' : 'By invite only now.') : '');
  };
  m.crewSendInvite = async () => {
    if (ex.busy) return;
    const name = cw.invite.trim();
    if (!name) return say('Type a driver name first.', true);
    ex.busy = 'invite';
    const r = await online.crewInvite(name);
    ex.busy = '';
    if (!r.ok) return say(r.error === 'offline' ? "Can't reach the server. Try again." : r.message, true);
    cw.invite = '';
    if (m.refs.crewInvite) m.refs.crewInvite.value = '';
    return say(`${r.name} is invited.`, false);
  };
  m.crewLeave = async () => {
    if (ex.busy) return;
    if (cw.confirm !== 'leave') { cw.confirm = 'leave'; return say('Leave the crew? Press again to leave.', false); }
    ex.busy = 'leave';
    const r = await online.crewLeave();
    crewDone(r, 'You left the crew.');
  };
  m.crewKick = async (id, name) => {
    if (ex.busy) return;
    if (cw.confirm !== 'kick:' + id) { cw.confirm = 'kick:' + id; return say(`Remove ${name}? Press again to remove.`, false); }
    ex.busy = 'kick:' + id;
    const r = await online.crewKick(id);
    crewDone(r, `${name} was removed.`);
  };

  // ---------------------------------------------------------------- the weekend cup (the screen is Cup in Extras.jsx)
  const cp = m.cp = { /** @type {any} GET /cups/current */ data: null, loading: false, returnTo: 'mp' };
  m.cupInfo = () => cp.data || (online.extrasInfo ? online.extrasInfo.cup : null);
  m.loadCup = async () => {
    cp.loading = true;
    bump();
    const r = await online.cupInfo();
    cp.loading = false;
    if (r.ok) cp.data = r.cup;
    bump();
  };
  if (MULTIPLAYER) {
    m.openCup = (from) => {
      if (m.askName('cup', { from })) return;
      cp.returnTo = from || 'mp';
      ex.msg = '';
      m.go('cup', { index: 0 });
      m.loadCup();
    };
    m.backs.cup = () => m.go(cp.returnTo);
  }
}
