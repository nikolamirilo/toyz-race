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
  const items = [carRow, ...rows, back];
  useItems(m, items);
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
    const poor = online.drops != null && online.drops < s.price;
    const asking = gg.confirm === s.slot + ':' + s.id;
    return (
      <button type="button" className={cx('tr-gg-tag buy', poor && 'off', asking && 'ask', gg.busy && 'busy')} onClick={press(row, i)} title={poor ? 'Not enough oil drops' : 'Buy'}>
        {asking ? 'Confirm' : 'Buy'}<DropIcon />{s.price}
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
        <div className="tr-rows tr-gg-rows">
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
        <div className="tr-pf-foot"><Item it={back} i={items.length - 1} nav={m.nav} /></div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Try on'], [['ENTER'], 'Buy / fit · or tap the price'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ match history
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export function Matches({ m, kit }) {
  const { mh, tracks, cars } = m;
  const trackName = (id) => (tracks.find((t) => t.id === id) || { name: id }).name;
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
// One screen for choosing the name (first start, or before the leaderboards and multiplayer) and for changing it.
export function Profile({ m, kit }) {
  const { pf, online } = m;
  if (pf.link) return <LinkProfile m={m} kit={kit} />;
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
  const device = kit.button('device', pf.shown ? 'Hide the link' : 'Use on another device', null, m.showDeviceLink, 'tr-small', { hidden: !profile });
  const back = kit.button('back', 'Back', null, () => m.backs.profile(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.profile(); };
  del.right = later.right = device.right = () => { m.nav.focus(m.nav.indexOf('back')); return true; };
  back.left = () => {
    const to = online.profile ? 'delete' : m.canSkipName() ? 'later' : '';
    if (!to) return false;
    m.nav.focus(m.nav.indexOf(to));
    return true;
  };
  const items = [name, save, del, later, device, back];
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
              ? <>This is your name on the leaderboards and in multiplayer. No other player can have it. It is saved on this device: keep the link from "Use on another device" to get it back if the browser's site data is cleared.</>
              : <>This is your name on the leaderboards and in multiplayer. Each name can be taken once, and you can change it later in Options. No email, no password: it is saved on this device.</>}
            {skip ? <> If the server can't be reached, you can play now and choose a name later.</> : null}
          </div>
          <div className="tr-pf-foot">
            {profile ? <Item it={del} i={2} nav={m.nav} /> : null}
            {skip ? <Item it={later} i={3} nav={m.nav} /> : null}
            {profile ? <Item it={device} i={4} nav={m.nav} /> : null}
            <Item it={back} i={5} nav={m.nav} />
          </div>
          {pf.shown ? <input className="tr-input tr-pf-link" readOnly value={pf.shown} onFocus={(e) => e.target.select()} onClick={(e) => { e.stopPropagation(); /** @type {HTMLInputElement} */ (e.target).select(); try { navigator.clipboard.writeText(pf.shown); } catch (err) { /* select is enough */ } }} /> : null}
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
