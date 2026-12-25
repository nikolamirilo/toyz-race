// Online screens: leaderboards, the player's name, the garage and the match history, and the oil drop icon. Only in a
// build with the ONLINE flag (src/flags.js).
// State and actions are in onlineModel.js; these components render them, like the screens in Menu.jsx.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { DropIcon, Drops } from './Drops.jsx';

export { DropIcon, Drops };
import { CAR_BY_ID } from '../../cars/defs.js';
import { tunedDef, partEffect, SLOTS } from '../../cars/tuning.js';
import { fmtLap, fmtTime } from '../util.js';
import { Item, Hints, BackBtn } from './items.jsx';
import { BOARD_CLASSES, PASSWORD_MIN, PASSWORD_MAX } from './onlineModel.js';
import { MenuIcon } from './icons.jsx';
import { Tabs, tabsItem } from './Extras.jsx';
import { COSMETIC_BY_ID, TWIST_BY_ID, RANK_TIERS, SEASON_TIER_XP, EVENT_BEST, STREAK_DAYS, unlocksBetween, seasonReward } from '../../online/career.js';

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
  // the mirror boards (own times), once mirror mode is unlocked
  const mir = kit.selector('mirror', 'Mirror', { options: () => [{ value: false, label: 'Off' }, { value: true, label: 'On' }], get: () => !!m.ob.mirror, set: m.setBoardMirror, hidden: !m.mirrorState().open });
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
  const items = [track, cls, mir, table, go, prof, back];
  useItems(m, items);
  const tb = m.nav.bind(table, 3);

  // keep the highlighted row in view (the card scrolls on a small screen)
  const curRef = useRef(null);
  useEffect(() => {
    const el = curRef.current;
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* old browser */ } }
  }, [ob.row, board]);

  const pending = online.pending(m.boardId());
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
        {mir.hidden ? null : <div className="tr-rows tr-cells tr-bd-pick"><Item it={mir} i={2} nav={m.nav} /></div>}
        <div className={cx('tr-card tr-bd-card', tb.focused && 'tr-focus')} onMouseEnter={tb.onMouseEnter} onClick={tb.onClick}>
          {rows.length ? (
            <table className="tr-table tr-bd-table" key={ob.trackId + '|' + ob.cls + '|' + (ob.mirror ? 'm' : '')}>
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

// ================================================================ garage
const STATS = [['speed', 'Speed'], ['accel', 'Accel'], ['grip', 'Grip'], ['weight', 'Weight']];
export function Garage({ m, kit }) {
  const { gg, online } = m;
  const def = CAR_BY_ID[gg.carId] || m.cars[0];
  const tuned = tunedDef(def, gg.draft);
  const stats = tuned.stats || def.stats || {};
  const carRow = kit.selector('car', 'Car', { options: m.garageCars, get: () => m.gg.carId, set: m.setGarageCar, wrap: true });
  const rows = m.GARAGE_ROWS.map(([row, label]) => {
    // trim and finish only once the car has a paint colour
    const hidden = (row === 'accent' || row === 'finish') && !gg.draft.paint;
    const it = kit.selector(row, label, { options: () => m.garageOptions(row), get: () => m.garageValue(row), set: (v) => m.setGarageValue(row, v), wrap: true, hidden });
    it.enter = () => m.garageEnter(row);
    // a tap or click on the row buys / fits what it shows, like ENTER (the arrows still change the option)
    it.click = () => { m.sound('ui-select'); m.garageEnter(row); };
    return it;
  });
  const back = kit.button('back', 'Back', null, () => m.backs.garage(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.garage(); };
  // the trophy shelf stands in the garage
  const shelf = kit.button('shelf', 'Trophies', null, () => m.openTrophies('garage'), 'tr-small', { hidden: !m.openTrophies });
  shelf.click = () => { m.sound('ui-select'); m.openTrophies('garage'); };
  const items = [carRow, ...rows, shelf, back];
  useItems(m, items);
  // on a phone the part rows scroll: keep the highlighted one in view (scrollTop only, the stage itself never moves)
  const rowsEl = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    const box = rowsEl.current;
    const hit = box && box.querySelector('.tr-focus');
    const el = hit && /** @type {HTMLElement} */ (hit.closest('.tr-gg-row') || hit);
    if (!box || !el || box.scrollHeight <= box.clientHeight) return;
    const top = el.offsetTop, pad = 4; // the box is positioned while it scrolls (styles.js), so this is from its top
    if (top - pad < box.scrollTop) box.scrollTop = Math.max(0, top - pad);
    else if (top + el.offsetHeight + pad > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight + pad - box.clientHeight;
  }, [m.nav.index]);
  const focused = items[m.nav.index];
  const fRow = focused && focused.id !== 'car' && focused.id !== 'back' ? focused.id : null;
  // the tag on the right of a row is a button of its own: Buy (then Confirm), or Fit
  const press = (row, i) => (e) => {
    e.stopPropagation();
    m.nav.focus(i, true);
    m.sound('ui-select');
    m.garageEnter(row);
  };
  const tag = (row, i) => {
    const s = m.garageState(row);
    if (s.state === 'fitted') return <em className="tr-gg-tag on">Fitted</em>;
    if (s.state === 'owned') return <button type="button" className="tr-gg-tag fit" onClick={press(row, i)}>Fit</button>;
    if (s.state === 'needs') return <em className="tr-gg-tag off">Needs {s.needs}</em>;
    const free = s.slot === 'paint' && online.paintVouchers > 0; // the welcome-back gift
    const poor = !free && online.drops != null && online.drops < s.price;
    const asking = gg.confirm === s.slot + ':' + s.id;
    return (
      <button type="button" className={cx('tr-gg-tag buy', poor && 'off', asking && 'ask', gg.busy && 'busy')} onClick={press(row, i)} title={poor ? 'Not enough oil drops' : 'Buy'}>
        {asking ? 'Confirm' : free ? 'Free' : 'Buy'}{free ? null : <DropIcon />}{free ? null : s.price}
      </button>
    );
  };
  const effect = fRow && SLOTS.includes(/** @type {any} */ (fRow)) ? partEffect(def, fRow, gg.draft[fRow]) : '';
  const powerCar = fRow === 'power' ? m.cars.find((c) => c.id === (gg.draft.power === 'own' ? gg.carId : gg.draft.power)) : null;
  return (
    <div className="tr-screen on tr-garage tr-left">
      <div className="tr-side">
        <div className="tr-head">
          <BackBtn onBack={m.back} />
          <h2>Garage</h2>
          <Drops n={online.drops} className="tr-chip" />
        </div>
        <div className="tr-rows"><Item it={carRow} i={0} nav={m.nav} /></div>
        <div className="tr-card tr-gg-card">
          <div className="tr-stats">
            {STATS.map(([k, l]) => {
              const v = Math.min(10, Math.max(0, stats[k] || 0));
              const base = Math.min(10, Math.max(0, (def.stats && def.stats[k]) || 0));
              const d = Math.round((v - base) * 10) / 10;
              return [
                <label key={k + 'l'}>{l}</label>,
                <div className="tr-bar" key={k + 'b'}><i style={{ width: v * 10 + '%' }} /></div>,
                <b key={k + 'n'} className={cx(d > 0 && 'up', d < 0 && 'down')}>{v}{d ? <small>{d > 0 ? '+' + d : d}</small> : null}</b>,
              ];
            })}
          </div>
        </div>
        <div className="tr-rows tr-gg-rows" ref={rowsEl}>
          {rows.map((it, i) => (
            it.hidden ? null : <div key={it.id} className="tr-gg-row"><Item it={it} i={i + 1} nav={m.nav} />{tag(it.id, i + 1)}</div>
          ))}
        </div>
        <div className={cx('tr-mp-msg', gg.msg && gg.msgErr && 'err')} role="status">
          {gg.msg ? (gg.msgErr ? '⚠ ' : '') + gg.msg
            : effect ? effect
              : powerCar && powerCar.power ? powerCar.power.description || ''
                : fRow ? 'Parts count in races, championships, elimination and multiplayer. Time Trial uses the stock car, with your paint.' : ''}
        </div>
        <div className="tr-pf-foot">
          <Item it={shelf} i={items.indexOf(shelf)} nav={m.nav} />
          <Item it={back} i={items.length - 1} nav={m.nav} />
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Try on'], [['ENTER'], 'Buy / fit · or tap the price'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ match history
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export function Matches({ m, kit }) {
  const { mh, tracks, cars } = m;
  // (a Battery battle is saved with its arena)
  const trackName = (id) => (tracks.find((t) => t.id === id) || m.arenas.find((t) => t.id === id) || { name: id }).name;
  const carName = (id) => (cars.find((c) => c.id === id) || { name: id }).name;
  const list = {
    id: 'list',
    up: () => { if (m.mh.row <= 0) return false; m.setMatchRow(m.mh.row - 1); return true; },
    down: () => { if (m.mh.row >= m.mh.list.length - 1) return false; m.setMatchRow(m.mh.row + 1); return true; },
    enter: () => {},
    click: () => {},
    skip: () => !m.mh.list.length,
  };
  const back = kit.button('back', 'Back', null, () => m.backs.matches(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.matches(); };
  useItems(m, [list, back]);
  const lb = m.nav.bind(list, 0);
  const curRef = useRef(null);
  useEffect(() => {
    const el = curRef.current;
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* old browser */ } }
  }, [mh.row]);
  const d = mh.detail;
  return (
    <div className="tr-screen on tr-boards tr-matches tr-left">
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Match history</h2><span className="tr-chip p">Multiplayer</span></div>
        <div className={cx('tr-card tr-bd-card', lb.focused && 'tr-focus')} onMouseEnter={lb.onMouseEnter} onClick={lb.onClick}>
          {mh.list.length ? (
            <table className="tr-table tr-bd-table">
              <thead><tr><th>Place</th><th>Track</th><th className="c">Best lap</th><th className="r">Drops</th></tr></thead>
              <tbody>
                {mh.list.map((x, i) => (
                  <tr key={x.id} ref={i === mh.row ? curRef : null} className={cx(i === mh.row && 'cur')} title={fmtDate(x.endedAt)}
                    onClick={(ev) => { ev.stopPropagation(); m.nav.focus(0, true); m.setMatchRow(i); }}>
                    <td>{x.finished ? ordinal(x.position) : 'DNF'}<small> / {x.cars}</small></td>
                    <td className="n">{trackName(x.trackId)}<small>{fmtDate(x.endedAt)}</small></td>
                    <td className="c">{x.bestLapMs ? fmtLap(x.bestLapMs) : '–'}{x.bestLapMs && x.bestLapMs === x.fastestLapMs ? <i className="tr-hum">Fastest</i> : null}</td>
                    <td className="r">{x.drops ? <Drops n={x.drops} /> : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="tr-bd-empty">
              {mh.loading ? <><div className="tr-spinner" /><span>Loading…</span></>
                : mh.err ? <span className="err">⚠ {mh.err}</span>
                  : <span>No races yet.<br />Race in a multiplayer room and your results are saved here.</span>}
            </div>
          )}
        </div>
        {d ? (
          <div className="tr-card tr-mh-detail">
            {d.error ? <span className="err">⚠ {d.error}</span> : (
              <table className="tr-table">
                <thead><tr><th>Pos</th><th>Driver</th><th className="c">Car</th><th className="r">Time</th><th className="r">Best lap</th></tr></thead>
                <tbody>
                  {d.entries.map((e) => (
                    <tr key={e.position} className={cx(e.you && 'me')}>
                      <td>{e.position}</td>
                      <td className="n">{e.name}{e.isBot ? <i className="tr-hum">Bot</i> : e.you ? <i className="tr-hum">You</i> : null}</td>
                      <td className="c">{carName(e.carId)}</td>
                      <td className="r">{e.finished && e.finishMs ? fmtTime(e.finishMs / 1000) : 'DNF'}</td>
                      <td className="r">{e.bestLapMs ? fmtLap(e.bestLapMs) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null}
        <div className="tr-pf-foot"><Item it={back} i={1} nav={m.nav} /></div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the player's name
// One screen for choosing the name (first start, or before the leaderboards and multiplayer), for changing it, and for
// its password: adding or changing one, signing in to a name that is taken ("is this you?"), signing out.
export function Profile({ m, kit }) {
  const { pf, online } = m;
  if (pf.link) return <LinkProfile m={m} kit={kit} />;
  const profile = online.profile;
  const hasPw = online.hasPassword === true;
  const login = !profile && !!pf.login; // the typed name is taken and has a password: ask for it
  const offer = !!profile && pf.offer; // opened by the game to offer a password: only that on screen
  const skip = m.canSkipName();
  const name = kit.text('pname', 'Driver name', {
    get: () => m.pf.draft,
    set: m.setProfileDraft,
    onSubmit: m.submitProfile,
    capitalize: 'words',
    enterHint: login ? 'next' : 'done',
    placeholder: 'Your name',
    autoComplete: profile ? 'off' : 'username',
    hidden: offer,
  });
  const save = kit.button('save', pf.busy ? 'One moment…' : profile ? 'Change name' : 'Save name', null, m.submitProfile, 'tr-go', { hidden: login || offer });
  const pass = kit.text('ppass', hasPw ? 'New password' : 'Password', {
    get: () => m.pf.pass,
    set: m.setPassDraft,
    onSubmit: login ? m.signIn : m.savePassword,
    maxLength: PASSWORD_MAX,
    enterHint: login ? 'go' : 'done',
    placeholder: login ? 'Your password' : `At least ${PASSWORD_MIN} characters`,
    secret: { shown: () => m.pf.show, toggle: m.togglePassShown },
    autoComplete: login ? 'current-password' : 'new-password',
    hidden: !profile && !login,
  });
  const pgo = kit.button('pgo', pf.busy ? 'One moment…' : login ? 'Sign in' : hasPw ? 'Change password' : 'Add password', null, login ? m.signIn : m.savePassword, 'tr-go', { hidden: !profile && !login });
  const del = kit.button('delete', pf.confirm ? 'Yes, delete it' : 'Delete profile', null, m.deleteProfile, cx('tr-small', pf.confirm && 'tr-danger'), { hidden: !profile || offer });
  const later = kit.button('later', 'Play without a name', null, m.skipName, 'tr-small', { hidden: !skip });
  // a profile with a password does not need the link: the name and the password open it anywhere
  const device = kit.button('device', pf.shown ? 'Hide the link' : 'Use on another device', null, m.showDeviceLink, 'tr-small', { hidden: !profile || hasPw || offer });
  const out = kit.button('out', 'Sign out', null, m.signOut, 'tr-small', { hidden: !profile || !hasPw || offer });
  const notNow = kit.button('notnow', 'Not now', null, m.skipPassword, 'tr-small', { hidden: !offer });
  const back = kit.button('back', 'Back', null, () => m.backs.profile(), 'tr-small', { hidden: offer });
  back.click = () => { m.sound('ui-back'); m.backs.profile(); };
  del.right = later.right = () => { m.nav.focus(m.nav.indexOf(profile ? (hasPw ? 'out' : 'device') : 'back')); return true; };
  device.right = out.right = () => { m.nav.focus(m.nav.indexOf('back')); return true; };
  device.left = out.left = () => { m.nav.focus(m.nav.indexOf('delete')); return true; };
  back.left = () => {
    const to = online.profile ? (online.hasPassword === true ? 'out' : 'device') : m.canSkipName() ? 'later' : '';
    if (!to) return false;
    m.nav.focus(m.nav.indexOf(to));
    return true;
  };
  const items = [name, save, pass, pgo, del, later, device, out, notNow, back];
  useItems(m, items);
  const at = (it) => items.indexOf(it);
  useLayoutEffect(() => {
    m.refs.profileInput = name.input.current;
    m.refs.passInput = pass.input.current;
    // "is this you?" has just come up: the cursor goes into the password field with it, before any key is handled
    if (m.pf.toPass && pass.input.current) m.focusPassword();
    return () => { m.refs.profileInput = null; m.refs.passInput = null; };
  });
  const title = offer ? 'Keep your name' : profile ? 'Your name' : login ? 'Is this you?' : 'Choose your name';
  let info;
  if (offer) info = <>Without a password your name is kept on this device only. No email needed. You can also add one later, in Options.</>;
  else if (login) info = <>This name belongs to a player with a password. Not you? Type another name.</>;
  else if (!profile) info = <>This is your name on the leaderboards and in multiplayer. Each name can be taken once, and you can change it later in Options. No email needed. Already have a name with a password? Type it here to sign in.</>;
  else if (hasPw) info = <>This is your name on the leaderboards and in multiplayer. No other player can have it. Sign in on any device with this name and your password. Forgot the password? Set a new one here.</>;
  else info = <>This is your name on the leaderboards and in multiplayer. No other player can have it. It is saved on this device only: add a password to use it on other devices, and to get it back if the browser's site data is cleared.</>;
  return (
    <div className="tr-screen on tr-mp tr-profile tr-left">
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>{title}</h2>{profile ? <span className="tr-chip y">{profile.name}</span> : null}</div>
        <div className="tr-mp-form">
          {offer ? null : <div className="tr-rows" data-r="name"><Item it={name} i={at(name)} nav={m.nav} /></div>}
          {login || offer ? null : <div data-r="host"><Item it={save} i={at(save)} nav={m.nav} /></div>}
          {profile || login ? <div className="tr-rows" data-r={offer ? 'name' : login ? 'code' : 'join'}><Item it={pass} i={at(pass)} nav={m.nav} /></div> : null}
          {profile || login ? <div data-r={profile && !offer ? 'join' : 'host'}><Item it={pgo} i={at(pgo)} nav={m.nav} /></div> : null}
          <div className={cx('tr-mp-msg', pf.msg && pf.msgErr && 'err')} role="status">{pf.msg ? (pf.msgErr ? '⚠ ' : '') + pf.msg : ''}</div>
          <div className="tr-pf-info">
            {info}
            {skip ? <> If the server can't be reached, you can play now and choose a name later.</> : null}
          </div>
          <div className="tr-pf-foot">
            {profile && !offer ? <Item it={del} i={at(del)} nav={m.nav} /> : null}
            {skip ? <Item it={later} i={at(later)} nav={m.nav} /> : null}
            {profile && !hasPw && !offer ? <Item it={device} i={at(device)} nav={m.nav} /> : null}
            {profile && hasPw && !offer ? <Item it={out} i={at(out)} nav={m.nav} /> : null}
            {offer ? <Item it={notNow} i={at(notNow)} nav={m.nav} /> : <Item it={back} i={at(back)} nav={m.nav} />}
          </div>
          {pf.shown && !hasPw ? <input className="tr-input tr-pf-link" readOnly value={pf.shown} onFocus={(e) => e.target.select()} onClick={(e) => { e.stopPropagation(); /** @type {HTMLInputElement} */ (e.target).select(); try { navigator.clipboard.writeText(pf.shown); } catch (err) { /* select is enough */ } }} /> : null}
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}

/** Opened from a device link (#profile=…): use that profile on this device? */
function LinkProfile({ m, kit }) {
  const { pf, online } = m;
  const l = pf.link;
  const had = online.profile;
  const use = kit.button('use', pf.busy ? 'One moment…' : l.checking ? 'Checking…' : 'Use ' + (l.name || 'this profile'), null, m.useLink, cx('tr-go', (l.checking || l.err) && 'tr-off'));
  const cancel = kit.button('cancel', 'Cancel', null, m.cancelLink, 'tr-small');
  useItems(m, [use, cancel]);
  return (
    <div className="tr-screen on tr-mp tr-profile tr-left">
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Use a profile</h2></div>
        <div className="tr-mp-form">
          <div className="tr-pf-info">
            {l.checking ? 'Checking the link…'
              : l.err ? <span className="err">⚠ {l.err}</span>
                : <>This link is for the profile <b>{l.name}</b>. Use it on this device to keep your name, oil drops, garage and progress.{had && had.id !== undefined && had.name !== l.name ? <> This device is <b>{had.name}</b> now: that profile stays on the server, but this device forgets it.</> : null}</>}
          </div>
          <div><Item it={use} i={0} nav={m.nav} /></div>
          <div className={cx('tr-mp-msg', pf.msg && pf.msgErr && 'err')} role="status">{pf.msg ? (pf.msgErr ? '⚠ ' : '') + pf.msg : ''}</div>
          <div className="tr-pf-foot"><Item it={cancel} i={1} nav={m.nav} /></div>
        </div>
      </div>
      <Hints list={[[['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ friends and the party
const STATUS_TEXT = { offline: 'Offline', online: 'Online', lobby: 'In a lobby', racing: 'Racing' };

export function Friends({ m, kit }) {
  const { fr } = m;
  const pr = m.presence;
  const party = pr && pr.party ? pr.party : null;
  const inParty = (id) => !!(party && party.members.some((x) => x.id === id));
  const room = m.canInviteToRoom();

  const input = kit.text('fname', 'Add a friend', {
    get: () => fr.draft, set: m.setFriendDraft, maxLength: 16, live: true, onSubmit: () => m.addFriend(), placeholder: 'Driver name', enterHint: 'send',
  });
  const add = kit.button('fadd', fr.busy ? 'Sending…' : 'Add', null, () => m.addFriend(), 'tr-small tr-go');
  input.right = () => { m.nav.focus(m.nav.indexOf('fadd')); return true; };
  add.left = () => { m.nav.focus(m.nav.indexOf('fname')); return true; };

  // one row per person; each action is a button, left / right moves inside the row
  const rows = [];
  const act = (id, label, fn, cls) => kit.button(id, label, null, fn, cx('tr-small', cls));
  if (party) rows.push({ key: 'party', actions: [act('pleave', 'Leave party', m.leaveParty)] });
  for (const f of fr.list) {
    const st = m.friendStatus(f.id);
    const a = [];
    if (f.state === 'received') {
      a.push(act('acc:' + f.id, 'Accept', () => m.addFriend(f.id), 'tr-go'), act('dec:' + f.id, 'Decline', () => m.removeFriend(f.id)));
    } else if (f.state === 'sent') {
      a.push(act('can:' + f.id, 'Cancel', () => m.removeFriend(f.id)));
    } else {
      if (room && st !== 'offline') a.push(act('inv:' + f.id, 'Invite', () => m.inviteToRoom(f.id), 'tr-go'));
      if (pr && pr.live && st !== 'offline' && !inParty(f.id) && !pr.follower) a.push(act('par:' + f.id, 'Party', () => m.inviteToParty(f.id)));
      a.push(act('rem:' + f.id, 'Remove', () => m.removeFriend(f.id)));
    }
    rows.push({ key: 'f:' + f.id, f, st, actions: a });
  }
  for (const r of fr.recent) rows.push({ key: 'r:' + r.id, recent: r, actions: [act('add:' + r.id, 'Add', () => m.addFriend(r.id))] });
  const back = kit.button('back', 'Back', null, () => m.backs.friends(), 'tr-small');

  const items = [input, add];
  rows.forEach((row, ri) => {
    row.actions.forEach((b, j) => {
      if (row.actions[j + 1]) b.right = () => { m.nav.focus(m.nav.indexOf(row.actions[j + 1].id)); return true; };
      if (row.actions[j - 1]) b.left = () => { m.nav.focus(m.nav.indexOf(row.actions[j - 1].id)); return true; };
      const up = ri > 0 ? rows[ri - 1].actions[0] : add;
      const down = rows[ri + 1] ? rows[ri + 1].actions[0] : back;
      b.up = () => { m.nav.focus(m.nav.indexOf(up.id)); return true; };
      b.down = () => { m.nav.focus(m.nav.indexOf(down.id)); return true; };
      items.push(b);
    });
  });
  items.push(back);
  useItems(m, items);
  useLayoutEffect(() => {
    m.refs.friendInput = input.input.current;
    return () => { m.refs.friendInput = null; };
  });
  const at = (id) => items.findIndex((x) => x.id === id);
  const btns = (row) => <span className="tr-fr-act">{row.actions.map((b) => <Item key={b.id} it={b} i={at(b.id)} nav={m.nav} />)}</span>;

  const friends = rows.filter((r) => r.f);
  const recent = rows.filter((r) => r.recent);
  const partyRow = rows.find((r) => r.key === 'party');
  const online = friends.filter((r) => r.f.state === 'friends' && r.st !== 'offline').length;
  return (
    <div className="tr-screen on tr-friends tr-left">
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Friends</h2><span className="tr-chip o">{online} online</span></div>
        <div className="tr-fr-add">
          <div className="tr-rows"><Item it={input} i={0} nav={m.nav} /></div>
          <Item it={add} i={1} nav={m.nav} />
        </div>
        <div className={cx('tr-mp-msg', fr.msg && fr.msgErr && 'err')} role="status">{fr.msg}</div>
        {party ? (
          <div className="tr-card tr-fr-party">
            <h3><span>Your party</span><span>{party.members.length} / 4</span></h3>
            <div className="tr-fr-chips">
              {party.members.map((x) => <span className={cx('tr-fr-chip', x.id === party.leader && 'lead')} key={x.id}><i className={'tr-dot ' + (x.status || 'online')} />{x.name}{x.id === party.leader ? <small>Leader</small> : null}</span>)}
            </div>
            <p className="tr-fr-note">{pr.follower ? 'The leader starts Quick race or Ranked, and the party joins together.' : 'Start Quick race or Ranked and the party comes with you.'}</p>
            {partyRow ? btns(partyRow) : null}
          </div>
        ) : null}
        <div className="tr-card tr-fr-card">
          {fr.loading && !fr.list.length ? <div className="tr-fr-empty">Loading…</div> : null}
          {fr.err ? <div className="tr-fr-empty err">{fr.err}</div> : null}
          {!fr.loading && !fr.err && !friends.length ? <div className="tr-fr-empty">No friends yet. Add a driver by name, or someone you raced with below.</div> : null}
          {friends.map((row) => (
            <div className={cx('tr-fr-row', row.f.state !== 'friends' && 'req')} key={row.key}>
              <i className={'tr-dot ' + (row.f.state === 'friends' ? row.st : 'offline')} />
              <span className="tr-fr-name"><b>{row.f.name}</b><small>{row.f.state === 'received' ? 'Wants to be friends' : row.f.state === 'sent' ? 'Request sent' : STATUS_TEXT[row.st] || 'Offline'}</small></span>
              {btns(row)}
            </div>
          ))}
          {recent.length ? <h3 className="tr-fr-sub"><span>Raced with recently</span></h3> : null}
          {recent.map((row) => (
            <div className="tr-fr-row" key={row.key}>
              <i className="tr-dot none" />
              <span className="tr-fr-name"><b>{row.recent.name}</b><small>From your last races</small></span>
              {btns(row)}
            </div>
          ))}
        </div>
        <div className="tr-mp-foot"><Item it={back} i={at('back')} nav={m.nav} /></div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Action'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ career
const hexCss = (n) => (n == null ? null : '#' + (n >>> 0).toString(16).padStart(6, '0'));
/** "3d 4h" / "5h 12m" / "12m" until `iso` */
function timeLeft(iso, now = Date.now()) {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), mi = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${mi}m` : `${Math.max(1, mi)}m`;
}
const nextDay = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toISOString(); };
const LOOK_ROWS = [['trail', 'Boost trail'], ['flame', 'Boost flame'], ['horn', 'Horn (H)'], ['frame', 'Nameplate'], ['gold', 'Ultimate']];

function Bar({ value, max, cls = '' }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 100;
  return <span className={cx('tr-cr-bar', cls)}><i style={{ width: p + '%' }} /></span>;
}

/** The career: level, today's challenges and the streak, the weekly event, the season, ranked and the look. */
export function Career({ m, kit }) {
  const { cr } = m;
  const d = cr.data;
  const trackName = (id) => (m.tracks.find((t) => t.id === id) || { name: id }).name;
  const ev = d ? d.event : null;
  const twist = ev ? TWIST_BY_ID[ev.twist] : null;
  const play = kit.button('evplay', 'Race the event', null, () => m.playEvent(), 'tr-small tr-go', { hidden: !ev, icon: 'play' });
  const looks = LOOK_ROWS.map(([kind, label]) => kit.selector('look:' + kind, label, {
    options: () => { const o = m.lookOptions(kind).options; return o.length ? o : [{ value: '-', label: 'Locked' }]; },
    get: () => (d && d.look ? d.look[kind] : null),
    set: (v) => { if (v !== '-') m.setLook(kind, v); },
    hidden: !d,
  }));
  const back = kit.button('back', 'Back', null, () => m.backs.career(), 'tr-small');
  const tab = tabsItem(m, kit);
  const items = [tab, play, ...looks, back];
  useItems(m, items);
  const at = (id) => items.findIndex((x) => x.id === id);

  const lv = d ? d.level : null;
  const upcoming = lv ? unlocksBetween(lv.level, 50).slice(0, 3) : [];
  const nextUnlock = upcoming[0] || null;
  const KIND_NAME = { trail: 'boost trail', flame: 'boost flame', horn: 'horn', frame: 'nameplate', gold: '' };
  const tier = d && d.ranked.tier ? RANK_TIERS.find((t) => t.id === d.ranked.tier) : null;
  const seasonNext = d && d.season.next;
  const evMine = cr.ev && cr.ev.entries ? cr.ev.entries.find((x) => x.you) || cr.ev.me : null;
  return (
    <div className="tr-screen on tr-career">
      <div className="tr-head tr-cr-head">
        <BackBtn onBack={m.back} /><h2>Career</h2>
        {lv ? <span className="tr-chip o">Level {lv.level}</span> : null}
        <Tabs m={m} it={tab} i={0} />
      </div>
      {!d ? (
        <div className="tr-card tr-cr-wait">{cr.err || (cr.loading ? 'Loading your career…' : '')}</div>
      ) : (
        <div className="tr-cr-grid">
          <section className="tr-cr-card tr-cr-level">
            <h3><MenuIcon name="career" /><span>Driver level</span></h3>
            <div className="tr-cr-lv">
              <b className="tr-cr-num">{lv.level}</b>
              <span>
                <small>{lv.max ? 'Top level' : `${lv.into.toLocaleString()} / ${lv.need.toLocaleString()} XP`}</small>
                <Bar value={lv.into} max={lv.need} />
                <small className="tr-cr-dim">{nextUnlock ? `Next: ${nextUnlock.name} ${KIND_NAME[nextUnlock.kind]} at level ${nextUnlock.level}` : 'Everything unlocked'}</small>
              </span>
            </div>
            {upcoming.length ? (
              <ul className="tr-cr-list tr-cr-extra">
                {upcoming.map((c) => (
                  <li key={c.id} style={c.color != null ? /** @type {any} */ ({ '--lc': hexCss(c.color) }) : undefined}>
                    <i>{c.level}</i><span>{c.name}</span><small>{c.kind === 'gold' ? 'Ultimate banner' : KIND_NAME[c.kind]}</small>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="tr-cr-note">XP from every race: more for a better place. Multiplayer races pay the most.</p>
          </section>

          <section className="tr-cr-card tr-cr-today">
            <h3><MenuIcon name="today" /><span>Today</span><em>New in {timeLeft(nextDay())}</em></h3>
            <ul className="tr-cr-ch">
              {d.today.challenges.map((c) => (
                <li key={c.id} className={c.done ? 'done' : ''}>
                  <span><b>{c.text}</b><small>{c.done ? 'Done' : `${c.progress} / ${c.goal}`} · +{c.xp} XP · +{c.drops} drops</small></span>
                  <Bar value={c.progress} max={c.goal} cls={c.done ? 'done' : ''} />
                </li>
              ))}
            </ul>
            <div className="tr-cr-streak" title={`A challenge every day: day ${STREAK_DAYS} pays a bonus`}>
              <small>Streak</small>
              <span className="tr-cr-dots">
                {Array.from({ length: STREAK_DAYS }, (_, i) => {
                  const n = d.today.streak % STREAK_DAYS || (d.today.streak > 0 && d.today.streakDone ? STREAK_DAYS : 0);
                  return <i key={i} className={cx(i < n && 'on', i === STREAK_DAYS - 1 && 'gift')} />;
                })}
              </span>
              <b>{d.today.streak} {d.today.streak === 1 ? 'day' : 'days'}</b>
            </div>
          </section>

          <section className="tr-cr-card tr-cr-event">
            <h3><MenuIcon name="event" /><span>Weekly event</span><em>Ends in {timeLeft(ev.end)}</em></h3>
            <div className="tr-cr-evtitle"><b>{trackName(ev.trackId)}</b>{twist ? <span className="tr-cr-twist"><small>{twist.name}</small>{twist.text}</span> : null}</div>
            <div className="tr-cr-evme">
              <span><small>Your points</small><b>{ev.points}</b></span>
              <span><small>Races counted</small><b>{Math.min(ev.races, EVENT_BEST)} / {EVENT_BEST}</b></span>
              <span><small>Your place</small><b>{evMine ? '#' + evMine.rank : '–'}</b></span>
            </div>
            <ol className="tr-cr-board">
              {(cr.ev && cr.ev.entries ? cr.ev.entries.slice(0, 3) : []).map((x) => <li key={x.rank + x.name} className={x.you ? 'you' : ''}><i>{x.rank}</i><span>{x.name}</span><b>{x.points}</b></li>)}
              {cr.ev && cr.ev.entries && !cr.ev.entries.length ? <li className="empty">Nobody has raced it yet. Be first.</li> : null}
            </ol>
            <Item it={play} i={at('evplay')} nav={m.nav} />
          </section>

          <section className="tr-cr-card tr-cr-season">
            <h3><MenuIcon name="season" /><span>Season {d.season.n}</span><em>Ends in {timeLeft(d.season.end)}</em></h3>
            <div className="tr-cr-lv">
              <b className="tr-cr-num sm">{d.season.tier}</b>
              <span>
                <small>{d.season.tier >= d.season.tiers ? 'Every tier reached' : `Tier ${d.season.tier + 1}: ${d.season.xp % SEASON_TIER_XP} / ${SEASON_TIER_XP} XP`}</small>
                <Bar value={d.season.tier >= d.season.tiers ? 1 : d.season.xp % SEASON_TIER_XP} max={d.season.tier >= d.season.tiers ? 1 : SEASON_TIER_XP} cls="season" />
                <small className="tr-cr-dim">{seasonNext ? 'Next: ' + seasonNext.name : ''}</small>
              </span>
            </div>
            <ul className="tr-cr-list tr-cr-extra">
              {[10, 20, 30].map((t) => {
                const r = seasonReward(t);
                return <li key={t} className={d.season.tier >= t ? 'got' : ''}><i>{t}</i><span>{r.name}</span><small>{d.season.tier >= t ? 'Yours' : 'Tier ' + t}</small></li>;
              })}
            </ul>
            <div className="tr-cr-tiers" aria-hidden="true">
              {Array.from({ length: d.season.tiers }, (_, i) => <i key={i} className={cx(i < d.season.tier && 'on', (i + 1) % 10 === 0 && 'big')} />)}
            </div>
          </section>

          <section className="tr-cr-card tr-cr-ranked" style={tier ? /** @type {any} */ ({ '--rc': hexCss(tier.color) }) : undefined}>
            <h3><MenuIcon name="ranked" /><span>Ranked</span><em>Season {d.ranked.season}</em></h3>
            <div className="tr-cr-rank">
              <span className={cx('tr-cr-shield', !tier && 'none')}><MenuIcon name="ranked" /></span>
              <span>
                <b>{tier ? tier.name : 'Unranked'}</b>
                <small>{d.ranked.placementsLeft > 0 ? `${d.ranked.placementsLeft} placement ${d.ranked.placementsLeft === 1 ? 'race' : 'races'} left` : `${d.ranked.rating} rating · best ${d.ranked.peak}`}</small>
              </span>
            </div>
            <div className="tr-cr-ladder tr-cr-extra" aria-hidden="true">
              {RANK_TIERS.map((t) => <span key={t.id} className={tier && tier.id === t.id ? 'on' : ''} style={/** @type {any} */ ({ '--tc': hexCss(t.color) })}><b>{t.name}</b><small>{t.min || ''}</small></span>)}
            </div>
            <ol className="tr-cr-board">
              {(cr.top || []).slice(0, 3).map((x) => <li key={x.rank + x.name} className={x.you ? 'you' : ''}><i>{x.rank}</i><span>{x.name}</span><b>{x.rating}</b></li>)}
              {cr.top && !cr.top.length ? <li className="empty">No one has finished placements yet.</li> : null}
            </ol>
            <p className="tr-cr-note">Play Ranked from Multiplayer. Ratings move only in races with other people.</p>
          </section>

          <section className="tr-cr-card tr-cr-look">
            <h3><MenuIcon name="look" /><span>Your look</span></h3>
            <div className="tr-rows">
              {looks.map((it) => {
                const kind = it.id.slice(5);
                const nx = m.lookOptions(kind).next;
                const col = d.look && COSMETIC_BY_ID[d.look[kind]] ? hexCss(COSMETIC_BY_ID[d.look[kind]].color) : null;
                return (
                  <div className="tr-cr-lookrow" key={it.id} style={col ? /** @type {any} */ ({ '--lc': col }) : undefined} title={nx ? `${nx.name}: level ${nx.level}` : undefined}>
                    <Item it={it} i={at(it.id)} nav={m.nav} />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
      <div className="tr-cr-foot">
        <div className={cx('tr-mp-msg', cr.msg && cr.msgErr && 'err')} role="status">{cr.msg}</div>
        <Item it={back} i={at('back')} nav={m.nav} />
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Change'], [['ENTER'], 'Race'], [['ESC'], 'Back']]} />
    </div>
  );
}
