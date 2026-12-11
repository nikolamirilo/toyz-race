// Headless (node) UI: the same API as the React UI (react/createUI.jsx), without any DOM. Used by createUI() when there is
// no document / root element, so game code can be imported and driven in node scripts.

import { createStore } from './storage.js';

export function createHeadlessUI() {
  const store = createStore();
  const noop = () => {};
  return {
    showMenu: noop, hideMenu: noop, showHUD: noop, hideHUD: noop, updateHUD: noop, showCountdown: noop,
    flashMessage: noop, popup: noop, screenFx: noop, showPause: noop, hidePause: noop, showResults: noop, hideResults: noop,
    showLobby: noop, updateLobby: noop, showMpError: noop, isLobbyVisible: () => false, getMenuScreen: () => null,
    getSelection: () => ({ mode: store.sel.mode, carId: store.sel.carId, trackId: store.sel.trackId, laps: store.sel.laps || 3, opponents: store.sel.opponents, difficulty: store.sel.difficulty, paintId: null }),
    getSettings: () => store.getSettings(),
    setCameraView: noop,
    requestTilt: () => Promise.resolve('unsupported'),
    touch: { active: false, throttle: 0, steer: 0, handbrake: false, fire: false, gas: false, special: false },
    records: store.records,
    isCapturingInput: () => false,
    destroy: noop,
  };
}
