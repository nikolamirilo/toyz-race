// Pause overlay and results screen. Their state (visible, options / results data) lives in the overlay models
// created by createOverlays(); the components render it.

import { useLayoutEffect, useState } from 'react';
import { fmtTime, fmtLap, ordinal, CHAMPIONSHIP_POINTS, isTouch } from '../util.js';
import { Nav } from './store.js';
import { Item, Hints, Lock, Medal, CarSvg } from './items.jsx';
import { ONLINE } from '../../flags.js';
import { DropIcon } from './Drops.jsx';
import { useNow, voteSub, startsIn, CupCard } from './Menu.jsx';
import { RANK_TIERS } from '../../online/career.js';
import { Trophy } from './trophyArt.jsx';
import { CAR_BY_ID } from '../../cars/defs.js';

const hexCss = (c) => (typeof c === 'number' ? '#' + (c >>> 0 & 0xffffff).toString(16).padStart(6, '0') : c || '#ffffff');
/** a gap under this between the winner and second place is a photo finish */
export const PHOTO_FINISH = 0.3;

/**
 * What the race changed in the career, in order: the XP bar filling, a level-up and its unlocks, the challenges it
 * completed, the streak bonus, the oil drops, the rank. Each row comes in a beat after the one before.
 */
function CareerRows({ c, earned, online }) {
  let at = 0.15;
  const next = (step = 0.35) => { const d = at; at += step; return delay(d); };
  const up = c.level > (c.levelBefore || c.level);
  const need = c.need > 0 ? c.need : 1;
  const after = Math.max(0, Math.min(1, c.into / need));
  const before = up ? 0 : Math.max(0, Math.min(1, (c.into - (c.xp | 0)) / need));
  const rows = [];
  if (c.xp > 0 || up) {
    rows.push(
      <div className="tr-rw-xp" style={next(0.9)} key="xp">
        <span className="tr-rw-lv">{c.level}</span>
        <span className="tr-rw-xpt">
          <b>+{(c.xp | 0).toLocaleString()} XP</b>
          <span className="tr-xpbar"><i style={/** @type {any} */ ({ '--a': before, '--b': after, animationDelay: (at - 0.9 + 0.2).toFixed(2) + 's' })} /></span>
          <small>{c.need > 0 ? (c.need - c.into).toLocaleString() + ' XP to level ' + (c.level + 1) : 'Top level'}</small>
        </span>
      </div>,
    );
  }
  if (up) {
    const un = Array.isArray(c.unlocks) ? c.unlocks : [];
    rows.push(
      <div className="tr-rw tr-rw-up" style={next(0.45)} key="up">
        <span className="tr-rw-ic"><span className="tr-rw-lvbig">{c.level}</span></span>
        <span><b>Level {c.level}!</b><small>{un.length ? 'Unlocked: ' + un.map((u) => u.name).join(', ') : 'Keep racing for the next unlock'}</small></span>
      </div>,
    );
  }
  for (const ch of Array.isArray(c.challenges) ? c.challenges : []) {
    rows.push(
      <div className="tr-rw tr-rw-ch" style={next(0.3)} key={'ch' + ch.id}>
        <span className="tr-rw-ic"><i className="tr-rw-tick" /></span>
        <span><b>Challenge done</b><small>{ch.text} · +{ch.xp} XP{ch.drops ? ' · +' + ch.drops + ' drops' : ''}</small></span>
      </div>,
    );
  }
  if (c.streak && c.streak.bonus) {
    rows.push(
      <div className="tr-rw tr-rw-ch" style={next(0.3)} key="streak">
        <span className="tr-rw-ic"><span className="tr-rw-lvbig">{c.streak.days}</span></span>
        <span><b>{c.streak.days}-day streak!</b><small>Bonus XP and oil drops</small></span>
      </div>,
    );
  }
  // back after a few days: the race paid twice, and a paint shop is free
  if (c.welcomeBack) {
    rows.push(
      <div className="tr-rw tr-rw-ch tr-rw-wb" style={next(0.35)} key="wb">
        <span className="tr-rw-ic"><span className="tr-rw-lvbig">x2</span></span>
        <span><b>Welcome back!</b><small>Double XP: +{(c.welcomeBack.bonusXp | 0).toLocaleString()} more{c.welcomeBack.paint ? ' · one paint shop is free in the garage' : ''}</small></span>
      </div>,
    );
  }
  // trophies earned
  for (const a of Array.isArray(c.achievements) ? c.achievements : []) {
    rows.push(
      <div className="tr-rw tr-rw-tro" style={next(0.35)} key={'tro' + a.id}>
        <span className="tr-rw-ic"><Trophy shape={a.shape} tier={a.tier} /></span>
        <span><b>Trophy: {a.name}</b><small>{a.text}{a.drops ? ' · +' + a.drops + ' drops' : ''}</small></span>
      </div>,
    );
  }
  // a new page in the collection book, and the book's own rewards
  // (two at most: several races can be reported in one go after playing offline)
  const colNew = Array.isArray(c.collection) ? c.collection : [];
  for (const e of colNew.slice(-2)) {
    const car = CAR_BY_ID[e.carId];
    const paint = car && car.paints ? car.paints.find((p) => p.id === e.paintId) : null;
    rows.push(
      <div className="tr-rw tr-rw-col" style={next(0.3)} key={'col' + e.carId + e.paintId}>
        <span className="tr-rw-ic"><CarSvg color={paint ? paint.color : car ? car.color : '#8892b8'} /></span>
        <span><b>New in the collection</b><small>{car ? car.name : e.carId}{paint ? ' · ' + paint.name : ''} · {e.have} collected ({e.pct}%)</small></span>
      </div>,
    );
    for (const st of e.steps || []) {
      rows.push(
        <div className="tr-rw tr-rw-ch" style={next(0.3)} key={'cst' + st.pct}>
          <span className="tr-rw-ic"><span className="tr-rw-lvbig">{st.pct}</span></span>
          <span><b>Collection {st.pct}% full!</b><small>+{st.xp} XP · +{st.drops} drops</small></span>
        </div>,
      );
    }
  }
  // the record against the people of this race
  for (const rv of (Array.isArray(c.rivals) ? c.rivals : []).slice(0, 2)) {
    rows.push(
      <div className={cx('tr-rw tr-rw-riv', rv.wins > rv.losses && 'upd', rv.wins < rv.losses && 'down')} style={next(0.25)} key={'rv' + rv.id}>
        <span className="tr-rw-ic"><span className="tr-rw-lvbig">{rv.wins}–{rv.losses}</span></span>
        <span><b>You vs {rv.name}</b><small>{rv.wins > rv.losses ? 'You lead' : rv.wins < rv.losses ? 'They lead' : 'Level'} after {rv.wins + rv.losses} {rv.wins + rv.losses === 1 ? 'race' : 'races'}</small></span>
      </div>,
    );
  }
  if (c.crewPoints > 0) {
    rows.push(
      <div className="tr-rw tr-rw-ch" style={next(0.25)} key="crew">
        <span className="tr-rw-ic"><span className="tr-rw-lvbig">+{c.crewPoints}</span></span>
        <span><b>Crew points</b><small>Added to your crew's score this week</small></span>
      </div>,
    );
  }
  if (earned) {
    rows.push(
      <div className="tr-rw-medal tr-rw-drops" style={next(0.3)} key="drops">
        <DropIcon className="tr-rw-dropic" />
        <span><b>+{earned.drops} oil drops</b><small>{online && online.drops != null ? online.drops.toLocaleString() + ' in the garage' : 'Spend them in the garage'}</small></span>
      </div>,
    );
  }
  const r = c.rank;
  if (r) {
    const t = RANK_TIERS.find((x) => x.id === r.tier);
    const promoted = t && r.tierBefore && r.tierBefore !== r.tier && RANK_TIERS.findIndex((x) => x.id === r.tier) > RANK_TIERS.findIndex((x) => x.id === r.tierBefore);
    const d = r.delta | 0;
    rows.push(
      <div className={cx('tr-rw-medal tr-rw-rank', d > 0 && 'upd', d < 0 && 'down')} style={{ ...next(0.3), ...(/** @type {any} */ ({ '--rc': hexCss(t ? t.color : 0x9fa8c8) })) }} key="rank">
        <span className="tr-rw-rkic">{t ? t.name.slice(0, 1) : '?'}</span>
        <span>
          <b>{r.placementsLeft > 0 ? 'Placement race' : promoted ? 'Promoted to ' + t.name + '!' : (t ? t.name : 'Ranked') + ' · ' + r.rating}</b>
          <small>{r.placementsLeft > 0 ? r.placementsLeft + (r.placementsLeft === 1 ? ' race' : ' races') + ' to your first tier' : (d >= 0 ? '+' : '') + d + ' rating'}</small>
        </span>
      </div>,
    );
  }
  return <>{rows}</>;
}

