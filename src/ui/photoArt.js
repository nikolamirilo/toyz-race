// Toyz Race — photo mode artwork: the filters, the frames, the stickers and the logo, all drawn with canvas calls so
// the picture on screen and the saved file come from the same code.

/** CSS filter strings (the canvas shows them live; the saved picture applies the same list) */
export const FILTERS = [
  { id: 'none', name: 'None', css: '' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(1.45) contrast(1.1)' },
  { id: 'warm', name: 'Warm', css: 'sepia(0.35) saturate(1.3) brightness(1.04)' },
  { id: 'cool', name: 'Cool', css: 'hue-rotate(-12deg) saturate(1.15) contrast(1.05)' },
  { id: 'noir', name: 'Noir', css: 'grayscale(1) contrast(1.25)' },
  { id: 'retro', name: 'Retro', css: 'sepia(0.7) saturate(1.2) contrast(0.95) brightness(1.05)' },
  { id: 'toy', name: 'Toy', css: 'saturate(1.8) contrast(1.15) brightness(1.05)' },
];

export const FRAMES = [
  { id: 'none', name: 'None' },
  { id: 'print', name: 'Print' },
  { id: 'film', name: 'Film' },
  { id: 'toybox', name: 'Toy box' },
  { id: 'flag', name: 'Flag' },
];

// ------------------------------------------------------------------------------------------------ filters by hand
// Browsers without CanvasRenderingContext2D.filter (Safari) get the same maths as the CSS filter functions.
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
function matrixOf(fn, a) {
  if (fn === 'grayscale') { const k = 1 - Math.min(1, a); return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k]; }
  if (fn === 'sepia') { const k = 1 - Math.min(1, a); return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]; }
  if (fn === 'saturate') return [0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a, 0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a, 0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a];
  if (fn === 'hue-rotate') {
    const c = Math.cos(a), s = Math.sin(a);
    return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
      0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072];
  }
  return null;
}
/** applies a CSS filter list to ImageData in place */
export function filterPixels(img, css) {
  const d = img.data;
  const re = /([a-z-]+)\(([-\d.]+)(deg)?\)/g;
  let m;
  while ((m = re.exec(css))) {
    const fn = m[1];
    let a = parseFloat(m[2]);
    if (m[3]) a = (a * Math.PI) / 180;
    const M = matrixOf(fn, a);
    if (M) {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = clamp(M[0] * r + M[1] * g + M[2] * b);
        d[i + 1] = clamp(M[3] * r + M[4] * g + M[5] * b);
        d[i + 2] = clamp(M[6] * r + M[7] * g + M[8] * b);
      }
    } else if (fn === 'brightness') {
      for (let i = 0; i < d.length; i += 4) { d[i] = clamp(d[i] * a); d[i + 1] = clamp(d[i + 1] * a); d[i + 2] = clamp(d[i + 2] * a); }
    } else if (fn === 'contrast') {
      const o = 127.5 * (1 - a);
      for (let i = 0; i < d.length; i += 4) { d[i] = clamp(d[i] * a + o); d[i + 1] = clamp(d[i + 1] * a + o); d[i + 2] = clamp(d[i + 2] * a + o); }
    }
  }
  return img;
}

