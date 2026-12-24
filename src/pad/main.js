// Toyz Race — the phone controller for split screen (docs/SPLIT-SCREEN.md). A page of its own (pad.html): no three.js,
// no game. It joins the screen's couch room through the relay with the seat secret from the QR code, then:
//   name  → typed here, remembered on this phone only (localStorage), changeable before every race
//   car   → ◀ ▶ and Ready; the screen shows the car, the phone takes on its colours
//   map   → player 1 picks the track, the weather and the laps; the others wait
//   race  → the controller: steering (arrows or wheel, tilt on top if wanted), Brake, Drift, Item, Ultimate
//   after → player 1: Again / Change map / Change cars
// The screen (src/couch/session.js) decides which of these is showing: it answers every message with `pad-seat`.
// The car accelerates by itself: there is no gas button (Brake slows down and reverses).
import './pad.css';
import { createNet } from '../net/index.js';
import { CARS } from '../cars/defs.js';
import { parsePadHash, cleanName, carTheme, INPUT_HZ, NAME_MAX } from '../couch/protocol.js';

import { itemArtSvg, powerArtSvg } from '../ui/itemArt.js';
const NAME_KEY = 'toyz-pad-name';
const MODE_KEY = 'toyz-pad-steer'; // 'arrows' | 'wheel', remembered on the phone
const WHEEL_LOCK = 110; // degrees the wheel turns on the screen at full lock
const TILT_LOCK = 32; // degrees of phone turn for full lock
const TILT_DEAD = 2.5;

const root = /** @type {HTMLElement} */ (document.getElementById('pad'));
const link = parsePadHash(location.hash);
const net = createNet({ url: /** @type {any} */ (import.meta).env?.VITE_RELAY_URL || undefined, pingInterval: 1500 });

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** what the screen last told this phone (pad-seat), and what the phone itself is doing */
const S = {
  phase: 'connecting', // connecting | error | name | seat (the screen's `seat.screen` decides) | gone
  error: '',
  seat: /** @type {any} */ (null),
  hud: /** @type {any} */ ({}),
  name: cleanName(store.get(NAME_KEY) || ''),
  named: false, // the name was confirmed on this page (sent to the screen)
  editing: false, // changing the name between races
  steerMode: store.get(MODE_KEY) === 'wheel' ? 'wheel' : 'arrows',
  tilt: false,
  // tilt can work here: the browser has motion events and the page is secure (iPhone gives no motion data over http)
  tiltOk: typeof window !== 'undefined' && 'DeviceMotionEvent' in window && window.isSecureContext !== false,
  tiltNote: '', // why tilt did not turn on, shown under the steering until the next try
  lockTipUntil: 0, // (iPhone) until when the "turn on Portrait Orientation Lock" tip shows (performance.now ms)
  carId: CARS[0].id,
};

// ---------------------------------------------------------------- controls state
const ctl = { left: false, right: false, brake: false, drift: false, wheel: 0, wheelHeld: false, tiltSteer: 0, fireN: 0, specialN: 0, seq: 0 };
let tiltZero = null; // the phone's angle when tilt was switched on (or re-centred)
let tiltAngle = null;

function steerValue() {
  // a finger on the arrows or the wheel always wins over tilt
  if (S.steerMode === 'arrows' && (ctl.left || ctl.right)) return (ctl.left ? 1 : 0) - (ctl.right ? 1 : 0);
  if (S.steerMode === 'wheel' && ctl.wheelHeld) return -ctl.wheel / WHEEL_LOCK;
  if (S.tilt) return ctl.tiltSteer;
  return 0;
}

let lastSent = '';
let lastSentAt = 0;
function sendInput(force = false) {
  if (!net.connected || !S.seat || S.seat.screen !== 'race') return;
  const st = Math.round(steerValue() * 100) / 100;
  const d = { th: ctl.brake ? -1 : 1, st, hb: ctl.drift ? 1 : 0, f: ctl.fireN, sp: ctl.specialN };
  const key = JSON.stringify(d);
  const now = performance.now();
  if (!force && key === lastSent && now - lastSentAt < 1000 / INPUT_HZ) return;
  lastSent = key; lastSentAt = now;
  net.send('pad-in', { s: ++ctl.seq, ...d });
}
setInterval(() => sendInput(true), 1000 / INPUT_HZ);

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  holdSide(g);
  // the turn of the phone about its screen (like a wheel): the direction of gravity in the screen's plane.
  // (iOS reports the opposite sign of Android for every axis; a half turn of both does not change the difference.)
  if (Math.hypot(g.x, g.y) < 2.5) return; // lying flat: no reading
  const a = (Math.atan2(g.y, g.x) * 180) / Math.PI;
  tiltAngle = a;
  if (tiltZero == null) tiltZero = a;
  let d = a - tiltZero;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  const m = Math.abs(d) < TILT_DEAD ? 0 : (Math.sign(d) * (Math.abs(d) - TILT_DEAD)) / (TILT_LOCK - TILT_DEAD);
  // turning the phone to the left (anticlockwise) lowers the angle; steer +1 is left
  ctl.tiltSteer = Math.max(-1, Math.min(1, -m));
  if (S.tilt) { sendInput(); paintTilt(); }
}