/** the race in numbers: what the player did, and how fast they went */
function RaceStats({ s }) {
  const cells = [
    ['Tricks', s.tricks | 0], ['Hits', s.hits | 0], ['Ultimates', s.ults | 0], ['Items', s.items | 0], ['Drift boosts', s.drifts | 0],
    ['Top speed', s.topKmh > 0 ? Math.round(s.topKmh) + ' km/h' : '-'],
  ];
  return (
    <div className="tr-res-stats">
      {cells.map(([k, v], i) => <div style={delay(0.25 + i * 0.06)} key={k}><b>{v}</b><small>{k}</small></div>)}
    </div>
  );
}

export { CHAMPIONSHIP_POINTS };
const cx = (...a) => a.filter(Boolean).join(' ');

/** Models for both overlays. `kit` builds button descriptors. */
export function createOverlays({ handlers, bump }) {
  const h = handlers || {};
  const sound = (n) => { if (h.onUiSound) h.onUiSound(n); };
  const call = (name) => (...args) => { if (h[name]) h[name](...args); };

  const pause = {
    nav: new Nav({ sound, onChange: bump }),
    visible: false,
    shownAt: 0,
    multi: false,
    tutorial: false,
    /** opts.multiplayer: the race keeps running for everybody, so no "Paused" and no Restart. opts.tutorial: the guided race. */
    show(opts) {
      pause.multi = !!(opts && opts.multiplayer);
      pause.tutorial = !!(opts && opts.tutorial);
      pause.visible = true;
      pause.shownAt = performance.now();
      pause.nav.reset(0);
      bump();
    },
    hide() {
      if (!pause.visible) return;
      pause.visible = false;
      bump();
    },
    handleKey(e) {
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (!e.repeat) {
          sound('ui-back');
          call('onResume')();
        }
        return true;
      }
      return pause.nav.key(e);
    },
    call,
  };

  const results = {
    nav: new Nav({ sound, onChange: bump, horizontal: true }),
    visible: false,
    shownAt: 0,
    data: null,
    seq: 0,
    show(data) {
      results.data = data || {};
      results.visible = true;
      results.shownAt = performance.now();
      results.seq++;
      results.nav.reset(0);
      bump();
    },
    hide() {
      if (!results.visible) return;
      results.visible = false;
      bump();
    },
    /** a newer vote / public-room timer for multiplayer results; the focus stays where it is */
    update(partial) {
      const multi = results.visible && results.data && results.data.multiplayer;
      if (!multi || !partial) return;
      results.data = { ...results.data, multiplayer: { ...multi, ...partial } };
      bump();
    },
    handleKey(e) {
      if (e.key === 'Escape') {
        if (!e.repeat) {
          sound('ui-back');
          call(results.data && results.data.multiplayer ? 'onMpLobby' : 'onQuit')();
        }
        return true;
      }
      return results.nav.key(e);
    },
    call,
  };

  return { pause, results };
}

