// Screens next to the career: the trophy shelf, the collection book, rivals, the crew, and the weekend cup. Also the
// tab strip they share with the career, and the notice bar of the main menu.
// State and actions are in extrasModel.js; the rules in src/online/extras.js.

import { useLayoutEffect, useRef } from 'react';
import { Item, Hints, BackBtn, CarSvg } from './items.jsx';
import { DropIcon } from './Drops.jsx';
import { Trophy } from './trophyArt.jsx';
import { MenuIcon } from './icons.jsx';
import { COLLECTION_STEPS, CREW, CUP_RACES, CUP_POINTS, CUP_XP, CUP_DROPS, CUP_LAPS } from '../../online/extras.js';

const cx = (...a) => a.filter(Boolean).join(' ');
const TIER_NAME = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

function useItems(m, items) {
  useLayoutEffect(() => {
    m.nav.setItems(items);
  });
}

const fmtDate = (iso) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
/** "3d 4h" / "5h 12m" / "12m" between now and `iso` */
const span = (iso, now = Date.now()) => {
  const ms = Math.abs(new Date(iso).getTime() - now);
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), mi = Math.floor((ms % 3600000) / 60000);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${mi}m` : `${Math.max(1, mi)}m`;
};
const ago = (iso) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (!(ms >= 0)) return '';
  const d = Math.floor(ms / 86400000);
  return d >= 1 ? (d === 1 ? 'yesterday' : d + ' days ago') : ms >= 3600000 ? Math.floor(ms / 3600000) + ' h ago' : 'just now';
};

// ---------------------------------------------------------------- navigation by position
function boxIn(el, root) {
  let x = 0, y = 0;
  for (let e = el; e && e !== root; e = /** @type {HTMLElement} */ (e.offsetParent)) { x += e.offsetLeft; y += e.offsetTop; }
  return { l: x, t: y, r: x + el.offsetWidth, b: y + el.offsetHeight, cx: x + el.offsetWidth / 2, cy: y + el.offsetHeight / 2 };
}
const rangeGap = (a1, a2, b1, b2) => Math.max(0, b1 - a2, a1 - b2);

/**
 * Arrow keys go to the nearest item in that direction, by where the items are on screen (as on the main menu). Items
 * that bring their own left / right (the tabs, selectors) keep them. The focused item is scrolled into view.
 */
function useGeo(m, items, root) {
  const step = (dir) => () => {
    const el0 = root.current;
    const cur = el0 && el0.querySelector('[data-nav="' + m.nav.index + '"]');
    if (!cur) return false;
    // (positions inside a scrolled list count from what is on screen)
    const off = (el) => { const sc = el.closest('.tr-scroll'); return sc ? sc.scrollTop : 0; };
    const a = boxIn(cur, el0);
    a.t -= off(cur); a.b -= off(cur); a.cy -= off(cur);
    let best = -1, bestScore = Infinity;
    el0.querySelectorAll('[data-nav]').forEach((el) => {
      const i = +el.getAttribute('data-nav');
      if (i === m.nav.index || !m.nav.usable(items[i])) return;
      const b = boxIn(el, el0);
      const o = off(el);
      b.t -= o; b.b -= o; b.cy -= o;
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
  for (const it of items) for (const d of ['up', 'down', 'left', 'right']) if (!it[d]) it[d] = step(d);
  useLayoutEffect(() => {
    const el = root.current && root.current.querySelector('[data-nav="' + m.nav.index + '"]');
    const sc = el && el.closest('.tr-scroll');
    if (!sc) return;
    const b = boxIn(el, sc);
    const pad = el.offsetHeight * 0.25;
    if (b.t - pad < sc.scrollTop) sc.scrollTop = Math.max(0, b.t - pad);
    else if (b.b + pad > sc.scrollTop + sc.clientHeight) sc.scrollTop = b.b + pad - sc.clientHeight;
  }, [m.nav.index, m.seq]);
}
/** an item at its place in the list, findable by position */
const At = ({ it, items, nav, cls = '' }) => {
  const i = items.indexOf(it);
  return i < 0 ? null : <span className={cx('tr-at', cls)} data-nav={i}><Item it={it} i={i} nav={nav} /></span>;
};

// ---------------------------------------------------------------- the tab strip
export function tabsItem(m, kit) {
  const it = kit.selector('tab', 'View', { options: m.careerTabs, get: () => m.current, set: (v) => m.openCareerTab(v), wrap: true });
  it.click = () => {};
  return it;
}
export function Tabs({ m, it, i }) {
  const b = m.nav.bind(it, i);
  return (
    <div className={cx('tr-tabs', b.focused && 'tr-focus')} data-nav={i} role="tablist" onMouseEnter={b.onMouseEnter}>
      {it.options().map((o) => (
        <button type="button" role="tab" aria-selected={o.value === m.current} key={o.value} className={cx('tr-tab', o.value === m.current && 'on')}
          onClick={(e) => { e.stopPropagation(); if (o.value !== m.current) { m.sound('ui-select'); m.openCareerTab(o.value); } }}>
          {o.label}{o.badge ? <i>{o.badge}</i> : null}
        </button>
      ))}
    </div>
  );
}

function Head({ m, title, chip, tab, i = 0 }) {
  return (
    <div className="tr-head tr-cr-head tr-ex-head">
      <BackBtn onBack={m.back} /><h2>{title}</h2>
      {chip ? <span className="tr-chip o">{chip}</span> : null}
      {tab ? <Tabs m={m} it={tab} i={i} /> : null}
    </div>
  );
}
function Foot({ m, back, items, children = null }) {
  const { ex } = m;
  return (
    <div className="tr-cr-foot">
      <div className={cx('tr-mp-msg', ex.msg && ex.msgErr && 'err')} role="status">{ex.msg || ex.err || children}</div>
      <At it={back} items={items} nav={m.nav} />
    </div>
  );
}
const Wait = ({ m }) => <div className="tr-card tr-cr-wait">{m.ex.err || (m.ex.loading ? 'Loading…' : '')}</div>;

// ================================================================ trophies
function TrophyTile({ t, it, i, nav }) {
  const b = nav.bind(it, i);
  return (
    <div className={cx('tr-tro-tile', t.earned && 'got', b.focused && 'tr-focus')} data-nav={i} role="button" aria-label={t.name + (t.earned ? '' : ' (not earned)')} title={t.name}
      onMouseEnter={b.onMouseEnter} onClick={b.onClick}>
      <Trophy shape={t.shape} tier={t.tier} locked={!t.earned} />
      {!t.earned && t.goal > 1 && t.have > 0 ? <span className="tr-tro-pip"><i style={{ width: Math.round((t.have / t.goal) * 100) + '%' }} /></span> : null}
    </div>
  );
}

/** The trophy shelf: every achievement as a toy trophy; the ones not earned yet are dark shapes. */
export function Trophies({ m, kit }) {
  const root = useRef(null);
  const x = m.online.extrasInfo;
  const list = m.trophies();
  const tab = tabsItem(m, kit);
  const tiles = list.map((t) => kit.button('t:' + t.id, t.name, null, () => {}));
  const back = kit.button('back', 'Back', null, () => m.backs.trophies(), 'tr-small');
  const items = [tab, ...tiles, back];
  useGeo(m, items, root);
  useItems(m, items);
  const k = m.nav.index - 1;
  // nothing picked: the next one to earn (the closest to its goal)
  const next = [...list].filter((t) => !t.earned).sort((a, b) => b.have / b.goal - a.have / a.goal)[0];
  const cur = k >= 0 && k < list.length ? list[k] : next || list[0];
  const got = m.trophyCount();
  return (
    <div className="tr-screen on tr-career tr-extras tr-trophies" ref={root}>
      <Head m={m} title="Trophies" chip={x ? got + ' / ' + list.length : null} tab={tab} />
      {!x ? <Wait m={m} /> : (
        <div className="tr-ex-body tr-tro">
          <div className="tr-card tr-tro-shelf tr-scroll">
            <div className="tr-tro-grid">
              {tiles.map((it, n) => <TrophyTile key={it.id} t={list[n]} it={it} i={n + 1} nav={m.nav} />)}
            </div>
          </div>
          <div className={cx('tr-card tr-tro-info', cur.earned && 'got')} key={cur.id}>
            <Trophy shape={cur.shape} tier={cur.tier} locked={!cur.earned} className="big" />
            <small className={'tr-tro-tier t-' + cur.tier}>{TIER_NAME[cur.tier]}{k < 0 || k >= list.length ? ' · up next' : ''}</small>
            <b>{cur.name}</b>
            <p>{cur.text}</p>
            {cur.earned ? (
              <span className="tr-tro-done"><i className="tr-rw-tick" />Earned{cur.at ? ' ' + fmtDate(cur.at) : ''}</span>
            ) : (
              <span className="tr-tro-prog">
                <span className="tr-cr-bar"><i style={{ width: Math.round((cur.have / cur.goal) * 100) + '%' }} /></span>
                <small>{cur.have.toLocaleString()} / {cur.goal.toLocaleString()}</small>
              </span>
            )}
            <span className="tr-tro-pay"><DropIcon />{cur.earned ? '' : '+'}{cur.drops} oil drops</span>
          </div>
        </div>
      )}
      <Foot m={m} back={back} items={items}>Trophies pay oil drops once, the moment you earn them.</Foot>
      <Hints list={[[['↑', '↓', '←', '→'], 'Look'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the collection book
const Swatch = ({ p, on }) => (
  <i className={cx('tr-col-sw', on && 'on')} title={p.name + (on ? '' : ' (not collected)')} style={/** @type {any} */ ({ '--c1': p.color, '--c2': p.accent })} />
);

/** The collection book: every car in every paint job the player finished a race with. */
export function Collection({ m, kit }) {
  const root = useRef(null);
  const x = m.online.extrasInfo;
  const have = new Set((x ? x.collection.have : []).map(([c, p]) => c + ':' + p));
  const total = x ? x.collection.total : 0;
  const pct = total ? Math.floor((have.size / total) * 100) : 0;
  const tab = tabsItem(m, kit);
  const cars = m.cars;
  const tiles = cars.map((c) => kit.button('c:' + c.id, c.name, null, () => {}));
  const back = kit.button('back', 'Back', null, () => m.backs.collection(), 'tr-small');
  const items = [tab, ...tiles, back];
  useGeo(m, items, root);
  useItems(m, items);
  const k = m.nav.index - 1;
  const cur = k >= 0 && k < cars.length ? cars[k] : null;
  const steps = x ? x.collection.steps : COLLECTION_STEPS.map((s) => ({ ...s, done: false }));
  const missing = cur ? cur.paints.filter((p) => !have.has(cur.id + ':' + p.id)) : [];
  return (
    <div className="tr-screen on tr-career tr-extras tr-collection" ref={root}>
      <Head m={m} title="Collection" chip={x ? pct + '%' : null} tab={tab} />
      {!x ? <Wait m={m} /> : (
        <div className="tr-ex-body tr-col">
          <div className="tr-card tr-col-top">
            <div className="tr-col-count"><b>{have.size}</b><small>of {total} cars and paints</small></div>
            <div className="tr-col-track">
              <span className="tr-cr-bar"><i style={{ width: Math.min(100, (have.size / Math.max(1, total)) * 100) + '%' }} /></span>
              {steps.map((s) => (
                <span className={cx('tr-col-step', s.done && 'done')} style={{ left: s.pct + '%' }} key={s.pct}>
                  <i />
                  <b>{s.pct}%</b>
                  <small>{s.done ? 'Paid' : '+' + s.drops + ' drops · +' + s.xp + ' XP'}</small>
                </span>
              ))}
            </div>
          </div>
          <div className="tr-col-grid tr-scroll">
            {cars.map((c, n) => {
              const b = m.nav.bind(tiles[n], n + 1);
              const got = c.paints.filter((p) => have.has(c.id + ':' + p.id)).length;
              return (
                <div className={cx('tr-col-car', got === c.paints.length && 'full', !got && 'none', b.focused && 'tr-focus')} data-nav={n + 1} key={c.id} role="button" aria-label={c.name}
                  onMouseEnter={b.onMouseEnter} onClick={b.onClick}>
                  <CarSvg color={got ? c.color : '#39426a'} />
                  <span className="tr-col-name">
                    <b>{c.name}</b>
                    <span className="tr-col-sws">{c.paints.map((p) => <Swatch key={p.id} p={p} on={have.has(c.id + ':' + p.id)} />)}<small>{got} / {c.paints.length}</small></span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <Foot m={m} back={back} items={items}>
        {cur ? (missing.length ? `${cur.name}: still to collect ${missing.map((p) => p.name).join(', ')}.` : `${cur.name}: every paint collected.`)
          : 'Finish a race in a car and paint to add it to the book.'}
      </Foot>
      <Hints list={[[['↑', '↓', '←', '→'], 'Look'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ rivals
/** Rivals: the head-to-head record against the people met in online races, and a rematch. */
export function Rivals({ m, kit }) {
  const root = useRef(null);
  const x = m.online.extrasInfo;
  const list = m.rivals();
  const tab = tabsItem(m, kit);
  const acts = list.map((r) => kit.button('re:' + r.id, 'Rematch', null, () => m.rematch(r.id, r.name), 'tr-small tr-go'));
  const back = kit.button('back', 'Back', null, () => m.backs.rivals(), 'tr-small');
  const items = [tab, ...acts, back];
  useGeo(m, items, root);
  useItems(m, items);
  return (
    <div className="tr-screen on tr-career tr-extras tr-rivals" ref={root}>
      <Head m={m} title="Rivals" chip={x && list.length ? String(list.length) : null} tab={tab} />
      {!x ? <Wait m={m} /> : (
        <div className="tr-ex-body tr-riv">
          <div className="tr-card tr-riv-card tr-scroll">
            {!list.length ? <div className="tr-fr-empty">No rivals yet. Race online, and the drivers you meet show up here with your record against them.</div> : null}
            {list.map((r, n) => {
              const all = r.wins + r.losses;
              const lead = r.wins > r.losses ? 'up' : r.wins < r.losses ? 'down' : '';
              return (
                <div className={cx('tr-riv-row', lead)} key={r.id}>
                  <i className="tr-riv-n">{n + 1}</i>
                  <span className="tr-fr-name"><b>{r.name}</b><small>{all} {all === 1 ? 'race' : 'races'}{r.lastAt ? ' · last ' + ago(r.lastAt) : ''}</small></span>
                  <span className="tr-riv-rec">
                    <b>{r.wins}<i>–</i>{r.losses}</b>
                    <span className="tr-riv-bar"><i style={{ width: (all ? (r.wins / all) * 100 : 50) + '%' }} /></span>
                    <small>{lead === 'up' ? 'You lead' : lead === 'down' ? 'They lead' : 'Level'}</small>
                  </span>
                  <At it={acts[n]} items={items} nav={m.nav} />
                </div>
              );
            })}
          </div>
          <div className="tr-card tr-riv-how">
            <h3><MenuIcon name="mp" /><span>How it works</span></h3>
            <p>Every online race counts against each person in it: finish ahead and it is a win for you.</p>
            <p>Rematch opens a room and sends them an invite. They get it if they are in the game right now.</p>
            <p>In a lobby, your record shows next to each driver you have met before.</p>
          </div>
        </div>
      )}
      <Foot m={m} back={back} items={items} />
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Rematch'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the crew
function CrewBoard({ m, items, joins }) {
  const { cw } = m;
  const mine = m.crew();
  return (
    <>
      {cw.loading && !cw.list ? <div className="tr-fr-empty">Loading…</div> : null}
      {cw.list && !cw.list.length ? <div className="tr-fr-empty">{cw.searched ? 'No crew by that name or tag.' : 'No crews yet. Start the first one.'}</div> : null}
      {(cw.list || []).map((c, n) => (
        <div className={cx('tr-crew-row', mine && mine.id === c.id && 'you')} key={c.id}>
          <i className="tr-riv-n">{c.rank || n + 1}</i>
          <span className="tr-crew-tag">{c.tag}</span>
          <span className="tr-fr-name"><b>{c.name}</b><small>{c.members} / {CREW.max} drivers{c.open ? '' : ' · by invite'}</small></span>
          <b className="tr-crew-pts">{c.points.toLocaleString()}<small>pts</small></b>
          {joins && joins[c.id] ? <At it={joins[c.id]} items={items} nav={m.nav} /> : null}
        </div>
      ))}
    </>
  );
}

/** The crew: up to 20 drivers with a tag on their name plates and a weekly score. */
export function Crew({ m, kit }) {
  const root = useRef(null);
  const { cw, ex } = m;
  const x = m.online.extrasInfo;
  const crew = m.crew();
  const invites = m.crewInvites();
  const tab = tabsItem(m, kit);
  const back = kit.button('back', 'Back', null, () => m.backs.crew(), 'tr-small');
  const small = (id, label, fn, cls) => kit.button(id, label, null, fn, cx('tr-small', cls));
  const items = [tab];
  let body;
  const refs = {};
  if (crew) {
    const open = crew.owner ? small('copen', crew.open ? 'Open to all' : 'By invite', m.crewToggleOpen) : null;
    const input = kit.text('cinv', 'Invite a driver', { get: () => cw.invite, set: (v) => m.setCrewField('invite', v), maxLength: 16, live: true, onSubmit: m.crewSendInvite, placeholder: 'Driver name', enterHint: 'send' });
    const send = small('csend', ex.busy === 'invite' ? 'Sending…' : 'Invite', m.crewSendInvite, 'tr-go');
    const leave = small('cleave', cw.confirm === 'leave' ? 'Really leave?' : 'Leave crew', m.crewLeave);
    const kicks = {};
    if (crew.owner) for (const p of crew.list) if (!p.you) kicks[p.id] = small('kick:' + p.id, cw.confirm === 'kick:' + p.id ? 'Sure?' : 'Remove', () => m.crewKick(p.id, p.name));
    items.push(...(open ? [open] : []), input, send, ...Object.values(kicks), leave);
    refs.input = input;
    body = (
      <div className="tr-ex-body tr-crew">
        <div className="tr-card tr-crew-me">
          <div className="tr-crew-head">
            <span className="tr-crew-tag big">{crew.tag}</span>
            <span><b>{crew.name}</b><small>{crew.members} / {crew.max} drivers · {crew.open ? 'open to all' : 'by invite'}</small></span>
            {open ? <At it={open} items={items} nav={m.nav} /> : null}
          </div>
          <div className="tr-cr-evme">
            <span><small>This week</small><b>{crew.points.toLocaleString()}</b></span>
            <span><small>Place</small><b>{crew.rank ? '#' + crew.rank : '–'}</b></span>
            <span><small>Your points</small><b>{(crew.list.find((p) => p.you) || { points: 0 }).points}</b></span>
          </div>
          <div className="tr-fr-add">
            <div className="tr-rows"><At it={input} items={items} nav={m.nav} /></div>
            <At it={send} items={items} nav={m.nav} />
          </div>
          <p className="tr-cr-note">Online races score {CREW.mp[0]} points for a win down to {CREW.mp[CREW.mp.length - 1]}. Other races score {CREW.single}, up to {CREW.singlePerDay} a day. Scores start again every Monday.</p>
          <At it={leave} items={items} nav={m.nav} cls="tr-crew-leave" />
        </div>
        <div className="tr-card tr-crew-list tr-scroll">
          <h3 className="tr-fr-sub"><span>Drivers · this week</span></h3>
          {crew.list.map((p, n) => (
            <div className={cx('tr-crew-row', p.you && 'you')} key={p.id}>
              <i className="tr-riv-n">{n + 1}</i>
              <span className="tr-fr-name"><b>{p.name}</b><small>{p.owner ? 'Founder' : p.you ? 'You' : 'Driver'}</small></span>
              <b className="tr-crew-pts">{p.points.toLocaleString()}<small>pts</small></b>
              {kicks[p.id] ? <At it={kicks[p.id]} items={items} nav={m.nav} /> : null}
            </div>
          ))}
        </div>
        <div className="tr-card tr-crew-board tr-scroll">
          <h3 className="tr-fr-sub"><span>Crews · this week</span></h3>
          <CrewBoard m={m} items={items} joins={null} />
        </div>
      </div>
    );
  } else {
    const acc = {}, dec = {};
    for (const inv of invites) {
      acc[inv.id] = small('acc:' + inv.id, ex.busy === 'join:' + inv.id ? 'Joining…' : 'Join', () => m.crewJoin(inv.id), 'tr-go');
      dec[inv.id] = small('dec:' + inv.id, 'Decline', () => m.crewDecline(inv.id));
    }
    const name = kit.text('cname', 'Crew name', { get: () => cw.name, set: (v) => m.setCrewField('name', v), maxLength: CREW.nameMax, placeholder: 'Toy Bandits', enterHint: 'next' });
    const tag = kit.text('ctag', 'Tag', { get: () => cw.tag, set: (v) => m.setCrewField('tag', v), maxLength: CREW.tagMax, live: true, placeholder: 'TB', capitalize: 'characters', onSubmit: m.crewCreate, enterHint: 'go' });
    const create = small('ccreate', ex.busy === 'create' ? 'Starting…' : 'Start the crew', m.crewCreate, 'tr-go');
    const q = kit.text('cq', 'Find a crew', { get: () => cw.q, set: (v) => m.setCrewField('q', v), maxLength: CREW.nameMax, onSubmit: m.crewSearch, placeholder: 'Name or tag', enterHint: 'search' });
    const find = small('cfind', 'Search', m.crewSearch);
    const joins = {};
    for (const c of cw.list || []) if (c.open && c.members < CREW.max) joins[c.id] = small('join:' + c.id, ex.busy === 'join:' + c.id ? 'Joining…' : 'Join', () => m.crewJoin(c.id), 'tr-go');
    items.push(...invites.flatMap((i) => [acc[i.id], dec[i.id]]), name, tag, create, q, find, ...Object.values(joins));
    body = (
      <div className="tr-ex-body tr-crew none">
        <div className="tr-card tr-crew-me">
          {invites.length ? <h3 className="tr-fr-sub"><span>Invites</span></h3> : null}
          {invites.map((inv) => (
            <div className="tr-crew-row you" key={inv.id}>
              <span className="tr-crew-tag">{inv.tag}</span>
              <span className="tr-fr-name"><b>{inv.name}</b><small>{inv.by ? 'From ' + inv.by : 'Invite'}</small></span>
              <At it={acc[inv.id]} items={items} nav={m.nav} /><At it={dec[inv.id]} items={items} nav={m.nav} />
            </div>
          ))}
          <h3 className="tr-fr-sub"><span>Start a crew</span></h3>
          <div className="tr-rows tr-crew-form"><At it={name} items={items} nav={m.nav} /><At it={tag} items={items} nav={m.nav} /></div>
          <At it={create} items={items} nav={m.nav} cls="tr-crew-create" />
          <p className="tr-cr-note">Up to {CREW.max} drivers. The tag shows on every member's name plate, and every race adds to the crew's weekly score.</p>
        </div>
        <div className="tr-card tr-crew-board tr-scroll">
          <div className="tr-fr-add">
            <div className="tr-rows"><At it={q} items={items} nav={m.nav} /></div>
            <At it={find} items={items} nav={m.nav} />
          </div>
          <h3 className="tr-fr-sub"><span>{cw.searched ? 'Found' : 'Crews · this week'}</span></h3>
          <CrewBoard m={m} items={items} joins={joins} />
        </div>
      </div>
    );
  }
  items.push(back);
  useGeo(m, items, root);
  useItems(m, items);
  useLayoutEffect(() => {
    m.refs.crewInvite = refs.input ? refs.input.input.current : null;
    return () => { m.refs.crewInvite = null; };
  });
  return (
    <div className="tr-screen on tr-career tr-extras tr-crewscr" ref={root}>
      <Head m={m} title="Crew" chip={crew ? crew.tag : null} tab={tab} />
      {!x ? <Wait m={m} /> : body}
      <Foot m={m} back={back} items={items} />
      <Hints list={[[['↑', '↓', '←', '→'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the weekend cup
const PLACE = ['1st', '2nd', '3rd', '4th'];
const CUP_TIER = ['gold', 'silver', 'bronze'];

/** The weekend cup: four races in a public room on Saturday and Sunday, trophies for the top three. */
export function Cup({ m, kit }) {
  const root = useRef(null);
  const c = m.cupInfo();
  const can = !!(c && c.open && m.hasQuick && m.hasQuick());
  const play = kit.button('cupplay', 'Play the cup', c && c.open ? 'Four races · about 12 minutes' : 'Opens on Saturday', () => { if (can) m.mpToCar('cup'); }, 'tr-go', { off: !can, skip: () => !can });
  const back = kit.button('back', 'Back', null, () => m.backs.cup(), 'tr-small');
  const items = [play, back];
  useGeo(m, items, root);
  useItems(m, items);
  const entries = c && c.entries ? c.entries : [];
  const past = c && c.trophies ? c.trophies : [];
  return (
    <div className="tr-screen on tr-career tr-extras tr-cupscr" ref={root}>
      <Head m={m} title="Weekend cup" chip={c ? (c.open ? 'On now' : 'Closed') : null} tab={null} />
      {!c ? <div className="tr-card tr-cr-wait">{m.cp.loading ? 'Loading…' : "Can't reach the server."}</div> : (
        <div className="tr-ex-body tr-cup">
          <div className="tr-card tr-cup-main">
            <div className="tr-cup-title">
              <Trophy shape="cup" tier="gold" className="big" />
              <span><b>{c.name}</b><small>{c.open ? 'Ends in ' + span(c.end) : 'Opens in ' + span(c.start)} · Saturday and Sunday (UTC)</small></span>
            </div>
            <ol className="tr-cup-tracks">
              {c.tracks.map((id, n) => <li key={id + n}><i>{n + 1}</i><span>{m.trackNameOf(id)}</span><small>{CUP_LAPS} laps</small></li>)}
            </ol>
            <div className="tr-cup-pay">
              {CUP_TIER.map((t, n) => (
                <span key={t}><Trophy shape="cup" tier={t} /><b>{PLACE[n]}</b><small>+{CUP_XP[n]} XP · +{CUP_DROPS[n]} drops</small></span>
              ))}
            </div>
            <p className="tr-cr-note">{CUP_RACES} races with the same drivers, {CUP_POINTS.slice(0, 4).join('-')} points and down. Bots fill empty seats. Your best finish of the weekend counts, so you can try again.</p>
            <At it={play} items={items} nav={m.nav} cls="tr-cup-play" />
          </div>
          <div className="tr-card tr-cup-side tr-scroll">
            <h3 className="tr-fr-sub"><span>This weekend</span>{c.best ? <span>Your best: {PLACE[c.best.place - 1] || c.best.place + 'th'}</span> : null}</h3>
            {!entries.length ? <div className="tr-fr-empty">{c.open ? 'Nobody has finished a cup yet. Be first.' : 'The table fills up once the cup opens.'}</div> : null}
            {entries.map((e, n) => (
              <div className={cx('tr-crew-row', e.you && 'you')} key={e.name + n}>
                <i className="tr-riv-n">{n + 1}</i>
                <span className="tr-fr-name"><b>{e.name}</b><small>{PLACE[e.place - 1] || e.place + 'th'} in their cup</small></span>
                <b className="tr-crew-pts">{e.points}<small>pts</small></b>
              </div>
            ))}
            {past.length ? <h3 className="tr-fr-sub"><span>Your cup trophies</span></h3> : null}
            {past.length ? (
              <div className="tr-cup-past">
                {past.map((t) => <span key={t.weekend} title={t.name}><Trophy shape="cup" tier={t.trophy} /><small>{t.name}</small></span>)}
              </div>
            ) : null}
          </div>
        </div>
      )}
      <Foot m={m} back={back} items={items} />
      <Hints list={[[['↑', '↓'], 'Select'], [['ENTER'], 'Confirm'], [['ESC'], 'Back']]} />
    </div>
  );
}

// ================================================================ the notice bar of the main menu
const NOTE_ICON = { ghost: 'tt', gift: 'career', crew: 'mp', cup: 'champ' };

/**
 * One notice at a time, above the tiles of the main menu. `act` and `close` are its two items (made by the caller so
 * they are part of the menu's own list).
 */
export function Notice({ n, more, act, close, items, nav }) {
  return (
    <div className={'tr-hubnote k-' + n.kind} role="status">
      <span className="tr-hubnote-ic"><MenuIcon name={NOTE_ICON[n.kind] || 'career'} /></span>
      <span className="tr-hubnote-t"><b>{n.title}</b><small>{n.text}</small></span>
      {more > 0 ? <em className="tr-hubnote-more">+{more}</em> : null}
      {act ? <span className="tr-at" data-nav={items.indexOf(act)}><Item it={act} i={items.indexOf(act)} nav={nav} /></span> : null}
      <span className="tr-at" data-nav={items.indexOf(close)}><Item it={close} i={items.indexOf(close)} nav={nav} /></span>
    </div>
  );
}