/**
 * Tilt on or off. Must be called straight from a `click` (a finished tap): iPhone only shows its "allow motion"
 * question for a tap that has ended, and refuses without asking from a touch that is still down. A refusal or a phone
 * that sends no readings leaves a note and the button stays usable, so the player can try again.
 */
async function setTilt(on) {
  if (on) {
    S.tiltNote = '';
    const DM = /** @type {any} */ (window).DeviceMotionEvent;
    if (DM && typeof DM.requestPermission === 'function') {
      // iPhone: the question is asked from this tap (requestPermission must be the first thing the tap does)
      let r = 'denied';
      try { r = await DM.requestPermission(); } catch { r = 'denied'; }
      if (r !== 'granted') { S.tiltNote = 'Motion blocked: reload this page, tap Tilt, then Allow'; render(); return; }
    }
    window.addEventListener('devicemotion', onMotion);
    tiltZero = null; tiltAngle = null; // re-centre: the way the phone is held now is straight ahead
  } else {
    window.removeEventListener('devicemotion', onMotion);
    ctl.tiltSteer = 0;
  }
  S.tilt = on;
  render();
  // no reading after a moment: this phone sends no motion data
  if (on) setTimeout(() => { if (S.tilt && tiltAngle == null) { setTilt(false); S.tiltNote = 'No motion readings from this phone'; render(); } }, 1500);
}

// ---------------------------------------------------------------- the screen wake lock
let wake = null;
async function keepAwake() {
  try {
    if (!wake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wake = await /** @type {any} */ (navigator).wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    }
  } catch { /* not allowed: the phone may dim */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
/** first tap: wake lock, and on Android full screen in landscape */
let firstTap = true;
function onFirstTap() {
  if (!firstTap) return;
  firstTap = false;
  keepAwake();
  const el = /** @type {any} */ (document.documentElement);
  if (el.requestFullscreen && !/iPhone|iPad|iPod/.test(navigator.userAgent)) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => {
      const o = /** @type {any} */ (screen).orientation;
      if (o && o.lock) o.lock('landscape').catch(() => {});
    }).catch(() => {});
  }
}
window.addEventListener('pointerdown', onFirstTap, { capture: true });

// ---------------------------------------------------------------- connection
let joining = false;
let retryTimer = 0;
async function connect() {
  if (!link || joining) return;
  joining = true;
  clearTimeout(retryTimer);
  try {
    await net.join(link.code, { name: S.named ? S.name : 'Player ' + (link.seat + 1), key: link.key });
    joining = false;
    net.send('pad-hello', { seat: link.seat, key: link.key, name: S.named ? S.name : null });
    if (S.phase === 'connecting' || S.phase === 'error') S.phase = S.named ? 'seat' : 'name';
    render();
  } catch (e) {
    joining = false;
    const msg = String((e && e.message) || e);
    if (/unknown|not found|no such|full|taken/i.test(msg)) {
      S.seat = null;
      S.phase = 'error';
      S.error = /full|taken/i.test(msg) ? 'Every seat is taken.' : 'This code is not on the screen any more. Scan the code on the TV again.';
      render();
      return;
    }
    S.phase = S.seat ? S.phase : 'connecting';
    render();
    retryTimer = setTimeout(connect, 1500);
  }
}
net.on('close', (/** @type {any} */ info) => {
  const reason = String((info && info.reason) || '');
  if (/removed/i.test(reason)) { S.phase = 'error'; S.error = 'Another phone took this seat with the same code.'; S.seat = null; render(); return; }
  if (/closed|host left|ended/i.test(reason)) { S.phase = 'gone'; render(); return; }
  // lost: try again with the same link (the screen keeps the seat and pauses the race)
  render();
  retryTimer = setTimeout(connect, 800);
});
net.on('message', (/** @type {string} */ type, /** @type {any} */ data) => {
  if (!data || typeof data !== 'object') return;
  if (type === 'pad-seat') {
    if (data.seat !== link?.seat) return;
    const was = S.seat && S.seat.screen;
    S.seat = data;
    if (data.carId) S.carId = data.carId;
    // the page was opened again mid-session: the screen still knows this seat's name, carry on where it is
    if (!S.named && data.screen !== 'name' && data.name) { S.name = cleanName(data.name); S.named = true; S.editing = false; }
    if (S.phase !== 'name' || S.named) S.phase = data.screen === 'name' && !S.named ? 'name' : 'seat';
    if (data.screen === 'name' && S.named) net.send('pad-name', { name: S.name }); // the screen forgot (it reloaded)
    if (was !== data.screen) { ctl.left = ctl.right = ctl.brake = ctl.drift = false; ctl.wheelHeld = false; ctl.wheel = 0; if (data.screen === 'race' && S.tilt) tiltZero = null; }
    render();
  } else if (type === 'pad-hud') {
    S.hud = data;
    paintHud();
  }
});

