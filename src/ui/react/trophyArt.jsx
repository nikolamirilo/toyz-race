// Toy trophies for the achievements shelf: a wooden plinth, a stem and one of 17 emblems, in bronze, silver or gold.
// A trophy that is not earned yet is the same drawing as a dark shape.

const cx = (...a) => a.filter(Boolean).join(' ');

/** main, shade, shine */
const TIERS = {
  bronze: ['#d98a4e', '#9a5527', '#f6c49a'],
  silver: ['#cfd6e6', '#8a93ab', '#ffffff'],
  gold: ['#ffc93c', '#c98a12', '#fff1b0'],
};
const LOCKED = ['#2c3454', '#20263f', '#39426a'];

const star = (cx0, cy0, R, r, n = 5) => {
  const p = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const d = i % 2 ? r : R;
    p.push((cx0 + Math.cos(a) * d).toFixed(1) + ',' + (cy0 + Math.sin(a) * d).toFixed(1));
  }
  return p.join(' ');
};
const STAR = star(24, 21, 16.5, 7.2);
const STAR_SMALL = star(24, 25, 5.2, 2.3);

/** Emblems: (main, shade, shine) => SVG, drawn in a 48 x 56 box above the plinth (which starts at y 45). */
const SHAPES = {
  flag: (a, b, c) => (
    <>
      <path d="M15 5v34" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M16.2 7h19l-4 7.1 4 7.1h-19z" fill={a} />
      <path d="M16.2 7h4.6v4.7h-4.6zM25.4 7H30v4.7h-4.6zM20.8 11.7h4.6v4.8h-4.6zM16.2 16.5h4.6v4.7h-4.6zM25.4 16.5H30v4.7h-4.6z" fill={b} />
      <circle cx="15" cy="5" r="2" fill={c} />
    </>
  ),
  crown: (a, b, c) => (
    <>
      <path d="M10.5 31 8 12l8 7 8-11.5L32 19l8-7-2.5 19z" fill={a} />
      <rect x="10" y="30" width="28" height="5.5" rx="1.4" fill={b} />
      <circle cx="24" cy="7.5" r="2.4" fill={c} /><circle cx="8" cy="12" r="1.9" fill={c} /><circle cx="40" cy="12" r="1.9" fill={c} />
      <circle cx="24" cy="32.7" r="1.5" fill={c} /><circle cx="17" cy="32.7" r="1.1" fill={a} /><circle cx="31" cy="32.7" r="1.1" fill={a} />
    </>
  ),
  cup: (a, b, c) => (
    <>
      <path d="M14.5 9h-4a5.2 5.2 0 0 0 5.6 8.2M33.5 9h4a5.2 5.2 0 0 1-5.6 8.2" fill="none" stroke={b} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M13.5 5.500h21v8.500a10.500 10.500 0 0 1-21 0z" fill={a} />
      <rect x="22" y="23.500" width="4" height="9" fill={b} />
      <rect x="16.500" y="31.500" width="15" height="4.500" rx="1.300" fill={a} />
      <path d="M17.800 9v5a6.500 6.500 0 0 0 2.300 4.600" fill="none" stroke={c} strokeWidth="1.700" strokeLinecap="round" />
    </>
  ),
  medal: (a, b, c) => (
    <>
      <path d="M14 3.500l6.500 13h7l6.500-13h-6.500L24 10.500l-3.500-7z" fill={b} />
      <circle cx="24" cy="25" r="11.500" fill={a} />
      <circle cx="24" cy="25" r="8" fill="none" stroke={b} strokeWidth="1.500" />
      <polygon points={STAR_SMALL} fill={c} />
    </>
  ),
  globe: (a, b, c) => (
    <>
      <circle cx="24" cy="20" r="14.500" fill={a} />
      <ellipse cx="24" cy="20" rx="6.300" ry="14.500" fill="none" stroke={b} strokeWidth="1.500" />
      <path d="M9.500 20h29M12 12.700h24M12 27.300h24" fill="none" stroke={b} strokeWidth="1.500" />
      <path d="M14.500 12a11 11 0 0 1 5-4.300" fill="none" stroke={c} strokeWidth="1.700" strokeLinecap="round" />
    </>
  ),
  heart: (a, b, c) => (
    <>
      <path d="M24 36C7.500 25 9.500 7.500 18.800 7.500c3.100 0 5.200 2 5.200 4.200 0-2.200 2.100-4.200 5.200-4.200C38.500 7.500 40.500 25 24 36z" fill={a} />
      <path d="M24 36c16.500-11 14.500-28.500 5.200-28.500 6.300 3.500 5.300 17.500-5.200 28.500z" fill={b} opacity=".55" />
      <circle cx="17.300" cy="13.800" r="2.500" fill={c} />
    </>
  ),
  bolt: (a, b, c) => (
    <>
      <polygon points="27.500,3.500 11.500,24.500 21.500,24.500 18.500,39 36.500,16 26,16" fill={a} stroke={b} strokeWidth="1.300" strokeLinejoin="round" />
      <path d="M25 8.500 16.500 21" fill="none" stroke={c} strokeWidth="1.700" strokeLinecap="round" />
    </>
  ),
  shield: (a, b, c) => (
    <>
      <path d="M24 4.500l13.500 4.200v9.300c0 9.300-6.200 15.500-13.500 19.500-7.300-4-13.500-10.200-13.500-19.500V8.700z" fill={a} />
      <path d="M24 4.500l13.500 4.200v9.300c0 9.300-6.200 15.500-13.500 19.500z" fill={b} opacity=".5" />
      <path d="M15 12.500v5.500" fill="none" stroke={c} strokeWidth="1.800" strokeLinecap="round" />
    </>
  ),
  wheel: (a, b, c) => (
    <>
      <circle cx="24" cy="21" r="15.500" fill={b} />
      <circle cx="24" cy="21" r="10" fill={a} />
      <path d="M24 11.500v19M14.900 18l18.200 6M14.900 24l18.200-6" fill="none" stroke={b} strokeWidth="2" strokeLinecap="round" />
      <circle cx="24" cy="21" r="3.200" fill={c} />
    </>
  ),
  star: (a, b, c) => (
    <>
      <polygon points={STAR} fill={a} stroke={b} strokeWidth="1.300" strokeLinejoin="round" />
      <path d="M24 9.500l-2.600 6.800-6 .4" fill="none" stroke={c} strokeWidth="1.600" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  gem: (a, b, c) => (
    <>
      <polygon points="24,38.500 7.500,17 14,5.500 34,5.500 40.500,17" fill={a} />
      <polygon points="24,38.500 29.300,17 40.500,17" fill={b} opacity=".55" />
      <path d="M7.500 17h33M14 5.500 18.700 17 24 38.500 29.300 17 34 5.500M18.700 17 24 5.500 29.300 17" fill="none" stroke={b} strokeWidth="1.200" strokeLinejoin="round" />
      <path d="M15.500 8.500l-3.300 5.800" fill="none" stroke={c} strokeWidth="1.600" strokeLinecap="round" />
    </>
  ),
  box: (a, b, c) => (
    <>
      <path d="M24 10.500c-7-9-13.500-1.500 0 0zM24 10.500c7-9 13.500-1.500 0 0z" fill={c} stroke={b} strokeWidth="1" />
      <rect x="10" y="16" width="28" height="21" rx="2" fill={a} />
      <rect x="8" y="10.500" width="32" height="7" rx="2" fill={b} />
      <rect x="21.800" y="10.500" width="4.400" height="26.500" fill={c} />
    </>
  ),
  moon: (a, b, c) => (
    <>
      <path d="M29.500 4.500a16.500 16.500 0 1 0 9.500 27 13.500 13.500 0 0 1-9.500-27z" fill={a} />
      <path d="M17.500 33.500a16.500 16.500 0 0 0 21.500-2 13.500 13.500 0 0 1-21.500 2z" fill={b} opacity=".5" />
      <circle cx="36.500" cy="10" r="1.700" fill={c} /><circle cx="40.500" cy="18.500" r="1.100" fill={c} />
    </>
  ),
  drop: (a, b, c) => (
    <>
      <path d="M24 3.500S10.500 19 10.500 27a13.500 13.500 0 0 0 27 0C37.500 19 24 3.500 24 3.500z" fill={a} />
      <path d="M24 3.500s13.500 15.500 13.500 23.500a13.500 13.500 0 0 1-13.500 13.500c9-6 7.500-22 0-37z" fill={b} opacity=".5" />
      <path d="M16.800 27a7.300 7.300 0 0 0 5 6.800" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  flame: (a, b, c) => (
    <>
      <path d="M24 2.500c2 8.500 11.500 11.500 11.500 22a11.500 11.500 0 0 1-23 0c0-5.200 3.100-8.400 5.200-11.500 1 4.200 3.100 5.200 4.200 5.200-1-6.300 0-11.500 2.100-15.700z" fill={a} />
      <path d="M24 22c2.100 3.100 5.200 5.200 5.200 9.400a5.200 5.200 0 0 1-10.400 0c0-3.100 2.100-5.200 5.200-9.400z" fill={c} />
      <path d="M24 2.500c2 8.500 11.500 11.500 11.500 22A11.500 11.500 0 0 1 24 36c8-3 9-13 0-33.500z" fill={b} opacity=".35" />
    </>
  ),
  battery: (a, b, c) => (
    <>
      <rect x="19" y="4.500" width="10" height="5.500" rx="1.600" fill={b} />
      <rect x="12.500" y="8.500" width="23" height="29" rx="3.200" fill={a} />
      <polygon points="26.500,13 17.500,25.500 23.300,25.500 21.300,33.500 30.500,21 24.700,21" fill={b} />
      <path d="M16 13v8" fill="none" stroke={c} strokeWidth="1.800" strokeLinecap="round" />
    </>
  ),
  ghost: (a, b, c) => (
    <>
      <path d="M10.500 38V19.500a13.500 13.500 0 0 1 27 0V38l-4.500-4.200-4.500 4.200-4.500-4.200-4.500 4.200-4.500-4.200z" fill={a} />
      <path d="M24 6a13.500 13.500 0 0 1 13.500 13.500V38L33 33.800V19.500C33 12 29 7.500 24 6z" fill={b} opacity=".4" />
      <circle cx="19.300" cy="19.500" r="2.600" fill={b} /><circle cx="28.700" cy="19.500" r="2.600" fill={b} />
      <path d="M15 13.500a8 8 0 0 1 3.300-3.300" fill="none" stroke={c} strokeWidth="1.600" strokeLinecap="round" />
    </>
  ),
};

/** @param {{ shape: string, tier?: string, locked?: boolean, className?: string }} p */
export function Trophy({ shape, tier = 'bronze', locked = false, className = '' }) {
  const [a, b, c] = locked ? LOCKED : TIERS[tier] || TIERS.bronze;
  const E = SHAPES[shape] || SHAPES.cup;
  return (
    <svg className={cx('tr-trophy', locked && 'locked', !locked && 't-' + tier, className)} viewBox="0 0 48 56" aria-hidden="true">
      <ellipse cx="24" cy="53.600" rx="15.500" ry="1.900" fill="rgba(0,0,0,.4)" />
      <path d="M21 30h6l2.600 16H18.400z" fill={b} />
      <rect x="12" y="45" width="24" height="8" rx="1.800" fill={locked ? '#1a1f36' : '#4a2f22'} />
      <rect x="12" y="45" width="24" height="2.300" rx="1.100" fill={locked ? '#242b49' : '#6f4733'} />
      {E(a, b, c)}
    </svg>
  );
}

export const TROPHY_SHAPES = Object.keys(SHAPES);
