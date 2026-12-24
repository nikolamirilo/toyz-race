// Full-colour item pictures: what an item shows before it is used (HUD slot, touch ITEM button, item lists, ticker).
// Plain SVG on a 64x64 grid with a dark outline, so it reads on any background. Every call gets its own gradient
// ids: several pictures on one page never share (or lose) a gradient.

const INK = '#0b0f22';
const O = `stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const O2 = `stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"`;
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

  glue: (u) => `<defs>${rad(u + 'o', [[0, '#4a4f63'], [0.6, '#16171f'], [1, '#050508']], 0.35, 0.3, 0.8)}${lin(u + 's', [[0, '#b46bff'], [0.5, '#36e0d0'], [1, '#ffd84a']], 0, 0, 1, 0)}</defs>
    <path d="M6 47 C6 38 18 36 32 36 S58 38 58 47 C58 55 46 58 32 58 S6 55 6 47 Z" fill="#101118" ${O}/>
    <path d="M14 47 C18 42 30 41 40 43" fill="none" stroke="url(#${u}s)" stroke-width="3" stroke-linecap="round" opacity=".9"/>
    <path d="M32 5 C37 15 46 22 46 32 A14 14 0 0 1 18 32 C18 22 27 15 32 5 Z" fill="url(#${u}o)" ${O}/>
    <path d="M24 26 C25 21 28 17 30 14" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".75"/>
    <circle cx="25" cy="32" r="2" fill="#fff" opacity=".6"/>
    <path d="M38 36 C40 34 41 31 41 29" fill="none" stroke="url(#${u}s)" stroke-width="2" stroke-linecap="round" opacity=".8"/>`,

  pulse: (u) => `<defs>${rad(u + 'g', [[0, '#e6dcff'], [0.5, '#a27bff'], [1, '#5b2fd6']], 0.5, 0.5, 0.55)}</defs>
    <circle cx="32" cy="32" r="27" fill="none" stroke="#b79bff" stroke-width="3" opacity=".55"/>
    <circle cx="32" cy="32" r="20" fill="none" stroke="#c9b4ff" stroke-width="3.5" opacity=".8"/>
    <circle cx="32" cy="32" r="13" fill="url(#${u}g)" ${O}/>
    <path d="M34 22 L27 33 H32 L29 42 L37 30 H32 Z" fill="#fff6b0" ${O2}/>`,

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

  blocks: () => `<rect x="5" y="34" width="25" height="25" rx="3" fill="#ff4d5e" ${O}/>
    <rect x="34" y="34" width="25" height="25" rx="3" fill="#3a8bff" ${O}/>
    <rect x="19.5" y="7" width="25" height="25" rx="3" fill="#ffc83a" ${O}/>
    <rect x="9" y="38" width="17" height="17" rx="2" fill="none" stroke="#fff" stroke-width="2" opacity=".5"/>
    <rect x="38" y="38" width="17" height="17" rx="2" fill="none" stroke="#fff" stroke-width="2" opacity=".5"/>
    <rect x="23.5" y="11" width="17" height="17" rx="2" fill="none" stroke="#fff" stroke-width="2" opacity=".55"/>`,

  jumbo: (u) => `<defs>${lin(u + 'b', [[0, '#ff9ad6'], [1, '#d63aa0']])}</defs>
    <path d="M6 14 V6 H14 M58 14 V6 H50 M6 50 V58 H14 M58 50 V58 H50" fill="none" stroke="#ffe14a" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12 42 L15 33 C16 30 18 28 22 27 L28 21 C29 20 31 19 33 19 H42 C45 19 47 21 48 24 L50 30 C53 31 54 33 54 36 V42 Z" fill="url(#${u}b)" ${O}/>
    <path d="M30 23 H40 L43 30 H25 Z" fill="#bfeaff" ${O2}/>
    <circle cx="21" cy="43" r="6" fill="#20222e" ${O}/><circle cx="45" cy="43" r="6" fill="#20222e" ${O}/>
    <circle cx="21" cy="43" r="2.2" fill="#c3cbe0"/><circle cx="45" cy="43" r="2.2" fill="#c3cbe0"/>
    <path d="M17 31 L24 30" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".6"/>`,

  glider: () => `<path d="M4 30 L60 8 L42 56 L32 38 Z" fill="#ffffff" ${O}/>
    <path d="M32 38 L60 8 L26 44 Z" fill="#cfd9ee" ${O}/>
    <path d="M32 38 L60 8" stroke="${INK}" stroke-width="2"/>
    <path d="M4 44 H16 M8 52 H22 M14 60 H26" stroke="#5ec8ff" stroke-width="3" stroke-linecap="round"/>`,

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

  boomerang: (u) => `<defs>${lin(u + 'w', [[0, '#f0c27e'], [1, '#b9773a']])}</defs>
    <path d="M10 22 A26 26 0 0 1 52 12" fill="none" stroke="#7ff5e6" stroke-width="2.4" stroke-dasharray="4 5" stroke-linecap="round"/>
    <path d="M8 52 L30 26 C32 24 35 24 37 26 L58 50 L50 56 L33 36 L16 58 Z" fill="url(#${u}w)" ${O}/>
    <path d="M8 52 L13 46 L21 52 L16 58 Z" fill="#18d6c0" ${O2}/>
    <path d="M58 50 L52 44 L45 50 L50 56 Z" fill="#18d6c0" ${O2}/>
    <path d="M14 49 L30 30" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>`,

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