// ---------------------------------------------------------------- always landscape
// No browser on iPhone can lock the orientation, and with rotation on, the tilt itself turns the page upright (the
// phone is turned like a wheel). So when the page is upright, #pad is turned a quarter with CSS and the controller stays
// landscape, the way round the player last held it (it does not jump when the phone flips while steering).
// iOS still plays its own turn of the page when it flips, and no web page can stop that: with Portrait Orientation
// Lock on (Control Center) the page never turns, and the controller is turned the way the phone is held, from gravity
// (holdSide). The first flip while tilting on an iPhone shows a tip saying so.
const IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1));
let turn = 0; // 0, 90 or -90: how #pad is turned
let lastLand = 90; // the screen angle of the last landscape (90: turned anticlockwise, the usual way)
let heldSide = 0; // 90 / -90: which way round the phone is held sideways, from gravity (0: not known yet)
let lockTipShown = false;
/**
 * Which way round the phone is held, from the motion readings: its right edge up is the 90° landscape (turned
 * anticlockwise). iOS reports gravity with the opposite sign to the standard (Android). Only a clear reading counts,
 * so a phone flat on a table or turned mid-steer keeps the last answer.
 */
function holdSide(g) {
  const upX = IOS ? -g.x : g.x;
  if (Math.abs(upX) < 4 || Math.abs(upX) < Math.abs(g.y)) return;
  const side = upX > 0 ? 90 : -90;
  if (side === heldSide) return;
  heldSide = side;
  if (turn !== 0) layoutTurn(); // upright page: turn the controller the way the phone is held
}
const screenAngle = () => {
  const o = /** @type {any} */ (screen).orientation;
  let a = o && typeof o.angle === 'number' ? o.angle : typeof window.orientation === 'number' ? window.orientation : 0;
  a = ((a % 360) + 360) % 360;
  return a === 270 ? -90 : a;
};
function layoutTurn() {
  const el = /** @type {HTMLElement} */ (document.getElementById('pad'));
  const w = window.innerWidth, h = window.innerHeight;
  const a = screenAngle();
  const was = turn;
  if (w >= h) { turn = 0; if (a === 90 || a === -90) lastLand = a; }
  else if (a === 0 && heldSide) turn = heldSide; // upright page (iOS flipped it, or the orientation lock): as held
  else {
    // upright: turn back by the difference to the last landscape (0 -> 90 or -90; upside down -> the other way)
    let t = lastLand - a;
    while (t > 180) t -= 360;
    while (t <= -180) t += 360;
    turn = t === -90 ? -90 : 90;
  }
  // iOS just turned the page upright while the player steers by tilt: once, say how to stop it
  if (IOS && was === 0 && turn !== 0 && S.tilt && !lockTipShown) {
    lockTipShown = true;
    S.lockTipUntil = performance.now() + 9000;
    setTimeout(() => { if (S.phase === 'seat') render(); }, 9100);
    if (S.phase === 'seat') setTimeout(render, 0);
  }
  const long = Math.max(w, h), short = Math.min(w, h);
  el.style.setProperty('--sh', short / 100 + 'px');
  el.style.setProperty('--lw', long / 100 + 'px');
  el.classList.toggle('pd-turned', turn !== 0);
  if (turn === 0) {
    el.style.width = w + 'px'; el.style.height = h + 'px'; el.style.left = '0px'; el.style.top = '0px'; el.style.transform = 'none';
  } else {
    el.style.width = h + 'px'; el.style.height = w + 'px';
    el.style.transformOrigin = '0 0';
    el.style.left = turn === 90 ? w + 'px' : '0px';
    el.style.top = turn === 90 ? '0px' : h + 'px';
    el.style.transform = `rotate(${turn}deg)`;
  }
}
/** a pointer's position in the controller's own (landscape) frame */
function local(e) {
  if (turn === 90) return { x: e.clientY, y: window.innerWidth - e.clientX };
  if (turn === -90) return { x: window.innerHeight - e.clientY, y: e.clientX };
  return { x: e.clientX, y: e.clientY };
}
window.addEventListener('resize', layoutTurn);
window.addEventListener('orientationchange', () => setTimeout(layoutTurn, 60));
if (window.visualViewport) window.visualViewport.addEventListener('resize', layoutTurn);
layoutTurn();

