// Pause overlay and results screen. Their state (visible, options / results data) lives in the overlay models
// created by createOverlays(); the components render it.

import { useLayoutEffect } from 'react';
import { fmtTime, fmtLap, ordinal, CHAMPIONSHIP_POINTS } from '../util.js';
import { Nav } from './store.js';
import { Item, Hints, Lock, Medal, CarSvg } from './items.jsx';
import { ONLINE } from '../../flags.js';
import { DropIcon } from './Drops.jsx';
import { useNow, voteSub, startsIn } from './Menu.jsx';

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
    /** opts.multiplayer: the race keeps running for everybody, so no "Paused" and no Restart. */
    show(opts) {
      pause.multi = !!(opts && opts.multiplayer);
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
const MODE_CHIP = { race: ['o', 'Single Race'], timetrial: ['', 'Time Trial'], elimination: ['p', 'Elimination'] };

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
  const me = standings.find((s) => s.isPlayer);
  const medal = MEDAL_NAME[d.medal] ? d.medal : null;
  const rewards = Array.isArray(d.rewards) ? d.rewards.filter((r) => r && (r.title || r.text)) : [];
  const score = stunt ? (d.score != null ? d.score : me && me.score != null ? me.score : 0) : null;
  const prevBest = stunt && d.stuntBest != null && isFinite(d.stuntBest) ? d.stuntBest : null;
  const newBest = stunt && score > 0 && (prevBest == null || score >= prevBest);
  const alive = elim ? standings.filter((s) => !s.eliminated).length : 0;
  const tbl = champ && champ.table ? champ.table.slice().sort((a, b) => b.points - a.points) : null;

  // ---- buttons
  const call = results.call;
  const items = [];
  const vote = multi && multi.vote && multi.vote.options && multi.vote.options.length ? multi.vote : null;
  if (multi) {
    // vote for the next track (the one just raced comes first: "race again"), or go back to the room / leave it
    if (vote) {
      vote.options.forEach((o, i) => {
        const again = i === 0 && o.id === d.trackId;
        items.push(kit.button('vote' + i, again ? 'Race again' : o.name, (again ? o.name + ' · ' : '') + voteSub(o, vote), () => call('onMpVote')(o.id), cx('tr-vote', vote.mine === o.id && 'mine')));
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
    if (!champ) items.push(kit.button('again', tt ? 'Try again' : stunt ? 'Go again' : 'Race again', null, call('onRestart'), 'tr-go'));
    if (ONLINE && tt && online && online.state !== 'disabled') items.push(kit.button('board', 'Leaderboard', null, call('onLeaderboard')));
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
  } else if (me) {
    title = me.position === 1 ? <em>You win!</em> : <>You finished <em>{ordinal(me.position)}</em></>;
  } else {
    title = 'Race results';
  }
  const rec = recordLabel(d.newRecord, mode);
  const board = ONLINE && tt ? boardLine(online, d.trackId) : null;
  // oil drops this race earned: the server answers a moment after this screen opens
  const earned = ONLINE && online && online.lastEarned && d.endedAt && online.lastEarned.at >= d.endedAt && online.lastEarned.why !== 'welcome' ? online.lastEarned : null;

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
              <span className="t">{d.trackName || ''}</span>
              {multi ? <span className="tr-chip p">Multiplayer</span>
                : champ ? <span className="tr-chip y">Round {champ.round} / {champ.rounds}</span>
                  : <span className={'tr-chip ' + (MODE_CHIP[mode] || MODE_CHIP.race)[0]}>{(MODE_CHIP[mode] || MODE_CHIP.race)[1]}</span>}
            </div>
          </div>
          <div>{champ && champ.final && tbl ? <div className="tr-podium">{pod(1)}{pod(0)}{pod(2)}</div> : null}</div>
          <div className="tr-res-body">
            <div className="tr-card tr-res-main">
              <table className="tr-table">
                <thead><tr>
                  <th>Pos</th><th>Driver</th><th className="c">Car</th><th className="r">{stunt ? 'Score' : tt ? 'Total' : elim ? 'Result' : 'Time / gap'}</th>{stunt ? null : <th className="r">Best lap</th>}
                  {champ ? <th className="r">Pts</th> : null}
                </tr></thead>
                <tbody>
                  {standings.map((s, i) => {
                    const pos = s.position || i + 1;
                    let time;
                    if (stunt) time = fmtScore(s.score != null ? s.score : s.isPlayer ? score : null);
                    else if (s.eliminated) time = 'OUT';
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
                        {stunt ? null : <td className="r">{fmtTime(s.bestLap)}</td>}
                        {champ ? <td className="r pts">+{CHAMPIONSHIP_POINTS[pos - 1] || 0}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="tr-res-side" style={tbl || stunt || medal || rewards.length || board || earned ? undefined : { display: 'none' }}>
            {stunt || medal || rewards.length || board || earned ? (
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
                {earned ? (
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
              <h3><span>{multi.public ? 'Next race · vote for the track' : 'Next track'}</span><ResultsTimer q={multi.quick} vote={vote} /></h3>
              <div className="tr-vote-rows">{items.map((it, i) => (/^vote/.test(it.id) ? <Item key={it.id} it={it} i={i} nav={results.nav} /> : null))}</div>
            </div>
          ) : null}
          <div className="tr-res-btns">{items.map((it, i) => (/^vote/.test(it.id) ? null : <Item key={it.id} it={it} i={i} nav={results.nav} />))}</div>
        </div>
      ) : null}
      <Hints list={[[['←', '→'], 'Select'], [['ENTER'], 'Confirm']]} />
    </div>
  );
}

/** a public room: the seconds to the next race; a private one: how many voted */
function ResultsTimer({ q, vote }) {
  const now = useNow(250);
  const left = startsIn(q, now);
  if (vote.go) return <span className="tr-vote-t soon">Everybody voted · starting</span>;
  if (left != null) return <span className={cx('tr-vote-t', left <= 5 && 'soon')}>{left ? 'Starts in ' + left + ' s' : 'Starting…'}</span>;
  return <span className="tr-vote-t">{vote.voters + ' / ' + vote.total + ' voted'}</span>;
}
