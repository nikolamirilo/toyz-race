// Toyz Race UI (React). Same imperative API as before (see CONTRACT.md, "src/ui/"), so src/main.js and the
// game loop drive it exactly as they did: ui.showMenu(), ui.updateHUD(data) every frame, ui.touch polled, ...
//
// Menus, pause, results and the PWA notices are React components over small external stores; the HUD and the
// touch controls render their markup with React and update the DOM directly (they change every frame).

import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useLayoutEffect, useRef } from 'react';
// UI typeface for buttons, menu tiles and the top bar (bundled, so it works offline too)
import '@fontsource-variable/outfit';
import { injectStyles } from '../styles.js';
import { createStore } from '../storage.js';
import { createHeadlessUI } from '../headless.js';
import { createHUD } from '../hud.js';
import { createTouchControls } from '../touch.js';
import { isTouch } from '../util.js';
import { createStoreHub, useStore } from './store.js';
import { makeKit } from './items.jsx';
import { createMenuModel } from './menuModel.js';
import { Menu } from './Menu.jsx';
import { Hud } from './Hud.jsx';
import { Touch } from './Touch.jsx';
import { createOverlays, Pause, Results } from './Overlays.jsx';
import { createChat, MpLayer, InviteToasts } from './Chat.jsx';
import { PwaLayer } from '../../pwa/PwaLayer.jsx';

function App({ hub, menu, overlays, chat, kit, bump, onMount, online, presence, handlers }) {
  useStore(hub);
  const hudRef = useRef(null);
  const fxRef = useRef(null);
  const touchRef = useRef(null);
  useLayoutEffect(() => onMount({ hud: hudRef.current, fx: fxRef.current, touch: touchRef.current }), [onMount]);
  return (
    <div className="tr-root">
      <Menu m={menu} kit={kit} bump={bump} />
      <Hud nodeRef={hudRef} fxRef={fxRef} />
      {/* on-screen controls (phones): above the HUD, below pause / results */}
      <Touch nodeRef={touchRef} />
      {/* multiplayer chat + spectator bar: over the HUD and the lobby, under pause / results */}
      <MpLayer chat={chat} menu={menu} touch={isTouch()} />
      <Pause pause={overlays.pause} kit={kit} />
      <Results results={overlays.results} kit={kit} online={online} />
      <PwaLayer menu={menu} overlays={overlays} />
      {presence ? <InviteToasts presence={presence} handlers={handlers} /> : null}
    </div>
  );
}

/** progress: the integrator's medals / unlocks / paints object (CONTRACT-FEEL.md 5.3); may be absent — then nothing is locked. */
/** online: the online client (src/online/index.js) in a build with the ONLINE flag; absent — no leaderboards, no profile. */
/** presence: friends' status, invites and the party (src/online/presence.js); absent — no friends screen. */
/**
 * @param {HTMLElement} root
 * @param {{ tracks?: any[], arenas?: any[], cars?: any[], items?: any[], handlers?: Record<string, Function>, progress?: any, online?: any, presence?: any }} [opts]
 */