// ---------------------------------------------------------------- drawing
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), /** @type {any} */ (v));
    else el.setAttribute(k, String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

/** a button that acts on pointerdown (no 300 ms wait, no ghost clicks) */
function tap(label, fn, cls = '') {
  const b = h('button', { class: 'pd-btn ' + cls, type: 'button' });
  if (typeof label === 'string') b.textContent = label; else b.append(label);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!b.disabled) fn(); });
  return b;
}
/** a button held down: down() on press, up() on release (also when the finger slides off or the touch is lost) */
function hold(el, down, up) {
  const ids = new Set();
  const release = (e) => {
    if (!ids.has(e.pointerId)) return;
    ids.delete(e.pointerId);
    if (!ids.size) { el.classList.remove('down'); up(); }
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    if (!ids.size) { el.classList.add('down'); down(); }
    ids.add(e.pointerId);
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  return el;
}

const svg = (body, vb = '0 0 24 24') => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', vb);
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = body;
  return s;
};
const ICON = {
  left: '<path d="M15 4 7 12l8 8" stroke-width="3"/>',
  right: '<path d="M9 4l8 8-8 8" stroke-width="3"/>',
  brake: '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>',
  drift: '<path d="M4 17c4 0 4-10 8-10s4 10 8 10"/><path d="M4 20h16"/>',
  item: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M10 9.5a2.2 2.2 0 1 1 3 2c-.8.4-1 1-1 1.8M12 16v.01"/>',
  ult: '<path d="M13 3 6 13h5l-1 8 7-10h-5z"/>',
};

/** a side-on outline for each kind of car: wide and low, tall and boxy, or in between */
function carGhost(type) {
  const tall = /monster|van|armor/.test(type), low = /formula|kart|hyper|proto|blade|wedge|future/.test(type);
  const body = tall
    ? 'M20 70 L30 40 L120 34 L150 50 L182 54 L186 72 Z'
    : low
      ? 'M10 74 L40 62 L90 56 L120 48 L160 58 L192 66 L192 76 Z'
      : 'M14 74 L26 58 L70 54 L92 38 L140 38 L162 56 L190 62 L190 76 Z';
  const r = tall ? 16 : 13, y = tall ? 78 : 78;
  return svg(`<path d="${body}" stroke-width="2.5"/><circle cx="50" cy="${y}" r="${r}"/><circle cx="154" cy="${y}" r="${r}"/>`, '0 0 200 100');
}

let ghostType = '';
function applyTheme() {
  const car = CARS.find((c) => c.id === S.carId) || CARS[0];
  const th = carTheme(car.color, car.accent);
  const st = root.style;
  st.setProperty('--top', th.top); st.setProperty('--bottom', th.bottom); st.setProperty('--ink', th.ink);
  st.setProperty('--panel', th.panel); st.setProperty('--panelOn', th.panelOn); st.setProperty('--line', th.line);
  st.setProperty('--accent', th.accent); st.setProperty('--accentInk', th.accentInk);
  st.setProperty('--seat', (S.seat && S.seat.seatColor) || '#fff');
  st.setProperty('--car', (S.seat && S.seat.carColor) || '#e8483b');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', th.bottom);
  return car;
}

function seatChip() {
  const n = link ? link.seat + 1 : 1;
  return h('span', { class: 'pd-seat' }, h('i'), `Player ${n}${S.named && S.name ? ' · ' + S.name : ''}`);
}

let hudEls = null;
let tiltEl = null;

function render() {
  const car = applyTheme();
  root.replaceChildren();
  hudEls = null; tiltEl = null;
  root.classList.toggle('pd-racing', S.phase === 'seat' && S.seat && S.seat.screen === 'race');
  if (ghostType !== car.type || !root.querySelector('.pd-ghost')) ghostType = car.type;
  root.append(h('div', { class: 'pd-ghost' }, carGhost(car.type)));

  if (!link) return root.append(screen('Toyz Race', 'Scan a code on the TV with this phone\'s camera to join the race.'));
  if (S.phase === 'error') return root.append(screen('Can\'t join', S.error, tap('Try again', () => { S.phase = 'connecting'; render(); connect(); })));
  if (S.phase === 'gone') return root.append(screen('The session ended', 'The screen closed split screen. Scan a new code on the TV to play again.'));
  if (S.phase === 'connecting' || (!net.connected && !S.seat)) return root.append(screen('Connecting…', 'Joining the screen as Player ' + (link.seat + 1) + '.'));
  if (S.phase === 'name' || S.editing) return root.append(nameScreen());
  const seat = S.seat;
  if (!seat) return root.append(screen('Connecting…', ''));
  const lost = !net.connected ? h('div', { class: 'pd-veil' }, h('div', { class: 'pd-title', text: 'Reconnecting…' }), h('div', { class: 'pd-sub', text: 'The race waits for you.' })) : null;
  let body;
  switch (seat.screen) {
    case 'car': body = carScreen(car, seat); break;
    case 'map': body = mapScreen(seat); break;
    case 'race': body = raceScreen(); break;
    case 'results': body = resultsScreen(seat); break;
    default: body = screen(seat.title || 'Get ready', seat.note || 'Look at the TV.');
  }
  root.append(body);
  if (lost) root.append(lost);
}

