// Canvas-drawn textures. Every function here is a draw callback factory: (g, w, h) => void.
// They only run in the browser (see canvasTex in util.js).

function speckle(g, w, h, n, colors, s0 = 1, s1 = 3, alpha = 1) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    const s = s0 + Math.random() * (s1 - s0);
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  g.globalAlpha = 1;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Road: u across (canvas x), v along (canvas y). styles: paving | mat | neon | planks | ice | gravel | dirt | felt | tiles | snow | sand | lake */
export const drawRoad = (style) => (g, w, h) => {
  const S = {
    paving: { base: '#8d8983', sp: ['#7c7872', '#9d9992', '#a8a39b', '#6f6b66'], edge: '#f6f1e4', dash: '#ffd84a' },
    mat: { base: '#3a3e4b', sp: ['#333743', '#444958', '#2d303b'], edge: '#ffd23c', dash: '#f4f4f4' },
    neon: { base: '#0f1228', sp: ['#141837', '#0b0d1e', '#1a1f45'], edge: '#27f0ff', dash: '#ff3fd0' },
    ice: { base: '#8fb0cc', sp: ['#7fa2c0', '#a5c2db', '#6f94b5', '#bcd3e6'], edge: '#1f5fbf', dash: '#e8f2fb' },
    planks: { base: '#b98a55', sp: ['#a97b49', '#c79a63'], edge: '#fbf6ea', dash: '#fbf6ea' },
    gravel: { base: '#cbbfa6', sp: ['#b5a88e', '#ddd3bd', '#a8997c', '#e9e2d2', '#8f826b'], edge: '#ffffff', dash: null },
    dirt: { base: '#8a6a48', sp: ['#7a5b3c', '#9b7a55', '#6c4f33', '#a8875f'], edge: '#f2e6cf', dash: null },
    felt: { base: '#2f7a4a', sp: ['#2a6f43', '#358552', '#276640'], edge: '#ffe07a', dash: '#ffe07a' },
    snow: { base: '#eef4fa', sp: ['#dfe9f4', '#ffffff', '#cfdceb', '#e6eef7'], edge: '#e53a2f', dash: null },
    sand: { base: '#e3c98f', sp: ['#d6ba7c', '#efdcaa', '#c9ab6c', '#f5e6bf'], edge: '#ffffff', dash: null },
    tiles: { base: '#e9e4dc', sp: [], edge: '#2b6fd6', dash: '#2b6fd6' },
    lake: { base: '#bfe4f6', sp: ['#d6f0fb', '#a9d6ee', '#e9f8ff', '#98cbe6'], edge: '#ffffff', dash: null },
    flagstone: { base: '#cfae7a', sp: [], edge: '#f4e6c8', dash: null },
    pixel: { base: '#8a8a8a', sp: [], edge: '#f2f2f2', dash: '#f2d23a' },
    moss: { base: '#6e5a3c', sp: ['#5e4c32', '#7d6847', '#4f6b34', '#8a7550', '#5a7a3a'], edge: '#e8dcc0', dash: null },
  }[style];
  g.fillStyle = S.base;
  g.fillRect(0, 0, w, h);
  if (style === 'planks') {
    const n = 16, ph = h / n;
    const tones = ['#b98a55', '#c2945e', '#ad7e4a', '#c99c66', '#b5854f', '#a67743'];
    for (let i = 0; i < n; i++) {
      g.fillStyle = tones[(i * 5 + ((i * i) % 3)) % tones.length];
      g.fillRect(0, i * ph, w, ph);
      // grain
      g.globalAlpha = 0.16;
      for (let k = 0; k < 26; k++) {
        g.fillStyle = k % 2 ? '#6e4a25' : '#e3bd8a';
        const y = i * ph + 3 + Math.random() * (ph - 6);
        const x = Math.random() * w;
        g.fillRect(x, y, 40 + Math.random() * 160, 1.5);
      }
      g.globalAlpha = 1;
      g.fillStyle = '#5a3c1e';
      g.fillRect(0, i * ph, w, 3);
      g.fillStyle = 'rgba(255,235,200,0.25)';
      g.fillRect(0, i * ph + 3, w, 2);
      g.fillStyle = '#4b3520';
      for (const x of [20, w - 24, w / 2 - 2]) { g.beginPath(); g.arc(x, i * ph + ph / 2, 3, 0, 7); g.fill(); }
    }
  } else if (style === 'tiles') {
    // chequer of big floor tiles with grout
    const n = 4, tw = w / n, th = h / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#e9e4dc' : '#cfd8e6';
      g.fillRect(x * tw, y * th, tw, th);
    }
    speckle(g, w, h, 2500, ['#d9d3c9', '#f6f2ec', '#bfc8d6'], 1, 2, 0.35);
    g.fillStyle = '#a9a39a';
    for (let x = 0; x <= n; x++) g.fillRect(x * tw - 2, 0, 4, h);
    for (let y = 0; y <= 8; y++) g.fillRect(0, y * th - 2, w, 4);
  } else if (style === 'flagstone') {
    // big sandstone slabs, offset row to row, sand in the joints
    const rows = 6, rh = h / rows;
    const tones = ['#d6b582', '#c9a670', '#dcbf8e', '#c2a06a', '#d1ad78'];
    for (let y = 0; y < rows; y++) {
      const n = 3 + (y % 2), sw = w / n, off = (y % 2) * sw * 0.5;
      for (let x = -1; x < n; x++) {
        g.fillStyle = tones[(x + 7 * y + 20) % tones.length];
        g.fillRect(off + x * sw + 3, y * rh + 3, sw - 6, rh - 6);
      }
    }
    speckle(g, w, h, 7000, ['#b8955c', '#e8cfa0', '#a8854f'], 1, 3, 0.45);
    g.globalAlpha = 0.12;
    g.fillStyle = '#5a3d24';
    for (const x of [0.3, 0.36, 0.63, 0.7]) g.fillRect(x * w - 7, 0, 14, h);
    g.globalAlpha = 1;
  } else if (style === 'pixel') {
    // blocky cobblestone: a 16 x 16 grid of grey cells, every one its own shade
    const n = 16, cw = w / n, ch = h / n;
    const tones = ['#7a7a7a', '#8e8e8e', '#6b6b6b', '#9a9a9a', '#838383', '#5f5f5f'];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = tones[(x * 7 + y * 13 + ((x * y) % 5)) % tones.length];
      g.fillRect(x * cw, y * ch, cw, ch);
    }
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < n; y += 2) for (let x = (y / 2) % 2; x < n; x += 3) g.fillRect(x * cw, y * ch + ch - 3, cw * 2, 3);
  } else if (style === 'lake') {
    // clear frozen lake: smooth blue ice, frosty patches and white cracks
    speckle(g, w, h, 5000, S.sp, 2, 7, 0.45);
    g.globalAlpha = 0.22;
    g.fillStyle = '#ffffff';
    for (let k = 0; k < 18; k++) { g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 8 + Math.random() * 30, Math.random() * 3, 0, 7); g.fill(); }
    g.globalAlpha = 0.7;
    g.strokeStyle = '#f4fbff';
    for (let k = 0; k < 14; k++) {
      let x = Math.random() * w, y = Math.random() * h;
      g.lineWidth = 1 + Math.random() * 1.5;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 6; j++) { x += (Math.random() - 0.5) * 90; y += (Math.random() - 0.5) * 90; g.lineTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  } else {
    if (style === 'gravel' || style === 'dirt' || style === 'snow' || style === 'sand' || style === 'moss') {
      // packed path: coarse pebbles, no lane markings
      speckle(g, w, h, 16000, S.sp, 1.5, style === 'gravel' ? 6 : 4, 0.8);
      g.globalAlpha = 0.18;
      g.fillStyle = { gravel: '#7d705a', dirt: '#4d3520', snow: '#9fb4cc', sand: '#a88a52', moss: '#3a2a18' }[style];
      for (const x of [0.32, 0.68]) g.fillRect(x * w - 14, 0, 28, h); // worn wheel ruts
      g.globalAlpha = 1;
    } else speckle(g, w, h, 9000, S.sp, 1, 3, 0.55);
    if (style === 'felt') {
      g.globalAlpha = 0.08;
      g.fillStyle = '#000000';
      for (let k = 0; k < 1400; k++) g.fillRect(Math.random() * w, Math.random() * h, 1, 6 + Math.random() * 10);
      g.globalAlpha = 1;
    }
    if (style === 'neon') {
      g.strokeStyle = 'rgba(80,110,255,0.16)';
      g.lineWidth = 2;
      for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, (i * h) / 8); g.lineTo(w, (i * h) / 8); g.stroke(); }
      for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo((i * w) / 4, 0); g.lineTo((i * w) / 4, h); g.stroke(); }
    }
    if (style === 'mat') {
      g.globalAlpha = 0.07;
      g.fillStyle = '#ffffff';
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
      g.globalAlpha = 1;
    }
    // tyre marks
    g.globalAlpha = S.dash === null ? 0 : 0.1;
    g.fillStyle = '#000';
    for (const x of [0.3, 0.36, 0.63, 0.7]) g.fillRect(x * w - 7, 0, 14, h);
    g.globalAlpha = 1;
  }
  // edge lines
  const glow = style === 'neon';
  if (glow) { g.shadowColor = S.edge; g.shadowBlur = 14; }
  g.fillStyle = S.edge;
  g.globalAlpha = style === 'planks' ? 0.85 : 1;
  g.fillRect(w * 0.035, 0, w * 0.025, h);
  g.fillRect(w * 0.94, 0, w * 0.025, h);
  // centre dashes (2 per tile)
  if (glow) g.shadowColor = S.dash;
  if (S.dash) {
    g.fillStyle = S.dash;
    g.fillRect(w * 0.488, h * 0.06, w * 0.024, h * 0.26);
    g.fillRect(w * 0.488, h * 0.56, w * 0.024, h * 0.26);
  }
  g.globalAlpha = 1;
  g.shadowBlur = 0;
};

