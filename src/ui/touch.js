// On-screen touch controls (markup: react/Touch.jsx) for phones / small tablets (html.tr-touch). Shown only while the HUD is up and no
// menu / pause / results layer is open. The integrator reads `state` (exposed as ui.touch) every frame.
//
// Pointer Events + pointer capture, so several fingers work at once (steer + gas + item). A finger that slides
// from one button onto its neighbour of the same group (left <-> right, gas <-> brake) switches without lifting.
// Hit-testing uses document.elementFromPoint, which is correct when the stage is CSS-rotated.
//
// Steering is two buttons, steer is -1 | 0 | 1: the car goes straight unless a steer button is held.

import { itemArtSvg } from './itemArt.js';
import { powerIconSvg, ITEM_COLOR } from './gameIcons.js';

const GROUP = { left: 'steer', right: 'steer', brake: 'pedal', drift: 'drift', fire: 'fire', special: 'special' };
const SLIDES = { steer: true };

/** Controller over the markup rendered by react/Touch.jsx (`node` = .tr-tc). */
/**
 * @param {any} node the .tr-tc root (its buttons carry expando fields)
 * @param {{ handlers?: Record<string, Function>, getSettings?: () => any, itemSlot?: Element, powerSlot?: Element }} opts
 */
export function createTouchControls(node, { handlers, itemSlot, powerSlot }) {
  const h = handlers || {};
  /**
   * Stable object: the integrator keeps a reference and polls it.
   * steer is -1 | 0 | 1 (+1 = left); throttle is always on unless brake is held; gas is always false (no pedal).
   */
  const state = { active: false, throttle: 0, steer: 0, handbrake: false, fire: false, gas: false, special: false };

  const itemBtn = node.querySelector('.tr-tc-item');
  const itemIc = itemBtn.querySelector('i');
  const powerBtn = node.querySelector('.tr-tc-power');
  const powerIc = powerBtn.querySelector('i');
  const driftBtn = node.querySelector('.tr-tc-drift');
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
  // There is no gas pedal on a phone: the car always accelerates by itself (brake overrides it). During the
  // countdown it does not, so the start is neither a rocket start nor a burnout (see the frame loop in main.js).
  node.classList.add('auto');

  function recompute() {
    let left = 0, right = 0, brake = false, drift = false, fire = false, special = false;
    ptrs.forEach((p) => {
      if (p.name === 'left') left = Math.max(left, p.seq);
      else if (p.name === 'right') right = Math.max(right, p.seq);
      else if (p.name === 'brake') brake = true;
      else if (p.name === 'drift') drift = true;
      else if (p.name === 'fire') fire = true;
      else if (p.name === 'special') special = true;
    });
    // two thumbs on both steer buttons: the later press wins. +1 = left (keyboard convention)
    state.steer = state.active && (left || right) ? (left > right ? 1 : -1) : 0;
    state.throttle = !state.active ? 0 : brake ? -1 : 1;
    state.gas = false; // (no pedal: the countdown reads this as "not pressed")
    state.handbrake = drift;
    state.fire = fire;
    state.special = special;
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

  let itemKey = null;
  let powerOn = null, powerReady = null, powerIcon = null, air = null;
  return {
    node,
    state,
    setActive(on) {
      on = !!on;
      if (state.active !== on) {
        state.active = on;
        node.classList.toggle('on', on);
        ptrs.clear();
      }
      recompute();
    },
    /** settings changed (Options) */
    refresh() {
      recompute();
    },
    /** (kept for the callers: there is no gas pedal to show during the countdown any more) */
    setCountdown() {},
    /** held item (ITEMS entry) or null: shown on the round ITEM button */
    setItem(item, level) {
      const key = item ? (item.id || item.name || '?') + (level === 2 ? '+' : '') : '';
      if (key === itemKey) return;
      itemKey = key;
      const art = item ? itemArtSvg(item.id) : '';
      if (art) itemIc.innerHTML = art;
      else itemIc.textContent = item ? item.icon || '?' : '';
      itemBtn.style.setProperty('--ic', (item && ITEM_COLOR[item.id]) || '#ffd23f');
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
      const ic = (special && (special.id || special.icon)) || '★';
      if (ic !== powerIcon) {
        powerIcon = ic;
        if (special && special.id) powerIc.innerHTML = powerIconSvg(special.id);
        else powerIc.textContent = ic;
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
    },
  };
}
