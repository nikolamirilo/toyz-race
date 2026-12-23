// Menu screens. State and actions live in the menu model (menuModel.js); each screen builds its focus-list
// descriptors on render and hands them to the shared Nav from a layout effect.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fmtTime, isTouch } from '../util.js';
import { MULTIPLAYER, ONLINE, APP_VERSION } from '../../flags.js';
import { MIRROR_SUFFIX } from '../../tracks/rules.js';
import { CONDITION_CHOICES } from '../../core/weather.js';
import { DIFFICULTIES, MODE_LABEL, MODE_ROWS, MAX_SEATS, QUICK_CARS, MAX_LINKS, MIN_LAPS, MAX_LAPS, MAX_OPPONENTS, MP_BATTLE_I, MP_CUP_I, range, isOffline } from './menuModel.js';
import { powerIconSvg } from '../gameIcons.js';
import { itemArtSvg } from '../itemArt.js';
import { Item, Hints, Logo, CarSvg, Stars, BackBtn, Lock, Medal, MEDAL_RANK } from './items.jsx';
import { pwaStore, applyUpdate, checkForUpdates } from '../../pwa/register.js';
import { Boards, Profile, Garage, Matches, Friends, Career, DropIcon } from './Online.jsx';
import { MenuIcon } from './icons.jsx';
import { Trophies, Collection, Rivals, Crew, Cup, Notice } from './Extras.jsx';

const CLASS_CHIP = { Rookie: '', Amateur: 'y', Pro: 'p' };
const STAT_ROWS = [
  ['speed', 'Speed'],
  ['accel', 'Accel'],
  ['grip', 'Grip'],
  ['weight', 'Weight'],
];
const cx = (...a) => a.filter(Boolean).join(' ');

/** Hand the current descriptors to the menu's Nav after every render. */
function useItems(m, items) {
  useLayoutEffect(() => {
    m.nav.setItems(items);
  });
}

/** Screen shell: a fresh element per go(), so the CSS intro animation replays like before. */
function Screen({ name, cls, children }) {
  return <div className={cx('tr-screen on', 'tr-' + name, cls)}>{children}</div>;
}

// ================================================================ title
function Title({ m }) {
  useItems(m, []);
  return (
    <div className="tr-screen on tr-title">
      <div className="tr-title-in" onClick={() => { m.sound('ui-select'); m.start(); }}>
        <Logo />
        <div className="tr-tagline">Pocket-size racers<i>◆</i>Full-size mayhem</div>
        <div className="tr-press tr-if-keys">Press <i className="tr-key">ENTER</i> to start</div>
        <div className="tr-press tr-if-touch">Tap to start</div>
      </div>
      <div className="tr-foot">Toy-scale arcade racing<span className="tr-ver"> · v{APP_VERSION}</span></div>
    </div>
  );
}

/** True when names come from the server (an online build on a server that keeps them): no free-text name field then. */
const onlineNames = (m) => !!(ONLINE && m.online && m.online.state !== 'disabled');

// ================================================================ main
/** Position of `el` inside `root`, from offsets: unaffected by the stage rotation on phones held upright. */
function boxIn(el, root) {
  let x = 0, y = 0;
  for (let e = el; e && e !== root; e = /** @type {HTMLElement} */ (e.offsetParent)) { x += e.offsetLeft; y += e.offsetTop; }
  return { l: x, t: y, r: x + el.offsetWidth, b: y + el.offsetHeight, cx: x + el.offsetWidth / 2, cy: y + el.offsetHeight / 2 };
}

/** Gap between the ranges [a1,a2] and [b1,b2]; 0 when they overlap. */
const rangeGap = (a1, a2, b1, b2) => Math.max(0, b1 - a2, a1 - b2);

