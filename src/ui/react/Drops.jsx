// The oil drop (the garage currency, docs/DATABASE.md 3.5): an original glossy dark-violet drop with a magenta rim.
// Small and dependency-free, so the results screen can show it without the online screens.

import { useId } from 'react';

const cx = (...a) => a.filter(Boolean).join(' ');

/** The oil drop: a glossy dark violet drop with a magenta glow (the currency of the garage). */
export function DropIcon({ size = '1em', className = '' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={cx('tr-drop', className)} viewBox="0 0 24 30" width={size} height={size} aria-hidden="true">
      <defs>
        <radialGradient id={id + 'b'} cx="38%" cy="58%" r="70%">
          <stop offset="0" stopColor="#7b2fbf" />
          <stop offset=".55" stopColor="#3a0f5e" />
          <stop offset="1" stopColor="#12041f" />
        </radialGradient>
        <linearGradient id={id + 'r'} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5ad8" />
          <stop offset="1" stopColor="#8a1cff" />
        </linearGradient>
      </defs>
      <path d="M12 1.5C12 1.5 3 12.6 3 19a9 9 0 0 0 18 0C21 12.6 12 1.5 12 1.5Z" fill={`url(#${id}b)`} stroke={`url(#${id}r)`} strokeWidth="1.4" />
      <path d="M8.2 15.5c-.9 1.6-1.3 3.1-1.2 4.4" stroke="#f3c6ff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".85" />
      <ellipse cx="9" cy="12.6" rx="1.1" ry="1.6" fill="#fff" opacity=".75" />
      <ellipse cx="15.5" cy="22.5" rx="3.2" ry="1.6" fill="#c04dff" opacity=".35" />
    </svg>
  );
}
/** A drop count: the icon and the number. */
export function Drops({ n, className = '' }) {
  return <span className={cx('tr-drops', className)}><DropIcon /><b>{n == null ? '–' : n.toLocaleString()}</b></span>;
}

