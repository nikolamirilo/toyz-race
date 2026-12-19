// Menu icons, drawn as stickers: chunky filled shapes in cream and white with a thick ink outline. Each sits on a
// tile in its mode's colour (.tr-btn-ic, coloured in CSS through --c), so the icon reads the same whether its button
// is navy or turns yellow on focus.

const INK = '#0b0f22';
const CREAM = '#fff6e0';
const WHITE = '#ffffff';
const GOLD = '#ffd02e';

/** Outlined sticker shape. @type {import('react').SVGAttributes<SVGElement>} */
const O = { stroke: INK, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
/** Ink line, no fill. @type {import('react').SVGAttributes<SVGElement>} */
const L = { fill: 'none', stroke: INK, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
/** Shine: a soft white glint on the top left of a shape. @type {import('react').SVGAttributes<SVGElement>} */
const SHINE = { fill: 'none', stroke: WHITE, strokeWidth: 1.3, strokeLinecap: 'round', opacity: 0.9 };

function Svg({ children }) {
  return <svg className="tr-btn-icsvg" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
}

const ICONS = {
  // chequered flag on a pole
  race: () => (
    <Svg>
      <path {...O} fill={CREAM} d="M6.5 3.8c3-1.4 5.6 1.4 8.6 0 1.5-.7 3-.8 4.6-.2l-1 9.3c-1.6-.6-3-.5-4.5.2-3 1.4-5.6-1.4-8.6 0z" />
      <path fill={INK} d="M9.3 3.3c1 .1 1.9.5 2.9.9l-.3 3.1c-1-.4-1.9-.8-2.9-.9zM15.1 3.8c1-.4 2-.6 3-.6l-.3 3.1c-1 0-2 .2-3 .6zM6.8 6.8c1-.4 2-.5 2.8-.4l-.3 3.1c-.9-.1-1.8 0-2.8.4zM12.2 7.6c1 .4 1.9.7 2.9.6l-.3 3.1c-1 .1-2-.2-2.9-.6zM17.8 6.3c.6 0 1.2.1 1.8.3l-.3 3.1c-.6-.2-1.2-.3-1.8-.3z" />
      <path {...O} fill={WHITE} d="M4.6 2.6h1.9v18.9H4.6z" />
      <circle {...O} fill={WHITE} cx="5.55" cy="2.6" r="1.4" />
    </Svg>
  ),
  // two racing helmets, one behind the other
  mp: () => (
    <Svg>
      <path {...O} fill={CREAM} d="M9.6 9.8a6.3 6.3 0 0 1 12.2 2.3v2.6h-5.5" />
      <path {...L} d="M15.3 11.1h6.5" />
      <path {...O} fill={WHITE} d="M2 17.4a7 7 0 0 1 14 0v3H2z" />
      <path {...O} fill={INK} d="M8.6 15.3h7.4v2.6H8.6a1.3 1.3 0 0 1 0-2.6z" />
      <path {...SHINE} d="M4.6 15.2a4.8 4.8 0 0 1 2.6-2.6" />
    </Svg>
  ),
  // trophy cup with a star
  champ: () => (
    <Svg>
      <path {...L} strokeWidth="2.6" d="M6.6 5.4H3.6a3.4 3.4 0 0 0 4 4.6M17.4 5.4h3a3.4 3.4 0 0 1-4 4.6" />
      <path {...L} stroke={WHITE} strokeWidth="1" d="M6.6 5.4H3.6a3.4 3.4 0 0 0 4 4.6M17.4 5.4h3a3.4 3.4 0 0 1-4 4.6" />
      <path {...O} fill={WHITE} d="M6.4 2.8h11.2v5.4a5.6 5.6 0 0 1-11.2 0z" />
      <path {...O} fill={CREAM} d="M10.6 13.4h2.8v3.4h-2.8zM7.6 16.8h8.8l.8 4.4H6.8z" />
      <path fill={INK} d="M12 4.6l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z" />
      <path {...SHINE} d="M8.4 4.6v3" />
    </Svg>
  ),
  // knockout: a bomb with a lit fuse
  elim: () => (
    <Svg>
      <path {...L} strokeWidth="2.2" d="M15.6 6.8c.9-1.9 2.4-2.9 4.1-2.6" />
      <path {...O} fill={CREAM} d="M12.6 6.2l3.6 1.4-1 2.6-3.6-1.4z" />
      <circle {...O} fill={WHITE} cx="10" cy="14.2" r="7" />
      <path {...SHINE} d="M6.4 12.2a4.4 4.4 0 0 1 2.6-2.8" />
      <path {...O} fill={GOLD} strokeWidth="1.2" d="M20.2 1.4l.7 1.8 1.8-.2-1.3 1.4 1 1.6-1.8-.4-.9 1.7-.3-1.9-1.9-.3 1.7-.9z" />
    </Svg>
  ),
  // stopwatch
  tt: () => (
    <Svg>
      <path {...O} fill={CREAM} d="M10 1.8h4v2.6h-4zM18 5.2l1.6-1.6 1.8 1.8-1.6 1.6z" />
      <circle {...O} fill={WHITE} cx="12" cy="13.6" r="8.2" />
      <path {...L} strokeWidth="1.4" d="M12 7.2v1.3M18.4 13.6h-1.3M12 20v-1.3M5.6 13.6h1.3" />
      <path {...L} strokeWidth="2.2" d="M12 13.6l3.4-3.8" />
      <circle fill={INK} cx="12" cy="13.6" r="1.5" />
      <path {...SHINE} d="M6.3 10.6a6.4 6.4 0 0 1 3.1-3.3" />
    </Svg>
  ),
  // wrench
  garage: () => (
    <Svg>
      <path {...O} fill={WHITE} d="M15 2.2a5.6 5.6 0 0 0-6.2 7.5l-6.3 6.3a2.5 2.5 0 0 0 3.5 3.5l6.3-6.3a5.6 5.6 0 0 0 7.5-6.2l-3.1 3.1-3.3-.6-.6-3.3z" />
      <circle fill={INK} cx="4.8" cy="17.8" r="1.1" />
      <path {...SHINE} d="M10.4 7.4a4 4 0 0 1 2.4-3.2" />
    </Svg>
  ),
  // podium with the winner's step in the middle and a star above it
  boards: () => (
    <Svg>
      <path {...O} fill={CREAM} d="M2 13.2h6.6v8H2zM15.4 15.2H22v6h-6.6z" />
      <path {...O} fill={WHITE} d="M8.6 9.4h6.8v11.8H8.6z" />
      <path {...L} strokeWidth="1.9" d="M11.2 12.6l1.2-.9v5.6" />
      <path {...O} fill={GOLD} strokeWidth="1.3" d="M12 1.4l1.2 2.4 2.6.4-1.9 1.8.5 2.6L12 7.4l-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z" />
    </Svg>
  ),
  // gear
  options: () => (
    <Svg>
      <path {...O} fill={WHITE} d="M10.2 1.9h3.6l.6 2.7 1.9.8 2.3-1.5 2.6 2.6-1.5 2.3.8 1.9 2.7.6v3.6l-2.7.6-.8 1.9 1.5 2.3-2.6 2.6-2.3-1.5-1.9.8-.6 2.7h-3.6l-.6-2.7-1.9-.8-2.3 1.5-2.6-2.6 1.5-2.3-.8-1.9-2.7-.6v-3.6l2.7-.6.8-1.9-1.5-2.3 2.6-2.6 2.3 1.5 1.9-.8z" />
      <circle {...O} fill={INK} cx="12" cy="12" r="3.4" />
      <circle fill={CREAM} cx="12" cy="12" r="1.3" />
    </Svg>
  ),
  // gamepad
  controls: () => (
    <Svg>
      <path {...O} fill={WHITE} d="M6.8 6.4h10.4a5.2 5.2 0 0 1 5.1 6.2l-.9 4.4a2.8 2.8 0 0 1-4.8 1.3l-2.2-2.5H9.6l-2.2 2.5a2.8 2.8 0 0 1-4.8-1.3l-.9-4.4a5.2 5.2 0 0 1 5.1-6.2z" />
      <path fill={INK} d="M6.4 9.6h1.9v1.6h1.6v1.9H8.3v1.6H6.4v-1.6H4.8v-1.9h1.6z" />
      <circle {...O} strokeWidth="1.2" fill="#ff3d77" cx="15.8" cy="10.4" r="1.35" />
      <circle {...O} strokeWidth="1.2" fill="#19d3c5" cx="18.4" cy="13" r="1.35" />
    </Svg>
  ),
  // driver: a single helmet (top-right driver pill)
  driver: () => (
    <Svg>
      <path {...O} fill={WHITE} d="M2.6 16.4a9.4 9.4 0 0 1 18.8 0v3.8H2.6z" />
      <path {...O} fill={INK} d="M11 12.4h10.2v3.6H11a1.8 1.8 0 0 1 0-3.6z" />
      <path {...L} d="M7.4 20.2v-3" />
      <path {...SHINE} d="M5.6 12.4a6.6 6.6 0 0 1 3.6-3.4" />
    </Svg>
  ),
};

/** Icon by name, or null for a name without one. */
export function MenuIcon({ name }) {
  const I = ICONS[name];
  return I ? <I /> : null;
}