/** The main menu: a hub of tiles, Single Race the big one; the arrow keys move around the grid. */
function Main({ m, kit }) {
  const offline = isOffline();
  const hub = useRef(null);
  const offNote = 'Offline · needs a network connection';
  const hero = kit.button('race', 'Single Race', 'Pick a track, beat the pack', () => m.pickMode('race'), null, { icon: 'race' });
  const modes = [
    kit.button('champ', 'Championship', m.tracks.length + ' tracks · points 10-8-6-5-4-3-2-1', () => m.pickMode('championship'), null, { icon: 'champ' }),
    kit.button('elim', 'Elimination', 'Last place is knocked out on a timer', () => m.pickMode('elimination'), null, { icon: 'elim' }),
    m.arenas.length ? kit.button('battle', 'Battery Battle', 'Knock batteries off · last car running wins', () => m.pickMode('battle'), null, { icon: 'battle' }) : null,
    kit.button('tt', 'Time Trial', 'Just you and the clock · medals', () => m.pickMode('timetrial'), null, { icon: 'tt' }),
    // Multiplayer needs the relay server: while offline it stays visible but cannot be selected.
    MULTIPLAYER && kit.button('mp', 'Multiplayer', offline ? offNote : 'Host or join a room · up to 8', m.openMp, null, { off: offline, skip: isOffline, icon: 'mp' }),
  ].filter(Boolean);
  const wide = [
    // The garage and the boards are on the server: like multiplayer, visible but not selectable while offline.
    onlineNames(m) && kit.button('garage', 'Garage', offline ? offNote : 'Parts, paint and powers', () => m.openGarage(), null, { off: offline, skip: isOffline, icon: 'garage' }),
    ONLINE && m.online && kit.button('boards', 'Leaderboards', offline ? offNote : 'Fastest laps · race their ghosts', () => m.openBoards(), null, { off: offline, skip: isOffline, icon: 'boards' }),
  ].filter(Boolean);
  const small = [
    // the career (levels, challenges, the event, ranked) is on the server: like the garage
    onlineNames(m) && kit.button('career', 'Career', offline ? offNote : 'Level, challenges, event', () => m.openCareer('main'), null, { off: offline, skip: isOffline, icon: 'career' }),
    kit.button('options', 'Options', 'Sound, graphics, driver', () => m.openOptions('main'), null, { icon: 'options' }),
    kit.button('controls', 'Controls', 'Keys and pickups', () => m.openControls('main'), null, { icon: 'controls' }),
  ].filter(Boolean);
  // what the game has to tell (a ghost challenge, welcome back, a crew invite, the cup): one at a time, above the tiles
  const notes = ONLINE && m.notices ? m.notices() : [];
  const note = notes[0] || null;
  const noteAct = note && note.action ? kit.button('note-act', note.label || 'Open', null, note.action, 'tr-small tr-go') : null;
  const noteClose = note ? kit.button('note-close', note.action ? 'Later' : 'OK', null, note.close, 'tr-small') : null;
  const items = [hero, ...modes, ...wide, ...small, ...(noteAct ? [noteAct] : []), ...(noteClose ? [noteClose] : [])];

  // Arrow keys: the nearest usable tile in that direction, by distance along the arrow plus three times the sideways
  // gap. Nothing that way: stay put.
  const step = (dir) => () => {
    const root = hub.current;
    const cur = root && root.querySelector('[data-nav="' + m.nav.index + '"]');
    if (!cur) return false;
    const a = boxIn(cur, root);
    let best = -1, bestScore = Infinity;
    root.querySelectorAll('[data-nav]').forEach((el) => {
      const i = +el.getAttribute('data-nav');
      if (i === m.nav.index || !m.nav.usable(items[i])) return;
      const b = boxIn(el, root);
      let along, side, drift;
      if (dir === 'left' || dir === 'right') {
        along = dir === 'right' ? b.l - a.r : a.l - b.r;
        side = rangeGap(a.t, a.b, b.t, b.b);
        drift = Math.abs(b.cy - a.cy);
      } else {
        along = dir === 'down' ? b.t - a.b : a.t - b.b;
        side = rangeGap(a.l, a.r, b.l, b.r);
        drift = Math.abs(b.cx - a.cx);
      }
      if (along < -2) return;
      const score = Math.max(0, along) + side * 3 + drift * 0.05;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0) m.nav.focus(best);
    return true;
  };
  for (const it of items) Object.assign(it, { up: step('up'), down: step('down'), left: step('left'), right: step('right') });
  useItems(m, items);

  const at = (it) => items.indexOf(it);
  const off = note ? 1 : 0; // the notice takes the grid's first row
  // the mode tiles fill two rows beside the hero: two columns of them, three when there are more than four
  // (the last one takes what is left of its row)
  const cols = modes.length > 4 ? 3 : 2;
  const modeStyle = (k) => {
    const last = k === modes.length - 1 && modes.length % cols !== 0;
    return { gridRow: 1 + off + Math.floor(k / cols), gridColumn: last ? `${2 + (k % cols)} / ${2 + cols}` : 2 + (k % cols) };
  };
  return (
    <Screen name="main" cls="tr-hubscr">
      <div className="tr-wordmark" role="img" aria-label="Toyz Race">TOYZ <span>RACE</span></div>
      <div className={cx('tr-hub', note && 'noted', cols === 3 && 'three')} ref={hub}>
        {note ? <Notice n={note} more={notes.length - 1} act={noteAct} close={noteClose} items={items} nav={m.nav} /> : null}
        <HubTile it={hero} i={at(hero)} nav={m.nav} cls="tr-tile-hero" style={{ gridRow: `${1 + off} / ${3 + off}`, gridColumn: 1 }}>
          <img className="tr-tile-pic" src="modes/race.webp" alt="" draggable={false} decoding="async" />
          <span className="tr-tile-shade" />
          <div className="tr-tile-bar">
            <small>Quick play</small>
            <b>{hero.label}</b>
            <span className="tr-tile-s">{hero.sub}</span>
            <span className="tr-tile-play"><MenuIcon name="play" />Play</span>
          </div>
        </HubTile>
        {modes.map((it, k) => <HubTile key={it.id} it={it} i={at(it)} nav={m.nav} cls="tr-tile-mode" style={modeStyle(k)} />)}
        <div className={cx('tr-hub-low', !wide.length && 'solo')}>
          {wide.map((it) => <HubTile key={it.id} it={it} i={at(it)} nav={m.nav} cls={cx('tr-tile-wide', wide.length === 1 && 'span')} />)}
          <div className={cx('tr-hub-small', small.length > 2 && 'three')}>
            {small.map((it) => <HubTile key={it.id} it={it} i={at(it)} nav={m.nav} cls="tr-tile-small" />)}
          </div>
        </div>
      </div>
      <Hints list={[[['↑', '↓', '←', '→'], 'Move'], [['ENTER'], 'Open'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

/** Tiles with a picture: staged photos from the game itself, made by `npm run mode-art` (scripts/mode-art/). */
const TILE_ART = new Set(['champ', 'elim', 'battle', 'tt', 'mp', 'garage', 'boards']);

/** One hub tile: picture, icon, label and line of detail, or custom children (the hero). */
function HubTile({ it, i, nav, cls, style = undefined, children = null }) {
  const b = nav.bind(it, i);
  const art = !children && TILE_ART.has(it.id) ? 'modes/' + it.id + '.webp' : null;
  return (
    <div className={cx('tr-tile', cls, art && 'tr-has-pic', it.off && 'tr-off', b.focused && 'tr-focus')} data-nav={i} style={style}
      role="button" aria-label={it.label} onMouseEnter={b.onMouseEnter} onClick={b.onClick}>
      {art ? <><img className="tr-tile-pic" src={art} alt="" draggable={false} decoding="async" /><span className="tr-tile-shade" /></> : null}
      {children || (
        <>
          <span className="tr-tile-ic"><MenuIcon name={it.icon} /></span>
          <span className="tr-tile-t"><b>{it.label}</b><span className="tr-tile-s">{it.sub}</span></span>
        </>
      )}
    </div>
  );
}

// ================================================================ car select
function CarSelect({ m, kit }) {
  const { cars, sel, mp } = m;
  // 4 columns on a desktop, 8 in the compact phone layout: read what the grid really shows
  const gridEl = useRef(null);
  const cols = () => {
    try {
      const n = gridEl.current ? getComputedStyle(gridEl.current).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
      return n > 0 ? n : 4;
    } catch (e) { return 4; }
  };
  const ci = m.carIndex();
  const car = cars[ci];
  // mastery per car (online builds with a profile): XP earned in that car, levels 1-5
  const mastery = (ONLINE && m.online && m.online.profile && m.online.careerInfo && m.online.careerInfo.mastery) || {};
  const p = mp.purpose;
  const champ = !p && sel.mode === 'championship';
  const locked = !!car && m.carLocked(car.id);
  const paints = m.paintsOf(car);
  const paintId = m.paintId();
  const pi = m.paintIndex();
  const hi = paints[pi] || null; // highlighted swatch (may be a locked one)
  const wornPaint = (c) => {
    if (p) return { color: c.color, accent: c.accent };
    const list = m.paintsOf(c);
    const id = m.paintId(c.id);
    const x = list.find((y) => y.id === id);
    return x && x.color ? x : { color: c.color, accent: c.accent };
  };
  const worn = (c) => wornPaint(c).color;
  const tileArt = (c) => {
    const wp = wornPaint(c);
    let url = null;
    try { url = typeof c.thumb === 'function' ? c.thumb(wp.color, wp.accent) : null; } catch (e) { url = null; }
    return url ? <img className="tr-carimg" src={url} alt="" draggable={false} /> : <CarSvg color={wp.color} />;
  };
  // stat bars sweep in from empty when the screen opens, then follow the highlight
  const [barsOn, setBarsOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setBarsOn(true), 40);
    return () => clearTimeout(t);
  }, []);

  const grid = {
    id: 'grid',
    left: () => { m.setCar(ci - 1); return true; },
    right: () => { m.setCar(ci + 1); return true; },
    up: () => { const n = cols(); if (ci - n < 0) return false; m.setCar(ci - n); return true; },
    down: () => { const n = cols(); if (ci + n >= cars.length) return false; m.setCar(ci + n); return true; },
    enter: m.confirmCar,
    click: () => {},
  };
  const diff = kit.selector('diff', 'Difficulty', {
    options: () => DIFFICULTIES,
    get: () => sel.difficulty,
    set: (v) => { sel.difficulty = v; m.store.saveSel(); },
    hidden: !champ,
    cls: 'tr-diff',
  });
  const opp = kit.selector('opp', 'Opponents', {
    options: () => range(1, MAX_OPPONENTS),
    get: () => sel.opponents,
    set: (v) => { sel.opponents = v; m.store.saveSel(); },
    hidden: !champ,
  });
  const paintRow = {
    id: 'paint',
    left: () => { m.setPaint(pi - 1); return true; },
    right: () => { m.setPaint(pi + 1); return true; },
    enter: m.confirmCar,
    click: () => {},
    // paints are a single-player thing for now: the network protocol only carries the car id
    skip: () => { const c = cars[m.carIndex()]; return !!mp.purpose || !c || m.carLocked(c.id) || m.paintsOf(c).length < 2; },
  };
  const goLabel = locked ? 'Locked' : p === 'host' ? 'Host game' : p === 'join' ? 'Join room ' + mp.code : p === 'lobby' ? 'Confirm car' : champ ? 'Start championship' : 'Next: choose track';
  const go = kit.button('go', goLabel, null, m.confirmCar, cx('tr-go', locked && 'tr-locked'));
  const items = [grid, paintRow, diff, opp, go];
  useItems(m, items);
  const gb = m.nav.bind(grid, 0);
  const pb = m.nav.bind(paintRow, 1);

  return (
    <Screen name="carsel" cls="tr-left">
      <div className="tr-side">
        <div className="tr-head">
          <BackBtn onBack={m.back} />
          <h2>Choose your car</h2>
          <span className="tr-chip o">{p ? 'Multiplayer' : MODE_LABEL[sel.mode]}</span>
        </div>
        <div ref={gridEl} className={cx('tr-cargrid', gb.focused && 'tr-focus')} onMouseEnter={gb.onMouseEnter} onClick={gb.onClick}>
          {cars.map((c, i) => (
            <div
              key={c.id}
              className={cx('tr-cartile', i === ci && 'sel', m.carLocked(c.id) && 'locked')}
              onClick={(e) => {
                e.stopPropagation();
                m.nav.focus(0, true);
                if (i === m.carIndex()) { m.sound('ui-select'); m.confirmCar(); } else m.setCar(i);
              }}
            >
              {tileArt(c)}
              <span>{c.name}</span>
              {m.carLocked(c.id) ? <em className="tr-tilelock"><Lock /></em> : mastery[c.id] && mastery[c.id].level > 1 ? <em className={cx('tr-mastery', mastery[c.id].max && 'max')} title={'Mastery ' + mastery[c.id].level}>{mastery[c.id].level}</em> : null}
            </div>
          ))}
        </div>
        {car ? (
          <div className={cx('tr-card tr-cardetail', locked && 'locked')}>
            <div className="tr-cd-top">
              <div className="tr-cd-name"><span className="tr-swatch" style={{ background: worn(car) }} />{car.name}</div>
              {!locked && mastery[car.id] ? (
                <span className="tr-cd-mastery" title="Mastery: XP earned in this car (levels 1 to 5)">
                  <small>Mastery {mastery[car.id].level}</small>
                  <span className="tr-cr-bar"><i style={{ width: (mastery[car.id].max ? 100 : Math.round((mastery[car.id].into / Math.max(1, mastery[car.id].need)) * 100)) + '%' }} /></span>
                </span>
              ) : null}
              <span className={'tr-chip ' + (CLASS_CHIP[car.class] || '')}>{car.class || ''}</span>
            </div>
            {locked
              ? <div className="tr-cd-lock" key={'l' + m.nudge}><Lock /><span><b>Locked</b> · {m.carHint(car.id)}</span></div>
              : <div className="tr-cd-tag">{car.tagline || ''}</div>}
            <div className="tr-stats">
              {STAT_ROWS.map(([k, l]) => {
                const v = Math.min(10, Math.max(0, (car.stats && car.stats[k]) || 0));
                return [
                  <label key={k + 'l'}>{l}</label>,
                  <div className="tr-bar" key={k + 'b'}><i style={/** @type {any} CSS custom property */ ({ width: (barsOn ? v * 10 : 0) + '%', '--bw': v > 0 ? 1000 / v + '%' : '100%' })} /></div>,
                  <b key={k + 'n'}>{v}</b>,
                ];
              })}
            </div>
            {car.power && car.power.name ? (
              <div className="tr-cd-power">
                <span className="tr-cd-pwic" dangerouslySetInnerHTML={{ __html: powerIconSvg(car.power.id) }} />
                <span className="tr-cd-pwt">
                  <small>Signature power<span className="tr-if-keys"> · <i className="tr-key">E</i></span></small>
                  <b>{car.power.name}</b>
                  <em>{car.power.description || ''}</em>
                </span>
              </div>
            ) : null}
            {paints.length > 1 && !locked && !p ? (
              <div className={cx('tr-paints', pb.focused && 'tr-focus')} onMouseEnter={pb.onMouseEnter} onClick={pb.onClick}>
                <label>Paint</label>
                <div className="tr-pswatches">
                  {paints.map((x, i) => (
                    <i
                      key={x.id}
                      className={cx('tr-paint', x.id === paintId && 'sel', i === pi && 'cur', x.unlocked === false && 'locked')}
                      style={/** @type {any} CSS custom properties */ ({ '--c': x.color || car.color, '--a': x.accent || x.color || car.color })}
                      title={x.name || ''}
                      onClick={(e) => { e.stopPropagation(); m.nav.focus(1, true); m.setPaint(i); }}
                    >{x.unlocked === false ? <Lock /> : null}</i>
                  ))}
                </div>
                {hi ? (
                  <span className={cx('tr-pname', hi.unlocked === false && 'locked')} key={hi.id + ':' + (hi.unlocked === false ? m.nudge : 0)}>
                    <b>{hi.name || ''}</b>{hi.unlocked === false ? <em>{hi.hint || 'Locked'}</em> : null}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="tr-bottom">
          <div className={cx('tr-rows tr-cells tr-pair', !champ && 'tr-empty')}><Item it={diff} i={2} nav={m.nav} /><Item it={opp} i={3} nav={m.nav} /></div>
          <div><Item it={go} i={4} nav={m.nav} /></div>
        </div>
      </div>
      <Hints list={[[['←', '↑', '↓', '→'], 'Choose'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

// ================================================================ track select
/**
 * One track at a time: arrows (or a swipe) step through them, the 3D flyover behind the menu is the preview. The pips
 * below jump straight to a track.
 */
function TrackPicker({ m, tracks, ti, gb }) {
  const t = tracks[ti];
  const touch = useRef(null);
  if (!t) return null;
  const go = (i) => (e) => { e.stopPropagation(); m.nav.focus(0, true); m.setTrack(i); };
  const isArena = m.arenas.includes(t); // a Battery battle arena: no lap medals, no difficulty
  const medal = m.progress && !isArena ? m.trackMedal(t.id).medal : null;
  return (
    <div
      className={cx('tr-trkpick', gb.focused && 'tr-focus')}
      onMouseEnter={gb.onMouseEnter}
      onClick={gb.onClick}
      onTouchStart={(e) => { const p = e.touches[0]; touch.current = p ? [p.clientX, p.clientY] : null; }}
      onTouchEnd={(e) => {
        const a = touch.current, p = e.changedTouches[0];
        touch.current = null;
        if (!a || !p) return;
        const dx = p.clientX - a[0], dy = p.clientY - a[1];
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { m.nav.focus(0, true); m.setTrack(ti + (dx < 0 ? 1 : -1)); }
      }}
    >
      <i className="tr-pick-arr l" role="button" aria-label={isArena ? 'Previous arena' : 'Previous track'} onClick={go(ti - 1)}>◀</i>
      <div className="tr-pick-mid" key={t.id}>
        <span className="tr-trknum">{ti + 1}</span>
        <span className="tr-pick-txt">
          <span className="tr-trkname">{t.name}</span>
          <span className="tr-pick-sub">{isArena ? null : <Stars n={t.difficulty} />}<span className="tr-pick-n">{ti + 1} / {tracks.length}</span></span>
        </span>
        {m.progress && !isArena ? <Medal kind={medal} /> : null}
      </div>
      <i className="tr-pick-arr r" role="button" aria-label={isArena ? 'Next arena' : 'Next track'} onClick={go(ti + 1)}>▶</i>
      <span className="tr-pick-dots">
        {tracks.map((tr, i) => <i key={tr.id} className={i === ti ? 'on' : ''} role="button" aria-label={tr.name} onClick={go(i)} />)}
      </span>
    </div>
  );
}

/** Little map of the track: the main loop and every alternate route (as on the race minimap), start marked. */
function TrackMap({ t, mirror = false }) {
  if (!t.outline) return null;
  const [sx, sy] = t.outlineStart || [0, 0];
  const alts = Array.isArray(t.outlineBranches) ? t.outlineBranches.filter((d) => typeof d === 'string' && d) : [];
  return (
    <svg className={cx('tr-td-map', mirror && 'mirror')} viewBox="0 0 100 100" aria-hidden="true" key={t.id}>
      {/* outlines of every road first, then the fills, so a route joins the loop without a seam */}
      {alts.map((d, i) => <path key={'bo' + i} d={d} className="bo" />)}
      <path d={t.outline} className="o" />
      {alts.map((d, i) => <path key={'bf' + i} d={d} className="bf" />)}
      <path d={t.outline} className="f" />
      <path d={t.outline} className="d" />
      <circle cx={sx} cy={sy} r="5" className="s" />
    </svg>
  );
}

function TrackSelect({ m, kit }) {
  const { sel, records } = m;
  const tracks = m.trackList();
  const ti = m.trackIndex();
  const t = tracks[ti];
  const mode = MODE_ROWS[sel.mode] ? sel.mode : 'race';
  const need = MODE_ROWS[mode];
  const laps = m.curLaps();
  const mirror = m.mirrorState();
  const arena = !!need.arena; // Battery battle: an arena, no laps, no records, no mirror
  const mOn = !arena && mirror.open && !!sel.mirror;
  const bid = t ? (mOn ? t.id + MIRROR_SUFFIX : t.id) : null;

  const grid = {
    id: 'grid',
    left: () => { m.setTrack(ti - 1); return true; },
    right: () => { m.setTrack(ti + 1); return true; },
    enter: m.startRace,
    click: () => {},
  };
  const rows = [
    kit.selector('laps', 'Laps', { options: () => range(MIN_LAPS, MAX_LAPS), get: m.curLaps, set: (v) => { sel.laps = v; m.store.saveSel(); }, hidden: !need.laps }),
    kit.selector('opp', 'Opponents', { options: () => range(1, MAX_OPPONENTS), get: () => sel.opponents, set: (v) => { sel.opponents = v; m.store.saveSel(); }, hidden: !need.opponents }),
    kit.selector('diff', 'Difficulty', { options: () => DIFFICULTIES, get: () => sel.difficulty, set: (v) => { sel.difficulty = v; m.store.saveSel(); }, hidden: !need.difficulty, cls: 'tr-diff' }),
    kit.selector('cond', 'Conditions', { options: () => CONDITION_CHOICES, get: () => sel.conditions || 'random', set: (v) => { sel.conditions = v; m.store.saveSel(); m.emitPreview(); }, hidden: arena }),
    // mirror mode: every turn goes the other way (own leaderboards); locked until driver level 10
    kit.selector('mirror', 'Mirror', {
      options: () => (mirror.open ? [{ value: false, label: 'Off' }, { value: true, label: 'On' }] : [{ value: false, label: 'Locked' }]),
      get: () => mirror.open && !!sel.mirror, set: (v) => { sel.mirror = !!v; m.store.saveSel(); }, cls: 'tr-mirror-row', hidden: arena,
    }),
  ];
  const go = kit.button('go', need.go, null, m.startRace, 'tr-go');
  const items = [grid, ...rows, go];
  useItems(m, items);
  const gb = m.nav.bind(grid, 0);
  const bl = t && !arena ? records.getBestLap(bid) : null;
  const br = t && !arena ? records.getBestRace(bid, laps) : null;
  const md = t && !arena ? m.trackMedal(bid) : { medal: null, targets: null, best: null };
  const feats = t && Array.isArray(t.features) ? t.features.filter((f) => typeof f === 'string' && f).slice(0, 6) : [];
  const fmtTarget = (v) => (v == null ? '—' : fmtTime(v));
  const note = mode === 'elimination' ? (sel.opponents + 1) + ' cars · every few seconds the car in last place is out'
    : arena ? (sel.opponents + 1) + ' cars, 3 batteries each. A hit knocks one loose: drive over it to take it. No batteries left and you are out. The last minute is sudden death.' : '';

  return (
    <Screen name="tracksel" cls="tr-left">
      <div className="tr-side">
        <div className="tr-head">
          <BackBtn onBack={m.back} />
          <h2>{arena ? 'Choose an arena' : 'Choose a track'}</h2>
          <span className="tr-chip o">{MODE_LABEL[mode]}</span>
        </div>
        <TrackPicker m={m} tracks={tracks} ti={ti} gb={gb} />
        {t ? (
          <div className="tr-card tr-trkdetail">
            <div className="tr-td-top">
              <TrackMap t={t} mirror={mOn} />
              <div className="tr-td-info">
                <div className="tr-td-desc">{t.description || ''}</div>
                {feats.length ? <div className="tr-td-feat">{feats.map((f) => <span className="tr-fchip" key={f}>{f}</span>)}</div> : null}
              </div>
            </div>
            <div className="tr-td-meta">
              {arena ? <div className="tr-meta"><small>Time limit</small><b>3:00</b></div> : null}
              {arena ? <div className="tr-meta"><small>Batteries</small><b>3 each, 5 at most</b></div> : null}
              {arena ? null : <div className="tr-meta"><small>Difficulty</small><b><Stars n={t.difficulty} /></b></div>}
              {arena ? null : <div className="tr-meta"><small>Length</small><b>{t.lengthLabel || '—'}</b></div>}
              {arena ? null : <div className="tr-meta"><small>Best lap</small><b className="rec">{bl != null ? fmtTime(bl) : '-:--.--'}</b></div>}
              {need.laps ? <div className="tr-meta"><small>{'Best race (' + laps + ' laps)'}</small><b className="rec">{br != null ? fmtTime(br) : '-:--.--'}</b></div> : null}
            </div>
            {md.targets ? (
              <div className="tr-td-targets">
                <small>Lap medals</small>
                {['gold', 'silver', 'bronze'].map((k) => (
                  <span className={cx('tr-target', (MEDAL_RANK[md.medal] || 0) >= MEDAL_RANK[k] && 'got')} key={k}><Medal kind={k} />{fmtTarget(md.targets[k])}</span>
                ))}
              </div>
            ) : null}
            {note ? <div className="tr-td-note">{note}</div> : null}
            {mOn ? <div className="tr-td-note">Mirror: every turn goes the other way. Mirror laps have their own records.</div> : null}
            {!mirror.open && mode !== 'championship' && !arena ? <div className="tr-td-note">{'Mirror tracks: ' + mirror.hint}</div> : null}
          </div>
        ) : null}
        <div className="tr-bottom">
          <div className="tr-rows tr-cells">{rows.map((it, k) => <Item key={it.id} it={it} i={k + 1} nav={m.nav} />)}</div>
          <div><Item it={go} i={4} nav={m.nav} /></div>
        </div>
      </div>
      <Hints list={[[['←', '→'], arena ? 'Change arena' : 'Change track'], [['↑', '↓'], 'Select'], [['ENTER'], 'Start'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

// ================================================================ options
/**
 * "Updates" row: an installed app has no reload button, so this is where the player looks for a new version and
 * switches to it. Only there when a service worker runs (production build on https / localhost).
 */
function updateRow(kit, pwa) {
  if (!pwa.supported) return null;
  const value = pwa.updateReady ? 'Update & restart'
    : pwa.downloading ? 'Downloading…'
      : pwa.checking ? 'Checking…'
        : pwa.lastCheck === 'latest' ? 'Up to date'
          : pwa.lastCheck === 'offline' ? 'Offline'
            : pwa.lastCheck === 'failed' ? 'Try again'
              : 'Check now';
  return kit.action('update', 'Updates', {
    sub: 'Version ' + APP_VERSION + (document.documentElement.dataset.renderer ? ' · ' + document.documentElement.dataset.renderer : ''),
    value,
    hot: pwa.updateReady,
    busy: !pwa.updateReady && (pwa.downloading || pwa.checking),
    cls: 'tr-update',
    act: () => {
      const now = pwaStore.get();
      if (now.updateReady) applyUpdate();
      else if (!now.downloading && !now.checking) checkForUpdates();
    },
  });
}

function Options({ m, kit, bump }) {
  const { settings, store } = m;
  const pg = m.progress;
  const touch = isTouch();
  const set = (key) => (v) => { settings[key] = v; m.emitSettings(); };
  const onOff = () => [{ value: false, label: 'Off' }, { value: true, label: 'On' }];
  const touchOnly = (it) => { it.skip = () => !isTouch(); return it; };
  const pwa = useSyncExternalStore(pwaStore.subscribe, pwaStore.get, pwaStore.get);
  const items = [
    kit.slider('master', 'Master volume', { get: () => settings.masterVolume, set: set('masterVolume') }),
    kit.slider('music', 'Music volume', { get: () => settings.musicVolume, set: set('musicVolume') }),
    kit.slider('sfx', 'Effects volume', { get: () => settings.sfxVolume, set: set('sfxVolume') }),
    kit.selector('quality', 'Graphics quality', {
      options: () => [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }],
      get: () => settings.quality,
      set: set('quality'),
    }),
    kit.selector('fps', 'Frame rate limit', {
      options: () => [{ value: 0, label: 'Off' }, { value: 120, label: '120' }, { value: 60, label: '60' }, { value: 30, label: '30' }],
      get: () => store.getSettings().frameRate,
      set: set('frameRate'),
    }),
    kit.selector('view', 'Camera view', {
      options: () => [{ value: 'close', label: 'Close' }, { value: 'medium', label: 'Medium' }, { value: 'far', label: 'Far' }],
      get: () => store.getSettings().cameraView,
      set: set('cameraView'),
    }),
    kit.selector('shake', 'Camera shake', { options: onOff, get: () => settings.cameraShake, set: set('cameraShake') }),
    kit.selector('motion', 'Speed effects', { options: onOff, get: () => store.getSettings().motionFx, set: (v) => set('motionFx')(!!v) }),
    kit.selector('ghost', 'Time trial ghost', { options: onOff, get: () => store.getSettings().ghost, set: (v) => set('ghost')(!!v) }),
    kit.selector('haptics', 'Vibration', { options: onOff, get: () => store.getSettings().haptics, set: (v) => set('haptics')(!!v) }),
    touchOnly(kit.selector('auto', 'Auto accelerate', { options: onOff, get: () => store.getSettings().autoGas, set: (v) => set('autoGas')(!!v), cls: 'tr-if-touch' })),
    // an online build has one name, unique on the server: it is set on its own screen, where the server can say if it is free
    onlineNames(m)
      ? kit.action('name', 'Driver name', { value: m.online.profile ? m.online.profile.name : 'Choose…', act: () => m.openProfile('options') })
      : kit.text('name', 'Driver name', { get: () => settings.playerName, set: m.setPlayerName }),
    pg && 'unlockAll' in pg ? kit.selector('unlock', 'Unlock all paints', { options: onOff, get: () => !!pg.unlockAll, set: (v) => { try { pg.unlockAll = !!v; } catch (e) { /* read-only */ } }, cls: 'tr-unlockall' }) : null,
    updateRow(kit, pwa),
  ].filter(Boolean);
  const back = kit.button('back', 'Back', null, () => m.backs.options(), 'tr-small');
  back.click = () => { m.sound('ui-back'); m.backs.options(); };
  useItems(m, [...items, back]);
  // two columns that read top to bottom (so Up / Down walks down a column)
  const shown = items.filter((it) => !it.hidden && (touch || it.cls !== 'tr-if-touch')).length;
  return (
    <Screen name="options" cls="tr-center">
      <div className="tr-mid">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Options</h2></div>
        <div className="tr-card"><div className="tr-rows" style={{ gridTemplateRows: 'repeat(' + Math.ceil(shown / 2) + ', auto)' }}>
          {items.map((it, i) => <Item key={it.id} it={it} i={i} nav={m.nav} sound={m.sound} bump={bump} />)}
        </div></div>
        {pg && pg.unlockAll ? <div className="tr-note">Every paint job is unlocked for this device. Medals and records are still earned the normal way.</div> : null}
        <div className="tr-foot-row"><Item it={back} i={items.length} nav={m.nav} /></div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Adjust'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

// ================================================================ controls
const K = ({ keys }) => (
  <span className="k">{keys.map((k, i) => (k === '/' ? <em key={i}>or</em> : <i className="tr-key" key={i}>{k}</i>))}</span>
);
const KEY_ROWS = [
  [['↑', '←', '↓', '→', '/', 'W', 'A', 'S', 'D'], 'Drive: accelerate, steer, brake / reverse'],
  [['SHIFT', '/', 'B'], 'Drift — hold it through a corner to charge a boost (blue, orange, pink)'],
  [['SHIFT'], 'In the air: hold Drift and steer for tricks, land straight for a boost'],
  [['SPACE', '/', 'X'], 'Use the item you are holding'],
  [['E', '/', 'F'], 'Signature power — when the style meter is full'],
  [['C'], 'Change camera'],
  [['R'], 'Reset car to the track'],
  [['ESC', '/', 'P'], 'Pause'],
  [['M'], 'Mute sound'],
  [null, 'Hold the gas just before GO for a rocket start; tuck in behind a rival to slipstream'],
];
const TOUCH_ROWS = [
  [['◀', '▶'], 'Steer — slide your left thumb; Options has buttons, slider or tilt steering'],
  [['GAS', 'BRAKE'], 'Accelerate, brake / reverse'],
  [['DRIFT'], 'Drift — hold it through a corner to charge a boost (blue, orange, pink)'],
  [['TRICK'], 'In the air the Drift button does tricks: hold it and steer, land straight'],
  [['ITEM'], 'Use the item you are holding (or tap the item slot)'],
  [['POWER'], 'Signature power — glows when the style meter is full'],
  [['❚❚', '/', '◉', '/', '↺'], 'Pause, change camera, reset car to the track'],
  [null, '“Auto accelerate” in Options drives for you; hold the gas just before GO for a rocket start'],
];

function Controls({ m, kit }) {
  const back = kit.button('back', 'Got it', null, () => m.backs.controls(), 'tr-small');
  const tut = kit.button('tutorial', 'Play the tutorial', null, () => m.playTutorial(), 'tr-small');
  // the two buttons sit side by side: left / right move between them as well as up / down
  back.right = () => { m.nav.move(1); return true; };
  tut.left = () => { m.nav.move(-1); return true; };
  useItems(m, [back, tut]);
  const keyRows = (rows) => rows.map(([k, t]) => [
    k ? <K key={t + 'k'} keys={k} /> : <span className="k" key={t + 'k'}><em>Tip</em></span>,
    <span key={t}>{t}</span>,
  ]);
  return (
    <Screen name="controls" cls="tr-center">
      <div className="tr-mid">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Controls</h2></div>
        <div className="tr-cols">
          <div className="tr-card"><h3>Driving</h3>
            <div className="tr-keys tr-if-keys">{keyRows(KEY_ROWS)}</div>
            <div className="tr-keys tr-if-touch">{keyRows(TOUCH_ROWS)}</div>
          </div>
          <div className="tr-card"><h3>Pickups<span>grab two of a kind for a level 2</span></h3><div className={cx('tr-items', (m.items || []).length > 9 && 'many')}>
            {(m.items || []).length ? m.items.map((it) => (
              <div className="tr-item" key={it.id || it.name}>
                {itemArtSvg(it.id) ? <span className="tr-item-ic" dangerouslySetInnerHTML={{ __html: itemArtSvg(it.id) }} /> : <span className="tr-item-ic">{it.icon || '?'}</span>}
                <span><b>{it.name}</b><small>{it.description || ''}</small></span>
              </div>
            )) : <small>Smash a crate to grab a random item.</small>}
          </div></div>
        </div>
        {MULTIPLAYER ? <div className="tr-note"><b>Multiplayer:</b> host a room and share the code or link; empty seats are bots.</div> : null}
        <div className="tr-foot-row"><Item it={back} i={0} nav={m.nav} /><Item it={tut} i={1} nav={m.nav} /></div>
      </div>
      <Hints list={[[['←', '→'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

// ================================================================ multiplayer: name / host / join
function Multiplayer({ m, kit }) {
  const { mp } = m;
  const name = onlineNames(m)
    ? kit.action('name', 'Driver name', { value: m.online.profile ? m.online.profile.name : 'Choose…', act: () => m.openProfile('mp') })
    : kit.text('name', 'Driver name', { get: () => m.settings.playerName, set: m.setPlayerName });
  const quickOn = m.hasQuick();
  const quick = kit.button('quick', 'Quick race', 'Race whoever is online now', () => m.mpToCar('quick'), 'tr-go', { hidden: !quickOn });
  const ranked = kit.button('ranked', 'Ranked', m.canRanked() ? 'Win to climb from Bronze to Champion' : 'Choose a driver name to race ranked', () => (m.canRanked() ? m.mpToCar('ranked') : m.openProfile('mp')), null, { hidden: !quickOn });
  const host = kit.button('host', 'Host a game', 'Open a room, share the code', () => m.mpToCar('host'));
  const code = kit.text('code', 'Room code', {
    get: () => mp.code,
    set: m.setCode,
    maxLength: 80, // room for a pasted join link; cleanCode() cuts it down to the 4 letters
    live: true,
    onSubmit: m.mpSubmitJoin,
    cls: 'tr-code',
    placeholder: '····',
    capitalize: 'characters',
    enterHint: 'go',
  });
  const join = kit.button('join', 'Join a game', 'Enter the code, pick a car', m.mpSubmitJoin);
  const back = kit.button('back', 'Back', null, () => m.backs.mp(), 'tr-small');
  const cancel = kit.button('cancel', 'Cancel', null, m.mpCancel, 'tr-small');
  const hist = kit.button('history', 'Match history', null, () => m.openMatches('mp'), 'tr-small', { hidden: !onlineNames(m) });
  const social = onlineNames(m) && !!m.openFriends;
  const friends = kit.button('friends', 'Friends', null, () => m.openFriends('mp'), 'tr-small', { hidden: !social });
  // the second row of public games: a Battery battle with whoever is online, and the weekend cup
  const battleOn = m.hasQuickBattle(), cupOn = m.hasCup();
  const cupInfo = cupOn && m.cupInfo ? m.cupInfo() : null;
  const battle = kit.button('qbattle', 'Quick battle', 'Battery battle in an arena', () => m.mpToCar('battle'), null, { hidden: !battleOn });
  const cup = kit.button('cup', 'Weekend cup', cupInfo && cupInfo.open ? 'On now · four races' : 'Saturday and Sunday', () => m.openCup('mp'), null, { hidden: !cupOn });
  if (quickOn && !mp.busy) {
    // two rows of two, then Host: the arrow keys follow what is on screen (the second row comes last in the list)
    const to = (id) => () => { m.nav.focus(m.nav.indexOf(id)); return true; };
    const row2 = battleOn || cupOn;
    quick.right = to('ranked'); ranked.left = to('quick');
    if (battleOn) { quick.down = to('qbattle'); battle.up = to('quick'); battle.down = to('host'); if (cupOn) battle.right = to('cup'); else ranked.down = to('qbattle'); }
    if (cupOn) { ranked.down = to('cup'); cup.up = to('ranked'); cup.down = to('host'); if (battleOn) cup.left = to('qbattle'); else quick.down = to('cup'); }
    if (row2) host.up = to(battleOn ? 'qbattle' : 'cup');
  }
  useItems(m, mp.busy ? [cancel] : [name, quick, ranked, host, code, join, back, hist, friends, battle, cup]);
  useLayoutEffect(() => {
    m.refs.codeInput = code.input.current;
    return () => { m.refs.codeInput = null; };
  });
  const msg = mp.msg ? (mp.msgErr ? '⚠ ' : '') + mp.msg : '';
  const mpNav = mp.busy ? { bind: () => ({ focused: false }) } : m.nav;
  return (
    <Screen name="mp" cls={cx('tr-left', mp.busy && 'busy')}>
      <div className="tr-side">
        <div className="tr-head"><BackBtn onBack={m.back} /><h2>Multiplayer</h2><span className="tr-chip o">Up to 8</span></div>
        <div className="tr-mp-form">
          <div className="tr-rows"><Item it={name} i={0} nav={mpNav} /></div>
          {quickOn ? <div className="tr-mp-quick"><Item it={quick} i={1} nav={mpNav} /><Item it={ranked} i={2} nav={mpNav} /></div> : null}
          {quickOn && (battleOn || cupOn) ? <div className={cx('tr-mp-quick two', !(battleOn && cupOn) && 'solo')}>{battleOn ? <Item it={battle} i={MP_BATTLE_I} nav={mpNav} /> : null}{cupOn ? <Item it={cup} i={MP_CUP_I} nav={mpNav} /> : null}</div> : null}
          {quickOn ? <div className="tr-mp-or"><span>or with friends</span></div> : null}
          <div><Item it={host} i={3} nav={mpNav} /></div>
          <div className="tr-mp-or"><span>or join a friend</span></div>
          <div className="tr-rows"><Item it={code} i={4} nav={mpNav} /></div>
          <div><Item it={join} i={5} nav={mpNav} /></div>
          <div className={cx('tr-mp-msg', mp.msg && mp.msgErr && 'err')} role="status">{msg}</div>
          <div className="tr-mp-foot"><Item it={back} i={6} nav={mpNav} />{onlineNames(m) ? <Item it={hist} i={7} nav={mpNav} /> : null}{social ? <Item it={friends} i={8} nav={mpNav} /> : null}</div>
        </div>
        <div className="tr-card tr-mp-busy">
          <div className="tr-spinner" />
          <div className="tr-mp-busyt"><b>Connecting…</b><small>{mp.busyText}</small></div>
          <div><Item it={cancel} i={0} nav={mp.busy ? m.nav : { bind: () => ({ focused: false }) }} /></div>
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </Screen>
  );
}

// ================================================================ multiplayer: lobby
function copyText(url, node, done) {
  const fallback = () => {
    // no async clipboard (plain-http LAN page, old browser): select the text so the user can copy it
    let ok = false;
    try {
      const r = document.createRange();
      r.selectNodeContents(node);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(r);
      ok = !!(document.execCommand && document.execCommand('copy'));
      if (ok) s.removeAllRanges();
    } catch { ok = false; }
    done(ok);
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => done(true), fallback);
    else fallback();
  } catch { fallback(); }
}

// ---- public rooms and the track vote (the lobby and the results screen share these)
/** re-render every `ms` while mounted: a countdown on screen */
export function useNow(ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
export const voteSub = (o, vote) => (o.votes ? o.votes + (o.votes === 1 ? ' vote' : ' votes') : 'No votes yet') + (vote.mine === o.id ? ' · yours' : '');
/** the seconds until a public room's race starts, or null */
export function startsIn(q, now) {
  return q && q.startsAt ? Math.max(0, Math.ceil((q.startsAt - now) / 1000)) : null;
}
const QUICK_LABEL = { casual: 'Quick race', ranked: 'Ranked', battle: 'Quick battle', cup: 'Weekend cup' };
function QuickBar({ q, humans }) {
  const now = useNow(250);
  const left = startsIn(q, now);
  return (
    <div className={cx('tr-quick-bar', q.mode === 'ranked' && 'ranked')}>
      <span className="tr-quick-mode">{QUICK_LABEL[q.mode] || QUICK_LABEL.casual}</span>
      <span className="tr-quick-seats">{humans + ' / ' + (q.seats || humans) + ' players · bots fill the rest'}</span>
      <b className={cx('tr-quick-t', left != null && left <= 5 && 'soon')}>{left == null ? 'Racing' : left === 0 ? 'Starting…' : 'Starts in ' + left + ' s'}</b>
    </div>
  );
}
export function VoteGo() {
  return <div className="tr-vote-go">Everybody voted · starting</div>;
}
const PLACE = ['', '1st', '2nd', '3rd'];
const placeOf = (n) => PLACE[n] || n + 'th';
/**
 * The weekend cup a public room plays: its tracks (raced / next), the table so far, and after the last race what the
 * cup won this player. `cup` is main.js cupUi(); `results`: under the results table, with the timer to the next race.
 */
export function CupCard({ cup, q, results = false }) {
  const now = useNow(250);
  const left = startsIn(q, now);
  const over = !cup.standings.length && !!cup.final; // between two cups: the table of the one that just ended
  const rows = over ? cup.final : cup.standings;
  const top = rows.slice(0, results ? 6 : 4);
  const me = rows.find((r) => r.you);
  if (me && !top.includes(me)) top.push(me);
  const note = over ? 'Final table' : rows.length ? 'After race ' + cup.race + ' of ' + cup.races + (results ? ' · next: ' + cup.next : '') : cup.races + ' races · ' + cup.laps + ' laps each';
  const won = over ? cup.won : null;
  const prize = won ? [won.trophy ? won.trophy + ' trophy' : null, won.xp > 0 ? '+' + won.xp + ' XP' : null, won.drops > 0 ? '+' + won.drops + ' oil drops' : null].filter(Boolean) : [];
  return (
    <div className={cx('tr-card tr-vote-card tr-cup-card', results && 'tr-res-vote')}>
      <h3>
        <span>{cup.name}<small>{note}</small></span>
        {results
          ? <span className={cx('tr-vote-t', left != null && left <= 5 && 'soon')}>{left == null ? '' : left ? (over ? 'New cup' : 'Race ' + (cup.race + 1)) + ' in ' + left + ' s' : 'Starting…'}</span>
          : <span>{'Race ' + (cup.race + 1) + ' of ' + cup.races}</span>}
      </h3>
      {results ? null : <div className="tr-cup-tracks">
        {cup.tracks.map((t, i) => (
          <span key={t.id + i} className={cx('tr-cup-trk', i < cup.race && 'done', i === cup.race && 'next')}><i>{i + 1}</i>{t.name}</span>
        ))}
      </div>}
      {top.length ? (
        <div className="tr-cup-rows">
          {top.map((r) => (
            <span key={r.place} className={cx('tr-cup-row', r.you && 'you', r.place <= 3 && 'p' + r.place)}><i>{r.place}</i><b>{r.name}</b><em>{r.points}</em></span>
          ))}
        </div>
      ) : <div className="tr-cup-note">Points for every race: 10, 8, 6, 5, 4, 3, 2, 1. Trophies for the top three.</div>}
      {won ? <div className={cx('tr-cup-won', won.trophy)}><b>{'You finished ' + placeOf(won.place)}</b>{prize.length ? <span>{prize.join(' · ')}</span> : null}</div> : null}
    </div>
  );
}

function Lobby({ m, kit }) {
  const { mp, cars, tracks } = m;
  const lb = mp.lobby;
  const st = lb.settings;
  const isHost = !!lb.isHost;
  const touch = isTouch();
  const [copied, setCopied] = useState(null); // { i, ok }
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(null), copied.ok ? 1500 : 4000);
    return () => clearTimeout(t);
  }, [copied]);
  const urls = lb.joinUrls.slice(0, MAX_LINKS);
  const copyLink = (i) => {
    const row = document.querySelectorAll('.tr-lb-link span')[i];
    if (!urls[i] || !row) return;
    copyText(urls[i], row, (ok) => setCopied({ i, ok }));
  };

  const link = {
    id: 'link',
    enter: () => copyLink(0),
    click: (e) => {
      const row = e && e.target && e.target.closest ? e.target.closest('.tr-lb-link') : null;
      const i = row ? Array.prototype.indexOf.call(row.parentNode.children, row) : 0;
      m.sound('ui-select');
      copyLink(Math.max(0, i));
    },
    skip: () => !mp.lobby.joinUrls.length,
  };
  // Battery battle: an arena in place of a track; no laps, weather or mirror (those rows keep their place, hidden)
  const battle = st.mode === 'battle' && m.arenas.length > 0;
  const hostRows = [
    // read the live settings (not this render's copy): a lobby update can replace the object between two clicks
    kit.selector('gmode', 'Mode', {
      options: () => [{ value: 'race', label: 'Race' }, { value: 'battle', label: 'Battery Battle' }],
      get: () => (mp.lobby.settings.mode === 'battle' ? 'battle' : 'race'), set: (v) => m.lobbyChange('mode', v), hidden: !m.arenas.length, wrap: true,
    }),
    battle
      ? kit.selector('track', 'Arena', { options: () => m.arenas.map((t) => ({ value: t.id, label: t.name })), get: () => mp.lobby.settings.arenaId, set: (v) => m.lobbyChange('arenaId', v), wrap: true })
      : kit.selector('track', 'Track', { options: () => tracks.map((t) => ({ value: t.id, label: t.name })), get: () => mp.lobby.settings.trackId, set: (v) => m.lobbyChange('trackId', v), wrap: true }),
    kit.selector('laps', 'Laps', { options: () => range(MIN_LAPS, MAX_LAPS), get: () => mp.lobby.settings.laps, set: (v) => m.lobbyChange('laps', v), hidden: battle }),
    kit.selector('diff', 'Difficulty', { options: () => DIFFICULTIES, get: () => mp.lobby.settings.difficulty, set: (v) => m.lobbyChange('difficulty', v) }),
    kit.selector('cond', 'Conditions', { options: () => CONDITION_CHOICES, get: () => mp.lobby.settings.conditions || 'random', set: (v) => m.lobbyChange('conditions', v), hidden: battle }),
    // mirror: the host's choice, for everybody in the room (only offered once the host has it unlocked)
    kit.selector('mirror', 'Mirror', {
      options: () => (m.mirrorState().open ? [{ value: false, label: 'Off' }, { value: true, label: 'On' }] : [{ value: false, label: 'Locked' }]),
      get: () => !!mp.lobby.settings.mirror, set: (v) => m.lobbyChange('mirror', !!v), hidden: battle,
    }),
    kit.selector('bots', 'Bots', {
      options: () => range(0, MAX_SEATS - 1).map((o) => ({ value: o.value, label: o.value ? 'Up to ' + o.value : 'None' })),
      get: () => mp.lobby.settings.bots,
      set: (v) => m.lobbyChange('bots', v),
    }),
  ];
  const pub = lb.quick || null; // a public room (Quick race / Ranked): the timer starts it, nobody owns the settings
  const cup = pub && pub.cup ? pub.cup : null; // the weekend cup: set tracks, no vote, a table over four races
  const vote = lb.vote && lb.vote.options && lb.vote.options.length ? lb.vote : null;
  const voteRows = vote ? vote.options.map((o, i) => kit.button('vote' + i, o.name, voteSub(o, vote), () => m.lobbyVote(o.id), cx('tr-vote', vote.mine === o.id && 'mine'))) : [];
  const start = kit.button('start', battle ? 'Start battle' : 'Start race', null, m.lobbyStart, 'tr-go');
  const car = kit.button('car', 'Change car', null, m.lobbyChangeCar, 'tr-small');
  const leave = kit.button('leave', 'Leave', null, m.lobbyLeave, 'tr-small');
  const social = onlineNames(m) && !!m.openFriends && !!m.online.profile;
  const invite = kit.button('invite', 'Invite friends', null, () => m.openFriends('lobby'), 'tr-small', { hidden: !social });
  // the small buttons sit side by side
  const foot = social ? [car, invite, leave] : [car, leave];
  foot.forEach((b, i) => {
    if (foot[i + 1]) b.right = () => { m.nav.focus(m.nav.indexOf(foot[i + 1].id)); return true; };
    if (foot[i - 1]) b.left = () => { m.nav.focus(m.nav.indexOf(foot[i - 1].id)); return true; };
  });
  const owner = isHost && !pub;
  const items = [link, ...voteRows, ...(owner ? [...hostRows, start] : []), ...foot];
  useItems(m, items);
  const at = (id) => items.findIndex((x) => x.id === id);
  const lbind = m.nav.bind(link, 0);

  // players: humans, then bots up to the bots setting, then open seats
  const humans = lb.players.slice(0, MAX_SEATS);
  // a public room's race always has QUICK_CARS cars: bots take the seats nobody sat in
  const bots = pub ? Math.max(0, QUICK_CARS - humans.length) : Math.max(0, Math.min(st.bots | 0, MAX_SEATS - humans.length));
  const total = humans.length + bots;
  const diffLabel = (DIFFICULTIES[st.difficulty] || DIFFICULTIES[1]).label;
  const shown = touch ? Math.min(urls.length, 1) : urls.length;
  const status = lb.status == null ? '' : String(lb.status);
  const trackName = ((battle ? m.arenas.find((x) => x.id === st.arenaId) : tracks.find((x) => x.id === st.trackId)) || {}).name || '—';
  const pubLabel = pub ? QUICK_LABEL[pub.mode] || QUICK_LABEL.casual : '';
  const seats = [];
  humans.forEach((p, i) => {
    const c = cars.find((x) => x.id === p.carId);
    const rec = !p.isYou && m.lobbyRecord ? m.lobbyRecord(p.pid) : null;
    seats.push(
      <div className={cx('tr-lb-p', p.isYou && 'you')} key={'h' + (p.id || i)}>
        <CarSvg color={c ? c.color : '#8892b8'} />
        <span className="tr-lb-pn"><b>{p.isHost ? <i className="tr-lb-crown" title="Host">♛</i> : null}{p.tag ? <i className="tr-lb-crew" title="Crew">{p.tag}</i> : null}<span>{p.name || 'Player'}</span></b><small>{c ? c.name : '—'}</small></span>
        {p.isYou ? <span className="tr-lb-tag">You</span> : rec ? <span className={cx('tr-lb-rec', rec.wins > rec.losses && 'up', rec.wins < rec.losses && 'down')} title="Your record against this driver">{rec.wins}–{rec.losses}</span> : null}
      </div>,
    );
  });
  for (let i = 0; i < bots; i++) seats.push(<div className="tr-lb-p bot" key={'b' + i}><span className="tr-lb-ic">⚙</span><span className="tr-lb-pn"><b><span>Bot</span></b><small>{diffLabel} AI</small></span></div>);
  for (let i = total; i < MAX_SEATS; i++) seats.push(<div className="tr-lb-p open" key={'o' + i}><span className="tr-lb-pn"><b><span>Open seat</span></b></span></div>);

  return (
    <Screen name="lobby" cls={cx('tr-left', owner && 'host', pub && 'pub')}>
      <div className="tr-side">
        <div className="tr-head">
          <h2>Lobby</h2>
          {pub ? <span className="tr-chip o">{pubLabel}</span>
            : <span className={'tr-chip ' + (isHost ? 'y' : '')}>{isHost ? 'Host' : 'Guest'}</span>}
          <span className="tr-lb-status" style={status ? undefined : { display: 'none' }}>{status}</span>
        </div>
        <div className="tr-lb-a">
          <div className="tr-card tr-lb-code">
            <div className="tr-lb-codebox"><small>Room code</small><b>{lb.code || '----'}</b></div>
            <div className="tr-lb-linkwrap">
              <small>{urls.length ? 'Join link' + (shown > 1 ? 's' : '') + (touch ? ' — tap to copy' : ' — click to copy') : 'Share the code with your friends'}</small>
              <div className={cx('tr-lb-links', lbind.focused && 'tr-focus')} onMouseEnter={lbind.onMouseEnter} onClick={lbind.onClick}>
                {urls.map((u, i) => {
                  const c = copied && copied.i === i;
                  return (
                    <div className={cx('tr-lb-link', c && 'copied')} role="button" title="Copy the join link" key={u}>
                      <span>{u.replace(/^https?:\/\//i, '')}</span>
                      <em>{c ? (copied.ok ? 'Copied!' : touch ? 'Selected' : 'Selected — press Ctrl/⌘+C') : 'Copy'}</em>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="tr-card tr-lb-players">
            {pub ? <QuickBar q={pub} humans={humans.length} /> : null}
            <h3><span>Starting grid</span><span>{humans.length + (humans.length === 1 ? ' player' : ' players') + (bots ? ' + ' + bots + (bots === 1 ? ' bot' : ' bots') : '') + ' · ' + total + (total === 1 ? ' car' : ' cars')}</span></h3>
            <div className="tr-lb-grid">{seats}</div>
          </div>
        </div>
        <div className={cx('tr-lb-b', pub && 'pub', owner && 'owner')}>
          {cup ? <CupCard cup={cup} q={pub} /> : null}
          {vote ? (
            <div className="tr-card tr-vote-card">
              <h3><span>{battle ? (pub ? 'Vote for the arena' : 'Next arena') : pub ? 'Vote for the track' : 'Next track'}</span><span>{vote.voters + ' / ' + vote.total + ' voted'}</span></h3>
              <div className="tr-vote-rows">{voteRows.map((it) => <Item key={it.id} it={it} i={at(it.id)} nav={m.nav} />)}</div>
              {vote.go ? <VoteGo /> : null}
            </div>
          ) : null}
          {owner ? <div className="tr-rows tr-cells">{hostRows.map((it) => <Item key={it.id} it={it} i={at(it.id)} nav={m.nav} />)}</div> : null}
          <div className="tr-card tr-lb-guest">
            <div className="tr-td-meta">
              {battle ? <div className="tr-meta"><small>Mode</small><b>Battery Battle</b></div> : null}
              <div className="tr-meta"><small>{battle ? 'Arena' : 'Track'}</small><b>{cup ? cup.next : pub && vote ? 'By vote' : trackName}</b></div>
              {battle ? null : <div className="tr-meta"><small>Laps</small><b>{String(cup ? cup.laps : st.laps)}</b></div>}
              {st.mirror && !pub && !battle ? <div className="tr-meta"><small>Mirror</small><b>On</b></div> : null}
              {!pub && !battle && st.conditions && st.conditions !== 'random' ? <div className="tr-meta"><small>Conditions</small><b>{(CONDITION_CHOICES.find((c) => c.value === st.conditions) || { label: '' }).label}</b></div> : null}
              <div className="tr-meta"><small>Difficulty</small><b>{diffLabel}</b></div>
              <div className="tr-meta"><small>Bots</small><b>{pub ? 'Fill to ' + QUICK_CARS : st.bots ? 'Up to ' + st.bots : 'None'}</b></div>
            </div>
            <div className="tr-lb-wait">{pub ? (pub.startsAt ? (battle ? 'The battle starts on its own' : 'The race starts on its own') : battle ? 'A battle is running' : 'A race is running') : 'Waiting for host'}<i>.</i><i>.</i><i>.</i></div>
          </div>
          {owner ? <div><Item it={start} i={at('start')} nav={m.nav} /></div> : null}
          <div className="tr-lb-foot">
            {foot.map((it) => <Item key={it.id} it={it} i={at(it.id)} nav={m.nav} />)}
          </div>
        </div>
      </div>
      <Hints list={[[['↑', '↓'], 'Select'], [['←', '→'], 'Adjust'], [['ENTER'], 'Confirm'], [['ESC'], 'Leave']]} />
    </Screen>
  );
}

// ================================================================ layer
const SCREENS = { title: Title, main: Main, car: CarSelect, track: TrackSelect, options: Options, controls: Controls, mp: Multiplayer, lobby: Lobby, ...(ONLINE ? { boards: Boards, profile: Profile, garage: Garage, matches: Matches, career: Career, trophies: Trophies, collection: Collection, ...(MULTIPLAYER ? { friends: Friends, rivals: Rivals, crew: Crew, cup: Cup } : null) } : null) };

/**
 * The player's oil drops, top right on every menu screen but the title (online builds with a name). It bumps and
 * shows the change when the balance moves (a purchase, drops earned in a race).
 */
function Wallet({ n }) {
  const prev = useRef(n);
  const [delta, setDelta] = useState(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = n;
    if (was == null || n == null || was === n) return;
    setDelta({ d: n - was, k: Date.now() });
    const t = setTimeout(() => setDelta(null), 1700);
    return () => clearTimeout(t);
  }, [n]);
  return (
    <div className={cx('tr-wallet', delta && 'bump')} key={delta ? delta.k : 0} title="Oil drops: spend them in the Garage" role="status" aria-label={(n == null ? 'unknown' : n) + ' oil drops'}>
      <DropIcon />
      <span><small>Oil drops</small><b>{n == null ? '–' : n.toLocaleString()}</b></span>
      {delta ? <em className={delta.d > 0 ? 'up' : 'down'}>{delta.d > 0 ? '+' + delta.d : delta.d}</em> : null}
    </div>
  );
}

/** Driver name and career stats, next to the wallet on the main menu. */
function StatsBar({ m }) {
  const sum = m.summary();
  // online builds: the driver level and its XP bar; a click opens the career
  const car = ONLINE && m.online && m.online.profile ? m.online.careerInfo : null;
  const lv = car ? car.level : null;
  const open = lv && m.openCareer ? () => { m.sound('ui-select'); m.openCareer('main'); } : undefined;
  return (
    <>
      <div className={cx('tr-pill tr-pill-driver', open && 'tap')} title={lv ? 'Career' : 'Driver'} onClick={open}>
        <span className="tr-pill-av" aria-hidden="true">{lv ? lv.level : (m.settings.playerName || 'P').trim().charAt(0).toUpperCase() || 'P'}</span>
        <span>
          <small>{lv ? 'Level ' + lv.level : 'Driver'}</small><b>{m.settings.playerName}</b>
          {lv && !lv.max ? <i className="tr-pill-xp"><i style={{ width: Math.round((lv.into / Math.max(1, lv.need)) * 100) + '%' }} /></i> : null}
        </span>
      </div>
      {sum ? (
        <div className="tr-pill tr-pill-stats">
          <span title="Medals"><Medal kind={sum.golds ? 'gold' : sum.medals ? 'silver' : null} /><span><small>Medals</small><b>{sum.medals || 0}</b></span></span>
          {sum.carsTotal ? <span title="Cars unlocked"><span><small>Cars</small><b>{sum.carsUnlocked}/{sum.carsTotal}</b></span></span> : null}
          <span title="Wins"><span><small>Wins</small><b>{sum.wins || 0}</b></span></span>
        </div>
      ) : null}
    </>
  );
}

export function Menu({ m, kit, bump }) {
  const S = m.visible ? SCREENS[m.current] : null;
  const show = m.visible && m.current !== 'title';
  const wallet = ONLINE && show && m.online && m.online.profile;
  const stats = show && m.current === 'main';
  return (
    <div className={cx('tr-layer tr-menu', m.visible && 'on')}>
      {S ? <S key={m.current + ':' + m.seq} m={m} kit={kit} bump={bump} /> : null}
      {wallet || stats ? (
        <div className={cx('tr-topbar', stats && 'main')}>
          {stats ? <StatsBar m={m} /> : null}
          {wallet ? <Wallet n={m.online.drops} /> : null}
        </div>
      ) : null}
    </div>
  );
}