function screen(title, sub, ...kids) {
  return h('div', { class: 'pd-screen' }, link ? seatChip() : null, h('div', { class: 'pd-title', text: title }), sub ? h('div', { class: 'pd-sub', text: sub }) : null, ...kids);
}

function nameScreen() {
  const input = /** @type {HTMLInputElement} */ (h('input', { class: 'pd-name', type: 'text', maxlength: NAME_MAX, placeholder: 'Your name', autocomplete: 'nickname', enterkeyhint: 'go', value: S.name }));
  input.value = S.name;
  const go = () => {
    const name = cleanName(input.value);
    if (!name) { input.focus(); return; }
    S.name = name; S.named = true; S.editing = false;
    store.set(NAME_KEY, name); // this phone only: nothing is sent anywhere but the screen
    input.blur();
    net.send('pad-name', { name });
    if (!S.seat) S.phase = 'seat';
    render();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const join = tap(S.editing ? 'Save' : 'Join', go, 'go');
  const kids = [h('div', { class: 'pd-row' }, input, join)];
  if (S.editing) kids.push(tap('Cancel', () => { S.editing = false; render(); }));
  setTimeout(() => { if (!S.name) input.focus(); }, 50);
  return screen(S.editing ? 'Change your name' : 'Your name', 'Shown above your view on the TV. It stays on this phone only.', ...kids);
}

function carScreen(car, seat) {
  const pick = (a) => net.send('pad-pick', { action: a });
  const stats = h('div', { class: 'pd-stats' });
  for (const [k, v] of Object.entries(car.stats || {})) stats.append(h('span', { text: k }), h('u', {}, h('i', { style: `width:${Math.round((Number(v) / 10) * 100)}%` })));
  const ready = !!seat.ready;
  return h('div', { class: 'pd-screen' },
    h('div', { class: 'pd-row' }, seatChip(), tap('Name', () => { S.editing = true; render(); }, 'small')),
    h('div', { class: 'pd-pick' },
      tap(svg(ICON.left), () => pick('left'), ready ? '' : ''),
      h('div', { class: 'pd-car' }, h('b', { text: car.name }), h('small', { text: car.tagline || '' }), stats),
      tap(svg(ICON.right), () => pick('right'))),
    ready
      ? h('div', { class: 'pd-row' }, h('span', { class: 'pd-ready', text: seat.waiting ? 'Ready · ' + seat.waiting : 'Ready' }), tap('Change', () => pick('back')))
      : tap('Ready', () => pick('ok'), 'go'));
}

function mapScreen(seat) {
  if (!seat.lead) return screen(seat.trackName || 'Picking the map', 'Player 1 is picking the map.');
  const row = (label, key, value) => h('div', { class: 'pd-pick' },
    tap(svg(ICON.left), () => net.send('pad-pick', { action: 'left', row: key })),
    h('div', { class: 'pd-car' }, h('small', { text: label }), h('b', { text: value || '' })),
    tap(svg(ICON.right), () => net.send('pad-pick', { action: 'right', row: key })));
  return h('div', { class: 'pd-screen' },
    seatChip(),
    row('Map', 'map', seat.trackName),
    h('div', { class: 'pd-row' },
      tap(String(seat.weather || 'Weather'), () => net.send('pad-pick', { action: 'right', row: 'weather' })),
      tap((seat.laps || 3) + ' laps', () => net.send('pad-pick', { action: 'right', row: 'laps' })),
      tap('Back', () => net.send('pad-pick', { action: 'back' })),
      tap('Start', () => net.send('pad-pick', { action: 'ok' }), 'go')));
}

function resultsScreen(seat) {
  const place = seat.place ? ordinal(seat.place) + ' place' : 'Race over';
  if (!seat.lead) {
    return screen(place, 'Player 1 picks what comes next.', tap('Change name', () => { S.editing = true; render(); }));
  }
  const act = (a) => net.send('pad-pick', { action: a });
  return screen(place, 'What next?',
    h('div', { class: 'pd-row' }, tap('Again', () => act('again'), 'go'), tap('Change map', () => act('map')), tap('Change cars', () => act('cars'))),
    h('div', { class: 'pd-row' }, tap('Change name', () => { S.editing = true; render(); }), tap('End split screen', () => act('quit'))));
}

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

function raceScreen() {
  // top: where the car is, the steering switch, tilt
  const place = h('span'), lap = h('span'), item = h('span');
  hudEls = { place, lap, item, itemB: null, itemArt: null, itemName: null, ult: null, ultArt: null, ultName: null, meter: null, itemId: '', pw: '', ready: false };
  const seg = h('div', { class: 'pd-seg' });
  for (const [mode, label] of [['arrows', 'Arrows'], ['wheel', 'Wheel']]) {
    const b = h('button', { type: 'button', class: S.steerMode === mode ? 'on' : '', text: label });
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.steerMode !== mode) { S.steerMode = mode; store.set(MODE_KEY, mode); ctl.left = ctl.right = false; ctl.wheelHeld = false; ctl.wheel = 0; render(); } });
    seg.append(b);
  }
  const tiltBtn = h('button', { type: 'button', class: 'pd-tilt' + (S.tilt ? ' on' : '') + (S.tiltOk ? '' : ' na'), text: S.tilt ? 'Tilt on' : 'Tilt' });
  tiltBtn.addEventListener('pointerdown', (e) => e.preventDefault()); // (no focus ring, no double-tap zoom)
  // a click, not pointerdown: iPhone only allows the motion question from a finished tap
  tiltBtn.addEventListener('click', () => {
    if (S.tiltOk) setTilt(!S.tilt);
    else { S.tiltNote = window.isSecureContext === false ? 'Tilt needs the https address of the game' : 'This browser has no tilt'; render(); }
  });
  const bar = h('div', { class: 'pd-bar' }, h('span', { class: 'pd-seat' }, h('i'), String(link ? link.seat + 1 : '')), h('div', { class: 'pd-hud' }, place, lap, item), seg, tiltBtn);

  // left: steering
  const steer = h('div', { class: 'pd-steer' });
  if (S.steerMode === 'arrows') {
    const l = hold(tap(svg(ICON.left), () => {}, 'pd-arrow'), () => { ctl.left = true; sendInput(); }, () => { ctl.left = false; sendInput(); });
    const r = hold(tap(svg(ICON.right), () => {}, 'pd-arrow'), () => { ctl.right = true; sendInput(); }, () => { ctl.right = false; sendInput(); });
    steer.append(l, r);
  } else {
    steer.append(wheelEl());
  }
  if (S.tilt) { tiltEl = h('div', { class: 'pd-tiltmark' }); steer.append(tiltEl); paintTilt(); }
  else if (S.tiltNote) steer.append(h('div', { class: 'pd-tiltmark note', text: S.tiltNote }));
  const lockTip = performance.now() < S.lockTipUntil
    ? h('div', { class: 'pd-locktip', text: 'Screen turning while you steer? Open Control Center and turn on Portrait Orientation Lock (the lock icon). The controller stays sideways.' })
    : null;

  // right: actions
  const act = (cls, icon, label) => h('button', { type: 'button', class: 'pd-btn pd-act ' + cls }, svg(icon), h('span', { text: label }));
  const brake = hold(act('brake', ICON.brake, 'Brake'), () => { ctl.brake = true; sendInput(); }, () => { ctl.brake = false; sendInput(); });
  const drift = hold(act('drift', ICON.drift, 'Drift'), () => { ctl.drift = true; sendInput(); }, () => { ctl.drift = false; sendInput(); });
  // Item: the picture and name of the item held ("No item" when empty). Ultimate: the car's own power, its meter,
  // and READY when it can be used.
  const itemArt = h('span', { class: 'art' }, svg(ICON.item)), itemName = h('span', { class: 'nm', text: 'No item' });
  const itemB = hold(h('button', { type: 'button', class: 'pd-btn pd-act item' }, itemArt, itemName), () => { ctl.fireN++; sendInput(); }, () => {});
  const ultArt = h('span', { class: 'art' }), ultName = h('span', { class: 'nm', text: 'Ultimate' });
  const meter = h('span', { class: 'meter' }, h('i'));
  const ult = h('button', { type: 'button', class: 'pd-btn pd-act ult' }, ultArt, ultName, meter);
  hold(ult, () => { ctl.specialN++; sendInput(); }, () => {});
  Object.assign(hudEls, { itemB, itemArt, itemName, ult, ultArt, ultName, meter: /** @type {HTMLElement} */ (meter.firstChild) });
  // thumbs rest on the bottom row (the two held buttons), the taps sit above them
  const acts = h('div', { class: 'pd-acts' }, itemB, ult, drift, brake);
  const deck = h('div', { class: 'pd-deck' }, steer, acts);

  const el = h('div', { class: 'pd-race' }, bar, deck);
  if (lockTip) el.append(lockTip);
  paintHud();
  return el;
}

