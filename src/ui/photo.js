// Toyz Race — photo mode (from the pause menu of a single-player race, where the world holds still).
// A free camera around any car, a filter, a frame, stickers and the logo; then Save or Share the picture.
//
// Plain DOM inside .tr-root (it is one self-contained screen with its own pointer handling). The integrator calls
// update(dt) each frame while it is open and afterRender() right after drawing: a photo is copied off the WebGPU
// canvas in the same task as the render, before the browser presents it.
import * as THREE from 'three';
import { stage } from '../core/stage.js';
import { FILTERS, FRAMES, STICKERS, drawDecor, drawSticker, filterPixels } from './photoArt.js';

const TABS = [['camera', 'Camera'], ['filter', 'Filter'], ['frame', 'Frame'], ['stickers', 'Stickers']];
const MAX_STICKERS = 12;
const MAX_SIDE = 2560;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

/**
 * @param {{ host: HTMLElement, canvas: HTMLCanvasElement, camera: THREE.PerspectiveCamera, play?: (name: string) => void, onClose?: () => void }} o
 */
export function createPhotoMode({ host, canvas, camera, play = () => {}, onClose = () => {} }) {
  const root = h('div', 'tr-photo');
  root.innerHTML = `
    <canvas class="tr-ph-decor"></canvas>
    <div class="tr-ph-stage"></div>
    <div class="tr-ph-ui">
      <div class="tr-ph-top">
        <button class="tr-ph-b" data-a="back">Back</button>
        <b>Photo mode</b>
        <span class="tr-ph-hint"><span class="tr-if-keys">Drag to look around · right drag to move · scroll to zoom</span><span class="tr-if-touch">Drag to look around · two fingers to move and zoom</span></span>
      </div>
      <div class="tr-ph-panel">
        <div class="tr-ph-tabs">${TABS.map(([id, name]) => `<button class="tr-ph-tab" data-tab="${id}">${name}</button>`).join('')}</div>
        <div class="tr-ph-body"></div>
      </div>
      <div class="tr-ph-actions">
        <button class="tr-ph-b" data-a="hide">Hide buttons</button>
        <button class="tr-ph-b go" data-a="shoot">Take photo</button>
      </div>
    </div>
    <div class="tr-ph-flash"></div>
    <div class="tr-ph-result">
      <div class="tr-ph-card">
        <img alt="Your photo" />
        <div class="tr-ph-row">
          <button class="tr-ph-b go" data-a="save">Save</button>
          <button class="tr-ph-b" data-a="share">Share</button>
          <button class="tr-ph-b" data-a="again">Back to camera</button>
        </div>
        <small></small>
      </div>
    </div>`;
  host.appendChild(root);
  const decor = /** @type {HTMLCanvasElement} */ (root.querySelector('.tr-ph-decor'));
  const stageEl = /** @type {HTMLElement} */ (root.querySelector('.tr-ph-stage'));
  const body = /** @type {HTMLElement} */ (root.querySelector('.tr-ph-body'));
  const resultEl = /** @type {HTMLElement} */ (root.querySelector('.tr-ph-result'));
  const resultImg = /** @type {HTMLImageElement} */ (resultEl.querySelector('img'));
  const resultNote = /** @type {HTMLElement} */ (resultEl.querySelector('small'));
  const shareBtn = /** @type {HTMLElement} */ (resultEl.querySelector('[data-a="share"]'));
  const flashEl = /** @type {HTMLElement} */ (root.querySelector('.tr-ph-flash'));

  const st = {
    open: false, tab: 'camera', filter: 'none', frame: 'none', logo: true, hidden: false,
    /** @type {{ id: string, x: number, y: number, size: number, rot: number }[]} */ stickers: [],
    selected: -1,
    yaw: 0, pitch: 0.3, dist: 8, fov: 45, tilt: 0, pan: new THREE.Vector3(),
    /** @type {{ name: string, pos: () => THREE.Vector3 }[]} */ targets: [],
    target: 0, caption: '', sub: '', mirror: false,
    dirty: true, pending: false,
    /** @type {{ blob: Blob, url: string, name: string } | null} */ shot: null,
  };
  let saved = null;
  const _t = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();

  // ------------------------------------------------------------------ panel contents
  const chip = (label, on, attrs) => `<button class="tr-ph-chip${on ? ' on' : ''}" ${attrs}>${label}</button>`;
  function stickerThumb(id) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    drawSticker(c.getContext('2d'), id, 48, 48, 78, 0);
    return c.toDataURL();
  }
  let thumbs = null;
  function renderBody() {
    root.querySelectorAll('.tr-ph-tab').forEach((b) => b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.tab === st.tab));
    if (st.tab === 'camera') {
      const t = st.targets[st.target];
      body.innerHTML = `
        <label class="tr-ph-sl"><span>Zoom</span><input type="range" min="15" max="80" step="1" value="${Math.round(95 - st.fov)}" data-s="zoom" /></label>
        <label class="tr-ph-sl"><span>Tilt</span><input type="range" min="-30" max="30" step="1" value="${Math.round((st.tilt * 180) / Math.PI)}" data-s="tilt" /></label>
        <div class="tr-ph-row">
          ${st.targets.length > 1 ? `<button class="tr-ph-chip" data-a="next">Car: ${t ? escapeHtml(t.name) : ''}</button>` : ''}
          <button class="tr-ph-chip" data-a="reset">Reset</button>
        </div>`;
    } else if (st.tab === 'filter') {
      body.innerHTML = `<div class="tr-ph-row">${FILTERS.map((f) => chip(f.name, f.id === st.filter, `data-filter="${f.id}"`)).join('')}</div>`;
    } else if (st.tab === 'frame') {
      body.innerHTML = `<div class="tr-ph-row">${FRAMES.map((f) => chip(f.name, f.id === st.frame, `data-frame="${f.id}"`)).join('')}</div>
        <div class="tr-ph-row">${chip('Logo: ' + (st.logo ? 'On' : 'Off'), st.logo, 'data-a="logo"')}</div>`;
    } else {
      if (!thumbs) thumbs = Object.fromEntries(STICKERS.map((s) => [s.id, stickerThumb(s.id)]));
      const sel = st.selected >= 0;
      body.innerHTML = `<div class="tr-ph-row tray">${STICKERS.map((s) => `<button class="tr-ph-st" data-sticker="${s.id}" aria-label="${s.name}"><img src="${thumbs[s.id]}" alt="" /></button>`).join('')}</div>
        <div class="tr-ph-row">
          <button class="tr-ph-chip${sel ? '' : ' off'}" data-a="smaller">Smaller</button>
          <button class="tr-ph-chip${sel ? '' : ' off'}" data-a="bigger">Bigger</button>
          <button class="tr-ph-chip${sel ? '' : ' off'}" data-a="turn">Turn</button>
          <button class="tr-ph-chip${sel ? '' : ' off'}" data-a="remove">Remove</button>
          <button class="tr-ph-chip${st.stickers.length ? '' : ' off'}" data-a="clear">Clear all</button>
        </div>
        <small class="tr-ph-note">${st.stickers.length ? 'Drag a sticker to move it.' : 'Pick a sticker, then drag it into place.'}</small>`;
    }
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function applyFilter() {
    const f = FILTERS.find((x) => x.id === st.filter);
    canvas.style.filter = st.open && f && f.css ? f.css : '';
  }
  function setHidden(on) {
    st.hidden = on;
    root.classList.toggle('bare', on);
    st.dirty = true;
  }

  // ------------------------------------------------------------------ actions
  function act(a) {
    if (a === 'back') { close(); return; }
    if (a === 'hide') { setHidden(true); return; }
    if (a === 'shoot') { shoot(); return; }
    if (a === 'next') { st.target = (st.target + 1) % st.targets.length; st.pan.set(0, 0, 0); play('ui-move'); }
    else if (a === 'reset') { resetCamera(); play('ui-back'); }
    else if (a === 'logo') { st.logo = !st.logo; play('ui-move'); }
    else if (a === 'clear') { st.stickers.length = 0; st.selected = -1; play('ui-back'); }
    else if (st.selected >= 0) {
      const s = st.stickers[st.selected];
      if (a === 'smaller') s.size = clamp(s.size / 1.2, 0.07, 0.7);
      else if (a === 'bigger') s.size = clamp(s.size * 1.2, 0.07, 0.7);
      else if (a === 'turn') s.rot += Math.PI / 12;
      else if (a === 'remove') { st.stickers.splice(st.selected, 1); st.selected = -1; }
      play('ui-move');
    }
    st.dirty = true;
    renderBody();
  }
  function resetCamera() {
    st.pan.set(0, 0, 0);
    st.tilt = 0; st.fov = 45; st.dist = 7.5; st.pitch = 0.28; st.yaw += 0;
  }
  root.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
    if (!b || !st.open) return;
    const d = b.dataset;
    if (d.tab) { st.tab = d.tab; play('ui-move'); renderBody(); return; }
    if (d.filter) { st.filter = d.filter; applyFilter(); play('ui-move'); renderBody(); return; }
    if (d.frame) { st.frame = d.frame; st.dirty = true; play('ui-move'); renderBody(); return; }
    if (d.sticker) {
      if (st.stickers.length >= MAX_STICKERS) st.stickers.shift();
      st.stickers.push({ id: d.sticker, x: 0.5 + (Math.random() - 0.5) * 0.5, y: 0.36 + (Math.random() - 0.5) * 0.3, size: 0.19, rot: (Math.random() - 0.5) * 0.4 });
      st.selected = st.stickers.length - 1;
      st.dirty = true;
      play('ui-select');
      renderBody();
      return;
    }
    if (d.a === 'save') { saveShot(); return; }
    if (d.a === 'share') { shareShot(); return; }
    if (d.a === 'again') { closeResult(); return; }
    if (d.a) act(d.a);
  });
  root.addEventListener('input', (e) => {
    const i = /** @type {HTMLInputElement} */ (e.target);
    if (!i.dataset || !i.dataset.s) return;
    if (i.dataset.s === 'zoom') st.fov = clamp(95 - Number(i.value), 15, 80);
    else if (i.dataset.s === 'tilt') st.tilt = (Number(i.value) * Math.PI) / 180;
  });

  // ------------------------------------------------------------------ pointers (camera + stickers)
  /** client point -> stage point (the stage is CSS-rotated on an upright phone) */
  const local = (e) => (stage.rotated ? { x: e.clientY, y: window.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY });
  /** @type {Map<number, { x: number, y: number, btn: number, shift: boolean }>} */
  const pts = new Map();
  let drag = null; // { sticker: index } | { cam: true }
  let pinch = 0, moved = 0;
  function stickerAt(p) {
    const W = stage.width, H = stage.height;
    for (let i = st.stickers.length - 1; i >= 0; i--) {
      const s = st.stickers[i];
      if (Math.hypot(p.x - s.x * W, p.y - s.y * H) < s.size * H * 0.55) return i;
    }
    return -1;
  }
  function orbit(dx, dy) {
    st.yaw -= (st.mirror ? -dx : dx) * 0.006;
    st.pitch = clamp(st.pitch + dy * 0.005, -0.12, 1.45);
  }
  function panBy(dx, dy) {
    camera.updateMatrixWorld();
    _r.setFromMatrixColumn(camera.matrixWorld, 0);
    _u.setFromMatrixColumn(camera.matrixWorld, 1);
    const k = st.dist * 0.0016 * (st.fov / 45);
    st.pan.addScaledVector(_r, (st.mirror ? dx : -dx) * k).addScaledVector(_u, dy * k);
    if (st.pan.length() > 14) st.pan.setLength(14);
  }
  stageEl.addEventListener('pointerdown', (e) => {
    if (!st.open || st.shot) return;
    e.preventDefault();
    try { stageEl.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    const p = local(e);
    pts.set(e.pointerId, { x: p.x, y: p.y, btn: e.button, shift: e.shiftKey });
    moved = 0;
    if (pts.size === 1) {
      const hit = st.hidden ? -1 : stickerAt(p);
      if (hit >= 0) { drag = { sticker: hit }; if (st.selected !== hit) { st.selected = hit; st.tab = 'stickers'; renderBody(); } st.dirty = true; }
      else drag = { cam: true };
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  stageEl.addEventListener('pointermove', (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev || !st.open) return;
    const p = local(e);
    const dx = p.x - prev.x, dy = p.y - prev.y;
    moved += Math.abs(dx) + Math.abs(dy);
    prev.x = p.x; prev.y = p.y;
    if (pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag && drag.sticker != null && st.stickers[drag.sticker]) {
        const s = st.stickers[drag.sticker];
        if (pinch > 0 && d > 0) s.size = clamp(s.size * (d / pinch), 0.07, 0.7);
        st.dirty = true;
      } else {
        if (pinch > 0 && d > 0) st.dist = clamp(st.dist * (pinch / d), 2.2, 60);
        panBy(dx * 0.5, dy * 0.5);
      }
      pinch = d;
      return;
    }
    if (!drag) return;
    if (drag.sticker != null) {
      const s = st.stickers[drag.sticker];
      if (!s) return;
      s.x = clamp(s.x + dx / stage.width, 0.02, 0.98);
      s.y = clamp(s.y + dy / stage.height, 0.02, 0.98);
      st.dirty = true;
    } else if (prev.btn === 2 || prev.btn === 1 || prev.shift) panBy(dx, dy);
    else orbit(dx, dy);
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    pinch = 0;
    if (pts.size === 0) {
      // a tap on the picture: buttons back, or the sticker let go
      if (moved < 6) {
        if (st.hidden) setHidden(false);
        else if (drag && drag.cam && st.selected >= 0) { st.selected = -1; st.dirty = true; renderBody(); }
      }
      drag = null;
    }
  };
  stageEl.addEventListener('pointerup', up);
  stageEl.addEventListener('pointercancel', up);
  stageEl.addEventListener('contextmenu', (e) => e.preventDefault());
  stageEl.addEventListener('wheel', (e) => {
    if (!st.open || st.shot) return;
    e.preventDefault();
    const hit = stickerAt(local(e));
    if (hit >= 0) { const s = st.stickers[hit]; s.size = clamp(s.size * Math.exp(-e.deltaY * 0.0015), 0.07, 0.7); st.dirty = true; }
    else st.dist = clamp(st.dist * Math.exp(e.deltaY * 0.0012), 2.2, 60);
  }, { passive: false });

  // ------------------------------------------------------------------ keys + pad
  const held = new Set();
  function onKey(e) {
    if (!st.open) return;
    const c = e.code;
    e.stopPropagation(); // the game and the menus see none of it
    if (e.type === 'keyup') { held.delete(c); return; }
    if (c === 'Escape' || c === 'Backspace') { e.preventDefault(); if (st.shot) closeResult(); else if (st.hidden) setHidden(false); else close(); return; }
    if (st.shot) { if (c === 'Enter' || c === 'NumpadEnter') { e.preventDefault(); saveShot(); } return; }
    if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') { e.preventDefault(); if (!e.repeat) shoot(); return; }
    if (e.repeat) { if (c.startsWith('Arrow')) e.preventDefault(); return; }
    if (c === 'KeyH') setHidden(!st.hidden);
    else if (c === 'KeyC' && st.targets.length > 1) act('next');
    else if (c === 'KeyF') { st.filter = FILTERS[(FILTERS.findIndex((f) => f.id === st.filter) + 1) % FILTERS.length].id; applyFilter(); renderBody(); }
    else if (c === 'KeyG') { st.frame = FRAMES[(FRAMES.findIndex((f) => f.id === st.frame) + 1) % FRAMES.length].id; st.dirty = true; renderBody(); }
    else if (c === 'KeyR') act('reset');
    else { held.add(c); if (c.startsWith('Arrow')) e.preventDefault(); }
  }
  let padPrev = 0;
  function readPad(dt) {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    if (!pad) { padPrev = 0; return; }
    const ax = (i) => (Math.abs(pad.axes[i] || 0) > 0.15 ? pad.axes[i] : 0);
    orbit(ax(0) * 320 * dt, -ax(1) * 240 * dt);
    st.dist = clamp(st.dist * Math.exp(ax(3) * 1.4 * dt), 2.2, 60);
    let bits = 0;
    pad.buttons.forEach((b, i) => { if (b && b.pressed && i < 16) bits |= 1 << i; });
    const hit = bits & ~padPrev;
    padPrev = bits;
    if (st.shot) { if (hit & 1) saveShot(); if (hit & 2) closeResult(); return; }
    if (hit & 1) shoot();
    if (hit & 2) { if (st.hidden) setHidden(false); else close(); }
    if (hit & 4) { st.filter = FILTERS[(FILTERS.findIndex((f) => f.id === st.filter) + 1) % FILTERS.length].id; applyFilter(); renderBody(); }
    if (hit & 8) { st.frame = FRAMES[(FRAMES.findIndex((f) => f.id === st.frame) + 1) % FRAMES.length].id; st.dirty = true; renderBody(); }
    if (hit & 32 && st.targets.length > 1) act('next');
    if (hit & 16) setHidden(!st.hidden);
  }

  // ------------------------------------------------------------------ the picture
  function decorState(selected) {
    return { frame: st.frame, stickers: st.stickers, logo: st.logo, caption: st.caption, sub: st.sub, selected };
  }
  function redrawDecor() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(2, Math.round(stage.width * dpr)), H = Math.max(2, Math.round(stage.height * dpr));
    if (decor.width !== W || decor.height !== H) { decor.width = W; decor.height = H; }
    const g = decor.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    drawDecor(g, W, H, decorState(st.hidden ? -1 : st.selected));
  }
  function shoot() {
    if (st.pending || st.shot) return;
    st.pending = true; // taken in afterRender(), off this frame's picture
  }
  function capture() {
    const sw = canvas.width, sh = canvas.height;
    const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const W = Math.max(2, Math.round(sw * k)), H = Math.max(2, Math.round(sh * k));
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const g = out.getContext('2d');
    const f = FILTERS.find((x) => x.id === st.filter);
    const css = f ? f.css : '';
    const native = css && 'filter' in g;
    g.save();
    if (st.mirror) { g.translate(W, 0); g.scale(-1, 1); }
    if (native) g.filter = css;
    g.drawImage(canvas, 0, 0, W, H);
    g.restore();
    if (css && !native) { try { g.putImageData(filterPixels(g.getImageData(0, 0, W, H), css), 0, 0); } catch (e) { /* tainted or too big: the unfiltered picture */ } }
    drawDecor(g, W, H, decorState(-1));
    return out;
  }
  function afterRender() {
    if (!st.open || !st.pending) return;
    st.pending = false;
    let out = null;
    try { out = capture(); } catch (e) { console.warn('photo failed', e); }
    if (!out) return;
    play('shutter');
    flashEl.classList.remove('on'); void flashEl.offsetWidth; flashEl.classList.add('on');
    out.toBlob((blob) => {
      if (!blob || !st.open) return;
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const name = `toyz-race-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.jpg`;
      st.shot = { blob, url: URL.createObjectURL(blob), name };
      resultImg.src = st.shot.url;
      resultNote.textContent = '';
      let can = false;
      try { can = !!(navigator.canShare && navigator.canShare({ files: [new File([blob], name, { type: blob.type })] })); } catch (e) { can = false; }
      shareBtn.style.display = can ? '' : 'none';
      resultEl.classList.add('on');
    }, 'image/jpeg', 0.92);
  }
  function saveShot() {
    if (!st.shot) return;
    const a = document.createElement('a');
    a.href = st.shot.url;
    a.download = st.shot.name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    resultNote.textContent = 'Saved to your downloads.';
    play('ui-select');
  }
  function shareShot() {
    if (!st.shot) return;
    const file = new File([st.shot.blob], st.shot.name, { type: st.shot.blob.type });
    try { navigator.share({ files: [file], title: 'Toyz Race' }).catch(() => {}); } catch (e) { resultNote.textContent = 'Sharing is not available here. Use Save.'; }
  }
  function closeResult() {
    if (!st.shot) return;
    URL.revokeObjectURL(st.shot.url);
    st.shot = null;
    resultEl.classList.remove('on');
    resultImg.removeAttribute('src');
  }

  // ------------------------------------------------------------------ open / close / frame
  /**
   * @param {{ targets: { name: string, pos: () => THREE.Vector3 }[], target?: number, caption?: string, sub?: string, mirror?: boolean }} o
   */
  function open(o) {
    if (st.open) return;
    st.targets = o.targets || [];
    if (!st.targets.length) return;
    st.target = clamp(o.target | 0, 0, st.targets.length - 1);
    st.caption = o.caption || '';
    st.sub = o.sub || '';
    st.mirror = !!o.mirror;
    st.open = true;
    st.hidden = false; st.selected = -1; st.pending = false;
    st.pan.set(0, 0, 0);
    st.tilt = 0;
    saved = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov };
    // start from where the race camera is
    _t.copy(st.targets[st.target].pos());
    const off = camera.position.clone().sub(_t);
    const len = clamp(off.length(), 4, 14);
    st.dist = len;
    st.yaw = Math.atan2(off.x, off.z);
    st.pitch = clamp(Math.asin(clamp(off.y / Math.max(0.01, off.length()), -1, 1)), 0.08, 1.2);
    st.fov = clamp(camera.fov, 15, 80);
    root.classList.add('on');
    root.classList.remove('bare');
    resultEl.classList.remove('on');
    applyFilter();
    renderBody();
    st.dirty = true;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
  }
  function close() {
    if (!st.open) return;
    closeResult();
    st.open = false;
    pts.clear(); drag = null; held.clear();
    root.classList.remove('on');
    canvas.style.filter = '';
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    if (saved) { camera.position.copy(saved.p); camera.quaternion.copy(saved.q); camera.fov = saved.fov; camera.updateProjectionMatrix(); }
    saved = null;
    onClose();
  }
  let lastW = 0, lastH = 0;
  function update(dt) {
    if (!st.open) return;
    if (!st.shot) {
      const sp = 1.6 * dt;
      if (held.has('ArrowLeft')) orbit(-sp / 0.006, 0);
      if (held.has('ArrowRight')) orbit(sp / 0.006, 0);
      if (held.has('ArrowUp')) orbit(0, (sp * 0.7) / 0.005);
      if (held.has('ArrowDown')) orbit(0, (-sp * 0.7) / 0.005);
      if (held.has('Equal') || held.has('NumpadAdd') || held.has('KeyW')) st.dist = clamp(st.dist * Math.exp(-1.5 * dt), 2.2, 60);
      if (held.has('Minus') || held.has('NumpadSubtract') || held.has('KeyS')) st.dist = clamp(st.dist * Math.exp(1.5 * dt), 2.2, 60);
    }
    readPad(dt);
    const t = st.targets[st.target];
    _t.copy(t.pos()).add(st.pan);
    _t.y += 0.45;
    const cp = Math.cos(st.pitch);
    camera.position.set(_t.x + Math.sin(st.yaw) * cp * st.dist, _t.y + Math.sin(st.pitch) * st.dist, _t.z + Math.cos(st.yaw) * cp * st.dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(_t);
    if (st.tilt) camera.rotateZ(st.mirror ? -st.tilt : st.tilt);
    if (Math.abs(camera.fov - st.fov) > 0.01) { camera.fov = st.fov; camera.updateProjectionMatrix(); }
    if (stage.width !== lastW || stage.height !== lastH) { lastW = stage.width; lastH = stage.height; st.dirty = true; }
    if (st.dirty) { st.dirty = false; redrawDecor(); }
  }

  return {
    open, close, update, afterRender,
    get active() { return st.open; },
    /** for tests: the state and the last photo */
    get state() { return st; },
  };
}
