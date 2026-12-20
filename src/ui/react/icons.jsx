// Menu icons: thin line drawings in the current text colour, so they read on the dark panels and on the solid
// orange buttons alike. 24x24 grid, rounded strokes.

function Svg({ children }) {
  return (
    <svg className="tr-btn-icsvg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const ICONS = {
  // flag on a pole
  race: () => <Svg><path d="M5 21V4M5 4h12l-2 4 2 4H5" /></Svg>,
  // two people
  mp: () => (
    <Svg>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16 14.2a5 5 0 0 1 5.5 5.8" />
    </Svg>
  ),
  // trophy
  champ: () => <Svg><path d="M7 4h10v4a5 5 0 0 1-10 0z" /><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8" /></Svg>,
  // target
  elim: () => (
    <Svg>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </Svg>
  ),
  // stopwatch
  tt: () => <Svg><circle cx="12" cy="13.5" r="7.5" /><path d="M10 2.5h4M12 2.5V6M12 13.5l3-3" /></Svg>,
  // wrench
  garage: () => <Svg><path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L4 17l3 3 5.4-5.4a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.4-.4-2.6z" /></Svg>,
  // podium
  boards: () => <Svg><path d="M4 20V13h5v7M9 20V8h6v12M15 20v-5h5v5" /></Svg>,
  // gear
  options: () => (
    <Svg>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </Svg>
  ),
  // gamepad
  controls: () => (
    <Svg>
      <path d="M7 7h10a5 5 0 0 1 4.9 6l-.8 4a2.5 2.5 0 0 1-4.3 1.1L14.5 16h-5l-2.3 2.1a2.5 2.5 0 0 1-4.3-1.1l-.8-4A5 5 0 0 1 7 7z" />
      <path d="M8 10v4M6 12h4M15.5 11h.01M17.5 13h.01" />
    </Svg>
  ),
  // person
  driver: () => <Svg><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Svg>,
  // play arrow
  play: () => <Svg><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></Svg>,
};

/** Icon by name, or null for a name without one. */
export function MenuIcon({ name }) {
  const I = ICONS[name];
  return I ? <I /> : null;
}