/** a toy steering wheel in the car's colours (viewBox 200): chunky rim with grips, three spokes, a hub for the horn */
function wheelSvg() {
  const P = (a, r) => [100 + Math.sin(a) * r, 100 - Math.cos(a) * r];
  // moulded thumb grips at ten-to-two, and two small ones low down: bumps in the car's colour standing off the rim
  let grips = '';
  for (const [c, n] of [[-1.05, 5], [1.05, 5], [-2.55, 3], [2.55, 3]]) {
    for (let k = 0; k < n; k++) {
      const a = c + (k - (n - 1) / 2) * 0.13;
      const [x, y] = P(a, 82);
      grips += `<rect x="${(x - 4.6).toFixed(1)}" y="${(y - 14).toFixed(1)}" width="9.2" height="28" rx="4.6" transform="rotate(${((a * 180) / Math.PI).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    }
  }
  let bolts = '';
  for (let k = 0; k < 6; k++) { const [x, y] = P((k / 6) * Math.PI * 2 + 0.52, 41); bolts += `<circle cx="${x.toFixed(1)}" cy="${(y + 2).toFixed(1)}" r="3.4"/>`; }
  const ink = '#0b0e1a';
  return '<defs>' +
    '<linearGradient id="pdRimShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>' +
    '<linearGradient id="pdSpoke" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#d9cfb8"/></linearGradient>' +
    '<radialGradient id="pdHubShine" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient>' +
    '</defs>' +
    // the spokes: one moulded piece in cream plastic, a T under the rim
    `<g stroke="${ink}" stroke-width="4" stroke-linejoin="round">` +
    '<path d="M24 86Q60 80 76 84L76 118Q60 122 24 116Z" fill="url(#pdSpoke)"/><path d="M176 86Q140 80 124 84L124 118Q140 122 176 116Z" fill="url(#pdSpoke)"/>' +
    '<path d="M84 130h32l8 50Q100 186 76 180Z" fill="url(#pdSpoke)"/></g>' +
    // the rim: chunky navy plastic with a soft shine, outlined so it stands out on any background
    `<circle cx="100" cy="100" r="82" fill="none" stroke="${ink}" stroke-width="38"/>` +
    '<circle cx="100" cy="100" r="82" fill="none" stroke="#232b52" stroke-width="30"/>' +
    '<circle cx="100" cy="100" r="82" fill="none" stroke="url(#pdRimShade)" stroke-width="30"/>' +
    `<g style="fill:var(--car)" stroke="${ink}" stroke-width="2.6">${grips}</g>` +
    '<path d="M38 58A76 76 0 0 1 82 26" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>' +
    '<path d="M118 26A76 76 0 0 1 128 29" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="5" stroke-linecap="round"/>' +
    // the straight-ahead mark at the top
    `<rect x="92" y="5" width="16" height="26" rx="6" fill="#fff" stroke="${ink}" stroke-width="3"/>` +
    // the hub: a big glossy horn button in the car's colour
    `<circle cx="100" cy="102" r="47" fill="#1b2140" stroke="${ink}" stroke-width="4"/>` +
    `<g fill="#fff" fill-opacity=".85">${bolts}</g>` +
    `<circle cx="100" cy="102" r="33" style="fill:var(--car)" stroke="${ink}" stroke-width="4"/>` +
    '<circle cx="100" cy="102" r="31" fill="url(#pdHubShine)"/>' +
    `<g fill="#fff" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"><path d="M85 96v12h7l12 9V87l-12 9z"/><path d="M110 95a10 10 0 0 1 0 14M115 90a17 17 0 0 1 0 24" fill="none" stroke="#fff" stroke-width="4"/></g>`;
}

/**
 * The wheel. It steers by sliding the thumb sideways anywhere on the left half (from where it touched down), not by
 * going round a circle: precise near the middle, full lock a short slide away. The wheel turns with it and springs back
 * when the thumb lifts. A tap on the hub is the horn.
 */
function wheelEl() {
  const zone = h('div', { class: 'pd-wheelzone' });
  const wrap = h('div', { class: 'pd-wheel' });
  const rim = h('div', { class: 'rim' });
  rim.append(svg(wheelSvg(), '0 0 200 200'));
  // the slide rail under the wheel: where the thumb is now, from the middle (where it touched down) to full lock
  const knob = h('i', { class: 'knob' });
  const fill = h('b', { class: 'fill' });
  const rail = h('div', { class: 'pd-rail' }, h('span', { class: 'end l', text: '◀' }), h('div', { class: 'track' }, fill, h('u'), knob), h('span', { class: 'end r', text: '▶' }));
  const hint = h('div', { class: 'pd-wheelhint', text: 'Hold anywhere here and slide' });
  const paintRail = (v) => {
    knob.style.left = (50 + v * 50) + '%';
    fill.style.left = (v < 0 ? 50 + v * 50 : 50) + '%';
    fill.style.width = Math.abs(v) * 50 + '%';
  };
  wrap.append(rim);
  zone.append(wrap, rail, hint);
  let id = null, x0 = 0, y0 = 0, t0 = 0, onHub = false, moved = false;
  const DEAD = 0.04;
  const shape = (v) => { const a = Math.abs(v); if (a < DEAD) return 0; return Math.sign(v) * Math.pow((a - DEAD) / (1 - DEAD), 1.3); };
  zone.addEventListener('pointerdown', (e) => {
    if (id != null) return;
    e.preventDefault();
    id = e.pointerId;
    try { zone.setPointerCapture(id); } catch { /* old browsers */ }
    const p = local(e);
    x0 = p.x; y0 = p.y; t0 = performance.now(); moved = false;
    const r = wrap.getBoundingClientRect(); // (square: the same size turned or not)
    onHub = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < r.width * 0.22;
    ctl.wheelHeld = true; ctl.wheel = 0;
    rim.classList.remove('back');
    zone.classList.add('held');
    paintRail(0);
    if (onHub) wrap.classList.add('honk');
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const r = wrap.getBoundingClientRect();
    const p = local(e);
    if (Math.hypot(p.x - x0, p.y - y0) > 10) { moved = true; wrap.classList.remove('honk'); }
    // full lock after a slide of about a quarter of the wheel (a comfortable thumb move); past it the start point
    // follows the thumb, so sliding back always answers at once instead of first travelling through dead distance
    const span = r.width * 0.27;
    if (p.x - x0 > span) x0 = p.x - span;
    if (p.x - x0 < -span) x0 = p.x + span;
    const v = Math.max(-1, Math.min(1, (p.x - x0) / span));
    ctl.wheel = shape(v) * WHEEL_LOCK;
    rim.style.transform = `rotate(${ctl.wheel}deg)`;
    paintRail(shape(v));
    sendInput();
  });
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (onHub && !moved && performance.now() - t0 < 450 && e.type === 'pointerup') net.send('pad-horn', {});
    wrap.classList.remove('honk');
    zone.classList.remove('held');
    ctl.wheelHeld = false; ctl.wheel = 0; // springs back to the middle
    rim.classList.add('back');
    rim.style.transform = 'rotate(0deg)';
    paintRail(0);
    sendInput();
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  zone.addEventListener('lostpointercapture', up);
  return zone;
}

function paintTilt() {
  if (!tiltEl) return;
  const v = ctl.tiltSteer;
  tiltEl.textContent = Math.abs(v) < 0.02 ? 'Tilt · straight' : v > 0 ? 'Tilt ◀ ' + Math.round(v * 100) + '%' : 'Tilt ▶ ' + Math.round(-v * 100) + '%';
}

function paintHud() {
  if (!hudEls) return;
  const d = S.hud || {};
  hudEls.place.replaceChildren(h('b', { text: d.place ? ordinal(d.place) : '–' }), d.n ? ' / ' + d.n : '');
  hudEls.lap.textContent = d.laps ? `Lap ${Math.min(d.laps, d.lap || 1)}/${d.laps}` : '';
  hudEls.item.textContent = d.done ? 'Finished' : '';
  const E = hudEls;
  if (E.itemB && (d.item || '') !== E.itemId) {
    E.itemId = d.item || '';
    E.itemArt.innerHTML = E.itemId ? itemArtSvg(E.itemId) || '' : '';
    if (!E.itemArt.innerHTML) E.itemArt.replaceChildren(svg(ICON.item));
    E.itemName.textContent = E.itemId ? d.itemName || 'Item' : 'No item';
    E.itemB.classList.toggle('has', !!E.itemId);
    if (E.itemId) { E.itemB.classList.remove('pop'); void E.itemB.offsetWidth; E.itemB.classList.add('pop'); }
  }
  if (E.ult) {
    if ((d.pw || '') !== E.pw) { E.pw = d.pw || ''; E.ultArt.innerHTML = powerArtSvg(E.pw); }
    const ready = (d.meter || 0) >= 1;
    E.ultName.textContent = ready ? (d.pwName || 'Ultimate') + ' · Ready' : d.pwName || 'Ultimate';
    if (ready !== E.ready) { E.ready = ready; E.ult.classList.toggle('full', ready); }
  }
  if (E.meter) E.meter.style.width = Math.round(Math.min(1, d.meter || 0) * 100) + '%';
}

// stop the page from scrolling or zooming under a thumb
document.addEventListener('touchmove', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

render();
connect();
