// Split screen on the TV (docs/SPLIT-SCREEN.md): the screens drawn over the game for a couch session.
//   count    how many players (1…6)
//   lobby    one cell per seat: its QR code until a phone joins, then the player's name and car
//   map      player 1 picks the track on their phone; the track flies by behind
//   race     per view: the name tag in the seat colour, place, lap, item, the ultimate meter, a lost-phone notice;
//            the spare cell (3 or 5 players) holds the map and the standings
//   results  the standings; player 1 picks what comes next
// Plain DOM in #ui-root, above the game's own UI. The race HUD is written in place (no rebuild) ten times a second.
import qrcode from 'qrcode-generator';
import { couchLayout } from './layout.js';
import { WEATHER_NAMES } from './session.js';
import { createMinimap } from '../ui/minimap.js';

const CSS = `
.cc-root { position: absolute; inset: 0; z-index: 30; pointer-events: none; color: #fff6e0; font: 800 16px/1.2 "Arial Black", "Segoe UI Black", system-ui, sans-serif;
  --u: min(1vw, 1.78vh); }
.cc-root * { box-sizing: border-box; }
.cc-root button { pointer-events: auto; appearance: none; font: inherit; color: #14182c; background: #ffd02e; border: .18em solid #000; border-radius: .8em;
  padding: .55em 1.2em; text-transform: uppercase; letter-spacing: .06em; box-shadow: 0 .22em 0 #000; cursor: pointer; font-size: calc(var(--u) * 1.5); }
.cc-root button.alt { background: #26305e; color: #fff6e0; }
.cc-root button:focus-visible { outline: .22em solid #fff; outline-offset: .2em; }
.cc-full { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * 2.4);
  background: radial-gradient(ellipse at 50% 40%, rgba(28,35,80,.82) 0%, rgba(11,15,34,.94) 70%); pointer-events: auto; }
.cc-h1 { font-size: calc(var(--u) * 4.4); text-transform: uppercase; letter-spacing: .08em; text-shadow: 0 .12em 0 #000; }
.cc-p { font: 700 calc(var(--u) * 1.6)/1.4 system-ui, sans-serif; color: #c9d1ee; max-width: 46em; text-align: center; }
.cc-count { display: flex; gap: calc(var(--u) * 1.6); }
.cc-count button { width: calc(var(--u) * 10); height: calc(var(--u) * 10); font-size: calc(var(--u) * 4.4); padding: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; }
.cc-count button small { font-size: .26em; letter-spacing: .1em; margin-top: .3em; }
.cc-err { color: #ff8a8a; font: 700 calc(var(--u) * 1.5) system-ui, sans-serif; }

.cc-cell { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * 1); text-align: center;
  border: calc(var(--u) * .35) solid var(--seat); background: rgba(11,15,34,.86); overflow: hidden; }
.cc-cell.ready { background: linear-gradient(160deg, var(--car) 0%, rgba(11,15,34,.92) 75%); }
.cc-tag { position: absolute; left: calc(var(--u) * .9); top: calc(var(--u) * .9); padding: .3em .8em; border-radius: .6em; background: var(--seat); color: #14182c;
  font-size: calc(var(--u) * 1.35); text-transform: uppercase; letter-spacing: .08em; box-shadow: 0 .16em 0 rgba(0,0,0,.5); white-space: nowrap; max-width: 70%;
  overflow: hidden; text-overflow: ellipsis; }
.cc-qr { background: #fff; padding: calc(var(--u) * .8); border-radius: calc(var(--u) * 1); line-height: 0; box-shadow: 0 .3em 0 #000; }
.cc-qr svg { display: block; }
.cc-hint { font: 700 calc(var(--u) * 1.35)/1.35 system-ui, sans-serif; color: #c9d1ee; max-width: 90%; }
.cc-big { font-size: calc(var(--u) * 2.6); text-transform: uppercase; letter-spacing: .05em; text-shadow: 0 .1em 0 #000; }
.cc-car { flex: 1 1 0; min-height: 0; max-height: 46%; width: 100%; max-width: 78%; object-fit: contain; filter: drop-shadow(0 .4em .5em rgba(0,0,0,.5)); }
.cc-cell.picking { gap: calc(var(--u) * .7); }
.cc-cell.picking .cc-big { font-size: calc(var(--u) * 2.1); }
.cc-cell.picking .cc-badge { font-size: calc(var(--u) * 1.1); }
.cc-cell.ready .cc-car { flex: none; height: 50%; max-height: none; }
.cc-cell .cc-tag + .cc-car { margin-top: calc(var(--u) * 3.2); } /* (clear of the name tag) */
.cc-pick { display: grid; grid-template-columns: repeat(8, 1fr); gap: calc(var(--u) * .35); width: min(92%, calc(var(--u) * 60)); flex: none; }
.cc-pick > div { position: relative; aspect-ratio: 240 / 136; border-radius: calc(var(--u) * .5); background: rgba(255,255,255,.06);
  border: calc(var(--u) * .18) solid transparent; overflow: hidden; }
.cc-pick > div::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 18%; background: var(--car); opacity: .7; }
.cc-pick > div.on { border-color: var(--seat); background: rgba(255,255,255,.2); box-shadow: 0 0 0 calc(var(--u) * .15) #000; }
.cc-pick img { position: relative; z-index: 1; width: 100%; height: 100%; object-fit: contain; display: block; }
.cc-badge { padding: .35em 1em; border-radius: 1em; background: #41d67a; color: #08210f; font-size: calc(var(--u) * 1.3); letter-spacing: .1em; text-transform: uppercase; }
.cc-badge.wait { background: #26305e; color: #c9d1ee; }
.cc-side { display: flex; flex-direction: column; gap: calc(var(--u) * 1.2); align-items: center; }
.cc-room { font-size: calc(var(--u) * 1.4); letter-spacing: .14em; color: #c9d1ee; text-transform: uppercase; }
.cc-room b { color: #ffd02e; font-size: 1.6em; letter-spacing: .2em; }
.cc-bar { position: absolute; left: 50%; bottom: calc(var(--u) * 1.2); transform: translateX(-50%); display: flex; gap: calc(var(--u) * 1); align-items: center;
  padding: calc(var(--u) * .6) calc(var(--u) * 1); border-radius: 1.2em; background: rgba(11,15,34,.9); border: .15em solid #000; pointer-events: auto; }

.cc-map { position: absolute; left: 50%; bottom: calc(var(--u) * 4); transform: translateX(-50%); width: min(92vw, calc(var(--u) * 70)); padding: calc(var(--u) * 2);
  border-radius: calc(var(--u) * 1.6); background: rgba(11,15,34,.9); border: .2em solid #000; box-shadow: 0 .3em 0 #000; display: flex; flex-direction: column;
  align-items: center; gap: calc(var(--u) * 1.2); pointer-events: auto; text-align: center; }
.cc-map .cc-row { display: flex; gap: calc(var(--u) * 1); align-items: center; justify-content: center; flex-wrap: wrap; }
.cc-map .cc-row.title { flex-wrap: nowrap; }
.cc-map .cc-h1 { font-size: calc(var(--u) * 3.2); white-space: nowrap; }
.cc-chip { display: inline-flex; align-items: center; gap: .5em; padding: .3em .8em; border-radius: 1em; background: #26305e; font-size: calc(var(--u) * 1.25); }
.cc-chip i { width: .8em; height: .8em; border-radius: 50%; background: var(--seat); }

.cc-view { position: absolute; pointer-events: none; }
.cc-view .cc-tag { font-size: calc(var(--u) * 1.15); }
.cc-frame { position: absolute; inset: 0; border: calc(var(--u) * .22) solid var(--seat); opacity: .9; }
.cc-pos { position: absolute; right: calc(var(--u) * .9); top: calc(var(--u) * .6); text-align: right; text-shadow: 0 .1em 0 #000, 0 0 .4em rgba(0,0,0,.6); }
.cc-pos b { font-size: calc(var(--u) * 3.6); line-height: 1; }
.cc-pos b sup { font-size: .45em; }
.cc-pos span { display: block; font-size: calc(var(--u) * 1.15); letter-spacing: .08em; text-transform: uppercase; }
.cc-item { position: absolute; left: calc(var(--u) * .9); bottom: calc(var(--u) * .9); width: calc(var(--u) * 5.2); height: calc(var(--u) * 5.2); border-radius: 22%;
  background: rgba(11,15,34,.72); border: .16em solid rgba(0,0,0,.8); display: flex; align-items: center; justify-content: center; }
.cc-item svg { width: 78%; height: 78%; }
.cc-item:empty { opacity: 0; }
.cc-meter { position: absolute; left: calc(var(--u) * 7); bottom: calc(var(--u) * 1.1); width: min(40%, calc(var(--u) * 16)); height: calc(var(--u) * .9);
  border-radius: 1em; background: rgba(0,0,0,.55); overflow: hidden; border: .1em solid rgba(0,0,0,.8); }
.cc-meter i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #ff6b1a, #ffd02e); }
.cc-meter.full i { background: #fff; box-shadow: 0 0 .6em #fff; }
.cc-ult { position: absolute; left: calc(var(--u) * 7); bottom: calc(var(--u) * 2.4); display: flex; align-items: center; gap: .4em; padding: .25em .7em .25em .4em;
  border-radius: 2em; background: var(--seat); color: #10131f; font-size: calc(var(--u) * 1.15); text-transform: uppercase; letter-spacing: .05em;
  box-shadow: 0 0 0 .14em rgba(0,0,0,.8), 0 0 1em var(--seat); animation: cc-ult 1s ease-in-out infinite alternate; }
.cc-ult:empty { display: none; }
.cc-ult svg { width: 1.5em; height: 1.5em; }
@keyframes cc-ult { to { transform: scale(1.06); } }
.cc-mini { position: absolute; right: calc(var(--u) * .9); bottom: calc(var(--u) * .9); width: min(30%, 38%, calc(var(--u) * 14)); aspect-ratio: 1;
  background: rgba(11,15,34,.6); border: .14em solid #0b0f22; border-radius: 18%; overflow: hidden; }
.cc-mini canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; will-change: transform; }
.cc-mid { position: absolute; left: 0; right: 0; top: 38%; text-align: center; font-size: calc(var(--u) * 4.4); text-shadow: 0 .1em 0 #000, 0 0 .5em rgba(0,0,0,.5);
  text-transform: uppercase; letter-spacing: .06em; }
.cc-mid small { display: block; font-size: .34em; letter-spacing: .12em; margin-top: .4em; }
.cc-lost { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; flex-direction: column; gap: .4em; background: rgba(8,10,24,.7);
  font-size: calc(var(--u) * 1.8); text-transform: uppercase; text-align: center; padding: 1em; }
.cc-view.lost .cc-lost { display: flex; }
.cc-spare { position: absolute; display: flex; align-items: center; justify-content: center; gap: calc(var(--u) * 2); padding: calc(var(--u) * 2);
  background: rgba(11,15,34,.94); }
.cc-spare canvas { height: 86%; aspect-ratio: 1; max-width: 50%; }
.cc-stand { display: flex; flex-direction: column; gap: calc(var(--u) * .5); min-width: 0; }
.cc-stand div { display: flex; align-items: center; gap: .6em; font-size: calc(var(--u) * 1.5); white-space: nowrap; }
.cc-stand div i { width: .9em; height: .9em; border-radius: 50%; background: var(--seat); flex: none; }
.cc-stand div b { width: 1.6em; color: #ffd02e; }
.cc-pausebar { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 1em 2em; border-radius: 1em; background: rgba(11,15,34,.94);
  border: .2em solid #000; font-size: calc(var(--u) * 2); text-transform: uppercase; text-align: center; display: none; }
.cc-pausebar.on { display: block; }
.cc-res { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); min-width: min(90vw, calc(var(--u) * 54)); padding: calc(var(--u) * 2.4);
  border-radius: calc(var(--u) * 1.6); background: rgba(11,15,34,.94); border: .2em solid #000; box-shadow: 0 .3em 0 #000; display: flex; flex-direction: column;
  gap: calc(var(--u) * 1.2); align-items: center; pointer-events: auto; }
.cc-res .cc-stand div { font-size: calc(var(--u) * 2); }
.cc-res .cc-stand div span { color: #c9d1ee; font: 700 .7em system-ui, sans-serif; margin-left: auto; padding-left: 1.5em; }
.cc-res .cc-row { display: flex; gap: calc(var(--u) * 1); flex-wrap: wrap; justify-content: center; }
`;

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const sup = (n) => `${n}<sup>${ordinal(n).slice(String(n).length)}</sup>`;
const fmt = (t) => {
  if (!(t > 0) || !isFinite(t)) return '';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
};

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function btn(label, fn, cls = '') {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = label;
  b.addEventListener('click', (e) => { e.preventDefault(); fn(); });
  return b;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** an <svg> QR code of `text`, `px` wide */
export function qrSvg(text, px) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
}