export function createUI(root, { tracks = [], arenas = [], cars = [], items = [], handlers = {}, progress = null, online = null, presence = null } = {}) {
  // Headless (node) fallback: same API, no DOM.
  if (typeof document === 'undefined' || !root) return createHeadlessUI();
  const store = createStore();

  injectStyles();
  const hub = createStoreHub();
  // Every API call flushes React synchronously, so the DOM matches right away (the game reads it back,
  // e.g. getMenuScreen(), and a key press must act on what is on screen).
  let flushing = 0;
  const bump = () => hub.bump();
  const sync = (fn) => {
    if (flushing) return fn();
    let out;
    flushing++;
    try {
      flushSync(() => { out = fn(); });
    } finally {
      flushing--;
    }
    return out;
  };

  let touchc = null;
  const menu = createMenuModel({ tracks, arenas, cars, items, handlers, store, bump, progress, online, presence });
  const overlays = createOverlays({ handlers, bump });
  const { pause, results } = overlays;
  const sound = (n) => { if (handlers.onUiSound) handlers.onUiSound(n); };
  const kit = makeKit({ sound, bump });
  const chat = createChat({ handlers, bump: () => sync(bump) });

  let hud = null;
  const onMount = ({ hud: hudNode, fx, touch }) => {
    hud = createHUD(hudNode, fx);
    touchc = createTouchControls(touch, { handlers, getSettings: () => store.getSettings(), itemSlot: hud.itemEl, powerSlot: hud.powerEl });
  };

  const reactRoot = createRoot(root);
  flushSync(() => reactRoot.render(<App hub={hub} menu={menu} overlays={overlays} chat={chat} kit={kit} bump={bump} onMount={onMount} online={online} presence={presence} handlers={handlers} />));

  // a spectator has no car to drive: no on-screen controls
  const syncTouch = () => touchc.setActive(hud.visible && isTouch() && !menu.visible && !pause.visible && !results.visible && !chat.spectating);
  // src/core/stage.js toggles html.tr-touch: follow it (touch-only rows, link labels, on-screen controls)
  const classWatch = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => { syncTouch(); sync(bump); }) : null;
  if (classWatch) classWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Multiplayer needs the network: the menu greys it out while offline
  const onNet = () => sync(menu.onNetworkChange);
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  // something unlocked / a paint changed: repaint the menu
  if (progress && typeof progress.onChange === 'function') progress.onChange(() => sync(bump));
  // a lap reached the leaderboard, the profile changed: repaint (answers arrive at any time, so not synchronously)
  if (online && typeof online.onChange === 'function') online.onChange(bump);
  if (presence && typeof presence.onChange === 'function') presence.onChange(() => sync(bump));

  // Exactly one layer owns the keyboard: results > pause > menu. With none visible we do nothing at all.
  const activeLayer = () => (results.visible ? results : pause.visible ? pause : menu.visible ? menu : null);

  function onKeyDown(e) {
    // The chat input owns the keyboard while it has the focus; T opens it over the lobby or a race.
    const canOpen = !pause.visible && !results.visible && (menu.visible ? menu.current === 'lobby' : hud.visible);
    const typed = chat.handleKey(e, canOpen);
    if (typed) {
      if (typed === true) e.preventDefault();
      e.stopPropagation(); // keep the keys away from the menus and the game
      return;
    }
    const layer = activeLayer();
    if (!layer) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // A key press that itself opened this layer (e.g. the integrator's Esc -> showPause) must not also act on it.
    if (e.timeStamp && e.timeStamp < layer.shownAt) return;
    const res = sync(() => layer.handleKey(e));
    if (res === true) {
      e.preventDefault();
      e.stopPropagation();
    } else if (res === 'pass') {
      e.stopPropagation(); // typing in the name field: keep the keys away from game shortcuts
    }
  }
  window.addEventListener('keydown', onKeyDown, true);
  let revTimer = 0;

  return {
    /** opts: { joinCode } for screen 'mp' — pre-fills the join form and focuses "Join a game"; { trackId } for 'boards' */
    showMenu(screen = 'title', opts) {
      sync(() => {
        pause.hide();
        results.hide();
        menu.show(screen, opts);
      });
      syncTouch();
    },
    /** hides every menu screen, the multiplayer "Connecting…" state and the lobby included */
    hideMenu() { sync(menu.hide); syncTouch(); },

    // ---- multiplayer (CONTRACT-NET.md section 3)
    /** { code, joinUrls, isHost, players: [{ id, name, carId, isHost, isYou }], settings: { trackId, laps, difficulty, bots }, status } */
    showLobby(data) {
      sync(() => {
        pause.hide();
        results.hide();
        menu.showLobby(data);
      });
      syncTouch();
    },
    /** any subset of the showLobby shape (plus quick: { mode, startsAt, seats } | null, vote: { options, mine, go, voters, total } | null) */
    updateLobby(partial) { sync(() => menu.updateLobby(partial)); },
    /** what the relay offers beyond rooms: ['quick', 'presence', 'party'] shows Quick race and Ranked */
    setMpFeatures(list) { sync(() => menu.setMpFeatures(list)); },
    /** join a room by its code with the remembered car, no car screen (a friend's invite, the party leader's room) */
    joinRoom(code) { sync(() => menu.mpJoinCode(code)); syncTouch(); },
    isLobbyVisible() { return menu.visible && menu.current === 'lobby'; },
    /** leaves "Connecting…" / the lobby and shows the message on the mp screen so the user can retry */
    showMpError(message) {
      sync(() => {
        pause.hide();
        results.hide();
        menu.showMpError(message);
      });
      syncTouch();
    },
    // ---- multiplayer chat (session only, nothing is stored) and spectator bar
    /** { placement: 'lobby' | 'race' } shows the chat there; null hides it (lines are kept until clearChat) */
    setChat(opts) { sync(() => chat.set(opts)); },
    /** { name, text, self?, system? } — text is shown as plain text, at most 200 characters */
    addChat(line) { sync(() => chat.add(line)); },
    /** forget every chat line (leaving the room) */
    clearChat() { sync(chat.clear); },
    /** { name } of the car a spectator watches (◀ ▶ call handlers.onSpectate(-1 | 1)), or null */
    setSpectating(info) { sync(() => chat.setSpectating(info)); syncTouch(); },
    showHUD() { hud.show(); syncTouch(); },
    hideHUD() { hud.hide(); syncTouch(); touchc.setCountdown(false); },
    /**
     * Every frame. Original fields: speed, topSpeed, lap, laps, position, total, time, lapTime, bestLap, lastLap, item, wrongWay,
     * boost, minimap. Added (all optional; absent / null hides the widget): itemLevel (2 -> "x2"), meter 0..1, meterReady,
     * special { name, icon }, driftTier 0..3, driftCharge 0..1, draft 0..1, score, combo, comboTime 0..1, timeLeft (s, stunt),
     * elim { secondsLeft, alive, danger } | null, jammed, ghostDelta (s, + = behind), airborne (touch: Drift -> Trick).
     */
    updateHUD(data) {
      hud.update(data);
      if (!data) return;
      if (data.item !== undefined) touchc.setItem(data.item, data.itemLevel);
      touchc.setPower(data.meter, data.meterReady, data.special);
      touchc.setAirborne(data.airborne);
    },
    /** '3' | '2' | '1' | 'GO!'. While the digits run the touch gas pedal is shown even under auto-gas (rocket start). */
    showCountdown(text) {
      hud.showCountdown(text);
      clearTimeout(revTimer);
      const counting = /^\d+$/.test(String(text));
      touchc.setCountdown(counting);
      if (counting) revTimer = setTimeout(() => touchc.setCountdown(false), 2500);
    },
    flashMessage(text, ms) { hud.flashMessage(text, ms); },
    /** small stacking toast next to the car, e.g. popup('BACKFLIP', { kind: 'trick', points: 250 }). kind: 'trick' | 'boost' | 'bonus' | 'warn' */
    popup(text, opts) { hud.popup(text, opts); },
    /** full-screen overlay for `ms`: 'mud' (splats that slide off) | 'jam' (glitch) | 'flash' | 'squash' | 'dark' (Blackout) */
    screenFx(name, ms) { hud.screenFx(name, ms); },
    /** the player fired their ultimate: its name in its colour (0xRRGGBB), icon = svg markup */
    ultiBanner(name, color, iconSvg, gold) { hud.ultiBanner(name, color, iconSvg, gold); },
    /** a rival's ultimate reaches the player: who fired it and what, at the screen edge */
    ultiWarn(who, name, color, ms) { hud.ultiWarn(who, name, color, ms); },
    /** the player was hit by a rival's ultimate: a flash in its colour, "hit by <who> · <power>" */
    ultiHit(who, name, color, ms) { hud.ultiHit(who, name, color, ms); },
    /** what the player's ultimate did, e.g. ('Black Hole', 'caught 3 cars'), under the banner */
    ultiResult(name, text, color, iconSvg, ms) { hud.ultiResult(name, text, color, iconSvg, ms); },
    /** a lap done: seconds ahead (negative) or behind (positive) of the best lap so far; null hides it */
    lapDelta(sec) { hud.lapDelta(sec); },
    /** markers on the cars the player's ultimate hit: [{ x, y (0..1 of the screen), color, edge, a (rad) }] */
    ultiMarks(list) { hud.ultiMarks(list); },
    ticker(parts) { hud.ticker(parts); },
    replayLabel(caption) { hud.replayLabel(caption); },
    podiumLabel(list) { hud.podiumLabel(list); },
    /** the tutorial's coach panel (src/core/tutorial.js); null hides it */
    coach(view) { hud.coach(view); },
    /** a "beat my lap" link was opened: the main menu offers the race */
    openGhostLink(code) { if (menu.openGhostLink) menu.openGhostLink(code); },
    /** from the title into the game, as "Press start" does (an online build asks a new player for a name first) */
    enterMain() {
      sync(() => { pause.hide(); results.hide(); menu.show('title'); menu.start(true); });
      syncTouch();
    },
    /** opts: { multiplayer: true } -> title "Menu", Resume / Leave race (onQuit), no Restart */
    showPause(opts) {
      if (!pause.visible) sync(() => pause.show(opts));
      syncTouch();
    },
    hidePause() { sync(pause.hide); syncTouch(); },
    showResults(data) {
      sync(() => {
        pause.hide();
        results.show(data);
      });
      syncTouch();
    },
    hideResults() { sync(results.hide); syncTouch(); },
    /** multiplayer results: a newer { vote, quick } (no-op when no multiplayer results are open) */
    updateResults(partial) { sync(() => results.update(partial)); },
    /** { masterVolume, musicVolume, sfxVolume, quality, playerName, cameraShake, cameraView, autoGas, frameRate } */
    getSettings() { return store.getSettings(); },
    /** persist the in-race camera view ('close' | 'medium' | 'far') chosen with C / the camera button */
    setCameraView(v) {
      store.settings.cameraView = v;
      store.saveSettings();
      sync(bump); // the Options screen shows it
    },
    /**
     * On-screen touch controls, polled by the integrator every frame (stable object, never replaced):
     * { active: bool — controls are on screen, throttle: -1|0|1, steer: -1|0|1 (+1 = left),
     *   handbrake: bool, fire: bool (held), gas: bool — the gas pedal is physically held, special: bool (POWER held) }
     * With the "Auto accelerate" option on, throttle is 1 unless BRAKE is held (-1); `gas` never counts auto-gas.
     * Top-edge buttons call handlers.onPauseRequest() / onCameraRequest() / onResetRequest().
     */
    touch: touchc.state,
    records: store.records,

    // ---- extras beyond the contract
    /** true while menu / pause / results owns the keyboard */
    isCapturingInput() { return !!activeLayer() || chat.typing(); },
    /** current menu screen name or null: 'title' | 'main' | 'car' | 'track' | 'options' | 'controls' | 'mp' | 'lobby' | 'boards' | 'profile' */
    getMenuScreen() { return menu.visible ? menu.current : null; },
    /** remembered menu selections: { mode, carId, trackId, laps, opponents, difficulty } */
    getSelection() { return menu.getSelection(); },
    destroy() {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
      if (classWatch) classWatch.disconnect();
      clearTimeout(revTimer);
      touchc.destroy();
      hud.destroy();
      reactRoot.unmount();
    },
  };
}