export const drawChecker = (a = '#f7f7f7', b = '#16161a') => (g, w, h) => {
  g.fillStyle = a; g.fillRect(0, 0, w, h);
  g.fillStyle = b; g.fillRect(0, 0, w / 2, h / 2); g.fillRect(w / 2, h / 2, w / 2, h / 2);
};

/** Chevrons pointing to +u (canvas right). */
export const drawChevron = (bg, fg) => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  for (let i = 0; i < 2; i++) {
    const x = w * (0.08 + i * 0.5);
    g.beginPath();
    g.moveTo(x, h * 0.1); g.lineTo(x + w * 0.18, h * 0.1); g.lineTo(x + w * 0.36, h * 0.5);
    g.lineTo(x + w * 0.18, h * 0.9); g.lineTo(x, h * 0.9); g.lineTo(x + w * 0.18, h * 0.5);
    g.closePath(); g.fill();
  }
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
};

/** Boost arrows pointing to +v (canvas up), transparent background. */
export const drawBoost = (c1 = '#fff36b', c2 = '#ff8a1e') => (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const grd = g.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, 'rgba(255,140,30,0)'); grd.addColorStop(0.5, 'rgba(255,170,40,0.55)'); grd.addColorStop(1, 'rgba(255,140,30,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.shadowColor = c2; g.shadowBlur = 18;
  for (let i = 0; i < 2; i++) {
    const y0 = h * (0.5 * i);
    g.fillStyle = i ? c1 : '#ffffff';
    g.beginPath();
    g.moveTo(w * 0.5, y0 + h * 0.06); g.lineTo(w * 0.92, y0 + h * 0.34); g.lineTo(w * 0.92, y0 + h * 0.46);
    g.lineTo(w * 0.5, y0 + h * 0.2); g.lineTo(w * 0.08, y0 + h * 0.46); g.lineTo(w * 0.08, y0 + h * 0.34);
    g.closePath(); g.fill();
  }
  g.shadowBlur = 0;
};

