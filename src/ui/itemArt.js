// Full-colour item pictures: what an item shows before it is used (HUD slot, touch ITEM button, item lists, ticker).
// Plain SVG on a 64x64 grid with a dark outline, so it reads on any background. Every call gets its own gradient
// ids: several pictures on one page never share (or lose) a gradient.

const INK = '#0b0f22';
const O = `stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const O2 = `stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"`;
/** a light outline, for dark pictures on the dark slot */
const L = `stroke="#aab3d6" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
/** a four-point sparkle */
const spark = (x, y, r, c) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="${c}"/>`;
/** a jagged closed ring (lightning round a circle): n points between radius a and b, the same every time */
const jagRing = (cx, cy, a, b, n, phase) => {
  let d = '';
  for (let i = 0; i < n; i++) {
    const t = ((i + phase * 0.5) / n) * Math.PI * 2, r = (i + phase) % 3 === 0 ? b : i % 2 ? a : (a + b) / 2;
    d += (i ? 'L' : 'M') + (cx + Math.cos(t) * r).toFixed(1) + ' ' + (cy + Math.sin(t) * r).toFixed(1);
  }
  return d + 'Z';
};
/** a toy block seen from the front and a little above: front face, top, right side and its letter */
const toyBlock = (x, y, s, k, face, top, side, letter) => `<path d="M${x} ${y} L${x + k} ${y - k} H${x + s + k} L${x + s} ${y} Z" fill="${top}" ${O}/>
    <path d="M${x + s} ${y} L${x + s + k} ${y - k} V${y + s - k} L${x + s} ${y + s} Z" fill="${side}" ${O}/>
    <rect x="${x}" y="${y}" width="${s}" height="${s}" rx="2" fill="${face}" ${O}/>
    <rect x="${x + 3}" y="${y + 3}" width="${s - 6}" height="${s - 6}" rx="1.5" fill="none" stroke="#fff" stroke-width="1.6" opacity=".55"/>
    <text x="${x + s / 2}" y="${y + s / 2 + 5.5}" text-anchor="middle" font-family="system-ui, Arial, sans-serif" font-weight="900" font-size="15" fill="#fff" stroke="${INK}" stroke-width="1.2" paint-order="stroke">${letter}</text>`;