// ------------------------------------------------------------------ pause
export function Pause({ pause, kit }) {
  const multi = pause.multi;
  const items = [
    kit.button('resume', 'Resume', null, pause.call('onResume')),
    kit.button('restart', 'Restart race', null, pause.call('onRestart'), null, { hidden: multi }),
    kit.button('photo', 'Photo mode', null, pause.call('onPhoto'), null, { hidden: multi || pause.tutorial }),
    kit.button('skip', 'Skip tutorial', null, pause.call('onTutorialSkip'), null, { hidden: !pause.tutorial }),
    kit.button('quit', multi ? 'Leave race' : 'Quit to menu', null, pause.call('onQuit')),
  ];
  useLayoutEffect(() => {
    if (pause.visible) pause.nav.setItems(items);
  });
  return (
    <div className={cx('tr-layer tr-pause', pause.visible && 'on')}>
      {pause.visible ? (
        <div className="tr-pause-box">
          <h2>{multi ? 'Menu' : 'Paused'}</h2>
          {items.map((it, i) => (it.hidden ? null : <Item key={it.id} it={it} i={i} nav={pause.nav} />))}
        </div>
      ) : null}
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Resume']]} />
    </div>
  );
}

// ------------------------------------------------------------------ results
function recordLabel(newRecord, mode) {
  if (!newRecord) return '';
  if (typeof newRecord === 'string') return newRecord;
  if (typeof newRecord === 'object') {
    const lap = newRecord.lap || newRecord.bestLap;
    const race = newRecord.race || newRecord.bestRace;
    if (lap && race) return 'New lap + race record!';
    if (lap) return 'New lap record!';
    if (race) return 'New race record!';
  }
  return mode === 'timetrial' ? 'New best lap!' : 'New record!';
}

