// On-screen touch controls (markup: react/Touch.jsx) for phones / small tablets (html.tr-touch). Shown only while the HUD is up and no
// menu / pause / results layer is open. The integrator reads `state` (exposed as ui.touch) every frame.
//
// Pointer Events + pointer capture, so several fingers work at once (steer + gas + item). A finger that slides
// from one button onto its neighbour of the same group (left <-> right, gas <-> brake) switches without lifting.
// Hit-testing uses document.elementFromPoint, which is correct when the stage is CSS-rotated.
//
// Steering has three modes (settings.steerMode):
//   'buttons'  two big buttons, steer is -1 | 0 | 1
//   'slider'   the left thumb drags anywhere in the left pad: analog, the knob springs back on release
//   'tilt'     deviceorientation (roll of the phone); falls back to the slider until tilt events arrive
//              (no sensor, permission not asked yet or refused)

import { clamp, isRotated } from './util.js';

const GROUP = { left: 'steer', right: 'steer', gas: 'pedal', brake: 'pedal', drift: 'drift', fire: 'fire', special: 'special' };
const SLIDES = { steer: true, pedal: true };
const DEAD = 0.07; // slider dead zone (fraction of full lock)
const TILT_STALE_MS = 1500;

/** deviceorientation needs a permission on iOS; elsewhere the events simply start (or never do). */
function tiltPermissionApi() {
  /** @type {any} iOS adds a static requestPermission() */
  const D = typeof window !== 'undefined' ? window.DeviceOrientationEvent : undefined;
  return D && typeof D.requestPermission === 'function' ? D : null;
}
export const tiltSupported = () => typeof window !== 'undefined' && typeof window.DeviceOrientationEvent !== 'undefined';

/** Controller over the markup rendered by react/Touch.jsx (`node` = .tr-tc). */
/**
 * @param {any} node the .tr-tc root (its buttons carry expando fields)
 * @param {{ handlers?: Record<string, Function>, getSettings?: () => any, getAutoGas?: () => boolean, itemSlot?: Element, powerSlot?: Element }} opts
 */
