// Main-menu icons: chunky line art in the button's text colour (currentColor), with an accent fill that
// stays orange / yellow so the icon still reads when the button turns yellow on focus.

/** @type {import('react').SVGAttributes<SVGElement>} */
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' };
const A = 'tr-ic-acc'; // accent fill, coloured in CSS

function Svg({ children }) {
  return <svg className="tr-btn-icsvg" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
}

const ICONS = {
  // chequered flag on a pole
  race: () => (
    <Svg>
      <path className={A} d="M6 4h13l-2.2 4.5L19 13H6z" />
      <path d="M8.6 4h2.6v4.5H8.6zM13.8 4h2.6v4.5h-2.6zM6 8.5h2.6V13H6zM11.2 8.5h2.6V13h-2.6z" fill="currentColor" stroke="none" />
      <path {...S} d="M6 21V3M6 4h13l-2.2 4.5L19 13H6" />
    </Svg>
  ),
  // two racing helmets
  mp: () => (
    <Svg>
      <path className={A} d="M2.5 17.5a6 6 0 0 1 12 0v1.5h-12z" />
      <path {...S} d="M2.5 17.5a6 6 0 0 1 12 0v1.5h-12zM9 15.5h5.5" />
      <path {...S} d="M10.5 9.5a6 6 0 0 1 11 3.3V14h-5.2M15.5 10.7H21" />
    </Svg>
  ),
  // trophy cup
  champ: () => (
    <Svg>
      <path className={A} d="M7 3.5h10v5a5 5 0 0 1-10 0z" />
      <path {...S} d="M7 3.5h10v5a5 5 0 0 1-10 0zM7 5.5H4.2a3.2 3.2 0 0 0 3.6 4.4M17 5.5h2.8a3.2 3.2 0 0 1-3.6 4.4M12 13.5v3.5M8 20.5h8M9 17h6v3.5H9z" />
    </Svg>
  ),
  // knockout: a cross in a ring
  elim: () => (
    <Svg>
      <circle className={A} cx="12" cy="12" r="8.6" />
      <circle {...S} cx="12" cy="12" r="8.6" />
      <path {...S} strokeWidth="2.8" d="M8.6 8.6l6.8 6.8M15.4 8.6l-6.8 6.8" />
    </Svg>
  ),
  // stopwatch
  tt: () => (
    <Svg>
      <circle className={A} cx="12" cy="13.5" r="7.5" />
      <circle {...S} cx="12" cy="13.5" r="7.5" />
      <path {...S} d="M10 2.8h4M12 2.8V6M18.3 7.2l1.5-1.5M12 13.5l3-3.6" />
    </Svg>
  ),
  // wrench
  garage: () => (
    <Svg>
      <path className={A} d="M14.6 3.2a5 5 0 0 0-5.3 6.6L3.6 15.5a2.1 2.1 0 0 0 3 3l5.7-5.7a5 5 0 0 0 6.6-5.3l-3 3-2.7-.7-.7-2.7z" />
      <path {...S} d="M14.6 3.2a5 5 0 0 0-5.3 6.6L3.6 15.5a2.1 2.1 0 0 0 3 3l5.7-5.7a5 5 0 0 0 6.6-5.3l-3 3-2.7-.7-.7-2.7z" />
    </Svg>
  ),
  // podium with the winner's step in the middle
  boards: () => (
    <Svg>
      <path className={A} d="M9 8h6v12.5H9z" />
      <path {...S} d="M9 8h6v12.5H9zM3 12.5h6v8H3zM15 14.5h6v6h-6z" />
      <path {...S} strokeWidth="1.8" d="M11.4 11.2l1-.7v4.3" />
      <path className={A} {...S} strokeWidth="1.6" d="M12 1.8l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z" />
    </Svg>
  ),
  // gear
  options: () => (
    <Svg>
      <path className={A} d="M10.3 2.5h3.4l.5 2.6 1.8.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.8 2.6.5v3.4l-2.6.5-.8 1.8 1.5 2.2-2.4 2.4-2.2-1.5-1.8.8-.5 2.6h-3.4l-.5-2.6-1.8-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.8-2.6-.5v-3.4l2.6-.5.8-1.8-1.5-2.2 2.4-2.4 2.2 1.5 1.8-.8z" />
      <path {...S} strokeWidth="2" d="M10.3 2.5h3.4l.5 2.6 1.8.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.8 2.6.5v3.4l-2.6.5-.8 1.8 1.5 2.2-2.4 2.4-2.2-1.5-1.8.8-.5 2.6h-3.4l-.5-2.6-1.8-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.8-2.6-.5v-3.4l2.6-.5.8-1.8-1.5-2.2 2.4-2.4 2.2 1.5 1.8-.8z" />
      <circle {...S} cx="12" cy="12" r="3.3" />
    </Svg>
  ),
  // gamepad
  controls: () => (
    <Svg>
      <path className={A} d="M7 7h10a5 5 0 0 1 4.9 6l-.8 4a2.6 2.6 0 0 1-4.5 1.2L14.6 16H9.4l-2 2.2a2.6 2.6 0 0 1-4.5-1.2l-.8-4A5 5 0 0 1 7 7z" />
      <path {...S} d="M7 7h10a5 5 0 0 1 4.9 6l-.8 4a2.6 2.6 0 0 1-4.5 1.2L14.6 16H9.4l-2 2.2a2.6 2.6 0 0 1-4.5-1.2l-.8-4A5 5 0 0 1 7 7zM7.5 9.6v4M5.5 11.6h4" />
      <circle cx="15.6" cy="10.4" r="1.2" fill="currentColor" />
      <circle cx="18" cy="12.8" r="1.2" fill="currentColor" />
    </Svg>
  ),
  // driver: a single helmet (top-right driver chip)
  driver: () => (
    <Svg>
      <path className={A} d="M3 16a9 9 0 0 1 18 0v3H3z" />
      <path {...S} d="M3 16a9 9 0 0 1 18 0v3H3zM12 12.5h9M7 19v-2.5" />
    </Svg>
  ),
};

/** Icon by name, or null for a name without one. */
export function MenuIcon({ name }) {
  const I = ICONS[name];
  return I ? <I /> : null;
}