const lin = (id, stops, x1 = 0, y1 = 0, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`;
const rad = (id, stops, cx = 0.4, cy = 0.35, r = 0.7) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</radialGradient>`;

/** each entry: (u) => svg body, where u is a unique id prefix for that picture's gradients */
const ART = {
  rocket: (u) => `<defs>${lin(u + 'b', [[0, '#ffffff'], [1, '#c3cbe0']], 0, 0, 1, 0)}${lin(u + 'f', [[0, '#fff6b0'], [0.45, '#ffa12e'], [1, '#ff3d2e', 0]])}</defs>
    <g transform="rotate(42 32 32)">
      <path d="M25.5 43 Q32 66 38.5 43 Z" fill="url(#${u}f)"/>
      <path d="M25 35 L16 47 L25 44.5 Z M39 35 L48 47 L39 44.5 Z" fill="#ff3b4e" ${O}/>
      <rect x="25" y="19" width="14" height="26" rx="3" fill="url(#${u}b)" ${O}/>
      <path d="M25 30h14v5H25z" fill="#ff3b4e"/>
      <path d="M25 21 Q32 2 39 21 Z" fill="#ff3b4e" ${O}/>
      <circle cx="32" cy="25" r="3.2" fill="#5ec8ff" ${O2}/>
      <rect x="27.3" y="22" width="2.4" height="21" rx="1.2" fill="#fff" opacity=".85"/>
    </g>
    <circle cx="12" cy="50" r="2" fill="#ffd84a"/><circle cx="18" cy="56" r="1.5" fill="#ff9a2a"/><circle cx="8" cy="42" r="1.3" fill="#ffd84a"/>`,

  turbo: (u) => `<defs>${lin(u + 'c', [[0, '#7fe0ff'], [1, '#1a7fd6']])}${rad(u + 'g', [[0, '#5ec8ff', 0.55], [1, '#5ec8ff', 0]], 0.5, 0.5, 0.5)}</defs>
    <circle cx="32" cy="33" r="30" fill="url(#${u}g)"/>
    <rect x="9" y="18" width="42" height="30" rx="6" fill="url(#${u}c)" ${O}/>
    <rect x="51" y="26" width="6" height="14" rx="2" fill="#c3cbe0" ${O}/>
    <rect x="13" y="22" width="34" height="5" rx="2.5" fill="#fff" opacity=".45"/>
    <path d="M33 21 L21 36 H30 L26 46 L40 30 H31 Z" fill="#ffe14a" ${O}/>`,

  glue: (u) => `<defs>${rad(u + 'o', [[0, '#5a5f78'], [0.55, '#1b1d29'], [1, '#07080d']], 0.35, 0.3, 0.8)}${lin(u + 's', [[0, '#ff5ad1'], [0.33, '#5ad1ff'], [0.66, '#8dff6a'], [1, '#ffd84a']], 0, 0, 1, 0)}</defs>
    <path d="M5 45 C3 37 13 33 22 35 C28 29 40 30 44 35 C53 33 61 39 58 47 C56 55 44 57 34 56 C24 59 7 55 5 45 Z" fill="url(#${u}o)" ${L}/>
    <path d="M12 45 C17 40 27 39 34 41 C40 42 46 41 51 43" fill="none" stroke="url(#${u}s)" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M17 50 C23 48 31 48 37 49" fill="none" stroke="url(#${u}s)" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>
    <ellipse cx="22" cy="40" rx="5" ry="1.6" fill="#fff" opacity=".35"/>
    <path d="M40 4 C44 11 49 15 49 21 A9 9 0 0 1 31 21 C31 15 36 11 40 4 Z" fill="url(#${u}o)" ${L}/>
    <path d="M35.5 19 C36 16 37.2 13 38.6 11" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>
    <circle cx="12" cy="30" r="2.6" fill="#2a2d3d" stroke="#aab3d6" stroke-width="1.4"/><circle cx="56" cy="29" r="2.1" fill="#2a2d3d" stroke="#aab3d6" stroke-width="1.4"/><circle cx="22" cy="26" r="1.5" fill="#2a2d3d" stroke="#aab3d6" stroke-width="1.2"/>`,

  pulse: (u) => `<defs>${rad(u + 'g', [[0, '#7fd0ff', 0.8], [0.6, '#3a8cff', 0.35], [1, '#3a8cff', 0]], 0.5, 0.5, 0.5)}${rad(u + 'c', [[0, '#ffffff'], [0.5, '#bfe6ff'], [1, '#4aa8ff']], 0.45, 0.4, 0.7)}</defs>
    <circle cx="32" cy="32" r="31" fill="url(#${u}g)"/>
    <circle cx="32" cy="32" r="23.5" fill="none" stroke="#2f7fff" stroke-width="7" opacity=".55"/>
    <path d="${jagRing(32, 32, 21, 27, 26, 0)}" fill="none" stroke="#e8f6ff" stroke-width="2.6" stroke-linejoin="miter"/>
    <path d="${jagRing(32, 32, 19.5, 23.5, 22, 1)}" fill="none" stroke="#7fd0ff" stroke-width="1.6" stroke-linejoin="miter"/>
    <circle cx="32" cy="32" r="12.5" fill="url(#${u}c)" ${O}/>
    <path d="M34.5 21.5 L25.5 33.5 H31.5 L29 43 L38.5 30 H32.5 Z" fill="#ffe14a" ${O2}/>
    <path d="M5 13 l4.5 3.2 M59 12 l-4.4 4 M58 53 l-4.4-3.4 M6 54 l4.4-4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
    ${spark(54, 30, 3.2, '#fff')}${spark(10, 33, 2.6, '#bfe6ff')}`,

  marble: (u) => `<defs>${rad(u + 'm', [[0, '#e8f8ff'], [0.55, '#62b6ff'], [1, '#1d4fbf']], 0.38, 0.32, 0.75)}</defs>
    <circle cx="32" cy="32" r="24" fill="url(#${u}m)" ${O}/>
    <path d="M12 30 C22 38 34 22 52 32" fill="none" stroke="#ff4fa3" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="24" cy="21" rx="7" ry="4" fill="#fff" opacity=".7" transform="rotate(-30 24 21)"/>`,

  shield: (u) => `<defs>${lin(u + 's', [[0, '#7dffc4'], [0.55, '#19e68c'], [1, '#067a4a']])}</defs>
    <path d="M32 4 L54 13 V30 C54 45 44 54 32 60 C20 54 10 45 10 30 V13 Z" fill="url(#${u}s)" ${O}/>
    <path d="M32 18 L41 23 V33 L32 38 L23 33 V23 Z" fill="none" stroke="#eafff5" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 38 V48 M41 33 L48 37 M23 33 L16 37 M41 23 L48 19 M23 23 L16 19 M32 18 V10" stroke="#eafff5" stroke-width="1.8" opacity=".7"/>
    <path d="M15 15 L30 9" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>`,

  zaptow: (u) => `<defs>${lin(u + 'r', [[0, '#ff6b74'], [1, '#c3122a']], 0, 0, 1, 0)}${lin(u + 't', [[0, '#ffffff'], [1, '#aab4cc']])}</defs>
    <path d="M7 14 Q3 6 9 3" fill="none" stroke="#5ec8ff" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M57 14 Q61 6 55 3" fill="none" stroke="#5ec8ff" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M13 9 V36 A19 19 0 0 0 51 36 V9 H39 V36 A7 7 0 0 1 25 36 V9 Z" fill="url(#${u}r)" ${O}/>
    <rect x="13" y="9" width="12" height="9" fill="url(#${u}t)" ${O}/>
    <rect x="39" y="9" width="12" height="9" fill="url(#${u}t)" ${O}/>
    <path d="M17 24 V36 A15 15 0 0 0 22 47" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>
    <path d="M4 22 L9 20 M60 22 L55 20" stroke="#ffd84a" stroke-width="2.4" stroke-linecap="round"/>`,

  shockcloud: (u) => `<defs>${lin(u + 'c', [[0, '#8b92ad'], [1, '#3e4359']])}</defs>
    <path d="M17 40 A10 10 0 0 1 16 20 A14 14 0 0 1 43 15 A11 11 0 0 1 48 40 Z" fill="url(#${u}c)" ${O}/>
    <path d="M20 22 A9 9 0 0 1 33 15" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" opacity=".45"/>
    <path d="M34 36 L26 49 H33 L28 61 L42 44 H35 L39 36 Z" fill="#ffe14a" ${O}/>
    <path d="M14 46 L11 52 M52 45 L55 52" stroke="#9fd8ff" stroke-width="2.4" stroke-linecap="round"/>`,

  pogo: (u) => `<defs>${lin(u + 's', [[0, '#e6ebf5'], [1, '#8a94ad']], 0, 0, 1, 0)}</defs>
    <rect x="14" y="50" width="36" height="7" rx="3" fill="#ff9a2a" ${O}/>
    <path d="M18 47 L46 42 L18 37 L46 32 L18 27 L46 22 L18 17" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18 47 L46 42 L18 37 L46 32 L18 27 L46 22 L18 17" fill="none" stroke="url(#${u}s)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="14" y="8" width="36" height="7" rx="3" fill="#ff9a2a" ${O}/>
    <path d="M54 30 L54 14 M49 19 L54 13 L59 19" fill="none" stroke="#ffe14a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,

  bigpaw: (u) => `<defs>${lin(u + 'f', [[0, '#ffb36b'], [1, '#e0702a']])}</defs>
    <path d="M32 30 C42 30 50 38 50 46 C50 53 43 57 32 57 C21 57 14 53 14 46 C14 38 22 30 32 30 Z" fill="url(#${u}f)" ${O}/>
    <ellipse cx="11" cy="26" rx="6" ry="7.5" fill="url(#${u}f)" ${O}/>
    <ellipse cx="23" cy="14" rx="6.5" ry="8" fill="url(#${u}f)" ${O}/>
    <ellipse cx="41" cy="14" rx="6.5" ry="8" fill="url(#${u}f)" ${O}/>
    <ellipse cx="53" cy="26" rx="6" ry="7.5" fill="url(#${u}f)" ${O}/>
    <path d="M32 37 C38 37 43 42 43 46 C43 50 38 51 32 51 C26 51 21 50 21 46 C21 42 26 37 32 37 Z" fill="#ff8fb3"/>
    <ellipse cx="23" cy="15" rx="2.5" ry="3.2" fill="#ff8fb3"/><ellipse cx="41" cy="15" rx="2.5" ry="3.2" fill="#ff8fb3"/>
    <ellipse cx="11" cy="27" rx="2.3" ry="3" fill="#ff8fb3"/><ellipse cx="53" cy="27" rx="2.3" ry="3" fill="#ff8fb3"/>`,

  blocks: () => `${toyBlock(5, 36, 21, 6, '#ff4d5e', '#ff8a95', '#b8222f', 'A')}${toyBlock(31, 36, 21, 6, '#3a8bff', '#7fb5ff', '#1d56c4', 'B')}${toyBlock(18, 13, 21, 6, '#ffc83a', '#ffe08a', '#c98f12', 'C')}
    ${spark(54, 12, 3.4, '#fff')}${spark(8, 20, 2.6, '#ffe08a')}`,

  jumbo: (u) => `<defs>${lin(u + 'b', [[0, '#ff9ad6'], [1, '#d63aa0']])}</defs>
    <path d="M6 14 V6 H14 M58 14 V6 H50 M6 50 V58 H14 M58 50 V58 H50" fill="none" stroke="#ffe14a" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12 42 L15 33 C16 30 18 28 22 27 L28 21 C29 20 31 19 33 19 H42 C45 19 47 21 48 24 L50 30 C53 31 54 33 54 36 V42 Z" fill="url(#${u}b)" ${O}/>
    <path d="M30 23 H40 L43 30 H25 Z" fill="#bfeaff" ${O2}/>
    <circle cx="21" cy="43" r="6" fill="#20222e" ${O}/><circle cx="45" cy="43" r="6" fill="#20222e" ${O}/>
    <circle cx="21" cy="43" r="2.2" fill="#c3cbe0"/><circle cx="45" cy="43" r="2.2" fill="#c3cbe0"/>
    <path d="M17 31 L24 30" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".6"/>`,

  glider: (u) => `<defs>${lin(u + 'w', [[0, '#ffffff'], [1, '#dfe5f5']], 0, 0, 1, 1)}${lin(u + 'k', [[0, '#c6cfe8'], [1, '#8592bd']], 0, 0, 1, 1)}</defs>
    <path d="M3 41 Q12 39 19 42 M1 49 Q10 47 17 50 M7 33 Q14 31 20 34" stroke="#7fd8ff" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <path d="M60 7 L13 35 L30 39 Z" fill="url(#${u}w)" ${O}/>
    <path d="M60 7 L30 39 L35 56 Z" fill="url(#${u}k)" ${O}/>
    <path d="M60 7 L30 39 L26 45 Z" fill="#6f7cab" ${O2}/>
    <path d="M52 13 L22 35" stroke="#ff5a6a" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M55 15 L34 44" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>
    ${spark(48, 50, 3, '#fff')}`,

  jammer: (u) => `<defs>${lin(u + 'a', [[0, '#e6ebf5'], [1, '#8a94ad']], 0, 0, 1, 0)}</defs>
    <path d="M18 14 A20 20 0 0 0 18 40 M46 14 A20 20 0 0 1 46 40" fill="none" stroke="#ff4dff" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M24 20 A11 11 0 0 0 24 34 M40 20 A11 11 0 0 1 40 34" fill="none" stroke="#ff9bff" stroke-width="3" stroke-linecap="round"/>
    <path d="M32 30 L22 60 H42 Z" fill="url(#${u}a)" ${O}/>
    <path d="M27 46 H37 M25 53 H39" stroke="${INK}" stroke-width="2"/>
    <circle cx="32" cy="27" r="5" fill="#ff4dff" ${O}/>
    <path d="M48 46 L58 56 M58 46 L48 56" stroke="#ff3344" stroke-width="3.6" stroke-linecap="round"/>`,

  spintwins: (u) => `<defs>${rad(u + 'o', [[0, '#ffffff'], [0.45, '#7fe8ff'], [1, '#1a8fe0']], 0.38, 0.35, 0.7)}${rad(u + 'g', [[0, '#48c8ff', 0.6], [1, '#48c8ff', 0]], 0.5, 0.5, 0.5)}</defs>
    <circle cx="32" cy="32" r="30" fill="url(#${u}g)"/>
    <ellipse cx="32" cy="32" rx="27" ry="12" fill="none" stroke="#9fe6ff" stroke-width="2.4" stroke-dasharray="5 5" transform="rotate(-25 32 32)"/>
    <path d="M22 37 L27 30 L31 35 L36 27 L41 31" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="15" cy="40" r="10" fill="url(#${u}o)" ${O}/>
    <circle cx="49" cy="24" r="10" fill="url(#${u}o)" ${O}/>
    <circle cx="12" cy="37" r="3" fill="#fff" opacity=".85"/><circle cx="46" cy="21" r="3" fill="#fff" opacity=".85"/>`,

  firecracker: (u) => `<defs>${lin(u + 'r', [[0, '#ff6b6b'], [1, '#b8101c']], 0, 0, 1, 0)}</defs>
    ${[[-24, 20], [0, 32], [24, 44]].map(([a, x]) => `<g transform="rotate(${a} ${x} 40)">
      <path d="M${x} 21 Q${x + 4} 15 ${x + 2} 11" fill="none" stroke="#6b5232" stroke-width="2.2" stroke-linecap="round"/>
      <rect x="${x - 6}" y="21" width="12" height="34" rx="3" fill="url(#${u}r)" ${O}/>
      <rect x="${x - 6}" y="26" width="12" height="4" fill="#ffc83a"/><rect x="${x - 6}" y="46" width="12" height="4" fill="#ffc83a"/>
      <rect x="${x - 4}" y="23" width="2.2" height="29" rx="1.1" fill="#fff" opacity=".55"/>
    </g>`).join('')}
    <circle cx="27" cy="9" r="3.2" fill="#ffe14a"/><circle cx="35" cy="6" r="2.2" fill="#fff6b0"/><circle cx="42" cy="12" r="1.8" fill="#ff9a2a"/>
    <path d="M17 6 L19 10 M46 4 L44 8 M52 14 L48 15" stroke="#ffd84a" stroke-width="2" stroke-linecap="round"/>`,

  boomerang: (u) => `<defs>${lin(u + 'w', [[0, '#ffd48a'], [0.6, '#e09a48'], [1, '#b86a22']], 0, 0, 1, 1)}</defs>
    <path d="M9 24 A25 25 0 0 1 53 21" fill="none" stroke="#5ff0e0" stroke-width="2.6" stroke-dasharray="4 5" stroke-linecap="round"/>
    <path d="M53 21 l-1.5 -6.5 M53 21 l-6.6 1" stroke="#5ff0e0" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M6 47 Q18 27 32 25 Q46 27 58 47 Q59 54 52 52 Q43 38 32 36.5 Q21 38 12 52 Q5 54 6 47 Z" fill="url(#${u}w)" ${O}/>
    <path d="M12 44.5 L17.5 47.5 M19.5 35.5 L23.5 40.5 M44.5 35.5 L40.5 40.5 M52 44.5 L46.5 47.5" stroke="#18b8a8" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M26 29.5 Q32 27.5 38 29.5" stroke="#fff" stroke-width="2.2" opacity=".75" fill="none" stroke-linecap="round"/>`,

  tickbomb: (u) => `<defs>${rad(u + 'b', [[0, '#6a6f86'], [0.55, '#22242e'], [1, '#0b0c12']], 0.35, 0.3, 0.75)}</defs>
    <path d="M40 14 Q46 6 52 8" fill="none" stroke="#6b5232" stroke-width="3" stroke-linecap="round"/>
    <circle cx="53" cy="8" r="5" fill="#ffe14a" opacity=".9"/><circle cx="53" cy="8" r="2.4" fill="#fff"/>
    <path d="M57 3 L60 0 M58 11 L62 12 M49 2 L48 -1" stroke="#ffb347" stroke-width="2" stroke-linecap="round"/>
    <circle cx="30" cy="38" r="22" fill="url(#${u}b)" ${O}/>
    <rect x="34" y="12" width="12" height="8" rx="2" fill="#c9a14a" transform="rotate(35 40 16)" ${O2}/>
    <circle cx="30" cy="40" r="10" fill="#fff6e0" ${O2}/>
    <path d="M30 40 V33 M30 40 L35 43" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="44" cy="52" r="3" fill="#ff2a2a" ${O2}/>
    <ellipse cx="20" cy="27" rx="5" ry="3" fill="#fff" opacity=".35" transform="rotate(-35 20 27)"/>`,

  volley: (u) => `<defs>${lin(u + 'b', [[0, '#ffffff'], [1, '#c3cbe0']], 0, 0, 1, 0)}${lin(u + 'f', [[0, '#fff6b0'], [0.5, '#ffa12e'], [1, '#ff3d2e', 0]])}</defs>
    <g transform="translate(-12 -18) scale(1.38)">${[-36, -18, 0, 18, 36].map((a, i) => `<g transform="rotate(${a} 32 58)">
      <path d="M29.5 50 Q32 62 34.5 50 Z" fill="url(#${u}f)"/>
      <rect x="29" y="${30 - (i === 2 ? 6 : 0)}" width="6" height="${20 + (i === 2 ? 6 : 0)}" rx="1.6" fill="url(#${u}b)" ${O2}/>
      <path d="M29 ${30 - (i === 2 ? 6 : 0)} Q32 ${20 - (i === 2 ? 6 : 0)} 35 ${30 - (i === 2 ? 6 : 0)} Z" fill="${['#ff3b4e', '#ffc83a', '#37d0ff', '#ffc83a', '#ff3b4e'][i]}" ${O2}/>
      <path d="M29 44 L25.5 50 L29 49 Z M35 44 L38.5 50 L35 49 Z" fill="${['#ff3b4e', '#ffc83a', '#37d0ff', '#ffc83a', '#ff3b4e'][i]}" ${O2}/>
    </g>`).join('')}</g>
    <circle cx="10" cy="14" r="2" fill="#ffd84a"/><circle cx="54" cy="12" r="1.8" fill="#ff9a2a"/><circle cx="32" cy="4" r="1.6" fill="#fff6b0"/>`,

  hunter: (u) => `<defs>${lin(u + 'b', [[0, '#ff6a6a'], [1, '#b3121f']], 0, 0, 1, 0)}${lin(u + 'f', [[0, '#fff6b0'], [0.45, '#ffa12e'], [1, '#ff3d2e', 0]])}</defs>
    <circle cx="46" cy="18" r="13" fill="none" stroke="#ff2a3a" stroke-width="2.6"/>
    <circle cx="46" cy="18" r="6" fill="none" stroke="#ff2a3a" stroke-width="2"/>
    <path d="M46 2v8M46 26v8M30 18h8M54 18h8" stroke="#ff2a3a" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="46" cy="18" r="2" fill="#ff2a3a"/>
    <g transform="rotate(45 26 40)">
      <path d="M20 54 Q26 72 32 54 Z" fill="url(#${u}f)"/>
      <path d="M19.5 44 L11 57 L20 54 Z M32.5 44 L41 57 L32 54 Z" fill="#2b2f45" ${O}/>
      <rect x="19" y="24" width="14" height="31" rx="3.5" fill="url(#${u}b)" ${O}/>
      <path d="M19 36h14v5H19z" fill="#ffd84a"/>
      <path d="M19 26 Q26 6 33 26 Z" fill="#2b2f45" ${O}/>
      <rect x="21.5" y="27" width="2.4" height="25" rx="1.2" fill="#fff" opacity=".55"/>
    </g>`,

  balloon: (u) => `<defs>${rad(u + 'w', [[0, '#d8f4ff'], [0.45, '#4ab4ff'], [1, '#1a5fd0']], 0.38, 0.32, 0.75)}</defs>
    <path d="M32 50 Q30 56 34 60" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M32 6 C46 6 54 17 53 29 C52 41 42 50 32 50 C22 50 12 41 11 29 C10 17 18 6 32 6 Z" fill="url(#${u}w)" ${O}/>
    <path d="M28.5 49.5 L32 55 L35.5 49.5 Z" fill="#1f7fe0" ${O2}/>
    <ellipse cx="23" cy="20" rx="5" ry="7.5" fill="#fff" opacity=".6" transform="rotate(-25 23 20)"/>
    <circle cx="20" cy="31" r="1.8" fill="#fff" opacity=".5"/>
    <path d="M8 47 Q4.5 53 8 56 Q11.5 53 8 47 Z M56 41 Q52.5 47 56 50 Q59.5 47 56 41 Z M47 55 Q44.5 59.5 47 62 Q49.5 59.5 47 55 Z" fill="#8fdcff" stroke="#1a5fd0" stroke-width="1.4" stroke-linejoin="round"/>`,

  snowglobe: (u) => `<defs>${rad(u + 'g', [[0, '#ffffff', 0.95], [0.6, '#bfe8ff', 0.55], [1, '#6cc4ff', 0.5]], 0.38, 0.32, 0.8)}${lin(u + 'w', [[0, '#d99a52'], [1, '#8a5626']])}</defs>
    <path d="M13 50 H51 L55 60 H9 Z" fill="url(#${u}w)" ${O}/>
    <path d="M17 54 H47" stroke="#ffd84a" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="32" cy="29" r="22" fill="url(#${u}g)" ${O}/>
    <path d="M14 40 Q32 34 50 40 Q46 48 32 49 Q18 48 14 40 Z" fill="#fff" ${O2}/>
    <path d="M32 17 V37 M23.3 22 L40.7 32 M23.3 32 L40.7 22" stroke="#2f8fd8" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M32 17 l-2.6 2.6 M32 17 l2.6 2.6 M32 37 l-2.6 -2.6 M32 37 l2.6 -2.6" stroke="#2f8fd8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="20" cy="18" r="1.6" fill="#fff"/><circle cx="44" cy="15" r="1.3" fill="#fff"/><circle cx="46" cy="30" r="1.5" fill="#fff"/><circle cx="18" cy="31" r="1.2" fill="#fff"/>
    <ellipse cx="22" cy="16" rx="4" ry="6" fill="#fff" opacity=".55" transform="rotate(-35 22 16)"/>`,

  warp: (u) => `<defs>${rad(u + 'c', [[0, '#ffffff'], [0.3, '#aef3ff'], [0.75, '#8a3cff'], [1, '#2a0a6a']], 0.5, 0.5, 0.55)}</defs>
    <circle cx="32" cy="32" r="27" fill="#2a0a6a" ${O}/>
    <circle cx="32" cy="32" r="22" fill="url(#${u}c)"/>
    ${[0, 72, 144, 216, 288].map((a, i) => `<path d="M32 32 Q44 26 50 36" transform="rotate(${a} 32 32)" fill="none" stroke="${i & 1 ? '#ff7bff' : '#7ff5ff'}" stroke-width="2.6" stroke-linecap="round"/>`).join('')}
    <circle cx="32" cy="32" r="27" fill="none" stroke="#b46bff" stroke-width="3.2"/>
    <circle cx="32" cy="32" r="23.5" fill="none" stroke="#5ef0ff" stroke-width="1.6" stroke-dasharray="5 4"/>
    <circle cx="32" cy="32" r="4" fill="#fff"/>
    <circle cx="8" cy="10" r="1.8" fill="#7ff5ff"/><circle cx="56" cy="54" r="2" fill="#ff7bff"/><circle cx="57" cy="9" r="1.4" fill="#fff"/>`,
};

// ---------------------------------------------------------------- the cars' ultimates (signature powers)
/** a little toy car in profile, facing right (x, y: its top left; 36 x 18) */
const carShape = (x, y, body, extra = '') => `<g transform="translate(${x} ${y})"${extra}>
    <path d="M1 12 Q2 6 9 6 L13 1.5 H25 L30 6 Q35 6 36 12 V15 H1 Z" fill="${body}" ${O2}/>
    <path d="M14.5 3.5 H19 V6.5 H12 Z M21 3.5 H24.5 L27.5 6.5 H21 Z" fill="#bfe6ff"/>
    <circle cx="9" cy="15" r="3.6" fill="#222636" ${O2}/><circle cx="28" cy="15" r="3.6" fill="#222636" ${O2}/>
  </g>`;
/** a bee-ish drone (x, y: its middle) */
const drone = (x, y, sc) => `<g transform="translate(${x} ${y}) scale(${sc})">
    <ellipse cx="-3" cy="-7" rx="5" ry="3.4" fill="#e8f6ff" opacity=".9" ${O2}/><ellipse cx="4" cy="-7" rx="5" ry="3.4" fill="#e8f6ff" opacity=".9" ${O2}/>
    <ellipse cx="0" cy="0" rx="9" ry="6" fill="#ffd23a" ${O}/>
    <path d="M-3 -5.6 V5.6 M3 -5.6 V5.6" stroke="${INK}" stroke-width="2.6"/>
    <path d="M9 0 L13 0" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="-6" cy="-1" r="1.4" fill="${INK}"/>
  </g>`;
const BOLT = 'M38 4 L22 34 H33 L28 60 L48 26 H37 Z';

const POWER_ART = {
  sugarrush: (u) => `<defs>${rad(u + 'c', [[0, '#ffd1ec'], [0.55, '#ff5fb4'], [1, '#c41a78']], 0.4, 0.35, 0.75)}</defs>
    <path d="M2 24h9M0 32h10M3 40h8" stroke="#ffd84a" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M19 32 L9 21 L12 32 L9 43 Z" fill="#ff9ad6" ${O}/><path d="M47 32 L59 21 L56 32 L59 43 Z" fill="#ff9ad6" ${O}/>
    <ellipse cx="33" cy="32" rx="15.5" ry="13" fill="url(#${u}c)" ${O}/>
    <path d="M25 22 Q31 32 25 42 M33 19.5 Q39 32 33 44.5 M41 22 Q47 32 41 42" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".85"/>
    <ellipse cx="27" cy="25" rx="4" ry="2.2" fill="#fff" opacity=".7" transform="rotate(-25 27 25)"/>
    ${spark(53, 10, 4, '#fff')}${spark(15, 53, 3, '#ffd84a')}`,

  tripleskip: (u) => `<defs>${rad(u + 'b', [[0, '#fff0b0'], [0.5, '#ffa23a'], [1, '#d2560c']], 0.38, 0.32, 0.75)}</defs>
    <path d="M2 55 H62" stroke="#7a86b8" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M4 54 Q10 38 16 54 M16 54 Q25 30 34 54 M34 54 Q43 20 49 34" fill="none" stroke="#ffd84a" stroke-width="2.4" stroke-linecap="round" opacity=".9"/>
    <path d="M12 51 l-3.5-3.5 M20 51 l3.5-3.5 M16 49.5 v-5 M30 51 l-3.5-3.5 M38 51 l3.5-3.5 M34 49.5 v-5" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
    <circle cx="51" cy="35" r="9.5" fill="url(#${u}b)" ${O}/>
    <ellipse cx="48" cy="31.5" rx="3.2" ry="2.2" fill="#fff" opacity=".75" transform="rotate(-30 48 31.5)"/>
    ${spark(58, 15, 3.4, '#fff')}`,

  crumbplough: (u) => `<defs>${rad(u + 'k', [[0, '#ffe2a8'], [0.6, '#e8a656'], [1, '#a8661e']], 0.4, 0.35, 0.75)}</defs>
    <circle cx="38" cy="27" r="20" fill="url(#${u}k)" ${O}/>
    <circle cx="31" cy="19" r="2.8" fill="#5a2e10"/><circle cx="44" cy="17" r="2.4" fill="#5a2e10"/><circle cx="47" cy="30" r="2.9" fill="#5a2e10"/><circle cx="36" cy="33" r="2.2" fill="#5a2e10"/><circle cx="28" cy="29" r="1.8" fill="#5a2e10"/>
    <path d="M4 38 Q2 51 8 59 H42 Q35 50 37 38 Z" fill="#ffc23a" ${O}/>
    <path d="M9 42 L14 56 M17 42 L22 56 M25 42 L30 56" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="50" cy="55" r="2.2" fill="#e8a656" ${O2}/><circle cx="57" cy="49" r="1.7" fill="#e8a656" ${O2}/><circle cx="47" cy="61" r="1.4" fill="#e8a656"/>`,

  mudfling: (u) => `<defs>${rad(u + 'm', [[0, '#d39a62'], [0.6, '#8a5428'], [1, '#4e2c10']], 0.38, 0.32, 0.8)}</defs>
    <path d="M32 9 C36 15 42 11 44 17 C50 17 55 23 51 29 C57 33 55 42 47 42 C46 50 38 53 34 47 C30 55 19 53 20 45 C12 46 7 38 13 33 C7 27 12 19 19 20 C20 12 28 11 32 9 Z" fill="url(#${u}m)" ${O}/>
    <ellipse cx="25" cy="26" rx="5.5" ry="3" fill="#f0c08a" opacity=".55" transform="rotate(-25 25 26)"/>
    <circle cx="8" cy="13" r="3" fill="#8a5428" ${O2}/><circle cx="57" cy="11" r="2.4" fill="#8a5428" ${O2}/><circle cx="58" cy="52" r="3" fill="#8a5428" ${O2}/><circle cx="9" cy="54" r="2.2" fill="#8a5428" ${O2}/>`,

  earthquake: (u) => `<defs>${lin(u + 'g', [[0, '#b07a48'], [1, '#5e3a1a']])}</defs>
    <path d="M3 38 H61 L56 59 H8 Z" fill="url(#${u}g)" ${O}/>
    <path d="M4 38 H60" stroke="#4fd06a" stroke-width="4.4" stroke-linecap="round"/>
    <path d="M31 38 L25.5 46 L34 49.5 L28 59" fill="none" stroke="#ff8a2a" stroke-width="5" stroke-linejoin="round" opacity=".55"/>
    <path d="M31 38 L25.5 46 L34 49.5 L28 59" fill="none" stroke="#1a0f08" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M11 22 l7 -3 l3 6 l-7 3 Z" fill="#9aa1b8" ${O2}/><path d="M42 12 l8 1 l-1 7 l-8 -1 Z" fill="#9aa1b8" ${O2}/><path d="M50 26 l5 1 l-1 5 l-5 -1 Z" fill="#9aa1b8" ${O2}/>
    <path d="M6 30 q3 -3 0 -6 M58 33 q3 -3 0 -6 M28 26 q3 -3 0 -6" stroke="#ffd84a" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,

  scorchmarks: (u) => `<defs>${lin(u + 'f', [[0, '#fff3a0'], [0.4, '#ffb02e'], [1, '#e8261e']], 0, 0, 0, 1)}${lin(u + 'i', [[0, '#ffffff'], [1, '#ffe14a']], 0, 0, 0, 1)}</defs>
    <path d="M12 61 L20 50 M22 61 L30 50 M42 61 L50 50 M52 61 L58 53" stroke="#2a2b36" stroke-width="5" stroke-linecap="round"/>
    <path d="M32 3 C36 13 48 18 48 34 A16 16 0 0 1 16 34 C16 25 22 21 22 13 C26 16 28 20 28 24 C31 19 32 12 32 3 Z" fill="url(#${u}f)" ${O}/>
    <path d="M32 21 C34 27 40 30 40 37 A8 8 0 0 1 24 37 C24 32 28 30 29 26 C30 28 31 29 31 31 C32 28 32 25 32 21 Z" fill="url(#${u}i)"/>
    ${spark(53, 12, 3, '#ffd84a')}${spark(11, 17, 2.4, '#ffb02e')}`,

  slipstreamlance: (u) => `<defs>${lin(u + 's', [[0, '#ffffff'], [1, '#9aa6c6']])}${lin(u + 'h', [[0, '#bff4ff'], [1, '#1a8fe0']], 0, 0, 1, 0)}</defs>
    <path d="M2 21 H22 M4 43 H24 M7 32 H16" stroke="#8fe8ff" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M18 19 Q36 12 52 21" fill="none" stroke="#bff4ff" stroke-width="2" opacity=".8" stroke-linecap="round"/>
    <rect x="13" y="29" width="32" height="6.5" rx="3.2" fill="url(#${u}s)" ${O}/>
    <path d="M21 29 v6.5 M25 29 v6.5" stroke="#ff5a6a" stroke-width="2.6"/>
    <path d="M44 21 L62 32.2 L44 43.5 L48.5 32.2 Z" fill="url(#${u}h)" ${O}/>`,

  sparkblink: (u) => `<defs>${lin(u + 'b', [[0, '#ffffff'], [1, '#2fd8ff']], 0, 0, 0, 1)}</defs>
    <path d="${BOLT}" transform="translate(-20 3)" fill="#2fd8ff" opacity=".25"/>
    <path d="${BOLT}" transform="translate(-10 1.5)" fill="#2fd8ff" opacity=".5"/>
    <path d="${BOLT}" fill="url(#${u}b)" ${O}/>
    ${spark(55, 12, 4, '#fff')}${spark(56, 46, 3, '#7ff5ff')}${spark(8, 52, 2.6, '#7ff5ff')}`,

  blackhole: (u) => `<defs>${rad(u + 'v', [[0, '#000000'], [0.35, '#1a0640'], [0.75, '#6a28d0'], [1, '#c48bff']], 0.5, 0.5, 0.5)}</defs>
    <circle cx="32" cy="32" r="28" fill="url(#${u}v)" ${O}/>
    ${[0, 90, 180, 270].map((a, i) => `<path d="M32 32 C38 22 52 24 55 35" transform="rotate(${a} 32 32)" fill="none" stroke="${i & 1 ? '#ff7bff' : '#e0c4ff'}" stroke-width="2.6" stroke-linecap="round"/>`).join('')}
    <circle cx="32" cy="32" r="6.5" fill="#000" stroke="#ff7bff" stroke-width="2.4"/>
    <circle cx="12" cy="14" r="1.8" fill="#fff"/><circle cx="54" cy="52" r="1.6" fill="#e0c4ff"/><circle cx="50" cy="10" r="1.3" fill="#fff"/>`,

  predator: (u) => `<defs>${lin(u + 'r', [[0, '#ffe0e2'], [0.45, '#ff4a58'], [1, '#d01022']], 0, 0, 0, 1)}${rad(u + 'd', [[0, '#5a1420'], [1, '#1a060a']], 0.5, 0.45, 0.6)}</defs>
    <circle cx="32" cy="32" r="27" fill="url(#${u}d)" stroke="#ff4a58" stroke-width="2.4"/>
    ${[0, 1, 2].map((i) => `<path d="M${18 + i * 10} ${11 + i * 2} Q${27 + i * 10} ${30} ${20 + i * 10} ${53 - i * 2} Q${32 + i * 10} ${32} ${22 + i * 10} ${11 + i * 2} Z" fill="url(#${u}r)" ${O2}/>`).join('')}
    ${spark(52, 14, 3.2, '#fff')}`,

  swarm: () => `<path d="M8 50 Q20 40 26 46 M30 20 Q40 30 48 22" fill="none" stroke="#ffd84a" stroke-width="2" stroke-dasharray="2.5 3.5" stroke-linecap="round" opacity=".85"/>
    ${drone(17, 22, 1)}${drone(46, 42, 1.15)}${drone(48, 13, 0.75)}`,

  mirage: () => `${carShape(2, 34, '#c9d2ee', ' opacity=".25"')}${carShape(12, 30, '#c9d2ee', ' opacity=".5"')}${carShape(24, 26, '#ff7ac8')}
    <path d="M6 22 Q14 16 22 20 M10 58 H54" stroke="#bfe6ff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-dasharray="3 4"/>
    ${spark(54, 12, 3.6, '#fff')}${spark(16, 12, 2.6, '#ffc8ec')}`,

  neondrift: () => `<path d="M4 58 C8 32 26 18 58 13" fill="none" stroke="#ff4fd8" stroke-width="8" opacity=".3" stroke-linecap="round"/>
    <path d="M4 58 C8 32 26 18 58 13" fill="none" stroke="#ff8ae6" stroke-width="3" stroke-linecap="round"/>
    <path d="M15 60 C19 41 33 30 60 26" fill="none" stroke="#2fe8ff" stroke-width="8" opacity=".3" stroke-linecap="round"/>
    <path d="M15 60 C19 41 33 30 60 26" fill="none" stroke="#9ff6ff" stroke-width="3" stroke-linecap="round"/>
    <circle cx="44" cy="40" r="10" fill="#222636" ${O}/><circle cx="44" cy="40" r="4.5" fill="#c9d2ee" ${O2}/>
    <path d="M44 30 V33 M44 47 V50 M34 40 H37 M51 40 H54" stroke="#55607e" stroke-width="2"/>`,

  blackout: (u) => `<defs>${rad(u + 'n', [[0, '#26306a'], [0.7, '#0c1030'], [1, '#05060f']], 0.5, 0.45, 0.6)}</defs>
    <circle cx="32" cy="32" r="28" fill="url(#${u}n)" ${O}/>
    <path d="M37 13 A17 17 0 1 0 51 40 A13 13 0 1 1 37 13 Z" fill="#ffd84a" ${O2}/>
    ${spark(46, 18, 3.4, '#fff')}${spark(20, 44, 2.6, '#bfe6ff')}${spark(50, 48, 2.2, '#fff')}`,

  balloonhop: (u) => `<defs>${rad(u + 'r', [[0, '#ffc0c6'], [0.5, '#ff3b4e'], [1, '#b0101e']], 0.38, 0.32, 0.75)}${rad(u + 'b', [[0, '#d8f4ff'], [0.5, '#4ab4ff'], [1, '#1a5fd0']], 0.38, 0.32, 0.75)}</defs>
    <path d="M27 34 L29 47 M43 30 L35 47" stroke="#c9d2ee" stroke-width="1.8" stroke-linecap="round"/>
    <ellipse cx="44" cy="19" rx="10" ry="12" fill="url(#${u}b)" ${O}/>
    <ellipse cx="26" cy="20" rx="12.5" ry="14.5" fill="url(#${u}r)" ${O}/>
    <ellipse cx="21" cy="14" rx="3.4" ry="5" fill="#fff" opacity=".6" transform="rotate(-25 21 14)"/>
    <rect x="22" y="47" width="20" height="12" rx="2.4" fill="#e0a050" ${O}/>
    <path d="M22 52 H42" stroke="#9a5a22" stroke-width="2"/>`,

  lidslam: (u) => `<defs>${lin(u + 'b', [[0, '#ff6b74'], [1, '#b3121f']])}</defs>
    <rect x="9" y="33" width="46" height="25" rx="4" fill="url(#${u}b)" ${O}/>
    <path d="M9 33 L13 37 L17 33 L21 37 L25 33 L29 37 L33 33 L37 37 L41 33 L45 37 L49 33 L53 37 L55 34" fill="#fff" ${O2}/>
    <g transform="rotate(-24 9 31)"><rect x="9" y="22" width="46" height="9" rx="3" fill="url(#${u}b)" ${O}/>
    <path d="M24 22 V17 H40 V22" fill="none" ${O}/>
    <path d="M11 31 L15 35 L19 31 L23 35 L27 31 L31 35 L35 31 L39 35 L43 31 L47 35 L51 31" fill="#fff" ${O2}/></g>
    <path d="M44 8 l4 -5 M51 13 l6 -3 M54 21 l7 0" stroke="#ffd84a" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="32" cy="46" r="3.2" fill="#ffd84a" ${O2}/>`,

  surge: (u) => `<defs>${rad(u + 's', [[0, '#fff7c2'], [0.55, '#ffcf3a'], [1, '#d08a0a']], 0.4, 0.35, 0.75)}</defs>
    <path d="M32 2 V9 M32 55 V62 M2 32 H9 M55 32 H62 M10 10 l5 5 M54 10 l-5 5 M10 54 l5 -5 M54 54 l-5 -5" stroke="#ffd84a" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M32 11 L38.2 23.6 L52 25.6 L42 35.4 L44.4 49.2 L32 42.6 L19.6 49.2 L22 35.4 L12 25.6 L25.8 23.6 Z" fill="url(#${u}s)" ${O}/>
    <ellipse cx="28" cy="24" rx="3.4" ry="2.2" fill="#fff" opacity=".7" transform="rotate(-30 28 24)"/>`,
};
POWER_ART.zoomies = POWER_ART.sugarrush;
POWER_ART.needledart = POWER_ART.slipstreamlance;
POWER_ART.grumpystomp = POWER_ART.earthquake;

let serial = 0;

/** full-colour SVG markup for an item id, or '' when there is no picture for it */
export function itemArtSvg(id) {
  const f = ART[id];
  if (!f) return '';
  const u = 'ia' + (++serial).toString(36) + '_';
  return `<svg viewBox="0 0 64 64" aria-hidden="true" class="tr-art">${f(u)}</svg>`;
}

/** item ids that have a picture */
export const ART_IDS = Object.keys(ART);

/** full-colour SVG markup for a car's ultimate (a power id), the star when it has no picture of its own */
export function powerArtSvg(id) {
  const f = POWER_ART[id] || POWER_ART.surge;
  const u = 'pa' + (++serial).toString(36) + '_';
  return `<svg viewBox="0 0 64 64" aria-hidden="true" class="tr-art">${f(u)}</svg>`;
}

/** power ids that have a picture */
export const POWER_ART_IDS = Object.keys(POWER_ART);