export const drawBanner = (text, bg, fg, accent) => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const s = h / 4;
  for (let x = 0; x < w; x += s) for (let y = 0; y < 2; y++) {
    g.fillStyle = ((x / s + y) | 0) % 2 ? '#111' : '#fafafa';
    g.fillRect(x, y ? h - s * 0.5 : 0, s, s * 0.5);
  }
  g.fillStyle = accent;
  g.fillRect(0, s * 0.5, w, 6); g.fillRect(0, h - s * 0.5 - 6, w, 6);
  g.font = `900 ${Math.floor(h * 0.42)}px "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,0.55)';
  let fs = h * 0.42;
  while (g.measureText(text).width > w * 0.9 && fs > 10) { fs -= 4; g.font = `900 ${Math.floor(fs)}px "Arial Black", Impact, sans-serif`; }
  g.strokeText(text, w / 2, h / 2 + 2);
  g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 2);
};

export const drawGrass = () => (g, w, h) => {
  g.fillStyle = '#5fae3c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = ['rgba(120,200,80,0.25)', 'rgba(60,140,50,0.25)', 'rgba(150,210,90,0.2)'][i % 3];
    g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 30 + Math.random() * 60, 0, 7); g.fill();
  }
  const cs = ['#4b9a32', '#6fc048', '#88d058', '#3f8a2c', '#7ac74e'];
  g.lineWidth = 2;
  for (let i = 0; i < 5000; i++) {
    g.strokeStyle = cs[(Math.random() * cs.length) | 0];
    const x = Math.random() * w, y = Math.random() * h;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 7, y - 5 - Math.random() * 9); g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = ['#fff', '#ffe866', '#ffd0e8'][i % 3];
    g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 2.2, 0, 7); g.fill();
  }
};

/** 2x2 floor tiles. */
export const drawTiles = (a, b, grout, sparkle) => (g, w, h) => {
  const s = w / 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? a : b;
    g.fillRect(i * s, j * s, s, s);
    const grd = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
    grd.addColorStop(0, 'rgba(255,255,255,0.10)'); grd.addColorStop(1, 'rgba(0,0,0,0.10)');
    g.fillStyle = grd; g.fillRect(i * s, j * s, s, s);
  }
  speckle(g, w, h, 2500, sparkle || ['rgba(255,255,255,0.5)', 'rgba(0,0,0,0.35)'], 1, 2.5, 0.25);
  g.fillStyle = grout;
  for (let i = 0; i <= 2; i++) { g.fillRect(i * s - 3, 0, 6, h); g.fillRect(0, i * s - 3, w, 6); }
};

export const drawSand = () => (g, w, h) => {
  g.fillStyle = '#ecd29a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,236,190,0.3)' : 'rgba(205,165,105,0.22)';
    g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 30 + Math.random() * 70, 0, 7); g.fill();
  }
  g.lineWidth = 3;
  for (let k = 0; k < 14; k++) {
    g.strokeStyle = k % 2 ? 'rgba(190,150,95,0.35)' : 'rgba(255,244,210,0.4)';
    const y0 = (k + 0.5) * (h / 14);
    g.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin((x / w) * Math.PI * 4 + k) * 6;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  speckle(g, w, h, 7000, ['#d8b678', '#f8e6b8', '#c9a468', '#fff3cf'], 1, 2.5, 0.6);
};

export const drawWood = (base = '#b07a45') => (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.18;
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 ? '#5a3a1c' : '#e4b983';
    g.fillRect(0, Math.random() * h, w, 1 + Math.random() * 2.5);
  }
  g.globalAlpha = 1;
};

export const drawWallpaper = (a, b, dot) => (g, w, h) => {
  g.fillStyle = a; g.fillRect(0, 0, w, h);
  g.fillStyle = b;
  for (let i = 0; i < 4; i++) g.fillRect((i + 0.25) * (w / 4), 0, w / 8, h);
  g.fillStyle = dot;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    g.beginPath(); g.arc((i + 0.75) * (w / 4), (j + 0.5) * (h / 4), w / 60, 0, 7); g.fill();
  }
};

export const drawSiding = () => (g, w, h) => {
  g.fillStyle = '#f2e9d8'; g.fillRect(0, 0, w, h);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const y = (i * h) / n;
    const grd = g.createLinearGradient(0, y, 0, y + h / n);
    grd.addColorStop(0, 'rgba(255,255,255,0.35)'); grd.addColorStop(0.85, 'rgba(0,0,0,0.04)'); grd.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = grd; g.fillRect(0, y, w, h / n);
  }
};

export const drawRug = () => (g, w, h) => {
  g.fillStyle = '#b2433f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f0d9a8'; g.fillRect(w * 0.04, h * 0.06, w * 0.92, h * 0.88);
  g.fillStyle = '#2f5d7c'; g.fillRect(w * 0.07, h * 0.1, w * 0.86, h * 0.8);
  g.fillStyle = '#d98e3f';
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
    const x = w * (0.12 + i * 0.095), y = h * (0.18 + j * 0.16);
    g.beginPath(); g.moveTo(x, y - h * 0.05); g.lineTo(x + w * 0.03, y); g.lineTo(x, y + h * 0.05); g.lineTo(x - w * 0.03, y); g.closePath();
    g.fillStyle = (i + j) % 2 ? '#d98e3f' : '#f0d9a8'; g.fill();
  }
  speckle(g, w, h, 6000, ['rgba(0,0,0,0.25)', 'rgba(255,255,255,0.2)'], 1, 2, 0.5);
};

const BRANDS = [
  ['ZAPPO', '#e6332a', '#ffd400'], ['MEGA BLOX', '#1565c0', '#ffeb3b'], ['TURBO OATS', '#f57c00', '#fff8e1'], ['STAR BITES', '#6a1b9a', '#ffd54f'],
  ['ROBO PALS', '#00897b', '#e0f7fa'], ['FIZZ POP', '#d81b60', '#fff'], ['KITE KIT', '#29b6f6', '#fff59d'], ['WOBBLE', '#7cb342', '#fff'],
  ['DINO CRUNCH', '#388e3c', '#ffcc80'], ['PUZZLE 500', '#5d4037', '#ffe082'], ['GLOW GOO', '#212121', '#76ff03'], ['SPACE CAT', '#283593', '#ff80ab'],
  ['BUBBLE UP', '#00acc1', '#ffffff'], ['CHOO CHOO', '#c62828', '#ffffff'], ['MARBLES', '#fbc02d', '#1a237e'], ['YUM RINGS', '#ef6c00', '#fffde7'],
];
export const BRAND_COLORS = BRANDS.map((b) => b[1]);

/** 4x4 atlas of original, made-up package fronts. */
export const drawPackages = () => (g, w, h) => {
  const s = w / 4;
  BRANDS.forEach(([name, bg, fg], i) => {
    const x = (i % 4) * s, y = Math.floor(i / 4) * s;
    g.save();
    g.beginPath(); g.rect(x, y, s, s); g.clip();
    g.fillStyle = bg; g.fillRect(x, y, s, s);
    // diagonal band
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.beginPath(); g.moveTo(x, y + s * 0.75); g.lineTo(x + s, y + s * 0.35); g.lineTo(x + s, y + s * 0.6); g.lineTo(x, y + s); g.closePath(); g.fill();
    // burst / mascot blob
    g.fillStyle = fg;
    g.beginPath();
    const cx = x + s * 0.5, cy = y + s * 0.6, k = 12 + (i % 3) * 4;
    for (let a = 0; a < k * 2; a++) {
      const r = s * (a % 2 ? 0.22 : 0.3), t = (a / (k * 2)) * Math.PI * 2;
      g.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
    }
    g.closePath(); g.fill();
    g.fillStyle = bg;
    g.beginPath(); g.arc(cx - s * 0.07, cy - s * 0.02, s * 0.035, 0, 7); g.arc(cx + s * 0.07, cy - s * 0.02, s * 0.035, 0, 7); g.fill();
    g.lineWidth = s * 0.02; g.strokeStyle = bg;
    g.beginPath(); g.arc(cx, cy + s * 0.03, s * 0.09, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    // title plate
    g.fillStyle = 'rgba(0,0,0,0.28)'; roundRect(g, x + s * 0.06, y + s * 0.07, s * 0.88, s * 0.2, s * 0.04); g.fill();
    let fs = s * 0.15;
    g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
    while (g.measureText(name).width > s * 0.8) { fs -= 2; g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.fillText(name, x + s * 0.5, y + s * 0.175);
    // plain corner (used by box tops) — bottom-left of the cell in UV space
    g.fillStyle = bg; g.fillRect(x, y + s * 0.88, s * 0.12, s * 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, s - 4, s - 4);
    g.restore();
  });
};

export const drawNeonText = (text, color) => (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(8,8,24,0.82)'; roundRect(g, 4, 4, w - 8, h - 8, 26); g.fill();
  g.lineWidth = 8; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 26;
  roundRect(g, 16, 16, w - 32, h - 32, 20); g.stroke();
  let fs = h * 0.56;
  g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
  while (g.measureText(text).width > w * 0.82) { fs -= 4; g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 4);
  g.shadowBlur = 8; g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; g.fillText(text, w / 2, h / 2 + 4);
  g.globalAlpha = 1; g.shadowBlur = 0;
};

export const drawGlow = () => (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
};

/** Vertical gradient for scene.background. stops: [[pos, css], ...] top (0) to bottom (1). */
export const drawGradient = (stops) => (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  for (const [p, c] of stops) grd.addColorStop(p, c);
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
};

export const drawWater = () => (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#ff9d5c'); grd.addColorStop(0.5, '#3f8fa6'); grd.addColorStop(1, '#2f7f9a');
  g.fillStyle = '#3a88a2'; g.fillRect(0, 0, w, h);
  g.lineWidth = 3;
  for (let k = 0; k < 22; k++) {
    g.strokeStyle = k % 3 === 0 ? 'rgba(255,214,150,0.55)' : k % 3 === 1 ? 'rgba(255,255,255,0.28)' : 'rgba(20,70,100,0.35)';
    const y0 = (k + 0.5) * (h / 22);
    g.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin((x / w) * Math.PI * 6 + k * 1.7) * 5;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
};

export const drawWindow = (sky1, sky2, frame) => (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, sky1); grd.addColorStop(1, sky2);
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(w * (0.2 + i * 0.22), h * (0.25 + (i % 2) * 0.2), w * 0.12, h * 0.05, 0, 0, 7); g.fill(); }
  g.fillStyle = frame;
  g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14); g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h);
  g.fillRect(w / 2 - 6, 0, 12, h); g.fillRect(0, h / 2 - 6, w, 12);
};

/** Road decal for a surface zone (tileable). */
export const drawSurface = (kind) => (g, w, h) => {
  const S = {
    sand: ['#e6c88c', ['#d8b678', '#f8e6b8', '#c9a468', '#fff3cf']],
    ice: ['#d6efff', ['#ffffff', '#b9dcf5', '#eaf7ff']],
    mud: ['#6b4a2b', ['#5a3c20', '#7d5a36', '#4a3018', '#8a6540']],
    carpet: ['#c86a8a', ['#b85a7a', '#d87a9a', '#e08aa8', '#a84a6a']],
    spill: ['#f4f1e6', ['#ffffff', '#e8e4d4']],
    snow: ['#ffffff', ['#e6f0fa', '#f6fbff', '#d8e6f4']],
    grass: ['#5fae3c', ['#4b9a32', '#6fc048', '#88d058', '#3f8a2c']],
  }[kind];
  g.fillStyle = S[0]; g.fillRect(0, 0, w, h);
  speckle(g, w, h, kind === 'spill' || kind === 'ice' ? 120 : 1400, S[1], 1, kind === 'carpet' ? 2 : 4, 0.7);
  if (kind === 'ice') {
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) {
      let x = Math.random() * w, y = Math.random() * h;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (Math.random() - 0.5) * 50; y += (Math.random() - 0.5) * 50; g.lineTo(x, y); }
      g.stroke();
    }
  } else if (kind === 'sand' || kind === 'snow') {
    g.lineWidth = 2; g.strokeStyle = kind === 'sand' ? 'rgba(170,130,80,0.4)' : 'rgba(170,195,225,0.5)';
    for (let k = 0; k < 6; k++) {
      const y0 = (k + 0.5) * (h / 6);
      g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = y0 + Math.sin((x / w) * Math.PI * 4 + k) * 4; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
  } else if (kind === 'mud') {
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? 'rgba(40,24,10,0.45)' : 'rgba(150,110,70,0.35)';
      g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 14, 3 + Math.random() * 7, Math.random() * 3, 0, 7); g.fill();
    }
  } else if (kind === 'carpet') {
    g.globalAlpha = 0.25; g.fillStyle = '#ffffff';
    for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
    for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 2, h);
    g.globalAlpha = 1;
  } else if (kind === 'grass') {
    g.lineWidth = 2;
    for (let i = 0; i < 500; i++) {
      g.strokeStyle = S[1][(Math.random() * S[1].length) | 0];
      const x = Math.random() * w, y = Math.random() * h;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 6, y - 4 - Math.random() * 8); g.stroke();
    }
  } else {
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 16, 3 + Math.random() * 4, 0.6, 0, 7); g.fill();
    }
  }
};

/** Diagonal warning stripes on a transparent background (hazard crossings). */
export const drawHazardStripes = (color = '#ffd21f') => (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  for (let i = -2; i < 6; i++) {
    g.beginPath();
    g.moveTo(i * (w / 4), 0); g.lineTo(i * (w / 4) + w / 8, 0); g.lineTo(i * (w / 4) + w / 8 + h, h); g.lineTo(i * (w / 4) + h, h);
    g.closePath(); g.fill();
  }
  g.fillStyle = '#1b1b22';
  g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
};

/**
 * Fork sign: the main road's straight-on arrow on one half, the branch's name and an arrow bending toward it on
 * the other. side = +1: the branch leaves to the right (canvas right), -1: to the left.
 */
export const drawForkSign = (name, side, bg = '#1c2140', fg = '#ffffff', accent = '#ffd21f') => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  const half = w / 2, mainX = side > 0 ? half * 0.5 : half * 1.5, brX = side > 0 ? half * 1.5 : half * 0.5;
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(half - 3, 18, 6, h - 36);
  // straight-on arrow (the main road)
  const arrow = (x, y, ang, len, col) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, -len * 0.5); g.lineTo(len * 0.32, -len * 0.12); g.lineTo(len * 0.12, -len * 0.12); g.lineTo(len * 0.12, len * 0.5);
    g.lineTo(-len * 0.12, len * 0.5); g.lineTo(-len * 0.12, -len * 0.12); g.lineTo(-len * 0.32, -len * 0.12);
    g.closePath(); g.fill();
    g.restore();
  };
  arrow(mainX, h / 2, 0, h * 0.7, fg);
  // the branch: bent arrow + name
  arrow(brX + (side > 0 ? -half * 0.3 : half * 0.3), h / 2, side * 0.75, h * 0.62, accent);
  const text = String(name || '').toUpperCase();
  let fs = h * 0.3;
  g.font = `900 ${Math.floor(fs)}px "Arial Black", Impact, sans-serif`;
  while (g.measureText(text).width > half * 0.62 && fs > 10) { fs -= 2; g.font = `900 ${Math.floor(fs)}px "Arial Black", Impact, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = fg;
  g.fillText(text, brX + (side > 0 ? half * 0.16 : -half * 0.16), h / 2 + 2);
};
