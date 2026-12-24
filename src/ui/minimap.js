// The race minimap: the track drawn once into an offscreen canvas, the cars on top ~20 times a second, and the canvas
// turned (CSS transform, every frame) so the player's direction of travel points up. Used by the race HUD (hud.js) and
// by every split-screen view (couch/overlay.js).
const MAP_INTERVAL_MS = 50;

/**
 * @param {HTMLElement} mapBox the square box the map fills (its layout size sets the canvas size)
 * @param {HTMLCanvasElement} canvas the canvas inside it
 */
export function createMinimap(mapBox, canvas) {
  const g = canvas.getContext ? canvas.getContext('2d') : null;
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
    // the Sky Ramp (race/skyramp.js), while it is up: a pulsing gold star
    const sky = mm.sky;
    if (sky) {
      const x = sky.x * mapScale + mapOx, y = sky.z * mapScale + mapOy, k = 1 + 0.22 * Math.sin(now * 0.012), R = r * 2.4 * k;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i & 1 ? R * 0.45 : R;
        if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      g.closePath();
      g.fillStyle = '#ffd23a';
      g.fill();
      g.lineWidth = mapPx * 0.012;
      g.strokeStyle = '#0b0f22';
      g.stroke();
    }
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

  return {
    /** draw `mm` ({ points, heading, cars: [{ x, z, color, isPlayer }], sky: { x, z } | null }); cheap to call every frame */
    draw: drawMap,
    /** the box changed size: measure again (and redraw at once) */
    measure() { measureMap(); mapLastDraw = 0; },
    /** forget the size (hidden): measured again on the next draw */
    invalidate() { mapPx = 0; },
    /** a new race: snap to the new heading instead of turning to it */
    reset() { mapRot = null; },
  };
}