/**
 * @param {HTMLElement} parent  #ui-root
 * @param {{ cars: any[], itemSvg: (id: string) => string, powerSvg: (id: string) => string, onCount: (n: number) => void, onLeave: () => void,
 *   onPlayers: (n: number) => void, onMapStep: (k: number) => void, onStart: () => void, onBack: () => void,
 *   onAgain: () => void, onCars: () => void, onMap: () => void }} o
 */
export function createCouchOverlay(parent, o) {
  if (!document.getElementById('cc-style')) {
    const st = document.createElement('style');
    st.id = 'cc-style';
    st.textContent = CSS;
    document.head.append(st);
  }
  const root = el('div', 'cc-root');
  root.hidden = true;
  parent.append(root);
  /** the race HUD, built once per race */
  let views = null;
  let spare = null;
  let pauseBar = null;
  let lastKey = '';

  const W = () => parent.clientWidth || window.innerWidth;
  const H = () => parent.clientHeight || window.innerHeight;
  const px = (r) => `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
  const carOf = (id) => o.cars.find((c) => c.id === id) || o.cars[0];

  function showCount(s) {
    const box = el('div', 'cc-full');
    box.append(el('div', 'cc-h1', 'Split screen'), el('div', 'cc-p', 'Everyone races on this screen, with their phone as the controller. How many players?'));
    const row = el('div', 'cc-count');
    for (let n = 1; n <= 6; n++) row.append(btn(`${n}<small>${n === 1 ? 'player' : 'players'}</small>`, () => o.onCount(n)));
    box.append(row);
    if (s && s.error) box.append(el('div', 'cc-err', esc(s.error)));
    box.append(el('div', 'cc-p', 'Phones need to reach this game over the internet or the same network. Nothing about this session is saved.'), btn('Back', o.onLeave, 'alt'));
    root.replaceChildren(box);
    const first = /** @type {HTMLElement} */ (row.children[1] || row.firstChild);
    if (first) first.focus();
  }

  function showLobby(s) {
    const L = couchLayout(s.seats.length, W(), H());
    const frag = [];
    for (const x of s.seats) {
      const r = L.cells[x.index];
      const cell = el('div', 'cc-cell');
      cell.style.cssText = px(r);
      cell.style.setProperty('--seat', x.color);
      // no spare cell: the room bar sits at the bottom of the screen, the bottom row's content moves up out of its way
      const under = !L.spare && r.y + r.h >= H() - 2;
      if (under) cell.style.paddingBottom = 'calc(var(--u) * 5.6)';
      const tag = el('div', 'cc-tag', `Player ${x.index + 1}${x.name ? ' · ' + esc(x.name) : ''}`);
      cell.append(tag);
      if (!x.peer) {
        const q = el('div', 'cc-qr', qrSvg(x.url, Math.round(Math.min(r.w * 0.5, r.h * (under ? 0.44 : 0.55)))));
        q.dataset.url = x.url; // (the link in the code: tests open it like a phone would)
        cell.append(q, el('div', 'cc-hint', 'Scan with your phone’s camera to join'));
      } else if (!x.name) {
        cell.append(el('div', 'cc-big', 'Phone connected'), el('div', 'cc-hint', 'Type your name on the phone'));
      } else {
        const c = s.carOf(x);
        cell.style.setProperty('--car', c.color);
        if (x.ready) cell.classList.add('ready');
        // the car as a sharp portrait (rendered at the size it is shown, not the menu tile's 240 x 136)
        const big = Math.min(4, Math.max(1, Math.ceil((Math.min(r.w * 0.62, r.h * 0.5 * (240 / 136)) * (window.devicePixelRatio || 1)) / 240)));
        const url = c.thumb ? c.thumb(undefined, undefined, big) : null;
        if (url) { const img = el('img', 'cc-car'); /** @type {HTMLImageElement} */ (img).src = url; img.setAttribute('alt', ''); cell.append(img); }
        cell.append(el('div', 'cc-big', esc(c.name)));
        if (!x.ready) {
          cell.classList.add('picking');
          // every car at a glance, the one on the phone picked out (like the game's own car select, compact)
          const grid = el('div', 'cc-pick');
          for (const k of o.cars) {
            const t = el('div', k.id === c.id ? 'on' : '');
            t.style.setProperty('--car', k.color);
            const u = k.thumb ? k.thumb() : null;
            if (u) { const im = el('img'); /** @type {HTMLImageElement} */ (im).src = u; im.setAttribute('alt', ''); t.append(im); }
            t.title = k.name;
            grid.append(t);
          }
          cell.append(grid);
        }
        // (above the room bar there is no room for the hint: the car grid says it already)
        if (x.ready || !under) cell.append(el('div', x.ready ? 'cc-badge' : 'cc-badge wait', x.ready ? 'Ready' : 'Picking a car · ◀ ▶ on the phone'));
      }
      frag.push(cell);
    }
    const controls = el('div', 'cc-side');
    controls.append(el('div', 'cc-room', `Room <b>${esc(s.code || '')}</b>`));
    const count = el('div', 'cc-count');
    count.style.gap = '.6em';
    const minus = btn('−', () => o.onPlayers(s.seats.length - 1), 'alt');
    const plus = btn('+', () => o.onPlayers(s.seats.length + 1), 'alt');
    if (s.seats.length <= 1) minus.disabled = true;
    if (s.seats.length >= 6) plus.disabled = true;
    count.append(minus, el('div', 'cc-big', `${s.seats.length} ${s.seats.length === 1 ? 'player' : 'players'}`), plus);
    controls.append(count, el('div', 'cc-hint', s.allReady() ? 'Everyone is ready' : 'When everyone is ready, player 1 picks the map'), btn('Leave', o.onLeave, 'alt'));
    if (L.spare) {
      const sp = el('div', 'cc-cell');
      sp.style.cssText = px(L.spare);
      sp.style.setProperty('--seat', 'rgba(255,255,255,.15)');
      sp.append(controls);
      frag.push(sp);
    } else {
      const bar = el('div', 'cc-bar');
      bar.append(el('div', 'cc-room', `Room <b>${esc(s.code || '')}</b>`), minus, el('div', 'cc-room', `${s.seats.length} pl.`), plus, btn('Leave', o.onLeave, 'alt'));
      frag.push(bar);
    }
    root.replaceChildren(...frag);
  }

  function showMap(s, extra) {
    const t = s.track();
    const card = el('div', 'cc-map');
    card.append(el('div', 'cc-room', 'Player 1 picks the map on their phone'));
    const row = el('div', 'cc-row title');
    row.append(btn('◀', () => o.onMapStep(-1), 'alt'), el('div', 'cc-h1', esc(t ? t.name : '')), btn('▶', () => o.onMapStep(1), 'alt'));
    card.append(row);
    const rolled = extra && extra.rolled ? ` (${esc(WEATHER_NAMES[extra.rolled] || extra.rolled)})` : '';
    card.append(el('div', 'cc-p', `${esc(WEATHER_NAMES[s.weather] || s.weather)}${rolled} · ${s.laps} ${s.laps === 1 ? 'lap' : 'laps'}`));
    const who = el('div', 'cc-row');
    for (const x of s.seats) {
      const chip = el('span', 'cc-chip', `<i></i>${esc(x.name || 'Player ' + (x.index + 1))} · ${esc(s.carOf(x).name)}`);
      chip.style.setProperty('--seat', x.color);
      who.append(chip);
    }
    card.append(who);
    const acts = el('div', 'cc-row');
    acts.append(btn('Back to cars', o.onBack, 'alt'), btn('Start', o.onStart));
    card.append(acts);
    root.replaceChildren(card);
  }

  /** the race HUD: one view per seat, and the spare cell */
  function buildRace(s) {
    const L = couchLayout(s.seats.length, W(), H());
    views = s.seats.map((x) => {
      const v = el('div', 'cc-view');
      v.style.cssText = px(L.cells[x.index]);
      v.style.setProperty('--seat', x.color);
      const frame = s.seats.length > 1 ? el('div', 'cc-frame') : null;
      const tag = el('div', 'cc-tag', esc(x.name || 'Player ' + (x.index + 1)));
      const pos = el('div', 'cc-pos', '<b></b><span></span>');
      const item = el('div', 'cc-item');
      const meter = el('div', 'cc-meter', '<i></i>');
      const ult = el('div', 'cc-ult');
      const mid = el('div', 'cc-mid');
      const lost = el('div', 'cc-lost', 'Phone lost<small style="font-size:.6em;opacity:.8">Waiting for it to come back</small>');
      // the same heading-up minimap as a single race, in every view
      const mbox = el('div', 'cc-mini');
      const mcv = /** @type {HTMLCanvasElement} */ (el('canvas'));
      mbox.append(mcv);
      if (frame) v.append(frame);
      v.append(tag, pos, item, meter, ult, mbox, mid, lost);
      return { v, mbox, mini: createMinimap(mbox, mcv), mm: { points: null, heading: 0, cars: [] }, ult, ultKey: '', pos, place: /** @type {HTMLElement} */ (pos.firstChild), lap: /** @type {HTMLElement} */ (pos.lastChild), item, itemId: '', meter, fill: /** @type {HTMLElement} */ (meter.firstChild), mid, midText: '', key: '' };
    });
    const nodes = views.map((x) => x.v);
    spare = null;
    if (L.spare) {
      const box = el('div', 'cc-spare');
      box.style.cssText = px(L.spare);
      const cv = /** @type {HTMLCanvasElement} */ (el('canvas'));
      const stand = el('div', 'cc-stand');
      box.append(cv, stand);
      nodes.push(box);
      spare = { box, cv, stand, bg: null, key: '', w: 0 };
    }
    pauseBar = el('div', 'cc-pausebar');
    nodes.push(pauseBar);
    root.replaceChildren(...nodes);
  }

  function drawMap(points, cars) {
    if (!spare || !points || !points.length) return;
    const cv = spare.cv;
    const size = Math.max(64, Math.round(cv.clientHeight * Math.min(2, window.devicePixelRatio || 1)));
    if (cv.width !== size) { cv.width = cv.height = size; spare.bg = null; }
    const g = cv.getContext('2d');
    if (!g) return;
    const lists = [points, ...(Array.isArray(points.branches) ? points.branches : [])];
    if (!spare.bg || spare.pts !== points) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const l of lists) for (const p of l) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
      const sc = (size * 0.86) / Math.max(1e-3, maxX - minX, maxZ - minZ);
      spare.map = { sc, ox: size / 2 - ((minX + maxX) / 2) * sc, oy: size / 2 - ((minZ + maxZ) / 2) * sc };
      const bg = document.createElement('canvas');
      bg.width = bg.height = size;
      const c = /** @type {CanvasRenderingContext2D} */ (bg.getContext('2d'));
      c.lineJoin = 'round'; c.lineCap = 'round';
      const path = (l, closed) => { c.beginPath(); l.forEach((p, i) => (i ? c.lineTo : c.moveTo).call(c, p[0] * sc + spare.map.ox, p[1] * sc + spare.map.oy)); if (closed) c.closePath(); };
      for (const [w, col] of /** @type {[number, string][]} */ ([[size * 0.06, '#000'], [size * 0.035, '#c9d1ee']])) {
        c.lineWidth = w; c.strokeStyle = col;
        path(points, true); c.stroke();
        for (const b of lists.slice(1)) { path(b, false); c.stroke(); }
      }
      spare.bg = bg; spare.pts = points;
    }
    g.clearRect(0, 0, size, size);
    g.drawImage(spare.bg, 0, 0);
    const m = spare.map;
    for (const c of cars) {
      g.beginPath();
      g.arc(c.x * m.sc + m.ox, c.z * m.sc + m.oy, size * 0.035, 0, 6.2832);
      g.fillStyle = c.color; g.fill();
      g.lineWidth = size * 0.012; g.strokeStyle = '#000'; g.stroke();
    }
  }

  function showResults(s, rows) {
    const box = el('div', 'cc-res');
    box.append(el('div', 'cc-h1', 'Results'));
    const stand = el('div', 'cc-stand');
    for (const r of rows) {
      const d = el('div', '', `<b>${r.place ? ordinal(r.place) : '–'}</b><i></i>${esc(r.name)}<span>${esc(r.car)}${r.time ? ' · ' + fmt(r.time) : r.finished ? '' : ' · did not finish'}</span>`);
      d.style.setProperty('--seat', r.color);
      stand.append(d);
    }
    box.append(stand, el('div', 'cc-room', 'Player 1 picks on their phone'));
    const row = el('div', 'cc-row');
    row.append(btn('Again', o.onAgain), btn('Change map', o.onMap, 'alt'), btn('Change cars', o.onCars, 'alt'), btn('Leave', o.onLeave, 'alt'));
    box.append(row);
    root.replaceChildren(box);
    views = null;
  }

  return {
    get active() { return !root.hidden; },
    hide() { root.hidden = true; root.replaceChildren(); views = null; lastKey = ''; },
    /** the session moved: draw its screen again (the race HUD is only built here, then updated by race()) */
    show(s, extra) {
      root.hidden = false;
      const key = s.screen;
      if (s.screen === 'count') showCount(s);
      else if (s.screen === 'lobby') showLobby(s);
      else if (s.screen === 'map') showMap(s, extra);
      else if (s.screen === 'race') { if (lastKey !== 'race' || !views) buildRace(s); }
      else if (s.screen === 'results') showResults(s, (extra && extra.rows) || []);
      lastKey = key;
    },
    relayout(s) { if (s.screen === 'race') buildRace(s); else this.show(s); },
    /**
     * every frame: each view's minimap turns with its own car (it redraws ~20 times a second by itself)
     * @param {any} points the track's minimap points
     * @param {{ x: number, z: number, heading: number, color: string }[]} cars one per seat, in seat order
     * @param {{ x: number, z: number } | null} [sky] the Sky Ramp while it is up
     */
    minimaps(points, cars, sky = null) {
      if (!views || !points) return;
      const now = performance.now();
      views.forEach((v, i) => {
        const me = cars[i];
        if (!me) return;
        const mm = v.mm;
        mm.points = points;
        mm.heading = me.heading;
        mm.sky = sky;
        while (mm.cars.length < cars.length) mm.cars.push({ x: 0, z: 0, color: '#fff', isPlayer: false });
        mm.cars.length = cars.length;
        for (let k = 0; k < cars.length; k++) {
          const e = mm.cars[k], c = cars[k];
          e.x = c.x; e.z = c.z; e.color = c.color; e.isPlayer = k === i;
        }
        v.mini.draw(mm, now);
      });
    },
    /**
     * the race HUD, every frame (it only writes what changed)
     * @param {{ place: number, n: number, lap: number, laps: number, item: string | null, meter: number, ready: boolean,
     *   pw?: string, pwName?: string, mid: string, lost: boolean }[]} list
     * @param {{ points: any, cars: { x: number, z: number, color: string }[], standings: { name: string, color: string }[],
     *   pause: string }} all
     */
    race(list, all) {
      if (!views) return;
      list.forEach((d, i) => {
        const v = views[i];
        if (!v) return;
        const key = `${d.place}|${d.n}|${d.lap}|${d.laps}`;
        if (key !== v.key) { v.key = key; v.place.innerHTML = d.place ? sup(d.place) : ''; v.lap.textContent = d.laps ? `Lap ${Math.min(d.laps, Math.max(1, d.lap))}/${d.laps}` : ''; }
        const it = d.item || '';
        if (it !== v.itemId) { v.itemId = it; v.item.innerHTML = it ? o.itemSvg(it) : ''; }
        v.fill.style.width = Math.round(Math.min(1, d.meter || 0) * 100) + '%';
        v.meter.classList.toggle('full', !!d.ready);
        // the power coming ready: its icon and name over the meter
        const uk = d.ready ? d.pw + '|' + d.pwName : '';
        if (uk !== v.ultKey) { v.ultKey = uk; v.ult.innerHTML = uk ? o.powerSvg(d.pw) + `<span>${esc(d.pwName || 'Ultimate')} ready</span>` : ''; }
        if (d.mid !== v.midText) { v.midText = d.mid; v.mid.innerHTML = d.mid; }
        v.v.classList.toggle('lost', !!d.lost);
      });
      if (pauseBar) { pauseBar.classList.toggle('on', !!all.pause); if (all.pause && pauseBar.textContent !== all.pause) pauseBar.textContent = all.pause; }
      if (spare) {
        drawMap(all.points, all.cars);
        const key = all.standings.map((r) => r.name).join('|');
        if (key !== spare.key) {
          spare.key = key;
          spare.stand.replaceChildren(...all.standings.map((r, i) => {
            const d = el('div', '', `<b>${i + 1}</b><i></i>${esc(r.name)}`);
            d.style.setProperty('--seat', r.color);
            return d;
          }));
        }
      }
    },
  };
}