export function createTouchControls(node, { handlers, getSettings, getAutoGas, itemSlot, powerSlot }) {
  const h = handlers || {};
  /**
   * Stable object: the integrator keeps a reference and polls it.
   * steer is a float in -1..1 (+1 = left); gas is the physical pedal only (auto-gas does not count).
   */
  const state = { active: false, throttle: 0, steer: 0, handbrake: false, fire: false, gas: false, special: false };

  const itemBtn = node.querySelector('.tr-tc-item');
  const itemIc = itemBtn.querySelector('i');
  const powerBtn = node.querySelector('.tr-tc-power');
  const powerIc = powerBtn.querySelector('i');
  const driftBtn = node.querySelector('.tr-tc-drift');
  const pad = node.querySelector('.tr-tc-pad');
  const rail = node.querySelector('.tr-tc-rail');
  const knob = node.querySelector('.tr-tc-knob');
  const bubble = node.querySelector('.tr-tc-tilt i');
  const buttons = Array.from(node.querySelectorAll('[data-tc]'));
  const adopt = (el, name) => {
    if (!el) return;
    el.setAttribute('data-tc', name);
    buttons.push(el);
  };
  adopt(itemSlot, 'fire'); // the HUD item slot doubles as a fire button
  adopt(powerSlot, 'special'); // ... and the HUD power widget as the POWER button
  buttons.forEach((b) => { b._tc = b.getAttribute('data-tc'); });

  const ptrs = new Map(); // pointerId -> { el, name, seq }
  let seq = 0;
  let auto = false;
  let mode = 'slider'; // the setting
  let sens = 0.5;
  let rev = false; // countdown running: the gas pedal is shown even under auto-gas (rocket start)
  let layoutAuto = null;

  // ---- analog steering
  let padPtr = null; // pointerId steering the pad
  let padOrigin = 0; // stage-axis coordinate of "straight ahead"
  let padR = 1; // px of travel for full lock
  let padSteer = 0;
  let tiltSteer = 0;
  let tiltAt = -1e9; // last usable deviceorientation event
  let tiltOn = false; // listener attached
  let tiltLive = false;
  let tiltAsked = false; // permission requested in this page load
  let tiltDenied = false;
  let tiltTimer = 0;
  let bubbleQ = null;

  const axis = (e) => (isRotated() ? e.clientY : e.clientX);

  function applySteer() {
    if (!state.active) { state.steer = 0; return; }
    if (mode === 'tilt' && tiltLive) state.steer = tiltSteer;
    else if (mode !== 'buttons') state.steer = padSteer;
  }

  function recompute() {
    let left = 0, right = 0, gas = false, brake = false, drift = false, fire = false, special = false;
    ptrs.forEach((p) => {
      if (p.name === 'left') left = Math.max(left, p.seq);
      else if (p.name === 'right') right = Math.max(right, p.seq);
      else if (p.name === 'gas') gas = true;
      else if (p.name === 'brake') brake = true;
      else if (p.name === 'drift') drift = true;
      else if (p.name === 'fire') fire = true;
      else if (p.name === 'special') special = true;
    });
    // two thumbs on both steer buttons: the later press wins. +1 = left (keyboard convention)
    if (mode === 'buttons') state.steer = left || right ? (left > right ? 1 : -1) : 0;
    else applySteer();
    state.throttle = !state.active ? 0 : brake ? -1 : gas || auto ? 1 : 0;
    state.gas = state.active && gas;
    state.handbrake = drift;
    state.fire = fire;
    state.special = special;
    // auto-gas hides the gas pedal, except during the countdown and for as long as it is still held after GO
    const la = auto && !rev && !gas;
    if (layoutAuto !== la) {
      layoutAuto = la;
      node.classList.toggle('auto', la);
    }
    for (let i = 0; i < buttons.length; i++) {
      const b = buttons[i];
      let on = false;
      ptrs.forEach((p) => { if (p.el === b) on = true; });
      if (b._on !== on) {
        b._on = on;
        b.classList.toggle('on', on);
      }
    }
  }

  function press(e) {
    if (!state.active) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const btn = e.currentTarget;
    e.preventDefault();
    askTiltOnce();
    try { btn.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event / already gone */ }
    ptrs.set(e.pointerId, { el: btn, name: btn._tc, seq: ++seq });
    recompute();
  }
  function move(e) {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const grp = GROUP[p.name];
    if (!SLIDES[grp]) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    /** @type {any} buttons carry their name in `_tc` */
    const btn = hit && hit.closest ? hit.closest('[data-tc]') : null;
    if (btn && btn !== p.el && GROUP[btn._tc] === grp) {
      p.el = btn;
      p.name = btn._tc;
      p.seq = ++seq;
      recompute();
    }
  }
  function release(e) {
    if (e.pointerId === padPtr) padRelease();
    if (ptrs.delete(e.pointerId)) recompute();
  }
  const stop = (e) => e.preventDefault();

  buttons.forEach((b) => {
    b.addEventListener('pointerdown', press);
    b.addEventListener('pointermove', move);
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('lostpointercapture', release);
    b.addEventListener('contextmenu', stop);
    // iOS: no long-press callout / magnifier / double-tap zoom on the pads
    b.addEventListener('touchstart', (e) => { if (state.active && e.cancelable) e.preventDefault(); }, { passive: false });
  });

  // ---- slider pad: relative ("floating") — where the thumb lands is straight ahead, the rail slides under it
  function setKnob(px, animate) {
    knob.classList.toggle('spring', !!animate);
    knob.style.transform = 'translateX(' + px.toFixed(1) + 'px)';
  }
  function padSet(off) {
    const v = clamp(off / padR, -1, 1);
    const a = Math.abs(v);
    padSteer = a <= DEAD ? 0 : -Math.sign(v) * ((a - DEAD) / (1 - DEAD)); // drag right = steer right = negative
    setKnob(v * padR, false);
    applySteer();
  }
  function padPress(e) {
    if (!state.active || mode === 'buttons' || padPtr != null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    askTiltOnce();
    if (mode === 'tilt' && tiltLive) return;
    try { pad.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
    padPtr = e.pointerId;
    const r = pad.getBoundingClientRect();
    const lx = isRotated() ? e.clientY - r.top : e.clientX - r.left; // position along the pad's own x axis
    const home = rail.offsetLeft + rail.offsetWidth / 2;
    const shift = clamp(lx - home, -rail.offsetLeft, pad.clientWidth - rail.offsetLeft - rail.offsetWidth);
    padR = Math.max(12, (rail.offsetWidth - knob.offsetWidth) / 2);
    rail.classList.remove('spring');
    rail.style.transform = 'translateX(' + shift.toFixed(1) + 'px)';
    // the rail could not follow all the way to the edge of the pad: the knob starts off-centre under the thumb
    const off = clamp(lx - (home + shift), -padR, padR);
    padOrigin = axis(e) - off;
    pad.classList.add('on');
    padSet(off);
  }
  function padMove(e) {
    if (e.pointerId !== padPtr) return;
    let off = axis(e) - padOrigin;
    // past full lock the neutral point is dragged along, so reversing responds at once
    if (off > padR) { padOrigin += off - padR; off = padR; } else if (off < -padR) { padOrigin += off + padR; off = -padR; }
    padSet(off);
  }
  function padRelease() {
    if (padPtr == null) return;
    padPtr = null;
    padSteer = 0;
    pad.classList.remove('on');
    setKnob(0, true);
    rail.classList.add('spring');
    rail.style.transform = '';
    applySteer();
  }
  pad.addEventListener('pointerdown', padPress);
  pad.addEventListener('pointermove', padMove);
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);
  pad.addEventListener('lostpointercapture', release);
  pad.addEventListener('contextmenu', stop);
  pad.addEventListener('touchstart', (e) => { if (state.active && e.cancelable) e.preventDefault(); }, { passive: false });

  // ---- tilt
  function onTilt(e) {
    if (e.beta == null || e.gamma == null) return;
    const b = (e.beta * Math.PI) / 180;
    const g = (e.gamma * Math.PI) / 180;
    // gravity in device coordinates (x = right, y = top of the device in portrait)
    const gx = Math.cos(b) * Math.sin(g);
    const gy = -Math.sin(b);
    // "stage right" in device coordinates: depends on how the browser turned the page, plus our own CSS rotation
    const so = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : window.orientation;
    let q = (((Math.round((so || 0) / 90) % 4) + 4) % 4) + (isRotated() ? 1 : 0);
    q %= 4;
    const rx = q === 0 ? 1 : q === 2 ? -1 : 0;
    const ry = q === 1 ? -1 : q === 3 ? 1 : 0;
    const deg = (Math.asin(clamp(gx * rx + gy * ry, -1, 1)) * 180) / Math.PI; // + = right side down
    const full = 40 - 28 * sens;
    const dead = 1.5;
    const a = Math.abs(deg);
    const v = a <= dead ? 0 : -Math.sign(deg) * Math.min(1, (a - dead) / (full - dead));
    tiltSteer += (v - tiltSteer) * 0.4;
    if (Math.abs(tiltSteer) < 0.004) tiltSteer = 0;
    tiltAt = performance.now();
    if (!tiltLive) setTiltLive(true);
    applySteer();
    const bq = Math.round(tiltSteer * 40);
    if (bq !== bubbleQ) {
      bubbleQ = bq;
      bubble.style.transform = 'translateX(' + (-bq * 6.5).toFixed(1) + '%)';
    }
  }
  function setTiltLive(on) {
    if (tiltLive === on) return;
    tiltLive = on;
    node.classList.toggle('tilt-live', on);
    if (on) padRelease();
    else tiltSteer = 0;
    applySteer();
  }
  function tiltListen(on) {
    if (on === tiltOn) return;
    tiltOn = on;
    if (on) {
      window.addEventListener('deviceorientation', onTilt);
      tiltTimer = setInterval(() => { if (tiltLive && performance.now() - tiltAt > TILT_STALE_MS) setTiltLive(false); }, 500);
    } else {
      window.removeEventListener('deviceorientation', onTilt);
      clearInterval(tiltTimer);
      setTiltLive(false);
    }
  }
  /**
   * Ask for the motion sensor (iOS shows a prompt; must run inside a tap). Resolves 'granted' | 'denied' | 'unsupported'.
   * Browsers without the permission API answer 'granted': the events simply start, or the slider stays.
   */
  function requestTilt() {
    if (!tiltSupported()) return Promise.resolve('unsupported');
    const api = tiltPermissionApi();
    tiltAsked = true;
    if (!api) return Promise.resolve('granted');
    let p;
    try { p = api.requestPermission(); } catch (err) { p = Promise.reject(err); }
    return Promise.resolve(p).then((r) => (r === 'granted' ? 'granted' : 'denied'), () => 'denied').then((r) => {
      tiltDenied = r === 'denied';
      node.classList.toggle('tilt-denied', tiltDenied);
      return r;
    });
  }
  /** first tap on any control in tilt mode: the permission prompt needs a user gesture */
  function askTiltOnce() {
    if (mode !== 'tilt' || tiltAsked || tiltLive) return;
    requestTilt();
  }

  // safety net: a finger lifted anywhere always releases its button, capture or not
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  node.addEventListener('contextmenu', stop);

  node.querySelectorAll('[data-act]').forEach((b) => {
    const name = b.getAttribute('data-act');
    b.addEventListener('click', (e) => {
      e.preventDefault();
      if (state.active && h[name]) h[name]();
    });
  });

  function readSettings() {
    const s = (getSettings && getSettings()) || {};
    auto = getSettings ? !!s.autoGas : !!(getAutoGas && getAutoGas());
    const m = s.steerMode === 'buttons' || s.steerMode === 'tilt' ? s.steerMode : 'slider';
    sens = typeof s.tiltSensitivity === 'number' ? clamp(s.tiltSensitivity, 0, 1) : 0.5;
    if (m !== mode || !node._tcMode) {
      mode = m;
      node._tcMode = m;
      node.classList.toggle('m-buttons', m === 'buttons');
      node.classList.toggle('m-slider', m === 'slider');
      node.classList.toggle('m-tilt', m === 'tilt');
      padRelease();
    }
    tiltListen(state.active && mode === 'tilt');
  }

  let itemKey = null;
  let powerOn = null, powerReady = null, powerIcon = null, air = null;
  return {
    node,
    state,
    requestTilt,
    setActive(on) {
      on = !!on;
      if (state.active !== on) {
        state.active = on;
        node.classList.toggle('on', on);
        ptrs.clear();
        padRelease();
        if (!on) rev = false;
      }
      readSettings();
      recompute();
    },
    /** settings changed (Options): steer mode, auto-gas, tilt sensitivity */
    refresh() {
      readSettings();
      recompute();
    },
    /** the 3-2-1 countdown is running: show the gas pedal even under auto-gas, so a rocket start is possible */
    setCountdown(on) {
      on = !!on && state.active;
      if (rev === on) return;
      rev = on;
      node.classList.toggle('rev', on);
      recompute();
    },
    /** held item (ITEMS entry) or null: shown on the round ITEM button */
    setItem(item, level) {
      const key = item ? (item.id || item.name || '?') + (level === 2 ? '+' : '') : '';
      if (key === itemKey) return;
      itemKey = key;
      itemIc.textContent = item ? item.icon || '?' : '';
      itemBtn.classList.toggle('empty', !item);
      itemBtn.classList.toggle('lvl2', !!item && level === 2);
    },
    /** style meter: null hides the POWER button, `ready` makes it glow */
    setPower(meter, ready, special) {
      const on = meter != null;
      if (on !== powerOn) {
        powerOn = on;
        node.classList.toggle('has-power', on);
        if (!on) {
          ptrs.forEach((p, id) => { if (p.name === 'special') ptrs.delete(id); });
          recompute();
        }
      }
      ready = on && !!ready;
      if (ready !== powerReady) {
        powerReady = ready;
        powerBtn.classList.toggle('ready', ready);
      }
      const ic = (special && special.icon) || '★';
      if (ic !== powerIcon) {
        powerIcon = ic;
        powerIc.textContent = ic;
      }
    },
    /** in the air the Drift button is the trick button */
    setAirborne(on) {
      on = !!on;
      if (on === air) return;
      air = on;
      driftBtn.classList.toggle('air', on);
    },
    destroy() {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      tiltListen(false);
    },
  };
}