// ------------------------------------------------------------------------------------------------ stickers
// Each draws in a box from -1 to 1 (y down). stick() gives it the white die-cut edge and the dark outline.
const INK = '#141a33';
function stick(g, path, fill, extra) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  path(g);
  g.lineWidth = 0.34; g.strokeStyle = '#ffffff'; g.stroke();
  path(g);
  g.lineWidth = 0.14; g.strokeStyle = INK; g.stroke();
  path(g);
  g.fillStyle = fill; g.fill();
  if (extra) extra(g);
}
function starPath(g, n, r0, r1, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n, r = i % 2 ? r1 : r0;
    g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
}
function label(g, text, size, y, fill = '#fff', font = '900 italic') {
  g.font = `${font} ${size}px "Arial Black", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = size * 0.22; g.strokeStyle = INK; g.lineJoin = 'round';
  g.strokeText(text, 0, y);
  g.fillStyle = fill;
  g.fillText(text, 0, y);
}

export const STICKERS = [
  { id: 'star', name: 'Star', draw(g) {
    stick(g, (c) => starPath(c, 5, 0.86, 0.38), '#ffd02e', (c) => { c.beginPath(); c.ellipse(-0.2, -0.22, 0.14, 0.08, -0.6, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,.75)'; c.fill(); });
  } },
  { id: 'bolt', name: 'Bolt', draw(g) {
    stick(g, (c) => { c.beginPath(); c.moveTo(0.2, -0.9); c.lineTo(-0.52, 0.12); c.lineTo(-0.06, 0.12); c.lineTo(-0.26, 0.9); c.lineTo(0.54, -0.2); c.lineTo(0.06, -0.2); c.closePath(); }, '#19d3c5');
  } },
  { id: 'flame', name: 'Flame', draw(g) {
    const outer = (c) => { c.beginPath(); c.moveTo(0, -0.92); c.bezierCurveTo(0.2, -0.45, 0.72, -0.2, 0.62, 0.34); c.bezierCurveTo(0.56, 0.74, 0.26, 0.9, 0, 0.9); c.bezierCurveTo(-0.3, 0.9, -0.62, 0.7, -0.62, 0.3); c.bezierCurveTo(-0.62, 0.02, -0.44, -0.1, -0.36, -0.34); c.bezierCurveTo(-0.2, -0.2, -0.12, -0.1, -0.1, 0.02); c.bezierCurveTo(0.02, -0.3, -0.02, -0.6, 0, -0.92); c.closePath(); };
    stick(g, outer, '#ff6b1a', (c) => { c.beginPath(); c.moveTo(0.02, 0.0); c.bezierCurveTo(0.3, 0.22, 0.36, 0.5, 0.2, 0.7); c.bezierCurveTo(0.08, 0.84, -0.2, 0.82, -0.28, 0.62); c.bezierCurveTo(-0.36, 0.4, -0.12, 0.3, 0.02, 0.0); c.closePath(); c.fillStyle = '#ffd02e'; c.fill(); });
  } },
  { id: 'crown', name: 'Crown', draw(g) {
    stick(g, (c) => { c.beginPath(); c.moveTo(-0.8, 0.55); c.lineTo(-0.86, -0.42); c.lineTo(-0.4, 0.02); c.lineTo(0, -0.7); c.lineTo(0.4, 0.02); c.lineTo(0.86, -0.42); c.lineTo(0.8, 0.55); c.closePath(); }, '#ffd02e', (c) => {
      c.fillStyle = '#ff3d77'; [[-0.86, -0.42], [0, -0.7], [0.86, -0.42]].forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 0.13, 0, Math.PI * 2); c.fill(); c.lineWidth = 0.07; c.strokeStyle = INK; c.stroke(); });
      c.fillStyle = '#e0a800'; c.fillRect(-0.76, 0.3, 1.52, 0.2);
    });
  } },
  { id: 'heart', name: 'Heart', draw(g) {
    stick(g, (c) => { c.beginPath(); c.moveTo(0, 0.82); c.bezierCurveTo(-1.2, 0.0, -0.8, -0.9, 0, -0.34); c.bezierCurveTo(0.8, -0.9, 1.2, 0.0, 0, 0.82); c.closePath(); }, '#ff3d77', (c) => { c.beginPath(); c.ellipse(-0.36, -0.28, 0.16, 0.1, -0.7, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,.7)'; c.fill(); });
  } },
  { id: 'wow', name: 'Wow', draw(g) {
    stick(g, (c) => starPath(c, 12, 0.94, 0.7), '#ff6b1a');
    label(g, 'WOW', 0.5, 0.03, '#fff');
  } },
  { id: 'first', name: '1st', draw(g) {
    stick(g, (c) => { c.beginPath(); c.moveTo(-0.34, 0.2); c.lineTo(-0.5, 0.94); c.lineTo(-0.16, 0.72); c.lineTo(0, 0.94); c.lineTo(0.16, 0.72); c.lineTo(0.5, 0.94); c.lineTo(0.34, 0.2); c.closePath(); }, '#2f7de9');
    stick(g, (c) => starPath(c, 14, 0.66, 0.56, 0), '#ffd02e');
    g.translate(0, -0.02);
    label(g, '1st', 0.46, 0, INK, '900');
  } },
  { id: 'flagst', name: 'Flag', draw(g) {
    stick(g, (c) => { c.beginPath(); c.moveTo(-0.6, -0.8); c.bezierCurveTo(-0.2, -0.95, 0.3, -0.5, 0.82, -0.68); c.lineTo(0.82, 0.12); c.bezierCurveTo(0.3, 0.3, -0.2, -0.15, -0.6, 0); c.closePath(); }, '#ffffff', (c) => {
      c.save();
      c.beginPath(); c.moveTo(-0.6, -0.8); c.bezierCurveTo(-0.2, -0.95, 0.3, -0.5, 0.82, -0.68); c.lineTo(0.82, 0.12); c.bezierCurveTo(0.3, 0.3, -0.2, -0.15, -0.6, 0); c.closePath(); c.clip();
      c.fillStyle = INK;
      for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) if ((x + y) % 2) c.fillRect(-0.62 + x * 0.25, -1.0 + y * 0.25, 0.25, 0.25);
      c.restore();
    });
    g.lineCap = 'round'; g.lineWidth = 0.3; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(-0.66, -0.84); g.lineTo(-0.66, 0.86); g.stroke();
    g.lineWidth = 0.14; g.strokeStyle = INK; g.beginPath(); g.moveTo(-0.66, -0.84); g.lineTo(-0.66, 0.86); g.stroke();
  } },
  { id: 'vroom', name: 'Vroom', draw(g) {
    stick(g, (c) => { c.beginPath(); c.ellipse(0, -0.12, 0.92, 0.6, 0, 0, Math.PI * 2); c.closePath(); c.moveTo(-0.5, 0.3); c.lineTo(-0.62, 0.9); c.lineTo(-0.1, 0.44); c.closePath(); }, '#ffffff');
    label(g, 'VROOM', 0.34, -0.1, '#ff6b1a');
  } },
  { id: 'trophy', name: 'Trophy', draw(g) {
    stick(g, (c) => {
      c.beginPath();
      c.moveTo(-0.46, -0.84); c.lineTo(0.46, -0.84); c.lineTo(0.42, -0.2); c.bezierCurveTo(0.38, 0.14, 0.16, 0.24, 0.1, 0.3); c.lineTo(0.1, 0.52); c.lineTo(0.38, 0.6); c.lineTo(0.38, 0.86); c.lineTo(-0.38, 0.86); c.lineTo(-0.38, 0.6); c.lineTo(-0.1, 0.52); c.lineTo(-0.1, 0.3); c.bezierCurveTo(-0.16, 0.24, -0.38, 0.14, -0.42, -0.2); c.closePath();
      c.moveTo(0.46, -0.66); c.bezierCurveTo(0.96, -0.7, 0.9, -0.06, 0.4, -0.1);
      c.moveTo(-0.46, -0.66); c.bezierCurveTo(-0.96, -0.7, -0.9, -0.06, -0.4, -0.1);
    }, '#ffd02e', (c) => { c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(-0.3, -0.72, 0.12, 0.5); c.fillStyle = '#8a5a12'; c.fillRect(-0.38, 0.62, 0.76, 0.24); });
  } },
];
const STICKER_BY_ID = Object.fromEntries(STICKERS.map((s) => [s.id, s]));

/** a sticker centred at (x, y) px, `size` px across, turned by `rot` radians */
export function drawSticker(g, id, x, y, size, rot = 0) {
  const s = STICKER_BY_ID[id];
  if (!s) return;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(size / 2, size / 2);
  s.draw(g);
  g.restore();
}

// ------------------------------------------------------------------------------------------------ frames + logo
function logo(g, x, y, h, align = 'right') {
  g.save();
  g.font = `900 italic ${h}px "Arial Black", Arial, sans-serif`;
  g.textBaseline = 'alphabetic';
  const wT = g.measureText('TOYZ ').width, wR = g.measureText('RACE').width;
  const x0 = align === 'right' ? x - wT - wR : align === 'center' ? x - (wT + wR) / 2 : x;
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.lineWidth = h * 0.2; g.strokeStyle = 'rgba(8,11,28,.85)';
  g.strokeText('TOYZ ', x0, y); g.strokeText('RACE', x0 + wT, y);
  g.fillStyle = '#ffffff'; g.fillText('TOYZ ', x0, y);
  g.fillStyle = '#ff6b1a'; g.fillText('RACE', x0 + wT, y);
  g.restore();
}
function roundRect(g, x, y, w, h, r, begin = true) {
  if (begin) g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

/**
 * Everything on top of the picture: the frame, the stickers, the logo.
 * @param {CanvasRenderingContext2D} g
 * @param {number} W @param {number} H
 * @param {{ frame: string, stickers: { id: string, x: number, y: number, size: number, rot: number }[], logo: boolean, caption?: string, sub?: string, selected?: number }} st
 *   sticker x / y are fractions of the picture, size a fraction of its height
 */
export function drawDecor(g, W, H, st) {
  const u = H / 100; // one percent of the height
  const frame = st.frame || 'none';
  let logoAt = { x: W - 3 * u, y: H - 3.2 * u, h: 3.6 * u, align: 'right' };
  if (frame === 'print') {
    const b = 3.2 * u, bot = 13 * u;
    g.fillStyle = '#fbf8f0';
    g.fillRect(0, 0, W, b); g.fillRect(0, 0, b, H); g.fillRect(W - b, 0, b, H); g.fillRect(0, H - bot, W, bot);
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = Math.max(1, 0.15 * u);
    g.strokeRect(b, b, W - 2 * b, H - b - bot);
    g.fillStyle = '#1b2140';
    g.font = `800 ${4.6 * u}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    if (st.caption) g.fillText(st.caption, b + 1.5 * u, H - bot + 6.6 * u);
    g.fillStyle = '#69708f';
    g.font = `600 ${2.6 * u}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    if (st.sub) g.fillText(st.sub, b + 1.5 * u, H - bot + 10.4 * u);
    logoAt = { x: W - b - 1.5 * u, y: H - bot + 8.4 * u, h: 4.4 * u, align: 'right' };
  } else if (frame === 'film') {
    const bar = 9 * u;
    g.fillStyle = '#0a0a0c';
    g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
    g.fillStyle = '#e9e6dc';
    const hw = 3.6 * u, hh = 4.4 * u, gap = 7.4 * u;
    for (let x = gap * 0.4; x < W; x += gap) {
      roundRect(g, x, (bar - hh) / 2, hw, hh, 0.7 * u); g.fill();
      roundRect(g, x, H - bar + (bar - hh) / 2, hw, hh, 0.7 * u); g.fill();
    }
    logoAt = { x: W - 3 * u, y: H - bar - 2.4 * u, h: 3.4 * u, align: 'right' };
  } else if (frame === 'toybox') {
    const b = 4.2 * u;
    g.save();
    g.beginPath(); g.rect(0, 0, W, H); roundRect(g, b, b, W - 2 * b, H - 2 * b, 3.5 * u, false);
    g.fillStyle = '#ff6b1a'; g.fill('evenodd');
    g.restore();
    g.lineWidth = 0.9 * u; g.strokeStyle = '#ffd02e';
    roundRect(g, b, b, W - 2 * b, H - 2 * b, 3.5 * u); g.stroke();
    g.lineWidth = 0.35 * u; g.strokeStyle = INK;
    roundRect(g, b - 0.45 * u, b - 0.45 * u, W - 2 * b + 0.9 * u, H - 2 * b + 0.9 * u, 3.9 * u); g.stroke();
    // a star in each corner
    for (const [x, y] of [[b, b], [W - b, b], [b, H - b], [W - b, H - b]]) drawSticker(g, 'star', x, y, 9 * u, 0.2);
    if (st.caption) {
      g.font = `900 italic ${3.4 * u}px "Arial Black", Arial, sans-serif`;
      const tw = g.measureText(st.caption).width + 5 * u;
      g.fillStyle = INK; roundRect(g, (W - tw) / 2, 0.5 * u, tw, 6.4 * u, 2 * u); g.fill();
      g.fillStyle = '#ffd02e'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(st.caption, W / 2, 3.8 * u);
    }
    logoAt = { x: W - b - 3.5 * u, y: H - b - 2.6 * u, h: 3.8 * u, align: 'right' };
  } else if (frame === 'flag') {
    const bar = 6 * u, sq = bar / 2;
    for (const y0 of [0, H - bar]) {
      g.fillStyle = '#f4f4f4'; g.fillRect(0, y0, W, bar);
      g.fillStyle = '#101320';
      for (let x = 0, i = 0; x < W; x += sq, i++) for (let r = 0; r < 2; r++) if ((i + r) % 2 === 0) g.fillRect(x, y0 + r * sq, sq, sq);
    }
    g.fillStyle = '#ff6b1a'; g.fillRect(0, bar, W, 0.8 * u); g.fillRect(0, H - bar - 0.8 * u, W, 0.8 * u);
    logoAt = { x: W - 3 * u, y: H - bar - 3 * u, h: 3.6 * u, align: 'right' };
  }
  const list = st.stickers || [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    drawSticker(g, s.id, s.x * W, s.y * H, s.size * H, s.rot || 0);
    if (st.selected === i) {
      const r = s.size * H * 0.62;
      g.save();
      g.setLineDash([1.2 * u, 0.9 * u]);
      g.lineWidth = 0.3 * u; g.strokeStyle = '#ffffff';
      g.beginPath(); g.arc(s.x * W, s.y * H, r, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
  }
  if (st.logo) logo(g, logoAt.x, logoAt.y, logoAt.h, logoAt.align);
}
