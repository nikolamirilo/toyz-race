// In-race HUD logic (markup: react/Hud.jsx). update() is called every frame, so every DOM write is guarded by a cached value
// and the minimap canvas is redrawn at most ~20 times per second.

import { clamp, fmtTime, ordinalSuffix, retrigger } from './util.js';
import { powerIconSvg, ITEM_COLOR } from './gameIcons.js';
import { itemArtSvg } from './itemArt.js';

const MAP_INTERVAL_MS = 50;
const SPEED_SCALE = 3.6; // units/s -> "km/h" style number
const TOAST_KINDS = ['trick', 'boost', 'bonus', 'warn'];
const TOAST_MS = 1900;

/** 12450 -> "12,450" */
function fmtScore(n) {
  const neg = n < 0;
  let s = String(Math.abs(n));
  for (let i = s.length - 3; i > 0; i -= 3) s = s.slice(0, i) + ',' + s.slice(i);
  return neg ? '-' + s : s;
}

/**
 * Per-frame HUD controller over the markup rendered by react/Hud.jsx (`node` = .tr-hud, `fx` = countdown / banner layer).
 * Updates go straight to the DOM, never through React state: updateHUD() runs 60 times a second.
 */
export function createHUD(node, fx) {
  // ---- cached refs: each [data-r] gets a dedicated text node for cheap updates
  const text = {};
  node.querySelectorAll('[data-r]').forEach((n) => {
    const tn = document.createTextNode(n.textContent);
    n.textContent = '';
    n.appendChild(tn);
    text[n.getAttribute('data-r')] = tn;
  });
  // the item and power slots draw an SVG icon (gameIcons.js) in place of their text node
  const itemIcEl = text.itemic ? text.itemic.parentNode : null;
  const pwIcEl = text.pwic ? text.pwic.parentNode : null;
  function setIcon(el, svg, fallback) {
    if (!el) return;
    if (svg) el.innerHTML = svg;
    else el.textContent = fallback || '';
  }
  const last = {};
  function setText(key, str) {
    if (last[key] !== str) {
      last[key] = str;
      text[key].data = str;
      return true;
    }
    return false;
  }
  const q = (s) => node.querySelector(s);
  const posEl = q('.tr-h-pos');
  const posdEl = q('.tr-h-posd');
  const lapdEl = q('.tr-h-lapd');
  const lapEl = q('.tr-h-lap');
  const itemEl = q('.tr-h-item');
  const speedEl = q('.tr-h-speed');
  const arcEl = q('.tr-h-arc');
  const wrongEl = q('.tr-h-wrong');
  const powerEl = q('.tr-h-power');
  const pwFill = q('.tr-h-pwbar i');
  const darcsEl = q('.tr-h-darcs');
  const darcEls = Array.from(node.querySelectorAll('.tr-h-darc'));
  const pipsEl = q('.tr-h-pips');
  const pipEls = Array.from(node.querySelectorAll('.tr-h-pips span i'));
  const draftEl = q('.tr-h-draft');
  const draftFill = q('.tr-h-draft span i');
  const timerEl = q('.tr-h-timer');
  const batEl = q('.tr-h-bat');
  const cellEls = Array.from(node.querySelectorAll('.tr-h-cells i'));
  const elimEl = q('.tr-h-elim');
  const ghostEl = q('.tr-h-ghost');
  const jamEl = q('.tr-h-jam');
  const comboEl = q('.tr-h-combo');
  const comboFill = q('.tr-h-combobar i');
  const toastsEl = q('.tr-h-toasts');
  const toastEls = Array.from(node.querySelectorAll('.tr-h-toast'));
  const sfx = {
    mud: fx.querySelector('.tr-sfx-mud'),
    jam: fx.querySelector('.tr-sfx-jam'),
    squash: fx.querySelector('.tr-sfx-squash'),
    flash: fx.querySelector('.tr-sfx-flash'),
    dark: fx.querySelector('.tr-sfx-dark'),
  };
  const ultiEl = fx.querySelector('.tr-ulti');
  const replayEl = fx.querySelector('.tr-replay');
  const podlEl = fx.querySelector('.tr-podl');
  const coachEl = fx.querySelector('.tr-coach');
  if (coachEl) {
    coachEl.querySelector('.tr-coach-skip').addEventListener('click', (e) => {
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent('toyz:tutorial-skip'));
    });
  }
  const tickerEl = q('.tr-h-ticker');
  const boostLabelEl = q('.tr-h-boost');
  const uwarnEl = fx.querySelector('.tr-uwarn');
  const uresEl = fx.querySelector('.tr-ures');
  const umarkEls = Array.from(fx.querySelectorAll('.tr-umarks i'));
  const mudBlobs = Array.from(sfx.mud.children);
  /** class toggle behind a cached value */
  function flag(key, el, cls, on) {
    if (last[key] !== on) {
      last[key] = on;
      el.classList.toggle(cls, on);
    }
  }
  /** 0..1 fill of a bar (<i> scaled from the left), in 2% steps */
  function fill(key, el, v) {
    const p = Math.round(clamp(v || 0, 0, 1) * 50);
    if (last[key] !== p) {
      last[key] = p;
      el.style.transform = 'scaleX(' + p / 50 + ')';
    }
  }
  const countEl = fx.querySelector('.tr-h-count');
  const flashEl = fx.querySelector('.tr-h-flash');
  const mapBox = q('.tr-h-map');
  const canvas = q('.tr-h-map canvas');
  const g = canvas.getContext ? canvas.getContext('2d') : null;

  let visible = false;
  let flashTimer = 0;
  let flashTimer2 = 0;
  let countTimer = 0;

  // ---- minimap state
  let mapPx = 0; // canvas backing size (square)
  let mapPoints = null;
  let mapLen = 0;
  let mapBg = null; // offscreen canvas with the static track outline
  let mapScale = 1, mapOx = 0, mapOy = 0;
  let mapLastDraw = 0;
  // heading-up: the canvas turns (CSS transform, every frame) so the player's direction of travel points up
  let mapRot = null; // current rotation, radians (null = not set yet: snap to the target)
  let mapRotShown = NaN;
  let mapRotAt = 0;

  function measureMap() {
    // layout size (not the bounding rect): unaffected by a rotated / scaled stage
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.max(64, Math.round(Math.min(mapBox.clientWidth, mapBox.clientHeight) * dpr));
    if (px !== mapPx) {
      mapPx = px;
      canvas.width = px;
      canvas.height = px;
      mapPoints = null; // force background rebuild
    }
  }

  function buildMapBg(points) {
    mapPoints = points;
    mapLen = points.length;
    if (!mapBg) mapBg = document.createElement('canvas');
    mapBg.width = mapPx;
    mapBg.height = mapPx;
    const c = mapBg.getContext('2d');
    c.clearRect(0, 0, mapPx, mapPx);
    if (!points.length) return;
    // alternate routes (open polylines that leave the loop and rejoin it), when the track has any
    const branches = Array.isArray(points.branches) ? points.branches.filter((b) => b && b.length > 1) : [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const list of [points, ...branches]) {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1];
        if (p[1] > maxZ) maxZ = p[1];
      }
    }
    // fit the track's bounding circle (not its box): the map turns with the car and must never clip
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    let rad = 1e-3;
    for (const list of [points, ...branches]) {
      for (let i = 0; i < list.length; i++) rad = Math.max(rad, Math.hypot(list[i][0] - cx, list[i][1] - cz));
    }
    const pad = mapPx * 0.07;
    mapScale = (mapPx / 2 - pad) / rad;
    mapOx = mapPx / 2 - cx * mapScale;
    mapOy = mapPx / 2 - cz * mapScale;

    const trace = () => {
      c.beginPath();
      for (let i = 0; i < points.length; i++) {
        const x = points[i][0] * mapScale + mapOx;
        const y = points[i][1] * mapScale + mapOy;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    };
    const traceOpen = (list) => {
      c.beginPath();
      for (let i = 0; i < list.length; i++) {
        const x = list[i][0] * mapScale + mapOx;
        const y = list[i][1] * mapScale + mapOy;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
    };
    c.lineJoin = 'round';
    c.lineCap = 'round';
    // outlines of every road first, then the fills, so a branch joins the loop without a seam
    for (const b of branches) {
      traceOpen(b);
      c.strokeStyle = '#0b0f22';
      c.lineWidth = mapPx * 0.064;
      c.stroke();
    }
    trace();
    c.strokeStyle = '#0b0f22';
    c.lineWidth = mapPx * 0.075;
    c.stroke();
    for (const b of branches) {
      traceOpen(b);
      c.strokeStyle = '#b8f0d2';
      c.lineWidth = mapPx * 0.034;
      c.stroke();
    }
    trace();
    c.strokeStyle = '#fff6e0';
    c.lineWidth = mapPx * 0.042;
    c.stroke();
    trace();
    c.strokeStyle = '#3a4474';
    c.lineWidth = mapPx * 0.012;
    c.setLineDash([mapPx * 0.02, mapPx * 0.03]);
    c.stroke();
    c.setLineDash([]);
    // start/finish tick, perpendicular to the first segment
    if (points.length > 1) {
      const x0 = points[0][0] * mapScale + mapOx;
      const y0 = points[0][1] * mapScale + mapOy;
      let dx = points[1][0] - points[0][0];
      let dy = points[1][1] - points[0][1];
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      const hw = mapPx * 0.045;
      c.beginPath();
      c.moveTo(x0 - dy * hw, y0 + dx * hw);
      c.lineTo(x0 + dy * hw, y0 - dx * hw);
      c.strokeStyle = '#0b0f22';
      c.lineWidth = mapPx * 0.035;
      c.lineCap = 'butt';
      c.stroke();
      c.strokeStyle = '#ff6b1a';
      c.lineWidth = mapPx * 0.018;
      c.stroke();
    }
  }

  function turnMap(heading, now) {
    if (typeof heading !== 'number' || !isFinite(heading)) return;
    // forward in the world is (sin h, cos h) on the canvas (x right, z down); rotating by h - PI points it up
    const target = heading - Math.PI;
    const dt = Math.min(0.1, Math.max(0, (now - mapRotAt) / 1000));
    mapRotAt = now;
    if (mapRot == null) mapRot = target;
    else {
      let diff = (target - mapRot) % 6.2832;
      if (diff > Math.PI) diff -= 6.2832;
      else if (diff < -Math.PI) diff += 6.2832;
      mapRot += diff * (1 - Math.exp(-dt * 7)); // smoothed: a spin-out or a wobble does not whip the map around
    }
    if (!(Math.abs(mapRot - mapRotShown) < 0.003)) {
      mapRotShown = mapRot;
      canvas.style.transform = 'rotate(' + mapRot.toFixed(4) + 'rad)';
    }
  }

  function drawMap(mm, now) {
    if (!g || !mm || !mm.points) return;
    turnMap(mm.heading, now);
    if (now - mapLastDraw < MAP_INTERVAL_MS) return;
    mapLastDraw = now;
    if (!mapPx) measureMap();
    if (mm.points !== mapPoints || mm.points.length !== mapLen) buildMapBg(mm.points);
    g.clearRect(0, 0, mapPx, mapPx);
    if (mapBg) g.drawImage(mapBg, 0, 0);
    const cars = mm.cars;
    if (!cars) return;
    const r = mapPx * 0.03;
    let me = null;
    g.lineWidth = mapPx * 0.014;
    g.strokeStyle = '#0b0f22';
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.isPlayer) { me = c; continue; }
      g.beginPath();
      g.arc(c.x * mapScale + mapOx, c.z * mapScale + mapOy, r, 0, 6.2832);
      g.fillStyle = c.color || '#9aa6c8';
      g.fill();
      g.stroke();
    }
    if (me) {
      const x = me.x * mapScale + mapOx;
      const y = me.z * mapScale + mapOy;
      const pulse = 1 + 0.18 * Math.sin(now * 0.008);
      g.beginPath();
      g.arc(x, y, r * 2.1 * pulse, 0, 6.2832);
      g.fillStyle = 'rgba(255,208,46,.3)';
      g.fill();
      g.beginPath();
      g.arc(x, y, r * 1.45, 0, 6.2832);
      g.fillStyle = me.color || '#ffd02e';
      g.fill();
      g.lineWidth = mapPx * 0.022;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.lineWidth = mapPx * 0.008;
      g.strokeStyle = '#0b0f22';
      g.beginPath();
      g.arc(x, y, r * 1.45 + mapPx * 0.014, 0, 6.2832);
      g.stroke();
      // nose: a small arrow in the direction of travel (points up once the map has turned)
      if (typeof mm.heading === 'number' && isFinite(mm.heading)) {
        const fx = Math.sin(mm.heading), fy = Math.cos(mm.heading);
        const tip = r * 3.4, base = r * 2.1, half = r * 0.95;
        g.beginPath();
        g.moveTo(x + fx * tip, y + fy * tip);
        g.lineTo(x + fx * base - fy * half, y + fy * base + fx * half);
        g.lineTo(x + fx * base + fy * half, y + fy * base - fx * half);
        g.closePath();
        g.fillStyle = '#ffffff';
        g.fill();
        g.lineWidth = mapPx * 0.008;
        g.strokeStyle = '#0b0f22';
        g.stroke();
      }
    }
  }

  function onResize() {
    if (visible) measureMap();
    else mapPx = 0;
  }
  window.addEventListener('resize', onResize);
  // the stage can change size without a window resize (rotation, touch class toggled, harness)
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  if (ro) ro.observe(mapBox);

  // ---- per-frame update
  function update(d) {
    if (!d) return;
    const now = performance.now();

    if (d.speed != null) {
      const sp = Math.abs(d.speed);
      setText('kmh', String(Math.round(sp * SPEED_SCALE)));
      const top = d.topSpeed > 0 ? d.topSpeed : 40;
      const pct = Math.round(clamp(sp / (top * 1.2), 0, 1) * 200) / 2; // 0.5% steps
      if (last.arc !== pct) {
        last.arc = pct;
        arcEl.style.strokeDashoffset = String(100 - pct);
      }
    }
    const boost = !!d.boost;
    if (last.boost !== boost) {
      last.boost = boost;
      speedEl.classList.toggle('boost', boost);
    }
    // nitro level: BOOST → NITRO x2 (purple) → NITRO x3 (white-gold)
    const nitro = boost ? Math.min(3, d.nitro | 0) : 0;
    if (last.nitro !== nitro) {
      last.nitro = nitro;
      speedEl.classList.toggle('n2', nitro === 2);
      speedEl.classList.toggle('n3', nitro === 3);
      if (boostLabelEl) boostLabelEl.textContent = nitro >= 2 ? 'NITRO x' + nitro : 'BOOST';
    }

    if (d.position != null) {
      const total = d.total || 0;
      const showPos = total > 1;
      if (last.showPos !== showPos) {
        last.showPos = showPos;
        posEl.style.display = showPos ? '' : 'none';
      }
      if (showPos) {
        if (setText('posn', String(d.position))) {
          text.poss.data = ordinalSuffix(d.position);
          posEl.classList.toggle('p1', d.position === 1);
          if (last.posInit) {
            retrigger(posEl, 'pop');
            // a place gained or lost: a green arrow up / a red one down beside the number
            if (posdEl && last.posVal != null && d.position !== last.posVal) {
              posdEl.className = 'tr-h-posd ' + (d.position < last.posVal ? 'up' : 'down');
              retrigger(posdEl, 'run');
            }
          }
          last.posVal = d.position;
          last.posInit = true;
        }
        setText('post', '/ ' + total);
      }
    }
    if (d.lap != null) {
      if (setText('lap', d.lap + ' / ' + (d.laps || '?'))) {
        lapEl.classList.toggle('final', d.laps > 1 && d.lap >= d.laps);
      }
    }
    if (d.time != null) setText('time', fmtTime(d.time));
    if (d.lapTime != null) setText('lapt', fmtTime(d.lapTime));
    if (d.bestLap !== undefined) setText('best', fmtTime(d.bestLap));
    if (d.lastLap !== undefined) setText('last', fmtTime(d.lastLap));

    if (d.item !== undefined) {
      const id = d.item ? d.item.id || d.item.name : '';
      if (last.item !== id) {
        last.item = id;
        if (d.item) {
          setIcon(itemIcEl, itemArtSvg(d.item.id), d.item.icon || '?');
          itemEl.style.setProperty('--ic', ITEM_COLOR[d.item.id] || '#ffd23f');
          text.itemn.data = d.item.name || 'ITEM';
          itemEl.classList.add('has');
          retrigger(itemEl, 'pop');
          clearTimeout(itemEl._t);
          itemEl._t = setTimeout(() => itemEl.classList.remove('pop'), 420);
        } else {
          setIcon(itemIcEl, '', '');
          text.itemn.data = 'NO ITEM';
          itemEl.classList.remove('has', 'pop');
        }
      }
    }

    const wrong = !!d.wrongWay;
    if (last.wrong !== wrong) {
      last.wrong = wrong;
      wrongEl.classList.toggle('on', wrong);
    }

    // ---- "game feel" widgets (CONTRACT-FEEL.md 5.1): absent / null hides the widget
    flag('lvl2', itemEl, 'lvl2', d.itemLevel === 2 && !!d.item);

    const hasMeter = d.meter != null;
    flag('pw', powerEl, 'on', hasMeter);
    if (hasMeter) {
      fill('pwf', pwFill, d.meter);
      flag('pwr', powerEl, 'ready', !!d.meterReady);
      const sp = d.special;
      const spKey = sp ? (sp.name || '') + '|' + (sp.id || sp.icon || '') : '';
      if (last.sp !== spKey) {
        last.sp = spKey;
        text.pwn.data = (sp && sp.name) || 'POWER';
        setIcon(pwIcEl, powerIconSvg(sp && sp.id), '★');
      }
    }

    // drift charge: segment i is full below the current tier, fills with driftCharge at it
    const tier = clamp(d.driftTier | 0, 0, 3);
    const charge = tier >= 3 ? 1 : clamp(d.driftCharge || 0, 0, 1);
    const drifting = tier > 0 || charge > 0.02;
    if (last.dOn !== drifting) {
      last.dOn = drifting;
      darcsEl.classList.toggle('on', drifting);
      pipsEl.classList.toggle('on', drifting);
    }
    if (drifting || last.dq !== 0) {
      if (last.dTier !== tier) {
        darcsEl.classList.remove('t' + (last.dTier | 0));
        pipsEl.classList.remove('t' + (last.dTier | 0));
        darcsEl.classList.add('t' + tier);
        pipsEl.classList.add('t' + tier);
        if (tier > (last.dTier | 0)) {
          retrigger(darcsEl, 'up');
          retrigger(pipsEl, 'up');
        }
        last.dTier = tier;
      }
      const dq = drifting ? tier * 100 + Math.round(charge * 50) : 0;
      if (last.dq !== dq) {
        last.dq = dq;
        for (let i = 0; i < 3; i++) {
          const f = !drifting ? 0 : tier > i ? 1 : tier === i ? Math.round(charge * 50) / 50 : 0;
          darcEls[i].style.strokeDashoffset = String(100 - f * 100);
          pipEls[i].style.transform = 'scaleX(' + f + ')';
        }
      }
    }

    const draft = d.draft > 0.03 ? d.draft : 0;
    flag('draft', draftEl, 'on', draft > 0);
    if (draft > 0) {
      fill('draftf', draftFill, draft);
      flag('draftfull', draftEl, 'full', draft >= 0.98);
    }

    // stunt mode: big timer + score
    const stunt = d.timeLeft != null;
    flag('stunt', node, 'stunt', stunt);
    if (stunt) {
      const ds = Math.max(0, Math.ceil(d.timeLeft * 10 - 1e-6)); // tenths
      if (last.tl !== ds) {
        last.tl = ds;
        const sec = Math.floor(ds / 10);
        const ss = sec % 60;
        text.tleft.data = Math.floor(sec / 60) + ':' + (ss < 10 ? '0' : '') + ss + '.' + (ds % 10);
        flag('tlow', timerEl, 'low', ds <= 100);
      }
    }
    const score = d.score != null ? Math.round(d.score) : null;
    if (score != null && last.score !== score) {
      last.score = score;
      const str = fmtScore(score);
      text.score.data = str;
      text.cscore.data = str;
      if (stunt && last.scoreInit) retrigger(text.score.parentNode, 'pop');
      last.scoreInit = true;
    }
    const combo = d.combo > 1 && (d.comboTime == null || d.comboTime > 0) ? Math.round(d.combo) : 0;
    flag('combo', comboEl, 'on', combo > 0);
    if (combo > 0) {
      if (last.combon !== combo) {
        last.combon = combo;
        text.combo.data = 'x' + combo;
        comboEl.setAttribute('data-x', String(Math.min(5, combo)));
        retrigger(comboEl, 'pop');
      }
      fill('combof', comboFill, d.comboTime == null ? 1 : d.comboTime);
    } else last.combon = 0;

    // Battery battle: the player's cells, the clock, the cars still running
    const bt = d.battle || null;
    flag('battle', node, 'battle', !!bt);
    if (bt) {
      const n = bt.batteries | 0;
      if (last.batn !== n) {
        if (last.batn != null) { batEl.setAttribute('data-d', n > last.batn ? 'up' : 'down'); retrigger(batEl, 'pop'); }
        last.batn = n;
        batEl.setAttribute('data-n', String(n));
        for (let i = 0; i < cellEls.length; i++) cellEls[i].className = i < n ? 'on' : '';
      }
      const sec = Math.max(0, Math.ceil((bt.left || 0) - 1e-6));
      if (last.batt !== sec) {
        last.batt = sec;
        text.tleft.data = Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60);
        flag('tlow', timerEl, 'low', sec <= 10);
      }
      const sd = !!bt.sudden;
      if (last.bats !== sd) {
        last.bats = sd;
        timerEl.classList.toggle('sd', sd);
        text.tlabel.data = sd ? 'SUDDEN DEATH' : 'TIME';
      }
      if (last.bata !== bt.alive) { last.bata = bt.alive; text.talive.data = bt.alive + ' LEFT'; }
    } else if (last.batn != null) { // back to a race: the timer is the stunt one again
      last.batn = last.batt = last.bata = null;
      if (last.bats) { last.bats = false; timerEl.classList.remove('sd'); text.tlabel.data = 'TIME'; }
    }

    // elimination countdown
    const el = d.elim || null;
    flag('elim', elimEl, 'on', !!el);
    if (el) {
      const secs = Math.max(0, Math.ceil((el.secondsLeft || 0) - 1e-6));
      if (last.elims !== secs) {
        last.elims = secs;
        text.elims.data = String(secs);
        flag('elimhot', elimEl, 'hot', secs <= 5);
        if (secs <= 5) retrigger(elimEl, 'tick');
      }
      if (el.alive != null && last.elima !== el.alive) {
        last.elima = el.alive;
        text.elima.data = el.alive + ' LEFT';
      }
      const danger = !!el.danger;
      if (last.elimd !== danger) {
        last.elimd = danger;
        elimEl.classList.toggle('danger', danger);
        text.elimt.data = danger ? "YOU'RE LAST! OUT IN" : 'KNOCKOUT IN';
      }
    }

    flag('jam', jamEl, 'on', !!d.jammed);

    const gd = d.ghostDelta != null && isFinite(d.ghostDelta) ? Math.round(d.ghostDelta * 100) : null;
    flag('ghost', ghostEl, 'on', gd != null);
    if (gd != null && last.gd !== gd) {
      last.gd = gd;
      const a = Math.abs(gd);
      text.ghost.data = (gd > 0 ? '+' : gd < 0 ? '-' : '') + Math.floor(a / 100) + '.' + (a % 100 < 10 ? '0' : '') + (a % 100);
      flag('ghosta', ghostEl, 'ahead', gd < 0);
    }

    if (d.minimap) drawMap(d.minimap, now);
  }

  function showCountdown(str) {
    const s = String(str);
    countEl.textContent = s;
    countEl.classList.toggle('go', !/^\d+$/.test(s));
    retrigger(countEl, 'run');
    clearTimeout(countTimer);
    countTimer = setTimeout(() => countEl.classList.remove('run'), 1300);
  }

  function flashMessage(str, ms) {
    const dur = ms > 0 ? ms : 1800;
    flashEl.textContent = String(str);
    flashEl.classList.remove('out');
    retrigger(flashEl, 'on');
    clearTimeout(flashTimer);
    clearTimeout(flashTimer2);
    flashTimer = setTimeout(() => {
      flashEl.classList.remove('on');
      flashEl.classList.add('out');
      flashTimer2 = setTimeout(() => flashEl.classList.remove('out'), 300);
    }, dur);
  }

  // ---- stacking toasts (ui.popup): a small pool of nodes, the newest is appended at the bottom
  let toastNext = 0;
  function popup(str, opts) {
    const o = opts || {};
    const n = toastEls[toastNext];
    toastNext = (toastNext + 1) % toastEls.length;
    const kind = TOAST_KINDS.includes(o.kind) ? o.kind : 'trick';
    n.firstChild.textContent = String(str == null ? '' : str);
    const pts = o.points;
    n.lastChild.textContent = pts == null || pts === '' ? '' : typeof pts === 'number' ? (pts >= 0 ? '+' : '') + fmtScore(Math.round(pts)) : String(pts);
    n.className = 'tr-h-toast ' + kind;
    toastsEl.appendChild(n);
    retrigger(n, 'run');
    clearTimeout(n._t);
    n._t = setTimeout(() => n.classList.remove('run'), TOAST_MS);
  }

  // ---- full-screen effects (ui.screenFx), on the always-on fx layer
  const SFX_MS = { mud: 2400, jam: 1500, flash: 260, squash: 1200, dark: 4000 };
  const hex = (c) => '#' + (c >>> 0 & 0xffffff).toString(16).padStart(6, '0');
  /** the caster's banner: the power's name in its colour, with its icon (svg markup) */
  function ultiBanner(name, color, iconSvg, gold = false) {
    if (!ultiEl) return;
    ultiEl.classList.toggle('gold', !!gold);
    ultiEl.style.setProperty('--uc', hex(gold ? 0xffcf3a : color));
    ultiEl.querySelector('b').textContent = String(name || '').toUpperCase();
    ultiEl.querySelector('.tr-ulti-ic').innerHTML = iconSvg || '';
    retrigger(ultiEl, 'run');
    clearTimeout(ultiEl._t);
    ultiEl._t = setTimeout(() => ultiEl.classList.remove('run'), 1900);
  }
  /** an edge warning for the players a rival's power reaches: "<who> · <power>" in the power's colour */
  function ultiWarn(who, name, color, ms) {
    if (!uwarnEl) return;
    uwarnEl.classList.remove('hit');
    uwarnEl.style.setProperty('--uc', hex(color));
    uwarnEl.querySelector('b').textContent = String(who || '');
    uwarnEl.querySelector('em').textContent = String(name || '').toUpperCase();
    const dur = ms > 0 ? ms : 1800;
    uwarnEl.style.setProperty('--d', dur + 'ms');
    retrigger(uwarnEl, 'run');
    clearTimeout(uwarnEl._t);
    uwarnEl._t = setTimeout(() => uwarnEl.classList.remove('run'), dur);
  }
  /** the player was hit by a rival's ultimate: a flash in its colour, "hit by <who> · <power>" at the top */
  function ultiHit(who, name, color, ms) {
    if (!uwarnEl) return;
    ultiWarn(who, name, color, ms > 0 ? ms : 1600);
    uwarnEl.classList.add('hit');
  }
  /** under the caster's banner: what the ultimate did ("Black Hole · caught 3 cars"); calling again updates it */
  /** a lap done: how far ahead (negative, green) or behind (positive, red) of the best lap so far, beside LAP */
  function lapDelta(sec) {
    if (!lapdEl) return;
    if (sec == null || !Number.isFinite(sec)) { lapdEl.className = 'tr-h-lapd'; return; }
    const a = Math.abs(sec);
    lapdEl.textContent = (sec < 0 ? '-' : '+') + (a >= 60 ? fmtTime(a) : a.toFixed(2));
    lapdEl.className = 'tr-h-lapd ' + (sec < 0 ? 'ahead' : 'behind');
    retrigger(lapdEl, 'run');
  }

  function ultiResult(name, text, color, iconSvg, ms) {
    if (!uresEl) return;
    uresEl.style.setProperty('--uc', hex(color));
    uresEl.querySelector('i').innerHTML = iconSvg || '';
    uresEl.querySelector('em').textContent = String(name || '').toUpperCase();
    uresEl.querySelector('b').textContent = String(text || '');
    const dur = ms > 0 ? ms : 2600;
    uresEl.style.setProperty('--d', dur + 'ms');
    retrigger(uresEl, 'run');
    clearTimeout(uresEl._t);
    uresEl._t = setTimeout(() => uresEl.classList.remove('run'), dur);
  }
  /** markers over the cars an ultimate hit; off-screen ones become arrows at the edge */
  function ultiMarks(list) {
    for (let i = 0; i < umarkEls.length; i++) {
      const el = umarkEls[i], m = list && list[i];
      if (!m) { if (el._on) { el._on = false; el.style.display = 'none'; } continue; }
      el._on = true;
      el.style.display = 'block';
      el.style.left = (m.x * 100).toFixed(2) + '%';
      el.style.top = (m.y * 100).toFixed(2) + '%';
      el.style.setProperty('--uc', hex(m.color));
      el.style.setProperty('--a', (m.a || 0).toFixed(3) + 'rad');
      el.classList.toggle('edge', !!m.edge);
    }
  }
  // ---- event ticker: up to four short lines (newest at the bottom), each fading out on its own
  const TICK_MS = 4200, TICK_MAX = 4;
  /**
   * @param {Array<{ t: string, cls?: string, color?: string, icon?: string }>} parts the line, piece by piece:
   *   cls 'n' = a driver's name ('me' for the player), 'x' = an item or power (in `color`, with an `icon` svg)
   */
  function ticker(parts) {
    if (!tickerEl || !Array.isArray(parts) || !parts.length) return;
    const line = document.createElement('div');
    line.className = 'tr-tick';
    for (const p of parts) {
      if (!p || !p.t) continue;
      const el = document.createElement(p.cls === 'x' ? 'em' : p.cls === 'n' || p.cls === 'me' ? 'b' : 'span');
      if (p.cls === 'me') el.className = 'me';
      if (p.color) el.style.setProperty('--tc', p.color);
      if (p.icon) { const ic = document.createElement('i'); ic.innerHTML = p.icon; el.appendChild(ic); }
      el.appendChild(document.createTextNode(String(p.t)));
      line.appendChild(el);
    }
    line.style.setProperty('--d', TICK_MS + 'ms');
    tickerEl.appendChild(line);
    while (tickerEl.children.length > TICK_MAX) tickerEl.firstChild.remove();
    setTimeout(() => line.remove(), TICK_MS);
  }
  /** the replay badge and its caption; null hides it */
  function replayLabel(caption) {
    if (!replayEl) return;
    if (caption == null) { replayEl.classList.remove('on'); return; }
    replayEl.querySelector('b').textContent = String(caption);
    retrigger(replayEl, 'on');
  }
  /** the tutorial's coach panel: { n, total, title, text, keys: string[] | null, done }; null hides it */
  function coach(view) {
    if (!coachEl) return;
    if (!view) { coachEl.classList.remove('on', 'done'); return; }
    coachEl.querySelector('.tr-coach-n').textContent = view.n + ' / ' + view.total;
    coachEl.querySelector('b').textContent = String(view.title);
    coachEl.querySelector('p').textContent = String(view.text);
    const keys = coachEl.querySelector('.tr-coach-keys');
    keys.textContent = '';
    for (const k of view.keys || []) {
      const el = document.createElement('i');
      el.className = 'tr-key';
      el.textContent = k;
      keys.appendChild(el);
    }
    coachEl.classList.toggle('done', !!view.done);
    if (!view.done) retrigger(coachEl, 'on'); else coachEl.classList.add('on');
  }
  /** the names under the podium: [{ name, isPlayer }] for 1st, 2nd, 3rd; null hides them */
  function podiumLabel(list) {
    if (!podlEl) return;
    if (!list || list.length < 3) { podlEl.classList.remove('on'); return; }
    const b = podlEl.querySelector('b');
    b.textContent = String(list[0].name);
    b.classList.toggle('me', !!list[0].isPlayer);
    podlEl.querySelectorAll('em').forEach((el, i) => {
      el.textContent = String(list[i + 1].name);
      el.classList.toggle('me', !!list[i + 1].isPlayer);
    });
    retrigger(podlEl, 'on');
  }
  function screenFx(name, ms) {
    const n = sfx[name];
    if (!n) return;
    const dur = ms > 0 ? ms : SFX_MS[name];
    n.style.setProperty('--d', Math.round(dur) + 'ms');
    if (name === 'mud') {
      // new splat pattern every time; the centre of the picture stays readable
      for (let i = 0; i < mudBlobs.length; i++) {
        const b = mudBlobs[i];
        const side = i % 2 ? 1 : -1;
        const x = 50 + side * (12 + Math.random() * 34);
        const y = 6 + Math.random() * 62;
        const size = 9 + Math.random() * 13;
        b.style.cssText = 'left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%;width:' + size.toFixed(1) + 'em;height:' + (size * (0.75 + Math.random() * 0.4)).toFixed(1) +
          'em;animation-delay:' + Math.round(Math.random() * 140) + 'ms;--rot:' + Math.round(Math.random() * 360) + 'deg';
      }
    }
    retrigger(n, 'run');
    clearTimeout(n._t);
    n._t = setTimeout(() => n.classList.remove('run'), dur + 260);
  }
  function clearFx() {
    for (const k in sfx) {
      clearTimeout(sfx[k]._t);
      sfx[k].classList.remove('run');
    }
    for (let i = 0; i < toastEls.length; i++) {
      clearTimeout(toastEls[i]._t);
      toastEls[i].classList.remove('run');
    }
    for (const el of [ultiEl, uwarnEl, uresEl]) if (el) { clearTimeout(el._t); el.classList.remove('run'); }
    ultiMarks(null);
  }

  function reset() {
    mapRot = null; // a new race snaps the minimap to the new heading
    clearFx();
    clearTimeout(flashTimer);
    clearTimeout(flashTimer2);
    clearTimeout(countTimer);
    flashEl.classList.remove('on', 'out');
    if (tickerEl) tickerEl.textContent = '';
    countEl.classList.remove('run');
    wrongEl.classList.remove('on');
    last.wrong = false;
    last.posInit = false;
    last.scoreInit = false;
  }

  return {
    node,
    itemEl,
    update,
    showCountdown,
    flashMessage,
    popup,
    screenFx,
    ultiBanner,
    ultiWarn,
    ultiHit,
    ultiResult,
    lapDelta,
    ultiMarks,
    ticker,
    replayLabel,
    podiumLabel,
    coach,
    powerEl,
    show() {
      if (visible) return;
      visible = true;
      reset();
      node.classList.add('on');
      measureMap();
      mapLastDraw = 0;
    },
    hide() {
      if (!visible) return;
      visible = false;
      reset();
      node.classList.remove('on');
    },
    get visible() { return visible; },
    destroy() {
      window.removeEventListener('resize', onResize);
      if (ro) ro.disconnect();
      reset();
    },
  };
}
