// Online screens: leaderboards and the player's name. Only in a build with the ONLINE flag (src/flags.js).
// State and actions are in onlineModel.js; these components render them, like the screens in Menu.jsx.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { fmtLap } from '../util.js';
import { Item, Hints, BackBtn } from './items.jsx';
import { BOARD_CLASSES } from './onlineModel.js';

const cx = (...a) => a.filter(Boolean).join(' ');
const CLASS_CHIP = { Rookie: '', Amateur: 'y', Pro: 'p' };

const fmtDate = (iso) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

function useItems(m, items) {
  useLayoutEffect(() => {
    m.nav.setItems(items);
  });
}

// ================================================================ leaderboards
export function Boards({ m, kit }) {
  const { ob, online, tracks, cars } = m;
  const rows = m.boardRows();
  const board = ob.board;
  const profile = online.profile;
  const cur = rows[ob.row] || null;
  const carOf = (id) => cars.find((c) => c.id === id);

  const track = kit.selector('track', 'Track', { options: () => tracks.map((t) => ({ value: t.id, label: t.name })), get: () => m.ob.trackId, set: m.setBoardTrack, wrap: true });
  const cls = kit.selector('class', 'Cars', { options: () => BOARD_CLASSES, get: () => m.ob.cls, set: m.setBoardClass, wrap: true });
  const table = {
    id: 'table',
    up: () => { if (m.ob.row <= 0) return false; m.setBoardRow(m.ob.row - 1); return true; },
    down: () => { if (m.ob.row >= m.boardRows().length - 1) return false; m.setBoardRow(m.ob.row + 1); return true; },
    enter: m.raceGhost,
    click: () => {},
    skip: () => !m.boardRows().length,
  };
  const goLabel = ob.busy ? 'Loading…' : cur ? (cur.you ? 'Race your ghost' : 'Race ' + cur.name + "'s ghost") : ob.err ? 'Try again' : 'Race a ghost';
  const go = kit.button('go', goLabel, null, m.raceGhost, cx('tr-go', !cur && !ob.err && 'tr-off'), { skip: () => !m.boardRows().length && !m.ob.err });
  const prof = kit.button('profile', profile ? 'Name: ' + profile.name : 'Choose your name', null, () => m.openProfile('boards'), 'tr-small');
  const back = kit.button('back', 'Back', null, () => m.backs.boards(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.boards(); };
  prof.right = () => { m.nav.focus(m.nav.indexOf('back')); return true; };
  back.left = () => { m.nav.focus(m.nav.indexOf('profile')); return true; };
  const items = [track, cls, table, go, prof, back];
  useItems(m, items);
  const tb = m.nav.bind(table, 2);

  // keep the highlighted row in view (the card scrolls on a small screen)
  const curRef = useRef(null);
  useEffect(() => {
    const el = curRef.current;
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* old browser */ } }
  }, [ob.row, board]);

  const pending = online.pending(ob.trackId);
  let status;
  if (ob.msg) status = <span className={ob.msgErr ? 'err' : ''}>{ob.msgErr ? '⚠ ' : ''}{ob.msg}</span>;
  else if (!profile) status = <span>Choose a name to put your Time Trial laps on the boards.</span>;
  else if (pending) status = <span>Your lap is waiting to be sent.</span>;
  else if (board && !board.me && board.total) status = <span>You have no lap on this board yet. Drive a Time Trial{ob.cls ? ' in a ' + ob.cls + ' car' : ''}.</span>;
  else status = <span />;

  return (
    <div className="tr-screen on tr-boards tr-left">
      <div className="tr-side">
        <div className="tr-head">
          <BackBtn onBack={m.back} />
          <h2>Leaderboards</h2>
          <span className="tr-chip">Time Trial</span>
        </div>
        <div className="tr-rows tr-cells tr-pair tr-bd-pick"><Item it={track} i={0} nav={m.nav} /><Item it={cls} i={1} nav={m.nav} /></div>
        <div className={cx('tr-card tr-bd-card', tb.focused && 'tr-focus')} onMouseEnter={tb.onMouseEnter} onClick={tb.onClick}>
          {rows.length ? (
            <table className="tr-table tr-bd-table" key={ob.trackId + '|' + ob.cls}>
              <thead><tr><th>Pos</th><th>Driver</th><th className="c">Car</th><th className="r">Best lap</th></tr></thead>
              <tbody>
                {rows.map((e, i) => {
                  const car = carOf(e.carId);
                  const apart = i > 0 && e.rank > rows[i - 1].rank + 1; // the player's own row, further down the board
                  return (
                    <tr
                      key={e.lapId}
                      ref={i === ob.row ? curRef : null}
                      className={cx(e.you && 'me', i === ob.row && 'cur', apart && 'apart')}
                      title={fmtDate(e.setAt)}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        m.nav.focus(2, true);
                        if (i === m.ob.row) { m.sound('ui-select'); m.raceGhost(); } else m.setBoardRow(i);
                      }}
                    >
                      <td>{e.rank}</td>
                      <td className="n">{e.name}{e.you ? <i className="tr-hum">You</i> : null}</td>
                      <td className="c">{car ? <><i className={'tr-bd-dot ' + (CLASS_CHIP[car.class] || '')} />{car.name}</> : e.carId}</td>
                      <td className="r">{fmtLap(e.lapMs)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="tr-bd-empty">
              {ob.loading ? <><div className="tr-spinner" /><span>Loading…</span></>
                : ob.err ? <span className="err">⚠ {ob.err}</span>
                  : <span>No lap times here yet.<br />Drive a Time Trial to set the first one.</span>}
            </div>
          )}
        </div>
        <div className="tr-bd-status" role="status">
          {status}
          {board ? <b>{board.total + (board.total === 1 ? ' driver' : ' drivers')}</b> : null}
        </div>
        <div className="tr-bd-go"><Item it={go} i={3} nav={m.nav} /></div>
        <div className="tr-lb-foot tr-bd-foot">
          <Item it={prof} i={4} nav={m.nav} />
          <Item it={back} i={5} nav={m.nav} />
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Change'], [['ENTER'], 'Race the ghost'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the player's name
// One screen for choosing the name (first start, or before the leaderboards and multiplayer) and for changing it.
export function Profile({ m, kit }) {
  const { pf, online } = m;
  const profile = online.profile;
  const skip = m.canSkipName();
  const name = kit.text('pname', 'Driver name', {
    get: () => m.pf.draft,
    set: m.setProfileDraft,
    onSubmit: m.submitProfile,
    capitalize: 'words',
    enterHint: 'done',
    placeholder: 'Your name',
  });
  const save = kit.button('save', pf.busy ? 'One moment…' : profile ? 'Change name' : 'Save name', null, m.submitProfile, 'tr-go');
  const del = kit.button('delete', pf.confirm ? 'Yes, delete it' : 'Delete profile', null, m.deleteProfile, cx('tr-small', pf.confirm && 'tr-danger'), { hidden: !profile });
  const later = kit.button('later', 'Play without a name', null, m.skipName, 'tr-small', { hidden: !skip });
  const back = kit.button('back', 'Back', null, () => m.backs.profile(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.profile(); };
  del.right = later.right = () => { m.nav.focus(m.nav.indexOf('back')); return true; };
  back.left = () => {
    const to = online.profile ? 'delete' : m.canSkipName() ? 'later' : '';
    if (!to) return false;
    m.nav.focus(m.nav.indexOf(to));
    return true;
  };
  const items = [name, save, del, later, back];
  useItems(m, items);
  useLayoutEffect(() => {
    m.refs.profileInput = name.input.current;
    return () => { m.refs.profileInput = null; };
  });
  return (
    <div className="tr-screen on tr-mp tr-profile tr-left">
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>{profile ? 'Your name' : 'Choose your name'}</h2>{profile ? <span className="tr-chip y">{profile.name}</span> : null}</div>
        <div className="tr-mp-form">
          <div className="tr-rows" data-r="name"><Item it={name} i={0} nav={m.nav} /></div>
          <div data-r="host"><Item it={save} i={1} nav={m.nav} /></div>
          <div className={cx('tr-mp-msg', pf.msg && pf.msgErr && 'err')} role="status">{pf.msg ? (pf.msgErr ? '⚠ ' : '') + pf.msg : ''}</div>
          <div className="tr-pf-info">
            {profile
              ? <>This is your name on the leaderboards and in multiplayer. No other player can have it. It is saved on this device: clearing the browser's site data loses it.</>
              : <>This is your name on the leaderboards and in multiplayer. Each name can be taken once, and you can change it later in Options. No email, no password: it is saved on this device.</>}
            {skip ? <> If the server can't be reached, you can play now and choose a name later.</> : null}
          </div>
          <div className="tr-pf-foot">
            {profile ? <Item it={del} i={2} nav={m.nav} /> : null}
            {skip ? <Item it={later} i={3} nav={m.nav} /> : null}
            <Item it={back} i={4} nav={m.nav} />
          </div>
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}