const delay = (s) => ({ animationDelay: s.toFixed(2) + 's' });
const fmtScore = (n) => (n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US'));
const MEDAL_NAME = { gold: 'Gold medal', silver: 'Silver medal', bronze: 'Bronze medal' };
const MODE_CHIP = { race: ['o', 'Single Race'], timetrial: ['', 'Time Trial'], elimination: ['p', 'Elimination'], battle: ['p', 'Battery Battle'] };

/** Icon of a reward row: { kind: 'car' | 'paint' | 'medal', title, text, color?, medal? } */
function RewardIcon({ r, medal }) {
  if (r.kind === 'car') return <span className="tr-rw-ic car"><CarSvg color={r.color || '#ffd02e'} /></span>;
  if (r.kind === 'paint') return <span className="tr-rw-ic paint"><i style={{ background: r.color || 'conic-gradient(#ff3d77,#ffd02e,#19d3c5,#7c5cff,#ff3d77)' }} /></span>;
  if (r.kind === 'medal') {
    const k = r.medal || (/gold/i.test(r.title) ? 'gold' : /silver/i.test(r.title) ? 'silver' : /bronze/i.test(r.title) ? 'bronze' : medal);
    return <span className="tr-rw-ic"><Medal kind={k} /></span>;
  }
  return <span className="tr-rw-ic"><Lock /></span>;
}

/**
 * What the leaderboard has to say after a Time Trial: `{ title, text, hot }` or null.
 * @param {any} online the online client  @param {string} trackId
 */
function boardLine(online, trackId) {
  if (!online || !trackId || online.state === 'disabled') return null;
  if (!online.profile) return { title: 'Leaderboard', text: 'Choose a name to post your lap times', hot: false };
  const r = online.lapResult(trackId);
  if (online.pending(trackId)) return { title: 'Leaderboard', text: online.state === 'ok' ? 'Sending your lap…' : 'Your lap is sent when the server can be reached', hot: false };
  if (!r) return null;
  if (r.rejected) return { title: 'Lap not accepted', text: r.message, hot: false };
  if (r.rank == null) return null;
  const improved = r.kept && r.bestMs === r.lapMs; // kept for this car, and the player's best in any car
  return { title: (r.rank === 1 ? 'Track record · ' : '') + ordinal(r.rank) + ' of ' + r.total, text: (improved ? 'New best on the leaderboard: ' : 'Your best on the leaderboard: ') + fmtLap(r.bestMs), hot: improved };
}

export function Results({ results, kit, online = null }) {
  const d = results.data || {};
  const standings = d.standings || [];
  const mode = d.mode || 'race';
  const champ = d.championship || null;
  const multi = d.multiplayer || null; // { isHost }
  const tt = mode === 'timetrial' && !multi;
  const stunt = mode === 'stunt' && !multi;
  const elim = mode === 'elimination' && !multi;
  const battle = mode === 'battle'; // also online: no laps and no times, batteries and hits instead
  const me = standings.find((s) => s.isPlayer);
  const medal = MEDAL_NAME[d.medal] ? d.medal : null;
  const rewards = Array.isArray(d.rewards) ? d.rewards.filter((r) => r && (r.title || r.text)) : [];
  const score = stunt ? (d.score != null ? d.score : me && me.score != null ? me.score : 0) : null;
  const prevBest = stunt && d.stuntBest != null && isFinite(d.stuntBest) ? d.stuntBest : null;
  const newBest = stunt && score > 0 && (prevBest == null || score >= prevBest);
  const alive = elim ? standings.filter((s) => !s.eliminated).length : 0;
  const tbl = champ && champ.table ? champ.table.slice().sort((a, b) => b.points - a.points) : null;

  // ---- "Challenge a friend": a link to the player's best lap on this track (kept per results screen)
  const [shareState, setShare] = useState(/** @type {any} */ (null));
  const share = shareState && shareState.seq === results.seq ? shareState : {};
  const dare = async () => {
    if (share.busy || !online) return;
    const seq = results.seq;
    setShare({ seq, busy: true });
    const r = await online.challengeCreate(d.trackId);
    if (!r.ok) { setShare({ seq, msg: r.error === 'offline' ? "Can't reach the server. Try again." : r.message, err: true }); return; }
    const url = location.origin + location.pathname + '?ghost=' + r.challenge.code;
    const text = `Beat my ${fmtLap(r.challenge.lapMs)} on ${d.trackName || 'this track'} in Toyz Race`;
    try {
      if (isTouch() && navigator.share) { await navigator.share({ title: 'Toyz Race', text, url }); setShare({ seq, msg: 'Link shared. They race your ghost.', url }); return; }
    } catch (e) { /* the share sheet was closed: copy the link instead */ }
    try { await navigator.clipboard.writeText(url); setShare({ seq, msg: 'Link copied. Send it to a friend: they race your ghost.', url }); }
    catch (e) { setShare({ seq, msg: 'Copy this link and send it to a friend:', url, show: true }); }
  };
  // the answer for a lap driven against somebody's link
  const duel = ONLINE && tt && online && online.challenge && online.challengeResult ? online.challengeResult : null;

  // ---- buttons
  const call = results.call;
  const items = [];
  const vote = multi && multi.vote && multi.vote.options && multi.vote.options.length ? multi.vote : null;
  if (multi) {
    // vote for the next track (the one just raced comes first: "race again"), or go back to the room / leave it
    if (vote) {
      vote.options.forEach((o, i) => {
        const again = i === 0 && o.id === d.trackId;
        items.push(kit.button('vote' + i, again ? (battle ? 'Battle again' : 'Race again') : o.name, (again ? o.name + ' · ' : '') + voteSub(o, vote), () => call('onMpVote')(o.id), cx('tr-vote', vote.mine === o.id && 'mine')));
      });
    }
    items.push(kit.button('lobby', 'Lobby', null, call('onMpLobby'), vote ? 'tr-small' : 'tr-go'));
    items.push(kit.button('leave', 'Leave', null, call('onQuit'), 'tr-small'));
    const first = items[0];
    if (vote) {
      items.forEach((it) => {
        if (/^vote/.test(it.id)) it.down = () => { results.nav.focus(results.nav.indexOf('lobby')); return true; };
        else it.up = () => { results.nav.focus(results.nav.indexOf(first.id)); return true; };
      });
    }
  } else {
    if (champ && !champ.final) items.push(kit.button('next', 'Next race', null, call('onNextRace'), 'tr-go'));
    if (!champ) items.push(kit.button('again', tt ? 'Try again' : stunt ? 'Go again' : battle ? 'Battle again' : 'Race again', null, call('onRestart'), 'tr-go'));
    if (ONLINE && tt && online && online.state !== 'disabled') items.push(kit.button('board', 'Leaderboard', null, call('onLeaderboard')));
    // a link a friend opens to race this track against the player's best lap
    if (ONLINE && tt && online && online.profile && online.state === 'ok' && online.challengeCreate) items.push(kit.button('dare', share.busy ? 'Making the link…' : 'Challenge a friend', null, dare));
    items.push(kit.button('menu', champ && champ.final ? 'Back to menu' : 'Menu', null, call('onQuit'), champ && champ.final ? 'tr-go' : ''));
  }
  useLayoutEffect(() => {
    if (results.visible) results.nav.setItems(items);
  });

  // ---- header
  let title;
  if (champ && champ.final) {
    const rank = (tbl || []).findIndex((x) => x.isPlayer) + 1;
    title = rank === 1 ? <em>Champion!</em> : rank > 0 ? <>Championship: <em>{ordinal(rank)}</em></> : 'Championship over';
  } else if (tt) {
    title = <>Time trial <em>done</em></>;
  } else if (stunt) {
    title = newBest ? <>New <em>best score!</em></> : <>Stunt run <em>done</em></>;
  } else if (elim && me) {
    title = me.position === 1 ? <em>Last toy rolling!</em> : <>Knocked out <em>{ordinal(me.position)}</em></>;
  } else if (battle && me) {
    title = me.position === 1 ? <em>Last car running!</em> : me.eliminated ? <>Knocked out <em>{ordinal(me.position)}</em></> : <>Battle over: <em>{ordinal(me.position)}</em></>;
  } else if (battle) {
    title = 'Battle results';
  } else if (me) {
    title = me.position === 1 ? <em>You win!</em> : <>You finished <em>{ordinal(me.position)}</em></>;
  } else {
    title = 'Race results';
  }
  const rec = recordLabel(d.newRecord, mode);
  const board = ONLINE && tt ? boardLine(online, d.trackId) : null;
  // oil drops this race earned: the server answers a moment after this screen opens
  const earned = ONLINE && online && online.lastEarned && d.endedAt && online.lastEarned.at >= d.endedAt && online.lastEarned.why !== 'welcome' ? online.lastEarned : null;
  // ... and what it did to the career (XP, level, challenges, rank): the same answer
  const career = ONLINE && online && online.lastCareer && d.endedAt && online.lastCareer.at >= d.endedAt ? online.lastCareer : null;
  // the top two within a blink of each other
  const fin = standings.filter((s) => s.finished && !s.estimated && s.finishTime != null && !s.eliminated);
  const photo = !tt && !stunt && !elim && !battle && fin.length >= 2 && fin[1].finishTime - fin[0].finishTime < PHOTO_FINISH ? Math.max(0, fin[1].finishTime - fin[0].finishTime) : null;
  const podium = !champ && !tt && !stunt && Array.isArray(d.podium) && d.podium.length >= 3 ? d.podium : null;

  // ---- standings
  const leader = standings.find((s) => s.finished && s.finishTime != null);
  const leadT = leader ? leader.finishTime : null;
  const pod = (i) => (tbl && tbl[i] ? (
    <div className={cx('tr-pod p' + (i + 1), tbl[i].isPlayer && 'me')}>
      <b>{tbl[i].name}</b><small>{tbl[i].points} pts</small><div>{i + 1}</div>
    </div>
  ) : null);

  return (
    <div className={cx('tr-layer tr-results', results.visible && 'on')}>
      {results.visible ? (
        <div className={cx('tr-res-box', tbl && 'champ')} key={results.seq}>
          <div className="tr-res-head">
            <h2>{title}</h2>
            <div className="tr-res-sub">
              {rec ? <span className="tr-badge">★ {rec}</span> : null}
              {photo != null ? <span className="tr-badge pf">Photo finish · {photo.toFixed(2)} s</span> : null}
              <span className="t">{d.trackName || ''}</span>
              {multi ? <span className="tr-chip p">Multiplayer</span>
                : champ ? <span className="tr-chip y">Round {champ.round} / {champ.rounds}</span>
                  : <span className={'tr-chip ' + (MODE_CHIP[mode] || MODE_CHIP.race)[0]}>{(MODE_CHIP[mode] || MODE_CHIP.race)[1]}</span>}
            </div>
          </div>
          <div>
            {champ && champ.final && tbl ? <div className="tr-podium">{pod(1)}{pod(0)}{pod(2)}</div> : null}
            {podium ? <div className="tr-podium race">{[1, 0, 2].map((i) => <RacePod p={podium[i]} i={i} lead={podium[0].finishTime} key={i} />)}</div> : null}
          </div>
          <div className="tr-res-body">
            <div className="tr-card tr-res-main">
              <table className="tr-table">
                <thead><tr>
                  <th>Pos</th><th>Driver</th><th className="c">Car</th><th className="r">{stunt ? 'Score' : tt ? 'Total' : elim ? 'Result' : battle ? 'Batteries' : 'Time / gap'}</th>{stunt ? null : <th className="r">{battle ? 'Hits' : 'Best lap'}</th>}
                  {champ ? <th className="r">Pts</th> : null}
                </tr></thead>
                <tbody>
                  {standings.map((s, i) => {
                    const pos = s.position || i + 1;
                    let time;
                    if (stunt) time = fmtScore(s.score != null ? s.score : s.isPlayer ? score : null);
                    else if (s.eliminated) time = 'OUT';
                    else if (battle) time = <span className="tr-res-cells">{Array.from({ length: Math.max(1, Math.min(5, s.batteries | 0)) }, (_, k) => <i key={k} />)}</span>;
                    else if (elim) time = alive === 1 ? 'Winner' : 'Still in';
                    else if (!s.finished || s.finishTime == null) time = 'DNF';
                    else if (pos === 1 || leadT == null || s === leader) time = fmtTime(s.finishTime);
                    else time = '+' + fmtTime(Math.max(0, s.finishTime - leadT));
                    return (
                      <tr className={cx(s.isPlayer && 'me', s.eliminated && 'out')} style={delay(i * 0.05)} key={(s.id != null ? s.id : '') + ':' + i}>
                        <td>{ordinal(pos)}</td>
                        <td className="n">{s.name}{multi && (s.isHuman || s.isPlayer) ? <i className="tr-hum" title="Human driver">{s.isPlayer ? 'You' : 'Human'}</i> : null}</td>
                        <td className="c">{s.carName || (s.car && s.car.def && s.car.def.name) || ''}</td>
                        <td className={cx('r', (s.eliminated || elim) && 'st')}>{time}</td>
                        {stunt ? null : <td className="r">{battle ? (s.zaps | 0) : fmtTime(s.bestLap)}</td>}
                        {champ ? <td className="r pts">+{CHAMPIONSHIP_POINTS[pos - 1] || 0}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.stats ? <RaceStats s={d.stats} /> : null}
            </div>
            <div className="tr-res-side" style={tbl || stunt || medal || rewards.length || board || earned || career || duel || share.msg ? undefined : { display: 'none' }}>
            {stunt || medal || rewards.length || board || earned || career || duel || share.msg ? (
              <div className="tr-card tr-res-rew">
                {stunt ? (
                  <div className={cx('tr-rw-score', newBest && 'best')}>
                    <small>Stunt score</small>
                    <b>{fmtScore(score)}</b>
                    <span>{newBest ? (prevBest != null && prevBest < score ? 'Previous best ' + fmtScore(prevBest) : 'Your first score on this track') : 'Best ' + fmtScore(prevBest)}</span>
                  </div>
                ) : null}
                {medal && !rewards.some((r) => r.kind === 'medal') ? (
                  <div className={'tr-rw-medal ' + medal}>
                    <Medal kind={medal} />
                    <span><b>{MEDAL_NAME[medal]}</b><small>{stunt ? 'for your stunt score' : 'for your best lap'}</small></span>
                  </div>
                ) : null}
                {board ? (
                  <div className={cx('tr-rw-medal tr-rw-board', board.hot && 'hot')}>
                    <i className="tr-rw-globe" aria-hidden="true">#</i>
                    <span><b>{board.title}</b><small>{board.text}</small></span>
                  </div>
                ) : null}
                {duel ? (
                  <div className={cx('tr-rw-medal tr-rw-board', duel.beaten && 'hot')}>
                    <i className="tr-rw-globe" aria-hidden="true">{duel.beaten ? '✓' : 'vs'}</i>
                    <span><b>{duel.beaten ? `You beat ${duel.name}'s lap!` : `${duel.name}'s lap stands`}</b><small>{duel.beaten ? 'They hear about it the next time they play.' : 'Their best: ' + fmtLap(duel.ownerMs) + '. Go again.'}</small></span>
                  </div>
                ) : null}
                {share.msg ? (
                  <div className={cx('tr-rw-medal tr-rw-board tr-rw-dare', share.err && 'err')}>
                    <i className="tr-rw-globe" aria-hidden="true">{share.err ? '!' : '↗'}</i>
                    <span><b>{share.err ? 'No link yet' : 'Ghost challenge'}</b><small>{share.msg}</small>
                      {share.show && share.url ? <input className="tr-input tr-pf-link" readOnly value={share.url} onFocus={(e) => e.target.select()} onClick={(e) => { e.stopPropagation(); /** @type {HTMLInputElement} */ (e.target).select(); }} /> : null}
                    </span>
                  </div>
                ) : null}
                {career ? <CareerRows c={career} earned={earned} online={online} /> : earned ? (
                  <div className="tr-rw-medal tr-rw-drops">
                    <DropIcon className="tr-rw-dropic" />
                    <span><b>+{earned.drops} oil drops</b><small>{online.drops != null ? online.drops.toLocaleString() + ' in the garage' : 'Spend them in the garage'}</small></span>
                  </div>
                ) : null}
                {rewards.length ? (
                  <div className="tr-rw-list">
                    {rewards.map((r, i) => (
                      <div className={'tr-rw ' + (r.kind || '')} style={delay(0.35 + i * 0.18)} key={i + (r.title || '')}>
                        <RewardIcon r={r} medal={medal} />
                        <span><b>{r.title || ''}</b>{r.text ? <small>{r.text}</small> : null}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="tr-card tr-res-champ" style={tbl ? undefined : { display: 'none' }}>
              {tbl ? (
                <>
                  <h3>{champ.final ? 'Final standings' : 'Championship'}<span>Pts</span></h3>
                  <table className="tr-table"><tbody>
                    {tbl.map((x, i) => (
                      <tr className={x.isPlayer ? 'me' : ''} style={delay(0.15 + i * 0.05)} key={x.name + i}>
                        <td>{ordinal(i + 1)}</td><td className="n">{x.name}</td><td className="r pts">{x.points}</td>
                      </tr>
                    ))}
                  </tbody></table>
                </>
              ) : null}
            </div>
            </div>
          </div>
          {vote ? (
            <div className="tr-card tr-vote-card tr-res-vote">
              <h3><span>{battle ? (multi.public ? 'Next battle · vote for the arena' : 'Next arena') : multi.public ? 'Next race · vote for the track' : 'Next track'}</span><ResultsTimer q={multi.quick} vote={vote} /></h3>
              <div className="tr-vote-rows">{items.map((it, i) => (/^vote/.test(it.id) ? <Item key={it.id} it={it} i={i} nav={results.nav} /> : null))}</div>
            </div>
          ) : null}
          {!vote && multi && multi.quick && multi.quick.cup ? <CupCard cup={multi.quick.cup} q={multi.quick} results /> : null}
          <div className="tr-res-btns">{items.map((it, i) => (/^vote/.test(it.id) ? null : <Item key={it.id} it={it} i={i} nav={results.nav} />))}</div>
        </div>
      ) : null}
      <Hints list={[[['←', '→'], 'Select'], [['ENTER'], 'Confirm']]} />
    </div>
  );
}

/** a public room: the seconds to the next race; a private one: how many voted */
/** one step of the race podium: the car, the driver, the time */
function RacePod({ p, i, lead }) {
  if (!p) return null;
  // the times as the table below shows them: the winner's, then the gaps
  const t = p.finishTime == null ? null : i === 0 || lead == null ? fmtTime(p.finishTime) : '+' + fmtTime(Math.max(0, p.finishTime - lead));
  return (
    <div className={cx('tr-pod p' + (i + 1), p.isPlayer && 'me')}>
      <span className="tr-pod-car">{p.thumb ? <img className="tr-carimg" src={p.thumb} alt="" draggable={false} /> : <CarSvg color={p.color} />}</span>
      <b>{p.name}</b><small>{t ? (p.estimated ? '~' : '') + t : p.carName || ''}</small><div>{i + 1}</div>
    </div>
  );
}

function ResultsTimer({ q, vote }) {
  const now = useNow(250);
  const left = startsIn(q, now);
  if (vote.go) return <span className="tr-vote-t soon">Everybody voted · starting</span>;
  if (left != null) return <span className={cx('tr-vote-t', left <= 5 && 'soon')}>{left ? 'Starts in ' + left + ' s' : 'Starting…'}</span>;
  return <span className="tr-vote-t">{vote.voters + ' / ' + vote.total + ' voted'}</span>;
}
